// src/components/hud/HintToast.tsx
// A small hint card at the top of the screen (content/hints.ts): a new
// kind of enemy, a shop nearby. One at a time; it goes by itself after a
// few seconds, or when tapped.

import { useEffect } from "react";
import { tapHandlers } from "../controls/tap";
import type { Hint } from "../../content/hints";

const HINT_MS = 9000;

export function HintToast({ hint, onDone }: { hint: Hint; onDone: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDone, HINT_MS);
    return () => clearTimeout(t);
  }, [hint, onDone]);
  return (
    <button
      {...tapHandlers(onDone)}
      className="pointer-events-auto absolute top-24 left-1/2 z-30 flex w-[min(26rem,calc(100vw-2rem))] -translate-x-1/2 items-start gap-3 border border-amber-200/20 bg-linear-to-b from-black/75 to-black/60 px-3.5 py-2.5 text-left backdrop-blur-[2px] [animation:levelup-in_300ms_ease-out] compact:top-[5.5rem]"
    >
      <span className="text-2xl leading-none">{hint.icon}</span>
      <span className="min-w-0">
        <span className="font-display block text-[12px] tracking-[0.14em] text-amber-200 uppercase">{hint.title}</span>
        <span className="block text-xs leading-snug text-stone-300">{hint.text}</span>
      </span>
    </button>
  );
}
