# Build an MCP App with Wand

This TypeScript app has two features. Ask the assistant how much lunch costs, or open the cart and change it yourself. Pick a reservation in a second view, then ask the assistant to move **that one**. The service saves both the choice and the result.

## Install the starter

If you already ran `wand init`, start in the new app directory. Otherwise, from the extracted, verified beta.10 release or CI download, install the CLI and create a new app.

```sh
sh ./install.sh --from-dir .
export PATH="$HOME/.local/bin:$PATH"
wand init my-app
cd my-app
```

If you downloaded only the CLI and starter archives, extract the whole CLI archive into a directory on `PATH`. Pass `--starter /path/to/wand-mini-app-starter-0.1.0-beta.10.tgz` to `wand init my-app`.

Use Node 26 LTS (pinned in `.node-version`) or Node 24 and [pnpm 12.8.1](https://pnpm.io/installation) to develop and build. The starter includes the matching SDK, a lockfile and a coding agent skill at `.agents/skills/wand-app/SKILL.md`. A prebuilt CLI needs no Rust toolchain.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm verify
pnpm exec wand inspect
```

`pnpm verify` tests the services, checks types, bundles the app and starts a temporary Rust server. It verifies seven MCP tools and two entries, including a rejected edit before selection, a successful change, a replay and a fresh read. The account and database are temporary. `wand inspect --profile` prints only the generated profile.

## Connect an assistant

```sh
pnpm setup
pnpm dev
```

`pnpm setup` creates a local account in `.wand/identities.json` with owner-only access. Configure your host's private bearer credential with the account's token. Keep the token out of prompts, logs and source control. `pnpm dev` runs the project CLI if installed, or the matching `wand` on `PATH`. It builds once and listens on loopback. Restart it after edits.

| Host setting       | Value                               |
| ------------------ | ----------------------------------- |
| MCP transport      | Streamable HTTP                     |
| Server URL         | `http://127.0.0.1:3000/api/mcp`     |
| Public app profile | `http://127.0.0.1:3000/api/profile` |

Use a host that can reach the server from its backend. The host retrieves HTML over MCP and renders it in a sandbox. A remote host cannot reach your machine's loopback address. The starter has no separate browser homepage.

## Try the handoff

1. Ask “How much is my lunch?” The assistant can use `read_cart` to answer **£8.80**. Ask to edit it yourself and the host can display `open_cart`.
2. Ask to choose a pickup. `open_pickups({})` starts a new task and asks **Which pickup would you like to change?** The assistant should wait while `interaction.status` is `needs_input`.
3. Pick **Rice lunch**. The app saves the choice. Both pickup times stay the same. On a host with message support, **Send choice to chat** asks the assistant to read that answer by `taskId` and `expectedRevision`. If the host cannot send it, use **Task reference**. If the task changed, refresh and check your choice.
4. Say “Move that one to 1 pm.” The assistant reads the saved task again. With an `answered` choice, `reschedule_pickup` takes the same task ID, the saved selection as `reservationId`, current revision, requested time and a fresh UUID v4 `operationId`.
5. Reopen with `open_pickups({ taskId })`. Rice should show 13:00 and Noodle should still show 11:30. Use **Refresh** if your host doesn't forward the assistant's result to the open view.

If a reply is lost, retry the same request with the original operation ID. The service returns its original receipt even after later edits. Read again for current state. A task ID identifies the selection within one conversation. The server still checks the authenticated account on each call.

## Add your own feature

Start at [src/server/app.ts](src/server/app.ts). Bind a service to actions and register the feature once. Use `instructions` to explain when an answer, a view or a question is useful. Pick `visibility: "model"` for an assistant tool, `"app"` for a view control or `"both"` for a shared action. The host uses these hints for discovery. Your service enforces permissions.

For a choice, follow the [shared task](src/pickup/task.ts), [server bindings](src/pickup/feature.ts) and [DOM entry](widget/pickups/main.ts). The cart uses [React](widget/main.tsx). Each `widget/<name>/index.html` becomes an asset available to `runtime.readView(name)`. The root `widget/index.html` uses the key `widget`. Keep server modules and credentials out of the view.

The Rust server executes a bundled TypeScript app with SQLite, UUIDs and bundled views. Keep the app factory deterministic. Use the database inside action handlers. The portable bundle cannot import Node modules or call an external API directly. `src/server/node.ts` supplies the test adapter for running services in Node.

## Run a compiled app

```sh
pnpm build
pnpm exec wand serve .wand/app.wand --identities-file .wand/identities.json
```

Only the native executable, the trusted bundle, configured identities and a writable database path are needed at runtime. The default is `.wand/app.sqlite`. Set `--db` or `WAND_DB` to use another path. Use one serving process with persistent storage.

For a container build, extract the **Linux** executable for the target architecture into `vendor/`. The example uses an arm64 Docker host. Set `WAND_IDENTITIES` through your secret store before starting the container. Its JSON array has the same shape as the local identities file. Assign separate, randomly generated 32-byte base64url credentials and only the permissions each actor needs.

```sh
tar -xzf ../wand-linux-arm64-0.1.0-beta.10.tgz -C vendor wand
docker build -t wand-mini-app .
docker run --rm -p 127.0.0.1:3000:3000 --mount source=wand-state,target=/data --env WAND_IDENTITIES wand-mini-app
```

The final image runs the Rust server as user 10001. Mount writable storage at `/data`. The server rejects MCP requests with an Origin header. For an HTTPS reverse proxy, pass `--allow-host your-host.example` after the image name if the proxy preserves the public Host header. Use a trusted identity layer with expiry, revocation and audience checks for external accounts. The example credentials are for development and controlled trials.

## Upgrade the lunch app from 0.3.0

Version 0.4.0 adds `handoff.ask` to the pickup task. Rebuild the view and server together. Use [`pickupRead`](src/pickup/contract.ts) to parse `open_pickups` and `read_pickups` results including `interaction`. Keep `pickupState` for write results. The database, task IDs and saved receipts require no change.

## Upgrade from beta.5

Keep your old installation and back up the database. Build the new starter in a fresh directory, then port your services and views. Replace the previous Next.js route with the default app factory for a native deployment, or keep the Node SDK adapter for Node-dependent code. Replace the previous `WAND_LUNCH_IDENTITIES` configuration with `WAND_IDENTITIES` or an identities file. The native server does not read `.env.local`. Stop the old writer before reusing an existing SQLite database and pass its actual path with `--db`. The Docker volume path remains `/data/lunch.sqlite`. Rebuild the view and server together. Version 0.3.0 adds `read_cart` and `read_pickups`. Existing task IDs and receipts from version 0.2.0 keep their format.
