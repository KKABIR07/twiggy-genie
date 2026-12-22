/** Cleans the voice engine's text. Returns "" when no words were really spoken. */
export function cleanTranscript(raw: string): string {
  // Whisper describes silence and noise in brackets, such as [BLANK_AUDIO] or (music).
  const text = raw.replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*/g, " ").replace(/\s+/g, " ").trim();
  if (!/[\p{L}\p{N}]/u.test(text)) return "";
  // On noise it can also get stuck repeating one word.
  const words = text.toLowerCase().split(" ");
  if (words.length >= 8 && new Set(words).size <= words.length / 4) return "";
  return text.slice(0, 1000);
}

/** The engine looks at 30 seconds by default. Looking only as far as needed is much faster. */
export function audioWindow(bytes: number): number {
  const seconds = (bytes - 44) / 32_000;
  return Math.min(1500, Math.max(512, Math.ceil(seconds * 50 * 1.2)));
}
