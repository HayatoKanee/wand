import { z } from "zod";
import type { Action } from "./action.js";
import { validateProfile } from "./profile.js";
import type { MiniAppProfile } from "./profile.js";

interface View {
  title: string;
  readHtml(): string | Promise<string>;
}

export interface WandApp {
  /** Guidance for the assistant delivered at MCP initialization. */
  readonly instructions?: string;
  readonly profile: MiniAppProfile;
  readonly actions: Readonly<Record<string, Action>>;
  readonly views: Readonly<Record<string, View>>;
}

type Identity = {
  id: string;
  title: string;
  version: string;
  instructions?: string;
};

interface Feature<
  Actions extends Record<string, Action> = Record<string, Action>,
  Views extends Record<string, View> = Record<string, View>,
> {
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
}

// Each feature resolves its own references, even when the app has many entries.
type CheckedFeatures<F extends readonly Feature[]> = {
  [K in keyof F]: Feature<F[K]["actions"], F[K]["views"]>;
};

function merge<T>(kind: string, parts: readonly Record<string, T>[]) {
  const result: Record<string, T> = Object.create(null);
  for (const part of parts) {
    for (const [name, value] of Object.entries(part)) {
      if (Object.hasOwn(result, name))
        throw new Error(`Duplicate ${kind} "${name}" across features.`);
      result[name] = value;
    }
  }
  return result;
}

function compose(
  definition: Feature | { features: readonly Feature[] },
): Feature {
  if (!("features" in definition)) return definition;
  if (
    "actions" in definition ||
    "views" in definition ||
    "entries" in definition
  )
    throw new Error("Use either features or a flat app definition.");
  const { features } = definition;
  const actions = merge(
    "action",
    features.map((f) => f.actions),
  );
  const views = merge(
    "view",
    features.map((f) => f.views),
  );
  const entries = merge(
    "entry",
    features.map((f) => f.entries),
  );
  for (const feature of features) {
    for (const [name, entry] of Object.entries(feature.entries)) {
      if (
        !Object.hasOwn(feature.views, entry.view) ||
        entry.actions.some((key) => !Object.hasOwn(feature.actions, key))
      )
        throw new Error(
          `Entry "${name}" must use its own feature's actions and views.`,
        );
    }
  }
  return { actions, views, entries };
}

export function defineApp<
  const Actions extends Record<string, Action>,
  const Views extends Record<string, View>,
  const F extends readonly Feature[],
>(
  definition: Identity &
    (
      | (Feature<Actions, Views> & { features?: never })
      | {
          features: F & CheckedFeatures<F>;
          actions?: never;
          views?: never;
          entries?: never;
        }
    ),
): WandApp {
  const { id, title, version } = definition;
  const instructions = z
    .string()
    .trim()
    .min(1)
    .max(4096)
    .optional()
    .parse(definition.instructions);
  const { actions, views, entries } = compose(definition);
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
  for (const entry of Object.values(profile.entries)) {
    for (const name of [entry.launch, entry.state.resume]) {
      if (actions[name]?.visibility === "app")
        throw new Error(`The assistant must be able to discover "${name}".`);
    }
  }
  return { profile, actions, views, instructions };
}
