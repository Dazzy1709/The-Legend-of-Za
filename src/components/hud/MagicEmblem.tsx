// src/components/hud/MagicEmblem.tsx
// The magic's emblem (after the user's picture): a four-pointed star with curved-in sides, framed in old cracked bronze; inside it,
// a liquid of the element's colour, rising in the crystal as kills charge it (its surface rippling, bubbles going up through it, its
// level plain to see against the dark glass above it), draining as it's used; over it a bronze ring and a glassy teardrop, a spike up
// from its top, its heart a drop of glowing light. Full, it lights up and glows, breathing. Polls the engine each frame and writes
// straight to the DOM (no re-render a frame).

import { useEffect, useId, useRef } from "react";
import type { GameEngine } from "../../babylon/core/GameEngine";
import { MAGIC_ELEMENTS, MAGIC_MIN_TO_USE, type MagicElement } from "../../content/magic";

/** The star: its four points, its sides curving in (100 × 100). */
const STAR = "M50 2 Q60 40 98 50 Q60 60 50 98 Q40 60 2 50 Q40 40 50 2 Z";
/** Its inside, a little in from the frame. */
const STAR_INNER = "M50 13 Q57 43 87 50 Q57 57 50 87 Q43 57 13 50 Q43 43 50 13 Z";
/** The teardrop: its spike up top, round below. */
const DROP = "M50 8 C53 30 66 42 66 58 A16 16 0 0 1 34 58 C34 42 47 30 50 8 Z";
const HEART = "M50 38 C52 46 59 52 59 59 A9 9 0 0 1 41 59 C41 52 48 46 50 38 Z";
/** The inside's height, top to bottom (the fill rises over it). */
const FILL_TOP = 13;
const FILL_BOTTOM = 87;

export function MagicEmblem({ engineRef, element, size = 64 }: { engineRef: React.MutableRefObject<GameEngine | null>; element: MagicElement; size?: number }) {
  const fill = useRef<SVGPathElement>(null);
  const surface = useRef<SVGPathElement>(null);
  const bubbles = useRef<SVGGElement>(null);
  const heart = useRef<SVGPathElement>(null);
  const badge = useRef<HTMLDivElement>(null);
  const css = MAGIC_ELEMENTS[element].css;
  const id = useId().replace(/:/g, "");

  useEffect(() => {
    let raf = 0;
    const draw = () => {
      const magic = engineRef.current?.getMagic();
      if (magic && fill.current && badge.current && heart.current) {
        const energy = Math.max(0, Math.min(1, magic.energy));
        const full = magic.energy >= MAGIC_MIN_TO_USE;
        // The liquid: its level, its surface rippling (more as it's drunk from, with magic up), a bright line along it.
        const now = performance.now() / 1000;
        const level = FILL_BOTTOM - (FILL_BOTTOM - FILL_TOP) * energy;
        const swell = energy > 0.002 && energy < 0.998 ? (magic.active ? 2.2 : 1.4) : 0;
        let top = "";
        for (let x = 0; x <= 100; x += 10) top += `${x === 0 ? "M" : "L"}${x} ${(level + swell * Math.sin(x * 0.11 + now * 3.2) + swell * 0.5 * Math.sin(x * 0.23 - now * 2.1)).toFixed(2)} `;
        fill.current.setAttribute("d", `${top}L100 100 L0 100 Z`);
        surface.current?.setAttribute("d", top);
        surface.current?.setAttribute("opacity", energy > 0.002 && energy < 0.998 ? "1" : "0");
        // Bubbles rising through it (only where it is).
        bubbles.current?.querySelectorAll("circle").forEach((b, i) => {
          const rise = (now * (0.18 + 0.05 * i) + i * 0.37) % 1;
          const y = FILL_BOTTOM - rise * (FILL_BOTTOM - FILL_TOP);
          b.setAttribute("cy", `${y}`);
          b.setAttribute("opacity", y > level + 2 ? `${0.7 * (1 - rise * 0.5)}` : "0");
        });
        // Full (or up and burning): lit and glowing, breathing; charging: dimmer, its heart barely alight.
        const breathe = 0.6 + 0.4 * Math.sin(performance.now() / 260);
        const lit = full || magic.active;
        badge.current.style.filter = lit ? `drop-shadow(0 0 ${Math.round(5 + 9 * breathe)}px ${css})` : "drop-shadow(0 1px 2px rgba(0,0,0,0.8))";
        heart.current.style.opacity = `${lit ? 0.75 + 0.25 * breathe : 0.25 + 0.5 * energy}`;
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [engineRef, css]);

  return (
    <div ref={badge} className="pointer-events-none relative" style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" className="h-full w-full">
        <defs>
          <linearGradient id={`bronze-${id}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#c9a86a" />
            <stop offset="0.45" stopColor="#6e5a32" />
            <stop offset="0.7" stopColor="#a8884e" />
            <stop offset="1" stopColor="#4a3b20" />
          </linearGradient>
          <linearGradient id={`glass-${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={css} stopOpacity="1" />
            <stop offset="0.5" stopColor={css} stopOpacity="0.95" />
            <stop offset="1" stopColor="#000000" stopOpacity="0.55" />
          </linearGradient>
          <linearGradient id={`drop-${id}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#2a2f4a" />
            <stop offset="0.5" stopColor="#11131f" />
            <stop offset="1" stopColor="#35406a" />
          </linearGradient>
          <radialGradient id={`heart-${id}`} cx="0.5" cy="0.6" r="0.6">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="0.5" stopColor={css} />
            <stop offset="1" stopColor={css} stopOpacity="0.6" />
          </radialGradient>
          <clipPath id={`inside-${id}`}>
            <path d={STAR_INNER} />
          </clipPath>
        </defs>
        {/* The frame: cracked old bronze. */}
        <path d={STAR} fill={`url(#bronze-${id})`} stroke="#2b2212" strokeWidth="1.5" />
        <path d="M30 31 L36 35 M68 27 L64 33 M72 66 L66 63 M28 67 L35 64 M50 6 L50 12" stroke="#2b2212" strokeWidth="0.8" opacity="0.7" />
        {/* The inside: dark, and the glass of its colour filling up from the bottom. */}
        <path d={STAR_INNER} fill="rgba(10,12,16,0.9)" />
        <g clipPath={`url(#inside-${id})`}>
          <path ref={fill} d="M0 100 Z" fill={`url(#glass-${id})`} />
          <path ref={surface} d="M0 100" fill="none" stroke="#ffffff" strokeOpacity="0.85" strokeWidth="1.6" />
          <g ref={bubbles} fill="#ffffff">
            {[30, 44, 57, 68, 38, 62].map((x, i) => (
              <circle key={i} cx={x} cy={FILL_BOTTOM} r={i % 2 ? 1.1 : 1.6} opacity="0" />
            ))}
          </g>
          {/* The glass's own sheen, over all of it. */}
          <path d="M22 44 Q40 38 47 18" fill="none" stroke="#ffffff" strokeOpacity="0.28" strokeWidth="2.5" strokeLinecap="round" />
        </g>
        <path d={STAR_INNER} fill="none" stroke="#2b2212" strokeWidth="1" />
        {/* The ring behind the drop, and the eye-points either side. */}
        <circle cx="50" cy="56" r="20" fill="none" stroke={`url(#bronze-${id})`} strokeWidth="2.5" opacity="0.85" />
        <path d="M18 50 L32 48 M82 50 L68 48" stroke="#11131f" strokeWidth="2" strokeLinecap="round" />
        {/* The dark teardrop, its spike up top — and its heart, a drop of the element's light. */}
        <path d={DROP} fill={`url(#drop-${id})`} fillOpacity="0.45" stroke="#05060a" strokeWidth="1.2" />
        <path ref={heart} d={HEART} fill={`url(#heart-${id})`} />
      </svg>
    </div>
  );
}
