import type { Metadata } from "next";
import { ReceiptLoader } from "@/components/loaders";

export const metadata: Metadata = { title: "Order receipt", robots: { index: false }, referrer: "no-referrer" };

export default function ReceiptPage() {
  return <ReceiptLoader />;
}
