"use client";

import { useEffect, useRef, useState } from "react";
import type { Contact, Profile } from "@/lib/types";
import { ContactFields, readContact, saveContact } from "./ContactFields";
import { ProfileFields, readProfile } from "./ProfileFields";

const MCP_URL = "https://twiggy.masumkabirbiswas.com/mcp";

export function ProfileDialog({ profile, contact, onClose, onSaved, onSignOut }: { profile: Profile; contact: Contact | null; onClose: () => void; onSaved: () => void; onSignOut: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [message, setMessage] = useState("");
  const [token, setToken] = useState("");
  useEffect(() => dialog.current?.showModal(), []);

  async function call(path: string, method: string, body?: unknown) {
    const res = await fetch(`/api/twiggy/${path}`, { method, body: body ? JSON.stringify(body) : undefined });
    if (res.ok) return res.json();
    setMessage(res.status === 401 ? "Guests can't do this. Create an account first." : ((await res.json()).error?.message ?? "That didn't work. Try again."));
    return null;
  }

  return (
    <dialog ref={dialog} onClose={onClose} className="m-auto w-[min(36rem,calc(100vw-2rem))] rounded-2xl border border-line bg-surface p-6 text-ink backdrop:bg-black/50">
      <div className="mb-5 flex items-center justify-between">
        <h2 className="font-display text-3xl">Profile</h2>
        <span className="flex gap-2"><button className="btn-quiet sm:hidden" onClick={onSignOut}>Sign out</button><button className="btn-quiet" onClick={() => dialog.current?.close()}>Close</button></span>
      </div>
      <form className="grid gap-5" onSubmit={async (e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const wanted = readProfile(form, profile.allergens);
        const reach = readContact(form);
        if (reach.email !== contact?.email || reach.phone !== contact?.phone) {
          const problem = await saveContact(reach);
          if (problem) return setMessage(problem);
        }
        const res = await fetch("/api/twiggy/profile", { method: "PUT", body: JSON.stringify(wanted) });
        if (!res.ok) return setMessage((await res.json()).error?.message ?? "That didn't work. Try again.");
        onSaved();
        dialog.current?.close();
      }}>
        <ProfileFields profile={profile} />
        <label className="font-semibold">Delivery address<input name="address_line" maxLength={200} defaultValue={profile.address_line} className="input mt-1 font-normal" /></label>
        <ContactFields contact={contact} />
        <button className="btn-main">Save profile</button>
      </form>
      <hr className="my-6 border-line" />
      <h3 className="text-lg font-bold">Order from another assistant</h3>
      <p className="text-ink-soft">Connect Claude, Cursor or any MCP client to <code className="break-all">{MCP_URL}</code> with this token. Creating a new one turns off the old one.</p>
      {token ? <code className="mt-3 block rounded-lg bg-field-deep p-3 text-sm break-all select-all">{token}</code> : (
        <button className="btn-quiet mt-3" onClick={async () => { const made = await call("mcp-token", "POST"); if (made) setToken(made.token); }}>Create token</button>
      )}
      {message && <p role="alert" className="mt-4 rounded-lg border border-nonveg px-4 py-2">{message}</p>}
    </dialog>
  );
}
