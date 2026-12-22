import type { PointerEvent } from "react";

/** Leans an element towards the pointer. Use with the .tilt class. */
export const tiltHandlers = {
  onPointerMove(e: PointerEvent<HTMLElement>) {
    if (e.pointerType !== "mouse") return;
    const box = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--ry", `${((e.clientX - box.left) / box.width - 0.5) * 12}deg`);
    e.currentTarget.style.setProperty("--rx", `${((e.clientY - box.top) / box.height - 0.5) * -12}deg`);
  },
  onPointerLeave(e: PointerEvent<HTMLElement>) {
    e.currentTarget.style.removeProperty("--rx");
    e.currentTarget.style.removeProperty("--ry");
  },
};
