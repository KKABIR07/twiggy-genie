"use client";

import { useState } from "react";

/** Lets a guest add an email and password. Orders, cart and profile stay as they are. */
export function KeepOrders({ onKept, title = "Keep these orders", text = "You're here as a guest, so your orders are only in this browser. Add an email and password to see them anywhere.", action = "Keep my orders" }: {
  onKept: () => void; title?: string; text?: string; action?: string;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <section className="rounded-2xl border border-action/50 bg-surface p-5 sm:p-6">
      <h2 className="font-display text-2xl">{title}</h2>
      <p className="mt-1 text-ink-soft">{text}</p>
      <form className="mt-4 grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]" onSubmit={async (e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        setBusy(true);
        setError("");
        const res = await fetch("/api/auth/claim", { method: "POST", body: JSON.stringify({ email: form.get("email"), password: form.get("password") }) }).catch(() => null);
        if (res?.ok) onKept();
        else setError((await res?.json().catch(() => null))?.error?.message ?? "Can't reach Twiggy. Try again.");
        setBusy(false);
      }}>
        <label className="font-semibold">Email<input name="email" type="email" required autoComplete="email" className="input mt-1 font-normal" /></label>
        <label className="font-semibold">Password<input name="password" type="password" required minLength={8} autoComplete="new-password" className="input mt-1 font-normal" /></label>
        <button className="btn-main" disabled={busy}>{busy ? "Saving…" : action}</button>
      </form>
      {error && <p role="alert" className="mt-3 rounded-lg border border-nonveg px-4 py-2">{error}</p>}
    </section>
  );
}
