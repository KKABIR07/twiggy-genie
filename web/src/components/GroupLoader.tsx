"use client";

import dynamic from "next/dynamic";
import { LampArt } from "./LampArt";

export const GroupLoader = dynamic(() => import("./GroupApp"), {
  ssr: false,
  loading: () => <div className="grid min-h-dvh place-items-center bg-field"><LampArt className="lamp-busy w-28" /></div>,
});
