import { defineConfig } from "@playwright/test";

const port = Number(process.env.WAND_TEST_PORT);
const cwd = process.env.WAND_TEST_APP;
const production = process.env.WAND_TEST_MODE === "production";
if (!cwd || !Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error(
    "Run pnpm test:e2e to test the built package in a clean consumer app.",
  );
}

const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./tests",
  testMatch:
    process.env.WAND_TEST_SUITE === "products"
      ? "products.spec.ts"
      : "lunch.spec.ts",
  workers: 1,
  use: { baseURL, trace: "off" },
  webServer: {
    command: production
      ? `pnpm build && pnpm exec next start --hostname 127.0.0.1 --port ${port}`
      : `pnpm build:widget && pnpm exec next dev --hostname 127.0.0.1 --port ${port}`,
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
