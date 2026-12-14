import { App } from "@modelcontextprotocol/ext-apps";
import type { CallToolResult } from "@modelcontextprotocol/client";
import { createTaskSession } from "./task-session.js";
import type {
  SelectControl,
  Task,
  TaskActions,
  TaskState,
} from "./task-definition.js";

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderChoice(control: SelectControl, choose: (value: string) => void) {
  const group = element("fieldset");
  group.append(element("legend", control.title));
  if (control.presentation === "buttons") {
    for (const item of control.options) {
      const button = element("button", item.label);
      button.type = "button";
      button.value = item.value;
      button.setAttribute("aria-pressed", String(item.value === control.value));
      if (item.detail) {
        const detail = element("span", item.detail);
        button.setAttribute("aria-label", item.label);
        button.append(detail);
      }
      button.onclick = () => choose(item.value);
      group.append(button);
    }
  } else {
    const menu = element("select");
    menu.setAttribute("aria-label", control.title);
    if (control.value === null) {
      const placeholder = new Option("Choose…", "");
      placeholder.disabled = true;
      menu.add(placeholder);
    }
    for (const option of control.options)
      menu.add(
        new Option(
          option.detail ? `${option.label} · ${option.detail}` : option.label,
          option.value,
        ),
      );
    menu.value = control.value ?? "";
    menu.disabled = !control.options.length;
    menu.onchange = () => {
      const value = menu.value;
      // Keep the saved value visible until a validated result arrives.
      menu.value = control.value ?? "";
      choose(value);
    };
    group.append(menu);
  }
  return group;
}

/** Mount a task in an MCP Apps view. Call the returned function on unmount. */
export function mountTask<State extends TaskState, Actions extends TaskActions>(
  root: HTMLElement,
  task: Task<string, State, string, Actions>,
) {
  const app = new App({ name: task.name, version: "0.1.0" }, {});
  let session: ReturnType<typeof createTaskSession> | undefined;
  const main = element("main");
  const choices = element("fieldset");
  choices.className = "wand-choices";
  const refresh = element("button", "Refresh");
  refresh.type = "button";
  const status = element("p", "Opening…");
  status.setAttribute("role", "status");
  const error = element("p");
  error.setAttribute("role", "alert");
  const footer = element("footer");
  footer.append(status, refresh);
  const reference = element("details");
  const id = element("code");
  reference.hidden = true;
  reference.append(element("summary", "Task reference"), id);
  main.append(element("h1", task.title), choices, error, footer, reference);
  root.replaceChildren(main);

  let closed = false;
  let connected = false;
  let pending = false;
  let hasState = false;
  function shareReference(taskId: string, revision: number) {
    id.textContent = taskId;
    reference.hidden = false;
    const supports = app.getHostCapabilities()?.updateModelContext;
    if (!supports?.structuredContent && !supports?.text) return;
    // A hint for the next turn. Never send the full view state or depend on delivery.
    const hint = supports.structuredContent
      ? {
          structuredContent: {
            name: task.launch,
            arguments: { taskId },
            revision,
          },
        }
      : {
          content: [
            {
              type: "text" as const,
              text: `Resume with ${task.launch}({"taskId":"${taskId}"}) at revision ${revision}.`,
            },
          ],
        };
    void app.updateModelContext(hint).catch(() => {});
  }
  function update() {
    refresh.disabled = choices.disabled =
      !connected || pending || closed || !session;
    main.setAttribute("aria-busy", String(pending));
  }
  function display(
    result: Pick<CallToolResult, "content" | "isError" | "structuredContent">,
  ) {
    if (closed) return;
    if (!hasState) status.textContent = "";
    if (result.isError) {
      const detail = result.content?.find((item) => item.type === "text");
      error.textContent =
        detail?.type === "text"
          ? detail.text
          : "Unable to perform that action.";
      return;
    }
    try {
      const current = (session ??= createTaskSession(task));
      const snapshot = current.accept(result.structuredContent);
      if (!snapshot) return;
      hasState = true;
      choices.replaceChildren(
        ...snapshot.controls.map((control) =>
          renderChoice(
            control,
            (value) => void invoke(() => current.choose(control, value)),
          ),
        ),
      );
      error.textContent = "";
      status.textContent = `Saved revision ${snapshot.revision}`;
      if (snapshot.taskId) shareReference(snapshot.taskId, snapshot.revision);
    } catch {
      error.textContent =
        "Unable to read the saved task. Refresh to try again.";
    }
  }
  async function invoke(
    request: () => { name: string; arguments: Record<string, unknown> },
  ) {
    if (closed || !connected || pending) return;
    const active = document.activeElement;
    const source = Array.from(choices.children).findIndex((group) =>
      group.contains(active),
    );
    pending = true;
    update();
    try {
      display(await app.callServerTool(request()));
    } catch {
      if (!closed)
        error.textContent =
          "Could not confirm the result. Refresh or retry the same choice.";
    } finally {
      pending = false;
      update();
      if (!closed && document.activeElement === document.body) {
        // Replacing the choices after an edit must not strand keyboard focus.
        if (active === refresh) refresh.focus();
        const group = choices.children[source];
        if (active instanceof HTMLSelectElement)
          group?.querySelector("select")?.focus();
        if (active instanceof HTMLButtonElement)
          Array.from(group?.querySelectorAll("button") ?? [])
            .find((button) => button.value === active.value)
            ?.focus();
      }
    }
  }
  refresh.onclick = () => {
    if (session) void invoke(session.resume);
  };
  app.ontoolinput = ({ arguments: input }) => {
    if (closed || session) return;
    try {
      session = createTaskSession(task, input);
      update();
    } catch {
      closed = true;
      update();
      status.textContent = "";
      error.textContent = "The host supplied invalid task arguments.";
    }
  };
  app.ontoolresult = display;
  app.onteardown = () => {
    closed = true;
    update();
    return {};
  };
  update();
  void app.connect().then(
    () => {
      connected = true;
      update();
    },
    () => {
      if (!closed) {
        status.textContent = "";
        error.textContent = "Could not connect to the host.";
      }
    },
  );
  return () => {
    closed = true;
    main.remove();
    void app.close().catch(() => {});
  };
}
