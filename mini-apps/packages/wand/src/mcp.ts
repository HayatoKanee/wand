import {
  createMcpHandler,
  fromJsonSchema,
  McpServer,
} from "@modelcontextprotocol/server";
import type { CallToolResult } from "@modelcontextprotocol/server";
import {
  registerAppResource,
  registerAppTool,
  RESOURCE_MIME_TYPE,
} from "@modelcontextprotocol/ext-apps/server";
import { ActionError, type Actor } from "./action.js";
import type { WandApp } from "./app.js";

export function createMcpHandlerForApp(
  app: WandApp,
  options: {
    authenticate(request: Request): Actor | null | Promise<Actor | null>;
    allowedOrigins?: readonly string[];
  },
): (request: Request) => Promise<Response> {
  const resourceUri = (view: string) => `ui://${app.profile.id}/${view}.html`;
  const launches = new Map(
    Object.values(app.profile.entries).map((entry) => [
      entry.launch,
      resourceUri(entry.view),
    ]),
  );
  const tools = Object.entries(app.profile.actions).map(
    ([name, definition]) => {
      const action = app.actions[name];
      if (!action) throw new Error(`Missing handler for action "${name}".`);
      const visibility = action.visibility ?? "both";
      return {
        name,
        action,
        uri: launches.get(name),
        config: {
          ...(visibility === "both"
            ? {}
            : { _meta: { ui: { visibility: [visibility] } } }),
          description: definition.description,
          inputSchema: fromJsonSchema(definition.inputSchema),
          outputSchema: fromJsonSchema(definition.outputSchema),
          annotations: { readOnlyHint: definition.effect === "read" },
        },
      };
    },
  );

  return async (request) => {
    const origin = request.headers.get("Origin");
    if (origin && !options.allowedOrigins?.includes(origin)) {
      return new Response("Origin is not allowed.", { status: 403 });
    }

    const actor = await options.authenticate(request);
    if (!actor?.id) {
      return new Response("Authentication required.", {
        status: 401,
        headers: { "WWW-Authenticate": "Bearer", "Cache-Control": "no-store" },
      });
    }

    const handler = createMcpHandler(() => {
      const server = new McpServer(
        {
          name: app.profile.id,
          title: app.profile.title,
          version: app.profile.version,
        },
        { instructions: app.instructions },
      );

      for (const [name, view] of Object.entries(app.views)) {
        const uri = resourceUri(name);
        registerAppResource(
          server,
          name,
          uri,
          { title: view.title, mimeType: RESOURCE_MIME_TYPE },
          async () => ({
            contents: [
              {
                uri,
                mimeType: RESOURCE_MIME_TYPE,
                text: await view.readHtml(),
              },
            ],
          }),
        );
      }

      for (const { name, action, config, uri } of tools) {
        const run = async (input: unknown): Promise<CallToolResult> => {
          try {
            const { data, text } = await action.invoke(actor, input);
            return {
              structuredContent: data,
              content: [{ type: "text", text }],
            };
          } catch (error) {
            return {
              isError: true,
              content: [
                {
                  type: "text",
                  text:
                    error instanceof ActionError
                      ? error.message
                      : "The action could not be completed.",
                },
              ],
            };
          }
        };
        if (uri) {
          registerAppTool(
            server,
            name,
            {
              ...config,
              _meta: { ui: { ...config._meta?.ui, resourceUri: uri } },
            },
            run,
          );
        } else {
          server.registerTool(name, config, run);
        }
      }
      return server;
    });

    const response = await handler.fetch(request);
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", "no-store");
    return new Response(response.body, { status: response.status, headers });
  };
}
