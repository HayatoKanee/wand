import { z } from "zod";
import { choiceOption } from "./choice-interaction.js";
import { featureKey, toolNames } from "./named.js";
import {
  defineTask,
  Select,
  taskEditFields,
  taskFields,
} from "./task-definition.js";

// Only these developer-authored fields travel in the static HTML resource.
export const choiceConfig = z.strictObject({
  name: z.string().regex(featureKey).max(57),
  title: z.string().trim().min(1),
  question: z.string().trim().min(1),
  presentation: z.enum(["buttons", "menu"]).default("buttons"),
});

export const choiceState = z
  .strictObject({
    ...taskFields,
    options: z.array(choiceOption),
    selected: choiceOption.shape.value.nullable(),
  })
  .refine(({ options, selected }) => {
    const values = new Set(options.map(({ value }) => value));
    return (
      values.size === options.length &&
      (selected === null || values.has(selected))
    );
  }, "Offer unique options and select only an offered value.");

export const choiceEdit = z.strictObject({
  ...taskEditFields,
  value: choiceOption.shape.value,
});

export function choiceTask({
  name,
  title,
  question,
  presentation,
}: z.output<typeof choiceConfig>) {
  const tools = toolNames(name);
  return defineTask({
    name,
    title,
    state: choiceState,
    launch: tools.open,
    handoff: {
      name: tools.read,
      ask: tools.select,
      description: `Check the person's saved choice for ${title}. Use the shared taskId and include expectedRevision when supplied. If the choice changed, ask the person to check it again. A choice never authorizes a transaction.`,
    },
    actions: { [tools.select]: choiceEdit },
    view: ({ state }) =>
      Select({
        title: question,
        presentation,
        value: state.selected,
        options: state.options,
        onSelect: tools.select,
        input: (value) => ({ value }),
      }),
  });
}
