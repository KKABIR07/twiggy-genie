"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { Profile } from "@/lib/types";
import { KeepOrders } from "./KeepOrders";
import { LampArt } from "./LampArt";

const MCP_URL = "https://twiggy.masumkabirbiswas.com/mcp";
type Who = "checking" | "nobody" | "guest" | "account" | "unknown";

function Snippet({ label, text }: { label: string; text: string }) {
  const [note, setNote] = useState("");
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-3">
        <h3 className="font-semibold">{label}</h3>
        <span className="flex items-center gap-3"><span role="status" className="text-sm text-ink-soft">{note}</span>
          <button type="button" className="btn-quiet" aria-label={`Copy: ${label}`} onClick={() => void navigator.clipboard.writeText(text).then(() => setNote("Copied"), () => setNote("Select the text to copy it"))}>Copy</button></span>
      </div>
      <pre className="rounded-lg bg-field-deep p-4 text-sm break-all whitespace-pre-wrap select-all">{text}</pre>
    </div>
  );
}

/** Where people get a token for ordering from Claude, Cursor or another MCP client. Needs an account. */
export default function ConnectApp() {
  const [who, setWho] = useState<Who>("checking");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const load = useCallback(async () => {
    const res = await fetch("/api/twiggy/profile").catch(() => null);
    if (res?.status === 401) return setWho("nobody");
    if (!res?.ok) return setWho("unknown");
    setWho(((await res.json()) as Profile).guest ? "guest" : "account");
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state arrives after the fetch
    void load();
  }, [load]);

  const create = async () => {
    setBusy(true);
    setProblem("");
    const res = await fetch("/api/twiggy/mcp-token", { method: "POST" }).catch(() => null);
    if (res?.ok) setToken((await res.json()).token);
    else if (res?.status === 401) await load();
    else setProblem("That didn't work. Try again.");
    setBusy(false);
  };
  const shown = token || "YOUR_TOKEN";

  return (
    <div className="mx-auto max-w-3xl px-4 pb-16">
      <header className="flex items-center justify-between gap-2 py-4">
        <Link href="/" className="flex items-center gap-3 font-display text-xl"><LampArt className="w-10 text-action" /> <span className="max-sm:sr-only">Twiggy Genie</span></Link>
        <nav aria-label="Site" className="flex gap-1">
          <Link href="/orders" className="btn max-sm:px-3">Orders</Link>
          {who === "nobody" ? <Link href="/start?next=/connect&as=login" className="btn-quiet max-sm:px-3">Sign in</Link> : <Link href="/chat" className="btn-quiet max-sm:px-3">Dashboard</Link>}
        </nav>
      </header>
      <main className="grid gap-8">
        <div>
          <h1 className="mt-6 font-display text-4xl text-balance sm:text-5xl">Order from Claude, Cursor or any MCP client</h1>
          <p className="mt-3 text-lg text-ink-soft">Connect your assistant with your own token. Your diet, allergies and the two-step yes apply there too.</p>
        </div>
        <section aria-labelledby="token" className="rounded-2xl bg-surface p-5 sm:p-6">
          <h2 id="token" className="font-display text-2xl">1. Create your token</h2>
          {who === "nobody" && <p className="mt-2 text-lg">Sign in first. A token belongs to your account, so orders made with it show up in your orders.</p>}
          {who === "guest" && <p className="mt-2 text-lg">You are here as a guest, and a token needs an account. Add a password below. Your orders and cart stay.</p>}
          {who === "unknown" && <p role="alert" className="mt-2">Can&apos;t reach Twiggy. <button className="underline underline-offset-4" onClick={() => void load()}>Try again</button></p>}
          {who === "account" && !token && <p className="mt-2 text-ink-soft">It works for 90 days. Creating a new one turns off the old one.</p>}
          {token ? (
            <div className="mt-4 grid gap-3">
              <Snippet label="Your token" text={token} />
              <p className="text-ink-soft">Copy it now, because it is not shown again. Keep it private: whoever has it can order as you.</p>
            </div>
          ) : (
            <div className="mt-4 flex flex-wrap gap-3">
              <button className={who === "account" ? "btn-main" : "btn-quiet"} disabled={who !== "account" || busy} onClick={() => void create()}>{busy ? "Creating…" : "Create token"}</button>
              {who === "nobody" && <><Link href="/start?next=/connect&as=signup" className="btn-main">Create account</Link><Link href="/start?next=/connect&as=login" className="btn-quiet">Sign in</Link></>}
            </div>
          )}
          {problem && <p role="alert" className="mt-3 text-nonveg">{problem}</p>}
        </section>
        {who === "guest" && <KeepOrders title="Make it an account" text="Then you can create your token." action="Create account" onKept={() => void load()} />}
        <section aria-labelledby="setup" className="grid gap-6 rounded-2xl bg-surface p-5 sm:p-6">
          <h2 id="setup" className="font-display text-2xl">2. Add Twiggy to your assistant</h2>
          <Snippet label="Server address" text={MCP_URL} />
          <Snippet label="Claude Code" text={`claude mcp add --transport http twiggy ${MCP_URL} --header "Authorization: Bearer ${shown}"`} />
          <Snippet label="Cursor (.cursor/mcp.json)" text={JSON.stringify({ mcpServers: { twiggy: { url: MCP_URL, headers: { Authorization: `Bearer ${shown}` } } } }, null, 2)} />
          <p className="text-ink-soft">Then ask it something like &ldquo;Find me something spicy under ₹300 on Twiggy&rdquo;.</p>
        </section>
      </main>
    </div>
  );
}
