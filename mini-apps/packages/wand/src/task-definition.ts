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
  Handoff extends string = string,
> {
  readonly name: Name;
  readonly title: string;
  readonly state: State;
  readonly launch: Launch;
  /** Add a model-visible read that resumes this task without opening another view. */
  readonly handoff?: {
    name: Handoff;
    description: string;
    /** Project this Select's question and saved answer on open and resume. */
    ask?: keyof NoInfer<Actions> & string;
  };
  readonly actions: Actions;
  view(context: {
    state: z.output<State>;
  }): Choice<NoInfer<Actions>> | readonly Choice<NoInfer<Actions>>[];
}

export const taskContext = z
  .strictObject({
    name: z.string(),
    arguments: taskResume.required().extend({
      expectedRevision: taskFields.revision
        .optional()
        .describe(
          "Use the revision shared by the view to check that the answer has not changed.",
        ),
    }),
    revision: taskFields.revision,
  })
  .refine(
    ({ arguments: args, revision }) =>
      args.expectedRevision === undefined || args.expectedRevision === revision,
    "The read must refer to the revision shared by the view.",
  );

export function hasTaskId(schema: TaskState) {
  return Object.hasOwn(schema.shape, "taskId");
}

/** A launch without arguments starts a new instance of a scoped task. */
export function defineTask<
  const Name extends string,
  State extends TaskState,
  const Launch extends string,
  const Actions extends TaskActions,
  const Handoff extends string = never,
>(
  task: Task<Name, State, Launch, Actions, Handoff> & {
    actions: z.output<NoInfer<State>> extends { taskId: string }
      ? Record<keyof Actions, z.ZodObject<{ taskId: z.ZodUUID }>>
      : unknown;
  },
): Task<Name, State, Launch, Actions, Handoff> {
  if (Object.hasOwn(task.actions, task.launch))
    throw new Error("A task cannot use its launch action for a write.");
  const scoped = hasTaskId(task.state);
  if (task.handoff) {
    if (!scoped) throw new Error("A handoff requires a taskId.");
    const { ask } = task.handoff;
    if (ask !== undefined) {
      if (!Object.hasOwn(task.actions, ask))
        throw new Error("handoff.ask must name a declared selection action.");
      if (Object.hasOwn(task.state.shape, "interaction"))
        throw new Error("handoff.ask reserves the interaction result field.");
    }
    if (
      (task.handoff.name as string) === task.launch ||
      Object.hasOwn(task.actions, task.handoff.name)
    )
      throw new Error("The handoff needs a distinct read tool name.");
  }
  for (const schema of [task.state, ...Object.values(task.actions)]) {
    const field = "taskId" in schema.shape ? schema.shape.taskId : undefined;
    const uuidV4 =
      field instanceof z.ZodUUID &&
      "version" in field.def &&
      field.def.version === "v4";
    if (scoped ? !uuidV4 : field !== undefined)
      throw new Error("Declare a UUID v4 taskId in the state and every write.");
  }
  return task;
}
