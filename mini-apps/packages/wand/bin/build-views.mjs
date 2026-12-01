#!/usr/bin/env node
import { globSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { build } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const sources = globSync(["widget/index.html", "widget/*/index.html"]).sort();
if (!sources.length)
  throw new Error("Add a view at widget/<name>/index.html before building.");

const views = new Map();
for (const source of sources) {
  const directory = dirname(source);
  const name = basename(directory);
  if (views.has(name))
    throw new Error(
      `Both ${views.get(name)} and ${directory} produce the view '${name}'.`,
    );
  views.set(name, directory);
}

for (const [name, directory] of views) {
  await build({
    configFile: false,
    root: directory,
    plugins: [viteSingleFile()],
    build: { outDir: resolve(".wand", name), emptyOutDir: false },
  });
}
