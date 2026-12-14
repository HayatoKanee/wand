import { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useApp } from "@modelcontextprotocol/ext-apps/react";
import type { CallToolResult } from "@modelcontextprotocol/client";
import type { z } from "zod";
import {
  knowledgeActions,
  knowledgeMatches,
  knowledgeSection,
} from "../../src/contract.ts";
import "../style.css";

function Reader() {
  const [query, setQuery] = useState("");
  const [list, setList] = useState<z.infer<typeof knowledgeMatches>>();
  const [page, setPage] = useState<z.infer<typeof knowledgeSection>>();
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);

  function display(
    result: Pick<CallToolResult, "content" | "structuredContent" | "isError">,
  ) {
    if (result.isError) {
      const text = result.content?.find((part) => part.type === "text");
      throw new Error(text?.type === "text" ? text.text : "读取失败。");
    }
    const matches = knowledgeMatches.safeParse(result.structuredContent);
    if (matches.success) {
      setQuery(matches.data.query);
      setList(matches.data);
      setPage(undefined);
    } else {
      setPage(knowledgeSection.parse(result.structuredContent));
    }
    setProblem("");
  }
  const { app, error } = useApp({
    appInfo: { name: "智命知识库", version: "0.1.0" },
    capabilities: {},
    onAppCreated(instance) {
      instance.ontoolresult = (result) => {
        generation.current++;
        setBusy(false);
        try {
          display(result);
        } catch {
          setProblem("无法读取章节数据。");
        }
      };
    },
  });
  async function call(name: string, args: Record<string, string>) {
    if (!app) return;
    const request = ++generation.current;
    setBusy(true);
    setProblem("");
    try {
      const result = await app.callServerTool({ name, arguments: args });
      if (request === generation.current) display(result);
    } catch (e) {
      if (request === generation.current)
        setProblem(e instanceof Error ? e.message : "读取失败，请重试。");
    } finally {
      if (request === generation.current) setBusy(false);
    }
  }
  const read = (id: string, anchor: string) =>
    void call(knowledgeActions.read, { id, anchor });
  return (
    <main lang="zh-CN">
      <h1>智命 · 命理知识库</h1>
      <div role="search">
        <label>
          搜索公开知识
          <input
            type="search"
            maxLength={120}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing && !busy)
                void call(knowledgeActions.search, { query });
            }}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="五行、大运、流年…"
          />
        </label>
        <button
          type="button"
          disabled={!app || busy}
          onClick={() => void call(knowledgeActions.search, { query })}
        >
          搜索
        </button>
      </div>
      {(error || problem) && (
        <p role="alert">{error ? "无法连接到宿主。" : problem}</p>
      )}
      <section aria-live="polite" aria-busy={busy}>
        {page ? (
          <>
            {list && (
              <button className="link" onClick={() => setPage(undefined)}>
                返回搜索结果
              </button>
            )}
            <h2>{page.source.title}</h2>
            <label>
              选择小节
              <select
                value={page.source.anchor}
                disabled={busy}
                onChange={(e) => read(page.source.id, e.target.value)}
              >
                {page.sections.map((s) => (
                  <option key={s.anchor} value={s.anchor}>
                    {s.heading}
                  </option>
                ))}
              </select>
            </label>
            <article>
              <Markdown
                remarkPlugins={[remarkGfm]}
                skipHtml
                components={{
                  a: ({ children }) => <span>{children}</span>,
                  img: () => null,
                }}
              >
                {page.markdown}
              </Markdown>
            </article>
            <label>
              原文链接
              <input
                readOnly
                value={page.source.url}
                onFocus={(e) => e.target.select()}
              />
            </label>
            {app?.getHostCapabilities()?.openLinks && (
              <button
                onClick={async () => {
                  try {
                    const response = await app.openLink({
                      url: page.source.url,
                    });
                    if (response.isError)
                      setProblem("请复制原文链接打开章节。");
                  } catch {
                    setProblem("请复制原文链接打开章节。");
                  }
                }}
              >
                打开智命原文
              </button>
            )}
          </>
        ) : list ? (
          <>
            <h2>{list.query ? "搜索结果" : "公开章节"}</h2>
            {list.matches.length ? (
              <ul className="matches">
                {list.matches.map((hit) => (
                  <li key={hit.url}>
                    <button
                      className="link"
                      disabled={busy}
                      onClick={() => read(hit.id, hit.anchor)}
                    >
                      {hit.title}
                      {hit.anchor && " · " + hit.heading}
                    </button>
                    <p>{hit.excerpt}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p>没有找到相关公开章节。</p>
            )}
          </>
        ) : (
          !error && !problem && <p role="status">正在读取知识库…</p>
        )}
      </section>
    </main>
  );
}
createRoot(document.getElementById("app")!).render(<Reader />);
