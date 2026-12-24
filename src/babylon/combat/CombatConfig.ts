// src/babylon/combat/CombatConfig.ts
import type { SorceryKit } from "./Sorcery";
import type { VoiceId } from "../../content/dialogue/barks";
import type { CharacterSkinId } from "../characters/SkeletalCharacter";
import type { WeaponKind } from "../../types";
// Every combat balance value lives here, nowhere else — section 41/36 of
// the spec requires this explicitly ("do not scatter values throughout
// the code", "these values should be easy to modify later").

/** The five kinds out in the wilds, and the three plugs who hang around the cities. */
export type EnemyArchetypeId =
  | "kushers"
  | "hazers"
  | "moggers"
  | "couchers"
  | "stoners"
  | "archer"
  | "leonard"
  | "james"
  | "adam"
  | "mutant1"
  | "mutant2"
  | "mutant3"
  | "knight"
  | "doobie"
  | "youngDoobie"
  | "jurgen"
  | "kingZaza"
  | "aubrey"
  | "aubreyAllOut";

/**
 * How tall a mutant's kind is made (m). Each one met is grown or shrunk from it (Enemy.setGrowth): out in the wilds and up the
 * Sleeping Giant they're smaller, the Gatekeeper and the Survival Challenge's bosses this or bigger.
 */
export const MUTANT_HEIGHT = 10;

/** The cities a plug works round (each plug its own patch). */
export type PlugTurf = "kushtar" | "blazington" | "blazeberg" | "ganjagrad" | "dankonia";

export interface EnemyArchetypeConfig {
  id: EnemyArchetypeId;
  /** The name over its health bar. */
  displayName: string;
  /** Which CharacterSkinId this archetype's model uses. (Each archetype has its own: skins share their materials between instances, see SkeletalCharacter.) */
  skin: CharacterSkinId;
  /** Which set of speech-bubble lines it shouts (content/dialogue/barks.ts); null: says nothing. */
  voice: VoiceId | null;
  /** Spotting the player, it stops for the wrist-tapping taunt ("time's up") before running at them; without, it turns and comes straight on. */
  spotTaunt: boolean;
  /** Where it's met: out in the `wild`, or round the cities on its `turf` (a plug). */
  region: "wild" | "city";
  turf?: PlugTurf[];
  /** How often it turns up, against the others of its region (a weight, not a share). */
  spawnWeight: number;
  /**
   * Its own part of the wilds (the wild kinds): the bearings from the
   * capital (degrees clockwise from north) between which it's met — each
   * kind keeps to its territory, and every bearing belongs to one kind.
   */
  territory?: { from: number; to: number; name: string };
  /** How many of its own kind go about together, at fewest and most (1: alone). */
  packSize: [number, number];
  /** Comes with a few of another kind (a mogger with his hazers). */
  escort?: { archetype: EnemyArchetypeId; min: number; max: number };
  /** Scales the level-based max health (endurance x 8) — this archetype's own toughness. */
  healthMultiplier: number;
  /** Scales the level-based raw damage (strength) — how hard this archetype hits. */
  damageMultiplier: number;
  /** Scales the kill XP for its level. */
  xpMultiplier: number;
  /** Gold it drops. */
  gold: number;
  meleeRadius: number;
  /** How fast its attack clip is played (1 = as recorded). The swing lasts the clip's length over this. */
  attackRate: number;
  /** Seconds the whole swing takes (wind-up, the hit, recovery) — worked out from the clip and attackRate. */
  attackSpeed: number;
  /** Seconds after a swing before the next can begin. attackSpeed + this is how often it throws one. */
  attackCooldown: number;
  walkSpeed: number;
  runSpeed: number;
  detectionRadius: number;
  chaseRadius: number;
  /** Beyond this distance from where the chase started, give up and return/wander instead. */
  returnRadius: number;
  deathDespawnDelay: number;
  canEnterCityAtNight: boolean;
  spawnMinDistanceFromPlayer: number;
  spawnMaxDistanceFromPlayer: number;
  maxPopulation: number;
  /**
   * A mutant — a boss of the wilds: huge, slow to walk and terribly strong. Spotting the player it roars first, then runs at him;
   * hurt, it slows to a walk till it's been let be (or not landed a blow) a while, then runs again. Never flinches. Rare out in the
   * wilds; one every fifth round of the Survival Challenge.
   */
  mutant?: boolean;
  /**
   * A mage (the hazers and moggers): fights from range — keeps a few strides off, strafing side to side, and stands still to throw
   * a blue fire orb from the magic in its right hand (its attack: its damage is the orb's). It can raise a shield that catches every
   * shot (a staff's, the pistol's — not a blow); the shield has its own bar under the health bar, wears down with what it catches and
   * breaks, refills slowly — quickly once broken. One thing at a time: never shielding and casting at once.
   */
  mage?: boolean;
  /** A mogger: its bolts when he comes near, its warp and its hover, on top of a mage's fight (see Enemy). */
  archmage?: boolean;
  /** A jump at him when he's well off, the mutants' own: from `nearest` to `furthest` m, carrying `reach` m and `arc` m high, a shock `blast` m round where it lands; between them `gap` s. */
  hop?: { nearest: number; furthest: number; reach: number; arc: number; blast: number; gap: [number, number]; pace: number; recover: number };
  /** Fights its own way, three moves of its own (see EnemyKits): a Stoner's, or one of the King's archers'. */
  kit?: "stoner" | "archer";
  /** Turns up anywhere out in the wilds (not in a territory of its own). */
  everywhere?: boolean;
  /** A sorcerer (King Doobie; Aubrey Gramm, "aubrey": lightning only): fights by his spells, not its swings — see Sorcery. A mage's look and steps, a boss's bar. */
  sorcerer?: boolean | Exclude<SorceryKit, "doobie">;
  /** A weapon it holds in its right fist (a Holy Royal Knight's Sativa Broadsword) — only the look; its blows are its attack's. */
  weapon?: WeaponKind;
  /** How big it stands against the usual (its health bar and words sit that much higher; its body is that much wider). */
  size?: number;
  /** Animation names from the shared clip library this archetype plays. Hit reaction always uses the shared "headHit" clip (see Enemy.setState). */
  animations: {
    /** Its spotting taunt (the shared "taunt" unless it has its own — a mutant's roar). */
    taunt?: string;
    /** Several attack clips, one picked at random each swing (a mutant's swipes and punches); `attack` otherwise. */
    attacks?: string[];
    /** Its own flinch (the shared "headHit" otherwise). */
    hit?: string;
    /** A mage's: strafing to either side, and raising and lowering its shield. */
    strafeLeft?: string;
    strafeRight?: string;
    shieldUp?: string;
    shieldDown?: string;
    /** A mutant's leap. */
    leap?: string;
    /** Its guard held up (looped) — the player's sword-and-shield block otherwise (see Enemy's guard). */
    block?: string;
    idle: string;
    walk: string;
    /** Chasing. */
    run: string;
    attack: string;
    /** Played once on spawn, before settling into idle. */
    spawn: string;
    /** Replaces the walk animation while chasing/fleeing once this enemy's own health drops under 50%. */
    injuredRun: string;
    /** Played once on death, before the body lingers and fades (see Enemy.updateDeath). */
    death: string;
  };
}

/** Each attack clip's length as recorded (seconds) — a swing lasts this over the archetype's attackRate. */
const ATTACK_CLIP_SECONDS: Record<string, number> = {
  hookPunch: 2.2,
  punching: 0.8,
  meleeAttack360: 2.43,
  meleeAttackDownward: 1.83,
  meleeAttackHorizontal: 1.43,
  mutantPunch: 1.1,
  mutantSwipe: 2.67,
  mageAttack: 2.3,
};
export function attackClipSeconds(clip: string): number {
  return ATTACK_CLIP_SECONDS[clip] ?? 1.5;
}
/** Where in its clip (a share of it) a swing actually lands — measured off the hand's fastest moment; or the cast lets go. */
const ATTACK_HIT_AT: Record<string, number> = {
  mutantSwipe: 0.49,
  mutantPunch: 0.27,
  mageAttack: 0.35,
  // (Where the blade lands in the player's own swings of these — see PlayerController.MELEE_CHAIN — so a knight's hurts as it lands.)
  meleeAttackDownward: 0.3,
  meleeAttackHorizontal: 0.3,
};
/** A swing's damage window, as shares of its length: round the moment it lands where that's known, else its middle stretch. */
export function attackWindow(clip: string): [number, number] {
  const at = ATTACK_HIT_AT[clip];
  // (A touch shorter since 2026-11-27 — the user: the time a foe's blow can catch you a tiny bit less. Was [0.35, 0.6] and [at − 0.05, at + 0.1].)
  return at === undefined ? [0.37, 0.56] : [at - 0.04, at + 0.07];
}

const ANIMATIONS = { idle: "idle", walk: "walkForward", run: "running", spawn: "kipUp", injuredRun: "injuredRun", death: "fallingBackDeath" };
/** The wild gangs walk and run their own way (the plugs, the dealers round the cities, as the player does). */
const WILD_GAIT = { walk: "enemyWalk", run: "enemyRun" };
/** The mutants' own: lumbering walk, charging run, the roar, swipes and punches, and their fall. */
const MUTANT_ANIMATIONS = {
  walk: "mutantWalk",
  run: "mutantRun",
  injuredRun: "mutantWalk",
  taunt: "mutantRoar",
  attacks: ["mutantSwipe", "mutantPunch"],
  death: "mutantDying",
  spawn: "idle",
  leap: "mutantJump",
};
/** The mages': their own stance, gait, flinch, strafes and shield. */
const MAGE_ANIMATIONS = {
  idle: "mageIdle",
  walk: "mageWalk",
  run: "mageRun",
  injuredRun: "mageRun",
  hit: "mageFlinch",
  strafeLeft: "mageStrafeLeft",
  strafeRight: "mageStrafeRight",
  shieldUp: "mageShieldStart",
  shieldDown: "mageShieldEnd",
};

/** King Doobie's: a mage's, and his five spells and his reeling (loaded with him — without them, every spell went off in his idle). */
const SORCERER_ANIMATIONS = { ...MAGE_ANIMATIONS, attacks: ["doobieFreeze", "doobieWind", "doobieFire", "doobieGrass", "doobieLightning", "doobieFlinch"] };

/** Jürgen Skunk's: a player's — his run, his roll and jump, his sword's chain, a cast over the top (see WindDuelist). */
const DUELIST_ANIMATIONS = {
  ...MAGE_ANIMATIONS,
  attacks: ["running", "walkForward", "idle", "moveRollStanding", "jumping", "meleeAttackDownward", "meleeAttackHorizontal", "meleeAttack360", "mageCast"],
};

/** What every archetype has in common unless it says otherwise. */
const BASE = {
  deathDespawnDelay: 5, // 3 s lying there, then a 2 s fade
  spawnMinDistanceFromPlayer: 20,
  spawnMaxDistanceFromPlayer: 55,
  canEnterCityAtNight: false,
};

type ArchetypeDraft = Omit<EnemyArchetypeConfig, "attackSpeed" | keyof typeof BASE | "animations"> & Partial<typeof BASE> & { attack: string };

function archetype(d: ArchetypeDraft): EnemyArchetypeConfig {
  const { attack, ...rest } = d;
  const gait = d.mutant ? MUTANT_ANIMATIONS : d.sorcerer === "jurgen" ? DUELIST_ANIMATIONS : d.sorcerer ? SORCERER_ANIMATIONS : d.mage ? MAGE_ANIMATIONS : d.region === "wild" ? WILD_GAIT : {};
  return { ...BASE, ...rest, attackSpeed: ATTACK_CLIP_SECONDS[attack] / d.attackRate, animations: { ...ANIMATIONS, ...gait, attack } };
}

/**
 * Out in the wilds, five kinds (a swing's rate = attackSpeed + cooldown):
 *  - Kushers: slow on their feet and slow to swing, but each blow lands
 *    heavy, and they take a lot of beating. Common, in small gangs.
 *  - Hazers: quick on their feet and quick with their fists, but each hit
 *    is light and they go down fairly easily. They go about alone.
 *  - Couchers: the commonest, in bigger gangs — they swing even faster than
 *    hazers and run faster too, but one or two hits put them down, and they
 *    carry little.
 *  - Moggers: rare, quick and strong, tough, and they talk big; a mogger
 *    brings two or three hazers along. Worth a lot of gold and XP.
 * Each wild kind has its own territory (see `territory`): couchers round
 * Splifford where the journey starts,
 * kushers in the northern forests, hazers on the eastern plains, moggers
 * in the south-east.
 * Round the cities, the three plugs — who want their money — each on his own turf.
 */
const ENEMY_ARCHETYPES: EnemyArchetypeConfig[] = [
  {
    ...archetype({
      id: "kushers",
      displayName: "Kusher",
      skin: "kushers",
      voice: null,
      spotTaunt: false,
      region: "wild",
      territory: { from: 345, to: 60, name: "the northern forests round Blazington" },
      packSize: [1, 2],
      spawnWeight: 3,
      healthMultiplier: 2.4,
      damageMultiplier: 1.82, // (was 2.0, then 1.65)
      xpMultiplier: 1.1,
      gold: 21,
      meleeRadius: 1.64, // (a fifth shorter than it was: 2.05)
      attack: "meleeAttackDownward",
      attackRate: 0.75, // a slow, heavy overhead blow you can see coming (was 1.1)…
      attackCooldown: 1.2, // …about one every 3.6 s
      walkSpeed: 1.1,
      runSpeed: 3.2,
      detectionRadius: 23,
      chaseRadius: 35,
      returnRadius: 42,
      maxPopulation: 46,
    }),
    // (The mutants' jump, from further off, coming down with a shock round it.)
    hop: { nearest: 9, furthest: 30, reach: 24, arc: 4.6, blast: 4.2, gap: [6.5, 11], pace: 1.05, recover: 0.75 },
    animations: { ...ANIMATIONS, ...WILD_GAIT, attack: "meleeAttackDownward", leap: "mutantJump" },
  },
  archetype({
    id: "hazers",
    displayName: "Hazer",
    skin: "hazers",
    voice: null,
    spotTaunt: false,
    region: "wild",
    territory: { from: 60, to: 125, name: "the eastern plains, toward Ganjagrad" },
    packSize: [1, 1],
    spawnWeight: 4, // alone, so more often
    mage: true,
    healthMultiplier: 0.65,
    damageMultiplier: 0.85, // (an orb, slow and shown before it lands — was 1.15)
    xpMultiplier: 1.15,
    gold: 20,
    meleeRadius: 1.29, // (a fifth shorter than it was: 1.61)
    attack: "mageAttack",
    attackRate: 1.1, // a slow cast of ~2 s…
    attackCooldown: 1.7, // …and a good while strafing between (see Enemy's mage)
    walkSpeed: 2.2,
    runSpeed: 6.2,
    detectionRadius: 30,
    chaseRadius: 49,
    returnRadius: 54,
    maxPopulation: 34,
  }),
  archetype({
    id: "couchers",
    displayName: "Coucher",
    skin: "couchers",
    voice: null,
    spotTaunt: false,
    region: "wild",
    territory: { from: 200, to: 300, name: "the west and south-west, round Splifford" },
    packSize: [1, 3],
    spawnWeight: 8, // in gangs of 3-5: the most of any kind, by far (round Splifford there's always a gang about)
    healthMultiplier: 0.2, // one hit from a weapon, mostly
    damageMultiplier: 0.35,
    xpMultiplier: 0.45,
    gold: 6,
    meleeRadius: 1.12, // (shorter again: 1.53, then 1.22)
    attack: "punching",
    attackRate: 2.9,
    attackCooldown: 0.28, // a jab every ~0.6 s (was ~0.3 s: too much of a flurry to get out of)
    walkSpeed: 2.6, // (an amble — slower than he looks…)
    runSpeed: 9.8, // …and quick as anything once he runs
    detectionRadius: 28,
    chaseRadius: 46,
    returnRadius: 51,
    maxPopulation: 110,
  }),
  archetype({
    id: "moggers",
    displayName: "Mogger",
    skin: "moggers",
    voice: "mogger",
    spotTaunt: true,
    region: "wild",
    territory: { from: 125, to: 200, name: "the south-east, between Ganjagrad and Dankonia" },
    packSize: [1, 1],
    spawnWeight: 1.3,
    escort: { archetype: "hazers", min: 1, max: 2 },
    mage: true,
    archmage: true,
    healthMultiplier: 1.9,
    damageMultiplier: 1.4, // (was 1.9)
    xpMultiplier: 2.8,
    gold: 64,
    meleeRadius: 1.42, // (a fifth shorter than it was: 1.78)
    attack: "mageAttack",
    attackRate: 1.25, // a little quicker to cast than his hazers
    attackCooldown: 1.4,
    walkSpeed: 2.2,
    runSpeed: 6.2,
    detectionRadius: 32,
    chaseRadius: 52,
    returnRadius: 57,
    maxPopulation: 16,
  }),
  // ---- The newer kinds, anywhere out in the wilds (see EnemyKits) ----
  // The Stoners: blue demons the Za's magic took — magic users, keeping their distance; most of all at the Lost Haze Ruins.
  {
    ...archetype({
      id: "stoners",
      displayName: "Stoner",
      skin: "stoners",
      voice: "stoner",
      spotTaunt: true,
      region: "wild",
      everywhere: true,
      kit: "stoner",
      packSize: [1, 2],
      spawnWeight: 0.3,
      healthMultiplier: 1.5,
      damageMultiplier: 1.35,
      xpMultiplier: 2.2,
      gold: 48,
      meleeRadius: 1.4,
      attack: "stonerPunch",
      attackRate: 1,
      attackCooldown: 1,
      walkSpeed: 1.6, // (its walk clip's stride: quicker, its legs whirled to keep up)
      runSpeed: 6.4,
      detectionRadius: 34,
      chaseRadius: 56,
      returnRadius: 60,
      maxPopulation: 5,
    }),
    animations: { ...ANIMATIONS, idle: "mageIdle", walk: "stonerWalk", run: "stonerRun", injuredRun: "stonerRun", taunt: "stonerTaunt", attack: "stonerPunch", hit: "mageFlinch", spawn: "idle" },
  },
  // The King's archers: his secret assassins, a handful of them about the kingdom (near the woods and the villages most of all) —
  // tough, sharp-eyed, a bow for range and a knife for close.
  {
    ...archetype({
      id: "archer",
      displayName: "King's Archer",
      skin: "archer",
      voice: "archer",
      spotTaunt: false,
      region: "wild",
      everywhere: true,
      kit: "archer",
      packSize: [1, 1], // (always alone),
      spawnWeight: 0.32,
      healthMultiplier: 2.4, // (tanky)
      damageMultiplier: 1.3,
      xpMultiplier: 2.6,
      gold: 56,
      meleeRadius: 1.9,
      attack: "archerStab",
      attackRate: 1.3,
      attackCooldown: 0.6,
      walkSpeed: 3.4,
      runSpeed: 6.8, // (out of a fight they run about the country)
      detectionRadius: 62, // (they see him from far off)
      chaseRadius: 85,
      returnRadius: 90,
      maxPopulation: 9,
    }),
    animations: { ...ANIMATIONS, walk: "archerRun", run: "archerRun", injuredRun: "archerRun", attack: "archerStab", death: "archerDeath", block: "archerBlock", spawn: "idle" },
  },
  // ---- The plugs, round the cities: you owe them. ----
  archetype({
    id: "leonard",
    displayName: "Leonard",
    skin: "leonard",
    voice: "brute",
    spotTaunt: true,
    region: "city",
    turf: ["kushtar"],
    packSize: [1, 1],
    spawnWeight: 1,
    healthMultiplier: 1.5,
    damageMultiplier: 1.2,
    xpMultiplier: 1.2,
    gold: 22,
    meleeRadius: 1.5, // (a fifth shorter than it was: 1.87)
    attack: "hookPunch",
    attackRate: 1.7,
    attackCooldown: 0.15,
    walkSpeed: 1.6,
    runSpeed: 3.7,
    detectionRadius: 24,
    chaseRadius: 38,
    returnRadius: 45,
    maxPopulation: 8,
  }),
  archetype({
    id: "james",
    displayName: "James",
    skin: "james",
    voice: "debtCollector",
    spotTaunt: true,
    region: "city",
    turf: ["blazington"],
    packSize: [1, 1],
    spawnWeight: 1,
    healthMultiplier: 0.75,
    damageMultiplier: 0.8,
    xpMultiplier: 1.0,
    gold: 18,
    meleeRadius: 1.29, // (a fifth shorter than it was: 1.61)
    attack: "punching",
    attackRate: 1.7,
    attackCooldown: 0.3,
    walkSpeed: 2.0,
    runSpeed: 5.3,
    detectionRadius: 28,
    chaseRadius: 46,
    returnRadius: 51,
    canEnterCityAtNight: true,
    maxPopulation: 8,
  }),
  archetype({
    id: "adam",
    displayName: "Adam",
    skin: "adam",
    voice: "debtCollector",
    spotTaunt: true,
    region: "city",
    turf: ["ganjagrad", "dankonia"],
    packSize: [1, 1],
    spawnWeight: 1,
    healthMultiplier: 1.0,
    damageMultiplier: 1.0,
    xpMultiplier: 1.1,
    gold: 20,
    meleeRadius: 1.36, // (a fifth shorter than it was: 1.7)
    attack: "meleeAttack360",
    attackRate: 1.7,
    attackCooldown: 0.15,
    walkSpeed: 1.4,
    runSpeed: 4.4,
    detectionRadius: 35,
    chaseRadius: 52,
    returnRadius: 57,
    canEnterCityAtNight: true,
    maxPopulation: 8,
  }),
  // The King's own: a Holy Royal Knight — a giant, sword in hand, striding as fast as a man walks (it never runs), a cut down and a cut across, and it hits hard.
  // Only where the story puts them (its squads, and the capital's patrols once Clipper's turned against the crown).
  {
    ...archetype({
      id: "knight",
      displayName: "Holy Royal Knight",
      skin: "holyroyalknight",
      voice: "royalGuard",
      spotTaunt: true,
      region: "city",
      packSize: [1, 1],
      spawnWeight: 0,
      weapon: "broadsword",
      size: 1.74, // (about 3 m tall — its skin's drawScale)
      healthMultiplier: 3.4, // hard to bring down…
      damageMultiplier: 2.7, // …and its blows hurt
      xpMultiplier: 2.6,
      gold: 45,
      meleeRadius: 2.9, // (a giant's arm and blade)
      attack: "meleeAttackDownward",
      attackRate: 0.85, // slow, heavy swings…
      attackCooldown: 0.12, // …but one straight after another
      walkSpeed: 4.6, // (as quick as Clipper walks — its strides are long…)
      runSpeed: 4.6, // …but it never runs: one heavy walk, whatever it's doing (you can always sprint away from one)
      detectionRadius: 30,
      chaseRadius: 60,
      returnRadius: 75,
      maxPopulation: 0,
    }),
    // (Out of a fight it walks as the mutants do — a giant's heavy tread; at him, its sword-arm stride.)
    animations: { ...ANIMATIONS, walk: "mutantWalk", run: "bigSwordWalk", injuredRun: "bigSwordWalk", attack: "meleeAttackDownward", attacks: ["meleeAttackDownward", "meleeAttackHorizontal"] },
  },
  // King Doobie El Hashish: the most powerful man in Eladoria — a sorcerer of five elements (see Sorcery). Only ever met in the story.
  archetype({
    id: "doobie",
    displayName: "King Doobie El Hashish",
    skin: "moggers",
    voice: null,
    spotTaunt: false,
    region: "city",
    packSize: [1, 1],
    spawnWeight: 0,
    sorcerer: true,
    healthMultiplier: 90, // (the most powerful man in Eladoria: every blow barely marks him)
    damageMultiplier: 2.4, // (× each spell's own — see Sorcery)
    xpMultiplier: 0,
    gold: 0,
    meleeRadius: 2,
    attack: "mageAttack",
    attackRate: 1,
    attackCooldown: 2.5,
    walkSpeed: 3,
    runSpeed: 4.6,
    detectionRadius: 80,
    chaseRadius: 400,
    returnRadius: 400,
    maxPopulation: 0,
  }),
  // Doobie young (the flashbacks' duel for the crown, as Cone): his sorcery already — five elements, not yet the man he'd be.
  archetype({
    id: "youngDoobie",
    displayName: "Doobie Zaza",
    skin: "moggers",
    voice: null,
    spotTaunt: false,
    region: "city",
    packSize: [1, 1],
    spawnWeight: 0,
    sorcerer: "youngDoobie",
    healthMultiplier: 24,
    damageMultiplier: 1.6, // (× each spell's own — see Sorcery)
    xpMultiplier: 0,
    gold: 0,
    meleeRadius: 2,
    attack: "mageAttack",
    attackRate: 1,
    attackCooldown: 2.5,
    walkSpeed: 3,
    runSpeed: 4.6,
    detectionRadius: 80,
    chaseRadius: 400,
    returnRadius: 400,
    maxPopulation: 0,
  }),
  // Jürgen Skunk, the King's challenger (the flashbacks): a sorcerer of wind, fast and hard to wear down (see Sorcery's "jurgen" kit).
  archetype({
    id: "jurgen",
    displayName: "Jürgen Skunk",
    skin: "leonard",
    voice: null,
    spotTaunt: false,
    region: "city",
    packSize: [1, 1],
    spawnWeight: 0,
    sorcerer: "jurgen",
    weapon: "broadsword",
    healthMultiplier: 20,
    damageMultiplier: 2, // (× each spell's own — see Sorcery)
    xpMultiplier: 0,
    gold: 0,
    meleeRadius: 2,
    attack: "mageAttack",
    attackRate: 1,
    attackCooldown: 2.5,
    walkSpeed: 3.4,
    runSpeed: 5.4,
    detectionRadius: 80,
    chaseRadius: 400,
    returnRadius: 400,
    maxPopulation: 0,
  }),
  // King J.R. Zaza, the Fire King — in the Survival Challenge's Legends run, its last: wielding Kush (see Sorcery's "kingZaza" kit).
  archetype({
    id: "kingZaza",
    displayName: "King J.R. Zaza",
    skin: "jrzaza",
    voice: null,
    spotTaunt: false,
    region: "city",
    packSize: [1, 1],
    spawnWeight: 0,
    sorcerer: "kingZaza",
    healthMultiplier: 60,
    damageMultiplier: 2.2, // (× each spell's own — see Sorcery)
    xpMultiplier: 0,
    gold: 0,
    meleeRadius: 2,
    attack: "mageAttack",
    attackRate: 1,
    attackCooldown: 2.5,
    walkSpeed: 3.4,
    runSpeed: 5.4,
    detectionRadius: 80,
    chaseRadius: 400,
    returnRadius: 400,
    maxPopulation: 0,
  }),
  // Aubrey Gramm, who'd be king: a sorcerer of lightning (see Sorcery's "aubrey" kit), his two friends at his side. Only in the story.
  archetype({
    id: "aubrey",
    displayName: "Aubrey Gramm",
    skin: "aubreygramm",
    voice: null,
    spotTaunt: false,
    region: "city",
    packSize: [1, 1],
    spawnWeight: 0,
    sorcerer: "aubrey",
    healthMultiplier: 11, // (no king — but no easy fight either)
    damageMultiplier: 1.7, // (× each spell's own)
    xpMultiplier: 0,
    gold: 0,
    meleeRadius: 2,
    attack: "mageAttack",
    attackRate: 1,
    attackCooldown: 2.5,
    walkSpeed: 3,
    runSpeed: 4.6,
    detectionRadius: 80,
    chaseRadius: 400,
    returnRadius: 400,
    maxPopulation: 0,
  }),
  // Aubrey Gramm again, at the Lost Haze Ruins (Chapter Five): all out this time — far tougher, his lightning quicker and wider (the
  // "aubreyAllOut" kit).
  archetype({
    id: "aubreyAllOut",
    displayName: "Aubrey Gramm",
    skin: "aubreygramm",
    voice: null,
    spotTaunt: false,
    region: "city",
    packSize: [1, 1],
    spawnWeight: 0,
    sorcerer: "aubreyAllOut",
    healthMultiplier: 24, // (all out: he takes a long time to put down)
    damageMultiplier: 2, // (× each spell's own)
    xpMultiplier: 0,
    gold: 0,
    meleeRadius: 2,
    attack: "mageAttack",
    attackRate: 1,
    attackCooldown: 2.5,
    walkSpeed: 3,
    runSpeed: 4.6,
    detectionRadius: 80,
    chaseRadius: 400,
    returnRadius: 400,
    maxPopulation: 0,
  }),
  // The three mutants: the wilds' bosses (see `mutant`).
  ...(["mutant1", "mutant2", "mutant3"] as const).map((id, i) =>
    archetype({
      id,
      displayName: ["Chem Mutant", "Rot Mutant", "Bog Mutant"][i],
      skin: id,
      voice: null,
      spotTaunt: true,
      region: "wild",
      packSize: [1, 1],
      spawnWeight: 0, // (never one of the usual spawns — see EnemyManager's mutants)
      mutant: true,
      size: 5.3, // MUTANT_HEIGHT tall (each one met is grown or shrunk from that — see setGrowth)
      healthMultiplier: 17,
      damageMultiplier: 3.8 + i * 0.3,
      xpMultiplier: 8,
      gold: 160 + i * 30,
      meleeRadius: 10.5, // (it swings as soon as he's anywhere near it — not only once he's right under it)
      attack: "mutantSwipe",
      attackRate: 0.8, // heavy swings you can still see coming — each lands on its clip's own blow (see attackWindow)…
      attackCooldown: 1.3, // …and only a short breath between them: it keeps at him, a blow every couple of seconds (see its leaps too)
      walkSpeed: 2.4,
      runSpeed: 9.5,
      detectionRadius: 46,
      chaseRadius: 120,
      returnRadius: 110,
      maxPopulation: 1,
    }),
  ),
];

/** The wild kinds whose territory takes in (x, z) — by its bearing from the capital. */
export function wildKindsAt(x: number, z: number): EnemyArchetypeConfig[] {
  const bearing = ((Math.atan2(x, z) * 180) / Math.PI + 360) % 360;
  return ENEMY_ARCHETYPES.filter((a) => {
    const t = a.territory;
    if (!t) return !!a.everywhere;
    return t.from <= t.to ? bearing >= t.from && bearing < t.to : bearing >= t.from || bearing < t.to;
  });
}

export function enemyArchetype(id: EnemyArchetypeId): EnemyArchetypeConfig {
  return ENEMY_ARCHETYPES.find((a) => a.id === id)!;
}

export interface GunConfig {
  /** Rounds per magazine — firing the last one starts a reload automatically. */
  magazineSize: number;
  /** Seconds a reload takes (shown as the small ring under the crosshair). */
  reloadSeconds: number;
  /** Most spare rounds you can carry besides the loaded magazine — restocked at the Headshop (see content/items/weapons.ts). */
  maxReserve: number;
}

/**
 * Every firearm's handling, keyed by WeaponKind (damage comes from the
 * weapon's level — see Progression.weaponDamageForLevel). A weapon kind listed here is
 * treated as a gun everywhere (firing, ammo, reloading, aiming) — adding a
 * new gun means adding its WeaponKind, its model in Weapons.ts, and an
 * entry here. Spare rounds are limited (maxReserve) and bought at the
 * Headshop.
 */
export const GUN_CONFIGS: Partial<Record<WeaponKind, GunConfig>> = {
  gun: { magazineSize: 12, reloadSeconds: 2.0, maxReserve: 12 * 9 }, // Reloading.glb is 3.3s, so it plays at ~1.67x to fit. Ten magazines in all: the loaded one and nine spare.
};

export function getGunConfig(kind: WeaponKind | null | undefined): GunConfig | null {
  return (kind && GUN_CONFIGS[kind]) || null;
}

export const COMBAT_CONFIG = {
  player: {
    /** Same value drives both the visible radius circle and the actual hit-detection radius — spec section 3 is explicit that these must never differ. */
    meleeRadius: 2.45, // weapons and punches alike (was 3.3, then 2.9)
    /** Half-angle in radians either side of the attack direction — a full attack arc of ~100 degrees total, forgiving for action combat without hitting enemies behind the player. */
    attackArcHalfAngle: (60 * Math.PI) / 180, // to the left and right (was 50°, then 72°)
    /** The combo's fourth and last swing (the leap) hits this much harder than the others. */
    finisherMultiplier: 1.25,
    lockOnRadius: 10, // was 12 — a small reduction, per request ("just a very tiny bit")
    lockOnMaxDistance: 16, // beyond this from the player, lock-on auto-clears
    lockOnForwardConeHalfAngle: (70 * Math.PI) / 180,
    comboResetTime: 2.0, // reuses this project's existing MELEE_COMBO_WINDOW value/role
  },
  enemyArchetypes: ENEMY_ARCHETYPES,
  spawn: {
    /** How often (seconds) the population manager reconsiders spawning. */
    tickInterval: 2,
    /** Most enemies about out in the wilds at once (leaders and their escorts together; scaled by Quality.enemyScale). */
    wildPopulation: 14.5, // (13.2 → 14.5 on 2026-11-29b: 10 % more again) (12 → 13.2 on 2026-11-29: the user, 10 % more out in the country, more of them alone — see EnemyManager.LONE_SHARE) // (cut again 20 % on 2026-11-11 — was 15, before that 22; 80 until they stopped being kept up so far out: about as many round the player as before, far fewer elsewhere; was 32, 48, 72, then 110 — too many about; in small groups: see each kind's packSize/escort)
    /** Most plugs about round one city at once. */
    plugsPerCity: 8,
    /** Most wild gangs about round one town or village's outskirts at once (scaled by Quality.enemyScale). */
    gangsPerOutskirts: 4, // (30 % fewer since 2026-11-11 — was 6)
  },
} as const;
