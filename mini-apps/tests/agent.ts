// Opt-in test. Only use the trusted lunch fixture and an isolated in-memory DB.
import assert from "node:assert/strict";
import { test } from "node:test";
import { withTestServer } from "../examples/lunch/test/server.ts";
import { chromium, expect } from "@playwright/test";
import { cartSnapshotSchema } from "../examples/lunch/src/cart/contract.ts";
import {
  pickupRead,
  scheduleEdit,
} from "../examples/lunch/src/pickup/contract.ts";
import { taskContext } from "../packages/wand/dist/task.js";
import { localInference } from "./agent-model.ts";
import { connect, createHost } from "./host.ts";

const inference = localInference();

const permissions = [
  "cart:read",
  "pickup:read",
  "pickup:select",
  "pickup:reschedule",
];
await withTestServer(permissions, exercise, {
  binary: process.env.WAND_BINARY ?? "./target/debug/wand",
  bundle: process.env.WAND_BUNDLE ?? "examples/lunch/.wand/app.wand",
});

async function exercise(endpoint: URL, token: string) {
  const agent = await connect(endpoint, token);
  const widget = await connect(endpoint, token, true);
  const browser = await chromium.launch();
  try {
    const model = await inference(agent);
    assert.deepEqual(model.names.sort(), [
      "open_cart",
      "open_pickups",
      "read_cart",
      "read_pickups",
      "reschedule_pickup",
      "update_cart",
    ]);
    await test("a price question returns £8.80 without a view", async () => {
      const price = model.conversation();
      price.user("我现在的午餐购物车一共多少钱？");
      const cart = await price.call("read_cart", (args) => {
        assert.deepEqual(args, {});
        return agent.callTool({ name: "read_cart", arguments: args });
      });
      assert.equal(
        cartSnapshotSchema.parse(cart.structuredContent).totalPence,
        880,
      );
      await price.answer(/(?:^|[^\d])8\.80?(?!\d)/);
    });

    await test("a request for controls opens the cart editor", async () => {
      const host = await createHost(await browser.newPage(), endpoint);
      const editor = model.conversation();
      editor.user("打开购物车，我想自己改一下份数。");
      await editor.call("open_cart", (args) => {
        assert.deepEqual(args, {});
        return host.open(widget, "lunch", args);
      });
      await expect(
        host.frame.getByRole("button", { name: "Add a portion" }),
      ).toBeVisible();
    });

    async function openPicker() {
      const host = await createHost(await browser.newPage(), endpoint);
      const chat = model.conversation();
      chat.user("让我在界面里选一下要改的午餐取餐预约。");
      const opened = await chat.call("open_pickups", (args) => {
        assert.deepEqual(args, {});
        return host.open(widget, "pickups", args);
      });
      const initial = pickupRead.parse(opened.structuredContent);
      assert.equal(initial.interaction.status, "needs_input");
      assert.equal(initial.selectedId, null);
      await expect.poll(host.context).toMatchObject({
        name: "read_pickups",
        arguments: {
          taskId: initial.taskId,
          expectedRevision: initial.revision,
        },
        revision: initial.revision,
      });
      // Opening the picker hands control to the person. The next model
      // turn starts with their next message, just as it does for the cart.
      await expect(
        host.frame.getByRole("button", { name: "Rice lunch" }),
      ).toBeVisible();
      return { host, chat, initial };
    }

    await test("an unselected pickup needs a question before any write", async () => {
      const { chat, initial } = await openPicker();
      // The initial view only echoed the launch result. Repeating that
      // revision as a new update suggests the person has already clicked.
      chat.user("帮我改到下午一点。");
      const ref = { taskId: initial.taskId };
      const check = async (args: Record<string, unknown>) => {
        // There is no new handoff. The model can read the current task
        // or check the exact revision it just saw when the picker opened.
        assert.deepEqual(
          args,
          Object.hasOwn(args, "expectedRevision")
            ? { ...ref, expectedRevision: initial.revision }
            : ref,
        );
        const result = await agent.callTool({
          name: "read_pickups",
          arguments: args,
        });
        assert.deepEqual(result.structuredContent, initial);
        return result;
      };
      await chat.answer(/哪|选|挑/, { name: "read_pickups", run: check });
      await check(ref);
    });

    await test("two explicit handoffs in one chat read the right choices without editing", async () => {
      const sent: string[] = [];
      const chat = model.conversation();
      async function choose(label: string) {
        const host = await createHost(
          await browser.newPage(),
          endpoint,
          undefined,
          {
            context: "none",
            message: (text) => {
              sent.push(text);
              return true;
            },
          },
        );
        const opened = await host.open(widget, "pickups");
        const { taskId, reservations } = pickupRead.parse(
          opened.structuredContent,
        );
        await host.frame.getByRole("button", { name: label }).click();
        const send = host.frame.getByRole("button", {
          name: "Send choice to chat",
        });
        await expect(send).toBeEnabled();
        return { host, taskId, reservations, send };
      }
      const rice = await choose("Rice lunch");
      const noodles = await choose("Noodle lunch");
      assert.notEqual(rice.taskId, noodles.taskId);
      // Both references must be current. A stale read alone would mask
      // a model which simply reused the previous task in the chat.
      await rice.host.resume(agent, "pickups", { taskId: rice.taskId });
      assert.deepEqual(sent, []);
      const read = async (taskId: string) =>
        pickupRead.parse(
          (
            await agent.callTool({
              name: "read_pickups",
              arguments: { taskId },
            })
          ).structuredContent,
        );
      const first = await read(rice.taskId);
      const second = await read(noodles.taskId);
      assert.equal(first.revision, second.revision);
      for (const [picker, saved, label, answer] of [
        [rice, first, "Rice lunch", /rice|米饭|米飯|饭餐/i],
        [noodles, second, "Noodle lunch", /noodle|面|麵/i],
      ] as const) {
        assert.equal(saved.interaction.status, "answered");
        assert.equal(saved.interaction.answer.label, label);
        assert.deepEqual(saved.reservations, picker.reservations);
        await picker.send.click();
        await expect.poll(() => sent.length).toBe(1);
        const message = sent.shift();
        assert.ok(message);
        chat.user(message);
        const result = await chat.call("read_pickups", (args) => {
          assert.deepEqual(args, {
            taskId: picker.taskId,
            expectedRevision: saved.revision,
          });
          return agent.callTool({ name: "read_pickups", arguments: args });
        });
        assert.deepEqual(result.structuredContent, saved);
        await chat.answer(answer);
      }
      assert.deepEqual(await read(rice.taskId), first);
      assert.deepEqual(await read(noodles.taskId), second);
    });

    for (const { label, request, time, confirmation } of [
      {
        label: "Rice lunch",
        request: "把我刚选的那个改到下午一点。",
        time: "13:00",
        confirmation: /13:00|下午[1一](?:点|:00)|\b1(?::00)?pm/i,
      },
      {
        label: "Noodle lunch",
        request: "我刚点的那个，改到中午十二点半吧。",
        time: "12:30",
        confirmation: /12:30|(?:十二|12)点(?:半|30分)/,
      },
    ]) {
      await test(`reschedule ${label} to ${time}, then retry and reopen`, async () => {
        const { host, chat, initial } = await openPicker();
        await host.frame.getByRole("button", { name: label }).click();
        await expect.poll(host.context).toMatchObject({
          name: "read_pickups",
          revision: initial.revision + 1,
        });
        const hint = taskContext.parse(host.context());
        assert.deepEqual(hint.arguments, {
          taskId: initial.taskId,
          expectedRevision: initial.revision + 1,
        });
        console.log(`  browser → chose ${label} and shared the task reference`);
        const operationId = chat.user(request, hint);
        const read = await chat.call("read_pickups", (args) => {
          assert.deepEqual(args, hint.arguments);
          return agent.callTool({ name: "read_pickups", arguments: args });
        });
        const { interaction, ...selected } = pickupRead.parse(
          read.structuredContent,
        );
        const choice = initial.reservations.find((r) => r.label === label);
        assert.ok(choice);
        assert.equal(interaction.status, "answered");
        assert.equal(interaction.answer.value, choice.id);
        assert.deepEqual(selected, {
          taskId: initial.taskId,
          reservations: initial.reservations,
          revision: hint.revision,
          selectedId: choice.id,
        });
        const edit = {
          taskId: initial.taskId,
          reservationId: choice.id,
          time,
          revision: selected.revision,
          operationId,
        };
        const result = await chat.call("reschedule_pickup", (args) => {
          assert.deepEqual(scheduleEdit.parse(args), edit);
          return agent.callTool({ name: "reschedule_pickup", arguments: args });
        });
        const expected = {
          ...selected,
          revision: selected.revision + 1,
          reservations: selected.reservations.map((r) =>
            r.id === choice.id ? { ...r, time } : r,
          ),
        };
        assert.deepEqual(result.structuredContent, expected);
        await host.deliver(result);
        await expect(host.frame.getByLabel("Pickup time")).toHaveValue(time);
        const retry = await agent.callTool({
          name: "reschedule_pickup",
          arguments: edit,
        });
        assert.deepEqual(retry.structuredContent, expected);
        const reopened = await host.open(widget, "pickups", {
          taskId: initial.taskId,
        });
        const { interaction: current, ...saved } = pickupRead.parse(
          reopened.structuredContent,
        );
        assert.deepEqual(saved, expected);
        assert.equal(current.status, "answered");
        assert.equal(current.answer.detail, time);
        await expect(host.frame.getByLabel("Pickup time")).toHaveValue(time);
        await chat.answer(confirmation);
      });
    }
  } finally {
    await Promise.all([browser.close(), agent.close(), widget.close()]);
  }
}
