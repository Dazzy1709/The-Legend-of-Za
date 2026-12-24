// src/components/hud/SwingChain.tsx
// Which swing of his combo he's on: a small row of gilt diamonds just under the middle of the screen, one lighting up (and kicking) with
// each swing, the row flaring as the finisher goes in. There only while a chain's going, gone a moment after it ends.

import { type RefObject, useEffect, useRef, useState } from "react";
import type { EventBridge } from "../../babylon/core/EventBridge";

/** How long (ms) it stays once a chain's over — and, should nothing say so, once the last swing's long past. */
const LINGER_MS = 450;
const STALE_MS = 3000;

export function SwingChain({ engineRef }: { engineRef: RefObject<{ bridge: EventBridge } | null> }) {
  const [chain, setChain] = useState<{ hit: number; length: number; beat: number; ending: boolean } | null>(null);
  const clear = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const later = (ms: number) => {
      if (clear.current) clearTimeout(clear.current);
      clear.current = setTimeout(() => setChain(null), ms);
    };
    const off = engineRef.current?.bridge.on("comboChanged", ({ hitIndex, length, resetting }) => {
      if (resetting) {
        setChain((c) => (c ? { ...c, ending: true } : c));
        later(LINGER_MS);
        return;
      }
      setChain((c) => ({ hit: hitIndex, length, beat: (c?.beat ?? 0) + 1, ending: false }));
      later(STALE_MS);
    });
    return () => {
      off?.();
      if (clear.current) clearTimeout(clear.current);
    };
  }, [engineRef]);

  if (!chain || chain.length < 2) return null;
  const finisher = chain.hit === chain.length - 1;
  return (
    <div
      className={`pointer-events-none fixed left-1/2 top-[67%] z-20 flex -translate-x-1/2 items-center gap-1.5 opacity-70 compact:top-[69%] ${chain.ending ? "[animation:swing-chain-out_450ms_ease-in_forwards]" : ""}`}
    >
      {Array.from({ length: chain.length }, (_, i) => {
        const lit = i <= chain.hit;
        const now = i === chain.hit;
        return (
          <span
            key={now ? `now-${chain.beat}` : i}
            className={`block size-1.5 rotate-45 border compact:size-1 ${
              lit ? `border-amber-100/70 ${finisher ? "bg-orange-300" : "bg-amber-300/90"}` : "border-amber-200/30 bg-black/25"
            } ${now ? "[animation:swing-chain-kick_240ms_cubic-bezier(.2,1.7,.4,1)]" : ""}`}
          />
        );
      })}
    </div>
  );
}
