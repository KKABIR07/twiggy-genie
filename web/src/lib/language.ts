export type Language = "en" | "hi" | "bn";
export const isLanguage = (x: unknown): x is Language => x === "en" || x === "hi" || x === "bn";

const HINGLISH = /\b(?:hai|hain|hoon|hu|kya|kuch|mujhe|muje|chahiye|khilao|dikhao|batao|karo|kar ?do|kardo|nahi|nahin|bhai|aur|mera|meri|tum|aap|khana|teekha|meetha|bhejo|bhej|wala|wali|thik hai|theek hai|haan|acha|accha)\b/gi;
const BANGLISH = /\b(?:ami|amar|amake|tumi|tomar|apni|khabo|khete|chai|dao|din|koro|kore|bolo|ache|achhe|ki ache|jhal|mishti|khabar|hya|hyan|thik ache|bhalo|ekta|duto|korte|parbe|bangla)\b/gi;

/** The language of a message, whichever letters it is written in. */
export function languageOf(text: string): Language {
  if (/[\u0980-\u09FF]/.test(text)) return "bn";
  if (/[\u0900-\u097F]/.test(text)) return "hi";
  const hindi = text.match(HINGLISH)?.length ?? 0;
  const bengali = text.match(BANGLISH)?.length ?? 0;
  if (Math.max(hindi, bengali) === 0) return "en";
  return bengali > hindi ? "bn" : "hi";
}

/** Said while Genie searches the kitchens, in the language of the question. */
const SEARCHING: Record<Language, string[]> = {
  en: ["Let me look.", "One moment, checking.", "Let me see what's good."],
  hi: ["देख रही हूँ।", "एक मिनट, ढूँढ रही हूँ।", "अभी देखती हूँ।"],
  bn: ["দেখছি।", "একটু দাঁড়ান, খুঁজছি।", "এখনই দেখছি।"],
};
let turn = 0;
export const searchingPhrase = (language: Language) => SEARCHING[language][turn++ % SEARCHING[language].length];

const edge = (words: string) => new RegExp(`(?<![\\p{L}\\p{M}])(?:${words})(?![\\p{L}\\p{M}])`.normalize("NFC"), "iu");
const GOODBYE = edge(
  "good ?night|good ?bye|bye(?: bye)?|see you|that'?s all|stop listening|shubh ratri|alvida|bas itna hi|band kar(?:o| do)?|" +
  "शुभ रात्रि|गुड नाइट|अलविदा|बाय|बस इतना ही|बंद कर(?:ो| दो| दीजिए)?|बातचीत बंद|" +
  "শুভ রাত্রি|গুড নাইট|বিদায়|বাই|বন্ধ কর(?:ো|ুন)?|আর কিছু না|আর লাগবে না",
);
/** The user is done, so Genie should not keep listening. */
export const isGoodbye = (text: string) => GOODBYE.test(text.normalize("NFC").replace(/[‘’]/g, "'"));
