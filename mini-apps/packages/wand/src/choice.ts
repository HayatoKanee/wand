import type { z } from "zod";
import { ActionError, type Actor } from "./action.js";
import { bindTask } from "./bind-task.js";
import { choiceHtml } from "./choice-html.js";
import {
  choiceConfig,
  choiceTask,
  type choiceState,
  type choiceEdit,
} from "./choice-task.js";
import type { BuiltIn } from "./interaction.js";
import { named, toolNames } from "./named.js";
import type { taskResume } from "./task-definition.js";

export type ChoiceState = z.output<typeof choiceState>;
export type ChoiceEdit = z.output<typeof choiceEdit>;

export interface ChoiceService {
  /** Start a task or return the specified task after checking ownership. */
  read(
    actor: Actor,
    input: z.output<typeof taskResume>,
  ): ChoiceState | Promise<ChoiceState>;
  /** Check ownership, value and revision. Replay a matching operation's original receipt. */
  select(actor: Actor, input: ChoiceEdit): ChoiceState | Promise<ChoiceState>;
}

type Options = z.input<typeof choiceConfig> & {
  description?: string;
  permission: string;
  read: ChoiceService["read"];
  select: { permission: string; run: ChoiceService["select"] };
};

/** Let a person choose one option and the assistant read the saved answer. */
export function defineChoice<const Name extends string>(
  options: Options & { name: Name },
): BuiltIn<Name, "select">;
export function defineChoice(options: Options) {
  const { name, title, question, presentation, select } = options;
  const config = choiceConfig.parse({ name, title, question, presentation });
  if (typeof options.read !== "function" || typeof select?.run !== "function")
    throw new Error("A choice requires read and select handlers.");
  const tools = toolNames(name);
  const purpose =
    options.description ??
    `Show the options for ${config.title}. ${config.question}`;
  return bindTask(choiceTask(config), {
    title: config.title,
    readHtml: () =>
      choiceHtml.replace("__WAND_CONFIG__", () =>
        encodeURIComponent(JSON.stringify(config)),
      ),
    summarize: ({ taskId, revision }) =>
      `${config.title} · Task ${taskId} · Revision ${revision}`,
    open: {
      description: `${purpose} Pass taskId to reopen. For needs_input, wait for the person to choose. For unavailable, explain that there are no options. Check a saved answer with ${tools.read}.`,
      permission: options.permission,
      run: options.read,
    },
    actions: named(tools.select, {
      description: `Save the person's selection for ${config.title}.`,
      permission: select.permission,
      async run(actor: Actor, input: ChoiceEdit) {
        const saved = await select.run(actor, input);
        if (saved.selected !== input.value || saved.revision <= input.revision)
          throw new ActionError(
            "Could not confirm the saved choice. Refresh this task before continuing.",
          );
        return saved;
      },
    }),
  });
}
