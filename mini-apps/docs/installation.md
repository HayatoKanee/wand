# Install Wand

Choose one installation path. The native executable supports Apple silicon, Linux x64 and Linux arm64. It runs a compiled app without Node. To write a TypeScript app, use Node 26 or 24 and pnpm 12.8.1.

## Native CLI

For a release candidate, use the extracted `mini-apps-beta` CI artifact. In the directory containing `SHA256SUMS`, verify the files against the trusted build, inspect `install.sh` and run

```sh
shasum -a 256 -c SHA256SUMS
sh ./install.sh --from-dir .
export PATH="$HOME/.local/bin:$PATH"
wand --version
```

On Linux you can use `sha256sum --check SHA256SUMS`. The local installer needs no network. It checks the platform archive and starter against the hashes in the script. These hashes cannot authenticate the script itself. Get it from the reviewed release or the build you intend to test.

After the [GitHub prerelease](https://github.com/HayatoKanee/wand/releases) is published, you can also install directly from its versioned URL.

```sh
curl -fsSL https://github.com/HayatoKanee/wand/releases/download/mini-apps-v0.1.0-beta.11/install.sh | sh
```

The script downloads only the matching CLI and starter archives. The CLI archive includes the SDK. The installer leaves your shell files alone and does not request root. Set `WAND_INSTALL_DIR` to an absolute path to change the destination. Make sure that directory is on `PATH`. If you have another program named `wand`, use a separate directory. Check `command -v wand` and `wand --version`.

The installer keeps a version directory beside its `wand` symlink. It switches the link after verifying the new files. Reinstalling the same build is safe. To roll back, use the installer and files from a previous compatible release. To remove Wand, verify where the link points with `readlink` and remove just that link and the matching Wand version directories.

## Start a project

With the native CLI, `wand init` extracts a starter offline. It reads the archive beside the real executable. From beta.8, pass `--starter FILE` explicitly for an archive elsewhere, including one in your working directory.

```sh
wand init my-app
cd my-app
pnpm install --frozen-lockfile --ignore-scripts
pnpm verify
```

Expect seven tools and two entries. [Connect a host](../examples/lunch/README.md#connect-an-assistant) to use the views. To integrate a service you already run, [add a read-only feature](existing-projects.md) in the existing package instead.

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
