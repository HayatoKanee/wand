import { createBearerAuthenticator } from "@wand/sdk/bearer";
import { z } from "zod";

const accounts = z.array(
  z.looseObject({
    permissions: z.array(
      z.enum([
        "cart:read",
        "cart:write",
        "pickup:read",
        "pickup:select",
        "pickup:reschedule",
      ]),
    ),
  }),
);

export function createLunchAuthenticator(config: string) {
  return createBearerAuthenticator(accounts.parse(JSON.parse(config)));
}
