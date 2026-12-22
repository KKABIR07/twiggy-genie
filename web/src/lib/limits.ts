import { createHash } from "node:crypto";

// Protects the API budget. In memory, because the site runs as one process.
const PER_USER = { count: 40, ms: 10 * 60_000 };
const EVERYONE = { count: 3000, ms: 24 * 60 * 60_000 };
const hits = new Map<string, { start: number; count: number }>();

function take(key: string, limit: { count: number; ms: number }): boolean {
  const now = Date.now();
  const entry = hits.get(key);
  if (!entry || now - entry.start >= limit.ms) {
    hits.set(key, { start: now, count: 1 });
    return true;
  }
  entry.count += 1;
  return entry.count <= limit.count;
}

/** The voice engine shares the server's processors, so recordings are limited too. */
export function allowVoice(token: string): boolean {
  return take(`voice:${createHash("sha256").update(token).digest("hex")}`, PER_USER);
}

/** A reply is several short phrases, so this limit is higher. */
export function allowSpeech(token: string): boolean {
  return take(`speech:${createHash("sha256").update(token).digest("hex")}`, { count: 300, ms: PER_USER.ms });
}

export function allowMessage(token: string): boolean {
  if (hits.size > 10_000) {
    for (const [key, entry] of hits) {
      if (key !== "all" && Date.now() - entry.start >= PER_USER.ms) hits.delete(key);
    }
  }
  const user = createHash("sha256").update(token).digest("hex");
  return take(user, PER_USER) && take("all", EVERYONE);
}
