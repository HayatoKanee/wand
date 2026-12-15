# Framework design references

Wand gives product teams a way to ship a workflow inside an AI assistant. The team defines what people can see and do, which tools the assistant can call, and how to reopen the task. Wand connects those pieces to a host through MCP Apps. A coding agent can also author and verify the app in a fresh starter. The coding agent and the customer's assistant use different credentials and interfaces.

## What does the agent need from the person?

Start with the next action the agent could take. If a product read supplies the missing fact, use it. If someone needs to exercise judgment, show enough evidence to make that decision and give them a way to hand the result back.

| What is missing            | What the person sees                                           | What the product saves                                       |
| -------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------ |
| A target                   | “Which pickup should move?” with names and current times       | The reservation ID for this task                             |
| A direction                | “Which layout should I develop?” with two labeled alternatives | The chosen variant and its revision                          |
| A correction               | “What should change?” with the current draft                   | The edited fields and the revision they replace              |
| Approval for a transaction | The exact operation and its consequences                       | The service's verified approval and receipt, where supported |

The first two can use [one saved choice](tasks.md#ask-for-one-choice). Use a [draft form](interactions.md) for corrections. The current SDK blocks actions requiring transaction approval. Never interpret a selection as that approval.

For example, a Unity integration could render two layouts and ask which to refine. The person chooses B in chat. The project service saves the choice against the scene revision. When the person asks to widen a path in B, the agent reads that choice and the service checks the scene revision before editing. A new scene revision calls for a fresh comparison. Unity would own rendering and scene changes. Wand would carry the question and saved answer. This is a design example.

## Why start with a task

Start where a person wants to inspect or choose something directly. [Liad Yosef gives seat selection as an example](https://x.com/liadyosef/status/2046968519343169545). In [Alex Polonsky's restaurant experiment](https://www.linkedin.com/posts/alexpolonsky_i-can-now-compare-restaurant-availability-activity-7493313073987063810-rnxh), the assistant finds openings across restaurants and dates. The diner compares times and chooses one, then completes the booking on the restaurant platform.

The right amount of UI depends on the decision. A cart total can fit in one sentence. Choosing a seat calls for a map. Reviewing edits may warrant a full document beside the conversation, as in [Claude's interactive connectors](https://claude.com/resources/articles/interactive-connectors-full-tool). [Developers disagree on the value of adding a view](https://news.ycombinator.com/item?id=46023733). A useful test is whether it saves the person from describing something they can simply point to.

The hard part is what happens after the person says “this one.” A [developer reported stale selections](https://github.com/openai/openai-apps-sdk-examples/issues/221) on later turns. Another [reported separate connections for the view and the model](https://github.com/modelcontextprotocol/ext-apps/issues/481). These reports illustrate failure cases a product team can test. They don't establish how often a given host fails.

In the [pickup example](../examples/lunch/src/pickup/feature.ts), calling `open_pickups({})` starts a task with no selection. A second conversation gets a different task ID. Selecting a reservation saves it for that task. Both conversations see the same reservation times. The assistant reads the saved selection and revision with `read_pickups({ taskId })`. The host can reopen the view with `open_pickups({ taskId })`.

The [browser test](../tests/lunch.spec.ts) opens two tasks on the same account. The first picks rice, the second picks noodles. The [service](../examples/lunch/src/pickup/store.ts) rejects a stale edit. Refreshing the first task still shows rice selected. A subsequent edit changes only the rice pickup. Replaying the first receipt leaves later edits intact.

A host can pass the task reference to the assistant for the next turn. A person can also see the ID under **Task reference**. A host with several open views still has to decide [which task the person meant](https://github.com/modelcontextprotocol/ext-apps/issues/558). If that choice is unclear, ask before editing.

## Showing work from a headless tool

[`defineModel` and `defineForm`](interactions.md) package the common controls. The app supplies the geometry, field rules and authenticated callbacks. The host supplies the conversation. A view can request an explanation after an explicit click when the host supports chat messages.

A [3D engine such as Sculta](https://github.com/wrong-nebula/sculta) can render an image or export a GLB. A still image may be enough to answer “What did you make?” If the next step is “Make this part thinner,” give the person a way to point at the model.

1. Open a task with a small result the assistant can read. The view requests the geometry for that revision and lets the person rotate it locally.
2. Save a stable part ID and the revision on the service when the person clicks. Pass the task reference to the host. The assistant reads the current selection and dimensions before proposing a change.
3. Apply a typed edit to the selected part of the draft. The service checks the actor, part and revision, records the result under the operation ID, and returns the new dimensions. The view loads the new revision. A text client can read the same result.

Test the exported model. If a lamp base goes from 18 mm to 9 mm, check the new thickness, the face that should stay fixed and every untouched part. Reopen the design and replay the edit. The base should still be 9 mm thick.

## Integrating with an existing product

A product can own its MCP transport, identity provider and deployment. [`registerWandApp`](../packages/wand/src/mcp.ts) registers a complete app on that server before it connects. The product supplies a resolver for the current actor. The HTTP handler uses the same registrations after authenticating each request. This keeps schemas, view resources and permission checks consistent across the two Node paths.

[`wand add`](existing-projects.md) generates a feature and a test. For a first read, `defineSummary` derives the text tool and a refreshable view from a single service function. A team can later compose the same feature with a typed task or replace the view. The team decides which service and permission to use. Generation leaves routing, identity and data storage in the product.

## What to prove

[Developers describe slow testing through live hosts](https://www.reddit.com/r/mcp/comments/1s7ucnf/anyone_else_find_mcp_app_dev_really_slow/). The [MCP Apps SDK](https://apps.extensions.modelcontextprotocol.io/api/documents/testing-mcp-apps.html) offers a local host, and [mcp-use](https://github.com/mcp-use/mcp-use) ships a view pipeline and inspector. Our [comparison](../benchmarks/mcp-use/README.md) passed the same pickup scenario with both Wand and mcp-use.

Wand's bet is that a product team can repeat that integration with very little work specific to the host. The beta test is whether an outside team can deploy one workflow, then add a second authenticated workflow by changing only app code. Measure the time to a passing test, the host-specific code required, and whether the team can verify the saved result after reopening. Confirm the experience separately in each supported host.

## Native host interactions

The [task API](tasks.md) separates a selection from the control that displays it. The cart uses React and pickups use a DOM renderer. Both serve HTML over MCP Apps. The Next.js analogy describes the developer experience of defining, building, testing and deploying that app. Expo Exact gives coding agents tools to build and operate standalone cross-platform apps. [MCP Apps overview](https://apps.extensions.modelcontextprotocol.io/api/documents/overview.html) · [Expo Exact](https://github.com/expo/exact)

MCP Apps hosts render sandboxed HTML and advertise the interactions they support. The MYFATE reader can ask a host to open a source link when it advertises `openLinks`, and the view always exposes the citation URL. A native time picker is a proposed extension for a future host. A compatible mobile host could offer its own control, while other hosts use the HTML picker or the same typed action through text. Each path submits the reservation ID, time and revision to the same product service. A native host integration needs a versioned capability and a passing test on the target platform before it can appear in the support matrix. [MCP Apps host capabilities](https://apps.extensions.modelcontextprotocol.io/api/interfaces/app.McpUiHostCapabilities.html)

## Names in the beta

Use **Wand** for the project and **AI mini app** for the product a team builds. The published profile calls a place to start an **entry**, a backend operation an **action**, and an interactive surface a **view**. A **capability** describes the outcome in product language. For example, “reschedule a pickup” opens the `pickups` entry and invokes `reschedule_pickup` for a selected reservation. The MCP adapter maps an action to a tool and a view to a UI resource. [Profile 0.1](mini-app-profile.md) · [MCP Apps overview](https://apps.extensions.modelcontextprotocol.io/api/documents/overview.html)

`@wand/sdk` is the import name inside the GitHub beta tarball. The unscoped npm name `wand` belongs to an existing JavaScript utilities project. Publishing to an npm scope needs verified control of that scope. [Existing package](https://www.npmjs.com/package/wand)

## What we borrow

| Reference            | What the upstream project does                                                                                                                                                                                  | How Wand uses the idea                                                                                                                                                                                                          |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Next.js              | `create-next-app` installs an editable starter. The build derives route manifests from the compiled entry points. Its end-to-end tests run isolated consumer apps in development and production.                | A starter contains app code and an installable SDK. An explicit app definition produces the manifest and MCP registrations. CI installs the packed SDK and exercises the same user journey against `next dev` and `next start`. |
| MCP Apps and mcp-use | MCP Apps defines the host bridge, UI resources and tool metadata. mcp-use binds tools to views and offers its own development tools.                                                                            | The first adapter speaks MCP Apps. The pickup comparison exercises both frameworks with the same backend, pickup view and authorization cases.                                                                                  |
| Expo Exact           | A coding agent can build, observe, operate and verify a running app across renderers. Exact uses Rust for its cross-platform runtime and supports TypeScript app logic. Its maintainers describe it as pre-1.0. | The starter gives coding agents the same app code, manifest and checks available to human contributors. A runtime assistant receives only the caller's product permissions.                                                     |

The Next.js source references use the commit for v16.4.6. [Scaffolding](https://github.com/vercel/next.js/blob/54b876b6b161b0ecda19562eb264bec637e60d6d/packages/create-next-app/index.ts) · [Route manifest generation](https://github.com/vercel/next.js/blob/54b876b6b161b0ecda19562eb264bec637e60d6d/packages/next/src/build/webpack/plugins/pages-manifest-plugin.ts) · [Isolated development and production tests](https://github.com/vercel/next.js/blob/54b876b6b161b0ecda19562eb264bec637e60d6d/contributing/core/testing.md) · [Next.js data security](https://nextjs.org/docs/app/guides/data-security)

The MCP comparison adapts an existing product to both libraries. Expo's agent tooling also shows how structured output and exit codes help coding agents diagnose failures. [mcp-use](https://docs.mcp-use.com/typescript/getting-started/welcome) · [Comparison procedure](../benchmarks/mcp-use/README.md) · [Expo Exact](https://github.com/expo/exact) · [Expo agent CLI](https://expo.dev/blog/introducing-expo-agent-cli)

Exact's `CLAUDE.md` imports `AGENTS.md` and sends app authors to a short getting-started guide. Its framework instructions identify the source of generated files and choose tests by the code changed. Its test guide asks developers to drive the real app and wait for observable results. Wand adopts those practices at the repository, mini-app workspace and starter levels. Its release continues to require independent GitHub approval and CI. [Exact's Claude entry](https://github.com/expo/exact/blob/271d943fefe131ba996d6a82fb9f5fa7c2e1f2e7/CLAUDE.md) · [Maintainer instructions](https://github.com/expo/exact/blob/271d943fefe131ba996d6a82fb9f5fa7c2e1f2e7/AGENTS.md) · [Testing guide](https://github.com/expo/exact/blob/271d943fefe131ba996d6a82fb9f5fa7c2e1f2e7/docs/testing.md)

## How we change the framework

The test for an extension is whether a team can add its second authenticated workflow in app code alone. The test for a refactor is whether the same app still works with the new package.

Use [ports and adapters](https://alistair.cockburn.us/hexagonal-architecture). A port describes what the caller needs. An adapter connects it to a particular host or service. The [task controller](../packages/wand/src/task-controller.ts) talks to a small `TaskHost` interface. The [MCP Apps bridge](../packages/wand/src/mcp-view.ts) and an [in-memory test host](../packages/wand/test/task-controller.test.mjs) both implement it.

### Applying SOLID in a review

Use [SOLID](https://blog.cleancoder.com/uncle-bob/2020/10/18/Solid-Relevance.html) to ask concrete questions about a change. A function and a data type are often enough.

| Principle             | Review question                                                   | Example in Wand                                                                                                                                                  |
| --------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Single responsibility | Can a rule change without changing the UI?                        | [Draft reconciliation](../packages/wand/src/form-draft.ts) decides whether a draft is stale. [The form](../packages/wand/views/fields.ts) shows the differences. |
| Open for extension    | Can another workflow use the same runtime?                        | The [app factory](../examples/lunch/src/server/app.ts) composes cart and pickup features. Product rules stay in those features.                                  |
| Substitution          | Can a caller switch implementations and keep the same guarantees? | The [same consumer tests](../tests/lunch.spec.ts) check the Rust and Next.js catalogs, selected reservation, untouched reservation and retry behavior.           |
| Interface segregation | Which operations does this consumer actually use?                 | A [model viewer](../packages/wand/src/model.ts) needs read and load. Picking and saving add their own requirements.                                              |
| Dependency inversion  | Who defines the interface?                                        | The task controller defines what it needs from a host. The bridge translates protocol messages into those operations.                                            |

### What belongs in a change

1. **Start with a user-visible invariant.** If a person typed 12 mm for the base and a different part now has a saved value of 12 mm, the draft still belongs to the base. Cover that rule in a [direct test](../packages/wand/test/form-draft.test.mjs). Check that the [browser](../tests/interactions.spec.ts) blocks saving and lets the person recover their draft.
2. **Keep one owner for each decision.** Derive built-in tool names from the [same function](../packages/wand/src/named.ts) in the schema, server and view. Validate input independently at each trust boundary. A disabled button cannot authorize a write.
3. **Preserve the public contract.** Check the smallest typed consumer, the manifest, text fallback, tool visibility, saved state and retry behavior. If a change intentionally breaks a guarantee, document the affected versions and migration. Follow the [Next.js testing practice](https://github.com/vercel/next.js/blob/canary/contributing/core/testing.md) of exercising the same workflow in development and production.
4. **Measure the outcome.** For performance work, report time to first useful content and time to the verified result separately. Include failures, incorrect targets and model calls. Separate time the person spends deciding from system latency. For developer experience, show the app code needed to add the workflow and the time to a passing test.

Prefer a private helper for a repeated rule. Introduce an interface when a real caller needs to swap an implementation or isolate an effect. Keep an app-specific convention local until another application needs the same guarantee.

## Where Rust fits

We use Rust for the [CLI and MCP server](../crates/wand/README.md). The TypeScript factory declares actions, their services and the view assets. A build bundles this code for QuickJS. The serving process resolves the caller, exposes tools and resources, and owns a SQLite connection. Each invocation starts with fresh JS globals. The [independent profile checker](../crates/wand-check/README.md) reads data without executing the app.

This boundary gives a deployment a native executable and a single app file. It also limits the libraries available to app code. Services that need network calls, Node packages or an external identity provider can use the [Node adapter](../packages/wand/src/mcp.ts). Keep testing the same handoff in both runtimes. A native server still serves sandboxed HTML. Native controls depend on support in the host.

## What each agent receives

A coding agent works in the checkout. It uses the [author skill](../.agents/skills/wand-app/SKILL.md), CLI, manifest and tests. The assistant interacting with a person gets MCP initialization instructions, tool schemas and results. The host can render a view immediately after the launch tool returns. A view can make additional calls without the model generating another message.

In the [model test](agent-test.md) the host attaches the latest view update to the person's next turn. The update carries a read tool name, a task ID and a revision. It may be stale, and the actual selection may have changed. The service must reject a move before a selection exists, a move of a different reservation, or a stale write. The assistant's instructions make those cases easier to explain.
