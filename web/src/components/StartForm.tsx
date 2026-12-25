"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ContactFields, readContact } from "./ContactFields";
import { ProfileFields, readProfile } from "./ProfileFields";

type Mode = "guest" | "signup" | "login";
const TABS: [Mode, string][] = [["guest", "Try as guest"], ["signup", "Create account"], ["login", "Sign in"]];
const ACTION: Record<Mode, string> = { guest: "Start ordering", signup: "Create account", login: "Sign in" };

/** Guest, new account or sign in. Without `onDone` it opens the chat, or the page that sent the visitor here. */
export function StartForm({ onDone, guestAction = ACTION.guest }: { onDone?: () => void | Promise<void>; guestAction?: string }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("guest");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // A page that needs an account links straight to the right tab. Read afterwards, because this page is prerendered.
  useEffect(() => {
    const as = new URLSearchParams(location.search).get("as");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address is only known in the browser
    if (as === "signup" || as === "login") setMode(as);
  }, []);

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const account = { email: form.get("email"), password: form.get("password") };
    const body = mode === "login" ? account : mode === "guest" ? { ...readContact(form), ...readProfile(form) } : { ...account, phone: form.get("phone"), ...readProfile(form) };
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/auth/${mode}`, { method: "POST", body: JSON.stringify(body) });
      if (res.ok) {
        if (onDone) return await onDone();
        const next = new URLSearchParams(location.search).get("next");
        return router.push(next === "/orders" || next === "/connect" ? next : "/chat");
      }
      setError((await res.json()).error?.message ?? "That didn't work. Try again.");
    } catch {
      setError("Can't reach Twiggy. Check your connection and try again.");
    }
    setBusy(false);
  }

  return (
    <form onSubmit={submit} className="grid gap-6">
      <div className="grid grid-cols-3 gap-1 rounded-lg bg-field-deep p-1">
        {TABS.map(([value, label]) => (
          <button key={value} type="button" aria-pressed={mode === value} onClick={() => { setMode(value); setError(""); }}
            className={`min-h-11 rounded-md px-2 text-sm font-semibold sm:text-base ${mode === value ? "bg-raised text-ink" : ""}`}>{label}</button>
        ))}
      </div>
      {mode !== "guest" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="font-semibold">Email<input name="email" type="email" required autoComplete="email" className="input mt-1 font-normal" /></label>
          <label className="font-semibold">Password
            <input name="password" type="password" required minLength={mode === "signup" ? 8 : 1} autoComplete={mode === "signup" ? "new-password" : "current-password"} className="input mt-1 font-normal" />
          </label>
        </div>
      )}
      {mode !== "login" && <ContactFields key={mode} email={mode === "guest"} />}
      {mode !== "login" && <ProfileFields />}
      {mode === "signup" && (
        <label className="font-semibold">Delivery address<input name="address_line" maxLength={200} autoComplete="street-address" placeholder="Flat, street, area" className="input mt-1 font-normal" /></label>
      )}
      {error && <p role="alert" className="rounded-lg border border-nonveg px-4 py-2">{error}</p>}
      <button disabled={busy} className="btn-main text-lg">{busy ? "One moment…" : mode === "guest" ? guestAction : ACTION[mode]}</button>
    </form>
  );
}
