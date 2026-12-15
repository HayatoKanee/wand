import { z } from "zod";
import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import { connect, createHost } from "./host.ts";
import { taskContext } from "../packages/wand/dist/task.js";

const owner = process.env.WAND_TEST_TOKEN!;
const other = process.env.WAND_TEST_OTHER_TOKEN!;
const reader = process.env.WAND_TEST_READER_TOKEN!;
const saved = z.object({
  taskId: z.uuidv4(),
  revision: z.int(),
  summary: z.string(),
  selectedPart: z.string().nullable().optional(),
  values: z.record(z.string(), z.unknown()).nullable(),
});
const defaults = { name: "Lamp", size: 18, finish: "matte", lit: false };

test("a form submits once, recovers a lost reply and asks the host only on a click", async ({
  page,
  baseURL,
}) => {
  const url = new URL("/api/mcp", baseURL);
  const client = await connect(url, owner, true);
  const text = await connect(url, owner);
  const calls: unknown[] = [];
  const messages: string[] = [];
  try {
    const host = await createHost(
      page,
      url,
      (name, args, result) => {
        if (name === "save_draft" && !result.isError) {
          calls.push(args);
          if (calls.length === 1) throw new Error("Interrupted after commit");
        }
      },
      {
        message: (message) => {
          messages.push(message);
          return true;
        },
      },
    );
    const frame = host.frame;
    const initial = await host.open(client, "draft");
    const taskId = saved.parse(initial.structuredContent).taskId;
    await frame.getByLabel("Draft name").fill("Desk");
    await frame.getByLabel("Size (mm)").fill("51");
    const save = frame.getByRole("button", { name: "Save changes" });
    await save.click();
    await expect(frame.locator("input:invalid")).toHaveCount(1);
    expect(calls).toHaveLength(0);
    await frame.getByLabel("Size (mm)").fill("9");
    await frame.getByLabel("Finish").selectOption("brushed");
    await frame.getByLabel("Light on").check();
    expect(calls).toHaveLength(0);
    await save.click();
    await expect(frame.getByRole("alert")).toContainText(/retry|Interrupted/i);
    await save.click();
    await expect(frame.getByText("Desk · 9 mm · brushed · on")).toBeVisible();
    expect(calls).toHaveLength(2);
    expect(calls[0]).toEqual(calls[1]);
    await expect
      .poll(() => host.context())
      .toEqual({ name: "read_draft", arguments: { taskId }, revision: 1 });
    const resumed = await text.callTool({
      name: "read_draft",
      arguments: { taskId },
    });
    expect(saved.parse(resumed.structuredContent).revision).toBe(1);
    expect(resumed.content[0]).toMatchObject({
      text: "Desk · 9 mm · brushed · on",
    });
    expect(messages).toEqual([]);
    await frame
      .getByRole("button", { name: "Explain my saved choices" })
      .click();
    await expect(frame.getByRole("status")).toContainText("requested");
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain(`read_draft({"taskId":"${taskId}"})`);
    expect(messages[0]).not.toMatch(/brushed|Desk|save_draft/);
    expect(calls).toHaveLength(2);
  } finally {
    await Promise.all([client.close(), text.close()]);
  }
});

test("a newer assistant revision preserves unsent values and blocks a stale submit", async ({
  page,
  baseURL,
}) => {
  const url = new URL("/api/mcp", baseURL);
  const client = await connect(url, owner, true);
  const agent = await connect(url, owner);
  const calls: string[] = [];
  try {
    const host = await createHost(page, url, (name) => calls.push(name), {
      context: "text",
    });
    const first = await host.open(client, "draft");
    const taskId = saved.parse(first.structuredContent).taskId;
    const name = host.frame.getByLabel("Draft name");
    await name.fill("Pending");
    await expect(
      host.frame.getByRole("button", { name: "Explain my saved choices" }),
    ).toHaveCount(0);
    const updated = await agent.callTool({
      name: "save_draft",
      arguments: {
        taskId,
        revision: 0,
        operationId: randomUUID(),
        values: { ...defaults, name: "Newer" },
      },
    });
    await host.deliver(updated);
    await expect(host.frame.getByRole("alert")).toContainText("older revision");
    await expect(name).toHaveValue("Pending");
    await expect(
      host.frame.getByRole("button", { name: "Save changes" }),
    ).toBeDisabled();
    await host.deliver(first);
    await expect(name).toHaveValue("Pending");
    await host.frame.getByRole("button", { name: "Load saved values" }).click();
    await expect(name).toHaveValue("Newer");
    await expect
      .poll(() => host.context())
      .toEqual([
        {
          type: "text",
          text: `Resume with read_draft({"taskId":"${taskId}"}) at revision 1.`,
        },
      ]);
    expect(calls).toEqual([]);
  } finally {
    await Promise.all([client.close(), agent.close()]);
  }
});

test("named model parts share a task, the assistant reads the selection, geometry stays in the view", async ({
  page,
  baseURL,
}) => {
  const url = new URL("/api/mcp", baseURL);
  const client = await connect(url, owner, true);
  const agent = await connect(url, owner);
  const otherClient = await connect(url, other);
  const restricted = await connect(url, reader);
  try {
    const host = await createHost(page, url);
    const frame = host.frame;
    const first = await host.open(client, "shape");
    const taskId = saved.parse(first.structuredContent).taskId;
    expect(first.structuredContent).not.toHaveProperty("glb");
    expect(saved.parse(first.structuredContent).values).toBeNull();
    await expect(frame.getByLabel("Size (mm)")).toBeHidden();
    await frame.getByRole("button", { name: "Top piece", exact: true }).click();
    await expect.poll(() => taskContext.parse(host.context()).revision).toBe(1);
    const read = () =>
      agent.callTool({ name: "read_shape", arguments: { taskId } });
    const selected = await read();
    expect(saved.parse(selected.structuredContent).selectedPart).toBe(
      "Top piece",
    );
    expect(saved.parse(selected.structuredContent).values).toBeNull();
    await frame.getByRole("button", { name: "base", exact: true }).click();
    await expect
      .poll(() => host.context())
      .toEqual({ name: "read_shape", arguments: { taskId }, revision: 2 });
    await expect(frame.getByLabel("Size (mm)")).toBeEnabled();
    await frame.getByLabel("Size (mm)").fill("12");
    await expect(
      frame.getByRole("button", { name: "Top piece", exact: true }),
    ).toBeDisabled();
    await frame.getByRole("button", { name: "Discard changes" }).click();
    await expect(frame.getByLabel("Size (mm)")).toHaveValue("18");
    const current = await read();
    expect(saved.parse(current.structuredContent).selectedPart).toBe("base");
    const args = {
      taskId,
      revision: 2,
      part: "base",
      operationId: randomUUID(),
      values: { ...defaults, size: 9 },
    };
    const load = { name: "load_shape", arguments: { taskId, revision: 2 } };
    expect((await otherClient.callTool(load)).isError).toBe(true);
    expect(
      (await restricted.callTool({ name: "save_shape", arguments: args }))
        .isError,
    ).toBe(true);
    const result = await agent.callTool({
      name: "save_shape",
      arguments: args,
    });
    expect(result.structuredContent).toEqual({
      ...saved.parse(current.structuredContent),
      revision: 3,
      summary: "Lamp · 9 mm · matte · off",
      values: args.values,
    });
    await host.deliver(result);
    await expect(frame.getByLabel("Size (mm)")).toHaveValue("9");
    await expect(
      frame.getByRole("button", { name: "base", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    expect((await client.callTool(load)).isError).toBe(true);
    const second = await host.open(client, "shape");
    expect(saved.parse(second.structuredContent).selectedPart).toBeNull();
    expect(saved.parse(second.structuredContent).taskId).not.toBe(taskId);
    await host.open(client, "shape", { taskId });
    await expect(frame.getByLabel("Size (mm)")).toHaveValue("9");
  } finally {
    await Promise.all([
      client.close(),
      agent.close(),
      otherClient.close(),
      restricted.close(),
    ]);
  }
});

test("a failed model load leaves the summary available and refresh recovers the same task", async ({
  page,
  baseURL,
}) => {
  const url = new URL("/api/mcp", baseURL);
  const client = await connect(url, owner, true);
  const loads: unknown[] = [];
  try {
    const host = await createHost(page, url, (name, args, result) => {
      if (name === "load_shape") {
        loads.push(args);
        if (loads.length === 1) result.structuredContent = { glb: "invalid" };
      }
    });
    const initial = await host.open(client, "shape");
    const taskId = saved.parse(initial.structuredContent).taskId;
    await expect(host.frame.getByRole("alert")).toContainText(
      "Model unavailable",
    );
    await expect(
      host.frame.getByText("Lamp · 18 mm · matte · off"),
    ).toBeVisible();
    await host.frame.getByRole("button", { name: "Refresh" }).click();
    await expect(
      host.frame.getByRole("button", { name: "base", exact: true }),
    ).toBeEnabled();
    expect(loads).toEqual([
      { taskId, revision: 0 },
      { taskId, revision: 0 },
    ]);
  } finally {
    await client.close();
  }
});

test("a host without context updates can use the visible reference and a text read", async ({
  page,
  baseURL,
}) => {
  const url = new URL("/api/mcp", baseURL);
  const client = await connect(url, owner, true);
  const agent = await connect(url, owner);
  try {
    const host = await createHost(page, url, undefined, {
      context: "none",
      message: () => false,
    });
    const initial = await host.open(client, "draft");
    await host.frame.getByText("Task reference").click();
    const taskId = await host.frame.locator("code").innerText();
    expect(taskId).toBe(saved.parse(initial.structuredContent).taskId);
    await host.frame
      .getByRole("button", { name: "Explain my saved choices" })
      .click();
    await expect(host.frame.getByRole("status")).toContainText(
      "could not send",
    );
    expect(host.context()).toBeUndefined();
    const result = await agent.callTool({
      name: "read_draft",
      arguments: { taskId },
    });
    expect(result.content[0]).toMatchObject({
      text: "Lamp · 18 mm · matte · off",
    });
  } finally {
    await Promise.all([client.close(), agent.close()]);
  }
});
