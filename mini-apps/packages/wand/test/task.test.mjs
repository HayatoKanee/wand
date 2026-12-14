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

test("the handoff reads a specific task without launching a second view", async () => {
  const handoff = {
    name: "read_delivery",
    description: "Read the saved slot.",
  };
  const scoped = defineTask({
    ...task,
    handoff,
    state: task.state.extend({ taskId: z.uuidv4() }),
    actions: { book: task.actions.book.extend({ taskId: z.uuidv4() }) },
  });
  assert.throws(() => defineTask({ ...task, handoff }), /requires a taskId/);
  for (const name of ["open", "book"])
    assert.throws(
      () => defineTask({ ...scoped, handoff: { ...handoff, name } }),
      /distinct/,
    );
  const saved = { ...first, taskId: crypto.randomUUID() };
  const actor = { id: "customer", permissions: ["read"] };
  const reads = [];
  const feature = bindTask(scoped, {
    title: "Delivery",
    readHtml: () => "<main>Delivery</main>",
    open: {
      description: "Open delivery",
      permission: "read",
      run: (who, args) => {
        reads.push({ who, args });
        return saved;
      },
    },
    summarize: ({ slot }) => slot,
    actions: {
      book: {
        description: "Choose a slot",
        permission: "write",
        visibility: "app",
        run: () => saved,
      },
    },
  });
  const app = defineApp({
    id: "example.delivery",
    title: "Delivery",
    version: "1.0.0",
    instructions: "  Confirm the slot.  ",
    features: [feature],
  });
  assert.equal(app.instructions, "Confirm the slot.");
  assert.equal(app.profile.entries.delivery.state.resume, "read_delivery");
  assert.equal(app.profile.entries.delivery.launch, "open");
  assert.equal(app.actions.book.visibility, "app");
  const resume = app.actions.read_delivery;
  assert.equal(resume.visibility, "model");
  assert.equal(resume.effect, "read");
  assert.equal(resume.permission, app.actions.open.permission);
  await assert.rejects(resume.invoke(actor, {}), /input/);
  await assert.rejects(
    resume.invoke({ ...actor, permissions: [] }, { taskId: saved.taskId }),
    /authorized/,
  );
  assert.deepEqual(reads, []);
  const args = { taskId: saved.taskId };
  assert.deepEqual((await resume.invoke(actor, args)).data, saved);
  assert.deepEqual(reads, [{ who: actor, args }]);
  await assert.rejects(
    resume.invoke(actor, { taskId: crypto.randomUUID() }),
    /different task/,
  );
  assert.throws(
    () =>
      defineApp({
        ...app.profile,
        ...feature,
        actions: {
          ...feature.actions,
          read_delivery: { ...resume, visibility: "app" },
        },
      }),
    /discover/,
  );
});
