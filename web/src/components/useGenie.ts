"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { statedLimits, textOf } from "@/lib/guard";
import { isGoodbye, languageOf, searchingPhrase, type Language } from "@/lib/language";
import { speaker } from "@/lib/speaker";
import { takePhrases } from "@/lib/speech";
import type { Cart, Order, Profile } from "@/lib/types";
import { useVoice } from "./useVoice";

const HISTORY = "genie:chat";
const TALK_BACK = "genie:talk";
export type GenieState = { profile: Profile | null; cart: Cart | null; order: Order | null };
export type Session = "checking" | "none" | "ready";
export const isLive = (o: Order | null) => !!o && o.status !== "DELIVERED" && o.status !== "CANCELLED";

function saved(): UIMessage[] {
  try {
    return JSON.parse(sessionStorage.getItem(HISTORY) ?? "[]");
  } catch {
    return [];
  }
}
const replyText = (m: UIMessage | undefined) =>
  m?.role === "assistant" ? m.parts.filter((p) => p.type === "text").map((p) => p.text).join("\n") : "";

/** One conversation with Genie: messages, cart, orders, listening and talking back. Browser only. */
export function useGenie() {
  const [session, setSession] = useState<Session>("checking");
  const [state, setState] = useState<GenieState>({ profile: null, cart: null, order: null });
  const [initial] = useState(saved);
  const [talkBack, setTalkBackState] = useState(() => localStorage.getItem(TALK_BACK));

  const refresh = useCallback(async () => {
    const get = (path: string) => fetch(`/api/twiggy/${path}`);
    try {
      const [profile, cart, orders] = await Promise.all([get("profile"), get("cart"), get("orders")]);
      if (profile.status === 401) return setSession("none");
      if (!profile.ok || !cart.ok || !orders.ok) return;
      const [p, c, o] = await Promise.all([profile.json(), cart.json(), orders.json()]);
      setState({ profile: p, cart: c, order: o[0] ?? null });
      setSession("ready");
    } catch {
      // Keeps what is on screen; the next message refreshes again.
    }
  }, []);

  const chat = useChat({
    messages: initial,
    transport: new DefaultChatTransport({ api: "/api/chat" }),
    onFinish: () => void refresh(),
  });
  const { messages, sendMessage, setMessages } = chat;
  const busy = chat.status === "submitted" || chat.status === "streaming";

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state arrives after the fetch
    void refresh();
  }, [refresh]);
  // Next keeps a page you left alive in the background, and runs effects again when you return.
  // The conversation may have continued on the other page meanwhile. Must come before saving.
  useEffect(() => setMessages(saved()), [setMessages]);
  useEffect(() => {
    if (!busy) sessionStorage.setItem(HISTORY, JSON.stringify(messages.slice(-30)));
  }, [messages, busy]);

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
    void sendMessage({ text }, { body: { spoken, language } });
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
  const post = async (path: string, body?: unknown) => {
    await fetch(`/api/twiggy/${path}`, { method: "POST", body: body ? JSON.stringify(body) : undefined }).catch(() => null);
    await refresh();
  };
  /** Adds a dish from a picture card. Limits stated in this chat apply here as well. */
  const addDish = async (dish_id: string, replace_cart: boolean): Promise<{ code: string; message: string } | null> => {
    const limits = statedLimits(messages.filter((m) => m.role === "user").map(textOf));
    const res = await fetch("/api/twiggy/cart/items", { method: "POST", body: JSON.stringify({ dish_id, replace_cart, ...limits }) }).catch(() => null);
    if (!res) return { code: "OFFLINE", message: "Can't reach Twiggy. Check your connection and try again." };
    if (res.ok) {
      await refresh();
      return null;
    }
    return (await res.json().catch(() => null))?.error ?? { code: "FAILED", message: "That didn't work. Try again." };
  };
  const clear = () => {
    speaker.stop();
    chat.setMessages([]);
  };
  const forget = () => {
    speaker.stop();
    sessionStorage.removeItem(HISTORY);
  };

  return {
    ...state, session, refresh, messages, busy, status, error: chat.error, stop: () => { speaker.stop(); void chat.stop(); },
    retry: () => void chat.regenerate(), send, post, addDish, clear, forget, voice, speaking, talkBack: talkBack === "on", setTalkBack,
  };
}
export type Genie = ReturnType<typeof useGenie>;
