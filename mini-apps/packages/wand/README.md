# @wand/sdk

Build an MCP App in TypeScript. Define the work the assistant can do, the controls a person can use and the saved result they share. Wand derives the profile, tools and view resources from the same app definition.

The standalone starter includes its matching SDK. In an existing TypeScript project, extract the matching CLI archive and keep the SDK tarball beside the executable.

```sh
wand add orders
node --test test/wand/orders.test.mjs
```

For a model, `wand add design --view model` generates an inspector. Implement `read` and `load`. Choose `--mode select` to add a saved part choice with `select` or `--mode edit` for `select` plus `save`. A standalone form generated with `--view form` takes `read` and `save`. The submit tool defaults to the view. Include `--skill` for the optional coding agent guide.

For one saved choice, run `wand add meals --view choice`. Supply `read` and `select`. Both return `{ taskId, revision, options, selected }`. Each option has a unique string `value`, a public `label` and optional `detail`. Start with `selected: null`. Set the question and choose `presentation: "buttons"` (default) or `"menu"` in the generated feature.

## Use your MCP server

```ts
import { registerWandApp } from "@wand/sdk/mcp";
import { createOrdersApp } from "./src/wand/orders.js";

const app = createOrdersApp((actor) => orders.summaryFor(actor));
const unregister = registerWandApp(server, app, resolveActor);
```

Call this before connecting your `McpServer` from `@modelcontextprotocol/server` 2.4.0. `resolveActor(context)` returns the currently authenticated `{ id, permissions }` or `null` on each tool call and view read. The server retains its own transport, initialization instructions and endpoint authentication. `unregister()` removes only this app.

The service checks ownership and returns `{ summary, details? }` for the account. Both `read_orders` and `open_orders` require `orders:read`. Reuse `ordersFeature(readOrders)` in a larger app. For an existing HTTP service, mount `createMcpHandlerForApp(app, { authenticate })` on a Node route.

To install the SDK alone, use `pnpm add ./wand-sdk-0.1.0-beta.11.tgz`. Add `zod@4.6.7` when importing it in your own action schemas.

## One app, two ways to interact

Use `wand add design --view model` to connect a rotatable GLB or `wand add draft --view form` for a typed form. These views ship inside the SDK. In an existing Wand app, add `defineModel(...)` or `defineForm(...)` directly to `features`. Both generate a task read for the assistant. Form submission defaults to the view.

```ts
// src/server/app.ts
import { defineApp } from "@wand/sdk";
import type { Runtime } from "@wand/sdk/runtime";
import { cart, pickups } from "./product.js";

export default function createApp(runtime: Runtime) {
  return defineApp({
    id: "example.lunch",
    title: "Lunch",
    version: "1.0.0",
    instructions:
      "Answer totals with read_cart. Open the editor when the person wants to make changes.",
    features: [cart(runtime), pickups(runtime)],
  });
}
```

Each feature supplies actions, views and entries. The server resolves identity. Actions validate inputs and outputs, check permissions and call a service. The service verifies ownership, saves changes and returns the original receipt on a retry. Duplicate names in a category fail at registration.

- Give a read a clear description and a text summary. Use a separate launch action to display controls. The host receives app instructions during MCP initialization.
- An action's `visibility` can be `"model"`, `"app"` or `"both"` (default). Hosts use this to route tools. Always authorize on the server. A request for an app-only tool cannot establish that a person approved it.
- For parallel tasks, include `taskFields` in state and `taskEditFields` in writes. Set `handoff: { name, description }` on `defineTask` to generate a model-only read of the current task. The person can choose in the view and the assistant can resume by ID without opening another view.
- When the agent needs one decision, add `ask: "select_pickup"` to `handoff`. Name one `Select` action, phrase its title as a question and derive its value from the saved state. Wand makes that action a view control and includes `interaction` in launch and resume results. Wait for the person on `needs_input`, stop on `unavailable` and read the saved choice on `answered`. Import `choiceInteraction` from `@wand/sdk/task` to parse the extra field. Writes keep the original state shape.
- The DOM renderer shares the task reference on supporting hosts. With `ask`, **Send choice to chat** requests a read with `taskId` and `expectedRevision`. If the reference is missing or stale, ask the person to check the choice. The selection alone never requests a subsequent edit.

## Build and serve

Use the matching `wand` executable and the starter's build scripts. Node 26 or 24, pnpm, Rolldown, Vite and `vite-plugin-singlefile` are build dependencies. `wand build` compiles the app and bundles the HTML from `widget/index.html` and `widget/<name>/index.html`. Run `wand inspect` to see the generated tools or `wand inspect --profile` for the open profile.

`wand serve` runs the bundle in the Rust MCP server. The TypeScript factory must produce the same definition on every call. Only open the database or generate IDs during action execution. This runtime supports bundled views, UUIDs and SQLite. It has no Node modules, network client or persistent JS globals. Use the Node adapter for an existing HTTP service that needs Node APIs.

| Import                          | Use                                                                                               |
| ------------------------------- | ------------------------------------------------------------------------------------------------- |
| `@wand/sdk`                     | Define actions, bind tasks, assemble an app and validate profiles                                 |
| `@wand/sdk/runtime`             | Import the `Runtime` and `SqliteDatabase` types                                                   |
| `@wand/sdk/task`                | Describe choices with `defineTask` and `Select`. Use `createTaskSession` for a custom renderer    |
| `@wand/sdk/dom`                 | Mount a task with `mountTask(root, task)`                                                         |
| `@wand/sdk/mcp`                 | Register an app on an MCP server or create a Node HTTP handler                                    |
| `@wand/sdk/summary`             | Turn one authorized read into a text answer and a refreshable view with `defineSummary`           |
| `@wand/sdk/choice`              | Ask one question with `defineChoice` and bind a `ChoiceService` for reading and saving the answer |
| `@wand/sdk/form`                | Build a saved draft with `defineForm`, `FormService` and `Values`                                 |
| `@wand/sdk/model`               | Use `defineModel` with `ModelSource`, `ModelPickerService` or `ModelEditorService`                |
| `@wand/sdk/bearer`              | Configure test accounts for the Node adapter                                                      |
| `@wand/sdk/profile.schema.json` | Validate the structure of an external profile                                                     |

React is optional. The standalone `wand-build-views` command builds only the HTML for a project serving its own MCP endpoint.

## Check a profile

This package includes the [JSON Schema](profile.schema.json) and [example manifests](fixtures). Compare the [valid pickup](fixtures/valid.json) with [a write used to resume it](fixtures/invalid-write-resume.json). Both pass the schema. Only the first passes `validateProfile`, because resuming a task must only read it.

For the full guides, use the [Wand source](https://github.com/HayatoKanee/wand) at the commit or tag that produced your archive. Open `mini-apps/docs/existing-projects.md` for server integration, `interactions.md` for built-in views or `tasks.md` for custom controls.
