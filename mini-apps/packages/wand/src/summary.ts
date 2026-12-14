import { z } from "zod";
import { defineAction, type Actor } from "./action.js";
import { named } from "./named.js";
import { summaryHtml } from "./summary-html.js";
import { summaryState } from "./summary-state.js";

type Summary = z.output<typeof summaryState>;
export type SummaryReader = (actor: Actor) => Summary | Promise<Summary>;

/** One product read, exposed as a text answer and a refreshable MCP Apps view. */
export function defineSummary<const Name extends string>(options: {
  name: Name;
  title: string;
  permission: string;
  read: SummaryReader;
}) {
  const { name, title, permission, read } = options;
  if (!/^[a-z][a-z0-9_-]{0,58}$/.test(name))
    throw new Error("Use a lowercase feature key of at most 59 characters.");
  const launch = `open_${name}` as const;
  const resume = `read_${name}` as const;
  const shared = {
    permission,
    effect: "read" as const,
    input: z.strictObject({}),
    output: summaryState,
    run: (actor: Actor) => read(actor),
    summarize: ({ summary, details }: Summary) =>
      details ? `${summary}\n${details}` : summary,
  };
  const open = defineAction({
    ...shared,
    description: `Open ${title} for the signed-in account when the person wants a view they can refresh. For a text update, use ${resume}.`,
  });
  const current = defineAction({
    ...shared,
    description: `Fetch live ${title} data for the signed-in account. Call this before answering status or update questions about ${title}. Report only the returned facts. No ID is needed.`,
  });
  return {
    actions: { ...named(launch, open), ...named(resume, current) },
    views: named(name, {
      title,
      // Only a validated tool name goes into the document. Data arrives through MCP.
      readHtml: () => summaryHtml.replace("__WAND_READ__", resume),
    }),
    entries: named(name, {
      title,
      launch,
      resume,
      view: name,
      actions: [launch, resume],
    }),
  };
}
