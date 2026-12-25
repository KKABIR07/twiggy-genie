import { backend } from "@/lib/backend";

/** The secret from a delivered email stands in for signing in, and only for rating that order. */
async function forward(req: Request, { params }: RouteContext<"/api/rate/[token]">) {
  const { token } = await params;
  if (!/^rate_[0-9a-f]{64}$/.test(token)) return Response.json({ error: { message: "This rating link does not work." } }, { status: 404 });
  const res = await backend(`/api/rate/${token}`, undefined, { method: req.method, body: req.method === "GET" ? undefined : await req.text() });
  return new Response(res.body, { status: res.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}

export { forward as GET, forward as POST };
