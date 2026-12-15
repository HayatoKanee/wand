# Try two workflows in your product

Can a person choose one of two items in chat and ask an assistant to update **only that one**? This trial checks whether a team can add that interaction after its first deployment by changing application code alone.

Use an existing service, disposable accounts and two synthetic records in an isolated test environment. Choose a reversible edit such as renaming a draft. Keep production accounts, customer data, notifications, transactions and public publishing out of the trial.

## Get the candidate

This is a source candidate for `0.1.0-beta.10`. Use the revision in your invitation or the PR you are evaluating. Record the commit and use the same build for both deployments. With a trusted source checkout, start at the repository root. Use Rust 1.92 or newer, Node 26 or 24 and pnpm 12.8.1.

```sh
cd mini-apps
pnpm install --frozen-lockfile --ignore-scripts
pnpm verify
pnpm beta:pack .wand/bin
cp target/debug/wand .wand/bin/
export PATH="$PWD/.wand/bin:$PATH"
wand --version
```

If the PR has a successful **Mini apps beta** run, the [matching CI files](installation.md) can save a local build. Use a clean app directory outside the Wand checkout. A test deployment can be private. Use the host your team wants to support and your normal build and deploy process.

## First deployment

1. Choose a question a signed-in user can ask about one existing resource. For example, “Which draft is ready?”
2. In the TypeScript package that owns the service, run `wand add drafts --dry-run`. Review the plan and run `wand add drafts`. Optionally include `--skill` if you use a coding assistant. For a separate application use the [standalone guide](../examples/lunch/README.md).
3. Connect the real service boundary, resolve identity on every request and run the generated test. [Register on an existing server or mount an HTTP route](existing-projects.md).
4. Deploy. Confirm that the first user sees the correct summary and a second test account cannot retrieve it. Save the application revision and a sanitized result.

## Second deployment

Start from the same application revision. Add a separate authenticated feature to the app's `features` list. Keep the SDK, CLI, host bridge and runtime unchanged. Use the [selection task](tasks.md) for a list of records or a [built-in form or model](interactions.md) where it fits. Choose the workflow that represents your product.

1. Open a view with two items. Have a person pick one, then ask the assistant to make a reversible change to “that one.” The assistant should read the saved selection first. If it cannot identify the task, it should ask.
2. Reopen the task and check the actual service result for **both** items. Repeat with a different selection in a second task on the same account. Confirm the first workflow still works.
3. Check that a second account cannot read the task and a read-only user cannot change it. Retry the same operation with the same ID and input. Verify one effect and the original receipt. An outdated edit with a new ID must be refused.
4. Compare the two deployed application revisions. Include application tests, permissions and configuration you had to change. If you had to patch Wand or the host, record where. That finding is useful even if you stop there.

## What to send back

Reply to the invitation. A short, redacted text report is enough to start. If you stopped early, send the first command or step that blocked you. Please omit tokens, customer information, private URLs, repository contents and raw logs.

| Evidence                                                                        | Your notes |
| ------------------------------------------------------------------------------- | ---------- |
| Product type, host, Wand revision, coding tools and help received               |            |
| First and second deployment identifiers and elapsed development time            |            |
| App files changed between deployments, any changes outside the app              |            |
| First workflow before and after, selected item before and after, untouched item |            |
| How the host passed the task reference, actual read and write, reopen and retry |            |
| Second account, read-only user, stale change and two-task checks                |            |

For a completed trial, share a sanitized application diff or file list and test output showing both deployed versions. A private walkthrough works too. You keep control of your environment. We count independent adoption only after reviewing an outside team's two deployments, application-only changes and saved results. An invitation, a local demo or a successful install alone leaves that question open.
