import { defineApp } from "@wand/sdk";
import type { Runtime } from "@wand/sdk/runtime";
import { cartFeature } from "../cart/feature.ts";
import { pickupFeature } from "../pickup/feature.ts";
import { PickupStore } from "../pickup/store.ts";
import { SqliteCartStore } from "./sqlite-cart.ts";

export default function createApp(runtime: Runtime) {
  const cart = cartFeature(new SqliteCartStore(runtime.openDatabase), () =>
    runtime.readView("widget"),
  );
  const pickups = pickupFeature(new PickupStore(runtime), () =>
    runtime.readView("pickups"),
  );

  return defineApp({
    id: "example.lunch",
    title: "Lunch cart",
    version: "0.4.0",
    instructions: [
      "Answer price questions with read_cart. Use open_cart when the person wants to edit visually.",
      "Open the picker once with open_pickups. For needs_input, ask the returned question and wait for the person. For unavailable, stop.",
      "Before rescheduling, call read_pickups with this turn's taskId. If two tasks could match or the person names a different lunch, ask which one. Never guess.",
      "Use only a saved, non-null selectedId for reschedule_pickup and only for a time the person requested. A choice alone does not request a change.",
      "After a successful change, confirm the lunch and its new time from the saved result.",
    ].join(" "),
    features: [cart, pickups],
  });
}
