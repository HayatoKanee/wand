import { globSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";

export async function buildViews({ allowEmpty = false } = {}) {
  const sources = globSync(["widget/index.html", "widget/*/index.html"]).sort();
  if (!sources.length) {
    if (allowEmpty) return [];
    throw new Error("Add a view at widget/<name>/index.html before building.");
  }

  const views = new Map();
  for (const source of sources) {
    const directory = dirname(source);
    const name = basename(directory);
    if (views.has(name))
      throw new Error(
        `Both ${views.get(name)} and ${directory} produce the view '${name}'.`,
      );
    if (!/^[a-z][a-z0-9_-]{0,63}$/.test(name))
      throw new Error(`Invalid view directory '${name}'. Use a lowercase key.`);
    views.set(name, directory);
  }

  // Built-in views are already bundled in the SDK.
  const [{ build }, { viteSingleFile }] = await Promise.all([
    import("vite"),
    import("vite-plugin-singlefile"),
  ]).catch((error) => {
    if (error.code !== "ERR_MODULE_NOT_FOUND") throw error;
    throw new Error(
      "Custom widget sources require vite and vite-plugin-singlefile as dev dependencies.",
      { cause: error },
    );
  });
  for (const [name, directory] of views) {
    await build({
      configFile: false,
      envDir: false,
      publicDir: false,
      root: directory,
      plugins: [viteSingleFile()],
      build: { outDir: resolve(".wand", name), emptyOutDir: false },
    });
  }
  return [...views.keys()];
}
