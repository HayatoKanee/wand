import { ActionError, defineAction } from "@wand/sdk";
import { z } from "zod";
import {
  cartActions,
  cartEditSchema,
  cartSnapshotSchema,
  formatPrice,
} from "./contract.ts";
import type { CartEdit, CartSnapshot } from "./contract.ts";
import { CartRuleError, lunchBudget, totalPence } from "./domain.ts";
import type { DraftCart } from "./domain.ts";

interface CartStore {
  read(owner: string): DraftCart | Promise<DraftCart>;
  edit(owner: string, edit: CartEdit): DraftCart | Promise<DraftCart>;
}

const snapshot = (cart: DraftCart): CartSnapshot => ({
  ...cart,
  totalPence: totalPence(cart),
  budgetPence: lunchBudget,
  status: "draft",
  currency: "GBP",
});

function summary(cart: CartSnapshot): string {
  const portions = `${cart.portions} portion${cart.portions === 1 ? "" : "s"}`;
  return `Your draft has ${portions}${cart.drink ? " and a drink" : ""}. The total is ${formatPrice(cart.totalPence)} including delivery.`;
}

export function cartFeature(store: CartStore, readView: () => Promise<string>) {
  const read = defineAction({
    description:
      "Read the current lunch cart without opening an editor. Use this for questions about totals or budget.",
    visibility: "model",
    effect: "read",
    permission: "cart:read",
    input: z.strictObject({}),
    output: cartSnapshotSchema,
    run: async (actor) => snapshot(await store.read(actor.id)),
    summarize: summary,
  });
  return {
    actions: {
      [cartActions.read]: read,
      [cartActions.open]: {
        ...read,
        visibility: "both",
        description:
          "Open the saved lunch cart when the person wants to review or change items in the editor.",
      },
      [cartActions.edit]: defineAction({
        description:
          "Set portions and drink on your draft. Read the latest cart first, then use its revision and a unique UUID for the edit.",
        effect: "write",
        permission: "cart:write",
        input: cartEditSchema,
        output: cartSnapshotSchema,
        async run(actor, edit) {
          try {
            return snapshot(await store.edit(actor.id, edit));
          } catch (error) {
            if (error instanceof CartRuleError)
              throw new ActionError(error.message);
            throw error;
          }
        },
        summarize: summary,
      }),
    },
    views: {
      cart: { title: "Lunch cart editor", readHtml: readView },
    },
    entries: {
      lunch: {
        title: "Review or edit your lunch",
        launch: cartActions.open,
        resume: cartActions.read,
        view: "cart",
        actions: [cartActions.open, cartActions.read, cartActions.edit],
      },
    },
  } as const;
}
