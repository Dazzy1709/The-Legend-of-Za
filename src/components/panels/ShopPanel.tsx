// src/components/panels/ShopPanel.tsx
import { useState } from "react";
import type { PlayerState } from "../../types.ts";
import { STRAINS, STRAIN_PRICES } from "../../content/items/strains";
import { MAX_GRAMS } from "../../content/items/bag";
import { ItemIcon } from "../shared/ItemIcon";
import { PANEL, PANEL_BACKDROP, PANEL_BUTTON, PANEL_CLOSE, PANEL_HEAD, PANEL_PROBLEM, PANEL_ROW, PANEL_RULE, PANEL_TITLE } from "../shared/panelStyle";

interface ShopPanelProps {
  player: PlayerState;
  onBuyStrain: (strainId: string) => void;
  /** How many grams of it still fit in the bag. */
  gramsThatFit: (strainId: string) => number;
  onClose: () => void;
}

// Everything a dealer sells, in his order — the heals, the refills, the boosts, the cure.
const SHOP_STRAIN_IDS = Object.keys(STRAIN_PRICES);

export function ShopPanel({ player, onBuyStrain, gramsThatFit, onClose }: ShopPanelProps) {
  // "The shop menu stays open, but a little popup appears" — rather
  // than disabling the buy button outright, every button stays
  // clickable; clicking one the player can't afford shows this instead
  // of calling onBuyStrain at all.
  const [insufficientFunds, setInsufficientFunds] = useState<{ name: string; missing: number } | null>(null);

  const handleBuy = (strainId: string) => {
    const strain = STRAINS[strainId];
    const price = STRAIN_PRICES[strainId];
    if (!strain || price === undefined) return;
    if (player.gold < price) {
      setInsufficientFunds({ name: strain.name, missing: price - player.gold });
      return;
    }
    setInsufficientFunds(null);
    onBuyStrain(strainId);
  };

  return (
    <div className={PANEL_BACKDROP}>
      <div className={`${PANEL} max-w-md`}>
        <div className={PANEL_HEAD}>
          <div>
            <span className={PANEL_TITLE}>Dealer</span>
            <span className="ml-3 text-xs text-amber-300 tabular-nums">◆ {player.gold}</span>
          </div>
          <button onClick={onClose} className={PANEL_CLOSE}>
            Close
          </button>
          <span className={PANEL_RULE} />
        </div>

        {insufficientFunds && (
          <div className={PANEL_PROBLEM}>
            Not enough gold for {insufficientFunds.name} — you need {insufficientFunds.missing} more.
          </div>
        )}

        <div className="flex max-h-[60dvh] flex-col gap-1.5 overflow-y-auto p-3">
          {SHOP_STRAIN_IDS.map((strainId) => {
            const strain = STRAINS[strainId];
            const price = STRAIN_PRICES[strainId];
            if (!strain || price === undefined) return null;
            const owned = player.inventory.find((i) => i.strainId === strainId)?.quantity ?? 0;
            return (
              <div key={strainId} className={`flex items-center justify-between gap-3 px-3 py-2 ${PANEL_ROW}`}>
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center border border-amber-100/10 bg-black/40">
                    <ItemIcon strainId={strainId} size={32} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-stone-100 text-sm truncate">
                      {strain.name}{" "}
                      <span className="text-stone-500">
                        {owned} / {MAX_GRAMS} g
                      </span>
                    </p>
                    <p className="text-stone-500 text-xs truncate">{strain.description}</p>
                  </div>
                </div>
                <button disabled={gramsThatFit(strainId) <= 0} onClick={() => handleBuy(strainId)} className={PANEL_BUTTON}>
                  {gramsThatFit(strainId) > 0 ? `◆ ${price}` : owned > 0 ? "Full" : "Bag full"}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
