// Copied into an extracted starter. The same product service backs the plain
// form and a model with an editable base. Each conversation gets a fresh task.
import { ActionError, defineApp, type Actor } from "@wand/sdk";
import { defineModel, type Edit } from "@wand/sdk/model";
import { defineForm, type Values } from "@wand/sdk/form";
import type { Runtime } from "@wand/sdk/runtime";
import { partsFeature } from "../wand/parts.ts";

const fields = {
  name: { type: "text", label: "Draft name", maxLength: 40 },
  size: {
    type: "number",
    label: "Size (mm)",
    min: 0.5,
    max: 50.5,
    integer: true,
  },
  finish: { type: "select", label: "Finish", options: ["matte", "brushed"] },
  lit: { type: "checkbox", label: "Light on" },
} as const;
type Data = {
  taskId: string;
  revision: number;
  part: string | null;
  values: Values<typeof fields>;
};
const permission = "studio:read";

function store(runtime: Runtime, kind: string) {
  function open() {
    const db = runtime.openDatabase();
    db.exec(
      "CREATE TABLE IF NOT EXISTS drafts(id TEXT PRIMARY KEY, owner TEXT, kind TEXT, state TEXT); CREATE TABLE IF NOT EXISTS receipts(op TEXT PRIMARY KEY, request TEXT, result TEXT)",
    );
    return db;
  }
  function read(actor: Actor, { taskId }: { taskId?: string }): Data {
    const db = open();
    if (!taskId) {
      const draft: Data = {
        taskId: runtime.randomUUID(),
        revision: 0,
        part: null,
        values: { name: "Lamp", size: 18, finish: "matte", lit: false },
      };
      db.prepare("INSERT INTO drafts VALUES(?,?,?,?)").run(
        draft.taskId,
        actor.id,
        kind,
        JSON.stringify(draft),
      );
      return draft;
    }
    const row = db
      .prepare("SELECT state FROM drafts WHERE id=? AND owner=? AND kind=?")
      .get(taskId, actor.id, kind);
    if (!row) throw new ActionError("Unknown task.");
    return JSON.parse(String(row.state));
  }
  function write(
    actor: Actor,
    input: Edit & { part?: string; values?: Data["values"] },
  ): Data {
    const db = open();
    db.exec("BEGIN IMMEDIATE");
    try {
      const draft = read(actor, input);
      const request = JSON.stringify([actor.id, kind, input]);
      const receipt = db
        .prepare("SELECT request,result FROM receipts WHERE op=?")
        .get(input.operationId);
      if (receipt) {
        if (receipt.request !== request)
          throw new ActionError("Mismatched retry.");
        db.exec("COMMIT");
        return JSON.parse(String(receipt.result));
      }
      if (draft.revision !== input.revision)
        throw new ActionError("Refresh the draft.");
      if (input.values) {
        if (
          kind === "shape" &&
          (draft.part !== "base" || input.part !== draft.part)
        )
          throw new ActionError("Pick the base first.");
        draft.values = input.values;
      } else {
        if (input.part !== "base" && input.part !== "Top piece")
          throw new ActionError("Unknown part.");
        draft.part = input.part;
      }
      draft.revision++;
      const saved = JSON.stringify(draft);
      db.prepare(
        "UPDATE drafts SET state=? WHERE id=? AND owner=? AND kind=?",
      ).run(saved, draft.taskId, actor.id, kind);
      db.prepare("INSERT INTO receipts VALUES(?,?,?)").run(
        input.operationId,
        request,
        saved,
      );
      db.exec("COMMIT");
      return draft;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  return { read, write };
}

function details({ taskId, revision, values }: Data) {
  return {
    taskId,
    revision,
    values,
    summary: `${values.name} · ${values.size} mm · ${values.finish} · ${values.lit ? "on" : "off"}`,
  };
}
function selected(draft: Data) {
  return {
    ...details(draft),
    selectedPart: draft.part,
    values: draft.part === "base" ? draft.values : null,
  };
}

function partChoice({ taskId, revision, part }: Data) {
  return {
    taskId,
    revision,
    selected: part,
    options: [
      { value: "base", label: "Base", detail: "Lower support" },
      { value: "Top piece", label: "Shade" },
    ],
  };
}

export default function createApp(runtime: Runtime) {
  const drafts = store(runtime, "draft");
  const shapes = store(runtime, "shape");
  const parts = store(runtime, "parts");
  const choice = partsFeature({
    read: (actor, input) => partChoice(parts.read(actor, input)),
    select: (actor, { value, ...input }) =>
      partChoice(parts.write(actor, { ...input, part: value })),
  });
  const form = defineForm({
    name: "draft",
    title: "Edit draft",
    permission,
    fields,
    read: (actor, input) => details(drafts.read(actor, input)),
    submit: {
      permission: "studio:edit",
      visibility: "both",
      run: (actor, input) => details(drafts.write(actor, input)),
    },
  });
  const shape = defineModel({
    name: "shape",
    title: "Two parts",
    permission,
    read: (actor, input) => selected(shapes.read(actor, input)),
    load(actor, input) {
      const row = shapes.read(actor, input);
      if (row.revision !== input.revision)
        throw new ActionError("Refresh the model.");
      return "__WAND_TEST_MODEL__";
    },
    select: {
      permission: "studio:edit",
      run: (actor, input) => selected(shapes.write(actor, input)),
    },
    form: {
      fields,
      submit: {
        permission: "studio:edit",
        visibility: "both",
        run: (actor, input) => selected(shapes.write(actor, input)),
      },
    },
  });
  return defineApp({
    id: "example.studio",
    title: "Studio",
    version: "1.0.0",
    features: [form, shape, choice],
  });
}
