const FIRST_MIN = 22; // the first phrase may be short, so speech starts quickly
const LONGEST = 380;

/**
 * Takes the parts of a growing reply that are ready to be spoken. The first piece may end at a
 * comma; later ones end with a sentence. Returns the position to continue from.
 */
export function takePhrases(text: string, from: number, finished: boolean): { phrases: string[]; next: number } {
  const phrases: string[] = [];
  let at = from;
  for (;;) {
    const rest = text.slice(at);
    const opening = at === 0 && phrases.length === 0;
    const end = [...rest.matchAll(/[.!?।]+(?=\s)|\n+|[,;:](?=\s)/g)].find((m) =>
      /[,;:]/.test(m[0]) ? opening && m.index >= FIRST_MIN : true);
    let length = end ? end.index + end[0].length : finished ? rest.length : 0;
    if (!length && rest.length > LONGEST) length = LONGEST;
    if (length > LONGEST) length = rest.lastIndexOf(" ", LONGEST) + 1 || LONGEST;
    if (!length) break;
    const phrase = speakable(rest.slice(0, length));
    if (phrase) phrases.push(phrase);
    at += length;
  }
  return { phrases, next: at };
}

/** Writes symbols the way they are said. */
export function speakable(text: string): string {
  const rupees = /[\u0980-\u09FF]/.test(text) ? "টাকা" : /[\u0900-\u097F]/.test(text) ? "रुपये" : "rupees";
  // Order numbers are read digit by digit.
  const said = text.replace(/\bTG-(\d+)/g, (_, n: string) => `T G ${[...n].join(" ")}`).replace(/₹\s?([\d০-৯०-९,]+)/g, (_, n: string) => `${n.replaceAll(",", "")} ${rupees}`)
    .replace(/[*_#`]/g, "").replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, "").replace(/\s+/g, " ").trim();
  return /[\p{L}\p{N}]/u.test(said) ? said : "";
}
