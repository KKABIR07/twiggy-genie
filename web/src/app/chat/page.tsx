import type { Metadata } from "next";
import { ChatLoader } from "@/components/ChatLoader";

export const metadata: Metadata = { title: "Order" };

export default function ChatPage() {
  return <ChatLoader />;
}
