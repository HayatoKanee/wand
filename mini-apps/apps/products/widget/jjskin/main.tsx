import { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { useApp } from "@modelcontextprotocol/ext-apps/react";
import type { z } from "zod";
import { catalogActions, catalogResult, usd } from "../../src/contract.ts";
import "../style.css";

function Catalog() {
  const input = useRef<HTMLInputElement>(null);
  const [data, setData] = useState<z.infer<typeof catalogResult>>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const attempt = useRef<{ revision: number; value: string; id: string }>(null);
  const apply = (result: {
    isError?: boolean;
    structuredContent?: unknown;
    content?: { type: string; text?: unknown }[];
  }) => {
    if (result.isError) {
      const text = result.content?.find((item) => item.type === "text")?.text;
      throw new Error(
        typeof text === "string" ? text : "The product returned an error.",
      );
    }
    const parsed = catalogResult.parse(result.structuredContent);
    setData((current) =>
      !current || parsed.revision >= current.revision ? parsed : current,
    );
  };
  const { app, error } = useApp({
    appInfo: { name: "Skin catalog", version: "0.1.0" },
    capabilities: {},
    onAppCreated(instance) {
      instance.ontoolresult = (result) => {
        try {
          apply(result);
          setMessage("");
        } catch {
          setMessage("Could not read the catalog. Refresh to try again.");
        }
      };
    },
  });
  async function query(value?: string) {
    if (!app || busy) return;
    setBusy(true);
    setMessage("");
    let saved = false;
    try {
      if (value !== undefined && data) {
        if (
          !attempt.current ||
          attempt.current.value !== value ||
          attempt.current.revision !== data.revision
        ) {
          attempt.current = {
            value,
            revision: data.revision,
            id: crypto.randomUUID(),
          };
        }
        const change = await app.callServerTool({
          name: catalogActions.select,
          arguments: {
            search: value,
            revision: data.revision,
            operationId: attempt.current.id,
          },
        });
        if (change.isError) {
          const detail = change.content?.find((item) => item.type === "text");
          throw new Error(
            detail?.type === "text"
              ? detail.text
              : "The selection could not be saved.",
          );
        }
        saved = true;
      }
      apply(
        await app.callServerTool({ name: catalogActions.open, arguments: {} }),
      );
    } catch (err) {
      const detail = err instanceof Error ? err.message : "Request failed.";
      setMessage(saved ? "Search saved. Refresh to load the results." : detail);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main>
      <h1>Skin catalog</h1>
      {data && (
        <div role="search" key={data.revision}>
          <label>
            Skin name
            <input
              name="search"
              ref={input}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing)
                  void query(e.currentTarget.value);
              }}
              type="search"
              maxLength={100}
              defaultValue={data.search}
            />
          </label>
          <button
            type="button"
            disabled={!app || busy}
            onClick={() => {
              if (input.current) void query(input.current.value);
            }}
          >
            Search
          </button>
          <button
            type="button"
            disabled={!app || busy}
            onClick={() => void query()}
          >
            Refresh
          </button>
        </div>
      )}
      {(error || message) && (
        <p role="alert">{error ? "Could not connect to the host." : message}</p>
      )}
      {data ? (
        <section aria-live="polite">
          {data.items.length ? (
            <table>
              <caption>
                Showing {data.items.length} of {data.total} matching skins
              </caption>
              <thead>
                <tr>
                  <th scope="col">Skin</th>
                  <th scope="col">Display price</th>
                  <th scope="col">Active listings</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((item) => (
                  <tr key={item.id}>
                    <th scope="row">{item.marketHashName}</th>
                    <td>
                      {item.displayPrice === null
                        ? "Unavailable"
                        : usd(item.displayPrice)}
                    </td>
                    <td>{item.activeListingCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p>No available skins match this search.</p>
          )}
        </section>
      ) : (
        !error && !message && <p role="status">Opening catalog…</p>
      )}
    </main>
  );
}

createRoot(document.getElementById("app")!).render(<Catalog />);
