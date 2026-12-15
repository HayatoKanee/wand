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
  /** Return false if the host cannot carry this reference to the next turn. */
  share?(taskId: string, revision: number): Promise<boolean | void>;
  /** Only after a gesture. Sends a read reference for this exact answer. */
  explain?(taskId: string, expectedRevision: number): Promise<boolean>;
  close(): Promise<void>;
}

export interface ViewState {
  snapshot?: Snapshot;
  error: string;
  status: string;
  needsReference: boolean;
  pending: boolean;
  enabled: boolean;
  canRefresh: boolean;
}

export function taskStatus(state: ViewState, feedback = state.status) {
  if (state.error) return "";
  if (!state.snapshot) return "Opening…";
  if (state.pending) return state.status;
  return [
    feedback,
    state.needsReference && "Use the task reference to continue in chat.",
  ]
    .filter(Boolean)
    .join(" ");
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
  let status = "";
  let pending = "";
  let needsReference = false;

  function update() {
    const enabled = phase === "ready";
    render({
      snapshot,
      error,
      status: error || phase === "stopped" ? "" : pending || status,
      needsReference,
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

  async function share(current: Snapshot) {
    if (!current.taskId) return;
    try {
      if (
        host.share &&
        (await host.share(current.taskId, current.revision)) !== false
      )
        return;
    } catch {
      // A host hint is optional. The saved result remains authoritative.
    }
    if (current !== snapshot || phase === "stopped" || phase === "disposed")
      return;
    needsReference = true;
    update();
  }

  function receive(
    result: TaskResponse,
    source: "host" | "refresh" | "change" = "host",
  ) {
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
      status =
        source === "refresh"
          ? "Showing saved values."
          : source === "change"
            ? "Changes saved."
            : snapshot && next.revision > snapshot.revision
              ? "Saved values updated."
              : "";
      snapshot = next;
      needsReference = false;
      error = "";
    } catch {
      error = session?.canResume
        ? "Unable to read the saved task. Refresh to try again."
        : "Unable to read the task. Reopen it in the host.";
      update();
      return;
    }
    update();
    void share(snapshot);
  }

  function finishCall() {
    if (phase !== "calling") return;
    phase = "ready";
    pending = "";
    update();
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
    const reading = command.name === task.launch;
    phase = "calling";
    pending = reading ? "Refreshing…" : "Saving…";
    status = "";
    error = "";
    update();
    try {
      const result = await host.call(command);
      // A newer host notification can arrive while this reply is in flight.
      if ("value" in result || snapshot?.revision === before)
        receive(result, reading ? "refresh" : "change");
    } catch {
      if (phase === "calling" && snapshot?.revision === before)
        error = reading
          ? "Unable to refresh the task. Try again."
          : "Could not confirm the result. Refresh or retry the same change.";
    } finally {
      finishCall();
    }
  }

  async function sendAnswer() {
    const source = snapshot;
    if (
      phase !== "ready" ||
      error ||
      !host.explain ||
      !source?.taskId ||
      source.interaction?.status !== "answered"
    )
      return;
    phase = "calling";
    pending = "Sending…";
    update();
    let sent = false;
    try {
      sent = await host.explain(source.taskId, source.revision);
    } catch {
      // A host may decline a message. Keep the saved choice and its reference.
    } finally {
      if (phase === "calling" && source === snapshot) {
        needsReference = !sent;
        status = sent
          ? "Choice sent to chat."
          : "Your host could not send this choice.";
      }
      finishCall();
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
    sendAnswer,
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
