import { z } from "zod";
import { defineAction, type Action, type Actor } from "./action.js";
import { bindTask } from "./bind-task.js";
import type { WandApp } from "./app.js";
import {
  interactionTask,
  modelPayload,
  viewConfig,
  type Fields,
  type Values,
} from "./interaction-schema.js";
import {
  taskFields,
  type taskEditFields,
  type taskResume,
} from "./task-definition.js";

type Result<T> = T | Promise<T>;
export type Reference = z.output<typeof taskFieldsSchema>;
const taskFieldsSchema = z.strictObject(taskFields);
export type Edit = z.output<z.ZodObject<typeof taskEditFields>>;
export type Snapshot = Reference & { summary: string };
export type SavedForm<F extends Fields> = Snapshot & { values: Values<F> };

type Tool<
  Name extends string,
  Extra extends string,
> = `${"open" | "read" | Extra}_${Name}`;
export interface BuiltIn<Name extends string, Extra extends string> {
  actions: Record<Tool<Name, Extra>, Action>;
  views: Record<Name, WandApp["views"][string]>;
  entries: Record<
    Name,
    {
      title: string;
      launch: `open_${Name}`;
      resume: `read_${Name}`;
      view: Name;
      actions: Tool<Name, Extra>[];
    }
  >;
}

export interface Interaction<State extends Snapshot> {
  name: string;
  title: string;
  /** The outcome and when a person benefits from seeing this view. */
  description?: string;
  permission: string;
  read(actor: Actor, input: z.output<typeof taskResume>): Result<State>;
}

export interface Change<Input, State extends Snapshot> {
  permission: string;
  description?: string;
  run(actor: Actor, input: Input): Result<State>;
}

export interface Form<
  F extends Fields,
  State extends Snapshot,
  Context extends object = object,
> {
  fields: F;
  submit: Change<Edit & Context & { values: Values<F> }, State> & {
    /** Default to a human control. Opt in to let the assistant submit the same draft. */
    visibility?: "app" | "both";
    approval?: "none" | "required";
  };
}

export type LoadModel = (actor: Actor, input: Reference) => Result<string>;

// Keep the one conversion from dynamic action names at the validated dispatch
// boundary. bindTask parses the full strict schema before calling this handler.
function change<Input>(handler: Change<Input, Snapshot>, description: string) {
  return {
    permission: handler.permission,
    description: handler.description ?? description,
    run: (actor: Actor, input: object) => handler.run(actor, input as Input),
  };
}

export function bindInteraction<F extends Fields, Context extends object>(
  source: Interaction<Snapshot>,
  template: string,
  form?: Form<F, Snapshot, Context>,
  model?: {
    load: LoadModel;
    select?: Change<Edit & { part: string }, Snapshot>;
  },
) {
  if (typeof source.read !== "function")
    throw new TypeError("Supply a task reader.");
  if (model && typeof model.load !== "function")
    throw new TypeError("Supply a GLB loader.");
  if (model?.select && typeof model.select.run !== "function")
    throw new TypeError("Supply a part selection handler.");
  if (form && (!form.fields || typeof form.submit?.run !== "function"))
    throw new TypeError("Supply fields and a form submit handler.");
  if (form && model && !model.select)
    throw new TypeError("A model form needs a part selection handler.");
  if (
    form?.submit.visibility &&
    !["app", "both"].includes(form.submit.visibility)
  )
    throw new TypeError("A form submit action must be available in the app.");
  const config = viewConfig.parse({
    name: source.name,
    title: source.title,
    selectable: !!model?.select,
    fields: form?.fields,
  });
  const task = interactionTask(config);
  const { name, title } = config;
  const read = task.handoff.name;
  const interaction = model
    ? `3D model ready. In an interactive host, drag to rotate${model.select ? " or tap a part to select it" : ""}.`
    : "Form ready. In an interactive host, edit the fields and choose Save changes.";
  const purpose =
    source.description ??
    (model
      ? `Show ${title} when the person wants to inspect the 3D model${model.select ? " or point at a part" : ""}.`
      : `Open ${title} when the person wants to review or fill out the form.`);
  const actions: Record<
    string,
    ReturnType<typeof change> & {
      visibility: "app" | "both";
      approval?: "none" | "required";
    }
  > = {};
  if (model?.select) {
    actions[`select_${name}`] = {
      ...change(model.select, `Save the part picked in ${title}.`),
      visibility: "app",
    };
  }
  if (form) {
    const save = change(form.submit, `Save the draft values for ${title}.`);
    actions[`save_${name}`] = {
      ...save,
      description: `${save.description} Call ${read} first. Use its taskId, revision${config.selectable ? " and selectedPart as part. Ask the person to pick an editable part if selectedPart or values is null" : ""}. Send all values, preserving untouched fields. Use a fresh operationId UUID and reuse it on retry.`,
      visibility: form.submit.visibility ?? "app",
      approval: form.submit.approval,
    };
  }
  const feature = bindTask(task, {
    title,
    actions,
    open: {
      description: `${purpose} Pass taskId to reopen the same task. Open only once per turn. On success explain the controls and wait for the person. For a text update use ${read}.`,
      permission: source.permission,
      run: source.read,
      summarize: (state) => `${state.summary}\n${interaction}`,
    },
    summarize: (state) => state.summary,
    readHtml: () =>
      template.replace("__WAND_CONFIG__", () =>
        encodeURIComponent(JSON.stringify(config)),
      ),
  });
  if (model) {
    const load = `load_${name}`;
    const binary: Action = defineAction({
      description: `Load the 3D model for this exact revision of ${title}.`,
      visibility: "app",
      permission: source.permission,
      effect: "read",
      input: taskFieldsSchema,
      output: modelPayload,
      run: async (actor, input) => ({ glb: await model.load(actor, input) }),
      summarize: () => "3D model loaded.",
    });
    feature.actions[load] = binary;
    feature.entries[name]!.actions.push(load);
  }
  return feature;
}
