import { MiniAppPreview } from "@wand/sdk/preview/react";
import { lunch } from "../../src/server/app.ts";

export default function Preview() {
  return (
    <main className="workspace">
      <h1>{lunch.profile.title}</h1>
      <MiniAppPreview
        profile={lunch.profile}
        endpoint="/api/mcp"
        publicAccess={false}
      />
    </main>
  );
}
