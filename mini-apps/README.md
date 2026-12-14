# Wand

Wand is a TypeScript framework for MCP Apps. A person can select an item in a view, ask an assistant to change it, then reopen the same task. Both callers use the same product service. The server authorizes each request and keeps the result.

## Define an app

A feature groups actions, views and entry points. Bind each feature to the services it uses. Register the features together at the HTTP boundary.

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

The [starter registration](examples/lunch/src/server/app.ts) connects two independent features. TypeScript checks each entry against its feature's own actions and views. Wand rejects duplicate action, view or entry names before serving requests. The same app can also be declared with top-level `actions`, `views` and `entries`.

| What you need                         | Where to start                                                                                                                                   |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Bind existing services to typed tools | [Action contracts](packages/wand/src/action.ts) and [server bindings](examples/lunch/src/pickup/feature.ts)                                      |
| Implement a resumable selection       | [Task guide](docs/tasks.md) and [session state](packages/wand/src/task-session.ts)                                                               |
| Render a view                         | [DOM renderer](packages/wand/src/dom.ts) or [custom React view](examples/lunch/widget/main.tsx)                                                  |
| Integrate a different backend or host | [Open profile 0.1](docs/mini-app-profile.md), [JSON Schema](packages/wand/profile.schema.json) and [Rust validator](crates/wand-check/README.md) |

## Run the starter

In the public repository, start in `mini-apps/`. Use Node 26 LTS and [pnpm 12.8.1](https://pnpm.io/installation). The starter includes `.node-version`. CI also tests the same archives on Node 24.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm verify
pnpm setup
pnpm dev
```

`pnpm verify` builds both views and runs the starter's tests and MCP checks against an in-memory database. It works before you create any local credentials. `pnpm setup` creates the account for the development server.

Inspect the generated profile at [`/api/profile`](http://127.0.0.1:3000/api/profile). Connect an MCP client to `http://127.0.0.1:3000/api/mcp` with the test bearer token in `examples/lunch/.env.local`. Keep the token private. Text clients can call the tools directly. An MCP Apps host can also read the HTML resource advertised on each launch tool and render it in its sandbox.

The [standalone starter](examples/lunch/README.md) includes its own lockfile and the exact SDK archive. Run `pnpm beta:pack` to build both archives in `.wand/release/`. Verify the files against `SHA256SUMS` before installing. [Release process](docs/release.md)

## Upgrade to beta.5

From beta.4, use the Node version in `.node-version` and update the SDK archive and its lockfile entry. Node 24 remains supported. The Docker build and release CI use the same pinned native pnpm binary. The app contract, profile and stored data are unchanged.

### Changes in beta.4

From beta.3, replace the SDK archive, update your lockfile and rebuild the views. The profile, tool inputs and database format are unchanged. Summary functions now receive a copy of the validated result. A failed formatter can no longer alter a saved receipt. Custom renderers can check `session.canResume` before enabling refresh. The starter's cart can retry an unconfirmed edit with its original operation ID.

### Earlier versions

Beta.3 removes `@wand/sdk/preview`, `@wand/sdk/preview/react` and `@wand/sdk/preview/sandbox`. Delete imports of these modules and the starter's host pages and sandbox route. Use an MCP Apps host for rendering. Keep the app's own widgets and the MCP and profile routes. The SDK no longer declares React as a peer. The Next.js starter still uses React.

For scoped tasks, use `taskFields` on the state and `taskEditFields` on each write. The SDK now rejects a task definition with a non-v4 UUID schema at registration because resume requires UUID v4. Profile 0.1 and the starter's persisted data format are unchanged.

## Verify changes

The framework checks use Rust 1.92 or newer and Docker. The standalone starter only needs Node and pnpm. The [Rust CLI](crates/wand-check/README.md) validates each deployed profile before the container tests exercise the tools.

```sh
pnpm lint
pnpm typecheck
pnpm test
cargo test --locked --manifest-path crates/wand-check/Cargo.toml
pnpm exec playwright install chromium
pnpm beta:pack
WAND_TEST_RELEASE_DIR="$PWD/.wand/release" pnpm test:e2e
node scripts/test-container.mjs
```

The [browser suite](tests/lunch.spec.ts) loads the packaged views through MCP in development and production. It pairs an isolated Chromium frame with a separate text client. The [deployment check](scripts/test-container.mjs) adds a second workflow, changes its resource path and checks saved receipts after restart. Product-specific integrations are [private test fixtures](tests/fixtures/products).

Run `pnpm schema` after a profile schema change. Run `pnpm beta:lock` and review the standalone lockfile whenever the SDK archive or starter dependencies change.

## Join the project

A useful contribution can be a failing contract test, a minimal integration with a product service, or an independent run of the [profile fixtures](packages/wand/fixtures). Include the host version, exact revision, expected and observed results, and a small synthetic input. See the [contributor guide](AGENTS.md) and [private reporting route](SECURITY.md).
