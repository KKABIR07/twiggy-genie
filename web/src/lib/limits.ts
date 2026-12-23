import { createHash } from "node:crypto";

// Protects the API budget. In memory, because the site runs as one process.
type Limit = { count: number; ms: number };
const MINUTES = 60_000;
const DAY = 24 * 60 * MINUTES;
const hits = new Map<string, { start: number; count: number; ms: number }>();

function take(key: string, { count, ms }: Limit): boolean {
  const now = Date.now();
  if (hits.size > 10_000) {
    for (const [k, entry] of hits) if (now - entry.start >= entry.ms) hits.delete(k);
  }
  const entry = hits.get(key);
  if (!entry || now - entry.start >= ms) {
    hits.set(key, { start: now, count: 1, ms });
    return true;
  }
  entry.count += 1;
  return entry.count <= count;
}

/** The last entry is the one our own proxy added. The others can be made up. */
export const addressOf = (headers: Headers): string => headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "direct";

/**
 * Guests are free to create, so a limit per user alone would let one person use up everyone's
 * share. The address limits stop that. They come before the shared limit, so refusals cost nobody.
 */
function allow(kind: string, token: string, address: string, user: Limit, perAddress: Limit[], everyone: Limit): boolean {
  const who = createHash("sha256").update(token).digest("hex");
  return take(`${kind}:user:${who}`, user)
    && perAddress.every((limit) => take(`${kind}:address:${limit.ms}:${address}`, limit))
    && take(`${kind}:all`, everyone);
}

export const allowMessage = (token: string, address: string): boolean =>
  allow("chat", token, address, { count: 40, ms: 10 * MINUTES },
    [{ count: 80, ms: 10 * MINUTES }, { count: 400, ms: DAY }], { count: 3000, ms: DAY });

/** The voice engine shares the server's processors, so recordings are limited too. */
export const allowVoice = (token: string, address: string): boolean =>
  allow("voice", token, address, { count: 40, ms: 10 * MINUTES },
    [{ count: 80, ms: 10 * MINUTES }], { count: 400, ms: 10 * MINUTES });

/** A reply is several short phrases, so this limit is higher. */
export const allowSpeech = (token: string, address: string): boolean =>
  allow("speech", token, address, { count: 300, ms: 10 * MINUTES },
    [{ count: 600, ms: 10 * MINUTES }], { count: 3000, ms: 10 * MINUTES });
