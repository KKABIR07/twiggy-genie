import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { cardsIn, numberCards } from "./cards";
import { aboutDish } from "./dishAbout";

const dish = (id: string, name: string, allowed = true) => ({ id, name, allowed_for_you: allowed });
const place = (name: string, dishes: object[], is_open = true) => ({ restaurant: { name, is_open }, dishes });

it("numbers one card per kind of dish, taking turns between restaurants", () => {
  const output = { results: [
    place("A", [dish("1", "Masala Dosa"), dish("2", "Masala Dosa (Large)"), dish("3", "Medu Vada")]),
    place("B", [dish("4", "Pav Bhaji"), dish("5", "Bhel Puri", false)]),
    place("Closed", [dish("6", "Rasmalai")], false),
  ] };
  numberCards("search_restaurants", output);
  expect(cardsIn("search_restaurants", output).map((c) => [c.dish.card, c.dish.id, c.place])).toEqual([[1, "1", "A"], [2, "4", "B"], [3, "3", "A"]]);
});
it("shows at most twelve and copes with errors", () => {
  const output = { restaurant: { name: "A", is_open: true }, dishes: Array.from({ length: 20 }, (_, i) => dish(`${i}`, `Dish ${i}`)) };
  numberCards("get_menu", output);
  expect(cardsIn("get_menu", output)).toHaveLength(12);
  expect(() => numberCards("get_menu", { error: {} })).not.toThrow();
  expect(cardsIn("search_restaurants", { error: {} })).toEqual([]);
});
it("describes every dish on the menu", () => {
  const all = JSON.parse(readFileSync(new URL("../../../backend/data/dishes.json", import.meta.url), "utf8")) as { name: string }[];
  expect([...new Set(all.map((d) => d.name))].filter((n) => !aboutDish(n))).toEqual([]);
});
