import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { Actor } from "./action.js";

const tokenFormat = /^[A-Za-z0-9_-]{43}$/;
const identities = z.array(
  z.strictObject({
    id: z.string().min(1).max(120),
    token: z.string().regex(tokenFormat),
    permissions: z.array(z.string().min(1).max(120)),
  }),
);
const digest = (token: string) => createHash("sha256").update(token).digest();

export function createBearerAuthenticator(config: unknown) {
  const configured = identities.parse(config);
  if (
    new Set(configured.map(({ token }) => token)).size !== configured.length
  ) {
    throw new Error("Each bearer credential must be distinct.");
  }
  const actors = configured.map(({ id, token, permissions }) => ({
    hash: digest(token),
    actor: { id, permissions },
  }));

  return (request: Request): Actor | null => {
    const token = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(
      request.headers.get("authorization") ?? "",
    )?.[1];
    if (!token) return null;
    const hash = digest(token);
    return (
      actors.find((candidate) => timingSafeEqual(candidate.hash, hash))
        ?.actor ?? null
    );
  };
}
