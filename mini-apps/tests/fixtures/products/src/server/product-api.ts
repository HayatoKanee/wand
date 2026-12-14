import { ActionError } from "@wand/sdk";
import { z } from "zod";
import { catalogItem, catalogLimit } from "../contract.ts";

export function productOrigin(value: string): URL {
  const url = new URL(value);
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (
    url.href !== url.origin + "/" ||
    (url.protocol !== "https:" && !(loopback && url.protocol === "http:"))
  ) {
    throw new Error("Use an HTTPS product origin or a loopback HTTP origin.");
  }
  return url;
}

async function getJson(
  url: URL,
  product: string,
  token?: string,
): Promise<unknown> {
  const result = await fetch(url, {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
    headers: token
      ? { Accept: "application/json", Authorization: "Bearer " + token }
      : { Accept: "application/json" },
  });
  if (result.status === 401 || result.status === 403)
    throw new ActionError(
      product + " declined access. Check the product credential on the server.",
    );
  if (result.status === 429)
    throw new ActionError(
      product + " reached its request limit. Try again later.",
    );
  if (!result.ok)
    throw new ActionError(product + " could not complete this lookup.");
  return result.json();
}

const itemPage = z.object({
  success: z.literal(true),
  data: z.array(catalogItem).max(catalogLimit),
  pagination: z.object({ totalCount: z.int().nonnegative() }),
});

export async function readCatalog(
  origin: URL,
  token: string | undefined,
  search: string,
) {
  if (!token)
    throw new ActionError(
      "Configure a JJSKIN developer token for this account on the server.",
    );
  const url = new URL("/api/v1/items", origin);
  url.searchParams.set("availableOnly", "true");
  url.searchParams.set("limit", String(catalogLimit));
  if (search) url.searchParams.set("search", search);
  const page = itemPage.parse(await getJson(url, "JJSKIN", token));
  return { items: page.data, total: page.pagination.totalCount };
}
