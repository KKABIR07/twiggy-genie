"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { HERO_DISHES, type HeroDishKey } from "./dishes";
import { onGenieRequest, requestGenie, type GenieRequest } from "./genieEvents";
import { MicIcon } from "./Icons";
import { Quiet } from "./Quiet";

const LampScene = dynamic(() => import("./LampScene"), { ssr: false });
const FrontGenie = dynamic(() => import("./FrontGenie"), { ssr: false });

let supported: boolean | undefined;
/** 3D is skipped for reduced motion, data saver, missing WebGL and low-memory devices. */
function can3d(): boolean {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  if (supported === undefined) {
    const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
    supported = (nav.deviceMemory ?? 8) >= 3 && !nav.connection?.saveData && !!document.createElement("canvas").getContext("webgl2");
  }
  return supported;
}
function watchMotion(notify: () => void) {
  const query = matchMedia("(prefers-reduced-motion: reduce)");
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
}

export function Hero() {
  const show3d = useSyncExternalStore(watchMotion, can3d, () => false);
  const [active, setActive] = useState<HeroDishKey | null>(null);
  const [ready, setReady] = useState(false);
  const [running, setRunning] = useState(true);
  const [text, setText] = useState("");
  const [hint, setHint] = useState(false);
  const [request, setRequest] = useState<{ id: number; what: GenieRequest } | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const talk = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const onReady = useCallback(() => setReady(true), []);

  useEffect(() => onGenieRequest((what) => {
    setRequest((r) => ({ id: (r?.id ?? 0) + 1, what }));
    talk.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }), []);
  useEffect(() => {
    if (!stage.current) return;
    const observer = new IntersectionObserver(([entry]) => setRunning(entry.isIntersecting));
    observer.observe(stage.current);
    return () => observer.disconnect();
  }, []);

  const ask = (question: string) => {
    if (question.trim()) return requestGenie({ kind: "ask", text: question.trim() });
    setHint(true);
    input.current?.focus();
  };

  return (
    <section className="mx-auto grid max-w-[90rem] items-center gap-x-6 px-5 pb-14 sm:px-8 lg:min-h-[calc(100dvh-5rem)] lg:grid-cols-[1fr_1.25fr]">
      <div ref={stage} className="relative h-[44dvh] min-h-80 lg:order-2 lg:h-[82dvh]" data-testid="stage">
        {/* The same scene as a picture: shown while the models load, and instead of them when 3D is off. */}
        <Image src="/scene/still.webp" alt="A brass lamp with a dosa, biryani, gulab jamun and paneer floating above it" fill priority unoptimized
          className={`object-contain transition-opacity duration-700 ${show3d && ready ? "opacity-0" : ""}`} />
        {show3d && <div className={`absolute inset-0 transition-opacity duration-700 ${ready ? "" : "opacity-0"}`}>
          <Quiet><LampScene active={active} setActive={setActive} onPick={ask} onRub={() => requestGenie({ kind: "talk" })} onReady={onReady} running={running} /></Quiet>
        </div>}
      </div>
      <div ref={talk} className="min-w-0">
        {request ? <FrontGenie request={request} /> : (
          <>
            <h1 className="font-display text-[clamp(2.7rem,5.6vw,5.2rem)] leading-[1.04] text-balance">Dinner, exactly as you asked.</h1>
            <p className="mt-6 max-w-lg text-lg text-ink-soft sm:text-xl">
              Tell Genie what you feel like. It finds a dish that fits your diet, allergies and budget, and orders only when you say yes.
            </p>
            <form onSubmit={(e) => { e.preventDefault(); ask(text); }} className="mt-8 flex max-w-xl gap-2 max-sm:flex-col rounded-xl border border-line bg-field-deep/80 p-2 backdrop-blur focus-within:border-action">
              <label htmlFor="ask" className="sr-only">What do you feel like eating?</label>
              <input id="ask" ref={input} value={text} onChange={(e) => { setText(e.target.value); setHint(false); }} maxLength={500} autoComplete="off" aria-describedby="ask-hint"
                placeholder="Spicy, under ₹300, no peanuts" className="min-w-0 flex-1 bg-transparent px-3 text-lg outline-none max-sm:min-h-11 max-sm:px-2 max-sm:text-base placeholder:text-ink-soft" />
              <button className="btn-main">Ask Genie</button>
            </form>
            <div className="mt-3 flex max-w-xl flex-wrap items-center gap-x-4 gap-y-2">
              <button type="button" className="btn-quiet gap-2" onClick={() => requestGenie({ kind: "talk" })}><MicIcon /> Or just say it</button>
              <button type="button" className="btn-quiet" onClick={() => ask("Show me the menu")}>See the menu</button>
              <span id="ask-hint" role="status" className="text-action">{hint && "Type a dish, a mood or a budget first."}</span>
            </div>
            <ul className="mt-6 flex max-w-xl flex-wrap gap-x-6 gap-y-1" aria-label="Ideas">
              {HERO_DISHES.map((dish) => (
                <li key={dish.key}>
                  <button className={`min-h-11 border-b text-left transition-colors ${active === dish.key ? "border-action text-action" : "border-line text-ink-soft hover:border-action hover:text-action"}`}
                    onPointerEnter={() => setActive(dish.key)} onPointerLeave={() => setActive(null)}
                    onFocus={() => setActive(dish.key)} onBlur={() => setActive(null)} onClick={() => ask(dish.ask)}>
                    {dish.ask}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
