import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

export default defineConfig(({ mode }) => {
  if (mode !== "myfate" && mode !== "jjskin")
    throw new Error("Select a product view.");
  return {
    root: `widget/${mode}`,
    plugins: [viteSingleFile()],
    build: { outDir: `../../.wand/${mode}`, emptyOutDir: true },
  };
});
