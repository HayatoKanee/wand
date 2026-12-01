import { z } from "zod";
import { chapterId, sectionAnchor } from "./contract.ts";

const section = z.strictObject({
  anchor: sectionAnchor,
  heading: z.string().min(1),
  markdown: z.string().max(40_000),
});
export const knowledgeFeed = z
  .strictObject({
    version: z.literal(1),
    language: z.literal("zh-CN"),
    publisher: z.literal("智命 MYFATE"),
    articles: z
      .array(
        z.strictObject({
          id: chapterId,
          title: z.string().min(1),
          description: z.string().min(1),
          url: z.url(),
          sections: z.array(section).min(1).max(100),
        }),
      )
      .min(1)
      .max(250),
  })
  .superRefine((feed, ctx) => {
    const ids = new Set<string>();
    for (const a of feed.articles) {
      if (
        ids.has(a.id) ||
        a.url !== `https://docs.myfate.org/${a.id}/` ||
        a.sections[0]?.anchor !== "" ||
        new Set(a.sections.map((s) => s.anchor)).size !== a.sections.length
      ) {
        ctx.addIssue({
          code: "custom",
          message:
            "Duplicate chapter or invalid citation in MYFATE's public feed.",
        });
      }
      ids.add(a.id);
    }
  });
