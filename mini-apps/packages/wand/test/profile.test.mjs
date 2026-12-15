import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import profileCases from "./profile-cases.json" with { type: "json" };
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import Ajv2020 from "ajv/dist/2020.js";
import { z } from "zod";
import {
  ActionError,
  defineAction,
  defineApp,
  validateProfile,
} from "../dist/index.js";
import { createMcpHandlerForApp } from "../dist/mcp.js";

const input = z.strictObject({});
const output = z.strictObject({ revision: z.number().int().nonnegative() });
const read = defineAction({
  description: "Read a saved draft.",
  effect: "read",
  permission: "draft:read",
  input,
  output,
  run: () => ({ revision: 1 }),
  summarize: ({ revision }) => `Draft revision ${revision}`,
});

const definition = {
  id: "example.draft",
  title: "Draft app",
  version: "0.1.0",
  actions: { open: read },
  views: { draft: { title: "Draft view", readHtml: () => "<p>Draft</p>" } },
  entries: {
    draft: {
      title: "Open draft",
      launch: "open",
      resume: "open",
      view: "draft",
      actions: ["open"],
    },
  },
};

test("a committed write keeps its structured receipt when the summary fails", async () => {
  for (const summarize of [
    () => " ",
    () => {
      throw new Error("formatter");
    },
  ]) {
    let writes = 0;
    const action = defineAction({
      description: "Save draft",
      effect: "write",
      permission: "draft:write",
      input,
      output,
      run: () => ({ revision: ++writes }),
      summarize,
    });
    const result = await action.invoke(
      { id: "owner", permissions: ["draft:write"] },
      {},
    );
    assert.deepEqual(result.data, { revision: 1 });
    assert.match(result.text, /change was saved/i);
    assert.doesNotMatch(result.text, /revision/);
    assert.equal(writes, 1);
  }
});

test("a formatter cannot mutate the validated receipt, even before a failure", async () => {
  for (const fail of [false, true]) {
    let writes = 0;
    const action = defineAction({
      description: "Save a list",
      effect: "write",
      permission: "save",
      input,
      output: z.strictObject({
        receipt: z.object({ revision: z.int(), items: z.array(z.string()) }),
      }),
      run: () => ({ receipt: { revision: ++writes, items: ["b", "a"] } }),
      summarize({ receipt }) {
        receipt.items.sort();
        receipt.revision = 99;
        if (fail) throw new Error("Formatting failed");
        return receipt.items.join(", ");
      },
    });
    const result = await action.invoke(
      { id: "test", permissions: ["save"] },
      {},
    );
    assert.deepEqual(result.data, {
      receipt: { revision: 1, items: ["b", "a"] },
    });
    assert.equal(writes, 1);
    if (fail) assert.match(result.text, /change was saved/i);
    else assert.equal(result.text, "a, b");
  }
});

const schema = JSON.parse(
  await readFile(new URL("../profile.schema.json", import.meta.url), "utf8"),
);
const checkSchema = new Ajv2020().compile(schema);

test("the exported schema independently validates the derived profile", () => {
  const { profile } = defineApp(definition);
  assert.equal(checkSchema(profile), true, JSON.stringify(checkSchema.errors));
  assert.equal(checkSchema({ ...profile, profileVersion: "9.9" }), false);
  assert.equal(profile.entries.draft.fallback, "text");
  assert.equal(
    profile.actions.open.outputSchema.properties.revision.type,
    "integer",
  );
});

test("published profile fixtures fail at the expected stage", async () => {
  const fixtures = new URL("../fixtures/", import.meta.url);
  const expectations = {
    accept: { schema: true },
    "empty-entries": { schema: false, error: /entry point/ },
    "unknown-view": { schema: true, error: /unknown view/ },
    "invalid-resume": { schema: true, error: /resume through a read action/ },
  };
  const files = (await readdir(fixtures)).filter((name) =>
    name.endsWith(".json"),
  );
  assert.deepEqual(
    files.sort(),
    Object.keys(profileCases).sort(),
    "Check every published fixture",
  );
  for (const [file, expected] of Object.entries(profileCases)) {
    assert.ok(
      Object.hasOwn(expectations, expected),
      `Unknown expectation for ${file}`,
    );
    const { schema, error } = expectations[expected];
    const fixture = JSON.parse(await readFile(new URL(file, fixtures), "utf8"));
    assert.equal(checkSchema(fixture), schema, file);
    const validate = () => validateProfile(fixture);
    if (error) assert.throws(validate, error, file);
    else assert.doesNotThrow(validate, file);
  }
});

test("the profile rejects dangling references and write actions used to resume", () => {
  const { profile } = defineApp(definition);
  const missing = structuredClone(profile);
  missing.entries.draft.view = "missing";
  assert.throws(() => validateProfile(missing), /unknown view/);

  const write = structuredClone(profile);
  write.actions.open.effect = "write";
  assert.throws(() => validateProfile(write), /resume through a read action/);
});

test("action dispatch validates permission, payload and approval before invoking business code", async () => {
  let calls = 0;
  const action = defineAction({
    description: "Update a draft.",
    effect: "write",
    permission: "draft:write",
    input,
    output,
    run: () => ({ revision: ++calls }),
    summarize: ({ revision }) => `Draft revision ${revision}`,
  });
  const actor = { id: "author", permissions: ["draft:write"] };
  await assert.rejects(
    action.invoke({ id: actor.id, permissions: [] }, {}),
    ActionError,
  );
  await assert.rejects(
    action.invoke(actor, { owner: "somebody-else" }),
    /Invalid action input/,
  );
  const protectedAction = defineAction({
    ...action,
    approval: "required",
    run: () => ({ revision: ++calls }),
    summarize: () => "Updated",
  });
  await assert.rejects(
    protectedAction.invoke(actor, {}),
    /requires verified approval/,
  );
  assert.equal(calls, 0);
  assert.deepEqual(await action.invoke(actor, {}), {
    data: { revision: 1 },
    text: "Draft revision 1",
  });
});

test("MCP advertises the profile schema and passes wire inputs to Wand", async () => {
  const open = defineAction({
    ...read,
    input: z.strictObject({
      revision: z.string().regex(/^\d+$/).transform(Number),
    }),
    run: (_, { revision }) => ({ revision }),
    summarize: ({ revision }) => `Draft revision ${revision}`,
  });
  const app = defineApp({ ...definition, actions: { open } });
  const handle = createMcpHandlerForApp(app, {
    authenticate: () => ({ id: "author", permissions: ["draft:read"] }),
  });
  const client = new Client({ name: "wand-schema-test", version: "0.1.0" });
  try {
    await client.connect(
      new StreamableHTTPClientTransport(new URL("https://example.test/mcp"), {
        fetch: (url, init) => handle(new Request(url, init)),
      }),
    );
    const { tools } = await client.listTools();
    assert.deepEqual(
      tools[0].inputSchema,
      app.profile.actions.open.inputSchema,
    );
    const result = await client.callTool({
      name: "open",
      arguments: { revision: "2" },
    });
    assert.deepEqual(result.structuredContent, { revision: 2 });
  } finally {
    await client.close();
  }
});

const { id, title, version } = definition;
const identity = { id, title, version };
const inbox = {
  actions: { list: read },
  views: { inbox: { title: "Inbox", readHtml: () => "<p>Inbox</p>" } },
  entries: {
    inbox: {
      title: "Inbox",
      launch: "list",
      resume: "list",
      view: "inbox",
      actions: ["list"],
    },
  },
};

test("assembling features preserves their separate registrations and the flat profile", async () => {
  const flat = defineApp(definition);
  const app = defineApp({ ...identity, features: [definition, inbox] });
  assert.deepEqual(
    defineApp({ ...identity, features: [definition] }).profile,
    flat.profile,
  );
  assert.deepEqual(app.profile.entries.draft, flat.profile.entries.draft);
  assert.deepEqual(app.profile.entries.inbox.actions, ["list"]);
  assert.deepEqual(Object.keys(app.actions), ["open", "list"]);
  assert.equal(await app.views.inbox.readHtml(), "<p>Inbox</p>");
  assert.equal(Object.hasOwn(definition.actions, "list"), false);
});

test("feature assembly refuses silent overrides and cross-feature references", () => {
  const combine = (second) =>
    defineApp({ ...identity, features: [definition, second] });
  for (const [kind, name] of [
    ["action", "open"],
    ["view", "draft"],
    ["entry", "draft"],
  ]) {
    const key = kind === "entry" ? "entries" : kind + "s";
    assert.throws(
      () =>
        combine({
          ...inbox,
          [key]: { ...inbox[key], [name]: definition[key][name] },
        }),
      new RegExp("Duplicate " + kind + ' "' + name + '"'),
    );
  }
  for (const broken of [{ view: "draft" }, { actions: ["list", "open"] }]) {
    assert.throws(
      () =>
        combine({
          ...inbox,
          entries: { inbox: { ...inbox.entries.inbox, ...broken } },
        }),
      /own feature/,
    );
  }
  assert.throws(
    () => defineApp({ ...definition, features: [inbox] }),
    /flat app/,
  );
  assert.throws(() => defineApp({ ...identity, features: [] }), /entry point/);
});
