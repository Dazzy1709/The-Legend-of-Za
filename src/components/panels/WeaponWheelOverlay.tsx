// src/components/panels/WeaponWheelOverlay.tsx
// The weapon wheel: every weapon the player owns (from the bag) round a
// ring, each on its tier's card with its level — pick one to hold it.
import { useEffect } from "react";
import type { WeaponKind } from "../../types";
import type { WeaponProgress } from "../../babylon/progression/Progression";
import { XpBar } from "../hud/LevelBits";
import { wheelSlots } from "../hud/weaponSlots";
import { WeaponCard } from "../shared/WeaponIcon";
import { WEAPON_TIERS, weaponTier } from "../../content/items/weaponCatalog";

interface WeaponWheelOverlayProps {
  equipped: WeaponKind | null;
  /** Weapons the player has — only these sit on the wheel. */
  owned: WeaponKind[];
  onSelect: (weapon: WeaponKind) => void;
  onUnequip: () => void;
  onClose: () => void;
  /** Each weapon's level/XP — its tier card and the bar under it. */
  weapons?: Record<WeaponKind, WeaponProgress>;
  /** A Zombies run's arsenal tiers (0–3): shown in place of the weapons' own levels — they don't come into a run. */
  runTiers?: Partial<Record<WeaponKind, number>>;
}

export function WeaponWheelOverlay({ equipped, owned, onSelect, onUnequip, onClose, weapons, runTiers }: WeaponWheelOverlayProps) {
  const slots = wheelSlots(owned);
  // The ring grows with the number of weapons so the cards never overlap.
  const radius = Math.max(110, slots.length * 17);
  const box = radius * 2 + 110;

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      const slot = slots.find((s) => s.key === e.key);
      if (slot) onSelect(slot.kind);
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [slots, onSelect, onClose]);

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[radial-gradient(circle,rgba(30,20,10,0.72),rgba(0,0,0,0.88))]" onClick={onClose}>
      <div className="relative origin-center max-sm:scale-75 short:scale-75" style={{ width: box, height: box }}>
        {/* The wheel itself: a ring of gilt iron, notched. */}
        <div className="med-wheel-ring absolute rounded-full" style={{ width: radius * 2, height: radius * 2, left: 55, top: 55 }} />

        {slots.map((slot, i) => {
          const angle = (i / slots.length) * Math.PI * 2 - Math.PI / 2;
          const x = radius + Math.cos(angle) * radius + 55;
          const y = radius + Math.sin(angle) * radius + 55;
          const runTier = runTiers?.[slot.kind];
          const progress = runTier === undefined ? weapons?.[slot.kind] : undefined;
          const level = progress?.level ?? 1;
          return (
            <button
              key={slot.kind}
              onClick={(e) => {
                e.stopPropagation();
                onSelect(slot.kind);
              }}
              title={
                runTier !== undefined
                  ? `${slot.label} — tier ${runTier + 1}, ${WEAPON_TIERS[runTier].name}`
                  : `${slot.label} — ${weaponTier(level).name}, level ${level}${progress ? `, ${progress.damage} damage` : ""}`
              }
              className={`absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-0.5 transition-transform hover:scale-110 ${equipped === slot.kind ? "scale-110" : ""}`}
              style={{ left: x, top: y }}
            >
              <WeaponCard kind={slot.kind} level={level} size={62} selected={equipped === slot.kind} runTier={runTier} />
              {runTier !== undefined && (
                <span className="text-[9px] font-semibold tracking-wider uppercase" style={{ color: WEAPON_TIERS[runTier].color, textShadow: "0 1px 2px #000" }}>
                  Tier {runTier + 1} · {WEAPON_TIERS[runTier].name}
                </span>
              )}
              <span className="font-display text-[10px] font-semibold text-amber-50" style={{ textShadow: "0 1px 2px #000" }}>
                {slot.label} {slot.key && <span className="text-amber-200/60">({slot.key})</span>}
              </span>
              {progress && <XpBar xp={progress.xp} xpToNext={progress.xpToNext} tone="weapon" className="w-14" />}
            </button>
          );
        })}

        <button
          onClick={(e) => {
            e.stopPropagation();
            onUnequip();
          }}
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex h-20 w-20 items-center justify-center rounded-full border-2 border-[#9a7734] bg-[radial-gradient(circle_at_50%_38%,#4a331d,#150e08_72%)] font-display text-[10px] tracking-[0.12em] text-amber-100/85 uppercase shadow-[0_0_0_1px_#000,inset_0_0_0_3px_rgba(0,0,0,0.55),inset_0_0_0_4px_rgba(214,174,96,0.3)] hover:border-amber-200 hover:text-amber-50"
        >
          Sheathe
        </button>
        {slots.length === 0 && <p className="absolute inset-x-0 bottom-2 text-center font-serif text-sm text-amber-100/70">No weapons yet — open chests or visit a Headshop.</p>}
      </div>
    </div>
  );
}
