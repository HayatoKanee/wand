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

test("a generated choice survives a lost reply and pins the answer to one task revision", async ({
  page,
  baseURL,
}) => {
  const url = new URL("/api/mcp", baseURL);
  const widget = await connect(url, owner, true);
  const assistant = await connect(url, owner);
  const stranger = await connect(url, other, true);
  const viewer = await connect(url, reader, true);
  const attempts: unknown[] = [];
  const messages: string[] = [];
  try {
    const host = await createHost(
      page,
      url,
      (name, args, result) => {
        if (name !== "select_parts" || result.isError) return;
        attempts.push(args);
        if (attempts.length === 1) throw new Error("Interrupted after commit");
      },
      {
        message: (text) => {
          messages.push(text);
          return true;
        },
      },
    );
    const first = await host.open(widget, "parts");
    const reference = z.object({ taskId: z.uuidv4() });
    const { taskId } = reference.parse(first.structuredContent);
    expect(first.structuredContent).toMatchObject({
      revision: 0,
      interaction: { status: "needs_input" },
    });
    const otherTask = await assistant.callTool({
      name: "open_parts",
      arguments: {},
    });
    const otherId = reference.parse(otherTask.structuredContent).taskId;
    expect(otherId).not.toBe(taskId);
    const read = {
      name: "read_parts",
      arguments: { taskId, expectedRevision: 1 },
    };
    const change = {
      name: "select_parts",
      arguments: {
        taskId,
        revision: 0,
        operationId: randomUUID(),
        value: "base",
      },
    };
    expect(
      (await stranger.callTool({ name: "read_parts", arguments: { taskId } }))
        .isError,
    ).toBe(true);
    for (const user of [viewer, stranger])
      expect((await user.callTool(change)).isError).toBe(true);
    expect(
      (
        await widget.callTool({
          ...change,
          arguments: { ...change.arguments, value: "missing" },
        })
      ).isError,
    ).toBe(true);
    const base = host.frame.getByRole("button", { name: "Base" });
    const send = host.frame.getByRole("button", {
      name: "Send choice to chat",
    });
    await expect(send).toBeHidden();
    await base.click();
    await expect(host.frame.getByRole("alert")).toContainText(
      "Could not confirm",
    );
    await expect(base).toHaveAttribute("aria-pressed", "false");
    await base.press("Enter");
    await expect(base).toHaveAttribute("aria-pressed", "true");
    expect(attempts).toHaveLength(2);
    expect(attempts[1]).toEqual(attempts[0]);
    await expect.poll(() => host.context()).toEqual({ ...read, revision: 1 });
    expect(messages).toEqual([]);
    await send.click();
    await expect(host.frame.getByRole("status")).toContainText("Choice sent");
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain(
      `read_parts(${JSON.stringify(read.arguments)})`,
    );
    expect(messages[0]).not.toMatch(/Base|Lower support|select_parts/);
    expect((await assistant.callTool(read)).structuredContent).toMatchObject({
      taskId,
      revision: 1,
      interaction: {
        status: "answered",
        answer: { value: "base", label: "Base" },
      },
    });
    expect((await widget.callTool(change)).isError).toBe(true);
    const shade = host.frame.getByRole("button", { name: "Shade" });
    await shade.click();
    await expect(shade).toHaveAttribute("aria-pressed", "true");
    const stale = await assistant.callTool(read);
    expect(stale.isError).toBe(true);
    expect(stale.content[0]).toMatchObject({
      text: expect.stringContaining("changed"),
    });
    const reopened = await host.open(widget, "parts", { taskId });
    expect(reopened.structuredContent).toMatchObject({
      revision: 2,
      selected: "Top piece",
    });
    await expect(
      host.frame.getByRole("button", { name: "Shade" }),
    ).toHaveAttribute("aria-pressed", "true");
    const untouched = await assistant.callTool({
      name: "read_parts",
      arguments: { taskId: otherId },
    });
    expect(untouched.structuredContent).toEqual(otherTask.structuredContent);
  } finally {
    await Promise.all(
      [widget, assistant, stranger, viewer].map((client) => client.close()),
    );
  }
});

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
    const size = frame.getByLabel("Size (mm)");
    await expect(size).toHaveAttribute("min", "1");
    await expect(size).toHaveAttribute("max", "50");
    const save = frame.getByRole("button", { name: "Save changes" });
    for (const value of ["1.5", "51"]) {
      await size.fill(value);
      await save.click();
      await expect(frame.locator("input:invalid")).toHaveCount(1);
      expect(calls).toHaveLength(0);
    }
    await size.fill("9");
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
    await expect(host.frame.getByRole("alert")).toContainText(
      "Draft name · Saved Newer · Draft Pending",
    );
    await expect(name).toHaveValue("Pending");
    await expect(name).toBeDisabled();
    await expect(
      host.frame.getByRole("button", { name: "Save changes" }),
    ).toHaveCount(0);
    await expect(
      host.frame.getByRole("status", { includeHidden: true }),
    ).toBeEmpty();
    await host.deliver(first);
    await expect(name).toHaveValue("Pending");
    await host.frame
      .getByRole("button", { name: "Discard draft and load saved values" })
      .click();
    await expect(name).toHaveValue("Newer");
    await expect(host.frame.getByRole("status")).toContainText(
      "Draft discarded.",
    );
    await expect(host.frame.getByRole("alert")).toHaveCount(0);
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
    await expect(frame.getByRole("status")).toContainText(
      "Selected Top piece. This part is read-only.",
    );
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
  const model = z.object({ glb: z.string() });
  const loads: unknown[] = [];
  try {
    const host = await createHost(page, url, (name, args, result) => {
      if (name === "load_shape") {
        const { glb } = model.parse(result.structuredContent);
        loads.push({ args, length: glb.length });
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
    const base = host.frame.getByRole("button", { name: "base", exact: true });
    await expect(base).toBeEnabled();
    const load = { args: { taskId, revision: 0 }, length: 4 * 1024 * 1024 };
    expect(loads).toEqual([load, load]);

    await base.press("Enter");
    await expect
      .poll(() => host.context())
      .toEqual({ name: "read_shape", arguments: { taskId }, revision: 1 });
    await expect(base).toHaveAttribute("aria-pressed", "true");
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
    await expect(host.frame.getByRole("status")).toContainText(
      "Use the task reference",
    );
    await host.frame.getByText("Task reference", { exact: true }).click();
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
test("the original draft stays local until the person accepts a newer saved model", async ({
  page,
  baseURL,
}) => {
  const url = new URL("/api/mcp", baseURL);
  const client = await connect(url, owner, true);
  const agent = await connect(url, owner);
  const writes: string[] = [];
  try {
    const host = await createHost(
      page,
      url,
      (name) => {
        if (name.startsWith("save_") || name.startsWith("select_"))
          writes.push(name);
      },
      { message: () => true },
    );
    const { frame } = host;
    const initial = await host.open(client, "shape");
    const taskId = saved.parse(initial.structuredContent).taskId;
    const size = frame.getByLabel("Size (mm)");
    const status = frame.getByRole("status");
    const alert = frame.getByRole("alert");
    await frame.getByRole("button", { name: "base", exact: true }).click();
    await expect(status).toContainText("Selected base.");
    await size.fill("12");
    await expect(status).toContainText("Save or discard");
    const input = {
      taskId,
      part: "base",
      revision: 1,
      operationId: randomUUID(),
      values: { ...defaults, size: 9 },
    };
    const result = await agent.callTool({
      name: "save_shape",
      arguments: input,
    });
    const update = saved.parse(result.structuredContent);
    expect(update.revision).toBe(2);
    const read = async () =>
      saved.parse(
        (await agent.callTool({ name: "read_shape", arguments: { taskId } }))
          .structuredContent,
      );
    expect(await read()).toEqual(update);
    await expect(size).toHaveValue("12");
    await host.deliver(result);
    await expect(alert).toContainText("Size (mm) · Saved 9 · Draft 12");
    await expect(alert).not.toContainText("Draft name");
    await expect(size).toHaveValue("12");
    await expect(size).toBeDisabled();
    await expect(
      frame.getByRole("status", { includeHidden: true }),
    ).toBeEmpty();
    await expect(
      frame.getByRole("button", { name: "Explain my saved choices" }),
    ).toBeDisabled();
    await expect(
      frame.getByRole("button", { name: "Save changes" }),
    ).toHaveCount(0);
    await expect(
      frame.getByRole("button", { name: "Top piece", exact: true }),
    ).toBeDisabled();
    await frame.getByRole("button", { name: "Refresh" }).click();
    await expect(frame.locator("main")).toHaveAttribute("aria-busy", "false");
    await expect(size).toHaveValue("12");
    await frame
      .getByRole("button", { name: "Discard draft and load saved values" })
      .click();
    await expect(size).toHaveValue("9");
    await expect(size).toBeEnabled();
    await expect(status).toContainText("Draft discarded.");
    expect(
      (await agent.callTool({ name: "save_shape", arguments: input }))
        .structuredContent,
    ).toEqual(update);
    expect(await read()).toEqual(update);
    expect(writes).toEqual(["select_shape"]);
    await host.open(client, "shape", { taskId });
    await expect(size).toHaveValue("9");
  } finally {
    await Promise.all([client.close(), agent.close()]);
  }
});

test("a different part at the same revision cannot inherit a draft", async ({
  page,
  baseURL,
}) => {
  const url = new URL("/api/mcp", baseURL);
  const client = await connect(url, owner, true);
  try {
    const host = await createHost(page, url);
    const { frame } = host;
    const opened = await host.open(client, "shape");
    const { taskId } = saved.parse(opened.structuredContent);
    await frame.getByRole("button", { name: "base", exact: true }).click();
    const size = frame.getByLabel("Size (mm)");
    await size.fill("7");
    const current = await client.callTool({
      name: "read_shape",
      arguments: { taskId },
    });
    const base = saved.parse(current.structuredContent);
    expect(base.selectedPart).toBe("base");
    // The host reports a different target without advancing the revision.
    await host.deliver({
      ...current,
      structuredContent: {
        ...base,
        selectedPart: "Top piece",
        values: null,
      },
    });
    await expect(frame.getByRole("alert")).toContainText("Your draft for base");
    await expect(size).toBeDisabled();
    await expect(
      frame.getByRole("button", { name: "Save changes" }),
    ).toHaveCount(0);
    await frame.getByRole("button", { name: "Refresh" }).click();
    await expect(size).toBeEnabled();
    await expect(size).toHaveValue("7");
    await expect(
      frame.getByRole("button", { name: "Save changes" }),
    ).toBeEnabled();
  } finally {
    await client.close();
  }
});

test("a changed selection cannot attach a pending draft to another part", async ({
  page,
  baseURL,
}) => {
  const url = new URL("/api/mcp", baseURL);
  const client = await connect(url, owner, true);
  const second = await connect(url, owner, true);
  try {
    const host = await createHost(page, url);
    const { frame } = host;
    const taskId = saved.parse(
      (await host.open(client, "shape")).structuredContent,
    ).taskId;
    const size = frame.getByLabel("Size (mm)");
    await frame.getByRole("button", { name: "base", exact: true }).click();
    await size.fill("7");
    const choice = await second.callTool({
      name: "select_shape",
      arguments: {
        taskId,
        revision: 1,
        operationId: randomUUID(),
        part: "Top piece",
      },
    });
    await host.deliver(choice);
    await expect(frame.getByRole("alert")).toContainText(
      "Your draft for base has not been saved.",
    );
    await expect(size).toHaveValue("7");
    await expect(size).toBeDisabled();
    await frame.getByRole("button", { name: "Discard changes" }).click();
    await expect(size).toBeHidden();
    await expect(frame.getByRole("status")).toContainText(
      "Selected Top piece. This part is read-only.",
    );
    await frame.getByRole("button", { name: "base", exact: true }).click();
    await expect(size).toHaveValue("18");
  } finally {
    await Promise.all([client.close(), second.close()]);
  }
});
