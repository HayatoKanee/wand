import { ActionError, bindTask } from "@wand/sdk";
import { describePickups, pickupActions } from "./contract.ts";
import { pickups } from "./task.ts";
import type { PickupEdit, PickupState, ScheduleEdit } from "./contract.ts";
import { PickupError, type PickupService } from "./service.ts";

async function run(operation: () => PickupState | Promise<PickupState>) {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof PickupError) throw new ActionError(error.message);
    throw error;
  }
}

export function pickupFeature(
  store: PickupService,
  readHtml: () => Promise<string>,
) {
  const change = ({ id }: { id: string }, input: PickupEdit | ScheduleEdit) =>
    run(() => store.change(id, input));
  return bindTask(pickups, {
    title: "Manage pickups",
    readHtml,
    summarize: describePickups,
    open: {
      description:
        "Show the reservation picker so the person can choose. Pass taskId to reopen a specific picker. Omit it only to start a new task.",
      permission: "pickup:read",
      run: (actor, { taskId }) => run(() => store.read(actor.id, taskId)),
    },
    actions: {
      [pickupActions.select]: {
        visibility: "app",
        description:
          "Select your lunch reservation by ID. Use its taskId, current revision and a new operation UUID.",
        permission: "pickup:select",
        run: change,
      },
      [pickupActions.reschedule]: {
        description:
          "Move a free pickup to an offered time. Only call after read_pickups returns a non-null selectedId. Use that selectedId as reservationId, the same taskId, the latest revision and a new operation UUID.",
        permission: "pickup:reschedule",
        run: change,
      },
    },
  });
}
