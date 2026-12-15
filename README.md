# Wand

**Build MCP Apps in TypeScript.** Give an assistant tools to work with your product and give people controls they can use in the same conversation.

[Get started](mini-apps/README.md#run-it) · [Add to an existing project](mini-apps/docs/existing-projects.md) · [Build a task](mini-apps/docs/tasks.md) · [Contribute](mini-apps/README.md#join-the-project) · [MIT](LICENSE)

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

## Install Wand

Once the [beta.10 release](https://github.com/HayatoKanee/wand/releases) is available, install the native CLI on Apple silicon or Linux x64 or arm64.

```sh
curl -fsSL https://github.com/HayatoKanee/wand/releases/download/mini-apps-v0.1.0-beta.10/install.sh | sh
export PATH="$HOME/.local/bin:$PATH"
```

For an unreleased build, use the [source instructions below](#try-it-from-source) or [install the downloaded CI files](mini-apps/docs/installation.md). Developers can also [pin the CLI in a project](mini-apps/docs/installation.md#project-local-cli) when the npm package is available.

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

Choose a [model or form](mini-apps/docs/interactions.md) for an existing product. `wand add design --view model` generates a viewer with two service methods. Add `--mode select` for a third method that saves a part choice or `--mode edit` for a fourth that saves edits. A standalone form uses `wand add draft --view form`. The product owns the data and authorization.

[Get the CLI](mini-apps/README.md#install-the-cli) from a matching build or make it from this checkout.

| Starting point                                                                          | First step         | Where it runs                                          |
| --------------------------------------------------------------------------------------- | ------------------ | ------------------------------------------------------ |
| [New app](mini-apps/examples/lunch/README.md)                                           | `wand init my-app` | The Rust runtime serves the compiled app without Node. |
| [Existing TypeScript service](mini-apps/docs/existing-projects.md#have-an-http-service) | `wand add orders`  | Your Node router serves the MCP endpoint.              |
| [Existing MCP server](mini-apps/docs/existing-projects.md#already-have-an-mcp-server)   | `wand add orders`  | `registerWandApp` adds tools and views to your server. |

For example, `wand add orders` generates a read-only feature and a test. Supply an authorized product read and a function that resolves the current account. Register the app before connecting your MCP server.

```ts
import { registerWandApp } from "@wand/sdk/mcp"
import { createOrdersApp } from "./src/wand/orders.js"

const app = createOrdersApp(readOrders)
registerWandApp(server, app, resolveActor)
```

The assistant can call `read_orders` for text or `open_orders` for a refreshable view. Both call `readOrders(actor)` and require `orders:read`. Your service checks ownership. The [integration guide](mini-apps/docs/existing-projects.md) covers authentication, server instructions and adding a second feature.

## Beta

[Try two workflows in your own app](mini-apps/docs/team-trial.md). Deploy an authenticated read, then let a person pick one item for an assistant to update. Check the selected item and its untouched neighbor after reopening.

Wand targets [MCP Apps](https://apps.extensions.modelcontextprotocol.io/api/documents/overview.html). The starter includes DOM and React views. Use the Node adapter when a service needs network access or Node APIs. Read the [runtime limits](mini-apps/crates/wand/README.md) and [deployment guidance](SECURITY.md) before exposing an endpoint.

- [Framework and SDK](mini-apps/README.md) · [Open profile 0.1](mini-apps/docs/mini-app-profile.md) · [Release checks](mini-apps/docs/release.md)
- [App author guide](mini-apps/examples/lunch/AGENTS.md) · [Coding agent skill](mini-apps/.agents/skills/wand-app/SKILL.md) · [Local model tests](mini-apps/docs/agent-test.md)
- [React UI packages](docs/react-ui.md) use a separate workspace for controlling widgets on an existing web page.
