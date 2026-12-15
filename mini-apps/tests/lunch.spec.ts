import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Client } from "@modelcontextprotocol/client";
import { connect, createHost } from "./host.ts";
import { taskContext } from "../packages/wand/dist/task.js";
import { cartSnapshotSchema } from "../examples/lunch/src/cart/contract.ts";
import { pickupRead } from "../examples/lunch/src/pickup/contract.ts";
import createApp from "../examples/lunch/src/server/app.ts";
import { nodeRuntime } from "../examples/lunch/src/server/node.ts";

const ownerToken = process.env.WAND_TEST_TOKEN!;
const otherToken = process.env.WAND_TEST_OTHER_TOKEN!;
const readOnlyToken = process.env.WAND_TEST_READER_TOKEN!;
const recoveryToken = process.env.WAND_TEST_RECOVERY_TOKEN!;

function interruptFirstReply(action: string) {
  const attempts: unknown[] = [];
  const afterCall: NonNullable<Parameters<typeof createHost>[2]> = (
    name,
    input,
    reply,
  ) => {
    // Keep background refresh from settling the edit before the user retries.
    if (name === "open_cart" && attempts.length === 1)
      throw new Error("Still offline");
    if (name !== action || reply.isError) return;
    attempts.push(input);
    if (attempts.length === 1) throw new Error("Lost reply after commit");
  };
  return { attempts, afterCall };
}

test("a pickup retry recovers the original selection after a lost reply", async ({
  page,
  baseURL,
}) => {
  const url = new URL("/api/mcp", baseURL);
  const { attempts, afterCall } = interruptFirstReply("select_pickup");
  const host = await createHost(page, url, afterCall);
  const client = await connect(url, recoveryToken, true);
  try {
    await host.open(client, "pickups");
    const rice = host.frame.getByRole("button", { name: "Rice lunch" });
    await rice.click();
    await expect(host.frame.getByRole("alert")).toContainText(
      "Could not confirm",
    );
    await expect(rice).toHaveAttribute("aria-pressed", "false");
    await expect(rice).toBeFocused();
    await rice.press("Enter");
    await expect(rice).toHaveAttribute("aria-pressed", "true");
    await expect(rice).toBeFocused();
    await expect(host.frame.getByRole("alert")).toBeHidden();
    expect(attempts).toHaveLength(2);
    expect(attempts[1]).toEqual(attempts[0]);
    await host.frame.getByText("Task reference", { exact: true }).click();
    const taskId = await host.frame.locator("details code").innerText();
    const result = await client.callTool({
      name: "read_pickups",
      arguments: { taskId },
    });
    const saved = pickupRead.parse(result.structuredContent);
    expect(saved.interaction).toMatchObject({
      status: "answered",
      answer: { label: "Rice lunch", value: saved.selectedId },
    });
    expect(saved.revision).toBe(1);
    expect(
      saved.reservations.find((r) => r.id === saved.selectedId)?.label,
    ).toBe("Rice lunch");
    expect(saved.reservations[0]).toMatchObject({
      label: "Noodle lunch",
      time: "11:30",
    });
  } finally {
    await client.close();
  }
});

test("a cart retry reuses the committed edit after a lost reply", async ({
  page,
  baseURL,
}) => {
  const url = new URL("/api/mcp", baseURL);
  const { attempts, afterCall } = interruptFirstReply("update_cart");
  const host = await createHost(page, url, afterCall);
  const client = await connect(url, recoveryToken, true);
  try {
    await host.open(client, "lunch");
    const add = host.frame.getByRole("button", { name: "Add a portion" });
    await add.click();
    const retry = host.frame.getByRole("button", { name: "Retry edit" });
    await expect(retry).toBeEnabled();
    await expect(add).toBeDisabled();
    await retry.click();
    await expect(host.frame.getByText("£15.60", { exact: true })).toBeVisible();
    await expect(retry).toBeHidden();
    await expect(add).toBeEnabled();
    expect(attempts).toHaveLength(2);
    expect(attempts[1]).toEqual(attempts[0]);
    const result = await client.callTool({ name: "open_cart", arguments: {} });
    expect(cartSnapshotSchema.parse(result.structuredContent)).toMatchObject({
      portions: 2,
      revision: 1,
      totalPence: 1560,
    });
  } finally {
    await client.close();
  }
});

test("the person can hand back one saved answer without authorizing an edit", async ({
  page,
  baseURL,
}) => {
  const endpoint = new URL("/api/mcp", baseURL);
  const sent: string[] = [];
  const a = await createHost(page, endpoint, undefined, {
    context: "none",
    message: (text) => {
      sent.push(text);
      return true;
    },
  });
  const otherPage = await page.context().newPage();
  const b = await createHost(otherPage, endpoint, undefined, {
    context: "text",
    message: () => false,
  });
  const widget = await connect(endpoint, recoveryToken, true);
  const agent = await connect(endpoint, recoveryToken);
  const read = (taskId: string, expectedRevision?: number) =>
    agent.callTool({
      name: "read_pickups",
      arguments: { taskId, expectedRevision },
    });
  try {
    const initial = pickupRead.parse(
      (await a.open(widget, "pickups")).structuredContent,
    );
    const send = a.frame.getByRole("button", { name: "Send choice to chat" });
    await expect(send).toBeHidden();
    await a.frame.getByRole("button", { name: "Rice lunch" }).click();
    await expect(send).toBeEnabled();
    expect(sent).toEqual([]);
    const rice = pickupRead.parse(
      (await read(initial.taskId)).structuredContent,
    );
    await send.click();
    await expect(a.frame.getByRole("status")).toContainText("Choice sent");
    const ref = { taskId: rice.taskId, expectedRevision: rice.revision };
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain(`read_pickups(${JSON.stringify(ref)})`);
    expect(sent[0]).not.toMatch(/lunch|reschedule_pickup|select_pickup/i);
    expect(
      (await read(ref.taskId, ref.expectedRevision)).structuredContent,
    ).toEqual(rice);

    const second = pickupRead.parse(
      (await b.open(widget, "pickups")).structuredContent,
    );
    expect(second.taskId).not.toBe(rice.taskId);
    await b.frame.getByRole("button", { name: "Noodle lunch" }).click();
    await b.frame.getByRole("button", { name: "Send choice to chat" }).click();
    await expect(b.frame.getByRole("status")).toContainText(
      "Use the task reference",
    );
    await b.frame.getByText("Task reference", { exact: true }).click();
    await expect(b.frame.locator("details code")).toHaveText(second.taskId);
    const stale = await read(ref.taskId, ref.expectedRevision);
    expect(stale.isError).toBe(true);
    expect(stale.structuredContent).toBeUndefined();
    const noodles = pickupRead.parse(
      (await read(second.taskId)).structuredContent,
    );
    expect(noodles.interaction).toMatchObject({
      status: "answered",
      answer: { label: "Noodle lunch" },
    });
    const secondRef = {
      taskId: noodles.taskId,
      expectedRevision: noodles.revision,
    };
    await expect.poll(b.context).toEqual([
      {
        type: "text",
        text: `Resume with read_pickups(${JSON.stringify(secondRef)}) at revision ${noodles.revision}.`,
      },
    ]);
    const refreshed = pickupRead.parse(
      (await read(rice.taskId)).structuredContent,
    );
    expect(refreshed.interaction).toEqual(rice.interaction);
    expect(refreshed.reservations).toEqual(initial.reservations);
    expect(noodles.reservations).toEqual(initial.reservations);
    expect(sent).toHaveLength(1);
  } finally {
    await Promise.all([otherPage.close(), widget.close(), agent.close()]);
  }
});

test("the second authenticated workflow selects one pickup in its view and resumes the agent's change", async ({
  page,
  baseURL,
}) => {
  const url = new URL("/api/mcp", baseURL);
  const host = await createHost(page, url);
  const frame = host.frame;
  const widget = await connect(url, ownerToken, true);
  const owner = await connect(url, ownerToken);
  const other = await connect(url, otherToken);
  const reader = await connect(url, readOnlyToken, true);
  try {
    const opened = await host.open(widget, "pickups");
    const { interaction } = pickupRead.parse(opened.structuredContent);
    expect(interaction).toMatchObject({
      status: "needs_input",
      options: [{ label: "Noodle lunch" }, { label: "Rice lunch" }],
    });
    await expect(
      frame.getByText(interaction.question, { exact: true }),
    ).toBeVisible();
    expect(opened.content).toContainEqual({
      type: "text",
      text: expect.stringContaining(interaction.question),
    });
    const rice = frame.getByRole("button", { name: "Rice lunch" });
    await rice.click();
    await expect(rice).toHaveAttribute("aria-pressed", "true");
    const read = async (c: Client, taskId?: string) => {
      const response = await c.callTool({
        name: taskId ? "read_pickups" : "open_pickups",
        arguments: taskId ? { taskId } : {},
      });
      const { interaction, ...state } = pickupRead.parse(
        response.structuredContent,
      );
      if (state.selectedId === null) {
        expect(interaction.status).toBe("needs_input");
      } else {
        const selected = state.reservations.find(
          (item) => item.id === state.selectedId,
        )!;
        expect(interaction).toEqual({
          status: "answered",
          question: "Which pickup would you like to change?",
          answer: {
            value: selected.id,
            label: selected.label,
            detail: selected.time,
          },
        });
      }
      expect(response.content).toContainEqual({
        type: "text",
        text: expect.stringContaining(state.taskId),
      });
      return state;
    };
    // The assistant receives a task reference through MCP Apps. It cannot scrape the iframe.
    await expect
      .poll(host.context)
      .toMatchObject({ name: "read_pickups", revision: 1 });
    const hint = taskContext.parse(host.context());
    const { taskId } = hint.arguments;
    expect(hint.arguments).toEqual({ taskId, expectedRevision: 1 });
    const first = await read(owner, taskId),
      otherFirst = await read(other);
    expect(hint.revision).toBe(first.revision);
    expect(
      (await other.callTool({ name: "read_pickups", arguments: { taskId } }))
        .isError,
    ).toBe(true);
    const selected = first.reservations.find((r) => r.id === first.selectedId)!;
    expect(selected.label).toBe("Rice lunch");
    const edit = {
      taskId,
      reservationId: selected.id,
      time: "13:00",
      revision: first.revision,
      operationId: randomUUID(),
    };
    const call = { name: "reschedule_pickup", arguments: edit };
    expect((await reader.callTool(call)).isError).toBe(true);
    expect(
      (
        await other.callTool({
          ...call,
          arguments: { ...edit, revision: otherFirst.revision },
        })
      ).isError,
    ).toBe(true);
    await host.deliver(await owner.callTool(call));
    await expect(frame.getByLabel("Pickup time")).toHaveValue("13:00");
    await host.open(widget, "pickups", { taskId });
    await expect(frame.getByLabel("Pickup time")).toHaveValue("13:00");
    const after = await read(owner, taskId);
    expect(after.reservations).toEqual(
      first.reservations.map((r) =>
        r.id === selected.id ? { ...r, time: "13:00" } : r,
      ),
    );
    expect((await owner.callTool(call)).structuredContent).toEqual(after);
    expect(await read(other, otherFirst.taskId)).toEqual(otherFirst);

    // A second open view changes the selection before the first submits a time.
    const second = await page.context().newPage();
    await second.setViewportSize({ width: 360, height: 760 });
    const otherHost = await createHost(second, url);
    await otherHost.open(widget, "pickups");
    const alternate = otherHost.frame;
    const noodles = alternate.getByRole("button", { name: "Noodle lunch" });
    await noodles.click();
    await expect(noodles).toHaveAttribute("aria-pressed", "true");
    await expect
      .poll(otherHost.context)
      .toMatchObject({ name: "read_pickups", revision: after.revision + 1 });
    const secondId = taskContext.parse(otherHost.context()).arguments.taskId;
    expect(secondId).not.toBe(taskId);
    const fresh = await read(owner, secondId);
    expect(fresh.selectedId).toBe(first.reservations[0]!.id);
    expect((await read(owner)).selectedId).toBeNull();
    await frame.getByLabel("Pickup time").selectOption("12:30");
    await expect(frame.getByRole("alert")).toContainText("changed");
    await expect(frame.getByLabel("Pickup time")).toHaveValue("13:00");
    expect(await read(owner, secondId)).toEqual(fresh);
    await frame.getByRole("button", { name: "Refresh" }).click();
    await expect(frame.getByRole("alert")).toBeHidden();
    await expect(frame.getByLabel("Pickup time")).toHaveValue("13:00");
    await expect(
      frame.getByRole("button", { name: "Rice lunch" }),
    ).toHaveAttribute("aria-pressed", "true");
    const refreshed = await read(owner, taskId);
    await host.deliver(
      await owner.callTool({
        name: call.name,
        arguments: {
          ...edit,
          time: "12:30",
          revision: refreshed.revision,
          operationId: randomUUID(),
        },
      }),
    );
    await expect(frame.getByLabel("Pickup time")).toHaveValue("12:30");
    const saved = await read(owner, taskId);
    expect(saved.selectedId).toBe(selected.id);
    expect(saved.reservations).toEqual(
      after.reservations.map((r) =>
        r.id === selected.id ? { ...r, time: "12:30" } : r,
      ),
    );
    expect((await owner.callTool(call)).structuredContent).toEqual(after);
    expect(await read(owner, taskId)).toEqual(saved);
    await otherHost.open(widget, "pickups", { taskId: secondId });
    await expect(alternate.getByLabel("Pickup time")).toHaveValue("11:30");
    await expect(noodles).toHaveAttribute("aria-pressed", "true");
    expect(
      await alternate.locator("body").evaluate((el) => el.scrollWidth),
    ).toBeLessThanOrEqual(360);
    await otherHost.open(widget, "pickups");
    await expect(noodles).toHaveAttribute("aria-pressed", "false");
    await expect(alternate.getByLabel("Pickup time")).toHaveCount(0);
    expect((await read(owner, secondId)).selectedId).toBe(fresh.selectedId);
    await otherHost.open(widget, "pickups", { taskId });
    await expect(alternate.getByLabel("Pickup time")).toHaveValue("12:30");
    await expect(
      alternate.getByRole("button", { name: "Rice lunch" }),
    ).toHaveAttribute("aria-pressed", "true");
    await second.close();
    await host.open(reader, "pickups", { taskId });
    await frame.getByRole("button", { name: "Noodle lunch" }).click();
    await expect(frame.getByRole("alert")).toContainText("not authorized");
    expect(await read(owner, taskId)).toEqual(saved);
  } finally {
    await Promise.all([
      widget.close(),
      owner.close(),
      other.close(),
      reader.close(),
    ]);
  }
});

test("widget and agent edit the same authorized, resumable draft through MCP Apps", async ({
  page,
  request,
  baseURL,
}) => {
  const url = new URL("/api/mcp", baseURL);
  const host = await createHost(page, url);
  const widget = await connect(url, ownerToken, true);
  const owner = await connect(url, ownerToken);
  const other = await connect(url, otherToken);
  const reader = await connect(url, readOnlyToken);
  try {
    await host.open(widget, "lunch");
    const cart = host.frame;
    await expect(cart.getByText("£8.80", { exact: true })).toBeVisible();
    await cart.getByRole("button", { name: "Add a portion" }).click();
    await expect(cart.getByText("£15.60", { exact: true })).toBeVisible();
    const draft = await owner.callTool({ name: "read_cart", arguments: {} });
    expect(
      (await owner.callTool({ name: "open_cart", arguments: {} }))
        .structuredContent,
    ).toEqual(draft.structuredContent);
    expect(draft.content).toContainEqual({
      type: "text",
      text: expect.stringContaining("£15.60"),
    });
    const { portions, revision } = cartSnapshotSchema.parse(
      draft.structuredContent,
    );
    const changed = await owner.callTool({
      name: "update_cart",
      arguments: {
        portions,
        revision,
        drink: true,
        operationId: randomUUID(),
      },
    });
    expect(changed.content).toContainEqual({
      type: "text",
      text: expect.stringContaining("£17.10"),
    });
    await host.deliver(changed);
    await expect(cart.getByText("£17.10", { exact: true })).toBeVisible();
    await expect(
      cart.getByRole("checkbox", { name: /Add a drink/ }),
    ).toBeChecked();
    await host.open(widget, "lunch");
    await expect(cart.getByText("Saved draft · revision 2")).toBeVisible();
    await expect(cart.getByText("£17.10", { exact: true })).toBeVisible();
    expect((await request.post("/api/mcp", { data: {} })).status()).toBe(401);
    expect(
      (
        await request.post("/api/mcp", {
          headers: {
            Authorization: `Bearer ${ownerToken}`,
            Origin: "https://unrelated.example",
          },
          data: {},
        })
      ).status(),
    ).toBe(403);
    const result = await other.callTool({ name: "open_cart", arguments: {} });
    expect(cartSnapshotSchema.parse(result.structuredContent).totalPence).toBe(
      880,
    );
    const edit = {
      operationId: randomUUID(),
      revision: 2,
      portions: 1,
      drink: true,
    };
    const unauthorized = await reader.callTool({
      name: "update_cart",
      arguments: edit,
    });
    expect(unauthorized.isError).toBe(true);
    const saved = await owner.callTool({
      name: "update_cart",
      arguments: edit,
    });
    const replayed = await owner.callTool({
      name: "update_cart",
      arguments: edit,
    });
    expect(cartSnapshotSchema.parse(saved.structuredContent).revision).toBe(3);
    expect(replayed.structuredContent).toEqual(saved.structuredContent);
    expect(
      (
        await owner.callTool({
          name: "update_cart",
          arguments: { ...edit, operationId: randomUUID() },
        })
      ).isError,
    ).toBe(true);

    const manifest = await (await request.get("/api/profile")).json();
    expect(manifest.entries.lunch.state.resume).toBe("read_cart");
    expect(manifest.entries.pickups.state.resume).toBe("read_pickups");
    expect(manifest.entries.lunch.fallback).toBe("text");
    expect(
      (await owner.callTool({ name: "open_cart", arguments: {} })).content,
    ).toContainEqual({
      type: "text",
      text: "Your draft has 1 portion and a drink. The total is £10.30 including delivery.",
    });
  } finally {
    await Promise.all([
      widget.close(),
      owner.close(),
      other.close(),
      reader.close(),
    ]);
  }
});

test("the starter only serves its API routes", async ({ request }) => {
  for (const path of ["/", "/preview", "/sandbox"])
    expect((await request.get(path)).status(), path).toBe(404);
});

// Run the same contract against the packed Rust and Next.js consumers.
test("the running MCP catalog matches the app definition", async ({
  baseURL,
  request,
}) => {
  const app = createApp(nodeRuntime(":memory:"));
  const { profile } = app;
  expect(await (await request.get("/api/profile")).json()).toEqual(profile);
  const client = await connect(new URL("/api/mcp", baseURL), ownerToken, true);
  try {
    expect(client.getInstructions()).toBe(app.instructions);
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual(
      Object.keys(profile.actions).sort(),
    );
    for (const tool of tools) {
      const action = profile.actions[tool.name]!;
      expect(tool.description).toBe(action.description);
      expect(tool.inputSchema).toEqual(action.inputSchema);
      expect(tool.outputSchema).toEqual(action.outputSchema);
      expect(tool.annotations?.readOnlyHint).toBe(action.effect === "read");
    }
    const { resources } = await client.listResources();
    expect(resources).toHaveLength(Object.keys(profile.views).length);
    for (const entry of Object.values(profile.entries)) {
      const uri = `ui://${profile.id}/${entry.view}.html`;
      expect(resources).toContainEqual(
        expect.objectContaining({
          uri,
          name: entry.view,
          title: profile.views[entry.view]!.title,
          mimeType: "text/html;profile=mcp-app",
        }),
      );
      const launch = tools.find((tool) => tool.name === entry.launch);
      expect(launch?._meta?.ui).toMatchObject({ resourceUri: uri });
    }
  } finally {
    await client.close();
  }
});

test("the host can offer a text answer, an editor and an app-only choice", async ({
  baseURL,
  request,
}) => {
  const endpoint = new URL("/api/mcp", baseURL);
  expect((await request.post(endpoint.toString(), { data: {} })).status()).toBe(
    401,
  );
  expect(
    (
      await request.post(endpoint.toString(), {
        headers: { Origin: "https://untrusted.invalid" },
        data: {},
      })
    ).status(),
  ).toBe(403);
  const owner = await connect(endpoint, ownerToken, true);
  try {
    const { tools } = await owner.listTools();
    const ui = (name: string) =>
      tools.find((tool) => tool.name === name)?._meta?.ui;
    expect(ui("read_cart")).toEqual({ visibility: ["model"] });
    expect(ui("open_cart")).toMatchObject({
      resourceUri: "ui://example.lunch/cart.html",
    });
    expect(owner.getInstructions()).toContain("read_pickups");
    expect(ui("read_pickups")).toEqual({ visibility: ["model"] });
    expect(ui("select_pickup")).toEqual({ visibility: ["app"] });
    expect(ui("reschedule_pickup")).toBeUndefined();
    const missingReference = await owner.callTool({
      name: "read_pickups",
      arguments: {},
    });
    expect(missingReference.isError).toBe(true);
    const invalid = await owner.callTool({
      name: "read_cart",
      arguments: { id: "someone-else", approved: true },
    });
    expect(invalid.isError).toBe(true);
  } finally {
    await owner.close();
  }
});
