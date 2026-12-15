import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Runtime } from "@wand/sdk/runtime";

export function nodeRuntime(path: string): Runtime {
  return {
    randomUUID,
    readView(name) {
      if (!/^[a-z][a-z0-9_-]*$/.test(name)) throw Error("Invalid view name.");
      return readFile(resolve(".wand", name, "index.html"), "utf8");
    },
    openDatabase() {
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
      const db = new DatabaseSync(path);
      db.exec("PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;");
      return db;
    },
  };
}
