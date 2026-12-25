"use client";

import { useId, useState } from "react";
import { finishNotice } from "@/lib/notices";
import type { Feedback } from "@/lib/types";

const WORDS = ["", "Bad", "Not great", "Fine", "Good", "Excellent"];

/** One to five stars and an optional comment for a delivered order. Can be changed later. */
export function FeedbackForm({ orderId, link, given, onSaved }: { orderId: string; /** The secret from a delivered email, for someone who is not signed in. */ link?: string; given?: Feedback; onSaved?: (feedback: Feedback) => void }) {
  const name = useId();
  const [stars, setStars] = useState(given?.stars ?? 0);
  const [comment, setComment] = useState(given?.comment ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <form onSubmit={async (e) => {
      e.preventDefault();
      if (!stars) return setError("Choose from one to five stars first.");
      setBusy(true);
      setError("");
      const res = await fetch(link ? `/api/rate/${link}` : `/api/twiggy/orders/${orderId}/feedback`, { method: "POST", body: JSON.stringify({ stars, comment }) }).catch(() => null);
      const body = await res?.json().catch(() => null);
      setBusy(false);
      if (!res?.ok) return setError(body?.error?.message ?? "Can't reach Twiggy. Try again.");
      onSaved?.({ order_id: orderId, stars, comment: comment.trim() });
      finishNotice(orderId);
    }}>
      <fieldset>
        <legend className="font-semibold">How was it?</legend>
        <div className="-ml-2 flex items-center">
          {[1, 2, 3, 4, 5].map((n) => (
            <label key={n} className={`grid size-11 cursor-pointer place-items-center rounded-lg text-3xl leading-none has-focus-visible:outline-2 has-focus-visible:outline-action ${n <= stars ? "text-action" : "text-ink-soft"}`}>
              <input type="radio" name={name} value={n} checked={stars === n} onChange={() => { setStars(n); setError(""); }} className="sr-only" aria-label={`${n} ${n === 1 ? "star" : "stars"}, ${WORDS[n]}`} />
              <span aria-hidden>{n <= stars ? "★" : "☆"}</span>
            </label>
          ))}
          <span aria-hidden className="ml-2 text-ink-soft">{WORDS[stars]}</span>
        </div>
      </fieldset>
      <label className="mt-2 block font-semibold">Anything to add? <span className="font-normal text-ink-soft">Optional</span>
        <textarea value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} rows={2} className="input mt-1 py-2 font-normal" />
      </label>
      {error && <p role="alert" className="mt-2 text-nonveg">{error}</p>}
      <button className="btn-main mt-3" disabled={busy}>{busy ? "Sending…" : given ? "Update feedback" : "Send feedback"}</button>
    </form>
  );
}
