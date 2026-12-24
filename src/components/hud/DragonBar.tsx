// src/components/hud/DragonBar.tsx
// The wyvern's health across the top of the screen while the fight's on: its name over a wide bar, a notch where it flies into a rage —
// and once it has, the bar burns green and says so. As it falls, the word of it. Like the mutants' bar (MutantBar) it asks the engine
// each frame and writes the widths straight to the DOM; React only draws it anew when it comes, goes or turns.

import { useEffect, useRef, useState } from "react";
import type { GameEngine } from "../../babylon/core/GameEngine";

export function DragonBar({ engineRef, onShown }: { engineRef: React.MutableRefObject<GameEngine | null>; onShown: (shown: boolean) => void }) {
  const [shown, setShown] = useState<{ name: string; level: number; rageAt: number; enraged: boolean; fallen: boolean } | null>(null);
  const fill = useRef<HTMLDivElement>(null);
  const trail = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let raf = 0;
    const draw = () => {
      const bar = engineRef.current?.getDragonBar() ?? null;
      setShown((was) => {
        if (!bar) return null;
        if (was && was.level === bar.level && was.enraged === bar.enraged && was.fallen === bar.fallen) return was;
        return { name: bar.name, level: bar.level, rageAt: bar.rageAt, enraged: bar.enraged, fallen: bar.fallen };
      });
      if (bar && fill.current && trail.current) {
        fill.current.style.width = `${Math.round(bar.health * 1000) / 10}%`;
        trail.current.style.width = `${Math.round(bar.trail * 1000) / 10}%`;
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [engineRef]);

  const up = !!shown;
  useEffect(() => {
    onShown(up);
    return () => onShown(false);
  }, [up, onShown]);

  if (!shown) return null;
  if (shown.fallen)
    return (
      <div className="pointer-events-none fixed top-[24%] left-1/2 z-10 w-[92vw] -translate-x-1/2 text-center">
        <p className="font-display text-3xl tracking-[0.25em] text-amber-200 uppercase [text-shadow:0_2px_10px_rgba(0,0,0,0.95)] compact:text-xl">{shown.name}</p>
        <p className="font-display mt-1 text-lg tracking-[0.3em] text-stone-100 uppercase [text-shadow:0_2px_8px_rgba(0,0,0,0.95)] compact:text-sm">has fallen</p>
      </div>
    );
  return (
    <div className="pointer-events-none fixed top-[calc(env(safe-area-inset-top)+14px)] left-1/2 z-10 flex w-[clamp(200px,calc(100vw-830px),760px)] compact:w-[min(420px,36vw)] -translate-x-1/2 flex-col compact:top-[calc(env(safe-area-inset-top)+8px)]">
      <div className="mb-1 flex items-baseline justify-between px-1">
        <span className="font-display truncate text-base tracking-[0.2em] text-stone-100 uppercase drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)] sm:text-lg compact:text-xs!">{shown.name}</span>
        <span className="font-display ml-3 shrink-0 text-xs tracking-widest text-amber-200/90 drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]">
          {shown.enraged ? <span className="text-emerald-300">Enraged</span> : `Lv ${shown.level}`}
        </span>
      </div>
      <div className={`relative h-5 rounded-[3px] bg-black/75 p-[2px] ring-1 compact:h-3 ${shown.enraged ? "shadow-[0_0_18px_rgba(52,211,153,0.6)] ring-emerald-300/80" : "shadow-[0_0_14px_rgba(220,38,38,0.45)] ring-amber-300/70"}`}>
        <div className="relative h-full w-full overflow-hidden rounded-[2px]">
          <div ref={trail} className="absolute inset-y-0 left-0 bg-red-200/70" />
          <div ref={fill} className={`absolute inset-y-0 left-0 ${shown.enraged ? "bg-[linear-gradient(180deg,#6ee7b7,#059669_55%,#064e3b)]" : "bg-[linear-gradient(180deg,#f87171,#b91c1c_55%,#7f1d1d)]"}`} />
        </div>
        <div className={`absolute -top-1 -bottom-1 w-[3px] -translate-x-1/2 bg-amber-300 ${shown.enraged ? "opacity-35" : ""}`} style={{ left: `${shown.rageAt * 100}%` }} />
      </div>
    </div>
  );
}
