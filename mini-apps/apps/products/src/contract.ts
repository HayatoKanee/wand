import { z } from "zod";

export const revision = z.int().nonnegative();
export const editFields = { revision, operationId: z.uuidv4() };
export const search = z.string().trim().max(100);

export const knowledgeActions = {
  search: "search_knowledge",
  read: "read_knowledge",
} as const;
export const catalogActions = {
  open: "open_catalog",
  select: "save_catalog_search",
} as const;

// Project only the product facts that the view and assistant share.
export const chapterId = z.string().regex(/^[a-z][a-z0-9-]*\/[a-z][a-z0-9-]*$/);
export const sectionAnchor = z.string().max(240);
export const citation = z.strictObject({
  id: chapterId,
  title: z.string(),
  heading: z.string(),
  anchor: sectionAnchor,
  url: z.url({ protocol: /^https$/, hostname: /^docs\.myfate\.org$/ }),
});
export const knowledgeMatches = z.strictObject({
  query: z.string(),
  matches: z.array(citation.extend({ excerpt: z.string() })),
});
export const knowledgeSection = z.strictObject({
  source: citation,
  markdown: z.string(),
  sections: z.array(citation),
});

export const catalogLimit = 12;
export const catalogItem = z.object({
  id: z.string().min(1),
  marketHashName: z.string().min(1),
  activeListingCount: z.int().nonnegative(),
  displayPrice: z.number().nonnegative().nullable(),
});
export const catalogResult = z.strictObject({
  revision,
  search,
  items: z.array(catalogItem).max(catalogLimit),
  total: z.int().nonnegative(),
});

export const usd = (value: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    value,
  );
