# Build a task without React

A customer taps **Rice lunch**, then asks an assistant to move that pickup to 1 pm. The server needs to know which reservation they selected and whether it has changed. The view needs a way to show the answer even if the assistant made the edit.

Use the task API for a selection with a shared, versioned result. One read opens a task or resumes a specific instance. Writes return the saved state. Reads can also describe the decision the person needs to make. For other workflows, including search with input arguments, use `defineApp` and `defineAction` directly.

## Describe the choice

Put the schemas and view in a module that can run in the browser. This example offers a single time picker. The [lunch task](../examples/lunch/src/pickup/task.ts) also shows a list of buttons with a detail beside each label.

```ts
import { defineTask, Select, taskFields, taskEditFields } from "@wand/sdk/task";
import { z } from "zod";

const time = z.enum(["12:00", "12:30", "13:00"]);
const reservationId = z.uuidv4();

export const pickup = defineTask({
  name: "pickup",
  title: "Lunch pickup",
  launch: "open_pickup",
  handoff: {
    name: "read_pickup",
    description: "Read this task by ID before changing its pickup time.",
  },
  state: z.strictObject({ ...taskFields, reservationId, time }),
  actions: {
    move_pickup: z.strictObject({
      ...taskEditFields,
      reservationId,
      time,
    }),
  },
  view: ({ state }) =>
    Select({
      title: "Pickup time",
      value: state.time,
      options: time.options,
      onSelect: "move_pickup",
      input: (time) => ({ reservationId: state.reservationId, time }),
    }),
});
```

A view returns a control or a list of controls. Options can be strings or objects with a unique nonempty `value`, a `label` and optional `detail`. Use `value: null` for an initial choice. Use `presentation: "buttons"` for directly visible options. Keep `input` pure. Wand evaluates it for every option when it builds the view.

## Ask for one choice

For a single list of options use [`wand add meals --view choice`](interactions.md#save-one-choice). It generates the binding for the protocol below. Use `defineTask` directly to combine a choice with other controls or use your own state schema.

Suppose a customer has two reservations. The assistant can read both times. Only the customer knows which one they mean. In the [pickup task](../examples/lunch/src/pickup/task.ts), `ask` names the action that saves this choice.

```ts
handoff: {
  name: "read_pickups",
  ask: "select_pickup",
  description: "Read the saved choice for this task. If it needs input, ask the question and wait.",
},
```

Use a scoped task. Return exactly one `Select` with `onSelect: "select_pickup"` from its view, even after a choice. Give it a question as its title and set `value` from saved state. Start with `null`. The same task can have other controls, such as a time picker. Wand marks the named selection action as `"app"`. A conflicting visibility setting fails when you bind the task.

Both the launch and handoff reads return an `interaction` field alongside the task state. The text result carries the same question or answer.

| `interaction.status` | What the assistant receives            | What to do next                                                                                    |
| -------------------- | -------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `needs_input`        | The `question` and available `options` | Ask “Which pickup would you like to change?” and wait for the person.                              |
| `answered`           | The `question` and saved `answer`      | Check the target against the request. If the person only shared a choice, acknowledge it and stop. |
| `unavailable`        | The `question` with no options         | Explain that there are no available choices. Do not ask someone to select from an empty list.      |

Wand runs the shared view on the server during these reads. Keep it deterministic and independent of the DOM. The projection includes only `value`, `label` and optional `detail` for each option. It omits control inputs. The rest of the read still includes the task state and your summary, so only put model-visible data there.

On hosts that accept user messages, the DOM view offers **Send choice to chat** after the choice is saved. The button asks the assistant to read that task at that revision. It sends no option text and requests no edit. Selecting an item never sends this chat message automatically. If the host cannot send it, use **Task reference** to identify the task and ask the assistant to read the current choice.

```ts
// Use the ID and revision of the answer the person shared.
read_pickups({ taskId, expectedRevision: 3 });
```

The service looks up the task under the current account. If the revision has changed, the read fails. Ask the person to refresh and check the choice before continuing. Omitting `expectedRevision` deliberately reads the latest state. Never silently retry a rejected handoff without its revision. A later edit still needs its own `revision`, `operationId`, explicit intent and server checks. A choice cannot approve a transaction.

### Adopt this on an existing task

When you add `ask`, reserve the field name `interaction`. Update strict read parsers as in the [pickup contract](../examples/lunch/src/pickup/contract.ts).

```ts
import { choiceInteraction } from "@wand/sdk/task";

const pickupRead = pickupState.extend({ interaction: choiceInteraction });
```

Keep the original state schema for write results and stored receipts. A custom renderer can read `createTaskSession(task).accept(result)?.interaction` from either kind of result. Rebuild the view and server together. This opt-in adds fields to the app's tool schemas within profile 0.1. Tasks without `ask` keep their original tool schemas.

## Connect the service and view

1. On the server, call [`bindTask`](../examples/lunch/src/pickup/feature.ts) from `@wand/sdk` with the task, an entry title, `readHtml`, a summary formatter, an `open` handler and a handler for every write. Give each handler its own permission and description. Add the returned feature to [`defineApp`](../examples/lunch/src/server/app.ts) using `features: [cart, pickups]`. The generated entry uses the task name as its view key. [Profile 0.1](mini-app-profile.md) stays the same.
2. In the [browser entry](../examples/lunch/widget/pickups/main.ts), import `mountTask` from `@wand/sdk/dom` and call `mountTask(root, pickup)`. It connects through the MCP Apps bridge and returns a cleanup function. The DOM view needs no React runtime.
3. Connect an MCP Apps host to the server. Call the launch tool, make a choice in the view and resume the task from a second client. The [consumer test](../tests/lunch.spec.ts) runs this sequence against the built package.

## Give control to the right participant

Use `visibility: "app"` on a handler for controls such as selecting a row in a picker. An assistant can use a model-only read. For actions either can take, use the default `"both"`. The [server bindings](../examples/lunch/src/pickup/feature.ts) illustrate these choices. Hosts use [MCP Apps metadata](https://apps.extensions.modelcontextprotocol.io/api/interfaces/app.McpUiToolMeta.html) for discovery. An authenticated HTTP caller can still request a tool directly. Enforce all permissions, ownership and the saved choice in the service.

A scoped task can declare `handoff`. The server generates a separate model-only read that requires a task ID, uses the launch handler and read permission, and becomes the entry's resume action. It has no UI resource, so an assistant can read the result without reopening the view. The view refreshes through its launch read. Without `handoff`, both use the launch action. Keep both launch and resume discoverable to the model.

## Scope a selection

`taskFields` adds a UUID v4 `taskId` and a nonnegative integer `revision`. `taskEditFields` adds the same fields plus a UUID v4 `operationId`. The app service issues a task ID when `open` receives `{}`. When it receives `{ taskId }`, look up that task under the authenticated account. Reject an unknown ID. For a single draft per account, omit `taskId` from both state and writes. The read then accepts only `{}`.

The DOM renderer offers a [model context update](https://github.com/modelcontextprotocol/ext-apps/blob/v2.0.4/specification/2026-01-26/apps.mdx#L1061-L1100) to hosts that advertise support. The host decides how to use that hint. With `handoff.ask`, the arguments carry the exact version to read. A host can pass them straight to the named tool.

```ts
import { taskContext } from "@wand/sdk/task";

const hint = taskContext.parse(update);
if (
  hint.name !== "read_pickups" ||
  hint.arguments.taskId !== activeTaskId ||
  hint.arguments.expectedRevision === undefined
) {
  throw new Error("Check which saved choice to resume.");
}
await client.callTool({ name: "read_pickups", arguments: hint.arguments });
```

Keep `activeTaskId` from the task the host opened. The `taskContext` schema also accepts the original `{ taskId }` arguments for tasks without `ask`. When `expectedRevision` is included it must match the hint's revision. For the launch tool use only `{ taskId }` to refresh the view. If several tasks could match what the person means, ask before writing.

## What happens on a retry

The [controller](../packages/wand/src/task-controller.ts) manages pending calls and incoming results. The [MCP Apps adapter](../packages/wand/src/mcp-view.ts) exchanges messages with the host. The [DOM renderer](../packages/wand/src/dom.ts) keeps the saved choice visible during a request. A custom renderer can use `session.canResume` to disable refresh until a scoped task has an ID.

The DOM renderer uses `createTaskSession` from `@wand/sdk/task`. For a known task, `createTaskSession(task, { taskId })` pins the ID before the first result. A new task pins the ID from its first valid result. The `accept` method rejects results for other tasks and ignores older revisions. Call `session.resume()` to get the view’s launch tool and arguments for the pinned task. Its `choose` method takes a current control and a value and prepares the tool name and arguments. It adds the displayed revision and reuses the operation ID for the same request during the same mounted revision. A reload ends this local retry history.

The product service authenticates the caller, checks ownership and validates every write. The [pickup store](../examples/lunch/src/pickup/store.ts) saves a receipt with the change. Replaying the original request returns that receipt even after another edit. Reopen the task for current state. On an uncertain outcome after a reload, read the saved state before issuing a new operation.

## Try two windows

Start two tasks on the same account. Select Rice lunch in the first and Noodle lunch in the second. The starter shares a revision across the account, so a change from the first window is stale. Refresh it. Rice lunch should still be selected. Change its time, then reopen the second task. Noodle lunch should remain selected at its original time.

The starter adds a row for each new task and retains its history. Set a retention policy for your product before using real customer data. [Service tests](../examples/lunch/test/pickups.test.ts) · [Browser test](../tests/lunch.spec.ts)
