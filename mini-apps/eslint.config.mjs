import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig(
  globalIgnores([
    "**/dist/",
    "**/target/",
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
    files: ["packages/wand/src/**/*.ts"],
    ignores: ["packages/wand/src/{bearer,dom,mcp,mcp-view}.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "node:*",
                "@modelcontextprotocol/*",
                "react",
                "react/*",
                "react-dom",
                "react-dom/*",
                "next",
                "next/*",
                "./bearer.js",
                "./dom.js",
                "./mcp.js",
                "./mcp-view.js",
                "./native.js",
                "**/views/**",
              ],
              message:
                "Keep the app and task contracts independent of platform adapters.",
            },
          ],
        },
      ],
      "no-restricted-globals": ["error", "window", "document", "process"],
    },
  },
  {
    files: [
      "packages/wand/{summary,views}/**/*.ts",
      "packages/wand/src/{dom,mcp-view}.ts",
      "examples/lunch/widget/**/*.{ts,tsx}",
      "tests/fixtures/products/widget/**/*.{ts,tsx}",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "node:*",
                "@modelcontextprotocol/server",
                "@modelcontextprotocol/ext-apps/server",
                "@wand/sdk/bearer",
                "@wand/sdk/mcp",
                "next/*",
                "**/bind-task.js",
                "**/mcp.js",
                "**/native.js",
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
