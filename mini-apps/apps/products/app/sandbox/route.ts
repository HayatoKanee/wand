import { servePreviewSandbox } from "@wand/sdk/preview/sandbox";
import { previewOrigin } from "../../src/server/apps.ts";

export function GET(request: Request) {
  return servePreviewSandbox(request, previewOrigin);
}
