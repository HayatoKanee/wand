import { products } from "../../../src/server/apps.ts";

export async function GET(
  _request: Request,
  context: { params: Promise<{ product: string }> },
) {
  const { product } = await context.params;
  const app = products.get(product);
  return app ? Response.json(app.profile) : new Response(null, { status: 404 });
}
