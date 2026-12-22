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

export type Limits = { exclude_allergens: string[]; diet?: string };

/** Allergens and diet stated anywhere in the conversation. They stay in force. */
export function statedLimits(userTexts: string[]): Limits {
  const found = new Set<string>();
  let diet: string | undefined;
  for (const raw of userTexts) {
    const text = raw.replace(/[‘’]/g, "'");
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
export function statedMaxTotal(text: string): number | undefined {
  const match = text.match(
    /\b(?:under|below|within|less than|max(?:imum)?|up ?to|at most|not more than|budget(?: is| of)?)\s*(?:of\s+)?(?:₹|rs\.?|inr|rupees)?\s*(\d[\d,]*)(?![\d,]|\s*(?:-\s*)?(?:m\b|min|hour|hr|km|star|cal|%))/i,
  );
  const value = match ? Number(match[1].replaceAll(",", "")) : 0;
  return value > 0 ? value : undefined;
}

const YES =
  /\b(?:yes|yeah|yep|yup|sure|ok|okay|confirm|confirmed|place (?:it|the order|my order|order)|go ahead|do it|order it|proceed|perfect|(?:sounds|looks) good|ha+n+|haa+|ji|the+k hai|thik hai|kar ?do|chalega)\b|हाँ|हां|ठीक|👍/i;
const NOT_YES =
  /\b(?:no|not|don'?t|do not|nah|nahi|nahin|mat|wait|stop|cancel|instead|change|remove|swap|replace|but|later|hold|add|what|which|why|how)\b|नहीं|मत|\?/i;

/** True only for a plain yes. Anything mixed ("yes but make it two") gets a fresh preview. */
export function isClearYes(text: string): boolean {
  const t = text.replace(/[‘’]/g, "'");
  return YES.test(t) && !NOT_YES.test(t);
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
