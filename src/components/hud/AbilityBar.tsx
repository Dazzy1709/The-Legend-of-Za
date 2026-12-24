// src/components/hud/AbilityBar.tsx
// His magic's abilities along the bottom of the screen (a computer's), as a MOBA's: a square for each — its icon in the magic's
// colour, its key in the corner — darkened by a sweep while it waits, the seconds left on it, flashing as it's ready again. Click one
// and it goes (as its key would). Beside them, the shield and putting the magic away. Polls the engine; shown with magic up only.

import { useEffect, useRef, useState } from "react";
import type { GameEngine } from "../../babylon/core/GameEngine";
import type { AbilitySlot } from "../../babylon/player/PlayerController";
import { MAGIC_ELEMENTS, type MagicElement } from "../../content/magic";
import { ABILITIES, type Icon } from "./abilities";

const KEYS: Record<AbilitySlot, string> = { attack: "F", second: "Q", third: "E", jump: "Space" };

type Bar = { element: MagicElement; slots: { id: AbilitySlot; wait: number; of: number; recast?: number; locked?: boolean }[] };

export function AbilityBar({ engine }: { engine: GameEngine }) {
  const [bar, setBar] = useState<Bar | null>(() => engine.getAbilityBar());
  const last = useRef("");
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const b = engine.getAbilityBar();
      // (Only re-rendered when something shown changes — a tenth of a second's step in a wait, a slot coming or going.)
      const key = b ? b.element + b.slots.map((s) => `${s.id}${Math.ceil(s.wait * 10)}r${s.recast ?? 0}${s.locked ? "L" : ""}`).join() : "";
      if (key !== last.current) {
        last.current = key;
        setBar(b);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [engine]);
  if (!bar) return null;
  const css = MAGIC_ELEMENTS[bar.element].css;
  return (
    <div className="absolute bottom-[68px] left-[calc(50%+56px)] flex items-end gap-2">
      {bar.slots.map((s) => {
        const ability = ABILITIES[bar.element][s.id];
        if (!ability) return null;
        const recast = s.recast ?? 0;
        // (A recast ready — Kush's blink across its dome: its own icon and name, a bright pulsing rim, a pip for each left, as a MOBA's.)
        const [name, icon] = recast > 0 ? (["Blink across the dome", "blink"] as [string, Icon]) : ability;
        const waiting = s.wait > 0.05 || !!s.locked;
        const share = s.of > 0 ? Math.min(1, s.wait / s.of) : 0;
        return (
          <button
            key={s.id}
            type="button"
            title={`${name} (${KEYS[s.id]})`}
            onClick={() => engine.triggerAbility(s.id)}
            className={`group pointer-events-auto relative h-12 w-12 overflow-hidden rounded-md border bg-stone-950/80 shadow-[0_2px_8px_rgba(0,0,0,0.6)] transition-transform active:scale-95 ${recast > 0 ? "animate-pulse border-2" : ""}`}
            style={{
              borderColor: waiting ? "rgba(255,255,255,0.15)" : recast > 0 ? css : `${css}aa`,
              boxShadow: waiting ? undefined : recast > 0 ? `0 0 14px ${css}, inset 0 0 14px ${css}66` : `0 0 8px ${css}55, inset 0 0 10px ${css}33`,
            }}
          >
            {/* Its icon, in the magic's colour. */}
            <span className="absolute inset-0 flex items-center justify-center" style={{ color: css, opacity: waiting ? 0.45 : 1, filter: waiting ? "grayscale(0.6)" : `drop-shadow(0 0 4px ${css})` }}>
              <AbilityIcon icon={icon} />
            </span>
            {/* Not to be had yet (ice's E, with no frozen floor down): dim, a lock on it. */}
            {s.locked && s.wait <= 0.05 && (
              <span className="absolute inset-0 flex items-center justify-center bg-black/55">
                <svg viewBox="0 0 24 24" className="h-4 w-4 text-stone-300">
                  <path d="M7 11 V8 a5 5 0 0 1 10 0 V11 M5 11 H19 V21 H5 Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
                </svg>
              </span>
            )}
            {/* The wait: a dark sweep round from the top, unwinding as it runs down — and the seconds left. */}
            {s.wait > 0.05 && (
              <>
                <span className="absolute inset-0" style={{ background: `conic-gradient(rgba(0,0,0,0.7) ${share * 360}deg, transparent 0deg)` }} />
                <span className="absolute inset-0 flex items-center justify-center text-sm font-bold text-white [text-shadow:0_1px_3px_rgba(0,0,0,1)]">
                  {s.wait >= 1 ? Math.ceil(s.wait) : s.wait.toFixed(1)}
                </span>
              </>
            )}
            {/* A recast's pips: one for each left. */}
            {recast > 0 && (
              <span className="absolute top-0.5 left-1/2 flex -translate-x-1/2 gap-0.5">
                {Array.from({ length: recast }, (_, i) => (
                  <span key={i} className="h-1 w-1 rounded-full" style={{ background: css, boxShadow: `0 0 3px ${css}` }} />
                ))}
              </span>
            )}
            {/* Its key, in the corner. */}
            <span className="absolute right-0.5 bottom-0.5 rounded-sm bg-black/70 px-1 text-[8px] leading-tight font-semibold text-stone-200">{KEYS[s.id]}</span>
          </button>
        );
      })}
      <div className="ml-1 flex flex-col gap-1 pb-0.5 [text-shadow:0_1px_3px_rgba(0,0,0,0.9)]">
        {(
          [
            ["C", "Shield"],
            ["X", "Put away"],
          ] as const
        ).map(([key, does]) => (
          <span key={key} className="flex items-center gap-1.5">
            <kbd className="rounded border border-white/20 bg-black/35 px-1.5 py-px font-sans text-[10px] text-stone-100">{key}</kbd>
            <span className="text-[10px] tracking-wide text-stone-300/85">{does}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

/** An ability's icon: a few strokes in its colour (currentColor). */
export function AbilityIcon({ icon, className = "h-7 w-7" }: { icon: Icon; className?: string }) {
  const common = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  const shape = (() => {
    switch (icon) {
      case "orb":
        return (
          <>
            <circle cx="16" cy="16" r="6" fill="currentColor" stroke="none" />
            <circle cx="16" cy="16" r="10" {...common} strokeWidth={1.2} opacity={0.6} />
          </>
        );
      case "bolt":
        return <path d="M18 3 L9 17 H15 L13 29 L23 13 H17 Z" fill="currentColor" stroke="none" />;
      case "field":
        return (
          <>
            <ellipse cx="16" cy="22" rx="12" ry="4" {...common} />
            <path d="M12 21 L14 16 L11 14 L15 8 M20 21 L18 16 L21 14 L17 8" {...common} strokeWidth={1.5} />
          </>
        );
      case "storm":
        return (
          <>
            <path d="M8 13 a5 5 0 0 1 4-6 a6 6 0 0 1 11 1 a4 4 0 0 1 1 8 H9 a3.5 3.5 0 0 1 -1-3 Z" fill="currentColor" stroke="none" opacity={0.85} />
            <path d="M16 18 L12 24 H16 L14 30" {...common} />
          </>
        );
      case "spikes":
        return <path d="M5 26 L10 8 L13 26 M12 26 L17 4 L21 26 M20 26 L25 10 L28 26" {...common} />;
      case "freeze":
        return (
          <>
            <circle cx="16" cy="16" r="11" {...common} strokeWidth={1.2} opacity={0.6} />
            <path d="M16 7 V25 M8.2 11.5 L23.8 20.5 M8.2 20.5 L23.8 11.5" {...common} />
          </>
        );
      case "iceball":
        return (
          <>
            <circle cx="12" cy="11" r="5" fill="currentColor" stroke="none" />
            <path d="M6 28 L9 20 L11 28 M14 28 L18 17 L21 28 M22 28 L25 21 L27 28" {...common} strokeWidth={1.6} />
          </>
        );
      case "blades":
        return <path d="M5 20 Q16 4 28 10 M5 26 Q17 12 27 18" {...common} />;
      case "dash":
        return <path d="M4 12 H16 M2 17 H18 M5 22 H15 M18 9 L27 17 L18 25" {...common} />;
      case "sphere":
        return (
          <>
            <circle cx="16" cy="16" r="11" {...common} />
            <path d="M9 13 Q16 9 22 14 M10 20 Q16 16 23 21" {...common} strokeWidth={1.4} />
          </>
        );
      case "leaves":
        return <path d="M8 24 Q6 12 18 8 Q20 20 8 24 Z M16 26 Q20 16 28 16 Q26 25 16 26 Z" fill="currentColor" stroke="none" />;
      case "burst":
        return (
          <>
            <circle cx="16" cy="16" r="4" fill="currentColor" stroke="none" />
            <path d="M16 4 V9 M16 23 V28 M4 16 H9 M23 16 H28 M7.5 7.5 L11 11 M21 21 L24.5 24.5 M7.5 24.5 L11 21 M21 11 L24.5 7.5" {...common} />
          </>
        );
      case "tornado":
        return <path d="M5 6 H27 M7 11 H24 M10 16 H21 M12 21 H18 M14 26 H16" {...common} />;
      case "wings":
        return <path d="M16 20 Q8 18 4 6 Q10 10 14 10 Q11 14 16 20 Q21 14 18 10 Q22 10 28 6 Q24 18 16 20 Z" fill="currentColor" stroke="none" />;
      case "meteor":
        return (
          <>
            <circle cx="20" cy="22" r="5" fill="currentColor" stroke="none" />
            <path d="M5 5 L16 17 M10 4 L18 13 M4 10 L13 18" {...common} strokeWidth={1.6} />
          </>
        );
      case "beam":
        return (
          <>
            <circle cx="7" cy="16" r="4" fill="currentColor" stroke="none" />
            <path d="M11 13 H29 M11 19 H29" {...common} />
          </>
        );
      case "pull":
        return <path d="M4 16 H12 M28 16 H20 M16 4 V12 M16 28 V20 M9 13 L12 16 L9 19 M23 13 L20 16 L23 19 M13 9 L16 12 L19 9 M13 23 L16 20 L19 23" {...common} />;
      case "clock":
        return (
          <>
            <circle cx="16" cy="16" r="11" {...common} />
            <path d="M16 9 V16 L21 19" {...common} />
          </>
        );
      case "dome":
        return (
          <>
            <path d="M4 24 A12 12 0 0 1 28 24 Z" {...common} />
            <path d="M12 24 L14 18 L12 15 L15 10" {...common} strokeWidth={1.4} />
          </>
        );
      case "blink":
        return (
          <>
            <path d="M8 6 V26 M24 6 V26" {...common} strokeWidth={1.4} opacity={0.6} />
            <path d="M11 16 H21 M17 11 L22 16 L17 21" {...common} />
          </>
        );
      case "float":
        return <path d="M16 4 L10 11 H14 V18 H18 V11 H22 Z M12 22 L11 28 M16 22 V29 M20 22 L21 28" fill="currentColor" stroke="currentColor" strokeWidth={1.2} strokeLinecap="round" />;
    }
  })();
  return (
    <svg viewBox="0 0 32 32" className={className}>
      {shape}
    </svg>
  );
}
