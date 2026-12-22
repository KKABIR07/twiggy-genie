"use client";

import { useState } from "react";

/** Creates the group link and offers the phone's share sheet, or copies the link. */
export function ShareCart({ onShared }: { onShared: () => void }) {
  const [link, setLink] = useState("");
  const [note, setNote] = useState("");
  async function share() {
    const res = await fetch("/api/twiggy/group", { method: "POST" }).catch(() => null);
    const body = await res?.json().catch(() => null);
    if (!res?.ok) return setNote(body?.error?.message ?? "Couldn't create the link. Try again.");
    const url = `${location.origin}/g/${body.code}`;
    setLink(url);
    onShared();
    try {
      if (navigator.share && matchMedia("(pointer: coarse)").matches) await navigator.share({ title: "Add your dishes", url });
      else await navigator.clipboard.writeText(url);
      setNote("Link ready to send. It works for 3 hours.");
    } catch {
      setNote("Copy this link and send it. It works for 3 hours.");
    }
  }
  return (
    <div className="mt-4">
      <button className="btn-quiet w-full" onClick={() => void share()}>{link ? "Make a new link" : "Order with friends"}</button>
      {link && <a href={link} target="_blank" className="mt-2 block text-sm break-all underline" data-testid="group-link">{link}</a>}
      {note && <p role="status" className="mt-1 text-sm text-ink-soft">{note}</p>}
    </div>
  );
}
