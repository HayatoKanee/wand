// Optional inference for the lunch acceptance test. No product credentials,
// network destinations or executable commands come from the model.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Client, CallToolResult } from "@modelcontextprotocol/client";
import { z } from "zod";

const completion = z.object({
  choices: z.tuple([
    z.object({
      finish_reason: z.string(),
      message: z.object({
        content: z.string().nullish(),
        tool_calls: z
          .array(
            z.object({
              id: z.string().min(1),
              type: z.literal("function"),
              function: z.object({ name: z.string(), arguments: z.string() }),
            }),
          )
          .max(1)
          .nullish(),
      }),
    }),
  ]),
});

type Run = (args: Record<string, unknown>) => Promise<CallToolResult>;
type Message = z.output<typeof completion>["choices"][0]["message"];

export function localInference() {
  const { WAND_LLM_URL: url, WAND_LLM_MODEL: model } = process.env;
  assert.ok(
    url && model,
    "Set WAND_LLM_URL=http://127.0.0.1:PORT/v1 and WAND_LLM_MODEL.",
  );
  const endpoint = new URL(url);
  assert.ok(
    endpoint.protocol === "http:" &&
      endpoint.hostname === "127.0.0.1" &&
      /^\/v1\/?$/.test(endpoint.pathname) &&
      !endpoint.search &&
      !endpoint.hash &&
      !endpoint.username &&
      !endpoint.password,
    "Use a loopback endpoint or forward a local inference service over SSH.",
  );
  endpoint.pathname = "/v1/chat/completions";
  return async (client: Client) => {
    const { tools: catalog } = await client.listTools();
    const tools = catalog
      .filter((tool) => {
        const ui = tool._meta?.ui;
        if (!ui || typeof ui !== "object" || !("visibility" in ui)) return true;
        return Array.isArray(ui.visibility) && ui.visibility.includes("model");
      })
      .map(({ name, description, inputSchema }) => ({
        type: "function",
        function: { name, description, parameters: inputSchema },
      }));
    const names = tools.map((tool) => tool.function.name);
    const instructions = client.getInstructions();
    assert.ok(instructions);
    return {
      names,
      conversation() {
        const system = { role: "system", content: instructions };
        const messages: object[] = [system];
        async function next() {
          const response = await fetch(endpoint, {
            method: "POST",
            redirect: "error",
            signal: AbortSignal.timeout(180_000),
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              model,
              messages,
              tools,
              temperature: 0,
              max_tokens: 4096,
              stream: false,
              ...(process.env.WAND_LLM_THINKING === "off" && {
                chat_template_kwargs: { enable_thinking: false },
              }),
            }),
          });
          assert.ok(response.ok, `Inference returned HTTP ${response.status}.`);
          const { message, finish_reason } = completion.parse(
            await response.json(),
          ).choices[0];
          assert.ok(
            ["stop", "tool_calls"].includes(finish_reason),
            `Incomplete model reply (${finish_reason}).`,
          );
          messages.push({ role: "assistant", ...message });
          return message;
        }
        // Expectations stay local. Never force a tool choice, repair arguments,
        // or execute an unexpected call.
        async function dispatch(message: Message, expected: string, run: Run) {
          const tool = message.tool_calls?.[0];
          assert.equal(
            tool?.function.name,
            expected,
            `Expected ${expected}, got ${tool?.function.name ?? "text"}`,
          );
          assert.ok(tool && names.includes(tool.function.name));
          const args = z
            .record(z.string(), z.unknown())
            .parse(JSON.parse(tool.function.arguments));
          const result = await run(args);
          assert.ok(!result.isError, `${expected} was rejected`);
          const { content, structuredContent } = result;
          messages.push({
            role: "tool",
            tool_call_id: tool.id,
            name: expected,
            content: JSON.stringify({ content, structuredContent }),
          });
          console.log(`  model → ${expected}`);
          return result;
        }
        return {
          user(content: string, context?: object) {
            const operationId = randomUUID();
            // Preserve turn order and keep widget data out of the system prompt.
            // A prior tool result may predate the person's click.
            system.content =
              instructions +
              "\n" +
              `For a write this turn use operationId ${operationId}. Reuse it on retry.`;
            messages.push({
              role: "user",
              content: context
                ? `[MCP Apps update since last turn] ${JSON.stringify(context)}\n${content}`
                : content,
            });
            return operationId;
          },
          async call(expected: string, run: Run) {
            return dispatch(await next(), expected, run);
          },
          async answer(
            pattern: RegExp,
            optionalRead?: { name: string; run: Run },
          ) {
            let message = await next();
            if (optionalRead && message.tool_calls?.length) {
              await dispatch(message, optionalRead.name, optionalRead.run);
              message = await next();
            }
            assert.ok(
              !message.tool_calls?.length,
              `Expected text, got ${message.tool_calls?.[0]?.function.name}`,
            );
            const text = message.content
              ?.normalize("NFKC")
              .replace(/[\s*_`]/gu, "");
            assert.ok(
              text && pattern.test(text),
              `Model answer did not match ${pattern}.`,
            );
          },
        };
      },
    };
  };
}
