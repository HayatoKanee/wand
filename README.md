# Wand

Build MCP Apps in TypeScript. People use controls inside a conversation, and the assistant continues from the result saved by your service.

A person has two lunch reservations. They choose **Rice lunch** in a picker and ask the assistant to move it to 1 pm. The assistant reads the saved choice. Reopen the picker and rice is at 13:00. Noodles are still at 11:30.

## Try it from source

This checkout uses Node 24 and pnpm 12.8.1 for MCP Apps. From the repository root, run

```sh
cd mini-apps
pnpm install --frozen-lockfile --ignore-scripts
pnpm --filter @wand/sdk test
```

The SDK tests run locally without a model or product account. Look for the profile fixture test and a passing MCP tool call. To try the reservation workflow, follow [Run the lunch app](mini-apps/README.md#run-the-lunch-app) and open the local test host at `/preview`.

## Build on Wand

- [Define an app](mini-apps/README.md#define-an-app) with typed actions, a view and a text fallback.
- [Check the open profile](mini-apps/docs/mini-app-profile.md) using the schema and JSON fixtures.
- [Contribute](CONTRIBUTING.md) a fix, a test or a reproducible example. A focused pull request can go straight to review.

The [React UI packages](docs/react-ui.md) control widgets on existing web pages. They live in a separate workspace at the repository root.

[Security](SECURITY.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [MIT](LICENSE)
