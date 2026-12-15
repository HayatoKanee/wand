import { defineTask, Select } from "@wand/sdk/task";
import {
  pickupActions,
  pickupEdit,
  pickupState,
  pickupTime,
  scheduleEdit,
} from "./contract.ts";

export const pickups = defineTask({
  name: "pickups",
  title: "Pickup reservations",
  state: pickupState,
  launch: pickupActions.open,
  handoff: {
    name: pickupActions.read,
    ask: pickupActions.select,
    description:
      "Read the saved answer and current times for this conversation's taskId. If interaction.status is needs_input, ask its question and wait. If unavailable, stop.",
  },
  actions: {
    [pickupActions.select]: pickupEdit,
    [pickupActions.reschedule]: scheduleEdit,
  },
  view({ state }) {
    const reservations = Select({
      title: "Which pickup would you like to change?",
      presentation: "buttons",
      value: state.selectedId,
      options: state.reservations.map(({ id, label, time }) => ({
        value: id,
        label,
        detail: time,
      })),
      onSelect: pickupActions.select,
      input: (reservationId) => ({ reservationId }),
    });
    const selected = state.reservations.find(
      ({ id }) => id === state.selectedId,
    );
    if (!selected) return reservations;
    return [
      reservations,
      Select({
        title: `Pickup time · ${selected.label}`,
        value: selected.time,
        options: pickupTime.options,
        onSelect: pickupActions.reschedule,
        input: (time) => ({ reservationId: selected.id, time }),
      }),
    ];
  },
});
