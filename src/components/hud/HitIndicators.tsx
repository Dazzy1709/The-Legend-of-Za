// src/components/hud/HitIndicators.tsx
// Which way a blow came from, as Call of Duty shows it: a red arc on a ring round the middle of the screen, on the side the attacker
// is (straight up: in front; down: behind), brighter and thicker the harder the blow — fading over a second. Several at once, each its own.

import { useEffect, useState } from "react";
import type { GameEngine } from "../../babylon/core/GameEngine";

const SHOW_MS = 1100;

export function HitIndicators({ engine }: { engine: GameEngine }) {
  const [hits, setHits] = useState<{ id: number; angle: number; strength: number }[]>([]);
  useEffect(() => {
    let next = 0;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const off = engine.bridge.on("playerHitFrom", ({ angle, strength }) => {
      const id = ++next;
      setHits((list) => [...list.slice(-5), { id, angle, strength }]);
      const t = setTimeout(() => {
        timers.delete(t);
        setHits((list) => list.filter((h) => h.id !== id));
      }, SHOW_MS);
      timers.add(t);
    });
    return () => {
      off();
      timers.forEach(clearTimeout);
    };
  }, [engine]);
  if (!hits.length) return null;
  return (
    <div className="pointer-events-none fixed inset-0 z-30 flex items-center justify-center">
      {hits.map((h) => (
        <div key={h.id} className="absolute h-[min(62vh,62vw)] w-[min(62vh,62vw)] [animation:hit-arc_1100ms_ease-out_forwards]" style={{ transform: `rotate(${h.angle}rad)` }}>
          <svg viewBox="0 0 100 100" className="h-full w-full overflow-visible">
            <path
              d="M 30 6 Q 50 -2 70 6"
              fill="none"
              stroke="rgba(239,68,68,0.95)"
              strokeWidth={3 + h.strength * 9}
              strokeLinecap="round"
              style={{ filter: "drop-shadow(0 0 4px rgba(220,38,38,0.9))" }}
            />
          </svg>
        </div>
      ))}
    </div>
  );
}
