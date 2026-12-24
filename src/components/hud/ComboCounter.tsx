// src/components/hud/ComboCounter.tsx
// The hit combo, fighting-game style (Street Fighter, Pirate Warriors): every blow that lands within a moment of the last adds to it —
// a big slanted gold number on the right of the screen that counts up smoothly and kicks a little with each hit, "HITS" beside it, a
// thin bar under it running down to when the chain will break, and a word of praise as it climbs. Taking a hit or letting the bar run
// out breaks it: the number holds a beat, then fades. Shown from the second hit.

import { useEffect, useRef } from "react";
import type { ComboState } from "./useComboChain";

/** The praise as it climbs (from this many hits). */
const TIERS: [number, string][] = [
  [100, "Legendary!"],
  [50, "Unstoppable!"],
  [30, "Awesome!"],
  [15, "Great!"],
  [8, "Nice!"],
];

export function ComboCounter({ combo }: { combo: ComboState }) {
  const { count, beat, broken } = combo;
  const shown = useRef<HTMLSpanElement>(null);
  const display = useRef(0);

  // The number counts up to the total smoothly rather than jumping (quick: it's caught up within a few frames of each hit).
  useEffect(() => {
    let raf = 0;
    if (count < display.current) display.current = 0; // a fresh chain
    const step = () => {
      const target = count;
      const now = display.current;
      if (now < target) {
        display.current = Math.min(target, now + Math.max(1, (target - now) * 0.35));
        if (shown.current) shown.current.textContent = String(Math.round(display.current));
        raf = requestAnimationFrame(step);
      } else if (shown.current) shown.current.textContent = String(target);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [count]);

  if (count < 2) return null;
  const tier = TIERS.find(([n]) => count >= n)?.[1];
  // Gold, warming toward orange-red as it climbs.
  const heat = Math.min(1, count / 50);
  const from = `hsl(${48 - heat * 20}, 96%, ${72 - heat * 8}%)`;
  const to = `hsl(${32 - heat * 24}, 92%, ${52 - heat * 6}%)`;

  return (
    <div className={`pointer-events-none fixed right-24 top-[34%] z-20 flex flex-col items-end compact:right-20 compact:top-[30%] ${broken ? "[animation:combo-out_700ms_ease-in_forwards]" : ""}`}>
      <div key={beat} className="flex items-baseline gap-1.5 [animation:combo-kick_220ms_cubic-bezier(.2,1.6,.4,1)]">
        <span
          ref={shown /* its text is written by the count-up below, not by React */}
          className="font-display text-6xl font-bold italic tabular-nums leading-none drop-shadow-[0_3px_0_rgba(0,0,0,0.65)] compact:text-5xl"
          style={{ backgroundImage: `linear-gradient(180deg, ${from}, ${to})`, WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent", WebkitTextStroke: "1px rgba(60,30,0,0.55)" }}
        />
        <span className="font-display -skew-x-12 text-lg font-bold tracking-[0.12em] text-amber-100 uppercase drop-shadow-[0_2px_3px_rgba(0,0,0,0.9)] compact:text-base">Hits</span>
      </div>
      {/* Time left to keep the chain going. */}
      <div className="mt-1.5 h-[3px] w-28 overflow-hidden bg-black/45 compact:w-24">
        {!broken && <div key={beat} className="h-full w-full origin-right bg-linear-to-l from-amber-200 to-amber-500 [animation:combo-drain_2500ms_linear_forwards]" />}
      </div>
      {tier && (
        <p key={tier} className="font-display mt-1 -skew-x-12 text-sm tracking-[0.18em] text-amber-200 uppercase drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)] [animation:levelup-in_300ms_ease-out]">
          {tier}
        </p>
      )}
    </div>
  );
}
