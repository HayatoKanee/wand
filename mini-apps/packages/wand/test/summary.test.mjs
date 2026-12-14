import assert from "node:assert/strict";
import { test } from "node:test";
import { defineApp } from "../dist/index.js";
import { defineSummary } from "../dist/summary.js";

const feature = {
  name: "orders",
  title: "Orders",
  permission: "orders:read",
};
const customer = { id: "alex", permissions: ["orders:read"] };

test("a summary is an ordinary feature with a text read and a refreshable view", async () => {
  const seen = [];
  const data = { summary: "Arriving today", details: "Order 42" };
  const orders = defineSummary({
    ...feature,
    read: async (actor) => {
      seen.push(actor.id);
      return data;
    },
  });
  const app = defineApp({
    id: "shop.example",
    title: "Shop",
    version: "1.0.0",
    features: [orders],
  });
  const entry = app.profile.entries.orders;
  assert.equal(entry.launch, "open_orders");
  assert.equal(entry.state.resume, "read_orders");
  assert.deepEqual(entry.actions, ["open_orders", "read_orders"]);
  assert.match(app.profile.actions.open_orders.description, /read_orders/);
  assert.match(
    app.profile.actions.read_orders.description,
    /signed-in account/,
  );
  for (const name of entry.actions) {
    assert.equal(app.profile.actions[name].effect, "read");
    await assert.rejects(
      app.actions[name].invoke({ ...customer, permissions: [] }, {}),
      /not authorized/,
    );
    await assert.rejects(
      app.actions[name].invoke(customer, { id: "casey" }),
      /Invalid action input/,
    );
    const result = await app.actions[name].invoke(customer, {});
    assert.deepEqual(result, { data, text: "Arriving today\nOrder 42" });
  }
  assert.deepEqual(seen, ["alex", "alex"]);
  const html = await app.views.orders.readHtml();
  assert.match(html, /data-read="read_orders"/);
  assert.doesNotMatch(
    html,
    /Order 42|Arriving today|__WAND_READ__|<script[^>]*\bsrc=/,
  );
});

test("summary fields are explicit and the read tool name is constrained", async () => {
  const read = () => ({ summary: "ok" });
  for (const name of ["", "../orders", '"invalid"', "a".repeat(60)])
    assert.throws(
      () => defineSummary({ ...feature, name, read }),
      /feature key/,
    );
  for (const data of [
    { summary: "  " },
    { summary: "ok", internal: true },
    { summary: "ok", details: 42 },
  ]) {
    const { actions } = defineSummary({ ...feature, read: () => data });
    await assert.rejects(actions.read_orders.invoke(customer, {}));
  }
});
