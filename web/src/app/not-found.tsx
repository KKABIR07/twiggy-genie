import type { Metadata } from "next";
import Link from "next/link";
import { LampArt } from "@/components/LampArt";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <main className="mx-auto grid min-h-dvh max-w-xl content-center justify-items-start gap-5 px-5">
      <LampArt className="w-24 text-action" />
      <h1 className="font-display text-4xl sm:text-5xl">There is nothing on this plate</h1>
      <p className="text-lg text-ink-soft">This page doesn&apos;t exist. The link may be old or mistyped.</p>
      <div className="flex flex-wrap gap-3"><Link href="/" className="btn-main">Go to the front page</Link><Link href="/orders" className="btn-quiet">Your orders</Link></div>
    </main>
  );
}
