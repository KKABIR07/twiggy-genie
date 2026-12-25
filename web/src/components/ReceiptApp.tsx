"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { Feedback, Order } from "@/lib/types";
import { FeedbackForm } from "./FeedbackForm";
import { LampArt } from "./LampArt";
import { stageLabel, Timeline } from "./OrderCards";

type Receipt = Pick<Order, "order_number" | "status" | "restaurant_name" | "items" | "total" | "eta_minutes" | "placed_at" | "history"> & { city: string };
const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const full = (iso: string) => new Date(iso).toLocaleString("en-IN", { dateStyle: "long", timeStyle: "short" });

/** Live tracking until the food arrives, then a receipt to print or save. Opens without signing in. */
export default function ReceiptApp() {
  const { id } = useParams<{ id: string }>();
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [problem, setProblem] = useState("");
  const [note, setNote] = useState("");
  const over = receipt?.status === "DELIVERED" || receipt?.status === "CANCELLED";
  useEffect(() => {
    if (over) return;
    const load = async () => {
      try {
        const res = await fetch(`/api/receipt/${id}`);
        const body = await res.json();
        if (res.ok) {
          setReceipt(body);
          setProblem("");
        } else setProblem(body.error?.message ?? "Can't load this receipt right now.");
      } catch {
        setProblem("Can't reach Twiggy. Trying again.");
      }
    };
    void load();
    const timer = setInterval(() => { if (!document.hidden) void load(); }, 4000);
    return () => clearInterval(timer);
  }, [id, over]);

  // Only the person who ordered may rate it, and this page also opens for people with the link.
  // The delivered email carries a secret after the #, which works on any device.
  const delivered = receipt?.status === "DELIVERED";
  const [rate, setRate] = useState<{ given?: Feedback; sent?: boolean; link?: string } | null>(null);
  useEffect(() => {
    if (!delivered) return;
    const load = async () => {
      const link = new URLSearchParams(location.hash.slice(1)).get("rate");
      const known = link ? await fetch(`/api/rate/${encodeURIComponent(link)}`) : null;
      if (link && known?.ok) {
        const { order_id, given }: { order_id: string; given: Feedback | null } = await known.json();
        if (order_id === id) return setRate({ given: given ?? undefined, link });
      }
      const orders = await fetch("/api/twiggy/orders");
      if (!orders.ok || !((await orders.json()) as Order[]).some((o) => o.order_id === id)) return;
      const feedback = await fetch("/api/twiggy/feedback");
      if (feedback.ok) setRate({ given: ((await feedback.json()) as Feedback[]).find((f) => f.order_id === id) });
    };
    void load().catch(() => {});
  }, [id, delivered]);

  const feedback = rate && (
    <section aria-label="Your feedback" className="no-print mt-6 rounded-2xl bg-surface p-6">
      {rate.sent ? <p role="status" className="text-lg">Thank you for your feedback.</p> : <FeedbackForm orderId={id} link={rate.link} given={rate.given} onSaved={(given) => setRate({ ...rate, given, sent: true })} />}
    </section>
  );

  return (
    <div className="mx-auto max-w-2xl px-4 pb-16">
      <header className="no-print flex items-center justify-between py-4">
        <Link href="/" className="flex items-center gap-3 font-display text-xl"><LampArt className="w-10 text-action" /> Twiggy Genie</Link>
        <Link href="/orders" className="btn-quiet">Your orders</Link>
      </header>
      <main>
        {problem && !receipt && <p role="alert" className="mt-10 text-lg">{problem}</p>}
        {receipt && (
          <>
            {/* Someone who came to rate should not have to look for it below the receipt. */}
            {rate?.link && feedback}
            <h1 className="mt-6 font-display text-4xl sm:text-5xl print:hidden">{receipt.status === "DELIVERED" ? "Delivered. Enjoy." : stageLabel(receipt.status)}</h1>
            <article className="receipt mt-6 rounded-2xl bg-surface p-6 sm:p-8" data-testid="receipt">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-5">
                <div><p className="font-display text-2xl">{receipt.restaurant_name}</p><p className="text-ink-soft">{receipt.city}</p></div>
                <div className="sm:text-right"><p className="text-sm text-ink-soft">Order number</p><p className="text-xl font-bold tracking-wide">{receipt.order_number}</p></div>
              </div>
              <p className="mt-4 text-ink-soft">Placed {full(receipt.placed_at)}</p>
              <table className="mt-4 w-full text-left">
                <thead className="text-sm text-ink-soft"><tr><th className="py-2 font-normal">Dish</th><th className="py-2 text-right font-normal">Qty</th><th className="py-2 text-right font-normal">Price</th><th className="py-2 text-right font-normal">Amount</th></tr></thead>
                <tbody className="divide-y divide-line border-y border-line">
                  {receipt.items.map((i) => (
                    <tr key={i.dish_id}><td className="py-3 pr-2">{i.name}</td><td className="py-3 text-right">{i.quantity}</td><td className="py-3 text-right">{rupees(i.unit_price)}</td><td className="py-3 text-right">{rupees(i.unit_price * i.quantity)}</td></tr>
                  ))}
                </tbody>
              </table>
              <p className="flex justify-between pt-4 text-xl font-bold"><span>Total</span><span>{rupees(receipt.total)}</span></p>
              <div className="mt-6 border-t border-line pt-5"><Timeline status={receipt.status} history={receipt.history} /></div>
              <p className="mt-6 text-sm text-ink-soft">Twiggy is a contest demo. This order was simulated and no payment was taken.</p>
            </article>
            <div className="no-print mt-5 flex flex-wrap items-center gap-3">
              <button className="btn-main" onClick={() => print()}>Print or save as PDF</button>
              <button className="btn-quiet" onClick={() => void navigator.clipboard.writeText(location.origin + location.pathname).then(() => setNote("Link copied. It opens on any device."), () => setNote("Copy the address from your browser to keep this receipt."))}>Copy receipt link</button>
              {note && <span role="status" className="text-ink-soft">{note}</span>}
            </div>
            {!rate?.link && feedback}
          </>
        )}
      </main>
    </div>
  );
}
