import { build } from "vite";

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
