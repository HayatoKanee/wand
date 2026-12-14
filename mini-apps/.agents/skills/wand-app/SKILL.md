---
name: wand-app
description: Build, change, or verify a TypeScript Wand MCP App. Use for adding tools, choosing when to show a view, handing a task between a person and an assistant, and checking the compiled app with the Wand CLI. Applies to an extracted starter or a Wand source checkout.
---

# Build a Wand task

Locate the app by its `src/server/app.ts`. Read its `AGENTS.md`. In the framework checkout, use `examples/lunch` as the app directory. Run `pnpm install --frozen-lockfile --ignore-scripts` at the workspace root or in the extracted starter. Use the matching `wand` executable. In the workspace, `pnpm verify` builds it and the SDK. Run subsequent CLI commands in the app directory with `../../target/debug` on PATH.

## Decide what each participant can do

Write down the user's outcome, the resource they mean, the smallest useful text answer and the decision a view helps them make. Follow the product owner's rules. If the assistant may choose, give it distinct tool descriptions that explain when to answer directly and when to open the controls.

- For text, follow `read_cart`. For controls, follow `open_cart`. Both share the same service and result schema.
- Set action `visibility` to `"app"` for a view control, `"model"` for an assistant tool, or leave it at `"both"`. Keep launches discoverable. A host uses this hint for routing. A tool call alone never proves a person clicked or approved anything.
- Resolve identity on the server. Check permission, ownership and revision in the product service. Keep consequential transactions blocked with `approval: "required"` until the service can verify the exact approval. Never accept a tool argument as proof.

## Implement in app code

1. Add a small service boundary with the operations the task needs. Persist by account and task. Save a receipt keyed by operation ID and input for each write. Reuse that ID after a lost response.
2. For a choice, follow `src/pickup/task.ts` and `src/pickup/feature.ts`. Otherwise use `defineAction` with strict input, structured output, and a concise text summary. Register the feature once in `src/server/app.ts`.
3. Add a view only where it helps. Load it with `runtime.readView("name")` from `widget/name/index.html`. Keep service code and credentials out of views. The Rust runner supplies SQLite and UUIDs. Keep Node imports out of the portable entry.
4. On a scoped task, set `handoff: { name, description }` to generate a model-only read that requires the task ID. The view shares this reference with hosts that support model context updates. Use `defineApp({ instructions, ... })` for short guidance on when to read, display or ask.
5. Resume with the same task ID. If the selection is unclear, ask the person. Never infer an ID from a name or a previous conversation.

## Verify without live accounts

Run `pnpm verify`, then `wand inspect`. Check each entry, JSON schema, permission, UI resource and tool visibility. Use `wand inspect --profile` for the open manifest. These checks need no production credentials.

Add tests for the actual change. Start two tasks, choose different resources, let the assistant continue one, then reopen both. Assert the chosen change and the untouched resource. Cover another account, a read-only actor, a stale revision and a retry after a committed write. In the framework checkout run `pnpm test:e2e` from the workspace root.

Report commands run and the host actually used. Distinguish the test bridge from a live host. Never read or print the user's credential files, publish a release or change deployment settings as part of this skill.
