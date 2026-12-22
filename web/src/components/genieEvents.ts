import { speaker } from "@/lib/speaker";

export type GenieRequest = { kind: "ask"; text: string } | { kind: "talk" };
const EVENT = "genie:request";

/** Any part of the front page can hand Genie a request. Call from a click, so sound is allowed. */
export function requestGenie(request: GenieRequest) {
  speaker.unlock();
  window.dispatchEvent(new CustomEvent(EVENT, { detail: request }));
}
export function onGenieRequest(handler: (request: GenieRequest) => void) {
  const listener = (e: Event) => handler((e as CustomEvent<GenieRequest>).detail);
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}
