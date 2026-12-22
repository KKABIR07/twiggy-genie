import type { Metadata, Viewport } from "next";
import { Mukta, Rozha_One } from "next/font/google";
import "./globals.css";

const mukta = Mukta({
  variable: "--font-mukta",
  subsets: ["latin", "devanagari"],
  weight: ["400", "600", "700"],
});
const rozha = Rozha_One({ variable: "--font-rozha", subsets: ["latin"], weight: "400" });

export const metadata: Metadata = {
  title: { default: "Twiggy Genie: order food by asking", template: "%s | Twiggy Genie" },
  description:
    "Tell Genie what you feel like eating. It finds a dish that fits your diet, allergies and budget, and orders only after you say yes.",
};
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffc42e" },
    { media: "(prefers-color-scheme: dark)", color: "#2b0a1f" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-IN" className={`${mukta.variable} ${rozha.variable} antialiased`}>
      <body className="min-h-dvh font-sans">{children}</body>
    </html>
  );
}
