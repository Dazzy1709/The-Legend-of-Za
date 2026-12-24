// src/components/hud/RestToast.tsx
// A rest at a Coffeeshop: a warm card in the middle of the screen — a steaming cup, "Fully rested" and what came back — that settles in,
// stays a moment and fades. Goes by itself.

import { useEffect } from "react";

/** How long it stays (ms). */
const REST_TOAST_MS = 2600;

export function RestToast({ onDone }: { onDone: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDone, REST_TOAST_MS);
    return () => clearTimeout(t);
  }, [onDone]);
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[26%] z-20 flex justify-center px-4">
      <div className="flex flex-col items-center rounded-md border border-amber-700/50 bg-stone-950/75 px-6 py-3 shadow-[0_6px_24px_rgba(0,0,0,0.6)] backdrop-blur-[2px] [animation:rest-toast_2600ms_ease-in-out_forwards]">
        <span className="text-3xl drop-shadow-[0_0_10px_rgba(251,191,36,0.5)]" aria-hidden>
          ☕
        </span>
        <p className="font-display mt-1 text-lg tracking-[0.16em] text-amber-100 uppercase">Fully rested</p>
        <span className="mt-1 h-px w-40 bg-linear-to-r from-transparent via-amber-300/70 to-transparent" />
        <p className="mt-1.5 text-xs text-emerald-200/90">Health and stamina restored</p>
      </div>
    </div>
  );
}
