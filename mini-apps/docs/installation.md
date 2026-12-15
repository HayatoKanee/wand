# Install Wand

Choose one installation path. The native executable supports Apple silicon, Linux x64 and Linux arm64. It runs a compiled app without Node. To write a TypeScript app, use Node 26 or 24 and pnpm 12.8.1.

## Native CLI

For beta.11, use the **mini-apps-beta** artifact from a successful [Mini apps beta run on main](https://github.com/HayatoKanee/wand/actions/workflows/mini-apps.yml?query=branch%3Amain+event%3Apush). This is a CI build. Publishing a GitHub prerelease requires separate approval.

Sign in to GitHub to download the artifact. With the GitHub CLI, start in a clean directory. Record the run ID and commit so another developer can install the same build while GitHub retains it.

```sh
repo=HayatoKanee/wand
run=$(gh run list -R "$repo" --workflow mini-apps.yml --branch main --event push \
  --status success --limit 1 --json databaseId --jq '.[0].databaseId')
gh run view "$run" -R "$repo" --json headSha,url
gh run download "$run" -R "$repo" -n mini-apps-beta -D "wand-$run"
cd "wand-$run"
```

If you used the browser, extract the ZIP and open the directory containing `SHA256SUMS`. Set `run` to the number after `/runs/` in the run URL. Check the files and inspect `install.sh`. Give each CI build its own directory because two commits can share a beta version.

```sh
shasum -a 256 -c SHA256SUMS
export WAND_INSTALL_DIR="$HOME/.local/share/wand/ci-$run/bin"
sh ./install.sh --from-dir .
export PATH="$WAND_INSTALL_DIR:$PATH"
wand --version
```

On Linux you can use `sha256sum --check SHA256SUMS`. The local installer needs no network. It checks the platform archive and starter against the hashes in the script. These hashes cannot authenticate the script itself. Get it from the reviewed release or the build you intend to test.

## Start a project

The native CLI extracts the starter offline. It reads the archive beside the real executable. Use `--starter FILE` to select an archive elsewhere. Start in a development directory outside the downloaded files.

```sh
wand init my-app --template minimal
cd my-app
pnpm install --frozen-lockfile --ignore-scripts
pnpm verify
wand inspect --profile
```

Expect **Verified 2 MCP tools and 1 entry.** Replace the status read in `src/server/app.ts`. Both the text answer and the refreshable view use it. The [minimal guide](../scripts/starter/minimal/README.md) shows how to connect a host, add a second workflow and deploy the compiled app. Verification checks discovery and HTML. Add tests for your product actions.

For a worked example, `wand init lunch` still creates the [cart and pickup app](../examples/lunch/README.md#connect-an-assistant) with seven tools and two entries. To integrate a service you already run, [add a feature](existing-projects.md) in the existing package.

## After publication

Only use this URL once the [GitHub prerelease](https://github.com/HayatoKanee/wand/releases) exists.

```sh
curl -fsSL https://github.com/HayatoKanee/wand/releases/download/mini-apps-v0.1.0-beta.11/install.sh | sh
```

The script downloads the matching CLI and starter archives. The CLI archive includes the SDK. The installer defaults to `$HOME/.local/bin`, leaves shell files alone and does not request root. Set `WAND_INSTALL_DIR` to an absolute path to change the destination. Make sure it is on `PATH`. If you have another program named `wand`, use a separate directory. Check `command -v wand` and `wand --version`.

The installer keeps a version directory beside its `wand` symlink. It switches the link after verifying the new files. Reinstalling the same build is safe. To roll back, use the installer and files from a previous compatible release. To remove Wand, verify where the link points with `readlink` and remove just that link and the matching Wand version directories.

## Project-local CLI

The npm commands below describe the beta channel. Use them only after the project's release notes confirm the npm scope and version. Before then use the native installer above, or [build from source](../README.md#install-the-cli).

```sh
npx @wand/cli@beta init my-app
cd my-app
pnpm verify
pnpm exec wand inspect
```

The launcher selects one OS and CPU package. Keep optional dependencies enabled. The npm launcher asks the native CLI to pin the same `@wand/cli` version in the new project's dev dependencies. This also installs the app dependencies with pnpm and lifecycle scripts disabled. Later project commands use the local CLI independently of the npx cache.

Use `--no-install` to extract only. If the package manager fails, the new app stays in place. Fix the installation issue and run the exact pnpm command printed by Wand in that directory. An existing directory is never replaced.

For an [existing service](existing-projects.md), run `npx @wand/cli@beta add orders --dry-run` and review the plan before dropping `--dry-run`. The service keeps its own package manager, identity checks, routes and storage. A read-only integration does not need a separate Wand server.
