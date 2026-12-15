import assert from "node:assert/strict";
import { test } from "node:test";
import { reconcileDraft } from "../dist/form-draft.js";

const saved = { revision: 1, part: "base", values: { size: 9, lit: false } };
const draft = { ...saved, values: { size: 12, lit: false } };

test("an unchanged field or a confirmed save clears the local draft", () => {
  assert.deepEqual(reconcileDraft(saved, saved), { kind: "clean" });
  assert.deepEqual(reconcileDraft(saved, draft), { kind: "draft", draft });
  assert.deepEqual(reconcileDraft({ ...draft, revision: 2 }, draft), {
    kind: "clean",
  });
});

test("refreshes compare against the original draft until it is resolved", () => {
  const conflict = reconcileDraft({ ...saved, revision: 2 }, draft);
  assert.deepEqual(conflict, { kind: "conflict", draft, changed: ["size"] });
  const changed = { ...draft, revision: 3, values: { size: 12, lit: true } };
  assert.deepEqual(reconcileDraft(changed, conflict.draft), {
    kind: "conflict",
    draft,
    changed: ["lit"],
  });
});

test("matching values on another part cannot acknowledge a save", () => {
  for (const next of [{ part: "cap" }, { values: null }]) {
    const updated = { ...draft, ...next, revision: 2 };
    assert.deepEqual(reconcileDraft(updated, draft), {
      kind: "conflict",
      draft,
      changed: null,
    });
  }
});
