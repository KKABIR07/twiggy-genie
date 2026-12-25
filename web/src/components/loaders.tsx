"use client";

import dynamic from "next/dynamic";
import { LampArt } from "./LampArt";

const Waiting = () => <div className="grid min-h-dvh place-items-center bg-field"><LampArt className="lamp-busy w-28 text-action" /></div>;

export const ReceiptLoader = dynamic(() => import("./ReceiptApp"), { ssr: false, loading: Waiting });
export const ConnectLoader = dynamic(() => import("./ConnectApp"), { ssr: false, loading: Waiting });
export const OrdersLoader = dynamic(() => import("./OrdersApp"), { ssr: false, loading: Waiting });
