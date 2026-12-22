"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ProfileFields, readProfile } from "./ProfileFields";

type Mode = "guest" | "signup" | "login";
const TABS: [Mode, string][] = [["guest", "Try as guest"], ["signup", "Create account"], ["login", "Sign in"]];
const ACTION: Record<Mode, string> = { guest: "Start ordering", signup: "Create account", login: "Sign in" };

export function StartForm() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("guest");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const account = { email: form.get("email"), password: form.get("password") };
    const body = mode === "login" ? account : mode === "guest" ? readProfile(form) : { ...account, ...readProfile(form) };
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/auth/${mode}`, { method: "POST", body: JSON.stringify(body) });
      if (res.ok) return router.push("/chat");
      setError((await res.json()).error?.message ?? "That didn't work. Try again.");
    } catch {
      setError("Can't reach Twiggy. Check your connection and try again.");
    }
    setBusy(false);
  }

  return (
    <form onSubmit={submit} className="grid gap-6">
      <div className="grid grid-cols-3 gap-1 rounded-full bg-steel p-1">
        {TABS.map(([value, label]) => (
          <button key={value} type="button" aria-pressed={mode === value} onClick={() => { setMode(value); setError(""); }}
            className={`min-h-11 rounded-full px-2 text-sm font-semibold sm:text-base ${mode === value ? "bg-ink text-field" : ""}`}>{label}</button>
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
      {mode !== "login" && <ProfileFields />}
      {mode === "signup" && (
        <label className="font-semibold">Delivery address<input name="address_line" maxLength={200} autoComplete="street-address" placeholder="Flat, street, area" className="input mt-1 font-normal" /></label>
      )}
      {error && <p role="alert" className="rounded-xl border-2 border-action px-4 py-2">{error}</p>}
      <button disabled={busy} className="btn-main text-lg">{busy ? "One moment…" : ACTION[mode]}</button>
    </form>
  );
}
