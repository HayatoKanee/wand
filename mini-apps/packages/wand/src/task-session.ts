import type { z } from "zod";
import {
  choiceInteraction,
  describeChoice,
  type ChoiceInteraction,
} from "./choice-interaction.js";
import { hasTaskId, taskFields, taskResume } from "./task-definition.js";
import type {
  SelectControl,
  TaskActions,
  TaskState,
} from "./task-definition.js";

/** The renderer consumes validated controls without needing each app's action types. */
export interface RenderableTask {
  readonly name: string;
  readonly launch: string;
  readonly state: TaskState;
  readonly actions: TaskActions;
  readonly handoff?: { readonly name: string; readonly ask?: string };
  view(context: {
    state: z.output<TaskState>;
  }): SelectControl | readonly SelectControl[];
}

/** Keep one mounted view in sync with versioned results from either caller. */
export function createTaskSession(
  task: RenderableTask,
  launch: z.input<typeof taskResume> = {},
) {
  const session = createViewSession(task, launch);
  return {
    get canResume() {
      return session.canResume;
    },
    accept(value: unknown) {
      const result = session.accept(value);
      if (!result) return;
      const { revision, controls, taskId, interaction } = result;
      return {
        revision,
        controls,
        taskId,
        ...(interaction && { interaction }),
      };
    },
    choose: session.choose,
    resume: session.resume,
  };
}

// Built-in renderers can also submit validated values from a particular
// snapshot. Keep the public selection API limited to its offered options.
export function createViewSession(
  task: RenderableTask,
  launch: z.input<typeof taskResume> = {},
) {
  const scoped = hasTaskId(task.state);
  let revision = -1;
  let taskId = taskResume.parse(launch).taskId;
  if (taskId && !scoped) throw new Error("This task does not accept a taskId.");
  let controls: readonly SelectControl[] = [];
  const attempts = new Map<string, string>();

  function accept(raw: unknown) {
    // A read can include a description for the assistant. The view always
    // rebuilds its controls from the saved state, including after a write.
    const ask = task.handoff?.ask;
    let reported: ChoiceInteraction | undefined;
    if (
      ask !== undefined &&
      raw &&
      typeof raw === "object" &&
      "interaction" in raw
    ) {
      const { interaction, ...state } = raw;
      reported = choiceInteraction.parse(interaction);
      raw = state;
    }
    const state = task.state.parse(raw);
    const id = scoped
      ? taskFields.taskId.parse("taskId" in state ? state.taskId : undefined)
      : undefined;
    if (taskId && id !== taskId)
      throw new Error("This result belongs to another task.");
    const next = state.revision;
    if (!Number.isSafeInteger(next) || next < 0)
      throw new Error("Invalid task revision.");
    if (next < revision) return;
    const view = task.view({ state });
    const rendered: readonly SelectControl[] = Array.isArray(view)
      ? view
      : [view];
    for (const control of rendered) {
      if (!Object.hasOwn(task.actions, control.onSelect))
        throw new Error("Unknown selection action.");
    }
    const interaction =
      ask === undefined ? undefined : describeChoice(rendered, ask);
    if (reported && JSON.stringify(reported) !== JSON.stringify(interaction))
      throw new Error("The question does not match the saved task.");
    if (next > revision) attempts.clear();
    taskId = id;
    revision = next;
    controls = rendered;
    return { revision, controls, taskId, state, interaction };
  }

  function choose(control: SelectControl, value: string) {
    const option = control.options.find((item) => item.value === value);
    if (!controls.includes(control) || !option)
      throw new Error("That choice is no longer available.");
    return submit(control.onSelect, option.input);
  }

  function submit(name: string, input: object) {
    if (revision < 0) throw new Error("Open the task before editing it.");
    const key = JSON.stringify([name, input, revision]);
    const operationId = attempts.get(key) ?? crypto.randomUUID();
    const args: Record<string, unknown> = {
      ...input,
      ...(taskId && { taskId }),
      revision,
      operationId,
    };
    const schema = task.actions[name];
    if (!Object.hasOwn(task.actions, name) || !schema?.safeParse(args).success)
      throw new Error("Invalid choice arguments.");
    attempts.set(key, operationId);
    return { name, arguments: args };
  }

  function resume() {
    if (scoped && !taskId) throw new Error("Open the task before resuming it.");
    return { name: task.launch, arguments: taskId ? { taskId } : {} };
  }

  return {
    get canResume() {
      return !scoped || taskId !== undefined;
    },
    accept,
    choose,
    submit,
    resume,
  };
}
