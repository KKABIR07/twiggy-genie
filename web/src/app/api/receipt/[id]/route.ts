import { backend } from "@/lib/backend";

/** Public: the order id in the link is the secret. The reply holds no address or personal details. */
export async function GET(_req: Request, { params }: RouteContext<"/api/receipt/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return Response.json({ error: { message: "There is no receipt at this link." } }, { status: 404 });
  const res = await backend(`/api/receipts/${id}`);
  return new Response(res.body, { status: res.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}
