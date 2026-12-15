type Values = Record<string, unknown>;

export interface SavedFields {
  revision: number;
  part: string | null;
  values: Values | null;
}

type Draft = SavedFields & { values: Values };
export type DraftState =
  | { kind: "clean" }
  | { kind: "draft"; draft: Draft }
  | { kind: "conflict"; draft: Draft; changed: string[] | null };

/** A refresh can acknowledge a save, but cannot rebase a draft onto another part. */
export function reconcileDraft(saved: SavedFields, draft: Draft): DraftState {
  const { values } = saved;
  if (!values || saved.part !== draft.part)
    return { kind: "conflict", draft, changed: null };
  const changed = Object.keys(draft.values).filter(
    (key) => draft.values[key] !== values[key],
  );
  if (!changed.length) return { kind: "clean" };
  if (saved.revision === draft.revision) return { kind: "draft", draft };
  return { kind: "conflict", draft, changed };
}
