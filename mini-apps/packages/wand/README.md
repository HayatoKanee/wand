# @wand/sdk

Define typed actions and views for an MCP App. Wand derives the app profile, MCP tools and view resources from one definition. Your server owns identity, permissions, task state and write receipts.

Install the downloaded archive alongside Zod in a Node 26 LTS or Node 24 project.

```sh
pnpm add ./wand-sdk-0.1.0-beta.5.tgz zod@4.6.7
```

```ts
import { defineApp } from "@wand/sdk";
import { createMcpHandlerForApp } from "@wand/sdk/mcp";
import { authenticate, cart, pickups } from "./product.js";

const app = defineApp({
  id: "example.lunch",
  title: "Lunch",
  version: "1.0.0",
  features: [cart, pickups],
});

export const POST = createMcpHandlerForApp(app, { authenticate });
```

Each feature supplies its own actions, views and entries. Duplicate names within a category fail at registration. An app can also declare those three maps directly. The generated [profile](https://github.com/HayatoKanee/wand/blob/main/mini-apps/docs/mini-app-profile.md) stays at version 0.1.

| Import                          | Responsibility                                                                                             |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `@wand/sdk`                     | Define actions, bind a task, assemble an app and validate profiles                                         |
| `@wand/sdk/task`                | Describe choices and schemas with `defineTask` and `Select`. Use `createTaskSession` for a custom renderer |
| `@wand/sdk/dom`                 | Mount a task in an MCP Apps view with `mountTask(root, task)`                                              |
| `@wand/sdk/mcp`                 | Serve tools and HTML resources over HTTP                                                                   |
| `@wand/sdk/bearer`              | Authenticate configured Node.js test accounts                                                              |
| `@wand/sdk/profile.schema.json` | Validate the structure of an external profile with a JSON Schema validator                                 |

For tasks with multiple instances, spread `taskFields` into the state and `taskEditFields` into every write. The service issues a UUID v4 and verifies ownership on every call. When restoring a known task, use `createTaskSession(task, { taskId })` to check the first result against the requested ID. A custom renderer can check `session.canResume` before offering a refresh. The DOM renderer reads the launch arguments from the host.

The optional `wand-build-views` command bundles each `widget/<name>/index.html` into `.wand/<name>/index.html`. It requires Vite and `vite-plugin-singlefile`. The SDK has no React requirement.

[Task guide](https://github.com/HayatoKanee/wand/blob/main/mini-apps/docs/tasks.md) · [Starter](https://github.com/HayatoKanee/wand/tree/main/mini-apps/examples/lunch) · [Beta releases](https://github.com/HayatoKanee/wand/releases)
