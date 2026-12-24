// src/components/hud/useComboChain.ts
// The hit combo's bookkeeping (shown by ComboCounter): how many blows have landed in a row, and whether the chain has just broken.

import { useCallback, useEffect, useRef, useState } from "react";

/** How long (ms) after a hit the next one still adds to the combo (ComboCounter's bar runs down over the same). */
export const COMBO_WINDOW_MS = 3600;

export interface ComboState {
  count: number;
  /** Changes with every hit, so the number's kick and the bar's run restart. */
  beat: number;
  /** The chain has just broken: it holds a beat, then fades. */
  broken: boolean;
}

/**
 * The combo's bookkeeping, for GameScreen: `hit()` for each blow the player lands, `interrupt()` when the player is hit. The chain breaks
 * on its own when nothing lands for COMBO_WINDOW_MS.
 */
export function useComboChain(): { combo: ComboState; hit: () => void; interrupt: () => void } {
  const [combo, setCombo] = useState<ComboState>({ count: 0, beat: 0, broken: false });
  const breakTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const interrupt = useCallback(() => {
    if (breakTimer.current) clearTimeout(breakTimer.current);
    setCombo((c) => (c.count > 0 && !c.broken ? { ...c, broken: true } : c));
    if (clearTimer.current) clearTimeout(clearTimer.current);
    clearTimer.current = setTimeout(() => setCombo((c) => (c.broken ? { count: 0, beat: c.beat, broken: false } : c)), 700);
  }, []);

  const hit = useCallback(() => {
    if (clearTimer.current) clearTimeout(clearTimer.current);
    if (breakTimer.current) clearTimeout(breakTimer.current);
    // One more — or a fresh chain, if the last one had broken.
    setCombo((c) => ({ count: c.broken ? 1 : c.count + 1, beat: c.beat + 1, broken: false }));
    breakTimer.current = setTimeout(interrupt, COMBO_WINDOW_MS);
  }, [interrupt]);

  useEffect(
    () => () => {
      if (breakTimer.current) clearTimeout(breakTimer.current);
      if (clearTimer.current) clearTimeout(clearTimer.current);
    },
    [],
  );
  return { combo, hit, interrupt };
}
