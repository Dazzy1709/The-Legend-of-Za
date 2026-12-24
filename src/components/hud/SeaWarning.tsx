// src/components/hud/SeaWarning.tsx
// Out over the open sea past the island (see GameEngine.keepToTheIsland): the screen darkening in from its edges, and a word to turn
// back with the seconds he has left. Polls the engine each frame and writes straight to the DOM, as the magic bar does.

import { useEffect, useRef } from "react";
import type { GameEngine } from "../../babylon/core/GameEngine";

const SECONDS = 3;

export function SeaWarning({ engineRef }: { engineRef: React.MutableRefObject<GameEngine | null> }) {
  const shade = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLDivElement>(null);
  const count = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let raf = 0;
    const draw = () => {
      const k = engineRef.current?.getStrayed() ?? 0;
      if (shade.current) shade.current.style.opacity = String(Math.min(1, k * 1.15));
      if (words.current) words.current.style.opacity = k > 0.01 ? "1" : "0";
      if (count.current) count.current.textContent = String(Math.max(1, Math.ceil(SECONDS * (1 - k))));
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [engineRef]);

  return (
    <>
      <div ref={shade} className="pointer-events-none fixed inset-0 z-30 bg-[radial-gradient(ellipse_at_center,rgba(2,8,16,0.55)_0%,rgba(2,8,16,0.92)_70%,rgba(0,0,0,0.98)_100%)] opacity-0" />
      <div ref={words} className="pointer-events-none fixed inset-x-0 top-[38%] z-30 flex flex-col items-center gap-1 opacity-0 transition-opacity duration-300">
        <span className="font-serif text-lg tracking-[0.3em] text-sky-100/90 uppercase [text-shadow:0_2px_8px_rgba(0,0,0,0.9)]">Turn back</span>
        <span className="font-serif text-xs tracking-[0.18em] text-sky-200/70 [text-shadow:0_1px_4px_rgba(0,0,0,0.9)]">The open sea takes all who stray</span>
        <span ref={count} className="mt-1 font-serif text-3xl text-amber-200/90 [text-shadow:0_2px_8px_rgba(0,0,0,0.9)]">
          3
        </span>
      </div>
    </>
  );
}
