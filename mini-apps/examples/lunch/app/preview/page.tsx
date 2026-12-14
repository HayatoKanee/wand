import { LunchPreview } from "./lunch-preview.tsx";
import { lunch } from "../../src/server/app.ts";
import "./preview.css";

export default function Preview() {
  return (
    <main className="workspace preview">
      <header>
        <h1>
          Wand <span>Local preview</span>
        </h1>
        <a href="/api/profile">View manifest ↗</a>
      </header>
      <LunchPreview profile={lunch.profile} />
    </main>
  );
}
