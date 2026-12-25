import { createUIMessageStreamResponse, toUIMessageStream } from "ai";
import { cookies } from "next/headers";
import { SESSION_COOKIE, backend, backendJson } from "@/lib/backend";
import { MAX_TEXT, readChat, type ChatRequest } from "@/lib/chatRequest";
import { runGenie } from "@/lib/genie";
import { textOf } from "@/lib/guard";
import { addressOf, allowMessage } from "@/lib/limits";

const MAX_BODY_BYTES = 600_000;

const fail = (status: number, message: string) => Response.json({ error: { message } }, { status });

export async function POST(req: Request) {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return fail(401, "Please sign in first.");
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return fail(413, "This chat is too long. Start a new one.");
  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) return fail(413, "This chat is too long. Start a new one.");
  let chat: ChatRequest;
  try {
    chat = readChat(JSON.parse(raw));
  } catch {
    return fail(400, "That message could not be read.");
  }
  const last = chat.messages.at(-1);
  if (last?.role !== "user" || !textOf(last)) return fail(400, "Type a message first.");
  if (textOf(last).length > MAX_TEXT) return fail(400, "Please keep messages under 1000 characters.");
  if ((await backend("/api/profile", token)).status === 401) return fail(401, "Please sign in again.");
  // The page asks for it first. This stops a page from before that, or a script.
  if ((await backendJson("/api/contact", token)) === null) return fail(403, "Add your email and phone number first. Reload the page to do that.");
  if (!allowMessage(token, addressOf(req.headers))) return fail(429, "That's a lot of messages. Please wait a few minutes.");

  const result = await runGenie({ token, ...chat, abortSignal: req.signal });
  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      sendReasoning: false,
      onError: () => "Genie had a problem. Please try again.",
    }),
  });
}
