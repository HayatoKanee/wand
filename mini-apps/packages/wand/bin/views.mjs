import { globSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { build } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

export async function buildViews({ allowEmpty = false } = {}) {
  const sources = globSync(["widget/index.html", "widget/*/index.html"]).sort();
  if (!sources.length && !allowEmpty)
    throw new Error("Add a view at widget/<name>/index.html before building.");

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
