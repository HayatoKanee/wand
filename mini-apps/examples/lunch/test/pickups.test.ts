import { nodeRuntime } from "../src/server/node.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { ActionError } from "@wand/sdk";
import { PickupError } from "../src/pickup/service.ts";
import { PickupStore } from "../src/pickup/store.ts";
import { pickupFeature } from "../src/pickup/feature.ts";
import { pickupRead, pickupState } from "../src/pickup/contract.ts";

test("each task keeps its selection when another task edits the same account", async (t) => {
  const store = new PickupStore(nodeRuntime(":memory:"));
  t.after(() => store.close());
  const { actions } = pickupFeature(store, async () => "");
  const actor = {
    id: "customer",
    permissions: ["pickup:read", "pickup:select", "pickup:reschedule"],
  };
  const read = async (taskId?: string) =>
    pickupRead.parse(
      (await actions.open_pickups.invoke(actor, { taskId })).data,
    );
  const edit = (taskId: string, reservationId: string, revision: number) => ({
    taskId,
    reservationId,
    revision,
    operationId: randomUUID(),
  });

  const a = await read();
  const rice = a.reservations[1]!;
  const noodles = a.reservations[0]!;
  const first = edit(a.taskId, rice.id, a.revision);
  await actions.select_pickup.invoke(actor, first);
  const b = await read();
  assert.notEqual(b.taskId, a.taskId);
  assert.equal(b.selectedId, null);
  assert.equal(b.interaction.status, "needs_input");
  await actions.select_pickup.invoke(
    actor,
    edit(b.taskId, noodles.id, b.revision),
  );
  const move = (
    taskId: string | undefined,
    reservationId: string,
    revision: number,
  ) =>
    actions.reschedule_pickup.invoke(actor, {
      taskId,
      reservationId,
      revision,
      time: "13:00",
      operationId: randomUUID(),
    });
  await assert.rejects(move(a.taskId, rice.id, 1), /changed/);
  const current = await read(a.taskId);
  assert.equal(current.selectedId, rice.id);
  assert.equal(current.interaction.status, "answered");
  assert.equal(current.interaction.answer.value, rice.id);
  assert.equal((await read(b.taskId)).selectedId, noodles.id);
  await assert.rejects(
    move(undefined, rice.id, current.revision),
    /Invalid action input/,
  );
  await assert.rejects(
    move(a.taskId, noodles.id, current.revision),
    /Select this reservation/,
  );
  await assert.rejects(
    actions.select_pickup.invoke(actor, { ...first, taskId: b.taskId }),
    /operation ID/,
  );
  await assert.rejects(read(randomUUID()), /unavailable/);
  await assert.rejects(read("unknown"), /Invalid action input/);
  assert.deepEqual((await read(a.taskId)).reservations, a.reservations);

  await move(a.taskId, current.selectedId, current.revision);
  const saved = await read(b.taskId);
  assert.equal(saved.revision, 3);
  assert.equal(saved.selectedId, noodles.id);
  assert.deepEqual(saved.reservations, [noodles, { ...rice, time: "13:00" }]);
  assert.equal((await read()).selectedId, null);
});

test("selection, receipts and rescheduling survive restart and belong to one account", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "wand-pickups-"));
  const path = join(dir, "app.sqlite");
  const store = new PickupStore(nodeRuntime(path)),
    reopened = new PickupStore(nodeRuntime(path));
  t.after(() => {
    store.close();
    reopened.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const a = store.read("a"),
    b = store.read("b");
  const id = a.reservations[1]!.id;
  const edit = {
    taskId: a.taskId,
    reservationId: id,
    revision: 0,
    operationId: randomUUID(),
  };
  assert.throws(() => store.read("b", a.taskId), /unavailable/);
  assert.throws(() => store.change("b", edit), /unavailable/);
  assert.throws(
    () => store.change("b", { ...edit, taskId: b.taskId }),
    /unavailable/,
  );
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
  assert.deepEqual(reopened.read("a", a.taskId), receipt);
  assert.deepEqual(reopened.read("b", b.taskId), b);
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

test("upgrading the starter preserves times and drops the old account-wide selection", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "wand-upgrade-"));
  const path = join(dir, "app.sqlite");
  const original = new DatabaseSync(path);
  const reservations = [
    { id: randomUUID(), label: "Noodle lunch", time: "11:30" },
    { id: randomUUID(), label: "Rice lunch", time: "13:00" },
  ];
  original.exec(`CREATE TABLE pickup_history (
    owner TEXT NOT NULL, revision INTEGER NOT NULL, operation TEXT, request TEXT, snapshot TEXT NOT NULL,
    PRIMARY KEY(owner,revision), UNIQUE(owner,operation)
  ) STRICT;`);
  original
    .prepare(
      "INSERT INTO pickup_history(owner,revision,snapshot) VALUES (?,2,?)",
    )
    .run(
      "a",
      JSON.stringify({
        revision: 2,
        selectedId: reservations[1]!.id,
        reservations,
      }),
    );
  original.close();
  const store = new PickupStore(nodeRuntime(path));
  t.after(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const state = store.read("a");
  assert.equal(state.revision, 2);
  assert.equal(state.selectedId, null);
  assert.deepEqual(state.reservations, reservations);
  assert.deepEqual(store.read("a", state.taskId), state);
});

test("pickup bindings accept an asynchronous service without opening SQLite", async () => {
  const taskId = randomUUID();
  const snapshot = pickupState.parse({
    taskId,
    revision: 0,
    selectedId: null,
    reservations: [
      { id: randomUUID(), label: "First", time: "11:30" },
      { id: randomUUID(), label: "Second", time: "12:00" },
    ],
  });
  const { actions } = pickupFeature(
    {
      async read(owner, requested) {
        assert.equal(owner, "owner");
        assert.equal(requested, taskId);
        return snapshot;
      },
      async change(owner, edit) {
        assert.equal(owner, "owner");
        assert.equal(edit.taskId, taskId);
        throw new PickupError("Reservation no longer available.");
      },
    },
    async () => "",
  );
  const actor = { id: "owner", permissions: ["pickup:read", "pickup:select"] };
  const { interaction, ...opened } = pickupRead.parse(
    (await actions.open_pickups.invoke(actor, { taskId })).data,
  );
  assert.deepEqual(opened, snapshot);
  assert.deepEqual(interaction, {
    status: "needs_input",
    question: "Which pickup would you like to change?",
    options: snapshot.reservations.map(({ id, label, time }) => ({
      value: id,
      label,
      detail: time,
    })),
  });
  await assert.rejects(
    actions.select_pickup.invoke(actor, {
      taskId,
      revision: 0,
      operationId: randomUUID(),
      reservationId: snapshot.reservations[0]!.id,
    }),
    (error) =>
      error instanceof ActionError &&
      error.message === "Reservation no longer available.",
  );
});
