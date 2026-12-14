import { z } from "zod";

/** Spread these into the state and writes of a task that can have multiple instances. */
export const taskFields = {
  taskId: z.uuidv4(),
  revision: z.int().nonnegative(),
};
export const taskEditFields = { ...taskFields, operationId: z.uuidv4() };
export const taskResume = z.strictObject({
  taskId: taskFields.taskId.optional(),
});

export interface SelectControl<
  Name extends string = string,
  Input extends object = object,
> {
  readonly kind: "select";
  readonly title: string;
  readonly presentation: "buttons" | "menu";
  readonly value: string | null;
  readonly onSelect: Name;
  readonly options: readonly {
    value: string;
    label: string;
    detail?: string;
    input: Input;
  }[];
}

/** Describe a choice without importing a renderer or a server handler. */
export function Select<
  const Name extends string,
  const Value extends string,
  Input extends object,
>(props: {
  title: string;
  presentation?: "buttons" | "menu";
  value: NoInfer<Value> | null;
  options: readonly (
    Value | { value: Value; label: string; detail?: string }
  )[];
  onSelect: Name;
  input(value: NoInfer<Value>): Input;
}): SelectControl<Name, Input> {
  const values = new Set<string>();
  const options = props.options.map((option) => {
    const item =
      typeof option === "string" ? { value: option, label: option } : option;
    if (!item.value || values.has(item.value))
      throw new Error("Each choice needs a unique, nonempty value.");
    values.add(item.value);
    return { ...item, input: props.input(item.value) };
  });
  if (props.value !== null && !values.has(props.value))
    throw new Error("The selected value must be an available choice.");
  return {
    kind: "select",
    title: props.title,
    presentation: props.presentation ?? "menu",
    value: props.value,
    onSelect: props.onSelect,
    options,
  };
}

export type TaskState = z.ZodObject<{ revision: z.ZodNumber }>;
export type TaskActions = Record<
  string,
  z.ZodObject<{
    revision: z.ZodNumber;
    operationId: z.ZodType<string, string>;
  }>
>;

type Choice<Actions extends TaskActions> = {
  [K in keyof Actions & string]: SelectControl<
    K,
    Omit<z.input<Actions[K]>, keyof typeof taskEditFields>
  >;
}[keyof Actions & string];

export interface Task<
  Name extends string,
  State extends TaskState,
  Launch extends string,
  Actions extends TaskActions,
> {
  readonly name: Name;
  readonly title: string;
  readonly state: State;
  readonly launch: Launch;
  readonly actions: Actions;
  view(context: {
    state: z.output<State>;
  }): Choice<NoInfer<Actions>> | readonly Choice<NoInfer<Actions>>[];
}

export const taskContext = z.strictObject({
  name: z.string(),
  arguments: z.strictObject({ taskId: taskFields.taskId }),
  revision: taskFields.revision,
});

export function hasTaskId(schema: TaskState) {
  return Object.hasOwn(schema.shape, "taskId");
}

/** A launch without arguments starts a new instance of a scoped task. */
export function defineTask<
  const Name extends string,
  State extends TaskState,
  const Launch extends string,
  const Actions extends TaskActions,
>(
  task: Task<Name, State, Launch, Actions> & {
    actions: z.output<NoInfer<State>> extends { taskId: string }
      ? Record<keyof Actions, z.ZodObject<{ taskId: z.ZodUUID }>>
      : unknown;
  },
): Task<Name, State, Launch, Actions> {
  if (Object.hasOwn(task.actions, task.launch))
    throw new Error("A task cannot use its launch action for a write.");
  const scoped = hasTaskId(task.state);
  for (const schema of [task.state, ...Object.values(task.actions)]) {
    const field = "taskId" in schema.shape ? schema.shape.taskId : undefined;
    if (scoped ? !(field instanceof z.ZodUUID) : !!field)
      throw new Error("Declare a UUID taskId in the state and every write.");
  }
  return task;
}

/** The renderer consumes validated controls without needing each app's action types. */
export interface RenderableTask {
  readonly name: string;
  readonly launch: string;
  readonly state: TaskState;
  readonly actions: TaskActions;
  view(context: {
    state: z.output<TaskState>;
  }): SelectControl | readonly SelectControl[];
}

/** Keep one mounted view in sync with versioned results from either caller. */
export function createTaskSession(task: RenderableTask) {
  const scoped = hasTaskId(task.state);
  let revision = -1;
  let taskId: string | undefined;
  let controls: readonly SelectControl[] = [];
  const attempts = new Map<string, string>();

  function accept(raw: unknown) {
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
    if (next > revision) attempts.clear();
    taskId = id;
    revision = next;
    controls = rendered;
    return { revision, controls, taskId };
  }

  function choose(control: SelectControl, value: string) {
    const option = control.options.find((item) => item.value === value);
    if (!controls.includes(control) || !option)
      throw new Error("That choice is no longer available.");
    const name = control.onSelect;
    const key = JSON.stringify([name, option.input, revision]);
    const operationId = attempts.get(key) ?? crypto.randomUUID();
    const args: Record<string, unknown> = {
      ...option.input,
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

  return { accept, choose, resume };
}
