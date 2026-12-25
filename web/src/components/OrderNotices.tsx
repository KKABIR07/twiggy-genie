"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { announceOrders, finishNotice, isWaiting, loadSeen, nextNotice, onNoticeDone, onOrders, saveSeen, type Notice } from "@/lib/notices";
import type { Feedback, Order } from "@/lib/types";
import { FeedbackForm } from "./FeedbackForm";

const CHECK_MS = 10_000;
/** On a phone it covers the tracker, where an order can be cancelled for two minutes. */
const PLACED_SECONDS = 8;
const THANKS_SECONDS = 4;
const ALERTS = "genie:alerts";

// Chrome on Android refuses alerts made by a page, so they are not offered there.
const canAlert = () => "Notification" in window && !/Android/i.test(navigator.userAgent);
function alertsOn() {
  try {
    return canAlert() && Notification.permission === "granted" && localStorage.getItem(ALERTS) === "on";
  } catch {
    return false;
  }
}
const wording = ({ kind, order }: Notice) =>
  kind === "placed"
    ? { title: "Your order is in", text: `${order.restaurant_name} has it. About ${order.eta_minutes} minutes.` }
    : { title: "Your food is here", text: `${order.restaurant_name} delivered your order. Tell us how it was.` };

/** Tells the visitor when an order is placed and when it arrives, on every page of the site. */
export function OrderNotices() {
  const [open, setOpen] = useState<Notice | null>(null);
  const [thanks, setThanks] = useState(false);
  const shown = useRef<Notice | null>(null);
  const orders = useRef<Order[]>([]);
  const turn = useRef(0);

  const show = useCallback((notice: Notice | null) => {
    const changed = notice && (notice.kind !== shown.current?.kind || notice.order.order_id !== shown.current.order.order_id);
    shown.current = notice;
    setOpen(notice);
    if (!changed) return;
    setThanks(false);
    if (!document.hidden || !alertsOn()) return;
    const { title, text } = wording(notice);
    try {
      const alert = new Notification(title, { body: text, tag: `${notice.kind}-${notice.order.order_id}`, icon: "/favicon.ico" });
      alert.onclick = () => { window.focus(); alert.close(); };
    } catch {
      // The notice on the page is still there.
    }
  }, []);

  const update = useCallback(async () => {
    const mine = ++turn.current;
    let next = nextNotice(shown.current, loadSeen(), orders.current, Date.now());
    if (next.open?.kind === "delivered" && next.open !== shown.current) {
      // It may already have been rated on another device.
      const rated: Feedback[] = await fetch("/api/twiggy/feedback").then((r) => (r.ok ? r.json() : []), () => []);
      if (mine !== turn.current) return;
      const seen = loadSeen();
      for (const f of rated) seen[f.order_id] = "done";
      next = nextNotice(shown.current, seen, orders.current, Date.now());
    }
    saveSeen(next.seen);
    show(next.open);
  }, [show]);

  useEffect(() => onOrders(({ orders: news, one }) => {
    orders.current = one ? [...news, ...orders.current.filter((o) => o.order_id !== news[0]?.order_id)] : news;
    void update();
  }), [update]);
  useEffect(() => onNoticeDone(() => void update()), [update]);

  // Looks by itself only while an order is unfinished, so other visitors cause no requests.
  useEffect(() => {
    const check = async () => {
      if (!isWaiting(loadSeen()) || (document.hidden && !alertsOn())) return;
      const started = turn.current;
      const res = await fetch("/api/twiggy/orders").catch(() => null);
      const found: Order[] | null = res?.ok ? await res.json().catch(() => null) : res?.status === 401 ? [] : null;
      if (found && started === turn.current) announceOrders({ orders: found });
    };
    void check();
    const timer = setInterval(() => void check(), CHECK_MS);
    const back = () => void check();
    document.addEventListener("visibilitychange", back);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", back);
    };
  }, []);

  const said = open ? wording(open) : null;
  return (
    <div className="no-print pointer-events-none fixed inset-x-4 top-20 z-50 sm:left-auto sm:w-96">
      <p aria-live="polite" className="sr-only">{said ? `${said.title}. ${said.text}` : thanks ? "Thank you for your feedback." : ""}</p>
      {open && said && (
        <section key={`${open.kind}-${open.order.order_id}`} aria-label={said.title} data-testid="order-notice" className="pointer-events-auto max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-2xl border border-action/60 bg-raised p-5 shadow-2xl">
          <div className="flex items-start gap-3">
            <div className="flex-1"><h2 className="font-display text-2xl">{said.title}</h2><p className="mt-1 text-ink-soft">{said.text}</p></div>
            <button aria-label="Close" className="-mt-2 -mr-2 grid size-11 shrink-0 place-items-center rounded-lg text-2xl hover:text-action" onClick={() => (open.kind === "placed" ? show(null) : finishNotice(open.order.order_id))}>×</button>
          </div>
          {open.kind === "placed"
            ? <Placed order={open.order} onClose={() => show(null)} />
            : <div className="mt-3"><FeedbackForm orderId={open.order.order_id} onSaved={() => setThanks(true)} /></div>}
        </section>
      )}
      {!open && thanks && <Fading seconds={THANKS_SECONDS} onEnd={() => setThanks(false)}><p data-testid="order-thanks" className="pointer-events-auto rounded-2xl border border-veg/60 bg-raised p-5 text-lg shadow-2xl">Thank you for your feedback.</p></Fading>}
    </div>
  );
}

/** Goes away after some seconds of being on screen, but not while it is being used. */
function Fading({ seconds, onEnd, children }: { seconds: number; onEnd: () => void; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const end = useRef(onEnd);
  useEffect(() => { end.current = onEnd; });
  useEffect(() => {
    let left = seconds;
    const timer = setInterval(() => {
      if (document.hidden || box.current?.parentElement?.matches(":hover, :focus-within")) return;
      if (--left <= 0) {
        clearInterval(timer);
        end.current();
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [seconds]);
  return <div ref={box}>{children}</div>;
}

function Placed({ order, onClose }: { order: Order; onClose: () => void }) {
  const [alerts, setAlerts] = useState<"ask" | "on" | "no">(() => (alertsOn() ? "on" : canAlert() && Notification.permission !== "denied" ? "ask" : "no"));
  const turnOn = async () => {
    const answer = await Notification.requestPermission();
    try {
      if (answer === "granted") localStorage.setItem(ALERTS, "on");
    } catch {
      // Storage is blocked, so the choice cannot be remembered.
    }
    setAlerts(alertsOn() ? "on" : "no");
  };
  return (
    <Fading seconds={PLACED_SECONDS} onEnd={onClose}>
      <div className="mt-3 flex flex-wrap gap-2">
        <Link href={`/order/${order.order_id}`} className="btn-main" onClick={onClose}>Track it</Link>
        {alerts === "ask" && <button className="btn-quiet" onClick={() => void turnOn()}>Alert me when it arrives</button>}
      </div>
      {alerts === "on" && <p className="mt-3 text-sm text-ink-soft">You&apos;ll get an alert when it arrives. Keep a Twiggy tab open.</p>}
    </Fading>
  );
}
