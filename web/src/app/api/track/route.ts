import { cookies } from "next/headers";
import { SESSION_COOKIE, backendJson } from "@/lib/backend";
import type { Order } from "@/lib/types";

const CHECK_MS = 2000;
const MAX_MS = 15 * 60_000;

/** Server-sent events: pushes the latest order each time its status changes. */
export async function GET(req: Request) {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return new Response(null, { status: 401 });
  const encoder = new TextEncoder();
  const started = Date.now();
  const stream = new ReadableStream({
    async start(controller) {
      let last = "";
      while (!req.signal.aborted && Date.now() - started < MAX_MS) {
        try {
          const [order] = await backendJson<Order[]>("/api/orders", token);
          const key = order ? `${order.order_id}:${order.status}` : "none";
          if (key !== last) {
            last = key;
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(order ?? null)}\n\n`));
          } else {
            controller.enqueue(encoder.encode(": waiting\n\n"));
          }
          if (!order || order.status === "DELIVERED" || order.status === "CANCELLED") break;
        } catch {
          break; // The page reconnects by itself.
        }
        await new Promise((resolve) => setTimeout(resolve, CHECK_MS));
      }
      try {
        controller.close();
      } catch {
        // Already closed because the page went away.
      }
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-store, no-transform",
      "x-accel-buffering": "no",
    },
  });
}
