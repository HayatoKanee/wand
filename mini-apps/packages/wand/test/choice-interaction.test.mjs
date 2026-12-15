import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { bindTask, defineApp } from "../dist/index.js";
import {
  Select,
  choiceInteraction,
  createTaskSession,
  defineTask,
  taskContext,
  taskEditFields,
  taskFields,
} from "../dist/task.js";

const actor = { id: "reviewer", permissions: ["view", "choose"] };
const question = "Which layout should we keep working on?";
const options = [
  { value: "a", label: "Direct path" },
  { value: "b", label: "Riverside", detail: "One extra bend" },
];
const task = defineTask({
  name: "layout",
  title: "Layout review",
  launch: "open_layout",
  handoff: {
    name: "read_layout",
    description: "Read this review.",
    ask: "choose_layout",
  },
  state: z.strictObject({
    ...taskFields,
    selected: z.string().nullable(),
    available: z.boolean(),
  }),
  actions: {
    choose_layout: z.strictObject({
      ...taskEditFields,
      layout: z.string(),
      note: z.string(),
    }),
  },
  view: ({ state }) =>
    Select({
      title: question,
      options: state.available ? options : [],
      value: state.selected,
      onSelect: "choose_layout",
      input: (layout) => ({
        layout,
        note: "only needed for the view's command",
      }),
    }),
});
const first = {
  taskId: crypto.randomUUID(),
  revision: 0,
  selected: null,
  available: true,
};
const answer = { ...first, revision: 1, selected: "b" };
const args = { taskId: first.taskId };
const open = {
  description: "Choose a layout.",
  permission: "view",
  run: () => first,
};
const choose = {
  description: "Save your choice.",
  permission: "choose",
  run: () => answer,
};
function feature(definition = task, overrides = {}) {
  return bindTask(definition, {
    title: "Review",
    readHtml: () => "<main></main>",
    summarize: () => "Layout review",
    open,
    actions: { choose_layout: choose },
    ...overrides,
  });
}

test("open and resume ask the view's question without exposing its command arguments", async () => {
  const app = defineApp({
    id: "example.layout",
    version: "1.0.0",
    title: "Review",
    features: [feature()],
  });
  const {
    open_layout: launch,
    read_layout: read,
    choose_layout: save,
  } = app.actions;
  assert.equal(save.visibility, "app");
  assert.equal(read.visibility, "model");
  const initial = await launch.invoke(actor, {});
  assert.deepEqual(initial.data, {
    ...first,
    interaction: { status: "needs_input", question, options },
  });
  assert.deepEqual(await read.invoke(actor, args), initial);
  assert.ok(
    initial.text.includes(question) &&
      initial.text.includes("Riverside (One extra bend)"),
  );
  assert.ok(!JSON.stringify(initial).includes("only needed"));
  for (const key of ["open_layout", "read_layout"]) {
    const schema = app.profile.actions[key].outputSchema;
    assert.ok(schema.required.includes("interaction"));
    assert.equal(schema.properties.interaction.oneOf.length, 3);
  }
  assert.ok(
    !Object.hasOwn(
      app.profile.actions.choose_layout.outputSchema.properties,
      "interaction",
    ),
  );
  const session = createTaskSession(task);
  const snapshot = session.accept(initial.data);
  assert.deepEqual(snapshot.interaction, initial.data.interaction);
  const command = session.choose(snapshot.controls[0], "b");
  const receipt = await save.invoke(actor, command.arguments);
  assert.deepEqual(receipt.data, answer);
  const updated = session.accept(receipt.data);
  assert.deepEqual(updated.interaction, {
    status: "answered",
    question,
    answer: options[1],
  });
  const fresh = feature(task, { open: { ...open, run: () => answer } });
  const saved = await fresh.actions.read_layout.invoke(actor, {
    ...args,
    expectedRevision: 1,
  });
  assert.deepEqual(saved.data.interaction, updated.interaction);
  assert.match(saved.text, /Saved choice: Riverside/);
  assert.equal(session.accept(initial.data), undefined);
});

test("a shared read either carries its own revision or uses the original arguments", () => {
  const original = { name: "read_layout", arguments: args, revision: 4 };
  assert.deepEqual(taskContext.parse(original), original);
  const pinned = { ...original, arguments: { ...args, expectedRevision: 4 } };
  assert.deepEqual(taskContext.parse(pinned), pinned);
  assert.throws(
    () => taskContext.parse({ ...pinned, revision: 5 }),
    /revision/,
  );
});

test("a handoff can pin the revision while a normal read always returns the latest answer", async () => {
  const reads = [];
  const { actions } = feature(task, {
    open: {
      ...open,
      run: (who, input) => {
        reads.push({ who, input });
        return answer;
      },
    },
  });
  const read = (input) => actions.read_layout.invoke(actor, input);
  await assert.rejects(
    read({ ...args, expectedRevision: -1 }),
    /Invalid action input/,
  );
  await assert.rejects(read({ ...args, answer: "a" }), /Invalid action input/);
  await assert.rejects(
    actions.read_layout.invoke({ ...actor, permissions: [] }, args),
    /authorized/,
  );
  assert.deepEqual(reads, []);
  await assert.rejects(
    read({ ...args, expectedRevision: 0 }),
    /changed after the handoff/,
  );
  assert.deepEqual(reads, [{ who: actor, input: args }]);
  assert.equal((await read(args)).data.interaction.answer.value, "b");
  await assert.rejects(read({ taskId: crypto.randomUUID() }), /different task/);
});

test("no options is distinct from waiting, and an inconsistent answer cannot replace a saved choice", async () => {
  const { actions } = feature(task, {
    open: { ...open, run: () => ({ ...first, available: false }) },
  });
  const none = await actions.open_layout.invoke(actor, {});
  assert.deepEqual(none.data.interaction, { status: "unavailable", question });
  assert.match(none.text, /No choices/);
  const session = createTaskSession(task);
  const prior = session.accept(answer);
  const forged = { status: "answered", question, answer: options[0] };
  assert.throws(
    () => session.accept({ ...answer, revision: 2, interaction: forged }),
    /does not match/,
  );
  assert.equal(session.choose(prior.controls[0], "a").arguments.revision, 1);
  assert.equal(
    choiceInteraction.safeParse({
      status: "needs_input",
      question,
      options: [],
    }).success,
    false,
  );
});

test("questions require one declared view control and cannot shadow product data", async () => {
  const handoff = { ...task.handoff, ask: "missing" };
  assert.throws(() => defineTask({ ...task, handoff }), /declared/);
  assert.throws(
    () =>
      defineTask({
        ...task,
        state: task.state.extend({ interaction: z.string() }),
      }),
    /reserves/,
  );
  for (const visibility of ["model", "both"])
    assert.throws(
      () =>
        feature(task, {
          actions: { choose_layout: { ...choose, visibility } },
        }),
      /view control/,
    );
  for (const count of [0, 2]) {
    const bad = defineTask({
      ...task,
      view: (ctx) => Array.from({ length: count }, () => task.view(ctx)),
    });
    await assert.rejects(
      feature(bad).actions.open_layout.invoke(actor, {}),
      /one Select/,
    );
  }
});

test("a view cannot mutate read state or turn a successful write into a failure", async () => {
  let calls = 0;
  const changed = defineTask({
    ...task,
    view({ state }) {
      calls++;
      state.revision++;
      return task.view({ state });
    },
  });
  const { actions } = feature(changed);
  assert.equal((await actions.open_layout.invoke(actor, {})).data.revision, 0);
  const receipt = await actions.choose_layout.invoke(actor, {
    ...args,
    revision: 0,
    operationId: crypto.randomUUID(),
    layout: "b",
    note: "test",
  });
  assert.deepEqual(receipt.data, answer);
  assert.equal(calls, 1);
});
