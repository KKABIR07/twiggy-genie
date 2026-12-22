import type { Metadata } from "next";
import { OrdersLoader } from "@/components/loaders";

export const metadata: Metadata = { title: "Your orders" };

export default function OrdersPage() {
  return <OrdersLoader />;
}
