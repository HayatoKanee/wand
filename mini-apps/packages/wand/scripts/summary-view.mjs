// Compile the default view inside the SDK, once per release.
import { writeFile } from "node:fs/promises";
import { build } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const result = await build({
  root: "summary",
  configFile: false,
  envDir: false,
  publicDir: false,
  logLevel: "error",
  plugins: [viteSingleFile()],
  build: { write: false },
});
const [html] = result.output;
if (
  result.output.length !== 1 ||
  html.fileName !== "index.html" ||
  typeof html.source !== "string" ||
  html.source.split("__WAND_READ__").length !== 2
)
  throw new Error("Expected one self-contained summary view.");
await writeFile(
  "dist/summary-html.js",
  `export const summaryHtml = ${JSON.stringify(html.source)};\n`,
);
