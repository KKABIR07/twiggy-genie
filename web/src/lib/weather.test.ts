import { expect, it } from "vitest";
import { hourInIndia, ideasFor } from "./weather";

it("follows the weather, then the clock", () => {
  expect(ideasFor("Mumbai", 20, { celsius: 27, raining: true })).toMatchObject({
    reason: "Night in Mumbai, 27°C and raining",
    ideas: [{ ask: "Something hot and spicy for the rain" }, { ask: "Dinner for two under ₹800" }, { ask: "Kuch meetha khilao" }],
  });
  expect(ideasFor("Delhi", 8, { celsius: 9, raining: false }).ideas[0].ask).toBe("Something warm and rich");
  expect(ideasFor("Chennai", 13, { celsius: 36, raining: false }).ideas[0].ask).toBe("Something light for a hot day");
});
it("works without weather", () => {
  expect(ideasFor("Pune", 2, null).reason).toBe("Late night in Pune");
});
it("uses Indian time", () => {
  expect(hourInIndia(new Date("2026-12-22T18:45:00Z"))).toBe(0);
});
