import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Client } from "@modelcontextprotocol/client";
import { connect, createHost } from "./host.ts";
import {
  catalogResult,
  knowledgeMatches,
  knowledgeSection,
} from "./fixtures/products/src/contract.ts";

test("a person and a text-only assistant can find and cite the same free MYFATE section", async ({
  page,
  request,
  baseURL,
}) => {
  const url = new URL("/myfate/mcp", baseURL);
  const host = await createHost(page, url);
  const widget = await connect(url, undefined, true);
  const feed = await (await request.get("/myfate/knowledge.json")).json();
  expect(
    feed.articles.some((a: { id: string }) => a.id === "basics/wuxing"),
  ).toBe(true);
  const client = await connect(url);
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

    await host.open(widget, "knowledge");
    const view = host.frame;
    await view.getByLabel("搜索公开知识").fill("五行怎样相生");
    await view.getByRole("button", { name: "搜索", exact: true }).click();
    await view
      .getByRole("button", { name: "五行基础 · 五行怎样相生？", exact: true })
      .click();
    await expect(view.getByLabel("原文链接")).toHaveValue(hit.url);
    await expect(view.locator("article")).toContainText("木生火");
    await host.deliver(
      await client.callTool({
        name: "read_knowledge",
        arguments: { id: "fortune/dayun" },
      }),
    );
    await expect(view.getByLabel("原文链接")).toHaveValue(
      "https://docs.myfate.org/fortune/dayun/",
    );
    await host.open(widget, "article", { id: hit.id, anchor: hit.anchor });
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
    await Promise.all([client.close(), widget.close()]);
  }
});

test("JJSKIN uses the server credential and scopes a saved catalog search to its owner", async ({
  page,
  request,
  baseURL,
}) => {
  const token = process.env.WAND_TEST_TOKEN!;
  expect((await request.post("/jjskin/mcp", { data: {} })).status()).toBe(401);
  const url = new URL("/jjskin/mcp", baseURL);
  const host = await createHost(page, url);
  const widget = await connect(url, token, true);
  const owner = await connect(url, token);
  const other = await connect(url, process.env.WAND_TEST_OTHER_TOKEN);
  const reader = await connect(url, process.env.WAND_TEST_READER_TOKEN);
  try {
    await host.open(widget, "catalog");
    const view = host.frame;
    await expect(view.getByText("Showing 2 of 2 matching skins")).toBeVisible();
    await expect(view.getByText("Unavailable")).toBeVisible();
    await view.getByLabel("Skin name").fill("Asiimov");
    await view.getByRole("button", { name: "Search", exact: true }).click();
    await expect(view.getByText("Showing 1 of 1 matching skins")).toBeVisible();
    await expect(view.getByText("$24.90", { exact: true })).toBeVisible();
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
    const receipt = await owner.callTool(call);
    expect(receipt.structuredContent).toEqual({ search: "Fade", revision: 2 });
    // Writes return a receipt. The resume action projects the full view state.
    await host.resume(owner, "catalog");
    await expect(view.getByLabel("Skin name")).toHaveValue("Fade");
    expect((await owner.callTool(call)).structuredContent).toEqual(
      receipt.structuredContent,
    );
    await host.open(widget, "catalog");
    await expect(view.getByLabel("Skin name")).toHaveValue("Fade");
    expect((await state(other)).revision).toBe(0);
  } finally {
    await Promise.all([
      widget.close(),
      owner.close(),
      other.close(),
      reader.close(),
    ]);
  }
});

test("fixture servers only expose product endpoints", async ({ request }) => {
  for (const path of ["/", "/myfate", "/jjskin", "/sandbox"])
    expect((await request.get(path)).status(), path).toBe(404);
});
