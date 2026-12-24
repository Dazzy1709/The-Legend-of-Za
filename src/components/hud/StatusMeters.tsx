// src/components/hud/StatusMeters.tsx
// Fast-changing bits of the player's status that the engine owns and the
// HUD polls every frame (only re-rendering when what's shown changes):
// the sprint stamina bar (cardio) and the active stat buffs' countdowns.

import { useEffect, useRef, useState } from "react";
import { GameEngine } from "../../babylon/core/GameEngine";
import type { StatName } from "../../types";

type EngineRef = React.MutableRefObject<GameEngine | null>;

/** Polls `read` every animation frame; `same` decides whether the value changed enough to re-render. */
function usePolled<T>(engineRef: EngineRef, read: (engine: GameEngine) => T, same: (a: T, b: T) => boolean, initial: T): T {
  const [value, setValue] = useState<T>(initial);
  useEffect(() => {
    let raf = 0;
    const poll = () => {
      const engine = engineRef.current;
      if (engine) {
        const next = read(engine);
        setValue((prev) => (same(prev, next) ? prev : next));
      }
      raf = requestAnimationFrame(poll);
    };
    raf = requestAnimationFrame(poll);
    return () => cancelAnimationFrame(raf);
  }, [engineRef, read, same]);
  return value;
}

/** The bars' look: a pointed blade of colour in a gilt frame (see .med-bar in index.css). */
const BAR_FRAME = "med-bar";
const BAR_TRACK = "med-bar-track";

const readStamina = (engine: GameEngine) => engine.getStamina();
const sameStamina = (a: { fraction: number; exhausted: boolean }, b: { fraction: number; exhausted: boolean }) =>
  Math.round(a.fraction * 100) === Math.round(b.fraction * 100) && a.exhausted === b.exhausted;

/** The sprint-stamina meter (cardio) — a slim labelled bar under the level and health. Turns red while exhausted. */
export function StaminaBar({ engineRef }: { engineRef: EngineRef }) {
  const stamina = usePolled(engineRef, readStamina, sameStamina, { fraction: 1, exhausted: false });
  return (
    <div className="flex items-center gap-2" title="Stamina (Cardio)">
      <span
        className={`font-display w-14 shrink-0 text-[9px] tracking-[0.18em] uppercase drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] sm:text-[10px] compact:hidden! ${stamina.exhausted ? "text-red-400" : "text-amber-100/80"}`}
      >
        {stamina.exhausted ? "Winded" : "Stamina"}
      </span>
      <div className={`${BAR_FRAME} h-2.5 flex-1 compact:h-2!`}>
        <div className={BAR_TRACK}>
          <div
            className={`h-full transition-[width] duration-150 ${stamina.exhausted ? "bg-linear-to-r from-red-950 to-red-700" : "bg-linear-to-r from-emerald-950 via-emerald-700 to-lime-600"}`}
            style={{ width: `${Math.round(stamina.fraction * 100)}%` }}
          />
        </div>
      </div>
    </div>
  );
}

type LeapCharge = ReturnType<GameEngine["getLeapCharge"]>;
const readLeap = (engine: GameEngine) => engine.getLeapCharge();
const sameLeap = (a: LeapCharge, b: LeapCharge) => Math.round(a.fraction * 40) === Math.round(b.fraction * 40) && a.ready === b.ready && a.show === b.show;

/**
 * The sprint attack's charge (2026-11-27): a slim bar under the stamina, filling as he runs — full, it glows gold and a press while
 * running is the leap; the leap empties it. Only there with a blade in hand, while it's filling or has something in it.
 */
export function LeapBar({ engineRef }: { engineRef: EngineRef }) {
  const leap = usePolled(engineRef, readLeap, sameLeap, { fraction: 0, ready: false, show: false });
  return (
    <div className={`flex items-center gap-2 transition-opacity duration-300 ${leap.show ? "opacity-100" : "opacity-0"}`} title="Leap attack charge" aria-hidden={!leap.show}>
      <span
        className={`font-display w-14 shrink-0 text-[9px] tracking-[0.18em] uppercase drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] sm:text-[10px] compact:hidden! ${leap.ready ? "text-amber-300" : "text-amber-100/70"}`}
      >
        {leap.ready ? "Leap!" : "Leap"}
      </span>
      <div className={`${BAR_FRAME} h-1.5 w-28 sm:w-36 compact:w-20! ${leap.ready ? "shadow-[0_0_8px_rgba(251,191,36,0.7)]" : ""}`}>
        <div className={BAR_TRACK}>
          <div
            className={`h-full ${leap.ready ? "bg-linear-to-r from-amber-600 via-amber-300 to-yellow-100" : "bg-linear-to-r from-amber-950 via-amber-700 to-amber-500"}`}
            style={{ width: `${Math.round(leap.fraction * 100)}%` }}
          />
        </div>
      </div>
    </div>
  );
}

type Regen = ReturnType<GameEngine["getRegen"]>;
const readRegen = (engine: GameEngine) => engine.getRegen();
const readShield = (engine: GameEngine) => engine.getComboShield();
const sameShield = (a: { hp: number; left: number }, b: { hp: number; left: number }) => Math.round(a.hp) === Math.round(b.hp) && a.left < 2 === b.left < 2;
const sameRegen = (a: Regen, b: Regen) => Math.round(a.left) === Math.round(b.left) && Math.ceil(a.seconds) === Math.ceil(b.seconds);

/** How long a heal's glow and "+N HP" stay up (ms). */
const HEAL_FLASH_MS = 1600;

/**
 * The health bar — and, so a heal can't be missed: the health it brought glowing bright green on the bar, a "+N HP" beside the numbers
 * and a green pulse round the screen's edge; a slow mend's health still to come shown ahead on the bar, shimmering, with its seconds.
 */
export function HealthBar({ engineRef, hp, maxHp }: { engineRef: EngineRef; hp: number; maxHp: number }) {
  const regen = usePolled(engineRef, readRegen, sameRegen, { left: 0, seconds: 0 });
  const shield = usePolled(engineRef, readShield, sameShield, { hp: 0, max: 0, left: 0 });
  const [flash, setFlash] = useState<{ amount: number; from: number; key: number; big: boolean } | null>(null);
  const last = useRef(hp);
  // A blow: what it took shown pale on the bar, draining away after it.
  const [hurt, setHurt] = useState<{ from: number; key: number } | null>(null);
  useEffect(() => {
    const before = last.current;
    last.current = hp;
    if (hp < before && hp > 0) setHurt((h) => ({ from: Math.max(before, h?.from ?? 0), key: (h?.key ?? 0) + 1 }));
    // (Up from nothing is a respawn, not a heal.)
    if (hp <= before || before <= 0) return;
    // (Big: a heal at once — the screen's edge pulses; a slow mend's small ticks only add up on the bar.)
    const big = hp - before >= maxHp * 0.08;
    setFlash((f) => (f ? { amount: f.amount + (hp - before), from: f.from, key: f.key + 1, big: big || f.big } : { amount: hp - before, from: before, key: 1, big }));
  }, [hp, maxHp]);
  useEffect(() => {
    if (!hurt) return;
    const t = setTimeout(() => setHurt(null), 900);
    return () => clearTimeout(t);
  }, [hurt]);
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), HEAL_FLASH_MS);
    return () => clearTimeout(t);
  }, [flash]);
  const pct = (v: number) => `${Math.max(0, Math.min(100, (v / Math.max(1, maxHp)) * 100))}%`;
  const healing = regen.left > 0.5;
  return (
    <div className="flex items-center gap-2">
      <div key={flash?.big ? `glow-${flash.from}` : "still"} className={`${BAR_FRAME} h-4 w-40 sm:w-60 compact:h-2.5! compact:w-24! ${flash || healing ? "med-bar-heal" : ""}`}>
        <div className={BAR_TRACK}>
          {/* What the last blow took: pale, then gone. */}
          {hurt && hurt.from > hp && (
            <div key={`hurt-${hurt.key}`} className="absolute inset-y-0 bg-amber-100 [animation:heal-fade_900ms_ease-in_forwards]" style={{ left: pct(hp), width: pct(hurt.from - hp) }} />
          )}
          <div className="relative h-full bg-linear-to-r from-red-950 via-red-800 to-red-600 transition-all duration-300" style={{ width: pct(hp) }} />
          {/* What the heal just brought, bright green, fading back to red. */}
          {flash && (
            <div
              className="absolute inset-y-0 bg-linear-to-b from-emerald-300 to-emerald-600 [animation:heal-fade_1600ms_ease-in_forwards]"
              style={{ left: pct(Math.min(flash.from, hp)), width: pct(Math.max(0, hp - flash.from)) }}
            />
          )}
          {/* A slow mend's health still to come. */}
          {healing && (
            <div
              className="absolute inset-y-0 animate-pulse bg-[repeating-linear-gradient(135deg,rgba(74,222,128,0.65)_0_4px,rgba(22,163,74,0.35)_4px_8px)]"
              style={{ left: pct(hp), width: pct(Math.min(regen.left, maxHp - hp)) }}
            />
          )}
          {/* A combo's shield: grey over the health, from the right — what's taken before the health is (flickers as it runs out). */}
          {shield.hp > 0 && (
            <div
              className={`absolute inset-y-0 right-0 border-l border-stone-100/80 bg-linear-to-b from-stone-200/85 to-stone-400/75 ${shield.left < 2 ? "animate-pulse" : ""}`}
              style={{ width: pct(Math.min(shield.hp, maxHp)) }}
            />
          )}
        </div>
      </div>
      <span className="font-display text-[11px] text-amber-100/80 tabular-nums drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] sm:text-xs compact:text-[9px]!">
        {Math.ceil(hp)}/{Math.round(maxHp)}
        {shield.hp > 0 && <span className="ml-1 text-stone-200/90">+{Math.ceil(shield.hp)}</span>}
      </span>
      {flash && (
        <span
          key={`n-${flash.key}`}
          className="font-display text-[11px] font-bold text-emerald-300/90 tabular-nums drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)] [animation:gold-pop_1600ms_ease-out_forwards] compact:text-[10px]!"
        >
          +{Math.round(flash.amount)} HP
        </span>
      )}
      {healing && !flash && <span className="text-[10px] text-emerald-300/90 tabular-nums drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] compact:text-[8px]!">✚ {Math.ceil(regen.seconds)}s</span>}
      {/* The screen's edge, pulsing green. */}
      {flash?.big && <div key="v" className="pointer-events-none fixed inset-0 z-0 [animation:heal-vignette_900ms_ease-out_forwards] shadow-[inset_0_0_120px_30px_rgba(34,197,94,0.55)]" />}
    </div>
  );
}

type Armour = ReturnType<GameEngine["getArmour"]>;
const readArmour = (engine: GameEngine) => engine.getArmour();
const sameArmour = (a: Armour, b: Armour) => Math.round(a.fraction * 200) === Math.round(b.fraction * 200) && a.broken === b.broken && a.blocking === b.blocking && a.max === b.max;

/**
 * The armour (shield) bar, right under the health bar: how much the guard can still take. Steel-blue; brighter while the guard's up;
 * red-edged and dim while it's broken (it fills again before it can go back up).
 */
export function ArmourBar({ engineRef, className = "" }: { engineRef: EngineRef; className?: string }) {
  const a = usePolled(engineRef, readArmour, sameArmour, { fraction: 1, current: 0, max: 0, broken: false, blocking: false });
  return (
    <div className={`flex items-center gap-2 ${className}`} title={`Armour ${a.current}/${a.max} — block with a melee weapon (right mouse / B)`}>
      <div className={`${BAR_FRAME} h-2.5 w-40 sm:w-60 compact:h-2! compact:w-24!`}>
        <div className={BAR_TRACK}>
          <div
            className={`h-full transition-[width] duration-150 ${
              a.broken ? "bg-linear-to-r from-stone-800 to-stone-600" : a.blocking ? "bg-linear-to-r from-slate-500 via-slate-300 to-sky-100" : "bg-linear-to-r from-slate-800 via-slate-600 to-sky-300"
            }`}
            style={{ width: `${Math.round(a.fraction * 100)}%` }}
          />
        </div>
      </div>
      <span className="font-display flex items-center gap-0.5 text-[10px] text-slate-200/80 tabular-nums drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] compact:hidden!">
        <svg viewBox="0 0 24 24" className="h-3 w-3 fill-amber-200/80" aria-hidden>
          <path d="M12 2 21 5v8c0 5-4 8-9 9-5-1-9-4-9-9V5z" />
        </svg>
        {a.current}
      </span>
    </div>
  );
}

const STAT_SHORT: Record<StatName, string> = { strength: "ATK", endurance: "HP", cardio: "AGI", defense: "DEF" };

type BuffTimer = ReturnType<GameEngine["getBuffTimers"]>[number];
const readBuffs = (engine: GameEngine) => engine.getBuffTimers();
const sameBuffs = (a: BuffTimer[], b: BuffTimer[]) => a.length === b.length && a.every((x, i) => x.source === b[i].source && Math.ceil(x.remaining) === Math.ceil(b[i].remaining));

/** Active stat buffs as small chips: "+10 STR 1:24". */
export function BuffList({ engineRef }: { engineRef: EngineRef }) {
  const buffs = usePolled(engineRef, readBuffs, sameBuffs, [] as BuffTimer[]);
  if (buffs.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1">
      {buffs.map((b) => {
        const secs = Math.max(0, Math.ceil(b.remaining));
        return (
          <span key={b.source} title={b.source} className="med-tag px-1.5 py-0.5 text-[10px] tabular-nums text-emerald-200!">
            +{b.amount} {STAT_SHORT[b.stat]} {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, "0")}
          </span>
        );
      })}
    </div>
  );
}
