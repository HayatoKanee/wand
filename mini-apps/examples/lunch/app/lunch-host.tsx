"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { Client } from "@modelcontextprotocol/client";
import { connectPreview, openPreviewView, resultText } from "@wand/sdk/preview";
import type { RecordPreviewAction, PreviewSource } from "@wand/sdk/preview";
import { validateProfile } from "@wand/sdk";
import { cartActions, cartSnapshotSchema } from "../src/cart/contract.ts";

type Trace = { source: PreviewSource; action: string; message: string };

export function LunchHost() {
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [connected, setConnected] = useState(false);
  const [problem, setProblem] = useState("");
  const [trace, setTrace] = useState<Trace[]>([]);
  const container = useRef<HTMLDivElement>(null);
  const client = useRef<Client>(null);
  const closeView = useRef<() => void>(null);

  useEffect(
    () => () => {
      closeView.current?.();
      void client.current?.close().catch(() => {});
    },
    [],
  );

  const record: RecordPreviewAction = (source, action, result) =>
    setTrace((items) =>
      [...items, { source, action, message: resultText(result) }].slice(-15),
    );

  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setProblem("");
    try {
      await operation();
    } catch (error) {
      setProblem(
        error instanceof Error ? error.message : "The operation failed.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function open(event?: FormEvent) {
    event?.preventDefault();
    await run(async () => {
      if (window.location.hostname !== "127.0.0.1" || !container.current) {
        throw new Error("Open the test host at its 127.0.0.1 address.");
      }
      client.current ??= await connectPreview("/api/mcp", token.trim());
      setToken("");
      closeView.current?.();
      closeView.current = null;
      setConnected(true);
      const profile = validateProfile(
        await (await fetch("/api/profile")).json(),
      );
      const entry = profile.entries.lunch;
      if (!entry) throw new Error("The lunch entry is missing.");
      const view = await openPreviewView(
        container.current,
        client.current,
        entry,
        (source, name, result) => {
          if (
            source !== "Widget" ||
            name !== entry.state.resume ||
            result.isError
          )
            record(source, name, result);
        },
        {},
        "Lunch cart sandbox",
      );
      closeView.current = view.close;
    });
  }

  async function agent(addDrink: boolean) {
    await run(async () => {
      if (!client.current) return;
      const result = await client.current.callTool({
        name: cartActions.open,
        arguments: {},
      });
      record("Agent", cartActions.open, result);
      if (!addDrink || result.isError) return;
      const cart = cartSnapshotSchema.parse(result.structuredContent);
      if (cart.drink) return;
      const response = await client.current.callTool({
        name: cartActions.edit,
        arguments: {
          operationId: crypto.randomUUID(),
          revision: cart.revision,
          portions: cart.portions,
          drink: true,
        },
      });
      record("Agent", cartActions.edit, response);
    });
  }

  return (
    <>
      {connected ? (
        <div className="controls" aria-label="Test host controls">
          <button type="button" onClick={() => void open()} disabled={busy}>
            Reopen cart
          </button>
          <button
            type="button"
            onClick={() => void agent(false)}
            disabled={busy}
          >
            Read cart as agent
          </button>
          <button
            type="button"
            onClick={() => void agent(true)}
            disabled={busy}
          >
            Add a drink as agent
          </button>
        </div>
      ) : (
        <form className="controls" onSubmit={(event) => void open(event)}>
          <label>
            Local access token
            <input
              type="password"
              value={token}
              autoComplete="off"
              onChange={(event) => setToken(event.target.value)}
              required
            />
          </label>
          <button type="submit" disabled={busy}>
            Open cart
          </button>
        </form>
      )}
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      <div className="workbench">
        <section aria-labelledby="view-title">
          <h2 id="view-title">Embedded view</h2>
          <div className="frame" ref={container} />
        </section>
        <section aria-labelledby="trace-title">
          <h2 id="trace-title">Action trace</h2>
          <ol aria-live="polite" className="trace">
            {trace.map(({ source, action, message }, index) => (
              <li key={index}>
                <span>{source}</span> <code>{action}</code>
                <p>{message}</p>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </>
  );
}
