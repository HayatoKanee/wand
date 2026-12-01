import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { CartEdit } from "../cart/contract.ts";
import { CartRuleError, editDraft, initialCart } from "../cart/domain.ts";
import type { DraftCart } from "../cart/domain.ts";

export class SqliteCartStore {
  readonly #path: string;
  #database?: DatabaseSync;

  constructor(path: string) {
    this.#path = path;
  }

  #open(): DatabaseSync {
    if (this.#database) return this.#database;
    mkdirSync(dirname(this.#path), { recursive: true, mode: 0o700 });
    const database = new DatabaseSync(this.#path);
    try {
      database.exec(`
        PRAGMA busy_timeout = 5000;
        PRAGMA journal_mode = WAL;
        BEGIN IMMEDIATE;
        CREATE TABLE IF NOT EXISTS carts (
          owner TEXT PRIMARY KEY NOT NULL,
          portions INTEGER NOT NULL CHECK (portions > 0),
          drink INTEGER NOT NULL CHECK (drink IN (0, 1)),
          revision INTEGER NOT NULL CHECK (revision >= 0)
        ) STRICT;
        CREATE TABLE IF NOT EXISTS cart_edits (
          owner TEXT NOT NULL,
          operation TEXT NOT NULL,
          input TEXT NOT NULL,
          result_revision INTEGER CHECK (result_revision >= 0),
          PRIMARY KEY (owner, operation)
        ) STRICT;
      `);
      const columns = database.prepare("PRAGMA table_info(cart_edits)").all();
      if (!columns.some((column) => column.name === "result_revision"))
        database.exec(
          "ALTER TABLE cart_edits ADD COLUMN result_revision INTEGER CHECK (result_revision >= 0)",
        );
      database.exec("COMMIT");
    } catch (error) {
      database.close();
      throw error;
    }
    this.#database = database;
    return database;
  }

  read(owner: string): DraftCart {
    const row = this.#open()
      .prepare("SELECT portions, drink, revision FROM carts WHERE owner = ?")
      .get(owner);
    return row
      ? {
          portions: Number(row.portions),
          drink: row.drink === 1,
          revision: Number(row.revision),
        }
      : initialCart;
  }

  edit(owner: string, edit: CartEdit): DraftCart {
    const database = this.#open();
    const input = JSON.stringify([edit.revision, edit.portions, edit.drink]);

    database.exec("BEGIN IMMEDIATE");
    try {
      const current = this.read(owner);
      // For legacy rows the next accepted edit starts at the revision this one returned.
      const previous = database
        .prepare(
          `SELECT edit.input, COALESCE(edit.result_revision, (
             SELECT json_extract(later.input, '$[0]') FROM cart_edits AS later
             WHERE later.owner = edit.owner AND later.rowid > edit.rowid
             ORDER BY later.rowid LIMIT 1
           )) AS result_revision FROM cart_edits AS edit
           WHERE edit.owner = ? AND edit.operation = ?`,
        )
        .get(owner, edit.operationId);
      if (previous && previous.input !== input) {
        throw new CartRuleError(
          "This operation ID has already been used for a different edit.",
        );
      }
      const next = previous
        ? {
            portions: edit.portions,
            drink: edit.drink,
            revision: Number(previous.result_revision ?? current.revision),
          }
        : editDraft(current, edit);
      if (!previous && next !== current) {
        database
          .prepare(
            `
            INSERT INTO carts (owner, portions, drink, revision) VALUES (?, ?, ?, ?)
            ON CONFLICT (owner) DO UPDATE SET
              portions = excluded.portions, drink = excluded.drink, revision = excluded.revision
          `,
          )
          .run(owner, next.portions, Number(next.drink), next.revision);
      }
      if (!previous) {
        database
          .prepare(
            "INSERT INTO cart_edits (owner, operation, input, result_revision) VALUES (?, ?, ?, ?)",
          )
          .run(owner, edit.operationId, input, next.revision);
      }
      database.exec("COMMIT");
      return next;
    } catch (error) {
      if (database.isTransaction) database.exec("ROLLBACK");
      throw error;
    }
  }

  close(): void {
    this.#database?.close();
    this.#database = undefined;
  }
}
