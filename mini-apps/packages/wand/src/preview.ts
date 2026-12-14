import {
  Client,
  parseJSONRPCMessage,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import type { CallToolResult, Transport } from "@modelcontextprotocol/client";
import { AppBridge } from "@modelcontextprotocol/ext-apps/app-bridge";
import type { MiniAppProfile } from "./profile.js";

export type PreviewSource = "Host" | "Widget" | "Agent";
export type RecordPreviewAction = (
  source: PreviewSource,
  action: string,
  result: CallToolResult,
) => void;

function sandboxTransport(target: Window, origin: string): Transport {
  const receive = (event: MessageEvent) => {
    if (event.source !== target || event.origin !== origin) return;
    try {
      transport.onmessage?.(parseJSONRPCMessage(event.data));
    } catch {
      transport.onerror?.(new Error("Invalid sandbox message."));
    }
  };
  const transport: Transport = {
    async start() {
      window.addEventListener("message", receive);
    },
    async send(message) {
      target.postMessage(message, origin);
    },
    async close() {
      window.removeEventListener("message", receive);
      transport.onclose?.();
    },
  };
  return transport;
}

export function resultText(result: CallToolResult): string {
  const content = result.content?.find((item) => item.type === "text");
  return content?.type === "text"
    ? content.text
    : "The action returned no summary.";
}

export async function connectPreview(
  endpoint: string,
  token?: string,
): Promise<Client> {
  const url = new URL(endpoint, window.location.origin);
  if (
    window.location.protocol !== "http:" ||
    window.location.hostname !== "127.0.0.1" ||
    url.origin !== window.location.origin ||
    url.username ||
    url.password
  ) {
    throw new Error(
      "The local preview requires a same-origin endpoint on 127.0.0.1.",
    );
  }
  const client = new Client(
    { name: "wand-test-host", version: "0.1.0" },
    {
      capabilities: {
        extensions: {
          "io.modelcontextprotocol/ui": {
            mimeTypes: ["text/html;profile=mcp-app"],
          },
        },
      },
    },
  );
  try {
    await client.connect(
      new StreamableHTTPClientTransport(url, {
        requestInit: {
          redirect: "error",
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        },
      }),
    );
    return client;
  } catch {
    await client.close();
    throw new Error(
      "Connection failed. Check the local access token and try again.",
    );
  }
}

export async function openPreviewView(
  container: HTMLElement,
  client: Client,
  entry: MiniAppProfile["entries"][string],
  record: RecordPreviewAction,
  args: Record<string, unknown> = {},
  frameTitle = entry.title,
  onContext?: (context: Record<string, unknown>) => void,
) {
  const { tools } = await client.listTools();
  const tool = tools.find(({ name }) => name === entry.launch);
  const ui = tool?._meta?.ui;
  const uri =
    typeof ui === "object" && ui && "resourceUri" in ui
      ? ui.resourceUri
      : undefined;
  if (!tool || typeof uri !== "string" || !uri.startsWith("ui://")) {
    throw new Error("The launch action has no interactive view.");
  }
  const result = await client.callTool({
    name: entry.launch,
    arguments: args,
  });
  record("Host", entry.launch, result);
  if (result.isError) throw new Error(resultText(result));
  const resource = (await client.readResource({ uri })).contents.find(
    (item) =>
      item.uri === uri &&
      item.mimeType === "text/html;profile=mcp-app" &&
      "text" in item,
  );
  if (!resource || !("text" in resource) || typeof resource.text !== "string") {
    throw new Error("The server did not return the app view.");
  }
  const html = resource.text;

  const url = new URL("/sandbox", window.location.origin);
  url.hostname = "localhost";
  const iframe = document.createElement("iframe");
  iframe.title = frameTitle;
  iframe.setAttribute("sandbox", "allow-scripts allow-same-origin");
  container.replaceChildren(iframe);
  const target = iframe.contentWindow;
  if (!target) throw new Error("The browser could not create the app frame.");
  const bridge = new AppBridge(
    null,
    { name: "wand-test-host", version: "0.1.0" },
    {
      serverTools: {},
      ...(onContext && { updateModelContext: { structuredContent: {} } }),
    },
    { hostContext: { toolInfo: { tool } } },
  );
  let closed = false;
  const close = () => {
    closed = true;
    iframe.remove();
    void bridge.close().catch(() => {});
  };
  if (onContext)
    bridge.onupdatemodelcontext = async ({ structuredContent }) => {
      if (!closed && structuredContent) onContext(structuredContent);
      return {};
    };
  bridge.oncalltool = async ({ name, arguments: args }) => {
    if (closed || !entry.actions.includes(name)) {
      return {
        isError: true,
        content: [{ type: "text", text: "This view cannot use this action." }],
      };
    }
    const response = await client.callTool({ name, arguments: args });
    if (!closed) record("Widget", name, response);
    return response;
  };
  bridge.onsizechange = ({ height }) => {
    if (typeof height === "number")
      iframe.style.height = `${Math.min(600, Math.max(160, height))}px`;
  };

  let timeout: number | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      timeout = window.setTimeout(
        () => reject(new Error("The app view did not connect.")),
        8000,
      );
      bridge.onsandboxready = () =>
        void bridge.sendSandboxResourceReady({ html }).catch(reject);
      bridge.oninitialized = () => {
        void bridge
          .sendToolInput({ arguments: args })
          .then(() => bridge.sendToolResult(result))
          .then(resolve, reject);
      };
      void bridge.connect(sandboxTransport(target, url.origin)).then(() => {
        iframe.src = url.href;
      }, reject);
    });
    return {
      close,
      showResult: (value: CallToolResult) => bridge.sendToolResult(value),
    };
  } catch (error) {
    close();
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}
