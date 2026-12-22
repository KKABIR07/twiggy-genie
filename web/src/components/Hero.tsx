"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Quiet } from "./Quiet";
import { HERO_DISHES, type HeroDishKey } from "./dishes";

const LampScene = dynamic(() => import("./LampScene"), { ssr: false });
export const FIRST_ASK = "genie:first";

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
  const router = useRouter();
  const show3d = useSyncExternalStore(watchMotion, can3d, () => false);
  const [active, setActive] = useState<HeroDishKey | null>(null);
  const [ready, setReady] = useState(false);
  const [running, setRunning] = useState(true);
  const [text, setText] = useState("");
  const stage = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const onReady = useCallback(() => setReady(true), []);

  useEffect(() => {
    if (!stage.current) return;
    const observer = new IntersectionObserver(([entry]) => setRunning(entry.isIntersecting));
    observer.observe(stage.current);
    return () => observer.disconnect();
  }, []);

  const ask = (question: string) => {
    if (!question.trim()) return input.current?.focus();
    sessionStorage.setItem(FIRST_ASK, question.trim());
    router.push("/chat");
  };

  return (
    <section className="mx-auto grid max-w-[90rem] items-center gap-x-6 px-5 pb-14 sm:px-8 lg:min-h-[calc(100dvh-5rem)] lg:grid-cols-[1fr_1.25fr]">
      <div ref={stage} className="relative h-[44dvh] min-h-80 lg:order-2 lg:h-[82dvh]" data-testid="stage">
        {/* The same scene as a picture: shown while the models load, and instead of them when 3D is off. */}
        <Image src="/scene/still.webp" alt="A brass lamp with a dosa, biryani, gulab jamun and paneer floating above it" fill priority unoptimized
          className={`object-contain transition-opacity duration-700 ${show3d && ready ? "opacity-0" : ""}`} />
        {show3d && <div className={`absolute inset-0 transition-opacity duration-700 ${ready ? "" : "opacity-0"}`}>
          <Quiet><LampScene active={active} setActive={setActive} onPick={ask} onRub={() => input.current?.focus()} onReady={onReady} running={running} /></Quiet>
        </div>}
      </div>
      <div>
        <h1 className="font-display text-[clamp(2.7rem,5.6vw,5.2rem)] leading-[1.04] text-balance">Dinner, exactly as you asked.</h1>
        <p className="mt-6 max-w-lg text-lg text-ink-soft sm:text-xl">
          Tell Genie what you feel like. It finds a dish that fits your diet, allergies and budget, and orders only when you say yes.
        </p>
        <form onSubmit={(e) => { e.preventDefault(); ask(text); }} className="mt-8 flex max-w-xl gap-2 rounded-xl border border-line bg-field-deep/80 p-2 backdrop-blur focus-within:border-action">
          <label htmlFor="ask" className="sr-only">What do you feel like eating?</label>
          <input id="ask" ref={input} value={text} onChange={(e) => setText(e.target.value)} maxLength={500} autoComplete="off"
            placeholder="Spicy, under ₹300, no peanuts" className="min-w-0 flex-1 bg-transparent px-3 text-lg outline-none placeholder:text-ink-soft" />
          <button className="btn-main">Ask Genie</button>
        </form>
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
      </div>
    </section>
  );
}
