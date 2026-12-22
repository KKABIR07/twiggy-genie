import type { Metadata } from "next";
import Link from "next/link";
import { LampArt } from "@/components/LampArt";
import { StartForm } from "@/components/StartForm";

export const metadata: Metadata = { title: "Start" };

export default function StartPage() {
  return (
    <main className="grid min-h-dvh place-items-center bg-field px-4 py-10">
      <div className="w-full max-w-xl">
        <Link href="/" className="mb-5 flex items-center gap-2 font-display text-2xl"><LampArt className="w-12" /> Twiggy Genie</Link>
        <div className="rounded-3xl bg-surface p-5 shadow-[0_8px_0_var(--ink)] sm:p-8">
          <h1 className="font-display text-3xl">First, the house rules</h1>
          <p className="mt-1 mb-6 text-ink-soft">Genie follows these on every order.</p>
          <StartForm />
        </div>
      </div>
    </main>
  );
}
