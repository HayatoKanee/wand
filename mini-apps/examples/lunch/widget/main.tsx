import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { useApp } from "@modelcontextprotocol/ext-apps/react";
import {
  cartActions,
  cartSnapshotSchema,
  formatPrice,
} from "../src/cart/contract.ts";
import type { CartSnapshot } from "../src/cart/contract.ts";
import "./style.css";

function CartView() {
  const [cart, setCart] = useState<CartSnapshot>();
  const [writing, setWriting] = useState(false);
  const [problem, setProblem] = useState("");
  const [refreshProblem, setRefreshProblem] = useState("");

  const showResult = useCallback(
    (result: { isError?: boolean; structuredContent?: unknown }) => {
      if (result.isError) return false;
      const parsed = cartSnapshotSchema.safeParse(result.structuredContent);
      if (!parsed.success) return false;
      const next = parsed.data;
      setCart((current) =>
        !current || next.revision > current.revision ? next : current,
      );
      return true;
    },
    [],
  );

  const { app, error } = useApp({
    appInfo: { name: "Lunch cart", version: "0.1.0" },
    capabilities: {},
    onAppCreated(instance) {
      instance.ontoolresult = (result) => {
        if (!showResult(result))
          setProblem("The host could not open the saved cart.");
      };
    },
  });

  useEffect(() => {
    if (!app || writing) return;
    let disposed = false;
    let pending = false;
    async function refresh() {
      if (!app || pending || document.visibilityState !== "visible") return;
      pending = true;
      try {
        const result = await app.callServerTool({
          name: cartActions.open,
          arguments: {},
        });
        if (!disposed)
          setRefreshProblem(
            showResult(result) ? "" : "The saved cart could not be refreshed.",
          );
      } catch {
        if (!disposed)
          setRefreshProblem("The host connection could not refresh the cart.");
      } finally {
        pending = false;
      }
    }
    const timer = window.setInterval(() => void refresh(), 1500);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [app, showResult, writing]);

  async function edit(portions: number, drink: boolean) {
    if (!app || !cart || writing) return;
    setWriting(true);
    setProblem("");
    try {
      const result = await app.callServerTool({
        name: cartActions.edit,
        arguments: {
          operationId: crypto.randomUUID(),
          revision: cart.revision,
          portions,
          drink,
        },
      });
      if (!showResult(result)) {
        const detail = result.content?.find((item) => item.type === "text");
        setProblem(
          detail?.type === "text"
            ? detail.text
            : "The cart could not be updated.",
        );
      }
    } catch {
      setProblem("The host connection could not save the edit.");
    } finally {
      setWriting(false);
    }
  }

  if (!cart) {
    return (
      <main>
        <h1>Lunch cart</h1>
        <p role={error || problem ? "alert" : "status"}>
          {problem ||
            (error
              ? "The host connection failed."
              : "Opening your saved draft…")}
        </p>
      </main>
    );
  }

  return (
    <main>
      <header>
        <h1>Lunch cart</h1>
        <p>Tofu udon · £18 budget</p>
      </header>
      <div className="cart-row">
        <span>Portions</span>
        <div className="stepper" role="group" aria-label="Portions">
          <button
            aria-label="Remove a portion"
            disabled={writing || cart.portions === 1}
            onClick={() => void edit(cart.portions - 1, cart.drink)}
          >
            −
          </button>
          <output aria-label="Portion count">{cart.portions}</output>
          <button
            aria-label="Add a portion"
            disabled={writing}
            onClick={() => void edit(cart.portions + 1, cart.drink)}
          >
            +
          </button>
        </div>
      </div>
      <label className="cart-row">
        <span>
          Add a drink <small>£1.50</small>
        </span>
        <input
          type="checkbox"
          checked={cart.drink}
          disabled={writing}
          onChange={(event) => void edit(cart.portions, event.target.checked)}
        />
      </label>
      <div className="cart-row total">
        <span>
          Total <small>including delivery</small>
        </span>
        <strong aria-live="polite">{formatPrice(cart.totalPence)}</strong>
      </div>
      <p className="revision">Saved draft · revision {cart.revision}</p>
      {problem || refreshProblem ? (
        <p role="alert">{problem || refreshProblem}</p>
      ) : null}
    </main>
  );
}

const container = document.getElementById("cart");
if (!container) throw new Error("Missing cart container.");
createRoot(container).render(<CartView />);
