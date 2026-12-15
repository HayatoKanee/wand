import { defineSummary } from "../dist/summary.js";
import { defineChoice, type ChoiceService } from "../dist/choice.js";
import { defineForm } from "../dist/form.js";
import {
  defineModel,
  type ModelEditorService,
  type ModelPickerService,
} from "../dist/model.js";
import { registerWandApp } from "../dist/mcp.js";
import type { McpServer } from "@modelcontextprotocol/server";
import { bindTask, defineAction, defineApp } from "../dist/index.js";
import { defineTask, Select } from "../dist/task.js";
import { z } from "zod";

const open = defineAction({
  description: "Read draft",
  permission: "read",
  effect: "read",
  input: z.strictObject({}),
  output: z.strictObject({}),
  run: () => ({}),
  summarize: () => "Draft",
});

const revision = z.int().nonnegative();
declare const editor: ModelEditorService<{
  size: { type: "number"; label: string };
}>;
declare const picker: ModelPickerService;
declare const picked: Parameters<typeof picker.select>[1];
declare const actor: Parameters<typeof editor.read>[0];
editor.save(actor, { ...picked, values: { size: 9 } });
// @ts-expect-error The save method requires numeric values inferred from the fields.
editor.save(actor, { ...picked, values: { size: "9" } });
// @ts-expect-error A part selection cannot edit geometry.
picker.save(actor, { ...picked, values: { size: 9 } });
// @ts-expect-error Choosing an item requires the part as well as the task reference.
picker.select(actor, { taskId: "id", revision: 1, operationId: "op" });

const task = defineTask({
  name: "delivery",
  title: "Delivery window",
  state: z.strictObject({ revision, slot: z.string() }),
  launch: "open",
  actions: {
    book: z.strictObject({
      revision,
      operationId: z.uuidv4(),
      slot: z.string(),
    }),
  },
  view: ({ state }) =>
    Select({
      title: "Time",
      value: state.slot,
      options: [state.slot],
      onSelect: "book",
      input: (slot) => ({ slot }),
    }),
});
defineTask({
  ...task,
  view: () =>
    // @ts-expect-error Only a declared write can handle a selection.
    Select({
      title: "Time",
      value: null,
      options: ["a"],
      onSelect: "oops",
      input: (slot) => ({ slot }),
    }),
});
defineTask({
  ...task,
  view: () =>
    // @ts-expect-error book requires the slot in its input.
    Select({
      title: "Time",
      value: null,
      options: ["a"],
      onSelect: "book",
      input: () => ({}),
    }),
});
bindTask(task, {
  title: "Open",
  readHtml: () => "",
  summarize: (state) => state.slot,
  open: {
    description: "Open",
    permission: "read",
    run: () => ({ revision: 0, slot: "a" }),
  },
  // @ts-expect-error The server needs a handler for book.
  actions: {},
});
const entry = {
  title: "Open",
  launch: "open",
  resume: "open",
  view: "cart",
  actions: ["open"],
} as const;
defineApp({
  id: "example.draft",
  title: "Draft",
  version: "0.1.0",
  actions: { open },
  views: { cart: { title: "Cart", readHtml: () => "" } },
  entries: {
    valid: entry,
    // @ts-expect-error The entry must reference an action in this app.
    badLaunch: { ...entry, launch: "oops" },
    // @ts-expect-error Resumption uses an action declared by this app.
    badResume: { ...entry, resume: "oops" },
    // @ts-expect-error The named view must exist in this app.
    badView: { ...entry, view: "carts" },
    // @ts-expect-error Each permitted widget action must exist.
    badAction: { ...entry, actions: ["oops"] },
  },
});

defineTask({
  ...task,
  state: task.state.extend({ taskId: z.uuidv4() }),
  // @ts-expect-error All writes on a scoped task need its ID.
  actions: task.actions,
});

const scoped = {
  ...task,
  state: task.state.extend({ taskId: z.uuidv4() }),
  actions: { book: task.actions.book.extend({ taskId: z.uuidv4() }) },
};
defineTask({
  ...scoped,
  handoff: {
    name: "read_delivery",
    description: "Read this slot.",
    ask: "book",
  },
});
defineTask({
  ...scoped,
  handoff: {
    name: "read_delivery",
    description: "Read this slot.",
    // @ts-expect-error The question must use a declared action.
    ask: "reserve",
  },
});

const draft = {
  actions: { open },
  views: { cart: { title: "Cart", readHtml: () => "" } },
  entries: { draft: entry },
} as const;
const identity = { id: "example.draft", title: "Draft", version: "0.1.0" };
const record = { taskId: crypto.randomUUID(), revision: 1, summary: "A draft" };
declare const service: ChoiceService;
const meals = defineChoice({
  name: "meals",
  title: "Lunch",
  question: "Rice or noodles?",
  presentation: "menu",
  permission: "meals:read",
  read: service.read,
  select: {
    permission: "meals:select",
    run(actor, input) {
      // @ts-expect-error A selection needs a task ID, revision and operation ID.
      service.select(actor, { value: input.value });
      // @ts-expect-error Only a stable option value can be selected.
      void input.label;
      return service.select(actor, input);
    },
  },
});
void meals.actions.select_meals;
// @ts-expect-error A choice has no arbitrary submit action.
void meals.actions.save_meals;
defineApp({ ...identity, features: [meals] });
const model = defineModel({
  name: "part",
  title: "Inspect part",
  permission: "parts:read",
  read: () => record,
  load: (_actor, { revision }) => String(revision),
});
const preferences = defineForm({
  name: "preferences",
  title: "Preferences",
  permission: "prefs:read",
  fields: {
    label: { type: "text", label: "Label" },
    size: { type: "number", label: "Size" },
    finish: { type: "select", label: "Finish", options: ["satin", "matte"] },
    enabled: { type: "checkbox", label: "Enabled" },
  },
  read: () => ({
    ...record,
    values: { label: "Lamp", size: 2, finish: "satin" as const, enabled: true },
  }),
  submit: {
    permission: "prefs:write",
    run: (_actor, { values, operationId }) => {
      const surface: "satin" | "matte" = values.finish;
      values.size.toFixed(1);
      values.label.toLowerCase();
      // @ts-expect-error Checkboxes have boolean values.
      values.enabled.toLowerCase();
      // @ts-expect-error Field names come from this form.
      void values.color;
      return { ...record, summary: surface + operationId, values };
    },
  },
});
defineApp({ ...identity, features: [model, preferences] });
const openModel: "open_part" = model.entries.part.launch;
const readPreferences: "read_preferences" =
  preferences.entries.preferences.resume;
void openModel;
void readPreferences;
// @ts-expect-error A read-only model has no edit tools.
void model.actions.save_part;
// @ts-expect-error The feature key is part of the tool name.
void preferences.actions.save_preference;
defineModel({
  name: "lamp",
  title: "Lamp",
  permission: "design:read",
  load: () => "",
  read: () => ({ ...record, selectedPart: null, values: null }),
  select: {
    permission: "design:pick",
    run: (_actor, { part }) => ({
      ...record,
      selectedPart: part,
      values: { size: 2 },
    }),
  },
  form: {
    fields: { size: { type: "number", label: "Height" } },
    submit: {
      permission: "design:edit",
      visibility: "both",
      run: (_actor, { part, values }) => {
        values.size.toFixed();
        // @ts-expect-error Only the declared form values are accepted.
        values.size.trim();
        return { ...record, selectedPart: part, values };
      },
    },
  },
});
defineForm({
  name: "draft",
  title: "Draft",
  permission: "read",
  fields: { size: { type: "number", label: "Size" } },
  // @ts-expect-error Saved field values must match the declared field types.
  read: () => ({ ...record, values: { size: "one" } }),
  submit: {
    permission: "write",
    run: (_actor, { values }) => ({ ...record, values }),
  },
});
defineApp({ ...identity, features: [draft] });
defineApp({
  ...identity,
  // @ts-expect-error An entry cannot rely on a different feature's view.
  features: [draft, { ...draft, views: { other: draft.views.cart } }],
});
// @ts-expect-error A feature list cannot silently replace top-level actions.
defineApp({ ...identity, ...draft, features: [draft] });

const summary = defineSummary({
  name: "status",
  title: "Status",
  permission: "status:read",
  read: (actor) => ({ summary: actor.id }),
});
const appWithSummary = defineApp({
  id: "app.status",
  title: "Status",
  version: "1.0.0",
  features: [summary],
});
const launch: "open_status" = summary.entries.status.launch;
// @ts-expect-error Generated summary names must stay literal.
void summary.actions.open_other;
declare const server: McpServer;
const remove: () => void = registerWandApp(
  server,
  appWithSummary,
  async (context) =>
    context.http?.req ? { id: "test", permissions: [] } : null,
);
// @ts-expect-error Registration needs a per-request actor resolver.
registerWandApp(server, appWithSummary);
// @ts-expect-error A fixed identity cannot replace the resolver on a shared server.
registerWandApp(server, appWithSummary, { id: "test", permissions: [] });
void remove;
void launch;
