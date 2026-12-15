import { rm } from "node:fs/promises";

// TypeScript leaves JS, declarations and source maps behind for deleted modules.
await rm(new URL("../dist/", import.meta.url), {
  recursive: true,
  force: true,
});
