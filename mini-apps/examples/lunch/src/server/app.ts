import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { defineLunchApp } from "./lunch-app.ts";
import { SqliteCartStore } from "./sqlite-cart.ts";

import { PickupStore } from "../pickup/store.ts";
import { pickupFeature } from "../pickup/feature.ts";

export function previewOrigin(): URL {
  const url = new URL(
    process.env.WAND_LUNCH_PREVIEW_ORIGIN ?? "http://127.0.0.1:3000",
  );
  if (
    url.origin !== url.href.slice(0, -1) ||
    url.hostname !== "127.0.0.1" ||
    url.protocol !== "http:"
  ) {
    throw new Error(
      "The lunch test host requires a local HTTP origin on 127.0.0.1.",
    );
  }
  return url;
}

const databasePath = resolve(
  /* turbopackIgnore: true */ process.env.WAND_LUNCH_DB ?? ".wand/lunch.sqlite",
);
export const lunch = defineLunchApp(
  new SqliteCartStore(databasePath),
  () => readFile(resolve(".wand/widget/index.html"), "utf8"),
  pickupFeature(new PickupStore(databasePath), () =>
    readFile(resolve(".wand/pickups/index.html"), "utf8"),
  ),
);
