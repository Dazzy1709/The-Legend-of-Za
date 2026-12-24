// shared/zombies.ts
// The Zombies rules (Call of Duty: Black Ops Zombies, in Eladoria) — the three runs played alone at the Battle Area's gate or together in
// Multiplayer: Doobie's Last Stand, Aubrey's Storm and Endless. Two halves:
//  1. every number that balances them;
//  2. ZombiesEconomy: the run's whole economy — each player's gold, arsenal (weapons at tiers, kills with each), power, downs and stats;
//     the Mystery Box, the Workbench and the Cauldron. Pure TypeScript, nothing drawn: the game plays it alone, and in Multiplayer the
//     server runs it (so no player can give himself gold, a weapon or a tier — only the run's kills and hits earn anything, and the
//     box's luck is rolled where nobody can touch it). Both see the same events and the same state.
//
// Rules in short: everyone starts at 0 gold with a low-tier Sativa Broadsword; the run's gold is its own; weapons have no levels here,
// only tiers, raised at the Workbench (for gold alone); an arsenal of three at most; the Mystery Box gives one
// at random (the better, the rarer); the Cauldron: a power chosen (no haze — too strong), the team's kills fill it with souls, then it's
// theirs — and stronger for gold after; the foes grow with the round, not with anyone's level.

import type { SavedWeaponKind } from "./save.ts";

export type ZWeapon = Exclude<SavedWeaponKind, "gun" | "xBlade">;
export type ZElement = "fire" | "ice" | "lightning" | "grass" | "wind" | "kush";

// =====================================================================
// The numbers
// =====================================================================

/** Seconds of the breather between rounds (and before the first). */
export const ZOMBIES_INTERMISSION = 8;

/**
 * Weapons: the four tiers. A weapon's own level (from the story) never comes into a run — it fights at the foes' level for the round,
 * and each tier above the first that many levels over them (see runWeaponLevel): the better the tier, the further ahead of them.
 */
export const TIER_BONUS = [0, 8, 18, 30] as const;
export const MAX_TIER = TIER_BONUS.length - 1;

/** The level a weapon of `tier` fights at in round `round` (the foes' level, plus its tier's lead), 1–100. */
export function runWeaponLevel(tier: number, round: number): number {
  return Math.max(1, Math.min(100, zombiesFoeLevel(Math.max(1, round)) + (TIER_BONUS[tier] ?? 0)));
}
/** Everyone starts with it, at the lowest tier. */
export const START_WEAPON: ZWeapon = "broadsword";
export const ARSENAL_MAX = 3;

/** The Workbench: from tier `t` to `t + 1` — gold, nothing more (no kills asked first). */
export const TIER_UPGRADES: { gold: number }[] = [{ gold: 2500 }, { gold: 6000 }, { gold: 12500 }];

/** Gold: a kill, and a hit that lands (Zombies pays for every hit). Mutants, mages and bosses are worth more. */
export const GOLD_PER_KILL = 60;
export const GOLD_PER_HIT = 10;
export const GOLD_KILL_BONUS: Partial<Record<string, number>> = { mutant1: 400, mutant2: 400, mutant3: 500, hazers: 120, moggers: 200, doobie: 5000, aubrey: 4000 };

/** The Mystery Box: what a spin costs, how long it spins, and how long the weapon waits over it (sinking back) before it's gone. */
export const BOX_COST = 950;
export const BOX_SPIN_SECONDS = 4.2;
export const BOX_WAIT_SECONDS = 15;
/** What it can give, and how likely (by weight): the common ones often, the finest rarely. */
export const BOX_WEIGHTS: [ZWeapon, number][] = [
  ["broadsword", 12],
  ["beardedAxe", 14],
  ["sylvaxe", 13],
  ["ironGreatsword", 12],
  ["frostStaff", 9],
  ["katana", 9],
  ["hashHammer", 8],
  ["holyStaff", 6],
  ["frostblade", 5],
  ["fireGreatsword", 4],
  ["fireStaff", 3],
  ["volcanicAxe", 2.5],
  ["violetShadow", 2],
  ["necroStaff", 1.5],
  ["staff", 1],
];

/** The Cauldron: what choosing a power costs (once — changing it while the others choose is free). No haze magic here. */
export const CAULDRON_CHOOSE_COST = 3500;
/** …and in the legends' gauntlet (boss after boss): far less — the power's what the fights are for. */
export const LEGENDS_CAULDRON_COST = 500;
/** What the Cauldron's first choice costs in a mode. */
export function cauldronCostFor(mode: string): number {
  return mode === "legends" ? LEGENDS_CAULDRON_COST : CAULDRON_CHOOSE_COST;
}
// (No haze or kush — too strong in a run.)
export const CAULDRON_ELEMENTS: ZElement[] = ["fire", "ice", "lightning", "grass", "wind"];
/** The team's kills it takes to fill it: this many, and this many more for each player past the first. */
export function cauldronSouls(players: number): number {
  return 45 + 25 * Math.max(0, players - 1);
}
/** Once it's overflowed: the power stronger for gold (× its damage at each level, and what each step costs). */
export const MAGIC_DAMAGE_LEVELS = [1, 1.3, 1.65, 2.05];
export const MAGIC_UPGRADE_COST = [4000, 8000, 14000];

/** The leaf stall: what each leaf costs in a run (gold, nothing more) — a heal about a Mystery Box's price for the best of them. */
export const LEAF_PRICES: Record<string, number> = { ogKush: 350, weddingCake: 1100, ironHaze: 500, sourDiesel: 250, granddaddyPurple: 900, durbanPoison: 600, gorillaGlue: 1000, whiteWidow: 450 };

/** Healing strains: no more than this many of each in the bag (one more is simply walked through). */
export const STRAIN_CARRY_MAX = 5;

/** The foes' level at round `round`, whoever's playing: from 1, rising steadily, to at most 100. */
export function zombiesFoeLevel(round: number): number {
  return Math.min(100, Math.max(1, Math.round(1 + (round - 1) * 1.6)));
}

/** Back after a round in which he fell: with all his weapons, at this share of his health. */
export const REVIVE_HEALTH = 0.6;

/** XP: each kill's and each round's — paid at the end (finished: all of it ×1.25; fallen: all of it). Never weapon XP. */
export const ZOMBIES_XP_PER_KILL = 14;
export const ZOMBIES_XP_PER_ROUND = 120;
export const ZOMBIES_COMPLETION_BONUS = 1.25;

// =====================================================================
// The economy
// =====================================================================

export interface ArsenalWeapon {
  kind: ZWeapon;
  tier: number;
  /** Kills with it this run (the Workbench's challenge). */
  kills: number;
}

export interface RunStats {
  kills: number;
  hits: number;
  damage: number;
  bossDamage: number;
  goldEarned: number;
  goldSpent: number;
  boxSpins: number;
  upgrades: number;
  downs: number;
  /** Kills with each weapon this run. */
  killsBy: Partial<Record<ZWeapon | "magic" | "fists", number>>;
}

export interface RunPlayer {
  id: string;
  name: string;
  level: number;
  gold: number;
  arsenal: ArsenalWeapon[];
  /** The power chosen at the Cauldron (null: none yet), and its damage level (MAGIC_DAMAGE_LEVELS). */
  magic: ZElement | null;
  magicLevel: number;
  /** Down (fallen this round — back at its end). */
  down: boolean;
  stats: RunStats;
}

export type CauldronPhase = "empty" | "choosing" | "filling" | "full";

export interface CauldronState {
  phase: CauldronPhase;
  souls: number;
  needed: number;
}

export interface BoxState {
  phase: "idle" | "spinning" | "offer";
  /** Who spun it (only they may take it, unless it's shared). */
  by: string | null;
  weapon: ZWeapon | null;
  /** Seconds into its phase. */
  t: number;
  shared: boolean;
}

export interface ZombiesState {
  round: number;
  players: RunPlayer[];
  cauldron: CauldronState;
  box: BoxState;
  /** What choosing a power at the Cauldron costs in this run (see cauldronCostFor). */
  cauldronCost: number;
}

/** What happened (for the screen, the sounds, the network). */
export type ZombiesEvent =
  | { type: "gold"; player: string; amount: number; total: number }
  | { type: "boxSpin"; player: string; weapon: ZWeapon }
  | { type: "boxOffer"; weapon: ZWeapon }
  | { type: "boxTaken"; player: string; weapon: ZWeapon; replaced: ZWeapon | null }
  | { type: "boxShared"; player: string }
  | { type: "boxGone" }
  | { type: "upgraded"; player: string; weapon: ZWeapon; tier: number }
  | { type: "leafBought"; player: string; strain: string }
  | { type: "magicChosen"; player: string; element: ZElement }
  | { type: "cauldronLocked" }
  | { type: "cauldronFull" }
  | { type: "magicUpgraded"; player: string; level: number }
  | { type: "denied"; player: string; reason: string };

export function emptyStats(): RunStats {
  return { kills: 0, hits: 0, damage: 0, bossDamage: 0, goldEarned: 0, goldSpent: 0, boxSpins: 0, upgrades: 0, downs: 0, killsBy: {} };
}

/** A random number in [0, 1): Math.random by default; the server passes its own (crypto). */
export type Rng = () => number;

export class ZombiesEconomy {
  readonly state: ZombiesState;
  private events: ZombiesEvent[] = [];
  private rng: Rng;

  constructor(players: { id: string; name: string; level: number }[], rng: Rng = Math.random, cauldronCost = CAULDRON_CHOOSE_COST) {
    this.rng = rng;
    this.state = {
      round: 0,
      players: players.map((p) => ({
        ...p,
        gold: 0,
        arsenal: [{ kind: START_WEAPON, tier: 0, kills: 0 }],
        magic: null,
        magicLevel: 0,
        down: false,
        stats: emptyStats(),
      })),
      cauldron: { phase: "empty", souls: 0, needed: cauldronSouls(players.length) },
      box: { phase: "idle", by: null, weapon: null, t: 0, shared: false },
      cauldronCost,
    };
  }

  /** What's happened since last asked. */
  drain(): ZombiesEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  player(id: string): RunPlayer | null {
    return this.state.players.find((p) => p.id === id) ?? null;
  }

  /** A player gone from the run (left the room): his share's gone; the Cauldron needs no more of him. */
  removePlayer(id: string) {
    const i = this.state.players.findIndex((p) => p.id === id);
    if (i < 0) return;
    this.state.players.splice(i, 1);
    if (this.state.box.by === id && this.state.box.phase !== "idle") this.state.box.shared = true;
    this.state.cauldron.needed = cauldronSouls(Math.max(1, this.state.players.length));
    this.checkCauldronLock();
  }

  private earn(p: RunPlayer, amount: number) {
    if (amount <= 0) return;
    p.gold += amount;
    p.stats.goldEarned += amount;
    this.events.push({ type: "gold", player: p.id, amount, total: p.gold });
  }

  private spend(p: RunPlayer, amount: number): boolean {
    if (p.gold < amount) {
      this.events.push({ type: "denied", player: p.id, reason: `Not enough gold — it costs ${amount}.` });
      return false;
    }
    p.gold -= amount;
    p.stats.goldSpent += amount;
    this.events.push({ type: "gold", player: p.id, amount: -amount, total: p.gold });
    return true;
  }

  // ---------- What the fight reports ----------

  /** A hit that landed: its damage, and gold for it. */
  hit(playerId: string, damage: number, boss: boolean) {
    const p = this.player(playerId);
    if (!p || p.down) return;
    p.stats.hits++;
    p.stats.damage += damage;
    if (boss) p.stats.bossDamage += damage;
    this.earn(p, GOLD_PER_HIT);
  }

  /** A kill: gold, the weapon's challenge, and (the Cauldron filling) a soul for the team. */
  kill(playerId: string, archetype: string, weapon: ZWeapon | "magic" | "fists") {
    const p = this.player(playerId);
    if (!p) return;
    p.stats.kills++;
    p.stats.killsBy[weapon] = (p.stats.killsBy[weapon] ?? 0) + 1;
    if (weapon !== "magic" && weapon !== "fists") {
      const w = p.arsenal.find((a) => a.kind === weapon);
      if (w) w.kills++;
    }
    this.earn(p, GOLD_PER_KILL + (GOLD_KILL_BONUS[archetype] ?? 0));
    const c = this.state.cauldron;
    if (c.phase === "filling") {
      c.souls = Math.min(c.needed, c.souls + 1);
      if (c.souls >= c.needed) {
        c.phase = "full";
        this.events.push({ type: "cauldronFull" });
      }
    }
  }

  setRound(round: number) {
    this.state.round = round;
  }

  /** He fell (down till the round's end). */
  down(playerId: string) {
    const p = this.player(playerId);
    if (!p || p.down) return;
    p.down = true;
    p.stats.downs++;
  }

  /** The round's won: everyone who fell is back. */
  reviveAll(): string[] {
    const back = this.state.players.filter((p) => p.down).map((p) => p.id);
    for (const p of this.state.players) p.down = false;
    return back;
  }

  allDown(): boolean {
    return this.state.players.length > 0 && this.state.players.every((p) => p.down);
  }

  // ---------- The Mystery Box ----------

  /** A spin, for BOX_COST: what it lands on is rolled now (shown at the end of the spin). */
  spinBox(playerId: string): boolean {
    const p = this.player(playerId);
    const box = this.state.box;
    if (!p || p.down || box.phase !== "idle") return false;
    if (!this.spend(p, BOX_COST)) return false;
    const total = BOX_WEIGHTS.reduce((s, [, w]) => s + w, 0);
    let roll = this.rng() * total;
    let weapon = BOX_WEIGHTS[0][0];
    for (const [kind, w] of BOX_WEIGHTS) {
      roll -= w;
      if (roll <= 0) {
        weapon = kind;
        break;
      }
    }
    box.phase = "spinning";
    box.by = p.id;
    box.weapon = weapon;
    box.t = 0;
    box.shared = false;
    p.stats.boxSpins++;
    this.events.push({ type: "boxSpin", player: p.id, weapon });
    return true;
  }

  /** Whether `playerId` may take what's over the box now. */
  mayTake(playerId: string): boolean {
    const box = this.state.box;
    return box.phase === "offer" && (box.shared || box.by === playerId);
  }

  /**
   * Takes the box's weapon into `playerId`'s arsenal — in place of `holding` if it's full (Zombies' way). Already has it: nothing at all
   * happens (it stays over the box). Returns what he got, or null.
   */
  takeBox(playerId: string, holding: ZWeapon | null): ZWeapon | null {
    const p = this.player(playerId);
    const box = this.state.box;
    if (!p || p.down || !box.weapon || !this.mayTake(playerId)) return null;
    const weapon = box.weapon;
    if (p.arsenal.some((a) => a.kind === weapon)) return null;
    let replaced: ZWeapon | null = null;
    if (p.arsenal.length >= ARSENAL_MAX) {
      const i = Math.max(
        0,
        p.arsenal.findIndex((a) => a.kind === holding),
      );
      replaced = p.arsenal[i].kind;
      p.arsenal.splice(i, 1);
    }
    p.arsenal.push({ kind: weapon, tier: 0, kills: 0 });
    this.closeBox();
    this.events.push({ type: "boxTaken", player: p.id, weapon, replaced });
    return weapon;
  }

  /** The spinner lets anyone take it. */
  shareBox(playerId: string): boolean {
    const box = this.state.box;
    if (box.phase !== "offer" || box.by !== playerId || box.shared) return false;
    box.shared = true;
    this.events.push({ type: "boxShared", player: playerId });
    return true;
  }

  private closeBox() {
    const box = this.state.box;
    box.phase = "idle";
    box.by = null;
    box.weapon = null;
    box.t = 0;
    box.shared = false;
  }

  /** How far it's sunk back into the box (0: just risen, 1: gone). */
  boxSink(): number {
    const box = this.state.box;
    return box.phase === "offer" ? Math.min(1, box.t / BOX_WAIT_SECONDS) : 0;
  }

  // ---------- The Workbench ----------

  /** What raising `weapon` a tier asks of `playerId` now (null: it's at the top, or not his). */
  upgradeCost(playerId: string, weapon: ZWeapon): { gold: number; tier: number } | null {
    const w = this.player(playerId)?.arsenal.find((a) => a.kind === weapon);
    if (!w || w.tier >= MAX_TIER) return null;
    const step = TIER_UPGRADES[w.tier];
    return { gold: step.gold, tier: w.tier };
  }

  upgrade(playerId: string, weapon: ZWeapon): boolean {
    const p = this.player(playerId);
    const w = p?.arsenal.find((a) => a.kind === weapon);
    if (!p || !w || p.down || w.tier >= MAX_TIER) return false;
    const step = TIER_UPGRADES[w.tier];
    if (!this.spend(p, step.gold)) return false;
    w.tier++;
    p.stats.upgrades++;
    this.events.push({ type: "upgraded", player: p.id, weapon, tier: w.tier });
    return true;
  }

  // ---------- The leaf stall ----------

  /** A leaf for `playerId`, for gold (the bag's the game's: see the "leafBought" event). */
  buyLeaf(playerId: string, strain: string): boolean {
    const p = this.player(playerId);
    const price = LEAF_PRICES[strain];
    if (!p || p.down || !price || !this.spend(p, price)) return false;
    this.events.push({ type: "leafBought", player: p.id, strain });
    return true;
  }

  // ---------- The Cauldron ----------

  /**
   * His power chosen (or changed, while the others are still choosing). The first choice costs the run's cauldronCost. Once everyone's
   * chosen it's locked, and the souls begin.
   */
  chooseMagic(playerId: string, element: ZElement): boolean {
    const p = this.player(playerId);
    const c = this.state.cauldron;
    if (!p || p.down || !CAULDRON_ELEMENTS.includes(element)) return false;
    if (c.phase !== "empty" && c.phase !== "choosing") return false;
    if (!p.magic && !this.spend(p, this.state.cauldronCost)) return false;
    p.magic = element;
    c.phase = "choosing";
    this.events.push({ type: "magicChosen", player: p.id, element });
    this.checkCauldronLock();
    return true;
  }

  private checkCauldronLock() {
    const c = this.state.cauldron;
    if (c.phase !== "choosing" || !this.state.players.every((p) => p.magic)) return;
    c.phase = "filling";
    c.souls = 0;
    this.events.push({ type: "cauldronLocked" });
  }

  /** Who's still to choose (while it's "choosing"). */
  waitingOn(): string[] {
    return this.state.cauldron.phase === "choosing" ? this.state.players.filter((p) => !p.magic).map((p) => p.name) : [];
  }

  /** Once it's full: a power usable at all. */
  magicReady(playerId: string): boolean {
    return this.state.cauldron.phase === "full" && !!this.player(playerId)?.magic;
  }

  magicUpgradeCost(playerId: string): number | null {
    const p = this.player(playerId);
    if (!p || this.state.cauldron.phase !== "full" || p.magicLevel >= MAGIC_UPGRADE_COST.length) return null;
    return MAGIC_UPGRADE_COST[p.magicLevel];
  }

  upgradeMagic(playerId: string): boolean {
    const p = this.player(playerId);
    const cost = this.magicUpgradeCost(playerId);
    if (!p || cost === null || p.down) return false;
    if (!this.spend(p, cost)) return false;
    p.magicLevel++;
    this.events.push({ type: "magicUpgraded", player: p.id, level: p.magicLevel });
    return true;
  }

  magicDamage(playerId: string): number {
    return MAGIC_DAMAGE_LEVELS[this.player(playerId)?.magicLevel ?? 0] ?? 1;
  }

  // ---------- Time ----------

  update(dt: number) {
    const box = this.state.box;
    if (box.phase === "idle") return;
    box.t += dt;
    if (box.phase === "spinning" && box.t >= BOX_SPIN_SECONDS) {
      box.phase = "offer";
      box.t = 0;
      this.events.push({ type: "boxOffer", weapon: box.weapon! });
    } else if (box.phase === "offer" && box.t >= BOX_WAIT_SECONDS) {
      this.closeBox();
      this.events.push({ type: "boxGone" });
    }
  }
}
