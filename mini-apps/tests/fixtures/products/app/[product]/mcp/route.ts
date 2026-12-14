import { products } from "../../../src/server/apps.ts";

export const runtime = "nodejs";

async function handle(
  request: Request,
  context: { params: Promise<{ product: string }> },
) {
  const { product } = await context.params;
  return (
    products.get(product)?.handle(request) ??
    new Response(null, { status: 404 })
  );
}

export { handle as GET, handle as POST, handle as DELETE };
