import { createUIMessageStreamResponse, toUIMessageStream, type UIMessage } from "ai";
import { cookies } from "next/headers";
import { SESSION_COOKIE, backend } from "@/lib/backend";
import { runGenie } from "@/lib/genie";
import { textOf } from "@/lib/guard";
import { isLanguage, type Language } from "@/lib/language";
import { allowMessage } from "@/lib/limits";

const MAX_BODY_BYTES = 600_000;
const MAX_MESSAGES = 30;
const MAX_TEXT = 1000;

const fail = (status: number, message: string) => Response.json({ error: { message } }, { status });

/** Keeps recent history, starting at a user message. Drops anything that is not chat. */
function recent(messages: UIMessage[]): UIMessage[] {
  const chat = messages
    .filter((m) => (m.role === "user" || m.role === "assistant") && Array.isArray(m.parts))
    .slice(-MAX_MESSAGES);
  return chat.slice(Math.max(chat.findIndex((m) => m.role === "user"), 0));
}

export async function POST(req: Request) {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return fail(401, "Please sign in first.");
  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) return fail(413, "This chat is too long. Start a new one.");
  let messages: UIMessage[];
  let spoken = false;
  let language: Language | undefined;
  try {
    const body = JSON.parse(raw);
    messages = recent(body.messages);
    spoken = body.spoken === true;
    language = isLanguage(body.language) ? body.language : undefined;
  } catch {
    return fail(400, "That message could not be read.");
  }
  const last = messages.at(-1);
  if (last?.role !== "user" || !textOf(last)) return fail(400, "Type a message first.");
  if (textOf(last).length > MAX_TEXT) return fail(400, "Please keep messages under 1000 characters.");
  if ((await backend("/api/profile", token)).status === 401) return fail(401, "Please sign in again.");
  if (!allowMessage(token)) return fail(429, "That's a lot of messages. Please wait a few minutes.");

  const result = await runGenie({ token, messages, spoken, language, abortSignal: req.signal });
  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      sendReasoning: false,
      onError: () => "Genie had a problem. Please try again.",
    }),
  });
}
