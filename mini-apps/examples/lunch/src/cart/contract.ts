import { z } from "zod";

export const cartActions = {
  open: "open_cart",
  edit: "update_cart",
} as const;

export const cartEditSchema = z.strictObject({
  operationId: z.uuidv4(),
  revision: z.number().int().nonnegative(),
  portions: z.number().int().min(1).max(10),
  drink: z.boolean(),
});

export const cartSnapshotSchema = z.strictObject({
  status: z.literal("draft"),
  portions: z.number().int().min(1).max(10),
  drink: z.boolean(),
  revision: z.number().int().nonnegative(),
  totalPence: z.number().int().nonnegative(),
  budgetPence: z.number().int().positive(),
  currency: z.literal("GBP"),
});

export type CartEdit = z.output<typeof cartEditSchema>;
export type CartSnapshot = z.output<typeof cartSnapshotSchema>;

export const formatPrice = (pence: number) =>
  new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(
    pence / 100,
  );
