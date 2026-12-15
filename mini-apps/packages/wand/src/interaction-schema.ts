import { z } from "zod";
import { featureKey, toolNames } from "./named.js";
import {
  taskEditFields,
  taskFields,
  type TaskActions,
} from "./task-definition.js";

// These are the only field descriptions that can cross into a built-in view.
// Values and task references travel separately in authenticated tool results.
const label = z.string().trim().min(1).max(120);
const field = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("text"),
    label,
    maxLength: z.int().min(1).max(4000).optional(),
  }),
  z
    .strictObject({
      type: z.literal("number"),
      label,
      min: z.number().optional(),
      max: z.number().optional(),
      integer: z.boolean().optional(),
    })
    .overwrite((spec) => {
      // HTML steps start at min. Use the same integer bounds for the view
      // and the tool schema, including when a product supplies fractional limits.
      if (!spec.integer) return spec;
      return {
        ...spec,
        min: spec.min === undefined ? undefined : Math.ceil(spec.min),
        max: spec.max === undefined ? undefined : Math.floor(spec.max),
      };
    }),
  z.strictObject({
    type: z.literal("select"),
    label,
    options: z.array(label).min(1).max(100).readonly(),
  }),
  z.strictObject({ type: z.literal("checkbox"), label }),
]);

export type Fields = Readonly<Record<string, z.input<typeof field>>>;
export type Values<F extends Fields> = {
  -readonly [K in keyof F]: F[K] extends { type: "number" }
    ? number
    : F[K] extends { type: "checkbox" }
      ? boolean
      : F[K] extends {
            type: "select";
            options: readonly (infer T extends string)[];
          }
        ? T
        : string;
};

const key = z
  .string()
  .regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/)
  .refine(
    (name) => !Object.hasOwn(Object.prototype, name) && name !== "prototype",
  );
export const viewConfig = z
  .strictObject({
    name: z.string().regex(featureKey),
    title: label,
    selectable: z.boolean(),
    fields: z
      .record(key, field)
      .refine((fields) => {
        const count = Object.keys(fields).length;
        return count > 0 && count <= 32;
      })
      .optional(),
  })
  .refine(
    (config) =>
      !config.selectable || toolNames(config.name).select.length <= 64,
    "Use at most 57 characters for a selectable feature.",
  );
export type ViewConfig = z.output<typeof viewConfig>;

function validator(spec: z.output<typeof field>) {
  switch (spec.type) {
    case "text":
      return z
        .string()
        .min(1)
        .max(spec.maxLength ?? 500);
    case "number": {
      let value: z.ZodNumber = spec.integer ? z.int() : z.number();
      if (spec.min !== undefined) value = value.min(spec.min);
      if (spec.max !== undefined) value = value.max(spec.max);
      if (
        spec.min !== undefined &&
        spec.max !== undefined &&
        spec.min > spec.max
      )
        throw new Error("A field's minimum cannot exceed its maximum.");
      return value;
    }
    case "select":
      if (new Set(spec.options).size !== spec.options.length)
        throw new Error("Select options must be unique.");
      return z.enum(spec.options);
    case "checkbox":
      return z.boolean();
  }
}

export const partName = z.string().min(1).max(128);
const glbHeader = "Z2xURgIAAA";
const modelLimit = 4 * 1024 * 1024;

// QuickJS retains backtracking state for a greedy match over the entire file.
// Find the first non-alphabet character and allow only trailing padding.
function isEncodedModel(data: string) {
  if (
    data.length > modelLimit ||
    data.length % 4 !== 0 ||
    !data.startsWith(glbHeader)
  )
    return false;
  const end = data.search(/[^A-Za-z0-9+/]/);
  if (end === -1) return true;
  return end >= data.length - 2 && /^={1,2}$/.test(data.slice(end));
}

export const modelPayload = z.strictObject({
  // A binary glTF 2 header in standard base64. QuickJS has no global atob.
  glb: z
    .string()
    .min(28)
    .max(modelLimit)
    .refine(isEncodedModel)
    .meta({ pattern: `^${glbHeader}[A-Za-z0-9+/]+={0,2}$` }),
});

/** Reconstruct the same strict task and write schemas on both sides. */
export function interactionTask(config: ViewConfig) {
  const { name, fields, selectable } = config;
  const tools = toolNames(name);
  const values =
    fields &&
    z.strictObject(
      Object.fromEntries(
        Object.entries(fields).map(([key, field]) => [
          key,
          validator(field).describe(field.label),
        ]),
      ),
    );
  const result = z.strictObject({
    ...taskFields,
    summary: z.string().trim().min(1).max(1000),
  });
  const selected = result.extend({ selectedPart: partName.nullable() });
  // Some parts have no editable values. The service can leave them view-only.
  const state = selectable
    ? values
      ? selected.extend({ values: values.nullable() })
      : selected
    : values
      ? result.extend({ values })
      : result;
  const actions: TaskActions = {};
  if (selectable)
    actions[tools.select] = z.strictObject({
      ...taskEditFields,
      part: partName,
    });
  if (values)
    actions[tools.save] = z.strictObject({
      ...taskEditFields,
      ...(selectable && { part: partName }),
      values,
    });
  return {
    name,
    title: config.title,
    state,
    actions,
    tools,
    launch: tools.open,
    handoff: {
      name: tools.read,
      description: `Read the saved ${config.title} for this conversation's taskId without opening a view. Always read the latest revision before editing. If the task is unclear, ask which one.`,
    },
    // The prebuilt renderer consumes the validated state directly.
    view: () => [],
  };
}
