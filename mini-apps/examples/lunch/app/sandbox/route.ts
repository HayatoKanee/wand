import { servePreviewSandbox } from "@wand/sdk/preview/sandbox";
import { previewOrigin } from "../../src/server/app.ts";

export function GET(request: Request) {
  return servePreviewSandbox(request, previewOrigin(), "Lunch cart widget");
}
