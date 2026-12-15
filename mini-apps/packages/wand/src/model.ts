import { modelHtml } from "./model-html.js";
import {
  bindInteraction,
  type BuiltIn,
  type Change,
  type Edit,
  type Form,
  type Interaction,
  type LoadModel,
  type Snapshot,
} from "./interaction.js";
import type { Fields, Values } from "./interaction-schema.js";

export type { Edit, Reference, Snapshot } from "./interaction.js";
export type ModelSource = Pick<Interaction<Snapshot>, "read"> & {
  load: LoadModel;
};
export type Selection = { selectedPart: string | null };
type Part = { part: string };
export type ModelState<F extends Fields> = Snapshot &
  Selection & { values: Values<F> | null };
type Selectable<S extends Snapshot> = Interaction<S> & {
  select: Change<Edit & Part, S>;
};

type Model<Name extends string> = { name: Name; load: LoadModel };
type ReadOnly = Interaction<Snapshot> & { select?: never; form?: never };
type Picker = Selectable<Snapshot & Selection> & { form?: never };
type Editor<F extends Fields> = Selectable<ModelState<NoInfer<F>>> & {
  form: Form<F, ModelState<NoInfer<F>>, Part>;
};

// A product supplies methods. The feature owns permissions and tool visibility.
type PartService<State extends Snapshot & Selection> = Pick<
  Interaction<State>,
  "read"
> & {
  load: LoadModel;
  select: Selectable<State>["select"]["run"];
};
export type ModelPickerService = PartService<Snapshot & Selection>;
export type ModelEditorService<F extends Fields> = PartService<
  ModelState<F>
> & {
  save: Editor<F>["form"]["submit"]["run"];
};

/** A self-contained GLB view, optionally with part selection and a draft form. */
export function defineModel<const Name extends string>(
  options: Model<Name> & ReadOnly,
): BuiltIn<Name, "load">;
export function defineModel<const Name extends string>(
  options: Model<Name> & Picker,
): BuiltIn<Name, "load" | "select">;
export function defineModel<const Name extends string, const F extends Fields>(
  options: Model<Name> & Editor<F>,
): BuiltIn<Name, "load" | "select" | "save">;
export function defineModel<F extends Fields>(
  options: Model<string> & (ReadOnly | Picker | Editor<F>),
) {
  return bindInteraction(options, modelHtml, options.form, options);
}
