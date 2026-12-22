"use client";

import dynamic from "next/dynamic";
import { LampArt } from "./LampArt";

/** The chat lives in the browser: it restores this tab's conversation. */
export const ChatLoader = dynamic(() => import("./ChatApp"), {
  ssr: false,
  loading: () => <div className="grid min-h-dvh place-items-center bg-field"><LampArt className="lamp-busy w-28" /></div>,
});
