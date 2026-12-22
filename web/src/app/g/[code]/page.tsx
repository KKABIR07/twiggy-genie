import type { Metadata } from "next";
import { GroupLoader } from "@/components/GroupLoader";

export const metadata: Metadata = { title: "Group order", robots: { index: false }, referrer: "no-referrer" };

export default function GroupPage() {
  return <GroupLoader />;
}
