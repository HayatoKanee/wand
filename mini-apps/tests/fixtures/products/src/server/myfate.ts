import { ActionError, defineAction, defineApp } from "@wand/sdk";
import { z } from "zod";
import {
  chapterId,
  knowledgeActions,
  knowledgeMatches,
  knowledgeSection,
  sectionAnchor,
} from "../contract.ts";
import { knowledgeFeed } from "../knowledge-feed.ts";
import snapshot from "../data/myfate-knowledge.json" with { type: "json" };

export const library = knowledgeFeed.parse(snapshot);
const segmenter = new Intl.Segmenter("zh-CN", { granularity: "word" });
const stopwords = new Set([
  "什么",
  "怎么",
  "如何",
  "怎样",
  "为什么",
  "区别",
  "之间",
  "是",
  "的",
  "和",
  "与",
  "有",
  "吗",
  "了",
  "请问",
]);
type Article = (typeof library.articles)[number];
type Section = Article["sections"][number];

function cite(article: Article, section: Section) {
  const url = new URL(article.url);
  url.hash = section.anchor;
  return {
    id: article.id,
    title: article.title,
    heading: section.heading,
    anchor: section.anchor,
    url: url.href,
  };
}
const normalize = (text: string) => text.normalize("NFKC").toLowerCase();
const rows = library.articles.flatMap((article) =>
  article.sections.map((section) => ({
    article,
    section,
    title: normalize(article.title),
    heading: normalize(section.heading),
    body: normalize(section.markdown),
  })),
);

export function searchKnowledge(query: string) {
  const phrase = normalize(query.trim());
  const words = Array.from(segmenter.segment(phrase))
    .filter((x) => x.isWordLike && !stopwords.has(x.segment))
    .map((x) => x.segment);
  const terms = [
    ...new Set(
      words.some((w) => w.length > 1)
        ? words.filter((w) => w.length > 1)
        : words,
    ),
  ];
  const pairs = words
    .slice(1)
    .map((word, i) => words[i] + word)
    .filter((pair) => phrase.includes(pair));
  if (phrase && !terms.length) return { query, matches: [] };
  const ranked = rows
    .map((row) => {
      if (!phrase) return { row, score: row.section.anchor ? 0 : 1 };
      const score =
        (row.heading.includes(phrase) ? 12 : 0) +
        (row.body.includes(phrase) ? 3 : 0) +
        pairs.reduce((n, pair) => n + (row.body.includes(pair) ? 6 : 0), 0) +
        terms.reduce(
          (n, term) =>
            n +
            (row.heading.includes(term) ? 5 : 0) +
            (row.title.includes(term) ? 2 : 0) +
            (row.body.includes(term) ? 2 : 0),
          0,
        );
      return { row, score };
    })
    .filter((hit) => hit.score > 0)
    .sort((a, b) => b.score - a.score);
  return {
    query,
    matches: ranked
      .slice(0, phrase ? 8 : library.articles.length)
      .map(({ row }) => ({
        ...cite(row.article, row.section),
        excerpt: (row.section.anchor
          ? row.section.markdown || row.article.description
          : row.article.description
        ).slice(0, 180),
      })),
  };
}

export function readKnowledge(id: string, anchor = "") {
  const article = library.articles.find((a) => a.id === id);
  const section = article?.sections.find((s) => s.anchor === anchor);
  if (!article || !section) throw new ActionError("没有找到这个公开章节。");
  return {
    source: cite(article, section),
    markdown: section.markdown || article.description,
    sections: article.sections.map((s) => cite(article, s)),
  };
}

export function defineMyfate(readHtml: () => Promise<string>) {
  return defineApp({
    id: "org.myfate.knowledge",
    version: "0.1.0",
    title: "智命 · 命理知识库",
    views: { reader: { title: "命理知识库", readHtml } },
    entries: {
      knowledge: {
        title: "查找命理知识",
        launch: knowledgeActions.search,
        resume: knowledgeActions.search,
        view: "reader",
        actions: Object.values(knowledgeActions),
      },
      article: {
        title: "阅读已选章节",
        launch: knowledgeActions.read,
        resume: knowledgeActions.read,
        view: "reader",
        actions: Object.values(knowledgeActions),
      },
    },
    actions: {
      [knowledgeActions.search]: defineAction({
        description:
          "Search MYFATE’s free, published Chinese Bazi knowledge base by topic. Returns matching passages and canonical source URLs. An empty query lists the chapters.",
        effect: "read",
        permission: "knowledge:read",
        input: z.strictObject({ query: z.string().trim().max(120).optional() }),
        output: knowledgeMatches,
        run: (_, { query }) => searchKnowledge(query ?? ""),
        summarize: ({ matches }) =>
          matches
            .map((m) => `${m.title} · ${m.heading}\n${m.excerpt}\n${m.url}`)
            .join("\n\n") || "没有找到相关公开章节。",
      }),
      [knowledgeActions.read]: defineAction({
        description:
          "Read an exact published section by its search result id and anchor. Use its source URL when citing it. Omit anchor for the introduction and table of contents.",
        effect: "read",
        permission: "knowledge:read",
        input: z.strictObject({
          id: chapterId,
          anchor: sectionAnchor.optional(),
        }),
        output: knowledgeSection,
        run: (_, { id, anchor }) => readKnowledge(id, anchor),
        summarize: ({ source, markdown }) =>
          `${source.title} · ${source.heading}\n${markdown}\n${source.url}`,
      }),
    },
  });
}
