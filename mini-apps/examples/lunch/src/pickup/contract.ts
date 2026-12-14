import { z } from "zod";
import { taskEditFields, taskFields } from "@wand/sdk/task";

export const pickupActions = {
  open: "open_pickups",
  read: "read_pickups",
  select: "select_pickup",
  reschedule: "reschedule_pickup",
} as const;
export const pickupTime = z.enum(["11:30", "12:00", "12:30", "13:00"]);
export const pickupEdit = z.strictObject({
  ...taskEditFields,
  reservationId: z.uuidv4(),
});
export const scheduleEdit = pickupEdit.extend({ time: pickupTime });
export const pickupState = z.strictObject({
  ...taskFields,
  selectedId: z.uuidv4().nullable(),
  reservations: z
    .array(
      z.strictObject({
        id: z.uuidv4(),
        label: z.string().min(1),
        time: pickupTime,
      }),
    )
    .length(2),
});
export type PickupState = z.infer<typeof pickupState>;
export type PickupEdit = z.infer<typeof pickupEdit>;
export type ScheduleEdit = z.infer<typeof scheduleEdit>;

export function describePickups(state: PickupState) {
  return [
    ...(state.selectedId === null
      ? [
          "No reservation selected. Ask the person to choose one before changing the time.",
        ]
      : []),
    ...state.reservations.map(
      (r) =>
        `${r.label}: ${r.time}${r.id === state.selectedId ? " (selected)" : ""}`,
    ),
    `Task ${state.taskId} · revision ${state.revision}`,
  ].join("\n");
}
