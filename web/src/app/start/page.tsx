import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { LampArt } from "@/components/LampArt";
import { StartForm } from "@/components/StartForm";

export const metadata: Metadata = { title: "Start" };

export default function StartPage() {
  return (
    <main className="grid min-h-dvh lg:grid-cols-[1fr_1.05fr]">
      <div className="relative hidden lg:block">
        <Image src="/scene/table.webp" alt="" fill priority unoptimized className="object-cover" />
        <div className="absolute inset-0 bg-linear-to-t from-field-deep/70 to-transparent" />
      </div>
      <div className="mx-auto flex w-full max-w-xl flex-col justify-center px-5 py-10 sm:px-8">
        <Link href="/" className="mb-10 flex items-center gap-3 font-display text-xl"><LampArt className="w-11 text-action" /> Twiggy Genie</Link>
        <h1 className="font-display text-4xl">What should Genie know?</h1>
        <p className="mt-2 mb-8 text-lg text-ink-soft">It follows these on every order.</p>
        <StartForm />
      </div>
    </main>
  );
}
