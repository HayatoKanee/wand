import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

export default defineConfig(({ mode }) => ({
  root: mode === "pickups" ? "widget/pickups" : "widget",
  plugins: [viteSingleFile()],
  build: {
    outDir: mode === "pickups" ? "../../.wand/pickups" : "../.wand/widget",
    emptyOutDir: true,
  },
}));
