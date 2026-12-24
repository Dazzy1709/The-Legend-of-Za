// src/babylon/combat/strikeSignal.ts
// The player's blows as the foes see them coming: the moment he set off a swing, a punch, a spell or a shot — what an enemy reads
// to get its guard up in time (see Enemy's guard). One number, shared; no wiring between the player and every foe.

let lastStrike = -1e9;

/** He's just set off a blow (or a cast, or a shot). */
export function notePlayerStrike() {
  lastStrike = performance.now();
}

/** Seconds since he last did. */
export function sincePlayerStrike(): number {
  return (performance.now() - lastStrike) / 1000;
}

let heavy = 0;

/** A blow that throws whoever it fells (see Enemy's death): whatever dies during `fn` flies back. */
export function heavyBlow<T>(fn: () => T): T {
  heavy++;
  try {
    return fn();
  } finally {
    heavy--;
  }
}

export function isHeavyBlow(): boolean {
  return heavy > 0;
}
