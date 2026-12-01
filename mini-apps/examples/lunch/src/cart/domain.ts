export interface DraftCart {
  readonly portions: number;
  readonly drink: boolean;
  readonly revision: number;
}

export class CartRuleError extends Error {}

export const lunchBudget = 1800;
export const initialCart: DraftCart = Object.freeze({
  portions: 1,
  drink: false,
  revision: 0,
});

export function totalPence(
  cart: Pick<DraftCart, "portions" | "drink">,
): number {
  return cart.portions * 680 + 200 + (cart.drink ? 150 : 0);
}

export function editDraft(
  current: DraftCart,
  edit: Pick<DraftCart, "portions" | "drink" | "revision">,
): DraftCart {
  if (edit.revision !== current.revision) {
    throw new CartRuleError("The cart changed. Refresh it before editing.");
  }
  if (!Number.isSafeInteger(edit.portions) || edit.portions < 1) {
    throw new CartRuleError("Choose a positive whole number of portions.");
  }
  if (totalPence(edit) > lunchBudget) {
    throw new CartRuleError("That change would exceed the £18 lunch budget.");
  }
  if (edit.portions === current.portions && edit.drink === current.drink)
    return current;
  return {
    portions: edit.portions,
    drink: edit.drink,
    revision: current.revision + 1,
  };
}
