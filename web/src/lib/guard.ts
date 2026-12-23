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
/** Foods people avoid by taste as often as by allergy, so they count only next to the word "allergy". */
const ONLY_IF_ALLERGIC = "(?:paneer|ghee|curd|yogh?urt|butter|maida)";
const AND = "(?:\\s*(?:,|/|&|\\b(?:and|or|nor|aur|ya|ar)\\b))+\\s*(?:any\\s+|no\\s+|all\\s+)?";
const listOf = (food: string) => `${food}(?:${AND}${food})*`;
const LIST = listOf(ALLERGEN);
const ALLERGY_LIST = listOf(`(?:${ALLERGEN}|${ONLY_IF_ALLERGIC})`);
const ALLERGY = "(?:allerg(?:y|ies|ic)|elarji|alerji)";
const SOME = "(?:(?:any|the|all|added|of)\\s+)*";
const NAHI = "(?:nahi|nahin|nai)";
/** "I'm not allergic to nuts". Removed before looking for allergies. */
const NOT_ALLERGIC = [
  new RegExp(`\\b(?:not|never|no longer|isn't|aren't|not actually)\\s+${ALLERGY}\\s+to\\s+${SOME}${ALLERGY_LIST}\\b`, "gi"),
  new RegExp(`\\b(?:don't|do not|doesn't|does not)\\s+have\\s+(?:an?\\s+|any\\s+)?(?:${ALLERGY_LIST}\\s+${ALLERGY}|${ALLERGY}\\s+to\\s+${SOME}${ALLERGY_LIST})\\b`, "gi"),
  // "no nut allergy", but not "no nuts allergy", which may be "no nuts, allergy" without its comma.
  new RegExp(`\\bno\\s+(?!\\w+s\\b)${ALLERGEN}\\s+allerg(?:y|ies)\\b`, "gi"),
  new RegExp(`\\b${ALLERGY_LIST}\\s+(?:se|ki)\\s+(?:koi\\s+)?${ALLERGY}\\s+${NAHI}\\b`, "gi"),
  new RegExp(`\\b\\w+\\s+(?:amar\\s+)?${ALLERGY}\\s+(?:nei|nai)\\b`, "gi"),
];
const AVOID = [
  new RegExp(`(?<!\\bnot\\s)\\b(?:no|without|avoid|skip|exclude|leave out|nothing with|free of|free from|(?:can't|cannot|can not|don't|do not|never) (?:eat|have|want)|bina)\\s+${SOME}(${LIST})\\b`, "gi"),
  // "no onion, garlic, or peanuts"
  new RegExp(`\\b(?:no|without|avoid)\\s+((?:[a-z]+\\s*,\\s*){0,6}[a-z]+\\s*,?\\s*(?:or|nor)\\s+${LIST})\\b`, "gi"),
  new RegExp(`\\b${ALLERGY}(?:\\s*(?::|-|=)\\s*|\\s+(?:to|are|is|hai)\\s+)${SOME}(${ALLERGY_LIST})\\b`, "gi"),
  new RegExp(`\\b(${LIST})[ -]?free\\b`, "gi"),
  new RegExp(`\\b(${ALLERGY_LIST})[ -]?(?:${ALLERGY}|intoleran(?:t|ce))\\b`, "gi"),
  new RegExp(`\\b(${LIST})\\s+(?:(?:wala|wali|bilkul)\\s+)*(?:${NAHI}|mat|na ho|na dalna|na daalna)\\b`, "gi"),
  new RegExp(`\\b(${ALLERGY_LIST})\\s+(?:se|ki)\\s+(?:mujhe\\s+)?${ALLERGY}\\b`, "gi"),
];
/** Bengali typed in Latin letters. */
const BANGLISH_FOODS: [string, string[]][] = [
  ["chin[ae] ?badam", ["peanut"]], ["badam", ["nuts"]], ["dim", ["egg"]], ["dudh|doodh|doi", ["dairy"]],
  ["chingri|kakra", ["shellfish"]], ["maa?ch", ["fish"]], ["moida|gom", ["gluten"]],
];
const BANGLISH_AVOID = BANGLISH_FOODS.map(([food, allergens]) => [
  new RegExp(`\\b(?:${food})(?:e|er|te)?\\s+(?:chh?ara|(?:khai|khabo|khete pari|cholbe|chai|dio|diben|deben) na|(?:amar\\s+)?${ALLERGY})\\b`, "gi"),
  allergens,
] as const);
const DIET =
  /\b(?:i am|i'm|im|we are|we're|main|mai|hum|ham)\s+(?:(?:a|an|pure|strictly|strict|only)\s+)*(vegetarian|vegan|veg|jain|eggetarian|shakahari)\b/gi;
const ONLY_VEG = /(?<!\bnon[- ]?)(?<!\bnot )\b(?:(?:only|pure|strictly) veg(?:etarian)?|veg(?:etarian)? only)\b|\b(?:ami|amra) niramish(?:ashi)?(?! khai na)\b/i;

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
const INDIC_FOOD = `(?:${INDIC_FOODS.map(([food]) => food).join("|")})(?:েতে|ের|তে|ে|য়|র)?`;
const INDIC_LIST = `${INDIC_FOOD}(?:(?: ?, ?| (?:और|या|व|एवं|আর|ও|এবং|বা) )${INDIC_FOOD})*`;
const INDIC_ALLERGY = "(?:ए?एलर्जी|एलर्जिक|এলার্জি|অ্যালার্জি|এলার্জী)";
const INDIC_NOT_ALLERGIC = word(`${INDIC_LIST}(?: (?:से|की|का|में|मुझे|আমার|আমাদের))* (?:कोई |কোনো |কোন )?${INDIC_ALLERGY} (?:नहीं|नही|নেই|নাই)`, "giu");
const INDIC_AVOID = word(
  `(?:बिना|বিনা) ${INDIC_LIST}|${INDIC_ALLERGY}(?: है| हैं| আছে)?,? ${INDIC_LIST}(?= से| में|$)|` +
  `${INDIC_LIST}(?: (?:से|में|की|का|को|भी|वाला|वाली|मुझे|आप|बिल्कुल|बिलकुल|আমার|আমি|একদম|তে))*` +
  ` (?:${INDIC_ALLERGY}|नहीं|नही|मत|ना|के बिना|न हो|ছাড়া|না|নয়|বাদ|খাই না|খাব না|চলবে না|দেবেন না|দিও না|দিবেন না|চাই না)`,
  "giu",
);
const INDIC_DIET: [RegExp, string][] = [
  [word("(?:मैं|हम) (?:.{0,12} )?(?:जैन)(?: (?:हूँ|हूं|हू|हैं))|(?:আমি|আমরা) (?:.{0,12} )?জৈন(?! (?:না|নই|নয়))"), "jain"],
  [word("(?:मैं|हम) (?:.{0,12} )?(?:शाकाहारी|वेजिटेरियन|वेज)(?: (?:हूँ|हूं|हू|हैं))|(?:আমি|আমরা) (?:.{0,12} )?(?:নিরামিষ|নিরামিষাশী|ভেজিটেরিয়ান|ভেজ)(?! (?:খাই না|না|নই))"), "veg"],
];

export type Limits = { exclude_allergens: string[]; diet?: string };

/** Allergens and diet stated anywhere in the conversation. They stay in force. */
export function statedLimits(userTexts: string[]): Limits {
  const found = new Set<string>();
  let diet: string | undefined;
  for (const raw of userTexts) {
    let text = plain(raw).replace(INDIC_NOT_ALLERGIC, " ");
    for (const pattern of NOT_ALLERGIC) text = text.replace(pattern, " ");
    for (const [avoided] of text.matchAll(INDIC_AVOID)) {
      // "peanut" inside "चिना बादाम" must not also count as tree nuts, so each food is used up once found.
      let rest = avoided;
      for (const [food, allergens] of INDIC_FOODS) {
        const used = rest.replace(new RegExp(food.normalize("NFC"), "gu"), " ");
        if (used !== rest) allergens.forEach((a) => found.add(a));
        rest = used;
      }
    }
    let latin = text;
    for (const [pattern, allergens] of BANGLISH_AVOID) {
      const used = latin.replace(pattern, " ");
      if (used !== latin) allergens.forEach((a) => found.add(a));
      latin = used;
    }
    if (ONLY_VEG.test(text)) diet ??= "veg";
    for (const [pattern, stated] of INDIC_DIET) {
      if (pattern.test(text) && diet !== "jain") diet = stated;
    }
    for (const pattern of AVOID) {
      for (const match of latin.matchAll(pattern)) {
        for (const word of match[1].match(new RegExp(`\\b(?:${ALLERGEN}|${ONLY_IF_ALLERGIC})\\b`, "gi")) ?? []) {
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
        diet = word === "vegetarian" || word === "shakahari" ? "veg" : word;
      }
    }
  }
  return { exclude_allergens: [...found].sort(), diet };
}

const STRICTNESS = ["eggetarian", "veg", "jain"];
/** Both sets of limits together. The stricter diet wins. */
export function joinLimits(a: Limits, b: Limits): Limits {
  const diet = [a.diet, b.diet].filter((d) => d !== undefined).sort((x, y) => STRICTNESS.indexOf(y) - STRICTNESS.indexOf(x))[0];
  return { exclude_allergens: [...new Set([...a.exclude_allergens, ...b.exclude_allergens])].sort(), diet };
}

/** A rupee limit in this message, such as "under ₹300". Times like "under 30 minutes" are ignored. */
export function statedMaxTotal(raw: string): number | undefined {
  const text = numbersInWords(plain(raw)).replace(/(\d+(?:\.\d+)?)\s*k\b/gi, (_, n) => String(Math.round(Number(n) * 1000)));
  const found = AMOUNT_FIRST.exec(text) ?? BUDGET_FIRST.exec(text) ?? LIMIT_FIRST.exec(text);
  const value = found ? Number(found[1].replaceAll(",", "")) : 0;
  // Nothing on any menu costs so little, so a tiny number is a count of something else.
  return value >= 20 ? value : undefined;
}
const AMOUNT_FIRST =
  /(\d[\d,]*)\s*(?:₹|रुपय[ेा]|रूपय[ेा]|रुपए|টাকার|টাকা|রুপি|rupees?|rupa?ye|rupiye|taka|takar|rs\.?)?\s*(?:र|র)?\s*(?:के अंदर|के अन्दर|के अदर|के नीचे|के भीतर|से कम|से नीचे|तक|এর মধ্যে|মধ্যে|এর নিচে|নিচে|এর কম|কম|পর্যন্ত|ke andar|ke under|ke neeche|se kam|tak|er moddhe|moddhe|max(?:imum)?|or less|or under|tops)(?![\p{L}\p{M}])/iu;
const BUDGET_FIRST = /(?:बजट|বাজেট|budget)\s*(?::|=|है|hai|is|of)?\s*(?:₹|rs\.?)?\s*(\d[\d,]*)/iu;
const LIMIT_FIRST =
  /(?<!\bnot\s)\b(?:under|below|within|less than|max(?:imum)?|up ?to|at most|(?:not|no) more than|not (?:over|above))\s*(?:of\s+)?(?:₹|rs\.?|inr|rupees)?\s*(\d[\d,]*)(?![\d,]|\s*(?:-\s*)?(?:m\b|min|hour|hr|km|star|cal|%|people|person|guest|friend|dish|item|plate|piece|serving|order))/i;

const UNITS: Record<string, number> = Object.fromEntries(
  ("एक:1 दो:2 तीन:3 चार:4 पाँच:5 पांच:5 छह:6 छः:6 छे:6 सात:7 आठ:8 नौ:9 ग्यारह:11 बारह:12 तेरह:13 चौदह:14 पंद्रह:15 पन्द्रह:15 सोलह:16 सत्रह:17 अठारह:18 उन्नीस:19 " +
  "ek:1 do:2 teen:3 tin:3 char:4 chaar:4 paanch:5 panch:5 chhe:6 saat:7 aath:8 nau:9 barah:12 pandrah:15 " +
  "এগারো:11 বারো:12 তেরো:13 চোদ্দো:14 পনেরো:15 ষোলো:16 সতেরো:17 আঠারো:18 উনিশ:19 দুই:2 তিন:3 চার:4 পাঁচ:5 ছয়:6 সাত:7 আট:8 নয়:9 এক:1")
    .normalize("NFC").split(" ").map((pair) => [pair.split(":")[0], Number(pair.split(":")[1])]),
);
const ENGLISH: Record<string, number> = Object.fromEntries([
  ..."one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ").map((w, i) => [w, i + 1]),
  ..."twenty thirty forty fifty sixty seventy eighty ninety".split(" ").map((w, i) => [w, (i + 2) * 10]),
]);
const ENGLISH_AMOUNT = new RegExp(`\\b(?:a|${Object.keys(ENGLISH).join("|")})(?:[ -](?:and |a )?(?:${Object.keys(ENGLISH).join("|")}|hundred|thousand))*\\b`, "gi");
function englishAmount(words: string): string {
  if (!/hundred|thousand/i.test(words)) return words;
  let total = 0;
  let part = 0;
  for (const w of words.toLowerCase().split(/[ -]/)) {
    if (w === "hundred") part = (part || 1) * 100;
    else if (w === "thousand") { total += (part || 1) * 1000; part = 0; }
    else part += ENGLISH[w] ?? 0;
  }
  return String(total + part);
}
const amountPatterns = new Map<string, RegExp>();
/** Built once each, because building them takes far longer than using them. */
function amountPattern(words: string): RegExp {
  const pattern = amountPatterns.get(words) ?? word(words, "giu");
  amountPatterns.set(words, pattern);
  return pattern;
}
const HAS_AMOUNT = new RegExp("सौ|हज़ार|हजार|पचास|শ|হাজার|পঞ্চাশ|sau|haza|haja".normalize("NFC"), "iu");
/** Spoken amounts, as the voice engine writes them: "तीन सौ", "डेढ़ सौ", "দুশো", "আড়াইশো". */
export function numbersInWords(raw: string): string {
  let text = raw.normalize("NFC");
  const put = (words: string, value: number) => { text = text.replace(amountPattern(words), String(value)); };
  text = text.replace(ENGLISH_AMOUNT, englishAmount);
  if (!HAS_AMOUNT.test(text)) return text;
  put("डेढ़ सौ|डेढ सौ|dedh sau|দেড়শো|দেড় শো|দেড়শ", 150);
  put("ढाई सौ|dhai sau|আড়াইশো|আড়াই শো|আড়াইশ", 250);
  for (const [name, n] of Object.entries(UNITS)) {
    put(`साढ़े ${name} सौ|sa+dhe ${name} sau|সাড়ে ${name} ?শো?`, n * 100 + 50);
    put(`${name} सौ पचास|${name} sau pachaa?s|${name} ?শো? পঞ্চাশ`, n * 100 + 50);
    put(`${name} सौ|${name} sau|${name} ?শো?`, n * 100);
    put(`${name} (?:हज़ार|हजार|হাজার|haza+r|haja+r)`, n * 1000);
  }
  put("দুশো|দুশ", 200);
  put("ছশো|ছশ", 600);
  put("নশো|নশ", 900);
  put("सौ|একশো|একশ", 100);
  put("हज़ार|हजार|হাজার", 1000);
  put("पचास|পঞ্চাশ", 50);
  // "एक हज़ार दो सौ" is one amount, 1200.
  text = text.replace(/\b(\d+000) (\d00)\b/g, (_, a, b) => String(Number(a) + Number(b)));
  return text;
}

/** Longest first, so "theek hai" is taken whole and leaves no "hai" behind. */
const phrases = (...lists: string[]) =>
  word(lists.join("|").split("|").sort((a, b) => b.length - a.length).join("|"), "giu");
const YES = phrases(
  "yes|yess|yesss|yeah|yep|yup|y|sure|ok|okay|okey|alright|all right|done|confirm|confirmed|place it|place the order|place my order|place order|go ahead|go for it|do it|order it|proceed|perfect|sounds good|looks good|of course|definitely|absolutely|that's fine|it's fine",
  "ha|haa|haaa|haan|haanji|han|hya|hyaa|hyan|hyaan|ji|ji haan|theek hai|thik hai|theek|thik|kar do|kardo|kar doi|kar dijiye|kar de|chalega|bhej do|mangwa do|manga do",
  "thik ache|thik achhe|thiik ache|kore dao|kore din|kore de|diye dao",
  "हाँ|हां|हा|जी|येस|यस|ओके|ठीक है|ठीक|बिल्कुल|कर दो|कर दीजिए|कर दीजिये|कर दे|मंगा दो|मँगा दो|मंगवा दो|भेज दो|चलेगा|सही है|कन्फर्म",
  "হ্যাঁ|হ্যা|হাঁ|হা|জি|ইয়েস|ওকে|ঠিক আছে|আচ্ছা|করে দাও|করে দিন|করে দে|করে ফেলো|অর্ডার করো|অর্ডার করুন|অর্ডার কর|অর্ডার দাও|অর্ডার দিন|দিয়ে দাও|কনফার্ম",
);
/** Words that change nothing about a yes. */
const FILLER = phrases(
  "please|pls|plz|genie|bhai|bhaiya|yaar|dada|didi|thanks|thank you|the|my|this|that|it|order|now|right now|and|just|i|want|so|then|amount|total|no changes|no change|nothing else|that's all|that is all",
  "aur kuch nahi|aur kuch nahin|bas|abhi|isko|ise|mera|ar kichu na|ekhoni",
  "ऑर्डर|आर्डर|ऑडर|प्लीज|प्लीज़|भाई|अभी|इसे|इसको|यह|ये|मेरा|को|बस|धन्यवाद|शुक्रिया|और कुछ नहीं|और कुछ नही",
  "অর্ডার|অর্ডারটা|এটা|এটাই|প্লিজ|দয়া করে|ভাই|এখন|এখনই|ধন্যবাদ|আর কিছু না|আর কিছু লাগবে না",
);

/**
 * True only for a plain yes. Whatever is left after the known words are taken away ("make it two",
 * "if it is cheap", "wait") means the message says more than yes, so it gets a fresh preview.
 */
export function isClearYes(text: string): boolean {
  const t = plain(text).replaceAll("👍", " yes ").replace(/[\u{1F3FB}-\u{1F3FF}]|\u{1F64F}/gu, " ");
  const rest = t.replace(YES, " ");
  return rest !== t && !/[?？]/.test(t) && !/[\p{L}\p{N}]/u.test(rest.replace(FILLER, " "));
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
