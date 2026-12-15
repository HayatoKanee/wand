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
): TaskHost & {
  canMessage(): boolean;
  explain(taskId: string): Promise<boolean>;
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
    async explain(taskId) {
      if (!app.getHostCapabilities()?.message?.text) return false;
      // A visible user gesture requests a read, never a write. No app data
      // or user-supplied labels become instructions in the conversation.
      const result = await app.sendMessage({
        role: "user",
        content: [
          {
            type: "text",
            text: `Use ${resume}({"taskId":"${taskId}"}) to explain the saved result. Do not change anything.`,
          },
        ],
      });
      return !result.isError;
    },
    async share(taskId, revision) {
      const supports = app.getHostCapabilities()?.updateModelContext;
      if (supports?.structuredContent) {
        await app.updateModelContext({
          structuredContent: { name: resume, arguments: { taskId }, revision },
        });
      } else if (supports?.text) {
        await app.updateModelContext({
          content: [
            {
              type: "text",
              text: `Resume with ${resume}({"taskId":"${taskId}"}) at revision ${revision}.`,
            },
          ],
        });
      } else return false;
      return true;
    },
    close: () => app.close(),
  };
}
