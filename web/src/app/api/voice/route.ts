import { cookies } from "next/headers";
import { SESSION_COOKIE, backend } from "@/lib/backend";
import { allowVoice } from "@/lib/limits";
import { audioWindow, cleanTranscript } from "@/lib/transcript";
import { isWav } from "@/lib/wav";

const MAX_BYTES = 44 + 32_000 * 22; // 22 seconds
/**
 * Nudges the spelling towards Hinglish in Latin letters. The engine sometimes repeats this
 * text, so it must never contain a yes, an allergy, a price or a quantity.
 */
const STYLE = "Namaste, main Twiggy par khana dekh raha hoon. Paneer, biryani, dosa, thali, South Indian aur North Indian.";

const fail = (status: number, message: string) => Response.json({ error: { message } }, { status });

export async function POST(req: Request) {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token || (await backend("/api/profile", token)).status === 401) return fail(401, "Please sign in first.");
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) return fail(413, "That was too long. Keep it under 20 seconds.");
  const audio = await req.arrayBuffer();
  if (audio.byteLength > MAX_BYTES || !isWav(audio)) return fail(400, "That recording could not be read.");
  if (!allowVoice(token)) return fail(429, "That's a lot of voice messages. Please wait a few minutes or type.");

  const form = new FormData();
  form.set("file", new Blob([audio], { type: "audio/wav" }), "voice.wav");
  for (const [key, value] of Object.entries({
    response_format: "json", language: "en", temperature: "0", temperature_inc: "0",
    audio_ctx: String(audioWindow(audio.byteLength)), prompt: STYLE,
  })) form.set(key, value);
  try {
    const res = await fetch(`${process.env.VOICE_URL ?? "http://127.0.0.1:8080"}/inference`, {
      method: "POST", body: form, signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`voice engine: ${res.status}`);
    return Response.json({ text: cleanTranscript(((await res.json()) as { text: string }).text) });
  } catch (error) {
    console.error("voice failed", error);
    return fail(503, "Voice isn't available right now. Please type instead.");
  }
}
