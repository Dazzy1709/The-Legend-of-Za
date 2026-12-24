// src/babylon/survival/SurvivalMode.ts
// The Battle Area's Survival Challenge, Call of Duty Zombies style: round after round of the wild gangs, more of them each round — ten
// in the first, every one of the arena's 174 from the thirtieth on — with a short breather between. It's taken on at one of seven
// difficulties (content/survival/options): six run to a last round where a boss (or two, one after the other) waits — a mutant grown
// and strengthened for it — and Endless runs on, a boss every ten rounds from the twentieth, till he falls.
//
// He fights it at his own level; its foes are a level or two under him. What its kills are worth (XP and gold) is tallied as it goes and
// paid only at its end: finished, all of it and the difficulty's own reward (and a one-off bonus the first time), all of it +25%; fallen,
// all the XP and a quarter of the gold; left (the game closed, back to the menu), nothing — the run's simply gone. There's no way out of a run but those.
// (His weapons learn as they go, though: their XP is given kill by kill.) Now and then a foe leaves a healing strain floating where it
// fell, to pick up.
//
// This keeps the rounds, the foes, the bosses, the drops, the tally and the records; GameEngine does the comings and goings (the fade
// in at the gate, the way back out, the payout, the summary) — see its startSurvival / finishSurvival.

import { Color3, DynamicTexture, Mesh, MeshBuilder, type Scene, StandardMaterial, Vector3 } from "@babylonjs/core";
import { BATTLE_ARENA, type ArenaSite } from "../../content/world/geography";
import { STRAINS } from "../../content/items/strains";
import type { WeaponKind } from "../../types";
import type { EnemyManager } from "../combat/EnemyManager";
import { MUTANT_HEIGHT, type EnemyArchetypeId } from "../combat/CombatConfig";
import type { EventBridge, SurvivalSummary } from "../core/EventBridge";
import { footBlocked } from "../core/ColliderIndex";
import { QUALITY } from "../core/Quality";
import { killXp } from "../progression/Progression";
import type { ProgressionSystem } from "../progression/Progression";
import type { Enemy } from "../combat/Enemy";
import {
  BOSS_RECOVERY_SECONDS,
  COMPLETION_BONUS,
  DEATH_GOLD_SHARE,
  DEATH_XP_SHARE,
  ENDLESS_BOSS_XP,
  SURVIVAL_OPTIONS,
  endlessBoss,
  survivalOption,
  type BossSpec,
  type SurvivalOption,
  type SurvivalOptionId,
} from "../../content/survival/options";
import { sampleGroundHeight } from "../world/TerrainBuilder";
import type { ZombiesRun } from "./ZombiesRun";
import { STRAIN_CARRY_MAX, ZOMBIES_COMPLETION_BONUS, ZOMBIES_INTERMISSION, ZOMBIES_XP_PER_KILL, ZOMBIES_XP_PER_ROUND, zombiesFoeLevel, type ZWeapon, type ZombiesState } from "../../../shared/zombies";

/** Seconds between rounds (and before the first, a little less). */
const INTERMISSION = 5;
/** A boss round's own foes, as a share of a usual round's of its number (they come in round the boss). */
const BOSS_ROUND_CROWD = 0.6;
const FIRST_INTERMISSION = 5;
/** Foes in a round: FIRST at round 1, rising to ALL by FULL_ROUND, and all of them from then on. */
const FIRST = 10;
const ALL = 174;
const FULL_ROUND = 30;
/** At most this many on their feet at once (the rest of a round's come as these fall), and how quickly they come in. */
const MAX_AT_ONCE = 70;
const SPAWN_EVERY = 0.35;
const SPAWN_BATCH = 3;
/** A round with mutants in it: every this many. */
const MUTANT_EVERY = 5;
const MUTANTS: EnemyArchetypeId[] = ["mutant1", "mutant2", "mutant3"];
/**
 * Mages (besides the odd one the wave's mix brings — see EnemyManager's SURVIVAL_WEIGHTS): from MAGES_FROM on, every round has one
 * among its foes (two from MAGES_MORE_FROM), coming in once a quarter of the round's in; the bigger kind, the mogger, from MOGGERS_FROM.
 */
const MAGES_FROM = 3;
const MAGES_MORE_FROM = 10;
const MOGGERS_FROM = 6;
/** How tall the challenge's mutants come: from 6 m in round 5 up to 12 m from round 30. */
function mutantHeight(round: number): number {
  return 6 + (6 * (Math.min(30, Math.max(5, round)) - 5)) / 25;
}
/** They come in no nearer the player than this (m). */
const SPAWN_CLEAR = 22;
/** A fallen foe leaves a strain this often, picked from these (by weight). */
const DROP_CHANCE = 0.17;
const DROPS: [string, number][] = [
  ["ogKush", 40],
  ["weddingCake", 8],
  ["gorillaGlue", 7],
  ["whiteWidow", 15],
  ["durbanPoison", 15],
  ["ironHaze", 12],
  ["sourDiesel", 10],
];
const DROP_LIFE = 45;
const DROP_PICKUP = 1.9;
const MAX_DROPS = 12;
/** How many foes come in round `n`. */
export function survivalWaveSize(n: number): number {
  if (n >= FULL_ROUND) return ALL;
  return Math.round(FIRST + (ALL - FIRST) * Math.pow((n - 1) / (FULL_ROUND - 1), 1.35));
}

/** What's kept between runs (saved with the game): per difficulty its finishes and fastest, the first-finish bonuses claimed, and bests. */
export interface SurvivalRecords {
  completions: Partial<Record<SurvivalOptionId, number>>;
  fastest: Partial<Record<SurvivalOptionId, number>>;
  firstClaimed: SurvivalOptionId[];
  highestRound: number;
  endlessBest: number;
}

export function emptyRecords(): SurvivalRecords {
  return { completions: {}, fastest: {}, firstClaimed: [], highestRound: 0, endlessBest: 0 };
}

/** A difficulty as the gate's menu shows it. */
export interface SurvivalChoice {
  option: SurvivalOption;
  unlocked: boolean;
  completions: number;
  fastest: number | null;
  firstClaimed: boolean;
}

interface Drop {
  /** Its id (in a match, the server's word decides who picks it up). */
  id: string;
  /** Asked the server for it already (in a match). */
  asked?: boolean;
  mesh: Mesh;
  strainId: string;
  base: Vector3;
  age: number;
  phase: number;
}

/** The great bosses (the sorcerers — and the big fights to come): their round is the boss alone, no other foe. */
const GREAT_BOSSES: string[] = ["aubrey", "aubreyAllOut", "doobie", "jurgen", "kingZaza"];

export class SurvivalMode {
  /** The arena it's taken on (set by GameEngine before start). */
  arena: ArenaSite = BATTLE_ARENA;
  private active = false;
  private round = 0;
  private phase: "intermission" | "wave" = "intermission";
  private countdown = 0;
  /** This round: how many it has, how many have come in so far, and till the next few come. */
  private toSpawn = 0;
  private spawned = 0;
  /** This round's mutants still to come (they come in first), and its mages (see MAGES_FROM). */
  private mutantsToCome = 0;
  private magesToCome = 0;
  private spawnTimer = 0;
  private statusTimer = 0;
  // the run
  private option: SurvivalOption = SURVIVAL_OPTIONS[0];
  /** The bosses of this round still to come (one at a time), the one on its feet, and the breather before the next. */
  private bossQueue: BossSpec[] = [];
  private bossOnField: Enemy | null = null;
  private bossBreather = 0;
  private bossesDefeated = 0;
  // the tally (paid only at the end — see end)
  private kills = 0;
  private startedAt = 0;
  private damageBy = new Map<WeaponKind | "fists", number>();
  private earnedXp = 0;
  private earnedGold = 0;
  /** Paid out already (a run pays once, however its end comes about). */
  private settled = true;
  private records: SurvivalRecords = emptyRecords();
  private drops: Drop[] = [];
  private dropMaterials = new Map<string, StandardMaterial>();
  /** The Zombies rules' side of a run (its economy, the arena's things) — set by GameEngine; played when the option says so. */
  zombiesRun: ZombiesRun | null = null;
  /** How many of a strain he carries now (a Zombies run's pick-ups stop at STRAIN_CARRY_MAX). Set by GameEngine. */
  carrying: (strainId: string) => number = () => 0;
  /** Whether the local player's magic is up (a kill with no weapon: magic, not fists). Set by GameEngine. */
  magicUp: () => boolean = () => false;

  // ---------- Multiplayer (set by GameEngine for a match) ----------
  /** A drop made here (the host's game): told to the others. */
  onDropMade: ((id: string, strain: string, x: number, z: number) => void) | null = null;
  /** Picking a drop up in a match: asked of the server (it says who gets it) instead of just taken. */
  netPickup: ((id: string) => void) | null = null;
  /** The round's state (the host's game): told to the others. */
  onStatus: ((status: import("../core/EventBridge").SurvivalStatus) => void) | null = null;
  private dropCount = 0;

  private get zombies(): boolean {
    return !!this.option.zombies && !!this.zombiesRun?.active;
  }

  constructor(
    private scene: Scene,
    private bridge: EventBridge,
    private enemies: EnemyManager,
    private progression: ProgressionSystem,
  ) {
    bridge.on("enemyDamaged", (p) => {
      if (!this.active || !p.enemyId.startsWith("survival-")) return;
      const key = p.weapon ?? "fists";
      this.damageBy.set(key, (this.damageBy.get(key) ?? 0) + p.amount);
      const auth = this.zombies ? this.zombiesRun!.authority : null;
      if (auth && p.amount > 0) auth.hit(auth.localId, p.amount, this.enemies.getEnemyById(p.enemyId) === this.bossOnField);
    });
    bridge.on("enemyDied", (p) => {
      if (!this.active || !p.enemyId.startsWith("survival-") || !p.killedByPlayer) return;
      this.kills++;
      const enemy = this.enemies.getEnemyById(p.enemyId);
      if (this.zombies) {
        // The Zombies rules: no weapon learns; the economy hears of it (gold, the weapon's challenge, a soul for the Cauldron).
        const auth = this.zombiesRun!.authority!;
        const weapon: ZWeapon | "magic" | "fists" = p.weapon ? (p.weapon as ZWeapon) : this.magicUp() ? "magic" : "fists";
        auth.kill(auth.localId, enemy?.config.id ?? "kushers", weapon);
        if (enemy) this.zombiesRun!.soulFrom(enemy.getPosition());
        this.earnedXp += ZOMBIES_XP_PER_KILL;
        if (enemy && enemy === this.bossOnField) this.bossDown(enemy);
        else if (enemy && Math.random() < DROP_CHANCE) this.drop(enemy.getPosition());
        return;
      }
      const base = enemy?.getBaseRewards() ?? { gold: 10, xpMultiplier: 1 };
      // What the same kill is worth outside (tallied, paid at the end).
      this.earnedXp += killXp(p.level) * base.xpMultiplier;
      this.earnedGold += base.gold;
      // The weapon that did it learns from it now (only the character's XP waits for the end).
      if (p.weapon) {
        this.progression.grantWeaponXp(p.weapon, killXp(p.level) * base.xpMultiplier);
        this.progression.recordKill(p.weapon);
      }
      if (enemy && enemy === this.bossOnField) this.bossDown(enemy);
      else if (enemy && Math.random() < DROP_CHANCE) this.drop(enemy.getPosition());
    });
  }

  isActive(): boolean {
    return this.active;
  }

  getRound(): number {
    return this.round;
  }

  /** The seven difficulties as the gate shows them: open or not (at `level`), and what he's done in each. */
  choices(level: number): SurvivalChoice[] {
    return SURVIVAL_OPTIONS.map((option) => ({
      option,
      unlocked: level >= option.requiredLevel,
      completions: this.records.completions[option.id] ?? 0,
      fastest: this.records.fastest[option.id] ?? null,
      firstClaimed: this.records.firstClaimed.includes(option.id),
    }));
  }

  /** The current run's difficulty. */
  getOption(): SurvivalOption {
    return this.option;
  }

  /**
   * Begins a run of `optionId` (GameEngine has put him inside) — only if `level` has opened it (checked here, whatever asked): the first
   * round after a short breather. False: not open to him (or one's on already).
   */
  /** `anyLevel`: a Multiplayer match (its modes are open to all — the foes are the round's, whoever's playing). */
  start(optionId: SurvivalOptionId, level: number, anyLevel = false): boolean {
    const option = survivalOption(optionId);
    if (this.active || (!anyLevel && level < option.requiredLevel)) return false;
    this.option = option;
    this.active = true;
    this.settled = false;
    this.round = 0;
    this.kills = 0;
    this.earnedXp = 0;
    this.earnedGold = 0;
    this.bossQueue = [];
    this.bossOnField = null;
    this.bossBreather = 0;
    this.bossesDefeated = 0;
    this.damageBy.clear();
    this.startedAt = performance.now();
    this.phase = "intermission";
    this.countdown = option.zombies ? ZOMBIES_INTERMISSION : FIRST_INTERMISSION;
    this.emitStatus();
    return true;
  }

  /** Whether `optionId` is open at `level` (the authoritative check — the menu only shows it). */
  canStart(optionId: SurvivalOptionId, level: number): boolean {
    return !this.active && level >= survivalOption(optionId).requiredLevel;
  }

  exportRecords(): SurvivalRecords {
    return { ...this.records, completions: { ...this.records.completions }, fastest: { ...this.records.fastest }, firstClaimed: [...this.records.firstClaimed] };
  }

  importRecords(saved: Partial<SurvivalRecords> | undefined) {
    const r = emptyRecords();
    if (saved) {
      const valid = new Set(SURVIVAL_OPTIONS.map((o) => o.id));
      for (const [k, v] of Object.entries(saved.completions ?? {})) if (valid.has(k as SurvivalOptionId) && v! > 0) r.completions[k as SurvivalOptionId] = Math.floor(v!);
      for (const [k, v] of Object.entries(saved.fastest ?? {})) if (valid.has(k as SurvivalOptionId) && v! > 0) r.fastest[k as SurvivalOptionId] = v!;
      r.firstClaimed = (saved.firstClaimed ?? []).filter((k) => valid.has(k));
      r.highestRound = Math.max(0, Math.floor(saved.highestRound ?? 0));
      r.endlessBest = Math.max(0, Math.floor(saved.endlessBest ?? 0));
    }
    this.records = r;
  }

  /**
   * Over: the foes and the drops gone, and how it went — with the payout (GameEngine hands it over). It pays once, whatever's asked:
   * finished, everything it earned and its reward (and the one-off bonus the first time); fallen, half its XP and none of its gold;
   * left ("abandoned" — the game closed, back to the menu), nothing.
   */
  end(reason: "died" | "completed" | "abandoned", zombies: ZombiesState | null = null, localId = "local"): SurvivalSummary {
    const firstTime = !this.settled;
    this.settled = true;
    this.active = false;
    this.bossQueue = [];
    this.bossOnField = null;
    this.enemies.clearSurvivors();
    for (const d of this.drops) d.mesh.dispose();
    this.drops = [];
    this.bridge.emit("survivalState", null);
    const seconds = Math.round((performance.now() - this.startedAt) / 1000);
    const o = this.option;
    let xp = 0;
    let gold = 0;
    let firstClear = false;
    let newRecord = false;
    if (firstTime) {
      // The records: how far he got, and (finished) how fast.
      this.records.highestRound = Math.max(this.records.highestRound, this.round);
      if (o.finalRound === null && this.round > this.records.endlessBest) {
        this.records.endlessBest = this.round;
        newRecord = true;
      }
      if (zombies && reason !== "abandoned") {
        // The Zombies rules: its XP all paid either way (×1.25 finished, with the run's reward); real gold only for finishing.
        xp = this.earnedXp;
        if (reason === "completed") {
          xp += o.reward.xp;
          gold = o.reward.gold;
          if (!this.records.firstClaimed.includes(o.id)) {
            this.records.firstClaimed.push(o.id);
            firstClear = true;
            xp += o.firstClearBonus.xp;
            gold += o.firstClearBonus.gold;
          }
          xp *= ZOMBIES_COMPLETION_BONUS;
        }
      }
      if (zombies) {
        if (reason === "completed") {
          this.records.completions[o.id] = (this.records.completions[o.id] ?? 0) + 1;
          const best = this.records.fastest[o.id];
          if (best === undefined || seconds < best) this.records.fastest[o.id] = seconds;
        }
      } else if (reason === "completed") {
        this.records.completions[o.id] = (this.records.completions[o.id] ?? 0) + 1;
        const best = this.records.fastest[o.id];
        if (best === undefined || seconds < best) {
          this.records.fastest[o.id] = seconds;
          newRecord = best !== undefined;
        }
        xp = this.earnedXp + o.reward.xp;
        gold = this.earnedGold + o.reward.gold;
        if (!this.records.firstClaimed.includes(o.id)) {
          this.records.firstClaimed.push(o.id);
          firstClear = true;
          xp += o.firstClearBonus.xp;
          gold += o.firstClearBonus.gold;
        }
        xp *= COMPLETION_BONUS;
        gold *= COMPLETION_BONUS;
      } else if (reason === "died") {
        xp = this.earnedXp * DEATH_XP_SHARE;
        gold = this.earnedGold * DEATH_GOLD_SHARE;
      }
      xp = Math.round(xp);
      gold = Math.round(gold);
    }
    let top: WeaponKind | "fists" | null = null;
    let topDamage = 0;
    for (const [k, v] of this.damageBy) {
      if (v > topDamage) {
        topDamage = v;
        top = k;
      }
    }
    return {
      optionName: o.name,
      firstClear,
      bossesDefeated: this.bossesDefeated,
      newRecord,
      round: this.round,
      completed: reason === "completed",
      died: reason === "died",
      kills: this.kills,
      seconds,
      level: this.progression.getLevel(),
      topWeapon: top && top !== "fists" ? top : null,
      topWeaponDamage: Math.round(topDamage),
      xp: Math.round(xp),
      gold: Math.round(gold),
      ...(zombies ? { zombies: zombiesReport(zombies, localId) } : {}),
    };
  }

  /** Call once a frame. What to do about a round won (`roundWon`) or the very last (`completed`) is GameEngine's. */
  update(dt: number, playerPos: Vector3): { roundWon?: number; completed?: boolean } {
    this.updateDrops(dt, playerPos);
    if (!this.active) return {};
    let result: { roundWon?: number; completed?: boolean } = {};
    if (this.phase === "intermission") {
      this.countdown -= dt;
      if (this.countdown <= 0) this.beginRound(this.round + 1);
    } else {
      this.spawnWave(dt, playerPos);
      // A boss round: its bosses one after another (a breather between) while its foes keep coming round them.
      if (this.bossRound() && !this.bossOnField && this.bossQueue.length) {
        this.bossBreather -= dt;
        if (this.bossBreather <= 0) this.spawnBoss(this.bossQueue.shift()!, playerPos);
      }
      // Won once every foe it has is down (its bosses too).
      if (this.spawned >= this.toSpawn && this.enemies.survivorsAlive() === 0 && !this.bossOnField && this.bossQueue.length === 0) {
        const won = this.round;
        this.bridge.emit("survivalRoundComplete", { round: won });
        if (this.option.finalRound !== null && won >= this.option.finalRound) result = { roundWon: won, completed: true };
        else {
          result = { roundWon: won };
          this.toIntermission();
        }
      }
    }
    this.statusTimer -= dt;
    if (this.statusTimer <= 0) {
      this.statusTimer = 0.25;
      this.emitStatus();
    }
    return result;
  }

  /** This round's foes coming in: a few at a time, never too many on their feet at once, from open ground away from him. */
  private spawnWave(dt: number, playerPos: Vector3) {
    this.spawnTimer -= dt;
    const atOnce = Math.max(25, Math.round(MAX_AT_ONCE * QUALITY.enemyScale));
    if (this.spawnTimer > 0 || this.spawned >= this.toSpawn) return;
    this.spawnTimer = SPAWN_EVERY;
    for (let k = 0; k < SPAWN_BATCH && this.spawned < this.toSpawn && this.enemies.survivorsAlive() < atOnce; k++) {
      const at = this.spawnSpot(playerPos);
      if (!at) break;
      const mutant = this.mutantsToCome > 0 ? MUTANTS[Math.floor(Math.random() * MUTANTS.length)] : undefined;
      const mage: EnemyArchetypeId | undefined =
        !mutant && this.magesToCome > 0 && this.spawned >= this.toSpawn * 0.25 ? (this.round >= MOGGERS_FROM && Math.random() < 0.4 ? "moggers" : "hazers") : undefined;
      const foe = this.enemies.spawnSurvivor(at, mutant ?? mage, undefined, this.foeLevel(), this.round);
      if (foe && mutant) foe.setGrowth(mutantHeight(this.round) / MUTANT_HEIGHT);
      if (foe) {
        this.spawned++;
        if (mutant) this.mutantsToCome--;
        if (mage) this.magesToCome--;
      }
    }
  }

  /** A round won: the breather before the next. */
  private toIntermission() {
    this.phase = "intermission";
    this.countdown = this.zombies ? ZOMBIES_INTERMISSION : INTERMISSION;
    if (this.zombies) this.earnedXp += ZOMBIES_XP_PER_ROUND;
  }

  /** A Zombies run's foes' level now (the round sets it — whoever's playing); undefined: his own level, as ever. */
  private foeLevel(above = 0): number | undefined {
    return this.zombies ? Math.min(100, zombiesFoeLevel(this.round) + above) : undefined;
  }

  /** Whether this round is a boss round: the run's last, or one of Endless's. */
  private bossRound(): boolean {
    if (this.option.bossRounds) return this.option.bossRounds.some((b) => b.round === this.round);
    return this.option.finalRound !== null ? this.round === this.option.finalRound : endlessBoss(this.round) !== null;
  }

  /** This round's bosses (a boss round's): the option's own along the way, its last round's, or Endless's. */
  private bossesOf(n: number): BossSpec[] {
    if (this.option.bossRounds) return [...(this.option.bossRounds.find((b) => b.round === n)?.bosses ?? [])];
    const endless = endlessBoss(n);
    return this.option.finalRound !== null ? [...this.option.bosses] : endless ? [endless] : [];
  }

  private beginRound(n: number) {
    this.round = n;
    this.phase = "wave";
    if (this.zombies) this.zombiesRun!.authority!.setRound(n);
    if (this.bossRound()) {
      // Its boss(es) — the first after a moment — and, round them, a smaller wave of the usual foes (no mutants but the boss).
      this.bossQueue = this.bossesOf(n);
      this.bossBreather = 1.5;
      // (A great boss fight — Aubrey, the King, and those to come — is him alone: no other foe comes that round.)
      const alone = this.bossQueue.some((b) => GREAT_BOSSES.includes(b.archetype));
      this.toSpawn = alone ? 0 : Math.round(survivalWaveSize(n) * BOSS_ROUND_CROWD);
      this.spawned = 0;
      this.spawnTimer = 0;
      this.mutantsToCome = 0;
      this.magesToCome = 0;
      this.emitStatus();
      return;
    }
    // Every fifth round, mutants among them — more of them the further it goes.
    this.mutantsToCome = n % MUTANT_EVERY === 0 ? 1 + Math.floor(n / 25) : 0;
    this.magesToCome = n >= MAGES_MORE_FROM ? 2 : n >= MAGES_FROM ? 1 : 0;
    this.toSpawn = survivalWaveSize(n) + this.mutantsToCome;
    this.spawned = 0;
    this.spawnTimer = 0;
    this.emitStatus();
  }

  /** Between rounds (nothing's left to fight: no boss bar, say). */
  betweenRounds(): boolean {
    return this.active && this.phase === "intermission";
  }

  private emitStatus() {
    if (!this.active) return;
    const b = this.bossOnField;
    const status = {
      round: this.phase === "intermission" ? this.round + 1 : this.round,
      phase: this.phase,
      countdown: Math.max(0, Math.ceil(this.countdown)),
      enemiesLeft: this.phase === "wave" ? this.toSpawn - this.spawned + this.enemies.survivorsAlive() + this.bossQueue.length : 0,
      option: this.option.name,
      finalRound: this.option.finalRound,
      boss: b && !b.isDead() && this.phase === "wave" ? { name: b.bossName ?? "Boss", health: Math.max(0, b.getCurrentHealth()), maxHealth: b.getMaxHealth() } : null,
    };
    this.bridge.emit("survivalState", status);
    this.onStatus?.(status);
  }

  /** A boss comes in: at the arena's far side from him, grown to its height and strengthened, its name shown. */
  private spawnBoss(spec: BossSpec, playerPos: Vector3) {
    const { center, wallRadius } = this.arena;
    let at: { x: number; z: number } | null = null;
    for (let k = 0; k < 12 && !at; k++) {
      const away = Math.atan2(center.x - playerPos.x, center.z - playerPos.z) + (Math.random() - 0.5) * 1.2;
      const x = center.x + Math.sin(away) * wallRadius * 0.55;
      const z = center.z + Math.cos(away) * wallRadius * 0.55;
      if (!footBlocked(x, z, 2)) at = { x, z };
    }
    const boss = this.enemies.spawnSurvivor(at ?? { x: center.x, z: center.z }, spec.archetype, spec.levelAbove, this.foeLevel(spec.levelAbove));
    if (!boss) {
      this.bossQueue.unshift(spec); // (tried again next frame)
      return;
    }
    // A mutant grown to its height; a sorcerer (King Doobie, Aubrey Gramm) at his own size, his spells kept inside the wall.
    if (boss.sorcery) boss.sorcery.arena = { x: center.x, z: center.z, radius: wallRadius - 6 };
    else boss.setGrowth(spec.height / MUTANT_HEIGHT);
    boss.makeBoss(spec);
    this.bossOnField = boss;
    this.bridge.emit("survivalBoss", { name: spec.name, height: spec.height, phase: "intro" });
    this.emitStatus();
  }

  /** The boss is down: on to the next (after a breather), or the round's won. */
  private bossDown(boss: Enemy) {
    this.bossOnField = null;
    this.bossesDefeated++;
    const at = boss.getPosition();
    if (this.zombies) {
      // (No chests in a Zombies run: what's won there stays there — the Box and the Workbench are its arms.)
      if (this.option.finalRound === null) this.earnedXp += ENDLESS_BOSS_XP;
    } else if (this.option.finalRound === null) {
      this.earnedXp += ENDLESS_BOSS_XP;
      // Endless: it drops a chest where it fell (see options' endlessPrize), better each boss.
      this.bridge.emit("survivalBossChest", { x: at.x, z: at.z, bossNumber: this.bossesDefeated - 1 });
    } else {
      // Every other run's boss drops one too — better the harder the run — but for the very last of the hardest run's.
      const finite = SURVIVAL_OPTIONS.filter((o) => o.finalRound !== null);
      const rank = finite.indexOf(this.option);
      const lastOfAll = rank === finite.length - 1 && this.bossQueue.length === 0;
      if (!lastOfAll) this.bridge.emit("survivalBossChest", { x: at.x, z: at.z, bossNumber: Math.max(0, Math.floor(rank / 2)) });
    }
    this.bossBreather = BOSS_RECOVERY_SECONDS;
    this.bridge.emit("survivalBoss", { name: boss.bossName ?? "Boss", height: 0, phase: "defeated" });
    this.emitStatus();
  }

  /** Somewhere inside the wall for one to come in: on open ground, well away from him. */
  private spawnSpot(playerPos: Vector3): { x: number; z: number } | null {
    const { center, wallRadius } = this.arena;
    for (let attempt = 0; attempt < 10; attempt++) {
      const a = Math.random() * Math.PI * 2;
      const d = 14 + Math.sqrt(Math.random()) * (wallRadius - 28);
      const x = center.x + Math.sin(a) * d;
      const z = center.z + Math.cos(a) * d;
      if (Math.hypot(x - playerPos.x, z - playerPos.z) < SPAWN_CLEAR) continue;
      if (Math.hypot(x - this.arena.gate.hut.x, z - this.arena.gate.hut.z) < 8) continue;
      if (footBlocked(x, z, 1)) continue;
      return { x, z };
    }
    return null;
  }

  // ---------- The drops ----------

  /** A strain left where a foe fell: floating a little over the ground, bobbing and hopping, till it's picked up (or after a while). */
  private drop(at: Vector3) {
    let roll = Math.random() * DROPS.reduce((s, [, w]) => s + w, 0);
    let strainId = DROPS[0][0];
    for (const [id, w] of DROPS) {
      roll -= w;
      if (roll <= 0) {
        strainId = id;
        break;
      }
    }
    const id = `d${++this.dropCount}`;
    this.placeDrop(id, strainId, at.x, at.z);
    this.onDropMade?.(id, strainId, at.x, at.z);
  }

  /** A drop shown (made here, or — in a match — the host's game's). */
  placeDrop(id: string, strainId: string, x: number, z: number) {
    if (this.drops.length >= MAX_DROPS) this.drops.shift()?.mesh.dispose();
    const mesh = MeshBuilder.CreatePlane(`survival-drop-${strainId}`, { size: 1.35 }, this.scene);
    mesh.billboardMode = Mesh.BILLBOARDMODE_Y;
    mesh.isPickable = false;
    mesh.material = this.dropMaterial(strainId);
    const base = new Vector3(x, sampleGroundHeight(x, z) + 1.3, z);
    mesh.position.copyFrom(base);
    this.drops.push({ id, mesh, strainId, base, age: 0, phase: Math.random() * 6 });
  }

  /** A drop gone (in a match: someone picked it up — the server says who). */
  removeDrop(id: string) {
    const i = this.drops.findIndex((d) => d.id === id);
    if (i < 0) return;
    this.drops[i].mesh.dispose();
    this.drops.splice(i, 1);
  }

  private updateDrops(dt: number, playerPos: Vector3) {
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.age += dt;
      d.phase += dt;
      // A slow bob, and every so often a little hop.
      const hop = Math.max(0, Math.sin(d.phase * 2.2)) ** 6 * 0.28;
      d.mesh.position.y = d.base.y + Math.sin(d.phase * 2.6) * 0.1 + hop;
      // (In a Zombies run, five of a strain at most: one more is simply walked through, left for someone else.)
      const full = ((!!this.option.zombies && this.active) || !!this.netPickup) && this.carrying(d.strainId) >= STRAIN_CARRY_MAX;
      const near = !full && Math.hypot(playerPos.x - d.base.x, playerPos.z - d.base.z) < DROP_PICKUP && Math.abs(playerPos.y - d.base.y) < 2.5;
      // (In a match: asked for, once — it goes when the server says whose it is.)
      if (near && this.netPickup) {
        if (!d.asked) {
          d.asked = true;
          this.netPickup(d.id);
        }
        continue;
      }
      if (near || d.age > DROP_LIFE) {
        if (near) this.bridge.emit("itemFound", { strainId: d.strainId });
        d.mesh.dispose();
        this.drops.splice(i, 1);
      }
    }
  }

  /** A strain's floating picture: its leaf on a soft glow of its colour, lit so it reads at night too. */
  private dropMaterial(strainId: string): StandardMaterial {
    let m = this.dropMaterials.get(strainId);
    if (m) return m;
    const colour = DROP_COLOURS[strainId] ?? "#22c55e";
    const size = 128;
    const tex = new DynamicTexture(`survival-drop-tex-${strainId}`, size, this.scene, true);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, size, size);
    const glow = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    glow.addColorStop(0, `${colour}aa`);
    glow.addColorStop(0.55, `${colour}33`);
    glow.addColorStop(1, `${colour}00`);
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, size);
    // The leaf: seven leaflets fanning out from the stem.
    ctx.fillStyle = colour;
    ctx.strokeStyle = "rgba(0,0,0,0.55)";
    ctx.lineWidth = 2;
    for (let k = 0; k < 7; k++) {
      const t = k / 6 - 0.5;
      const angle = (t * 150 * Math.PI) / 180;
      const length = 44 * (1 - Math.abs(t) * 0.95);
      ctx.save();
      ctx.translate(64, 88);
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(length * 0.3, -length * 0.5, 0, -length);
      ctx.quadraticCurveTo(-length * 0.3, -length * 0.5, 0, 0);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    ctx.fillRect(62, 86, 4, 22);
    tex.update();
    tex.hasAlpha = true;
    m = new StandardMaterial(`survival-drop-mat-${strainId}`, this.scene);
    m.diffuseTexture = tex;
    m.emissiveTexture = tex;
    m.emissiveColor = new Color3(0.9, 0.9, 0.9);
    m.useAlphaFromDiffuseTexture = true;
    m.disableLighting = true;
    m.backFaceCulling = false;
    this.dropMaterials.set(strainId, m);
    return m;
  }

  dispose() {
    for (const d of this.drops) d.mesh.dispose();
    for (const m of this.dropMaterials.values()) m.dispose(true, true);
  }
}

/** Each strain's colour on the ground (as its icon's — components/shared/ItemIcon). */
const DROP_COLOURS: Record<string, string> = Object.fromEntries(
  Object.keys(STRAINS).map((id) => [
    id,
    (
      {
        ogKush: "#22c55e",
        weddingCake: "#ec4899",
        gorillaGlue: "#84cc16",
        whiteWidow: "#e2e8f0",
        durbanPoison: "#facc15",
        ironHaze: "#7dd3fc",
        sourDiesel: "#fbbf24",
        granddaddyPurple: "#c084fc",
      } as Record<string, string>
    )[id] ?? "#22c55e",
  ]),
);

/** A Zombies run's After Action Report, from its last state. */
export function zombiesReport(st: ZombiesState, localId: string): NonNullable<SurvivalSummary["zombies"]> {
  const players = st.players.map((p) => {
    let bestWeapon: string | null = null;
    let bestKills = 0;
    for (const [k, v] of Object.entries(p.stats.killsBy)) {
      if ((v ?? 0) > bestKills) {
        bestKills = v ?? 0;
        bestWeapon = k;
      }
    }
    return {
      id: p.id,
      name: p.name,
      level: p.level,
      local: p.id === localId,
      kills: p.stats.kills,
      hits: p.stats.hits,
      damage: Math.round(p.stats.damage),
      bossDamage: Math.round(p.stats.bossDamage),
      goldEarned: p.stats.goldEarned,
      goldSpent: p.stats.goldSpent,
      boxSpins: p.stats.boxSpins,
      upgrades: p.stats.upgrades,
      downs: p.stats.downs,
      magic: p.magic,
      magicLevel: p.magicLevel,
      arsenal: p.arsenal.map((w) => ({ kind: w.kind as WeaponKind, tier: w.tier })),
      bestWeapon,
      bestKills,
    };
  });
  return {
    players,
    teamKills: players.reduce((s, p) => s + p.kills, 0),
    boxSpins: players.reduce((s, p) => s + p.boxSpins, 0),
    upgrades: players.reduce((s, p) => s + p.upgrades, 0),
    cauldron: st.cauldron.phase,
  };
}
