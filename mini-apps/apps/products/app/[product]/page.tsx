import Link from "next/link";
import { notFound } from "next/navigation";
import { products } from "../../src/server/apps.ts";
import { library } from "../../src/server/myfate.ts";
import { MiniAppPreview } from "@wand/sdk/preview/react";

export default async function Page({
  params,
}: {
  params: Promise<{ product: string }>;
}) {
  const { product } = await params;
  const app = products.get(product);
  if (!app) notFound();
  return (
    <>
      <nav aria-label="App navigation">
        <Link href="/">Product apps</Link>
        <a href={`/${product}/profile`}>Manifest</a>
      </nav>
      <h1>{app.profile.title}</h1>
      <MiniAppPreview
        key={product}
        profile={app.profile}
        endpoint={`/${product}/mcp`}
        publicAccess={app.publicAccess}
      />
      {product === "myfate" && (
        <section lang="zh-CN">
          <h2>公开章节</h2>
          <ul>
            {library.articles.map((article) => (
              <li key={article.id}>
                <a href={article.url}>{article.title}</a> ·{" "}
                {article.description}
              </li>
            ))}
          </ul>
          <a href="/myfate/knowledge.json">下载章节与引用链接（JSON）</a>
        </section>
      )}
    </>
  );
}
