# Wand mini-app starter

This starter is a Next.js product server with a draft lunch cart and pickup reservations. The person and the assistant share the same account and saved state. The beta archive includes the exact Wand SDK tarball and a standalone dependency lockfile.

## Run locally

Use Node 24 and pnpm 12.8.1. In the extracted `wand-mini-app` directory, run

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm setup
pnpm dev
```

1. Open the [local preview](http://127.0.0.1:3000/preview). Enter the token from `.env.local`, choose **Manage pickups** and leave the task reference blank.
2. In **Pickup reservations**, select **Rice lunch**. In **Simulate assistant**, click **13:00**. Both panels call the same authenticated server. No model account is needed.
3. Click **Reopen view**. Rice lunch should show 13:00 and Noodle lunch should still show 11:30. Expand **Inspect and call actions** to see the tool calls and their results.
4. Expand **Task reference** in the view and copy the ID. Click **New task**. The pickup times remain, with neither lunch selected. Reload the preview, sign in with the same account and paste the ID into **Task reference** to resume the earlier selection.

## Hand off a task

Call `open_pickups({})` once to start. Keep the returned `taskId` with this conversation. When the person asks to move “this one,” call `open_pickups({ taskId })` to read its current `selectedId` and `revision`. Send those as `reservationId` and `revision` to `reschedule_pickup`, along with the same `taskId`, the requested `time` and a new UUID v4 `operationId`. If the reference or selection is ambiguous, ask the person to choose.

Existing starter users should upgrade the view and server together. Version 0.2.0 of the lunch app adds `taskId` to pickup results and requires it on both writes. SQLite keeps reservation IDs, times, revisions and the cart. Open a new task and select a reservation again. Earlier pickup requests lack the task reference and cannot be replayed against this API.

## Extend an app

The pickup workflow lives in `src/pickup` and `widget/pickups`. Its server actions call the same owner-scoped service for a widget or an assistant. The app connects its actions, view, and entry in `src/server/lunch-app.ts`. Pass the shared task to [the client preview](app/preview/lunch-preview.tsx) to generate assistant controls. Open `/api/profile` to inspect the manifest and tool schemas.

For a versioned choice, follow [the shared task](src/pickup/task.ts), [server bindings](src/pickup/feature.ts) and [DOM entry](widget/pickups/main.ts). The cart shows how to use a custom [React view](widget/main.tsx). Keep service code out of the shared task.

Add a view at `widget/<name>/index.html` with a module script pointing to its entry file. `pnpm build:widget` discovers each immediate view directory and produces `.wand/<name>/index.html` for the corresponding `readHtml` callback. The starter's `widget/index.html` builds to `.wand/widget/index.html`. Run `pnpm typecheck`, `pnpm test`, and `pnpm build` after editing. Reopen `/preview` to exercise the new entry.

A retry with the same operation ID and input returns the original result, including after later changes. Use `open_cart({})` or `open_pickups({ taskId })` to get the current state. The starter upgrades existing SQLite cart databases in place and can recover receipts for earlier edits. The standalone `AGENTS.md` gives coding agents the setup and verification commands.

## Deploy the product server

Build the container from the unpacked release. Give the server a persistent SQLite volume and set `WAND_LUNCH_IDENTITIES` in the deployment's secret store to an array of objects with `id`, a random 32-byte base64url `token`, and the permissions your account needs. The local setup shows the format. The server reads this configuration at startup. The team can replace the example authenticator in `app/api/mcp/route.ts` with its identity provider.

```sh
docker build -t wand-mini-app .
docker run --rm -p 127.0.0.1:3000:3000 --mount source=wand-state,target=/data --env WAND_LUNCH_IDENTITIES wand-mini-app
```

Route your HTTPS endpoint to port 3000 and connect a compatible MCP Apps host to `https://YOUR-HOST/api/mcp` with the caller's bearer credential. `/api/profile` serves the manifest. The browser test host uses the loopback addresses `127.0.0.1` and `localhost`. A deployed MCP Apps host provides its own rendering sandbox. The SQLite example requires a single persistent disk shared by the serving process across restarts.
