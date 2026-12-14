import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { cartSnapshotSchema } from "../examples/lunch/src/cart/contract.ts";
import { pickupState } from "../examples/lunch/src/pickup/contract.ts";

const ownerToken = process.env.WAND_TEST_TOKEN!;
const otherToken = process.env.WAND_TEST_OTHER_TOKEN!;
const readOnlyToken = process.env.WAND_TEST_READER_TOKEN!;

test("the second authenticated workflow selects one pickup in its view and resumes the agent's change", async ({
  page,
  baseURL,
}) => {
  await page.goto("/preview");
  await page.getByLabel("Entry point").selectOption("pickups");
  await page.getByLabel("Local access token").fill(ownerToken);
  await page.getByRole("button", { name: "Manage pickups" }).click();
  const frame = page.frameLocator("iframe").frameLocator("iframe");
  await frame.getByRole("button", { name: "Rice lunch" }).click();
  await expect(
    frame.getByRole("button", { name: "Rice lunch" }),
  ).toHaveAttribute("aria-pressed", "true");
  const owner = await connect(baseURL!, ownerToken),
    other = await connect(baseURL!, otherToken),
    reader = await connect(baseURL!, readOnlyToken);
  try {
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
    await expect(
      page.getByText("Context received", { exact: false }),
    ).toBeVisible();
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
    await page.getByText("Inspect and call actions").click();
    await page.getByText("Last structured result").click();
    await expect(page.locator("details details pre").first()).toContainText(
      `"selectedId": "${selected.id}"`,
    );
    await page.getByLabel("Agent action").selectOption(call.name);
    await page
      .getByRole("textbox", { name: "Arguments", exact: true })
      .fill(JSON.stringify(edit));
    await page.getByRole("button", { name: "Call as agent" }).click();
    await expect(frame.getByLabel("Pickup time")).toHaveValue("13:00");
    await page.getByRole("button", { name: "Reopen view" }).click();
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
    await second.goto("/preview");
    await second.getByLabel("Entry point").selectOption("pickups");
    await second.getByLabel("Local access token").fill(ownerToken);
    await second.getByRole("button", { name: "Manage pickups" }).click();
    const alternate = second.frameLocator("iframe").frameLocator("iframe");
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
    // The preview derives this assistant call from the same task, with no manual IDs.
    const assistant = page.getByRole("region", { name: "Simulate assistant" });
    await assistant.getByRole("button", { name: "12:30" }).click();
    await expect(frame.getByLabel("Pickup time")).toHaveValue("12:30");
    await expect(assistant.getByRole("listitem").nth(1)).toContainText(
      "reschedule_pickup",
    );
    const saved = await read(owner, taskId);
    expect(saved.selectedId).toBe(selected.id);
    expect(saved.reservations).toEqual(
      after.reservations.map((r) =>
        r.id === selected.id ? { ...r, time: "12:30" } : r,
      ),
    );
    expect((await owner.callTool(call)).structuredContent).toEqual(after);
    expect(await read(owner, taskId)).toEqual(saved);
    await second.getByRole("button", { name: "Reopen view" }).click();
    await expect(alternate.getByLabel("Pickup time")).toHaveValue("11:30");
    await expect(noodles).toHaveAttribute("aria-pressed", "true");
    expect(
      await second.locator("body").evaluate((el) => el.scrollWidth),
    ).toBeLessThanOrEqual(360);
    await second.getByRole("button", { name: "New task" }).click();
    await expect(noodles).toHaveAttribute("aria-pressed", "false");
    await expect(alternate.getByLabel("Pickup time")).toHaveCount(0);
    expect((await read(owner, secondId)).selectedId).toBe(fresh.selectedId);
    await second.reload();
    await second.getByLabel("Entry point").selectOption("pickups");
    await second.getByLabel("Local access token").fill(ownerToken);
    await second.getByLabel("Task reference (optional)").fill(taskId);
    await second.getByRole("button", { name: "Manage pickups" }).click();
    await expect(alternate.getByLabel("Pickup time")).toHaveValue("12:30");
    await expect(
      alternate.getByRole("button", { name: "Rice lunch" }),
    ).toHaveAttribute("aria-pressed", "true");
    await second.close();
    await page.reload();
    await page.getByLabel("Entry point").selectOption("pickups");
    await page.getByLabel("Local access token").fill(readOnlyToken);
    await page.getByRole("button", { name: "Manage pickups" }).click();
    await frame.getByRole("button", { name: "Noodle lunch" }).click();
    await expect(frame.getByRole("alert")).toContainText("not authorized");
    expect(await read(owner, taskId)).toEqual(saved);
  } finally {
    await Promise.all([owner.close(), other.close(), reader.close()]);
  }
});

async function connect(url: string, token: string) {
  const client = new Client({ name: "wand-conformance", version: "0.1.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL("/api/mcp", url), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  );
  return client;
}

test("widget and agent edit the same authorized, resumable draft through MCP Apps", async ({
  page,
  request,
  baseURL,
}) => {
  await page.goto("/");
  await page.getByLabel("Local access token").fill(ownerToken);
  await page.getByRole("button", { name: "Open cart", exact: true }).click();
  const cart = page
    .frameLocator('iframe[title="Lunch cart sandbox"]')
    .frameLocator('iframe[title="Lunch cart widget"]');
  await expect(cart.getByText("£8.80", { exact: true })).toBeVisible();
  await cart.getByRole("button", { name: "Add a portion" }).click();
  await expect(cart.getByText("£15.60", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Read cart as agent" }).click();
  await expect(page.getByRole("listitem").last()).toContainText(
    /Agent.*open_cart.*£15\.60/,
  );
  await page.getByRole("button", { name: "Add a drink as agent" }).click();
  await expect(page.getByRole("listitem").last()).toContainText(
    /Agent.*update_cart.*£17\.10/,
  );
  await expect(cart.getByText("£17.10", { exact: true })).toBeVisible();
  await expect(
    cart.getByRole("checkbox", { name: /Add a drink/ }),
  ).toBeChecked();

  await page.getByRole("button", { name: "Reopen cart" }).click();
  await expect(cart.getByText("£17.10", { exact: true })).toBeVisible();
  await expect(cart.getByText("Saved draft · revision 2")).toBeVisible();
  await page.reload();
  await page.getByLabel("Local access token").fill(ownerToken);
  await page.getByRole("button", { name: "Open cart", exact: true }).click();
  await expect(cart.getByText("Saved draft · revision 2")).toBeVisible();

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

  const owner = await connect(baseURL!, ownerToken);
  const other = await connect(baseURL!, otherToken);
  const reader = await connect(baseURL!, readOnlyToken);
  try {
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
    await Promise.all([owner.close(), other.close(), reader.close()]);
  }
});
