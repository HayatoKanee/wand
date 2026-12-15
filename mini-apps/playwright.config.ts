import { defineConfig } from "@playwright/test";

const port = Number(process.env.WAND_TEST_PORT);
const cwd = process.env.WAND_TEST_APP;
const mode = process.env.WAND_TEST_MODE;
const native = mode === "native" || mode === "native-dev";
if (!cwd || !Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error(
    "Run pnpm test:e2e to test the built package in a clean consumer app.",
  );
}

const baseURL = `http://127.0.0.1:${port}`;

function server() {
  if (native) {
    return mode === "native"
      ? `PATH=/no-executables "$WAND_BINARY" serve --port ${port}`
      : `"$WAND_BINARY" dev --port ${port}`;
  }
  if (mode === "production") {
    return `pnpm build:widget && pnpm exec next build && pnpm exec next start --hostname 127.0.0.1 --port ${port}`;
  }
  return `pnpm build:widget && pnpm exec next dev --hostname 127.0.0.1 --port ${port}`;
}

export default defineConfig({
  testDir: "./tests",
  testMatch:
    process.env.WAND_TEST_SUITE === "products"
      ? "products.spec.ts"
      : process.env.WAND_TEST_SUITE === "interactions"
        ? "interactions.spec.ts"
        : "lunch.spec.ts",
  workers: 1,
  use: { baseURL, trace: "off" },
  webServer: {
    command: server(),
    cwd,
    url:
      baseURL +
      (process.env.WAND_TEST_SUITE === "products"
        ? "/myfate/profile"
        : "/api/profile"),
    timeout: 180_000,
    reuseExistingServer: false,
  },
});
