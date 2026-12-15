#!/usr/bin/env node
import { isBuiltin } from "node:module";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { rolldown } from "rolldown";
import { buildViews } from "./views.mjs";

const app = resolve("src/server/app.ts");
const adapter = fileURLToPath(new URL("../dist/native.js", import.meta.url));
const entry = "\0wand:server";
const bundle = await rolldown({
  input: entry,
  platform: "neutral",
  plugins: [
    {
      name: "wand-runtime",
      resolveId(id) {
        if (id === entry) return entry;
        if (isBuiltin(id) || id.startsWith("node:"))
          throw new Error(
            `${id} is unavailable in Wand. Inject a service in src/server/app.ts.`,
          );
      },
      load(id) {
        if (id === entry)
          return `
        import createApp from ${JSON.stringify(app)};
        import { bindRuntime } from ${JSON.stringify(adapter)};
        globalThis.__wand = (bridge) => bindRuntime(createApp, bridge);`;
      },
    },
  ],
  onLog(level, log, fallback) {
    if (log.code === "UNRESOLVED_IMPORT") throw new Error(log.message);
    fallback(level, log);
  },
});

async function compile() {
  try {
    const { output } = await bundle.generate({ format: "iife" });
    const [chunk] = output;
    if (
      output.length !== 1 ||
      chunk.type !== "chunk" ||
      chunk.imports.length ||
      chunk.dynamicImports.length
    )
      throw new Error("The server module must bundle into a single script.");
    return chunk.code;
  } finally {
    await bundle.close();
  }
}

const server = await compile();
const views = Object.create(null);
// Built-in views travel inside the server module. The Rust inspector still
// resolves every view in the manifest before accepting the compiled app.
for (const name of await buildViews({ allowEmpty: true }))
  views[name] = await readFile(resolve(".wand", name, "index.html"), "utf8");
const destination = process.env.WAND_BUILD_OUTPUT ?? ".wand/app.wand";
await writeFile(
  destination,
  JSON.stringify({ format: "wand/1", server, views }),
  { mode: 0o600 },
);
