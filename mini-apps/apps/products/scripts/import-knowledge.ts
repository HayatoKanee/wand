import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { knowledgeFeed } from "../src/knowledge-feed.ts";

const file = process.argv[2];
const source = file
  ? await readFile(file, "utf8")
  : await (async () => {
      const response = await fetch("https://docs.myfate.org/knowledge.json", {
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok)
        throw new Error(`MYFATE feed returned HTTP ${response.status}.`);
      return response.text();
    })();
const feed = knowledgeFeed.parse(JSON.parse(source));
const target = new URL("../src/data/myfate-knowledge.json", import.meta.url);
const temporary = new URL(`.${randomUUID()}.tmp`, target);
try {
  await writeFile(temporary, JSON.stringify(feed, null, 2) + "\n", {
    flag: "wx",
  });
  await rename(temporary, target);
} finally {
  await rm(temporary, { force: true });
}
console.log(`Imported ${feed.articles.length} public MYFATE chapters.`);
