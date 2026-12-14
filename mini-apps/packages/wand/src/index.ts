import { z } from "zod";
import type { Action } from "./action.js";
import { validateProfile } from "./profile.js";
import type { MiniAppProfile } from "./profile.js";

export { profileSchema, validateProfile } from "./profile.js";
export type { MiniAppProfile } from "./profile.js";
export { bindTask } from "./bind-task.js";
export { defineTask, Select } from "./task.js";
export type { Task, SelectControl } from "./task.js";

export { defineAction, ActionError } from "./action.js";
export type { Actor } from "./action.js";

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
