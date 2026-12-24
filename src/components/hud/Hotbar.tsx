// src/components/hud/Hotbar.tsx
// The first seven things in the bag, side by side along the bottom of the screen under the magic's emblem (after League of Legends' old
// ability bar): one bronze-bound bar, a socket for each, on the keys 1 to 7. A weapon's taken up or put away, a bud's used.

import { useEffect, useState } from "react";
import type { InventoryEntry, WeaponKind } from "../../types";
import { HOTBAR_SLOTS, bagItems } from "../../content/items/bag";
import { STRAINS } from "../../content/items/strains";
import { WEAPON_DEFS, weaponTier } from "../../content/items/weaponCatalog";
import type { ProgressionSnapshot } from "../../babylon/progression/Progression";
import { tapHandlers } from "../controls/tap";
import { ItemIcon } from "../shared/ItemIcon";
import { WeaponCard } from "../shared/WeaponIcon";
import { XpBar } from "./LevelBits";

export function Hotbar({
  weapons,
  inventory,
  order,
  equipped,
  progression,
  touch,
  onUse,
}: {
  weapons: WeaponKind[];
  inventory: InventoryEntry[];
  order: string[];
  equipped: WeaponKind | null;
  progression: ProgressionSnapshot | null;
  touch: boolean;
  /** The slot's been pressed (the same as its key). */
  onUse: (slot: number) => void;
}) {
  const items = bagItems(weapons, inventory, order).slice(0, HOTBAR_SLOTS);
  // On a touch screen: in the gap between the stick (its right edge ~145 px in) and the buttons (~235 px from the right), small enough to
  // fit it — it ran under the Run button on a small phone (the user, 2026-11-27).
  const width = useViewportWidth();
  const cell = touch ? Math.max(28, Math.min(40, Math.floor((width - 380 - 36) / HOTBAR_SLOTS))) : 46;
  return (
    <div
      className="med-plate pointer-events-auto fixed bottom-[calc(env(safe-area-inset-bottom)+4px)] left-1/2 z-10 flex -translate-x-1/2 items-center gap-1 p-1.5 compact:gap-0.5! compact:p-1!"
      style={touch ? { left: "calc((100vw - 90px) / 2)" } : undefined}
    >
      {Array.from({ length: HOTBAR_SLOTS }, (_, slot) => {
        const item = items[slot];
        const held = item?.type === "weapon" && item.kind === equipped;
        const level = item?.type === "weapon" ? (progression?.weapons[item.kind]?.level ?? 1) : 1;
        const progress = item?.type === "weapon" ? progression?.weapons[item.kind] : undefined;
        const title = !item
          ? "Empty"
          : item.type === "weapon"
            ? `${WEAPON_DEFS[item.kind].name} — ${weaponTier(level).name}, level ${level}`
            : `${STRAINS[item.strainId]?.name} — ${item.quantity} g. ${STRAINS[item.strainId]?.description}`;
        return (
          <button
            key={slot}
            {...(item ? tapHandlers(() => onUse(slot)) : {})}
            disabled={!item}
            title={title}
            aria-label={`Slot ${slot + 1}: ${title}`}
            style={{ width: cell, height: cell }}
            className={`med-slot relative flex touch-none select-none items-center justify-center overflow-visible transition-transform ${held ? "med-slot-on" : ""} ${item ? "hover:border-amber-200 active:scale-95" : "cursor-default opacity-50"}`}
          >
            {item?.type === "weapon" && <WeaponCard kind={item.kind} level={level} size={cell - 6} selected={held} />}
            {item?.type === "strain" && <ItemIcon strainId={item.strainId} size={cell - 16} />}
            {/* Its key, in the corner. */}
            {!touch && <span className="font-display pointer-events-none absolute left-0.5 -top-0.5 text-[10px] text-amber-100 [text-shadow:0_1px_2px_#000,0_0_2px_#000]">{slot + 1}</span>}
            {/* How many grams. */}
            {item?.type === "strain" && <span className="med-tag font-display pointer-events-none absolute -right-1 -bottom-1 px-0.5 text-[9px] leading-tight">{item.quantity}g</span>}
            {/* The weapon's way to its next level. */}
            {progress && <XpBar xp={progress.xp} xpToNext={progress.xpToNext} tone="weapon" className="pointer-events-none absolute inset-x-0.5 bottom-0" />}
          </button>
        );
      })}
    </div>
  );
}

/** The window's width, kept up to date as it turns or resizes. */
function useViewportWidth(): number {
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return width;
}
