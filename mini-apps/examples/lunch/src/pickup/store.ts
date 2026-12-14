import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pickupState } from "./contract.ts";
import type { PickupEdit, PickupState, ScheduleEdit } from "./contract.ts";
import { PickupError, type PickupService } from "./service.ts";

export class PickupStore implements PickupService {
  #db?: DatabaseSync;
  readonly #path: string;
  constructor(path: string) {
    this.#path = path;
  }

  #open() {
    if (this.#db) return this.#db;
    mkdirSync(dirname(this.#path), { recursive: true, mode: 0o700 });
    const db = new DatabaseSync(this.#path);
    try {
      db.exec(`PRAGMA busy_timeout = 5000;
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS pickup_history (
          owner TEXT NOT NULL, revision INTEGER NOT NULL, operation TEXT, request TEXT, snapshot TEXT NOT NULL,
          PRIMARY KEY(owner,revision), UNIQUE(owner,operation)
        ) STRICT;
        CREATE TABLE IF NOT EXISTS pickup_tasks (
          task_id TEXT PRIMARY KEY, owner TEXT NOT NULL, selected_id TEXT
        ) STRICT;`);
    } catch (err) {
      db.close();
      throw err;
    }
    this.#db = db;
    return db;
  }

  read(owner: string, taskId?: string): PickupState {
    const db = this.#open();
    if (taskId === undefined) {
      taskId = randomUUID();
      db.prepare(
        "INSERT INTO pickup_history(owner,revision,snapshot) VALUES (?,0,?) ON CONFLICT(owner,revision) DO NOTHING",
      ).run(
        owner,
        JSON.stringify({
          revision: 0,
          reservations: [
            { id: randomUUID(), label: "Noodle lunch", time: "11:30" },
            { id: randomUUID(), label: "Rice lunch", time: "12:00" },
          ],
        }),
      );
      db.prepare("INSERT INTO pickup_tasks(task_id,owner) VALUES (?,?)").run(
        taskId,
        owner,
      );
    }
    // Read the account's times and this task's selection in the same SQLite snapshot.
    const row = db
      .prepare(
        `
      SELECT h.snapshot, t.selected_id FROM pickup_tasks t
      JOIN pickup_history h ON h.owner = t.owner
      WHERE t.task_id = ? AND t.owner = ?
      ORDER BY h.revision DESC LIMIT 1
    `,
      )
      .get(taskId, owner);
    if (!row) throw new PickupError("This pickup task is unavailable.");
    return pickupState.parse({
      ...JSON.parse(String(row.snapshot)),
      taskId,
      selectedId: row.selected_id,
    });
  }

  change(owner: string, input: PickupEdit | ScheduleEdit): PickupState {
    const db = this.#open();
    const time = "time" in input ? input.time : null;
    const request = JSON.stringify([
      input.taskId,
      input.reservationId,
      input.revision,
      time,
    ]);
    db.exec("BEGIN IMMEDIATE");
    try {
      const receipt = db
        .prepare(
          "SELECT request,snapshot FROM pickup_history WHERE owner=? AND operation=?",
        )
        .get(owner, input.operationId);
      let next: PickupState;
      if (receipt) {
        if (receipt.request !== request)
          throw new PickupError(
            "This operation ID already belongs to another change.",
          );
        next = pickupState.parse(JSON.parse(String(receipt.snapshot)));
      } else {
        const current = this.read(owner, input.taskId);
        if (!current.reservations.some((r) => r.id === input.reservationId))
          throw new PickupError("This pickup is unavailable.");
        if (current.revision !== input.revision)
          throw new PickupError(
            "The pickups changed. Refresh this task and check your selection.",
          );
        if (time && current.selectedId !== input.reservationId)
          throw new PickupError(
            "Select this reservation before changing its time.",
          );
        if (!time) {
          db.prepare(
            "UPDATE pickup_tasks SET selected_id=? WHERE task_id=? AND owner=?",
          ).run(input.reservationId, input.taskId, owner);
        }
        next = {
          taskId: input.taskId,
          revision: current.revision + 1,
          selectedId: input.reservationId,
          reservations: current.reservations.map((r) =>
            time && r.id === input.reservationId ? { ...r, time } : r,
          ),
        };
        db.prepare(
          "INSERT INTO pickup_history(owner,revision,operation,request,snapshot) VALUES (?,?,?,?,?)",
        ).run(
          owner,
          next.revision,
          input.operationId,
          request,
          JSON.stringify(next),
        );
      }
      db.exec("COMMIT");
      return next;
    } catch (err) {
      if (db.isTransaction) db.exec("ROLLBACK");
      throw err;
    }
  }

  close() {
    this.#db?.close();
    this.#db = undefined;
  }
}
