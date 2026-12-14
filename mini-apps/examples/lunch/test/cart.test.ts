import { nodeRuntime } from "../src/server/node.ts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { SqliteCartStore } from "../src/server/sqlite-cart.ts";
import { totalPence } from "../src/cart/domain.ts";

test("a saved draft survives reopening and retries apply at most once", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "wand-cart-"));
  const path = join(directory, "draft.sqlite");
  const original = new SqliteCartStore(nodeRuntime(path).openDatabase);
  const reopened = new SqliteCartStore(nodeRuntime(path).openDatabase);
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
  const receipt = original.edit("alice", first);
  const unchanged = { ...first, operationId: randomUUID(), revision: 1 };
  assert.deepEqual(original.edit("alice", unchanged), receipt);
  assert.equal(totalPence(receipt), 1560);
  assert.equal(totalPence(original.edit("alice", second)), 1710);
  original.close();

  assert.deepEqual(reopened.read("alice"), {
    portions: 2,
    drink: true,
    revision: 2,
  });
  assert.deepEqual(reopened.edit("alice", first), receipt);
  assert.deepEqual(reopened.edit("alice", unchanged), receipt);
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

test("a pre-beta cart recovers old receipts and records new ones", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "wand-cart-legacy-"));
  const path = join(directory, "draft.sqlite");
  const legacy = new DatabaseSync(path);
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
  legacy.exec(`CREATE TABLE carts (owner TEXT PRIMARY KEY, portions INTEGER, drink INTEGER, revision INTEGER);
    CREATE TABLE cart_edits (owner TEXT, operation TEXT, input TEXT, PRIMARY KEY(owner,operation));
    INSERT INTO carts VALUES ('alice',2,1,2);`);
  const insert = legacy.prepare("INSERT INTO cart_edits VALUES ('alice',?,?)");
  for (const e of [first, second])
    insert.run(
      e.operationId,
      JSON.stringify([e.revision, e.portions, e.drink]),
    );
  legacy.close();
  const store = new SqliteCartStore(nodeRuntime(path).openDatabase);
  t.after(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const firstReceipt = { portions: 2, drink: false, revision: 1 };
  assert.deepEqual(store.edit("alice", first), firstReceipt);
  const third = {
    operationId: randomUUID(),
    revision: 2,
    portions: 1,
    drink: true,
  };
  const latest = store.edit("alice", third);
  assert.equal(latest.revision, 3);
  assert.deepEqual(store.edit("alice", second), {
    portions: 2,
    drink: true,
    revision: 2,
  });
  assert.deepEqual(store.edit("alice", first), firstReceipt);
  assert.deepEqual(store.read("alice"), latest);
});
