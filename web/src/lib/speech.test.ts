import { expect, it } from "vitest";
import { speakable, takePhrases } from "./speech";

it("starts at the first comma, then waits for whole sentences", () => {
  const half = "I found a spicy Mysore Masala Dosa, rated 4.6, for ₹272. Shall I";
  const first = takePhrases(half, 0, false);
  expect(first.phrases).toEqual(["I found a spicy Mysore Masala Dosa,", "rated 4.6, for 272 rupees."]);
  const rest = takePhrases(half + " place it?", first.next, true);
  expect(rest.phrases).toEqual(["Shall I place it?"]);
  expect(rest.next).toBe(half.length + " place it?".length);
});
it("says nothing until a phrase is complete", () => {
  expect(takePhrases("Which dish", 0, false)).toEqual({ phrases: [], next: 0 });
  expect(takePhrases("", 0, true)).toEqual({ phrases: [], next: 0 });
});
it("never sends a piece that is too long", () => {
  const { phrases } = takePhrases("word ".repeat(200), 0, true);
  expect(Math.max(...phrases.map((p) => p.length))).toBeLessThanOrEqual(380);
  expect(phrases.join(" ").split(" ")).toHaveLength(200);
});
it("speaks prices and skips decoration", () => {
  expect(speakable("**Total** ₹2,310 🌶️")).toBe("Total 2310 rupees");
  expect(speakable("कुल ₹272")).toBe("कुल 272 रुपये");
  expect(speakable("দাম ₹২৮৬")).toBe("দাম ২৮৬ টাকা");
  expect(speakable("Order TG-100123 is placed.")).toBe("Order T G 1 0 0 1 2 3 is placed.");
  expect(speakable("🎉")).toBe("");
});
