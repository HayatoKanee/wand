// Prebundle each view once. Form-only and custom views never ship the 3D renderer.
import { readFile, writeFile } from "node:fs/promises";
import { build } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

for (const name of ["summary", "choice", "form", "model"]) {
  const result = await build({
    root: name === "summary" ? name : "views/" + name,
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: "error",
    plugins: [viteSingleFile()],
    build: { write: false, chunkSizeWarningLimit: 1100 },
  });
  const [html] = result.output;
  const marker = name === "summary" ? "__WAND_READ__" : "__WAND_CONFIG__";
  if (
    result.output.length !== 1 ||
    html.fileName !== "index.html" ||
    typeof html.source !== "string" ||
    html.source.split(marker).length !== 2
  )
    throw new Error("Expected one self-contained " + name + " view.");
  let document = html.source;
  if (name === "model") {
    const license = await readFile("node_modules/three/LICENSE", "utf8");
    document += `\n<!--\n${license}\n-->`;
  }
  await writeFile(
    `dist/${name}-html.js`,
    `export const ${name}Html = ${JSON.stringify(document)};\n`,
  );
}
