// src/components/panels/WeaponStorePanel.tsx
// The Headshop in the Handelsviertel: buy weapons with gold. Some
// stay locked until the story gets far enough (see content/items/weapons.ts).

import { useState } from "react";
import type { WeaponKind } from "../../types";
import { AMMO_PACK_PRICE, AMMO_ROUNDS_PER_PACK, ammoPrice, WEAPON_STORE } from "../../content/items/weapons";
import { WeaponCard } from "../shared/WeaponIcon";
import { ABILITIES, SPECIAL_UNLOCK_LEVEL, WEAPON_DEFS, weaponDamageAt, weaponSpeedName, AWAKEN_LEVEL, ELEMENTS } from "../../content/items/weaponCatalog";
import { PANEL, PANEL_BACKDROP, PANEL_BUTTON, PANEL_CLOSE, PANEL_HEAD, PANEL_PROBLEM, PANEL_ROW, PANEL_RULE, PANEL_TITLE } from "../shared/panelStyle";

interface WeaponStorePanelProps {
  gold: number;
  owned: WeaponKind[];
  /** No slot free in the bag. */
  bagFull: boolean;
  /** Whether a story flag is set (locks items until the story gets there). */
  hasFlag: (flag: string) => boolean;
  /** The player's level (some weapons wait for it). */
  level: number;
  onBuy: (weapon: WeaponKind) => void;
  /** The pistol's spare rounds, once owned (null before). */
  ammo: { reserve: number; maxReserve: number } | null;
  /** Buys up to `rounds` spare rounds (as many as fit) for `price` gold. */
  onBuyAmmo: (rounds: number, price: number) => void;
  onClose: () => void;
}

export function WeaponStorePanel({ gold, owned, bagFull, hasFlag, level, onBuy, ammo, onBuyAmmo, onClose }: WeaponStorePanelProps) {
  const [problem, setProblem] = useState<string | null>(null);
  const missing = ammo ? ammo.maxReserve - ammo.reserve : 0;
  const pack = Math.min(AMMO_ROUNDS_PER_PACK, missing);
  const buyAmmo = (rounds: number) => {
    const price = ammoPrice(rounds);
    if (gold < price) {
      setProblem(`Not enough gold: you need ${price - gold} more.`);
      return;
    }
    setProblem(null);
    onBuyAmmo(rounds, price);
  };

  return (
    <div className={PANEL_BACKDROP}>
      <div className={`${PANEL} max-w-lg`}>
        <div className={PANEL_HEAD}>
          <div>
            <span className={PANEL_TITLE}>Headshop</span>
            <span className="ml-3 text-xs text-amber-300 tabular-nums">◆ {gold}</span>
          </div>
          <button onClick={onClose} className={PANEL_CLOSE}>
            Close
          </button>
          <span className={PANEL_RULE} />
        </div>

        {problem && <div className={PANEL_PROBLEM}>{problem}</div>}

        <div className="flex max-h-[62dvh] flex-col gap-1.5 overflow-y-auto p-3">
          {WEAPON_STORE.map((item) => {
            const locked = (item.requiresFlag ? !hasFlag(item.requiresFlag) : false) || (item.requiresLevel ? level < item.requiresLevel : false);
            const def = WEAPON_DEFS[item.kind];
            const isOwned = owned.includes(item.kind);
            return (
              <div key={item.kind} className={`flex items-center justify-between gap-3 px-3 py-2 ${PANEL_ROW} ${def.ability ? "border-amber-300/30!" : ""}`}>
                <div className="flex min-w-0 items-center gap-3">
                  {/* Its card at the level it comes at: every weapon starts at 1. */}
                  <div className={`shrink-0 ${locked ? "opacity-40 grayscale" : ""}`}>
                    <WeaponCard kind={item.kind} level={1} size={46} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm text-stone-100">
                      {item.name} {locked && <span className="text-stone-500">🔒</span>}
                      {def.ability && <span className="ml-1.5 font-display text-[9px] tracking-[0.18em] text-amber-300 uppercase">Special</span>}
                    </p>
                    <p className="text-xs text-stone-400">{locked ? item.lockedHint : item.description}</p>
                    {!locked && (
                      <p className="mt-0.5 text-[10px] text-stone-300 tabular-nums">
                        {weaponDamageAt(item.kind, 1)} dmg{def.type === "melee" ? ` · ${weaponSpeedName(item.kind)}${def.heavy ? " · Heavy" : ""}` : ""}
                        {def.staff ? ` · recharges ${def.staff.recharge >= 9 ? "quickly" : def.staff.recharge >= 7 ? "steadily" : "slowly"}` : ""}
                      </p>
                    )}
                    {!locked && def.ability && (
                      <p className="text-[10px] leading-snug text-amber-200/90">
                        ✦ From level {SPECIAL_UNLOCK_LEVEL}: {ABILITIES[def.ability].name} — {ABILITIES[def.ability].text}
                      </p>
                    )}
                    {!locked && def.awakens && (
                      <p className="text-[10px] leading-snug text-sky-200/80">
                        ✧ From level {AWAKEN_LEVEL}: {ABILITIES[def.awakens].name} — {ABILITIES[def.awakens].text}
                      </p>
                    )}
                    {!locked && def.staff && (
                      <p className="text-[10px] leading-snug text-sky-200/90">
                        ⚡ {ELEMENTS[def.staff.element].name}: {ELEMENTS[def.staff.element].text}
                      </p>
                    )}
                  </div>
                </div>
                {isOwned ? (
                  <span className="shrink-0 font-display text-[11px] tracking-[0.15em] text-emerald-300 uppercase">Owned</span>
                ) : (
                  <button
                    disabled={locked}
                    onClick={() => {
                      if (gold < item.price) {
                        setProblem(`Not enough gold for the ${item.name}: you need ${item.price - gold} more.`);
                        return;
                      }
                      if (bagFull) {
                        setProblem("Your bag's full — drop or sell something first.");
                        return;
                      }
                      setProblem(null);
                      onBuy(item.kind);
                    }}
                    className={PANEL_BUTTON}
                  >
                    {locked ? (item.requiresLevel && level < item.requiresLevel ? `Lv ${item.requiresLevel}` : "Locked") : item.price === 0 ? "Free" : `◆ ${item.price}`}
                  </button>
                )}
              </div>
            );
          })}
          {ammo && owned.includes("gun") && (
            <div className={`flex items-center justify-between gap-3 px-3 py-2 ${PANEL_ROW}`}>
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-[46px] w-[46px] shrink-0 items-center justify-center border border-amber-100/10 bg-black/40 text-2xl">🧰</div>
                <div className="min-w-0">
                  <p className="text-sm text-stone-100">Blunderbud rounds</p>
                  <p className="text-xs text-stone-500">
                    {ammo.reserve} / {ammo.maxReserve} spare · {AMMO_ROUNDS_PER_PACK} for {AMMO_PACK_PRICE}g
                  </p>
                </div>
              </div>
              {missing <= 0 ? (
                <span className="shrink-0 font-display text-[11px] tracking-[0.15em] text-emerald-300 uppercase">Full</span>
              ) : (
                <div className="flex shrink-0 gap-1.5">
                  <button onClick={() => buyAmmo(pack)} className={PANEL_BUTTON}>
                    +{pack} · {ammoPrice(pack)}g
                  </button>
                  {missing > pack && (
                    <button onClick={() => buyAmmo(missing)} className={PANEL_BUTTON}>
                      Fill · {ammoPrice(missing)}g
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
