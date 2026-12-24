// src/content/items/bag.ts
// The one bag: weapons and buds side by side. It holds BAG_SLOTS things — a weapon's a slot, a strain's a slot — and up to MAX_GRAMS of a
// strain (a bud's a gram). The first HOTBAR_SLOTS are on the bar at the bottom of the screen, on the keys 1 to 7. Also what Customer
// Support pays for all of it.

import type { InventoryEntry, WeaponKind } from "../../types";
import { STRAIN_PRICES } from "./strains";
import { WEAPON_STORE } from "./weapons";
import { WEAPON_DEFS, weaponTierIndex } from "./weaponCatalog";

export const BAG_SLOTS = 10;
export const MAX_GRAMS = 10;
export const HOTBAR_SLOTS = 7;

export type BagItem = { type: "weapon"; kind: WeaponKind; key: string } | { type: "strain"; strainId: string; quantity: number; key: string };

const weaponKey = (kind: WeaponKind) => `w:${kind}`;
const strainKey = (strainId: string) => `s:${strainId}`;

/** Everything in the bag, in the player's own order (`order`: its keys); anything not placed yet goes at the end, as it came. */
export function bagItems(weapons: WeaponKind[], inventory: InventoryEntry[], order: string[]): BagItem[] {
  const items: BagItem[] = [
    ...weapons.filter((kind) => WEAPON_DEFS[kind]).map((kind): BagItem => ({ type: "weapon", kind, key: weaponKey(kind) })),
    ...inventory.filter((i) => i.quantity > 0).map((i): BagItem => ({ type: "strain", strainId: i.strainId, quantity: i.quantity, key: strainKey(i.strainId) })),
  ];
  const place = (item: BagItem) => {
    const at = order.indexOf(item.key);
    return at < 0 ? Number.MAX_SAFE_INTEGER : at;
  };
  // (The sort is stable: what isn't placed keeps the order it came in.)
  return items.sort((a, b) => place(a) - place(b));
}

/** The order after dragging the thing at `from` onto `to`: they swap — or, onto an empty slot, it goes to the end. */
export function movedBagOrder(items: BagItem[], from: number, to: number): string[] {
  const keys = items.map((i) => i.key);
  if (from < 0 || from >= keys.length || to < 0 || from === to) return keys;
  if (to < keys.length) [keys[from], keys[to]] = [keys[to], keys[from]];
  else keys.push(...keys.splice(from, 1));
  return keys;
}

/** Room for a new thing: a free slot. (An old save can come in over the limit: nothing's taken, but nothing more fits till it's under.) */
export function bagHasRoom(weapons: WeaponKind[], inventory: InventoryEntry[]): boolean {
  return bagItems(weapons, inventory, []).length < BAG_SLOTS;
}

/** How many grams of this strain still fit: up to MAX_GRAMS of one he has, none of a new one if there's no slot for it. */
export function gramsThatFit(strainId: string, weapons: WeaponKind[], inventory: InventoryEntry[]): number {
  const have = inventory.find((i) => i.strainId === strainId)?.quantity ?? 0;
  if (have > 0) return Math.max(0, MAX_GRAMS - have);
  return bagHasRoom(weapons, inventory) ? MAX_GRAMS : 0;
}

/** What a weapon pays against what it's sold for, by tier: a bit less for a plain one, about even for the next, a profit from there up. */
const TIER_SELL_SHARE = [0.8, 0.95, 1.5, 2.5];
/** Gold on top for each level past the first — so that any further level's worth a little. */
const SELL_PER_LEVEL = 6;
/** The worth of a weapon the Headshop doesn't sell (a chest's, the one he starts with). */
const UNSOLD_WORTH = 300;
const STARTER_WORTH = 60;

function weaponWorth(kind: WeaponKind): number {
  const sold = WEAPON_STORE.find((w) => w.kind === kind);
  if (sold) return sold.price;
  return kind === "beardedAxe" ? STARTER_WORTH : UNSOLD_WORTH;
}

/** What Customer Support pays for a weapon at this level. (The Sativa Broadsword's free at the Headshop: worth nothing new, or it'd be free gold.) */
export function weaponSellPrice(kind: WeaponKind, level: number): number {
  return Math.round(weaponWorth(kind) * TIER_SELL_SHARE[weaponTierIndex(level)] + SELL_PER_LEVEL * (Math.max(1, level) - 1));
}

/** What Customer Support pays for a gram: half what a dealer asks. */
export function strainSellPrice(strainId: string): number {
  return Math.max(1, Math.floor((STRAIN_PRICES[strainId] ?? 0) / 2));
}

/** An inventory as the bag allows it: one stack of each strain, no more than MAX_GRAMS — and what was over, for a save from before the limit. */
export function clampInventory(inventory: InventoryEntry[]): { inventory: InventoryEntry[]; over: InventoryEntry[] } {
  const merged = new Map<string, number>();
  for (const i of inventory) merged.set(i.strainId, (merged.get(i.strainId) ?? 0) + i.quantity);
  const kept: InventoryEntry[] = [];
  const over: InventoryEntry[] = [];
  for (const [strainId, quantity] of merged) {
    if (quantity > 0) kept.push({ strainId, quantity: Math.min(quantity, MAX_GRAMS) });
    if (quantity > MAX_GRAMS) over.push({ strainId, quantity: quantity - MAX_GRAMS });
  }
  return { inventory: kept, over };
}
