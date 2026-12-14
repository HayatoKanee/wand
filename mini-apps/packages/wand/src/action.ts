import type { z } from "zod";

export interface Actor {
  readonly id: string;
  readonly permissions: readonly string[];
}

export class ActionError extends Error {}

interface ActionResult {
  data: Record<string, unknown>;
  text: string;
}

export interface Action {
  description: string;
  effect: "read" | "write";
  permission: string;
  approval: "none" | "required";
  input: z.ZodObject;
  output: z.ZodObject;
  invoke(actor: Actor, rawInput: unknown): Promise<ActionResult>;
}

export function defineAction<
  Input extends z.ZodObject,
  Output extends z.ZodObject,
>(options: {
  description: string;
  effect: Action["effect"];
  permission: string;
  approval?: Action["approval"];
  input: Input;
  output: Output;
  run(
    actor: Actor,
    input: z.output<Input>,
  ): z.input<Output> | Promise<z.input<Output>>;
  summarize(data: z.output<Output>): string;
}): Action {
  const {
    input,
    output,
    run,
    summarize,
    approval = "none",
    description,
    effect,
    permission,
  } = options;
  return {
    description,
    effect,
    permission,
    approval,
    input,
    output,
    async invoke(actor, rawInput) {
      if (!actor.id || !actor.permissions.includes(permission)) {
        throw new ActionError("You are not authorized to perform this action.");
      }
      if (approval === "required") {
        throw new ActionError("This action requires verified approval.");
      }
      const parsed = await input.safeParseAsync(rawInput);
      if (!parsed.success) throw new ActionError("Invalid action input.");
      const data = await output.parseAsync(await run(actor, parsed.data));
      try {
        // A formatter may sort, redact or otherwise mutate its input before it fails.
        // Keep the validated receipt independent of those presentation changes.
        const text = summarize(structuredClone(data));
        if (!text.trim())
          throw new Error("An action must provide a text result.");
        return { data, text };
      } catch (error) {
        if (effect === "read") throw error;
        return {
          data,
          text: "The change was saved. Reopen the task for its current state.",
        };
      }
    },
  };
}
