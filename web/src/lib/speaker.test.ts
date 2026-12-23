import { expect, it } from "vitest";
import { fullWords } from "./speaker";

it("says every 'not' in full", () => {
  expect(fullWords("You can't eat this, and I won't add it.")).toBe("You cannot eat this, and I will not add it.");
  expect(fullWords("I couldn’t find one. It isn't safe; they don't list nuts.")).toBe("I could not find one. It is not safe; they do not list nuts.");
  expect(fullWords("Can't. CAN'T. Won't. Doesn't, hasn't, shouldn't, aren't, wasn't.")).toBe("Cannot. CANNOT. Will not. Does not, has not, should not, are not, was not.");
});
it("leaves other words alone", () => {
  for (const text of ["I'll add the chef's paneer.", "It's ready, that can wait.", "यह सुरक्षित नहीं है।", "Want the peanut one?"]) expect(fullWords(text)).toBe(text);
});
