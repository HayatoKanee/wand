# Wand mini-app starter

This starter is a Next.js product server with a draft lunch cart and pickup reservations. The person and the assistant share the same account and saved state. The beta archive includes the exact Wand SDK tarball and a standalone dependency lockfile.

## Run locally

Use Node 26 LTS (pinned in `.node-version`) and [pnpm 12.8.1](https://pnpm.io/installation). Node 24 is also supported. The starter needs no Rust toolchain. In the extracted `wand-mini-app` directory, run

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm verify
```

`pnpm verify` type-checks the app, runs the service tests, builds both views and calls the MCP handler. It uses a temporary account and an in-memory database. A successful run reports five tools and two entries, then confirms selection, rescheduling, retry, text fallback and resume.

To connect a host, create a local account and start the server.

```sh
pnpm setup
pnpm dev
```

The server exposes two routes. Read the generated manifest with `curl -fsS http://127.0.0.1:3000/api/profile`. Connect an MCP client to `http://127.0.0.1:3000/api/mcp` with the bearer token in `.env.local`. Keep this test credential private. A text client can list and call the tools. A host with MCP Apps support can also request the launch tool's HTML resource and render it in its sandbox.

Run `pnpm build:widget` after editing a view. Run `pnpm build` for a production build.

## Hand off a task

Call `open_pickups({})` once to start. Keep the returned `taskId` with this conversation. When the person asks to move “this one,” call `open_pickups({ taskId })` to read its current `selectedId` and `revision`. Send those as `reservationId` and `revision` to `reschedule_pickup`, along with the same `taskId`, the requested `time` and a new UUID v4 `operationId`. If the reference or selection is ambiguous, ask the person to choose.

Existing starter users should upgrade the view and server together. Version 0.2.0 of the lunch app adds `taskId` to pickup results and requires it on both writes. SQLite keeps reservation IDs, times, revisions and the cart. Open a new task and select a reservation again. Earlier pickup requests lack the task reference and cannot be replayed against this API.

## Extend an app

Build a feature from actions, views and entries. Register it once in [the app definition](src/server/app.ts) alongside the existing features. Each entry can reference actions and views in its own feature. Names in each category must be unique across the app.

For a versioned choice, follow [the shared task](src/pickup/task.ts), [server bindings](src/pickup/feature.ts) and [DOM entry](widget/pickups/main.ts). The cart shows how to use a custom [React view](widget/main.tsx). Keep service code out of the shared task.

Add a view at `widget/<name>/index.html` with a module script pointing to its entry file. `pnpm build:widget` discovers each immediate view directory and produces `.wand/<name>/index.html` for the corresponding `readHtml` callback. The starter's `widget/index.html` builds to `.wand/widget/index.html`.

If a reply is lost, repeat the pickup choice or use **Retry edit** in the cart. The view resends the same operation ID and input. The server returns the original result, including after later changes. Use `open_cart({})` or `open_pickups({ taskId })` to get the current state. The starter upgrades existing SQLite cart databases in place and can recover receipts for earlier edits. The standalone `AGENTS.md` gives coding agents the setup and verification commands.

## Deploy the product server

The Docker build copies a pinned native pnpm executable into the build stage. It enables [Next.js standalone output](https://nextjs.org/docs/app/api-reference/config/next-config-js/output) with `WAND_STANDALONE=1`. The runtime image runs as the `node` user and includes the server, its traced dependencies, static assets and built views. Mount a volume writable by that user at `/data`.

Build the container from the unpacked release. Give the server a persistent SQLite volume and set `WAND_LUNCH_IDENTITIES` in the deployment's secret store to an array of objects with `id`, a random 32-byte base64url `token`, and the permissions your account needs. The local setup shows the format. The server reads this configuration at startup. The team can replace the example authenticator in `app/api/mcp/route.ts` with its identity provider.

```sh
docker build -t wand-mini-app .
docker run --rm -p 127.0.0.1:3000:3000 --mount source=wand-state,target=/data --env WAND_LUNCH_IDENTITIES wand-mini-app
```

Route your HTTPS endpoint to port 3000 and connect a compatible MCP Apps host to `https://YOUR-HOST/api/mcp` with the caller's bearer credential. `/api/profile` serves the manifest. The starter accepts server-to-server calls without an Origin header. If a browser host needs direct access, configure its exact trusted origin in the MCP adapter and handle CORS at the HTTP boundary. The SQLite example requires a single persistent disk shared by the serving process across restarts.
