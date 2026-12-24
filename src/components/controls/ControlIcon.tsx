// src/components/controls/ControlIcon.tsx
// The touch buttons' marks, drawn rather than emoji (which look different on every phone and nothing like the game): a few strokes
// each in the button's colour (currentColor), in the style of the ability bar's icons.

import { RUNE_MARK } from "./runeStyle";

export type ControlIconName = "attack" | "jump" | "roll" | "shield" | "aim" | "sprint" | "swap" | "fist" | "magic";

export function ControlIcon({ name, size = 28 }: { name: ControlIconName; size?: number }) {
  const s = { fill: "none", stroke: "currentColor", strokeWidth: 2.2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  const shape = (() => {
    switch (name) {
      case "attack": // two blades crossed, their guards and pommels
        return (
          <>
            <path d="M6 6 L22 22 M26 6 L10 22" {...s} strokeWidth={2.6} />
            <path d="M19 25 L25 19 M7 19 L13 25" {...s} />
            <circle cx="26.5" cy="26.5" r="1.6" fill="currentColor" stroke="none" />
            <circle cx="5.5" cy="26.5" r="1.6" fill="currentColor" stroke="none" />
          </>
        );
      case "jump": // a chevron up over a bar
        return (
          <>
            <path d="M8 16 L16 8 L24 16" {...s} strokeWidth={2.6} />
            <path d="M10 22 L16 16 L22 22" {...s} opacity={0.65} />
            <path d="M9 27 H23" {...s} />
          </>
        );
      case "roll": // a turning arrow
        return (
          <>
            <path d="M25 16 A9 9 0 1 1 20.5 8.2" {...s} strokeWidth={2.4} />
            <path d="M18.5 4.5 L21.5 8.5 L17 10.5" {...s} />
          </>
        );
      case "shield": // a heater shield, its boss
        return (
          <>
            <path d="M16 4 L26 8 V15 C26 21.5 21.5 26 16 28.5 C10.5 26 6 21.5 6 15 V8 Z" {...s} />
            <path d="M16 9 V23 M10.5 14.5 H21.5" {...s} strokeWidth={1.6} opacity={0.7} />
          </>
        );
      case "aim": // a ring and its sight-lines
        return (
          <>
            <circle cx="16" cy="16" r="8" {...s} />
            <path d="M16 3.5 V9 M16 23 V28.5 M3.5 16 H9 M23 16 H28.5" {...s} />
            <circle cx="16" cy="16" r="1.6" fill="currentColor" stroke="none" />
          </>
        );
      case "sprint": // two chevrons on
        return <path d="M7 9 L14 16 L7 23 M16 9 L23 16 L16 23" {...s} strokeWidth={2.6} />;
      case "swap": // two arrows, one each way
        return <path d="M7 11 H24 M20 7 L24 11 L20 15 M25 21 H8 M12 17 L8 21 L12 25" {...s} />;
      case "fist": // a raised fist
        return (
          <>
            <path d="M9 14 V10.5 A2 2 0 0 1 13 10.5 V13 M13 12.5 V9.5 A2 2 0 0 1 17 9.5 V13 M17 12.5 V10 A2 2 0 0 1 21 10 V14" {...s} strokeWidth={1.8} />
            <path d="M9 14 C9 21 11 25 16 25 C21 25 23 21 23 16 V13.5 A2 2 0 0 0 21 13.5 V14 M9 14 H7.5 A1.5 1.5 0 0 0 7.5 17 H10" {...s} strokeWidth={1.8} />
          </>
        );
      case "magic": // a four-pointed star
        return <path d="M16 3 L18.6 13.4 L29 16 L18.6 18.6 L16 29 L13.4 18.6 L3 16 L13.4 13.4 Z" fill="currentColor" stroke="none" />;
    }
  })();
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} className={RUNE_MARK} aria-hidden>
      {shape}
    </svg>
  );
}
