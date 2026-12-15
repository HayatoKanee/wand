import { test } from "node:test";
import { Client } from "@modelcontextprotocol/client";
import { verifyCatalog } from "../scripts/catalog.ts";
import { withTestServer } from "../scripts/server.ts";

test("the compiled app serves its declared tools and views", async () => {
  await withTestServer([], async (endpoint, token) => {
    const client = new Client({ name: "app-check", version: "1.0.0" });
    try {
      await verifyCatalog(client, endpoint, token);
    } finally {
      await client.close();
    }
  });
});
