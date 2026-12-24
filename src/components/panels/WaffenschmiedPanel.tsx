// src/components/panels/WaffenschmiedPanel.tsx
// The Waffenschmied: every weapon the player owns, its level and damage, the gold to take it a level further — as far as the
// character's own level allows (weaponLevelCap) — and its kill challenges, CoD-style: kills with it, the next mark and what it's worth.
// First of all, his shield (the orb he throws up — B): each level more it can take (content/items/shield).

import { useState } from "react";
import type { WeaponKind } from "../../types";
import type { ProgressionSnapshot } from "../../babylon/progression/Progression";
import {
  ABILITIES,
  MAX_WEAPON_LEVEL,
  SPECIAL_UNLOCK_LEVEL,
  WEAPON_DEFS,
  WEAPON_KILL_MILESTONES,
  WEAPON_ORDER,
  abilityUnlockLevel,
  characterLevelFor,
  weaponDamageAt,
  weaponUpgradePrice,
} from "../../content/items/weaponCatalog";
import { WeaponCard } from "../shared/WeaponIcon";
import { SHIELD_LEVEL_BONUS, SHIELD_MAX_LEVEL, SHIELD_PRICES } from "../../content/items/shield";
import { PANEL, PANEL_BACKDROP, PANEL_BUTTON, PANEL_CLOSE, PANEL_HEAD, PANEL_NOTE, PANEL_PROBLEM, PANEL_ROW, PANEL_RULE, PANEL_TITLE } from "../shared/panelStyle";

interface WaffenschmiedPanelProps {
  gold: number;
  owned: WeaponKind[];
  progression: ProgressionSnapshot | null;
  onUpgrade: (kind: WeaponKind, price: number) => void;
  /** His shield's level (0..SHIELD_MAX_LEVEL), and strengthening it a level for `price`. */
  shieldLevel: number;
  onUpgradeShield: (price: number) => void;
  onClose: () => void;
}

export function WaffenschmiedPanel({ gold, owned, progression, onUpgrade, shieldLevel, onUpgradeShield, onClose }: WaffenschmiedPanelProps) {
  const [problem, setProblem] = useState<string | null>(null);
  const weapons = WEAPON_ORDER.filter((k) => owned.includes(k));
  const characterLevel = progression?.level ?? 1;

  return (
    <div className={PANEL_BACKDROP} onClick={onClose}>
      <div className={`${PANEL} max-w-lg`} onClick={(e) => e.stopPropagation()}>
        <div className={PANEL_HEAD}>
          <div>
            <h2 className={PANEL_TITLE}>Waffenschmied</h2>
            <p className={PANEL_NOTE}>Weapon upgrades · ◆ {gold} gold</p>
          </div>
          <button className={PANEL_CLOSE} onClick={onClose}>
            Close
          </button>
          <span className={PANEL_RULE} />
        </div>
        {problem && <p className={PANEL_PROBLEM}>{problem}</p>}
        <div className="flex flex-col gap-2 overflow-y-auto p-3">
          {/* The shield: its level in pips, what it holds, the next level's price. */}
          {(() => {
            const maxed = shieldLevel >= SHIELD_MAX_LEVEL;
            const price = SHIELD_PRICES[shieldLevel] ?? 0;
            return (
              <div className={`${PANEL_ROW} flex items-center gap-3 px-3 py-2.5`}>
                <span className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-full border border-fuchsia-300/60 bg-fuchsia-500/15 shadow-[0_0_14px_rgba(232,121,249,0.45)]">
                  <span className="h-7 w-7 rounded-full border-2 border-fuchsia-200/80 bg-fuchsia-400/20" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-display text-sm tracking-[0.08em] text-amber-100">Haze Shield</p>
                  <p className="text-[11px] text-stone-300 tabular-nums">
                    Holds {Math.round((1 + SHIELD_LEVEL_BONUS * shieldLevel) * 100)}%
                    {!maxed && <span className="text-sky-200/90"> → {Math.round((1 + SHIELD_LEVEL_BONUS * (shieldLevel + 1)) * 100)}%</span>}
                  </p>
                  <div className="mt-1 flex gap-1">
                    {Array.from({ length: SHIELD_MAX_LEVEL }, (_, i) => (
                      <span key={i} className={`h-1.5 w-5 ${i < shieldLevel ? "bg-fuchsia-300" : "bg-stone-700"}`} />
                    ))}
                  </div>
                </div>
                <button
                  className={PANEL_BUTTON}
                  disabled={maxed}
                  onClick={() => {
                    if (gold < price) {
                      setProblem(`The next shield level costs ${price} gold — you're ${price - gold} short.`);
                      return;
                    }
                    setProblem(null);
                    onUpgradeShield(price);
                  }}
                >
                  {maxed ? "Max" : `◆ ${price}`}
                </button>
              </div>
            );
          })()}
          {weapons.length === 0 && <p className="px-1 py-3 text-sm text-stone-300">No weapons to work on yet.</p>}
          {weapons.map((kind) => {
            const def = WEAPON_DEFS[kind];
            const w = progression?.weapons[kind];
            const level = w?.level ?? 1;
            const cap = w?.cap ?? 10;
            const maxed = level >= MAX_WEAPON_LEVEL;
            const capped = !maxed && level >= cap;
            const price = weaponUpgradePrice(level);
            const kills = w?.kills ?? 0;
            const nextMark = WEAPON_KILL_MILESTONES.find((m) => m > kills);
            const lastMark = [...WEAPON_KILL_MILESTONES].reverse().find((m) => m <= kills) ?? 0;
            const power = def.ability ?? def.awakens;
            const powerAt = abilityUnlockLevel(kind);
            return (
              <div key={kind} className={`${PANEL_ROW} flex items-center gap-3 px-3 py-2.5`}>
                <WeaponCard kind={kind} level={level} size={46} />
                <div className="min-w-0 flex-1">
                  <p className="font-display text-sm tracking-[0.08em] text-amber-100">{def.name}</p>
                  <p className="text-[11px] text-stone-300 tabular-nums">
                    Level {level} · {weaponDamageAt(kind, level)} dmg
                    {!maxed && <span className="text-sky-200/90"> → {weaponDamageAt(kind, level + 1)}</span>}
                  </p>
                  {power && !def.staff && (
                    <p className={`text-[10px] ${level >= powerAt ? "text-amber-300" : "text-stone-400"}`}>
                      {level >= powerAt ? "✦" : "✧"} {ABILITIES[power].name} {level >= powerAt ? "awake" : `from level ${def.ability ? SPECIAL_UNLOCK_LEVEL : powerAt}`}
                    </p>
                  )}
                  {/* Its kill challenge: kills toward the next mark. */}
                  <div className="mt-1 flex items-center gap-2">
                    <span className="relative h-1.5 w-28 overflow-hidden bg-stone-800">
                      <span className="absolute inset-y-0 left-0 bg-orange-400" style={{ width: `${nextMark ? ((kills - lastMark) / (nextMark - lastMark)) * 100 : 100}%` }} />
                    </span>
                    <span className="text-[10px] text-stone-400 tabular-nums">{nextMark ? `${kills}/${nextMark} kills → +1 level` : `${kills} kills · all challenges done`}</span>
                  </div>
                  {capped && (
                    <p className="text-[10px] text-rose-300/90">
                      Needs character level {characterLevelFor(level)} to go further (you're {characterLevel}).
                    </p>
                  )}
                </div>
                <button
                  className={PANEL_BUTTON}
                  disabled={maxed || capped}
                  onClick={() => {
                    if (gold < price) {
                      setProblem(`Level ${level + 1} costs ${price} gold — you're ${price - gold} short.`);
                      return;
                    }
                    setProblem(null);
                    onUpgrade(kind, price);
                  }}
                >
                  {maxed ? "Max" : capped ? "Locked" : `◆ ${price}`}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
