import type { Order } from "./types";

/** What the visitor has been told about an order. "new": nothing yet. "done": nothing left to say. */
type Stage = "new" | "placed" | "done";
export type Seen = Record<string, Stage>;
export type Notice = { kind: "placed" | "delivered"; order: Order };

const ASK_WITHIN_MS = 24 * 60 * 60_000;
const KEEP = 50;
const isOver = (o: Order) => o.status === "DELIVERED" || o.status === "CANCELLED";
const deliveredAt = (o: Order) => Date.parse(o.history.find((h) => h.status === "DELIVERED")?.at ?? o.placed_at);

/** Decides what to show now, from the visitor's orders (newest first) and what they have already seen. */
export function nextNotice(open: Notice | null, before: Seen, orders: Order[], now: number): { open: Notice | null; seen: Seen } {
  const known = new Map(orders.map((o) => [o.order_id, o]));
  // Orders that are gone belong to someone who signed out. What was finished stays finished.
  const seen: Seen = Object.fromEntries(Object.entries(before).filter(([id, stage]) => stage === "done" || known.has(id)).slice(-KEEP));
  for (const o of orders) {
    if (o.status === "CANCELLED") {
      if (seen[o.order_id]) seen[o.order_id] = "done";
    } else if (!seen[o.order_id] && (o.status !== "DELIVERED" || now - deliveredAt(o) < ASK_WITHIN_MS)) seen[o.order_id] = "new";
  }
  const pending = (o: Order) => seen[o.order_id] === "new" || seen[o.order_id] === "placed";
  const arrived = orders.filter((o) => o.status === "DELIVERED" && pending(o));
  // Never swaps the order under someone who is writing about it.
  if (open?.kind === "delivered" && arrived.some((o) => o.order_id === open.order.order_id)) return { open, seen };
  if (arrived[0]) return { open: { kind: "delivered", order: arrived[0] }, seen };
  const placed = orders.find((o) => !isOver(o) && seen[o.order_id] === "new");
  if (placed) return { open: { kind: "placed", order: placed }, seen: { ...seen, [placed.order_id]: "placed" } };
  const current = open && known.get(open.order.order_id);
  return { open: open?.kind === "placed" && current && !isOver(current) ? open : null, seen };
}

/** True while an order still has something to tell. */
export const isWaiting = (seen: Seen) => Object.values(seen).some((stage) => stage !== "done");

const SEEN = "genie:notices";
let memory: Seen = {};
export function loadSeen(): Seen {
  try {
    const value = JSON.parse(localStorage.getItem(SEEN) ?? "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return memory; // Storage is blocked.
  }
}
export function saveSeen(seen: Seen) {
  memory = seen;
  try {
    localStorage.setItem(SEEN, JSON.stringify(seen));
  } catch {
    // Kept in memory until the page is closed.
  }
}

const ORDERS = "genie:orders";
/** Any part of the site that has just loaded the orders passes them on. "one" is a single update. */
export type OrdersNews = { orders: Order[]; one?: boolean };
export function announceOrders(news: OrdersNews) {
  window.dispatchEvent(new CustomEvent(ORDERS, { detail: news }));
}
export function onOrders(handler: (news: OrdersNews) => void) {
  const listener = (e: Event) => handler((e as CustomEvent<OrdersNews>).detail);
  window.addEventListener(ORDERS, listener);
  return () => window.removeEventListener(ORDERS, listener);
}
const DONE = "genie:notice-done";
/** The visitor rated or dismissed this order, here or elsewhere on the page. */
export function finishNotice(orderId: string) {
  saveSeen({ ...loadSeen(), [orderId]: "done" });
  window.dispatchEvent(new Event(DONE));
}
/** Also hears other tabs. */
export function onNoticeDone(handler: () => void) {
  const other = (e: StorageEvent) => { if (e.key === SEEN) handler(); };
  window.addEventListener(DONE, handler);
  window.addEventListener("storage", other);
  return () => {
    window.removeEventListener(DONE, handler);
    window.removeEventListener("storage", other);
  };
}
