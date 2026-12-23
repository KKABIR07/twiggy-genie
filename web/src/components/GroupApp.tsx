"use client";

import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { Cart, Dish } from "@/lib/types";
import { DishPhoto } from "./DishPhoto";
import { LampArt } from "./LampArt";
import { ALLERGENS, chip } from "./ProfileFields";
import { VegMark } from "./VegMark";

type Group = { restaurant: string | null; items: Cart["items"]; total: number; menu: Dish[]; added: { friend: string; dish: string; quantity: number }[] };
const OFFLINE = "Can't reach Twiggy. Check your connection.";
const NAME = "genie:friend";

export default function GroupApp() {
  const { code } = useParams<{ code: string }>();
  const [group, setGroup] = useState<Group | null>(null);
  const [name, setName] = useState(() => sessionStorage.getItem(NAME) ?? "");
  const [joined, setJoined] = useState(() => !!sessionStorage.getItem(NAME));
  const [avoid, setAvoid] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState("");

  const call = useCallback(async (body?: unknown) => {
    try {
      const res = await fetch(`/api/group/${code}`, body ? { method: "POST", body: JSON.stringify(body) } : undefined);
      const reply = await res.json();
      if (res.ok) {
        setGroup(reply);
        setMessage((m) => (m === OFFLINE ? "" : m));
        return true;
      }
      if (res.status === 404 && !body) setGroup(null);
      setMessage(reply.error?.message ?? "That didn't work. Try again.");
    } catch {
      setMessage(OFFLINE);
    }
    return false;
  }, [code]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state arrives after the fetch
    void call();
    const timer = setInterval(() => { if (!document.hidden) void call(); }, 4000);
    return () => clearInterval(timer);
  }, [call]);

  const dishes = group?.menu.filter((d) => !d.allergens.some((a) => avoid.includes(a))) ?? [];
  return (
    <div className="mx-auto max-w-6xl px-4 pb-16">
      <header className="flex items-center gap-2 py-4 font-display text-xl"><LampArt className="w-10 text-action" /> Twiggy Genie</header>
      <main>
        <h1 className="font-display text-4xl text-balance sm:text-5xl">{group?.restaurant ? `Add your dishes from ${group.restaurant}` : "Group order"}</h1>
        {message && <p role="alert" className="mt-4 rounded-lg border border-nonveg px-4 py-2">{message}</p>}
        {group && !group.restaurant && <p className="mt-4 text-lg">This cart is empty. The order may already be placed. Ask your friend.</p>}
        {group?.restaurant && (!joined ? (
          <form className="mt-8 grid max-w-md gap-5" onSubmit={(e) => { e.preventDefault(); sessionStorage.setItem(NAME, name.trim()); setJoined(!!name.trim()); }}>
            <label className="font-semibold">Your name<input required maxLength={30} value={name} onChange={(e) => setName(e.target.value)} autoComplete="given-name" className="input mt-1 font-normal" /></label>
            <button className="btn-main">See the menu</button>
          </form>
        ) : (
          <div className="mt-6 grid items-start gap-6 lg:grid-cols-[1fr_20rem]">
            <div>
              <fieldset>
                <legend className="mb-2 font-semibold">Hide dishes with</legend>
                <div className="flex flex-wrap gap-2">{ALLERGENS.map(([value, label]) => (
                  <label key={value} className={chip}><input type="checkbox" className="sr-only" checked={avoid.includes(value)} onChange={(e) => setAvoid((a) => e.target.checked ? [...a, value] : a.filter((x) => x !== value))} />{label}</label>
                ))}</div>
              </fieldset>
              <ul className="mt-5 grid gap-3 sm:grid-cols-2">
                {dishes.map((d) => (
                  <li key={d.id} className="flex flex-col overflow-hidden rounded-xl bg-surface">
                    <DishPhoto name={d.name} className="aspect-3/2 w-full" />
                    <div className="flex flex-1 flex-col p-4">
                    <p className="flex items-start gap-2 font-semibold"><VegMark type={d.veg_type} />{d.name}</p>
                    <p className="mt-1 flex-1 text-sm text-ink-soft">Spice {d.spice_level} of 5. {d.allergens.length ? `Contains ${d.allergens.join(", ").replaceAll("_", " ")}.` : "No listed allergens."}</p>
                    <div className="mt-2 flex items-center justify-between"><b className="text-lg">₹{d.price}</b>
                      <button className="btn-quiet" disabled={!!busy} aria-label={`Add ${d.name}, ₹${d.price}`} onClick={async () => {
                        setBusy(d.id); setMessage("");
                        await call({ friend: name.trim(), dish_id: d.id, exclude_allergens: avoid });
                        setBusy("");
                      }}>{busy === d.id ? "Adding…" : "Add"}</button></div>
                    </div>
                  </li>
                ))}
              </ul>
              {dishes.length === 0 && <p className="mt-4">No dishes left. Clear one of the filters above.</p>}
            </div>
            <aside className="rounded-2xl bg-surface p-6 lg:sticky lg:top-4" aria-live="polite">
              <h2 className="font-display text-2xl">Everyone&apos;s cart</h2>
              <ul className="mt-2 divide-y divide-line">{group.items.map((i) => <li key={i.dish_id} className="flex justify-between gap-3 py-2"><span>{i.quantity} × {i.name}</span><span>₹{i.line_total}</span></li>)}</ul>
              <p className="flex justify-between border-t border-line pt-2 text-lg font-bold"><span>Total</span><span>₹{group.total.toLocaleString("en-IN")}</span></p>
              {group.added.length > 0 && <ul className="mt-3 text-sm text-ink-soft">{group.added.map((a, i) => <li key={i}>{a.friend} added {a.quantity} × {a.dish}</li>)}</ul>}
              <p className="mt-3 text-sm text-ink-soft">Your friend reviews and places the order.</p>
            </aside>
          </div>
        ))}
      </main>
    </div>
  );
}
