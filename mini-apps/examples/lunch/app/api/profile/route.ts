import { lunch } from "../../../src/server/app.ts";

export function GET() {
  return Response.json(lunch.profile);
}
