"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { Composer } from "./Composer";
import { ContactForm } from "./ContactFields";
import { Conversation } from "./Conversation";
import { focusGenie } from "./focus";
import type { GenieRequest } from "./genieEvents";
import { StartForm } from "./StartForm";
import { useGenie } from "./useGenie";

/** The conversation on the front page. Visitors who are not signed in choose how to continue first. */
export default function FrontGenie({ request }: { request: { id: number; what: GenieRequest } }) {
  const genie = useGenie();
  const { session, busy } = genie;
  const input = useRef<HTMLTextAreaElement>(null);
  const handled = useRef(0);

  const act = useRef<(what: GenieRequest) => void>(() => {});
  useEffect(() => {
    act.current = (what) => (what.kind === "ask" ? genie.send(what.text) : void genie.voice.toggle());
  });
  useEffect(() => {
    if (session !== "ready" || busy || handled.current === request.id) return;
    handled.current = request.id;
    act.current(request.what);
  }, [session, busy, request]);

  // The button that was pressed is gone, and signing in replaces the form, so focus has to follow.
  const heading = useRef<HTMLHeadingElement>(null);
  const focused = useRef("");
  useEffect(() => {
    const now = `${request.id} ${session}`;
    if (focused.current === now) return;
    focused.current = now;
    if (session === "none" || session === "contact") heading.current?.focus({ preventScroll: true });
    else focusGenie(input.current);
  }, [request, session]);

  const link = "whitespace-nowrap underline underline-offset-4";
  return (
    <section aria-label="Genie" data-testid="front-genie" data-genie className="flex h-[70dvh] max-h-[44rem] min-h-96 flex-col rounded-2xl border border-line bg-field-deep/90 p-4 shadow-2xl backdrop-blur sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-3 border-b border-line pb-3">
        <h2 className="font-display text-xl">Genie</h2>
        {session === "ready" && (
          <span className="flex flex-wrap justify-end gap-x-4 gap-y-1 text-sm text-action">
            {genie.messages.length > 0 && <button className={`${link} disabled:opacity-50`} disabled={busy} onClick={() => { genie.clear(); focusGenie(input.current); }}>New chat</button>}
            <Link href="/orders" className={link}>Your orders</Link>
            <Link href="/chat" className={link}>Full view<span className="max-sm:sr-only"> with cart</span></Link>
          </span>
        )}
      </div>
      {session === "none" ? (
        <div className="overflow-y-auto pr-1">
          {request.what.kind === "ask" && <p className="mb-4 ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-raised px-4 py-2.5 text-lg">{request.what.text}</p>}
          <h3 ref={heading} tabIndex={-1} className="font-display text-2xl outline-none">How would you like to order?</h3>
          <p className="mt-1 mb-5 text-ink-soft">Go as a guest, or use an account to keep your orders. {request.what.kind === "ask" ? "Genie starts on your request right after." : "Then just start talking."}</p>
          <StartForm onDone={async () => { await genie.refresh(); }} guestAction={request.what.kind === "ask" ? "Find my food" : "Start talking"} />
        </div>
      ) : session === "contact" ? (
        <div className="overflow-y-auto pr-1">
          <h3 ref={heading} tabIndex={-1} className="font-display text-2xl outline-none">Where should we send order updates?</h3>
          <p className="mt-1 mb-5 text-ink-soft">We now need an email and phone number before you order.</p>
          <ContactForm onSaved={async () => { await genie.refresh(); }} />
        </div>
      ) : (
        <>
          <Conversation genie={genie} input={input} className="min-h-0 flex-1 pr-1"
            empty={<p className="text-lg text-ink-soft">{session === "checking" ? "One moment…" : "Go ahead, I'm listening."}</p>} />
          <Composer genie={genie} input={input} />
        </>
      )}
    </section>
  );
}
