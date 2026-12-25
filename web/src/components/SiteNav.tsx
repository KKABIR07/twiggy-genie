"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { onSession } from "@/lib/session";

/** The front page's links. The page itself is the same for everyone, so who is signed in is asked afterwards. */
export function SiteNav() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  useEffect(() => {
    let current = true;
    const check = () => void fetch("/api/twiggy/profile").then((r) => { if (current && (r.ok || r.status === 401)) setSignedIn(r.ok); }, () => {});
    check();
    // Signing in with Genie on this page, or in another tab.
    const stop = onSession(setSignedIn);
    addEventListener("focus", check);
    return () => {
      current = false;
      stop();
      removeEventListener("focus", check);
    };
  }, []);
  return (
    <nav aria-label="Site" className="flex items-center gap-1 whitespace-nowrap">
      <Link href="/orders" className="btn max-sm:px-3"><span className="max-sm:sr-only">Your&nbsp;</span><span className="max-sm:capitalize">orders</span></Link>
      <Link href="/connect" className="btn max-sm:px-3">MCP</Link>
      {signedIn
        ? <Link href="/chat" className="btn-quiet max-sm:px-3">Dashboard</Link>
        : <Link href="/start" className={`btn-quiet max-sm:px-3 ${signedIn === null ? "invisible" : ""}`}>Sign in</Link>}
    </nav>
  );
}
