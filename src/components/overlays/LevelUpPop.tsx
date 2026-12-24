// src/components/overlays/LevelUpPop.tsx
// The moment of levelling up, in the middle of the screen for a second and
// a half: the new level slamming in over a burst of rays (green for the
// character) — or a weapon's card in its tier's colours with its new level,
// and a bigger shout when it has just reached a new tier.

import type { WeaponKind } from "../../types";
import { TIER_STARTS, WEAPON_DEFS, weaponTier } from "../../content/items/weaponCatalog";
import { WeaponCard } from "../shared/WeaponIcon";

export type LevelPop = { id: number; kind: "level"; level: number } | { id: number; kind: "weapon"; weapon: WeaponKind; level: number };

/** How long a pop is up (matches its animation). */
export const LEVEL_POP_MS = 1700;

function Rays({ color }: { color: string }) {
  return (
    <span
      aria-hidden
      className="absolute top-1/2 left-1/2 -z-10 h-40 w-40 -translate-x-1/2 -translate-y-1/2 opacity-60 [animation:level-rays_1100ms_ease-out_forwards]"
      style={{
        background: `repeating-conic-gradient(from 0deg, ${color}55 0deg 8deg, transparent 8deg 22deg)`,
        maskImage: "radial-gradient(circle, black 12%, transparent 68%)",
        WebkitMaskImage: "radial-gradient(circle, black 12%, transparent 68%)",
      }}
    />
  );
}

export function LevelUpPop({ pop }: { pop: LevelPop }) {
  if (pop.kind === "level") {
    return (
      <>
        <div
          key={`flash-${pop.id}`}
          className="pointer-events-none fixed inset-0 z-20 [animation:level-flash_450ms_ease-out_forwards]"
          style={{ boxShadow: "inset 0 0 120px 20px rgba(110, 231, 183, 0.18)" }}
        />
        <div key={pop.id} className="pointer-events-none fixed top-[21%] left-1/2 z-30 -translate-x-1/2 compact:top-[12%]!">
          <div className="relative flex flex-col items-center [animation:level-pop_1700ms_ease-out_forwards]">
            <Rays color="#6ee7b7" />
            <span className="text-xs font-black tracking-[0.5em] text-emerald-200 uppercase [text-shadow:0_2px_6px_rgba(0,0,0,0.9)]">Level up</span>
            <span className="font-serif text-5xl leading-none font-black text-emerald-300 tabular-nums [text-shadow:0_0_14px_rgba(52,211,153,0.55),0_2px_6px_rgba(0,0,0,0.9)] compact:text-4xl!">
              {pop.level}
            </span>
          </div>
        </div>
      </>
    );
  }
  const tier = weaponTier(pop.level);
  // The first level of a tier (26, 51, 76): it has just moved up one.
  const newTier = pop.level > 1 && TIER_STARTS.includes(pop.level);
  return (
    <div key={pop.id} className="pointer-events-none fixed top-[40%] left-1/2 z-30 -translate-x-1/2 compact:top-[36%]!">
      <div className="relative flex items-center gap-3 [animation:level-pop_1700ms_ease-out_forwards]">
        <Rays color={tier.color} />
        <WeaponCard kind={pop.weapon} level={pop.level} size={newTier ? 64 : 52} selected />
        <div className="[text-shadow:0_2px_6px_rgba(0,0,0,0.95)]">
          <p className="text-[10px] font-black tracking-[0.35em] uppercase" style={{ color: tier.color }}>
            {newTier ? "New tier" : "Weapon level up"}
          </p>
          <p className={`font-black whitespace-nowrap text-stone-50 ${newTier ? "text-2xl" : "text-lg"}`}>{newTier ? tier.name : `${WEAPON_DEFS[pop.weapon].name} · Lv ${pop.level}`}</p>
          {newTier && (
            <p className="text-sm font-bold whitespace-nowrap" style={{ color: tier.color }}>
              {WEAPON_DEFS[pop.weapon].name} · Lv {pop.level}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
