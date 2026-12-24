// shared/save.ts
// The save file: everything about a player's game that persists between
// sessions. Shared by the game (which writes and loads it) and the server
// (which stores it), so both always agree on its shape.
//
// Changing the shape: bump SAVE_VERSION and add a step to migrateSave()
// that upgrades the previous version, so older saves keep loading.
// Only shared/ imports here — this file must stay usable from any runtime.

import { SPLIFFORD_RESITE, redrawn, relocate } from "./mapShrink.ts";

export const SAVE_VERSION = 6;

export type SavedWeaponKind =
  | "gun"
  | "broadsword"
  | "katana"
  | "beardedAxe"
  | "frostblade"
  | "staff"
  | "sylvaxe"
  | "volcanicAxe"
  | "violetShadow"
  | "hashHammer"
  | "fireGreatsword"
  | "ironGreatsword"
  | "xBlade"
  | "necroStaff"
  | "holyStaff"
  | "frostStaff"
  | "fireStaff";

export interface SavedMissionProgress {
  status: "active" | "completed";
  /** Index of the current objective. */
  step: number;
  /** Progress within it (e.g. enemies defeated so far). */
  counter: number;
}

export interface SaveGame {
  version: number;
  /** ISO timestamp of when it was written. */
  savedAt: string;
  player: {
    cityId: string;
    x: number;
    z: number;
    facing: number;
    health: number;
    gold: number;
    equippedWeapon: SavedWeaponKind | null;
    /** The bag's order, weapons and buds alike (a save from before it has none: they just come as they come). */
    bagOrder?: string[];
    /** Weapons the player has (the gun is bought at the Headshop). Since version 2. */
    ownedWeapons: SavedWeaponKind[];
    /** Where the player comes back after dying — the last safe house they rested at. */
    respawn: { x: number; z: number };
    /** Each gun's rounds: loaded, and spare (bought at the Headshop). Optional — a save without it has full guns. */
    ammo?: Partial<Record<SavedWeaponKind, { magazine: number; reserve: number }>>;
  };
  progression: {
    level: number;
    xp: number;
    /** Each weapon's level, XP and (since its challenges) kills. */
    weapons: Partial<Record<SavedWeaponKind, { level: number; xp: number; kills?: number }>>;
  };
  inventory: { itemId: string; quantity: number }[];
  story: {
    activeMissionId: string | null;
    missions: Record<string, SavedMissionProgress>;
    /** One-off facts the story has recorded ("met-snoop", ...). */
    flags: string[];
    /** Cutscenes already watched, so they don't replay. */
    seenCutscenes: string[];
    /** Standing with people and factions. */
    reputation: Record<string, number>;
  };
  /** Where each vehicle was left. */
  vehicles: Record<string, { x: number; z: number; yaw: number }>;
  world: {
    /** The world clock (seconds), which sets the time of day. */
    clock: number;
    /** The waypoint the player set on the big map, if any. */
    waypoint?: { x: number; z: number } | null;
  };
  stats: {
    playTimeSeconds: number;
    enemiesDefeated: number;
    deaths: number;
    coinsCollected: number;
  };
  /** Loot chests opened out in the world: chest id -> when (ms since 1970). Each comes back after a while. Optional. */
  loot?: { opened: Record<string, number> };
  /** Challenge progress this day and this week. Optional. */
  challenges?: { daily: SavedChallengePeriod; weekly: SavedChallengePeriod };
  /** The Budmobile's upgrades from the Werkstatt: upgrade id -> level. Optional. */
  garage?: Record<string, number>;
  /** His shield's level from the Waffenschmied (0: as it comes). Optional. */
  shield?: number;
  /**
   * The Survival Challenge's records (never a run in progress — a run left isn't one to come back to): per difficulty how often it's
   * been finished and the fastest, the one-off bonuses claimed, the furthest round, and Endless's best. Optional.
   */
  /**
   * Clipper's magic: the element the Haze Cave's skull gave him (null: none yet), whether the skull's been woken (touched — only
   * then do souls go to it), the souls brought it so far, and his magic bar (0..1). Optional.
   */
  magic?: { element: string | null; awake?: boolean; souls: number; energy: number };
  survival?: {
    completions: Record<string, number>;
    fastest: Record<string, number>;
    firstClaimed: string[];
    highestRound: number;
    endlessBest: number;
  };
}

/** One challenge period's progress: which day/week it is, what's been counted in it, and the challenges claimed. */
export interface SavedChallengePeriod {
  key: string;
  counts: Record<string, number>;
  claimed: string[];
}

/** A short description for menus ("Level 4 · The Debt · 2 min ago"). */
export interface SaveSummary {
  level: number;
  savedAt: string;
  activeMissionId: string | null;
  playTimeSeconds: number;
}

export function summarizeSave(save: SaveGame): SaveSummary {
  return {
    level: save.progression.level,
    savedAt: save.savedAt,
    activeMissionId: save.story.activeMissionId,
    playTimeSeconds: save.stats.playTimeSeconds,
  };
}

/**
 * The old Budshop strains, and the six that took their place. (Granddaddy Purple was one of them too — it's back now, as the magic
 * strain, so it's kept as it is: mapped here, every one bought was turned into a Blue Dream at the next load.)
 */
const LEGACY_ITEMS: Record<string, string> = {
  indica: "ogKush",
  sativa: "ogKush",
  vapePen: "ogKush",
  northernLights: "ogKush",
  hash: "ogKush",
  blueDream: "ogKush", // (gone when the strains were cut to seven)
  wax: "weddingCake",
  kush: "whiteWidow",
  haze: "gorillaGlue",
};

/** What the Ganja Maul cost (content/items/weapons' store), given back to whoever had one when it was taken out (save version 3). */
const WARHAMMER_REFUND = 340;

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Turns stored data into a current SaveGame — upgrading older versions —
 * or null if it isn't a save this game can read.
 */
export function migrateSave(raw: unknown): SaveGame | null {
  if (!isObject(raw) || typeof raw.version !== "number") return null;
  const save = raw as unknown as SaveGame;
  if (!isObject(save.player) || !isObject(save.progression) || !isObject(save.story)) return null;
  // 1 -> 2: weapons became owned. The gun is now bought at the Headshop.
  if (save.version === 1) {
    (save.player as { ownedWeapons: string[] }).ownedWeapons = ["sword", "pickaxe"];
    if (save.player.equippedWeapon === "gun") save.player.equippedWeapon = null;
    save.version = 2;
  }
  // 2 -> 3: the Stemcutter and the Stumpsplitter gave way to the Sativa Broadsword and the Indica Beardaxe (each taking on the old
  // one's level, if it was further on), and the Ganja Maul went — its price back in gold.
  if (save.version === 2) {
    const renamed: Record<string, SavedWeaponKind> = { sword: "broadsword", pickaxe: "beardedAxe" };
    const owned = (save.player.ownedWeapons as string[]) ?? [];
    if (owned.includes("warhammer")) save.player.gold = (save.player.gold ?? 0) + WARHAMMER_REFUND;
    save.player.ownedWeapons = [...new Set(owned.filter((w) => w !== "warhammer").map((w) => renamed[w] ?? w))] as SavedWeaponKind[];
    const equipped = save.player.equippedWeapon as string | null;
    save.player.equippedWeapon = !equipped || equipped === "warhammer" ? null : (renamed[equipped] ?? (equipped as SavedWeaponKind));
    const levels = (save.progression.weapons ?? {}) as Record<string, { level: number; xp: number }>;
    for (const [from, to] of Object.entries(renamed)) {
      const old = levels[from];
      if (old && (!levels[to] || old.level > levels[to].level)) levels[to] = old;
      delete levels[from];
    }
    delete levels.warhammer;
    const ammo = save.player.ammo as Record<string, unknown> | undefined;
    if (ammo) for (const k of ["sword", "pickaxe", "warhammer"]) delete ammo[k];
    save.version = 3;
  }
  // 3 -> 4: the land was drawn in closer (shared/mapShrink). Where he stood, his safe house, his vehicles and his waypoint all move
  // with the place they were in.
  // (relocate already moves to the land as it's drawn now, so a save that came this way skips the v5 -> v6 step.)
  const drawnInAlready = save.version === 3;
  if (save.version === 3) {
    const move = <T extends { x: number; z: number }>(p: T): T => ({ ...p, ...relocate(p.x, p.z) });
    if (typeof save.player.x === "number" && typeof save.player.z === "number") Object.assign(save.player, relocate(save.player.x, save.player.z));
    if (isObject(save.player.respawn)) save.player.respawn = move(save.player.respawn);
    if (isObject(save.vehicles)) for (const id of Object.keys(save.vehicles)) if (isObject(save.vehicles[id])) save.vehicles[id] = move(save.vehicles[id]);
    if (isObject(save.world) && isObject(save.world.waypoint)) save.world.waypoint = move(save.world.waypoint);
    save.version = 4;
  }
  // 4 -> 5: Splifford moved over the river (shared/mapShrink SPLIFFORD_RESITE): whatever was in it moves with it.
  if (save.version === 4) {
    const { from, to, radius } = SPLIFFORD_RESITE;
    const shift = <T extends { x: number; z: number }>(p: T): T => (Math.hypot(p.x - from.x, p.z - from.z) < radius ? { ...p, x: p.x + to.x - from.x, z: p.z + to.z - from.z } : p);
    if (typeof save.player.x === "number" && typeof save.player.z === "number") Object.assign(save.player, shift(save.player as { x: number; z: number }));
    if (isObject(save.player.respawn)) save.player.respawn = shift(save.player.respawn as { x: number; z: number });
    if (isObject(save.vehicles)) for (const id of Object.keys(save.vehicles)) if (isObject(save.vehicles[id])) save.vehicles[id] = shift(save.vehicles[id] as { x: number; z: number; yaw: number });
    if (isObject(save.world) && isObject(save.world.waypoint)) save.world.waypoint = shift(save.world.waypoint as { x: number; z: number });
    save.version = 5;
  }
  // 5 -> 6: the land drawn in once more (shared/mapShrink MAP_SHRINK 0.6 -> 0.5): everything out past the capital's fields moves in
  // along its bearing.
  if (save.version === 5) {
    if (!drawnInAlready) {
      const pull = <T extends { x: number; z: number }>(p: T): T => ({ ...p, ...redrawn(p.x, p.z) });
      if (typeof save.player.x === "number" && typeof save.player.z === "number") Object.assign(save.player, pull(save.player as { x: number; z: number }));
      if (isObject(save.player.respawn)) save.player.respawn = pull(save.player.respawn as { x: number; z: number });
      if (isObject(save.vehicles)) for (const id of Object.keys(save.vehicles)) if (isObject(save.vehicles[id])) save.vehicles[id] = pull(save.vehicles[id] as { x: number; z: number; yaw: number });
      if (isObject(save.world) && isObject(save.world.waypoint)) save.world.waypoint = pull(save.world.waypoint as { x: number; z: number });
    }
    save.version = 6;
  }
  if (save.version !== SAVE_VERSION) return null;
  // The Budshop's old strains, gone since its list was cut to six: each became the new one nearest to it (any version — it's harmless
  // to run on a save that's already moved over).
  if (Array.isArray(save.inventory)) {
    const merged = new Map<string, number>();
    for (const item of save.inventory) {
      const id = LEGACY_ITEMS[item.itemId] ?? item.itemId;
      merged.set(id, (merged.get(id) ?? 0) + Math.max(0, Math.floor(item.quantity) || 0));
    }
    save.inventory = [...merged].map(([itemId, quantity]) => ({ itemId, quantity }));
  }
  const weapons: SavedWeaponKind[] = [
    "gun",
    "broadsword",
    "katana",
    "beardedAxe",
    "frostblade",
    "staff",
    "sylvaxe",
    "volcanicAxe",
    "violetShadow",
    "hashHammer",
    "fireGreatsword",
    "ironGreatsword",
    "xBlade",
    "necroStaff",
    "holyStaff",
    "frostStaff",
    "fireStaff",
  ];
  if (!Array.isArray(save.player.ownedWeapons)) return null;
  // A weapon this version doesn't know is dropped rather than losing the whole save.
  save.player.ownedWeapons = save.player.ownedWeapons.filter((w) => weapons.includes(w));
  if (save.player.equippedWeapon && !weapons.includes(save.player.equippedWeapon)) save.player.equippedWeapon = null;
  return save;
}

/** Stops absurd payloads reaching storage. */
export const MAX_SAVE_BYTES = 512 * 1024;
