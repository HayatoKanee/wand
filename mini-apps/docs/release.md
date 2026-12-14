# Verify a Wand beta

The first release ships the SDK and starter as two tarballs on GitHub. The starter vendors the same SDK. The default toolchain is Node 26 LTS and pnpm 12.8.1. Release CI installs the native pnpm binary from the same pinned Docker stage used by the standalone starter. It checks the same two archives on Node 26 and 24. Docker and Rust 1.92 or newer are required for the deployment check.

## From a clean checkout

Run the [verification commands](../README.md#verify-changes). Before installing, the browser and container checks verify the version, SHA-256 hashes, embedded SDK and allowed routes in the starter. Use the same release directory throughout the run.

| Check                | What to look for                                                                                                                                                                                                                                              |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TypeScript and Rust  | A scoped task has a task ID on each write. The schema and reference fixtures agree across languages.                                                                                                                                                          |
| SDK alone            | The [consumer](../tests/fixtures/sdk-consumer.ts) compiles and runs all six public import paths in a clean project with only the SDK and Zod as direct dependencies.                                                                                          |
| Fresh starter        | Run `pnpm verify` before `pnpm setup`. The command checks the built views and both pickup writes in memory. The browser suite opens both workflows in development and production.                                                                             |
| Interrupted writes   | Drop the first successful reply after a selection or cart edit. The retry sends the same arguments, including the operation ID, and the saved revision increases once.                                                                                        |
| Two conversations    | Choose rice in A and noodles in B. Refresh the stale task A, move rice and verify the noodle time in B. Reload with A's task reference. Check the other account and a read-only actor.                                                                        |
| Integration fixtures | MYFATE returns the same cited section to both callers. JJSKIN uses separate synthetic credentials against the local catalog fixture.                                                                                                                          |
| Local deployment     | The container must run the version in `.node-version`. Rust validates each served manifest. The first container advertises the cart tools. A second deployment registers pickups. A renamed view, restart and retry preserve the cart and the pickup receipt. |

## Rebuild the same files

The framework and standalone starter have separate lockfiles. Normal packaging uses a frozen [starter lockfile](../scripts/starter/pnpm-lock.yaml) and checks the SDK tarball integrity. On a new machine pnpm can fetch registry metadata to verify its supply-chain rules. It keeps the locked dependency versions.

Always verify downloads against the `SHA256SUMS` from that build. The browser suite then repacks into an empty directory and compares the uncompressed tar streams byte for byte. This catches changed files and metadata while allowing different versions of zlib to compress identical content differently.

After changing the SDK tarball, the starter dependencies or the package manager version, run `pnpm beta:lock` from the framework workspace. Review the resulting dependency changes and commit the updated lockfile with the source. Then run `pnpm beta:pack` and the clean consumer checks. Teams working inside an extracted starter use its own lockfile as usual.

## Try another host

Connect an MCP Apps host to the authenticated starter endpoint. Use a disposable account and an empty database. Record the host name and version, candidate commit and whether context updates are supported. Keep credentials out of screenshots and test results.

1. Call `open_pickups` with `{}`. Select Rice lunch in the rendered view.
2. Ask the assistant to move that pickup to 13:00. If the host cannot pass the reference, provide it explicitly. Record whether the assistant needed this help.
3. Verify that the assistant read the intended task ID and supplied the matching reservation, revision and operation ID. Reopen the task. Check both lunch times.
4. Repeat with a second conversation. If the task is ambiguous, the assistant should ask for a selection. A reference host with manual calls tests the bridge. Record an actual model turn separately.

### Reference host check for beta.4

On December 14, 2026 the [MCP Apps basic-host v2.0.4](https://github.com/modelcontextprotocol/ext-apps/tree/v2.0.4/examples/basic-host) rendered the packed starter in Chromium. The test used the host's tool form and an isolated account. Playwright forwarded the loopback MCP requests to the production build with a synthetic bearer credential. The host and sandbox listened on loopback.

Selecting rice produced a text context update with the task ID and revision. The host reopened that ID, submitted a move and read the result again. Rice showed 13:00 and noodles stayed at 11:30. The React cart reopened at £17.10 after adding a portion in the view and a drink through the host. This covers tool calls, rendering and context delivery. A live assistant choosing the correct task and an outside team extending its own deployment remain separate checks.

## Release decision

A maintainer reviews the exact PR revision. CI on the merged revision verifies the archives and checks for an independent approval of that PR head before publishing a prerelease. A passing PR build produces test artifacts. Publication requires the protected release job.

For the public beta trial, an outside team installs the starter, deploys a first workflow, then adds a second authenticated workflow in its own app. Record the changes, time to a passing test and any required framework edits. Verify a supported AI host before claiming stable support.
