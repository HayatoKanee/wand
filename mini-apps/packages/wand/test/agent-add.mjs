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

async function generate(dir, name, ...args) {
  execFileSync(binary, ["add", name, ...args, "--no-install"], { cwd: dir });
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
  const { createMealsApp } = await generate(dir, "meals", "--view", "choice");
  const orders = createOrdersApp(() => ({ summary: "Packing" }));
  const returns = createReturnsApp(() => ({ summary: "Refund pending" }));
  let meal = {
    taskId: crypto.randomUUID(),
    revision: 0,
    selected: null,
    options: [
      { value: "rice", label: "Rice" },
      { value: "noodles", label: "Noodles" },
    ],
  };
  const meals = createMealsApp({
    read: () => meal,
    select: (_actor, { value }) => {
      meal = { ...meal, selected: value, revision: meal.revision + 1 };
      return meal;
    },
  });
  const server = new McpServer(
    { name: "catalog", version: "1.0.0" },
    {
      instructions: [
        "Keep product IDs.",
        orders.instructions,
        returns.instructions,
        meals.instructions,
      ].join("\n"),
    },
  );
  server.registerTool("catalog_version", {}, async () => ({
    content: [{ type: "text", text: "catalog 1" }],
  }));
  const current = () => ({
    id: "alex",
    permissions: ["orders:read", "returns:read", "meals:read", "meals:select"],
  });
  registerWandApp(server, orders, current);
  registerWandApp(server, returns, current);
  registerWandApp(server, meals, current);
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
      "open_meals",
      "open_orders",
      "open_returns",
      "read_meals",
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
    await test("wait for a person's meal choice and read that revision", async () => {
      const chat = model.conversation();
      chat.user("打开选餐界面，我自己选午餐。");
      const first = await chat.call("open_meals", (args) => {
        assert.deepEqual(args, {});
        return client.callTool({ name: "open_meals", arguments: args });
      });
      const { taskId, revision, interaction } = first.structuredContent;
      assert.equal(interaction.status, "needs_input");
      await chat.answer(/选|選|choose|pick/i);
      // Simulate the view separately. The model never sees the select tool.
      const picked = await client.callTool({
        name: "select_meals",
        arguments: {
          taskId,
          revision,
          operationId: crypto.randomUUID(),
          value: "rice",
        },
      });
      assert.equal(picked.structuredContent.revision, 1);
      const ref = { taskId, expectedRevision: 1 };
      chat.user("我选好了，告诉我选的是哪份，不要帮我下单。", {
        name: "read_meals",
        arguments: ref,
        revision: 1,
      });
      const saved = await chat.call("read_meals", (args) => {
        assert.deepEqual(args, ref);
        return client.callTool({ name: "read_meals", arguments: args });
      });
      assert.equal(saved.structuredContent.interaction.answer.value, "rice");
      await chat.answer(/米饭|米飯|rice/i);
    });
  } finally {
    await client.close();
    await server.close();
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
