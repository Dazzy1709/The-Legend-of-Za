// src/components/panels/CustomerSupportPanel.tsx
// Customer Support: where what's in the bag is sold for gold. A weapon pays by what it is and how far it's come — a plain one a bit under
// the Headshop's price, a high tier well over it — and goes back to the first level should he ever buy another. Buds pay by the gram.
import { useState } from "react";
import type { InventoryEntry, WeaponKind } from "../../types";
import { STRAINS } from "../../content/items/strains";
import { bagItems, strainSellPrice, weaponSellPrice } from "../../content/items/bag";
import { WEAPON_DEFS, weaponTier } from "../../content/items/weaponCatalog";
import type { WeaponProgress } from "../../babylon/progression/Progression";
import { ItemIcon } from "../shared/ItemIcon";
import { WeaponCard } from "../shared/WeaponIcon";
import { PANEL, PANEL_BACKDROP, PANEL_BUTTON, PANEL_CLOSE, PANEL_HEAD, PANEL_NOTE, PANEL_ROW, PANEL_RULE, PANEL_TITLE } from "../shared/panelStyle";

export function CustomerSupportPanel({
  gold,
  weapons,
  inventory,
  order,
  progress,
  onSellWeapon,
  onSellStrain,
  onClose,
}: {
  gold: number;
  weapons: WeaponKind[];
  inventory: InventoryEntry[];
  order: string[];
  progress?: Record<WeaponKind, WeaponProgress>;
  onSellWeapon: (weapon: WeaponKind, price: number) => void;
  onSellStrain: (strainId: string, grams: number, price: number) => void;
  onClose: () => void;
}) {
  // A weapon's a lot of work to lose to a slip: the first press asks, the second sells.
  const [asking, setAsking] = useState<WeaponKind | null>(null);
  const items = bagItems(weapons, inventory, order);
  return (
    <div className={PANEL_BACKDROP}>
      <div className={`${PANEL} max-w-md`}>
        <div className={PANEL_HEAD}>
          <div>
            <span className={PANEL_TITLE}>Customer Support</span>
            <span className="ml-3 text-xs text-amber-300 tabular-nums">◆ {gold}</span>
          </div>
          <button onClick={onClose} className={PANEL_CLOSE}>
            Close
          </button>
          <span className={PANEL_RULE} />
        </div>
        <p className={`px-4 pt-3 ${PANEL_NOTE}`}>We buy weapons and buds. The higher a weapon's tier, the more it's worth — a sold weapon starts over from level 1 if you ever get it back.</p>
        <div className="flex max-h-[60dvh] flex-col gap-1.5 overflow-y-auto p-3">
          {items.length === 0 && <p className={PANEL_NOTE}>Your bag's empty.</p>}
          {items.map((item) => {
            if (item.type === "weapon") {
              const level = progress?.[item.kind]?.level ?? 1;
              const price = weaponSellPrice(item.kind, level);
              const sure = asking === item.kind;
              return (
                <div key={item.key} className={`flex items-center justify-between gap-3 px-3 py-2 ${PANEL_ROW}`}>
                  <div className="flex min-w-0 items-center gap-3">
                    <WeaponCard kind={item.kind} level={level} size={42} />
                    <div className="min-w-0">
                      <p className="truncate text-sm text-stone-100">{WEAPON_DEFS[item.kind].name}</p>
                      <p className="truncate text-xs" style={{ color: weaponTier(level).color }}>
                        {weaponTier(level).name}, level {level}
                      </p>
                    </div>
                  </div>
                  {price <= 0 ? (
                    <span className="shrink-0 text-xs text-stone-500">Worth nothing yet</span>
                  ) : (
                    <button
                      onClick={() => {
                        if (!sure) {
                          setAsking(item.kind);
                          return;
                        }
                        setAsking(null);
                        onSellWeapon(item.kind, price);
                      }}
                      className={PANEL_BUTTON}
                    >
                      {sure ? `Sure? ◆ ${price}` : `Sell ◆ ${price}`}
                    </button>
                  )}
                </div>
              );
            }
            const each = strainSellPrice(item.strainId);
            return (
              <div key={item.key} className={`flex items-center justify-between gap-3 px-3 py-2 ${PANEL_ROW}`}>
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-[42px] w-[42px] shrink-0 items-center justify-center border border-amber-100/10 bg-black/40">
                    <ItemIcon strainId={item.strainId} size={32} />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm text-stone-100">{STRAINS[item.strainId]?.name}</p>
                    <p className="text-xs text-stone-500">
                      {item.quantity} g · ◆ {each} a gram
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <button onClick={() => onSellStrain(item.strainId, 1, each)} className={PANEL_BUTTON}>
                    1 g
                  </button>
                  {item.quantity > 1 && (
                    <button onClick={() => onSellStrain(item.strainId, item.quantity, each * item.quantity)} className={PANEL_BUTTON}>
                      All ◆ {each * item.quantity}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
