import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { connectTask } from "../dist/task-controller.js";
import {
  defineTask,
  Select,
  taskFields,
  taskEditFields,
} from "../dist/task.js";

const option = z.enum(["a", "b"]);
const task = defineTask({
  name: "selection",
  title: "Selection",
  launch: "read",
  state: z.strictObject({ ...taskFields, option }),
  actions: { select: z.strictObject({ ...taskEditFields, option }) },
  view: ({ state }) =>
    Select({
      title: "Choice",
      value: state.option,
      options: option.options,
      onSelect: "select",
      input: (option) => ({ option }),
    }),
});
const first = { taskId: crypto.randomUUID(), revision: 0, option: "a" };
const next = { ...first, revision: 1, option: "b" };

// An in-memory host exercises task lifetimes without a browser or MCP transport.
async function mount(
  t,
  call = () => assert.fail("unexpected host call"),
  overrides = {},
  definition = task,
) {
  let events;
  const frames = [];
  const commands = [];
  const refs = [];
  let closes = 0;
  const controller = connectTask(
    definition,
    {
      async connect(handlers) {
        events = handlers;
      },
      async call(command) {
        commands.push(command);
        return call(command);
      },
      async share(taskId, revision) {
        refs.push({ taskId, revision });
      },
      async close() {
        closes++;
      },
      ...overrides,
    },
    (state) => frames.push(state),
  );
  t.after(() => controller.dispose());
  await Promise.resolve();
  return {
    controller,
    events,
    commands,
    refs,
    get frame() {
      return frames.at(-1);
    },
    get closes() {
      return closes;
    },
  };
}

test("a committed edit can be retried with the same operation after delivery fails", async (t) => {
  const receipts = new Map();
  let effects = 0;
  const host = await mount(t, ({ arguments: input }) => {
    if (!receipts.has(input.operationId)) {
      effects++;
      receipts.set(input.operationId, next);
      throw new Error("Delivery interrupted");
    }
    return { value: receipts.get(input.operationId) };
  });
  host.events.input({});
  assert.equal(host.frame.canRefresh, false);
  await host.controller.refresh();
  assert.equal(host.commands.length, 0);
  host.events.result({ value: first });
  const [control] = host.frame.snapshot.controls;
  await host.controller.choose(control, "b");
  assert.match(host.frame.error, /retry/);
  assert.equal(host.frame.pending, false);
  assert.equal(host.frame.snapshot.revision, first.revision);
  await host.controller.choose(control, "b");
  assert.equal(effects, 1);
  assert.equal(host.commands.length, 2);
  assert.deepEqual(host.commands[0], host.commands[1]);
  assert.equal(host.frame.snapshot.revision, next.revision);
  assert.equal(host.frame.error, "");
  assert.deepEqual(
    host.refs,
    [first, next].map(({ taskId, revision }) => ({ taskId, revision })),
  );
});

test("a new assistant result supersedes an older in-flight call and its late error", async (t) => {
  for (const late of [{ value: first }, { error: "Old failure" }]) {
    const delivery = Promise.withResolvers();
    const host = await mount(t, () => delivery.promise);
    host.events.result({ value: first });
    assert.equal(host.frame.canRefresh, true);
    const refreshing = host.controller.refresh();
    await host.controller.choose(host.frame.snapshot.controls[0], "b");
    await host.controller.refresh();
    assert.equal(host.commands.length, 1);
    assert.equal(host.frame.pending, true);
    host.events.result({ value: next });
    delivery.resolve(late);
    await refreshing;
    assert.equal(host.frame.snapshot.revision, next.revision);
    assert.equal(host.frame.error, "");
    assert.equal(host.frame.pending, false);
  }
});

test("resume stays pinned across malformed and unrelated responses", async (t) => {
  const host = await mount(t, () => ({ value: first }), {
    async share() {
      throw new Error("Optional hints are unavailable");
    },
  });
  host.events.input({ taskId: first.taskId });
  assert.equal(host.frame.canRefresh, true);
  host.events.result({ value: { ...next, taskId: crypto.randomUUID() } });
  assert.match(host.frame.error, /Refresh/);
  assert.equal(host.frame.snapshot, undefined);
  await host.controller.refresh();
  assert.deepEqual(host.commands, [
    { name: "read", arguments: { taskId: first.taskId } },
  ]);
  assert.equal(host.frame.snapshot.taskId, first.taskId);
  assert.equal(host.frame.error, "");
  host.events.result({ value: {} });
  assert.equal(host.frame.snapshot.taskId, first.taskId);
  assert.match(host.frame.error, /Refresh/);
});

test("a closed task ignores later calls, pending responses and context updates", async (t) => {
  const delivery = Promise.withResolvers();
  const host = await mount(t, () => delivery.promise);
  host.events.result({ value: first });
  const pending = host.controller.choose(host.frame.snapshot.controls[0], "b");
  host.events.stop();
  const closed = host.frame;
  assert.equal(closed.enabled, false);
  assert.equal(closed.pending, false);
  host.events.result({ value: next });
  delivery.resolve({ value: next });
  await pending;
  await host.controller.refresh();
  host.controller.dispose();
  host.controller.dispose();
  assert.equal(host.frame, closed);
  assert.equal(host.closes, 1);
  assert.equal(host.refs.length, 1);
  assert.equal(host.commands.length, 1);
});

test("invalid launch arguments and a failed connection cannot start an edit", async (t) => {
  const host = await mount(t);
  host.events.input({ taskId: "wrong" });
  host.events.result({ value: first });
  assert.equal(host.frame.snapshot, undefined);
  assert.match(host.frame.error, /invalid task arguments/);
  assert.equal(host.frame.enabled, false);
  const failed = await mount(t, undefined, {
    async connect() {
      throw new Error("Disconnected");
    },
  });
  assert.match(failed.frame.error, /connect/);
  assert.equal(failed.frame.enabled, false);
});
test("feedback distinguishes changing, reloading and receiving a saved task", async (t) => {
  const delivery = Promise.withResolvers();
  const host = await mount(t, () => delivery.promise);
  host.events.result({ value: first });
  assert.equal(host.frame.status, "");
  const choosing = host.controller.choose(host.frame.snapshot.controls[0], "b");
  assert.equal(host.frame.status, "Saving…");
  delivery.resolve({ value: next });
  await choosing;
  assert.equal(host.frame.status, "Changes saved.");
  const refreshing = host.controller.refresh();
  assert.equal(host.frame.status, "Refreshing…");
  await refreshing;
  assert.equal(host.frame.status, "Showing saved values.");
  host.events.result({ value: { ...first, revision: 2 } });
  assert.equal(host.frame.status, "Saved values updated.");
  host.events.result({ error: "Check the task." });
  assert.equal(host.frame.status, "");
  assert.equal(host.frame.error, "Check the task.");
});

test("a missing or rejected context hint offers a manual reference without losing the result", async (t) => {
  for (const share of [
    undefined,
    async () => false,
    async () => {
      throw new Error("No context");
    },
  ]) {
    const host = await mount(t, undefined, { share });
    host.events.result({ value: first });
    await Promise.resolve();
    assert.equal(host.frame.needsReference, true);
    assert.equal(host.frame.snapshot.taskId, first.taskId);
    assert.equal(host.frame.error, "");
  }
});

test("a late context failure cannot replace feedback for a newer task revision", async (t) => {
  const delayed = Promise.withResolvers();
  const host = await mount(t, undefined, {
    share: (_id, rev) => (rev === 0 ? delayed.promise : Promise.resolve(true)),
  });
  host.events.result({ value: first });
  host.events.result({ value: next });
  delayed.reject(new Error("Old context"));
  await Promise.resolve();
  assert.equal(host.frame.needsReference, false);
  assert.equal(host.frame.status, "Saved values updated.");
});

test("only an explicit gesture shares an answer and a late message cannot claim a newer choice", async (t) => {
  const delivery = Promise.withResolvers();
  const messages = [];
  const review = defineTask({
    ...task,
    state: task.state.extend({ option: option.nullable() }),
    handoff: {
      name: "read_choice",
      ask: "select",
      description: "Read this choice.",
    },
  });
  const host = await mount(
    t,
    undefined,
    {
      explain: (id, revision) => {
        messages.push({ id, revision });
        return delivery.promise;
      },
    },
    review,
  );
  host.events.result({ value: { ...first, option: null } });
  await host.controller.sendAnswer();
  host.events.result({ value: next });
  assert.deepEqual(messages, []);
  const sending = host.controller.sendAnswer();
  await host.controller.sendAnswer();
  assert.deepEqual(messages, [{ id: first.taskId, revision: 1 }]);
  host.events.result({ value: { ...first, revision: 2 } });
  delivery.resolve(true);
  await sending;
  assert.equal(host.frame.status, "Saved values updated.");
  assert.equal(host.frame.snapshot.interaction.answer.value, "a");
  assert.deepEqual(host.commands, []);
});
