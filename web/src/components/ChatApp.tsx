"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Cart, Order, PlaceResult, Preview, Profile, ToolError } from "@/lib/types";
import type { Ideas } from "@/lib/weather";
import { DishPhoto } from "./DishPhoto";
import { FIRST_ASK } from "./Hero";
import { LampArt } from "./LampArt";
import { CartPanel, LiveStatus, PreviewCard, Tracker } from "./OrderCards";
import { ProfileDialog } from "./ProfileDialog";
import { ShareCart } from "./ShareCart";
import { tiltHandlers } from "./tilt";
import { ToolStep } from "./ToolStep";
import { hush, speak, useVoice } from "./useVoice";

const HISTORY = "genie:chat";
const GROUP = "genie:group";
const GROUP_MS = 3 * 60 * 60_000;
const DIET = { veg: "Veg", jain: "Jain", eggetarian: "Veg and egg", nonveg: "Everything" };
type State = { profile: Profile | null; cart: Cart | null; order: Order | null };

const isError = (x: unknown): x is ToolError => !!(x as ToolError | null)?.error;
const isLive = (o: Order | null) => !!o && o.status !== "DELIVERED" && o.status !== "CANCELLED";

function saved(): UIMessage[] {
  try {
    return JSON.parse(sessionStorage.getItem(HISTORY) ?? "[]");
  } catch {
    return [];
  }
}
function lastPreview(messages: UIMessage[]): Preview | undefined {
  for (const part of messages.flatMap((m) => m.parts).reverse()) {
    if (part.type === "dynamic-tool" && part.toolName === "preview_order" && part.state === "output-available" && !isError(part.output)) {
      return part.output as Preview;
    }
  }
  return undefined;
}
/** The server sends {"error":{"message"}} for refusals; anything else is a connection problem. */
function readable(error: Error): string {
  try {
    return JSON.parse(error.message).error.message;
  } catch {
    return error.message.startsWith("Genie") ? error.message : "Can't reach Genie. Check your connection and try again.";
  }
}

export default function ChatApp() {
  const router = useRouter();
  const [state, setState] = useState<State>({ profile: null, cart: null, order: null });
  const [text, setText] = useState("");
  const [editing, setEditing] = useState(false);
  const [changing, setChanging] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  const [initial] = useState(saved);
  const [ideas, setIdeas] = useState<Ideas | null>(null);
  const [sharing, setSharing] = useState(() => Date.now() - Number(sessionStorage.getItem(GROUP) ?? 0) < GROUP_MS);
  const spoken = useRef(false);

  const refresh = useCallback(async () => {
    const get = (path: string) => fetch(`/api/twiggy/${path}`);
    try {
      const [profile, cart, orders] = await Promise.all([get("profile"), get("cart"), get("orders")]);
      if (profile.status === 401) return router.replace("/start");
      if (!profile.ok || !cart.ok || !orders.ok) return;
      const [p, c, o] = await Promise.all([profile.json(), cart.json(), orders.json()]);
      setState({ profile: p, cart: c, order: o[0] ?? null });
    } catch {
      // Keeps what is on screen; the next message refreshes again.
    }
  }, [router]);

  const { messages, sendMessage, status, error, stop, setMessages, regenerate } = useChat({
    messages: initial,
    transport: new DefaultChatTransport({ api: "/api/chat" }),
    onFinish: ({ message }) => {
      void refresh();
      // Asked by voice, answered by voice.
      if (spoken.current) speak(message.parts.map((p) => (p.type === "text" ? p.text : "")).join(" "));
      spoken.current = false;
    },
  });
  const busy = status === "submitted" || status === "streaming";

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state arrives after the fetch
    void refresh();
  }, [refresh]);
  useEffect(() => {
    if (!busy) sessionStorage.setItem(HISTORY, JSON.stringify(messages.slice(-30)));
    end.current?.scrollIntoView({ block: "end" });
  }, [messages, busy]);
  useEffect(() => {
    if (!state.profile || started.current) return;
    started.current = true;
    const first = sessionStorage.getItem(FIRST_ASK);
    sessionStorage.removeItem(FIRST_ASK);
    if (first) void sendMessage({ text: first });
  }, [state.profile, sendMessage]);

  const city = state.profile?.city;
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

  // Order updates are pushed by the server while a delivery is under way.
  const liveId = isLive(state.order) ? state.order?.order_id : undefined;
  useEffect(() => {
    if (!liveId) return;
    const source = new EventSource("/api/track");
    source.onmessage = (e) => {
      const order = JSON.parse(e.data) as Order | null;
      if (order) setState((s) => ({ ...s, order }));
      if (!isLive(order)) source.close();
    };
    return () => source.close();
  }, [liveId]);

  const send = (value: string, byVoice = false) => {
    if (busy || !value.trim()) return;
    hush();
    spoken.current = byVoice;
    setText("");
    void sendMessage({ text: value.trim() });
  };
  const post = async (path: string, body?: unknown) => {
    setChanging(true);
    await fetch(`/api/twiggy/${path}`, { method: "POST", body: body ? JSON.stringify(body) : undefined }).catch(() => null);
    await refresh();
    setChanging(false);
  };

  const voice = useVoice((heard) => send(heard, true));

  const lastId = messages.at(-1)?.id;
  const hasCart = !!state.cart?.items.length;
  const side = (
    <>
      {state.order && (isLive(state.order) || !hasCart) && (
        <div className="mb-6"><h2 className="mb-2 font-display text-2xl">Your order</h2>
          <Tracker order={state.order} onCancel={() => void post(`orders/${state.order?.order_id}/cancel`)} /></div>
      )}
      <h2 className="mb-2 font-display text-2xl">Cart</h2>
      <CartPanel cart={state.cart} busy={busy || changing} setQuantity={(dish_id, quantity) => void post("cart/items", { dish_id, quantity, mode: "set" })} />
      {hasCart && <ShareCart onShared={() => { sessionStorage.setItem(GROUP, String(Date.now())); setSharing(true); }} />}
    </>
  );

  return (
    <div className="mx-auto grid h-dvh max-w-7xl grid-rows-[auto_auto_1fr] lg:grid-cols-[1fr_22rem] lg:grid-rows-[auto_1fr]">
      <header className="flex items-center gap-2 px-4 py-3 lg:col-span-2">
        <Link href="/" className="flex items-center gap-2 font-display text-xl"><LampArt className="w-10 text-action" /> <span className="max-sm:sr-only">Twiggy Genie</span></Link>
        <span className="flex-1" />
        {messages.length > 0 && <button className="btn text-sm" disabled={busy} onClick={() => setMessages([])}>New chat</button>}
        {state.profile && (
          <button className="btn-quiet text-sm" onClick={() => setEditing(true)}>
            {DIET[state.profile.diet]}, {state.profile.city}
          </button>
        )}
        <button className="btn text-sm" onClick={async () => { await fetch("/api/auth/logout", { method: "POST" }); sessionStorage.removeItem(HISTORY); router.replace("/"); }}>Sign out</button>
      </header>

      <details className="mx-4 rounded-2xl bg-surface p-3 lg:hidden">
        <summary className="font-semibold">
          {isLive(state.order) ? "Track your order" : "Cart"}{hasCart && `: ₹${state.cart?.total.toLocaleString("en-IN")}`}
        </summary>
        <div className="max-h-[50dvh] overflow-y-auto pt-3">{side}</div>
      </details>

      <main className="flex min-h-0 flex-col px-4 pb-4">
        <div className="flex-1 overflow-y-auto py-4" role="log" aria-label="Conversation">
          {messages.length === 0 && (
            <div className="grid h-full content-center justify-items-start gap-5">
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
                  {state.order && <button className="btn-quiet mt-4" onClick={() => send("My usual, please")}>My usual, please</button>}
                </div>
              )}
            </div>
          )}
          <div className="grid gap-5">
            {messages.map((m) => m.role === "user" ? (
              <p key={m.id} className="ml-auto max-w-[85%] rounded-2xl rounded-br-sm bg-raised px-4 py-2.5 text-lg whitespace-pre-wrap">
                {m.parts.map((p) => (p.type === "text" ? p.text : "")).join("")}
              </p>
            ) : (
              <div key={m.id} className="grid max-w-2xl gap-1">
                {m.parts.map((part, i) => {
                  if (part.type === "text") return part.text && <p key={i} className="text-lg whitespace-pre-wrap">{part.text.replaceAll("**", "")}</p>;
                  if (part.type !== "dynamic-tool") return null;
                  const active = m.id === lastId && !busy;
                  const card = (preview: Preview, second = false) => (
                    <PreviewCard preview={preview} active={active} second={second} onYes={() => send("Yes, place the order")} onChange={() => input.current?.focus()} />
                  );
                  let extra = null;
                  if (part.state === "output-available" && !isError(part.output)) {
                    if (part.toolName === "preview_order") {
                      extra = card(part.output as Preview);
                    } else if (part.toolName === "place_order" && (part.output as PlaceResult).status === "needs_second_confirmation") {
                      const preview = lastPreview(messages);
                      if (preview) extra = card(preview, true);
                    } else if (part.toolName === "place_order") {
                      const order = (part.output as PlaceResult).order;
                      const current = order && state.order?.order_id === order.order_id ? state.order : order;
                      if (current) extra = <LiveStatus order={current} />;
                    }
                  }
                  return <div key={i}><ToolStep part={part} onAsk={active ? (ask) => send(ask) : undefined} />{extra}</div>;
                })}
              </div>
            ))}
            {status === "submitted" && <p className="flex items-center gap-3 text-ink-soft"><LampArt className="lamp-busy w-11 text-action" /> Genie is thinking</p>}
            {error && (
              <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-nonveg p-3">
                <span>{readable(error)}</span><button className="btn-quiet" onClick={() => void regenerate()}>Try again</button>
              </div>
            )}
          </div>
          <div ref={end} className="h-4" />
        </div>
        {voice.problem && <p role="alert" className="mb-2 text-sm">{voice.problem}</p>}
        <form onSubmit={(e) => { e.preventDefault(); send(text); }} className="flex items-end gap-2 rounded-xl border border-line bg-field-deep p-2 focus-within:border-action">
          <label htmlFor="message" className="sr-only">Message Genie</label>
          <textarea id="message" ref={input} rows={1} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(text); } }}
            placeholder={voice.state === "listening" ? "Listening…" : voice.state === "understanding" ? "Writing that down…" : "Tell Genie what you'd like"} className="field-sizing-content max-h-40 min-h-11 min-w-0 flex-1 resize-none bg-transparent px-3 py-2 text-lg outline-none placeholder:text-ink-soft" />
          {voice.supported && !busy && (
            <button type="button" onClick={() => void voice.toggle()} disabled={voice.state === "understanding"} aria-pressed={voice.state === "listening"} aria-label={voice.state === "listening" ? "Stop listening" : "Talk to Genie"}
              className={`grid size-11 shrink-0 place-items-center rounded-lg border ${voice.state !== "idle" ? "animate-pulse border-action bg-action text-action-ink" : "border-line"}`}>
              <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
            </button>
          )}
          {busy ? <button type="button" className="btn-quiet" onClick={() => void stop()}>Stop</button> : <button className="btn-main" disabled={!text.trim()}>Send</button>}
        </form>
      </main>
      <aside className="m-4 mt-0 hidden overflow-y-auto rounded-2xl bg-surface p-6 lg:block">{side}</aside>
      {editing && state.profile && <ProfileDialog profile={state.profile} onClose={() => setEditing(false)} onSaved={() => void refresh()} />}
    </div>
  );
}
