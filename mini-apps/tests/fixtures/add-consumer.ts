// Compiled in an existing product after "wand add orders" and "wand add returns".
import { McpServer, createMcpHandler } from "@modelcontextprotocol/server";
import { defineApp, type Actor } from "@wand/sdk";
import { createMcpHandlerForApp, registerWandApp } from "@wand/sdk/mcp";
import { ordersFeature } from "./wand/orders.ts";
import { returnsFeature } from "./wand/returns.ts";

export const orders = new Map([
  ["alex", "Packing"],
  ["casey", "Delivered"],
]);
export const returns = new Map([
  ["alex", "Refund pending"],
  ["casey", "No returns"],
]);

function lookup(data: Map<string, string>, permission: string) {
  return (actor: Actor) => {
    const summary = data.get(actor.id);
    if (!actor.permissions.includes(permission) || !summary)
      throw new Error("No such record");
    return { summary, details: "<b>Plain text</b>" };
  };
}

export function connectProduct(
  authenticate: (request: Request) => Actor | null,
) {
  const app = defineApp({
    id: "shop.orders",
    title: "Orders",
    version: "1.0.0",
    features: [
      ordersFeature(lookup(orders, "orders:read")),
      returnsFeature(lookup(returns, "returns:read")),
    ],
  });
  const mounted = createMcpHandler(() => {
    const server = new McpServer(
      { name: "catalog", version: "1.0.0" },
      { instructions: "Keep product IDs." },
    );
    server.registerTool("catalog_version", {}, async () => ({
      content: [{ type: "text", text: "catalog 1" }],
    }));
    registerWandApp(server, app, (context) =>
      context.http?.req ? authenticate(context.http.req) : null,
    );
    return server;
  });

  return {
    profile: app.profile,
    existing: (request: Request) => mounted.fetch(request),
    web: createMcpHandlerForApp(app, { authenticate }),
  };
}
