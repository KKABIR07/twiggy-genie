"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

type Recognition = {
  lang: string; interimResults: boolean; start(): void; stop(): void; abort(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null;
};
type SpeechWindow = Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
const recognizer = () => (window as SpeechWindow).SpeechRecognition ?? (window as SpeechWindow).webkitSpeechRecognition;
const never = () => () => {};

const PROBLEM: Record<string, string> = {
  "not-allowed": "Allow the microphone in your browser to talk to Genie.",
  "no-speech": "Didn't hear anything. Tap the mic and try again.",
  "audio-capture": "No microphone found.",
  network: "Voice needs an internet connection.",
};

/** Reads a reply aloud, in a Hindi voice when it is written in Devanagari. */
export function speak(text: string) {
  if (!("speechSynthesis" in window)) return;
  speechSynthesis.cancel();
  const words = new SpeechSynthesisUtterance(text.replaceAll("₹", "rupees ").replaceAll("**", ""));
  words.lang = /[\u0900-\u097F]/.test(text) ? "hi-IN" : "en-IN";
  speechSynthesis.speak(words);
}
export const hush = () => { if ("speechSynthesis" in window) speechSynthesis.cancel(); };

export function useVoice(onHeard: (text: string) => void, onWords: (text: string) => void) {
  const supported = useSyncExternalStore(never, () => !!recognizer(), () => false);
  const [listening, setListening] = useState(false);
  const [problem, setProblem] = useState("");
  const active = useRef<Recognition | null>(null);
  useEffect(() => () => { active.current?.abort(); hush(); }, []);

  const toggle = useCallback(() => {
    if (active.current) return active.current.stop();
    const Speech = recognizer();
    if (!Speech) return;
    hush();
    const session = new Speech();
    session.lang = "en-IN"; // Understands Indian English and most Hinglish.
    session.interimResults = true;
    let final = "";
    session.onresult = (e) => {
      const heard = Array.from(e.results);
      final = heard.filter((r) => r.isFinal).map((r) => r[0].transcript).join(" ");
      onWords(heard.map((r) => r[0].transcript).join(" "));
    };
    session.onerror = (e) => { if (e.error !== "aborted") setProblem(PROBLEM[e.error] ?? "Voice stopped. Try again or type."); };
    session.onend = () => {
      active.current = null;
      setListening(false);
      if (final.trim()) onHeard(final.trim());
    };
    active.current = session;
    setProblem("");
    setListening(true);
    session.start();
  }, [onHeard, onWords]);
  return { supported, listening, problem, toggle };
}
