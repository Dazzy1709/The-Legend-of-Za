// src/components/overlays/MagicTutorial.tsx
// How magic works — shown once, the first time he's in a boss fight (Chapter One's challenger), the fight held still until the player's
// ready. Laid out as the controls screen is (see ControlsScreen).

import { useEffect } from "react";

const KEYBOARD: { keys: string[]; does: string }[] = [
  { keys: ["X"], does: "Take up your magic once its bar is full, or put it away again. The emblem at the bottom shows how full it is" },
  { keys: ["F"], does: "With magic up: its attack, wherever you aim" },
  { keys: ["Q"], does: "Its second ability" },
  { keys: ["E"], does: "Its third ability, for the powers that have one" },
  { keys: ["R"], does: "Its fourth ability, for the powers that have one" },
  { keys: ["Space"], does: "With magic up: some powers carry you up into the air" },
];

const TOUCH: { keys: string[]; does: string }[] = [
  { keys: ["Emblem"], does: "Tap the emblem at the bottom to take up your magic once it's full, or to put it away again" },
  { keys: ["⚔"], does: "With magic up: its attack" },
  { keys: ["Row of buttons"], does: "Its other abilities appear in a row above your jump button" },
  { keys: ["⤒"], does: "With magic up: some powers carry you up into the air" },
];

export function MagicTutorial({ touch, onClose }: { touch: boolean; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" && e.key !== " " && e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-[3px] [animation:levelup-in_250ms_ease-out] short:p-1.5">
      <div className="flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-md border-4 border-stone-950 bg-stone-900 shadow-2xl">
        <div className="border-b-4 border-stone-950 bg-linear-to-r from-amber-950 via-stone-900 to-stone-900 px-5 py-3 short:py-2">
          <p className="text-[11px] font-bold tracking-[0.4em] text-amber-500 uppercase">Your first great fight</p>
          <p className="font-serif text-xl text-amber-100 short:text-lg">Using your magic</p>
        </div>
        <ul className="flex min-h-0 flex-col gap-2 overflow-y-auto px-5 py-4 short:gap-1 short:py-2">
          {(touch ? TOUCH : KEYBOARD).map((c) => (
            <li key={c.does} className="flex items-center gap-3 text-[13px] text-stone-300 short:text-xs">
              <span className="flex w-28 shrink-0 flex-wrap gap-1">
                {c.keys.map((k) => (
                  <kbd key={k} className="min-w-6 rounded border border-b-[3px] border-stone-600 bg-stone-800 px-1.5 py-0.5 text-center font-sans text-[11px] font-bold text-stone-100">
                    {k}
                  </kbd>
                ))}
              </span>
              <span>{c.does}</span>
            </li>
          ))}
        </ul>
        <div className="flex items-center justify-between gap-3 border-t-4 border-stone-950 bg-stone-950/60 px-5 py-3 short:py-2">
          <p className="text-[11px] text-stone-500">Kills fill the bar. While your magic is up, the bar runs down.</p>
          <button onClick={onClose} className="shrink-0 rounded-md bg-amber-500 px-5 py-2 text-sm font-bold text-stone-950 hover:bg-amber-400">
            To the fight
          </button>
        </div>
      </div>
    </div>
  );
}
