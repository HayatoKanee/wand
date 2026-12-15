import { connectTask, taskStatus, type ViewState } from "./task-controller.js";
import { mcpViewHost } from "./mcp-view.js";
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
  const host = mcpViewHost(task.name, task.handoff?.name ?? task.launch, {
    pinRevision: task.handoff?.ask !== undefined,
  });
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
  const send = element("button", "Send choice to chat");
  send.type = "button";
  send.hidden = true;
  const reference = element("details");
  const id = element("code");
  const revision = element("p");
  reference.hidden = true;
  reference.append(element("summary", "Task reference"), id, revision);
  main.append(element("h1", task.title), choices);
  if (task.handoff?.ask) main.append(send);
  main.append(error, footer, reference);
  root.replaceChildren(main);

  let previous: ViewState["snapshot"];
  let restoreFocus: (() => void) | undefined;

  function rememberFocus() {
    const active = document.activeElement;
    if (active === refresh) return () => refresh.focus();
    if (active === send) return () => send.focus();
    const index = Array.from(choices.children).findIndex((group) =>
      group.contains(active),
    );
    if (index < 0) return;
    return () => {
      const group = choices.children[index];
      if (active instanceof HTMLSelectElement)
        group?.querySelector("select")?.focus();
      if (active instanceof HTMLButtonElement)
        Array.from(group?.querySelectorAll("button") ?? [])
          .find((button) => button.value === active.value)
          ?.focus();
    };
  }

  function draw(state: ViewState) {
    const { snapshot, error: message, pending, enabled, canRefresh } = state;
    if (pending || snapshot !== previous) restoreFocus ??= rememberFocus();
    choices.disabled = !enabled;
    refresh.disabled = !canRefresh;
    send.hidden =
      snapshot?.interaction?.status !== "answered" || !host.canMessage();
    send.disabled = !enabled || !!message;
    main.setAttribute("aria-busy", String(pending));
    error.textContent = message;
    if (snapshot && snapshot !== previous) {
      previous = snapshot;
      choices.replaceChildren(
        ...snapshot.controls.map((control) =>
          renderChoice(
            control,
            (value) => void controller.choose(control, value),
          ),
        ),
      );
      if (snapshot.taskId) {
        id.textContent = snapshot.taskId;
        revision.textContent = `Revision ${snapshot.revision}`;
        reference.hidden = false;
      }
    }
    status.textContent = taskStatus(
      state,
      snapshot?.interaction?.status === "unavailable"
        ? "No choices are available."
        : state.status,
    );
    if (!pending && restoreFocus) {
      if (enabled && document.activeElement === document.body) restoreFocus();
      restoreFocus = undefined;
    }
  }

  const controller = connectTask(task, host, draw);
  send.onclick = () => void controller.sendAnswer();
  refresh.onclick = () => void controller.refresh();
  return () => {
    controller.dispose();
    main.remove();
  };
}
