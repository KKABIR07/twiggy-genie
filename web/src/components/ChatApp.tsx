"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Ideas } from "@/lib/weather";
import { ContactForm } from "./ContactFields";
import { Composer } from "./Composer";
import { Conversation } from "./Conversation";
import { DishPhoto } from "./DishPhoto";
import { focusGenie } from "./focus";
import { LampArt } from "./LampArt";
import { CartPanel, Tracker } from "./OrderCards";
import { ProfileDialog } from "./ProfileDialog";
import { ShareCart } from "./ShareCart";
import { tiltHandlers } from "./tilt";
import { isLive, useGenie } from "./useGenie";

const GROUP = "genie:group";
const GROUP_MS = 3 * 60 * 60_000;
const DIET = { veg: "Veg", jain: "Jain", eggetarian: "Veg and egg", nonveg: "Everything" };

/** The full view: conversation, cart, tracking and profile. */
export default function ChatApp() {
  const router = useRouter();
  const genie = useGenie();
  const { profile, contact, cart, order, session, refresh, messages, busy, send, post } = genie;
  const [editing, setEditing] = useState(false);
  const [changing, setChanging] = useState(false);
  const [problem, setProblem] = useState<{ path: string; text: string } | null>(null);
  const [ideas, setIdeas] = useState<Ideas | null>(null);
  const [sharing, setSharing] = useState(() => Date.now() - Number(sessionStorage.getItem(GROUP) ?? 0) < GROUP_MS);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (session === "none") router.replace("/start");
  }, [session, router]);
  const city = profile?.city;
  useEffect(() => {
    if (!city) return;
    void fetch("/api/ideas").then((r) => (r.ok ? r.json() : null)).then(setIdeas, () => {});
  }, [city]);
  // Friends change the cart from their own phones, so keep it fresh while a link is out.
  useEffect(() => {
    if (!sharing) return;
    const timer = setInterval(() => { if (!document.hidden) void refresh(); }, 4000);
    return () => clearInterval(timer);
  }, [sharing, refresh]);

  const change = async (path: string, body?: unknown) => {
    setChanging(true);
    setProblem(null);
    const text = await post(path, body);
    if (text) setProblem({ path, text });
    setChanging(false);
  };
  const signOut = async () => {
    if (profile?.guest && order && !confirm("You are a guest. After signing out you can only reach your orders through their receipt links. Sign out?")) return;
    await fetch("/api/auth/logout", { method: "POST" });
    genie.forget();
    router.replace("/");
  };
  const hasCart = !!cart?.items.length;
  /** Shown next to the buttons that caused it. */
  const problemAt = (start: string) => problem?.path.startsWith(start) && <p role="alert" className="my-3 rounded-lg border border-nonveg px-4 py-2">{problem.text}</p>;
  const side = (
    <>
      {order && (isLive(order) || !hasCart) && (
        <div className="mb-6"><h2 className="mb-2 font-display text-2xl">Your order</h2>
          <Tracker order={order} onCancel={() => void change(`orders/${order.order_id}/cancel`)} />{problemAt("orders")}</div>
      )}
      <h2 className="mb-2 font-display text-2xl">Cart</h2>
      <CartPanel cart={cart} busy={busy || changing} setQuantity={(dish_id, quantity) => void change("cart/items", { dish_id, quantity, mode: "set" })} />
      {problemAt("cart")}
      {hasCart && <ShareCart onShared={() => { sessionStorage.setItem(GROUP, String(Date.now())); setSharing(true); }} />}
    </>
  );

  return (
    <div className="mx-auto grid h-dvh max-w-7xl grid-rows-[auto_auto_1fr] lg:grid-cols-[1fr_22rem] lg:grid-rows-[auto_1fr]">
      <header className="flex items-center gap-1 px-4 py-3 whitespace-nowrap sm:gap-2 lg:col-span-2">
        <Link href="/" className="flex items-center gap-2 font-display text-xl"><LampArt className="w-10 text-action" /> <span className="max-sm:sr-only">Twiggy Genie</span></Link>
        <span className="flex-1" />
        {messages.length > 0 && <button className="btn text-sm max-sm:px-2" disabled={busy} onClick={() => { genie.clear(); focusGenie(input.current); }}>New chat</button>}
        {profile && <button className="btn-quiet text-sm max-sm:px-3" onClick={() => setEditing(true)}>{DIET[profile.diet]}, {profile.city}</button>}
        <Link href="/orders" className="btn text-sm max-sm:px-2">Orders</Link>
        {/* On a phone the bar is full, and the profile links there. */}
        <Link href="/connect" className="btn text-sm max-sm:hidden">MCP</Link>
        <button className="btn text-sm max-sm:hidden" onClick={() => void signOut()}>Sign out</button>
      </header>

      <details className="mx-4 rounded-2xl bg-surface p-3 lg:hidden">
        <summary className="font-semibold">{isLive(order) ? "Track your order" : "Cart"}{hasCart && `: ₹${cart?.total.toLocaleString("en-IN")}`}</summary>
        <div className="max-h-[50dvh] overflow-y-auto pt-3">{side}</div>
      </details>

      {session === "contact" ? (
        <main className="min-h-0 overflow-y-auto px-4 pb-4">
          <div className="mx-auto max-w-xl py-8">
            <h1 className="font-display text-4xl">Where should we send order updates?</h1>
            <p className="mt-2 mb-6 text-lg text-ink-soft">We now need an email and phone number before you order.</p>
            <ContactForm onSaved={async () => { await refresh(); }} />
          </div>
        </main>
      ) : (
      <main data-genie className="flex min-h-0 flex-col px-4 pb-4">
        <Conversation genie={genie} input={input} className="flex-1 py-4" empty={
          <div className="grid min-h-full content-center justify-items-start gap-5">
            <h1 className="font-display text-4xl text-balance sm:text-6xl">What are you hungry for?</h1>
            {ideas && (
              <div>
                <p className="mb-3 text-ink-soft">{ideas.reason}</p>
                <div className="grid max-w-2xl grid-cols-2 gap-3 sm:grid-cols-3">
                  {ideas.ideas.map(({ ask, photo }) => (
                    <button key={ask} {...tiltHandlers} className="tilt flex flex-col overflow-hidden rounded-xl bg-surface text-left" onClick={() => send(ask)}>
                      <span className="block overflow-hidden"><DishPhoto name={photo} className="aspect-3/2 w-full" /></span>
                      <span className="block p-3 leading-snug">{ask}</span>
                    </button>
                  ))}
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button className="btn-quiet" onClick={() => send("Show me the menu")}>Show me the menu</button>
                  <button className="btn-quiet" onClick={() => send("Show me spicy dishes")}>Show me spicy dishes</button>
                  {order && <button className="btn-quiet" onClick={() => send("My usual, please")}>My usual, please</button>}
                </div>
              </div>
            )}
          </div>
        } />
        <Composer genie={genie} input={input} />
      </main>
      )}
      <aside className="m-4 mt-0 hidden overflow-y-auto rounded-2xl bg-surface p-6 lg:block">{side}</aside>
      {editing && profile && <ProfileDialog profile={profile} contact={contact} onClose={() => setEditing(false)} onSaved={() => void refresh()} onSignOut={() => void signOut()} />}
    </div>
  );
}
