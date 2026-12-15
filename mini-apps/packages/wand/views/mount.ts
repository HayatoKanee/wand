import "./view.css";
import {
  interactionTask,
  modelPayload,
  viewConfig,
} from "../src/interaction-schema.js";
import { mcpViewHost } from "../src/mcp-view.js";
import { connectTask, type ViewState } from "../src/task-controller.js";
import { button, element, fieldsView } from "./fields.js";

type Snapshot = NonNullable<ViewState["snapshot"]>;
export type Viewer = (
  parent: HTMLElement,
  selectable: boolean,
  pick: (part: string) => void,
) => {
  parts: HTMLFieldSetElement;
  clear(): void;
  load(glb: string): Promise<void>;
  update(selection: string | null, enabled: boolean): void;
  dispose(): void;
};

export function mount(createViewer?: Viewer) {
  const config = viewConfig.parse(
    JSON.parse(decodeURIComponent(document.body.dataset.wand!)),
  );
  const task = interactionTask(config);
  const host = mcpViewHost(config.name, task.handoff.name);
  const root = document.querySelector("main")!;
  const heading = element("header");
  const refresh = button("Refresh");
  const summary = element("p");
  const error = element("p");
  const problem = element("p");
  error.setAttribute("role", "alert");
  problem.setAttribute("role", "alert");
  heading.append(element("h1", config.title), refresh);
  const body = element("section");
  const inspector = element("aside");
  const form =
    config.fields &&
    fieldsView(config.fields, () => {
      message = "";
      sync();
    });
  const ask = button(
    config.fields || config.selectable
      ? "Explain my saved choices"
      : "Explain this result",
  );
  const note = element("p");
  note.setAttribute("role", "status");
  const reference = element("details");
  const id = element("code");
  reference.append(element("summary", "Task reference"), id);
  const footer = element("footer");
  footer.append(reference, ask);
  const stage = element("div");
  stage.className = "stage";
  const viewer = createViewer?.(stage, config.selectable, (part) => {
    if (shown && enabled && !form?.dirty && part !== selected)
      void controller.submit(shown, `select_${config.name}`, { part });
  });
  if (viewer) {
    body.className = config.selectable ? "with-model selectable" : "with-model";
    body.append(stage);
    inspector.append(viewer.parts);
  }
  inspector.append(summary);
  if (form) inspector.append(form.form);
  body.append(inspector);
  root.replaceChildren(heading, body, problem, error, note, footer);
  let shown: Snapshot | undefined;
  let enabled = false;
  let loading = false;
  let asking = false;
  let generation = 0;
  let selected: string | null = null;
  let message = "";

  function sync() {
    const ready = !!shown && enabled;
    refresh.disabled = !ready || loading;
    ask.hidden = !shown || !host.canMessage();
    ask.disabled = !ready || asking || !!form?.dirty;
    reference.hidden = !shown;
    viewer?.update(selected, ready && !loading && !form?.dirty);
    root.setAttribute("aria-busy", String(loading || !enabled));
    note.textContent =
      message ||
      (loading
        ? "Loading model…"
        : !shown
          ? "Opening…"
          : form?.dirty
            ? config.selectable
              ? "Save or discard your changes before choosing another part."
              : "Unsaved changes."
            : config.selectable && !selected
              ? "Choose a part to continue."
              : `Saved revision ${shown.revision} · Continue in chat.`);
  }

  async function loadModel(current: Snapshot) {
    if (!viewer) return;
    const own = ++generation;
    loading = true;
    problem.textContent = "";
    viewer.clear();
    try {
      const reply = await host.call({
        name: `load_${config.name}`,
        arguments: { taskId: current.taskId, revision: current.revision },
      });
      if (own !== generation) return;
      if ("error" in reply) throw new Error();
      await viewer.load(modelPayload.parse(reply.value).glb);
    } catch {
      if (own === generation)
        problem.textContent =
          "Model unavailable. Refresh to try again or ask for the saved details in chat.";
    } finally {
      if (own === generation) {
        loading = false;
        sync();
      }
    }
  }

  function draw(state: ViewState) {
    enabled = state.enabled;
    error.textContent = state.error;
    const snapshot = state.snapshot;
    if (snapshot) {
      const value: {
        summary: string;
        selectedPart?: string | null;
        values?: Record<string, unknown> | null;
      } = task.state.parse(snapshot.state);
      selected = value.selectedPart ?? null;
      if (snapshot !== shown) {
        shown = snapshot;
        message = "";
        id.textContent = snapshot.taskId!;
        summary.textContent = value.summary;
        void loadModel(snapshot);
      }
      form?.render(
        value.values ?? null,
        snapshot.revision,
        enabled && (!config.selectable || !!selected),
      );
    }
    sync();
  }

  const controller = connectTask(task, host, draw);
  form?.onSave((values) => {
    if (!shown || !enabled) return;
    void controller.submit(shown, `save_${config.name}`, {
      ...(selected && { part: selected }),
      values,
    });
  });
  refresh.onclick = () => void controller.refresh();
  ask.onclick = async () => {
    if (!shown?.taskId || !enabled || asking || form?.dirty) return;
    const current = shown;
    asking = true;
    sync();
    const sent = await host.explain(shown.taskId).catch(() => false);
    asking = false;
    if (shown === current)
      message = sent
        ? "Explanation requested in chat."
        : "Your host could not send the request. Ask in chat using the task reference.";
    sync();
  };
  window.addEventListener(
    "pagehide",
    () => {
      generation++;
      controller.dispose();
      viewer?.dispose();
    },
    { once: true },
  );
}
