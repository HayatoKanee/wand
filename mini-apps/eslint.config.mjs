import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig(
  globalIgnores([
    "**/dist/",
    "**/.next/",
    "**/.wand/",
    "**/next-env.d.ts",
    "playwright-report/",
    "test-results/",
  ]),
  {
    files: ["**/*.{mjs,ts,tsx}"],
    extends: [js.configs.recommended, tseslint.configs.recommended],
    languageOptions: {
      globals: { ...globals.nodeBuiltin, ...globals.browser },
    },
  },
  {
    files: [
      "examples/lunch/widget/**/*.{ts,tsx}",
      "apps/products/widget/**/*.{ts,tsx}",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "node:*",
                "@wand/sdk/mcp",
                "next/*",
                "**/server/**",
                "**/storage/**",
              ],
              message: "The embedded view must build without server modules.",
            },
          ],
        },
      ],
    },
  },
);
