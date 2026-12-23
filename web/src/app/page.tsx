import Image from "next/image";
import Link from "next/link";
import { DishPhoto } from "@/components/DishPhoto";
import { Gallery } from "@/components/Gallery";
import { Hero } from "@/components/Hero";
import { LampArt } from "@/components/LampArt";
import { VoiceSection } from "@/components/VoiceSection";

const PROMISES = [
  ["Allergies are a hard stop", "A dish with something you're allergic to can't enter the cart. That check is code, not the AI's judgement."],
  ["Veg means veg", "Set veg, Jain, eggetarian or non-veg once. An egg brownie never slips into a vegetarian order."],
  ["Nothing without your yes", "You see the dish, the total and the delivery time first. Above ₹2,000, Genie asks twice."],
];

export default function Home() {
  return (
    <>
      <div className="relative isolate overflow-hidden">
        <Image src="/scene/backdrop.webp" alt="" fill priority unoptimized className="-z-10 object-cover object-right" />
        <div className="absolute inset-0 -z-10 bg-linear-to-b from-field-deep/60 via-transparent to-field" />
        <header className="mx-auto flex h-20 max-w-[90rem] items-center justify-between px-5 sm:px-8">
          <Link href="/" className="flex items-center gap-3 font-display text-xl whitespace-nowrap max-sm:gap-2 max-sm:text-lg sm:text-2xl"><LampArt className="w-11 text-action max-sm:w-9" /> <span className="max-[359px]:sr-only">Twiggy Genie</span></Link>
          <nav className="flex items-center gap-1 whitespace-nowrap"><Link href="/orders" className="btn max-sm:px-3"><span className="max-sm:sr-only">Your&nbsp;</span><span className="max-sm:capitalize">orders</span></Link><Link href="/start" className="btn-quiet max-sm:px-3">Sign in</Link></nav>
        </header>
        <main><Hero /></main>
      </div>

      <section className="mx-auto max-w-[90rem] px-5 py-20 sm:px-8 lg:py-28">
        <h2 className="max-w-3xl font-display text-4xl text-balance sm:text-5xl">3,000 dishes across six cities. Pick one, or just describe it.</h2>
        <div className="mt-10"><Gallery /></div>
      </section>

      <VoiceSection />

      <section className="bg-surface">
        <div className="mx-auto grid max-w-[90rem] items-center gap-12 px-5 py-20 sm:px-8 lg:grid-cols-2 lg:gap-20 lg:py-28">
          <div>
            <h2 className="font-display text-4xl text-balance sm:text-5xl">It knows what never to order</h2>
            <dl className="mt-10 divide-y divide-line border-y border-line">
              {PROMISES.map(([title, body]) => (
                <div key={title} className="py-6"><dt className="font-display text-2xl">{title}</dt><dd className="mt-2 max-w-lg text-lg text-ink-soft">{body}</dd></div>
              ))}
            </dl>
          </div>
          <div className="mx-auto w-full max-w-md overflow-hidden rounded-2xl border border-line bg-field shadow-2xl">
            <DishPhoto name="Rasmalai" className="aspect-4/3 w-full grayscale" />
            <div className="p-6">
              <p className="font-display text-2xl">Rasmalai</p>
              <p className="mt-2 font-medium text-nonveg">Contains tree nuts, which you are allergic to.</p>
              <p className="mt-4 border-t border-line pt-4 text-ink-soft">Genie won&apos;t add this one. It offers a dessert that is safe for you instead.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="relative isolate">
        <Image src="/scene/table.webp" alt="Friends sharing dal, biryani and dosa at one table" fill unoptimized className="-z-10 object-cover" />
        <div className="absolute inset-0 -z-10 bg-linear-to-r from-field-deep via-field-deep/75 to-field-deep/10" />
        <div className="mx-auto max-w-[90rem] px-5 py-28 sm:px-8 lg:py-44">
          <h2 className="max-w-xl font-display text-4xl text-balance sm:text-5xl">One cart for the whole table</h2>
          <p className="mt-5 max-w-md text-lg text-ink">Share a link and friends add their own dishes, no account needed. You review everything and place the order.</p>
          <Link href="/chat" className="btn-main mt-8">Start an order</Link>
        </div>
      </section>

      <section className="mx-auto grid max-w-[90rem] gap-8 px-5 py-20 sm:px-8 md:grid-cols-2 md:items-center">
        <div>
          <h2 className="font-display text-3xl sm:text-4xl">Already use Claude or Cursor?</h2>
          <p className="mt-3 max-w-lg text-lg text-ink-soft">Order from there. Connect the assistant to Twiggy with your own token, and the same rules apply.</p>
        </div>
        <div className="rounded-xl border border-line p-6">
          <p className="text-ink-soft">MCP server address</p>
          <code className="mt-1 block text-lg break-all">https://twiggy.masumkabirbiswas.com/mcp</code>
          <p className="mt-3 text-ink-soft">Sign in, open Profile and choose &ldquo;Create token&rdquo;.</p>
        </div>
      </section>
      <footer className="border-t border-line px-5 py-8 text-center text-sm text-ink-soft">
        A contest demo. Restaurants, prices and deliveries are simulated. Food pictures are AI-generated and show the kind of dish, not the exact plate.
        <p className="mt-2">
          Questions or problems? <a href="mailto:info@masumkabirbiswas.com" className="inline-block py-1 font-semibold underline underline-offset-4">info@masumkabirbiswas.com</a>
        </p>
      </footer>
    </>
  );
}
