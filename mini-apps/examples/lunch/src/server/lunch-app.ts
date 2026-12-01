import { ActionError, defineAction, defineApp } from "@wand/sdk";
import { z } from "zod";
import {
  cartActions,
  cartEditSchema,
  cartSnapshotSchema,
  formatPrice,
} from "../cart/contract.ts";
import type { CartEdit, CartSnapshot } from "../cart/contract.ts";
import { CartRuleError, lunchBudget, totalPence } from "../cart/domain.ts";
import type { DraftCart } from "../cart/domain.ts";

import type { pickupFeature } from "../pickup/feature.ts";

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

export function defineLunchApp(
  store: CartStore,
  readView: () => Promise<string>,
  pickups?: ReturnType<typeof pickupFeature>,
) {
  return defineApp({
    id: "example.lunch",
    title: "Lunch cart",
    version: "0.1.0",
    actions: {
      ...pickups?.actions,
      [cartActions.open]: defineAction({
        description:
          "Open or resume your saved lunch cart and read its latest total and revision.",
        effect: "read",
        permission: "cart:read",
        input: z.strictObject({}),
        output: cartSnapshotSchema,
        run: async (actor) => snapshot(await store.read(actor.id)),
        summarize: summary,
      }),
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
      ...pickups?.views,
      cart: { title: "Lunch cart editor", readHtml: readView },
    },
    entries: {
      lunch: {
        title: "Review or edit your lunch",
        launch: cartActions.open,
        resume: cartActions.open,
        view: "cart",
        actions: [cartActions.open, cartActions.edit],
      },
      ...pickups?.entries,
    },
  });
}
