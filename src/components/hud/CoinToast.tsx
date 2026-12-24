// src/components/hud/CoinToast.tsx
// Gold picked up: a big gold "+12 ◆" rising beside Clipper and fading as it goes — impossible to miss — and a small box under the
// gold counter with the running total of what was just picked up. Pickups that come in close together add up in the same box.

export interface CoinPickup {
  /** Changes with every pickup, so it pops again. */
  id: number;
  amount: number;
}

export function CoinToast({ pickup }: { pickup: CoinPickup | null }) {
  if (!pickup) return null;
  return (
    <>
      <div className="pointer-events-none fixed left-1/2 top-[38%] z-20 ml-16 compact:ml-12!">
        <div key={pickup.id} className="flex items-center gap-1.5 [animation:coin-rise_1600ms_ease-out_forwards]">
          <span className="text-2xl text-amber-300 drop-shadow-[0_0_8px_rgba(251,191,36,0.7)] compact:text-xl!" aria-hidden>
            ◆
          </span>
          <span className="font-display text-3xl font-bold tabular-nums text-amber-200 drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)] compact:text-2xl!">+{pickup.amount}</span>
        </div>
      </div>
      <div className="pointer-events-none fixed right-3 top-[4.5rem] z-20 sm:right-4 compact:right-2! compact:top-[11rem]!">
        <div key={pickup.id} className="flex items-center gap-2 border border-amber-400/50 bg-black/60 px-3 py-1.5 text-sm text-amber-100 backdrop-blur-[2px] [animation:levelup-in_250ms_ease-out]">
          <span className="text-amber-300" aria-hidden>
            ◆
          </span>
          <span className="tabular-nums font-semibold">+{pickup.amount}</span> gold
        </div>
      </div>
    </>
  );
}
