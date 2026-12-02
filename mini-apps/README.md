# Wand

Wand is a framework for building **MCP Apps that people and AI assistants use together**. A person can select a lunch reservation in a view, ask the assistant to change its pickup time, and reopen the same reservation later. The product server checks permission and saves each change.

The TypeScript SDK connects your existing services to typed actions and groups them under named entry points. The first integration uses a Next.js backend, React views, and an MCP Apps host. Each entry in profile 0.1 has a view and a text fallback. [Framework direction](AGENTS.md#capabilities-and-workflows)

We welcome product developers, host implementers and coding-agent users. Start with one of the contributions below or read how Expo Exact, Next.js and MCP Apps inform the design. [Framework design references](docs/framework-design.md)

## Install the standalone beta

Download the SDK tarball, the standalone starter, and `SHA256SUMS` from the same GitHub prerelease. The starter includes that exact SDK, both authenticated workflows, a lockfile, and a deployment container. [Mini-app prereleases](https://github.com/HayatoKanee/wand/releases)

To try a candidate before publication, sign in to GitHub and open the **Mini apps beta** run for the push to `main` you want to test. Confirm the **verify** job passed, then download and unzip **mini-apps-beta** from the run’s **Artifacts** section. [Candidate builds on main](https://github.com/HayatoKanee/wand/actions/workflows/mini-apps.yml?query=branch%3Amain+event%3Apush)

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

Use Node 24 and pnpm 12.8.1.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm setup
pnpm dev
```

Open [the local test host](http://127.0.0.1:3000). Paste the access token from `examples/lunch/.env.local` and open the cart. The test host drives agent tool calls from buttons and shows their results alongside the widget's actions. Add a portion in the widget, read the cart as the agent, then add a drink as the agent. Reopen the cart to check that it resumes the saved draft.

The host keeps the credential in memory and calls the authenticated Next.js endpoint. The widget runs in a separate sandbox and makes requests through the host. Local credentials are for the example. Connect your deployed app's identity provider through the adapter's `authenticate` callback.

After editing the widget, run `pnpm --filter @wand/lunch build:widget` and reopen the cart. Restart `pnpm dev` after editing the SDK to rebuild it.

Open `/preview` for a manifest-driven host covering both lunch workflows. The pickup view lets a person select a reservation and the assistant change its pickup time through the same backend. A replay of the same pickup operation recovers its original receipt after subsequent edits. The starter README includes the complete scenario.

## Define an app

Read the [lunch app definition](examples/lunch/src/server/lunch-app.ts) for a complete example. Use `defineAction` to bind a runtime schema and an application service. Use `defineApp` to connect actions and views to entry points. A host adapter registers the generated tools and serves the built view. The app backend owns persistence and resource authorization.

The [mini app profile](docs/mini-app-profile.md) describes the manifest and its required behavior. Inspect the lunch manifest at [the profile endpoint](http://127.0.0.1:3000/api/profile).

## Verify changes

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm exec playwright install chromium
pnpm test:e2e
pnpm beta:pack
node scripts/test-container.mjs
```

The browser suite packs the SDK and installs its tarball into clean copies of the lunch and product apps. It checks the widget and text-only MCP paths against Next.js development and production servers, with separate test credentials and SQLite databases. JJSKIN tests use a local Developer API fixture, and MYFATE tests use the published-content snapshot. Run `pnpm schema` after changing the profile shape.

## Join the project

- **Build a mini app.** Pick one reversible action from your product. Connect it to an entry in the starter, try it through the view and the assistant, and share your first point of friction, host version and the test result. A small public example or a description using fabricated data is enough. [Starter](examples/lunch/README.md)
- **Try the open profile in Rust.** Run the three published fixtures with an independent validator. Include which ones pass JSON Schema and which ones pass the reference checks. This can be done without knowing React or changing the SDK. [Fixture expectations](docs/mini-app-profile.md)
- **Try another host.** Connect the starter's MCP endpoint, open the pickup view, select Rice lunch, reschedule it, and reopen both reservations. File the host and version, expected result, actual result and the smallest reproducible example. [Report an issue](https://github.com/HayatoKanee/wand/issues/new)

To contribute code from a repository checkout, run the mini-app commands in this directory. Open a focused PR with a regression test and the commands you ran. Keep production data and access tokens private. [Private security reports](SECURITY.md)
