import { defineApp } from "@wand/sdk";
import { defineSummary } from "@wand/sdk/summary";

export default function createApp() {
  const status = defineSummary({
    name: "status",
    title: "Connection status",
    permission: "status:read",
    // Replace this with a lookup scoped to the authenticated account.
    read: () => ({ summary: "Connected" }),
  });

  return defineApp({
    id: "example.status",
    title: "My app",
    version: "1.0.0",
    instructions:
      "Use read_status for a text answer. Use open_status when the person wants a view they can refresh.",
    features: [status],
  });
}
