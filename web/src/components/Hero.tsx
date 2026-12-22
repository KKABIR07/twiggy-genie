"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { HERO_DISHES, type HeroDishKey } from "./dishes";
import { LampArt } from "./LampArt";

const LampScene = dynamic(() => import("./LampScene"), { ssr: false, loading: () => <StillLamp /> });
export const FIRST_ASK = "genie:first";

function StillLamp() {
  return <div className="grid h-full place-items-center"><LampArt className="w-2/3 max-w-sm" /></div>;
}

let supported: boolean | undefined;
/** 3D is skipped for reduced motion, data saver, missing WebGL and low-memory devices. */
function can3d(): boolean {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  if (supported === undefined) {
    const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
    supported = (nav.deviceMemory ?? 8) >= 3 && !nav.connection?.saveData &&
      !!document.createElement("canvas").getContext("webgl2");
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
  const [running, setRunning] = useState(true);
  const [text, setText] = useState("");
  const stage = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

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
    <section className="mx-auto grid max-w-7xl items-center gap-x-8 px-5 pb-12 lg:min-h-[calc(100dvh-5rem)] lg:grid-cols-[1fr_1.15fr]">
      <div ref={stage} className="h-[46dvh] min-h-80 lg:order-2 lg:h-[80dvh]" data-testid="stage">
        {show3d ? <LampScene active={active} setActive={setActive} onPick={ask} onRub={() => input.current?.focus()} running={running} /> : <StillLamp />}
      </div>
      <div>
        <h1 className="font-display text-[clamp(2.9rem,7vw,5.6rem)] leading-[0.95] text-balance">Your dinner is my command.</h1>
        <p className="mt-5 max-w-md text-xl">
          Say what you feel like. Genie finds a dish that fits your diet, allergies and budget, and orders only when you say yes.
        </p>
        <form onSubmit={(e) => { e.preventDefault(); ask(text); }} className="mt-7 flex max-w-xl gap-2 rounded-full bg-surface p-1.5 shadow-[0_6px_0_var(--ink)]">
          <label htmlFor="ask" className="sr-only">What do you feel like eating?</label>
          <input id="ask" ref={input} value={text} onChange={(e) => setText(e.target.value)} maxLength={500} autoComplete="off"
            placeholder="Spicy, under ₹300, no peanuts" className="min-w-0 flex-1 rounded-full bg-transparent px-4 text-lg placeholder:text-ink-soft" />
          <button className="btn-main">Ask Genie</button>
        </form>
        <ul className="mt-6 flex flex-wrap gap-2" aria-label="Ideas">
          {HERO_DISHES.map((dish) => (
            <li key={dish.key}>
              <button className={`btn-quiet text-sm ${active === dish.key ? "border-ink bg-ink text-field" : ""}`}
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
