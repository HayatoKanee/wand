import "./view.css";
import type { SavedFields } from "../src/form-draft.js";
import {
  interactionTask,
  modelPayload,
  viewConfig,
} from "../src/interaction-schema.js";
import { mcpViewHost } from "../src/mcp-view.js";
import {
  connectTask,
  taskStatus,
  type ViewState,
} from "../src/task-controller.js";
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
    fieldsView(config.fields, (event) => {
      notice = event === "discard" ? "discarded" : undefined;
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
  const revision = element("p");
  reference.append(element("summary", "Task reference"), id, revision);
  const footer = element("footer");
  footer.append(reference, ask);
  const stage = element("div");
  stage.className = "stage";
  const viewer = createViewer?.(stage, config.selectable, (part) => {
    if (shown && enabled && !form?.dirty && part !== selected)
      void controller.submit(shown, task.tools.select, { part });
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
  let current: ViewState;
  let enabled = false;
  let loading = false;
  let asking = false;
  let generation = 0;
  let selected: string | null = null;
  let readOnlyPart = false;
  let notice: "discarded" | "requested" | "unavailable" | undefined;

  function feedback() {
    // The conflict alert supplies the only recovery action. Never offer a
    // stale save, a different selection, or a chat handoff at the same time.
    if (form?.conflict || current.error) return "";
    if (current.pending || !shown) return taskStatus(current);
    if (loading) return "Loading model…";
    if (form?.dirty)
      return config.selectable
        ? "Save or discard your changes before choosing another part."
        : "Unsaved changes.";
    if (notice === "requested") return "Explanation requested in chat.";
    if (notice === "unavailable")
      return "Your host could not send the request. Ask in chat using the task reference.";
    const result = notice === "discarded" ? "Draft discarded." : current.status;
    if (!config.selectable || problem.textContent)
      return taskStatus(current, result);
    const choice = selected
      ? `Selected ${selected}.${readOnlyPart ? " This part is read-only." : ""}`
      : "Choose a part to continue.";
    return taskStatus(current, [result, choice].filter(Boolean).join(" "));
  }

  function sync() {
    const ready = !!shown && enabled;
    refresh.disabled = !current.canRefresh || loading;
    ask.hidden = !shown || !host.canMessage();
    ask.disabled = !ready || asking || !!form?.dirty;
    reference.hidden = !shown;
    viewer?.update(selected, ready && !loading && !form?.dirty);
    root.setAttribute(
      "aria-busy",
      String(loading || current.pending || (!shown && !current.error)),
    );
    note.textContent = feedback();
  }

  async function loadModel(current: Snapshot) {
    if (!viewer) return;
    const own = ++generation;
    loading = true;
    problem.textContent = "";
    viewer.clear();
    try {
      const reply = await host.call({
        name: task.tools.load,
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
    current = state;
    enabled = state.enabled;
    error.textContent = state.error;
    const snapshot = state.snapshot;
    let fields: SavedFields | undefined;
    if (snapshot && snapshot !== shown) {
      const value: {
        summary: string;
        selectedPart?: string | null;
        values?: Record<string, unknown> | null;
      } = task.state.parse(snapshot.state);
      selected = value.selectedPart ?? null;
      readOnlyPart = !!form && !!selected && !value.values;
      shown = snapshot;
      notice = undefined;
      id.textContent = snapshot.taskId!;
      revision.textContent = `Revision ${snapshot.revision}`;
      summary.textContent = value.summary;
      void loadModel(snapshot);
      fields = {
        revision: snapshot.revision,
        part: selected,
        values: config.selectable && !selected ? null : (value.values ?? null),
      };
    }
    form?.render(enabled, fields);
    sync();
  }

  const controller = connectTask(task, host, draw);
  form?.onSave((values) => {
    if (!shown || !enabled) return;
    void controller.submit(shown, task.tools.save, {
      ...(selected && { part: selected }),
      values,
    });
  });
  refresh.onclick = () => void controller.refresh();
  ask.onclick = async () => {
    if (!shown?.taskId || !enabled || asking || form?.dirty) return;
    const source = shown;
    asking = true;
    sync();
    const sent = await host.explain(shown.taskId).catch(() => false);
    asking = false;
    if (shown === source && !form?.dirty)
      notice = sent ? "requested" : "unavailable";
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
