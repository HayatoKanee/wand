import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { validateProfile } from "@wand/sdk";
import { pickupActions, pickupState } from "../src/pickup/contract.ts";

// The import order matters. The real routes read their configuration at startup.
const token = randomBytes(32).toString("base64url");
process.env.WAND_LUNCH_DB = ":memory:";
process.env.WAND_LUNCH_IDENTITIES = JSON.stringify([
  {
    id: "installation-check",
    token,
    permissions: ["pickup:read", "pickup:select", "pickup:reschedule"],
  },
]);
const { POST } = await import("../app/api/mcp/route.ts");
const { GET } = await import("../app/api/profile/route.ts");
const profile = validateProfile(await GET().json());
const client = new Client({ name: "wand-install-check", version: "1.0.0" });
const endpoint = new URL("http://127.0.0.1/api/mcp");
// Route the real MCP HTTP client directly to the handler. No port or external account is needed.
const transport = new StreamableHTTPClientTransport(endpoint, {
  requestInit: { headers: { authorization: `Bearer ${token}` } },
  fetch: (url, init) => POST(new Request(url, init)),
});

async function read(taskId?: string) {
  const result = await client.callTool({
    name: pickupActions.open,
    arguments: taskId ? { taskId } : {},
  });
  assert.ok(!result.isError, "Opening the task failed.");
  const state = pickupState.parse(result.structuredContent);
  assert.ok(
    result.content.some(
      (part) => part.type === "text" && part.text.includes(state.taskId),
    ),
    "Missing text fallback.",
  );
  return state;
}

try {
  assert.equal(
    (await POST(new Request(endpoint, { method: "POST" }))).status,
    401,
  );
  await client.connect(transport);
  const { tools } = await client.listTools();
  assert.deepEqual(
    tools.map((tool) => tool.name).sort(),
    Object.keys(profile.actions).sort(),
  );
  for (const entry of Object.values(profile.entries)) {
    const ui = tools.find((tool) => tool.name === entry.launch)?._meta?.ui;
    assert.ok(
      ui && typeof ui === "object" && "resourceUri" in ui,
      `Missing resource for ${entry.launch}.`,
    );
    const uri = ui.resourceUri;
    assert.ok(typeof uri === "string" && uri.startsWith("ui://"));
    const { contents } = await client.readResource({ uri });
    assert.ok(
      contents.some(
        (item) =>
          item.uri === uri &&
          item.mimeType === "text/html;profile=mcp-app" &&
          "text" in item &&
          typeof item.text === "string" &&
          item.text.includes("<script"),
      ),
      `Unable to load the built view for ${entry.launch}.`,
    );
  }
  console.log(
    `Verified ${tools.length} MCP tools and ${Object.keys(profile.entries).length} entries.`,
  );
  const initial = await read();
  const { taskId, revision } = initial;
  const reservationId = initial.reservations[1]!.id;
  const select = {
    name: pickupActions.select,
    arguments: { taskId, revision, reservationId, operationId: randomUUID() },
  };
  const saved = pickupState.parse(
    (await client.callTool(select)).structuredContent,
  );
  assert.equal(saved.selectedId, reservationId);
  assert.equal(saved.revision, revision + 1);
  assert.deepEqual(saved.reservations, initial.reservations);
  const resumed = await read(taskId);
  assert.deepEqual(resumed, saved);
  const move = {
    name: pickupActions.reschedule,
    arguments: {
      taskId,
      reservationId: resumed.selectedId,
      revision: resumed.revision,
      operationId: randomUUID(),
      time: "13:00",
    },
  };
  const moved = pickupState.parse(
    (await client.callTool(move)).structuredContent,
  );
  assert.deepEqual(moved, {
    ...saved,
    revision: saved.revision + 1,
    reservations: saved.reservations.map((item) =>
      item.id === reservationId ? { ...item, time: "13:00" } : item,
    ),
  });
  // An old receipt may arrive after the task has advanced. Replaying either
  // request must recover its original receipt and leave the latest state intact.
  assert.deepEqual((await client.callTool(select)).structuredContent, saved);
  assert.deepEqual((await client.callTool(move)).structuredContent, moved);
  assert.deepEqual(await read(taskId), moved);
  console.log(
    "Passed pickup selection, rescheduling, retry, text fallback and resume in memory.",
  );
} finally {
  await client.close();
}
