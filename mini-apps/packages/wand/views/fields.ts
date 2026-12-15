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

type Values = Record<string, unknown>;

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

  let saved: Values | null = null;
  let revision = -1;
  let enabled = false;
  let state: "clean" | "draft" | "conflict" = "clean";
  let selected: string | null = null;
  let draftPart: string | null = null;
  function update() {
    const conflict = state === "conflict";
    form.hidden = !saved && state === "clean";
    restore.hidden = state === "clean";
    restore.disabled = !enabled;
    restore.textContent =
      conflict && saved
        ? "Discard draft and load saved values"
        : "Discard changes";
    stale.hidden = !conflict;
    group.disabled = !enabled || conflict || !saved;
    save.disabled = state !== "draft";
    save.hidden = conflict;
  }
  function explainConflict() {
    if (draftPart !== selected || !saved) {
      stale.textContent = `The selection changed. Your draft${draftPart ? ` for ${draftPart}` : ""} has not been saved.`;
      return;
    }
    const draft = values();
    stale.replaceChildren(
      element("p", "The saved values changed. Your draft is still here."),
    );
    for (const [key] of inputs) {
      if (draft[key] === saved[key]) continue;
      stale.append(
        element(
          "p",
          `${fields[key]!.label} · Saved ${display(saved[key])} · Draft ${display(draft[key])}`,
        ),
      );
    }
  }
  function load() {
    if (!saved) form.reset();
    else
      for (const [key, input] of inputs) {
        if (input instanceof HTMLInputElement && input.type === "checkbox")
          input.checked = saved[key] === true;
        else input.value = String(saved[key]);
      }
    state = "clean";
    draftPart = null;
    stale.replaceChildren();
    update();
  }
  function differs(next: Values | null) {
    const draft = values();
    return !next || inputs.some(([key]) => draft[key] !== next[key]);
  }
  restore.onclick = () => {
    load();
    changed("discard");
  };
  form.oninput = () => {
    if (!enabled || state === "conflict") return;
    state = differs(saved) ? "draft" : "clean";
    draftPart = selected;
    update();
    changed("input");
  };
  return {
    form,
    get dirty() {
      return state !== "clean";
    },
    get conflict() {
      return state === "conflict";
    },
    onSave(submit: (values: Values) => void) {
      // Sandboxed hosts can block native form submission before a submit
      // event fires. Keep browser validation and send only a bridge call.
      function commit() {
        if (state === "draft" && enabled && saved && form.reportValidity())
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
    render(
      next: Values | null,
      version: number,
      editable: boolean,
      part: string | null,
    ) {
      enabled = editable;
      if (version !== revision) {
        saved = next;
        revision = version;
        selected = part;
        if (state !== "clean" && (draftPart !== selected || differs(saved))) {
          state = "conflict";
          explainConflict();
        } else load();
      }
      update();
    },
  };
}
