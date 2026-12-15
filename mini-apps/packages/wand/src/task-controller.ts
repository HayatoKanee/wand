import { createViewSession, type RenderableTask } from "./task-session.js";
import type { SelectControl } from "./task-definition.js";

type Session = ReturnType<typeof createViewSession>;
type Snapshot = NonNullable<ReturnType<Session["accept"]>>;
type Command = ReturnType<Session["choose"]>;
export type TaskResponse = { value: unknown } | { error: string };

export interface TaskHost {
  connect(events: {
    input(args: Record<string, unknown>): void;
    result(result: TaskResponse): void;
    stop(): void;
  }): Promise<void>;
  call(command: Command): Promise<TaskResponse>;
  share?(taskId: string, revision: number): Promise<void>;
  close(): Promise<void>;
}

export interface ViewState {
  snapshot?: Snapshot;
  error: string;
  pending: boolean;
  enabled: boolean;
  canRefresh: boolean;
}

/** One session per mount. The host can also send results from another caller. */
export function connectTask(
  task: RenderableTask,
  host: TaskHost,
  render: (state: ViewState) => void,
) {
  let session: Session | undefined;
  let snapshot: Snapshot | undefined;
  let phase: "connecting" | "ready" | "calling" | "stopped" | "disposed" =
    "connecting";
  let error = "";

  function update() {
    const enabled = phase === "ready";
    render({
      snapshot,
      error,
      pending: phase === "calling",
      enabled,
      canRefresh: enabled && !!session?.canResume,
    });
  }

  function stop() {
    if (phase === "stopped" || phase === "disposed") return;
    phase = "stopped";
    update();
  }

  function receive(result: TaskResponse) {
    if (phase === "stopped" || phase === "disposed") return;
    if ("error" in result) {
      error = result.error;
      update();
      return;
    }
    try {
      // Some hosts deliver a launch result without a preceding input event.
      session ??= createViewSession(task);
      const next = session.accept(result.value);
      if (!next) return;
      snapshot = next;
      error = "";
    } catch {
      error = session?.canResume
        ? "Unable to read the saved task. Refresh to try again."
        : "Unable to read the task. Reopen it in the host.";
      update();
      return;
    }
    update();
    if (snapshot.taskId) {
      // Sharing a reference is optional and cannot change a saved outcome.
      void host.share?.(snapshot.taskId, snapshot.revision).catch(() => {});
    }
  }

  async function invoke(build: (current: Session) => Command) {
    if (phase !== "ready" || !session) return;
    let command: Command;
    try {
      command = build(session);
    } catch {
      error = "This choice is no longer available. Refresh the task.";
      update();
      return;
    }
    const before = snapshot?.revision;
    phase = "calling";
    error = "";
    update();
    try {
      const result = await host.call(command);
      // A newer host notification can arrive while this reply is in flight.
      if ("value" in result || snapshot?.revision === before) receive(result);
    } catch {
      if (phase === "calling" && snapshot?.revision === before)
        error =
          command.name === task.launch
            ? "Unable to refresh the task. Try again."
            : "Could not confirm the result. Refresh or retry the same choice.";
    } finally {
      if (phase === "calling") {
        phase = "ready";
        update();
      }
    }
  }

  async function start() {
    try {
      await host.connect({
        input(args) {
          if (phase === "stopped" || phase === "disposed" || session) return;
          try {
            session = createViewSession(task, args);
            update();
          } catch {
            error = "The host supplied invalid task arguments.";
            stop();
          }
        },
        result: receive,
        stop,
      });
      if (phase === "connecting") {
        phase = "ready";
        update();
      }
    } catch {
      if (phase === "connecting") {
        error = "Could not connect to the host.";
        stop();
      }
    }
  }

  update();
  void start();
  return {
    submit: (source: Snapshot, name: string, input: object) =>
      invoke((current) => {
        if (snapshot !== source) throw new Error("The task has changed.");
        return current.submit(name, input);
      }),
    choose: (control: SelectControl, value: string) =>
      invoke((current) => current.choose(control, value)),
    refresh: () =>
      session?.canResume
        ? invoke((current) => current.resume())
        : Promise.resolve(),
    dispose() {
      if (phase === "disposed") return;
      stop();
      phase = "disposed";
      void host.close().catch(() => {});
    },
  };
}
