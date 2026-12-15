import type { PickupEdit, PickupState, ScheduleEdit } from "./contract.ts";

export class PickupError extends Error {}

export interface PickupService {
  read(owner: string, taskId?: string): PickupState | Promise<PickupState>;
  change(
    owner: string,
    input: PickupEdit | ScheduleEdit,
  ): PickupState | Promise<PickupState>;
}
