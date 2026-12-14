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
    version: "0.3.0",
    instructions: [
      "Answer price questions with read_cart. Use open_cart when the person wants to edit visually.",
      "Show open_pickups once when asked to choose. If selectedId is null, ask the person to choose in the picker and stop. Never guess a reservation.",
      "After a view update, call read_pickups with its taskId. Use only the latest non-null selectedId for reschedule_pickup and only for a time the person requested.",
      "After a successful change, confirm the lunch and its new time from the saved result.",
    ].join(" "),
    features: [cart, pickups],
  });
}
