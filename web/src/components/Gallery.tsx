"use client";

import { DishPhoto } from "./DishPhoto";
import { GALLERY } from "./dishes";
import { requestGenie } from "./genieEvents";
import { tiltHandlers } from "./tilt";

export function Gallery() {
  return (
    <ul className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4 lg:gap-6">
      {GALLERY.map(([name, ask]) => (
        <li key={name}>
          <button {...tiltHandlers} onClick={() => requestGenie({ kind: "ask", text: ask })}
            className="tilt flex h-full w-full flex-col overflow-hidden rounded-xl bg-surface text-left">
            <span className="block overflow-hidden"><DishPhoto name={name} className="aspect-4/3 w-full" /></span>
            <span className="block px-4 py-3 font-display text-lg leading-snug">{name}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
