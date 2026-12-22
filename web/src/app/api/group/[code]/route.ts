import { backend } from "@/lib/backend";

/** Friends have no account. The code in the link only allows viewing and adding dishes. */
async function forward(req: Request, { params }: RouteContext<"/api/group/[code]">) {
  const { code } = await params;
  if (!/^[0-9a-f]{24}$/.test(code)) {
    return Response.json({ error: { message: "This group link is not valid." } }, { status: 404 });
  }
  const adding = req.method === "POST";
  const res = await backend(`/api/group/${code}${adding ? "/items" : ""}`, undefined, {
    method: req.method,
    body: adding ? await req.text() : undefined,
  });
  return new Response(res.body, {
    status: res.status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}
export { forward as GET, forward as POST };
