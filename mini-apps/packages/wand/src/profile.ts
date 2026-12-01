import { z } from "zod";

const key = z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/);
const title = z.string().min(1).max(120);
const description = z.string().min(1).max(800);
const objectSchema = z.looseObject({ type: z.literal("object") });

export const profileSchema = z.strictObject({
  profileVersion: z.literal("0.1"),
  id: z
    .string()
    .max(128)
    .regex(/^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/),
  title,
  version: z
    .string()
    .max(64)
    .regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/),
  actions: z.record(
    key,
    z.strictObject({
      description,
      effect: z.enum(["read", "write"]),
      permission: z.string().min(1).max(120),
      approval: z.enum(["none", "required"]),
      inputSchema: objectSchema,
      outputSchema: objectSchema,
    }),
  ),
  views: z.record(key, z.strictObject({ title })),
  entries: z
    .record(
      key,
      z.strictObject({
        title,
        launch: key,
        view: key,
        actions: z.array(key).min(1),
        state: z.strictObject({
          authority: z.literal("server"),
          resume: key,
          visibility: z.literal("shared"),
        }),
        requires: z.tuple([z.literal("interactive-view")]),
        fallback: z.literal("text"),
      }),
    )
    .refine(
      (entries) => Object.keys(entries).length > 0,
      "An app must declare at least one entry point.",
    )
    .meta({ minProperties: 1 }),
});

export type MiniAppProfile = z.output<typeof profileSchema>;

export function validateProfile(value: unknown): MiniAppProfile {
  const profile = profileSchema.parse(value);
  const launches = new Set<string>();

  for (const [name, entry] of Object.entries(profile.entries)) {
    if (!Object.hasOwn(profile.views, entry.view)) {
      throw new Error(`Entry "${name}" refers to an unknown view.`);
    }
    if (launches.has(entry.launch)) {
      throw new Error(`Entry "${name}" reuses another entry's launch action.`);
    }
    launches.add(entry.launch);
    if (
      !entry.actions.includes(entry.launch) ||
      entry.actions.some((action) => !Object.hasOwn(profile.actions, action))
    ) {
      throw new Error(
        `Entry "${name}" must include its launch and only known actions.`,
      );
    }
    if (
      !entry.actions.includes(entry.state.resume) ||
      profile.actions[entry.state.resume]?.effect !== "read" ||
      profile.actions[entry.state.resume]?.approval !== "none"
    ) {
      throw new Error(
        `Entry "${name}" must resume through a read action in the entry.`,
      );
    }
  }
  return profile;
}
