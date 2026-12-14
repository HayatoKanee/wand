"use client";
import { useEffect, useRef, useState } from "react";
import {
  createTaskSession,
  hasTaskId,
  taskContext,
  taskResume,
} from "./task.js";
import type { RenderableTask, SelectControl } from "./task.js";
import type { Client } from "@modelcontextprotocol/client";
import type { MiniAppProfile } from "./profile.js";
import { connectPreview, openPreviewView, resultText } from "./preview.js";
import type { PreviewSource, RecordPreviewAction } from "./preview.js";

type Session = ReturnType<typeof createTaskSession>;
type Snapshot = NonNullable<ReturnType<Session["accept"]>>;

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
  tasks = [],
}: {
  profile: MiniAppProfile;
  endpoint: string;
  publicAccess: boolean;
  tasks?: readonly RenderableTask[];
}) {
  const entries = Object.entries(profile.entries);
  const [key, setKey] = useState(entries[0]?.[0] ?? "");
  const entry = profile.entries[key]!;
  const task = tasks.find(
    (candidate) => candidate.name === key && candidate.launch === entry.launch,
  );
  const scoped = task && hasTaskId(task.state);
  const session = useRef<Session | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [contextRevision, setContextRevision] = useState<number>();
  const [reference, setReference] = useState("");
  const [action, setAction] = useState(entry.state.resume);
  const [args, setArgs] = useState("{}");
  const [launchArgs, setLaunchArgs] = useState("{}");
  const required = profile.actions[entry.launch]?.inputSchema.required;
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [connected, setConnected] = useState(false);
  const [problem, setProblem] = useState("");
  const [trace, setTrace] = useState<
    { source: PreviewSource; name: string; text: string }[]
  >([]);
  const [lastResult, setLastResult] = useState<string>();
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
    if (!alive.current) return;
    setTrace((before) =>
      [...before, { source, name, text: resultText(result) }].slice(-15),
    );
    if (result.isError) return;
    setLastResult(JSON.stringify(result.structuredContent, null, 2));
    if (!session.current || (source === "Agent" && name !== entry.state.resume))
      return;
    const next = session.current.accept(result.structuredContent);
    if (next) setSnapshot(next);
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
  function resetTask() {
    view.current?.close();
    view.current = null;
    session.current = null;
    setSnapshot(undefined);
    setReference("");
    setContextRevision(undefined);
    setProblem("");
    setLastResult(undefined);
    setTrace([]);
    setArgs("{}");
  }

  function resumeArgs() {
    return session.current?.resume().arguments ?? parseArguments(launchArgs);
  }

  async function open(fresh = false) {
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
    if (fresh) resetTask();
    const input = fresh
      ? {}
      : !snapshot && scoped && reference.trim()
        ? { taskId: reference.trim() }
        : snapshot
          ? resumeArgs()
          : parseArguments(launchArgs);
    if (scoped && !taskResume.safeParse(input).success)
      throw new Error("Enter the full task reference from the app view.");
    view.current?.close();
    view.current = null;
    setContextRevision(undefined);
    if (task && !session.current) session.current = createTaskSession(task);
    const mounted = await openPreviewView(
      frame.current,
      client.current,
      entry,
      record,
      input,
      entry.title,
      scoped
        ? (hint) => {
            // Only acknowledge a hint for this launch. The host trusts the server result for targeting.
            const context = taskContext.safeParse(hint);
            if (
              context.success &&
              context.data.name === entry.state.resume &&
              context.data.arguments.taskId ===
                session.current?.resume().arguments.taskId
            )
              setContextRevision(context.data.revision);
          }
        : undefined,
    );
    if (scoped) {
      setAction(entry.state.resume);
      setArgs(JSON.stringify(resumeArgs(), null, 2));
    }
    if (!alive.current) mounted.close();
    else view.current = mounted;
  }
  async function invoke(action: string, input: Record<string, unknown>) {
    if (!client.current) return;
    if (scoped && (!snapshot?.taskId || input.taskId !== snapshot.taskId))
      throw new Error("Use the task ID from this view.");
    const result = await client.current.callTool({
      name: action,
      arguments: input,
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
        arguments: resumeArgs(),
      });
      record("Host", entry.state.resume, state);
      if (state.isError) throw new Error(resultText(state));
      await view.current.showResult(state);
    }
  }

  async function choose(control: SelectControl, value: string) {
    if (!session.current) return;
    const call = session.current.choose(control, value);
    await invoke(call.name, call.arguments);
  }

  return (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => open());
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
                resetTask();
                setKey(e.target.value);
                setAction(profile.entries[e.target.value]!.state.resume);
                setLaunchArgs("{}");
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
        {scoped && !snapshot && (
          <label>
            Task reference (optional)
            <input
              autoComplete="off"
              value={reference}
              placeholder="Leave blank for a new task"
              onChange={(e) => setReference(e.target.value)}
            />
          </label>
        )}
        {snapshot?.taskId && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(() => open(true))}
          >
            New task
          </button>
        )}
        <button disabled={busy} type="submit">
          {connected ? "Reopen view" : entry.title}
        </button>
      </form>
      {problem && <p role="alert">{problem}</p>}
      <div ref={frame} className="frame" />
      {snapshot && (
        <section className="agent-tools" aria-label="Simulate assistant">
          <header>
            <h2>Simulate assistant</h2>
            {snapshot.taskId && (
              <small>
                {contextRevision === snapshot.revision
                  ? "Context received"
                  : "Task"}{" "}
                · {snapshot.taskId.slice(0, 8)}
              </small>
            )}
          </header>
          {snapshot.controls.map((control, i) => (
            <fieldset key={i} disabled={busy}>
              <legend>{control.title}</legend>
              {control.options.map((item) => (
                <button
                  type="button"
                  key={item.value}
                  aria-pressed={control.value === item.value}
                  disabled={control.value === item.value}
                  onClick={() => void run(() => choose(control, item.value))}
                >
                  {item.label}
                </button>
              ))}
            </fieldset>
          ))}
          <ol aria-label="Recent calls" aria-live="polite">
            {trace
              .slice(-3)
              .reverse()
              .map(({ source, name }, i) => (
                <li key={i}>
                  <strong>{source}</strong>
                  <code>{name}</code>
                </li>
              ))}
          </ol>
        </section>
      )}
      {connected && (
        <details>
          <summary>Inspect and call actions</summary>
          {lastResult && (
            <details>
              <summary>Last structured result</summary>
              <pre>{lastResult}</pre>
            </details>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => invoke(action, parseArguments(args)));
            }}
          >
            <label>
              Agent action
              <select
                value={action}
                onChange={(e) => {
                  setAction(e.target.value);
                  setArgs(
                    snapshot?.taskId
                      ? JSON.stringify(resumeArgs(), null, 2)
                      : "{}",
                  );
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
            {trace.map(({ source, name, text }, i) => (
              <li key={i}>
                <strong>{source}</strong>
                {" · "}
                <code>{name}</code>
                <p>{text}</p>
              </li>
            ))}
          </ol>
        </details>
      )}
    </>
  );
}
