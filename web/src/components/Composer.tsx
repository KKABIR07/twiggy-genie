"use client";

import { useState, type RefObject } from "react";
import { speaker } from "@/lib/speaker";
import { MicIcon, SoundIcon } from "./Icons";
import type { Genie } from "./useGenie";

const HINT = { idle: "Tell Genie what you'd like", listening: "Listening…", understanding: "Writing that down…" };
const square = "grid size-11 shrink-0 place-items-center rounded-lg border transition-colors";

/** Type or talk to Genie, and choose whether it answers aloud. */
export function Composer({ genie, input }: { genie: Genie; input: RefObject<HTMLTextAreaElement | null> }) {
  const [text, setText] = useState("");
  const { busy, voice, talkBack, speaking } = genie;
  const submit = () => {
    if (busy || !text.trim()) return;
    speaker.unlock();
    genie.send(text);
    setText("");
  };
  return (
    <div>
      {voice.problem && <p role="alert" className="mb-2 text-sm">{voice.problem}</p>}
      <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="flex items-end gap-2 rounded-xl border border-line bg-field-deep p-2 focus-within:border-action">
        <label htmlFor="message" className="sr-only">Message Genie</label>
        <textarea id="message" ref={input} rows={1} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }}
          placeholder={HINT[voice.state]} className="field-sizing-content max-h-40 min-h-11 min-w-0 flex-1 resize-none bg-transparent px-3 py-2 text-lg outline-none placeholder:text-ink-soft" />
        <button type="button" aria-pressed={talkBack} aria-label="Genie answers aloud" title={talkBack ? "Genie answers aloud" : "Genie answers silently"} onClick={() => genie.setTalkBack(!talkBack)}
          className={`${square} ${talkBack ? "border-action text-action" : "border-line text-ink-soft"} ${speaking ? "animate-pulse" : ""}`}><SoundIcon on={talkBack} /></button>
        {voice.supported && !busy && (
          <button type="button" onClick={() => { speaker.unlock(); void voice.toggle(); }} disabled={voice.state === "understanding"} aria-pressed={voice.state === "listening"}
            aria-label={voice.state === "listening" ? "Stop listening" : "Talk to Genie"}
            className={`${square} ${voice.state !== "idle" ? "animate-pulse border-action bg-action text-action-ink" : "border-line"}`}><MicIcon /></button>
        )}
        {busy ? <button type="button" className="btn-quiet" onClick={genie.stop}>Stop</button> : <button className="btn-main" disabled={!text.trim()}>Send</button>}
      </form>
    </div>
  );
}
