// src/components/controls/tap.ts
// A button that answers a touch the moment the finger lands. A browser only
// turns a touch into a "click" for the first finger on the screen — with a
// thumb already on the joystick, a tap on any other button was often lost
// — and only if the finger didn't slide on the way up. This acts on the
// press itself for touch (every finger counts), and on the click as usual
// for a mouse.

import type { PointerEvent as ReactPointerEvent } from "react";

/** When a touch last pressed one of these buttons — the click the browser may still send after it is then ignored. */
let lastTouchPress = 0;

export function tapHandlers(onTap: () => void) {
  return {
    onPointerDown: (e: ReactPointerEvent) => {
      if (e.pointerType === "mouse") return;
      e.preventDefault();
      lastTouchPress = performance.now();
      onTap();
    },
    onClick: () => {
      if (performance.now() - lastTouchPress < 700) return; // the touch already did it
      onTap();
    },
  };
}
