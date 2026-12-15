# Wand

**Build MCP Apps in TypeScript.** Give an assistant tools to work with your product and give people controls they can use in the same conversation.

[Install the CLI](mini-apps/docs/installation.md) · [Build from source](#try-it-from-source) · [Add to an existing project](mini-apps/docs/existing-projects.md) · [Build a task](mini-apps/docs/tasks.md) · [Contribute](CONTRIBUTING.md) · [MIT](LICENSE)

After installing the matching [GitHub CI build](mini-apps/docs/installation.md), start a standalone product with Node 26 or 24 and pnpm 12.8.1.

```sh
wand init my-app --template minimal
cd my-app
pnpm install --frozen-lockfile --ignore-scripts
pnpm verify
```

Expect **Verified 2 MCP tools and 1 entry.** Edit the read in `src/server/app.ts`. The assistant can answer in text or open a view the person can refresh.

## One task, two ways to interact

The [lunch app](mini-apps/examples/lunch) starts with two reservations. Here is what happens in an MCP Apps host.

| Person                    | App                                                                                 |
| ------------------------- | ----------------------------------------------------------------------------------- |
| “How much is lunch?”      | The assistant calls `read_cart` and answers £8.80 in text.                          |
| “Let me choose a pickup.” | The host opens a picker with both reservations.                                     |
| Selects **Rice lunch**    | The view saves the choice directly through the host. The click needs no model call. |
| “Move that one to 1 pm.”  | The assistant reads the saved choice and changes that reservation.                  |
| Reopens the picker        | Rice shows 13:00. Noodle still shows 11:30.                                         |

Your service checks permissions, owns the saved state and returns the result. A host with no view support can use the text tools.

## Try it from source

From the repository root, use [Node 26](mini-apps/.node-version) or Node 24, [pnpm 12.8.1](https://pnpm.io/installation) and Rust 1.92 or newer.

```sh
cd mini-apps
pnpm install --frozen-lockfile --ignore-scripts
pnpm verify
target/debug/wand inspect examples/lunch/.wand/app.wand
```

Look for `Verified 7 MCP tools and 2 entries.` The check starts a temporary Rust server with a disposable account and database. It needs no model or API key. The last command prints the tools, views and app profile.

To try the conversation, [connect your host](mini-apps/README.md#connect-a-host). The server exposes an MCP endpoint. The interactive view opens inside the host.

## Build your app

For a single question, run [`wand add meals --view choice`](mini-apps/docs/interactions.md#save-one-choice). Supply `read` and `select`. The person picks an option in chat and the assistant reads the saved answer for that task and revision.

For a [model or form](mini-apps/docs/interactions.md), choose how much control the person needs. `wand add design --view model` generates a viewer with two service methods. Add `--mode select` for a third method that saves a part choice or `--mode edit` for a fourth that saves edits. A standalone form uses `wand add draft --view form`. The product owns the data and authorization.

[Build the CLI from this checkout](mini-apps/README.md#install-the-cli) or [install the matching CI files](mini-apps/docs/installation.md). Use the same revision for the CLI, SDK and starter.

| Starting point                                                                          | First step                            | Where it runs                                          |
| --------------------------------------------------------------------------------------- | ------------------------------------- | ------------------------------------------------------ |
| [New app](mini-apps/scripts/starter/minimal/README.md)                                  | `wand init my-app --template minimal` | The Rust runtime serves the compiled app without Node. |
| [Cart and pickup example](mini-apps/examples/lunch/README.md)                           | `wand init lunch`                     | Two authenticated workflows share the same server.     |
| [Existing TypeScript service](mini-apps/docs/existing-projects.md#have-an-http-service) | `wand add orders`                     | Your Node router serves the MCP endpoint.              |
| [Existing MCP server](mini-apps/docs/existing-projects.md#already-have-an-mcp-server)   | `wand add orders`                     | `registerWandApp` adds tools and views to your server. |

For example, `wand add orders` generates a read-only feature and a test. Your [`readOrders(actor)` function](mini-apps/docs/existing-projects.md#connect-your-product-read) returns `{ summary: "In transit" }` with optional `details`. Resolve the current account on each request. Register the app before connecting your MCP server.

```ts
import { registerWandApp } from "@wand/sdk/mcp"
import { createOrdersApp } from "./src/wand/orders.js"

const app = createOrdersApp(readOrders)
registerWandApp(server, app, resolveActor)
```

The assistant can call `read_orders` for text or `open_orders` for a refreshable view. Both call `readOrders(actor)` and require `orders:read`. Your service checks ownership. The [integration guide](mini-apps/docs/existing-projects.md) covers authentication, server instructions and adding a second feature.

## Beta

The [deployment check](mini-apps/docs/team-trial.md) covers an authenticated read and a second workflow added in app code. It checks the selected record and an untouched record after reopening.

Wand targets [MCP Apps](https://apps.extensions.modelcontextprotocol.io/api/documents/overview.html). The minimal app uses a built-in view. The lunch example includes DOM and React views. Use the Node adapter when a service needs network access or Node APIs. Read the [runtime limits](mini-apps/crates/wand/README.md) and [deployment guidance](SECURITY.md) before exposing an endpoint.

- [Framework and SDK](mini-apps/README.md) · [Open profile 0.1](mini-apps/docs/mini-app-profile.md) · [Release checks](mini-apps/docs/release.md)
- [App author guide](mini-apps/scripts/starter/minimal/AGENTS.md) · [Coding agent skill](mini-apps/.agents/skills/wand-app/SKILL.md) · [Local model tests](mini-apps/docs/agent-test.md)
- [React UI packages](docs/react-ui.md) use a separate workspace for controlling widgets on an existing web page.
