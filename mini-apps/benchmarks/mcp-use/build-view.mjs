import { build } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

await build({
  configFile: false,
  root: "widget",
  plugins: [viteSingleFile()],
  build: { outDir: "../.wand/widget", emptyOutDir: false },
});

await build({
  configFile: false,
  build: {
    outDir: ".wand/mcp-use-pickups",
    lib: {
      entry: "widget/pickups/main.tsx",
      formats: ["es"],
      fileName: () => "index.js",
      cssFileName: "style",
    },
  },
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
});
