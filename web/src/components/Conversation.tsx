"use client";

import type { UIMessage } from "ai";
import { useEffect, useRef, type ReactNode } from "react";
import { cardsIn, type Card } from "@/lib/cards";
import type { PlaceResult, Preview, ToolError } from "@/lib/types";
import { DishMenu } from "./DishMenu";
import { LampArt } from "./LampArt";
import { LiveStatus, PreviewCard } from "./OrderCards";
import { ToolStep } from "./ToolStep";
import type { Genie } from "./useGenie";

const isError = (x: unknown): x is ToolError => !!(x as ToolError | null)?.error;

function lastPreview(messages: UIMessage[]): Preview | undefined {
  for (const part of messages.flatMap((m) => m.parts).reverse()) {
    if (part.type === "dynamic-tool" && part.toolName === "preview_order" && part.state === "output-available" && !isError(part.output)) {
      return part.output as Preview;
    }
  }
  return undefined;
}
/** The picture menu for a reply that shows dishes without choosing one. */
function menuFor(message: UIMessage): Card[] {
  let cards: Card[] = [];
  for (const part of message.parts) {
    if (part.type !== "dynamic-tool" || part.state !== "output-available" || isError(part.output)) continue;
    if (part.toolName === "add_to_cart" || part.toolName === "preview_order" || part.toolName === "place_order") return [];
    const found = cardsIn(part.toolName, part.output);
    if (found.length) cards = found;
  }
  return cards;
}
/** The server sends {"error":{"message"}} for refusals; anything else is a connection problem. */
function readable(error: Error): string {
  try {
    return JSON.parse(error.message).error.message;
  } catch {
    return error.message.startsWith("Genie") ? error.message : "Can't reach Genie. Check your connection and try again.";
  }
}

function Menu({ message, genie, active }: { message: UIMessage; genie: Genie; active: boolean }) {
  const cards = menuFor(message);
  return cards.length > 0 && <DishMenu cards={cards} genie={genie} active={active} />;
}

export function Conversation({ genie, onChange, empty, className = "" }: { genie: Genie; onChange: () => void; empty?: ReactNode; className?: string }) {
  const { messages, busy, status, error, order, send } = genie;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const view = box.current;
    if (!view) return;
    // A picture menu is taller than the screen, so show it from its start, not its end.
    const latest = view.querySelector<HTMLElement>("[data-latest]");
    const menu = latest?.querySelector("[data-testid=dish-menu]");
    if (menu && latest) view.scrollTop += latest.getBoundingClientRect().top - view.getBoundingClientRect().top;
    else view.scrollTop = view.scrollHeight;
  }, [messages, status]);
  const lastId = messages.at(-1)?.id;

  return (
    <div ref={box} className={`overflow-y-auto ${className}`} role="log" aria-label="Conversation" tabIndex={0}>
      {messages.length === 0 && empty}
      <div className="grid gap-5 pb-4">
        {messages.map((m) => m.role === "user" ? (
          <p key={m.id} className="ml-auto max-w-[85%] rounded-2xl rounded-br-sm bg-raised px-4 py-2.5 text-lg whitespace-pre-wrap">
            {m.parts.map((p) => (p.type === "text" ? p.text : "")).join("")}
          </p>
        ) : (
          <div key={m.id} data-latest={m.id === lastId || undefined} className="grid min-w-0 gap-1">
            {m.parts.map((part, i) => {
              if (part.type === "text") return part.text && <p key={i} className="max-w-2xl text-lg whitespace-pre-wrap">{part.text.replaceAll("**", "")}</p>;
              if (part.type !== "dynamic-tool") return null;
              const active = m.id === lastId && !busy;
              const card = (preview: Preview, second = false) => (
                <PreviewCard preview={preview} active={active} second={second} onYes={() => send("Yes, place the order")} onChange={onChange} />
              );
              let extra = null;
              if (part.state === "output-available" && !isError(part.output)) {
                if (part.toolName === "preview_order") {
                  extra = card(part.output as Preview);
                } else if (part.toolName === "place_order" && (part.output as PlaceResult).status === "needs_second_confirmation") {
                  const preview = lastPreview(messages);
                  if (preview) extra = card(preview, true);
                } else if (part.toolName === "place_order") {
                  const placed = (part.output as PlaceResult).order;
                  const current = placed && order?.order_id === placed.order_id ? order : placed;
                  if (current) extra = <LiveStatus order={current} />;
                }
              }
              return <div key={i} className="min-w-0"><ToolStep part={part} onAsk={active ? (ask) => send(ask) : undefined} />{extra}</div>;
            })}
            {(m.id !== lastId || !busy) && <Menu message={m} genie={genie} active={m.id === lastId && !busy} />}
          </div>
        ))}
        {status === "submitted" && <p className="flex items-center gap-3 text-ink-soft"><LampArt className="lamp-busy w-11 text-action" /> Genie is thinking</p>}
        {error && (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-nonveg p-3">
            <span>{readable(error)}</span><button className="btn-quiet" onClick={genie.retry}>Try again</button>
          </div>
        )}
      </div>
    </div>
  );
}
