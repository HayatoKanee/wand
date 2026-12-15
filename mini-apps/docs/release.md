# Verify a Wand beta

The complete GitHub candidate contains a TypeScript SDK, a standalone starter, three native CLI archives, `install.sh`, four npm tarballs and `SHA256SUMS`. The three platforms are Linux x64, Linux arm64 and macOS arm64. The starter contains the minimal and lunch templates with one shared SDK archive. CI checks the same app archives on Node 26 and 24. Node and pnpm build the app. The final image runs the native executable and the app bundle.

## Build release archives

Run [the workspace checks](../README.md#verify-changes) with Rust 1.92 or newer. CI compiles and runs each CLI on its target architecture. The Linux binaries use musl. The following commands build one Linux CLI on a matching Linux host with `musl-tools` installed.

```sh
case "$(uname -m)" in
  x86_64) platform=linux-x64; target=x86_64-unknown-linux-musl ;;
  aarch64) platform=linux-arm64; target=aarch64-unknown-linux-musl ;;
  *) exit 1 ;;
esac
rustup target add "$target"
env "CC_${target//-/_}=musl-gcc" cargo build --release --locked -p wand --target "$target"
dir="$PWD/.wand/cli/wand-cli-$platform"
mkdir -p "$dir"
cp "target/$target/release/wand" "$dir/wand"
"$dir/wand" --version
```

Supply `wand-cli-<platform>/wand` for each platform under `WAND_CLI_DIR`. Locally the packer accepts a subset. The release workflow requires all three. Keep different builds in separate output directories.

```sh
out=$(mktemp -d)
WAND_CLI_DIR="$PWD/.wand/cli" pnpm beta:pack "$out"
(cd "$out" && sha256sum --check SHA256SUMS)
WAND_TEST_RELEASE_DIR="$out" pnpm test:install
WAND_BINARY="$dir/wand" WAND_TEST_RELEASE_DIR="$out" pnpm test:e2e
WAND_TEST_RELEASE_DIR="$out" node scripts/test-container.mjs
```

The last command needs Docker and the CLI archive for the Docker server's Linux architecture. Without `WAND_CLI_DIR`, `pnpm beta:pack` creates the SDK and starter for source-level checks. In a checkout `pnpm test:e2e` can build the local executable with Cargo.

Each CLI archive includes the executable, license and matching SDK tarball. Extract all three files to try [`wand add`](existing-projects.md). The verifier compares every embedded SDK with the standalone SDK byte for byte.

## What must pass

| Check               | Evidence                                                                                                                                                                                                                                                                                                                         |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Existing package    | [`wand add` consumer](../scripts/verify-add.mjs) adds two features to a package. An existing MCP tool survives registration. Text and view refresh agree on both server paths. A second account stays isolated and a revoked read clears the view.                                                                               |
| Profile and catalog | The independent Rust validator and TypeScript SDK agree on the fixtures. `wand inspect --profile` matches the profile inside `wand inspect`.                                                                                                                                                                                     |
| Clean consumers     | [SDK-only consumer](../tests/fixtures/sdk-consumer.ts) compiles and runs with only the SDK and Zod. The fresh starter initializes in a new directory, passes `pnpm verify` before setup, and preserves a working bundle after a rejected Node import.                                                                            |
| Minimal project     | Build and verify one read with no React, Vite or custom widget sources. Replace the app code with three features and verify the new catalog using the original test.                                                                                                                                                             |
| Runtime             | A new JS context sees durable state and no previous globals. A timed-out transaction rolls back. Native serving works with no executables on PATH.                                                                                                                                                                               |
| Human and assistant | The host renders both views. A separate text client reads the saved selection, changes one reservation and reopens it. Two tasks keep separate choices. A stale request, missing selection, different account and read-only actor cannot make the change.                                                                        |
| Generated choice    | [A fresh consumer](../tests/interactions.spec.ts) uses `wand add parts --view choice` without widget sources. A retry recovers the saved option, a later selection invalidates the old handoff and the second task stays unchanged.                                                                                              |
| Lost replies        | The cart and pickup retry with the same operation ID. The original receipt remains retrievable after later edits.                                                                                                                                                                                                                |
| Compatibility       | Native development and serving, plus the optional Next.js adapter in development and production. MYFATE and JJSKIN use synthetic product fixtures.                                                                                                                                                                               |
| Deployment          | Deploy the minimal template and compare its text and view results. Then deploy only the cart. Add pickups and a renamed view by changing app files. Validate each live manifest, read the advertised HTML over MCP and check receipts through redeployment and restart. Inspect the non-root runtime image for unexpected files. |

## Verify the package bytes

After changing SDK contents, starter dependencies or pnpm, run `pnpm beta:lock` and review the [lunch](../scripts/starter/pnpm-lock.yaml) and [minimal](../scripts/starter/minimal/pnpm-lock.yaml) lockfiles. Normal packaging checks the embedded SDK integrity and uses a frozen lockfile. The browser suite verifies downloaded checksums, repacks and compares the uncompressed tar streams byte for byte. This allows zlib implementations to compress identical data differently.

## Verify both install paths

Run `pnpm test:install` with archives for the current machine. The test installs to a temporary directory, follows the symlink to the SDK and starter, retries the install and checks that damaged downloads leave the current command intact. A stand-in for curl checks the exact versioned URLs. Each installer embeds the digests of its matching CLI archives and starter. Distribute the installer from the same reviewed revision as the archives.

For `npx`, a loopback registry serves only the candidate Wand packages. The test checks which platform npm downloaded, installs a new app, discards the npx cache, reinstalls from the lockfile and runs `pnpm verify`. It also adds a feature to an existing package. Ordinary dependencies still come from the developer's package registry or cache.

CI runs `npm publish --dry-run --offline` on the tarballs. The GitHub prerelease attaches them as files. Before enabling registry publication, confirm ownership of the scope and configure [trusted publishing](https://docs.npmjs.com/trusted-publishers/) for each package in a protected release job. Publish the three platform packages first and the launcher last, all at the same exact version under `beta`. Verify the public commands in the [installation guide](installation.md) from a clean machine before advertising either channel.

## Try another host

Connect a compatible host to the authenticated starter endpoint with a disposable account. Record the exact revision, host version and which context updates it supports. Use a new database each time.

1. Open the pickup task and select Rice lunch in the rendered view.
2. Ask to move that pickup to 13:00. Record whether the host passed the task ID or the person had to provide it.
3. Verify the saved selection was read before editing. Reopen both reservations and retry the original write.
4. Repeat in another conversation. With no selection, check that the person is asked to choose. Record model behavior separately from protocol success.

### Local checks for beta.6

On December 14, 2026, the [MCP Apps basic-host v2.0.4](https://github.com/modelcontextprotocol/ext-apps/tree/v2.0.4/examples/basic-host) rendered the packaged app in Chromium. The test used separate loopback ports and Playwright attached a synthetic credential to local MCP requests. Six tools were available to the model. The app-only picker control worked inside the sandbox. The host received the task reference in a text update. A separate client resumed it and moved rice to 13:00. Noodles stayed at 11:30. Refresh, reopen and replay returned the expected result.

A separate [model test](agent-test.md) exercises the structured context path with actual inference. A local upgrade check created a draft cart, a pickup choice and a reschedule receipt in the beta.5 Node starter. The beta.6 Rust server read the same SQLite file and recovered those receipts, including after a newer edit.

## Release decision

In the public repository, every PR runs the framework checks. A normal push to `main` can build test artifacts. Publishing a GitHub prerelease requires a separate decision.

1. Check the merged revision, the SDK version and the intended release notes. Confirm that the PR into `main` has both `build-and-test` and `framework-checks` passing.
2. In GitHub Actions, run **Mini apps beta** on `main`. Enter the exact SDK beta version in `release_version`. Leave it blank for verification only.
3. The workflow rebuilds and tests the archives, checks that the requested version matches the build, and finds the PR merged at that commit. It requires approval of the final PR head by another maintainer with write access. Unresolved requests for changes stop publication.
4. Check the new GitHub prerelease and verify the downloaded files. Registry publication follows the separate [npm procedure](#verify-both-install-paths).

For the [public beta trial](team-trial.md), an outside team must deploy its first workflow and then add a second authenticated workflow entirely in app code. Record both deployed revisions, app changes, time to a passing test, any framework edits and the reopened results for both items. Keep local container checks and independent adoption separate. Verify a supported AI host before claiming stable support.
