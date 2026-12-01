# Wand mini-app starter

This starter is a Next.js product server with a draft lunch cart and pickup reservations. The person and the assistant share the same account and saved state. The beta archive includes the exact Wand SDK tarball and a standalone dependency lockfile.

## Run locally

Use Node 24 and pnpm 12.8.1. In the extracted `wand-mini-app` directory, run

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm setup
pnpm dev
```

Open the preview, choose **Manage pickups**, enter the local host token from `.env.local`, and select **Rice lunch**. The action trace shows the reservation ID and revision. Under **Inspect and call actions**, choose `reschedule_pickup`, enter the selected ID, the current revision, an unused UUID v4 for `operationId`, and `"13:00"` for `time`. Reopen the view. Rice lunch has the new time and Noodle lunch has its original time. [Local preview](http://127.0.0.1:3000/preview)

## Extend an app

The pickup workflow lives in `src/pickup` and `widget/pickups`. Its server actions call the same owner-scoped service for a widget or an assistant. The app connects its actions, view, and entry in `src/server/lunch-app.ts`. The preview derives its controls from that definition. Open `/api/profile` to inspect the manifest and tool schemas.

Add a React view at `widget/<name>/index.html` with a module script pointing to the component's entry file. `pnpm build:widget` discovers each immediate view directory and produces `.wand/<name>/index.html` for the corresponding `readHtml` callback. The starter's `widget/index.html` builds to `.wand/widget/index.html`. Run `pnpm typecheck`, `pnpm test`, and `pnpm build` after editing. Reopen `/preview` to exercise the new entry.

A retry with the same operation ID and input returns the original result, including after later changes. Use `open_cart` or `open_pickups` to get the current state. The starter upgrades existing SQLite cart databases in place and can recover receipts for earlier edits. The standalone `AGENTS.md` gives coding agents the setup and verification commands.

## Deploy the product server

Build the container from the unpacked release. Give the server a persistent SQLite volume and set `WAND_LUNCH_IDENTITIES` in the deployment's secret store to an array of objects with `id`, a random 32-byte base64url `token`, and the permissions your account needs. The local setup shows the format. The server reads this configuration at startup. The team can replace the example authenticator in `app/api/mcp/route.ts` with its identity provider.

```sh
docker build -t wand-mini-app .
docker run --rm -p 127.0.0.1:3000:3000 --mount source=wand-state,target=/data --env WAND_LUNCH_IDENTITIES wand-mini-app
```

Route your HTTPS endpoint to port 3000 and connect a compatible MCP Apps host to `https://YOUR-HOST/api/mcp` with the caller's bearer credential. `/api/profile` serves the manifest. The browser test host uses the loopback addresses `127.0.0.1` and `localhost`. A deployed MCP Apps host provides its own rendering sandbox. The SQLite example requires a single persistent disk shared by the serving process across restarts.
