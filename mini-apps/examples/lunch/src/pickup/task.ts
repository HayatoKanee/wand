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
    description:
      "Read this task's saved choice and current times without reopening the picker. Use the taskId from this conversation before changing a pickup.",
  },
  actions: {
    [pickupActions.select]: pickupEdit,
    [pickupActions.reschedule]: scheduleEdit,
  },
  view({ state }) {
    const reservations = Select({
      title: "Choose a lunch",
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
