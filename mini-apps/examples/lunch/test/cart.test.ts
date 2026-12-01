import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { SqliteCartStore } from "../src/server/sqlite-cart.ts";
import { totalPence } from "../src/cart/domain.ts";

test("a saved draft survives reopening and retries apply at most once", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "wand-cart-"));
  const path = join(directory, "draft.sqlite");
  const original = new SqliteCartStore(path);
  const reopened = new SqliteCartStore(path);
  t.after(() => {
    original.close();
    reopened.close();
    rmSync(directory, { recursive: true, force: true });
  });

  const first = {
    operationId: randomUUID(),
    revision: 0,
    portions: 2,
    drink: false,
  };
  const second = {
    operationId: randomUUID(),
    revision: 1,
    portions: 2,
    drink: true,
  };
  assert.equal(totalPence(original.edit("alice", first)), 1560);
  assert.equal(totalPence(original.edit("alice", second)), 1710);
  original.close();

  assert.deepEqual(reopened.read("alice"), {
    portions: 2,
    drink: true,
    revision: 2,
  });
  assert.equal(reopened.edit("alice", first).revision, 2);
  assert.throws(
    () => reopened.edit("alice", { ...first, drink: true }),
    /operation ID/,
  );
  assert.throws(
    () => reopened.edit("alice", { ...first, operationId: randomUUID() }),
    /cart changed/,
  );
  assert.throws(
    () =>
      reopened.edit("alice", {
        ...second,
        operationId: randomUUID(),
        revision: 2,
        portions: 3,
      }),
    /exceed the £18 lunch budget/,
  );
  assert.equal(reopened.read("alice").revision, 2);
  assert.deepEqual(reopened.read("bob"), {
    portions: 1,
    drink: false,
    revision: 0,
  });
});
