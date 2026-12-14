import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { bindTask, defineApp } from "../dist/index.js";
import { createTaskSession, defineTask, Select } from "../dist/task.js";

const revision = z.int().nonnegative();
const slot = z.enum(["am", "pm"]);
const first = { slot: "am", revision: 1 };
const later = { slot: "pm", revision: 2 };
const control = {
  title: "Time",
  options: slot.options,
  value: first.slot,
  onSelect: "book",
  input: (slot) => ({ slot }),
};
const task = defineTask({
  name: "delivery",
  title: "Delivery window",
  state: z.strictObject({ slot, revision }),
  launch: "open",
  actions: {
    book: z.strictObject({ slot, revision, operationId: z.uuidv4() }),
  },
  view: ({ state }) => Select({ ...control, value: state.slot }),
});

test("a choice can be retried after a lost response until the task advances", () => {
  const session = createTaskSession(task);
  const [choice] = session.accept(first).controls;
  const call = session.choose(choice, "pm");
  assert.equal(call.name, "book");
  assert.equal(call.arguments.slot, "pm");
  assert.equal(call.arguments.revision, 1);
  assert.ok(task.actions.book.safeParse(call.arguments).success);
  assert.notEqual(
    session.choose(choice, "am").arguments.operationId,
    call.arguments.operationId,
  );
  const [refresh] = session.accept(first).controls;
  assert.deepEqual(session.choose(refresh, "pm"), call);
  const [current] = session.accept(later).controls;
  assert.equal(session.accept(first), undefined);
  assert.throws(() => session.choose(choice, "pm"), /no longer/);
  assert.throws(() => session.choose(current, "other"), /no longer/);
  assert.equal(session.choose(current, "am").arguments.revision, 2);
  assert.notEqual(
    session.choose(current, "pm").arguments.operationId,
    call.arguments.operationId,
  );
});

test("invalid results and choices cannot produce a tool call", () => {
  assert.throws(() => defineTask({ ...task, launch: "book" }), /launch action/);
  assert.throws(() => Select({ ...control, options: ["am", "am"] }), /unique/);
  assert.throws(() => Select({ ...control, value: "x" }), /available choice/);
  const session = createTaskSession(task);
  assert.throws(() => session.accept({ ...first, slot: "unknown" }));
  const unknown = createTaskSession({
    ...task,
    view: () => Select({ ...control, onSelect: "oops" }),
  });
  assert.throws(() => unknown.accept(first), /Unknown selection/);
  const invalid = createTaskSession({
    ...task,
    view: () => Select({ ...control, input: () => ({ slot: "unknown" }) }),
  });
  const [badChoice] = invalid.accept(first).controls;
  assert.throws(() => invalid.choose(badChoice, "am"), /Invalid choice/);
});

test("a bound task produces a profile 0.1 entry and keeps server approval checks", async () => {
  const server = {
    title: "Schedule delivery",
    readHtml: () => "<main></main>",
    summarize: (state) => state.slot,
    open: {
      description: "Open delivery",
      permission: "read",
      run: () => first,
    },
    actions: {
      book: {
        description: "Book delivery",
        permission: "write",
        approval: "required",
        run: () => assert.fail("unapproved write"),
      },
    },
  };
  assert.throws(
    () => bindTask(task, { ...server, actions: {} }),
    /Missing handler/,
  );
  const app = defineApp({
    id: "example.delivery",
    version: "0.1.0",
    title: task.title,
    ...bindTask(task, server),
  });
  assert.equal(app.profile.profileVersion, "0.1");
  const entry = app.profile.entries.delivery;
  assert.deepEqual(entry.actions, ["open", "book"]);
  assert.equal(entry.view, "delivery");
  assert.equal(entry.state.resume, "open");
  assert.equal(entry.fallback, "text");
  const actor = { id: "alice", permissions: ["read", "write"] };
  assert.deepEqual((await app.actions.open.invoke(actor, {})).data, first);
  await assert.rejects(app.actions.book.invoke(actor, {}), /approval/);
});

test("a session pins the task across retries, refreshes and late deliveries", () => {
  const scoped = defineTask({
    ...task,
    state: task.state.extend({ taskId: z.uuidv4() }),
    actions: { book: task.actions.book.extend({ taskId: z.uuidv4() }) },
  });
  const taskId = crypto.randomUUID();
  const session = createTaskSession(scoped);
  assert.throws(() => session.resume(), /Open the task/);
  const [choice] = session.accept({ ...first, taskId }).controls;
  assert.deepEqual(session.resume(), { name: "open", arguments: { taskId } });
  const edit = session.choose(choice, "pm");
  assert.equal(edit.arguments.taskId, taskId);
  assert.throws(
    () => session.accept({ ...later, taskId: crypto.randomUUID() }),
    /another task/,
  );
  assert.deepEqual(session.choose(choice, "pm"), edit);
  assert.deepEqual(createTaskSession(task).resume(), {
    name: "open",
    arguments: {},
  });
  assert.throws(
    () => defineTask({ ...scoped, actions: task.actions }),
    /taskId/,
  );
  assert.throws(
    () => defineTask({ ...task, actions: scoped.actions }),
    /taskId/,
  );
});

test("a bound task never hands a different service result to the caller", async () => {
  const scoped = defineTask({
    ...task,
    state: task.state.extend({ taskId: z.uuidv4() }),
    actions: { book: task.actions.book.extend({ taskId: z.uuidv4() }) },
  });
  const returned = { ...first, taskId: crypto.randomUUID() };
  const handler = {
    description: "Read the delivery",
    permission: "delivery",
    run: () => returned,
  };
  const { actions } = bindTask(scoped, {
    title: "Delivery",
    readHtml: () => "",
    summarize: (state) => state.slot,
    open: handler,
    actions: { book: handler },
  });
  const actor = { id: "a", permissions: ["delivery"] };
  assert.deepEqual((await actions.open.invoke(actor, {})).data, returned);
  const taskId = crypto.randomUUID();
  await assert.rejects(
    actions.open.invoke(actor, { taskId }),
    /different task/,
  );
  await assert.rejects(
    actions.book.invoke(actor, {
      ...first,
      taskId,
      operationId: crypto.randomUUID(),
    }),
    /different task/,
  );
});

test("a resumed session pins the requested task before receiving the first result", () => {
  const scoped = defineTask({
    ...task,
    state: task.state.extend({ taskId: z.uuidv4() }),
    actions: { book: task.actions.book.extend({ taskId: z.uuidv4() }) },
  });
  const taskId = crypto.randomUUID();
  const session = createTaskSession(scoped, { taskId });
  assert.deepEqual(session.resume().arguments, { taskId });
  assert.throws(
    () => session.accept({ ...later, taskId: crypto.randomUUID() }),
    /another task/,
  );
  const saved = session.accept({ ...first, taskId });
  assert.equal(saved.revision, first.revision);
  assert.equal(
    session.choose(saved.controls[0], "pm").arguments.taskId,
    taskId,
  );
  assert.throws(() => createTaskSession(task, { taskId }), /does not accept/);
  assert.throws(() => createTaskSession(scoped, { taskId: "invalid" }));
});

test("task state, edits and resume agree on UUID v4", () => {
  for (const taskId of [z.uuid(), z.uuidv7()]) {
    assert.throws(
      () =>
        defineTask({
          ...task,
          state: task.state.extend({ taskId }),
          actions: { book: task.actions.book.extend({ taskId }) },
        }),
      /UUID v4 taskId/,
    );
    assert.throws(
      () =>
        defineTask({
          ...task,
          state: task.state.extend({ taskId: z.uuidv4() }),
          actions: { book: task.actions.book.extend({ taskId }) },
        }),
      /UUID v4 taskId/,
    );
  }
});
