import { cookies } from "next/headers";
import { SESSION_COOKIE, backendJson } from "@/lib/backend";
import type { Profile } from "@/lib/types";
import { hourInIndia, ideasFor, weatherIn } from "@/lib/weather";

export async function GET() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return new Response(null, { status: 401 });
  const { city } = await backendJson<Profile>("/api/profile", token);
  return Response.json(ideasFor(city, hourInIndia(), await weatherIn(city)));
}
