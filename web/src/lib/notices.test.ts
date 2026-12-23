import { describe, expect, it } from "vitest";
import { isWaiting, nextNotice, type Notice, type Seen } from "./notices";
import type { Order, OrderStatus } from "./types";

const NOW = Date.parse("2026-01-02T12:00:00Z");
const order = (id: string, status: OrderStatus, hoursAgo = 0) => {
  const at = new Date(NOW - hoursAgo * 3_600_000).toISOString();
  return { order_id: id, status, placed_at: at, history: [{ status, at }] } as unknown as Order;
};
const next = (orders: Order[], seen: Seen = {}, open: Notice | null = null) => nextNotice(open, seen, orders, NOW);
const shown = (r: { open: Notice | null }) => r.open && `${r.open.kind} ${r.open.order.order_id}`;

describe("nextNotice", () => {
  it("tells of a placed order once, then of its delivery", () => {
    const first = next([order("a", "PLACED")]);
    expect(shown(first)).toBe("placed a");
    expect(shown(next([order("a", "PREPARING")], first.seen))).toBeNull();
    expect(shown(next([order("a", "PREPARING")], first.seen, first.open))).toBe("placed a");
    const later = next([order("a", "DELIVERED")], first.seen, first.open);
    expect(shown(later)).toBe("delivered a");
    expect(isWaiting(later.seen)).toBe(true);
    const done = next([order("a", "DELIVERED")], { a: "done" }, later.open);
    expect(shown(done)).toBeNull();
    expect(isWaiting(done.seen)).toBe(false);
  });
  it("asks again after a reload until it is answered", () => {
    expect(shown(next([order("a", "DELIVERED")], { a: "placed" }))).toBe("delivered a");
  });
  it("does not ask about old orders", () => {
    const r = next([order("a", "DELIVERED", 25)]);
    expect(shown(r)).toBeNull();
    expect(isWaiting(r.seen)).toBe(false);
  });
  it("says nothing about a cancelled order and closes its notice", () => {
    const placed = next([order("a", "PLACED")]);
    const r = next([order("a", "CANCELLED")], placed.seen, placed.open);
    expect(shown(r)).toBeNull();
    expect(isWaiting(r.seen)).toBe(false);
    expect(shown(next([order("b", "CANCELLED")]))).toBeNull();
  });
  it("does not replace a delivery that is being rated", () => {
    const open: Notice = { kind: "delivered", order: order("a", "DELIVERED") };
    const orders = [order("b", "DELIVERED"), order("a", "DELIVERED")];
    expect(shown(next(orders, { a: "placed", b: "placed" }, open))).toBe("delivered a");
    expect(shown(next(orders, { a: "done", b: "placed" }, open))).toBe("delivered b");
  });
  it("forgets another person's orders but not what was finished", () => {
    const r = next([], { a: "placed", b: "done" }, { kind: "placed", order: order("a", "PLACED") });
    expect(r).toEqual({ open: null, seen: { b: "done" } });
  });
});
