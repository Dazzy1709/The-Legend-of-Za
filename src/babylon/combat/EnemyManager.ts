// src/babylon/combat/EnemyManager.ts
import { Scene, ShadowGenerator, Vector3 } from "@babylonjs/core";
import { QUALITY, scaledCount } from "../core/Quality";
import { Enemy, type EnemyWarning } from "./Enemy";
import { COMBAT_CONFIG, MUTANT_HEIGHT, enemyArchetype, wildKindsAt, type EnemyArchetypeConfig, type EnemyArchetypeId, type PlugTurf } from "./CombatConfig";
import { CombatManager, type Combatant } from "./CombatManager";
import { EnemyFx } from "./EnemyFx";
import { clearOfSolids, footBlocked } from "../core/ColliderIndex";
import { CITY_RADIUS } from "../world/TerrainBuilder";
import {
  BATTLE_AREA,
  LOST_RUINS,
  MOAT_BRIDGE_HALF_WIDTH,
  MOAT_OUTER,
  RUINS_CAVE,
  inLostRuins,
  inRuinsCave,
  ROAD_LINES,
  SPLIFFORD_TO_KUSHTAR,
  HAMLET_SITES,
  distanceToHamletLane,
  distanceToRoad,
  inBattleArea,
  SPLIFFORD_CENTER,
  SPLIFFORD_CLEAR_RADIUS,
  TOWN_SITES,
  hamletAt,
  isSettled,
  isWater,
  townAt,
} from "../../content/world/geography";
import { outsideEladoria } from "../../content/world/coast";
import { ENEMY_LEVEL_ABOVE, MAX_CHARACTER_LEVEL } from "../progression/Progression";
import { giantShape } from "../../content/world/giant";
import { forestDensity } from "../world/WildsBuilder";
import { distanceToTrail } from "../../content/world/trails";

/** Enemies roam the wilds outside the city, out to this far from the walls' plateau. */
const SPAWN_BELT_WIDTH = 900; // across the countryside, out past the towns (to the coast, since the land was drawn in)
import { WALL_RADIUS } from "../world/CityBuilder";
import { PALACE_YARD } from "../../content/story/places";
import type { SpeechBubbles } from "../speech/SpeechBubbles";
import type { CharacterSkinId } from "../../content/characters/skins";
import type { VoiceId } from "../../content/dialogue/barks";

const NIGHT_BRIGHTNESS_THRESHOLD = 0.15;

/**
 * Enemies gather where the player is: new ones come in this far from them
 * (out of sight round them, never on top of them) — the countryside is
 * kilometres across, and spread evenly over it the population would hardly
 * ever be met. Some come in small packs.
 */
const LOCAL_SPAWN_MIN = 75; // (past where they're drawn: they walk into sight, they don't appear in it)
const LOCAL_SPAWN_MAX = 190;
/** How near an enemy has to come for the player to have "met" its kind (see onKindSighted). */
const SIGHTING_DISTANCE = 32;
/** A roaming gang's next stop is this far from where it first turned up (it keeps to its own patch of country). */
const ROAM_MIN = 18;
const ROAM_MAX = 75;
/** At each stop it stands about this long (seconds). */
const ROAM_REST_MIN = 4;
const ROAM_REST_MAX = 14;
/** How often (seconds) the gangs' leaders and places are worked out. */
const ROAM_TICK = 0.4;

/** A gang out in the wilds (or a hazer on his own), walking from spot to spot: the others keep in step behind the first. */
interface Roamer {
  members: Enemy[];
  anchor: { x: number; z: number };
  target: { x: number; z: number } | null;
  restUntil: number;
  /** The slowest member's walking pace — the gang's. */
  pace: number;
  /** Where it may walk (by default anywhere out in the wilds). */
  free?: (x: number, z: number) => boolean;
  /** A road it walks instead (the knights between the towns): its line, where along it the gang is, and which way it's going. */
  route?: { line: { x: number; z: number }[]; at: number; dir: 1 | -1 };
}
/** The wild kinds keep this far out from the cities and towns — round them it's the plugs' turf. */
const WILD_CITY_MARGIN = 70;

/** Each city a plug works round: its centre, and the ring outside its walls where its plugs hang about. */
const TURFS: Record<PlugTurf, { x: number; z: number; inner: number; outer: number }> = {
  kushtar: { x: 0, z: 0, inner: CITY_RADIUS + 15, outer: CITY_RADIUS + 95 },
  ...(Object.fromEntries(TOWN_SITES.map((t) => [t.id, { x: t.center.x, z: t.center.z, inner: t.clearRadius + 8, outer: t.clearRadius + 90 }])) as Record<
    Exclude<PlugTurf, "kushtar">,
    { x: number; z: number; inner: number; outer: number }
  >),
};
/**
 * The outskirts of every town and village — the capital, the towns, the hamlets and Splifford: a belt just outside each, where gangs
 * of the wild kinds hang about (out in the country they keep well clear — WILD_CITY_MARGIN). From its middle, the belt's inner and
 * outer edge.
 */
const OUTSKIRTS: { id: string; x: number; z: number; inner: number; outer: number }[] = [
  { id: "kushtar", x: 0, z: 0, inner: CITY_RADIUS + 25, outer: CITY_RADIUS + 120 },
  ...TOWN_SITES.map((t) => ({ id: t.id, x: t.center.x, z: t.center.z, inner: t.clearRadius + 10, outer: t.clearRadius + 95 })),
  ...HAMLET_SITES.map((h) => ({ id: h.id, x: h.center.x, z: h.center.z, inner: h.blendRadius + 12, outer: h.blendRadius + 80 })),
  { id: "splifford", x: SPLIFFORD_CENTER.x, z: SPLIFFORD_CENTER.z, inner: SPLIFFORD_CLEAR_RADIUS + 20, outer: SPLIFFORD_CLEAR_RADIUS + 90 },
];
/**
 * Where the wilds are thick with enemies, 0..1: few close round the capital (its farmland's quiet — the plugs have it), more out in
 * the country, and the most in the forests and round the Battle Area (they're flooded). A wild spawn spot is kept with this chance,
 * and the wilds' cap round the player grows with it (WILD_HEAT_CAP).
 */
function enemyHeat(x: number, z: number): number {
  const fromCapital = smoothstep(CITY_RADIUS + WILD_CITY_MARGIN, CITY_RADIUS + 560, Math.hypot(x, z));
  const battle = 1 - smoothstep(BATTLE_AREA.wallRadius + 40, BATTLE_AREA.wallRadius + 420, Math.hypot(x - BATTLE_AREA.center.x, z - BATTLE_AREA.center.z));
  const woods = Math.min(1, forestDensity(x, z) * 1.8);
  return (0.18 + 0.82 * fromCapital) * (0.62 + 0.38 * Math.max(woods, battle));
}
/**
 * By day, how welcome a spawn is at (x, z), 0..1 (the user, 2026-11-27: enemies more in the woods and the open land away from the ways;
 * only at night everywhere): little by a road, a footpath or a village's lane, most deep in the woods. At night everything's 1.
 */
function dayWelcome(x: number, z: number): number {
  const way = Math.min(distanceToRoad(x, z), distanceToTrail(x, z) + 8, distanceToHamletLane(x, z));
  const offWays = smoothstep(12, 50, way);
  const woods = Math.min(1, forestDensity(x, z) * 1.8);
  return (0.25 + 0.75 * offWays) * (0.45 + 0.55 * woods);
}
/** By day, the outskirts' gangs (×): 30 % fewer than at night. */
const DAY_OUTSKIRT_GANGS = 0.7;
/** The wild cap round the player, at the hottest (×): the usual cap where it's quiet, up to this much more in the woods. */
const WILD_HEAT_CAP = 1.2;
/** Kushtar's own plugs (×): more of them round the capital than round a town, and fewer wild gangs at its outskirts. */
const CAPITAL_PLUGS = 2;
const CAPITAL_OUTSKIRT_GANGS = 0.4;

function smoothstep(a: number, b: number, v: number): number {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * The Lost Haze Ruins: mages, and only mages — this many about the ruins and this many more in the cave, a level or few above the
 * player, while he's within RUINS_ACTIVE_DISTANCE of them (see trySpawnRuins).
 */
const RUINS_MAGES = 24;
const RUINS_CAVE_MAGES = 10;
const RUINS_ACTIVE_DISTANCE = 380;
const RUINS_LEVEL_ABOVE = { min: 1, max: 3 };

/** Gangs come round a place's outskirts only while the player is this near its edge. */
const OUTSKIRTS_ACTIVE_DISTANCE = 260;

/** How often each wild kind comes in a Survival round (×): the mages rarely (a few at range are plenty), the brawlers most. */
const SURVIVAL_WEIGHTS: Partial<Record<EnemyArchetypeId, number>> = { hazers: 0.08, moggers: 0.04, kushers: 1.3, couchers: 1.3 };

/**
 * A Survival round's mix, harder as the rounds go: the King's archers coming in from round 4 (a few, then more by round 7), the Stoners
 * from round 7 (more by round 10) — both more and more after that — and fewer couchers each round, the easy ones.
 */
function survivalWeight(id: EnemyArchetypeId, round: number): number {
  const ramp = (from: number, full: number) => (round < from ? 0 : 0.3 + 0.5 * Math.min(1, (round - from) / (full - from)) + 0.06 * Math.max(0, round - full));
  if (id === "archer") return Math.min(1.6, ramp(4, 7));
  if (id === "stoners") return Math.min(1.5, ramp(7, 10));
  if (id === "couchers") return Math.max(0.35, 1.3 - 0.06 * (round - 1));
  return SURVIVAL_WEIGHTS[id] ?? 1;
}

/** Bodies are kept apart within this of the player (m), and the player's own body (see separate). */
const SEPARATE_RANGE = 70;
const PLAYER_BODY_RADIUS = 0.4;

/** The gangs round the towns' outskirts: this many levels above the player, and this much more gold. */
const OUTSKIRTS_LEVEL_ABOVE = { min: 3, max: 4 };
const OUTSKIRTS_GOLD = 1.5;
/** The capital's knights: this many levels above him. */
/**
 * The capital's knights at their posts — standing guard, not walking the streets (patrolling, they walked into walls): a row before
 * the palace (its porch faces south over the plaza; the way up to it left open), one at each corner of the palace's square, two inside
 * each of the four gates facing out, and a ring of them round the outside of the walls, between the gates, on the green past the moat
 * (CAPITAL_RING), looking out. Where each stands and which way it faces.
 */
const CAPITAL_RING = 284;
/** Each gate's way in, from outside: a pair in the gate's mouth, and a pair where the road comes off the moat's bridge (either side of it). */
const GATE_MOUTH = { r: WALL_RADIUS + 3, side: 7 };
const BRIDGE_FOOT = { r: MOAT_OUTER + 7, side: MOAT_BRIDGE_HALF_WIDTH + 2.5 };
const CAPITAL_POSTS: { x: number; z: number; yaw: number }[] = [
  ...PALACE_YARD.posts.map((p) => ({ ...p, yaw: Math.PI })),
  ...[
    [-24, -20],
    [24, -20],
    [-24, 18],
    [24, 18],
  ].map(([dx, dz]) => ({ x: PALACE_YARD.arena.x + dx, z: PALACE_YARD.arena.z + dz, yaw: Math.atan2(dx, dz) })),
  ...Array.from({ length: 8 }, (_, i) => (i + 0.5) * (Math.PI / 4)).map((bearing) => ({ x: Math.sin(bearing) * CAPITAL_RING, z: Math.cos(bearing) * CAPITAL_RING, yaw: bearing })),
  ...[0, Math.PI / 2, Math.PI, -Math.PI / 2].flatMap((bearing) =>
    [-5, 5].map((side) => ({
      x: Math.sin(bearing) * (WALL_RADIUS - 9) + Math.cos(bearing) * side,
      z: Math.cos(bearing) * (WALL_RADIUS - 9) - Math.sin(bearing) * side,
      yaw: bearing,
    })),
  ),
  ...[0, Math.PI / 2, Math.PI, -Math.PI / 2].flatMap((bearing) =>
    [GATE_MOUTH, BRIDGE_FOOT].flatMap(({ r, side }) =>
      [-side, side].map((s) => ({
        x: Math.sin(bearing) * r + Math.cos(bearing) * s,
        z: Math.cos(bearing) * r - Math.sin(bearing) * s,
        yaw: bearing,
      })),
    ),
  ),
];
const KNIGHT_LEVEL_ABOVE = { min: 2, max: 4 };
/** The first road's gangs: this many in all, at his own level or one above, worth this much more XP. */
const ROAD_GANGS = 12;
const ROAD_LEVEL_ABOVE = { min: 0, max: 1 };
const ROAD_XP_BONUS = 3.2;
/** The road from Splifford to the capital, as walked. */
const KUSHTAR_ROAD_LINE = SPLIFFORD_TO_KUSHTAR;
/** The knights on the roads: this many pairs about him at once, turning up this far off along a road (m), let go further off still. */
const ROAD_KNIGHT_PAIRS = 1; // (2 before — far too many knights in the wilds, the user 2026-11-28)
/** How long (s) after a pair's gone (felled or let go) before the next turns up. */
const ROAD_KNIGHT_REST = 150;
const ROAD_KNIGHT_NEAR = 110;
const ROAD_KNIGHT_FAR = 260;
const ROAD_KNIGHT_FORGET = 380;
/** A road's walked in stretches of this many of its points (3 m apart). */
const ROAD_STRETCH = 8;

/**
 * A mutant out in the wilds is a rare meeting: a spawn tick's chance of one, never more than one about, and never one sooner than
 * MUTANT_GAP (s) after the last turned up (see trySpawnMutant). They stand WILD_MUTANT_HEIGHT tall (m).
 */
const MUTANT_CHANCE = 0.004;
const MUTANT_GAP = 12 * 60;
const WILD_MUTANT_HEIGHT = 5;
/** A Survival Challenge's foes never give up on him (the arena's far wall is well within this). */
const SURVIVAL_LEASH = 400;

/** Plugs come round a city only while the player is this near it. */
const TURF_ACTIVE_DISTANCE = 450;
/** Anywhere, an enemy that isn't the story's and is idling this far from the player is let go (the user: not story relevant, far enough, gone), so the population comes back near them instead. */
const RECYCLE_DISTANCE = 240;
/** New ones only come in nearer than this: further, they'd only be let go again at once. */
const SPAWN_WITHIN = RECYCLE_DISTANCE * 0.85;
/** Further off than this and calm, an enemy's only worked out every FAR_TICK_FRAMES frames (nothing shows of it, and it needn't notice anything out there). */
const FAR_TICK_DISTANCE = 110;
const FAR_TICK_FRAMES = 6;

function seedFor(x: number, z: number): number {
  const s = Math.sin(x * 61.71 + z * 38.29) * 4127.912;
  return s - Math.floor(s);
}

/**
 * Owns every Enemy instance: spawning within population limits, the
 * day/night city-entry behavior, per-frame state updates, and turning a
 * live enemy attack-damage-window into an actual CombatManager call
 * against the player — the "Enemy Population Manager" and half of the
 * "Enemy AI Controller" role from spec section 39 (the other half, an
 * individual enemy's own state machine, is Enemy.ts).
 *
 * Simplification, stated plainly rather than left implicit: night-time
 * city entry (spec section 29) here is not real pathfinding through
 * city streets toward a specific gate. When night falls, some fraction
 * of this enemy's own archetype's canEnterCityAtNight population gets
 * its wander "home" relocated to a point just inside whichever of the
 * four city gates is closest to the player, and reverts back outside at
 * dawn — the enemy walks there itself frame by frame (Enemy.updateWander),
 * so it's a real, gradual approach, not a teleport, but it walks in a
 * straight line and does not navigate around walls or buildings.
 * A full street-aware path would be a genuinely separate pathfinding
 * task on top of this.
 */
/** How far above an enemy's feet the player's middle can be and still be hit (standing is about 1). */
const ENEMY_REACH_ABOVE = 2.6;

/** Someone the foes may go for, in a match: an id, where he stands, whether he's down; `local`: this game's own player. */
export interface NetTarget {
  id: string;
  pos: Vector3;
  down: boolean;
  local?: boolean;
}

const r2 = (v: number) => Math.round(v * 100) / 100;
type FoePose = import("../../../shared/net").FoePose;

/** A boss's ground warning as numbers (for the network) and back. */
function warnNumbers(w: EnemyWarning): number[] {
  if (w.kind === "circle") return [0, w.at.x, w.at.y, w.at.z, w.radius, w.seconds];
  if (w.kind === "cone") return [2, w.at.x, w.at.y, w.at.z, w.yaw, w.radius, w.seconds];
  return [1, w.at.x, w.at.y, w.at.z, w.dir.x, w.dir.z, w.length, w.width, w.seconds];
}
function warnFromNumbers(n: number[]): EnemyWarning | null {
  if (n[0] === 0 && n.length >= 6) return { kind: "circle", at: new Vector3(n[1], n[2], n[3]), radius: n[4], seconds: n[5] };
  if (n[0] === 2 && n.length >= 7) return { kind: "cone", at: new Vector3(n[1], n[2], n[3]), yaw: n[4], radius: n[5], seconds: n[6] };
  if (n[0] === 1 && n.length >= 9) return { kind: "lane", at: new Vector3(n[1], n[2], n[3]), dir: new Vector3(n[4], 0, n[5]), length: n[6], width: n[7], seconds: n[8] };
  return null;
}

/** How fast the foes' eyes follow him (m/s) — about a run (see update). */
const EYE_SPEED = 9;

/** A story fight's allies: how far off they see a foe (m), what share of a foe's health a blow of theirs takes (the player's still the one who wins it), and how low they can be brought (never down). A foe goes for an ally only if it's this share nearer than the player. */
const ALLY_SIGHT = 70;
const ALLY_BLOW = 0.11;
const ALLY_FLOOR = 0.35;
const ALLY_PULL = 0.75;

/** Of the wild spawns, the share that turn up alone — no escort, none of their own kind with them. */
const LONE_SHARE = 0.65;

export class EnemyManager {
  private enemies: Enemy[] = [];
  private spawnTickTimer = 0;
  private farFrame = 0;
  private wasNight = false;
  /** The player's level, kept in sync by GameEngine via setPlayerLevel. */
  private playerLevel = 1;
  /** How many levels above the player each enemy is (always negative: 1-3 below) — rolled once at spawn (ENEMY_LEVEL_ABOVE). */
  private levelsAbove = new WeakMap<Enemy, number>();
  /** The city a plug was met round. */
  private turfOf = new WeakMap<Enemy, PlugTurf>();
  private roamers: Roamer[] = [];
  /** The outskirts (see OUTSKIRTS) a gang keeps to. */
  private outskirtsOf = new WeakMap<Roamer, string>();
  /** Kinds the player has seen this session (see onKindSighted). */
  private sighted = new Set<EnemyArchetypeId>();
  /** Called the first time (this session) an enemy of a kind comes within SIGHTING_DISTANCE of the player — not story squads. */
  onKindSighted: ((archetype: EnemyArchetypeId) => void) | null = null;
  private roamTimer = 0;
  private clock = 0;
  /** No wild mutant before this (see MUTANT_GAP): the first not in a session's first minutes either. */
  private nextMutantAt = MUTANT_GAP / 2;
  /** The mages' orbs and the mutants' landings (made the first time one's needed). */
  private fx: EnemyFx | null = null;

  constructor(
    private scene: Scene,
    private combat: CombatManager,
    private getPlayerPosition: () => Vector3,
    private playerCombatant: Combatant,
    private shadows?: ShadowGenerator,
    /** Speech bubbles for enemy barks. */
    private speech?: SpeechBubbles,
  ) {}

  /** A story foe got away (see Enemy.fleeWhenLow) — for its mission, that's it beaten. */
  onFled?: (enemyId: string) => void;

  // ---------- Multiplayer ----------
  /** Everyone the foes may go for (the host's game, in a match — the local player among them); null: the local player alone. */
  netTargets: (() => NetTarget[]) | null = null;
  /** A foe's blow on someone in a match (the local player too): the server's to count — null: through CombatManager, as ever. */
  onNetHit: ((targetId: string, damage: number, enemy: Enemy) => void) | null = null;
  /** What the foes do that the others must see (an orb thrown, a warning on the ground, a landing) — the host's game sends it on. */
  onNetFx: ((kind: string, n: number[]) => void) | null = null;
  /** The wilds' own foes coming and going (off in a Multiplayer match: the arena's foes are all there is). */
  wildSpawns = true;
  /** Who each foe's going for (target id), kept a while so it doesn't flick between two near players. */
  private targetOf = new WeakMap<Enemy, string>();

  /** The nearest standing target to `enemy` — the one it had, unless another's a good deal nearer. */
  private pickTarget(enemy: Enemy, targets: NetTarget[]): NetTarget | null {
    const ep = enemy.getPosition();
    let best: NetTarget | null = null;
    let bestD = Infinity;
    let current: NetTarget | null = null;
    let currentD = Infinity;
    const had = this.targetOf.get(enemy);
    for (const t of targets) {
      if (t.down) continue;
      const d = Math.hypot(t.pos.x - ep.x, t.pos.z - ep.z);
      if (d < bestD) {
        best = t;
        bestD = d;
      }
      if (t.id === had) {
        current = t;
        currentD = d;
      }
    }
    const pick = current && currentD < bestD * 1.35 + 2 ? current : best;
    if (pick) this.targetOf.set(enemy, pick.id);
    return pick;
  }

  /** Where the foes' eyes say he is (see update). */
  private seenPlayer = new Vector3();

  update(dt: number, brightness: number) {
    const playerPos = this.getPlayerPosition();
    const targets = this.netTargets?.() ?? null;
    const standing = targets ? targets.filter((t) => !t.down) : null;
    /** Nobody standing (all down in a match): the foes have no one to go for. */
    const nowhere = new Vector3(1e6, 0, 1e6);
    // Where their eyes say he is: following him at no more than a run — a blink (Kush's) leaves their aim on the old spot.
    const off = Vector3.Distance(this.seenPlayer, playerPos);
    if (off <= EYE_SPEED * dt || off > 400) this.seenPlayer.copyFrom(playerPos);
    else this.seenPlayer.addInPlace(playerPos.subtract(this.seenPlayer).scaleInPlace((EYE_SPEED * dt) / off));
    const isNight = brightness < NIGHT_BRIGHTNESS_THRESHOLD;
    if (isNight !== this.wasNight) {
      this.onDayNightTransition(isNight, playerPos);
      this.wasNight = isNight;
    }

    const allies = this.enemies.filter((e) => e.allied && !e.isDead());
    this.farFrame++;
    let index = 0;
    for (const enemy of this.enemies) {
      // Each enemy's own update is isolated — a thrown error from one
      // enemy (e.g. a stale reference during its death/despawn
      // sequence) must not abort the whole loop and leave every enemy
      // after it in iteration order unprocessed for the rest of the
      // game. This was a real structural risk regardless of whether any
      // specific error is actually occurring: nothing here previously
      // stopped one bad frame of state from silently freezing every
      // other enemy's own combat processing indefinitely.
      try {
        // Ground distance, matching the melee circle drawn on the ground —
        // full 3D distance counted the player's chest-height tracking point,
        // so the player had to be well inside the circle to be "in range".
        // Height counts only once the player is well above them (flying
        // the Budmobile) — then they're out of reach, however close below.
        const ep = enemy.getPosition();
        if (allies.length && this.updateSideFight(enemy, allies, dt, playerPos)) continue;
        // (In a match on the host's game: whoever it's going for. A puppet foe — another's game's — just goes where it's told.)
        const target = targets && !enemy.puppet ? this.pickTarget(enemy, targets) : null;
        const aimAt = targets && !enemy.puppet ? (target?.pos ?? nowhere) : playerPos;
        const above = Math.max(0, aimAt.y - ep.y - ENEMY_REACH_ABOVE);
        const dist = Math.hypot(ep.x - aimAt.x, ep.z - aimAt.z, above);
        if (!targets && dist > FAR_TICK_DISTANCE && (enemy.getState() === "idle" || enemy.getState() === "wander")) {
          enemy.farDt += dt;
          index++;
          if ((this.farFrame + index) % FAR_TICK_FRAMES) continue;
          enemy.update(enemy.farDt, aimAt, dist);
          enemy.farDt = 0;
          continue;
        }
        enemy.farDt = 0;
        enemy.update(dt, aimAt, dist);
        if (enemy.puppet) {
          enemy.consumeAttackWindow();
          enemy.consumeCast();
          enemy.consumeSwoosh();
          enemy.consumeFall();
          enemy.consumeLanding();
          enemy.consumeFoeMoves();
          enemy.consumeWarnings();
          enemy.consumeImpacts();
          enemy.consumeShots();
          continue;
        }
        const hitTarget = (damage: number) => (target ? this.hitNet(enemy, target.id, damage) : this.hitPlayer(enemy, damage));
        if (dist < SIGHTING_DISTANCE && !this.sighted.has(enemy.config.id) && !enemy.id.startsWith("story-") && !enemy.isDead() && !enemy.peaceful) {
          this.sighted.add(enemy.config.id);
          this.onKindSighted?.(enemy.config.id);
        }

        if (enemy.consumeAttackWindow()) hitTarget(enemy.getAttackDamage());
        // A mage's cast let go: its orb, shot straight at him (at his middle, a little off — a step aside and it misses).
        const cast = enemy.consumeCast();
        if (cast) {
          const aim = (targets ? aimAt : this.seenPlayer).add(new Vector3((Math.random() - 0.5) * 1.2, -0.2, (Math.random() - 0.5) * 1.2));
          this.effects().throwOrb(cast, aim, enemy.getAttackDamage(), enemy);
          this.onNetFx?.("orb", [cast.x, cast.y, cast.z, aim.x, aim.y, aim.z]);
        }
        // A kit's shots (a Stoner's fists, an archer's arrows): thrown where it aimed them.
        for (const shot of enemy.consumeShots()) {
          this.effects().throwOrb(shot.from, shot.to, shot.damage, enemy, shot.kind);
          this.onNetFx?.("orb", [shot.from.x, shot.from.y, shot.from.z, shot.to.x, shot.to.y, shot.to.z]);
        }
        // Its newer moves: a rankyaku's cut of air, a mogger's bolts and its warp's swirls.
        for (const move of enemy.consumeFoeMoves()) {
          const moves = this.effects().moves;
          if (move.kind === "slash") {
            moves.slash(move.from, move.to, move.damage, enemy);
            this.onNetFx?.("slash", [move.from.x, move.from.y, move.from.z, move.to.x, move.to.y, move.to.z]);
          } else if (move.kind === "bolts") {
            moves.bolts(move.from, move.yaw, move.range, move.half);
            this.onNetFx?.("bolts", [move.from.x, move.from.y, move.from.z, move.yaw, move.range, move.half]);
          } else {
            moves.swirl(move.at);
            this.onNetFx?.("warp", [move.at.x, move.at.y, move.at.z]);
          }
        }
        // A blow coming through: a pale swoosh through the air, the way it's swung.
        const swoosh = enemy.consumeSwoosh();
        // (A mutant's blow moves the air — and is seen from further off.)
        if (swoosh && enemy.config.mutant && dist < 120) this.effects().gust(swoosh.at, swoosh.yaw, swoosh.reach, swoosh.overhead);
        else if (swoosh && dist < 70) this.effects().swoosh(swoosh.at, swoosh.yaw, swoosh.reach, swoosh.overhead);
        enemy.consumeFall(); // (no dust thrown up as it falls: too much of it, round every kill)
        // A mutant come down from its leap: the ground shakes round it, and hurts him if he's in it (less toward its edge).
        const landing = enemy.consumeLanding();
        // (Everyone it might catch: the local player alone — or everyone standing, in a match.)
        const caught = standing ?? [{ id: "", pos: playerPos, down: false }];
        if (landing) {
          if (landing.soft) this.effects().landingWave(landing.at, landing.radius, 0.3, true);
          else this.effects().landingWave(landing.at, landing.radius, landing.strength);
          this.onNetFx?.("land", [landing.at.x, landing.at.y, landing.at.z, landing.radius]);
          // (A slam's blow is its own impact, below; a leap's landing hurts here.)
          for (const t of caught) {
            const d = Math.hypot(t.pos.x - landing.at.x, t.pos.z - landing.at.z);
            if (!landing.slam && d < landing.radius && t.pos.y - 1 - landing.at.y < 2.5) this.hitSomeone(enemy, t.id, enemy.getAttackDamage() * 1.2 * (1 - 0.5 * (d / landing.radius)));
          }
        }
        // A boss's warnings shown on the ground, and its blows landing — on whoever's still in them.
        for (const w of enemy.consumeWarnings()) {
          this.effects().warn(w);
          this.onNetFx?.("warn", warnNumbers(w));
        }
        for (const hit of enemy.consumeImpacts()) {
          for (const t of caught) {
            const d = Math.hypot(t.pos.x - hit.at.x, t.pos.z - hit.at.z);
            if (d < hit.radius + 0.3 && t.pos.y - 1 - hit.at.y < 2.5) {
              // (A kick's or a snap's blow only falls within its cone.)
              if (hit.cone && d > 0.5) {
                const off = Math.atan2(t.pos.x - hit.at.x, t.pos.z - hit.at.z) - hit.cone.yaw;
                if (Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) > hit.cone.half) continue;
              }
              this.hitSomeone(enemy, t.id, hit.damage);
              if (hit.slow && (!t.id || t.local)) this.playerCombatant.slow?.(hit.slow.factor, hit.slow.seconds);
            }
          }
        }
      } catch (err) {
        console.error(`Enemy "${enemy.id}" update threw — isolated, other enemies still processed this frame:`, err);
      }
    }

    // Cleanup finished deaths — frees population headroom for the next
    // spawn tick rather than counting a lingering, fully-faded corpse
    // against its own archetype's maxPopulation (spec section 32: "when
    // an enemy dies and is fully cleaned up, the population manager
    // should be notified so another enemy can eventually spawn").
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      if (this.enemies[i].fled) this.onFled?.(this.enemies[i].id);
      if (this.enemies[i].despawnReady || this.enemies[i].fled) {
        // Same isolation as the main update loop above, applied here
        // too — this loop was missing it. Left unguarded, a disposal
        // that throws for any reason would skip its own splice (that
        // enemy stays in the array forever, its despawnReady still
        // true, meaning this exact same dispose() call gets retried —
        // and potentially rethrows — every single frame from then on),
        // and since this loop runs before the spawn-tick code just
        // below it in this same method, a stuck throw here would also
        // silently stop new enemies from ever spawning again, not just
        // block damage.
        try {
          this.enemies[i].dispose();
        } catch (err) {
          console.error(`Enemy "${this.enemies[i].id}" dispose() threw — removing it from the array anyway so it can't get stuck retrying every frame:`, err);
        }
        this.survivors.delete(this.enemies[i]);
        this.enemies.splice(i, 1);
      }
    }

    if (this.fx) {
      const at = standing ? standing.map((t) => t.pos) : [playerPos];
      for (const hit of this.fx.update(dt, at)) this.hitSomeone(hit.owner as Enemy, standing ? standing[hit.target].id : "", hit.damage);
    }
    this.separate(playerPos);
    this.clock += dt;
    this.roamTimer -= dt;
    if (this.roamTimer <= 0) {
      this.roamTimer = ROAM_TICK;
      this.updateRoamers();
      // The challenge's foes keep after him, whatever else catches their eye (a flinch, a lost sight of him).
      for (const e of this.survivors) if (!e.isDead()) e.provoke(SURVIVAL_LEASH);
    }

    this.spawnTickTimer += dt;
    if (this.wildSpawns && this.spawnTickTimer >= COMBAT_CONFIG.spawn.tickInterval) {
      this.spawnTickTimer = 0;
      this.recycleFar(playerPos);
      this.spawnStep = 0;
    }
    // (Each kind of spawning on a frame of its own, one after another: all at once, a tick that made a gang, a mutant and the
    // outskirts' foes held up one frame by 20–30 ms — a hitch every tick or so as he walked into new country.)
    if (this.spawnStep >= 0) {
      if (this.wildSpawns) this.trySpawn(playerPos, this.spawnStep);
      this.spawnStep = this.spawnStep < 4 ? this.spawnStep + 1 : -1;
    }
  }
  /** Which kind of spawning is next this tick (see trySpawn), or -1 when it's done. */
  private spawnStep = -1;

  /** A blow on someone in a match (the server counts it) — or, with no match on (`id` ""), on the player as ever. */
  private hitSomeone(enemy: Enemy, id: string, damage: number) {
    if (id && this.onNetHit) this.onNetHit(id, damage, enemy);
    else this.hitPlayer(enemy, damage);
  }

  private hitNet(enemy: Enemy, id: string, damage: number) {
    this.hitSomeone(enemy, id, damage);
  }

  // ---------- Multiplayer: a game that isn't the host's ----------

  /** The host's foes as it last told us (puppets — see Enemy.puppet), by id. */
  private puppets = new Map<string, Enemy>();

  /** The host's snapshot of its foes: new ones made (puppets), the rest told where to be and what they're doing; gone ones gone. */
  applyPuppets(foes: FoePose[], removed?: string[]) {
    for (const f of foes) {
      let e = this.puppets.get(f.id);
      if (!e) {
        if (!f.kind) continue; // (its first snapshot hasn't come yet)
        const config = enemyArchetype(f.kind as EnemyArchetypeId);
        if (!config) continue;
        e = new Enemy(this.scene, f.id, config, { x: f.x, z: f.z }, f.level ?? 1, this.shadows, this.speech);
        e.noRewards = true;
        if (f.scale && f.scale !== 1) e.setGrowth(f.scale);
        if (f.boss) e.makeBoss({ name: f.boss, health: 1, damage: 1, moves: [], moveGap: 1 });
        e.puppet = { x: f.x, y: f.y, z: f.z, yaw: f.yaw, state: f.state, hp: f.hp, maxHp: f.maxHp };
        this.puppets.set(f.id, e);
        this.enemies.push(e);
        continue;
      }
      const p = e.puppet!;
      p.x = f.x;
      p.y = f.y;
      p.z = f.z;
      p.yaw = f.yaw;
      p.state = f.state;
      p.hp = f.hp;
      p.maxHp = f.maxHp;
    }
    for (const id of removed ?? []) {
      const e = this.puppets.get(id);
      if (!e) continue;
      this.puppets.delete(id);
      e.despawnReady = true;
    }
  }

  /** The host says this foe fell: it falls here too. */
  puppetDied(id: string) {
    const e = this.puppets.get(id);
    if (!e) return;
    this.puppets.delete(id);
    e.puppetDie();
  }

  /** Every puppet gone (the match is over). */
  clearPuppets() {
    for (const e of this.puppets.values()) e.despawnReady = true;
    this.puppets.clear();
  }

  /** Another game's foe-effect, shown here (it strikes nobody: the host's game has already said who it caught). */
  showNetFx(kind: string, n: number[]) {
    const fx = this.effects();
    if (kind === "orb" && n.length >= 6) fx.throwOrb(new Vector3(n[0], n[1], n[2]), new Vector3(n[3], n[4], n[5]), 0, null);
    else if (kind === "land" && n.length >= 4) fx.landingWave(new Vector3(n[0], n[1], n[2]), n[3]);
    else if (kind === "slash" && n.length >= 6) fx.moves.slash(new Vector3(n[0], n[1], n[2]), new Vector3(n[3], n[4], n[5]), 0, null);
    else if (kind === "bolts" && n.length >= 6) fx.moves.bolts(new Vector3(n[0], n[1], n[2]), n[3], n[4], n[5]);
    else if (kind === "warp" && n.length >= 3) fx.moves.swirl(new Vector3(n[0], n[1], n[2]));
    else if (kind === "warn") {
      const w = warnFromNumbers(n);
      if (w) fx.warn(w);
    }
  }

  /** The host's own foes, for the snapshot it sends (what's changed since `known`: new ones with their kind). */
  survivorPoses(known: Set<string>): { foes: FoePose[]; removed: string[] } {
    const foes: FoePose[] = [];
    const alive = new Set<string>();
    for (const e of this.survivors) {
      if (e.isDead()) continue;
      alive.add(e.id);
      const p = e.getPosition();
      const pose: FoePose = { id: e.id, x: r2(p.x), y: r2(p.y), z: r2(p.z), yaw: r2(e.getFacingYaw()), state: e.getState(), hp: Math.round(e.getCurrentHealth()), maxHp: Math.round(e.getMaxHealth()) };
      if (!known.has(e.id)) {
        pose.kind = e.config.id;
        pose.level = e.getLevel();
        if (e.sizeScale !== 1) pose.scale = r2(e.sizeScale);
        if (e.bossName) pose.boss = e.bossName;
        known.add(e.id);
      }
      foes.push(pose);
    }
    const removed: string[] = [];
    for (const id of known) {
      if (!alive.has(id)) {
        removed.push(id);
        known.delete(id);
      }
    }
    return { foes, removed };
  }

  /** One blow (a swing, an orb, a landing) on the player — through CombatManager like every other. */
  /**
   * A story fight with allies on the player's side. An ally goes for the nearest foe; a foe goes for whichever's nearest of him and the
   * allies (him by preference). True if this enemy's frame was dealt with here (it's busy with someone who isn't the player).
   */
  private updateSideFight(enemy: Enemy, allies: Enemy[], dt: number, playerPos: Vector3): boolean {
    const ep = enemy.getPosition();
    const nearest = (list: Enemy[]) => {
      let best: Enemy | null = null;
      let bestD = Infinity;
      for (const e of list) {
        const p = e.getPosition();
        const d = Math.hypot(p.x - ep.x, p.z - ep.z);
        if (d < bestD) {
          best = e;
          bestD = d;
        }
      }
      return { who: best, d: bestD };
    };
    let other: Enemy | null;
    let d: number;
    if (enemy.allied) {
      ({ who: other, d } = nearest(this.enemies.filter((e) => !e.allied && !e.isDead() && Math.hypot(e.getPosition().x - ep.x, e.getPosition().z - ep.z) < ALLY_SIGHT)));
      if (!other) {
        enemy.update(dt, ep, 999);
        enemy.consumeAttackWindow();
        enemy.consumeCast();
        enemy.consumeSwoosh();
        enemy.consumeFall();
        enemy.consumeLanding();
        enemy.consumeWarnings();
        enemy.consumeImpacts();
        enemy.consumeShots();
        return true;
      }
    } else {
      ({ who: other, d } = nearest(allies));
      if (!other || d >= Math.hypot(playerPos.x - ep.x, playerPos.z - ep.z) * ALLY_PULL) return false;
    }
    const at = other.getPosition();
    enemy.update(dt, new Vector3(at.x, at.y + 1, at.z), d);
    const blow = (damage: number) => (enemy.allied ? this.combat.allyStrike(other, other.getMaxHealth() * ALLY_BLOW) : other.receiveDamage(damage));
    if (enemy.consumeAttackWindow()) blow(enemy.getAttackDamage());
    enemy.consumeCast();
    for (const shot of enemy.consumeShots()) this.effects().throwOrb(shot.from, shot.to, 0, enemy, shot.kind); // (a fist flung at one of them: for the look)
    const swoosh = enemy.consumeSwoosh();
    if (swoosh) this.effects().swoosh(swoosh.at, swoosh.yaw, swoosh.reach, swoosh.overhead);
    enemy.consumeFall();
    const landing = enemy.consumeLanding();
    if (landing) this.effects().landingWave(landing.at, landing.radius, landing.soft ? 0.3 : 1, landing.soft);
    enemy.consumeWarnings();
    for (const hit of enemy.consumeImpacts()) if (Math.hypot(at.x - hit.at.x, at.z - hit.at.z) < hit.radius + 0.3) blow(hit.damage);
    return true;
  }

  /** The allies of a story fight spawned and set going (any from before gone); their ids. */
  spawnAllies(members: Parameters<EnemyManager["spawnSquad"]>[0]) {
    this.removeAllies();
    for (const id of this.spawnSquad(members)) {
      const ally = this.getEnemyById(id);
      if (!ally) continue;
      ally.allied = true;
      ally.healthFloor = ALLY_FLOOR;
      ally.provoke(SURVIVAL_LEASH);
    }
  }

  removeAllies() {
    const ids = this.enemies.filter((e) => e.allied).map((e) => e.id);
    if (ids.length) this.removeEnemies(ids);
  }

  private hitPlayer(enemy: Enemy, damage: number) {
    // (His lightning cage up: it stops there, and comes back on whoever struck it.)
    if (this.playerCombatant.deflectBlow?.(enemy)) return;
    const attackInstanceId = this.combat.beginAttackInstance();
    this.combat.applyDamage(enemy, this.playerCombatant, damage, attackInstanceId);
    this.combat.endAttackInstance(attackInstanceId);
  }

  /** Makes the enemies' effects now and compiles their shaders (while the world loads) — see EnemyFx.warmUp. */
  warmUpEffects() {
    this.effects().warmUp();
  }

  private effects(): EnemyFx {
    this.fx ??= new EnemyFx(this.scene);
    return this.fx;
  }

  /**
   * Bodies don't pass through one another: any two standing closer than their two radii are pushed apart (each half the overlap, so
   * a crowd settles shoulder to shoulder in a frame or two), and none stands inside the player. Only those near the player — the
   * far ones are out of sight and mostly standing still — through a coarse grid, so it's a handful of checks each, not all pairs.
   */
  private separateGrid = new Map<number, Enemy[]>();
  /** Other people about (the crowds, the townsfolk), as bodies for the enemies to keep out of — set by GameEngine. */
  getObstacles: ((at: Vector3, range: number) => { x: number; z: number; r: number }[]) | null = null;
  /** Everything enemies have thrown within `radius` of `at`: dissolved (Haze magic's Shinra Tensei). */
  /** Everything enemies have thrown within `radius` of `at`: stopped in the air for `seconds` (Kush magic's time stop). */
  /** Everything foes have thrown within `radius` of `at` sent back the way it came (his lightning cage): `hit` what it does to a foe it meets, `each` told where each turned. True if any did. */
  deflectProjectiles(at: Vector3, radius: number, hit: (e: Combatant, damage: number) => void, each?: (at: Vector3) => void): boolean {
    const fx = this.fx;
    if (!fx) return false;
    fx.reflectHit = (from, to, reach, damage, skip) => {
      let any = false;
      for (const e of this.enemies) {
        if (e.isDead() || e.allied || skip?.has(e)) continue;
        const p = e.getPosition();
        const sx = to.x - from.x;
        const sz = to.z - from.z;
        const len2 = sx * sx + sz * sz || 1;
        const t = Math.max(0, Math.min(1, ((p.x - from.x) * sx + (p.z - from.z) * sz) / len2));
        if (Math.hypot(p.x - from.x - sx * t, p.z - from.z - sz * t) > reach + 0.5 * (e.sizeScale ?? 1)) continue;
        if (Math.abs(p.y + 1 - to.y) > 2.2 * (e.sizeScale ?? 1) + reach * 0.3) continue;
        hit(e, damage);
        skip?.add(e);
        any = true;
        if (!skip) break;
      }
      return any;
    };
    let any = fx.deflectOrbs(at, radius, each);
    if (fx.moves.deflect(at, radius, each)) any = true;
    for (const e of this.enemies) if (!e.isDead()) e.sorcery?.dissolveNear(at, radius);
    return any;
  }

  freezeProjectiles(at: Vector3, radius: number, seconds: number) {
    this.fx?.freezeOrbs(at, radius, seconds);
    this.fx?.moves.freeze(at, radius, seconds);
  }

  dissolveProjectiles(at: Vector3, radius: number) {
    this.fx?.dissolveOrbs(at, radius);
    for (const e of this.enemies) if (!e.isDead()) e.sorcery?.dissolveNear(at, radius);
  }

  /** The Haze Cave kept empty (the story's ghost waits there alone — Chapter Five): no mages in it — set by GameEngine. */
  ruinsCaveEmpty: (() => boolean) | null = null;
  private separate(playerPos: Vector3) {
    const grid = this.separateGrid;
    grid.clear();
    const CELL = 2;
    const key = (cx: number, cz: number) => (cx + 4096) * 8192 + (cz + 4096);
    const near: Enemy[] = [];
    const obstacles = this.getObstacles?.(playerPos, SEPARATE_RANGE) ?? [];
    for (const e of this.enemies) {
      if (e.isDead()) continue;
      const p = e.getPosition();
      if (Math.abs(p.x - playerPos.x) > SEPARATE_RANGE || Math.abs(p.z - playerPos.z) > SEPARATE_RANGE) continue;
      near.push(e);
      const k = key(Math.floor(p.x / CELL), Math.floor(p.z / CELL));
      const cell = grid.get(k);
      if (cell) cell.push(e);
      else grid.set(k, [e]);
    }
    for (const a of near) {
      const pa = a.getPosition();
      const cx = Math.floor(pa.x / CELL);
      const cz = Math.floor(pa.z / CELL);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oz = -1; oz <= 1; oz++) {
          const cell = grid.get(key(cx + ox, cz + oz));
          if (!cell) continue;
          for (const b of cell) {
            if (b === a || b.id < a.id) continue; // each pair once
            const pb = b.getPosition();
            const dx = pb.x - pa.x;
            const dz = pb.z - pa.z;
            const min = a.bodyRadius + b.bodyRadius;
            const d2 = dx * dx + dz * dz;
            if (d2 >= min * min) continue;
            const d = Math.sqrt(d2) || 0.001;
            const push = (min - d) / 2;
            const ux = d > 0.001 ? dx / d : Math.random() - 0.5;
            const uz = d > 0.001 ? dz / d : Math.random() - 0.5;
            a.nudge(-ux * push, -uz * push);
            b.nudge(ux * push, uz * push);
          }
        }
      }
      // Nor inside any of the town's people (they hold their ground; the enemy steps round them).
      for (const o of obstacles) {
        const ox = pa.x - o.x;
        const oz = pa.z - o.z;
        const minO = a.bodyRadius + o.r;
        if (Math.abs(ox) > minO || Math.abs(oz) > minO) continue;
        const dO = Math.hypot(ox, oz);
        if (dO < minO && dO > 0.001) a.nudge((ox / dO) * (minO - dO), (oz / dO) * (minO - dO));
      }
      // Nor inside the player.
      const px = pa.x - playerPos.x;
      const pz = pa.z - playerPos.z;
      const minP = a.bodyRadius + PLAYER_BODY_RADIUS;
      const dp = Math.hypot(px, pz);
      if (dp < minP && dp > 0.001) a.nudge((px / dp) * (minP - dp), (pz / dp) * (minP - dp));
    }
  }

  /** Lets go of enemies idling far behind the player (not a story squad's), so new ones can come in round them. */
  private recycleFar(playerPos: Vector3) {
    const held = new Set<Enemy>(this.posted.values());
    for (const group of [this.patrols, this.roadKnights, this.roadGangs]) for (const r of group) for (const m of r.members) held.add(m);
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.id.startsWith("story-") || e.isDead() || e.allied || e.bossName) continue;
      // (Those with a place of their own, who see to themselves: the capital's posts and patrols, the knights on the roads, the gangs waiting on the first road.)
      if (held.has(e)) continue;
      const state = e.getState();
      if (state !== "idle" && state !== "wander") continue;
      const p = e.getPosition();
      if (Math.hypot(p.x - playerPos.x, p.z - playerPos.z) < RECYCLE_DISTANCE) continue;
      try {
        e.dispose();
      } catch (err) {
        console.error(`Enemy "${e.id}" dispose() threw:`, err);
      }
      this.enemies.splice(i, 1);
    }
  }

  /** Somewhere a wild enemy may stand: out in the wilds, well clear of the cities (the plugs' turf), towns, roads, water and the places along the way. */
  private spawnable(x: number, z: number): boolean {
    const d = Math.hypot(x, z);
    if (d < CITY_RADIUS + WILD_CITY_MARGIN || d > CITY_RADIUS + 10 + SPAWN_BELT_WIDTH) return false;
    if (townAt(x, z, 50 + WILD_CITY_MARGIN) !== null) return false;
    if (inBattleArea(x, z, 25)) return false; // the Battle Area stands empty but for a Survival Challenge's foes
    // Not up the Sleeping Giant's sides either: the only enemies there are the bands waiting on the way up (GameEngine's mountain encounters).
    if (giantShape(x, z) > 6) return false;
    return !isSettled(x, z) && Math.hypot(x - SPLIFFORD_CENTER.x, z - SPLIFFORD_CENTER.z) > SPLIFFORD_CLEAR_RADIUS + 40;
  }

  /** At nightfall some plugs go into their city (Kushtar: in at the gate nearest the player; a town: into its streets toward the player); at dawn, back out. */
  private onDayNightTransition(isNight: boolean, playerPos: Vector3) {
    for (const enemy of this.enemies) {
      const turf = this.turfOf.get(enemy);
      if (!enemy.config.canEnterCityAtNight || !turf) continue;
      if (!isNight) {
        enemy.resetHomeToSpawn();
        continue;
      }
      const p = enemy.getPosition();
      if (seedFor(p.x, p.z) > 0.4) continue; // only some of them make the trip
      const spread = (seedFor(p.z, p.x) - 0.5) * 12; // spread out, so they don't stack on one point
      if (turf === "kushtar") {
        // Gates sit at bearings 0/90/180/270 (see CityBuilder.buildCityWall).
        const gate = Math.round(Math.atan2(playerPos.x, playerPos.z) / (Math.PI / 2)) * (Math.PI / 2);
        const entryRadius = WALL_RADIUS - 10;
        enemy.setHome({ x: Math.sin(gate) * entryRadius + Math.cos(gate) * spread, z: Math.cos(gate) * entryRadius - Math.sin(gate) * spread });
      } else {
        const town = TURFS[turf];
        const toward = Math.atan2(playerPos.x - town.x, playerPos.z - town.z);
        const r = (town.inner - 8) * 0.55;
        enemy.setHome({ x: town.x + Math.sin(toward) * r + Math.cos(toward) * spread, z: town.z + Math.cos(toward) * r - Math.sin(toward) * spread });
      }
    }
  }

  private alive(filter: (e: Enemy) => boolean): number {
    return this.enemies.reduce((n, e) => n + (!e.isDead() && !e.id.startsWith("story-") && filter(e) ? 1 : 0), 0);
  }

  private trySpawn(playerPos: Vector3, step: number) {
    if (step === 0) this.trySpawnWild(playerPos);
    else if (step === 1) this.trySpawnMutant(playerPos);
    else if (step === 2) this.trySpawnPlugs(playerPos);
    else if (step === 3) this.trySpawnOutskirts(playerPos);
    else this.trySpawnRuins(playerPos);
  }

  /** The mages of the Lost Haze Ruins (see RUINS_MAGES): out among the ruins, and in the cave. */
  private ruinsMages = new Set<Enemy>();
  private caveMages = new Set<Enemy>();

  /** The Lost Haze Ruins near the player: mages about the ruins and in the cave — a few more a tick till they're all there. */
  private trySpawnRuins(playerPos: Vector3) {
    for (let k = 0; k < 3; k++) this.spawnRuinsMage(playerPos);
  }

  private spawnRuinsMage(playerPos: Vector3) {
    const living = new Set(this.enemies);
    for (const set of [this.ruinsMages, this.caveMages]) for (const e of set) if (!living.has(e) || e.isDead()) set.delete(e);
    if (Math.hypot(playerPos.x - LOST_RUINS.center.x, playerPos.z - LOST_RUINS.center.z) > LOST_RUINS.flatRadius + RUINS_ACTIVE_DISTANCE) return;
    // (Emptied for the ghost: its mages gone, none to come till it's done.)
    const empty = this.ruinsCaveEmpty?.() ?? false;
    if (empty && this.caveMages.size) {
      this.removeEnemies([...this.caveMages].map((e) => e.id));
      this.caveMages.clear();
    }
    const cave = !empty && this.caveMages.size < RUINS_CAVE_MAGES;
    if (!cave && this.ruinsMages.size >= RUINS_MAGES) return;
    const free = cave ? (x: number, z: number) => inRuinsCave(x, z, -4) : (x: number, z: number) => inLostRuins(x, z, -10) && !inRuinsCave(x, z, 18);
    for (let attempt = 0; attempt < 8; attempt++) {
      const a = Math.random() * Math.PI * 2;
      const r = cave ? Math.random() * (RUINS_CAVE.radius - 6) : 15 + Math.random() * (LOST_RUINS.flatRadius - 25);
      const x = (cave ? RUINS_CAVE.x : LOST_RUINS.center.x) + Math.sin(a) * r;
      const z = (cave ? RUINS_CAVE.z : LOST_RUINS.center.z) + Math.cos(a) * r;
      const fromHim = Math.hypot(x - playerPos.x, z - playerPos.z);
      if (!free(x, z) || fromHim < 30 || fromHim > SPAWN_WITHIN) continue;
      if (footBlocked(x, z, 1.2)) continue; // (not in a wall, a column, a crystal)
      // (The lesser mages mostly; now and then one of the strong ones.)
      // (The lesser mages mostly, now and then a strong one — and the Stoners, whose haunt it is.)
      const roll = Math.random();
      const config = enemyArchetype(roll < 0.5 ? "hazers" : roll < 0.68 ? "moggers" : "stoners");
      const mage = this.spawnOne(config, { x, z }, false, RUINS_LEVEL_ABOVE);
      (cave ? this.caveMages : this.ruinsMages).add(mage);
      this.roamers.push({ members: [mage], anchor: { x, z }, target: null, restUntil: this.clock + Math.random() * ROAM_REST_MAX, pace: config.walkSpeed, free });
      return;
    }
  }

  /** Somewhere an outskirts gang may stand: in its place's belt, on open ground — not in any town or village, nor water, nor up the giant. */
  private outskirtsFree(ring: (typeof OUTSKIRTS)[number], x: number, z: number): boolean {
    const d = Math.hypot(x - ring.x, z - ring.z);
    if (d < ring.inner || d > ring.outer) return false;
    if (Math.hypot(x, z) < CITY_RADIUS + 20 || townAt(x, z, 8) || hamletAt(x, z, 10)) return false;
    if (Math.hypot(x - SPLIFFORD_CENTER.x, z - SPLIFFORD_CENTER.z) < SPLIFFORD_CLEAR_RADIUS + 15) return false;
    if (inBattleArea(x, z, 25)) return false;
    return !isSettled(x, z) && !isWater(x, z, 4) && giantShape(x, z) <= 6 && !outsideEladoria(x, z);
  }

  /** Round the towns and villages near the player: a few gangs of whichever wild kind's country it is, about their outskirts. */
  private trySpawnOutskirts(playerPos: Vector3) {
    const usual = Math.max(1, scaledCount(COMBAT_CONFIG.spawn.gangsPerOutskirts, QUALITY.enemyScale));
    for (const ring of OUTSKIRTS) {
      if (Math.hypot(ring.x - playerPos.x, ring.z - playerPos.z) > OUTSKIRTS_ACTIVE_DISTANCE + ring.outer) continue;
      const full = ring.id === "kushtar" ? Math.max(1, Math.round(usual * CAPITAL_OUTSKIRT_GANGS)) : usual;
      const cap = this.wasNight ? full : Math.max(1, Math.round(full * DAY_OUTSKIRT_GANGS));
      if (this.roamers.filter((r) => this.outskirtsOf.get(r) === ring.id).length >= cap) continue;
      for (let attempt = 0; attempt < 10; attempt++) {
        const a = Math.random() * Math.PI * 2;
        const d = ring.inner + Math.random() * (ring.outer - ring.inner);
        const x = ring.x + Math.sin(a) * d;
        const z = ring.z + Math.cos(a) * d;
        const fromHim = Math.hypot(x - playerPos.x, z - playerPos.z);
        if (fromHim < 45 || fromHim > SPAWN_WITHIN) continue;
        if (!this.outskirtsFree(ring, x, z)) continue;
        if (!this.wasNight && Math.random() > dayWelcome(x, z)) continue; // (by day: off the ways, toward the woods)
        const kinds = wildKindsAt(x, z).filter((c) => c.spawnWeight > 0);
        const config = pickWeighted(kinds);
        if (!config) break;
        // (Round the towns they're the hard ones — above him, and worth more for it.)
        const roamer = this.spawnGang(config, { x, z }, (gx, gz) => this.outskirtsFree(ring, gx, gz), true);
        this.outskirtsOf.set(roamer, ring.id);
        break;
      }
      return; // one new gang a tick at most
    }
  }

  // ---------- The first road ----------

  /** Gangs met on the road from Splifford to the capital, the first time it's walked (see updateRoadGangs). */
  private roadGangs = new Set<Roamer>();
  private roadGangsSpawned = 0;
  private roadCheckAt = 0;

  /**
   * On the first walk from Splifford to the capital (`active`): gangs wait along the road ahead of him — a couple at a time, a dozen in
   * all — tougher than the wilds' usual and worth a good deal more XP, so he comes into Kushtar around level 5.
   */
  updateRoadGangs(active: boolean, playerPos: Vector3) {
    if (!active || this.clock < this.roadCheckAt || this.roadGangsSpawned >= ROAD_GANGS) return;
    this.roadCheckAt = this.clock + 1.5;
    const live = [...this.roadGangs].filter((r) => r.members.some((e) => !e.isDead() && Math.hypot(e.getPosition().x - playerPos.x, e.getPosition().z - playerPos.z) < 160));
    this.roadGangs = new Set(live);
    if (live.length >= 2) return;
    // The road ahead of him (toward the capital), 60–110 m on, a little off to one side.
    const road = KUSHTAR_ROAD_LINE;
    let nearest = 0;
    let best = Infinity;
    road.forEach((p, i) => {
      const d = Math.hypot(p.x - playerPos.x, p.z - playerPos.z);
      if (d < best) {
        best = d;
        nearest = i;
      }
    });
    if (best > 60) return; // (off the road: nothing laid on for him)
    let walked = 0;
    let i = nearest;
    const ahead = 60 + Math.random() * 50;
    while (i + 1 < road.length && walked < ahead) {
      walked += Math.hypot(road[i + 1].x - road[i].x, road[i + 1].z - road[i].z);
      i++;
    }
    const a = road[Math.max(0, i - 1)];
    const b = road[i];
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const side = (Math.random() < 0.5 ? -1 : 1) * (14 + Math.random() * 8);
    const spot = { x: b.x - ((b.z - a.z) / len) * side, z: b.z + ((b.x - a.x) / len) * side };
    if (!this.spawnable(spot.x, spot.z) || Math.hypot(spot.x, spot.z) < CITY_RADIUS + 40) return;
    const kinds = ["couchers", "kushers", "kushers", "couchers"] as const;
    const config = enemyArchetype(kinds[this.roadGangsSpawned % kinds.length]);
    const roamer = this.spawnGang(config, spot, undefined, false, ROAD_LEVEL_ABOVE);
    for (const e of roamer.members) e.xpBonus = ROAD_XP_BONUS;
    this.roadGangs.add(roamer);
    this.roadGangsSpawned++;
  }

  // ---------- The capital's patrols ----------

  /** The Holy Royal Knights patrolling Kushtar's streets (once the crown's against him), each a roaming gang of its own. */
  private patrols = new Set<Roamer>();
  private patrolCheckAt = 0;
  /** The knights at CAPITAL_POSTS (by post), while they stand. */
  private posted = new Map<number, Enemy>();

  /** Everyone out of sight through a cutscene (see Enemy.setSceneHidden), and back after. */
  setSceneHidden(hidden: boolean) {
    for (const e of this.enemies) e.setSceneHidden(hidden);
  }

  /**
   * The capital's Holy Royal Knights, while he's near it: a row before the palace and a pair at each gate standing guard, and pairs
   * walking the streets. Till Clipper's turned against the crown (`hunted`) they're his own order — they leave him be (unless he
   * strikes one); after, seeing him, they go for him at once. Let go once he's well off.
   */
  /** The story's flashbacks are on (King Zaza's day): the capital has none of its knights. */
  oldDays = false;

  updateCapitalPatrols(hunted: boolean, playerPos: Vector3, palaceStormed = false) {
    if (this.clock < this.patrolCheckAt) return;
    this.patrolCheckAt = this.clock + 1.5; // (looked at every second and a half)
    // (The flashbacks — King Zaza's day: no Holy Royal Knights yet. Anyone of theirs about is let go.)
    const near = !this.oldDays && Math.hypot(playerPos.x, playerPos.z) < CITY_RADIUS + 260;
    const live = [...this.patrols].filter((r) => r.members.some((e) => !e.isDead()));
    this.patrols = new Set(live);
    for (const [i, e] of this.posted) if (e.isDead() || !this.enemies.includes(e)) this.posted.delete(i);
    const calm = (e: Enemy) => e.getState() === "idle" || e.getState() === "wander";
    if (!near) {
      // Gone again once he's well off.
      for (const r of live) for (const e of r.members) if (calm(e)) e.despawnReady = true;
      for (const [i, e] of this.posted) {
        if (!calm(e)) continue;
        e.despawnReady = true;
        this.posted.delete(i);
      }
      return;
    }
    // Friend or foe, as the story has it now (one he's struck fights on either way).
    for (const r of live) for (const e of r.members) if (calm(e)) e.peaceful = !hunted;
    for (const e of this.posted.values()) if (calm(e)) e.peaceful = !hunted;
    // Storming the palace (the story's own knights stand there then — see the mission): its row of posts left empty.
    const palacePost = (i: number) => palaceStormed && i < PALACE_YARD.posts.length;
    for (const [i, e] of this.posted) {
      if (!palacePost(i) || !calm(e)) continue;
      e.despawnReady = true;
      this.posted.delete(i);
    }
    const knight = enemyArchetype("knight");
    // An empty post filled (not right under his nose: not within 30 m of it).
    for (const [i, post] of CAPITAL_POSTS.entries()) {
      if (this.posted.has(i) || palacePost(i) || Math.hypot(post.x - playerPos.x, post.z - playerPos.z) < 30) continue;
      const guard = this.spawnOne(knight, post, false, KNIGHT_LEVEL_ABOVE);
      guard.peaceful = !hunted;
      guard.postYaw = post.yaw;
      this.posted.set(i, guard);
      return; // one a look
    }
    // (No pairs walking the streets any more: they walked into walls. The knights stand their posts — see CAPITAL_POSTS.)
  }

  /** The Holy Royal Knights about the kingdom: pairs walking the roads between the towns. */
  private roadKnights = new Set<Roamer>();
  private roadKnightCheckAt = 0;

  /**
   * Once the crown's hunting him: pairs of Holy Royal Knights walking the roads from town to town all over the kingdom — a few
   * at a time about him (ROAD_KNIGHT_PAIRS), each turning up somewhere along a road out of his sight, and coming for him the moment
   * they see him. Before that (and in the flashbacks) there are none; one well off is let go.
   */
  updateRoadKnights(hunted: boolean, playerPos: Vector3) {
    if (this.clock < this.roadKnightCheckAt) return;
    this.roadKnightCheckAt = this.clock + 2;
    const live = [...this.roadKnights].filter((r) => r.members.some((e) => !e.isDead()));
    let gone = live.length < this.roadKnights.size;
    this.roadKnights = new Set(live);
    for (const r of live) {
      const p = r.members[0].getPosition();
      const calm = r.members.every((e) => e.getState() === "idle" || e.getState() === "wander");
      if (calm && (!hunted || this.oldDays || Math.hypot(p.x - playerPos.x, p.z - playerPos.z) > ROAD_KNIGHT_FORGET)) {
        for (const e of r.members) e.despawnReady = true;
        this.roadKnights.delete(r);
        gone = true;
      }
    }
    if (gone) {
      this.roadKnightCheckAt = this.clock + ROAD_KNIGHT_REST; // (a long while till the next pair)
      return;
    }
    if (!hunted || this.oldDays || this.roadKnights.size >= ROAD_KNIGHT_PAIRS) return;
    // Somewhere along a road, out of his sight but not far: a pair, walking it.
    for (let attempt = 0; attempt < 12; attempt++) {
      const li = 1 + Math.floor(Math.random() * (ROAD_LINES.length - 1)); // (not the road out of Splifford)
      const line = ROAD_LINES[li];
      const at = Math.floor(Math.random() * line.length);
      const spot = line[at];
      const d = Math.hypot(spot.x - playerPos.x, spot.z - playerPos.z);
      if (d < ROAD_KNIGHT_NEAR || d > ROAD_KNIGHT_FAR || Math.hypot(spot.x, spot.z) < CITY_RADIUS + 40) continue;
      const knight = enemyArchetype("knight");
      const side = (k: number) => ({ x: spot.x + (k ? 1.6 : -1.6), z: spot.z + (k ? 0.8 : -0.8) });
      const members = [0, 1].map((k) => this.spawnOne(knight, side(k), false, KNIGHT_LEVEL_ABOVE));
      for (const e of members) e.peaceful = false;
      const roamer: Roamer = { members, anchor: spot, target: null, restUntil: 0, pace: knight.walkSpeed * 0.75, route: { line, at, dir: Math.random() < 0.5 ? 1 : -1 } };
      this.roamers.push(roamer);
      this.roadKnights.add(roamer);
      return; // one pair a look
    }
  }

  /** A Survival Challenge's foes (see SurvivalMode). */
  private survivors = new Set<Enemy>();

  /**
   * One foe of a Survival Challenge at `at`: one of the wild kinds (fewer of the big ones), a level or so above the player's challenge
   * level, worth nothing as it falls (it pays out at the end), and after the player from the moment it's there.
   */
  /**
   * A challenge foe at `at` — its kind (or the wave's mix), levels above the player (or 1–2 under), or at a fixed level (`level`: the
   * Zombies runs, where the round sets it, whoever's playing).
   */
  spawnSurvivor(at: { x: number; z: number }, kind?: EnemyArchetypeId, levelAbove?: number, level?: number, round = 1): Enemy | null {
    const kinds = COMBAT_CONFIG.enemyArchetypes.filter((c) => c.region === "wild" && !c.mutant);
    const config = kind ? enemyArchetype(kind) : pickWeighted(kinds.map((c) => ({ ...c, spawnWeight: survivalWeight(c.id, round) })));
    if (!config) return null;
    const real = kind ? config : kinds.find((c) => c.id === config.id)!;
    // (1–2 levels under him — a boss, as many above as its run says.)
    const above = levelAbove ?? (Math.random() < 0.5 ? -1 : -2);
    const id = `survival-${real.id}-${Date.now().toString(36)}-${Math.floor(Math.random() * 100000)}`;
    const enemy = new Enemy(this.scene, id, real, at, level ?? this.levelFor(above), this.shadows, this.speech);
    enemy.noRewards = true;
    enemy.swarm = true;
    if (level === undefined) this.levelsAbove.set(enemy, above);
    this.enemies.push(enemy);
    this.survivors.add(enemy);
    enemy.provoke(SURVIVAL_LEASH);
    return enemy;
  }

  /** How many of the challenge's foes are still standing. */
  survivorsAlive(): number {
    let n = 0;
    for (const e of this.survivors) if (!e.isDead()) n++;
    return n;
  }

  /** Every challenge foe gone at once (the challenge is over). */
  clearSurvivors() {
    for (const e of this.survivors) {
      try {
        e.dispose();
      } catch (err) {
        console.error(`Enemy "${e.id}" dispose() threw:`, err);
      }
    }
    this.enemies = this.enemies.filter((e) => !this.survivors.has(e));
    this.survivors.clear();
    this.fx?.clear(); // (their orbs still in the air too)
  }

  /**
   * Now and then, out in the wilds, a mutant: alone, never more than one about, and only well away from the towns — a rare, deadly
   * meeting (see EnemyArchetypeConfig.mutant).
   */
  private trySpawnMutant(playerPos: Vector3) {
    if (this.clock < this.nextMutantAt || Math.random() > MUTANT_CHANCE) return;
    if (this.enemies.some((e) => e.config.mutant && !e.isDead() && !this.survivors.has(e))) return;
    const ids: EnemyArchetypeId[] = ["mutant1", "mutant2", "mutant3"];
    const config = enemyArchetype(ids[Math.floor(Math.random() * ids.length)]);
    const spot = this.pickSpawnSpot(playerPos, config);
    if (!spot) return;
    this.spawnOne(config, spot).setGrowth(WILD_MUTANT_HEIGHT / MUTANT_HEIGHT);
    this.nextMutantAt = this.clock + MUTANT_GAP;
  }

  /** Out in the wilds: one of the five kinds, picked by how common each is — with its escort or, now and then, a couple more of its own kind. */
  private trySpawnWild(playerPos: Vector3) {
    // Where he is decides how many: round the capital fewer, in the woods and round the Battle Area many more (see enemyHeat).
    let heat = enemyHeat(playerPos.x, playerPos.z);
    for (let k = 0; k < 4; k++) heat = Math.max(heat, enemyHeat(playerPos.x + Math.sin(k * 1.57) * 140, playerPos.z + Math.cos(k * 1.57) * 140));
    const cap = Math.max(2, Math.round(scaledCount(COMBAT_CONFIG.spawn.wildPopulation, QUALITY.enemyScale) * (0.3 + heat * WILD_HEAT_CAP)));
    const wildNow = this.alive((e) => e.config.region === "wild");
    if (wildNow >= cap) return;
    // A spot round the player first; whose territory it's in decides who turns up there.
    const spot = this.pickSpawnSpot(
      playerPos,
      COMBAT_CONFIG.enemyArchetypes.find((c) => c.region === "wild")!,
    );
    if (!spot || Math.random() > enemyHeat(spot.x, spot.z)) return;
    if (!this.wasNight && Math.random() > dayWelcome(spot.x, spot.z)) return; // (by day: off the ways, toward the woods — at night anywhere)
    const kinds = wildKindsAt(spot.x, spot.z).filter((c) => c.spawnWeight > 0 && this.alive((e) => e.config.id === c.id) < Math.max(1, scaledCount(c.maxPopulation, QUALITY.enemyScale)));
    const config = pickWeighted(kinds);
    if (!config) return;
    // (The King's archers keep mostly to the woods and about the villages.)
    if (config.kit === "archer" && forestDensity(spot.x, spot.z) < 0.15 && !hamletAt(spot.x, spot.z, 120) && Math.random() < 0.65) return;
    // (Most out on their own since 2026-11-29 — the user: more single enemies, fewer groups.)
    this.spawnGang(config, spot, undefined, false, undefined, Math.random() < LONE_SHARE);
  }

  /** One of the wild kinds at `spot`, with its escort or, now and then, a couple more of its own kind — a gang that roams from there (where `free` allows; by default anywhere out in the wilds). */
  private spawnGang(config: EnemyArchetypeConfig, spot: { x: number; z: number }, free?: (x: number, z: number) => boolean, tough = false, levels?: { min: number; max: number }, alone = false): Roamer {
    const ok = free ?? ((x: number, z: number) => this.spawnable(x, z));
    const group: { config: EnemyArchetypeConfig; at: { x: number; z: number } }[] = [{ config, at: spot }];
    const near = (k: number) => {
      const a = Math.random() * Math.PI * 2 + k;
      return { x: spot.x + Math.sin(a) * (2.5 + Math.random() * 3), z: spot.z + Math.cos(a) * (2.5 + Math.random() * 3) };
    };
    const [fewest, most] = config.packSize;
    const own = alone ? 1 : fewest + Math.floor(Math.random() * (most - fewest + 1));
    for (let k = 1; k < own; k++) group.push({ config, at: near(k) });
    if (config.escort && !alone) {
      const escort = enemyArchetype(config.escort.archetype);
      const n = config.escort.min + Math.floor(Math.random() * (config.escort.max - config.escort.min + 1));
      for (let k = 0; k < n; k++) group.push({ config: escort, at: near(k + own) });
    }
    const members = group.filter((m, i) => i === 0 || ok(m.at.x, m.at.z)).map((m) => this.spawnOne(m.config, m.at, tough, levels));
    const roamer: Roamer = { members, anchor: spot, target: null, restUntil: this.clock + Math.random() * ROAM_REST_MAX, pace: Math.min(...members.map((e) => e.config.walkSpeed)), free };
    this.roamers.push(roamer);
    return roamer;
  }

  /**
   * The gangs walk the country: the first of each to a spot not far from
   * where it turned up, the rest following in a loose file behind him, all
   * at the slowest one's pace; there they stand about a while, then move
   * on. A gang that's fighting (or anyone in it) is left to it; once they're
   * all calm again, they carry on. A beaten leader's place goes to the next.
   */
  private updateRoamers() {
    const living = new Set(this.enemies);
    this.roamers = this.roamers.filter((r) => {
      r.members = r.members.filter((e) => living.has(e) && !e.isDead());
      return r.members.length > 0;
    });
    for (const r of this.roamers) {
      const calm = r.members.every((e) => {
        const state = e.getState();
        return state === "idle" || state === "wander";
      });
      if (!calm) {
        r.members.forEach((e) => e.setFollowing(false)); // a fight: nobody marches on the spot meanwhile
        r.target = null;
        continue;
      }
      const leader = r.members[0];
      const lp = leader.getPosition();
      if (leader.lurking) continue; // (an archer lurking in the bushes: it stays put)
      if (!r.target && r.route) {
        // On along its road, a stretch at a time — turning back at either end (from one town to the next, and home again).
        const route = r.route;
        let next = route.at + route.dir * ROAD_STRETCH;
        if (next <= 0 || next >= route.line.length - 1) {
          route.dir = route.dir === 1 ? -1 : 1;
          next = Math.max(0, Math.min(route.line.length - 1, route.at + route.dir * ROAD_STRETCH));
        }
        route.at = next;
        r.target = route.line[next];
        leader.setWanderSpeed(r.pace);
        leader.setHome(r.target);
      }
      if (!r.target) {
        if (this.clock < r.restUntil) continue;
        for (let attempt = 0; attempt < 8 && !r.target; attempt++) {
          const a = Math.random() * Math.PI * 2;
          const d = ROAM_MIN + Math.random() * (ROAM_MAX - ROAM_MIN);
          const x = r.anchor.x + Math.sin(a) * d;
          const z = r.anchor.z + Math.cos(a) * d;
          if (Math.hypot(x - lp.x, z - lp.z) > 10 && (r.free ? r.free(x, z) : this.spawnable(x, z))) r.target = { x, z };
        }
        if (!r.target) {
          r.restUntil = this.clock + ROAM_REST_MIN;
          continue;
        }
        leader.setWanderSpeed(r.pace);
        leader.setHome(r.target);
      }
      const dx = r.target.x - lp.x;
      const dz = r.target.z - lp.z;
      if (Math.hypot(dx, dz) < 1.5) {
        r.target = null;
        if (r.route) continue; // (a road walked straight on: no standing about at every bend)
        r.members.forEach((e) => e.setFollowing(false)); // there: they stand about
        r.restUntil = this.clock + ROAM_REST_MIN + Math.random() * (ROAM_REST_MAX - ROAM_REST_MIN);
        continue;
      }
      // The rest in a loose file behind him, two abreast — a little quicker than him, so a straggler catches up.
      const len = Math.hypot(dx, dz);
      const fx = dx / len;
      const fz = dz / len;
      r.members.slice(1).forEach((e, i) => {
        const back = 2.2 * (1 + Math.floor(i / 2));
        const side = (i % 2 ? 1 : -1) * 1.4;
        e.setWanderSpeed(r.pace * 1.25);
        e.setFollowing(true);
        e.setHome({ x: lp.x - fx * back + fz * side, z: lp.z - fz * back - fx * side });
      });
    }
  }

  /** Round each city the player is near: its plugs, up to a few at a time, in the ring outside its walls. */
  private trySpawnPlugs(playerPos: Vector3) {
    const usual = Math.max(1, scaledCount(COMBAT_CONFIG.spawn.plugsPerCity, QUALITY.enemyScale));
    for (const [turf, ring] of Object.entries(TURFS) as [PlugTurf, (typeof TURFS)[PlugTurf]][]) {
      if (Math.hypot(ring.x - playerPos.x, ring.z - playerPos.z) > TURF_ACTIVE_DISTANCE + ring.outer) continue;
      const cap = turf === "kushtar" ? usual * CAPITAL_PLUGS : usual;
      if (this.alive((e) => this.turfOf.get(e) === turf) >= cap) continue;
      const kinds = COMBAT_CONFIG.enemyArchetypes.filter((c) => c.region === "city" && c.turf?.includes(turf));
      const config = pickWeighted(kinds);
      if (!config) continue;
      for (let attempt = 0; attempt < 10; attempt++) {
        const a = Math.random() * Math.PI * 2;
        const d = ring.inner + Math.random() * (ring.outer - ring.inner);
        const x = ring.x + Math.sin(a) * d;
        const z = ring.z + Math.cos(a) * d;
        const fromHim = Math.hypot(x - playerPos.x, z - playerPos.z);
        if (fromHim < config.spawnMinDistanceFromPlayer + 15 || fromHim > SPAWN_WITHIN) continue;
        if (isSettled(x, z) || isWater(x, z, 4) || giantShape(x, z) > 6) continue;
        if (Math.hypot(x - SPLIFFORD_CENTER.x, z - SPLIFFORD_CENTER.z) < SPLIFFORD_CLEAR_RADIUS + 40) continue;
        this.turfOf.set(this.spawnOne(config, { x, z }), turf);
        break;
      }
    }
  }

  private spawnOne(config: EnemyArchetypeConfig, spot: { x: number; z: number }, tough = false, levels?: { min: number; max: number }): Enemy {
    const id = `${config.id}-${Date.now().toString(36)}-${Math.floor(Math.random() * 100000)}`;
    const range = levels ?? (tough ? OUTSKIRTS_LEVEL_ABOVE : ENEMY_LEVEL_ABOVE);
    const above = range.min + Math.floor(Math.random() * (range.max - range.min + 1));
    const at = clearOfSolids(spot.x, spot.z, 1); // (never born inside a building)
    const enemy = new Enemy(this.scene, id, config, at, this.levelFor(above), this.shadows, this.speech);
    if (tough) enemy.goldMultiplier = OUTSKIRTS_GOLD;
    this.levelsAbove.set(enemy, above);
    this.enemies.push(enemy);
    return enemy;
  }

  private pickSpawnSpot(playerPos: Vector3, config: EnemyArchetypeConfig): { x: number; z: number } | null {
    // Round the player first (see LOCAL_SPAWN_MIN)…
    const min = Math.max(LOCAL_SPAWN_MIN, config.spawnMinDistanceFromPlayer);
    for (let attempt = 0; attempt < 10; attempt++) {
      const a = Math.random() * Math.PI * 2;
      const d = min + Math.random() * (LOCAL_SPAWN_MAX - min);
      const x = playerPos.x + Math.sin(a) * d;
      const z = playerPos.z + Math.cos(a) * d;
      if (this.spawnable(x, z)) return { x, z };
    }
    // …and if there's nowhere there (the player's deep in the capital), anywhere out in the wilds.
    for (let attempt = 0; attempt < 12; attempt++) {
      // Samples directly from the valid outside-city ring around world
      // origin, rather than as an offset from the player's own
      // position — the previous player-relative approach
      // (playerPos + up to spawnMaxDistanceFromPlayer in a random
      // direction) could never actually land past the city wall
      // whenever the player was well inside the city: with
      // spawnMaxDistanceFromPlayer maxing at 60 units against a
      // 200-unit CITY_RADIUS, no offset from a city-dwelling player's
      // own position could ever reach the ring at all. That was the
      // real reason lock-on never had anything to find — not a
      // targeting bug, but zero enemies ever actually spawning during
      // ordinary in-city play.
      const angle = Math.random() * Math.PI * 2;
      const ringDist = CITY_RADIUS + 10 + Math.random() * SPAWN_BELT_WIDTH;
      const x = Math.sin(angle) * ringDist;
      const z = Math.cos(angle) * ringDist;
      const distFromPlayer = Math.hypot(x - playerPos.x, z - playerPos.z);
      // Still respects "don't spawn on top of the player" via the min
      // distance; the max distance is no longer enforced at spawn time
      // — population caps already bound how many enemies exist, and
      // detectionRadius/lockOnRadius are what make a given enemy
      // actually relevant once the player gets near it, so a spawn
      // simply existing somewhere else in the ring isn't a problem the
      // way finding zero valid spawns at all was.
      if (distFromPlayer < config.spawnMinDistanceFromPlayer) continue;
      if (!this.spawnable(x, z)) continue;
      return { x, z };
    }
    return null;
  }

  /**
   * Story enemies (a mission's squad — content/story/missions.ts): placed
   * where the story wants them, rather than spawned in the wilds at
   * random. Each can wear a different skin or voice from its archetype's.
   * Returns their ids (MissionManager counts their deaths).
   */
  spawnSquad(
    members: {
      archetype: EnemyArchetypeId;
      x: number;
      z: number;
      skin?: CharacterSkinId;
      voice?: VoiceId;
      levelBonus?: number;
      name?: string;
      level?: number;
      above?: [number, number];
      flee?: { below: number; line: string };
      pace?: number;
      /** A mutant's height (m; its kind's own, MUTANT_HEIGHT, otherwise). */
      height?: number;
    }[],
  ): string[] {
    const ids: string[] = [];
    members.forEach((m, i) => {
      const base = COMBAT_CONFIG.enemyArchetypes.find((c) => c.id === m.archetype) ?? COMBAT_CONFIG.enemyArchetypes[0];
      const config: EnemyArchetypeConfig = { ...base, skin: m.skin ?? base.skin, voice: m.voice ?? base.voice, displayName: m.name ?? base.displayName };
      const id = `story-${m.archetype}-${Date.now().toString(36)}-${i}`;
      const above = m.above ? m.above[0] + Math.floor(Math.random() * (m.above[1] - m.above[0] + 1)) : Math.min(ENEMY_LEVEL_ABOVE.max, ENEMY_LEVEL_ABOVE.min + (m.levelBonus ?? 0));
      const fixed = m.level !== undefined ? Math.max(1, Math.min(MAX_CHARACTER_LEVEL, m.level)) : null;
      const enemy = new Enemy(this.scene, id, config, { x: m.x, z: m.z }, fixed ?? this.levelFor(above), this.shadows, this.speech);
      if (fixed === null) this.levelsAbove.set(enemy, above);
      if (m.flee) enemy.fleeWhenLow(m.flee.below, m.flee.line);
      if (m.height && base.mutant) enemy.setGrowth(m.height / MUTANT_HEIGHT);
      if (m.pace) enemy.paceFactor = m.pace;
      this.enemies.push(enemy);
      ids.push(id);
    });
    return ids;
  }

  /** Removes enemies straight away (a squad from a mission that's been left behind). */
  removeEnemies(ids: string[]) {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      if (!ids.includes(this.enemies[i].id)) continue;
      try {
        this.enemies[i].dispose();
      } catch (err) {
        console.error(`Enemy "${this.enemies[i].id}" dispose() threw:`, err);
      }
      this.enemies.splice(i, 1);
    }
  }

  /** The player's level changed: every enemy is re-leveled in place (keeping its health fraction and its 1-3 levels below the player). */
  setPlayerLevel(level: number) {
    this.playerLevel = level;
    // (Not the story's own fights: their levels are fixed — see spawnSquad.)
    for (const enemy of this.enemies) {
      const above = this.levelsAbove.get(enemy);
      if (above !== undefined) enemy.setLevel(this.levelFor(above));
    }
  }

  private levelFor(above: number): number {
    return Math.max(1, Math.min(MAX_CHARACTER_LEVEL, this.playerLevel + above));
  }

  getAllAsCombatants(): Combatant[] {
    return this.enemies.some((e) => e.allied) ? this.enemies.filter((e) => !e.allied) : this.enemies;
  }

  getAllEnemies(): Enemy[] {
    return this.enemies;
  }

  getEnemyById(id: string): Enemy | undefined {
    return this.enemies.find((e) => e.id === id);
  }

  dispose() {
    this.enemies.forEach((e) => e.dispose());
    this.enemies = [];
    this.fx?.dispose();
    this.fx = null;
  }
}
/** One of `options`, each as likely as its spawnWeight. */
function pickWeighted(options: EnemyArchetypeConfig[]): EnemyArchetypeConfig | null {
  const total = options.reduce((sum, o) => sum + o.spawnWeight, 0);
  if (total <= 0) return null;
  let roll = Math.random() * total;
  for (const o of options) {
    roll -= o.spawnWeight;
    if (roll <= 0) return o;
  }
  return options[options.length - 1];
}
