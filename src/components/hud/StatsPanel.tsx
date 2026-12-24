// src/components/hud/StatsPanel.tsx
// The player's four stats in a small box, bottom-left. A stat raised by
// an active buff shows the bonus in green beside it. It folds away to a
// small "Stats" tab — click it, or press T — and remembers which way it
// was left.

import { useEffect, useState } from "react";
import { STAT_LABELS, type ProgressionSnapshot } from "../../babylon/progression/Progression";
import type { StatName } from "../../types";

// Each with its mark: a sword, a heart, a winged heel (a wing), a shield.
const STATS: { stat: StatName; label: string; hint: string; mark: string }[] = [
  { stat: "strength", label: STAT_LABELS.strength, hint: "Damage of every hit", mark: "M20 2h2v2L10.5 15.5l1.6 1.6-1.4 1.4-2-2L5.4 20l.6.6L4.6 22 2 19.4l1.4-1.4.6.6 3.5-3.3-2-2 1.4-1.4 1.6 1.6z" },
  { stat: "endurance", label: STAT_LABELS.endurance, hint: "Max health", mark: "M12 21C5 15.5 2 12 2 8a5.2 5.2 0 0 1 10-2 5.2 5.2 0 0 1 10 2c0 4-3 7.5-10 13z" },
  {
    stat: "cardio",
    label: STAT_LABELS.cardio,
    hint: "How long you can sprint",
    mark: "M2 20c1-7 6-14 20-16-2 2-3 3-3.5 5 -1 .2-2 .6-3 1.3 1 .1 1.9.2 2.5.6-1 1.8-2.2 3-4 3.8-1 .2-2 .2-3-.1 1 .8 1.6 1.3 2 2-3 1.6-6 2.2-11 3.4z",
  },
  { stat: "defense", label: STAT_LABELS.defense, hint: "Damage you shrug off", mark: "M12 2 21 5v8c0 5-4 8-9 9-5-1-9-4-9-9V5z" },
];

const STORAGE_KEY = "zaza.statsPanelOpen";
const TOGGLE_KEY = "t";

function readOpen(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== "false";
  } catch {
    return true;
  }
}

interface StatsPanelProps {
  progression: ProgressionSnapshot;
  className?: string;
  /** Show the keyboard hint (desktop). */
  showKeyHint?: boolean;
}

export function StatsPanel({ progression, className = "", showKeyHint = true }: StatsPanelProps) {
  const [open, setOpen] = useState(readOpen);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, String(open));
    } catch {
      // Storage blocked — it just won't be remembered.
    }
  }, [open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.key.toLowerCase() !== TOGGLE_KEY) return;
      // Not while typing in a text field.
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea, [contenteditable]")) return;
      setOpen((o) => !o);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const base = `med-plate pointer-events-auto fixed z-10 ${className}`;

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className={`${base} font-display px-2.5 py-1 text-xs tracking-[0.18em] text-amber-100/90 uppercase hover:border-amber-200/40`}>
        Stats {showKeyHint && <span className="ml-1 font-sans text-[10px] text-stone-500">T</span>}
      </button>
    );
  }

  return (
    <div className={`${base} w-44 px-3.5 py-2.5`}>
      <button onClick={() => setOpen(false)} className="mb-1 flex w-full items-baseline justify-between border-b border-amber-300/25 pb-1" title="Hide stats (T)">
        <span className="font-display text-xs tracking-[0.18em] text-amber-100/90 uppercase">Stats</span>
        <span className="font-display text-[10px] text-amber-100/60">
          Level {progression.level}
          <span className="ml-1.5 text-stone-500">▾</span>
        </span>
      </button>
      {STATS.map(({ stat, label, hint, mark }) => {
        const bonus = progression.stats[stat] - progression.baseStats[stat];
        return (
          <div key={stat} title={hint} className="flex items-center gap-1.5 text-xs leading-5">
            <svg viewBox="0 0 24 24" className="h-3 w-3 shrink-0 fill-amber-300/80" aria-hidden>
              <path d={mark} />
            </svg>
            <span className="font-serif text-[13px] text-amber-50/85">{label}</span>
            <span className="mx-0.5 h-0 flex-1 translate-y-1 border-b border-dotted border-amber-200/25" />
            <span className="font-display tabular-nums text-amber-100">
              {progression.stats[stat]}
              {bonus > 0 && <span className="ml-1 text-emerald-400">+{bonus}</span>}
            </span>
          </div>
        );
      })}
    </div>
  );
}
