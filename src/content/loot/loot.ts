// src/content/loot/loot.ts
// The loot chests: three kinds — Epic, Legendary and Ultra — each far
// rarer than the last and each with better loot. A chest holds gold, XP or a
// level for a weapon the player already has (of a tier: content/items/weaponCatalog). What a
// kind of chest looks like is here too (its colours), shared by the 3D
// chest, the reveal and the challenges board.

import type { WeaponKind } from "../../types";
import { WEAPON_ORDER } from "../items/weaponCatalog";

export type ChestRarity = "epic" | "legendary" | "ultra";

export interface ChestKind {
  rarity: ChestRarity;
  name: string;
  /** Main colour (the chest's body, its sparks, text). */
  color: string;
  /** Second colour (metal fittings, sparkles). */
  accent: string;
  /** How many of this kind can be waiting in the world at once. */
  wildSlots: number;
  /** Share of the chests that turn up that are this kind (the three add up to 1). */
  share: number;
  /** Odds of each kind of loot (they add up to 1). */
  odds: { gold: number; xp: number; weapon: number };
  gold: [number, number];
  xp: [number, number];
  /** The level range a weapon in it comes at. */
  weaponLevel: [number, number];
}

export const CHEST_KINDS: Record<ChestRarity, ChestKind> = {
  epic: {
    rarity: "epic",
    name: "Epic Chest",
    color: "#a855f7",
    accent: "#e9d5ff",
    wildSlots: 4,
    share: 0.957,
    odds: { gold: 0.45, xp: 0.35, weapon: 0.2 },
    gold: [120, 400],
    xp: [300, 900],
    weaponLevel: [5, 35],
  },
  legendary: {
    rarity: "legendary",
    name: "Legendary Chest",
    color: "#f59e0b",
    accent: "#fde68a",
    wildSlots: 2,
    share: 0.04,
    odds: { gold: 0.35, xp: 0.3, weapon: 0.35 },
    gold: [600, 1500],
    xp: [1500, 3500],
    weaponLevel: [25, 65],
  },
  ultra: {
    rarity: "ultra",
    name: "Ultra Chest",
    color: "#22d3ee",
    accent: "#f0abfc",
    wildSlots: 1,
    share: 0.003,
    odds: { gold: 0.25, xp: 0.25, weapon: 0.5 },
    gold: [2500, 6000],
    xp: [6000, 12000],
    weaponLevel: [55, 100],
  },
};

export const CHEST_ORDER: ChestRarity[] = ["epic", "legendary", "ultra"];

/**
 * How chests turn up out in the world: every `interval` seconds there's a
 * `chance` one appears somewhere `minDistance`-`maxDistance` m from the
 * player (out of sight, rarely), at most `maxWaiting` at once; one left
 * `forgetDistance` behind goes. Which kind it is: see each kind's share —
 * about 1 in 25 a Legendary, about 1 in 330 an Ultra.
 */
export const CHEST_SPAWN = { interval: 45, chance: 0.14, minDistance: 70, maxDistance: 320, maxWaiting: 2, forgetDistance: 900 };

/** Which kind of chest turns up. */
export function rollChestRarity(random: () => number = Math.random): ChestRarity {
  const r = random();
  if (r < CHEST_KINDS.ultra.share) return "ultra";
  if (r < CHEST_KINDS.ultra.share + CHEST_KINDS.legendary.share) return "legendary";
  return "epic";
}

/** What came out of a chest, before it's given (a weapon may still turn into gold — see LootChestManager). */
export type LootRoll = { kind: "gold"; amount: number } | { kind: "xp"; amount: number } | { kind: "weapon"; weapon: WeaponKind; level: number };

function between([a, b]: [number, number], r: number): number {
  return Math.round(a + (b - a) * r);
}

/**
 * What's in a chest. A weapon is only ever one the player already has (bought, or started with) — at a level of the chest's range,
 * leaning hard to its low end (WEAPON_LEVEL_LUCK): a weapon near the top of it is a really lucky pull.
 */
export function rollLoot(rarity: ChestRarity, owned: WeaponKind[], random: () => number = Math.random): LootRoll {
  const kind = CHEST_KINDS[rarity];
  const r = random();
  if (r < kind.odds.gold) return { kind: "gold", amount: between(kind.gold, random()) };
  if (r < kind.odds.gold + kind.odds.xp) return { kind: "xp", amount: between(kind.xp, random()) };
  const pool = WEAPON_ORDER.filter((k) => owned.includes(k) && !CHEST_EXCLUDED.includes(k));
  if (pool.length === 0) return { kind: "gold", amount: between(kind.gold, random()) };
  const level = between(kind.weaponLevel, Math.pow(random(), WEAPON_LEVEL_LUCK));
  return { kind: "weapon", weapon: pool[Math.floor(random() * pool.length)], level };
}

/** How hard a chest weapon's level leans to the bottom of its range (1 = even): at 4, the top quarter of it comes about 1 time in 15. */
const WEAPON_LEVEL_LUCK = 4;

/** Weapons a chest never holds (the two best staffs — the last thing earned, at the Headshop). */
const CHEST_EXCLUDED: WeaponKind[] = ["staff", "necroStaff", "gun"];

/** Gold for a weapon the player already has at that level or better. */
export function weaponToGold(level: number): number {
  return 40 + level * 12;
}
