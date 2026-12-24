// src/components/hud/MagicBar.tsx
// Clipper's magic, once he has a power (the Haze Cave's skull): its emblem in its element's colour, its rim filling with kills, running
// down while it's taken up — with its key (X) or, on a touch screen, a tap on the emblem itself. Full, it glows. Polls the engine each frame and writes
// straight to the DOM (as the staff's bar does), so it moves smoothly without re-rendering.

import { useEffect, useRef, useState } from "react";
import type { GameEngine } from "../../babylon/core/GameEngine";
import { MAGIC_ELEMENTS, MAGIC_MIN_TO_USE, type MagicElement } from "../../content/magic";
import { tapHandlers } from "../controls/tap";
import { ABILITIES, type Icon } from "./abilities";
import { AbilityIcon } from "./AbilityBar";
import { MagicEmblem } from "./MagicEmblem";
import { RUNE_STONE } from "../controls/runeStyle";

export function MagicBar({
  engineRef,
  touch,
  onToggle,
  onBeam,
  onAbility3,
}: {
  engineRef: React.MutableRefObject<GameEngine | null>;
  touch: boolean;
  onToggle: () => void;
  /** The second ability's button (touch): Haze's beam, fire's meteor, thunder's field, ice's orb, wind's dash, grass's stun. */
  onBeam: (held: boolean) => void;
  /** The third's (touch): thunder's storm, ice's ball, wind's sphere, grass's tornado. */
  onAbility3: (held: boolean) => void;
}) {
  const [element, setElement] = useState<MagicElement | null>(null);
  const [active, setActive] = useState(false);
  const ring = useRef<HTMLDivElement>(null);
  const flare = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let raf = 0;
    // (Just ended — put away or run dry: when, so the bar can flare and say so for a moment.)
    let wasOn = false;
    let endedAt = -1e9;
    const draw = () => {
      const magic = engineRef.current?.getMagic();
      const el = magic?.element ?? null;
      setElement((was) => (was !== el ? el : was));
      const on = !!magic?.active;
      setActive((was) => (was !== on ? on : was));
      if (wasOn && !on) endedAt = performance.now();
      wasOn = on;
      const ending = Math.max(0, 1 - (performance.now() - endedAt) / 1200);
      if (magic && el) {
        const css = MAGIC_ELEMENTS[el].css;
        const full = magic.energy >= 0.999;
        // (Ended: the emblem flares in its colour and fades back — and says why.)
        if (flare.current) flare.current.style.boxShadow = ending > 0 ? `0 0 ${Math.round(6 + 26 * ending)}px ${css}` : "";
        if (label.current)
          label.current.textContent =
            ending > 0 ? (magic.energy <= 0.01 ? "Magic spent" : "Magic put away") : magic.active ? "Magic" : magic.energy < MAGIC_MIN_TO_USE ? "Charging" : full ? "Magic ready" : "Magic";
        if (ring.current) {
          ring.current.style.boxShadow = magic.active ? `0 0 18px ${css}, inset 0 0 12px ${css}` : full ? `0 0 12px ${css}` : "none";
          ring.current.style.opacity = magic.energy < MAGIC_MIN_TO_USE && !magic.active ? "0.5" : "1";
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [engineRef]);

  // (On a touch screen it hangs right under the minimap, the gold and Bag moved over to make it room — see HUD.)
  const placed = touch && !!element;
  useEffect(() => {
    if (!placed) return;
    document.documentElement.style.setProperty("--magic-slot", "3.5rem");
    return () => void document.documentElement.style.removeProperty("--magic-slot");
  }, [placed]);

  if (!element) return null;
  const def = MAGIC_ELEMENTS[element];
  return (
    <>
      {/* The emblem: always in the one place, at the bottom's middle, right over the item bar (the abilities beside it, with magic up) — filling, and draining. On a
          touch screen it's under the minimap, out of the way (2026-12-22: at the bottom's middle it covered Clipper), and is the magic's button: a
          tap takes it up, or puts it away. */}
      <div
        {...(touch ? tapHandlers(onToggle) : {})}
        role={touch ? "button" : undefined}
        aria-label={touch ? `${def.name} magic` : undefined}
        className={`fixed z-10 flex flex-col items-center ${
          touch ? "pointer-events-auto top-[7.9rem] right-2 w-[3.25rem] touch-none select-none active:scale-95 [@media(min-height:600px)]:top-[10.4rem]" : "pointer-events-none left-1/2 -translate-x-1/2 bottom-[calc(env(safe-area-inset-bottom)+66px)]"
        }`}
      >
        <div ref={touch ? ring : undefined} className="rounded-full">
          <div ref={flare} className="rounded-full">
            <MagicEmblem engineRef={engineRef} element={element} size={touch ? 46 : 68} /> {/* (a sixth bigger than it was: noticed at a glance) */}
          </div>
        </div>
        <span
          className={`flex items-center gap-1 ${touch ? "text-[7px] tracking-[0.08em] whitespace-nowrap" : "mt-0.5 text-[9px] tracking-[0.25em]"} font-semibold uppercase drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]`}
          style={{ color: def.css }}
        >
          <span ref={label}>Magic</span>
          {!touch && <span className="rounded border border-white/30 px-1 text-[8px] tracking-normal text-white/80">X</span>}
        </span>
      </div>
      {/* Magic up on a touch screen: its abilities in one row, side by side, just over the weapon / roll / jump row (on a phone to its left, clear of the emblem) — the second (the right
          mouse button / R on a computer) nearest the corner, then the third (C) leftwards. */}
      {touch && active && (
        <div className="fixed right-8 bottom-[14rem] z-20 flex flex-row-reverse gap-3 compact:right-[13.25rem]! compact:bottom-[6.25rem]! compact:gap-2!">
          <AbilityButton
            label={
              element === "haze"
                ? "Beam"
                : element === "fire"
                  ? "Meteor"
                  : element === "lightning"
                    ? "Field"
                    : element === "ice"
                      ? "Freeze"
                      : element === "wind"
                        ? "Dash"
                        : element === "kush"
                          ? "Time"
                          : "Stun"
            }
            icon={ABILITIES[element].second?.[1]}
            colour={def.css}
            onHeld={onBeam}
          />
          {element !== "haze" && element !== "fire" && (
            <AbilityButton
              label={element === "lightning" ? "Storm" : element === "ice" ? "Ice Ball" : element === "wind" ? "Sphere" : element === "kush" ? "Dome" : "Twister"}
              icon={ABILITIES[element].third?.[1]}
              colour={def.css}
              onHeld={onAbility3}
            />
          )}
        </div>
      )}
    </>
  );
}

/** One of an ability's buttons on a touch screen — its icon (the ability bar's) over its name: held while the finger's down (captured, so it
 *  lets go cleanly). */
function AbilityButton({ label, icon, colour, onHeld }: { label: string; icon?: Icon; colour: string; onHeld: (held: boolean) => void }) {
  return (
    <button
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        onHeld(true);
      }}
      onPointerUp={() => onHeld(false)}
      onPointerCancel={() => onHeld(false)}
      onLostPointerCapture={() => onHeld(false)}
      className={`flex h-14 w-14 touch-none select-none items-center justify-center rounded-full border-2 ${RUNE_STONE} flex-col text-[7px] leading-none font-semibold tracking-wider uppercase active:scale-95 compact:h-12! compact:w-12!`}
      style={{ borderColor: colour, color: colour, textShadow: `0 0 8px ${colour}` }}
      aria-label={label}
      title={label}
    >
      {icon && <AbilityIcon icon={icon} className="h-6 w-6 compact:h-5 compact:w-5" />}
      <span className={icon ? "mt-0.5" : "text-[9px]"}>{label}</span>
    </button>
  );
}
