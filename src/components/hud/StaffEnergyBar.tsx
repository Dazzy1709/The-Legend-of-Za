// src/components/hud/StaffEnergyBar.tsx
// A staff's energy, at the very bottom of the screen (under the magic's ability bar) while it's in hand — not on the Budmobile: a slim blue bar that empties with each zap and fills
// back up by itself. Run dry, it turns a dim slate with a mark at half — the staff won't fire again until it's back there. Polls the
// engine each frame and writes the bar straight to the DOM (the way the timer rings do), so it moves smoothly without re-rendering.

import { useEffect, useRef, useState } from "react";
import type { GameEngine } from "../../babylon/core/GameEngine";
import { isStaff } from "../../content/items/weaponCatalog";

export function StaffEnergyBar({ engineRef, touch }: { engineRef: React.MutableRefObject<GameEngine | null>; touch: boolean }) {
  const [shown, setShown] = useState(false);
  const fill = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  const mark = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let raf = 0;
    const draw = () => {
      const engine = engineRef.current;
      const has = isStaff(engine?.getEquippedWeaponKind()) && !engine?.isRiding();
      setShown((was) => (was !== has ? has : was));
      if (has && engine && fill.current) {
        const { fraction, drained, unlockAt } = engine.getStaffEnergy();
        fill.current.style.width = `${Math.round(fraction * 1000) / 10}%`;
        fill.current.style.background = drained ? "linear-gradient(90deg,#334155,#475569)" : "linear-gradient(90deg,#1d4ed8,#38bdf8 70%,#bae6fd)";
        fill.current.style.boxShadow = drained ? "none" : "0 0 8px rgba(56,189,248,0.75)";
        if (mark.current) {
          mark.current.style.left = `${unlockAt * 100}%`;
          mark.current.style.opacity = drained ? "1" : "0";
        }
        if (label.current) label.current.textContent = drained ? "Recharging" : "Energy";
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [engineRef]);

  if (!shown) return null;
  return (
    // (On a touch screen the magic's emblem sits at the bottom's middle: the bar moves over, just left of it.)
    <div className={`pointer-events-none fixed bottom-[calc(env(safe-area-inset-bottom)+56px)] z-10 flex items-center gap-2 ${touch ? "right-[calc(50%+34px)]" : "left-1/2 -translate-x-1/2"}`}>
      <span ref={label} className="w-20 text-right text-[9px] font-semibold tracking-[0.25em] text-sky-200/80 uppercase drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
        Energy
      </span>
      <div className="relative h-[6px] w-32 overflow-hidden border border-[#9a7734] bg-black/70 shadow-[0_0_0_1px_rgba(0,0,0,0.7)]">
        <div ref={fill} className="h-full" />
        <div ref={mark} className="absolute top-0 h-full w-px bg-sky-200/80" />
      </div>
      {!touch && <span className="w-20" />}
    </div>
  );
}
