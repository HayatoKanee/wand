# Wand

Wand is a framework for building **human interfaces for software operated by AI agents**. It ships these interactions as MCP Apps. Start with a task the product already supports and ask what the agent still needs from the person. The person can point to a target, choose a direction or correct a draft. The product saves the answer so either participant can continue. App developers write TypeScript. Rust runs the compiled app and serves MCP tools and HTML views.

Use **Wand** as the working name. **Wand.js** is an option for the public framework name.

Design around the point where a person takes over from the assistant or hands the task back. Identify what the person needs to see or choose, which actions the assistant can take, and how either can recover the result. For example, after a person picks one of two reservations, the assistant can read that selection from the product service and change the right reservation. Test what changed and what stayed untouched. [Why start with a task](docs/framework-design.md#why-start-with-a-task)

The first release uses the host's sandboxed HTML view and text tools. A future mobile or desktop host can offer a native control for an existing action. The backend owns the same validation, permission checks and saved result for every presentation. [Native host direction](docs/framework-design.md#native-host-interactions)

## Start here

**Building a product with Wand?** In an existing package, use [`wand add`](docs/existing-projects.md) and connect a product read to your authenticated server. For a new product, run `wand init my-app --template minimal` and follow the [minimal guide](scripts/starter/minimal/README.md). Use the [lunch starter](examples/lunch/README.md) for a working pickup example. Each installation includes its own app-author instructions and the [wand-app skill](.agents/skills/wand-app/SKILL.md).

**Working on the framework?** Run commands from the directory containing this file. In the public repository this is `mini-apps/`. Use Rust 1.92 or newer, the Node 26 LTS version in [.node-version](.node-version) and the native pnpm version in [package.json](package.json). Keep Node 24 compatibility for existing users. Start with `pnpm install --frozen-lockfile --ignore-scripts` and `pnpm --filter @wand/sdk build`.

| When changing | Start with | First check |
| --- | --- | --- |
| Built-in forms and 3D models | [Interaction guide](docs/interactions.md), [shared schemas](packages/wand/src/interaction-schema.ts), [server bindings](packages/wand/src/interaction.ts) and [views](packages/wand/views) | Run SDK tests and `pnpm test:e2e`. Keep the view usable under a scripts-only sandbox. Test a read, a human edit and a separate assistant resuming the result. |
| Adding Wand to another project | [CLI](crates/wand/src/add.rs), [summary](packages/wand/src/summary.ts), [registration](packages/wand/src/mcp.ts) and [consumer tests](scripts/verify-add.mjs) | Run `cargo test --locked -p wand --test add`, SDK tests and `pnpm test:e2e`. Preserve the caller's routes, tools, instructions and per-request identity. |
| Manifest fields, entry references or tool schemas | [Profile rules](docs/mini-app-profile.md), [schema source](packages/wand/src/profile.ts) and [app definition](packages/wand/src/app.ts) | Update the fixtures and [expected results](packages/wand/test/profile-cases.json). Run `pnpm schema` for a schema change, then `pnpm --filter @wand/sdk test`. |
| Rust runtime, CLI and compiled app | [Runtime guide](crates/wand/README.md), [engine](crates/wand/src/engine.rs), [TypeScript bridge](packages/wand/src/native.ts) and [bundler](packages/wand/bin/build-app.mjs) | Run `cargo test --workspace --locked` and `pnpm verify`. Inspect the compiled artifact with `target/debug/wand inspect examples/lunch/.wand/app.wand`. |
| MCP dispatch or the boundary between a host and a view | [Rust server](crates/wand/src/mcp.rs), [Node adapter](packages/wand/src/mcp.ts), [view adapter](packages/wand/src/mcp-view.ts) and [Playwright transport](tests/host.ts) | Run the SDK tests, then `pnpm test:e2e` for the widget and text-only paths. |
| One saved choice | [Choice contract](packages/wand/src/choice.ts), [shared task](packages/wand/src/choice-task.ts) and [generated binding](crates/wand/templates/choice.ts.in) | Run the SDK and CLI add tests, then the packed interaction tests. Reuse the task handoff and DOM renderer. |
| Versioned selection tasks | [Task guide](docs/tasks.md), [shared description](packages/wand/src/task-definition.ts), [server bindings](packages/wand/src/bind-task.ts), [task controller](packages/wand/src/task-controller.ts) and [DOM renderer](packages/wand/src/dom.ts) | Run the SDK tests and the two-window pickup scenario in `pnpm test:e2e`. Keep the shared module free of browser and server imports. |
| Independent profile validation | [Rust CLI](crates/wand-check/README.md) and [fixtures](packages/wand/fixtures) | Run `cargo test --locked -p wand-check` alongside SDK profile tests. |
| A product workflow | [Pickup service and actions](examples/lunch/src/pickup), [MYFATE and JJSKIN services](tests/fixtures/products/src/server) | Run `pnpm --filter @wand/lunch test` or `pnpm --filter @wand/products test` for the app you changed. |
| Installer or CLI delivery | [Native installer](scripts/install.sh.in), [npm launcher](scripts/npm-cli.mjs) and [installer checks](scripts/verify-install.mjs) | Pack with `WAND_CLI_DIR`, then run `pnpm test:install` on Node 26 and 24. See [release instructions](docs/release.md). Use the local registry for tests. |
| What an external team installs | [Release packer](scripts/pack-beta.mjs) and [clean-consumer tests](scripts/verify-package.mjs) | After SDK archive or starter dependency changes, run `pnpm beta:lock` and review both starter lockfiles. `pnpm beta:pack` creates the archives. Run `pnpm test:e2e` to install and exercise a fresh copy. |

## Product model

The experience is `human ↔ AI host ↔ app server`. An app can have several named entry points and views. A person can ask the assistant to discover and open a task, make a choice directly in its view, then ask the assistant to continue.

- **Wand** owns the open app contract, action dispatch, and conventions for building and testing a mini app.
- **The AI host** runs the conversation and the assistant, renders the developer's view in a sandbox, and mediates its tool calls.
- **The product server** resolves identity, enforces permissions and business rules, and owns durable task state. The view and assistant each receive the data they need.

### Capabilities and workflows

A capability names an outcome the product offers. Describe when to use it and the inputs and results an agent can rely on. Bind each typed action to the existing service that performs it. A workflow can combine capabilities from several connected apps. Each backend authorizes the calls it receives and issues a retrievable receipt for consequential writes.

Let the task determine when to show a view. A cart total can be a text answer. A traveler comparing Hong Kong to London flights may want a view of the fares and journey times. Selecting an itinerary records a preference. If the traveler decides to buy, the booking service must verify approval for that itinerary, fare and currency before booking. The service records the booking reference and amount paid in a receipt the traveler can retrieve later. A person can operate the view through the host without a model call for each interaction.

### Choosing the next interaction

Start with the missing decision. If the product already has the answer, read it. If the agent needs a person to choose, show the smallest useful set of alternatives and explain what the choice changes. Reuse an existing control before adding another. [Interaction design](docs/framework-design.md#what-does-the-agent-need-from-the-person)

For one saved choice, set [`handoff.ask`](docs/tasks.md#ask-for-one-choice) to the selection action of a scoped task. Use the control title as the question. Wait for an answer on `needs_input`, stop on `unavailable` and re-read the saved task on handoff. An `answered` choice identifies a preference. Any subsequent write still needs an explicit request and the product's authorization.

Give the host short app instructions and separate tools when a text answer and a view serve different needs. A developer can reserve a control for the view with `visibility: "app"`, offer a read only to the assistant with `"model"` or leave the default `"both"`. The assistant chooses among the tools the host offers. Visibility is a discovery hint. Keep permission checks and the preconditions for writes on the server.

For a scoped task, use `handoff` to generate a read that requires the conversation's task ID. Let the person operate the view without another model call per click. The host can carry a reference through `updateModelContext` to the next user turn. Re-read the selection, even if an earlier tool result showed no choice. If the task or selection is unclear, ask. A missing selection must also prevent the write on the server.

### Discovery and invocation

Search engine optimization (SEO) helps people find a product's website. Generative engine optimization (GEO) concerns how its content appears in AI-generated answers. Wand describes what a connected host can do with the product. The first adapter exposes typed actions as MCP tools and uses MCP Apps to associate launch tools with interactive views. [GEO paper](https://arxiv.org/abs/2311.09735) · [MCP Apps overview](https://apps.extensions.modelcontextprotocol.io/api/documents/overview.html)

Public capability discovery is a longer-term goal. A compatible host could find a provider by a capability it advertises and verify who controls the endpoint before connecting. Explore existing server directories for that step. The product backend still authenticates the caller, authorizes each action and keeps private task state and receipts behind that boundary. [MCP Registry](https://blog.modelcontextprotocol.io/posts/2025-09-08-mcp-registry-preview/)

### Target architecture

```mermaid
flowchart TB
    accTitle: Wand's target architecture
    accDescr: One app definition supplies the manifest and action handlers. A connected host discovers the app's tools. A person and the assistant use the same product services, which save the task and record its outcome.
    app["Wand app definition<br/>Capabilities, typed actions, and views"]
    manifest["Open, versioned manifest"]
    person["Person"]
    subgraph host["AI host"]
        agent["Assistant"]
        view["Sandboxed app view"]
    end
    subgraph server["Product backend"]
        dispatch["Rust runtime and MCP server<br/>TypeScript action handlers"]
        services["Product services<br/>Rules and permissions"]
        saved[("Saved task and outcome")]
        dispatch <--> services
        services <--> saved
    end
    app -->|generates| manifest
    app -->|binds handlers| dispatch
    person <-->|conversation| agent
    person <-->|controls| view
    agent <-->|discover and invoke tools| dispatch
    view <-->|host bridge| dispatch
    web["Existing web or native app"] <--> services
```

## Framework principles

1. **Declare each capability once.** Derive the manifest and tool registration from the app definition. Register independent features through `defineApp({ ...identity, features })`. A developer must be able to add and test a second authenticated workflow by editing only app code.
2. **Use the same domain services from both interfaces.** Route a tap and the equivalent assistant action through the same server-side ownership, permission, and business-rule checks. Keep domain logic callable as ordinary application code. Exercise both paths for an authorized user and a user with insufficient permissions.
3. **Make every write's outcome recoverable.** Return a validated structured result and a useful text fallback. If only the summary fails after a write commits, preserve the successful result. If delivery is interrupted, let the caller recover the outcome from the server and retry the same operation safely. Test both cases and verify that the effect occurs once.
4. **Make the profile independently implementable.** Express structural rules in the published schema, including the requirement for at least one entry point. Document cross-reference rules and publish valid and invalid fixtures other implementations can run with their own tools. Infer action and view names from the TypeScript app definition so authors catch misspellings at compile time. Validate external manifests at runtime.

## Open mini app profile

Publish a versioned contract that hosts and tools can implement independently of the Wand SDK. Ship behavioral conformance tests for opening a task, resuming it, and returning a text result when a host cannot render its view. The manifest describes four parts of the app contract.

- App identity and version, and named entry points that describe when and how to start a task.
- Developer-authored views and typed server actions, including which actions belong to each task and when user approval is required.
- The source of saved state, what the view and agent may see, and how a task resumes and reports its outcome.
- Required host capabilities and fallback behavior when a host cannot render a view or support an interaction.

Profile 0.1 expresses capabilities through entries and their actions. Each entry names a view and provides a text fallback. An entry with no view would require a versioned profile change. The current SDK blocks actions that require transaction approval. [Profile 0.1](docs/mini-app-profile.md)

Build toward an open-source release with a backend-agnostic profile. Keep its contract independent of transport, rendering library, and backend language. The default path uses MCP Apps and the Rust server. The starter uses DOM and React views. Keep the Next.js adapter working for services that depend on Node APIs. A native Windows application written in C++ could expose the same contract through a future adapter.

## Developer workflow

Make it straightforward to define, run, inspect, and publish an app. Give developers one place to connect existing components, service functions, and schemas to the task's state and permissions. Let them inspect the generated manifest and tool schemas.

Keep the SDK focused on the profile, task contracts, action dispatch and host adapters. The Rust runner owns MCP transport, the embedded JS engine and access to configured storage. The portable factory must be deterministic across invocations. Use only the [runtime capabilities](packages/wand/src/runtime.ts) and bundled modules in its import graph. Keep host simulation in tests. Product integrations in `tests/fixtures/` are private consumers. The standalone starter serves its manifest and MCP endpoint. Hosts render views obtained through MCP.

Run `pnpm verify` for the starter’s in-memory MCP check before creating a local account. For interactive changes, run `pnpm test:e2e`. The [browser tests](tests/lunch.spec.ts) use the official MCP Apps bridge to render the packed view in an isolated frame. Drive a choice in the view, continue with a separate MCP client and reopen the task. Verify the saved result and an unaffected resource. For scoped tasks, keep two tasks open on one account. Wait for a visible change or protocol response. Use fresh credentials and a fresh database per run.

Support coding agents as app authors. The standalone starter carries its own `AGENTS.md` and skill. The assistant using the deployed app discovers its instructions and tools through MCP. A coding skill is unnecessary for that interaction. An author can inspect the generated JSON manifest, run a scoped test and verify a workflow from the same checkout a human uses. Keep app authoring in TypeScript. The cart demonstrates React and the pickup task demonstrates plain DOM controls. Use the published fixtures to evaluate implementations in other languages, including Rust. [Framework design references](docs/framework-design.md)

## Engineering standards

**Small core. Stable contracts. Excellent developer experience.**

Use the [review criteria](../CONTRIBUTING.md#for-reviewers) for framework changes.

- **What belongs in the core?** Name the rule that applications need to share. Keep product decisions in app code. Prefer the simplest implementation a maintainer can read, test and change.
- **What must keep working?** Before refactoring, capture the existing behavior in a test. If the contract spans Rust and Node, exercise the same installed app in both runtimes. For a write, verify what changed, what stayed untouched and what happens on retry.
- **What does the app author have to do?** Before exporting an API, show the consumer that needs it and the smallest working call. For a new workflow, show how to add it using only app code.

Use [ports and adapters](docs/framework-design.md#how-we-change-the-framework). Keep task decisions testable without a browser, MCP connection or database. Compose services in the server entry point. Each feature depends only on the operations it calls. Test it with an alternate implementation when a service boundary changes.

Build Wand as a maintained framework from the first release. Keep the first release to one supported host and backend integration, with documented support and the same quality bar as later releases.

- Use strict TypeScript and a reproducible lockfile. Keep the feature contract, server runtime, and browser widget code separate so each can be tested at its own boundary.
- Treat the open profile, exported APIs, tool schemas, and persisted state as versioned contracts. Record decisions that change these contracts or security boundaries. Ship migration guidance for breaking changes.
- Require review and passing CI for the revision being merged. Run type checks, lint, unit tests, and protocol integration tests. Test the built package in a clean consumer app in both development and production modes. Add regression tests for behavior fixes.
- Publish from reviewed revisions through protected CI. Use an opt-in prerelease channel, check the package to be published, and verify the supported host before a stable release. Publish the supported versions and a private vulnerability reporting route.

Before merging, check `pnpm lint`, `pnpm typecheck`, `pnpm test`, `cargo fmt --all --check`, `cargo clippy --workspace --locked --all-targets -- -D warnings` and `cargo test --workspace --locked`. Install the test browser with `pnpm exec playwright install chromium` and use `pnpm test:e2e` for changes to a public workflow or package boundary. A release also runs `node scripts/test-container.mjs` against [archives with the target Linux CLI](docs/release.md#build-release-archives). This check needs Docker and Rust 1.92 or newer. It feeds each deployed manifest to `wand-check` before invoking the app. State the commit, host, user-visible result and any unverified part in the PR. For contributor friction, record the smallest repeatable case with synthetic inputs. [How to contribute](README.md#join-the-project)

Use the optional [model test](docs/agent-test.md) only with a local inference endpoint and synthetic data. Never assume free text proves a write. Check the persisted result, replay and untouched resource. Keep live inference out of required CI.

## Security

- Treat model output, tool arguments, and widget messages as untrusted input. Validate them at runtime. Resolve user identity on the server and check permissions and resource ownership on every action.
- Isolate widget code in the host, allow only the capabilities and data it needs, and keep server code and secrets out of the browser bundle. Check that host messages come through the expected bridge and session.
- Require the server to verify the person's approval for the exact transaction before performing a consequential action such as placing a paid order. Test cross-user access, invalid inputs, stale state, and replayed writes at the boundaries that enforce those rules.
- Only execute trusted app bundles. The `inspect` command runs the app factory. Use `wand-check` for data-only validation. Keep secrets out of app code and use the serving process to resolve identities.
- Pin CI actions by commit SHA, grant jobs only the permissions they need, scan dependencies, and keep publishing credentials out of jobs that run pull request code.

## First product integrations

Use MYFATE's free Chinese metaphysics knowledge base as the first public discovery case. MYFATE publishes the canonical articles and an explicitly selected public feed. A connected assistant searches by topic, reads the same passage as the person, and returns its section URL. Preserve the author's wording, the method's context, and the original attribution. Keep private charts and paid reports behind the product's own authorization. Measure organic discovery and citations separately from successful calls to a connected app.

Use JJSKIN for authenticated catalog discovery. The product server calls its Developer API with the signed-in account's developer credential. A person and an assistant can save and resume a catalog search under that account. Catalog browsing and saving a search are the supported capabilities in this integration.

## First supported example

Maintain lunch ordering as a mini app that installs Wand's built package. Start with an authenticated draft cart. Open it in the AI host, tap **+** to add a portion, then ask the assistant for the total. Ask it to add a drink if it fits the budget and watch the saved cart update in the view. Reopen the app and resume the same cart. Verify the full flow through the shipped adapter, backend authorization, and supported AI host.

## Next acceptance case

The public beta succeeds when an outside product team can build, deploy, and extend its own mini app, adding a second authenticated workflow entirely in app code.

Add pickup rescheduling as a second authenticated feature. Give one user two reservations. Have the person select one in the view and the assistant change its pickup time. Reopen both and verify the new time on the selected reservation and the original time on the other. Run the same scenario with mcp-use using the same backend, host, and security tests. Compare time to a passing test and the amount of host-specific code the developer had to write.
