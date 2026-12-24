// src/content/items/weaponCatalog.ts
// Every weapon in the game in one place: its name, whether it's melee or
// ranged, and its damage over its levels (each weapon hits differently).
// A new weapon is an entry here (and its kind in types.ts, its model in
// babylon/combat/Weapons.ts, its picture in components/shared/WeaponIcon).
//
// Weapons level from 1 to 100 — through four tiers (see TIER_STARTS),
// shown (Fortnite-style) by the colour round the weapon's picture:
//   Bootycheeks  1-11    green
//   Aight        12-29   blue
//   HIM/HER      30-51   purple
//   CRANKED      52-100  gold

import type { WeaponKind } from "../../types";

export const MAX_WEAPON_LEVEL = 100;

/**
 * How far a weapon can be levelled with the character at `characterLevel`: to 10 at first, ten levels more for every five of his
 * (20 from level 5, 30 from 10 … all the way at 45) — the Waffenschmied, kills and challenges all stop there till he's grown.
 */
export function weaponLevelCap(characterLevel: number): number {
  return Math.min(MAX_WEAPON_LEVEL, 10 + Math.floor(Math.max(1, characterLevel) / 5) * 10);
}

/** The character level a weapon needs before it can be levelled past `weaponLevel` (see weaponLevelCap). */
export function characterLevelFor(weaponLevel: number): number {
  return weaponLevel < 10 ? 1 : Math.ceil((weaponLevel + 1 - 10) / 10) * 5;
}

/** What the Waffenschmied asks (gold) to take a weapon from `level` to the next. */
export function weaponUpgradePrice(level: number): number {
  return Math.round(25 + 12 * level + 0.9 * level * level);
}

/** A weapon's kill challenges (as in Call of Duty): kills with it, each mark reached worth a whole weapon level. */
export const WEAPON_KILL_MILESTONES = [10, 25, 50, 100, 175, 250, 400, 600, 850, 1200];
/** The weapon level each tier starts at — the second soon, the top a good deal before the last level (was every 25 levels). */
export const TIER_STARTS = [1, 12, 30, 52];

export interface WeaponTier {
  name: string;
  /** The tier's colour (frame, text). */
  color: string;
  /** Background of the picture's card: dark, then the tier's colour. */
  gradient: [string, string];
  /** A soft glow round the card. */
  glow: string;
}

export const WEAPON_TIERS: WeaponTier[] = [
  { name: "Bootycheeks", color: "#4ade80", gradient: ["#0f2f1c", "#1f7a43"], glow: "rgba(74, 222, 128, 0.45)" },
  { name: "Aight", color: "#60a5fa", gradient: ["#0f2240", "#1d5fb0"], glow: "rgba(96, 165, 250, 0.5)" },
  { name: "HIM/HER", color: "#c084fc", gradient: ["#2a1240", "#7c33c4"], glow: "rgba(192, 132, 252, 0.55)" },
  { name: "CRANKED", color: "#fbbf24", gradient: ["#3d2606", "#c47a12"], glow: "rgba(251, 191, 36, 0.65)" },
];

/** A level's tier (0-3). */
export function weaponTierIndex(level: number): number {
  let tier = 0;
  while (tier + 1 < TIER_STARTS.length && level >= TIER_STARTS[tier + 1]) tier++;
  return tier;
}

export function weaponTier(level: number): WeaponTier {
  return WEAPON_TIERS[weaponTierIndex(level)];
}

/** What a special weapon's hits do besides their damage (see PlayerController.weaponAbility) — and what every other melee weapon awakens
 * to at AWAKEN_LEVEL. */
export type WeaponAbility = "frostbite" | "kindle" | "bloodsap" | "keenEdge" | "quake" | "fireBurst" | "frostBurst" | "thunderclap" | "violetStorm";

export const ABILITIES: Record<WeaponAbility, { name: string; text: string }> = {
  frostbite: { name: "Frostbite", text: "Every hit slows the foe to half pace for 3 seconds." },
  kindle: { name: "Kindle", text: "Every hit sets the foe smouldering: three more burns of a sixth of the hit over 3 seconds." },
  bloodsap: { name: "Bloodsap", text: "Every hit heals you by a tenth of the damage it deals." },
  keenEdge: { name: "Keen Edge", text: "One hit in four cuts twice as deep." },
  quake: { name: "Quake", text: "Every hit staggers the foe — slowed to a crawl for a moment." },
  fireBurst: { name: "Fire Burst", text: "Every hit bursts into flame round the foe — everyone close is hurt and set burning. The combo's last blow erupts in a great blast." },
  frostBurst: { name: "Frost Burst", text: "Every hit bursts into frost round the foe — everyone close is hurt and slowed. The combo's last blow shatters in a great blast." },
  violetStorm: { name: "Violet Storm", text: "Purple lightning lives in the blade: every slash cracks with it, jolting the foe. The combo's last blow slams it into the ground in a great ring, striking everyone close." },
  thunderclap: { name: "Thunderclap", text: "Every hit cracks with lightning, jolting the foe. The combo's last blow bursts into a ring of lightning round you, striking everyone close." },
};

/** A special weapon (glowing or strangely coloured, among the strongest in the game) starts at level 1 like any other; its power wakes at this weapon level. */
export const SPECIAL_UNLOCK_LEVEL = 20;
/** From this level every melee weapon wakes up: its `awakens` power on every hit, and an aura round its blade. */
export const AWAKEN_LEVEL = 50;

/** A staff's element: what its beam looks like and does (see PlayerController's staff and StaffBeam). */
export type StaffElement = "thunder" | "shadow" | "light" | "frost" | "fire";

export interface StaffStats {
  element: StaffElement;
  /** Its beam's damage a second, × the wielder's hit (before it builds up). */
  dps: number;
  /** Energy a second while it fires (out of 100), and back a second once it rests. */
  drain: number;
  recharge: number;
}

export const ELEMENTS: Record<StaffElement, { name: string; text: string }> = {
  thunder: { name: "Lightning", text: "Flickering thunderbolts through a narrow cone — everyone in it struck, and a shock from each through whoever's round them. The hardest-hitting staff." },
  shadow: { name: "Shadow", text: "A short cone of shadow that holds everything in it nearly still, and a shock wave through it every half second — 11% of its damage heals you." },
  light: {
    name: "Holy Light",
    text: "Charges, then a green beam you can hold — cheap on energy. Where it meets the ground it paints a trail of holy light that lasts 15 s: in it you heal, hit harder, take less and move quicker (for 2 seconds after you step out too), and foes in it burn and slow down a little.",
  },
  frost: { name: "Frost", text: "A freezing spray: slows whatever's in it, and the chill keeps biting a moment after." },
  fire: { name: "Fire", text: "Lava balls that burst where they land: everyone round the blast is hurt and set burning." },
};

export interface WeaponDef {
  kind: WeaponKind;
  name: string;
  type: "melee" | "ranged";
  /** Base damage at level 1 and at level 100. */
  damage: [number, number];
  /** How fast it swings (1 = the sword's pace): light blades quicker, great hammers and axes slower but harder-hitting. */
  speed: number;
  /** How far its swing reaches (1 = the base melee reach, COMBAT_CONFIG.player.meleeRadius): a long blade or a staff further, a short axe less. */
  reach?: number;
  /** A special weapon's power, from SPECIAL_UNLOCK_LEVEL (or its own `abilityFrom`). */
  ability?: WeaponAbility;
  /** The weapon level its `ability` wakes at, where not SPECIAL_UNLOCK_LEVEL. */
  abilityFrom?: number;
  /** Any other melee weapon's power once it reaches AWAKEN_LEVEL. */
  awakens?: WeaponAbility;
  /** A great two-handed weapon (swung like any other — just a touch slower, by its `speed`). */
  heavy?: boolean;
  /** A staff's beam. */
  staff?: StaffStats;
  /** One line for the bag and the store. */
  description: string;
}

// The names: old-world arms of Eladoria, where the Holy Za grows — every one of them named for the herb.
export const WEAPON_DEFS: Record<WeaponKind, WeaponDef> = {
  gun: { kind: "gun", name: "Blunderbud", type: "ranged", damage: [5, 150], speed: 1, reach: 1, description: "Hits from afar. Needs ammo (Headshop)." },
  katana: {
    kind: "katana",
    name: "Kief Katana",
    type: "melee",
    damage: [18, 480],
    speed: 1.2,
    reach: 1.12,
    ability: "keenEdge",
    description: "A master's blade, light and fast — sharp enough to split a falling leaf.",
  },
  // (A tier up from the plain blades: harder-hitting, and its lightning from the first.)
  broadsword: {
    kind: "broadsword",
    name: "Sativa Broadsword",
    type: "melee",
    damage: [17, 450],
    speed: 0.95,
    reach: 1.12,
    ability: "thunderclap",
    abilityFrom: 1,
    description: "A broad blade with a gilded guard, crackling with lightning.",
  },
  beardedAxe: { kind: "beardedAxe", name: "Indica Beardaxe", type: "melee", damage: [15, 400], speed: 0.9, reach: 1.02, awakens: "quake", description: "A northern axe with a long, hooked bit." },
  sylvaxe: {
    kind: "sylvaxe",
    name: "Greenleaf Sylvaxe",
    type: "melee",
    damage: [16, 430],
    speed: 1.0,
    reach: 1.06,
    awakens: "bloodsap",
    description: "A woodland axe grown more than forged, its bit curled like a fresh leaf.",
  },
  xBlade: {
    kind: "xBlade",
    name: "Skunk X-Blade",
    type: "melee",
    damage: [17, 445],
    speed: 1.08,
    reach: 1.1,
    awakens: "keenEdge",
    description: "A wide, cross-hilted blade that cuts as sharp as the smell it's named for.",
  },
  ironGreatsword: {
    kind: "ironGreatsword",
    name: "Iron OG Greatsword",
    type: "melee",
    damage: [21, 530],
    speed: 0.86,
    reach: 1.3,
    heavy: true,
    awakens: "keenEdge",
    description: "A slab of honest iron as long as a man is tall. Two hands, and a lot of patience.",
  },
  violetShadow: {
    kind: "violetShadow",
    name: "Violet Shadow",
    type: "melee",
    damage: [30, 640],
    speed: 1,
    reach: 1.22,
    ability: "violetStorm",
    abilityFrom: 1, // (the lightning's what it is: from the first)
    description: "A jagged black blade with a storm shut up inside it. It has never once been quiet.",
  },
  hashHammer: {
    kind: "hashHammer",
    name: "Bubble Hash Hammer",
    type: "melee",
    damage: [23, 560],
    speed: 0.82,
    reach: 1.12,
    heavy: true,
    ability: "frostBurst",
    description: "A blocky hammer pressed hard as hash. Whatever it meets stays met.",
  },
  frostblade: {
    kind: "frostblade",
    name: "Frosted Trichome",
    type: "melee",
    damage: [17, 450],
    speed: 1.05,
    reach: 1.15,
    ability: "frostBurst",
    description: "A blade of blue frost, rimed like the finest bud.",
  },
  fireGreatsword: {
    kind: "fireGreatsword",
    name: "Blazing Haze Greatsword",
    type: "melee",
    damage: [23, 560],
    speed: 0.86,
    reach: 1.3,
    heavy: true,
    ability: "fireBurst",
    description: "A greatsword that never stopped burning since the day it left Blazington's forges.",
  },
  volcanicAxe: {
    kind: "volcanicAxe",
    name: "Volcano Kush Cleaver",
    type: "melee",
    damage: [25, 590],
    speed: 0.84,
    reach: 1.2,
    heavy: true,
    ability: "fireBurst",
    description: "A great axe split from a cooling lava flow — molten still along its cracks. Its blows burst into fire.",
  },
  // The staffs: each casts its own element its own way (held, not swung — see PlayerController's staff and StaffSpells).
  staff: {
    kind: "staff",
    name: "Cherry Ember Staff",
    type: "ranged",
    damage: [26, 700],
    speed: 1,
    reach: 1,
    staff: { element: "thunder", dps: 2.4, drain: 15, recharge: 6.5 },
    description: "A sorcerer's staff crowned with a smouldering cherry. Flickering thunderbolts through a narrow cone, striking everyone in it — the mightiest staff there is.",
  },
  frostStaff: {
    kind: "frostStaff",
    name: "Blue Dream Staff",
    type: "ranged",
    damage: [13, 380],
    speed: 1,
    reach: 1,
    staff: { element: "frost", dps: 3.2, drain: 13, recharge: 7.5 },
    description: "A spiral of dreaming blue. Sprays a cone of freezing mist that hurts and slows — and the chill bites on a while after.",
  },
  holyStaff: {
    kind: "holyStaff",
    name: "Holy Haze Staff",
    type: "ranged",
    damage: [12, 360],
    speed: 1,
    reach: 1,
    staff: { element: "light", dps: 0.9, drain: 11, recharge: 15 },
    description:
      "A golden priestess's trident. Hold to pour out a green beam that paints the ground with holy light for 15 s: standing in it heals you and raises every stat, and it burns and slows any enemy in it.",
  },
  necroStaff: {
    kind: "necroStaff",
    name: "Ghost Train Staff",
    type: "ranged",
    damage: [24, 660],
    speed: 1,
    reach: 1,
    staff: { element: "shadow", dps: 1.2, drain: 14, recharge: 6.5 },
    description:
      "A bone-topped staff from the haunted hills. A short cone of purple shadow that holds all it touches nearly still, a shock wave rolling through it twice a second — and heals you a little for what it deals.",
  },
  fireStaff: {
    kind: "fireStaff",
    name: "Fire OG Staff",
    type: "ranged",
    damage: [17, 460],
    speed: 1,
    reach: 1,
    staff: { element: "fire", dps: 2.8, drain: 18, recharge: 5 },
    description: "A crowned staff that lobs balls of molten lava. They burst with a pop where they land, setting everyone round them burning.",
  },
};

/** A weapon's power at a level: its own (a special weapon's), or the one it awakens to at AWAKEN_LEVEL. */
export function weaponAbilityAt(kind: WeaponKind, level: number): WeaponAbility | undefined {
  const def = WEAPON_DEFS[kind];
  if (def.ability) return level >= (def.abilityFrom ?? SPECIAL_UNLOCK_LEVEL) ? def.ability : undefined;
  return level >= AWAKEN_LEVEL ? def.awakens : undefined;
}

/** The level a weapon power wakes at: a special one's own, at SPECIAL_UNLOCK_LEVEL; any other melee weapon's, at AWAKEN_LEVEL. */
export function abilityUnlockLevel(kind: WeaponKind): number {
  const def = WEAPON_DEFS[kind];
  return def.ability ? (def.abilityFrom ?? SPECIAL_UNLOCK_LEVEL) : AWAKEN_LEVEL;
}

/** How far a weapon's swing reaches (m) — bare fists a little less than the base. */
export function weaponReach(kind: WeaponKind | null, base: number): number {
  return base * (kind ? (WEAPON_DEFS[kind].reach ?? 1) : 0.85);
}

/** How its pace reads in the bag and the store. */
export function weaponSpeedName(kind: WeaponKind): string {
  const s = WEAPON_DEFS[kind].speed;
  return s >= 1.15 ? "Very fast" : s >= 1.02 ? "Fast" : s >= 0.88 ? "Steady" : s >= 0.78 ? "Slow" : "Very slow";
}

/** Every weapon, in the order the dock, wheel and bag list them (their hotkeys are their place in it: 1, 2, 3…). */
export const WEAPON_ORDER: WeaponKind[] = [
  "broadsword",
  "beardedAxe",
  "sylvaxe",
  "ironGreatsword",
  "hashHammer",
  "frostblade",
  "fireGreatsword",
  "volcanicAxe",
  "violetShadow",
  "staff",
  "frostStaff",
  "holyStaff",
  "necroStaff",
  "fireStaff",
];

/** The keys that pick the four weapons on the side dock, in its order (4, 5 and 6 are the healing herbs'). The rest are on the wheel (Q). */

/**
 * How hard a staff draws on its energy at its level (× its own drain): half as much again as its own at level 1, easing off by the
 * same share every level (about 2%) down to a sixth of that at MAX_WEAPON_LEVEL — where it fires for a very long time.
 */
export const STAFF_DRAIN_AT_FIRST = 1.5;
export const STAFF_DRAIN_AT_MAX = 0.25;
export function staffDrainFactor(level: number): number {
  const t = (Math.max(1, Math.min(MAX_WEAPON_LEVEL, level)) - 1) / (MAX_WEAPON_LEVEL - 1);
  return STAFF_DRAIN_AT_FIRST * Math.pow(STAFF_DRAIN_AT_MAX / STAFF_DRAIN_AT_FIRST, t);
}

/** A staff: fired like the pistol but held, moved with and recharged on its own (see PlayerController's staff). */
export function isStaff(kind: WeaponKind | null | undefined): boolean {
  return !!kind && !!WEAPON_DEFS[kind].staff;
}

/** Whether a weapon shoots (the pistol, the staffs) — what a mage's shield catches. */
export function isRangedWeapon(kind: WeaponKind | null | undefined): boolean {
  return !!kind && WEAPON_DEFS[kind].type === "ranged";
}

/** Whether a weapon is swung (every one but the pistol and the staff). */
export function isMelee(kind: WeaponKind | null | undefined): kind is WeaponKind {
  return !!kind && WEAPON_DEFS[kind].type === "melee";
}

/** A weapon's own base damage at a level. */
export function weaponDamageAt(kind: WeaponKind, level: number): number {
  const [min, max] = WEAPON_DEFS[kind].damage;
  const t = (Math.max(1, Math.min(MAX_WEAPON_LEVEL, level)) - 1) / (MAX_WEAPON_LEVEL - 1);
  return Math.round(min + t * (max - min));
}
