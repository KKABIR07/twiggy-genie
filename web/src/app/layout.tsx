import type { Metadata, Viewport } from "next";
import { Hanken_Grotesk, Marcellus } from "next/font/google";
import { OrderNotices } from "@/components/OrderNotices";
import "./globals.css";

const body = Hanken_Grotesk({ variable: "--font-body", subsets: ["latin", "latin-ext"] });
const title = Marcellus({ variable: "--font-title", subsets: ["latin"], weight: "400" });

export const metadata: Metadata = {
  metadataBase: new URL("https://twiggy.masumkabirbiswas.com"),
  title: { default: "Twiggy Genie: order food by asking", template: "%s | Twiggy Genie" },
  description:
    "Tell Genie what you feel like eating. It finds a dish that fits your diet, allergies and budget, and orders only after you say yes.",
};
export const viewport: Viewport = {
  themeColor: "#10211b",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-IN" className={`${body.variable} ${title.variable} antialiased`}>
      <body className="min-h-dvh font-sans">{children}<OrderNotices /></body>
    </html>
  );
}
