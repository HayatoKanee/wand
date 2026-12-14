# Wand

Wand is a TypeScript framework for building MCP Apps that people and AI assistants use together. A product team writes a view and connects its actions to existing services. The server owns the saved task.

A customer has two lunch reservations. They select **Rice lunch** and ask, “Move this one to 1 pm.” A second conversation has **Noodle lunch** selected. The two tasks have different IDs. After the change, Rice lunch is at 13:00 and Noodle lunch is still at 11:30.

## Try it locally

Use Node 24 and pnpm 12.8.1 in this directory.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm setup
pnpm dev
```

Open [the preview](http://127.0.0.1:3000/preview) with the token from `examples/lunch/.env.local`. Choose **Manage pickups**, select **Rice lunch** in the view and click **13:00** under **Simulate assistant**. Click **Reopen view** to check both times. The preview calls the real MCP endpoint and requires no model account.

[Build a task without React](docs/tasks.md) · [Run the React cart](#run-the-lunch-app) · [Explore MYFATE and JJSKIN](#run-the-product-apps) · [Contribute](#join-the-project)

## What you build

- **Define the task.** Connect typed actions to your services. Give each entry a view and specify how to open and resume it. Your backend checks access and saves the result.
- **Offer two ways to use it.** Wand derives the manifest, MCP tools and view registrations from that definition. A person can compare options on screen. An assistant can answer a quick question through the same tools, even in a text-only client.
- **Test the handoff.** In the local preview, make a selection, call a tool as the assistant, then reopen the task. The [pickup test](tests/lunch.spec.ts) also checks that the other reservation stayed intact and a read-only user couldn't make the change.

## Install the standalone beta

This checkout targets `0.1.0-beta.2`. Build a local candidate with `pnpm beta:pack` and look in `.wand/release`. The starter includes the SDK, two authenticated workflows, a lockfile and a Dockerfile. [Upgrade an existing starter](examples/lunch/README.md#hand-off-a-task)

For a reviewed release, get both tarballs and `SHA256SUMS` from the same [GitHub prerelease](https://github.com/HayatoKanee/wand/releases). To evaluate a CI candidate, check the commit on a passing [Mini apps beta run](https://github.com/HayatoKanee/wand/actions/workflows/mini-apps.yml) and download its **mini-apps-beta** artifact.

In the directory containing both tarballs, run `sha256sum --check SHA256SUMS` (or `shasum -a 256 -c SHA256SUMS` on macOS). Extract the starter and follow its README to run, extend, and deploy your app. [Starter instructions](examples/lunch/README.md)

This beta targets Node 24, pnpm 12.8.1, Next.js 16.4.6 and React 19.3.1. Verification exercises the MCP Apps protocol with a browser test host and a text-only MCP client. The app backend can replace the example authentication and storage with its product services. [Private security reports](SECURITY.md)

## Run the product apps

Use Node 24 and pnpm 12.8.1. From the workspace root, run

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm dev:products
```

Open the free MYFATE reader and try **五行怎样相生**. Select the matching section to read the passage and copy its canonical link. Both the search and reader work anonymously. A text-only MCP client can call `search_knowledge` with `{"query":"五行怎样相生"}` and pass one result's `id` and `anchor` to `read_knowledge`. [Local reader](http://127.0.0.1:3100/myfate) · [Manifest](http://127.0.0.1:3100/myfate/profile) · [MCP endpoint](http://127.0.0.1:3100/myfate/mcp)

MYFATE maintains the articles in its public docs site. The site's build emits `/llms.txt` and `/knowledge.json` from the same reviewed Markdown chapters that generate its HTML. The product app packages a validated snapshot so reading never needs an upstream account or a network call. To refresh, build the MYFATE docs and run `pnpm --filter @wand/products knowledge:sync /absolute/path/to/dist/knowledge.json`. After the feed is published, omitting the path imports the canonical HTTPS feed. Review the snapshot with the original articles before releasing it. [Public articles](https://docs.myfate.org/) · [Local snapshot endpoint](http://127.0.0.1:3100/myfate/knowledge.json) · [Source license](apps/products/src/data/MYFATE-LICENSE.txt)

JJSKIN uses two server-side credentials. Run `pnpm setup:products` to create the local host identity in `apps/products/.env.local`. Add `WAND_JJSKIN_TOKENS` in that file as a JSON object mapping the identity's `id` to its JJSKIN Developer API token. Restart the server after configuring it. Enter the local host token in the preview and search for a skin. The widget displays prices and active listings from JJSKIN. Its saved search belongs to the authenticated user. [Local catalog](http://127.0.0.1:3100/jjskin) · [Manifest](http://127.0.0.1:3100/jjskin/profile) · [MCP endpoint](http://127.0.0.1:3100/jjskin/mcp)

`WAND_PRODUCT_DB` sets the path for the catalog's SQLite state. `WAND_JJSKIN_ORIGIN` defaults to `https://jjskin.com` and accepts a loopback HTTP origin for integration tests. Use `pnpm --filter @wand/products build` to build both views and the Next.js server after building the SDK. Keep the generated `.wand/myfate` and `.wand/jjskin` view directories with the server. The bundled browser preview runs on loopback. An external MCP Apps host connects to the product's MCP endpoint and renders the bundled view itself.

## Run the lunch app

Follow [the local setup](#try-it-locally). Open [the local test host](http://127.0.0.1:3000). Paste the access token from `examples/lunch/.env.local` and open the cart. The test host drives agent tool calls from buttons and shows their results alongside the widget's actions. Add a portion in the widget, read the cart as the agent, then add a drink as the agent. Reopen the cart to check that it resumes the saved draft.

The host keeps the credential in memory and calls the authenticated Next.js endpoint. The widget runs in a separate sandbox and makes requests through the host. Local credentials are for the example. Connect your deployed app's identity provider through the adapter's `authenticate` callback.

After editing the widget, run `pnpm --filter @wand/lunch build:widget` and reopen the cart. Restart `pnpm dev` after editing the SDK to rebuild it.

Open `/preview` for a manifest-driven host covering both lunch workflows. The pickup view lets a person select a reservation and the assistant change its pickup time through the same backend. A replay of the same pickup operation recovers its original receipt after subsequent edits. The starter README includes the complete scenario.

## Define an app

Read the [lunch app definition](examples/lunch/src/server/lunch-app.ts) for a complete example. Use `defineAction` to bind a runtime schema and an application service. Use `defineApp` to connect actions and views to entry points. A host adapter registers the generated tools and serves the built view. The app backend owns persistence and resource authorization.

The [mini app profile](docs/mini-app-profile.md) describes the manifest and its required behavior. Inspect the lunch manifest at [the profile endpoint](http://127.0.0.1:3000/api/profile). The [standalone Rust validator](crates/wand-check/README.md) checks a manifest against the same schema and reference rules.

## Verify changes

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm exec playwright install chromium
pnpm beta:pack
WAND_TEST_RELEASE_DIR="$PWD/.wand/release" pnpm test:e2e
node scripts/test-container.mjs
cargo test --locked --manifest-path crates/wand-check/Cargo.toml
```

The browser suite verifies the tarballs and installs the SDK into clean copies of the lunch and product apps. It checks the widget and text-only MCP paths against Next.js development and production servers, with separate test credentials and SQLite databases. JJSKIN tests use a local Developer API fixture, and MYFATE tests use the published-content snapshot. The container check deploys a cart, enables pickups in app code, renames its view and replays a saved change after restarting. Run `pnpm schema` after changing the profile shape. If the SDK archive or starter dependencies change, run `pnpm beta:lock` and review the updated starter lockfile before packing. [Release checks](docs/release.md)

## Join the project

- **Build a mini app.** Pick one reversible action from your product. Connect it to an entry in the starter, try it through the view and the assistant, and share your first point of friction, host version and the test result. A small public example or a description using fabricated data is enough. [Starter](examples/lunch/README.md)
- **Try the open profile.** Run the three published fixtures with the [Rust validator](crates/wand-check/README.md) or your own implementation. Report any disagreement about which ones pass JSON Schema and which ones pass the reference checks. [Fixture expectations](docs/mini-app-profile.md)
- **Try another host.** Connect the starter's MCP endpoint, open the pickup view, select Rice lunch, reschedule it, and reopen both reservations. File the host and version, expected result, actual result and the smallest reproducible example. [Report an issue](https://github.com/HayatoKanee/wand/issues/new)

To contribute code from a repository checkout, run the mini-app commands in this directory. Open a focused PR with a regression test and the commands you ran. Keep production data and access tokens private. [Private security reports](SECURITY.md)
