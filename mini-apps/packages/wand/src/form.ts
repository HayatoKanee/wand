import { formHtml } from "./form-html.js";
import {
  bindInteraction,
  type BuiltIn,
  type Form,
  type Interaction,
  type SavedForm,
} from "./interaction.js";
import type { Fields } from "./interaction-schema.js";

export type { Fields, Values } from "./interaction-schema.js";
export type { Edit, SavedForm } from "./interaction.js";

export type FormService<F extends Fields> = Pick<
  Interaction<SavedForm<F>>,
  "read"
> & {
  save: Form<F, SavedForm<F>>["submit"]["run"];
};

type FormOptions<F extends Fields> = Interaction<SavedForm<NoInfer<F>>> &
  Form<F, SavedForm<NoInfer<F>>>;

/** Build a form, a text read and one typed draft action from the same fields. */
export function defineForm<const Name extends string, const F extends Fields>(
  options: FormOptions<F> & { name: Name },
): BuiltIn<Name, "save">;
export function defineForm<F extends Fields>(options: FormOptions<F>) {
  return bindInteraction(options, formHtml, options);
}
