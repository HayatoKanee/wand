import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { defineApp } from "@wand/sdk";
import { cartFeature } from "../cart/feature.ts";
import { pickupFeature } from "../pickup/feature.ts";
import { PickupStore } from "../pickup/store.ts";
import { SqliteCartStore } from "./sqlite-cart.ts";

const databasePath = resolve(
  /* turbopackIgnore: true */ process.env.WAND_LUNCH_DB ?? ".wand/lunch.sqlite",
);
const cart = cartFeature(new SqliteCartStore(databasePath), () =>
  readFile(resolve(".wand/widget/index.html"), "utf8"),
);
const pickups = pickupFeature(new PickupStore(databasePath), () =>
  readFile(resolve(".wand/pickups/index.html"), "utf8"),
);

export const lunch = defineApp({
  id: "example.lunch",
  title: "Lunch cart",
  version: "0.2.0",
  features: [cart, pickups],
});
