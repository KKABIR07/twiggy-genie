import type { Metadata } from "next";
import { ConnectLoader } from "@/components/loaders";

export const metadata: Metadata = { title: "Connect your assistant (MCP)" };

export default function ConnectPage() {
  return <ConnectLoader />;
}
