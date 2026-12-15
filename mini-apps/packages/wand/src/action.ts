import type { z } from "zod";

export interface Actor {
  readonly id: string;
  readonly permissions: readonly string[];
}

export class ActionError extends Error {}

interface ActionResult<Data> {
  data: Data;
  text: string;
}

// The embedded runtime does not provide structuredClone.
export function copyResult<T>(data: T): T {
  return typeof structuredClone === "function"
    ? structuredClone(data)
    : JSON.parse(JSON.stringify(data));
}

/** Tool discovery in MCP Apps. This hint cannot establish a person's approval. */
export type Visibility = "model" | "app" | "both";

export interface Action<
  Data extends Record<string, unknown> = Record<string, unknown>,
> {
  visibility?: Visibility;
  description: string;
  effect: "read" | "write";
  permission: string;
  approval: "none" | "required";
  input: z.ZodObject;
  output: z.ZodObject;
  invoke(actor: Actor, rawInput: unknown): Promise<ActionResult<Data>>;
}

export function defineAction<
  Input extends z.ZodObject,
  Output extends z.ZodObject,
>(options: {
  description: string;
  effect: Action["effect"];
  permission: string;
  approval?: Action["approval"];
  visibility?: Visibility;
  input: Input;
  output: Output;
  run(
    actor: Actor,
    input: z.output<Input>,
  ): z.input<Output> | Promise<z.input<Output>>;
  summarize(data: z.output<Output>): string;
}): Action<z.output<Output>> {
  const {
    input,
    output,
    run,
    summarize,
    approval = "none",
    visibility = "both",
    description,
    effect,
    permission,
  } = options;
  if (!["model", "app", "both"].includes(visibility))
    throw new Error("Invalid action visibility.");
  return {
    visibility,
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
        const text = summarize(copyResult(data));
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
