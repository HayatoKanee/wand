// Compiled and executed outside the workspace, with only the SDK and Zod installed.
import { defineAction, defineApp, validateProfile } from "@wand/sdk";
import { createBearerAuthenticator } from "@wand/sdk/bearer";
import { mountTask } from "@wand/sdk/dom";
import { createMcpHandlerForApp } from "@wand/sdk/mcp";
import type { Runtime } from "@wand/sdk/runtime";
import { taskFields } from "@wand/sdk/task";
import schema from "@wand/sdk/profile.schema.json" with { type: "json" };
import { z } from "zod";

const assets: Pick<Runtime, "readView"> = {
  readView: async () => "<main></main>",
};
const read = defineAction({
  description: "Read the current revision.",
  effect: "read",
  permission: "record:read",
  input: z.strictObject({}),
  output: z.strictObject({ revision: taskFields.revision }),
  run: () => ({ revision: 7 }),
  summarize: ({ revision }) => `Revision ${revision}`,
});
const app = defineApp({
  id: "example.records",
  title: "Records",
  version: "1.0.0",
  features: [
    {
      actions: { read },
      views: {
        record: { title: "Record", readHtml: () => assets.readView("record") },
      },
      entries: {
        record: {
          title: "Read",
          launch: "read",
          resume: "read",
          view: "record",
          actions: ["read"],
        },
      },
    },
  ],
});
const profile = validateProfile(app.profile);
if (schema.type !== "object" || profile.entries.record?.state.resume !== "read")
  throw new Error("The installed manifest contract is incomplete.");
const actor = { id: "consumer", permissions: ["record:read"] };
const result = await app.actions.read!.invoke(actor, {});
if (result.text !== "Revision 7" || result.data.revision !== 7)
  throw new Error("The installed action failed.");
const handle = createMcpHandlerForApp(app, {
  authenticate: createBearerAuthenticator([]),
});
const response = await handle(
  new Request("http://127.0.0.1/api/mcp", { method: "POST" }),
);
if (response.status !== 401 || typeof mountTask !== "function")
  throw new Error("The installed adapters are unavailable.");
