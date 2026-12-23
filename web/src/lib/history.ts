import { isToolUIPart, type UIMessage } from "ai";
import type { Limits } from "./guard";
import type { Order, PlaceResult } from "./types";

const MOST_MESSAGES = 30;
const MOST_CHARACTERS = 500_000; // the server refuses more than 600,000
const FINISHED = ["output-available", "output-error", "output-denied"];

/**
 * Drops tool calls that never got a result, because the reply was stopped or cut off. The model
 * refuses a history that contains one. Returns the same array when there is nothing to drop.
 */
export function withoutUnfinished(messages: UIMessage[]): UIMessage[] {
  const cut = messages.some((m) => m.parts.some((p) => isToolUIPart(p) && !FINISHED.includes(p.state)));
  const empty = (m: UIMessage) => m.role === "assistant" && !m.parts.some((p) => isToolUIPart(p) || (p.type === "text" && p.text));
  if (!cut && !messages.some(empty)) return messages;
  return messages
    .map((m) => ({ ...m, parts: m.parts.filter((p) => !isToolUIPart(p) || FINISHED.includes(p.state)) }))
    .filter((m) => !empty(m));
}

/** The newest messages, starting at one from the user, small enough for the server to accept. */
export function recentMessages(messages: UIMessage[], characters = MOST_CHARACTERS): UIMessage[] {
  const recent = withoutUnfinished(messages).slice(-MOST_MESSAGES);
  const nextUser = (list: UIMessage[], from: number) => list.findIndex((m, i) => i >= from && m.role === "user");
  let kept = recent.slice(Math.max(nextUser(recent, 0), 0));
  while (JSON.stringify(kept).length > characters) {
    const next = nextUser(kept, 1);
    if (next < 0) break;
    kept = kept.slice(next);
  }
  return kept;
}

/** The order this reply placed, if it did. */
export function placedOrder(message: UIMessage | undefined): Order | undefined {
  if (message?.role !== "assistant") return undefined;
  for (const part of message.parts) {
    if (part.type !== "dynamic-tool" || part.toolName !== "place_order" || part.state !== "output-available") continue;
    const result = part.output as Partial<PlaceResult> | null;
    if (result?.status === "placed" && result.order) return result.order;
  }
  return undefined;
}

export const NO_LIMITS: Limits = { exclude_allergens: [] };

/** Adds newly stated limits to those in force. "Peanut" and "peanuts" count once, and Jain is never loosened. */
export function mergeLimits(now: Limits, stated: Limits): Limits {
  const names = new Map([...now.exclude_allergens, ...stated.exclude_allergens].reverse().map((a) => [a.replace(/s$/, ""), a]));
  return { exclude_allergens: [...names.values()].sort(), diet: now.diet === "jain" ? now.diet : stated.diet ?? now.diet };
}
