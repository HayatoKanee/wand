import assert from "node:assert/strict";
import { test } from "node:test";
import { defineApp } from "../dist/index.js";
import { defineChoice } from "../dist/choice.js";

const actor = { id: "alex", permissions: ["meals:read", "meals:select"] };
const options = [
  { value: "rice", label: "Rice", detail: "With vegetables" },
  { value: "noodles", label: "Noodles" },
];
const question = "Which lunch would you like?";
const taskId = crypto.randomUUID();
const state = { taskId, revision: 0, options, selected: null };
const edit = {
  taskId,
  revision: 0,
  operationId: crypto.randomUUID(),
  value: "rice",
};
const saved = { ...state, revision: 1, selected: edit.value };

function meals(overrides = {}) {
  return defineChoice({
    name: "meals",
    title: "Lunch",
    question,
    permission: "meals:read",
    read: () => state,
    select: { permission: "meals:select", run: () => saved },
    ...overrides,
  });
}

test("a choice describes one question, an app control and a scoped text read", async () => {
  let current = state;
  const app = defineApp({
    id: "example.lunch",
    title: "Lunch",
    version: "1.0.0",
    features: [
      meals({
        read(user, input) {
          assert.equal(user.id, actor.id);
          if (input.taskId) assert.deepEqual(input, { taskId });
          return current;
        },
        select: {
          permission: "meals:select",
          run(user, input) {
            assert.equal(user.id, actor.id);
            assert.deepEqual(input, edit);
            current = saved;
            return current;
          },
        },
      }),
    ],
  });
  const {
    open_meals: open,
    read_meals: read,
    select_meals: select,
  } = app.actions;
  assert.equal(open.visibility, "both");
  assert.match(open.description, /Lunch/);
  assert.match(open.description, /unavailable/);
  assert.match(read.description, /expectedRevision/);
  assert.equal(select.visibility, "app");
  assert.equal(read.visibility, "model");
  const first = await open.invoke(actor, {});
  assert.deepEqual(first.data.interaction, {
    status: "needs_input",
    question,
    options,
  });
  assert.match(
    first.text,
    /Which lunch.*\n- Rice \(With vegetables\)\n- Noodles/,
  );
  await assert.rejects(read.invoke(actor, {}), /Invalid/);
  const receipt = await select.invoke(actor, edit);
  assert.deepEqual(receipt.data, saved);
  const second = await read.invoke(actor, { taskId, expectedRevision: 1 });
  assert.deepEqual(second.data.interaction, {
    status: "answered",
    question,
    answer: options[0],
  });
  assert.match(second.text, /Saved choice: Rice/);
  assert.deepEqual((await open.invoke(actor, { taskId })).data, second.data);
  await assert.rejects(
    read.invoke(actor, { taskId, expectedRevision: 0 }),
    /changed/,
  );
});

test("no options is an explicit result and the HTML contains only static configuration", async () => {
  const feature = meals({
    presentation: "menu",
    question: 'Choose "one" & continue',
    read: () => ({ ...state, options: [] }),
  });
  const result = await feature.actions.open_meals.invoke(actor, {});
  assert.equal(result.data.interaction.status, "unavailable");
  assert.match(result.text, /No choices are available/);
  const html = await feature.views.meals.readHtml();
  const config = JSON.parse(
    decodeURIComponent(html.match(/data-wand="([^"]+)"/)[1]),
  );
  assert.deepEqual(config, {
    name: "meals",
    title: "Lunch",
    question: 'Choose "one" & continue',
    presentation: "menu",
  });
  assert.ok(!html.includes(taskId));
});

test("permissions and malformed requests are checked before calling the service", async () => {
  const never = () => assert.fail("unexpected product call");
  const { open_meals: open, select_meals: select } = meals({
    read: never,
    select: { permission: "meals:select", run: never },
  }).actions;
  await assert.rejects(
    open.invoke({ ...actor, permissions: [] }, {}),
    /authorized/,
  );
  await assert.rejects(
    select.invoke({ ...actor, permissions: ["meals:read"] }, edit),
    /authorized/,
  );
  for (const invalid of [
    { value: "" },
    { revision: -1 },
    { operationId: undefined },
    { taskId: undefined },
    { label: "Rice" },
  ])
    await assert.rejects(
      select.invoke(actor, { ...edit, ...invalid }),
      /Invalid/,
    );
});

test("a missing option, duplicate value or unrelated task cannot become an answer", async () => {
  for (const invalid of [
    { options: [...options, options[0]] },
    { selected: "unknown" },
    { options: [{ ...options[0], label: " " }] },
    { taskId: crypto.randomUUID() },
  ]) {
    const { read_meals: read } = meals({
      read: () => ({ ...state, ...invalid }),
    }).actions;
    await assert.rejects(
      read.invoke(actor, { taskId }),
      /different task|unique options|invalid_format/,
    );
  }
  for (const invalid of [
    { revision: 0 },
    { selected: "noodles" },
    { taskId: crypto.randomUUID() },
    { options: [] },
  ]) {
    const { select_meals: select } = meals({
      select: {
        permission: "meals:select",
        run: () => ({ ...saved, ...invalid }),
      },
    }).actions;
    await assert.rejects(
      select.invoke(actor, edit),
      /confirm|different task|unique options/,
    );
  }
});

test("invalid choice definitions fail before launch", () => {
  for (const invalid of [
    { name: "x".repeat(58) },
    { presentation: "table" },
    { question: " " },
    { read: null },
    { select: {} },
  ])
    assert.throws(() => meals(invalid));
});
