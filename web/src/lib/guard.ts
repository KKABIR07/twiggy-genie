/**
 * Checks that run in code around the model. The backend enforces the profile;
 * this file enforces what the user says in the chat, and that they really said yes.
 */

/** Everyday Hindi words, as people type them and as the voice engine spells them. */
const HINDI: [RegExp, string][] = [
  [/^m(?:oo|u)ng(?:a)?(?:ph|f)a?li$/, "peanut"],
  [/^(?:doo?dh?|dahi)$/, "dairy"],
  [/^and[ae]$/, "egg"],
  [/^(?:kaju|badam|pista)$/, "tree_nut"],
  [/^(?:jhinga|kekda)$/, "shellfish"],
];
const ALLERGEN =
  "(?:m(?:oo|u)nga?(?:ph|f)a?li|doo?dh?|dahi|and[ae]|kaju|badam|pista|jhinga|kekda|tree[ -]?nuts?|peanuts?|groundnuts?|nuts?|cashews?|almonds?|walnuts?|pistachios?|dairy|milk|lactose|cheese|gluten|wheat|eggs?|soya|soy|shellfish|prawns?|shrimps?|crabs?|seafood|fish|sesame|mustard)";
const LIST = `${ALLERGEN}(?:\\s*(?:,|/|&|\\band\\b|\\bor\\b|\\bnor\\b)+\\s*(?:any\\s+|no\\s+)?${ALLERGEN})*`;
const AVOID = [
  new RegExp(
    `(?<!\\bnot\\s)\\b(?:no|without|avoid|allergic to|allergy to|allergies to|free of|free from|can'?t (?:eat|have)|cannot (?:eat|have)|don'?t (?:eat|want)|bina)\\s+(?:any\\s+|the\\s+)?(${LIST})\\b`,
    "gi",
  ),
  new RegExp(`\\b(${LIST})[ -]?(?:free\\b|allerg(?:y|ies|ic)\\b)`, "gi"),
  new RegExp(`\\b(${ALLERGEN})\\s+(?:(?:nahi|nahin|mat)\\b|(?:se|ki)\\s+(?:allergy|allergic|elarji)\\b)`, "gi"),
];
const DIET =
  /\b(?:i am|i'm|im|we are|we're|main|mai)\s+(?:(?:a|an|pure|strictly|strict)\s+)*(vegetarian|vegan|veg|jain|eggetarian)\b/gi;

/** Hindi and Bengali script has no \b in JavaScript, so words are bounded by "no letter here". */
const word = (body: string, flags = "iu") => new RegExp(`(?<![\\p{L}\\p{M}])(?:${body})(?![\\p{L}\\p{M}])`.normalize("NFC"), flags);
const plain = (text: string) => text.normalize("NFC").replace(/[‘’]/g, "'").replace(/[०-९০-৯]/g, (d) => String(d.charCodeAt(0) % 16 - 6));

/** Foods named in Hindi and Bengali script, and the allergens they stand for. */
const INDIC_FOODS: [string, string[]][] = [
  ["मू[ंँ]ग ?[फप]ली|मु[ंँ]ग ?[फप]ली|पीनट", ["peanut"]], ["काजू|बादाम|पिस्ता|अखरोट", ["tree_nut"]], ["नट्स|मेवे", ["nuts"]],
  ["दूध|दही|डेयरी|डेरी", ["dairy"]], ["अ(?:ं|ण्)ड[ाे]|एग", ["egg"]], ["झींग[ाे]|प्रॉन|केकड़[ाे]|शेलफिश", ["shellfish"]],
  ["ग्लूटेन|गेहू[ंँ]|मैदा", ["gluten"]], ["सोया", ["soy"]], ["मछली|फिश", ["fish"]], ["तिल", ["sesame"]],
  ["চিনা ?বাদাম|চীনা ?বাদাম|চিনে ?বাদাম", ["peanut"]], ["কাজু|কাঠ ?বাদাম|পেস্তা", ["tree_nut"]], ["বাদাম", ["nuts"]],
  ["দুধ|দই|ডেয়ারি", ["dairy"]], ["ডিম", ["egg"]], ["চিংড়ি|কাঁকড়া", ["shellfish"]],
  ["গম|ময়দা|গ্লুটেন", ["gluten"]], ["সয়া", ["soy"]], ["মাছ", ["fish"]], ["তিল", ["sesame"]],
];
const INDIC_AVOID = INDIC_FOODS.map(([food, allergens]) => [
  word(
    `(?:बिना|বিনা) (?:${food})|(?:${food})(?:ে|তে|য়|েতে)?(?: (?:से|में|की|का|वाला|वाली|मुझे|आप|আমার|আমি|তে))*` +
    ` (?:ए?एलर्जी|एलर्जिक|नहीं|नही|मत|ना|के बिना|न हो|এলার্জি|অ্যালার্জি|এলার্জী|ছাড়া|না|নয়|বাদ|খাই না|খাব না|চলবে না|দেবেন না)`,
  ),
  allergens,
] as const);
const INDIC_DIET: [RegExp, string][] = [
  [word("(?:मैं|हम) (?:.{0,12} )?(?:जैन)(?: (?:हूँ|हूं|हू|हैं))|(?:আমি|আমরা) (?:.{0,12} )?জৈন"), "jain"],
  [word("(?:मैं|हम) (?:.{0,12} )?(?:शाकाहारी|वेजिटेरियन|वेज)(?: (?:हूँ|हूं|हू|हैं))|(?:আমি|আমরা) (?:.{0,12} )?(?:নিরামিষ|নিরামিষাশী|ভেজিটেরিয়ান|ভেজ)"), "veg"],
];

export type Limits = { exclude_allergens: string[]; diet?: string };

/** Allergens and diet stated anywhere in the conversation. They stay in force. */
export function statedLimits(userTexts: string[]): Limits {
  const found = new Set<string>();
  let diet: string | undefined;
  for (const raw of userTexts) {
    const text = plain(raw);
    // "peanut" inside "चिना बादाम" must not also count as tree nuts, so the longest name wins.
    let rest = text;
    for (const [pattern, allergens] of INDIC_AVOID) {
      if (!pattern.test(rest)) continue;
      allergens.forEach((a) => found.add(a));
      rest = rest.replace(pattern, " ");
    }
    for (const [pattern, stated] of INDIC_DIET) {
      if (pattern.test(text) && diet !== "jain") diet = stated;
    }
    for (const pattern of AVOID) {
      for (const match of text.matchAll(pattern)) {
        for (const word of match[1].match(new RegExp(ALLERGEN, "gi")) ?? []) {
          const plain = word.toLowerCase().replace(/[ -]/g, "_");
          found.add(HINDI.find(([spelling]) => spelling.test(plain))?.[1] ?? plain);
        }
      }
    }
    for (const match of text.matchAll(DIET)) {
      const word = match[1].toLowerCase();
      if (word === "vegan") {
        found.add("dairy").add("egg");
        diet ??= "veg";
      } else if (diet !== "jain") {
        diet = word === "vegetarian" ? "veg" : word;
      }
    }
  }
  return { exclude_allergens: [...found].sort(), diet };
}

/** A rupee limit in this message, such as "under ₹300". Times like "under 30 minutes" are ignored. */
export function statedMaxTotal(raw: string): number | undefined {
  const text = numbersInWords(plain(raw));
  const indic = text.match(
    /(\d[\d,]*)\s*(?:₹|रुपय[ेा]|रूपय[ेा]|रुपए|टका|টাকা|টাকার|রুপি|rupees?|rupa?ye|taka|takar|rs\.?)?\s*(?:र|র)?\s*(?:के अंदर|के अन्दर|के अदर|के नीचे|के भीतर|से कम|से नीचे|तक|এর মধ্যে|মধ্যে|এর নিচে|নিচে|এর কম|কম|পর্যন্ত|ke andar|ke under|ke neeche|se kam|er moddhe|moddhe)(?![\p{L}\p{M}])/iu,
  );
  if (indic) return Number(indic[1].replaceAll(",", "")) || undefined;
  const match = text.match(
    /\b(?:under|below|within|less than|max(?:imum)?|up ?to|at most|not more than|budget(?: is| of)?)\s*(?:of\s+)?(?:₹|rs\.?|inr|rupees)?\s*(\d[\d,]*)(?![\d,]|\s*(?:-\s*)?(?:m\b|min|hour|hr|km|star|cal|%))/i,
  );
  const value = match ? Number(match[1].replaceAll(",", "")) : 0;
  return value > 0 ? value : undefined;
}

const UNITS: Record<string, number> = Object.fromEntries(
  "एक:1 दो:2 तीन:3 चार:4 पाँच:5 पांच:5 छह:6 छः:6 छे:6 सात:7 आठ:8 नौ:9 দুই:2 তিন:3 চার:4 পাঁচ:5 ছয়:6 সাত:7 আট:8 নয়:9 এক:1"
    .normalize("NFC").split(" ").map((pair) => [pair.split(":")[0], Number(pair.split(":")[1])]),
);
/** Spoken amounts, as the voice engine writes them: "तीन सौ", "डेढ़ सौ", "দুশো", "আড়াইশো". */
export function numbersInWords(raw: string): string {
  let text = raw.normalize("NFC");
  const put = (words: string, value: number) => { text = text.replace(word(words, "gu"), String(value)); };
  put("डेढ़ सौ|डेढ सौ|দেড়শো|দেড় শো|দেড়শ", 150);
  put("ढाई सौ|আড়াইশো|আড়াই শো|আড়াইশ", 250);
  for (const [name, n] of Object.entries(UNITS)) {
    put(`साढ़े ${name} सौ|সাড়ে ${name} ?শো?`, n * 100 + 50);
    put(`${name} सौ पचास|${name} ?শো? পঞ্চাশ`, n * 100 + 50);
    put(`${name} सौ|${name} ?শো?`, n * 100);
    put(`${name} (?:हज़ार|हजार|হাজার)`, n * 1000);
  }
  put("দুশো|দুশ", 200);
  put("ছশো|ছশ", 600);
  put("নশো|নশ", 900);
  put("सौ|একশো|একশ", 100);
  put("हज़ार|हजार|হাজার", 1000);
  put("पचास|পঞ্চাশ", 50);
  return text;
}

const INDIC_YES = word(
  "हाँ|हां|हा|जी|येस|यस|ओके|ठीक(?: है)?|बिल्कुल|कर दो|कर दीजिए|कर दे|कर दीजिये|मंगा दो|मँगा दो|कन्फर्म|" +
  "হ্যাঁ|হ্যা|হাঁ|হা|জি|ইয়েস|ওকে|ঠিক আছে|আচ্ছা|করে দাও|করে দিন|করে দে|করে ফেলো|অর্ডার কর(?:ো|ুন|)?|কনফার্ম",
);
const INDIC_NOT_YES = word(
  "नहीं|नही|ना|मत|रुको|रुकिए|रुकिये|वेट|बाद में|कैंसिल|रद्द|बदल(?:ो|ना|कर| दो)?|हटा(?:ओ| दो)?|जोड़(?:ो| दो)?|और|लेकिन|मगर|क्या|क्यों|कौन|कितन[ाेी]|कैसा|" +
  "না|নয়|থামো|থামুন|দাঁড়াও|দাঁড়ান|বাতিল|পরে|বদল(?:ে|াও)?|সরাও|যোগ|আর|আরও|কিন্তু|কি|কী|কেন|কোন|কত",
);
const YES =
  /\b(?:yes|yeah|yep|yup|sure|ok|okay|confirm|confirmed|place (?:it|the order|my order|order)|go ahead|do it|order it|proceed|perfect|(?:sounds|looks) good|ha+n+|haa+|hya+n?|thi+k ach?he|kore (?:dao|din|de)|ji|the+k hai|thik hai|kar ?do|chalega)\b|हाँ|हां|ठीक|👍/i;
const NOT_YES =
  /\b(?:no|not|don'?t|do not|nah|nahi|nahin|mat|wait|stop|cancel|instead|change|remove|swap|replace|but|later|hold|add|what|which|why|how)\b|नहीं|मत|\?/i;

/** True only for a plain yes. Anything mixed ("yes but make it two") gets a fresh preview. */
export function isClearYes(text: string): boolean {
  const t = plain(text);
  return (YES.test(t) || INDIC_YES.test(t)) && !NOT_YES.test(t) && !INDIC_NOT_YES.test(t);
}

type Part = { type: string; toolName?: string; state?: string; output?: unknown };
type Message = { role: string; parts: Part[] };

export function textOf(message: { parts: Array<{ type: string; text?: string }> }): string {
  return message.parts
    .filter((p) => p.type === "text")
    .map((p) => p.text ?? "")
    .join(" ")
    .trim();
}

/**
 * The confirmation id the user has actually been shown: created in an earlier turn,
 * with no cart change since. Never one created in the current turn.
 */
export function pendingConfirmation(messages: Message[]): string | undefined {
  const lastUser = messages.findLastIndex((m) => m.role === "user");
  let pending: string | undefined;
  for (const message of messages.slice(0, Math.max(lastUser, 0))) {
    if (message.role !== "assistant") continue;
    for (const part of message.parts) {
      if (part.state !== "output-available") continue;
      const name = part.toolName ?? part.type.replace(/^tool-/, "");
      const output = (part.output ?? {}) as { error?: unknown; confirmation_id?: string | null };
      if (name === "add_to_cart" && !output.error) pending = undefined;
      if (name === "preview_order" || name === "place_order") {
        pending = output.confirmation_id ?? undefined;
      }
    }
  }
  return pending;
}
