// src/components/overlays/UnlockReveal.tsx
// A weapon newly on sale (its level reached, or the story far enough): a small padlock settles in the middle of the screen, its shackle
// springs up and swings open, the lock falls away into a soft gold light — and the weapon's card rises in its place, with what it is
// and where it's sold. Quick and quiet, half see-through over the game: no flashing, one clean "click" of motion. It goes by itself after a moment,
// or at a tap.

import { useEffect } from "react";
import type { WeaponKind } from "../../types";
import { WEAPON_DEFS } from "../../content/items/weaponCatalog";
import { WeaponCard } from "../shared/WeaponIcon";

/** How long it stays (ms). */
export const UNLOCK_REVEAL_MS = 2400;

export function UnlockReveal({ weapon, onDone }: { weapon: WeaponKind; onDone: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDone, UNLOCK_REVEAL_MS);
    return () => clearTimeout(t);
  }, [onDone]);
  const def = WEAPON_DEFS[weapon];

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center [animation:unlock-veil_2400ms_ease-in-out_forwards]" onClick={onDone}>
      <div className="relative flex flex-col items-center opacity-85">
        {/* The light the lock leaves behind. */}
        <div className="pointer-events-none absolute top-6 h-28 w-28 rounded-full bg-[radial-gradient(circle,rgba(251,191,36,0.25)_0%,rgba(251,191,36,0)_70%)] opacity-0 [animation:unlock-glow_2400ms_ease-out_forwards]" />
        {/* The padlock: settles in, the shackle springs open, then it falls away. */}
        <svg width="54" height="67" viewBox="0 0 84 104" className="absolute top-5 [animation:unlock-lock_2400ms_ease-in-out_forwards]" aria-hidden>
          <g className="origin-[62px_44px] [animation:unlock-shackle_2400ms_cubic-bezier(.3,1.4,.5,1)_forwards]">
            <path d="M22 46 V30 a20 20 0 0 1 40 0 V46" fill="none" stroke="#d6b26a" strokeWidth="7" strokeLinecap="round" />
          </g>
          <rect x="10" y="44" width="64" height="52" rx="7" fill="#2a2016" stroke="#d6b26a" strokeWidth="3" />
          <circle cx="42" cy="66" r="6" fill="#d6b26a" />
          <rect x="39.5" y="68" width="5" height="13" rx="2" fill="#d6b26a" />
        </svg>
        {/* What was unlocked. */}
        <div className="flex flex-col items-center opacity-0 [animation:unlock-card_2400ms_ease-out_forwards]">
          <p className="font-display text-[10px] tracking-[0.45em] text-amber-300/90 uppercase">Unlocked</p>
          <div className="mt-2">
            <WeaponCard kind={weapon} level={1} size={60} />
          </div>
          <p className="font-display mt-2.5 text-base tracking-[0.14em] text-amber-100 uppercase drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)]">{def.name}</p>
          <span className="mt-1.5 h-px w-36 bg-linear-to-r from-transparent via-amber-300/70 to-transparent" />
          <p className="mt-1.5 text-[11px] text-stone-300/90 drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">Now sold at every Headshop</p>
        </div>
      </div>
    </div>
  );
}
