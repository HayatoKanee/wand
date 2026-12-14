# Wand mini-app SDK

Define a product's capabilities as typed server actions and connect them to views for people and AI assistants. The SDK derives the portable profile, MCP tools, and interactive resource registrations from the same app definition.

For a task with versioned choices, import `defineTask` and `Select` from `@wand/sdk/task`. Call `bindTask` from `@wand/sdk` on the server and `mountTask` from `@wand/sdk/dom` in the browser. The pickup example uses this path without React in its widget. The cart shows a custom React view.

Spread `taskFields` into the state schema and `taskEditFields` into each write schema when people can have multiple tasks open at once. The server issues a UUID v4 on launch and looks up the task under the signed-in account on resume. The renderer keeps the task ID, displayed revision and retry ID with each choice. Use `createTaskSession` for a custom renderer.

The starter's `pnpm build:widget` runs `wand-build-views`. It turns `widget/<name>/index.html` and its client modules into `.wand/<name>/index.html` for the server to expose as an MCP Apps resource. Vite and `vite-plugin-singlefile` are optional build dependencies used by the starter.

The 0.1 beta supports Node 24, TypeScript, Next.js 16, React 19 widgets, and hosts that implement the MCP Apps bridge. A text-only MCP client can use each action's text and structured results. Release assets include the SDK tarball, a standalone starter, and SHA-256 checksums. [Framework and setup](https://github.com/HayatoKanee/wand/tree/main/mini-apps) · [GitHub releases](https://github.com/HayatoKanee/wand/releases)
