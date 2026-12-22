"use client";

import type { DynamicToolUIPart } from "ai";
import type { Cart, Dish, Menu, Order, SearchResults, ToolError } from "@/lib/types";
import { DishPhoto } from "./DishPhoto";
import { tiltHandlers } from "./tilt";
import { VegMark } from "./VegMark";

const DOING: Record<string, string> = {
  search_restaurants: "Searching nearby kitchens", get_menu: "Reading the menu", add_to_cart: "Updating your cart",
  view_cart: "Checking your cart", preview_order: "Preparing your preview", place_order: "Placing the order",
  track_order: "Checking your order", cancel_order: "Cancelling the order",
};

function summary(name: string, output: unknown): string {
  const failed = (output as Partial<ToolError>).error;
  if (failed) return failed.message;
  switch (name) {
    case "search_restaurants": {
      const r = output as SearchResults;
      const hidden = r.hidden_for_safety ? `, ${r.hidden_for_safety} hidden for your diet or allergies` : "";
      return `Searched ${r.city}: ${r.total_matching_dishes} dishes fit${hidden}`;
    }
    case "get_menu": return `Read the menu at ${(output as Menu).restaurant.name}`;
    case "add_to_cart":
    case "view_cart": {
      const c = output as Cart;
      return c.items.length ? `Cart: ${c.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}` : "The cart is empty";
    }
    case "preview_order": return "Checked every rule and prepared a preview";
    case "place_order": return "Sent your yes to the kitchen";
    case "track_order": return `Order is ${(output as Order).status.toLowerCase().replaceAll("_", " ")}`;
    case "cancel_order": return "Cancelled the order";
    default: return name;
  }
}

function DishCard({ dish, place, onAsk }: { dish: Dish; place: string; onAsk?: (text: string) => void }) {
  return (
    <button disabled={!onAsk} onClick={() => onAsk?.(`I'd like the ${dish.name} from ${place} instead`)} {...tiltHandlers}
      className="tilt flex w-52 shrink-0 flex-col overflow-hidden rounded-xl bg-surface text-left">
      <span className="block overflow-hidden"><DishPhoto name={dish.name} className="aspect-3/2 w-full" /></span>
      <span className="flex flex-1 flex-col p-3">
        <span className="flex items-start gap-2 text-base leading-tight font-medium"><VegMark type={dish.veg_type} />{dish.name}</span>
        <span className="mt-1 block text-ink-soft">{place}</span>
        <span className="mt-auto flex justify-between pt-2"><b className="text-base">₹{dish.price}</b><span>{dish.eta_minutes} min</span><span>★ {dish.rating}</span></span>
      </span>
    </button>
  );
}

export function ToolStep({ part, onAsk }: { part: DynamicToolUIPart; onAsk?: (text: string) => void }) {
  const done = part.state === "output-available";
  const failed = part.state === "output-error" || (done && !!(part.output as Partial<ToolError>).error);
  const label = done ? summary(part.toolName, part.output) : failed ? "That step failed" : `${DOING[part.toolName] ?? part.toolName}…`;
  const found = done && !failed && part.toolName === "search_restaurants" ? (part.output as SearchResults) : null;
  const dishes = found?.results.flatMap((r) => r.dishes.slice(0, 2).map((dish) => ({ dish, place: r.restaurant.name }))).slice(0, 6) ?? [];
  return (
    <details className="group text-sm">
      <summary className="flex min-h-8 list-none items-center gap-2 text-ink-soft">
        <span aria-hidden className={`size-2 shrink-0 rounded-full ${failed ? "bg-nonveg" : done ? "bg-veg" : "animate-pulse bg-action"}`} />
        <span>{label}</span>
        <span aria-hidden className="transition-transform group-open:rotate-90">›</span>
      </summary>
      {dishes.length > 0 && (
        <div className="flex gap-4 overflow-x-auto px-1 pt-3 pb-5">{dishes.map(({ dish, place }) => <DishCard key={dish.id} dish={dish} place={place} onAsk={onAsk} />)}</div>
      )}
      <pre className="mt-1 mb-2 max-h-56 overflow-auto rounded-lg bg-field-deep p-3 text-xs whitespace-pre-wrap">{part.toolName} {JSON.stringify(part.input, null, 1)}</pre>
    </details>
  );
}
