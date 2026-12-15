import { z } from "zod";
import type { SelectControl } from "./task-definition.js";

// Only the public option crosses this boundary. An option's input can
// contain other arguments that are meaningful only to the view.
export const choiceOption = z.strictObject({
  value: z.string().min(1),
  label: z.string().regex(/\S/),
  detail: z.string().optional(),
});
const question = z.string().regex(/\S/);

/** An observation of a saved choice, never proof of approval. */
export const choiceInteraction = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("needs_input"),
    question,
    options: z.array(choiceOption).min(1),
  }),
  z.strictObject({
    status: z.literal("answered"),
    question,
    answer: choiceOption,
  }),
  z.strictObject({ status: z.literal("unavailable"), question }),
]);
export type ChoiceInteraction = z.infer<typeof choiceInteraction>;

export function describeChoice(
  controls: SelectControl | readonly SelectControl[],
  action: string,
): ChoiceInteraction {
  const list: readonly SelectControl[] = Array.isArray(controls)
    ? controls
    : [controls];
  const matches = list.filter((control) => control.onSelect === action);
  const [choice] = matches;
  if (!choice || matches.length !== 1)
    throw new Error(`Expected one Select for handoff.ask "${action}".`);
  const { title: question, value } = choice;
  const options = choice.options.map(({ value, label, detail }) =>
    detail === undefined ? { value, label } : { value, label, detail },
  );
  if (value !== null)
    return choiceInteraction.parse({
      status: "answered",
      question,
      answer: options.find((item) => item.value === value),
    });
  return choiceInteraction.parse(
    options.length
      ? { status: "needs_input", question, options }
      : { status: "unavailable", question },
  );
}

export function choiceText(result: ChoiceInteraction): string {
  const describe = ({ label, detail }: z.infer<typeof choiceOption>) =>
    detail ? `${label} (${detail})` : label;
  switch (result.status) {
    case "needs_input":
      return [
        result.question,
        ...result.options.map((item) => `- ${describe(item)}`),
      ].join("\n");
    case "answered":
      return `Saved choice: ${describe(result.answer)}.`;
    case "unavailable":
      return "No choices are available.";
  }
}
