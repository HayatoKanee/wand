import { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { useApp } from "@modelcontextprotocol/ext-apps/react";
import type { CallToolResult } from "@modelcontextprotocol/client";
import {
  pickupActions,
  pickupState,
  pickupTime,
} from "../../src/pickup/contract.ts";
import type { PickupState } from "../../src/pickup/contract.ts";
import "../style.css";

function Pickups() {
  const [state, setState] = useState<PickupState>();
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const attempt = useRef<{ request: string; id: string }>(null);
  function display(
    result: Pick<CallToolResult, "isError" | "content" | "structuredContent">,
  ) {
    if (result.isError) {
      const detail = result.content?.find((p) => p.type === "text");
      throw new Error(
        detail?.type === "text" ? detail.text : "Unable to read pickups.",
      );
    }
    const saved = pickupState.parse(result.structuredContent);
    setState((before) =>
      !before || saved.revision >= before.revision ? saved : before,
    );
    setProblem("");
  }
  const { app, error } = useApp({
    appInfo: { name: "Lunch pickups", version: "0.1.0" },
    capabilities: {},
    onAppCreated(instance) {
      instance.ontoolresult = (r) => {
        try {
          display(r);
        } catch {
          setProblem("Unable to open the saved pickups.");
        }
      };
    },
  });
  async function act(id?: string, time?: string) {
    if (!app || !state || busy) return;
    setBusy(true);
    try {
      if (!id) {
        display(
          await app.callServerTool({ name: pickupActions.open, arguments: {} }),
        );
        return;
      }
      const request = JSON.stringify([id, time, state.revision]);
      if (attempt.current?.request !== request)
        attempt.current = { request, id: crypto.randomUUID() };
      display(
        await app.callServerTool({
          name: time ? pickupActions.reschedule : pickupActions.select,
          arguments: {
            reservationId: id,
            revision: state.revision,
            operationId: attempt.current.id,
            ...(time ? { time } : {}),
          },
        }),
      );
    } catch (e) {
      setProblem(
        e instanceof Error ? e.message : "Unable to update the reservation.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <main>
      <h1>Pickup reservations</h1>
      {(error || problem) && (
        <p role="alert">{error ? "Could not connect to the host." : problem}</p>
      )}
      {state ? (
        <>
          <ul>
            {state.reservations.map((r) => (
              <li key={r.id}>
                <button
                  aria-pressed={r.id === state.selectedId}
                  disabled={busy || !app}
                  onClick={() => void act(r.id)}
                >
                  {r.label}
                </button>{" "}
                <time>{r.time}</time>
                {r.id === state.selectedId && (
                  <label>
                    Pickup time{" "}
                    <select
                      value={r.time}
                      disabled={busy}
                      onChange={(e) => void act(r.id, e.currentTarget.value)}
                    >
                      {pickupTime.options.map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </select>
                  </label>
                )}
              </li>
            ))}
          </ul>
          <button disabled={busy} onClick={() => void act()}>
            Refresh pickups
          </button>
          <p aria-live="polite">Saved revision {state.revision}</p>
        </>
      ) : (
        !error && !problem && <p role="status">Opening reservations…</p>
      )}
    </main>
  );
}
createRoot(document.getElementById("pickups")!).render(<Pickups />);
