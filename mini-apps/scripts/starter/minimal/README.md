# Your first MCP App

Start in [src/server/app.ts](src/server/app.ts). One authenticated read supplies both `read_status` for a text answer and `open_status` for a refreshable view.

## Verify the installation

Use Node 26 or 24, pnpm 12.8.1 and the matching Wand CLI. In this directory run

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm verify
pnpm exec wand inspect --profile
```

Expect **Verified 2 MCP tools and 1 entry.** Verification builds the app, starts a temporary Rust server and checks the tool catalog and HTML through MCP. It needs no model, browser or saved account. It does not invoke your product actions. Add product-specific tests under `test/`.

## Connect a host

```sh
pnpm setup
pnpm dev
```

Configure a local MCP Apps host to use Streamable HTTP at `http://127.0.0.1:3000/api/mcp`. Set its private bearer credential from `.wand/identities.json`. Never paste that credential into chat. Ask “Am I connected?” and then “Show me the connection status in a view I can refresh.” Both paths should return **Connected**. Restart `pnpm dev` after edits.

## Connect your service

Replace the status reader with a function that looks up the current actor's account. Update the app ID, title, instructions and permissions together. The local setup grants only `status:read`. Adjust the permissions in your local identities file for your own features. Running setup again preserves that file.

For a second feature, try a saved choice.

```sh
pnpm exec wand add meals --view choice --dry-run
pnpm exec wand add meals --view choice
node --test test/wand/meals.test.mjs
```

Import `mealsFeature` from `../wand/meals.ts` in `src/server/app.ts`. Implement the generated `Service` with `read` and `select`, then add `mealsFeature(service)` to `features`. Grant the test account `meals:read` and `meals:select`. Verify ownership, the offered value and revision before saving. Return the original receipt when the same operation is retried. Run `pnpm verify` again. With both features, expect five tools and two entries.

Wand bundles the built-in views. For a custom HTML view install `vite` and `vite-plugin-singlefile` as dev dependencies and put the source in `widget/<name>/index.html`. Keep Node-only services and network requests outside the portable app.

## Deploy the verified bundle

Run `pnpm verify` before deployment. Supply an identities file through your deployment's private configuration and a persistent, writable database path. On a compatible host the native `wand` executable can run the bundle directly.

```sh
wand serve .wand/app.wand --identities-file /run/secrets/accounts.json --db /data/app.sqlite
```

For Docker, extract the **Linux** executable for the target architecture from the matching release into `vendor/wand`. The included [Dockerfile](Dockerfile) copies it and the verified bundle. Set `WAND_IDENTITIES` through your secret store before running the container.

```sh
docker build -t my-wand-app .
docker run --rm -p 127.0.0.1:3000:3000 --mount source=wand-data,target=/data --env WAND_IDENTITIES my-wand-app
```

Keep one writer per database. The static test accounts are for controlled trials. Use your product's identity layer for external users.
