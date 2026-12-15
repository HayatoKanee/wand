import { z } from "zod";
import { ActionError, defineAction } from "./action.js";
import type { Actor, Visibility } from "./action.js";
import type { Task, TaskActions, TaskState } from "./task-definition.js";
import { hasTaskId, taskResume } from "./task-definition.js";
import { named } from "./named.js";

interface Handler<State extends TaskState, Input> {
  description: string;
  visibility?: Visibility;
  permission: string;
  run(actor: Actor, input: Input): z.input<State> | Promise<z.input<State>>;
}

/** Bind only on the server. The returned parts compose with defineApp. */
export function bindTask<
  Name extends string,
  State extends TaskState,
  Launch extends string,
  Actions extends TaskActions,
  Handoff extends string = never,
>(
  task: Task<Name, State, Launch, Actions, Handoff>,
  server: {
    title: string;
    readHtml(): string | Promise<string>;
    summarize(state: z.output<State>): string;
    open: Handler<State, z.output<typeof taskResume>> & {
      /** Explain how to use the view once, without repeating it on reads. */
      summarize?(state: z.output<State>): string;
    };
    actions: {
      [K in keyof Actions]: Handler<State, z.output<Actions[K]>> & {
        approval?: "none" | "required";
      };
    };
  },
) {
  const common = { output: task.state, summarize: server.summarize };
  const scoped = hasTaskId(task.state);
  function checked<Input>(handler: Handler<State, Input>) {
    return async (actor: Actor, input: Input) => {
      const result = await handler.run(actor, input);
      if (
        scoped &&
        input &&
        typeof input === "object" &&
        "taskId" in input &&
        input.taskId !== undefined &&
        (!("taskId" in result) || result.taskId !== input.taskId)
      )
        throw new ActionError("The service returned a different task.");
      return result;
    };
  }
  const open = defineAction({
    ...server.open,
    ...common,
    summarize: server.open.summarize ?? server.summarize,
    input: scoped ? taskResume : z.strictObject({}),
    run: checked(server.open),
    effect: "read",
  });
  const reads = named(task.launch, open) as Record<
    Launch | Handoff,
    typeof open
  >;
  if (task.handoff) {
    reads[task.handoff.name] = defineAction({
      ...common,
      description: task.handoff.description,
      visibility: "model",
      permission: server.open.permission,
      effect: "read",
      input: taskResume.required(),
      run: checked(server.open),
    });
  }
  const names = Object.keys(task.actions) as (keyof Actions & string)[];
  const writes = Object.fromEntries(
    names.map((key) => {
      if (!Object.hasOwn(server.actions, key))
        throw new Error(`Missing handler for task action "${key}".`);
      return [
        key,
        defineAction({
          ...server.actions[key],
          ...common,
          input: task.actions[key]!,
          run: checked(server.actions[key]!),
          effect: "write",
        }),
      ];
    }),
  ) as Record<keyof Actions & string, ReturnType<typeof defineAction>>;
  return {
    actions: { ...reads, ...writes },
    views: named(task.name, { title: task.title, readHtml: server.readHtml }),
    entries: named(task.name, {
      title: server.title,
      launch: task.launch,
      resume: task.handoff?.name ?? task.launch,
      view: task.name,
      actions: [
        task.launch,
        ...(task.handoff ? [task.handoff.name] : []),
        ...names,
      ],
    }),
  };
}
