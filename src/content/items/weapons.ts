// src/content/items/weapons.ts
// Which weapons the player starts with, and what the Headshop in the
// Handelsviertel sells. A weapon on sale can wait on a story flag — it's
// shown, locked, until the story gets there.

import type { WeaponKind } from "../../types";
import { WEAPON_DEFS } from "./weaponCatalog";

/** Owned from the start of a new game. */
export const STARTING_WEAPONS: WeaponKind[] = ["beardedAxe"]; // (the Sativa Broadsword is the Headshop's, free from level 2)

export interface WeaponForSale {
  kind: WeaponKind;
  name: string;
  description: string;
  price: number;
  /** Not sold until this story flag is set. */
  requiresFlag?: string;
  /** Shown while it's still locked. */
  lockedHint?: string;
  /** Not sold below this character level. */
  requiresLevel?: number;
}

/** Gun rounds at the Headshop: sold by the magazine. */
export const AMMO_ROUNDS_PER_PACK = 12;
export const AMMO_PACK_PRICE = 5;

/** What topping up `rounds` costs — whole packs, rounded up. */
export function ammoPrice(rounds: number): number {
  return Math.ceil(rounds / AMMO_ROUNDS_PER_PACK) * AMMO_PACK_PRICE;
}

export const WEAPON_STORE: WeaponForSale[] = [
  // The blades, axes and hammers: each sold once the player's level reaches its own — dearer the harder they hit, the special ones last.
  ...(
    [
      // The plain ones come quickly; the special ones ask more and more of him — every one of them his by level 50.
      ["broadsword", 0, 2], // (the first: free, from level 2 — what Sir Jeremias sends him to the Headshop for)
      ["sylvaxe", 230, 5],
      ["frostStaff", 420, 8],
      ["ironGreatsword", 400, 10],
      ["hashHammer", 620, 17],
      ["holyStaff", 760, 21],
      ["frostblade", 800, 25],
      ["fireGreatsword", 980, 30],
      ["fireStaff", 1100, 35],
      ["volcanicAxe", 1250, 40],
      ["violetShadow", 1400, 44],
      // The two best staffs, the last of all: the Ghost Train, then the Cherry Ember.
      ["necroStaff", 1550, 45],
      ["staff", 1800, 50],
    ] as [WeaponKind, number, number][]
  ).map(([kind, price, level]) => ({
    kind,
    name: WEAPON_DEFS[kind].name,
    description: WEAPON_DEFS[kind].description,
    price,
    ...(level > 1 ? { requiresLevel: level, lockedHint: `Sold to knights of level ${level} and up.` } : {}),
  })),
];
