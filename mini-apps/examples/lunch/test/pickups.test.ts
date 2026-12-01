import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { PickupStore } from "../src/pickup/store.ts";
import { pickupFeature } from "../src/pickup/feature.ts";

test("selection, receipts and rescheduling survive restart and belong to one account", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "wand-pickups-"));
  const path = join(dir, "app.sqlite");
  const store = new PickupStore(path),
    reopened = new PickupStore(path);
  t.after(() => {
    store.close();
    reopened.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const a = store.read("a"),
    b = store.read("b");
  const id = a.reservations[1]!.id;
  const edit = { reservationId: id, revision: 0, operationId: randomUUID() };
  assert.throws(() => store.change("b", edit), /unavailable/);
  assert.throws(() => store.change("a", { ...edit, time: "13:00" }), /Select/);
  const selected = store.change("a", edit);
  const change = {
    ...edit,
    revision: 1,
    operationId: randomUUID(),
    time: "13:00" as const,
  };
  const receipt = store.change("a", change);
  store.close();
  assert.deepEqual(reopened.read("a"), receipt);
  assert.deepEqual(reopened.read("b"), b);
  assert.equal(receipt.reservations[0]!.time, a.reservations[0]!.time);
  assert.equal(receipt.reservations[1]!.time, "13:00");
  assert.deepEqual(reopened.change("a", edit), selected);
  assert.deepEqual(reopened.change("a", change), receipt);
  assert.throws(
    () => reopened.change("a", { ...change, time: "12:30" }),
    /operation ID/,
  );
  assert.throws(
    () => reopened.change("a", { ...change, operationId: randomUUID() }),
    /changed/,
  );
  const feature = pickupFeature(reopened, async () => "");
  await assert.rejects(
    feature.actions.reschedule_pickup.invoke(
      { id: "a", permissions: ["pickup:read"] },
      change,
    ),
    /not authorized/,
  );
});
