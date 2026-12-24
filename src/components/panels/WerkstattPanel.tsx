// src/components/panels/WerkstattPanel.tsx
// The Werkstatt: the Budmobile's upgrades, each with its levels as pips, what the next one gives and its price — and, above them, a
// button to have the Budmobile brought round from wherever it was left — and the horse, likewise. Before Kenny's gift there's no
// Budmobile to upgrade or call yet (the horse is always his).

import { useState } from "react";
import { GARAGE_UPGRADES, type GarageLevels, type GarageUpgradeId } from "../../content/vehicles/garage";
import { PANEL, PANEL_BACKDROP, PANEL_BUTTON, PANEL_CLOSE, PANEL_HEAD, PANEL_NOTE, PANEL_PROBLEM, PANEL_ROW, PANEL_RULE, PANEL_TITLE } from "../shared/panelStyle";

interface WerkstattPanelProps {
  gold: number;
  levels: GarageLevels;
  /** Whether the player has the Budmobile yet. */
  hasBudmobile: boolean;
  onUpgrade: (id: GarageUpgradeId, price: number) => void;
  onCall: () => void;
  /** The horse brought round, as the Budmobile is. */
  onCallHorse: () => void;
  onClose: () => void;
}

export function WerkstattPanel({ gold, levels, hasBudmobile, onUpgrade, onCall, onCallHorse, onClose }: WerkstattPanelProps) {
  const [problem, setProblem] = useState<string | null>(null);

  return (
    <div className={PANEL_BACKDROP} onClick={onClose}>
      <div className={`${PANEL} max-w-lg`} onClick={(e) => e.stopPropagation()}>
        <div className={PANEL_HEAD}>
          <div>
            <h2 className={PANEL_TITLE}>Werkstatt</h2>
            <p className={PANEL_NOTE}>Upgrades for the Budmobile · ◆ {gold} gold</p>
          </div>
          <button className={PANEL_CLOSE} onClick={onClose}>
            Close
          </button>
          <span className={PANEL_RULE} />
        </div>
        {problem && <p className={PANEL_PROBLEM}>{problem}</p>}
        <div className="flex flex-col gap-2 overflow-y-auto p-3">
          <div className={`${PANEL_ROW} flex items-center justify-between gap-3 px-3 py-2.5`}>
            <div>
              <p className="font-display text-sm tracking-[0.08em] text-amber-100">Call the horse</p>
              <p className="text-xs text-stone-400">Brought round to you here, saddled — from the safe house or wherever you left it.</p>
            </div>
            <button className={PANEL_BUTTON} onClick={onCallHorse}>
              Call
            </button>
          </div>
          {!hasBudmobile ? (
            <p className="px-1 py-3 text-sm text-stone-300">
              No Budmobile to work on yet. <span className="text-stone-400">Come back once you have one of your own.</span>
            </p>
          ) : (
            <div className={`${PANEL_ROW} flex items-center justify-between gap-3 px-3 py-2.5`}>
              <div>
                <p className="font-display text-sm tracking-[0.08em] text-amber-100">Call the Budmobile</p>
                <p className="text-xs text-stone-400">Brought round to you here, from wherever you left it.</p>
              </div>
              <button className={PANEL_BUTTON} onClick={onCall}>
                Call
              </button>
            </div>
          )}
          {GARAGE_UPGRADES.map((u) => {
            const level = levels[u.id];
            const maxed = level >= u.prices.length;
            const price = maxed ? 0 : u.prices[level];
            return (
              <div key={u.id} className={`${PANEL_ROW} flex items-center justify-between gap-3 px-3 py-2.5`}>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="font-display text-sm tracking-[0.08em] text-amber-100">{u.name}</p>
                    <span className="flex gap-1" aria-label={`level ${level} of ${u.prices.length}`}>
                      {u.prices.map((_, i) => (
                        <span key={i} className={`h-1.5 w-3 ${i < level ? "bg-amber-300 shadow-[0_0_4px_rgba(252,211,77,0.7)]" : "bg-stone-700"}`} />
                      ))}
                    </span>
                  </div>
                  <p className="text-xs text-stone-400">{u.text}</p>
                  <p className="mt-0.5 text-xs text-sky-200/90">
                    {maxed ? `Fully upgraded · ${u.levelText(level)}` : `Next: ${u.levelText(level + 1)}${level > 0 ? ` (now ${u.levelText(level)})` : ""}`}
                  </p>
                </div>
                <button
                  className={PANEL_BUTTON}
                  disabled={maxed || !hasBudmobile}
                  onClick={() => {
                    if (gold < price) {
                      setProblem(`${u.name} costs ${price} gold — you're ${price - gold} short.`);
                      return;
                    }
                    setProblem(null);
                    onUpgrade(u.id, price);
                  }}
                >
                  {maxed ? "Max" : `◆ ${price}`}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
