// src/components/hud/ObjectivePointer.tsx
// Where the story wants him next (or the waypoint he's set on the map, in violet), over the view itself: a golden diamond on the spot with how far it is — and, when the spot's off
// the screen or behind him, held at the screen's edge with an arrow pointing round to it. (The world's own beacon stands there too —
// see ObjectiveBeacon.) Polls the engine each frame and writes straight to the DOM, so it moves smoothly without re-rendering.

import { useEffect, useRef } from "react";
import type { GameEngine } from "../../babylon/core/GameEngine";

/** Nearer than this (m), it's not shown — the spot's own marks take over. */
const HIDE_WITHIN = 5;

/** Its look: the story's objective in gold, the waypoint he's set on the map in the map's violet. */
const LOOKS = {
  objective: { glow: "rgba(251,191,36,0.9)", fill: "#fbbf24", mark: "text-amber-400 drop-shadow-[0_0_6px_rgba(251,191,36,0.95)]", text: "text-amber-100" },
  waypoint: { glow: "rgba(192,132,252,0.9)", fill: "#c084fc", mark: "text-purple-400 drop-shadow-[0_0_6px_rgba(192,132,252,0.95)]", text: "text-purple-100" },
} as const;

export function ObjectivePointer({ engineRef, kind = "objective" }: { engineRef: React.MutableRefObject<GameEngine | null>; kind?: keyof typeof LOOKS }) {
  const look = LOOKS[kind];
  const box = useRef<HTMLDivElement>(null);
  const arrow = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let raf = 0;
    const draw = () => {
      const engine = engineRef.current;
      const o = (kind === "waypoint" ? engine?.getWaypointIndicator() : engine?.getObjectiveIndicator()) ?? null;
      const el = box.current;
      if (el) {
        const shown = !!o && o.distance > HIDE_WITHIN;
        el.style.display = shown ? "flex" : "none";
        if (o && shown) {
          el.style.left = `${o.x * 100}%`;
          el.style.top = `${o.y * 100}%`;
          if (arrow.current) {
            arrow.current.style.display = o.edge ? "block" : "none";
            arrow.current.style.transform = `rotate(${o.angle}rad) translateY(-26px)`;
          }
          if (label.current) label.current.textContent = o.distance >= 1000 ? `${(o.distance / 1000).toFixed(1)} km` : `${Math.round(o.distance)} m`;
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [engineRef, kind]);

  return (
    <div ref={box} className="pointer-events-none fixed z-10 -translate-x-1/2 -translate-y-1/2 flex-col items-center" style={{ display: "none" }}>
      <div ref={arrow} className="absolute top-1/2 left-1/2 -mt-2 -ml-2 h-4 w-4 origin-center">
        <svg viewBox="0 0 16 16" className="h-4 w-4" style={{ filter: `drop-shadow(0 0 4px ${look.glow})` }}>
          <path d="M8 0 L16 14 L8 10 L0 14 Z" fill={look.fill} />
        </svg>
      </div>
      <span className={`animate-pulse text-xl leading-none ${look.mark}`}>{kind === "waypoint" ? "⬥" : "◆"}</span>
      <span ref={label} className={`mt-0.5 rounded-sm bg-black/50 px-1 text-[10px] font-semibold tabular-nums ${look.text} [text-shadow:0_1px_2px_rgba(0,0,0,0.9)]`} />
    </div>
  );
}
