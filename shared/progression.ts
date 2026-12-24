// shared/progression.ts
// The character's level curve — one for the game and the server alike: the server adds what a Multiplayer match paid (XP) straight to
// the player's saved character (his one level, story and Multiplayer together), so it must count levels the same way the game does.

export const MAX_CHARACTER_LEVEL = 100;
/** From this level on, every level takes the same XP. */
export const XP_CAP_LEVEL = 50;

/**
 * XP the character needs to go from `level` to the next: a few kills at first, each level taking more — a dozen or so kills by
 * level 10, a few dozen by 30 — up to level 50; after that every level costs the same.
 */
export function xpToNextLevel(level: number): number {
  return Math.round(128 + 56 * Math.pow(Math.min(Math.max(1, level), XP_CAP_LEVEL), 1.75)); // (slow: each level's an achievement — a fifth less than it was)
}

/** `xp` more onto a character at (level, xp): where he ends up. */
export function addCharacterXp(level: number, xp: number, amount: number): { level: number; xp: number } {
  let l = Math.max(1, Math.floor(level));
  let x = Math.max(0, xp) + Math.max(0, amount);
  while (l < MAX_CHARACTER_LEVEL && x >= xpToNextLevel(l)) {
    x -= xpToNextLevel(l);
    l++;
  }
  if (l >= MAX_CHARACTER_LEVEL) x = 0;
  return { level: l, xp: Math.round(x) };
}

/** All the XP a character at (level, xp) has earned since level 1. */
export function totalXp(level: number, xp: number): number {
  let t = Math.max(0, xp);
  for (let l = 1; l < Math.min(MAX_CHARACTER_LEVEL, level); l++) t += xpToNextLevel(l);
  return t;
}
