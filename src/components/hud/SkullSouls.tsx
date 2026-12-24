// src/components/hud/SkullSouls.tsx
// The souls brought to the crystal skull so far, out of the souls it needs: shown in the Lost Haze Ruins once the skull's been woken
// and till it's full — only the Haze Cave's kills count (it says so). Where the magic bar goes later (he has none yet). Polls the engine
// each frame and writes straight to the DOM.

import { useEffect, useRef, useState } from "react";
import type { GameEngine } from "../../babylon/core/GameEngine";

export function SkullSouls({ engineRef }: { engineRef: React.MutableRefObject<GameEngine | null> }) {
  const [shown, setShown] = useState(false);
  const count = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let raf = 0;
    let last = "";
    const draw = () => {
      const souls = engineRef.current?.getSkullSouls();
      const show = !!souls?.show;
      setShown((was) => (was !== show ? show : was));
      if (souls && count.current) {
        const text = `${souls.souls} / ${souls.need}`;
        if (text !== last) count.current.textContent = last = text;
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [engineRef]);

  return (
    <div
      className={`pointer-events-none fixed bottom-[calc(env(safe-area-inset-bottom)+150px)] left-1/2 z-10 -translate-x-1/2 flex-col items-center rounded border border-sky-300/30 bg-black/55 px-3 py-1 text-center drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] ${shown ? "flex" : "hidden"}`}
    >
      <span className="text-[10px] font-semibold tracking-[0.25em] text-sky-200 uppercase">
        Souls <span ref={count} className="tabular-nums" />
      </span>
      <span className="text-[9px] text-stone-400">Only those that fall in the cave</span>
    </div>
  );
}
