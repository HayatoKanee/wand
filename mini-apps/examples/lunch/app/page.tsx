import { LunchHost } from "./lunch-host.tsx";

export default function Home() {
  return (
    <main className="workspace">
      <header className="top">
        <div>
          <h1>Wand test host</h1>
          <p>
            Open an authenticated lunch cart and inspect how the widget and
            agent share it.
          </p>
        </div>
        <a href="/preview">Preview all workflows</a>
        <a href="/api/profile">Inspect app profile</a>
      </header>
      <LunchHost />
    </main>
  );
}
