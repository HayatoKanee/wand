import { randomBytes } from "node:crypto";
import { createServer as createHttpServer } from "node:http";
import assert from "node:assert/strict";

export async function startCatalog() {
  const developerTokens = Object.fromEntries(
    ["alice", "bob"].map((id) => [
      id,
      "jjskin_" + randomBytes(32).toString("base64url"),
    ]),
  );
  const seen = new Set();
  const catalog = createHttpServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (
      req.method !== "GET" ||
      url.pathname !== "/api/v1/items" ||
      url.searchParams.get("availableOnly") !== "true" ||
      url.searchParams.get("limit") !== "12"
    ) {
      res.writeHead(400).end();
      return;
    }
    const account = Object.keys(developerTokens).find(
      (id) => req.headers.authorization === "Bearer " + developerTokens[id],
    );
    if (!account) {
      res.writeHead(401).end();
      return;
    }
    seen.add(account);
    const items = [
      {
        id: "item-1",
        marketHashName: "AK-47 | Asiimov (Field-Tested)",
        activeListingCount: 3,
        displayPrice: 24.9,
      },
      {
        id: "item-2",
        marketHashName: "Glock-18 | Fade (Factory New)",
        activeListingCount: 1,
        displayPrice: null,
      },
    ]
      .filter((item) =>
        item.marketHashName
          .toLowerCase()
          .includes((url.searchParams.get("search") ?? "").toLowerCase()),
      )
      .map((item) => ({
        ...item,
        name: item.marketHashName,
        baseName: item.marketHashName.split(" (")[0],
        weaponType: item.marketHashName.split(" |")[0],
        category: "Weapon",
        collection: null,
        rarity: null,
        exterior: item.marketHashName.split("(")[1].slice(0, -1),
        statTrak: false,
        souvenir: false,
        imageUrl: null,
        minFloat: null,
        itemType: "skin",
      }));
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        success: true,
        data: items,
        nextCursor: null,
        pagination: {
          page: 1,
          limit: 12,
          totalCount: items.length,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      }),
    );
  });
  await new Promise((resolve, reject) =>
    catalog.once("error", reject).listen(0, "127.0.0.1", resolve),
  );
  return {
    env: {
      WAND_JJSKIN_TOKENS: JSON.stringify(developerTokens),
      WAND_JJSKIN_ORIGIN: `http://127.0.0.1:${catalog.address().port}`,
    },
    verify() {
      assert.deepEqual(
        seen,
        new Set(Object.keys(developerTokens)),
        "The catalog must use each account's own developer credential.",
      );
      seen.clear();
    },
    close() {
      return new Promise((resolve, reject) =>
        catalog.close((error) => (error ? reject(error) : resolve())),
      );
    },
  };
}
