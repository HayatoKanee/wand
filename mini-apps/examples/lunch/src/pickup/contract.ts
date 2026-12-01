import { z } from "zod";

export const pickupActions = {
  open: "open_pickups",
  select: "select_pickup",
  reschedule: "reschedule_pickup",
} as const;
export const pickupTime = z.enum(["11:30", "12:00", "12:30", "13:00"]);
const revision = z.int().nonnegative();
export const pickupEdit = z.strictObject({
  reservationId: z.uuidv4(),
  revision,
  operationId: z.uuidv4(),
});
export const scheduleEdit = pickupEdit.extend({ time: pickupTime });
export const pickupState = z.strictObject({
  revision,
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
