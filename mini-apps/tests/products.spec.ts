import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import {
  catalogResult,
  knowledgeMatches,
  knowledgeSection,
} from "../apps/products/src/contract.ts";

async function connect(url: URL, token?: string) {
  const client = new Client({ name: "wand-product-reader", version: "0.1.0" });
  await client.connect(
    new StreamableHTTPClientTransport(
      url,
      token
        ? { requestInit: { headers: { Authorization: `Bearer ${token}` } } }
        : {},
    ),
  );
  return client;
}

test("a person and a text-only assistant can find and cite the same free MYFATE section", async ({
  page,
  request,
  baseURL,
}) => {
  const html = await (await request.get("/myfate")).text();
  expect(html).toContain('href="https://docs.myfate.org/basics/wuxing/"');
  const feed = await (await request.get("/myfate/knowledge.json")).json();
  expect(
    feed.articles.some((a: { id: string }) => a.id === "basics/wuxing"),
  ).toBe(true);
  const client = await connect(new URL("/myfate/mcp", baseURL));
  try {
    expect((await client.listTools()).tools.map((t) => t.name).sort()).toEqual([
      "read_knowledge",
      "search_knowledge",
    ]);
    const result = await client.callTool({
      name: "search_knowledge",
      arguments: { query: "五行怎样相生" },
    });
    const hit = knowledgeMatches.parse(result.structuredContent).matches[0]!;
    const answer = await client.callTool({
      name: "read_knowledge",
      arguments: { id: hit.id, anchor: hit.anchor },
    });
    expect(knowledgeSection.parse(answer.structuredContent).markdown).toContain(
      "木生火",
    );
    expect(answer.content).toContainEqual({
      type: "text",
      text: expect.stringContaining(hit.url),
    });
    expect(
      (
        await client.callTool({
          name: "read_knowledge",
          arguments: { id: "private/reports" },
        })
      ).isError,
    ).toBe(true);

    await page.goto("/myfate");
    await expect(page.getByLabel("Local access token")).toHaveCount(0);
    await page.getByRole("button", { name: "查找命理知识" }).click();
    const view = page.frameLocator("iframe").frameLocator("iframe");
    await view.getByLabel("搜索公开知识").fill("五行怎样相生");
    await view.getByRole("button", { name: "搜索", exact: true }).click();
    await view
      .getByRole("button", { name: "五行基础 · 五行怎样相生？", exact: true })
      .click();
    await expect(view.getByLabel("原文链接")).toHaveValue(hit.url);
    await expect(view.locator("article")).toContainText("木生火");
    await page.getByText("Inspect and call actions").click();
    await page.getByLabel("Agent action").selectOption("read_knowledge");
    await page
      .getByRole("textbox", { name: "Arguments", exact: true })
      .fill(JSON.stringify({ id: "fortune/dayun" }));
    await page.getByRole("button", { name: "Call as agent" }).click();
    await expect(view.getByLabel("原文链接")).toHaveValue(
      "https://docs.myfate.org/fortune/dayun/",
    );
    await page.getByLabel("Entry point").selectOption("article");
    await page
      .getByRole("textbox", { name: /Launch arguments/ })
      .fill(JSON.stringify({ id: hit.id, anchor: hit.anchor }));
    await page.getByRole("button", { name: "Reopen view" }).click();
    await expect(view.getByLabel("原文链接")).toHaveValue(hit.url);
    expect((await request.get("/unknown/profile")).status()).toBe(404);
    expect(
      (
        await request.post("/myfate/mcp", {
          headers: { Origin: "https://unrelated.example" },
          data: {},
        })
      ).status(),
    ).toBe(403);
  } finally {
    await client.close();
  }
});

test("JJSKIN uses the server credential and scopes a saved catalog search to its owner", async ({
  page,
  request,
  baseURL,
}) => {
  const token = process.env.WAND_TEST_TOKEN!;
  expect((await request.post("/jjskin/mcp", { data: {} })).status()).toBe(401);
  await page.goto("/jjskin");
  await page.getByLabel("Local access token").fill(token);
  await page.getByRole("button", { name: "Browse skins" }).click();
  const view = page.frameLocator("iframe").frameLocator("iframe");
  await expect(view.getByText("Showing 2 of 2 matching skins")).toBeVisible();
  await expect(view.getByText("Unavailable")).toBeVisible();
  await view.getByLabel("Skin name").fill("Asiimov");
  await view.getByRole("button", { name: "Search", exact: true }).click();
  await expect(view.getByText("Showing 1 of 1 matching skins")).toBeVisible();
  await expect(view.getByText("$24.90", { exact: true })).toBeVisible();
  const url = new URL("/jjskin/mcp", baseURL);
  const owner = await connect(url, token);
  const other = await connect(url, process.env.WAND_TEST_OTHER_TOKEN);
  const reader = await connect(url, process.env.WAND_TEST_READER_TOKEN);
  try {
    const state = async (client: Client) =>
      catalogResult.parse(
        (await client.callTool({ name: "open_catalog", arguments: {} }))
          .structuredContent,
      );
    expect((await state(owner)).search).toBe("Asiimov");
    expect((await state(other)).search).toBe("");
    const edit = { search: "Fade", revision: 1, operationId: randomUUID() };
    const call = { name: "save_catalog_search", arguments: edit };
    expect((await reader.callTool(call)).isError).toBe(true);
    await page.getByText("Inspect and call actions").click();
    await page.getByLabel("Agent action").selectOption(call.name);
    await page
      .getByRole("textbox", { name: "Arguments", exact: true })
      .fill(JSON.stringify(edit));
    await page.getByRole("button", { name: "Call as agent" }).click();
    await expect(view.getByLabel("Skin name")).toHaveValue("Fade");
    expect((await owner.callTool(call)).structuredContent).toEqual({
      search: "Fade",
      revision: 2,
    });
    await page.getByRole("button", { name: "Reopen view" }).click();
    await expect(view.getByLabel("Skin name")).toHaveValue("Fade");
    expect((await state(other)).revision).toBe(0);
  } finally {
    await Promise.all([owner.close(), other.close(), reader.close()]);
  }
});
