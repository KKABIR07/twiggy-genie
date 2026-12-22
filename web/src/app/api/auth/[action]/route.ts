import { cookies } from "next/headers";
import { SESSION_COOKIE, backend } from "@/lib/backend";

const ROUTES: Record<string, string> = {
  signup: "/api/auth/signup",
  login: "/api/auth/login",
  guest: "/api/eval/token",
  claim: "/api/auth/claim",
};

/** Swaps the backend's token for an HTTP-only cookie, so page scripts never see it. */
export async function POST(req: Request, { params }: RouteContext<"/api/auth/[action]">) {
  const { action } = await params;
  const jar = await cookies();
  if (action === "logout") {
    const token = jar.get(SESSION_COOKIE)?.value;
    if (token) await backend("/api/auth/logout", token, { method: "POST" }).catch(() => {});
    jar.delete(SESSION_COOKIE);
    return Response.json({ ok: true });
  }
  const path = Object.hasOwn(ROUTES, action) ? ROUTES[action] : undefined;
  if (!path) return Response.json({ error: { message: "Not found." } }, { status: 404 });
  const forwarded = req.headers.get("x-forwarded-for");
  // Only a guest keeping their orders needs to say who they already are.
  const current = action === "claim" ? jar.get(SESSION_COOKIE)?.value : undefined;
  const res = await backend(path, current, {
    method: "POST",
    body: await req.text(),
    headers: forwarded ? { "x-forwarded-for": forwarded } : {},
  });
  const body = await res.json();
  if (!res.ok) return Response.json(body, { status: res.status });
  jar.set(SESSION_COOKIE, body.token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 14 * 24 * 60 * 60,
  });
  return Response.json({ ok: true });
}
