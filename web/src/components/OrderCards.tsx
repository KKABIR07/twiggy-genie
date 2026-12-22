"use client";

import Link from "next/link";
import { DishPhoto } from "./DishPhoto";
import type { Cart, Order, OrderStatus, Preview } from "@/lib/types";

const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const STAGES: [OrderStatus, string][] = [
  ["PLACED", "Order placed"], ["ACCEPTED", "Restaurant accepted"], ["PREPARING", "Being cooked"],
  ["OUT_FOR_DELIVERY", "On its way"], ["DELIVERED", "Delivered"],
];

export function PreviewCard({ preview, active, second, onYes, onChange }: {
  preview: Preview; active: boolean; second?: boolean; onYes: () => void; onChange: () => void;
}) {
  const { cart } = preview;
  return (
    <section aria-label="Order preview" className="my-3 max-w-md overflow-hidden rounded-2xl bg-surface shadow-xl">
      {!second && <div className="flex">{cart.items.slice(0, 3).map((i) => <DishPhoto key={i.dish_id} name={i.name} className="h-44 min-w-0 flex-1" />)}</div>}
      <div className="p-5">
      <h3 className="font-display text-2xl">{second ? "One more yes, please" : cart.restaurant?.name}</h3>
      <ul className="mt-2 divide-y divide-line">
        {cart.items.map((i) => <li key={i.dish_id} className="flex justify-between gap-4 py-1.5"><span>{i.quantity} × {i.name}</span><span>{rupees(i.line_total)}</span></li>)}
      </ul>
      <p className="mt-2 flex justify-between border-t border-line pt-3 text-lg font-bold"><span>Total</span><span>{rupees(cart.total)}</span></p>
      <p className="text-ink-soft">About {cart.eta_minutes} minutes to {preview.deliver_to}</p>
      {cart.warnings.map((w) => <p key={w} className="mt-1 font-semibold text-nonveg">{w.replaceAll("Rs ", "₹")}</p>)}
      {active && (
        <div className="mt-4 flex flex-wrap gap-2">
          <button onClick={onYes} className="btn-main">{second ? `Yes, order for ${rupees(cart.total)}` : "Yes, place the order"}</button>
          <button onClick={onChange} className="btn-quiet">Change something</button>
        </div>
      )}
      </div>
    </section>
  );
}

export function CartPanel({ cart, busy, setQuantity }: { cart: Cart | null; busy: boolean; setQuantity: (dishId: string, quantity: number) => void }) {
  if (!cart?.items.length) return <p className="text-ink-soft">Nothing here yet. Ask Genie for a dish and it will appear.</p>;
  const step = "grid size-11 place-items-center rounded-lg border border-line text-xl hover:border-action disabled:opacity-50";
  return (
    <div data-testid="cart">
      <p className="font-semibold">{cart.restaurant?.name}</p>
      <ul className="mt-2 divide-y divide-line">
        {cart.items.map((i) => (
          <li key={i.dish_id} className="py-3">
            <div className="flex items-start gap-3"><DishPhoto name={i.name} className="size-14 shrink-0 rounded-lg" /><span className="flex-1 leading-snug">{i.name}</span><b>{rupees(i.line_total)}</b></div>
            <div className="mt-2 flex items-center gap-3">
              <button disabled={busy} className={step} aria-label={i.quantity === 1 ? `Remove ${i.name}` : `One less ${i.name}`} onClick={() => setQuantity(i.dish_id, i.quantity - 1)}>−</button>
              <span aria-label="Quantity" className="w-6 text-center">{i.quantity}</span>
              <button disabled={busy || i.quantity >= 50} className={step} aria-label={`One more ${i.name}`} onClick={() => setQuantity(i.dish_id, i.quantity + 1)}>+</button>
            </div>
          </li>
        ))}
      </ul>
      <p className="flex justify-between border-t border-line pt-3 text-xl font-bold"><span>Total</span><span>{rupees(cart.total)}</span></p>
      <p className="text-ink-soft">About {cart.eta_minutes} minutes</p>
      {cart.warnings.map((w) => <p key={w} className="mt-1 text-sm font-semibold text-nonveg">{w.replaceAll("Rs ", "₹")}</p>)}
    </div>
  );
}

export const stageLabel = (status: OrderStatus) => STAGES.find(([s]) => s === status)?.[1] ?? "Cancelled";
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });

/** Short status for the chat. It updates by itself as the server pushes changes. */
export function LiveStatus({ order }: { order: Order }) {
  const at = order.history.at(-1)?.at;
  const over = order.status === "DELIVERED" || order.status === "CANCELLED";
  return (
    <div role="status" data-testid="live-status" className="my-2 max-w-md rounded-xl border border-veg/60 bg-surface p-4">
      <div className="flex items-center gap-3">
        <span aria-hidden className="size-4 shrink-0 rounded-full bg-veg ring-4 ring-veg/25" />
        <span className="flex-1"><b className="block text-lg">{stageLabel(order.status)}</b>{order.restaurant_name}, {rupees(order.total)}</span>
        {at && <span className="text-sm">{clock(at)}</span>}
      </div>
      <div className="mt-3 flex items-center justify-between gap-3 border-t border-line pt-3">
        <span>Order <b className="tracking-wide">{order.order_number}</b></span>
        <Link href={`/order/${order.order_id}`} className="text-action underline underline-offset-4">{over ? "View receipt" : "Track and receipt"}</Link>
      </div>
    </div>
  );
}

export function Timeline({ status, history }: Pick<Order, "status" | "history">) {
  const at = new Map(history.map((h) => [h.status, h.at]));
  if (status === "CANCELLED") return <p className="text-lg font-bold">Cancelled at {clock(at.get("CANCELLED") ?? history[0].at)}</p>;
  return (
    <ol>
      {STAGES.map(([stage, label], i) => {
        const done = at.get(stage);
        return (
          <li key={stage} className={`relative flex gap-3 pb-4 last:pb-0 ${done ? "" : "text-ink-soft"}`}>
            {i < STAGES.length - 1 && <span aria-hidden className={`absolute top-4 left-[7px] h-full w-0.5 ${at.has(STAGES[i + 1][0]) ? "bg-veg" : "bg-line"}`} />}
            <span aria-hidden className={`relative mt-1 size-4 shrink-0 rounded-full border-2 ${done ? "border-veg bg-veg" : "border-line bg-surface"} ${status === stage && stage !== "DELIVERED" ? "ring-4 ring-veg/25" : ""}`} />
            <span className={`flex-1 ${status === stage ? "font-bold" : ""}`}>{label}</span>
            {done && <span className="text-sm">{clock(done)}</span>}
          </li>
        );
      })}
    </ol>
  );
}

export function Tracker({ order, onCancel }: { order: Order; onCancel?: () => void }) {
  return (
    <section aria-label="Order tracking" aria-live="polite" data-testid="tracker">
      <p className="flex justify-between gap-3"><span className="font-semibold">{order.restaurant_name}</span><b className="tracking-wide">{order.order_number}</b></p>
      <p className="mb-3 text-ink-soft">{order.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")} for {rupees(order.total)}</p>
      <Timeline status={order.status} history={order.history} />
      <div className="mt-4 flex flex-wrap gap-2">
        <Link href={`/order/${order.order_id}`} className="btn-quiet">Receipt</Link>
        {order.can_cancel && onCancel && <button onClick={onCancel} className="btn-quiet">Cancel order</button>}
      </div>
    </section>
  );
}
