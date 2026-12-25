const CHANGED = "genie:session";

/** Tells the rest of the page that someone signed in or out. */
export const announceSession = (signedIn: boolean) => void window.dispatchEvent(new CustomEvent(CHANGED, { detail: signedIn }));

export function onSession(heard: (signedIn: boolean) => void) {
  const listen = (e: Event) => heard((e as CustomEvent<boolean>).detail);
  window.addEventListener(CHANGED, listen);
  return () => window.removeEventListener(CHANGED, listen);
}
