import type { UIMessage } from "ai";
import { joinLimits, statedLimits, textOf, type Limits } from "./guard";
import { isLanguage, type Language } from "./language";

const MAX_MESSAGES = 30;
export const MAX_TEXT = 1000;
/** A long chat with many menus. Past this, the oldest messages are dropped to keep each reply affordable. */
const MAX_HISTORY = 150_000;

export type ChatRequest = { messages: UIMessage[]; limits: Limits; spoken: boolean; language?: Language };

/** Only text and finished tool steps. Files would cost money, and an unfinished step breaks the chat. */
function clean(message: UIMessage): UIMessage {
  const parts = message.parts.flatMap((p): UIMessage["parts"] => {
    if (p?.type === "text" && typeof p.text === "string") {
      return [{ type: "text", text: message.role === "user" ? p.text.slice(0, MAX_TEXT + 1) : p.text }];
    }
    if (message.role !== "assistant") return [];
    if (p?.type === "step-start") return [p];
    return p?.type === "dynamic-tool" && (p.state === "output-available" || p.state === "output-error") ? [p] : [];
  });
  return { id: String(message.id), role: message.role, parts };
}

function givenLimits(raw: unknown): Limits | undefined {
  const { exclude_allergens: list, diet } = (raw ?? {}) as { exclude_allergens?: unknown; diet?: unknown };
  if (!Array.isArray(list)) return undefined;
  return {
    exclude_allergens: list.filter((a): a is string => typeof a === "string" && /^[\p{L}_ -]{1,40}$/u.test(a)).slice(0, 15),
    diet: diet === "veg" || diet === "jain" || diet === "eggetarian" ? diet : undefined,
  };
}

/** Reads what the browser sent. Nothing in it is trusted: the backend checks ids and rules again. */
export function readChat(body: { messages?: unknown; limits?: unknown; spoken?: unknown; language?: unknown }): ChatRequest {
  if (!Array.isArray(body.messages)) throw new Error("no messages");
  const all = (body.messages as UIMessage[])
    .filter((m) => (m?.role === "user" || m?.role === "assistant") && Array.isArray(m.parts))
    .map(clean)
    .filter((m) => m.parts.length > 0);
  const said = all.filter((m) => m.role === "user").map(textOf);
  // The page keeps the limits, so that one taken back stays gone. The latest message always counts.
  const limits = joinLimits(givenLimits(body.limits) ?? statedLimits(said), statedLimits(said.slice(-1)));

  let messages = all.slice(-MAX_MESSAGES);
  let size = messages.reduce((n, m) => n + JSON.stringify(m).length, 0);
  while (size > MAX_HISTORY && messages.length > 1) size -= JSON.stringify(messages.shift()).length;
  messages = messages.slice(Math.max(messages.findIndex((m) => m.role === "user"), 0));
  return { messages, limits, spoken: body.spoken === true, language: isLanguage(body.language) ? body.language : undefined };
}
