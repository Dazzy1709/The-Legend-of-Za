// src/content/survival/options.ts
// The Survival Challenge's seven ways to take it on — every number that balances them is here, in one place: who may start each
// (the player's level), how many rounds it runs, the boss (or bosses) waiting at its last round — which mutant, how tall, how tough,
// what it does — and what finishing it pays. SurvivalMode plays them; the Battle Area's gate shows them (components/overlays/Survival).
//
// The bosses are the three mutants (combat/CombatConfig's mutant1–3), grown and strengthened per option:
//  - mutant1, the Broccoli Mutant (the one with the blue hands);
//  - mutant2, the Ripped-Skin Mutant;
//  - mutant3, the strongest of them, for the Expert run.
// Their moves (see combat/Enemy's boss moves) — each with a clear warning on the ground before it lands, and a moment to recover after:
//  - "leap": up and over at him from afar, a ring of shock where it lands (its landing circle shown while it's in the air);
//  - "slam": both fists into the ground in front of it, after a wind-up — the circle it'll hit shown through the wind-up;
//  - "charge": it rears up, a lane to him marked on the ground, then thunders down it — side-step out of the lane.

import type { EnemyArchetypeId } from "../../babylon/combat/CombatConfig";
import type { WeaponKind } from "../../types";
import { WEAPON_STORE } from "../items/weapons";
import { weaponLevelCap } from "../items/weaponCatalog";
import { MODE_INFO } from "../../../shared/net";

export type SurvivalOptionId = "beginner" | "short" | "intermediate" | "extended" | "advanced" | "expert" | "endless" | "aubreyStorm" | "doobieStand" | "legends";
export type BossMove = "leap" | "slam" | "charge";

export interface BossSpec {
  /** A mutant (grown to `height`), or a sorcerer — King Doobie, Aubrey Gramm — at his own size. */
  archetype: Extract<EnemyArchetypeId, "mutant1" | "mutant2" | "mutant3" | "doobie" | "aubrey" | "aubreyAllOut" | "jurgen" | "kingZaza">;
  /** Shown as it comes in (and over its health bar). */
  name: string;
  /** How tall it stands (m). */
  height: number;
  /** × its kind's own health and damage (the mutants are already very strong), and its moves' pace (×: lower is quicker between them). */
  health: number;
  damage: number;
  /** Its moves besides its swipes and punches. */
  moves: BossMove[];
  /** × the pause between its moves (1 = the usual; under 1, more aggressive). */
  moveGap: number;
  /** Levels above the player. */
  levelAbove: number;
}

export interface SurvivalOption {
  id: SurvivalOptionId;
  name: string;
  /** The player's level it opens at. */
  requiredLevel: number;
  /** Its last round — the boss round. null: Endless (it ends when he falls). */
  finalRound: number | null;
  /** The boss(es) of the last round, fought one after another (never together). */
  bosses: BossSpec[];
  /** Boss rounds along the way instead (each round's own, its last among them): the Legends' Gauntlet's, every fifth. */
  bossRounds?: { round: number; bosses: BossSpec[] }[];
  /** How hard it is, for the menu (1–6). */
  difficulty: number;
  difficultyLabel: string;
  /** What finishing it pays (on top of what its kills earned), and the first time only, this much more. */
  reward: { xp: number; gold: number };
  firstClearBonus: { xp: number; gold: number };
  blurb: string;
  /**
   * Played by the Zombies rules (content/survival/zombies): from 0 gold and a low-tier sword, the Workbench, the Mystery Box, the
   * Cauldron — the three runs Multiplayer has too, played here alone.
   */
  zombies?: boolean;
}

const broccoli = (name: string, height: number, health: number, damage: number, moves: BossMove[], moveGap = 1, levelAbove = 1): BossSpec => ({
  archetype: "mutant1",
  name,
  height,
  health,
  damage,
  moves,
  moveGap,
  levelAbove,
});
const rippedSkin = (name: string, height: number, health: number, damage: number, moves: BossMove[], moveGap = 1, levelAbove = 1): BossSpec => ({
  archetype: "mutant2",
  name,
  height,
  health,
  damage,
  moves,
  moveGap,
  levelAbove,
});

export const SURVIVAL_OPTIONS: SurvivalOption[] = [
  {
    id: "beginner",
    name: "Beginner Survival",
    requiredLevel: 3,
    finalRound: 5,
    bosses: [broccoli("Broccoli Mutant", 8, 0.35, 0.45, ["leap"], 1.2, 0)],
    difficulty: 1,
    difficultyLabel: "Easy",
    reward: { xp: 600, gold: 110 },
    firstClearBonus: { xp: 600, gold: 100 },
    blurb: "Five rounds and a first mutant. Learn the rounds — and how a boss fights.",
  },
  {
    id: "short",
    name: "Short Survival",
    requiredLevel: 8,
    finalRound: 15,
    bosses: [rippedSkin("Ripped-Skin Mutant", 10, 0.5, 0.6, ["leap"], 1.1, 1)],
    difficulty: 2,
    difficultyLabel: "Easy–Medium",
    reward: { xp: 1600, gold: 260 },
    firstClearBonus: { xp: 900, gold: 150 },
    blurb: "A longer run, a tougher brute at the end of it.",
  },
  {
    id: "intermediate",
    name: "Intermediate Survival",
    requiredLevel: 14,
    finalRound: 20,
    bosses: [broccoli("Enhanced Broccoli Mutant", 12, 0.7, 0.75, ["slam", "leap"], 1, 1)],
    difficulty: 3,
    difficultyLabel: "Medium",
    reward: { xp: 2800, gold: 450 },
    firstClearBonus: { xp: 1400, gold: 250 },
    blurb: "It slams the ground — watch the circle, and get out of it.",
  },
  {
    id: "extended",
    name: "Extended Survival",
    requiredLevel: 20,
    finalRound: 25,
    bosses: [rippedSkin("Enhanced Ripped-Skin Mutant", 14, 0.85, 0.85, ["charge", "leap"], 0.95, 2)],
    difficulty: 4,
    difficultyLabel: "Medium–Hard",
    reward: { xp: 4300, gold: 700 },
    firstClearBonus: { xp: 2000, gold: 350 },
    blurb: "It charges down a marked lane. Step out of it — in time.",
  },
  {
    id: "advanced",
    name: "Advanced Survival",
    requiredLevel: 28,
    finalRound: 30,
    bosses: [broccoli("Broccoli Mutant", 15, 0.9, 0.9, ["slam", "leap"], 0.95, 2), rippedSkin("Ripped-Skin Mutant", 12, 0.8, 0.95, ["charge", "slam", "leap"], 0.7, 3)],
    difficulty: 5,
    difficultyLabel: "Hard",
    reward: { xp: 6500, gold: 1100 },
    firstClearBonus: { xp: 3000, gold: 500 },
    blurb: "Two bosses, one after the other — the second faster and angrier.",
  },
  {
    id: "expert",
    name: "Expert Survival",
    requiredLevel: 36,
    finalRound: 35,
    bosses: [{ archetype: "mutant3", name: "The Bog Mutant", height: 16, health: 1.1, damage: 1.05, moves: ["slam", "charge", "leap"], moveGap: 0.8, levelAbove: 3 }],
    difficulty: 6,
    difficultyLabel: "Very hard",
    reward: { xp: 9500, gold: 1700 },
    firstClearBonus: { xp: 4500, gold: 800 },
    blurb: "The strongest of them, mixing slams, charges and leaps. Read it, or fall.",
  },
  // ---------- The Zombies runs (Multiplayer's three, here alone) ----------
  {
    id: "aubreyStorm",
    name: MODE_INFO.aubreyStorm.name,
    requiredLevel: 10,
    finalRound: MODE_INFO.aubreyStorm.finalRound,
    // (Very strong, with a great deal of health: a run's whole arsenal and magic go into him.)
    bosses: [{ archetype: "aubrey", name: "Aubrey Gramm", height: 0, health: 5, damage: 1.25, moves: [], moveGap: 1, levelAbove: 0 }],
    difficulty: 4,
    difficultyLabel: "Zombies — Hard",
    reward: MODE_INFO.aubreyStorm.reward,
    firstClearBonus: { xp: 2500, gold: 400 },
    blurb: "Zombies rules: start with nothing. Twenty rounds, then Aubrey Gramm — all out, and harder than ever.",
    zombies: true,
  },
  {
    id: "doobieStand",
    name: MODE_INFO.doobieStand.name,
    requiredLevel: 20,
    finalRound: MODE_INFO.doobieStand.finalRound,
    bosses: [{ archetype: "doobie", name: "King Doobie El Hashish", height: 0, health: 1.6, damage: 1.2, moves: [], moveGap: 1, levelAbove: 0 }],
    difficulty: 6,
    difficultyLabel: "Zombies — Very hard",
    reward: MODE_INFO.doobieStand.reward,
    firstClearBonus: { xp: 4500, gold: 800 },
    blurb: "Zombies rules: start with nothing. Twenty rounds, then the King himself — his green Kush, and almost no end to him.",
    zombies: true,
  },
  {
    id: "legends",
    name: MODE_INFO.legends.name,
    requiredLevel: 25,
    finalRound: MODE_INFO.legends.finalRound,
    bosses: [],
    // (Each alone in his round — a great fight. They come stronger as the run goes, the King strongest of all.)
    bossRounds: [
      { round: 5, bosses: [{ archetype: "jurgen", name: "Jürgen Skunk", height: 0, health: 1.6, damage: 0.9, moves: [], moveGap: 1, levelAbove: 0 }] },
      { round: 10, bosses: [{ archetype: "aubreyAllOut", name: "Aubrey Gramm", height: 0, health: 3.5, damage: 1.1, moves: [], moveGap: 1, levelAbove: 0 }] },
      { round: 15, bosses: [{ archetype: "doobie", name: "King Doobie El Hashish", height: 0, health: 0.8, damage: 1.1, moves: [], moveGap: 1, levelAbove: 0 }] },
      { round: 20, bosses: [{ archetype: "kingZaza", name: "King J.R. Zaza", height: 0, health: 1.4, damage: 1.2, moves: [], moveGap: 1, levelAbove: 0 }] },
    ],
    difficulty: 6,
    difficultyLabel: "Zombies — Legendary",
    reward: MODE_INFO.legends.reward,
    firstClearBonus: { xp: 6000, gold: 1000 },
    blurb: "Zombies rules: start with nothing. A legend every fifth round — Jürgen Skunk, Aubrey Gramm, King Doobie — and at the twentieth, King J.R. Zaza himself, with Kush.",
    zombies: true,
  },
  {
    id: "endless",
    name: "Endless Survival",
    requiredLevel: 12,
    finalRound: null,
    bosses: [],
    difficulty: 0,
    difficultyLabel: "Zombies — Rises with you",
    reward: { xp: 0, gold: 0 },
    firstClearBonus: { xp: 0, gold: 0 },
    blurb: "Zombies rules, no last round. A boss every ten rounds from round 20 — each drops a chest with one of the finest weapons you lack. How far can you get?",
    zombies: true,
  },
];

/** The runs played by the Zombies rules (Multiplayer's modes). */
export const ZOMBIES_OPTIONS: SurvivalOptionId[] = SURVIVAL_OPTIONS.filter((o) => o.zombies).map((o) => o.id);

export function survivalOption(id: SurvivalOptionId): SurvivalOption {
  return SURVIVAL_OPTIONS.find((o) => o.id === id) ?? SURVIVAL_OPTIONS[0];
}

/** Endless: a boss every ENDLESS_BOSS_EVERY rounds from ENDLESS_FIRST_BOSS on — the mutants in turn, stronger each time but not without end. */
export const ENDLESS_FIRST_BOSS = 20;
export const ENDLESS_BOSS_EVERY = 10;
/** XP a boss beaten in Endless adds to the run's tally (it's paid at half, as all of an Endless run's XP, when he falls). */
export const ENDLESS_BOSS_XP = 1200;

/** Endless's boss at `round` (a boss round), or null. */
export function endlessBoss(round: number): BossSpec | null {
  if (round < ENDLESS_FIRST_BOSS || (round - ENDLESS_FIRST_BOSS) % ENDLESS_BOSS_EVERY !== 0) return null;
  const n = (round - ENDLESS_FIRST_BOSS) / ENDLESS_BOSS_EVERY; // 0, 1, 2…
  // Growing, but leveling off (no run gets impossible): +6% health and damage a boss, to at most 1.6×.
  const k = Math.min(1.6, 1 + n * 0.06);
  const moves: BossMove[] = n === 0 ? ["leap"] : n === 1 ? ["slam", "leap"] : n === 2 ? ["charge", "leap"] : ["slam", "charge", "leap"];
  const kinds = ["mutant1", "mutant2", "mutant3"] as const;
  const names = ["Broccoli Mutant", "Ripped-Skin Mutant", "The Bog Mutant"];
  const i = n % 3;
  return {
    archetype: kinds[i],
    name: names[i],
    height: Math.min(16, 9 + n),
    health: 0.6 * k,
    damage: 0.7 * k,
    moves,
    moveGap: Math.max(0.75, 1 - n * 0.03),
    levelAbove: Math.min(4, 1 + Math.floor(n / 2)),
  };
}

/**
 * Endless: each boss beaten drops a chest with a weapon (or staff) the player hasn't got — one of the three the Headshop sells last
 * (ENDLESS_PRIZES, from the least to the best), the better the further the run's got: the first boss's the third best, the
 * second's the second best, from the third on the best. Already got that one: the best of the three he hasn't (a better one if
 * there is). Got all three: the best weapon he still hasn't. Got every weapon: nothing (the chest pays gold instead — see GameEngine).
 */
export const ENDLESS_PRIZES: WeaponKind[] = [...WEAPON_STORE]
  .sort((a, b) => (a.requiresLevel ?? 1) - (b.requiresLevel ?? 1))
  .slice(-3)
  .map((w) => w.kind);

/** The `bossNumber`th (0: the first) Endless boss's prize for a player who owns `owned`, or null. */
export function endlessPrize(bossNumber: number, owned: readonly WeaponKind[]): WeaponKind | null {
  const missing = ENDLESS_PRIZES.map((kind, i) => ({ kind, i })).filter((p) => !owned.includes(p.kind));
  const aim = Math.min(ENDLESS_PRIZES.length - 1, bossNumber);
  const atOrBelow = missing.filter((p) => p.i <= aim);
  if (atOrBelow.length) return atOrBelow[atOrBelow.length - 1].kind;
  if (missing.length) return missing[0].kind;
  const rest = [...WEAPON_STORE].sort((a, b) => (b.requiresLevel ?? 1) - (a.requiresLevel ?? 1)).find((w) => !owned.includes(w.kind));
  return rest?.kind ?? null;
}

/** The level an Endless prize comes at: higher each boss (ENDLESS_PRIZE_LEVEL_STEP), never past what his own level allows a weapon. */
export const ENDLESS_PRIZE_LEVEL_STEP = 8;
export function endlessPrizeLevel(bossNumber: number, playerLevel: number): number {
  return Math.max(1, Math.min(weaponLevelCap(playerLevel), 1 + ENDLESS_PRIZE_LEVEL_STEP * (bossNumber + 1)));
}

/** What dying in a run pays: this share of the XP earned in it (all of it), and this share of its gold. */
export const DEATH_XP_SHARE = 1;
export const DEATH_GOLD_SHARE = 0.25;
/** Finishing a run: its XP and gold (all of it — what was earned, its reward, a first clear's bonus) this much more. */
export const COMPLETION_BONUS = 1.25;
/** Seconds between the Advanced run's two bosses (a breather). */
export const BOSS_RECOVERY_SECONDS = 8;
