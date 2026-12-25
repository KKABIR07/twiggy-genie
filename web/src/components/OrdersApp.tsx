"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { announceOrders } from "@/lib/notices";
import type { Feedback, Order, Profile } from "@/lib/types";
import { DishPhoto } from "./DishPhoto";
import { FeedbackForm } from "./FeedbackForm";
import { KeepOrders } from "./KeepOrders";
import { LampArt } from "./LampArt";
import { stageLabel } from "./OrderCards";

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

/** Every order of this visitor, guest or not, with its number and receipt. */
export default function OrdersApp() {
  const router = useRouter();
  const [data, setData] = useState<{ profile: Profile; orders: Order[]; feedback: Feedback[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [rating, setRating] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const [profile, orders, feedback] = await Promise.all([fetch("/api/twiggy/profile"), fetch("/api/twiggy/orders"), fetch("/api/twiggy/feedback")]);
      if (profile.status === 401) return router.replace("/start?next=/orders");
      if (!profile.ok || !orders.ok || !feedback.ok) return setFailed(true);
      const all: Order[] = await orders.json();
      setData({ profile: await profile.json(), orders: all, feedback: await feedback.json() });
      announceOrders({ orders: all });
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [router]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state arrives after the fetch
    void load();
    const timer = setInterval(() => { if (!document.hidden) void load(); }, 10_000);
    return () => clearInterval(timer);
  }, [load]);

  return (
    <div className="mx-auto max-w-4xl px-4 pb-16">
      <header className="flex items-center justify-between py-4">
        <Link href="/" className="flex items-center gap-3 font-display text-xl"><LampArt className="w-10 text-action" /> <span className="max-sm:sr-only">Twiggy Genie</span></Link>
        <nav aria-label="Site" className="flex gap-1"><Link href="/connect" className="btn max-sm:px-3">MCP</Link><Link href="/chat" className="btn-quiet max-sm:px-3">Order something</Link></nav>
      </header>
      <main className="grid gap-6">
        <h1 className="mt-6 font-display text-4xl sm:text-5xl">Your orders</h1>
        {failed && <p role="alert">Can&apos;t load your orders right now. Trying again.</p>}
        {data?.profile.guest && data.orders.length > 0 && <KeepOrders onKept={() => void load()} />}
        {data?.orders.length === 0 && <p className="text-lg text-ink-soft">No orders yet. Ask Genie for something and it will show up here.</p>}
        <ul className="grid gap-4">
          {data?.orders.map((o) => {
            const given = data.feedback.find((f) => f.order_id === o.order_id);
            return (
            <li key={o.order_id} className="flex flex-wrap items-center gap-4 rounded-2xl bg-surface p-4">
              <DishPhoto name={o.items[0]?.name ?? ""} className="size-20 rounded-xl" />
              <div className="min-w-48 flex-1">
                <p className="font-display text-xl">{o.restaurant_name}</p>
                <p>{o.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}</p>
                <p className="mt-1 text-sm text-ink-soft">{o.order_number}, {when(o.placed_at)}</p>
              </div>
              <div className="text-right">
                <p className="text-lg font-bold">₹{o.total.toLocaleString("en-IN")}</p>
                <p className={`text-sm ${o.status === "CANCELLED" ? "text-nonveg" : "text-veg"}`}>{stageLabel(o.status)}</p>
              </div>
              <Link href={`/order/${o.order_id}`} className="btn-quiet">{o.status === "DELIVERED" || o.status === "CANCELLED" ? "Receipt" : "Track"}</Link>
              {o.status === "DELIVERED" && (
                <div className="w-full border-t border-line pt-3">
                  {rating === o.order_id
                    ? <FeedbackForm orderId={o.order_id} given={given} onSaved={() => { setRating(null); void load(); }} />
                    : <button className="min-h-11 underline underline-offset-4" onClick={() => setRating(o.order_id)}>{given ? `You gave ${given.stars} of 5 stars. Change` : "Rate this order"}</button>}
                </div>
              )}
            </li>
            );
          })}
        </ul>
      </main>
    </div>
  );
}
