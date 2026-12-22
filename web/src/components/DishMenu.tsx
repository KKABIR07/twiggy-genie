"use client";

import { useState } from "react";
import type { Card } from "@/lib/cards";
import { aboutDish } from "@/lib/dishAbout";
import { DishPhoto } from "./DishPhoto";
import { tiltHandlers } from "./tilt";
import type { Genie } from "./useGenie";
import { VegMark } from "./VegMark";

const HEAT = ["Not spicy", "Very mild", "Mild", "Medium hot", "Hot", "Very hot"];

/** The picture menu: numbered, described in plain words, and orderable with a tap. */
export function DishMenu({ cards, genie, active }: { cards: Card[]; genie: Genie; active: boolean }) {
  const [adding, setAdding] = useState("");
  const [problem, setProblem] = useState<{ text: string; retry?: Card } | null>(null);
  const inCart = new Map(genie.cart?.items.map((i) => [i.dish_id, i.quantity]));
  const total = genie.cart?.total ?? 0;

  async function add(card: Card, replace = false) {
    setAdding(card.dish.id);
    setProblem(null);
    const error = await genie.addDish(card.dish.id, replace);
    if (error) setProblem({ text: error.message, retry: error.code === "DIFFERENT_RESTAURANT" ? card : undefined });
    setAdding("");
  }

  return (
    <section aria-label="Menu" data-testid="dish-menu" className="my-3">
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(11.5rem,1fr))]">
        {cards.map((card) => {
          const { dish, place } = card;
          const count = inCart.get(dish.id);
          return (
            <li key={dish.id} {...tiltHandlers} className="tilt flex flex-col overflow-hidden rounded-xl bg-surface">
              <div className="relative overflow-hidden">
                <DishPhoto name={dish.name} className="aspect-4/3 w-full" />
                <span className="absolute top-2 left-2 grid size-8 place-items-center rounded-full bg-field-deep/90 font-bold" aria-label={`Number ${dish.card}`}>{dish.card}</span>
              </div>
              <div className="flex flex-1 flex-col p-3">
                <p className="flex items-start gap-2 leading-tight font-semibold"><VegMark type={dish.veg_type} />{dish.name}</p>
                <p className="mt-1 text-sm">{aboutDish(dish.name)}</p>
                <p className="mt-1 text-sm text-ink-soft">{HEAT[dish.spice_level]}. {dish.allergens.length ? `Contains ${dish.allergens.join(", ").replaceAll("_", " ")}.` : "No listed allergens."}</p>
                <p className="mt-1 mb-3 text-sm text-ink-soft">{place}, {dish.eta_minutes} min, ★ {dish.rating}</p>
                <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
                  <b className="text-lg">₹{dish.price}</b>
                  {active && <button className={count ? "btn-quiet px-3" : "btn-main px-4"} disabled={!!adding} onClick={() => void add(card)} aria-label={`Add ${dish.name}, ₹${dish.price}`}>
                    {adding === dish.id ? "Adding…" : count ? `${count} in cart, add` : "Add"}
                  </button>}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {problem && (
        <div role="alert" className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-nonveg px-4 py-2">
          <span>{problem.retry ? "Your cart is from another restaurant. One order can only come from one kitchen." : problem.text}</span>
          {problem.retry && <button className="btn-quiet" onClick={() => void add(problem.retry!, true)}>Start a new cart</button>}
        </div>
      )}
      {active && total > 0 && <button className="btn-main mt-4 w-full sm:w-auto" onClick={() => genie.send("Show me my order preview")}>Review order, ₹{total.toLocaleString("en-IN")}</button>}
    </section>
  );
}
