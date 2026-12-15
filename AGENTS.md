# Working in Wand

Choose the workspace that owns the change. Each has its own lockfile and toolchain.

| Task | Working directory | Guide |
| --- | --- | --- |
| Integrate a TypeScript service or MCP server | The existing product package | [Add Wand to a project](mini-apps/docs/existing-projects.md) |
| Build or extend a product for an AI host | The extracted mini-app starter, or `mini-apps/` for a source checkout | [App author guide](mini-apps/examples/lunch/AGENTS.md) |
| Develop the mini-app SDK, profile, runtime, MCP adapter or renderer | `mini-apps/` with Rust 1.92+, Node 26 and pnpm 12.8.1 | [Framework contributor instructions](mini-apps/AGENTS.md) |
| Develop the React UI packages under `packages/` or their examples under `examples/` | Repository root with Node 20 and pnpm 10.28.2 | [Contribution guide](CONTRIBUTING.md) and [React UI guide](docs/react-ui.md) |

For the root React packages, install with `pnpm install --frozen-lockfile`, then run `pnpm build`, `pnpm typecheck` and `pnpm test` from this directory. For mini-app changes, follow the commands in the framework guide. When a change crosses both workspaces, verify each consumer.

Use a focused PR. State the behavior you exercised, the checks you ran and which host or deployment you used. Keep credentials and customer data out of fixtures, logs and public reports. [Private vulnerability reporting](SECURITY.md)
