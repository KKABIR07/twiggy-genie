import { cookies } from "next/headers";
import { SESSION_COOKIE, backend } from "@/lib/backend";
import { isLanguage } from "@/lib/language";
import { addressOf, allowVoice } from "@/lib/limits";
import { cleanTranscript } from "@/lib/transcript";
import { isWav } from "@/lib/wav";

const MAX_BYTES = 44 + 32_000 * 22; // 22 seconds
const fail = (status: number, message: string) => Response.json({ error: { message } }, { status });

export async function POST(req: Request) {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token || (await backend("/api/profile", token)).status === 401) return fail(401, "Please sign in first.");
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) return fail(413, "That was too long. Keep it under 20 seconds.");
  const audio = await req.arrayBuffer();
  if (audio.byteLength > MAX_BYTES || !isWav(audio)) return fail(400, "That recording could not be read.");
  if (!allowVoice(token, addressOf(req.headers))) return fail(429, "That's a lot of voice messages. Please wait a few minutes or type.");

  const before = new URL(req.url).searchParams.get("before");
  try {
    const res = await fetch(`${process.env.VOICE_URL ?? "http://127.0.0.1:8080"}/hear?before=${isLanguage(before) ? before : ""}`, {
      method: "POST", body: audio, signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`voice engine: ${res.status}`);
    const heard = (await res.json()) as { language: string; text: string };
    return Response.json({ language: isLanguage(heard.language) ? heard.language : "en", text: cleanTranscript(heard.text) });
  } catch (error) {
    console.error("voice failed", error);
    return fail(503, "Voice isn't available right now. Please type instead.");
  }
}
