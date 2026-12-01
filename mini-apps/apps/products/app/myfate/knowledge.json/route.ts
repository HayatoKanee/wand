import { library } from "../../../src/server/myfate.ts";

export function GET() {
  return Response.json(library);
}
