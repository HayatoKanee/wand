import { ActionError, defineAction } from "@wand/sdk";
import { z } from "zod";
import {
  pickupActions,
  pickupEdit,
  pickupState,
  scheduleEdit,
} from "./contract.ts";
import type { PickupEdit, PickupState, ScheduleEdit } from "./contract.ts";
import { PickupError, type PickupStore } from "./store.ts";

function summary(state: PickupState) {
  return state.reservations
    .map(
      (r) =>
        `${r.label}: ${r.time}${r.id === state.selectedId ? " (selected)" : ""}`,
    )
    .join("\n");
}

export function pickupFeature(
  store: PickupStore,
  readHtml: () => Promise<string>,
) {
  const change = ({ id }: { id: string }, input: PickupEdit | ScheduleEdit) => {
    try {
      return store.change(id, input);
    } catch (error) {
      if (error instanceof PickupError) throw new ActionError(error.message);
      throw error;
    }
  };
  return {
    views: { pickups: { title: "Pickup reservations", readHtml } },
    entries: {
      pickups: {
        title: "Manage pickups",
        launch: pickupActions.open,
        resume: pickupActions.open,
        view: "pickups",
        actions: Object.values(pickupActions),
      },
    } as const,
    actions: {
      [pickupActions.open]: defineAction({
        description:
          "Open both lunch reservations for this account. Returns IDs, pickup times, selection and current revision.",
        effect: "read",
        permission: "pickup:read",
        input: z.strictObject({}),
        output: pickupState,
        run: (actor) => store.read(actor.id),
        summarize: summary,
      }),
      [pickupActions.select]: defineAction({
        description:
          "Select your lunch reservation by ID. Use its current state revision and a new operation UUID.",
        effect: "write",
        permission: "pickup:select",
        input: pickupEdit,
        output: pickupState,
        run: change,
        summarize: summary,
      }),
      [pickupActions.reschedule]: defineAction({
        description:
          "Move the selected free lunch pickup to an offered time. Supply its exact ID, the latest revision and a new operation UUID.",
        effect: "write",
        permission: "pickup:reschedule",
        input: scheduleEdit,
        output: pickupState,
        run: change,
        summarize: summary,
      }),
    },
  };
}
