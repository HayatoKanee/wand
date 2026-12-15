import assert from "node:assert/strict";
import { test } from "node:test";
import {
  Client,
  InMemoryTransport,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { defineAction, defineApp } from "../dist/index.js";
import { createMcpHandlerForApp, registerWandApp } from "../dist/mcp.js";
import { defineModel } from "../dist/model.js";
import { testModel } from "../../../tests/fixtures/model.mjs";

const owner = { id: "alex", permissions: ["account:read"] };
const uri = "ui://shop.account/account.html";

function account(readHtml = () => "<main>Account</main>") {
  const read = defineAction({
    description: "Get the signed-in account.",
    effect: "read",
    permission: "account:read",
    input: z.strictObject({}),
    output: z.strictObject({ account: z.string() }),
    run: (actor) => ({ account: actor.id }),
    summarize: ({ account }) => account,
  });
  return defineApp({
    id: "shop.account",
    title: "Accounts",
    version: "1.0.0",
    instructions: "Use read_account for a text answer.",
    actions: {
      open_account: { ...read, visibility: "model" },
      read_account: read,
      refresh_account: { ...read, visibility: "app" },
    },
    views: { account: { title: "Account", readHtml } },
    entries: {
      account: {
        title: "Account",
        launch: "open_account",
        resume: "read_account",
        view: "account",
        actions: ["open_account", "read_account", "refresh_account"],
      },
    },
  });
}

function catalog() {
  const server = new McpServer(
    { name: "existing", version: "1.0.0" },
    { instructions: "Always use the original product IDs." },
  );
  server.registerTool("catalog_version", {}, async () => ({
    content: [{ type: "text", text: "1" }],
  }));
  return server;
}

async function connect(t, server) {
  const pair = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1" });
  t.after(async () => {
    await client.close();
    await server.close();
  });
  await server.connect(pair[0]);
  await client.connect(pair[1]);
  return client;
}

function call(client, name = "read_account", args = {}) {
  return client.callTool({ name, arguments: args });
}

async function checkOriginal(client) {
  assert.equal(client.getServerVersion().name, "existing");
  assert.equal(
    client.getInstructions(),
    "Always use the original product IDs.",
  );
  assert.deepEqual((await call(client, "catalog_version")).content, [
    { type: "text", text: "1" },
  ]);
}

test("the Node adapter returns the full 4 MiB encoded model only on a view read", async (t) => {
  const glb = testModel();
  assert.equal(glb.length, 4 * 1024 * 1024);
  const taskId = crypto.randomUUID();
  const model = defineModel({
    name: "design",
    title: "Design",
    permission: "account:read",
    read: () => ({ taskId, revision: 0, summary: "Two parts" }),
    load: () => glb,
  });
  const app = defineApp({
    id: "studio.design",
    title: "Studio",
    version: "1.0.0",
    features: [model],
  });
  const server = catalog();
  registerWandApp(server, app, () => owner);
  const client = await connect(t, server);
  const opened = await call(client, "open_design");
  assert.equal(opened.structuredContent.taskId, taskId);
  assert.ok(!("glb" in opened.structuredContent));
  const result = await call(client, "load_design", { taskId, revision: 0 });
  assert.ok(result.structuredContent?.glb === glb);
});

test("HTTP rejects failed and malformed authentication before dispatch", async () => {
  const request = new Request("https://shop.example/mcp", { method: "POST" });
  for (const authenticate of [
    () => ({ ...owner, id: " " }),
    () => ({ ...owner, permissions: "account:read" }),
    () => ({ ...owner, permissions: [null] }),
    async () => {
      throw new Error("private identity provider diagnostic");
    },
  ]) {
    const response = await createMcpHandlerForApp(account(), { authenticate })(
      request,
    );
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(await response.text(), "Authentication required.");
  }
});

test("registration reuses the HTTP catalog, preserves the server and unmounts only its own entries", async (t) => {
  const app = account();
  const server = catalog();
  const remove = registerWandApp(server, app, () => owner);
  const client = await connect(t, server);
  const handle = createMcpHandlerForApp(app, { authenticate: () => owner });
  const http = new Client({ name: "http", version: "1" });
  t.after(() => http.close());
  await http.connect(
    new StreamableHTTPClientTransport(new URL("https://example.test/mcp"), {
      fetch: (url, init) => handle(new Request(url, init)),
    }),
  );
  await checkOriginal(client);
  assert.equal(http.getInstructions(), app.instructions);
  // The in-memory transport preserves undefined fields omitted by JSON.
  const wire = (value) => JSON.parse(JSON.stringify(value));
  const { tools } = wire(await client.listTools());
  assert.deepEqual(
    tools.filter((tool) => tool.name !== "catalog_version"),
    (await http.listTools()).tools,
  );
  assert.deepEqual(
    wire(await client.listResources()),
    await http.listResources(),
  );
  assert.deepEqual(
    wire(await client.readResource({ uri })),
    await http.readResource({ uri }),
  );
  assert.deepEqual(wire(await call(client)), await call(http));
  assert.deepEqual(tools.find((t) => t.name === "open_account")._meta.ui, {
    resourceUri: uri,
    visibility: ["model"],
  });
  assert.deepEqual(
    tools.find((t) => t.name === "refresh_account")._meta.ui.visibility,
    ["app"],
  );
  assert.throws(
    () => registerWandApp(server, app, () => owner),
    /before connecting/,
  );
  remove();
  remove();
  assert.deepEqual(
    (await client.listTools()).tools.map((tool) => tool.name),
    ["catalog_version"],
  );
  assert.deepEqual((await client.listResources()).resources, []);
  await checkOriginal(client);
});

test("a shared server resolves identity again on every action and HTML read", async (t) => {
  const server = catalog();
  let user = owner;
  let reads = 0;
  let calls = 0;
  const app = account(() => {
    reads++;
    return "<main>Account</main>";
  });
  registerWandApp(server, app, async (context) => {
    assert.ok(context);
    calls++;
    if (user === undefined) throw new Error("private identity diagnostics");
    return user;
  });
  const client = await connect(t, server);
  assert.deepEqual((await call(client)).structuredContent, { account: "alex" });
  await client.readResource({ uri });
  user = { ...owner, id: "casey" };
  assert.deepEqual((await call(client)).structuredContent, {
    account: "casey",
  });
  user = { id: "alex", permissions: [] };
  assert.equal((await call(client)).isError, true);
  for (const denied of [
    null,
    undefined,
    { id: "", permissions: [] },
    { id: "malformed", permissions: "account:read" },
  ]) {
    user = denied;
    const result = await call(client);
    assert.equal(result.isError, true);
    assert.deepEqual(result.content, [
      { type: "text", text: "Authentication required." },
    ]);
    await assert.rejects(
      client.readResource({ uri }),
      /Authentication required/,
    );
  }
  assert.equal(reads, 1);
  assert.equal(calls, 12);
  await checkOriginal(client);
});

test("a late tool conflict rolls back earlier tools and views, even after a previous unmount", async (t) => {
  const server = catalog();
  const app = account();
  const remove = registerWandApp(server, app, () => owner);
  remove();
  server.registerTool("refresh_account", {}, async () => ({
    content: [{ type: "text", text: "original" }],
  }));
  assert.throws(
    () => registerWandApp(server, app, () => owner),
    /refresh_account.*already registered/,
  );
  remove();
  const client = await connect(t, server);
  assert.deepEqual(
    (await client.listTools()).tools.map((t) => t.name),
    ["catalog_version", "refresh_account"],
  );
  assert.deepEqual((await client.listResources()).resources, []);
  assert.equal(
    (await call(client, "refresh_account")).content[0].text,
    "original",
  );
  await checkOriginal(client);
});

test("an existing resource at the same URI survives a refused registration", async (t) => {
  const server = catalog();
  server.registerResource("original", uri, {}, async () => ({
    contents: [{ uri, text: "preserved" }],
  }));
  assert.throws(
    () => registerWandApp(server, account(), () => owner),
    /already registered/,
  );
  const client = await connect(t, server);
  assert.deepEqual(
    (await client.listTools()).tools.map((t) => t.name),
    ["catalog_version"],
  );
  assert.equal(
    (await client.readResource({ uri })).contents[0].text,
    "preserved",
  );
  await checkOriginal(client);
});

test("view failures keep server diagnostics private", async (t) => {
  const server = catalog();
  const app = account(() => {
    throw new Error("private asset location");
  });
  registerWandApp(server, app, () => owner);
  const client = await connect(t, server);
  await assert.rejects(client.readResource({ uri }), (error) => {
    assert.match(error.message, /view could not be loaded/);
    assert.doesNotMatch(error.message, /private asset location/);
    return true;
  });
  assert.equal((await call(client)).structuredContent.account, "alex");
});
