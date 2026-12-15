import {
  reconcileDraft,
  type DraftState,
  type SavedFields,
} from "../src/form-draft.js";
import type { ViewConfig } from "../src/interaction-schema.js";

export function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text?: string,
) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}
export function button(label: string) {
  const node = element("button", label);
  node.type = "button";
  return node;
}

function display(value: unknown) {
  if (value === "" || Number.isNaN(value)) return "(empty)";
  if (typeof value === "boolean") return value ? "On" : "Off";
  return String(value);
}

/** One explicit submit. Changing focus or typing never calls a server tool. */
export function fieldsView(
  fields: NonNullable<ViewConfig["fields"]>,
  changed: (event: "input" | "discard") => void,
) {
  const form = element("form");
  form.hidden = true;
  const group = element("fieldset");
  const stale = element("div");
  stale.setAttribute("role", "alert");
  const restore = button("Discard changes");
  const save = button("Save changes");
  save.className = "primary";
  const inputs = Object.entries(fields).map(([key, field]) => {
    const label = element("label");
    const input =
      field.type === "select" ? element("select") : element("input");
    if (input instanceof HTMLSelectElement && field.type === "select") {
      for (const option of field.options) input.add(new Option(option, option));
    } else if (input instanceof HTMLInputElement && field.type !== "select") {
      input.type = field.type;
      if (field.type === "text") input.maxLength = field.maxLength ?? 500;
      if (field.type === "number") {
        input.step = field.integer ? "1" : "any";
        if (field.min !== undefined) input.min = String(field.min);
        if (field.max !== undefined) input.max = String(field.max);
      }
    }
    input.required = field.type !== "checkbox";
    input.dataset.field = key;
    label.append(element("span", field.label), input);
    group.append(label);
    return [key, input] as const;
  });
  group.append(save);
  form.append(group, stale, restore);
  function values() {
    return Object.fromEntries(
      inputs.map(([key, input]) => [
        key,
        input instanceof HTMLSelectElement
          ? input.value
          : input.type === "number"
            ? input.valueAsNumber
            : input.type === "checkbox"
              ? input.checked
              : input.value,
      ]),
    );
  }

  let saved: SavedFields | undefined;
  let enabled = false;
  let state: DraftState = { kind: "clean" };
  function update() {
    const conflict = state.kind === "conflict";
    form.hidden = !saved?.values && state.kind === "clean";
    restore.hidden = state.kind === "clean";
    restore.disabled = !enabled;
    restore.textContent =
      conflict && saved?.values
        ? "Discard draft and load saved values"
        : "Discard changes";
    stale.hidden = !conflict;
    group.disabled = !enabled || conflict || !saved?.values;
    save.disabled = state.kind !== "draft";
    save.hidden = conflict;
  }
  function explainConflict() {
    if (state.kind !== "conflict") return;
    const { draft, changed } = state;
    if (!changed || !saved?.values) {
      stale.textContent = `The selection changed. Your draft${draft.part ? ` for ${draft.part}` : ""} has not been saved.`;
      return;
    }
    stale.replaceChildren(
      element("p", "The saved values changed. Your draft is still here."),
    );
    for (const key of changed) {
      stale.append(
        element(
          "p",
          `${fields[key]!.label} · Saved ${display(saved.values[key])} · Draft ${display(draft.values[key])}`,
        ),
      );
    }
  }
  function load() {
    if (!saved?.values) form.reset();
    else
      for (const [key, input] of inputs) {
        if (input instanceof HTMLInputElement && input.type === "checkbox")
          input.checked = saved.values[key] === true;
        else input.value = String(saved.values[key]);
      }
    state = { kind: "clean" };
    stale.replaceChildren();
  }
  restore.onclick = () => {
    load();
    update();
    changed("discard");
  };
  form.oninput = () => {
    if (!enabled || !saved?.values || state.kind === "conflict") return;
    state = reconcileDraft(saved, { ...saved, values: values() });
    update();
    changed("input");
  };
  return {
    form,
    get dirty() {
      return state.kind !== "clean";
    },
    get conflict() {
      return state.kind === "conflict";
    },
    onSave(submit: (values: Record<string, unknown>) => void) {
      // Sandboxed hosts can block native form submission before a submit
      // event fires. Keep browser validation and send only a bridge call.
      function commit() {
        if (state.kind === "draft" && enabled && form.reportValidity())
          submit(values());
      }
      save.onclick = commit;
      form.onsubmit = (event) => event.preventDefault();
      form.onkeydown = (event) => {
        if (
          event.key !== "Enter" ||
          event.isComposing ||
          !(event.target instanceof HTMLInputElement) ||
          event.target.type === "checkbox"
        )
          return;
        event.preventDefault();
        commit();
      };
    },
    render(editable: boolean, next?: SavedFields) {
      enabled = editable;
      if (next) {
        saved = next;
        if (state.kind !== "clean") state = reconcileDraft(saved, state.draft);
        if (state.kind === "clean") load();
        else explainConflict();
      }
      update();
    },
  };
}
