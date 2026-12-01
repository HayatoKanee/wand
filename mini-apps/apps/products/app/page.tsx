import Link from "next/link";
import { products } from "../src/server/apps.ts";

export default function Home() {
  return (
    <>
      <h1>Wand product apps</h1>
      <nav aria-label="Product apps">
        {[...products].map(([slug, app]) => (
          <Link key={slug} href={`/${slug}`}>
            {app.profile.title}
          </Link>
        ))}
      </nav>
    </>
  );
}
