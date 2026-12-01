import assert from "node:assert/strict";
import { test } from "node:test";
import {
  defineMyfate,
  library,
  readKnowledge,
  searchKnowledge,
} from "../src/server/myfate.ts";
import { knowledgeFeed } from "../src/knowledge-feed.ts";

test("a public Chinese question leads back to the exact passage in the published chapter", () => {
  const hit = searchKnowledge("五行怎样相生").matches[0]!;
  assert.equal(hit.id, "basics/wuxing");
  const result = readKnowledge(hit.id, hit.anchor);
  assert.match(result.markdown, /木生火/);
  assert.equal(decodeURIComponent(new URL(hit.url).hash.slice(1)), hit.anchor);
  assert.equal(result.source.url, hit.url);
  assert.equal(
    searchKnowledge("五行个数和五行力量有什么区别").matches[0]?.id,
    hit.id,
  );
  assert.equal(searchKnowledge("").matches.length, library.articles.length);
  assert.ok(searchKnowledge("").matches.every((m) => m.anchor === ""));
  assert.deepEqual(searchKnowledge("quasarxyz").matches, []);
  assert.deepEqual(searchKnowledge("的").matches, []);
  assert.throws(() => readKnowledge("internal/reports"));
  assert.throws(() => readKnowledge(hit.id, "missing"));
});

test("search and reading expose citations to a text-only client and accept only public chapter inputs", async () => {
  const app = defineMyfate(async () => "");
  const reader = { id: "public", permissions: ["knowledge:read"] };
  const read = app.actions.read_knowledge!;
  const result = await read.invoke(reader, { id: "fortune/dayun" });
  assert.match(result.text, /https:\/\/docs\.myfate\.org\/fortune\/dayun\//);
  await assert.rejects(
    read.invoke(reader, { id: "fortune/dayun", birthDate: "1990-01-01" }),
  );
  await assert.rejects(
    read.invoke({ id: "unknown", permissions: [] }, { id: "fortune/dayun" }),
  );
  assert.ok(
    Object.values(app.profile.actions).every((a) => a.effect === "read"),
  );
});

test("import rejects duplicate references and noncanonical URLs", () => {
  const first = library.articles[0]!;
  for (const articles of [
    [first, first],
    [{ ...first, url: "https://third-party.example/chapter" }],
    [{ ...first, sections: [first.sections[0]!, first.sections[0]!] }],
  ]) {
    assert.equal(
      knowledgeFeed.safeParse({ ...library, articles }).success,
      false,
    );
  }
});
