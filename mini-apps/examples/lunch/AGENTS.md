# Building this mini app

Use Node 26 LTS and the pnpm version in `package.json`. The archive pins Node in `.node-version` and also supports Node 24. Run `pnpm install --frozen-lockfile --ignore-scripts` and `pnpm verify` in the extracted starter. The check uses a temporary account and in-memory storage. To connect a host, run `pnpm setup`, then `pnpm dev`. `.env.local` holds a local test credential. Keep it out of logs, transcripts and commits.

In a framework checkout, run `pnpm setup` and `pnpm dev` from the mini-app workspace root, two directories above this example. [The starter README](README.md) covers the pickup scenario and deployment.

Start a change in `src/`. Define the service and its permission checks, bind it to typed actions, and add the feature to `features` in `src/server/app.ts`. The pickup example uses the same authenticated service from the assistant and the widget. The server derives the account from the request. For pickups, preserve the task ID from launch through refresh, edits and resume. A new task starts with no selection. Each write includes the revision the user saw and an operation ID that stays the same across retries.

With the dev server running, `curl -fsS http://127.0.0.1:3000/api/profile` returns the generated JSON manifest. Inspect the entry, launch action, allowed actions and schemas. Run `pnpm typecheck`, `pnpm test` and `pnpm build`. Use an MCP Apps host connected to `/api/mcp` for the interaction and a separate tool call for the assistant’s action. Open two tasks on one account, select a different item in each and verify both selections after refreshing. Check that the other account and a read-only user cannot make the edit. A person reviews changes to permissions, data visibility and release settings.

If a documented step fails, include the app version, command, expected result and observed result in the issue or PR. Use a fixture account and omit its credential. [Report a problem](https://github.com/HayatoKanee/wand/issues/new)
