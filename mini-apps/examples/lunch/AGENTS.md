# Build this MCP App

Start with [the starter guide](README.md). The release includes the `wand-app` skill at `.agents/skills/wand-app/SKILL.md`. In a source checkout, use the skill and commands at the framework workspace root two levels up.

Use the project CLI through `pnpm exec wand` or a matching `wand` on PATH, Node 26 or 24 and the pnpm version in `package.json`. In a standalone app run `pnpm install --frozen-lockfile --ignore-scripts`, `pnpm verify` and `pnpm exec wand inspect` before creating credentials. For local interactive work use `pnpm setup` and `pnpm dev`. In a framework checkout run `pnpm verify`, `pnpm setup` and `pnpm dev` at the workspace root. Never print the token in `.wand/identities.json`, send it to a model or commit it.

## Add a workflow

- Describe what the assistant may do, what the person chooses and how to recover the result. Write tool descriptions and app instructions that distinguish a text answer from a request to open a view.
- Add a service, typed actions and a feature under `src/`. Register it once in `src/server/app.ts`. The Rust server supplies `Runtime` for the bundled app. Use SQLite and generate IDs inside actions. Keep Node dependencies in the test adapter.
- A scoped task starts with no selection. Save the choice by account and task. Keep its ID across refresh, edits and resume. A new context update can invalidate a previous read. Re-read by task ID and ask if the choice is unclear.
- For a decision the person owns, point `handoff.ask` at one `Select` action. Its title is the question. Wait on `needs_input` and stop on `unavailable`. When given a revision, read with `expectedRevision`. An `answered` selection alone never requests a change. Follow `src/pickup/task.ts` and `src/pickup/contract.ts` for read and write schemas.
- Keep identity, authorization and ownership checks on the server. Tool visibility is a host hint. A model argument cannot prove a person approved a transaction. Preserve every write's revision and operation ID on retry.
- Keep server imports and secrets out of `widget/`. Follow `src/pickup/task.ts` for DOM controls or `widget/main.tsx` for React.

## Verify

Run `pnpm verify` and inspect the generated profile, tools and resources. Connect the host to `/api/mcp`. Select different reservations in two tasks, ask the assistant to change one and reopen both. Check the saved times and selections, including the untouched reservation. Test a stale revision, lost response, unselected task, read-only account and another owner.

Report which host and model actually ran. Use synthetic inputs and include the app version, command, expected result and observed result. Ask a person to review changes to access, data sharing and release settings. [Report a problem](https://github.com/HayatoKanee/wand/issues/new)
