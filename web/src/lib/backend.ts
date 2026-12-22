export const BACKEND_URL = process.env.BACKEND_URL ?? "http://127.0.0.1:3201";
export const SESSION_COOKIE = "twiggy_session";

/** Calls the Rust backend as the given user. Never cached. */
export function backend(path: string, token?: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (token) headers.set("authorization", `Bearer ${token}`);
  if (init.body) headers.set("content-type", "application/json");
  return fetch(BACKEND_URL + path, {
    ...init,
    headers,
    cache: "no-store",
    signal: init.signal ?? AbortSignal.timeout(15_000),
  });
}

export async function backendJson<T>(path: string, token: string): Promise<T> {
  const res = await backend(path, token);
  if (!res.ok) throw new Error(`${path} returned ${res.status}`);
  return res.json() as Promise<T>;
}
