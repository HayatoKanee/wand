import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { ActionError } from "@wand/sdk";

interface Selection {
  value: string;
  revision: number;
}
interface Edit extends Selection {
  operationId: string;
}

export class CatalogSearches {
  readonly #path: string;
  #db?: DatabaseSync;

  constructor(path: string) {
    this.#path = path;
  }

  #open() {
    if (this.#db) return this.#db;
    mkdirSync(dirname(this.#path), { recursive: true, mode: 0o700 });
    const db = new DatabaseSync(this.#path);
    try {
      db.exec(`
        PRAGMA busy_timeout = 5000;
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS catalog_searches (
          owner TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision > 0),
          value TEXT NOT NULL, operation TEXT NOT NULL,
          PRIMARY KEY (owner, revision), UNIQUE (owner, operation)
        ) STRICT;
      `);
    } catch (error) {
      db.close();
      throw error;
    }
    this.#db = db;
    return db;
  }

  read(owner: string): Selection | undefined {
    const row = this.#open()
      .prepare(
        "SELECT value, revision FROM catalog_searches WHERE owner = ? ORDER BY revision DESC LIMIT 1",
      )
      .get(owner);
    return row && { value: String(row.value), revision: Number(row.revision) };
  }

  save(owner: string, edit: Edit): Selection {
    const db = this.#open();
    db.exec("BEGIN IMMEDIATE");
    try {
      const next = { value: edit.value, revision: edit.revision + 1 };
      const previous = db
        .prepare(
          "SELECT value, revision FROM catalog_searches WHERE owner = ? AND operation = ?",
        )
        .get(owner, edit.operationId);
      if (previous) {
        if (
          previous.revision !== next.revision ||
          previous.value !== next.value
        ) {
          throw new ActionError(
            "That operation ID was used for a different selection.",
          );
        }
      } else {
        if ((this.read(owner)?.revision ?? 0) !== edit.revision)
          throw new ActionError(
            "The selection changed. Reopen it before saving.",
          );
        db.prepare(
          "INSERT INTO catalog_searches(owner, revision, value, operation) VALUES (?, ?, ?, ?)",
        ).run(owner, next.revision, next.value, edit.operationId);
      }
      db.exec("COMMIT");
      return next;
    } catch (error) {
      if (db.isTransaction) db.exec("ROLLBACK");
      throw error;
    }
  }

  close() {
    this.#db?.close();
    this.#db = undefined;
  }
}
