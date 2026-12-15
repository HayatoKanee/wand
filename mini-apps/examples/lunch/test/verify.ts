import { withTestServer } from "./server.ts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client } from "@modelcontextprotocol/client";
import { verifyCatalog } from "./catalog.ts";
import {
  pickupActions,
  pickupRead,
  pickupState,
} from "../src/pickup/contract.ts";

const client = new Client({ name: "wand-install-check", version: "1.0.0" });
async function read(taskId?: string) {
  const result = await client.callTool({
    name: taskId ? pickupActions.read : pickupActions.open,
    arguments: taskId ? { taskId } : {},
  });
  assert.ok(!result.isError, "Opening the task failed.");
  const { interaction, ...state } = pickupRead.parse(result.structuredContent);
  if (state.selectedId === null) {
    assert.equal(interaction.status, "needs_input");
    assert.deepEqual(
      interaction.options.map((option) => option.value),
      state.reservations.map((r) => r.id),
    );
    assert.ok(
      result.content.some(
        (p) =>
          p.type === "text" &&
          p.text.includes("No reservation selected") &&
          p.text.includes(interaction.question) &&
          interaction.options.every((item) => p.text.includes(item.label)),
      ),
      "The text answer must say a choice is missing and show the options.",
    );
  } else {
    assert.equal(interaction.status, "answered");
    assert.equal(interaction.answer.value, state.selectedId);
  }
  assert.ok(
    result.content.some(
      (part) => part.type === "text" && part.text.includes(state.taskId),
    ),
    "Missing text fallback.",
  );
  return state;
}

try {
  await withTestServer(
    ["pickup:read", "pickup:select", "pickup:reschedule"],
    verify,
  );
} finally {
  await client.close();
}

async function verify(endpoint: URL, token: string) {
  const { profile, tools, views } = await verifyCatalog(
    client,
    endpoint,
    token,
  );
  for (const [name, html] of views)
    assert.ok(
      html.includes("<script"),
      `Missing interactive view for ${name}.`,
    );
  assert.equal(profile.entries.pickups?.state.resume, pickupActions.read);
  assert.ok(client.getInstructions()?.includes(pickupActions.read));
  assert.deepEqual(
    tools.find((t) => t.name === pickupActions.select)?._meta?.ui,
    { visibility: ["app"] },
  );
  assert.deepEqual(
    tools.find((t) => t.name === pickupActions.read)?._meta?.ui,
    { visibility: ["model"] },
  );
  const initial = await read();
  const { taskId, revision } = initial;
  const reservationId = initial.reservations[1]!.id;
  // A well-formed request with a real reservation ID still needs a saved choice.
  const unselected = await client.callTool({
    name: pickupActions.reschedule,
    arguments: {
      taskId,
      revision,
      reservationId,
      time: "13:00",
      operationId: randomUUID(),
    },
  });
  assert.equal(unselected.isError, true);
  assert.deepEqual(await read(taskId), initial);
  const select = {
    name: pickupActions.select,
    arguments: { taskId, revision, reservationId, operationId: randomUUID() },
  };
  const saved = pickupState.parse(
    (await client.callTool(select)).structuredContent,
  );
  assert.equal(saved.selectedId, reservationId);
  assert.equal(saved.revision, revision + 1);
  assert.deepEqual(saved.reservations, initial.reservations);
  const resumed = await read(taskId);
  assert.deepEqual(resumed, saved);
  const move = {
    name: pickupActions.reschedule,
    arguments: {
      taskId,
      reservationId: resumed.selectedId,
      revision: resumed.revision,
      operationId: randomUUID(),
      time: "13:00",
    },
  };
  const moved = pickupState.parse(
    (await client.callTool(move)).structuredContent,
  );
  assert.deepEqual(moved, {
    ...saved,
    revision: saved.revision + 1,
    reservations: saved.reservations.map((item) =>
      item.id === reservationId ? { ...item, time: "13:00" } : item,
    ),
  });
  // An old receipt may arrive after the task has advanced. Replaying either
  // request must recover its original receipt and leave the latest state intact.
  assert.deepEqual((await client.callTool(select)).structuredContent, saved);
  assert.deepEqual((await client.callTool(move)).structuredContent, moved);
  assert.deepEqual(await read(taskId), moved);
  console.log(
    "Passed pickup selection, rescheduling, retry, text fallback and resume in memory.",
  );
}
