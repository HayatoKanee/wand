import assert from "node:assert/strict";
import {
  Client,
  parseJSONRPCMessage,
  StreamableHTTPClientTransport,
  type CallToolResult,
  type Transport,
} from "@modelcontextprotocol/client";
import { AppBridge } from "@modelcontextprotocol/ext-apps/app-bridge";
import type { Page } from "@playwright/test";
import { validateProfile } from "../packages/wand/dist/index.js";

const mimeType = "text/html;profile=mcp-app";
const identity = { name: "wand-conformance", version: "0.1.0" };

export async function connect(
  endpoint: URL,
  token?: string,
  interactive = false,
) {
  const client = new Client(
    identity,
    interactive
      ? {
          capabilities: {
            extensions: {
              "io.modelcontextprotocol/ui": { mimeTypes: [mimeType] },
            },
          },
        }
      : {},
  );
  await client.connect(
    new StreamableHTTPClientTransport(endpoint, {
      requestInit: {
        redirect: "error",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      },
    }),
  );
  return client;
}

// A test transport for the official AppBridge. Only the resource HTML and
// protocol messages cross into Chromium. HTTP credentials stay in Node.
export async function createHost(
  page: Page,
  endpoint: URL,
  afterCall?: (
    name: string,
    input: Record<string, unknown> | undefined,
    reply: CallToolResult,
  ) => void,
  features: {
    context?: "text" | "none";
    message?: (text: string) => boolean;
  } = {},
) {
  const profile = validateProfile(
    await (await fetch(new URL("profile", endpoint))).json(),
  );
  let bridge: AppBridge | undefined;
  let context: unknown;
  let transport: Transport | undefined;
  let generation = 0;
  const url = new URL("/__wand_test__", endpoint).href;
  await page.route(url, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><style>body{margin:0}iframe{width:100%;height:100vh;border:0}</style>",
    }),
  );
  await page.goto(url);
  await page.exposeBinding("fromView", (source, id: number, raw: unknown) => {
    if (source.frame !== page.mainFrame() || id !== generation) return;
    transport?.onmessage?.(parseJSONRPCMessage(raw));
  });
  page.on("close", () => {
    void bridge?.close();
  });

  async function open(
    client: Client,
    key: string,
    args: Record<string, unknown> = {},
  ) {
    const entry = profile.entries[key];
    assert.ok(entry, `Missing profile entry "${key}"`);
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === entry.launch);
    assert.ok(tool);
    const ui = tool._meta?.ui;
    assert.ok(ui && typeof ui === "object" && "resourceUri" in ui);
    const uri = ui.resourceUri;
    assert.ok(typeof uri === "string" && uri.startsWith("ui://"));
    const result = await client.callTool({ name: tool.name, arguments: args });
    assert.ok(!result.isError, entry.launch);
    const { contents } = await client.readResource({ uri });
    const resource = contents.find(
      (item) => item.uri === uri && item.mimeType === mimeType,
    );
    assert.ok(
      resource && "text" in resource && typeof resource.text === "string",
    );
    const id = ++generation;
    await bridge?.close();
    context = undefined;
    const current = new AppBridge(
      null,
      identity,
      {
        serverTools: {},
        ...(features.context !== "none" && {
          updateModelContext:
            features.context === "text"
              ? { text: {} }
              : { structuredContent: {} },
        }),
        ...(features.message && { message: { text: {} } }),
      },
      { hostContext: { toolInfo: { tool } } },
    );
    bridge = current;
    current.oncalltool = async ({ name, arguments: input }) => {
      assert.ok(entry.actions.includes(name), `Unexpected call to ${name}`);
      const ui = tools.find((t) => t.name === name)?._meta?.ui;
      if (ui && typeof ui === "object" && "visibility" in ui)
        assert.ok(
          Array.isArray(ui.visibility) && ui.visibility.includes("app"),
          "Model-only tool",
        );
      const reply = await client.callTool({ name, arguments: input });
      afterCall?.(name, input, reply);
      return reply;
    };
    current.onupdatemodelcontext = async ({ structuredContent, content }) => {
      if (generation === id) context = structuredContent ?? content;
      return {};
    };
    if (features.message) {
      current.onmessage = async ({ role, content }) => {
        assert.equal(role, "user");
        const [message] = content;
        assert(message?.type === "text");
        return { isError: !features.message?.(message.text) };
      };
    }
    const ready = Promise.withResolvers<void>();
    current.oninitialized = () => {
      void current
        .sendToolInput({ arguments: args })
        .then(() => current.sendToolResult(result))
        .then(ready.resolve, ready.reject);
    };
    const channel: Transport = {
      async start() {},
      async send(message) {
        if (generation !== id || page.isClosed()) return;
        await page.evaluate(
          ({ message, id }) => {
            document
              .querySelector<HTMLIFrameElement>(`iframe[data-id="${id}"]`)
              ?.contentWindow?.postMessage(message, "*");
          },
          { message, id },
        );
      },
      async close() {
        channel.onclose?.();
      },
    };
    transport = channel;
    await current.connect(channel);
    await page.evaluate(
      ({ html, id }) => {
        const frame = document.createElement("iframe");
        frame.sandbox.add("allow-scripts");
        frame.dataset.id = String(id);
        window.onmessage = (event) => {
          if (event.source !== frame.contentWindow || event.origin !== "null")
            return;
          const binding = window as Window & {
            fromView?: (id: number, data: unknown) => void;
          };
          binding.fromView?.(id, event.data);
        };
        frame.srcdoc = html;
        document.body.replaceChildren(frame);
      },
      { html: resource.text, id },
    );
    await ready.promise;
    return result;
  }
  return {
    open,
    frame: page.frameLocator("iframe"),
    context: () => context,
    async resume(
      client: Client,
      key: string,
      args: Record<string, unknown> = {},
    ) {
      const entry = profile.entries[key];
      assert.ok(entry);
      await this.deliver(
        await client.callTool({ name: entry.state.resume, arguments: args }),
      );
    },
    async deliver(result: CallToolResult) {
      assert.ok(bridge);
      assert.ok(!result.isError);
      await bridge.sendToolResult(result);
    },
  };
}
