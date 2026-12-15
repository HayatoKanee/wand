import assert from "node:assert/strict";
import { test } from "node:test";
import { defineApp } from "../dist/index.js";
import { defineForm } from "../dist/form.js";
import { defineModel } from "../dist/model.js";
import { interactionTask, modelPayload } from "../dist/interaction-schema.js";
import { connectTask } from "../dist/task-controller.js";

const identity = { id: "example.studio", title: "Studio", version: "1.0.0" };
const user = { id: "alex", permissions: ["studio:read", "studio:edit"] };
const reader = { id: "alex", permissions: ["studio:read"] };
const taskId = crypto.randomUUID();
const revision = 1;
const state = { taskId, revision, summary: "A small lamp" };
const edit = { taskId, revision, operationId: crypto.randomUUID() };
const input = { name: "design", title: "My lamp", permission: "studio:read" };
const fields = {
  name: { type: "text", label: "Part name", maxLength: 10 },
  thickness: {
    type: "number",
    label: "Thickness (mm)",
    min: 2,
    max: 20,
    integer: true,
  },
  finish: { type: "select", label: "Surface", options: ["matte", "polished"] },
  lit: { type: "checkbox", label: "Illuminated" },
};
const values = { name: "base", thickness: 9, finish: "matte", lit: false };
const saved = { ...state, values };
const feature = {
  ...input,
  fields,
  read: () => saved,
  submit: {
    permission: "studio:edit",
    run: (_actor, { values }) => ({ ...saved, values, revision: 2 }),
  },
};
const config = { ...input, selectable: false, fields };

test("built-in tool names fit the profile limit and register only supported actions", () => {
  const name = "a".repeat(59);
  const form = defineForm({ ...feature, name });
  assert.deepEqual(Object.keys(form.actions).sort(), [
    `open_${name}`,
    `read_${name}`,
    `save_${name}`,
  ]);
  assert.throws(() => defineForm({ ...feature, name: name + "a" }));

  const model = {
    ...input,
    name: "m".repeat(57),
    read: () => state,
    load: () => "",
    select: { permission: "studio:edit", run: () => state },
  };
  const app = defineApp({ ...identity, features: [defineModel(model)] });
  assert.deepEqual(Object.keys(app.profile.actions).sort(), [
    `load_${model.name}`,
    `open_${model.name}`,
    `read_${model.name}`,
    `select_${model.name}`,
  ]);
  assert.throws(() => defineModel({ ...model, name: model.name + "m" }), /57/);
});

test("only integer fields round fractional limits inward, including negative limits", async () => {
  for (const integer of [true, false]) {
    const thickness = { ...fields.thickness, integer, min: -2.5, max: 9.5 };
    const form = defineForm({ ...feature, fields: { ...fields, thickness } });
    const app = defineApp({ ...identity, features: [form] });
    const schema =
      app.profile.actions.save_design.inputSchema.properties.values;
    assert.equal(schema.properties.thickness.minimum, integer ? -2 : -2.5);
    assert.equal(schema.properties.thickness.maximum, integer ? 9 : 9.5);
    const save = (n) =>
      form.actions.save_design.invoke(user, {
        ...edit,
        values: { ...values, thickness: n },
      });
    await save(-2);
    if (integer) await assert.rejects(save(1.5), /Invalid/);
    else await save(1.5);
    assert.equal(thickness.min, -2.5);
  }
});

test("a single field declaration controls the view, validation, and model input schema", async () => {
  const data = defineForm(feature);
  const app = defineApp({ ...identity, features: [data] });
  const {
    open_design: open,
    read_design: read,
    save_design: save,
  } = app.actions;
  const opened = await open.invoke(reader, {});
  assert.deepEqual(opened.data, saved);
  assert.match(opened.text, /Form ready/);
  assert.deepEqual(await read.invoke(reader, { taskId }), {
    text: state.summary,
    data: saved,
  });
  await assert.rejects(read.invoke(reader, {}), /Invalid/);
  await assert.rejects(
    read.invoke(reader, { taskId: crypto.randomUUID() }),
    /different task/,
  );
  assert.equal(read.visibility, "model");
  assert.equal(save.visibility, "app");
  assert.equal(save.effect, "write");
  const schema = app.profile.actions.save_design.inputSchema.properties.values;
  assert.equal(schema.additionalProperties, false);
  assert.equal(schema.properties.thickness.description, "Thickness (mm)");
  assert.equal(schema.properties.thickness.minimum, 2);
  assert.equal(schema.properties.thickness.maximum, 20);
  assert.equal(schema.properties.thickness.type, "integer");
  assert.deepEqual(schema.properties.finish.enum, fields.finish.options);
  assert.equal(schema.properties.lit.type, "boolean");
  const changed = { ...values, lit: true };
  const command = { ...edit, values: changed };
  await assert.rejects(save.invoke(reader, command), /authorized/);
  assert.deepEqual((await save.invoke(user, command)).data, {
    ...saved,
    revision: 2,
    values: changed,
  });
  for (const patch of [
    { name: "" },
    { name: "far too long" },
    { thickness: 1 },
    { thickness: 21 },
    { thickness: 9.1 },
    { thickness: "4" },
    { finish: "other" },
    { lit: "true" },
    { lit: undefined },
    { internal: true },
  ]) {
    await assert.rejects(
      save.invoke(user, { ...edit, values: { ...values, ...patch } }),
      /Invalid/,
    );
  }
  const html = await data.views.design.readHtml();
  assert.doesNotMatch(
    html,
    /__WAND_CONFIG__|<script[^>]*\bsrc=|WebGLRenderer|A small lamp/,
  );
  assert(!html.includes(taskId));
  assert.equal(app.profile.entries.design.state.resume, "read_design");
});

test("trusted labels are encoded as data and field declarations fail early", async () => {
  const label = '</script><img src="abc">';
  const html = await defineForm({
    ...feature,
    title: label,
    fields: { label: { label, type: "text" } },
  }).views.design.readHtml();
  assert(!html.includes(label));
  for (const invalid of [
    {},
    { constructor: fields.lit },
    { unrecognized: { type: "date", label: "Date" } },
    { n: { ...fields.thickness, min: 60 } },
    { n: { ...fields.thickness, min: 0.2, max: 0.8 } },
    { a: { ...fields.finish, options: ["A", "A"] } },
  ])
    assert.throws(() => defineForm({ ...feature, fields: invalid }));
  assert.throws(() =>
    defineModel({
      ...input,
      name: "bad/path",
      read: () => state,
      load: () => "",
    }),
  );
  assert.throws(
    () =>
      defineModel({
        ...input,
        read: () => state,
        load: () => "",
        form: feature,
      }),
    /part selection/,
  );
  assert.throws(
    () =>
      defineForm({
        ...feature,
        submit: { ...feature.submit, visibility: "model" },
      }),
    /available in the app/,
  );
  assert.throws(
    () => defineModel({ ...input, read: () => state }),
    /GLB loader/,
  );
  const unsafe = defineForm({
    ...feature,
    read: () => ({ ...saved, privateKey: "synthetic" }),
  });
  await assert.rejects(unsafe.actions.open_design.invoke(user, {}));
  const protectedForm = defineForm({
    ...feature,
    submit: {
      permission: "studio:edit",
      approval: "required",
      run: () => assert.fail("blocked"),
    },
  });
  await assert.rejects(
    protectedForm.actions.save_design.invoke(user, { ...edit, values }),
    /approval/,
  );
});

test("model bytes are requested separately by the authorized view at an exact revision", async () => {
  const seen = [];
  const glb = Buffer.from("glTF\u0002\0\0\0" + "x".repeat(30)).toString(
    "base64",
  );
  const model = defineModel({
    ...input,
    read: () => state,
    load: (actor, ref) => {
      seen.push({ actor, ref });
      return glb;
    },
  });
  const app = defineApp({ ...identity, features: [model] });
  assert.deepEqual(Object.keys(app.actions), [
    "open_design",
    "read_design",
    "load_design",
  ]);
  const opened = await app.actions.open_design.invoke(reader, {});
  assert.deepEqual(opened.data, state);
  assert.match(opened.text, /drag to rotate/);
  assert.doesNotMatch(opened.text, /tap a part/);
  assert.equal(app.actions.load_design.visibility, "app");
  const load = app.actions.load_design;
  await assert.rejects(load.invoke(reader, { taskId }), /Invalid/);
  await assert.rejects(
    load.invoke({ ...reader, permissions: [] }, { taskId, revision }),
    /authorized/,
  );
  assert.deepEqual(seen, []);
  const ref = { taskId, revision };
  assert.deepEqual((await load.invoke(reader, ref)).data, { glb });
  assert.deepEqual(seen, [{ actor: reader, ref }]);
  assert(!(await model.views.design.readHtml()).includes(glb));
  const wrong = defineModel({
    ...input,
    read: () => state,
    load: () => "a URL or a path",
  });
  await assert.rejects(wrong.actions.load_design.invoke(reader, ref));
});

test("encoded models accept standard padding and reject oversize or invalid data", () => {
  const encoded = "Z2xURgIAAA" + "A".repeat(22);
  const valid = (glb) => modelPayload.safeParse({ glb }).success;
  for (const tail of ["AAAA", "AAA=", "AA=="]) assert.ok(valid(encoded + tail));
  for (const tail of ["A", "A===", "AA=A", "AA_A", "AA\nA", "AAAA===="])
    assert.ok(!valid(encoded + tail));
  assert.ok(!valid("a".repeat(32)));
  assert.ok(!valid(encoded + "A".repeat(4 * 1024 * 1024 - encoded.length + 4)));
});

test("selection stays app-only, while shared draft edits include a part and an operation ID", async () => {
  const data = { ...saved, selectedPart: "base" };
  const app = defineApp({
    ...identity,
    features: [
      defineModel({
        ...input,
        read: () => data,
        load: () => "",
        select: {
          permission: "studio:edit",
          run: (_actor, { part }) => ({ ...data, selectedPart: part }),
        },
        form: {
          fields,
          submit: {
            permission: "studio:edit",
            visibility: "both",
            run: () => data,
          },
        },
      }),
    ],
  });
  const { select_design: pick, save_design: save } = app.actions;
  assert.equal(pick.visibility, "app");
  assert.equal(save.visibility, "both");
  assert.equal(
    (await pick.invoke(user, { ...edit, part: "cap" })).data.selectedPart,
    "cap",
  );
  await assert.rejects(
    pick.invoke(reader, { ...edit, part: "cap" }),
    /authorized/,
  );
  await assert.rejects(save.invoke(user, { ...edit, values }), /Invalid/);
  await assert.rejects(
    save.invoke(user, { taskId, revision, part: "base", values }),
    /Invalid/,
  );
  const args = { ...edit, part: "base", values };
  assert.deepEqual((await save.invoke(user, args)).data, data);
  await assert.rejects(
    save.invoke(user, { ...args, taskId: crypto.randomUUID() }),
    /different task/,
  );
});

test("form retries reuse the operation until a newer revision invalidates the draft", async () => {
  const task = interactionTask(config);
  let events, screen;
  const calls = [];
  const host = {
    async connect(handler) {
      events = handler;
    },
    async call(command) {
      calls.push(command);
      throw new Error("connection lost");
    },
    async close() {},
  };
  const controller = connectTask(task, host, (s) => {
    screen = s;
  });
  await Promise.resolve();
  events.result({ value: saved });
  const first = screen.snapshot;
  await controller.submit(first, "save_design", { values });
  await controller.submit(first, "save_design", { values });
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], calls[1]);
  assert.equal(calls[0].arguments.taskId, taskId);
  events.result({ value: { ...saved, revision: 2 } });
  await controller.submit(first, "save_design", { values });
  await controller.submit(screen.snapshot, "save_design", {
    values: { ...values, thickness: 100 },
  });
  assert.equal(calls.length, 2);
  await controller.submit(screen.snapshot, "save_design", { values });
  assert.notEqual(
    calls[0].arguments.operationId,
    calls[2].arguments.operationId,
  );
  controller.dispose();
});
