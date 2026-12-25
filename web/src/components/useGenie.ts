"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { statedLimits, textOf, type Limits } from "@/lib/guard";
import { mergeLimits, NO_LIMITS, placedOrder, recentMessages, withoutUnfinished } from "@/lib/history";
import { isGoodbye, languageOf, searchingPhrase, type Language } from "@/lib/language";
import { announceOrders } from "@/lib/notices";
import { announceSession } from "@/lib/session";
import { speaker } from "@/lib/speaker";
import { takePhrases } from "@/lib/speech";
import type { Cart, Contact, Order, Profile } from "@/lib/types";
import { useVoice } from "./useVoice";

const HISTORY = "genie:chat";
const LIMITS = "genie:limits";
const SAVE_MS = 500;
const TALK_BACK = "genie:talk";
export type GenieState = { profile: Profile | null; contact: Contact | null; cart: Cart | null; orders: Order[] };
/** "contact": signed in, but we do not know yet where to send order updates. */
export type Session = "checking" | "none" | "contact" | "ready";
export const isLive = (o: Order | null) => !!o && o.status !== "DELIVERED" && o.status !== "CANCELLED";

function saved(): UIMessage[] {
  try {
    const messages = JSON.parse(sessionStorage.getItem(HISTORY) ?? "[]");
    return Array.isArray(messages) ? withoutUnfinished(messages) : [];
  } catch {
    return [];
  }
}
/** Limits stated in this chat outlive the messages that stated them, so they are kept on their own. */
function savedLimits(): Limits {
  try {
    const limits = JSON.parse(sessionStorage.getItem(LIMITS) ?? "null");
    if (Array.isArray(limits?.exclude_allergens)) return limits;
  } catch {
    // Falls through to what the messages say.
  }
  return statedLimits(saved().filter((m) => m.role === "user").map(textOf));
}
function store(key: string, value: unknown) {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage is full or blocked. The chat still works; it just won't survive a reload.
  }
}
const OFFLINE = { code: "OFFLINE", message: "Can't reach Twiggy. Check your connection and try again." };
/** Why a request failed, in words for the user; null when it worked. */
async function problemWith(res: Response | null): Promise<{ code: string; message: string } | null> {
  if (!res) return OFFLINE;
  if (res.ok) return null;
  return (await res.json().catch(() => null))?.error ?? { code: "FAILED", message: "That didn't work. Try again." };
}
const replyText = (m: UIMessage | undefined) =>
  m?.role === "assistant" ? m.parts.filter((p) => p.type === "text").map((p) => p.text).join("\n") : "";

/** One conversation with Genie: messages, cart, orders, listening and talking back. Browser only. */
export function useGenie() {
  const [session, setSession] = useState<Session>("checking");
  const [state, setState] = useState<GenieState>({ profile: null, contact: null, cart: null, orders: [] });
  const [initial] = useState(saved);
  const [limits, setLimitsState] = useState(savedLimits);
  /** The newest order when the last message was sent, to notice one placed by a reply that was cut off. Undefined if unknown. */
  const [orderBefore, setOrderBefore] = useState<string | null | undefined>(undefined);
  const retrying = useRef(false);
  const [talkBack, setTalkBackState] = useState(() => localStorage.getItem(TALK_BACK));

  /** Returns the orders, or nothing if they could not be loaded. */
  const refresh = useCallback(async (): Promise<Order[] | undefined> => {
    const get = (path: string) => fetch(`/api/twiggy/${path}`);
    try {
      const [profile, cart, orders, contact] = await Promise.all([get("profile"), get("cart"), get("orders"), get("contact")]);
      if (profile.status === 401) {
        setSession("none");
        announceSession(false);
        return undefined;
      }
      if (!profile.ok || !cart.ok || !orders.ok || !contact.ok) return undefined;
      const [p, c, o, reach]: [Profile, Cart, Order[], Contact | null] = await Promise.all([profile.json(), cart.json(), orders.json(), contact.json()]);
      setState({ profile: p, contact: reach, cart: c, orders: o });
      setSession(reach ? "ready" : "contact");
      announceSession(true);
      announceOrders({ orders: o });
      return o;
    } catch {
      // Keeps what is on screen; the next message refreshes again.
      return undefined;
    }
  }, []);

  const chat = useChat({
    messages: initial,
    transport: new DefaultChatTransport({
      api: "/api/chat",
      prepareSendMessagesRequest: ({ body, id, messages, trigger, messageId }) => ({ body: { ...body, id, trigger, messageId, messages: recentMessages(messages) } }),
    }),
    onFinish: () => void refresh(),
  });
  const { messages, sendMessage, setMessages } = chat;
  const busy = chat.status === "submitted" || chat.status === "streaming";

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state arrives after the fetch
    void refresh();
  }, [refresh]);
  const setLimits = useCallback((next: Limits) => {
    store(LIMITS, next);
    setLimitsState(next);
  }, []);

  // Next keeps a page you left alive in the background, and runs effects again when you return.
  // The conversation may have continued on the other page meanwhile. Must come before saving.
  useEffect(() => {
    setMessages(saved());
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the other page may have changed them
    setLimitsState(savedLimits());
  }, [setMessages]);

  // Saved on every send and every half second of a reply, so leaving in the middle loses nothing.
  const unsaved = useRef<UIMessage[] | null>(null);
  const kept = useRef(initial);
  const savedAt = useRef(0);
  const save = useCallback(() => {
    if (!unsaved.current) return;
    store(HISTORY, recentMessages(unsaved.current));
    kept.current = unsaved.current;
    unsaved.current = null;
    savedAt.current = Date.now();
  }, []);
  useEffect(() => {
    // Unchanged since the last save: on return, these may be older than what the other page saved.
    if (messages === kept.current) return;
    unsaved.current = messages;
    const wait = chat.status === "streaming" ? savedAt.current + SAVE_MS - Date.now() : 0;
    if (wait <= 0) return save();
    const timer = setTimeout(save, wait);
    return () => clearTimeout(timer);
  }, [messages, chat.status, save]);
  useEffect(() => {
    addEventListener("pagehide", save);
    return () => {
      removeEventListener("pagehide", save);
      save();
    };
  }, [save]);
  // A stopped or broken reply can leave a step that will never finish.
  useEffect(() => {
    if (busy) return;
    const finished = withoutUnfinished(messages);
    if (finished !== messages) setMessages(finished);
  }, [messages, busy, setMessages]);

  // Order updates are pushed by the server while a delivery is under way.
  const order = state.orders[0] ?? null;
  const liveId = isLive(order) ? order?.order_id : undefined;
  useEffect(() => {
    if (!liveId) return;
    const source = new EventSource("/api/track");
    source.onmessage = (e) => {
      const latest = JSON.parse(e.data) as Order | null;
      if (latest) {
        setState((s) => ({ ...s, orders: [latest, ...s.orders.filter((o) => o.order_id !== latest.order_id)] }));
        announceOrders({ orders: [latest], one: true });
      }
      if (!isLive(latest)) source.close();
    };
    return () => source.close();
  }, [liveId]);
  // Only the newest order is pushed. An earlier one that is still on its way is looked up.
  const earlierLive = state.orders.slice(1).some(isLive);
  useEffect(() => {
    if (!earlierLive) return;
    const timer = setInterval(() => { if (!document.hidden) void refresh(); }, 10_000);
    return () => clearInterval(timer);
  }, [earlierLive, refresh]);

  /** The reply being read aloud: how much has been said, and whether to listen again afterwards. */
  const aloud = useRef<{ said: number; before: number; listenAfter: boolean; language: Language; searching: boolean } | null>(null);

  const setTalkBack = (on: boolean) => {
    localStorage.setItem(TALK_BACK, on ? "on" : "off");
    setTalkBackState(on ? "on" : "off");
    if (on) speaker.unlock();
    else {
      aloud.current = null;
      speaker.stop();
    }
  };

  const send = (value: string, heardIn?: Language) => {
    const byVoice = !!heardIn;
    const text = value.trim();
    if (busy || !text) return;
    speaker.stop();
    // Speaking to Genie turns its voice on, unless the user has switched it off.
    const spoken = talkBack === "on" || (byVoice && talkBack !== "off");
    if (spoken && talkBack === null) setTalkBack(true);
    const language = heardIn ?? languageOf(text);
    aloud.current = spoken ? { said: 0, before: messages.length + 1, listenAfter: byVoice && !isGoodbye(text), language, searching: false } : null;
    const inForce = mergeLimits(limits, statedLimits([text]));
    setLimits(inForce);
    setOrderBefore(state.profile ? order?.order_id ?? null : undefined);
    void sendMessage({ text }, { body: { spoken, language, limits: inForce } });
  };

  const voice = useVoice((heard, language) => send(heard, language));
  const { toggle } = voice;

  // Speaks each phrase as soon as it is written, instead of waiting for the whole reply.
  const { status } = chat;
  useEffect(() => {
    const reading = aloud.current;
    if (!reading || status === "submitted") return;
    if (status === "error") {
      aloud.current = null;
      return;
    }
    const finished = status === "ready";
    if (messages.length <= reading.before) return;
    // "Let me look" only when Genie really goes looking, never for a yes, a goodbye or small talk.
    const looking = messages.at(-1)?.parts.some((p) => p.type === "dynamic-tool" && p.toolName === "search_restaurants");
    if (looking && !reading.searching && reading.said === 0) {
      reading.searching = true;
      speaker.say(searchingPhrase(reading.language));
    }
    const { phrases, next } = takePhrases(replyText(messages.at(-1)), reading.said, finished);
    reading.said = next;
    phrases.forEach((p) => speaker.say(p));
    if (!finished) return;
    aloud.current = null;
    // After a spoken question, listen for the answer without another tap.
    if (reading.listenAfter) void speaker.finished().then((heardAll) => { if (heardAll) void toggle(true); });
  }, [messages, status, toggle]);

  const speaking = useSyncExternalStore(speaker.subscribe, speaker.isSpeaking, () => false);
  /** Returns what went wrong, or null. */
  const post = async (path: string, body?: unknown): Promise<string | null> => {
    const res = await fetch(`/api/twiggy/${path}`, { method: "POST", body: body ? JSON.stringify(body) : undefined }).catch(() => null);
    const problem = await problemWith(res);
    await refresh();
    return problem?.message ?? null;
  };
  /** Adds a dish from a picture card. Limits stated in this chat apply here as well. */
  const addDish = async (dish_id: string, replace_cart: boolean): Promise<{ code: string; message: string } | null> => {
    const res = await fetch("/api/twiggy/cart/items", { method: "POST", body: JSON.stringify({ dish_id, replace_cart, ...limits }) }).catch(() => null);
    if (res?.ok) await refresh();
    return problemWith(res);
  };
  /** True when the failed reply had already placed an order. Asking again would drop its card and use a spent id. */
  const orderedBeforeFailing = (orders: Order[]) =>
    !!placedOrder(messages.at(-1)) || (orderBefore !== undefined && !!orders[0] && orders[0].order_id !== orderBefore);
  const alreadyOrdered = !!chat.error && orderedBeforeFailing(state.orders);
  const retry = async () => {
    if (retrying.current) return;
    retrying.current = true;
    // The connection may have failed after the order went through, so look before asking again.
    const orders = await refresh();
    retrying.current = false;
    if (!orderedBeforeFailing(orders ?? state.orders)) void chat.regenerate({ body: { limits } });
  };
  const clear = () => {
    speaker.stop();
    chat.clearError();
    setMessages([]);
    setLimits(NO_LIMITS);
  };
  const forget = () => {
    void chat.stop();
    clear();
    unsaved.current = null;
    sessionStorage.removeItem(HISTORY);
    sessionStorage.removeItem(LIMITS);
    announceOrders({ orders: [] });
  };

  return {
    ...state, order, limits, setLimits, session, refresh, messages, busy, status, error: chat.error, stop: () => { speaker.stop(); void chat.stop(); },
    alreadyOrdered, retry: () => void retry(), send, post, addDish, clear, forget, voice, speaking, talkBack: talkBack === "on", setTalkBack,
  };
}
export type Genie = ReturnType<typeof useGenie>;
