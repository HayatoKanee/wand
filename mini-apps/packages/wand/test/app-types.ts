import { defineAction, defineApp } from "../dist/index.js";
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
