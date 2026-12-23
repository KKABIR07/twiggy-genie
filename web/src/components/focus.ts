/**
 * Moves focus to the message box, for when the button just pressed has gone. On a touch screen it goes
 * to the conversation instead, so the keyboard does not cover the reply.
 */
export function focusGenie(input: HTMLElement | null) {
  const log = input?.closest("[data-genie]")?.querySelector<HTMLElement>("[role=log]");
  (log && matchMedia("(pointer: coarse)").matches ? log : input)?.focus({ preventScroll: true });
}
