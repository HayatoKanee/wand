import { z } from "zod";
import { ActionError, copyResult, defineAction } from "./action.js";
import type { Action, Actor, Visibility } from "./action.js";
import {
  choiceInteraction,
  choiceText,
  describeChoice,
} from "./choice-interaction.js";
import type { Task, TaskActions, TaskState } from "./task-definition.js";
import { hasTaskId, taskContext, taskResume } from "./task-definition.js";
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
  const ask = task.handoff?.ask;

  // Project the question only on reads. Receipts keep their original schema
  // and never run view code after the service has committed a change.
  function read(action: Action<z.output<State>>): Action {
    if (ask === undefined) return action;
    return {
      ...action,
      output: task.state.safeExtend({ interaction: choiceInteraction }),
      async invoke(actor, input) {
        const { data, text } = await action.invoke(actor, input);
        const interaction = describeChoice(
          task.view({ state: copyResult(data) }),
          ask,
        );
        return {
          data: { ...data, interaction },
          text: `${text}\n${choiceText(interaction)}`,
        };
      },
    };
  }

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
  const open = read(
    defineAction({
      ...server.open,
      ...common,
      summarize: server.open.summarize ?? server.summarize,
      input: scoped ? taskResume : z.strictObject({}),
      run: checked(server.open),
      effect: "read",
    }),
  );
  const reads = named(task.launch, open) as Record<
    Launch | Handoff,
    typeof open
  >;
  if (task.handoff) {
    const load = checked(server.open);
    reads[task.handoff.name] = read(
      defineAction({
        ...common,
        description: task.handoff.description,
        visibility: "model",
        permission: server.open.permission,
        effect: "read",
        input:
          ask === undefined
            ? taskResume.required()
            : taskContext.shape.arguments,
        async run(actor, input) {
          const state = await load(actor, { taskId: input.taskId });
          if (
            "expectedRevision" in input &&
            input.expectedRevision !== undefined &&
            input.expectedRevision !== state.revision
          )
            throw new ActionError(
              "This task changed after the handoff. Refresh it and ask the person to check their choice.",
            );
          return state;
        },
      }),
    );
  }
  const names = Object.keys(task.actions) as (keyof Actions & string)[];
  const writes = Object.fromEntries<Action>(
    names.map((key) => {
      if (!Object.hasOwn(server.actions, key))
        throw new Error(`Missing handler for task action "${key}".`);
      const handler = server.actions[key]!;
      if (
        key === ask &&
        handler.visibility !== undefined &&
        handler.visibility !== "app"
      )
        throw new Error("The action in handoff.ask must be a view control.");
      return [
        key,
        defineAction({
          ...handler,
          visibility: key === ask ? "app" : handler.visibility,
          ...common,
          input: task.actions[key]!,
          run: checked(handler),
          effect: "write",
        }),
      ];
    }),
  ) as Record<keyof Actions & string, Action>;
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
