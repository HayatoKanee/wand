import { z } from "zod";
import { validateProfile } from "./profile.js";
import type { MiniAppProfile } from "./profile.js";

export { profileSchema, validateProfile } from "./profile.js";
export type { MiniAppProfile } from "./profile.js";

export interface Actor {
  readonly id: string;
  readonly permissions: readonly string[];
}

export class ActionError extends Error {}

interface ActionResult {
  data: Record<string, unknown>;
  text: string;
}

interface Action {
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
        const text = summarize(data);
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

interface View {
  title: string;
  readHtml(): string | Promise<string>;
}

export interface WandApp {
  readonly profile: MiniAppProfile;
  readonly actions: Readonly<Record<string, Action>>;
  readonly views: Readonly<Record<string, View>>;
}

export function defineApp<
  const Actions extends Record<string, Action>,
  const Views extends Record<string, View>,
>(definition: {
  id: string;
  title: string;
  version: string;
  actions: Actions;
  views: Views;
  entries: Record<
    string,
    {
      title: string;
      launch: NoInfer<keyof Actions & string>;
      resume: NoInfer<keyof Actions & string>;
      view: NoInfer<keyof Views & string>;
      actions: readonly NoInfer<keyof Actions & string>[];
    }
  >;
}): WandApp {
  const { id, title, version, actions, views, entries } = definition;
  const profile = validateProfile({
    profileVersion: "0.1",
    id,
    title,
    version,
    actions: Object.fromEntries(
      Object.entries(actions).map(([key, action]) => [
        key,
        {
          description: action.description,
          effect: action.effect,
          permission: action.permission,
          approval: action.approval,
          inputSchema: z.toJSONSchema(action.input, { io: "input" }),
          outputSchema: z.toJSONSchema(action.output),
        },
      ]),
    ),
    views: Object.fromEntries(
      Object.entries(views).map(([key, view]) => [key, { title: view.title }]),
    ),
    entries: Object.fromEntries(
      Object.entries(entries).map(([key, { resume, ...entry }]) => [
        key,
        {
          ...entry,
          state: { authority: "server", resume, visibility: "shared" },
          requires: ["interactive-view"],
          fallback: "text",
        },
      ]),
    ),
  });
  return { profile, actions, views };
}
