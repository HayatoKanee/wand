# Wand

**Build human interfaces for software operated by AI agents.** When an agent needs a decision, your app shows the relevant choices in chat. A person picks one. The agent reads the saved answer and continues the same task.

Write the interaction in TypeScript and ship it as an MCP App. Run it with Wand's Rust server or register it on a server you already run.

| What the person says or does | What happens                                                                                                 |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------ |
| “How much is lunch?”         | The assistant calls `read_cart` and answers **£8.80**.                                                       |
| “Let me pick a reservation.” | The picker asks **Which pickup would you like to change?** The assistant waits.                              |
| Taps **Rice lunch**          | The app saves the choice. Both pickup times stay the same.                                                   |
| “Move that one to 1 pm.”     | The assistant reads the saved selection and requests the change. Rice moves to 13:00. Noodles stay at 11:30. |

The developer decides which actions a person, the assistant or both can use. The assistant can choose between answering, asking a question and opening the controls. The product service checks permission, ownership and the current selection on every change.

[Ask for one choice](docs/tasks.md#ask-for-one-choice) · [Add to an existing service](docs/existing-projects.md) · [Choose a model or form](docs/interactions.md) · [Verify a second workflow](docs/team-trial.md)

## Run it

The public repository contains two workspaces. Run these commands in `mini-apps/` with Rust 1.92 or newer, [Node 26](.node-version) or Node 24, and [pnpm 12.8.1](https://pnpm.io/installation).

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm verify
target/debug/wand inspect examples/lunch/.wand/app.wand
```

`pnpm verify` builds the SDK and Rust executable, compiles the app and checks seven MCP tools and two entries. The server uses a temporary account and an in-memory database. `inspect` prints the catalog, including the names and schemas the assistant sees. Only inspect trusted app bundles.

## Install the CLI

After `pnpm verify`, keep the native executable, SDK and starter together. From the same workspace, run

```sh
pnpm beta:pack .wand/bin
cp target/debug/wand .wand/bin/
export PATH="$PWD/.wand/bin:$PATH"
wand --version
```

The compiled app runs without Node. To use a prebuilt CLI on Apple silicon or Linux x64 or arm64, follow the [installation guide](docs/installation.md) with a matching archive. Use the npm commands only when release notes confirm the published version.

### New app

From a directory outside this workspace, create a standalone app with one authenticated read.

```sh
wand init my-app --template minimal
cd my-app
pnpm install --frozen-lockfile --ignore-scripts
pnpm verify
wand inspect
```

Expect **Verified 2 MCP tools and 1 entry.** Edit `src/server/app.ts` to supply your own read. The [minimal guide](scripts/starter/minimal/README.md) covers the text answer, the refreshable view and deployment. For the worked example with a cart and pickup reservations, run `wand init lunch` and follow the [lunch guide](examples/lunch/README.md).

### Existing project

Run these commands inside your TypeScript package.

```sh
wand add orders --dry-run
wand add orders
node --test test/wand/orders.test.mjs
```

Wand generates a read-only feature and a test with a synthetic account. Your [`readOrders(actor)` function](docs/existing-projects.md#connect-your-product-read) returns an object such as `{ summary: "In transit" }`. Use `resolveActor` to identify the caller on each request. Register the app before connecting your MCP server.

```ts
import { registerWandApp } from "@wand/sdk/mcp";
import { createOrdersApp } from "./src/wand/orders.js";

const app = createOrdersApp(readOrders);
registerWandApp(server, app, resolveActor);
```

This example uses NodeNext output paths. The CLI prints the generated source path for your package. [Follow the integration guide](docs/existing-projects.md) to connect a read, include `app.instructions` in server guidance, or serve the same app from a Node route.

## Connect a host

For the **source checkout**, run these commands in `mini-apps/` after verification.

```sh
pnpm setup
pnpm dev
```

Connect a host that can reach `http://127.0.0.1:3000/api/mcp` over Streamable HTTP. Configure its private bearer credential using `examples/lunch/.wand/identities.json`. Keep the token out of prompts. The [public profile](http://127.0.0.1:3000/api/profile) lists the tasks. MCP Apps hosts retrieve the sandboxed views over MCP. Text clients can call the tools directly. A remote host needs a reachable, authenticated endpoint.

For an app created with `wand init`, follow the [standalone instructions](examples/lunch/README.md#connect-an-assistant). Both setups support the [pickup handoff](examples/lunch/README.md#try-the-handoff).

## What an app author writes

For a single question use [`wand add meals --view choice`](docs/interactions.md#save-one-choice). Your service provides `read` and `select`. The generated feature gives the person buttons or a menu and the assistant a way to check the saved answer.

For a choice with additional controls like the [pickup reservation](examples/lunch/src/pickup/task.ts), add `ask: "select_pickup"` to the task's `handoff`. Wand uses the existing selector's title as the question and reads the answer from saved state. The agent receives `needs_input`, `answered` or `unavailable`. [See what each state means](docs/tasks.md#ask-for-one-choice)

For a 3D model, run one of these commands in the existing product package.

| Person can          | Generate                                     | Methods to supply                |
| ------------------- | -------------------------------------------- | -------------------------------- |
| Inspect and rotate  | `wand add design --view model`               | `read`, `load`                   |
| Also pick a part    | `wand add design --view model --mode select` | `read`, `load`, `select`         |
| Also edit that part | `wand add design --view model --mode edit`   | `read`, `load`, `select`, `save` |

For a standalone form use `wand add draft --view form` with `read` and `save`. Wand generates the view binding and a test. Your service owns authentication, storage and business rules. The submit tool is marked app-only by default. Set `visibility: "both"` if the assistant may also submit. [Compare the generated code and see how to upgrade a viewer](docs/interactions.md)

Add `--skill` to include the optional [coding agent guide](.agents/skills/wand-app/SKILL.md). Existing project instructions stay in place. A connected assistant learns the app's capabilities from MCP.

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

When opting into `handoff.ask`, [update strict read parsers](docs/tasks.md#adopt-this-on-an-existing-task) for the new `interaction` field. The lunch starter demonstrates the change in [app version 0.4.0](examples/lunch/README.md#upgrade-the-lunch-app-from-030). Existing tasks without `ask` retain their schemas.

From beta.10, update the CLI and SDK together for `--view choice`. Existing task bindings keep working. The new option uses the same handoff as a task with `ask`.

From beta.9, update the CLI and SDK together for the new model modes. The original `--view model` still creates a viewer. Keep edited files and [add the selection or edit bindings](docs/interactions.md#let-the-person-point-then-let-either-participant-edit) by hand. The CLI refuses to replace a different module or test. Rebuild the app to get the new feedback and conflict recovery. Existing tool names, profile 0.1 and saved data are unchanged.

From beta.8, update the CLI, SDK archive and lockfile together to use the new `--view` options. Existing `wand add` commands still generate summaries. The new views use profile 0.1 and add no database migrations.

From beta.7, use the new installer or keep the matching SDK and starter beside the executable. `wand init` now ignores archives in the current directory. Pass `--starter FILE` to select a different trusted archive. Existing projects can keep the native CLI on `PATH`. Profile 0.1 and saved data are unchanged.

From beta.6, extract the entire CLI archive and run `wand add orders --sdk /path/to/wand-sdk-0.1.0-beta.11.tgz` to upgrade an existing package and add a feature. You can also update the SDK alone. Existing app definitions and HTTP handlers keep their signatures. Profile 0.1 and stored data are unchanged.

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

Run `pnpm test:install` against a [build with native archives](docs/release.md#build-release-archives) when changing how developers install Wand. The [browser suite](tests/lunch.spec.ts) installs a clean consumer and exercises both the Rust server and the Next.js adapter. The [local model check](docs/agent-test.md) uses real model tool calls and a browser. It runs only on request. [Release checks](docs/release.md) also deploy a minimal Linux container, add a workflow and check receipts after restart.

Run `pnpm schema` after a schema change. Run `pnpm beta:lock` and review both starter lockfiles when the SDK archive or starter dependencies change.

## Join the project

A small fix can go straight to a pull request. For a profile change, compare the [fixtures](docs/mini-app-profile.md) in TypeScript and Rust. For a handoff, include the host, revision, steps and what changed after reopening both records. Use synthetic data and [report vulnerabilities privately](SECURITY.md).

[Contribution guide](../CONTRIBUTING.md) · [Framework checks](AGENTS.md)
