import { ActionError, type Actor } from "./action.js";
import type { WandApp } from "./app.js";
import type { Runtime, SqliteDatabase, SqlValue } from "./runtime.js";

interface Bridge {
  asset(name: string): string;
  uuid(): string;
  sql(op: string, sql: string, parameters: string): string;
}

// Rust owns a connection per app. Each handle is scoped to one invocation.
function openDatabase(bridge: Bridge): SqliteDatabase {
  let closed = false;
  function query(op: string, sql = "", params: SqlValue[] = []) {
    if (closed) throw new Error("Database handle is closed.");
    for (const p of params) {
      if (p === null || typeof p === "string") continue;
      if (
        !Number.isFinite(p) ||
        (Number.isInteger(p) && !Number.isSafeInteger(p))
      )
        throw new Error("Unsupported SQLite value.");
    }
    return JSON.parse(bridge.sql(op, sql, JSON.stringify(params)));
  }
  return {
    get isTransaction() {
      return query("transaction");
    },
    exec(sql) {
      query("exec", sql);
    },
    prepare(sql) {
      return {
        run(...args) {
          query("run", sql, args);
        },
        get: (...args) => query("get", sql, args) ?? undefined,
        all: (...args) => query("all", sql, args),
      };
    },
    close() {
      closed = true;
    },
  };
}

/** Internal contract between the bundled app and the Rust runner. */
export function bindRuntime(
  createApp: (runtime: Runtime) => WandApp,
  bridge: Bridge,
) {
  const app = createApp({
    readView: async (name) => bridge.asset(name),
    randomUUID: () => bridge.uuid(),
    openDatabase: () => openDatabase(bridge),
  });
  const visibility = Object.fromEntries(
    Object.entries(app.actions).map(([key, action]) => [
      key,
      action.visibility ?? "both",
    ]),
  );
  return {
    descriptor: JSON.stringify({
      profile: app.profile,
      visibility,
      instructions: app.instructions,
    }),
    async view(name: string) {
      if (!Object.hasOwn(app.views, name)) throw new Error("Unknown view.");
      return await app.views[name]!.readHtml();
    },
    async invoke(raw: string) {
      const {
        name,
        actor,
        args,
      }: { name: string; actor: Actor; args: unknown } = JSON.parse(raw);
      if (!Object.hasOwn(app.actions, name)) throw new Error("Unknown action.");
      try {
        const { data, text } = await app.actions[name]!.invoke(actor, args);
        return JSON.stringify({ data, text });
      } catch (error) {
        if (!(error instanceof ActionError)) throw error;
        return JSON.stringify({ error: error.message });
      }
    },
  };
}
