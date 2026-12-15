# Wand runtime

`wand` builds TypeScript MCP Apps and serves a compiled app over Streamable HTTP. The CLI, HTTP service, MCP adapter, JS execution and SQLite connection live in one Rust executable. The CLI and starter share a version. Build from the workspace root with Rust 1.92 or newer.

```sh
cargo build --release --locked -p wand
export PATH="$PWD/target/release:$PATH"
wand --help
```

## Commands

| Command                          | Effect                                                                                                                                                                                                                                                                                                           |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `wand init DIR [--starter FILE]` | Use `--template minimal` for one authenticated read or `--template lunch` (default) for the worked example. The CLI extracts the trusted archive next to the executable into a new project offline. `--pin-cli` installs the matching CLI with pnpm. The npm launcher does this unless you pass `--no-install`.  |
| `wand add [NAME]`                | [Add a feature](../../docs/existing-projects.md) to an existing package. Choose `--view summary` (default), `--view choice`, `--view model` or `--view form`. Use `--dir` to select a package, `--dry-run` to inspect changes, `--sdk` for a trusted SDK archive and `--no-install` to skip the package manager. |
| `wand build`                     | Run the app's `pnpm run build:app`, load the app and validate its catalog. Replace `.wand/app.wand` only after a successful build.                                                                                                                                                                               |
| `wand inspect [BUNDLE]`          | Print the profile, initialization instructions, MCP tools and resource descriptors as JSON. Use `--profile` for just the manifest.                                                                                                                                                                               |
| `wand dev`                       | Build once, use local identities and serve on loopback. Restart after edits.                                                                                                                                                                                                                                     |
| `wand serve [BUNDLE]`            | Load a trusted bundle directly. Defaults to `.wand/app.wand`. The serving machine needs no JavaScript toolchain.                                                                                                                                                                                                 |

See [installation](../../docs/installation.md) for native packages, the npm launcher and upgrades. Build with the [starter](../../examples/lunch/README.md). It uses Node 26 or 24 and pnpm. The `wand/1` file contains a bundled JS program and HTML assets. It is an executable deployment artifact. Treat it like application code, including when you inspect it. The [open app profile](../../docs/mini-app-profile.md) is a separate JSON document. Use [wand-check](../wand-check/README.md) to validate a manifest without executing the app.

## Serving

```sh
wand serve .wand/app.wand --identities-file .wand/identities.json --db .wand/app.sqlite
```

- The default listener is `127.0.0.1:3000`. Use `--port` or `PORT`. Only `serve` accepts `--host` and repeatable `--allow-host NAME` for proxy deployments. Explicitly allowed HTTP hostnames replace the default loopback list.
- `GET /api/profile` serves the public profile. `/api/mcp` authenticates each request, rejects browser Origin headers and limits request bodies to 256 KiB. Use a host backend for MCP traffic. TLS and external identity verification belong at the deployment boundary.
- Pass one JSON array through `--identities-file` or `WAND_IDENTITIES`. Each record has `id`, `permissions` and a unique 43-character token generated from 32 random bytes encoded as unpadded base64url. The server reads it at startup. `dev` can use the local file created by `pnpm setup`. The example account scheme has no OAuth flow or automatic expiry.
- A single worker serves one app and one SQLite database. Select the file with `--db` or `WAND_DB`. Default to `.wand/app.sqlite`. Put it on a private persistent volume. Do not run competing writers during migration.

## Execution contract

`src/server/app.ts` exports a default factory that receives the [TypeScript runtime](../../packages/wand/src/runtime.ts). The factory returns a `defineApp` result. The server validates its profile independently, resolves the views at startup and compares the descriptor at each call. Keep registration deterministic. The runtime provides `readView` while constructing the app. Database queries and UUID generation become available only when an action runs.

Each action gets a fresh QuickJS context. Use synchronous work or promises that can settle without an external event loop. Node modules, native add-ons, timers, outbound networking, environment variables and arbitrary file paths are unavailable to app code. Use the [Node adapter](../../packages/wand/src/mcp.ts) for a service with those dependencies.

| Limit         | Scope                                                                                                                 |
| ------------- | --------------------------------------------------------------------------------------------------------------------- |
| 16 MiB        | Bundle size and total resolved view bytes, checked separately                                                         |
| 64 MiB        | JS heap per evaluation                                                                                                |
| 3 seconds     | Per invocation including queue time, with cooperative JS and SQLite interruption                                      |
| 16            | Pending calls, in addition to the active call                                                                         |
| 1 MiB         | Each SQL query result, each write result and each model-visible read result, checked separately                       |
| 4 MiB + 1 KiB | Serialized result for a read with `visibility: "app"`. A 4 MiB encoded model fits with its JSON envelope and summary. |

Use explicit transactions. The worker rolls back a transaction left open by an error or interrupt. A completed commit survives a lost response. Persist the receipt with the write and use the same operation ID for retries. A timeout can leave a caller unsure whether the write committed.

These limits protect availability for trusted app deployments. No isolation between mutually untrusted app authors is promised. Keep each deployment's database, credentials and operating-system privileges separate. [Security guidance](../../SECURITY.md)
