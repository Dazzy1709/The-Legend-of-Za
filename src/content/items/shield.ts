// src/content/items/shield.ts
// Clipper's shield — the orb of Haze light he throws up round himself (B, or the shield button): what it holds and what the
// Waffenschmied charges to strengthen it. Each level adds SHIELD_LEVEL_BONUS of its base to what it can take.

/** The Waffenschmied's prices for each level of the shield, in order (its levels: 0 as it comes, up to SHIELD_PRICES.length). */
export const SHIELD_PRICES = [180, 420, 850, 1500, 2600];
export const SHIELD_MAX_LEVEL = SHIELD_PRICES.length;
/** Each level: this share of its base more that it can take. */
export const SHIELD_LEVEL_BONUS = 0.25;

/** What the shield holds at `level`, × its base. */
export function shieldFactor(level: number): number {
  return 1 + SHIELD_LEVEL_BONUS * Math.max(0, Math.min(SHIELD_MAX_LEVEL, level));
}
