import { expect, it } from "vitest";
import { isGoodbye, languageOf } from "./language";

it.each([
  ["Ami biryani khete chai", "bn"], ["আমি বিরিয়ানি খেতে চাই", "bn"], ["mujhe kuch teekha chahiye", "hi"], ["मेरा ऑर्डर कहाँ है", "hi"],
  ["Show me spicy food", "en"], ["masala dosa", "en"],
])("%s", (text, language) => {
  expect(languageOf(text)).toBe(language);
});
it.each(["Good night.", "ok bye", "बातचीत बंद करो", "शुभ रात्रि", "শুভ রাত্রি", "আর কিছু না"])("ends on %s", (t) => expect(isGoodbye(t)).toBe(true));
it.each(["dal makhani", "buy one get one", "एक और डोसा", "আর একটা দাও", "bas ek dosa"])("goes on after %s", (t) => expect(isGoodbye(t)).toBe(false));
