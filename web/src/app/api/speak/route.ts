import { cookies } from "next/headers";
import { SESSION_COOKIE, backend } from "@/lib/backend";
import { addressOf, allowSpeech } from "@/lib/limits";

/** Genie's voice. The page falls back to the browser's own voice when this fails. */
export async function POST(req: Request) {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token || (await backend("/api/profile", token)).status === 401) return new Response(null, { status: 401 });
  const text = await req.json().then((b) => (typeof b?.text === "string" ? b.text.trim() : ""), () => "");
  if (!text || text.length > 400) return new Response(null, { status: 400 });
  if (!allowSpeech(token, addressOf(req.headers))) return new Response(null, { status: 429 });
  try {
    const res = await fetch(`${process.env.SPEECH_URL ?? "http://127.0.0.1:8090"}/speak`, {
      method: "POST", body: JSON.stringify({ text }), signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`speech engine: ${res.status}`);
    return new Response(res.body, { headers: { "content-type": "audio/wav", "cache-control": "no-store" } });
  } catch (error) {
    console.error("speech failed", error);
    return new Response(null, { status: 503 });
  }
}
