# Contributing to Wand

Small fixes, documentation corrections and regression tests can go straight to a pull request. You can also [report a reproducible problem](https://github.com/HayatoKanee/wand/issues/new/choose). Use synthetic data and [report vulnerabilities privately](SECURITY.md). The [code of conduct](CODE_OF_CONDUCT.md) applies throughout the project.

## Choose a workspace

Fork the repository, clone your fork and create a branch from `main`. Each workspace has its own lockfile. Run checks in the directory that owns your change.

### MCP App framework

Use [Node 26](mini-apps/.node-version) or Node 24 with pnpm 12.8.1. You can run the SDK tests without Rust, a model or a product account. From the repository root, run

```sh
cd mini-apps
pnpm install --frozen-lockfile --ignore-scripts
pnpm --filter @wand/sdk test
```

For the runtime, install Rust 1.92 or newer. Run `pnpm verify` from `mini-apps/` to build the starter and check its seven MCP tools and two entries.

For a first change, compare [a valid pickup](mini-apps/packages/wand/fixtures/valid.json) with [a pickup that writes on resume](mini-apps/packages/wand/fixtures/invalid-write-resume.json). Only the action's effect differs. Both pass JSON Schema, but resuming a task must only read it.

| If you change | Check |
| --- | --- |
| A profile rule | Add a [fixture](mini-apps/packages/wand/fixtures), its [expected result](mini-apps/packages/wand/test/profile-cases.json) and the [rule](mini-apps/docs/mini-app-profile.md). Run `pnpm schema` if the schema changes. Run `cargo test --locked -p wand-check`. Both validators use the same case list. |
| An SDK or app behavior | Add a regression test. Run `pnpm lint`, `pnpm typecheck` and `pnpm test` in `mini-apps/`. |
| Rust runtime or CLI | Run `cargo fmt --all --check`, `cargo clippy --workspace --locked --all-targets -- -D warnings` and `cargo test --workspace --locked`. |
| A view, tool or package boundary | Install Chromium with `pnpm exec playwright install chromium`, then run `pnpm test:e2e`. |
| A guide | Follow the edited steps from the stated directory. Check the links and the result a reader should see. |

When the SDK archive changes, including its fixtures or README, run `pnpm beta:lock` in `mini-apps/` and review both starter lockfiles. See the [framework guide](mini-apps/AGENTS.md) for the test closest to your change and [verification instructions](mini-apps/README.md#verify-changes) for the wider suite.

### React UI workspace

Use Node 20 and pnpm 10.28.2 at the repository root for [React UI packages](docs/react-ui.md) and their examples.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm typecheck
pnpm test
```

These commands run the root workspace through Turborepo. Tests run once. Keep the core package independent of React, retain strict TypeScript types and export public interfaces through the package entry point.

## Open a pull request

Target `main` and keep the change focused on one outcome. A prior issue or discussion is optional. Use a draft if you want feedback on an API or a migration. Follow [Conventional Commits](https://www.conventionalcommits.org/) for commit messages.

- Describe what a user or app developer can now do. For a public API change, include the smallest working call and how existing apps are affected.
- List the revision, commands, host or runtime you tested and anything you could not verify. For a handoff, show which record changed, which stayed untouched and what a retry returned.
- Keep credentials, customer data and private URLs out of reports. First-time fork contributions may wait for a maintainer to start CI.

All changes to `main` go through a pull request. While Wand has one maintainer, that maintainer can merge their own PR after reviewing the final diff and confirming CI passed on that revision. Publishing a beta still requires another maintainer to approve the final PR commit.

By contributing, you agree to license your work under the [MIT License](LICENSE).

## For reviewers

- **Small core.** Which applications need this rule? Keep product decisions in the app.
- **Stable contracts.** Which existing calls and saved tasks must keep working? Look for a regression test or a migration.
- **Excellent developer experience.** Can an app author use the smallest example from a clean install? Check what they need to write.

Review the final revision in each affected workspace. The checks for a PR into `main` are `build-and-test` for the root and `framework-checks` for MCP Apps. Follow the [release decision](mini-apps/docs/release.md#release-decision) for a GitHub prerelease.
