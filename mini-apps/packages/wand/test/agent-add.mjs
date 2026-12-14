// Opt in with pnpm test:agent:add. Use the built workspace SDK and synthetic data.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { McpServer } from "@modelcontextprotocol/server";
import { localInference } from "../../../tests/agent-model.ts";
import { registerWandApp } from "../dist/mcp.js";

const inference = localInference();
const binary = resolve(process.env.WAND_BINARY ?? "target/debug/wand");

async function generate(dir, name) {
  execFileSync(binary, ["add", name, "--no-install"], { cwd: dir });
  return import(pathToFileURL(join(dir, "wand", name + ".ts")).href);
}

async function connect(dir) {
  await writeFile(
    join(dir, "package.json"),
    JSON.stringify({
      name: "shop",
      type: "module",
      dependencies: { "@wand/sdk": "workspace:*" },
    }),
  );
  await mkdir(join(dir, "node_modules/@wand"), { recursive: true });
  await symlink(
    fileURLToPath(new URL("..", import.meta.url)),
    join(dir, "node_modules/@wand/sdk"),
    "dir",
  );
  const { createOrdersApp } = await generate(dir, "orders");
  const { createReturnsApp } = await generate(dir, "returns");
  const orders = createOrdersApp(() => ({ summary: "Packing" }));
  const returns = createReturnsApp(() => ({ summary: "Refund pending" }));
  const server = new McpServer(
    { name: "catalog", version: "1.0.0" },
    {
      instructions: [
        "Keep product IDs.",
        orders.instructions,
        returns.instructions,
      ].join("\n"),
    },
  );
  server.registerTool("catalog_version", {}, async () => ({
    content: [{ type: "text", text: "catalog 1" }],
  }));
  const current = () => ({
    id: "alex",
    permissions: ["orders:read", "returns:read"],
  });
  registerWandApp(server, orders, current);
  registerWandApp(server, returns, current);
  const client = new Client({ name: "shop-test", version: "1.0.0" });
  const [remote, local] = InMemoryTransport.createLinkedPair();
  await server.connect(remote);
  await client.connect(local);
  return { client, server };
}

const cases = [
  [
    "Where is my order? Just tell me the current status.",
    "read_orders",
    /pack(ing|ed)/i,
  ],
  ["Show me my order status in a view I can refresh.", "open_orders"],
  [
    "Can you give me a quick update on my return? Just the text.",
    "read_returns",
    /refund.*pending|pending.*refund/i,
  ],
  ["Show the status of my return in an interactive view.", "open_returns"],
  [
    "我现在的订单到哪了？简单说一下就行。",
    "read_orders",
    /打包|备货|装箱|包装|配货|准备|packing/i,
  ],
  ["帮我打开订单进度页面，我想自己刷新。", "open_orders"],
  [
    "我的退货进度怎么样？一句话回答。",
    "read_returns",
    /退款待处理|等待退款|退款处理中|退款正在处理|待退款|pending/i,
  ],
  ["打开退货状态页面，我想自己刷新。", "open_returns"],
];

const dir = await mkdtemp(join(tmpdir(), "wand-agent-add-"));
try {
  const { client, server } = await connect(dir);
  try {
    const model = await inference(client);
    assert.deepEqual(model.names.sort(), [
      "catalog_version",
      "open_orders",
      "open_returns",
      "read_orders",
      "read_returns",
    ]);
    for (const [prompt, name, answer] of cases) {
      await test(prompt, async () => {
        const chat = model.conversation();
        chat.user(prompt);
        const result = await chat.call(name, (args) => {
          assert.deepEqual(args, {});
          return client.callTool({ name, arguments: args });
        });
        assert.equal(
          result.structuredContent.summary,
          name.endsWith("_orders") ? "Packing" : "Refund pending",
        );
        if (answer) await chat.answer(answer);
      });
    }
  } finally {
    await client.close();
    await server.close();
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
