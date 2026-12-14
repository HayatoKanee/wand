import { lunch } from "../../../src/server/next.ts";

export function GET() {
  return Response.json(lunch.profile);
}
