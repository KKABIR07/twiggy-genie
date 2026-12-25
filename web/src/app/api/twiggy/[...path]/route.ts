import { cookies } from "next/headers";
import { SESSION_COOKIE, backend } from "@/lib/backend";

/** The only backend calls the page may make itself. Orders are placed through Genie. */
const ALLOWED = [
  /^GET (profile|contact|cart|orders|feedback)$/,
  /^PUT (profile|contact)$/,
  /^POST (cart\/items|mcp-token|group|orders\/[0-9a-f-]{36}\/(cancel|feedback))$/,
];

async function forward(req: Request, { params }: RouteContext<"/api/twiggy/[...path]">) {
  const path = (await params).path.join("/");
  if (!ALLOWED.some((rule) => rule.test(`${req.method} ${path}`))) {
    return Response.json({ error: { message: "Not found." } }, { status: 404 });
  }
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return Response.json({ error: { message: "Please sign in." } }, { status: 401 });
  const forwarded = req.headers.get("x-forwarded-for");
  const res = await backend(`/api/${path}`, token, {
    method: req.method,
    headers: forwarded ? { "x-forwarded-for": forwarded } : {},
    body: req.method === "GET" ? undefined : (await req.text()) || undefined,
  });
  return new Response(res.body, {
    status: res.status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

export { forward as GET, forward as POST, forward as PUT };
