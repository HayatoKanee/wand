import { defineSummary } from "../dist/summary.js";
import { registerWandApp } from "../dist/mcp.js";
import type { McpServer } from "@modelcontextprotocol/server";
import { bindTask, defineAction, defineApp } from "../dist/index.js";
import { defineTask, Select } from "../dist/task.js";
import { z } from "zod";

const open = defineAction({
  description: "Read draft",
  permission: "read",
  effect: "read",
  input: z.strictObject({}),
  output: z.strictObject({}),
  run: () => ({}),
  summarize: () => "Draft",
});

const revision = z.int().nonnegative();
const task = defineTask({
  name: "delivery",
  title: "Delivery window",
  state: z.strictObject({ revision, slot: z.string() }),
  launch: "open",
  actions: {
    book: z.strictObject({
      revision,
      operationId: z.uuidv4(),
      slot: z.string(),
    }),
  },
  view: ({ state }) =>
    Select({
      title: "Time",
      value: state.slot,
      options: [state.slot],
      onSelect: "book",
      input: (slot) => ({ slot }),
    }),
});
defineTask({
  ...task,
  view: () =>
    // @ts-expect-error Only a declared write can handle a selection.
    Select({
      title: "Time",
      value: null,
      options: ["a"],
      onSelect: "oops",
      input: (slot) => ({ slot }),
    }),
});
defineTask({
  ...task,
  view: () =>
    // @ts-expect-error book requires the slot in its input.
    Select({
      title: "Time",
      value: null,
      options: ["a"],
      onSelect: "book",
      input: () => ({}),
    }),
});
bindTask(task, {
  title: "Open",
  readHtml: () => "",
  summarize: (state) => state.slot,
  open: {
    description: "Open",
    permission: "read",
    run: () => ({ revision: 0, slot: "a" }),
  },
  // @ts-expect-error The server needs a handler for book.
  actions: {},
});
const entry = {
  title: "Open",
  launch: "open",
  resume: "open",
  view: "cart",
  actions: ["open"],
} as const;
defineApp({
  id: "example.draft",
  title: "Draft",
  version: "0.1.0",
  actions: { open },
  views: { cart: { title: "Cart", readHtml: () => "" } },
  entries: {
    valid: entry,
    // @ts-expect-error The entry must reference an action in this app.
    badLaunch: { ...entry, launch: "oops" },
    // @ts-expect-error Resumption uses an action declared by this app.
    badResume: { ...entry, resume: "oops" },
    // @ts-expect-error The named view must exist in this app.
    badView: { ...entry, view: "carts" },
    // @ts-expect-error Each permitted widget action must exist.
    badAction: { ...entry, actions: ["oops"] },
  },
});

defineTask({
  ...task,
  state: task.state.extend({ taskId: z.uuidv4() }),
  // @ts-expect-error All writes on a scoped task need its ID.
  actions: task.actions,
});

const draft = {
  actions: { open },
  views: { cart: { title: "Cart", readHtml: () => "" } },
  entries: { draft: entry },
} as const;
const identity = { id: "example.draft", title: "Draft", version: "0.1.0" };
defineApp({ ...identity, features: [draft] });
defineApp({
  ...identity,
  // @ts-expect-error An entry cannot rely on a different feature's view.
  features: [draft, { ...draft, views: { other: draft.views.cart } }],
});
// @ts-expect-error A feature list cannot silently replace top-level actions.
defineApp({ ...identity, ...draft, features: [draft] });

const summary = defineSummary({
  name: "status",
  title: "Status",
  permission: "status:read",
  read: (actor) => ({ summary: actor.id }),
});
const appWithSummary = defineApp({
  id: "app.status",
  title: "Status",
  version: "1.0.0",
  features: [summary],
});
const launch: "open_status" = summary.entries.status.launch;
// @ts-expect-error Generated summary names must stay literal.
void summary.actions.open_other;
declare const server: McpServer;
const remove: () => void = registerWandApp(
  server,
  appWithSummary,
  async (context) =>
    context.http?.req ? { id: "test", permissions: [] } : null,
);
// @ts-expect-error Registration needs a per-request actor resolver.
registerWandApp(server, appWithSummary);
// @ts-expect-error A fixed identity cannot replace the resolver on a shared server.
registerWandApp(server, appWithSummary, { id: "test", permissions: [] });
void remove;
void launch;
