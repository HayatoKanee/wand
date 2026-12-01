import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { CatalogSearches } from "../src/server/catalog-searches.ts";
import { defineJjskin } from "../src/server/jjskin.ts";
import { productOrigin } from "../src/server/product-api.ts";

test("an owner's search survives restart and replays its original receipt after an intervening edit", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wand-search-"));
  const path = join(dir, "state.sqlite");
  const first = new CatalogSearches(path);
  const again = new CatalogSearches(path);
  try {
    const edit = { value: "Asiimov", revision: 0, operationId: randomUUID() };
    const receipt = first.save("a", edit);
    first.close();
    assert.deepEqual(again.read("a"), receipt);
    assert.equal(again.read("b"), undefined);
    again.save("a", { value: "Fade", revision: 1, operationId: randomUUID() });
    assert.deepEqual(again.save("a", edit), receipt);
    assert.throws(() => again.save("a", { ...edit, value: "Fade" }));
    assert.throws(() =>
      again.save("a", { ...edit, operationId: randomUUID() }),
    );
    assert.equal(again.read("a")?.revision, 2);
    assert.deepEqual(again.save("b", edit), receipt);

    const app = defineJjskin(
      again,
      new URL("https://jjskin.com"),
      new Map(),
      async () => "",
    );
    const reader = { id: "a", permissions: ["jjskin:read"] };
    await assert.rejects(
      app.actions.open_catalog!.invoke(reader, {}),
      /developer token/,
    );
    await assert.rejects(
      app.actions.save_catalog_search!.invoke(reader, {
        search: "",
        revision: 2,
        operationId: randomUUID(),
      }),
      /not authorized/,
    );
  } finally {
    first.close();
    again.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("server credentials are scoped to an HTTPS origin or a loopback service", () => {
  for (const origin of [
    "http://example.org",
    "https://user:pass@jjskin.com",
    "https://jjskin.com/untrusted",
    "https://jjskin.com/?destination=elsewhere",
  ]) {
    assert.throws(() => productOrigin(origin));
  }
  assert.equal(
    productOrigin("https://jjskin.com").origin,
    "https://jjskin.com",
  );
  assert.equal(productOrigin("http://127.0.0.1:3100").port, "3100");
});
