import { defineAction, defineApp } from "@wand/sdk";
import { z } from "zod";
import {
  catalogActions,
  catalogResult,
  editFields,
  revision,
  search,
  usd,
} from "../contract.ts";
import { readCatalog } from "./product-api.ts";
import type { CatalogSearches } from "./catalog-searches.ts";

export function defineJjskin(
  store: CatalogSearches,
  origin: URL,
  tokens: ReadonlyMap<string, string>,
  readHtml: () => Promise<string>,
) {
  return defineApp({
    id: "com.jjskin.catalog",
    version: "0.1.0",
    title: "JJSKIN catalog",
    views: { catalog: { title: "Skin catalog", readHtml } },
    entries: {
      catalog: {
        title: "Browse skins",
        launch: catalogActions.open,
        resume: catalogActions.open,
        view: "catalog",
        actions: Object.values(catalogActions),
      },
    },
    actions: {
      [catalogActions.open]: defineAction({
        description:
          "Search available skins using this account’s saved search and JJSKIN Developer API access. Returns catalog display prices and active listing counts.",
        effect: "read",
        permission: "jjskin:read",
        input: z.strictObject({}),
        output: catalogResult,
        async run(actor) {
          const selected = store.read(actor.id) ?? { value: "", revision: 0 };
          return {
            revision: selected.revision,
            search: selected.value,
            ...(await readCatalog(
              origin,
              tokens.get(actor.id),
              selected.value,
            )),
          };
        },
        summarize: ({ items, total }) =>
          items.length
            ? `${total} matching skins. ${items.map((item) => item.marketHashName + " · " + (item.displayPrice === null ? "price unavailable" : usd(item.displayPrice))).join("\n")}`
            : "No available skins match this search.",
      }),
      [catalogActions.select]: defineAction({
        description:
          "Save a catalog search for this account. Use the current revision and a new operation UUID. An empty search browses all available skins.",
        effect: "write",
        permission: "jjskin:select",
        input: z.strictObject({ search, ...editFields }),
        output: z.strictObject({ search, revision }),
        run(actor, input) {
          const saved = store.save(actor.id, { ...input, value: input.search });
          return { search: saved.value, revision: saved.revision };
        },
        summarize: ({ search }) =>
          search
            ? `Saved catalog search “${search}”.`
            : "Saved the full catalog as your search.",
      }),
    },
  });
}
