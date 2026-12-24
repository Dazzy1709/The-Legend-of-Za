// src/content/items/strains.ts
// Items (strains): what each one does and what the Dealer charges for it. A short list of the famous ones, each with one clear,
// easy-to-remember effect — the heals as a share of your health (so they stay worth having at any level), the boosts as a share
// of the stat they raise. Add a new item here, plus its icon in components/shared/ItemIcon.tsx.

import type { Strain } from "../../types";

// Eight, each with one job: two heals (a little, all of it), the shield, the stamina and the magic refilled, two boosts to every stat (a light one,
// a heavy one), and the cure for anything that's holding him (a stun, a slow, a flinch).
export const STRAINS: Record<string, Strain> = {
  ogKush: {
    id: "ogKush",
    name: "OG Kush",
    description: "A light heal: 35% of your health at once.",
    effect: { kind: "heal", percent: 0.35 },
    color: "emerald",
  },
  weddingCake: {
    id: "weddingCake",
    name: "Wedding Cake",
    description: "A full heal: all your health at once.",
    effect: { kind: "heal", percent: 1 },
    color: "pink",
  },
  ironHaze: {
    id: "ironHaze",
    name: "Iron Haze",
    description: "Fills your shield at once.",
    effect: { kind: "shield", boost: 0, seconds: 0 },
    color: "sky",
  },
  sourDiesel: {
    id: "sourDiesel",
    name: "Sour Diesel",
    description: "Fills your stamina to 100% at once.",
    effect: { kind: "stamina" },
    color: "amber",
  },
  granddaddyPurple: {
    id: "granddaddyPurple",
    name: "Granddaddy Purple",
    description: "Fills your magic bar at once (once the skull has given you a power).",
    effect: { kind: "magic" },
    color: "violet",
  },
  durbanPoison: {
    id: "durbanPoison",
    name: "Durban Poison",
    description: "A light boost: +15% Attack, Defense and Agility for 45 s.",
    effect: { kind: "boost", percent: 0.15, seconds: 45 },
    color: "lime",
  },
  gorillaGlue: {
    id: "gorillaGlue",
    name: "Gorilla Glue",
    description: "A heavy boost: +35% Attack, Defense and Agility for 90 s.",
    effect: { kind: "boost", percent: 0.35, seconds: 90 },
    color: "stone",
  },
  whiteWidow: {
    id: "whiteWidow",
    name: "White Widow",
    description: "Clears anything holding you — a stun, a slow, a stagger — and keeps them off you for 5 s.",
    effect: { kind: "cleanse", seconds: 5 },
    color: "slate",
  },
};

/** The Dealer's prices (gold), in the order he shows them: the heals, the refills, the boosts, the cure. */
export const STRAIN_PRICES: Record<string, number> = {
  ogKush: 10,
  weddingCake: 30,
  ironHaze: 18,
  sourDiesel: 12,
  granddaddyPurple: 25,
  durbanPoison: 15,
  gorillaGlue: 35,
  whiteWidow: 20,
};

/** The light a leaf gives off as it's used, by what it does: green heals, blue shields, purple magic, orange stats, red stamina (HealFx's colour names). */
export function strainLight(effect: { kind: string }): string {
  return { heal: "emerald", shield: "blue", magic: "purple", boost: "orange", stamina: "red" }[effect.kind] ?? "slate";
}
