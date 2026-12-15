# Mini app profile 0.1

The [JSON Schema](../packages/wand/profile.schema.json) defines the portable manifest. The app SDK derives the manifest from the same definition it uses to register actions and views. Implementations can validate the manifest with a JSON Schema 2020-12 validator.

An app has an identity and version, named actions and views, and named entry points. Action input and output schemas describe JSON objects. Each entry points to its launch action and view and lists the actions used by its task. Launch actions are unique across entries. A resume action belongs to the entry, is read only, and requires no transaction approval.

The server owns durable state. In profile 0.1, the output of the resume action is the shared projection that the view and agent may read. The backend authenticates the actor and enforces access to that state. A host can route each view's calls to the actions declared for its task. An action that declares required approval stays blocked until an adapter can verify approval for the exact operation.

The first adapter uses MCP Apps. It attaches a standard UI resource to each launch tool and returns a text result alongside validated structured data. Clients that only support tools can use that text result. A host that renders the view supplies sandboxing and a bridge for tool calls.

MCP server instructions, view resource URIs, tool visibility and model context notifications belong to the adapter. They do not change profile 0.1. A separate read tool for a handoff is an ordinary authorized action referenced by `state.resume`. The profile contains no private context or bearer credentials.

With [`handoff.ask`](tasks.md#ask-for-one-choice), the generated launch and resume output schemas describe the question and saved answer in `interaction`. Only the resume input schema accepts an optional `expectedRevision`. These are fields of the individual tools. They add no manifest fields, saved data or approval semantics. An implementation can read the tool schemas without evaluating a view.

Run the [conformance fixtures](../packages/wand/fixtures) in two steps. Check each JSON file against the schema, then check references and action rules. A structurally valid action can still be unsuitable for resuming a task.

To add a case, save a JSON manifest under `packages/wand/fixtures/` and register its filename and [expected result](../packages/wand/test/profile-cases.json). Run `pnpm --filter @wand/sdk test` and `cargo test --locked -p wand-check` from the same workspace. Both suites read this list.

| Fixture                                                                              | JSON Schema | Profile result                              |
| ------------------------------------------------------------------------------------ | ----------- | ------------------------------------------- |
| [valid.json](../packages/wand/fixtures/valid.json)                                   | Pass        | Accept the saved pickup.                    |
| [invalid-empty-entries.json](../packages/wand/fixtures/invalid-empty-entries.json)   | Fail        | Reject the empty entry list.                |
| [invalid-view-reference.json](../packages/wand/fixtures/invalid-view-reference.json) | Pass        | Reject the unknown view.                    |
| [invalid-write-resume.json](../packages/wand/fixtures/invalid-write-resume.json)     | Pass        | Reject the write used to resume the pickup. |

The SDK preserves a committed write's validated result if formatting its summary fails. A text-only client receives a confirmation and can reopen the task. The fallback keeps structured fields out of the transcript. Backends own operation identity and receipt storage. [Schema tests](../packages/wand/test/profile.test.mjs) · [Consumer tests](../tests/lunch.spec.ts)
