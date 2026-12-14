import { createMcpHandlerForApp } from "@wand/sdk/mcp";
import { lunch } from "../../../src/server/app.ts";
import { createLunchAuthenticator } from "../../../src/server/auth.ts";

export const runtime = "nodejs";

const handle = createMcpHandlerForApp(lunch, {
  authenticate: createLunchAuthenticator(
    process.env.WAND_LUNCH_IDENTITIES ?? "[]",
  ),
});

export { handle as GET, handle as POST, handle as DELETE };
