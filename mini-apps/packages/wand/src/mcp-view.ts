import { App } from "@modelcontextprotocol/ext-apps";
import type { CallToolResult } from "@modelcontextprotocol/client";
import type { TaskHost, TaskResponse } from "./task-controller.js";

function response(
  result: Pick<CallToolResult, "content" | "isError" | "structuredContent">,
): TaskResponse {
  if (!result.isError) return { value: result.structuredContent };
  const detail = result.content?.find((item) => item.type === "text");
  return {
    error:
      (detail?.type === "text" && detail.text) ||
      "Unable to perform that action.",
  };
}

/** Translate MCP Apps messages at the edge. Credentials and full state stay out of hints. */
export function mcpViewHost(
  name: string,
  resume: string,
  { pinRevision = false }: { pinRevision?: boolean } = {},
): TaskHost & {
  canMessage(): boolean;
  explain(taskId: string, expectedRevision?: number): Promise<boolean>;
} {
  const app = new App({ name, version: "0.1.0" }, {});
  return {
    async connect(events) {
      app.ontoolinput = (input) => events.input(input.arguments ?? {});
      app.ontoolresult = (result) => events.result(response(result));
      app.onteardown = () => {
        events.stop();
        return {};
      };
      await app.connect();
    },
    async call(command) {
      return response(await app.callServerTool(command));
    },
    canMessage() {
      return !!app.getHostCapabilities()?.message?.text;
    },
    async explain(taskId, expectedRevision) {
      if (!app.getHostCapabilities()?.message?.text) return false;
      // A visible user gesture requests a read, never a write. No app data
      // or user-supplied labels become instructions in the conversation.
      const args = JSON.stringify({ taskId, expectedRevision });
      const text =
        expectedRevision === undefined
          ? `Use ${resume}(${args}) to explain the saved result. Do not change anything.`
          : `Use ${resume}(${args}) to read my saved choice. If it changed, ask me to check it again. Do not make any changes.`;
      const result = await app.sendMessage({
        role: "user",
        content: [{ type: "text", text }],
      });
      return !result.isError;
    },
    async share(taskId, revision) {
      const supports = app.getHostCapabilities()?.updateModelContext;
      // Pass the exact read arguments. A host can forward them without
      // translating a revision from the surrounding conversation.
      const args = pinRevision
        ? { taskId, expectedRevision: revision }
        : { taskId };
      if (supports?.structuredContent) {
        await app.updateModelContext({
          structuredContent: { name: resume, arguments: args, revision },
        });
      } else if (supports?.text) {
        await app.updateModelContext({
          content: [
            {
              type: "text",
              text: `Resume with ${resume}(${JSON.stringify(args)}) at revision ${revision}.`,
            },
          ],
        });
      } else return false;
      return true;
    },
    close: () => app.close(),
  };
}
