import type { Dish, Menu, SearchResults } from "./types";

/** "Masala Dosa (Large)" and "Masala Dosa" are the same kind of dish. */
export const baseName = (name: string) => name.replace(/ \((?:Combo|Large|Regular|Special)\)$/, "");

export type Card = { dish: Dish; place: string };
const MOST = 12;

/**
 * Numbers the dishes that are shown as picture cards, inside the tool result itself. The model and
 * the screen then agree on what "number two" is. One card per kind of dish, best result first.
 */
export function numberCards(name: string, output: unknown): void {
  const lists: Dish[][] =
    name === "search_restaurants" ? ((output as SearchResults).results ?? []).filter((r) => r.restaurant.is_open).map((r) => r.dishes)
    : name === "get_menu" && (output as Menu).restaurant?.is_open ? [(output as Menu).dishes] : [];
  const seen = new Set<string>();
  let card = 0;
  // Takes turns between restaurants, so one kitchen does not fill the page.
  for (let row = 0; lists.some((l) => l.length > row); row++) {
    for (const list of lists) {
      const dish = list[row];
      if (!dish?.allowed_for_you || seen.has(baseName(dish.name)) || card >= MOST) continue;
      seen.add(baseName(dish.name));
      dish.card = ++card;
    }
  }
}

/** The numbered cards of one tool result, in order. */
export function cardsIn(name: string, output: unknown): Card[] {
  const found: Card[] =
    name === "search_restaurants" ? ((output as SearchResults).results ?? []).flatMap((r) => r.dishes.map((dish) => ({ dish, place: r.restaurant.name })))
    : name === "get_menu" ? ((output as Menu).dishes ?? []).map((dish) => ({ dish, place: (output as Menu).restaurant.name })) : [];
  return found.filter((c) => c.dish.card).sort((a, b) => a.dish.card! - b.dish.card!);
}
