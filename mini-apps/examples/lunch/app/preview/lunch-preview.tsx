"use client";
import type { MiniAppProfile } from "@wand/sdk";
import { MiniAppPreview } from "@wand/sdk/preview/react";
import { pickups } from "../../src/pickup/task.ts";

export function LunchPreview({ profile }: { profile: MiniAppProfile }) {
  return (
    <MiniAppPreview
      profile={profile}
      endpoint="/api/mcp"
      publicAccess={false}
      tasks={[pickups]}
    />
  );
}
