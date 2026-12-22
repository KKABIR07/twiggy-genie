import Link from "next/link";
import { Hero } from "@/components/Hero";
import { LampArt } from "@/components/LampArt";

const PROMISES = [
  ["Your allergies are a hard stop", "A dish with something you're allergic to can't enter the cart. The check runs in code, not in the AI's judgement."],
  ["Veg means veg", "Set veg, Jain, eggetarian or non-veg once. An egg brownie never slips into a vegetarian order."],
  ["Nothing without your yes", "You see the dish, the total and the delivery time first. Above ₹2,000, Genie asks twice."],
];

export default function Home() {
  return (
    <>
      <div className="bg-field">
        <header className="mx-auto flex h-20 max-w-7xl items-center justify-between px-5">
          <Link href="/" className="flex items-center gap-2 font-display text-2xl"><LampArt className="w-12" /> Twiggy Genie</Link>
          <Link href="/start" className="btn-quiet">Sign in</Link>
        </header>
        <main><Hero /></main>
      </div>
      <section className="mx-auto max-w-7xl px-5 py-20">
        <h2 className="max-w-2xl font-display text-4xl text-balance sm:text-5xl">A genie with rules it can&apos;t break</h2>
        <div className="mt-10 grid gap-x-12 gap-y-8 md:grid-cols-3">
          {PROMISES.map(([title, body]) => (
            <div key={title} className="border-t-4 border-action pt-4">
              <h3 className="text-xl font-bold">{title}</h3>
              <p className="mt-2 text-lg text-ink-soft">{body}</p>
            </div>
          ))}
        </div>
      </section>
      <section className="bg-surface">
        <div className="mx-auto grid max-w-7xl gap-8 px-5 py-16 md:grid-cols-2 md:items-center">
          <div>
            <h2 className="font-display text-4xl">Already use Claude or Cursor?</h2>
            <p className="mt-3 text-lg text-ink-soft">Order from there. Connect the assistant to Twiggy with your own token, and the same rules apply.</p>
          </div>
          <div className="rounded-2xl bg-steel p-5">
            <p className="font-semibold">MCP server address</p>
            <code className="mt-1 block break-all">https://twiggy.masumkabirbiswas.com/mcp</code>
            <p className="mt-3 text-ink-soft">Sign in, open Profile and choose &ldquo;Create token&rdquo;.</p>
          </div>
        </div>
      </section>
      <footer className="px-5 py-8 text-center text-ink-soft">A contest demo. Restaurants, prices and deliveries are simulated.</footer>
    </>
  );
}
