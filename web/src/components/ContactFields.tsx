"use client";

import { useState } from "react";
import type { Contact } from "@/lib/types";

const MAX_PHONE = 24;

/** Where order updates go. `email` is left out for a new account, which has asked for it already. */
export function ContactFields({ contact, email = true }: { contact?: Contact | null; email?: boolean }) {
  return (
    <div>
      <div className="grid gap-4 sm:grid-cols-2">
        {email && <label className="font-semibold">Email<input name="email" type="email" required maxLength={254} autoComplete="email" defaultValue={contact?.email} className="input mt-1 font-normal" /></label>}
        <label className="font-semibold">Phone<input name="phone" type="tel" required maxLength={MAX_PHONE} autoComplete="tel" placeholder="98765 43210" defaultValue={contact?.phone} className="input mt-1 font-normal" /></label>
      </div>
      <p className="mt-2 text-sm text-ink-soft">We email you when an order is placed and when it is delivered. Your phone number is kept with the order.</p>
    </div>
  );
}

export const readContact = (form: FormData): Contact => ({ email: String(form.get("email") ?? ""), phone: String(form.get("phone") ?? "") });

/** Saves the contact and returns what went wrong, or null. */
export async function saveContact(contact: Contact): Promise<string | null> {
  const res = await fetch("/api/twiggy/contact", { method: "PUT", body: JSON.stringify(contact) }).catch(() => null);
  if (res?.ok) return null;
  return (await res?.json().catch(() => null))?.error?.message ?? "Can't reach Twiggy. Check your connection and try again.";
}

/** For people who joined before we asked for this. */
export function ContactForm({ onSaved }: { onSaved: () => void | Promise<void> }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form className="grid gap-5" onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true);
      const problem = await saveContact(readContact(new FormData(e.currentTarget)));
      setError(problem ?? "");
      if (!problem) await onSaved();
      setBusy(false);
    }}>
      <ContactFields />
      {error && <p role="alert" className="rounded-lg border border-nonveg px-4 py-2">{error}</p>}
      <button className="btn-main" disabled={busy}>{busy ? "Saving…" : "Save and continue"}</button>
    </form>
  );
}
