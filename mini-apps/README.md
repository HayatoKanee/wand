# Wand

**Ship your app as part of the agent.** Wand is a framework for building MCP Apps in TypeScript. A person and an assistant can take turns on a task inside the same conversation. Run the app with Wand's Rust server or register it on a server you already run.

| What the person says or does | What happens                                                                                                 |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------ |
| “How much is lunch?”         | The assistant calls `read_cart` and answers **£8.80**.                                                       |
| “Let me pick a reservation.” | The assistant opens the app's picker. The host renders its HTML.                                             |
| Taps **Rice lunch**          | The view saves the selection through MCP. The host receives a task reference.                                |
| “Move that one to 1 pm.”     | The assistant reads the saved selection and requests the change. Rice moves to 13:00. Noodles stay at 11:30. |

The developer decides which actions a person, the assistant or both can use. The assistant can choose between answering, asking a question and opening the controls. The product service checks permission, ownership and the current selection on every change.

## Run it

**Existing project** · [Run `wand add orders`](docs/existing-projects.md) in a TypeScript package. Connect one authorized read to a text tool and a refreshable view. If you have an MCP server, register the app before connecting the transport.

```ts
import { registerWandApp } from "@wand/sdk/mcp";
import { createOrdersApp } from "./src/wand/orders.js";

registerWandApp(server, createOrdersApp(readOrders), resolveActor);
```

You supply `readOrders` and `resolveActor`. If you have an HTTP router, [mount the Node handler](docs/existing-projects.md#have-an-http-service) on a route instead.

**New project** · [Run `wand init my-app`](examples/lunch/README.md) with the matching starter. The beta.7 candidate uses Node 26 or 24 and pnpm to build. The compiled app runs without Node, npm or a Rust toolchain.

**Framework contributors** work in `mini-apps/` in the public repository. Use Rust 1.92 or newer, the Node version in [`.node-version`](.node-version) and [pnpm 12.8.1](https://pnpm.io/installation).

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm verify
target/debug/wand inspect examples/lunch/.wand/app.wand
pnpm setup
pnpm dev
```

`pnpm verify` builds the SDK, server and starter and exercises MCP in memory. It works before you create a local account. Configure your host's private bearer credential using `examples/lunch/.wand/identities.json`. Connect over Streamable HTTP to `http://127.0.0.1:3000/api/mcp`. The public [app profile](http://127.0.0.1:3000/api/profile) describes the available tasks. A text client can use tools. A compatible MCP Apps host can also display the sandboxed views.

## What an app author writes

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
      "Use read_cart for totals. Open the editor when the person wants to edit.",
    features: [cart(runtime), pickups(runtime)],
  });
}
```

The [working app](examples/lunch/src/server/app.ts) binds each feature to a small service. Wand derives the profile, tool schemas, handlers and view resources from the registration. Use `wand inspect` to see the result.

| To do this                                           | Start here                                                                                                                                         |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Give an assistant a typed tool                       | [Action API](packages/wand/src/action.ts) and [cart feature](examples/lunch/src/cart/feature.ts)                                                   |
| Let a person choose, then let the assistant continue | [Task guide](docs/tasks.md), [shared task](examples/lunch/src/pickup/task.ts) and [bindings](examples/lunch/src/pickup/feature.ts)                 |
| Render the controls                                  | [DOM renderer](packages/wand/src/dom.ts) or [React view](examples/lunch/widget/main.tsx)                                                           |
| Develop an app with a coding agent                   | [App author instructions](examples/lunch/AGENTS.md) and [wand-app skill](.agents/skills/wand-app/SKILL.md)                                         |
| Serve a compiled app                                 | [Rust runtime](crates/wand/README.md) and [deployment guide](examples/lunch/README.md#run-a-compiled-app)                                          |
| Reuse a Node service                                 | [Node MCP adapter](packages/wand/src/mcp.ts) and [Next.js integration](tests/fixtures/next-lunch/app/api/mcp/route.ts)                             |
| Implement another backend or host                    | [Open profile 0.1](docs/mini-app-profile.md), [schema](packages/wand/profile.schema.json) and [independent validator](crates/wand-check/README.md) |

The native runtime embeds QuickJS and exposes SQLite, UUIDs and bundled views. Use the Node adapter for network-dependent product services. The server currently uses local bearer accounts. Paid actions requiring verified approval remain blocked. [Security and deployment boundaries](SECURITY.md)

## Upgrading

From beta.6, extract the entire CLI archive and run `wand add orders --sdk /path/to/wand-sdk-0.1.0-beta.7.tgz` to upgrade an existing package and add a feature. You can also update the SDK alone. Existing app definitions and HTTP handlers keep their signatures. Profile 0.1 and stored data are unchanged.

From beta.5, update the SDK archive and lockfile. Existing Node apps can keep the HTTP adapter. For the native starter, switch to a default app factory and follow the [identity and database migration](examples/lunch/README.md#upgrade-from-beta5). Rebuild both views and server. Profile 0.1 is unchanged. The lunch app adds dedicated `read_cart` and `read_pickups` tools.

Older apps using `@wand/sdk/preview` should remove those imports and serve the view via an MCP Apps host. For scoped tasks, use UUID v4 task IDs and add `taskEditFields` to writes. Retry an interrupted operation with its original ID. A formatter failure after a successful write preserves the validated receipt.

## Verify changes

```sh
pnpm lint
pnpm typecheck
pnpm test
cargo fmt --all --check
cargo clippy --workspace --locked --all-targets -- -D warnings
cargo test --workspace --locked
pnpm exec playwright install chromium
pnpm test:e2e
```

The [browser suite](tests/lunch.spec.ts) installs a clean consumer and exercises both the Rust server and the Next.js adapter. The [local model check](docs/agent-test.md) uses real model tool calls and a browser. It runs only on request. [Release checks](docs/release.md) also deploy a minimal Linux container, add a workflow and check receipts after restart.

Run `pnpm schema` after a schema change. Run `pnpm beta:lock` and review the starter lockfile when the SDK archive or starter dependencies change.

## Join the project

Try bringing one real workflow into an assistant. A useful contribution is a failing handoff, a minimal integration with an existing product service, or an independent run of the [profile fixtures](packages/wand/fixtures). Include the host version, revision, expected and observed results, and a small synthetic input. See the [contributor guide](AGENTS.md) and [private reporting route](SECURITY.md).
