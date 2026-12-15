import assert from "node:assert/strict";
import {
  StreamableHTTPClientTransport,
  type Client,
} from "@modelcontextprotocol/client";
import { validateProfile } from "@wand/sdk";

// Discover the app from the running server. Never guess arguments or invoke
// product actions in a generic installation check.
export async function verifyCatalog(
  client: Client,
  endpoint: URL,
  token: string,
) {
  const profile = validateProfile(
    await (await fetch(new URL("/api/profile", endpoint))).json(),
  );
  assert.equal((await fetch(endpoint, { method: "POST" })).status, 401);
  assert.equal(
    (
      await fetch(endpoint, {
        method: "POST",
        headers: { Origin: "https://outside.invalid" },
      })
    ).status,
    403,
  );
  const transport = new StreamableHTTPClientTransport(endpoint, {
    requestInit: {
      redirect: "error",
      headers: { authorization: `Bearer ${token}` },
    },
  });
  await client.connect(transport);
  const { tools } = await client.listTools();
  assert.deepEqual(
    tools.map((tool) => tool.name).sort(),
    Object.keys(profile.actions).sort(),
  );
  const views = new Map<string, string>();
  for (const entry of Object.values(profile.entries)) {
    const ui = tools.find((tool) => tool.name === entry.launch)?._meta?.ui;
    assert.ok(
      ui && typeof ui === "object" && "resourceUri" in ui,
      `Missing resource for ${entry.launch}.`,
    );
    const uri = ui.resourceUri;
    assert.ok(typeof uri === "string" && uri.startsWith("ui://"));
    const { contents } = await client.readResource({ uri });
    const view = contents.find(
      (item) =>
        item.uri === uri && item.mimeType === "text/html;profile=mcp-app",
    );
    assert.ok(
      view &&
        "text" in view &&
        typeof view.text === "string" &&
        view.text.trim(),
      `Unable to load the built view for ${entry.launch}.`,
    );
    views.set(entry.launch, view.text);
  }
  const count = Object.keys(profile.entries).length;
  console.log(
    `Verified ${tools.length} MCP tools and ${count} ${count === 1 ? "entry" : "entries"}.`,
  );
  return { profile, tools, views };
}
