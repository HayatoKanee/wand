# Work on this MCP App

Read [README.md](README.md) and the installed skill in `.agents/skills/wand-app/SKILL.md`. Start in [src/server/app.ts](src/server/app.ts). Use the pinned SDK and the matching CLI. Keep product services in this project.

- Decide what the assistant can read and what the person needs to choose. Preserve a text answer when a view is unavailable.
- Resolve identity on the server and authorize every operation. Check ownership, revision and offered values. Store a receipt with every write. A choice never approves a transaction.
- Run `pnpm verify` after edits. It builds and checks the catalog and views without invoking product actions. Add tests for your own service, including the affected item, an untouched item, a retry and an unauthorized account.
- Use synthetic local data. Keep `.wand/identities.json`, production credentials and personal information out of prompts, logs, source and bundles.
