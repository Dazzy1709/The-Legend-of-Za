// src/components/overlays/LootReveal.tsx
// What came out of a chest, in a small card over the middle of the
// screen: the chest's kind in its colour, then the loot — gold, XP, or a
// weapon on its tier's card with its level. Shown for a few seconds
// (GameScreen removes it).

import type { LootReveal as LootRevealInfo } from "../../babylon/world/LootChestManager";
import { CHEST_KINDS } from "../../content/loot/loot";
import { WEAPON_DEFS, weaponTier } from "../../content/items/weaponCatalog";
import { WeaponCard } from "../shared/WeaponIcon";

export function LootReveal({ reveal }: { reveal: LootRevealInfo & { id: number } }) {
  const kind = CHEST_KINDS[reveal.rarity];
  const { loot } = reveal;
  let main: string;
  let sub: string | null = null;
  if (loot.kind === "gold") main = `+${loot.amount.toLocaleString("en-US")} gold`;
  else if (loot.kind === "xp") main = `+${loot.amount.toLocaleString("en-US")} XP`;
  else {
    const name = WEAPON_DEFS[loot.weapon].name;
    const tier = weaponTier(loot.level).name;
    main = `${name} · ${tier} · Lv ${loot.level}`;
    sub =
      loot.outcome === "new"
        ? "New weapon — it's in your bag"
        : loot.outcome === "upgrade"
          ? `Your ${name} is now level ${loot.level}`
          : `You have a better one — +${loot.gold.toLocaleString("en-US")} gold instead`;
  }
  return (
    <div key={reveal.id} className="pointer-events-none fixed left-1/2 top-[30%] z-30 -translate-x-1/2 compact:top-[18%]!">
      <div
        className="relative flex items-center gap-3 overflow-hidden rounded-lg border-2 bg-stone-950/90 px-4 py-2.5 shadow-2xl [animation:loot-pop_420ms_ease-out]"
        style={{ borderColor: kind.color, boxShadow: `0 0 26px ${kind.color}88` }}
      >
        {loot.kind === "weapon" ? (
          <WeaponCard kind={loot.weapon} level={loot.level} size={52} />
        ) : (
          <span className="flex h-12 w-12 items-center justify-center rounded-md text-2xl" style={{ background: `${kind.color}33`, border: `2px solid ${kind.color}` }} aria-hidden>
            {loot.kind === "gold" ? "🪙" : "✨"}
          </span>
        )}
        <div className="min-w-0">
          <p className="text-[10px] font-black tracking-[0.2em] uppercase" style={{ color: kind.color }}>
            {kind.name}
          </p>
          <p className="text-sm font-bold whitespace-nowrap text-stone-50 sm:text-base">{main}</p>
          {sub && <p className="text-[11px] whitespace-nowrap text-stone-300">{sub}</p>}
        </div>
        {/* The shine sweeping across. */}
        <span className="absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/25 to-transparent [animation:loot-shine_900ms_ease-out_300ms_both]" aria-hidden />
      </div>
    </div>
  );
}
