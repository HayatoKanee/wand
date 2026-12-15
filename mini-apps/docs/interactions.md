# Put a choice, a model or a form in chat

A person can rotate a lamp, point to its base and say “Make this half as thick.” The assistant needs the selected part and its current thickness. The person needs a way to see and choose that part. Both use the same saved design.

If the decision fits a short list, start with [one saved choice](#save-one-choice). Use a model when the person needs to point at geometry, or a form when they need to correct several values.

## Start in an existing TypeScript package

Choose one of these commands. Each generates a feature, an app factory and a test. No widget directory is required.

| The person wants to     | Run                                          | Product code                        |
| ----------------------- | -------------------------------------------- | ----------------------------------- |
| Check a status          | `wand add orders`                            | An authorized summary reader        |
| Choose one item         | `wand add meals --view choice`               | `read` and `select`                 |
| Rotate a model          | `wand add design --view model`               | `read` and `load`                   |
| Save a part choice      | `wand add design --view model --mode select` | `read`, `load` and `select`         |
| Edit a selected part    | `wand add design --view model --mode edit`   | `read`, `load`, `select` and `save` |
| Edit a standalone draft | `wand add draft --view form`                 | `read` and `save`                   |

### How much code do I write?

With an existing TypeScript MCP server, actor resolver and matching service methods, each mode needs two imports and one registration call. No widget or frontend build is required in the product. The CLI writes the binding and test for you.

| Model mode | Generated TypeScript, including imports and comments    | What changes in the product                                                          |
| ---------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| View       | [25 lines](../crates/wand/templates/model.ts.in)        | Authorize an exact-revision GLB load separately from the summary.                    |
| Select     | [29 lines](../crates/wand/templates/model-select.ts.in) | Persist the chosen part and return `selectedPart` or `null`. No geometry edit.       |
| Edit       | [42 lines](../crates/wand/templates/model-edit.ts.in)   | Replace the sample field. Return editable `values` or `null` and validate each save. |

These counts exclude the generated tests, your service implementation and server setup. Use `--dry-run` to inspect the plan and `--skill` to include author instructions. To compare modes side by side, choose different feature names. To extend code you have already edited, keep the existing feature and follow the [selection and form example](#let-the-person-point-then-let-either-participant-edit).

For example, run `node --test test/wand/design.test.mjs`. This checks the generated contract with a synthetic service. Supply your own service in the application. In a package with `src/` and NodeNext output, register it before your [TypeScript MCP server](existing-projects.md#already-have-an-mcp-server) connects.

```ts
import { registerWandApp } from "@wand/sdk/mcp";
import { createDesignApp } from "./wand/design.js";

const app = createDesignApp(designService);
registerWandApp(server, app, resolveActor);
```

Keep your existing initialization instructions and include `app.instructions` when constructing the server. A Node HTTP route can use [`createMcpHandlerForApp`](existing-projects.md#have-an-http-service). A native engine with its own stdio server can sit behind a TypeScript adapter that calls its existing API. `registerWandApp` accepts the TypeScript SDK's `McpServer`. It cannot patch an independent Rust process. Wand's portable Rust runner can serve the built-ins from saved data, but its embedded JavaScript cannot launch a process or fetch an external model.

## Save one choice

Run `wand add meals --view choice` and edit the question in [the generated feature](../crates/wand/templates/choice.ts.in). Use the default buttons for a short comparison or set `presentation: "menu"`. Add `mealsFeature(mealsService)` to an existing app, or register `createMealsApp(mealsService)` with your server. Check the binding with `node --test test/wand/meals.test.mjs`.

Implement the two methods of [`ChoiceService`](../packages/wand/src/choice.ts). Both return the same state shape. The product service supplies the IDs and available options for the signed-in account.

```ts
const state = {
  taskId, // UUID v4 from the service
  revision: 0,
  options: [
    { value: "rice", label: "Rice", detail: "With vegetables" },
    { value: "noodles", label: "Noodles" },
  ],
  selected: null,
};
```

- `read(actor, { taskId })` starts a task if the ID is absent. Otherwise return that account's saved task. Use unique values, public labels and optional details. The view and assistant see these fields. Return an empty list and `selected: null` if nothing is available.
- `select(actor, { taskId, revision, operationId, value })` checks ownership and permission. For a matching retry return the original receipt. Reject a reused ID with different input. For a new operation check the revision and offered value, then save the selection, advance the revision and record the receipt atomically.

The person uses `select_meals` in the view. The assistant calls `open_meals` once, waits if the result says `needs_input`, then checks `read_meals({ taskId, expectedRevision })` when the person hands it back. If the answer changed, ask them to check it again. A saved choice records a preference. It cannot authorize a purchase. [Handoff results and text fallback](tasks.md#ask-for-one-choice)

## Add a view to an existing Wand app

Add the returned feature to `defineApp({ ...identity, features: [design] })`. These examples assume the service exports functions that can be called without a `this` binding.

```ts
import { defineModel } from "@wand/sdk/model";

const design = defineModel({
  name: "design",
  title: "Table lamp",
  permission: "design:read",
  read: designs.inspect,
  load: designs.glb,
});
```

- `inspect(actor, { taskId? })` returns exactly `{ taskId, revision, summary }`. Resolve the current design when the ID is absent. Return a UUID v4 and a nonnegative integer revision. An explicit ID must resume that task.
- `glb(actor, { taskId, revision })` returns standard base64 of a binary glTF 2.0 file. Check ownership and revision again. The model travels through a separate view tool. The application can answer a question about the design without loading geometry.
- Use static, self-contained triangle meshes. The built-in accepts up to 4 MiB **after** base64 encoding, 512 nodes and 512 meshes. Use unique names on mesh nodes for selectable parts. External assets, textures, animations, skins, sparse or compressed data and required extensions need a custom viewer. Export only geometry the person may access.
- The host supplies a sandbox. The canvas needs WebGL 2. With WebGL unavailable, a valid model can still offer its named parts as buttons. A host without views can read the text summary.

## Let the person point, then let either participant edit

Replace the read-only declaration with the following feature. `select` enables picking. The optional `form` uses the same field definitions as a standalone form.

```ts
const design = defineModel({
  name: "design",
  title: "Table lamp",
  description: "Show the lamp when someone wants to inspect it or pick a part.",
  permission: "design:read",
  read: designs.read,
  load: designs.glb,
  select: { permission: "design:edit", run: designs.select },
  form: {
    fields: {
      thicknessMm: {
        type: "number",
        label: "Base thickness (mm)",
        min: 6,
        max: 18,
        integer: true,
      },
    },
    submit: {
      permission: "design:edit",
      description: "Resize the selected base and preserve the other parts.",
      visibility: "both",
      run: designs.resize,
    },
  },
});
```

All three state callbacks return the current snapshot. With selection, include `selectedPart: string | null`. With the form, include `values: { thicknessMm: number } | null`. Use `null` to hide the form for an uneditable part. `select` receives `{ taskId, revision, operationId, part }`. `resize` also receives `values`. A selection-only model omits `form` and `values`.

## Tell the assistant when to use the view

Use `description` for an individual tool and `defineApp({ instructions, ... })` for the order of operations. A short instruction for the lamp is enough to test the handoff.

> Open the design once when the person wants to inspect it. Explain how to rotate and select, then wait. For questions or before an edit, read this task again. If no editable part is selected, ask the person to select the base. Only resize on request. Report the saved thickness.

| Moment                               | Generated tool                      | Who can discover it in a supporting host                         |
| ------------------------------------ | ----------------------------------- | ---------------------------------------------------------------- |
| “Let me see the lamp.”               | `open_design({ taskId? })`          | Assistant and view                                               |
| Load the matching model              | `load_design({ taskId, revision })` | View                                                             |
| Rotate or type                       | No tool                             | Local to the view                                                |
| Pick the base                        | `select_design`                     | View                                                             |
| “Which part did I select?”           | `read_design({ taskId })`           | Assistant                                                        |
| “Halve its thickness.” or press Save | `save_design`                       | View by default. Set `visibility: "both"` for the assistant too. |

The [MCP Apps host](https://apps.extensions.modelcontextprotocol.io/api/documents/overview.html) decides which UI to render and which tools the assistant sees. The view can pass the read tool name, task ID and revision through `updateModelContext` for the next turn. If the host accepts text messages, an explicit **Explain my saved choices** click requests a read in chat. The button sends no form values. When context updates are missing or fail, open **Task reference** and use the ID in chat. If the host does not forward a later result to the view, choose **Refresh**.

### Recover the same task

- **Choose.** Return a summary about the selected object. If the person picks a shade and only the base is editable, return `selectedPart: "shade"`, `values: null` and a summary such as “Shade selected. Only the base can be resized.” Preserve the exact mesh name in tool arguments.
- **Draft.** Typing stays in the current view. Only the saved state reaches the assistant. A draft blocks picking a different part until the person saves or discards it.
- **Resolve.** If another client saves 9 while the draft says 12, the view shows both, blocks submission and lets the person explicitly discard the draft to load 9. A new selection cannot inherit the previous part's draft. Re-enter a change only after reviewing the saved state. Reopening starts with saved data.
- **Confirm.** Re-read the task after a missing reply. The mounted view reuses the operation ID for the same change at the same revision. The service must match the actor, task and input to its saved receipt before replaying a result. Compare the selected object and one unselected object after reopening.

The edit template defaults to `visibility: "app"`. To allow the assistant to submit, switch it to `"both"` and update the visibility assertion in the generated test. Validate the part, saved selection, ownership and permission in either case. The host uses visibility for discovery.

## Use a standalone form

For whole numbers, set `integer: true`. An inclusive range of `0.5` to `9.5` then allows integers from 1 through 9. The view and the tool schema use those same limits. Wand rejects a range with no possible integer when the app is defined. Leave `integer` unset to allow fractions.

```ts
import { defineForm } from "@wand/sdk/form";

const draft = defineForm({
  name: "draft",
  title: "Lamp settings",
  permission: "draft:read",
  fields: {
    name: { type: "text", label: "Name", maxLength: 80 },
    height: { type: "number", label: "Height (mm)", min: 10, max: 200 },
    finish: { type: "select", label: "Finish", options: ["matte", "satin"] },
    lit: { type: "checkbox", label: "Light on" },
  },
  read: drafts.read,
  submit: { permission: "draft:edit", run: drafts.save },
});
```

Return `{ taskId, revision, summary, values }`. Include every field. `save` receives `{ taskId, revision, operationId, values }`. One definition drives the controls, inferred TypeScript types, JSON Schema and runtime validation. Both the view and assistant can read the saved values. Keep secrets and fields that must remain private out of this contract.

## Check the handoff

1. Authenticate every request. Check the actor's access to the requested task and model. Restrict edits to the service's current selection, validate new values and reject stale revisions. Visibility guides discovery. It cannot establish consent.
2. Save the change and a receipt atomically. Bind an operation ID to the actor, task and exact input. Return the original result on an identical retry. Reject a reused ID with different input. Keep consequential actions blocked with `approval: "required"` until your service can verify approval.
3. Test a second account, a stale edit, a lost response and an untouched resource. Reopen the task and check the saved result through a separate client. For the lamp, measure the exported geometry and compare every other part.
4. In this checkout, [the test app](../tests/fixtures/interactions.ts) and [browser tests](../tests/interactions.spec.ts) exercise both built-ins through `pnpm test:e2e`. Test the actual AI host separately. A passing local bridge test covers the protocol and view behavior.
