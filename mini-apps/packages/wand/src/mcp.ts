import {
  createMcpHandler,
  fromJsonSchema,
  McpServer,
  type CallToolResult,
  type ServerContext,
} from "@modelcontextprotocol/server";
import {
  registerAppResource,
  registerAppTool,
  RESOURCE_MIME_TYPE,
} from "@modelcontextprotocol/ext-apps/server";
import { ActionError, type Action, type Actor } from "./action.js";
import type { WandApp } from "./app.js";

export type ActorResolver = (
  context: ServerContext,
) => Actor | null | Promise<Actor | null>;

async function requireActor<T>(
  resolve: (context: T) => Actor | null | Promise<Actor | null>,
  context: T,
): Promise<Actor> {
  try {
    const actor = await resolve(context);
    if (
      typeof actor?.id === "string" &&
      actor.id.trim() &&
      Array.isArray(actor.permissions) &&
      actor.permissions.every((permission) => typeof permission === "string")
    )
      return actor;
  } catch {
    // Authentication failures can contain private provider diagnostics.
  }
  throw new ActionError("Authentication required.");
}

function toolHandler(action: Action, resolve: ActorResolver) {
  return async (
    input: unknown,
    context: ServerContext,
  ): Promise<CallToolResult> => {
    try {
      const actor = await requireActor(resolve, context);
      const { data, text } = await action.invoke(actor, input);
      return { structuredContent: data, content: [{ type: "text", text }] };
    } catch (error) {
      const text =
        error instanceof ActionError
          ? error.message
          : "The action could not be completed.";
      return { isError: true, content: [{ type: "text", text }] };
    }
  };
}

function registerView(
  server: McpServer,
  name: string,
  uri: string,
  view: WandApp["views"][string],
  resolve: ActorResolver,
) {
  return registerAppResource(
    server,
    name,
    uri,
    { title: view.title, mimeType: RESOURCE_MIME_TYPE },
    async (_url, context) => {
      await requireActor(resolve, context);
      try {
        const text = await view.readHtml();
        return { contents: [{ uri, mimeType: RESOURCE_MIME_TYPE, text }] };
      } catch {
        throw new Error("The view could not be loaded.");
      }
    },
  );
}

// Compile the JSON schemas once, even for HTTP servers created per request.
function prepareRegistration(app: WandApp) {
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

  return (server: McpServer, resolve: ActorResolver) => {
    if (server.isConnected())
      throw new Error(
        "Register the Wand app before connecting the MCP server.",
      );
    if (typeof resolve !== "function")
      throw new TypeError("Provide a resolver for the current actor.");

    const added: { remove(): void }[] = [];
    function unregister() {
      for (const entry of added.splice(0).reverse()) entry.remove();
    }

    try {
      for (const [name, view] of Object.entries(app.views)) {
        added.push(
          registerView(server, name, resourceUri(name), view, resolve),
        );
      }

      for (const { name, action, config, uri } of tools) {
        const run = toolHandler(action, resolve);
        added.push(
          uri
            ? registerAppTool(
                server,
                name,
                {
                  ...config,
                  _meta: { ui: { ...config._meta?.ui, resourceUri: uri } },
                },
                run,
              )
            : server.registerTool(name, config, run),
        );
      }
      return unregister;
    } catch (error) {
      // Undo only handles returned by this attempt, including on name collisions.
      unregister();
      throw error;
    }
  };
}

/**
 * Add an app to a caller-owned MCP server before connecting its transport.
 * Resolve the current actor for every tool call and view read. The caller
 * retains control of initialization instructions and connection lifetime.
 * Returns an idempotent function that unregisters just this app.
 */
export function registerWandApp(
  server: McpServer,
  app: WandApp,
  resolveActor: ActorResolver,
): () => void {
  return prepareRegistration(app)(server, resolveActor);
}

export function createMcpHandlerForApp(
  app: WandApp,
  options: {
    authenticate(request: Request): Actor | null | Promise<Actor | null>;
    allowedOrigins?: readonly string[];
  },
): (request: Request) => Promise<Response> {
  const register = prepareRegistration(app);
  return async (request) => {
    const origin = request.headers.get("Origin");
    if (origin && !options.allowedOrigins?.includes(origin)) {
      return new Response("Origin is not allowed.", { status: 403 });
    }

    const actor = await requireActor(
      (request) => options.authenticate(request),
      request,
    ).catch(() => null);
    if (!actor) {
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
      register(server, () => actor);
      return server;
    });

    const response = await handler.fetch(request);
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", "no-store");
    return new Response(response.body, { status: response.status, headers });
  };
}
