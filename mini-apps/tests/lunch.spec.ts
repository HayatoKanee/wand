import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Client } from "@modelcontextprotocol/client";
import { connect, createHost } from "./host.ts";
import { cartSnapshotSchema } from "../examples/lunch/src/cart/contract.ts";
import { pickupState } from "../examples/lunch/src/pickup/contract.ts";

const ownerToken = process.env.WAND_TEST_TOKEN!;
const otherToken = process.env.WAND_TEST_OTHER_TOKEN!;
const readOnlyToken = process.env.WAND_TEST_READER_TOKEN!;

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
    await host.open(widget, "pickups");
    const rice = frame.getByRole("button", { name: "Rice lunch" });
    await rice.click();
    await expect(rice).toHaveAttribute("aria-pressed", "true");
    const read = async (c: Client, taskId?: string) => {
      const response = await c.callTool({
        name: "open_pickups",
        arguments: taskId ? { taskId } : {},
      });
      const state = pickupState.parse(response.structuredContent);
      expect(response.content).toContainEqual({
        type: "text",
        text: expect.stringContaining(state.taskId),
      });
      return state;
    };
    await frame.getByText("Task reference").click();
    const taskId = await frame.locator("details code").innerText();
    const first = await read(owner, taskId),
      otherFirst = await read(other);
    await expect.poll(host.context).toEqual({
      name: "open_pickups",
      arguments: { taskId },
      revision: first.revision,
    });
    expect(
      (await other.callTool({ name: "open_pickups", arguments: { taskId } }))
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
    await alternate.getByText("Task reference").click();
    const secondId = await alternate.locator("details code").innerText();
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
    const draft = await owner.callTool({ name: "open_cart", arguments: {} });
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
    expect(manifest.entries.lunch.state.resume).toBe("open_cart");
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
