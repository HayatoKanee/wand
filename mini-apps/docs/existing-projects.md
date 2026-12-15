# Add Wand to an existing project

Choose one question your product can already answer for a signed-in person. For example, “Where is my order?” The same product read powers `read_orders` for a text answer and `open_orders` for a view with a **Refresh** button.

Use `wand add` inside the TypeScript package that owns the service or routes. For a new standalone app, start with [`wand init`](../examples/lunch/README.md#install-the-starter).

## Generate one feature

The default is a read-only summary. For one question use [`wand add meals --view choice`](interactions.md#save-one-choice). For a 3D model, `--view model` starts with inspection. Add `--mode select` to save a part choice or `--mode edit` for a form on the selected part. Use `--view form` for a standalone draft. [Compare methods, generated files and handoff behavior](interactions.md)

Use Node 26 or 24. [Install Wand](installation.md) once or [build from source](../README.md#install-the-cli). Keep the matching SDK archive beside the executable. For a project with a local CLI, replace `wand` with `pnpm exec wand`.

Run the following commands in the existing package.

```sh
wand add orders --dry-run
wand add orders
node --test test/wand/orders.test.mjs
```

To work with a coding assistant, include `--skill` on the dry run and the actual command. It adds the matching `.agents/skills/wand-app/SKILL.md` and its metadata. Review any existing custom skill first. A conflict stops generation before files are written. The skill is optional for authors. The deployed app works through MCP.

The command generates `src/wand/orders.ts` and a test with a synthetic account. Without `src/` the module goes in `wand/`. Packages without `"type": "module"` get an ES module named `orders.mts`. Follow your project's import conventions. The snippets below use `.js` for TypeScript compiled with NodeNext. Use `.ts` or `.mts` when running the source directly with Node.

The test exercises both tools and checks that a caller cannot supply a different account ID or skip the permission check. Your existing server still owns login, routing, storage and authorization. Wire the feature into **one** of the following entry points.

## Already have an MCP server?

Register the app before `server.connect()`. This example uses `McpServer` from `@modelcontextprotocol/server` 2.4.0 with Streamable HTTP. `orders.summaryFor` and `authenticate` are your existing service and identity functions.

```ts
import { registerWandApp } from "@wand/sdk/mcp";
import { createOrdersApp } from "./src/wand/orders.js";

const app = createOrdersApp((actor) => orders.summaryFor(actor));
const unregister = registerWandApp(server, app, ({ http }) =>
  http?.req ? authenticate(http.req) : null,
);
```

Wand adds the tools and the `ui://app.orders/orders.html` resource. The existing server retains its tools, instructions and transport. Registration fails on a duplicate tool or resource and removes additions from that attempt. Call `unregister()` to remove just this app.

The generated app asks the assistant to look up current data before answering. To use that guidance on a server you own, combine it with your instructions when constructing the server.

```ts
const instructions = [productInstructions, app.instructions]
  .filter(Boolean)
  .join("\n");
const server = new McpServer(serverInfo, { instructions });
```

An assistant can still answer without calling a tool. Check actual tool calls and returned data when evaluating a model. Only a product lookup can verify live status. The framework includes an [optional local model test](agent-test.md#test-a-generated-integration).

The resolver receives the SDK's `ServerContext` on each Wand tool call and view read. Return the current `{ id, permissions }` or `null`, synchronously or asynchronously. With another transport, use the authenticated identity provided by that transport. Keep authentication for initialization, listing, existing tools and the endpoint in your server. Never store one user's identity in a shared server variable.

## Have an HTTP service?

Mount a handler on your existing Node router. A Next.js route can export it directly.

```ts
import { createMcpHandlerForApp } from "@wand/sdk/mcp";
import { createOrdersApp } from "./src/wand/orders.js";

const app = createOrdersApp((actor) => orders.summaryFor(actor));
export const POST = createMcpHandlerForApp(app, { authenticate });
```

`authenticate(request)` verifies a Web `Request` and returns the same actor or `null`. Requests carrying an `Origin` require an explicit `allowedOrigins` list. Keep credentials out of tool arguments and views. The handler runs in your Node process. Neither integration needs a separate Wand server.

## Connect your product read

The generated feature requires `orders:read`. Change that permission in the feature and test if the product uses a different name. The service must still verify permission and ownership. Use the authenticated actor to scope the lookup.

```ts
import type { SummaryReader } from "@wand/sdk/summary";

const readOrders: SummaryReader = async (actor) => {
  const order = await orders.latestForAccount(actor);
  return order
    ? { summary: order.status, details: order.deliveryWindow }
    : { summary: "No orders yet" };
};
```

Pass `readOrders` to `createOrdersApp`. Return a nonempty `summary` of up to 500 characters and optional `details` of up to 4,000 characters. Both fields can be seen by the assistant and person. Keep private service data out of them. The SDK includes the default view and accepts only these fields.

For a question with additional controls use [typed tasks](tasks.md). For other writes use [custom actions](../packages/wand/src/action.ts). `registerWandApp` accepts any `defineApp` result.

## Add another feature

Run `wand add returns`. For an existing Wand app, use the generated feature functions directly in its `features` list. Register the resulting app once.

```ts
import { defineApp } from "@wand/sdk";
import { ordersFeature } from "./src/wand/orders.js";
import { returnsFeature } from "./src/wand/returns.js";

const app = defineApp({
  id: "shop.support",
  title: "Order support",
  version: "1.0.0",
  instructions:
    "Look up current order or return data before answering. Report only what the service returns.",
  features: [ordersFeature(readOrders), returnsFeature(readReturns)],
});
```

Check the result with two test accounts. Open orders for the first, change the product data, then refresh and ask the assistant for the order status. The view and text should agree. The second account must keep its own result. Revoke access and confirm the next read fails. The [consumer test](../scripts/verify-add.mjs) runs these checks against [both server setups](../tests/fixtures/add-consumer.ts).

## Files and dependencies

- `wand add` defaults to `status`. `wand add order-status --dir apps/shop` creates `order-status` files and the `read_order_status` and `open_order_status` tools.
- `--dry-run` shows the file and dependency plan without writing files or invoking the package manager. Repeating the command keeps identical files. Edited files block generation before the first write.
- Wand keeps an existing SDK declaration by default. To install or upgrade from a specific build, pass `--sdk /path/to/wand-sdk-0.1.0-beta.11.tgz`. Use only trusted archives. The CLI checks the package name, version, MCP export and requested view export.
- For a new dependency, the CLI copies the archive to `vendor/` and invokes pnpm or npm with lifecycle scripts disabled. It checks the package manager declaration, lockfiles and enclosing workspace. An unmarked standalone package defaults to pnpm. Review the manifest and lockfile changes. Include the referenced archive in your build inputs. If installation fails, the generated files remain available for a manual install.
- With another package manager, run `wand add orders --no-install` and install the staged SDK using your project's dependency policy. A source-built CLI without a nearby SDK can generate just the module and test this way.
