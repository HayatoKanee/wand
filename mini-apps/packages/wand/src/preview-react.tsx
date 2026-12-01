"use client";
import { useEffect, useRef, useState } from "react";
import type { Client } from "@modelcontextprotocol/client";
import type { MiniAppProfile } from "./profile.js";
import { connectPreview, openPreviewView, resultText } from "./preview.js";
import type { RecordPreviewAction } from "./preview.js";

function parseArguments(text: string): Record<string, unknown> {
  const input: unknown = JSON.parse(text);
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new Error("Enter an object of action arguments.");
  return { ...input };
}

export function MiniAppPreview({
  profile,
  endpoint,
  publicAccess,
}: {
  profile: MiniAppProfile;
  endpoint: string;
  publicAccess: boolean;
}) {
  const entries = Object.entries(profile.entries);
  const [key, setKey] = useState(entries[0]?.[0] ?? "");
  const entry = profile.entries[key]!;
  const [action, setAction] = useState(entry.state.resume);
  const [args, setArgs] = useState("{}");
  const [launchArgs, setLaunchArgs] = useState("{}");
  const required = profile.actions[entry.launch]?.inputSchema.required;
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [connected, setConnected] = useState(false);
  const [problem, setProblem] = useState("");
  const [trace, setTrace] = useState<string[]>([]);
  const frame = useRef<HTMLDivElement>(null);
  const client = useRef<Client>(null);
  const view = useRef<Awaited<ReturnType<typeof openPreviewView>>>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      view.current?.close();
      void client.current?.close();
    };
  }, []);

  const record: RecordPreviewAction = (source, name, result) => {
    if (alive.current)
      setTrace((before) =>
        [...before, `${source} · ${name} · ${resultText(result)}`].slice(-15),
      );
  };
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setProblem("");
    try {
      await fn();
    } catch (error) {
      if (alive.current)
        setProblem(error instanceof Error ? error.message : "Request failed.");
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  async function open() {
    if (!frame.current) return;
    if (!client.current) {
      const next = await connectPreview(endpoint, token.trim());
      if (!alive.current) {
        await next.close();
        return;
      }
      client.current = next;
      setToken("");
      setConnected(true);
    }
    view.current?.close();
    view.current = null;
    const mounted = await openPreviewView(
      frame.current,
      client.current,
      entry,
      record,
      parseArguments(launchArgs),
    );
    if (!alive.current) mounted.close();
    else view.current = mounted;
  }
  async function invoke() {
    if (!client.current) return;
    const result = await client.current.callTool({
      name: action,
      arguments: parseArguments(args),
    });
    record("Agent", action, result);
    if (result.isError) throw new Error(resultText(result));
    if (
      action === entry.state.resume ||
      entries.some(([, e]) => e.view === entry.view && e.launch === action)
    )
      await view.current?.showResult(result);
    else if (profile.actions[action]?.effect === "write" && view.current) {
      const state = await client.current.callTool({
        name: entry.state.resume,
        arguments: parseArguments(launchArgs),
      });
      record("Host", entry.state.resume, state);
      if (state.isError) throw new Error(resultText(state));
      await view.current.showResult(state);
    }
  }

  return (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(open);
        }}
      >
        {!publicAccess && !connected && (
          <label>
            Local access token
            <input
              type="password"
              autoComplete="off"
              required
              value={token}
              onChange={(e) => setToken(e.target.value)}
            />
          </label>
        )}
        {entries.length > 1 && (
          <label>
            Entry point
            <select
              value={key}
              disabled={busy}
              onChange={(e) => {
                view.current?.close();
                view.current = null;
                setKey(e.target.value);
                setAction(profile.entries[e.target.value]!.state.resume);
                setLaunchArgs("{}");
                setArgs("{}");
              }}
            >
              {entries.map(([k, v]) => (
                <option key={k} value={k}>
                  {v.title}
                </option>
              ))}
            </select>
          </label>
        )}
        {Array.isArray(required) && required.length > 0 && (
          <label>
            Launch arguments ({required.join(", ")})
            <textarea
              value={launchArgs}
              rows={2}
              onChange={(e) => setLaunchArgs(e.target.value)}
            />
          </label>
        )}
        <button disabled={busy}>
          {connected ? "Reopen view" : entry.title}
        </button>
      </form>
      {problem && <p role="alert">{problem}</p>}
      <div ref={frame} className="frame" />
      {connected && (
        <details>
          <summary>Inspect and call actions</summary>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void run(invoke);
            }}
          >
            <label>
              Agent action
              <select
                value={action}
                onChange={(e) => {
                  setAction(e.target.value);
                  setArgs("{}");
                }}
              >
                {entry.actions.map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </label>
            <label>
              Arguments
              <textarea
                value={args}
                rows={3}
                onChange={(e) => setArgs(e.target.value)}
              />
            </label>
            <button disabled={busy}>Call as agent</button>
          </form>
          <details>
            <summary>Input schema</summary>
            <pre>
              {JSON.stringify(profile.actions[action]?.inputSchema, null, 2)}
            </pre>
          </details>
          <ol aria-label="Action trace" aria-live="polite">
            {trace.map((message, i) => (
              <li key={i}>{message}</li>
            ))}
          </ol>
        </details>
      )}
    </>
  );
}
