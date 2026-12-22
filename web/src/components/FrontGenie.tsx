"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Composer } from "./Composer";
import { Conversation } from "./Conversation";
import type { GenieRequest } from "./genieEvents";
import { ProfileFields, readProfile } from "./ProfileFields";
import { useGenie } from "./useGenie";

/** The conversation on the front page. Newcomers answer one short question first. */
export default function FrontGenie({ request }: { request: { id: number; what: GenieRequest } }) {
  const genie = useGenie();
  const { session, busy } = genie;
  const input = useRef<HTMLTextAreaElement>(null);
  const handled = useRef(0);
  const [problem, setProblem] = useState("");
  const [joining, setJoining] = useState(false);

  const act = useRef<(what: GenieRequest) => void>(() => {});
  useEffect(() => {
    act.current = (what) => (what.kind === "ask" ? genie.send(what.text) : void genie.voice.toggle());
  });
  useEffect(() => {
    if (session !== "ready" || busy || handled.current === request.id) return;
    handled.current = request.id;
    act.current(request.what);
  }, [session, busy, request]);

  return (
    <section aria-label="Genie" data-testid="front-genie" className="flex h-[70dvh] max-h-[44rem] min-h-96 flex-col rounded-2xl border border-line bg-field-deep/90 p-4 shadow-2xl backdrop-blur sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-3 border-b border-line pb-3">
        <h2 className="font-display text-xl">Genie</h2>
        {session === "ready" && <Link href="/chat" className="text-sm text-action underline underline-offset-4">Full view with cart</Link>}
      </div>
      {session === "none" ? (
        <form className="grid gap-5 overflow-y-auto pr-1" onSubmit={async (e) => {
          e.preventDefault();
          setJoining(true);
          setProblem("");
          const res = await fetch("/api/auth/guest", { method: "POST", body: JSON.stringify(readProfile(new FormData(e.currentTarget))) }).catch(() => null);
          if (res?.ok) await genie.refresh();
          else setProblem((await res?.json().catch(() => null))?.error?.message ?? "Can't reach Twiggy. Try again.");
          setJoining(false);
        }}>
          {request.what.kind === "ask" && <p className="ml-auto max-w-[85%] rounded-2xl rounded-br-sm bg-raised px-4 py-2.5 text-lg">{request.what.text}</p>}
          <p className="text-lg">On it. First, so I never suggest the wrong dish:</p>
          <ProfileFields />
          {problem && <p role="alert" className="rounded-lg border border-nonveg px-4 py-2">{problem}</p>}
          <button className="btn-main" disabled={joining}>{joining ? "One moment…" : request.what.kind === "ask" ? "Find my food" : "Start talking"}</button>
        </form>
      ) : (
        <>
          <Conversation genie={genie} onChange={() => input.current?.focus()} className="min-h-0 flex-1 pr-1"
            empty={<p className="text-lg text-ink-soft">{session === "checking" ? "One moment…" : "Go ahead, I'm listening."}</p>} />
          <Composer genie={genie} input={input} />
        </>
      )}
    </section>
  );
}
