// src/components/hud/MutantBar.tsx
// A mutant's health, big in the middle of the screen (over the magic's emblem) while one's after him (a boss bar): its name and level over a wide,
// gold-framed bar in deep red, the paler strip of what's just been lost behind it — and a notch where it roars (at 65% health,
// once; dimmed once it has). Over a giant's head its own little bar was out of sight. Polls the engine each frame (getMutantBar)
// and writes the bar straight to the DOM, so it moves smoothly without re-rendering.

import { useEffect, useRef, useState } from "react";
import type { GameEngine } from "../../babylon/core/GameEngine";

export function MutantBar({ engineRef }: { engineRef: React.MutableRefObject<GameEngine | null> }) {
  const [shown, setShown] = useState(false);
  const fill = useRef<HTMLDivElement>(null);
  const trail = useRef<HTMLDivElement>(null);
  const notch = useRef<HTMLDivElement>(null);
  const name = useRef<HTMLSpanElement>(null);
  const level = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let raf = 0;
    const draw = () => {
      const bar = engineRef.current?.getMutantBar() ?? null;
      setShown((was) => (was !== !!bar ? !!bar : was));
      if (bar && fill.current && trail.current) {
        fill.current.style.width = `${Math.round(bar.health * 1000) / 10}%`;
        trail.current.style.width = `${Math.round(bar.trail * 1000) / 10}%`;
        if (notch.current) {
          notch.current.style.left = `${bar.rageAt * 100}%`;
          notch.current.style.opacity = bar.raged ? "0.35" : "1";
        }
        if (name.current && name.current.textContent !== bar.name) name.current.textContent = bar.name;
        if (level.current) level.current.textContent = `Lv ${bar.level}`;
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [engineRef]);

  if (!shown) return null;
  return (
    <div className="pointer-events-none fixed bottom-[calc(env(safe-area-inset-bottom)+150px)] left-1/2 z-10 flex w-[min(620px,62vw)] -translate-x-1/2 flex-col compact:bottom-[calc(env(safe-area-inset-bottom)+140px)]">
      <div className="mb-1 flex items-baseline justify-between px-1">
        <span ref={name} className="font-display truncate text-sm tracking-[0.2em] text-red-100 uppercase drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)] sm:text-base compact:text-xs!" />
        <span ref={level} className="font-display ml-3 shrink-0 text-xs tracking-widest text-amber-200/90 drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]" />
      </div>
      <div className="relative h-4 rounded-[3px] bg-black/75 p-[2px] shadow-[0_0_14px_rgba(220,38,38,0.45)] ring-1 ring-amber-300/70 compact:h-3">
        <div className="relative h-full w-full overflow-hidden rounded-[2px]">
          <div ref={trail} className="absolute inset-y-0 left-0 bg-red-200/70" />
          <div ref={fill} className="absolute inset-y-0 left-0 bg-[linear-gradient(180deg,#f87171,#b91c1c_55%,#7f1d1d)]" />
        </div>
        {/* Where it roars: a gold notch through the bar, with a small mark over it. */}
        <div ref={notch} className="absolute -top-1.5 -bottom-1 w-[3px] -translate-x-1/2 bg-amber-300 shadow-[0_0_6px_rgba(252,211,77,0.9)]">
          <div className="absolute -top-1 left-1/2 h-0 w-0 -translate-x-1/2 border-x-[5px] border-t-[6px] border-x-transparent border-t-amber-300" />
        </div>
      </div>
    </div>
  );
}
