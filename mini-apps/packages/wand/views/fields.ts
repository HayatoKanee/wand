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

/** One explicit submit. Changing focus or typing never calls a server tool. */
export function fieldsView(
  fields: NonNullable<ViewConfig["fields"]>,
  changed: () => void,
) {
  const form = element("form");
  form.hidden = true;
  const group = element("fieldset");
  const stale = element("p");
  stale.setAttribute("role", "alert");
  const restore = button("Load saved values");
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
  let dirty = false;
  let conflict = false;
  function update() {
    form.hidden = !saved && !dirty;
    restore.hidden = !dirty;
    restore.disabled = !enabled && !conflict;
    restore.textContent =
      conflict && saved ? "Load saved values" : "Discard changes";
    stale.hidden = !conflict;
    stale.textContent = conflict
      ? "The task changed. These unsaved values belong to an older revision."
      : "";
    group.disabled = !enabled || conflict;
    save.disabled = !dirty || conflict;
  }
  function load() {
    if (!saved) form.reset();
    else
      for (const [key, input] of inputs) {
        if (input instanceof HTMLInputElement && input.type === "checkbox")
          input.checked = saved[key] === true;
        else input.value = String(saved[key]);
      }
    dirty = conflict = false;
    update();
  }
  function differs(next: Values | null) {
    const draft = values();
    return !next || inputs.some(([key]) => draft[key] !== next[key]);
  }
  restore.onclick = () => {
    load();
    changed();
  };
  form.oninput = () => {
    dirty = differs(saved);
    update();
    changed();
  };
  return {
    form,
    get dirty() {
      return dirty;
    },
    onSave(submit: (values: Values) => void) {
      // Sandboxed hosts can block native form submission before a submit
      // event fires. Keep browser validation and send only a bridge call.
      function commit() {
        if (dirty && enabled && !conflict && form.reportValidity())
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
    render(next: Values | null, version: number, editable: boolean) {
      enabled = editable;
      if (version !== revision) {
        saved = next;
        revision = version;
        conflict = dirty && differs(saved);
        if (!conflict) load();
      }
      update();
    },
  };
}
