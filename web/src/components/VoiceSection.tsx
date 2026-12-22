"use client";

import { requestGenie } from "./genieEvents";
import { MicIcon } from "./Icons";

const SAY = ["“Something spicy under three hundred, no peanuts.”", "“Bhai, kuch meetha khilao.”", "“Make it two.”", "“Haan, order kar do.”", "“একটা মশলা ডোসা দাও।”"];

export function VoiceSection() {
  return (
    <section className="mx-auto grid max-w-[90rem] items-center gap-12 px-5 pb-20 sm:px-8 md:grid-cols-[1fr_auto] lg:pb-28">
      <div>
        <h2 className="max-w-2xl font-display text-4xl text-balance sm:text-5xl">Hands full? Talk to Genie, and it talks back.</h2>
        <p className="mt-5 max-w-lg text-lg text-ink-soft">Speak English, Hindi or Bengali, or mix them. Genie answers aloud, then listens for your reply.</p>
        <ul className="mt-8 grid gap-3 font-display text-xl sm:text-2xl">{SAY.map((line) => <li key={line}>{line}</li>)}</ul>
      </div>
      <button onClick={() => requestGenie({ kind: "talk" })}
        className="group mx-auto grid size-56 place-items-center rounded-full border border-action/40 p-4 transition-colors hover:border-action sm:size-64">
        <span className="grid size-full place-content-center justify-items-center gap-3 rounded-full bg-action text-action-ink transition-transform duration-300 group-hover:scale-[1.03]">
          <MicIcon className="size-14" /><span className="text-lg font-semibold">Start talking</span>
        </span>
      </button>
    </section>
  );
}
