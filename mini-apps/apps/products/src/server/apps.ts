import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createBearerAuthenticator } from "@wand/sdk/bearer";
import { createMcpHandlerForApp } from "@wand/sdk/mcp";
import { z } from "zod";
import { defineMyfate } from "./myfate.ts";
import { defineJjskin } from "./jjskin.ts";
import { productOrigin } from "./product-api.ts";
import { CatalogSearches } from "./catalog-searches.ts";

const store = new CatalogSearches(
  resolve(
    /* turbopackIgnore: true */ process.env.WAND_PRODUCT_DB ??
      ".wand/selections.sqlite",
  ),
);
const tokens = z
  .record(z.string().min(1), z.string().regex(/^jjskin_[A-Za-z0-9_-]{43}$/))
  .parse(JSON.parse(process.env.WAND_JJSKIN_TOKENS ?? "{}"));
const authenticate = createBearerAuthenticator(
  JSON.parse(process.env.WAND_PRODUCT_IDENTITIES ?? "[]"),
);
export const previewOrigin = new URL(
  process.env.WAND_PRODUCT_PREVIEW_ORIGIN ?? "http://127.0.0.1:3100",
);
if (
  previewOrigin.protocol !== "http:" ||
  previewOrigin.hostname !== "127.0.0.1" ||
  previewOrigin.href !== previewOrigin.origin + "/"
) {
  throw new Error("Configure a local HTTP preview on 127.0.0.1.");
}

const apps = {
  myfate: defineMyfate(() =>
    readFile(resolve(".wand/myfate/index.html"), "utf8"),
  ),
  jjskin: defineJjskin(
    store,
    productOrigin(process.env.WAND_JJSKIN_ORIGIN ?? "https://jjskin.com"),
    new Map(Object.entries(tokens)),
    () => readFile(resolve(".wand/jjskin/index.html"), "utf8"),
  ),
};

export const products = new Map(
  Object.entries(apps).map(([slug, app]) => [
    slug,
    {
      profile: app.profile,
      publicAccess: slug === "myfate",
      handle: createMcpHandlerForApp(app, {
        authenticate:
          slug === "myfate"
            ? () => ({ id: "public-reader", permissions: ["knowledge:read"] })
            : authenticate,
        allowedOrigins: [previewOrigin.origin],
      }),
    },
  ]),
);
