import { z } from "zod";

export const summaryState = z.strictObject({
  summary: z.string().trim().min(1).max(500),
  details: z.string().max(4000).optional(),
});
