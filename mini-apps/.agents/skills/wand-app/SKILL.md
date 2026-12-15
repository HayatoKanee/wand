---
name: wand-app
description: Build, integrate, or verify a TypeScript Wand MCP App. Use wand add and registerWandApp in existing packages, or extend a standalone app. Choose when to show a view and test the handoff between a person and an assistant.
---

# Build a Wand task

Read the project's `AGENTS.md` and find where it connects its services and authenticates requests. Use `pnpm exec wand` for a project-local CLI or the matching native `wand` on PATH.

## Integrate with an existing package

Choose one command in the package that owns the service. Use the product's feature name. Add `--dry-run` first. Review the file and dependency plan before applying it. Keep the SDK archive beside the CLI. Use `--no-install` if the project manages dependencies separately.

| Need                    | Command                                      | Product methods                              |
| ----------------------- | -------------------------------------------- | -------------------------------------------- |
| Answer a question       | `wand add orders`                            | `readOrders` returns `{ summary, details? }` |
| Choose one option       | `wand add meals --view choice`               | `read` and `select`                          |
| Inspect a model         | `wand add design --view model`               | `read` and `load`                            |
| Save a choice of part   | `wand add design --view model --mode select` | Add `select`                                 |
| Edit the selected part  | `wand add design --view model --mode edit`   | Add `select` and `save`                      |
| Edit a standalone draft | `wand add draft --view form`                 | `read` and `save`                            |

1. Implement the generated contract. Verify ownership for the current actor and match the generated permission to the product's permission. Preserve the task ID. On each write validate the expected revision and part, persist the new state and record the outcome for retries.
2. If a Wand app already exists, add the generated feature, such as `ordersFeature(readOrders)`, to its features. Keep application guidance in the app definition.
3. Otherwise use the matching factory, such as `createOrdersApp(readOrders)`. For an existing MCP server, include `app.instructions` alongside the server's instructions, import `registerWandApp` from `@wand/sdk/mcp` and call `registerWandApp(server, app, resolveActor)` before connecting. For an existing Node route, use `createMcpHandlerForApp(app, { authenticate })`. Reuse the product's authentication on every request.
4. Run the generated test printed by the CLI and the product tests. Load real test geometry in a host for model features. Check a saved choice with a second client. While the person has a draft, deliver a newer revision. Require explicit recovery before any further save. Verify the old tools still work, another account keeps its own data and revoked access prevents a refresh. Use the existing build and deployment process.

## Extend a standalone app

For a new product use `wand init my-app --template minimal`. Replace the status read in `src/server/app.ts` and update the test permissions. Its `pnpm verify` checks the compiled catalog and resources without invoking product actions. Add tests for the service and the handoff. Use `wand init lunch` for a worked example with a cart and pickup reservations.

Locate the app by its `src/server/app.ts`. In the framework checkout, use `examples/lunch` as the app directory. Run `pnpm install --frozen-lockfile --ignore-scripts` at the workspace root or in the extracted starter. In the workspace, `pnpm verify` builds the CLI and SDK. Run subsequent CLI commands in the app directory with `../../target/debug` on PATH.

## Decide what each participant can do

Write down the user's outcome, the resource they mean, the smallest useful text answer and the decision a view helps them make. Follow the product owner's rules. If the assistant may choose, give it distinct tool descriptions that explain when to answer directly and when to open the controls.

- For text, follow `read_cart`. For controls, follow `open_cart`. Both share the same service and result schema.
- Set action `visibility` to `"app"` for a view control, `"model"` for an assistant tool, or leave it at `"both"`. Keep launches discoverable. A host uses this hint for routing. A tool call alone never proves a person clicked or approved anything.
- Resolve identity on the server. Check permission, ownership and revision in the product service. Keep consequential transactions blocked with `approval: "required"` until the service can verify the exact approval. Never accept a tool argument as proof.

## Implement in app code

For one saved choice, use `defineChoice` from `@wand/sdk/choice` or the generated feature. Write the question and choose buttons or a menu. Return `{ taskId, revision, options, selected }` from both methods. Use stable option values and public labels. Verify the offered value, actor and revision before saving. Return the original receipt on a matching retry. The assistant reads the answer with the shared task ID and revision.

Use a built-in view when it fits. In an existing package, `wand add design --view model` generates a read-only model and `wand add draft --view form` generates a draft. In an existing app use `defineModel` from `@wand/sdk/model` or `defineForm` from `@wand/sdk/form`. No widget directory is needed. Return `{ taskId, revision, summary }` plus the declared values from your service. Authorize the separate base64 GLB read for the exact revision. Only expose form submission to the assistant with `visibility: "both"` when the product allows it. Explain when to open once and wait for the person, then read the saved task before an edit.

1. Add a small service boundary with the operations the task needs. Persist by account and task. Save a receipt keyed by operation ID and input for each write. Reuse that ID after a lost response.
2. For choices with additional controls, see the lunch example's `src/pickup/task.ts` and `src/pickup/feature.ts`. For other actions use `defineAction` with strict input, structured output, and a concise text summary. Register the feature once in `src/server/app.ts`.
3. Add a view only where it helps. Load it with `runtime.readView("name")` from `widget/name/index.html`. Keep service code and credentials out of views. The Rust runner supplies SQLite and UUIDs. Keep Node imports out of the portable entry.
4. On a scoped task, set `handoff: { name, description }` to generate a model-only read that requires the task ID. For a decision the person owns, add `ask` with the action name of one `Select`. Write its title as a question and expose only option values, labels and details suitable for the model. Keep the view pure. It also runs on the server for these reads.
5. Use `defineApp({ instructions, ... })` to explain when to ask and wait (`needs_input`), stop (`unavailable`) or use a saved answer (`answered`). Read the exact task with `expectedRevision` when supplied. If stale or ambiguous, ask the person to check the choice. A selection alone never requests a further edit.

## Verify without live accounts

In the standalone app run `pnpm verify`, then `pnpm exec wand inspect`. Check each entry, JSON schema, permission, UI resource and tool visibility. Use `wand inspect --profile` for the open manifest. These checks need no production credentials.

Add tests for the actual change. Start two tasks, choose different resources, let the assistant continue one, then reopen both. Assert the chosen change and the untouched resource. Cover another account, a read-only actor, a stale revision and a retry after a committed write. In the framework checkout run `pnpm test:e2e` from the workspace root.

Report commands run and the host actually used. Distinguish the test bridge from a live host. Never read or print the user's credential files, publish a release or change deployment settings as part of this skill.
