// src/babylon/core/GameEngine.ts
import "./ktx2Local"; // (the texture decoder from our own files, before anything loads)
import { Atmosphere } from "./Atmosphere";
import { MotionFx } from "./MotionFx";
import { ParticleCuller } from "./ParticleCuller";
import { PERSONAS, type PersonaId } from "../../content/story/personas";
import {
  type Effect,
  AbstractMesh,
  type Plane,
  Color3,
  ImageProcessingConfiguration,
  Color4,
  DefaultRenderingPipeline,
  Frustum,
  ColorCurves,
  DirectionalLight,
  Engine,
  GlowLayer,
  HemisphericLight,
  KeyboardEventTypes,
  Logger,
  Mesh,
  Node,
  MeshBuilder,
  Scene,
  ShadowGenerator,
  Matrix,
  SphericalPolynomial,
  Vector3,
  Viewport,
} from "@babylonjs/core";
import { QUALITY, markLoadSettled, markLoadStarted, markPlaying, noteGpuLost, screenRenderScale } from "./Quality";
import { applySurfaceGrain } from "../world/SurfaceGrain";
import { CityBuilder, CITY_SPAN, WALL_RADIUS } from "../world/CityBuilder";
import { CrowdManager } from "../characters/CrowdManager";
import { ADEL_RING_OUTER_RADIUS } from "../world/Districts";
import { inKushtarHouse, KUSHTAR_GARDENS, KUSHTAR_HOUSES, nearestKushtarStreet, plazaDepth, SMALL_SQUARES } from "../../content/cities/kushtar/plan";
import { DistrictTracker } from "../world/DistrictTracker";
import { DoorstepGreeterManager } from "../characters/DoorStepGreeterManager";
import { LoadingTracker } from "./LoadingTracker";
import { EventBridge } from "./EventBridge";
// Side-effect import — registers createDefaultEnvironment() and its sibling
// helpers onto Scene. This is a `declare module` augmentation, not part of
// the main @babylonjs/core barrel export by default (the same category of
// thing as the glTF loader plugin) — checked this directly rather than
// assuming it'd just be there.
import "@babylonjs/core/Helpers/sceneHelpers";
import { NPCManager } from "../characters/NPCManager";
import { CombatManager } from "../combat/CombatManager";
import { SurvivalMode, type SurvivalChoice, type SurvivalRecords } from "../survival/SurvivalMode";
import { endlessPrize, endlessPrizeLevel, survivalOption, type SurvivalOptionId } from "../../content/survival/options";
import { EnemyManager } from "../combat/EnemyManager";
import type { Enemy } from "../combat/Enemy";
import { ShieldHitFx } from "../combat/ShieldHitFx";
import { DamageNumbers } from "../combat/DamageNumbers";
import { GoldManager } from "../progression/GoldManager";
import { killXp, purchaseXp, ProgressionSystem, type ProgressionSnapshot } from "../progression/Progression";
import { playLevelUpEffect } from "../progression/LevelUpEffect";
import type { StatName } from "../../types";
import { PlayerController, type AbilitySlot } from "../player/PlayerController";
import { SkyBuilder } from "../world/SkyBuilder";
import { Fireflies } from "../world/Fireflies";
import { WindDrift } from "../world/WindDrift";
import { VillageLife } from "../world/VillageLife";
import { MatchSession, type MatchStart, type NetLink } from "../net/MatchSession";
import { LocalAuthority, ZombiesRun, type RunAuthority, type WorkbenchRow, type ZombiesView } from "../survival/ZombiesRun";
import { WeatherSystem } from "../world/WeatherSystem";
import { villagePlan } from "../../content/cities/towns/villageLayouts";
import { buildWells } from "../world/WellModels";
import { GrassBlades } from "../world/GrassBlades";
import { ChimneySmoke } from "../world/ChimneySmoke";
import { CITY_RADIUS, coastAt, isDeepWater, ruinsCeilingAt, sampleGroundHeight, sampleTerrainHeight, TerrainBuilder } from "../world/TerrainBuilder";
import { VegetationBuilder } from "../world/VegetationBuilder";
import { SPLIFFORD_TREE_SPOTS, VillageBuilder } from "../world/VillageBuilder";
import { TownBuilder } from "../world/TownBuilder";
import { SkeletalCharacter, preloadCharactersInBackground } from "../characters/SkeletalCharacter";
import { HAMLET_BUILDINGS, TOWN_BUILDINGS, TOWN_DESIGNS, townStreets } from "../../content/cities/towns";
import type { GraphicsSettings } from "../../services/settings/settings";
import {
  HAMLET_SITES,
  RURAL_HOMES,
  NAMED_ROADS,
  OUTSKIRT_SPOTS,
  ROAD_HALF_WIDTH,
  SPLIFFORD_CENTER,
  SPLIFFORD_CLEAR_RADIUS,
  hamletAt,
  isWater,
  climateWeight,
  onRiverVillageBridge,
  townAt,
  type HamletSite,
  type Point,
  BATTLE_GATE,
  BATTLE_ARENA,
  type ArenaSite,
  RUINS_SKULL,
  inBattleArea,
  inWyvernRest,
  inLostRuins,
  inRuinsCave,
} from "../../content/world/geography";
import { MAGIC_PER_FOE_HEALTH, MAGIC_PER_KILL, SOULS_TO_UNLOCK, isMagicElement, type MagicElement } from "../../content/magic";
import { RiverBuilder } from "../world/RiverBuilder";
import { HashenzaBuilder } from "../world/HashenzaBuilder";
import { CITY_BRIDGES, DOORSTEPS, LANDING_SQUARE, MAINLAND_PLAZA, MAIN_BRIDGE, PIAZZA, bridgeWalk, hashenzaSolid, inHashenza, planToWorld } from "../../content/world/hashenza";
import { buildCrowdChat, crowdTitle, type CrowdPlace } from "../../content/dialogue/crowdChatter";
import type { DialogueTree } from "../../types";

/** The middle of Hashenza's piazza (where its crowd stands about). */
const HASHENZA_PIAZZA = planToWorld(PIAZZA.u - 3, PIAZZA.w + 2);
import { SmokeEffect } from "../world/SmokeEffect";
import { VillageFire } from "../world/VillageFire";
import { ArenaBarrier } from "../world/ArenaBarrier";
import { DRAGON_BEATEN, DRAGON_BOSS, DragonBoss, type DragonBarView } from "../dragon/DragonBoss";
import { ObjectiveBeacon } from "../world/ObjectiveBeacon";
import { HORSE_STALL, SPLIFFORD } from "../../content/cities/splifford";
import type { Objective } from "../../content/story/types";
import { CutsceneActors } from "../cutscenes/CutsceneActors";
import { ENVIRONMENT_TEXTURE_URL } from "../../content/assetPaths";
import { type GovernorStep, PerformanceGovernor } from "./PerformanceGovernor";
import { charactersSettled, setCharacterLoadBurst, setLoadingScreen } from "../characters/characterBudget";
import { WildsBuilder } from "../world/WildsBuilder";
import { GrassBuilder, MEADOW_CARPET, MEADOW_CARPET_FAR, MEADOW_FAR, MEADOW_FLOWERS, MeadowGrass } from "../world/GrassBuilder";
import type { WeaponKind } from "../combat/Weapons";
import { getGunConfig } from "../combat/CombatConfig";
import { getCity, STARTING_CITY_ID } from "../../content/cities";
import type { CityDefinition } from "../../content/cities/cityTypes";
import type { WorldPosition } from "../../types";
import { InteractableManager } from "../interaction/InteractableManager";
import { CutsceneDirector } from "../cutscenes/CutsceneDirector";
import type { CutsceneDefinition, CutsceneEvent } from "../cutscenes/types";
import { CUTSCENES, type CutsceneId } from "../../content/cutscenes";
import type { SaveGame } from "../../../shared/save";
import { START_WEAPON, cauldronCostFor } from "../../../shared/zombies";
import { MissionManager, type MissionStatus } from "../story/MissionManager";
import { StatsTracker } from "../progression/StatsTracker";
import { ChallengeTracker, type ChallengesSnapshot } from "../progression/ChallengeTracker";
import { LootChestManager } from "../world/LootChestManager";
import type { ChestRarity } from "../../content/loot/loot";

/** Everything the engine itself keeps in a save (the UI adds gold, items, weapons and reputation). */
/** How far over High Haven (m) the Sleeping Giant's ground may rise before it's closed (see keepOffTheGiant). */
const MOUNTAIN_CLOSED_ABOVE = 14;

/** Up the Sleeping Giant: now and then (this share of the bands) a mutant waits with a band, standing between these heights (m). */
const MOUNTAIN_MUTANT_CHANCE = 0.08;
const MOUNTAIN_MUTANT_HEIGHT = { min: 4, max: 5 };
/**
 * The Gatekeeper (see updateGatekeeper): his height (m), how near (m) he's there, and how near the first time (outside a mutant's
 * sight, so the scene comes before he'd see him himself); his roar's length (s), and his strength as a boss.
 */
const GATEKEEPER_HEIGHT = 10;
const GATEKEEPER_NEAR = 150;
const GATEKEEPER_MEET = 55;
const GATEKEEPER_ROAR_SECONDS = 4;
const GATEKEEPER_BOSS = { name: "The Gatekeeper", health: 0.55, damage: 0.6, moves: ["leap", "slam"] as BossMove[], moveGap: 1.2 };
/** Story flags: he's been met (his scene's played), and beaten (he's gone for good). */
const GATEKEEPER_MET = "gatekeeper-met";
const GATEKEEPER_BEATEN = "gatekeeper-beaten";

/** An Endless boss's chest when there's no weapon left he hasn't got: this much gold instead. */
const ENDLESS_PRIZE_GOLD = 1500;

/** How long the HUD takes to fade away before a cutscene starts (ms). */
const CUTSCENE_LEAD_MS = 1000;

export type EngineState = Pick<SaveGame, "progression" | "vehicles" | "world" | "stats" | "loot" | "challenges" | "garage" | "shield" | "survival" | "magic"> & {
  player: Omit<SaveGame["player"], "gold" | "equippedWeapon" | "ownedWeapons">;
  story: Omit<SaveGame["story"], "reputation">;
};

export interface GameEngineOptions {
  /** Continue from this save (null/undefined: a new game). */
  save?: SaveGame | null;
  /**
   * Picking up after a page refresh: skip the opening shot and fade straight
   * in where the player was (a mission cutscene that was cut off still replays).
   */
  resume?: boolean;
  /** A Multiplayer match (the save is his character — nothing of it is written back from here; the server pays what it pays). */
  multiplayer?: { link: NetLink; start: MatchStart };
}
import { SoundManager } from "../audio/SoundManager";
import { SpeechBubbles } from "../speech/SpeechBubbles";
import { Budmobile, BUDMOBILE_INTERACT_RADIUS } from "../vehicles/Budmobile";
import { Horse, HORSE_ID, HORSE_INTERACT_RADIUS } from "../vehicles/Horse";
import { BUDMOBILE } from "../../content/vehicles/vehicles";
import { GroundItems, type GroundItem } from "../world/GroundItems";
import { STORY_EMPTIED_PLACES } from "../../content/story/places";
import { arrivalAt } from "../../content/cutscenes/story/arrivals";
import { buildColliderIndex } from "./ColliderIndex";
import { BattleAreaBuilder } from "../world/BattleAreaBuilder";
import { LostRuinsBuilder } from "../world/LostRuinsBuilder";
import { SHIELD_MAX_LEVEL } from "../../content/items/shield";
import { GARAGE_UPGRADES, NO_UPGRADES, garageTuning, type GarageLevels, type GarageUpgradeId } from "../../content/vehicles/garage";
import { GiantBuilder } from "../world/GiantBuilder";
import { BUD_AT_HIGH_HAVEN, HAZE_CAVE, OLD_COURT } from "../../content/story/places";
import { GhostFigure } from "../characters/GhostFigure";
import { GATEKEEPER, GIANT_BOUNDS, GIANT_ENCOUNTERS, HIGH_HAVEN, giantShape, giantWayPoint } from "../../content/world/giant";
import { COMBAT_CONFIG, type EnemyArchetypeId } from "../combat/CombatConfig";
import type { BossMove } from "../../content/survival/options";
import { installAnimatableThrottle, installBoundsMemoryPatch, installMaterialDirtyPatch, installParticleBudget, installSkeletonPosePatch } from "./materialDirtyPatch";

installMaterialDirtyPatch();
installBoundsMemoryPatch();
installParticleBudget(QUALITY.particleScale);
installSkeletonPosePatch();
installAnimatableThrottle();

/** How long "YOU DIED" shows before the screen fades to black and the player respawns. */
const DEATH_SCREEN_MS = 3500;
/** Fades to and from black (death respawn, resting at a safe house). */
const FADE_OUT_MS = 450;
const FADE_IN_MS = 600;
/** Time spent "asleep" in the dark at a safe house. */
const REST_DARK_MS = 700;
/** A short beat after everything has loaded before the intro starts moving. */
const INTRO_START_DELAY_MS = 300;
/** Play starts by this point even if something never finishes loading (a slow phone, a stuck file). */
const LOAD_MAX_WAIT_MS = 60_000;
/** How often the loading screen hears how far the load has got. */
const LOADING_REPORT_MS = 150;

/** How much brighter everything is lit at night — the eye adjusting to the dark. */
const NIGHT_EYE = 0.25;
/** The hour Survival's fought at (0 sunrise, 0.25 noon): late morning, the sun high. */
const SURVIVAL_TIME_OF_DAY = 0.2;
const DAY_LENGTH_SECONDS = 600; // one full day/night cycle — slow enough that the light drifts rather than visibly sweeps
const GROUND_OFFSET = 1;

function districtCrowdSeed(n: number): number {
  const s = Math.sin(n * 78.233 + 12.9898) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Splits a target NPC total for one district into multiple small
 * CrowdManager groups (rather than one huge group at a single point,
 * which reads as a mob, not dispersed townsfolk), scattered across that
 * district's own actual geometry — the Adelsviertel's full ring
 * (bearingCenterDeg=null), or an outer Bezirk's bearing wedge otherwise —
 * using the same deterministic sine-hash seeding CityBuilder itself uses
 * for procedural placement, so the layout is stable across reloads
 * rather than reshuffling every time. This is what actually makes "each
 * district has a set number of NPCs" a real, checkable number instead of
 * an ad-hoc scatter of hand-picked points.
 *
 * `wanderRadius` (default 16, was a fixed 6) is each group's own roaming
 * radius around its spawn point — 6 was reported as reading like tight
 * little clumps with visible gaps between them, since with ~13 spawn
 * points fanned across a district spanning well over a hundred units,
 * a 6-unit wander circle is small enough that neighboring groups' own
 * territories never come close to meeting. 16 is sized against the
 * district's own geometry (see the call sites below): with 13-14 points
 * spread across ~130 radial units and a 110° bearing fan, the rough
 * average spacing between neighboring spawn points works out to roughly
 * 25-30 units, so a 16-unit wander radius means adjacent groups' ranges
 * genuinely overlap rather than leaving dead space between them, without
 * being so large that every group in the district blurs into one mass.
 */
/** A point in the capital moved onto its nearest street (its people gather in the streets and on the plaza, not in the houses). */
function onCityStreet(p: { x: number; z: number }): { x: number; z: number } {
  if (plazaDepth(p.x, p.z) > 1) return p;
  const near = nearestKushtarStreet(p.x, p.z);
  return near ? { x: near.x, z: near.z } : p;
}
/** Where the capital's people may stand: anywhere but in a house. */
const cityWalkable = (x: number, z: number) => !inKushtarHouse(x, z, 0.45);

function generateDistrictCrowdManagers(
  scene: Scene,
  shadows: ShadowGenerator,
  seedOffset: number,
  totalCount: number,
  groupSize: number,
  innerRadius: number,
  outerRadius: number,
  bearingCenterDeg: number | null,
  bearingSpreadDeg: number,
  wanderRadius = 26, // was 16 — "more spread out throughout their respective districts": each group's own NPCs were clustering tightly around their one spawn point within the district; a wider radius per group is what actually spreads that clustering out, not more groups or a wider spawn-center spread (which was already fairly even, since spawn centers are already picked at a random bearing/radius across the whole district ring)
): CrowdManager[] {
  const managers: CrowdManager[] = [];
  let remaining = totalCount;
  let i = 0;
  while (remaining > 0) {
    const count = Math.min(groupSize, remaining);
    const s1 = districtCrowdSeed(seedOffset + i * 2);
    const s2 = districtCrowdSeed(seedOffset + i * 2 + 1);
    const bearing = bearingCenterDeg === null ? s1 * 360 : bearingCenterDeg + (s1 - 0.5) * 2 * bearingSpreadDeg;
    const radius = innerRadius + s2 * (outerRadius - innerRadius);
    const rad = (bearing * Math.PI) / 180;
    const x = radius * Math.sin(rad);
    let z = radius * Math.cos(rad);
    // Same lake-clearance rule generateOutskirtsHomesteads() (CityBuilder)
    // respects — nudges a point that would land in the lake itself just
    // outside that band rather than skipping the group (and its share of
    // the district's total) entirely.
    if (z < -80 && Math.abs(x) < 32) z = -75;
    managers.push(new CrowdManager(scene, onCityStreet({ x, z }), wanderRadius, count, 1.5, shadows, "wander", false, { walkable: cityWalkable }));
    remaining -= count;
    i++;
  }
  return managers;
}

/**
 * Owns the whole 3D world: engine, scene, terrain, city, sky, lighting,
 * player, NPCs, crowd, vehicles, and the day/night cycle. React
 * never touches Babylon objects directly — it talks to this class and
 * listens on `bridge`.
 */
/** Places the story has emptied of their people, from the moment a story flag says so (content/story/places). */
const EMPTIED_PLACES = STORY_EMPTIED_PLACES;
/** Merged houses and streets aren't drawn beyond this (see mergeStaticMeshes). */
const STATIC_DRAW_DISTANCE = 620;
/** Static city pieces safe to merge by material (see GameEngine.mergeStaticMeshes) — nothing finds these by name or changes them after building. */
const MERGEABLE_MESH_PREFIXES = ["city-batch-", "groundpatch-", "minor-sidewalk-", "lamp-pole-", "lamp-head-", "road-", "sidewalk-"];
/** Side of the square patches merged pieces are grouped into: big enough to cut draws several-fold, small enough that off-screen patches still get skipped. */
const STATIC_MERGE_CELL = 140;

/**
 * Day and night colours of the haze and of the sky's fill light (see updateDayNightCycle). The look is a northern one, after Skyrim:
 * a pale blue-grey distance, cool blue shade against a warm sun that turns gold low in the sky (and tints the haze toward it at dawn
 * and dusk), and cold, deep-blue nights.
 */
// (2026-11-14, from the user's references — a misty forest, a toxic green sky: a soft blue-green grey fog by day, a near-black green at
// night; overhead a dark teal-green sky. Before: murky grey-teal (0.38, 0.44, 0.45) / (0.03, 0.04, 0.065); first a storybook sky-blue.)
// (2026-11-15: lighter — "too dark, looks like a horror game": a milky pale green-grey mist, a fresher green sky, nights less black.
// Before: (0.3, 0.38, 0.36) / (0.03, 0.055, 0.05), zenith (0.09, 0.22, 0.17) / (0.015, 0.04, 0.032).)
const DAY_FOG = new Color3(0.6, 0.67, 0.64); // (2026-12-22: the sky now really is this colour — it was drawn a good deal lighter, and the land stood dark against it; between the two. Was 0.4, 0.47, 0.44) // (darker and more cinematic 2026-11-29 — was 0.56, 0.65, 0.6; not the horror-dark of 2026-11-12)
const NIGHT_FOG = new Color3(0.105, 0.155, 0.165);
const DAY_ZENITH = new Color3(0.38, 0.52, 0.54); // (as it always looked: 0.18, 0.32, 0.27 drawn too light — see DAY_FOG)
const NIGHT_ZENITH = new Color3(0.1, 0.165, 0.2); // (as bright as the night sky always looked — see DAY_FOG)
/** The haze at dawn and dusk, toward the low sun. */
const GOLDEN_FOG = new Color3(0.6, 0.5, 0.36); // (a soft, warm-green dusk)
/** The cinematic haze's tint on a computer (see CINEMATIC_FOG). */
const CINEMATIC_FOG_TINT = new Color3(0.54, 0.64, 0.6); // (the mist's own pale grey-green)
const DAY_SKY_LIGHT = new Color3(0.74, 0.84, 0.78); // (the green sky's light: a soft green-tinted fill)
const NIGHT_SKY_LIGHT = new Color3(0.32, 0.46, 0.5);
const DAY_GROUND_LIGHT = new Color3(0.36, 0.35, 0.27);
/** The environment map's light, tinted toward the sky's (see tintEnvironment): DAY_SKY_LIGHT's hue at the map's own brightness. */
const ENVIRONMENT_TINT = new Color3(0.86, 1, 0.92);
/** What the ground gives back of the sun, by what it is. */
const FIELD_BOUNCE = new Color3(0.42, 0.46, 0.24);
const PAVING_BOUNCE = new Color3(0.62, 0.52, 0.38);
const SNOW_BOUNCE = new Color3(0.8, 0.88, 1);
const NIGHT_GROUND_LIGHT = new Color3(0.09, 0.12, 0.12);
const MOON_LIGHT = new Color3(0.5, 0.62, 0.88);
const NOON_SUN = new Color3(1, 0.97, 0.88); // (a soft, warm sun through the mist)
const LOW_SUN = new Color3(0.95, 0.52, 0.34);

function smoothstep01(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

/**
 * How much of the world is drawn at each detail level (shares of the full
 * distances): forests (detailed / at all), grass, and the small details on
 * houses. The PerformanceGovernor moves between them.
 */
const DETAIL_LEVELS = [
  // (The forests reach far at every level — fewer of them now, they're cheap, and a land that empties of trees as the frame rate
  // dips read as the trees being gone.)
  { forestNear: 0.5, forestFar: 0.8, grass: 0.45, houseDetails: 0.35 },
  { forestNear: 0.6, forestFar: 0.85, grass: 0.6, houseDetails: 0.45 },
  { forestNear: 0.75, forestFar: 0.9, grass: 0.75, houseDetails: 0.65 },
  { forestNear: 0.9, forestFar: 0.95, grass: 0.9, houseDetails: 0.85 },
  { forestNear: 1, forestFar: 1, grass: 1, houseDetails: 1 },
];

/** The loading screen waits this long at most for the people around the player to load. */
const CHARACTER_WAIT_MAX_MS = 10_000;
/** After a cutscene, the screen stays dark at most this long for the world around the player to finish loading. */
const POST_CUTSCENE_WAIT_MS = 2500;
/** The longest a cutscene waits for its cast to load before it rolls anyway (see startCutscene). */
const ACTORS_WAIT_MS = 5000;
/** …after first waiting this long without darkening it (usually all it takes). */
const POST_CUTSCENE_QUIET_WAIT_MS = 400;

/** Chapter Five: the mission the Haze Cave's ghost waits through, and its flags — met (its scene played), taught (it's told him how). */
const GHOST_MISSION = "k5-ghost";
const GHOST_MET = "ghost-met";
const GHOST_TAUGHT = "ghost-taught";

/** A story boss fight's ring of light: this much wider than its objective's arena (and the dome over it as much taller — see ArenaBarrier). */
const ARENA_GROW = 1.3;

/** The motion effect's share on medium graphics (and Auto's middle quality). */
const MOTION_FX_MEDIUM = 0.55;

export class GameEngine {
  engine!: Engine;
  scene!: Scene;
  bridge!: EventBridge;

  private player!: PlayerController;
  private npcManager!: NPCManager;
  private combatManager!: CombatManager;
  private enemyManager!: EnemyManager;
  private damageNumbers!: DamageNumbers;
  private shieldHitFx: ShieldHitFx | null = null;
  private currentBrightness = 1; // set each frame by updateDayNightCycle, read by updateCombat
  private goldManager!: GoldManager;
  private progression!: ProgressionSystem;
  private grass!: GrassBuilder;
  private meadowGrass!: MeadowGrass;
  private grassBlades: GrassBlades | null = null;
  private chimneySmoke: ChimneySmoke | null = null;
  /** Has a just-made mesh drawn from this very frame, for what replaces another in place (see setupSpatialCulling; left to itself, Babylon tells of a new mesh a moment late). */
  private drawFromNow: ((mesh: AbstractMesh) => void) | null = null;
  private farGrass!: MeadowGrass;
  private carpetGrass!: MeadowGrass;
  private flowers!: MeadowGrass;
  private carpetFar!: MeadowGrass;
  private crowdManagers: CrowdManager[] = [];
  /** A cutscene's empty streets (CutsceneDefinition.hideCrowdsNear), and when the crowds were last checked against the story. */
  private sceneCrowdsHidden: { x: number; z: number; radius: number } | null = null;
  private crowdSuppressionTimer = 0;
  private waypointTimer = 0;
  private pipeline: DefaultRenderingPipeline | null = null;
  /** Keeps Quality's crash note (PLAYING_KEY) to while the game's actually in front of the player. */
  private visibilityHandler: (() => void) | null = null;
  /** The graphics are the game's own adaptive choice (the PerformanceGovernor's), not fixed by the player in the settings. */
  private graphicsAuto = true;
  private currentScale = 1;
  /** The player's grass setting, as a share of each detail level's grass range. */
  private grassShare = 1;
  private shadowCull: (() => void) | null = null;
  private shadowCullTimer = 0;
  private waypoint: { x: number; z: number } | null = null;
  private doorstepGreeters!: DoorstepGreeterManager;
  private districtTracker!: DistrictTracker;
  private city!: CityBuilder;
  private towns!: TownBuilder;
  private giant!: GiantBuilder;
  /** The enemies waiting along the way up the Sleeping Giant: each spot's squad (while it's about), and when it may come back. */
  private giantEncounters = GIANT_ENCOUNTERS.map((spot) => ({ spot, ids: [] as string[], readyAt: 0 }));
  /** The Gatekeeper, while he's there (see updateGatekeeper). */
  private gatekeeperId: string | null = null;
  private giantEncounterTimer = 0;
  private river!: RiverBuilder;
  private hashenza!: HashenzaBuilder;
  private battleArea!: BattleAreaBuilder;
  private lostRuins!: LostRuinsBuilder;
  private raidSmoke: SmokeEffect | null = null;
  /** Splifford burning, and its ruins smouldering after (Chapter Three — see the flags in update). */
  private villageFire: VillageFire | null = null;
  /** A story boss fight under way (see startBossFight): the boss, its ring, where the story takes over, and whether it has. */
  private bossFight: { id: string; allies: string[]; arena: { x: number; z: number; radius: number }; until: number; barrier: ArenaBarrier; broken: boolean; clearAt: number } | null = null;
  /** The current cutscene's cast, while one plays. */
  private cutsceneActors: CutsceneActors | null = null;
  private wilds!: WildsBuilder;
  private sky!: SkyBuilder;
  private fireflies!: Fireflies;
  private zombiesRun!: ZombiesRun;
  /** How many of each strain he carries (mirrored from the bag by GameScreen — a Zombies run's pick-ups stop at five). */
  private inventoryCounts = new Map<string, number>();
  private weather!: WeatherSystem;
  private ambient!: HemisphericLight;
  private characterFill!: HemisphericLight;
  private sun!: DirectionalLight;
  private shadowGenerator!: ShadowGenerator;
  private governor!: PerformanceGovernor;

  private elapsed = 0;
  /** The city the player is in. */
  private cityDef!: CityDefinition;
  /** Where the player comes back after dying — the city's spawn point until saving is added. */
  private respawnPoint!: WorldPosition;
  private interactables!: InteractableManager;
  private groundItems!: GroundItems;
  private cutscenes!: CutsceneDirector;
  private disposed = false;
  private sounds = new SoundManager();
  private budmobile!: Budmobile;
  /** The horse at the safe house in Splifford (see vehicles/Horse). */
  private horse!: Horse;
  private survival!: SurvivalMode;
  private speech!: SpeechBubbles;
  /** Player input is on only when nothing is holding it off: */
  private inputEnabled = true;
  /** — a menu/dialogue/overlay in React, */
  private uiPaused = false;
  /** — or a cutscene, a safe-house rest or the death sequence in the engine. */
  private sequenceRunning = false;
  private positionSyncTimer = 0;
  private lastAimingState = false;
  private static readonly ENEMY_HEALTHBAR_AIM_RANGE = 70;
  /** Within this far, an enemy's name and health always show. */
  private static readonly ENEMY_HEALTHBAR_SEEN_RANGE = 45;
  private static readonly ENEMY_HEALTHBAR_AFTER_HIT_SECONDS = 4;
  private static readonly POSITION_SYNC_INTERVAL = 0.1; // throttle React updates to ~10/sec
  /**
   * Atmospheric haze. Plain exponential (not squared) fog: it fades the
   * middle distance gently and keeps going, so far hills and the mountain
   * ring stay visible as soft silhouettes instead of vanishing — the
   * Skyrim view. Weather multiplies it (see updateDayNightCycle).
   */
  /** Exponential-squared fog: the near field stays crisp and the haze thickens with distance (half gone at ~380 m on a clear day). */
  /** A computer's look: a little more haze, softly tinted (a phone keeps its clearer air — and its fill rate). */
  private static readonly CINEMATIC_FOG = false; // (off since 2026-11-16: on High it thickened and tinted the fog; the user found the plain fog of Medium more real)
  private static readonly BASE_FOG_DENSITY = 0.007; // (0.0055 till 2026-11-27 — the user: no silhouettes in the distance: the first ~40 m still clear, three-quarters gone by 200 m, nothing left past ~250 m) // (squared fog: the first ~40 m clear, half gone by ~150 m, nothing past ~320 m — a smooth fall-off, no wall; the user wanted to see further than 0.0085) // (exponential, not squared: about half way into the haze at 230 m, nine tenths by 770 m — a smooth fade into blue)

  private missions!: MissionManager;
  private stats!: StatsTracker;
  /** The night glow (desktop) — it draws the whole scene a second time, so only once it's getting dark (see updateDayNightCycle). */
  private glowLayer: GlowLayer | null = null;
  private windDrift: WindDrift | null = null;
  /** The motes and gnats in the air of the villages and towns (see VillageLife). */
  private villageLife: VillageLife | null = null;
  /** Off with the graphics settings' "effects" off: the glow draws the whole scene a second time at night. */
  private glowAllowed = true;
  private challenges!: ChallengeTracker;
  private loot!: LootChestManager;
  /** The weapons the player has (React owns the list; told here for the chests' loot). */
  private ownedWeapons = new Set<WeaponKind>();

  /** Made with GameEngine.create — the world is built in stages, which a constructor can't wait between. */
  private constructor() {}

  /**
   * A new game on `canvas`. The world is built a stage at a time with a
   * short breath between stages: one unbroken build held the page for
   * many seconds, and a phone's browser only gives memory back between
   * tasks — everything thrown away along the way piled up until the tab
   * was killed. `cancelled`: asked between stages; once true the build
   * stops and null comes back.
   */
  static async create(canvas: HTMLCanvasElement, options: GameEngineOptions = {}, cancelled: () => boolean = () => false): Promise<GameEngine | null> {
    const game = new GameEngine();
    if (await game.init(canvas, options, cancelled)) return game;
    game.disposed = true;
    game.engine?.dispose();
    markLoadSettled(0); // given up on, not crashed
    return null;
  }

  /** The canvas the game draws on. */
  getCanvas(): HTMLCanvasElement {
    return this.engine.getRenderingCanvas()!;
  }

  /** Lets the browser breathe between two stages of the build (see create); true if the build has been called off. */
  private async breathe(cancelled: () => boolean, ms = 40): Promise<boolean> {
    await new Promise<void>((resolve) => {
      // A hidden tab's timers fire once a second at best — the build would take a minute. There, just a turn of the event loop.
      if (document.hidden) {
        const channel = new MessageChannel();
        channel.port1.onmessage = () => resolve();
        channel.port2.postMessage(null);
      } else setTimeout(resolve, ms);
    });
    return cancelled();
  }

  private async init(canvas: HTMLCanvasElement, options: GameEngineOptions, cancelled: () => boolean): Promise<boolean> {
    // Suppresses Babylon's own internal warning-level logging (kept:
    // error-level, still worth seeing) — specifically found to matter
    // because retargetAnimationGroup logs one warning line PER missing
    // bone whenever a source animation clip references a joint a target
    // skeleton doesn't have (e.g. detailed per-finger bones some
    // character models simply don't include), and this project has
    // confirmed instances of that across multiple skins/animations —
    // easily dozens of log calls per character load, multiplied across
    // ~300 crowd NPCs plus every continuously-spawning enemy. Missing a
    // finger bone is genuinely harmless (that one joint just doesn't
    // animate; the character still works), but the sheer volume of
    // console output this was producing is a real, ongoing cost, not a
    // one-time startup blip — this needed fixing regardless of whether
    // it turns out to be connected to the combat timing issues, since
    // logging at this volume is worth eliminating on its own.
    Logger.LogLevels = Logger.ErrorLogLevel;
    this.bridge = new EventBridge();
    markLoadStarted(); // see Quality.ts — a crash from here on makes the next start lighter
    // (No anti-aliasing on the canvas itself: the scene's drawn into the pipeline's own multisampled buffer, so the canvas's was memory
    // spent for nothing — a lot of it on a phone. And no copies of every buffer kept for restoring a lost GPU context: the game reloads
    // from the save instead — static geometry keeps no CPU copy anyway, see mergeStaticMeshes.)
    this.engine = new Engine(canvas, true, { stencil: true, antialias: false, powerPreference: "high-performance", doNotHandleContextLost: true });
    // If the browser takes the GPU away (memory pressure on a phone): counted as a crash (two of them and the next start is lighter —
    // see Quality's PLAYING_KEY) and start over from the save.
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      noteGpuLost();
      window.setTimeout(() => window.location.reload(), 400);
    });
    // Phones: image textures load at most this big (Babylon scales larger ones down) — see Quality.ts.
    if (QUALITY.maxTextureSize > 0) this.engine.getCaps().maxTextureSize = Math.min(this.engine.getCaps().maxTextureSize, QUALITY.maxTextureSize);
    // Sharper on high-density (phone) screens — see Quality.renderScale. Kept at full sharpness; see setupGovernor for the last-resort exception.
    // (A tablet's big screen within the pixel budget — see Quality.screenRenderScale.)
    const { scale: renderScale, min: minRenderScale } = screenRenderScale();
    this.minRenderScale = minRenderScale;
    if (renderScale > 1) this.engine.setHardwareScalingLevel(1 / renderScale);
    // (Babylon's look-up maps: a mesh, its geometry or a material found by id rather than searched for through thousands — what made
    // every mesh that comes and goes as he walks (the grass's patches, the characters, their labels) cost more the bigger the world.)
    this.scene = new Scene(this.engine, { useGeometryUniqueIdsMap: true, useMaterialMeshMap: true, useClonedMeshMap: true });
    this.scene.collisionsEnabled = true;
    // Babylon ray-picks the whole scene on every pointer move by default
    // (for hover events this game never uses). With the camera driven by
    // mouse movement that was a full-scene raycast per mouse event.
    this.scene.skipPointerMovePicking = true;
    // Same on every click and tap (each attack): nothing here uses what's under the pointer.
    this.scene.skipPointerDownPicking = true;
    this.scene.skipPointerUpPicking = true;
    this.scene.clearColor = new Color4(0.56, 0.65, 0.6, 1);
    this.scene.fogMode = Scene.FOGMODE_EXP2; // (squared: clear close by, then a smooth fall into the fog — 2026-11-14) // (a gradual blend from near to far — the squared falloff stayed clear, then turned to smoke all at once)
    this.scene.fogDensity = GameEngine.BASE_FOG_DENSITY;
    this.scene.fogColor = new Color3(0.56, 0.65, 0.6);

    this.ambient = new HemisphericLight("ambient", new Vector3(0, 1, 0), this.scene);
    this.ambient.intensity = 0.65;
    // Sky light from above, warm earthy bounce from below — gives shaded
    // sides depth and colour instead of a flat grey.
    this.ambient.diffuse = new Color3(0.9, 0.92, 1);
    this.ambient.groundColor = new Color3(0.48, 0.42, 0.34);
    this.ambient.specular = Color3.Black();
    // A soft fill light for the characters only (the world doesn't get it): faces and clothes stay readable in shade and at night.
    this.characterFill = new HemisphericLight("characterFill", new Vector3(0.2, 1, -0.4), this.scene);
    this.characterFill.diffuse = new Color3(1, 0.96, 0.9);
    this.characterFill.groundColor = new Color3(0.42, 0.4, 0.38);
    this.characterFill.specular = Color3.Black();
    this.characterFill.intensity = 0.35;
    // An empty include list would mean "light everything": a hidden placeholder keeps it to characters before the first one loads.
    const placeholder = MeshBuilder.CreateBox("characterFill-placeholder", { size: 0.01 }, this.scene);
    placeholder.setEnabled(false);
    this.characterFill.includedOnlyMeshes.push(placeholder);
    SkeletalCharacter.fillLight = this.characterFill;
    this.sun = new DirectionalLight("sun", new Vector3(-0.5, -1, -0.3), this.scene);
    this.sun.intensity = 1.5;
    this.sun.position = new Vector3(0, 60, 0); // shadow map needs a source position, not just a direction — kept updated relative to the player each frame in updateDayNightCycle
    // A fixed, explicit frustum size rather than the default auto-sizing
    // (which stretches the orthographic frustum to cover every shadow-
    // caster in the scene — across this city's 400+-unit span, that
    // spread a shadow map so thin shadows were effectively invisible).
    // 90 units covers a generous radius around the player — comfortably
    // past the view distance anything would actually need a visible
    // shadow at — while staying tight enough that resolution is
    // concentrated where it's actually seen.
    this.sun.shadowFrustumSize = 90;
    this.sun.autoUpdateExtends = false;
    // shadowFrustumSize only constrains the orthographic frustum's
    // width/height (the X/Y extent) — it says nothing about the near/far
    // depth range along the light's own view direction, which is a
    // separate setting (shadowMinZ/shadowMaxZ). With autoUpdateExtends
    // off, that range isn't being auto-computed from the scene either,
    // so it likely defaults to something that doesn't actually cover the
    // real distance from the light (60 units back from the player) to
    // the geometry around the player — which would silently clip every
    // shadow out even with the width/height correctly constrained above.
    // 1 to 200 comfortably covers "right at the light" out past anything
    // shadowFrustumSize's own 90-unit radius could contain.
    this.sun.shadowMinZ = 1;
    this.sun.shadowMaxZ = 200;

    // 2048, up from 1024 — with the frustum now constrained to a tight
    // radius around the player instead of the whole city, resolution
    // per world-unit is already much higher than before even at the old
    // size; the bump makes edges crisper still rather than leaving that
    // headroom unused.
    this.shadowGenerator = new ShadowGenerator(QUALITY.shadowMapSize, this.sun); // was 2048 — a real, ongoing per-frame cost (this re-renders for every shadow caster, every frame — currently ~60+ NPCs/enemies plus buildings), not just a one-time load cost. 1024 is still enough resolution at this camera distance; 2048 was 4x the memory/fill-rate cost for a difference that's hard to see in practice.
    // On a computer (2026-12-22): crisp shadows, softened only at the edge — the wide blur smeared a tree's or a house's to a faint stain.
    if (QUALITY.crispShadows) {
      this.shadowGenerator.usePercentageCloserFiltering = true;
      this.shadowGenerator.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
      this.shadowGenerator.bias = 0.0012;
      this.shadowGenerator.normalBias = 0.02;
    } else this.shadowGenerator.useBlurExponentialShadowMap = true;
    // Soft-edged shadows (TF2-style), not crisp ones: a 36-texel blur at the default half-size blur copy. The kernel scales with
    // the copy's size, so phones (a quarter-size copy, see Quality.ts) get the same softness for far less work.
    this.shadowGenerator.blurScale = QUALITY.shadowBlurScale;
    this.shadowGenerator.blurKernel = (36 * 2) / QUALITY.shadowBlurScale;
    this.shadowGenerator.darkness = 0.12; // shadows a real shade, never near-black (0.38 until 2026-11-29: a stronger shade gives the light some shape)
    const shadowMap = this.shadowGenerator.getShadowMap();
    if (shadowMap) shadowMap.refreshRate = QUALITY.shadowRefresh; // (a phone: every other frame — see Quality.ts)

    // PBRMaterial (used for the real photographed textures in CityBuilder —
    // asphalt roads, grass squares) relies on environment/IBL lighting for
    // its ambient and specular response, not just direct lights the way
    // StandardMaterial does. Verified directly that without this, those
    // surfaces would only receive light from the sun/hemispheric light
    // above with zero indirect contribution, looking noticeably darker and
    // flatter than the StandardMaterial buildings and sidewalks right next
    // to them. createSkybox/createGround are both off since SkyBuilder and
    // TerrainBuilder already provide this world's actual sky and ground
    // geometry — this call exists purely to supply the IBL texture PBR
    // materials read from, not to add any new visible geometry. Pulls its
    // default environment texture from Babylon's own asset CDN
    // (assets.babylonjs.com) — confirmed with the user this external
    // dependency is fine before adding it, since everything else in this
    // project is deliberately self-contained with no outside image assets.
    //
    // cameraContrast/cameraExposure/toneMappingEnabled are explicitly
    // overridden to neutral here — checked Babylon's own source and found
    // that createDefaultEnvironment's real defaults for these are contrast
    // 1.2, exposure 0.8, and tone mapping ON, none of which I asked for.
    // Those three are GLOBAL scene.imageProcessingConfiguration settings
    // applied to the entire final rendered frame, not per-material — which
    // is exactly why they were washing out everything with a glossy/glowing
    // look uniformly (roofs, roads, even sprites, which don't use PBR or
    // read the environment texture at all). All I actually needed was the
    // environment texture itself for PBR's IBL response.
    this.scene.createDefaultEnvironment({
      // Shipped with the game (public/assets/environment) rather than fetched from Babylon's CDN at every start.
      environmentTexture: ENVIRONMENT_TEXTURE_URL,
      createSkybox: false,
      createGround: false,
      cameraContrast: 1,
      cameraExposure: 1,
      toneMappingEnabled: false,
    });
    // PBR materials refuse to draw until the environment texture is ready — if
    // its decode ever stalls (a flaky device or browser), drop it rather than
    // leave the whole world invisible.
    window.setTimeout(() => {
      const env = this.scene.environmentTexture;
      if (env && !env.isReady()) {
        console.warn("[GameEngine] environment texture never became ready, continuing without it");
        this.scene.environmentTexture = null;
      }
    }, 12000);

    if (await this.breathe(cancelled)) return false;
    this.sky = new SkyBuilder(this.scene);
    this.fireflies = new Fireflies(this.scene);
    this.windDrift = new WindDrift(this.scene); // a leaf or two carried past on the wind, a faint gust now and then
    this.villageLife = new VillageLife(this.scene); // the little life in a village's air: drifting motes, a cloud of gnats
    this.bridge.on("screenFade", (f) => (this.fadeOpacity = f.opacity)); // (how black the screen is — see playCutscene)
    // A boss round: his magic full for it.
    this.bridge.on("survivalBoss", ({ phase }) => {
      if (phase === "intro") this.refillMagic();
    });
    // A round won: it should feel like one — a wave of gold from where he stands, and a cheer.
    this.bridge.on("survivalRoundComplete", () => {
      this.player.groundWave(11, "gold");
      this.player.cheer();
    });
    this.weather = new WeatherSystem(this.scene);
    new TerrainBuilder(this.scene);
    if (await this.breathe(cancelled)) return false;
    this.cityDef = getCity(STARTING_CITY_ID);
    this.respawnPoint = this.cityDef.spawnPoint;
    this.city = new CityBuilder(this.scene, this.cityDef.buildings, this.shadowGenerator);
    // The houses, a few patches at a time.
    // (On a phone two patches at a time, with a breath between: what each merge throws away is given back before the next — all at
    // once, it piled up to half a gigabyte at the load's peak, more than an iPhone 11 lets a page have.)
    const patches = QUALITY.name === "high" ? 5 : 2;
    while (this.city.buildMore(patches)) if (await this.breathe(cancelled, QUALITY.name === "high" ? 12 : 30)) return false;
    if (await this.breathe(cancelled)) return false;
    const parkSpots = this.city.getParkPositions().map((p) => ({ x: p.x, z: p.z, scale: 1 }));
    new VegetationBuilder(this.scene, [...parkSpots, ...SPLIFFORD_TREE_SPOTS]); // trees in the city's parks and round Splifford
    if (await this.breathe(cancelled)) return false;
    new VillageBuilder(this.scene, this.shadowGenerator); // Splifford's lanes, docks, boats and gardens, the roads, the watchtower
    if (await this.breathe(cancelled)) return false;
    this.towns = new TownBuilder(this.scene, this.shadowGenerator); // Blazeberg, Dankonia, Ganjagrad and Blazington: their squares, streets and landmarks (the houses are the city's)
    buildWells(this.scene, this.shadowGenerator); // every well in the land, the one model
    if (await this.breathe(cancelled)) return false;
    this.giant = new GiantBuilder(this.scene, this.shadowGenerator); // the Sleeping Giant: bridge, trail, caves, great stair and the shrine of the Holy Za
    if (await this.breathe(cancelled)) return false;
    this.river = new RiverBuilder(this.scene);
    if (await this.breathe(cancelled)) return false;
    this.hashenza = new HashenzaBuilder(this.scene); // the lagoon city past the Long Lake, and the ships on the way to the sea
    if (await this.breathe(cancelled)) return false;
    this.battleArea = new BattleAreaBuilder(this.scene, this.shadowGenerator); // the ruined city of the Battle Area, west of the river
    if (await this.breathe(cancelled)) return false;
    this.lostRuins = new LostRuinsBuilder(this.scene, this.shadowGenerator); // the Lost Haze Ruins, by Hashenza (on no map)
    // Smoke over the Cordozar house while the king's soldiers raid Splifford (Chapter Four) — see update loop.
    const home = this.cityDef.safeHouses[0]?.building;
    if (home) this.raidSmoke = new SmokeEffect(this.scene, new Vector3(home.position.x, sampleTerrainHeight(home.position.x, home.position.z) + home.height + 1, home.position.z));
    // Splifford's houses as they'd burn: the families' and the village's own first, then the rest nearest the square.
    {
      const named = ["mousse-house", "mousse-shed", "harbor-hall", "mary-jane-cottage", "kush-house"];
      const rest = SPLIFFORD.buildings.filter((b) => !named.includes(b.id));
      rest.sort((a, b) => Math.hypot(a.position.x - SPLIFFORD_CENTER.x, a.position.z - SPLIFFORD_CENTER.z) - Math.hypot(b.position.x - SPLIFFORD_CENTER.x, b.position.z - SPLIFFORD_CENTER.z));
      const houses = [...(home ? [home] : []), ...named.map((id) => SPLIFFORD.buildings.find((b) => b.id === id)!).filter(Boolean), ...rest];
      this.villageFire = new VillageFire(this.scene, houses);
    }
    if (await this.breathe(cancelled)) return false;
    this.wilds = new WildsBuilder(this.scene, this.shadowGenerator); // forests, rocks and scrub outside the walls
    // Grass confined to the pavement/lawn of almost every building,
    // excluding Adelsviertel — replaces the previous outskirts-belt and
    // farm-district scatters entirely, per "only be on the pavement...
    // except for the ones in the Adelsviertel." getGroundPatchPositions
    // reuses the district each lot was already assigned during city
    // generation (see CityBuilder's own groundPatches), so this doesn't
    // reimplement district-boundary geometry a third time.
    if (await this.breathe(cancelled)) return false;
    const lawnSpots = this.city.getGroundPatchPositions().filter((p) => p.districtId !== "noble");
    // spotsPerPoint 5->8 ("a bit more grass"), keepChance 0.88->0.97
    // ("increase the houses where there is grass on the lawn" — more
    // lawns get grass, not just a denser version of the same ~88%).
    // Only some lawns keep a clump of tall grass — not every one (keepChance), each clump an untidy scatter.
    const buildingGrassSpots = GrassBuilder.generateGrassSpotsAroundPoints(lawnSpots, 36, 3.2, 0.24); // small blades, many together: a thick little patch
    this.grass = new GrassBuilder(this.scene, buildingGrassSpots);
    this.meadowGrass = new MeadowGrass(this.scene, WALL_RADIUS + 6); // grass across the wilds, around the player
    this.farGrass = new MeadowGrass(this.scene, WALL_RADIUS + 6, 60, MEADOW_FAR); // …and, as broad clumps, out as far as the trees
    this.carpetGrass = new MeadowGrass(this.scene, WALL_RADIUS + 6, 60, MEADOW_CARPET); // …and the fields' carpet of grass, close round
    this.flowers = new MeadowGrass(this.scene, WALL_RADIUS + 6, 60, MEADOW_FLOWERS); // …and wild flowers in drifts
    this.carpetFar = new MeadowGrass(this.scene, WALL_RADIUS + 6, 60, MEADOW_CARPET_FAR); // …and the carpet on out, sparser
    // The land's grass is tufts of real blades round the player (see GrassBlades), in place of the cards (only the flowers stay among it).
    // (Every device now: the old cards lay flat on the ground, seen from this low. The barest profile just goes without.)
    this.chimneySmoke = new ChimneySmoke(this.scene, this.cityDef.buildings);
    this.grassBlades = new GrassBlades(this.scene, this.cityDef.buildings, (m) => this.drawFromNow?.(m));
    for (const cards of [this.meadowGrass, this.farGrass, this.carpetGrass, this.carpetFar]) cards.switchOff();
    if (await this.breathe(cancelled)) return false;

    // Bloom in the post-process pipeline (below) picks up whatever a
    // GlowLayer marks as emissive — this is what makes lit windows actually
    // glow at night instead of just being a bright flat patch.
    // (Not on phones — it renders the scene again every frame; see Quality.ts.)
    if (QUALITY.glowLayer) {
      const glow = new GlowLayer("cityGlow", this.scene);
      glow.intensity = 0.38;
      // (The night glow's for lamps, windows and flames — not the signs, which only need to be read, nor the water, lit a little of
      // itself only so it's never black: under the glow it shone.)
      glow.customEmissiveColorSelector = (_mesh, _sub, material, result) => {
        const e = (material as { emissiveColor?: Color3 } | null)?.emissiveColor;
        if (!e || /sign|board|way-sign|emblem|water|river|spring|moat|brook|lake|lagoon|shield-orb|combo-aura|ice-nova|ice-frost|burst-halo|burst-flare/i.test(material?.name ?? "")) result.set(0, 0, 0, 0);
        else result.set(e.r, e.g, e.b, 1);
      };
      this.glowLayer = glow;
    }

    if (await this.breathe(cancelled)) return false;
    const spawn = this.cityDef.spawnPoint;
    this.player = new PlayerController(this.scene, canvas, new Vector3(spawn.x, sampleTerrainHeight(spawn.x, spawn.z) + GROUND_OFFSET, spawn.z));
    this.player.addShadowCasters((m) => this.shadowGenerator.addShadowCaster(m));

    // Combat systems — CombatManager is the single centralized damage
    // path (spec section 3/34/39); EnemyManager owns every Enemy
    // instance and needs a reference back to the player (for its own
    // chase/attack distance checks), which is why PlayerController's own
    // combat wiring (setCombatSystems) happens as a late-bound call
    // after EnemyManager exists, rather than the two being constructed
    // in either order without one needing the other's output first.
    this.combatManager = new CombatManager(this.bridge);
    // Speech bubbles — enemy barks now; anyone can talk through it later.
    this.speech = new SpeechBubbles(this.scene, () => this.scene.activeCamera);
    this.enemyManager = new EnemyManager(this.scene, this.combatManager, () => this.player.getPosition(), this.player, this.shadowGenerator, this.speech);
    this.player.setCombatSystems(this.combatManager, this.bridge, () => {
      const wyvern = this.dragonBoss?.combatants();
      return wyvern?.length ? [...this.enemyManager.getAllAsCombatants(), ...wyvern] : this.enemyManager.getAllAsCombatants();
    });
    this.player.dissolveProjectiles = (at, radius) => this.enemyManager.dissolveProjectiles(at, radius);
    this.player.freezeProjectiles = (at, radius, seconds) => this.enemyManager.freezeProjectiles(at, radius, seconds);
    this.player.deflectProjectiles = (at, radius, hit, each) => this.enemyManager.deflectProjectiles(at, radius, hit, each);
    this.player.interactNearby = () => !!this.interactables?.getNearbyId();
    this.enemyManager.onFled = (enemyId) => this.bridge.emit("enemyFled", { enemyId });
    // A kind of enemy met for the first time (in this game): the HUD says who they are.
    this.enemyManager.onKindSighted = (archetype) => {
      const flag = `met-${archetype}`;
      if (this.missions?.hasFlag(flag)) return;
      this.missions?.addFlag(flag);
      this.bridge.emit("enemyKindMet", { archetype });
    };

    // Leveling: the player's level, stats and weapon levels. Enemies are
    // always 1-3 levels below the player (ENEMY_LEVEL_ABOVE), so they're
    // re-leveled whenever the player's level changes.
    this.progression = new ProgressionSystem(this.bridge);
    this.player.setProgression(this.progression);
    this.enemyManager.setPlayerLevel(this.progression.getLevel());
    // Every blow he lands fills his magic bar a little (by its share of the foe's health), not just the kills.
    this.bridge.on("enemyDamaged", ({ enemyId, amount, byPlayer }) => {
      if (!byPlayer || amount <= 0) return;
      const foe = this.enemyManager.getEnemyById(enemyId);
      const max = (foe ?? this.dragonBoss?.combatants().find((c) => c.id === enemyId))?.getMaxHealth() ?? 0;
      if (max > 0) this.player.addMagicCharge((Math.min(amount, max) / max) * MAGIC_PER_FOE_HEALTH);
    });
    this.bridge.on("enemyDied", ({ level, killedByPlayer, weapon, xpMultiplier }) => {
      // Kills are the main XP source (more for the tougher kinds) — the weapon that landed the blow gets the same XP.
      // (A Survival Challenge's foes are worth nothing as they fall — xpMultiplier 0; it pays out at the end.)
      if (!killedByPlayer) return;
      this.player.addMagicCharge(MAGIC_PER_KILL); // (every kill fills his magic bar a little)
      if (xpMultiplier <= 0) return;
      this.progression.grantXp(Math.max(1, Math.round(killXp(level) * xpMultiplier)), weapon);
      if (weapon) this.progression.recordKill(weapon);
    });
    this.bridge.on("progressionChanged", () => {
      this.player.refreshMaxHealth(); // level-ups and endurance buffs change max health
      this.enemyManager.setPlayerLevel(this.progression.getLevel());
    });
    // Levelling up should land: light, a wave racing out and sparks (smaller for a weapon).
    this.bridge.on("levelUp", () => {
      playLevelUpEffect(this.scene, () => this.player.getPosition(), undefined, "level");
      this.bridge.emit("requestSave", { reason: "level-up" });
    });
    this.bridge.on("weaponLevelUp", () => {
      playLevelUpEffect(this.scene, () => this.player.getPosition(), new Color3(1, 0.85, 0.45), "weapon");
    });
    this.bridge.on("shieldHit", ({ x, y, z, kind }) => {
      this.shieldHitFx ??= new ShieldHitFx(this.scene);
      this.shieldHitFx.play(new Vector3(x, y, z), kind);
    });
    this.damageNumbers = new DamageNumbers(this.scene, this.bridge, () => this.player.getPosition());
    // A blow he takes, made plain: its number over him, a jolt of the view by how hard it was, and which way it came from.
    this.bridge.on("playerDamaged", ({ amount, from }) => {
      const p = this.player.getPosition();
      const share = Math.min(1, amount / Math.max(1, this.player.getMaxHealth()));
      this.damageNumbers.playerHurt(p.x, p.z, amount);
      this.player.shake(0.035 + share * 0.3, 0.2 + share * 0.25);
      if (!from) return;
      const cam = this.player.camera;
      const fx = cam.getTarget().x - cam.position.x;
      const fz = cam.getTarget().z - cam.position.z;
      const dx = from.x - p.x;
      const dz = from.z - p.z;
      if (Math.hypot(dx, dz) < 0.05) return;
      this.bridge.emit("playerHitFrom", { angle: -Math.atan2(fx * dz - fz * dx, fx * dx + fz * dz), strength: share });
    });
    // The enemies keep out of the townsfolk and the passers-by too, not only one another (see EnemyManager.separate).
    // (Chapter Five: the Haze Cave emptied while its ghost waits there, and till it's taught him.)
    this.enemyManager.ruinsCaveEmpty = () => this.missions?.activeMissionId === GHOST_MISSION && !this.missions.hasFlag(GHOST_TAUGHT);
    this.enemyManager.getObstacles = (at, range) => {
      const out: { x: number; z: number; r: number }[] = [];
      this.npcManager.bodiesNear(at, range, out);
      for (const c of this.crowdManagers) c.bodiesNear(at, range, out);
      return out;
    };
    this.goldManager = new GoldManager(this.scene, this.bridge);

    if (await this.breathe(cancelled)) return false;
    this.npcManager = new NPCManager(this.scene, this.cityDef.npcs, this.player, this.bridge, this.shadowGenerator);
    this.npcManager.passerBy = (pos) => (this.match ? null : this.passerByNear(pos)); // (anyone in the street can be talked to — not in a match)
    this.interactables = new InteractableManager(
      this.scene,
      this.cityDef.safeHouses.map((h) => ({ id: h.id, kind: "safeHouse" as const, label: h.name, action: "rest at", position: h.door, radius: 2.2 })),
      () => this.player.getPosition(),
      this.bridge,
      () => this.npcManager.getNearbyId() !== null,
    );
    // Challenges (claimed at a Stoners Hall) and the loot chests out in the world.
    this.challenges = new ChallengeTracker(this.bridge);
    this.loot = new LootChestManager(
      this.scene,
      this.bridge,
      {
        ownsWeapon: (kind) => this.ownedWeapons.has(kind),
        ownedWeapons: () => [...this.ownedWeapons],
        weaponLevel: (kind) => this.progression.getWeaponLevel(kind),
        raiseWeapon: (kind, level) => this.progression.raiseWeaponLevel(kind, level),
        grantWeapon: (kind) => {
          this.ownedWeapons.add(kind);
          this.bridge.emit("weaponLooted", kind);
        },
        grantXp: (amount) => this.progression.grantXp(amount),
        grantGold: (amount) => this.bridge.emit("goldChanged", amount),
        onWildChestOpened: () => this.challenges.count("chests"),
      },
      {
        add: (id, label, x, z) => this.interactables.add(this.scene, { id, kind: "chest", label, action: "open", position: { x, z }, radius: 2.4, showMarker: false }),
        remove: (id) => this.interactables.remove(id),
      },
    );
    // The Survival Challenge: chosen at the Battle Area's gate. (No way out of a run but to finish it or fall — see SurvivalMode.)
    this.objectiveBeacon = new ObjectiveBeacon(this.scene);
    this.waypointBeacon = new ObjectiveBeacon(this.scene, new Color3(0.72, 0.45, 1), "waypoint-beacon"); // (the map's violet)
    this.survival = new SurvivalMode(this.scene, this.bridge, this.enemyManager, this.progression);
    // The Zombies runs' side (shared/zombies): the arena's Box, Workbench and Cauldron, his run arsenal and power.
    this.zombiesRun = new ZombiesRun(this.scene, this.bridge, this.player, this.progression, this.interactables);
    this.survival.zombiesRun = this.zombiesRun;
    this.survival.carrying = (strainId) => this.inventoryCounts.get(strainId) ?? 0;
    this.survival.magicUp = () => this.player.getMagic().active;
    // Kush isn't for the Survival Challenge (nor co-op's, where only the cauldron's magic is his).
    this.player.forbiddenMagic = (element) => element === "kush" && (this.survival.isActive() || this.zombiesRun.active);
    // (Online, boss after boss — the legends' gauntlet: magic's taken up whenever he likes, its bar full.)
    this.player.freeMagic = () => !!this.match && !!this.matchMode && !!survivalOption(this.matchMode as SurvivalOptionId).bossRounds;
    // An Endless boss beaten: its chest, where it fell — a weapon he hasn't got, better the further the run's gone (see endlessPrize).
    this.bridge.on("survivalBossChest", ({ x, z, bossNumber }) => {
      const weapon = endlessPrize(bossNumber, [...this.ownedWeapons]);
      const level = endlessPrizeLevel(bossNumber, this.progression.getLevel());
      const p = this.player.getPosition();
      this.loot.dropPrize(bossNumber >= 2 ? "ultra" : "legendary", x, z, Math.atan2(p.x - x, p.z - z), weapon, level, ENDLESS_PRIZE_GOLD);
    });
    this.interactables.add(this.scene, { id: "survival-start", kind: "survival", label: "the Survival Challenge", action: "begin", position: BATTLE_GATE.outside, radius: 5 });
    // A mage killed in the Haze Cave — inside it, not on the road down nor outside: its soul to the skull (till it's full — and never once it's given its gift).
    this.bridge.on("enemyDied", ({ enemyId, killedByPlayer }) => {
      if (!killedByPlayer || !this.skullAwake || this.player.getMagic().element || this.magicSouls >= SOULS_TO_UNLOCK) return;
      const enemy = this.enemyManager.getEnemyById(enemyId);
      if (!enemy?.config.mage) return;
      const p = enemy.getPosition();
      if (!inRuinsCave(p.x, p.z, -1)) return;
      this.lostRuins.sendSoul(new Vector3(p.x, p.y + 1, p.z), () => this.addSoul());
    });
    this.groundItems = new GroundItems(this.scene, this.interactables, () => this.player.getPosition(), (kind) => {
      if (!this.ownedWeapons.has(kind)) this.progression.resetWeapon(kind);
    });
    this.bridge.on("interactableUsed", ({ id, kind }) => {
      if (kind === "ground") {
        const item = this.groundItems.get(id);
        if (item) this.bridge.emit("groundItemUsed", { id, item });
        return;
      }
      if (kind === "skull") {
        // His power his already: touched again, it lets him change it (see chooseMagic).
        const current = this.player.getMagic().element;
        if (current) {
          this.bridge.emit("magicChoice", { current });
          return;
        }
        // The first touch wakes it — from then on, souls go to it; full, a touch is answered.
        if (!this.skullAwake) {
          this.skullAwake = true;
          this.refreshSkull();
          this.bridge.emit("skullAwakened", undefined);
          this.bridge.emit("requestSave", { reason: "magic" });
        } else if (this.magicSouls >= SOULS_TO_UNLOCK) this.bridge.emit("magicChoice", { current: null });
        return;
      }
      if (kind === "survival") {
        if (id === "survival-start" && !this.survival.isActive()) {
          this.survivalArena = BATTLE_ARENA;
          this.bridge.emit("survivalOffer", { arena: "The Battle Area" });
        }
        return;
      }
      if (kind === "chest") this.loot.open(id);
      else if (kind === "safeHouse") void this.restAtSafeHouse(id);
      else if (kind === "vehicle") id === HORSE_ID ? this.horse.mount() : this.budmobile.mount();
      else if (kind === "story") this.bridge.emit("storyObjectUsed", id);
    });
    this.bridge.on("playerDied", () => {
      this.budmobile.forceDismount(); // knocked off if riding
      this.horse.forceDismount();
      if (this.match) return; // (in a match he's down — the server says so; MatchSession has it)
      if (this.survival.isActive()) void this.finishSurvival("died");
      else void this.runDeathSequence();
    });
    // ~120 ambient NPCs total: 20 in the hand-placed core (plaza, two
    // market stalls, palace forecourt, one extra Adelsviertel spot), 29
    // along the four avenue arms, 16 street-walkers, and 56 from
    // generateDistrictCrowdManagers below (Adelsviertel 18,
    // Handelsviertel 16, Handwerksviertel 11, Bauernviertel 11). Every
    // group stays small (2-5 people) since each crowd member is a full
    // skinned, independently-animated character, not a sprite — if frame
    // rate suffers, the per-district totals below are the first thing to
    // scale back.
    this.crowdManagers = [
      // Central core — unchanged.
      new CrowdManager(this.scene, { x: 0, z: 0 }, 14, 4, 3, this.shadowGenerator, "wander", true), // the plaza — conversations enabled. Reduced further, 7 -> 4, per performance request ("big lag").
      new CrowdManager(this.scene, { x: -15, z: 13 }, 4, 4, 1, this.shadowGenerator, "wander", true), // market-stall-1
      new CrowdManager(this.scene, { x: 15, z: 13 }, 4, 4, 1, this.shadowGenerator, "wander", true), // market-stall-2
      new CrowdManager(this.scene, onCityStreet({ x: 0, z: 72 }), 6, 5, 2, this.shadowGenerator, "wander", false, { walkable: cityWalkable }), // north of the castle
      // One more Adelsviertel-ring spot, away from both avenues and the palace.
      new CrowdManager(this.scene, onCityStreet({ x: -26, z: 34 }), 6, 3, 1, this.shadowGenerator, "wander", false, { walkable: cityWalkable }), // Adelsviertel, north-west of the plaza (the library fills the south-east)

      // North avenue arm. Wander radius widened (5 -> 12) for the same
      // reason as generateDistrictCrowdManagers above — 5 units read as
      // a tight, static-looking clump right at each point.
      new CrowdManager(this.scene, onCityStreet({ x: 7, z: 45 }), 12, 3, 1, this.shadowGenerator, "wander", false, { walkable: cityWalkable }),
      new CrowdManager(this.scene, onCityStreet({ x: -7, z: 100 }), 12, 3, 1, this.shadowGenerator, "wander", false, { walkable: cityWalkable }),
      new CrowdManager(this.scene, onCityStreet({ x: 7, z: 150 }), 12, 2, 1, this.shadowGenerator, "wander", false, { walkable: cityWalkable }),
      // South avenue arm — kept clear of the lake exclusion zone (z < -80 near x=0).
      new CrowdManager(this.scene, onCityStreet({ x: 7, z: -45 }), 12, 3, 1, this.shadowGenerator, "wander", false, { walkable: cityWalkable }),
      new CrowdManager(this.scene, onCityStreet({ x: -7, z: -70 }), 12, 2, 1, this.shadowGenerator, "wander", false, { walkable: cityWalkable }),
      // East avenue arm.
      new CrowdManager(this.scene, onCityStreet({ x: 45, z: 7 }), 12, 3, 1, this.shadowGenerator, "wander", false, { walkable: cityWalkable }),
      new CrowdManager(this.scene, onCityStreet({ x: 100, z: -7 }), 12, 3, 1, this.shadowGenerator, "wander", false, { walkable: cityWalkable }),
      new CrowdManager(this.scene, onCityStreet({ x: 150, z: 7 }), 12, 2, 1, this.shadowGenerator, "wander", false, { walkable: cityWalkable }),
      // West avenue arm.
      new CrowdManager(this.scene, onCityStreet({ x: -45, z: -7 }), 12, 3, 1, this.shadowGenerator, "wander", false, { walkable: cityWalkable }),
      new CrowdManager(this.scene, onCityStreet({ x: -100, z: 7 }), 12, 3, 1, this.shadowGenerator, "wander", false, { walkable: cityWalkable }),
      new CrowdManager(this.scene, onCityStreet({ x: -150, z: -7 }), 12, 2, 1, this.shadowGenerator, "wander", false, { walkable: cityWalkable }),
      // Splifford's villagers, about the newer houses round the old middle (the story's people have their own places).
      new CrowdManager(this.scene, { x: SPLIFFORD_CENTER.x + 50, z: SPLIFFORD_CENTER.z - 4 }, 12, 3, 1, this.shadowGenerator, "wander", true, { minCount: 2 }),
      new CrowdManager(this.scene, { x: SPLIFFORD_CENTER.x + 38, z: SPLIFFORD_CENTER.z + 48 }, 12, 3, 1, this.shadowGenerator, "wander", true, { minCount: 2 }),
      new CrowdManager(this.scene, { x: SPLIFFORD_CENTER.x + 40, z: SPLIFFORD_CENTER.z - 38 }, 10, 2, 1, this.shadowGenerator, "wander", true, { minCount: 1 }),
      // The quarters' market squares: people about the stalls.
      ...SMALL_SQUARES.map((sq) => new CrowdManager(this.scene, { x: sq.x, z: sq.z }, sq.r - 2, 4, 2, this.shadowGenerator, "wander", true, { walkable: cityWalkable })),
      // The capital's newer outer quarters, out toward the gates and between them.
      new CrowdManager(this.scene, onCityStreet({ x: 7, z: 205 }), 14, 3, 1, this.shadowGenerator, "wander", false, { walkable: cityWalkable }),
      new CrowdManager(this.scene, onCityStreet({ x: 205, z: -7 }), 14, 3, 1, this.shadowGenerator, "wander", false, { walkable: cityWalkable }),
      new CrowdManager(this.scene, onCityStreet({ x: -7, z: -205 }), 14, 3, 1, this.shadowGenerator, "wander", false, { walkable: cityWalkable }),
      new CrowdManager(this.scene, onCityStreet({ x: -205, z: 7 }), 14, 3, 1, this.shadowGenerator, "wander", false, { walkable: cityWalkable }),
      new CrowdManager(this.scene, onCityStreet({ x: 140, z: 140 }), 16, 3, 1, this.shadowGenerator, "wander", true, { walkable: cityWalkable }),
      new CrowdManager(this.scene, onCityStreet({ x: -140, z: 140 }), 16, 3, 1, this.shadowGenerator, "wander", true, { walkable: cityWalkable }),
      new CrowdManager(this.scene, onCityStreet({ x: 140, z: -140 }), 16, 3, 1, this.shadowGenerator, "wander", true, { walkable: cityWalkable }),
      new CrowdManager(this.scene, onCityStreet({ x: -140, z: -140 }), 16, 3, 1, this.shadowGenerator, "wander", true, { walkable: cityWalkable }),

      // The other towns' people: about their squares and landmarks, walking their streets and ring streets, at the gate.
      ...TOWN_DESIGNS.flatMap((t) => this.townCrowds(t)),

      // Out in the country: travellers walking the roads between the towns, and people stopped by the roadside.
      ...this.roadCrowds(),
      // The hamlets' folk: about their squares, and tending their gardens.
      ...HAMLET_SITES.flatMap((h) => this.hamletCrowds(h)),
      // Whoever lives in each lone house out in the country, about their yard.
      ...RURAL_HOMES.map((home) => new CrowdManager(this.scene, { x: home.x + Math.sin(home.yaw) * 7.5, z: home.z + Math.cos(home.yaw) * 7.5 }, 5, home.pick < 0.25 ? 2 : 1, 0.6, this.shadowGenerator, "wander", true, { open: true, minCount: 1 })),
      ...this.hashenzaCrowds(),

      // Street-walkers — long-distance travelers following the actual
      // street grid (CrowdManager's "streetWalk" mode) rather than
      // wandering near one spot, so these are the ones actually visible
      // crossing the city on the sidewalks. Spread across several
      // starting points so they aren't all converging from one corner;
      // radius/clearance are unused in this mode (each member picks its
      // own distant destination independently) so they're passed as a
      // nominal 1/0.
      new CrowdManager(this.scene, { x: 0, z: 40 }, 1, 3, 0, this.shadowGenerator, "streetWalk"),
      new CrowdManager(this.scene, { x: 40, z: 0 }, 1, 3, 0, this.shadowGenerator, "streetWalk"),
      new CrowdManager(this.scene, { x: 0, z: -40 }, 1, 3, 0, this.shadowGenerator, "streetWalk"),
      new CrowdManager(this.scene, { x: -40, z: 0 }, 1, 3, 0, this.shadowGenerator, "streetWalk"),
      new CrowdManager(this.scene, { x: 60, z: 60 }, 1, 2, 0, this.shadowGenerator, "streetWalk"),
      new CrowdManager(this.scene, { x: -60, z: -60 }, 1, 2, 0, this.shadowGenerator, "streetWalk"),
    ];
    this.doorstepGreeters = new DoorstepGreeterManager(
      this.scene,
      this.shadowGenerator,
      this.cityDef.buildings.filter((b) => (b.id.includes("-house-") || b.id.startsWith("splifford-house-")) && b.model !== "church" && !b.id.includes("-house-tower")),
      KUSHTAR_HOUSES.filter((b) => b.model !== "barn"),
    );
    // Systematic per-district generation — reaches an exact, deliberate
    // total rather than an ad-hoc scatter. Split so the total (core +
    // avenue arms above, plus this) comes out to ~300: Adelsviertel gets
    // less here since it already has the plaza/market/palace core on top
    // of this; the three outer Bezirke split the rest, weighted slightly
    // toward Handelsviertel as the busiest, most commercial district.
    this.crowdManagers.push(
      // (More of them now, in twos and threes, at more spots apiece — spread over each quarter's lanes rather than gathered in a few
      // clumps: the city alive all through, not only where the crowds are.)
      // Adelsviertel — round the castle, any bearing (its lanes and lawns: no houses there now).
      ...generateDistrictCrowdManagers(this.scene, this.shadowGenerator, 1000, 12, 3, 30, ADEL_RING_OUTER_RADIUS - 8, null, 0, 14),
      // Handelsviertel (trade, bearing 60°).
      ...generateDistrictCrowdManagers(this.scene, this.shadowGenerator, 2000, 26, 2, ADEL_RING_OUTER_RADIUS + 22, CITY_SPAN - 10, 60, 58, 16),
      // Handwerksviertel (craft, bearing 180°).
      ...generateDistrictCrowdManagers(this.scene, this.shadowGenerator, 3000, 22, 2, ADEL_RING_OUTER_RADIUS + 22, CITY_SPAN - 10, 180, 58, 16),
      // Bauernviertel (farm, bearing 300°).
      ...generateDistrictCrowdManagers(this.scene, this.shadowGenerator, 4000, 20, 2, ADEL_RING_OUTER_RADIUS + 22, CITY_SPAN - 10, 300, 58, 16),
      // Someone at work in about one garden in three: among the beds, bending over the rows, wandering between them.
      ...KUSHTAR_GARDENS.filter((g, i) => Math.abs(Math.sin(g.x * 12.9898 + g.z * 78.233 + i) * 43758.5453) % 1 < 0.34).map(
        (g) => new CrowdManager(this.scene, { x: g.x, z: g.z }, Math.max(0.6, Math.min(g.width, g.depth) / 2 - 1), 1, 0, this.shadowGenerator, "wander", false, { open: true, minCount: 1 }),
      ),
    );
    if (await this.breathe(cancelled)) return false;
    this.districtTracker = new DistrictTracker(this.player, this.bridge);

    this.mergeStaticMeshes();
    this.freezeStaticMeshes();
    if (await this.breathe(cancelled)) return false;
    buildColliderIndex(this.scene); // collisions and rays look only at what's near (see ColliderIndex)
    this.npcManager.settleOutOfSolids();
    this.releaseGeometryCopies();
    this.setupSpatialCulling();
    this.setupShadowCulling();
    if (await this.breathe(cancelled)) return false;
    await this.prewarmShadowShaders(cancelled);
    if (await this.breathe(cancelled)) return false;
    this.createBudmobile();
    this.createHorse();
    this.stats = new StatsTracker(this.bridge);
    this.createMissions();
    this.setupPostProcessing();
    this.player.warmEffects(); // (now that fog, lights and post-processing are as they'll be: a shader compiled before them is another one)
    this.setupWeaponWheelToggle();
    this.setupLockOnToggle();
    this.cutscenes = new CutsceneDirector(this.player.camera, this.bridge, (event) => this.handleCutsceneEvent(event));
    // Who's who in a scene, for the camera to come in on whoever's speaking: the scene's cast first, then the townsfolk
    // (unless an actor's standing in for them), then Clipper himself if he's on screen.
    const onGround = (p: { x: number; z: number }) => new Vector3(p.x, sampleGroundHeight(p.x, p.z), p.z);
    this.cutscenes.setStage({
      speaker: (name) => {
        const actor = this.cutsceneActors?.findByName(name);
        if (actor) return actor;
        const npc = this.cityDef.npcs.find((n) => n.name === name);
        if (npc && !this.sceneHiddenNpcs.has(npc.id)) {
          const p = this.npcManager.getPosition(npc.id);
          if (p) return onGround(p);
        }
        if (/^clipper\b/i.test(name) && !this.scenePlayerHidden) return this.player.getPosition().clone();
        return null;
      },
      scale: (name) => this.cutsceneActors?.scaleByName(name) ?? null,
      facing: (name) => this.cutsceneActors?.facingByName(name) ?? (/^clipper\b/i.test(name) && !this.scenePlayerHidden ? this.player.getFacingYaw() : null),
      people: () => [
        ...(this.cutsceneActors?.positions() ?? []),
        ...this.npcManager
          .getVisiblePositions()
          .filter((n) => !this.sceneHiddenNpcs.has(n.id))
          .map(onGround),
        ...(this.scenePlayerHidden ? [] : [this.player.getPosition().clone()]),
      ],
      onSpeaker: (name, listener, text) => this.cutsceneActors?.speaking(name, listener, text),
    });
    this.setupCutsceneSkip();
    this.setupGovernor(renderScale);
    if (options.save) this.applySave(options.save);
    else this.refreshSkull(); // (a new game: the skull asleep, waiting to be touched)
    // A Multiplayer match: straight into the arena (no story). Otherwise the story starts (or picks up) once the opening shot has settled.
    if (!options.multiplayer) this.createDragonBoss();
    if (options.multiplayer) this.startMatch(options.multiplayer.link, options.multiplayer.start);
    else if (options.resume) this.fadeInWhenReady(() => this.missions.beginStory());
    else if (options.save) this.playLoadIn(true, () => this.missions.beginStory());
    // (A new game: out of the black straight into the opening — Eladoria from the air — nothing shown before it.)
    else {
      this.setSequenceRunning(true);
      this.whenLoaded(() =>
        setTimeout(() => {
          if (this.disposed) return;
          this.setSequenceRunning(false);
          this.missions.beginStory();
        }, INTRO_START_DELAY_MS),
      );
    }

    this.engine.runRenderLoop(() => {
      // Held still (the controls screen, the pause menu): the world is drawn, nothing moves.
      if (this.worldPaused || this.menuPaused) {
        // (Behind the controls screen at the start: the grass round him grown in ahead of time, not in front of him once he sets off.)
        this.dragonBoss?.setPaused(true);
        if (this.worldPaused && !this.menuPaused) {
          const at = this.player.getPosition();
          this.grassBlades?.update(at, 8);
          this.meadowGrass.update(at, 6);
          this.flowers.update(at, 4);
        }
        this.scene.render();
        return;
      }
      // (A finisher's blow slows the world a moment — see PlayerController.timeScale; never in a match, where the others play on.)
      const timeScale = this.match ? 1 : this.player.timeScale();
      if (this.scene.animationTimeScale !== timeScale) this.scene.animationTimeScale = timeScale;
      const dt = this.steadyFrameSeconds() * timeScale;
      if (this.graphicsAuto) this.governor.update(this.engine.getDeltaTime(), this.sequenceRunning);
      // Survival (alone or in a match) is fought in the sun: clear skies and the day held at late morning while it lasts.
      const sunny = this.survival.isActive() || !!this.match;
      if (sunny && !this.wasSunny) this.elapsed = (Math.floor(this.elapsed / DAY_LENGTH_SECONDS) + 1) * DAY_LENGTH_SECONDS + SURVIVAL_TIME_OF_DAY * DAY_LENGTH_SECONDS;
      this.weather.setHeldClear(sunny);
      this.wasSunny = sunny;
      if (!this.cutscenes.isActive() && !sunny) this.elapsed += dt; // (a scene keeps the hour it was written for, however long it runs)
      this.updateDayNightCycle(dt);
      this.progression.update(dt);
      this.stats.update(dt);
      this.budmobile.update(dt); // before the player, who is placed on it
      this.horse.update(dt); // (likewise)
      this.player.update(dt);
      this.horse.keepPlayerOut(); // (on foot, he walks round it, not through it)
      (this.particleCuller ??= new ParticleCuller(this.scene)).update(dt); // (far-off particle effects asleep — see ParticleCuller)
      this.motionFx?.update(dt, this.player.camera.alpha, this.player.camera.beta, Math.max(this.player.sprintShare(), this.budmobile.speedShare(), this.horse.speedShare()), Math.max(this.player.motionPulse, this.horse.motionPulse()), this.isCutscenePlaying() ? 0 : this.motionFxStrength); // (flying the Budmobile fast blurs as a sprint does — and a horse flat out, more the faster)
      // In the Haze Cave its roof holds him under it, however he's got up there (a float, wings, a blink).
      {
        const at = this.player.getPosition();
        const caveRoof = ruinsCeilingAt(at.x, at.z, at.y - 1);
        if (caveRoof !== null && at.y > caveRoof - 1) this.player.capHeight(caveRoof - 1);
      }
      try {
        this.updateCombat(dt);
      } catch (err) {
        // Final safety net: even with per-enemy isolation inside
        // EnemyManager itself, this guarantees nothing in combat
        // processing can ever take the rest of this frame's systems
        // (NPCs, crowds, etc.) hostage the way one uncaught exception
        // silently could before.
        console.error("updateCombat threw — isolated, rest of the frame still runs:", err);
      }
      this.npcManager.update(dt);
      const bud = this.budmobile.getPosition();
      this.interactables.setPosition(BUDMOBILE.id, bud.x, bud.z);
      // Kenny's gift comes at the end of Chapter One — till then it isn't anywhere; and in Chapter Two the Dude takes it off before
      // the knights can seize it, till Clipper's been up to see him in High Haven (where it's waiting by the well).
      const budLocked = !this.hasBudmobile();
      if (budLocked !== this.budmobile.isLocked()) {
        this.budmobile.setLocked(budLocked);
        if (!budLocked) this.bridge.emit("budmobileUnlocked", undefined);
      }
      // The flashbacks: La Mousse has it waiting in the palace yard for the King — and once they're over it's back where it was.
      if (this.missions.hasFlag("bud-for-the-king") && !this.missions.hasFlag("bud-at-court")) {
        this.missions.addFlag("bud-at-court");
        this.budmobile.setPose(OLD_COURT.budmobile);
      }
      if (this.missions.hasFlag("prologue-done") && !this.missions.hasFlag("bud-home-again")) {
        this.missions.addFlag("bud-home-again");
        this.budmobile.returnHome();
      }
      if (this.missions.hasFlag("budmobile-returned") && !this.missions.hasFlag("budmobile-at-high-haven")) {
        this.missions.addFlag("budmobile-at-high-haven");
        this.budmobile.setPose(BUD_AT_HIGH_HAVEN);
      }
      this.interactables.setAvailable(BUDMOBILE.id, !budLocked && this.budmobile.isParked() && !this.horse.hasRider());
      const horseAt = this.horse.getPosition();
      this.interactables.setPosition(HORSE_ID, horseAt.x, horseAt.z);
      this.interactables.setAvailable(HORSE_ID, this.horse.isParked() && !this.budmobile.hasRider());
      this.interactables.setAvailable("survival-start", !this.survival.isActive() && !this.budmobile.hasRider() && !this.horse.hasRider());
      this.interactables.update(dt);
      this.groundItems.update(dt);
      this.objectiveBeacon.update(dt, this.objectiveShown(), this.player.getPosition());
      // The waypoint he's set on the map, as plain to see in the world (not in a scene).
      this.waypointBeacon.update(dt, this.cutscenes.isActive() || this.sequenceRunning ? null : this.waypoint, this.player.getPosition());
      this.keepToBattleArea();
      this.keepOffTheGiant();
      this.keepToTheIsland(dt);
      this.zombiesRun.update(dt);
      // (The flashbacks' kings have their magic ready: it fills back up while it's put away.)
      if (this.persona && !this.player.getMagic().active) this.player.addMagicCharge(dt / 6);
      this.match?.update(dt);
      const round = this.survival.update(dt, this.player.getPosition());
      // (In a match the host's game only says so — the server ends it.)
      if (this.match) {
        if (round.roundWon !== undefined) this.match.roundWon(round.roundWon);
        if (round.completed) this.match.matchWon();
      } else if (round.completed) void this.finishSurvival("completed");
      const at = this.player.getPosition();
      this.loot.update(dt, at.x, at.z);
      this.challenges.update(dt, at.x, at.z, this.budmobile.hasRider(), this.horse.hasRider()); // (the horse's ground counts as neither a walk nor a ride of the Budmobile)
      this.cutscenes.update(dt);
      this.cutsceneActors?.update(dt);
      const playerPos = this.player.getPosition();
      this.crowdSuppressionTimer -= dt;
      if (this.crowdSuppressionTimer <= 0) {
        this.updateCrowdSuppression();
        this.checkCityArrival();
        this.checkBattleArea();
      }
      this.crowdManagers.forEach((c) => c.update(dt, playerPos));
      this.doorstepGreeters.update(dt, playerPos);
      this.grass.update(playerPos);
      this.meadowGrass.update(playerPos, this.sequenceRunning ? 14 : 2); // more meadow per frame while the screen is covered
      this.grassBlades?.update(playerPos, this.sequenceRunning ? 12 : 3);
      this.chimneySmoke?.update(playerPos, dt);
      this.farGrass.update(playerPos, this.sequenceRunning ? 10 : 1);
      this.carpetGrass.update(playerPos, this.sequenceRunning ? 12 : 1.5);
      this.flowers.update(playerPos, this.sequenceRunning ? 10 : 1.2);
      this.carpetFar.update(playerPos, this.sequenceRunning ? 10 : 1.2);
      this.towns.update(dt);
      this.battleArea.update(playerPos);
      this.lostRuins.update(playerPos, dt);
      this.giant.update(dt, playerPos);
      this.updateGiantEncounters(dt, playerPos);
      this.updateRuinsGhost(dt, playerPos);
      this.river.update(dt);
      this.raidSmoke?.setRunning(this.missions.hasFlag("splifford-raided") && !this.missions.hasFlag("splifford-safe"));
      this.villageFire?.setState(this.missions.hasFlag("splifford-fire-out") ? "smouldering" : this.missions.hasFlag("splifford-burning") ? "burning" : "off");
      this.updateBossFight();
      this.dragonBoss?.update(dt);
      this.wilds.update(dt, playerPos, this.player.camera.globalPosition);
      if (!this.bossFight) this.enemyManager.updateCapitalPatrols(this.missions.hasFlag("crown-hunts-clipper"), playerPos, this.missions.activeMissionId === "k3-king");
      if (!this.bossFight) this.enemyManager.updateRoadKnights(this.missions.hasFlag("crown-hunts-clipper"), playerPos);
      // The walk to the capital for his knighting: gangs along the road (see EnemyManager.updateRoadGangs).
      const status = this.missions.getStatus();
      this.enemyManager.updateRoadGangs(status?.missionId === "k1-letter" && status.step === 1, playerPos);
      this.districtTracker.update(dt);
      this.updateWaypoint(dt);
      this.shadowCullTimer -= dt;
      if (this.shadowCullTimer <= 0) {
        this.shadowCullTimer = 0.25;
        this.shadowCull?.();
      }
      this.syncPositionToReact(dt);
      this.syncAimingToReact();
      this.scene.render();
    });

    // The canvas always fills the screen — but its size changes without a window "resize" in some browsers (a phone's toolbars sliding
    // away, a turn of the device, the page laying out after the engine started). Watching the canvas itself catches all of them.
    window.addEventListener("resize", this.handleResize);
    window.addEventListener("orientationchange", this.handleResize);
    window.visualViewport?.addEventListener("resize", this.handleResize);
    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(this.handleResize);
      this.resizeObserver.observe(canvas);
    }
    this.handleResize();
    return true;
  }

  private resizeObserver: ResizeObserver | null = null;
  private worldPaused = false;
  /** The NPCs an actor stands in for, and whether the player's hidden, in the scene playing now. */
  private sceneHiddenNpcs = new Set<string>();
  private scenePlayerHidden = false;
  /** Matches the drawing buffer to the canvas's size on screen (at the render scale), whenever it changes. */
  private handleResize = () => {
    if (this.disposed) return;
    const canvas = this.engine.getRenderingCanvas();
    if (!canvas || canvas.clientWidth === 0 || canvas.clientHeight === 0) return; // hidden or not laid out yet — the observer calls again once it is
    this.engine.resize();
  };

  /** React's side of the input switch — false while a menu, dialogue or overlay is open. */
  setInputEnabled(enabled: boolean) {
    this.uiPaused = !enabled;
    this.refreshInputEnabled();
  }

  private refreshInputEnabled() {
    const enabled = !this.uiPaused && !this.sequenceRunning && !this.worldPaused && !this.menuPaused;
    this.inputEnabled = enabled;
    this.player.setInputEnabled(enabled);
    // No talking to people or using things from up on the Budmobile (or a horse).
    const riding = (this.budmobile?.hasRider() ?? false) || (this.horse?.hasRider() ?? false);
    this.npcManager.setEnabled(enabled && !riding);
    this.interactables?.setEnabled(enabled && !riding);
  }

  /**
   * The Budmobile, parked beside the safe house. It stays wherever the
   * player leaves it. E hops on (through the interactables, like any
   * usable thing) and, while riding, E hops off.
   */
  private createBudmobile() {
    const parking = this.cityDef.safeHouses[0]?.parking ?? { ...this.cityDef.spawnPoint, yaw: 0 };
    this.budmobile = new Budmobile(this.scene, BUDMOBILE, parking, this.player, this.bridge, (running) => this.setSequenceRunning(running));
    this.interactables.add(this.scene, {
      id: BUDMOBILE.id,
      kind: "vehicle",
      label: "the Budmobile",
      action: "ride",
      position: { x: parking.x, z: parking.z },
      radius: BUDMOBILE_INTERACT_RADIUS,
      showMarker: false,
    });
    this.scene.onKeyboardObservable.add((kbInfo) => {
      if (kbInfo.type === KeyboardEventTypes.KEYDOWN && kbInfo.event.key.toLowerCase() === "e" && this.inputEnabled) this.budmobile.tryDismount() || this.horse?.requestDismount();
    });
    this.bridge.on("rideChanged", () => this.refreshInputEnabled());
    // The Afterburn: hopping off with the rush still in you.
    this.budmobile.onDismounted = () => {
      const burn = garageTuning(this.garage).afterburn;
      if (!burn) return;
      this.progression.addBuff("strength", burn.amount, burn.seconds, "afterburn");
      this.progression.addBuff("defense", burn.amount, burn.seconds, "afterburn");
    };
  }

  /**
   * The horse: it stands beside the Cordozar House, the safe house in Splifford — saddled, waiting — and goes back there when it's
   * left behind. E beside it gets on (through the interactables); riding, E gets off.
   */
  private createHorse() {
    const spot = HORSE_STALL;
    this.horse = new Horse(this.scene, spot, this.player, this.bridge, (running) => this.setSequenceRunning(running), this.shadowGenerator);
    this.interactables.add(this.scene, {
      id: HORSE_ID,
      kind: "vehicle",
      label: "the horse",
      action: "ride",
      position: { x: spot.x, z: spot.z },
      radius: HORSE_INTERACT_RADIUS,
      showMarker: false,
    });
  }

  // ---------- The Werkstatt ----------

  /** The Budmobile's upgrades bought so far. */
  private garage: GarageLevels = { ...NO_UPGRADES };

  getGarage(): GarageLevels {
    return { ...this.garage };
  }

  /** Whether the player has the Budmobile now (Kenny's gift, at the end of Chapter One — but not while the Dude has it, in Chapter Two). */
  hasBudmobile(): boolean {
    // (The flashbacks: La Mousse's gift to the King — his and his son's, till the flashbacks are over.)
    if (this.missions.hasFlag("bud-for-the-king") && !this.missions.hasFlag("prologue-done")) return true;
    const away = this.missions.hasFlag("budmobile-taken") && !this.missions.hasFlag("budmobile-returned");
    return this.missions.hasFlag("chapter-1-complete") && !away;
  }

  /** One more level of an upgrade (the gold is taken by the UI). False if it's already at its top, or there's no Budmobile yet. */
  /** The Waffenschmied: one level more for `kind` (the gold's paid by the UI); false if the character's level doesn't allow it yet. */
  upgradeWeapon(kind: WeaponKind): boolean {
    const done = this.progression.upgradeWeapon(kind);
    if (done) this.bridge.emit("requestSave", { reason: "weapon-upgrade" });
    return done;
  }

  /** His shield's level (the Waffenschmied's). */
  private shieldLevel = 0;
  getShieldLevel(): number {
    return this.shieldLevel;
  }

  /** The Waffenschmied strengthens his shield a level (the gold's the UI's to take). False at the top already. */
  upgradeShield(): boolean {
    if (this.shieldLevel >= SHIELD_MAX_LEVEL) return false;
    this.shieldLevel++;
    this.player.setShieldLevel(this.shieldLevel);
    this.bridge.emit("requestSave", { reason: "purchase" });
    return true;
  }

  upgradeBudmobile(id: GarageUpgradeId): boolean {
    const def = GARAGE_UPGRADES.find((u) => u.id === id);
    if (!def || !this.hasBudmobile() || this.garage[id] >= def.prices.length) return false;
    this.garage[id]++;
    this.applyGarage();
    this.bridge.emit("requestSave", { reason: "purchase" });
    return true;
  }

  private applyGarage() {
    this.budmobile?.setTuning(garageTuning(this.garage));
  }

  /**
   * At a Werkstatt: the Budmobile is brought round to where the player stands, from wherever on the map it was — the screen goes dark
   * a moment and when it comes back it's parked beside them. False if there's no Budmobile yet, it's being ridden, or something else
   * is playing.
   */
  /**
   * A spot beside the player where the whole bud stands clear (never half in a wall): to their right, else left, behind, ahead —
   * close first, then further out, nose the way they face or across. (Nowhere clear about him — a tight spot: where he stands.)
   */
  private budSpotNearPlayer(onlyClear = false): { x: number; z: number; yaw: number } | null {
    const p = this.player.getPosition();
    const yaw = this.player.getFacingYaw();
    for (const distance of [4, 5.5, 7, 9]) {
      for (const turn of [Math.PI / 2, -Math.PI / 2, Math.PI, 0, Math.PI / 4, -Math.PI / 4, (3 * Math.PI) / 4, (-3 * Math.PI) / 4]) {
        const a = yaw + turn;
        const x = p.x + Math.sin(a) * distance;
        const z = p.z + Math.cos(a) * distance;
        for (const facing of [yaw, a + Math.PI / 2]) if (this.budmobile.fitsAt(x, z, facing)) return { x, z, yaw: facing };
      }
    }
    return onlyClear ? null : { x: p.x, z: p.z, yaw };
  }

  async callBudmobile(): Promise<boolean> {
    if (!this.hasBudmobile() || this.budmobile.hasRider() || this.sequenceRunning || this.player.isDead()) return false;
    this.setSequenceRunning(true);
    this.bridge.emit("screenFade", { opacity: 1, durationMs: FADE_OUT_MS });
    await this.wait(FADE_OUT_MS + 50);
    if (this.disposed) return false;
    this.budmobile.setPose(this.budSpotNearPlayer()!);
    await this.wait(REST_DARK_MS * 0.6);
    if (this.disposed) return false;
    this.bridge.emit("screenFade", { opacity: 0, durationMs: FADE_IN_MS });
    await this.wait(FADE_IN_MS * 0.5);
    if (this.disposed) return false;
    this.setSequenceRunning(false);
    return true;
  }

  /**
   * At a Werkstatt: the horse brought round to where the player stands, as the Budmobile is — the screen goes dark a moment and it's
   * standing beside him. False if it's being ridden, or something else is playing.
   */
  async callHorse(): Promise<boolean> {
    if (this.horse.hasRider() || this.budmobile.hasRider() || this.sequenceRunning || this.player.isDead()) return false;
    this.setSequenceRunning(true);
    this.bridge.emit("screenFade", { opacity: 1, durationMs: FADE_OUT_MS });
    await this.wait(FADE_OUT_MS + 50);
    if (this.disposed) return false;
    this.horse.setPose(this.horseSpotNearPlayer());
    await this.wait(REST_DARK_MS * 0.6);
    if (this.disposed) return false;
    this.bridge.emit("screenFade", { opacity: 0, durationMs: FADE_IN_MS });
    await this.wait(FADE_IN_MS * 0.5);
    if (this.disposed) return false;
    this.setSequenceRunning(false);
    return true;
  }

  /** A clear spot beside the player for the horse: to his right, else left, behind, ahead — close first (as budSpotNearPlayer). */
  private horseSpotNearPlayer(): { x: number; z: number; yaw: number } {
    const p = this.player.getPosition();
    const yaw = this.player.getFacingYaw();
    for (const distance of [2.6, 3.6, 5, 7]) {
      for (const turn of [Math.PI / 2, -Math.PI / 2, Math.PI, 0, Math.PI / 4, -Math.PI / 4, (3 * Math.PI) / 4, (-3 * Math.PI) / 4]) {
        const a = yaw + turn;
        const x = p.x + Math.sin(a) * distance;
        const z = p.z + Math.cos(a) * distance;
        for (const facing of [yaw, a + Math.PI / 2]) if (this.horse.fitsAt(x, z, facing)) return { x, z, yaw: facing };
      }
    }
    return { x: p.x + Math.sin(yaw + Math.PI / 2) * 2.6, z: p.z + Math.cos(yaw + Math.PI / 2) * 2.6, yaw };
  }

  /** Where the horse is, and whether it's being ridden — for the maps. */
  getHorseMarker(): { x: number; z: number; ridden: boolean } {
    const p = this.horse.getPosition();
    return { x: p.x, z: p.z, ridden: this.horse.hasRider() };
  }

  /** Where the Budmobile is, and whether it's being ridden — for the maps. Null while he hasn't got it (before Kenny's gift, or the Dude has it). */
  getVehicleMarker(): { x: number; z: number; ridden: boolean } | null {
    if (!this.hasBudmobile()) return null;
    // (Due back at High Haven: shown there at once, not where it was taken from — see the update's hand-back.)
    const p = this.missions.hasFlag("budmobile-returned") && !this.missions.hasFlag("budmobile-at-high-haven") ? BUD_AT_HIGH_HAVEN : this.budmobile.getPosition();
    return { x: p.x, z: p.z, ridden: this.budmobile.hasRider() };
  }

  /**
   * This frame's time step, steadied. The engine times each frame by when its callback happens to run, which wobbles a few
   * milliseconds either way while the screen itself goes on at an even beat — and everything moved by that wobbling step moved
   * unevenly: at a horse's gallop (14 m/s) a 3 ms wobble is a 4 cm stutter, frame on frame, plain to see from the side (2026-11-29,
   * the user). So small wobbles are evened out (the running average); a real long frame still counts in full, so nothing falls behind.
   */
  private steadyFrameSeconds(): number {
    const raw = Math.min(0.25, this.engine.getDeltaTime() / 1000);
    if (this.frameStep <= 0) this.frameStep = raw;
    this.frameStep += (raw - this.frameStep) * 0.08;
    const steady = Math.abs(raw - this.frameStep) < this.frameStep * 0.35;
    if (!steady) return raw;
    // (What was borrowed or lent by evening out is paid back a little at a time — over a few seconds the clock comes out exact.)
    const step = this.frameStep + this.frameDebt * 0.05;
    this.frameDebt += raw - step;
    return step;
  }
  private frameStep = 0;
  private frameDebt = 0;

  /** Holds player input off for the length of an engine-run sequence (cutscene, rest, death). */
  /** Everything around the player is in: the people loaded, the grass placed, and every material's shader compiled (isReady compiles them). */
  private worldSettled(): boolean {
    return charactersSettled(this.scene) && this.meadowGrass.isSettled() && this.carpetGrass.isSettled() && this.flowers.isSettled() && this.carpetFar.isSettled() && this.scene.isReady();
  }

  /** Waits (at most `maxMs`) until worldSettled. */
  private async waitForWorld(maxMs: number) {
    const start = performance.now();
    while (!this.disposed && !this.worldSettled() && performance.now() - start < maxMs) await this.wait(100);
  }

  private setSequenceRunning(running: boolean) {
    this.sequenceRunning = running;
    setCharacterLoadBurst(this.scene, running); // nobody sees the hitches behind a cutscene or a black screen
    this.refreshInputEnabled();
  }

  private wait(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  // ---------- Sequences ----------

  /**
   * The load-in shot, at the start of the game and after every respawn:
   * from high above, the camera circles down onto the player and settles
   * straight behind them — the way they'll be facing when play begins.
   * The screen starts black and fades in as it begins; input (and the
   * HUD) come back only once the camera is exactly in place.
   * `waitForWorld` holds it until the scene has finished loading.
   */
  private playLoadIn(waitForWorld: boolean, then?: () => void) {
    this.setSequenceRunning(true);
    this.player.setCameraOverride(true);
    const end = this.player.getCameraRestPose();
    this.cutscenes.prepare(CUTSCENES.loadIn, end, () => {
      this.player.setCameraOverride(false);
      this.setSequenceRunning(false);
      // Skipped before it began? The black still has to clear.
      this.bridge.emit("screenFade", { opacity: 0, durationMs: 400 });
      then?.();
    });
    const start = () => {
      if (this.disposed) return;
      this.bridge.emit("screenFade", { opacity: 0, durationMs: 1200 });
      this.cutscenes.begin();
    };
    if (waitForWorld) this.whenLoaded(() => setTimeout(start, INTRO_START_DELAY_MS));
    else setTimeout(start, 150);
  }

  /** Resuming after a refresh: no opening shot — the camera starts behind the player and the black lifts once the world has loaded. */
  private fadeInWhenReady(then: () => void) {
    this.setSequenceRunning(true);
    let started = false;
    const start = () =>
      setTimeout(() => {
        if (this.disposed || started) return;
        started = true;
        const pose = this.player.getCameraRestPose();
        const camera = this.player.camera;
        camera.alpha = pose.alpha;
        camera.beta = pose.beta;
        camera.radius = pose.radius;
        camera.setTarget(pose.target, false, false, true); // keep the angles just set
        this.setSequenceRunning(false);
        this.bridge.emit("screenFade", { opacity: 0, durationMs: 700 });
        then();
      }, INTRO_START_DELAY_MS);
    this.whenLoaded(start);
  }

  /**
   * Calls `then` once the world and every model in it have loaded (or
   * LOAD_MAX_WAIT_MS has passed), reporting progress to the loading screen
   * meanwhile.
   */
  private whenLoaded(then: () => void) {
    const tracker = LoadingTracker.for(this.scene);
    setLoadingScreen(this.scene, true);
    const report = setInterval(() => {
      if (this.disposed) return clearInterval(report);
      this.bridge.emit("loadingProgress", { ...tracker.progress(), done: false });
    }, LOADING_REPORT_MS);
    // (The shaders compiled while it loads let go of their source as they're built — the load's end is the phone's tightest moment.)
    this.shaderSourceTimer = setInterval(() => this.releaseShaderSources(), 2_000);
    tracker.whenDone(() => {
      applySurfaceGrain(this.scene); // (every plain-coloured surface given a texture's grain — see SurfaceGrain)
      // The fights' effects compiled now, not the first time they're seen (a hitch on a phone, mid-fight).
      this.enemyManager.warmUpEffects();
      this.player.warmUpEffects();
      // Then everything around the player — the people, the grass, and every shader compiled — so nothing pops in (or hitches) once play starts.
      const startedWaiting = performance.now();
      const waitForPeople = () => {
        if (this.disposed) return clearInterval(report);
        if (!this.worldSettled() && performance.now() - startedWaiting < CHARACTER_WAIT_MAX_MS) return void setTimeout(waitForPeople, 100);
        clearInterval(report);
        markLoadSettled();
        // The shaders' source text, kept by every compiled shader after it's built: tens of megabytes a phone hasn't got (see
        // releaseShaderSources) — let go now, and every little while after for any compiled since.
        this.releaseShaderSources();
        if (this.shaderSourceTimer) clearInterval(this.shaderSourceTimer);
        this.shaderSourceTimer = setInterval(() => this.releaseShaderSources(), 20_000);
        // From here, a crash mid-play is noted (see Quality's PLAYING_KEY) — but not while the page is hidden (the phone may close it then).
        markPlaying(document.visibilityState === "visible");
        this.visibilityHandler = () => markPlaying(document.visibilityState === "visible" && !this.disposed);
        document.addEventListener("visibilitychange", this.visibilityHandler);
        this.bridge.emit("loadingProgress", { fraction: 1, secondsLeft: 0, done: true });
        setLoadingScreen(this.scene, false);
        then();
        void preloadCharactersInBackground(this.scene);
      };
      waitForPeople();
    }, LOAD_MAX_WAIT_MS);
  }

  /** Space / Enter / Escape skip a skippable cutscene. */
  private setupCutsceneSkip() {
    this.scene.onKeyboardObservable.add((kbInfo) => {
      if (kbInfo.type !== KeyboardEventTypes.KEYDOWN || !this.cutscenes.isActive()) return;
      const key = kbInfo.event.key;
      if (key === " " || key === "Enter" || key === "Escape") this.cutscenes.skip();
    });
  }

  /**
   * Plays a story cutscene, ending on the camera behind the player; input
   * is off while it runs. If another sequence (a rest, the death screen,
   * another cutscene) is running, it waits for that to finish first.
   */
  /** How black the screen is now (the last screenFade asked for) — see startCutscene: a scene never starts, nor play resumes, on black. */
  private fadeOpacity = 1; // (the screen starts black — see GameScreen)

  playCutscene(id: CutsceneId, done?: () => void) {
    if (this.disposed) return;

    if (this.sequenceRunning || this.cutscenes.isActive() || this.player.isDead() || this.uiHold) {
      setTimeout(() => this.playCutscene(id, done), 400);
      return;
    }
    // A moment's lead-in: the HUD fades away first (input's off already), then the scene starts.
    this.setSequenceRunning(true);
    this.bridge.emit("cutsceneComing", undefined);
    setTimeout(() => {
      if (!this.disposed) this.startCutscene(id, done);
    }, CUTSCENE_LEAD_MS);
  }

  private startCutscene(id: CutsceneId, done?: () => void) {
    const def: CutsceneDefinition = CUTSCENES[id];
    // Riding the Budmobile: still on it afterwards — unless the scene puts the player somewhere (or hides him), off it first.
    if (def.playerAt || def.hidePlayer) this.budmobile.forceDismount();
    this.horse.forceDismount(); // (off the horse for any scene: its actors take over)
    this.setSequenceRunning(true);
    this.player.setCameraOverride(true);
    // Staging: the clock, where the player stands afterwards (the camera hands over to him there), who's kept out of sight.
    if (def.timeOfDay !== undefined) {
      this.elapsed = (Math.floor(this.elapsed / DAY_LENGTH_SECONDS) + 1) * DAY_LENGTH_SECONDS + def.timeOfDay * DAY_LENGTH_SECONDS;
      this.weather.clearNow(); // story scenes are lit as written — no surprise storm over a dawn farewell
    }
    if (def.playerAt) this.player.restoreState(def.playerAt.x, def.playerAt.z, def.playerAt.yaw ?? this.player.getFacingYaw(), this.player.getCurrentHealth());
    for (const npcId of def.hideNpcs ?? []) this.npcManager.setSceneHidden(npcId, true);
    this.sceneHiddenNpcs = new Set(def.hideNpcs ?? []);
    this.sceneCrowdsHidden = def.hideCrowdsNear ?? null;
    this.updateCrowdSuppression();
    this.scenePlayerHidden = !!def.hidePlayer;
    this.npcManager.setLabelsShown(false);
    CrowdManager.labelsHidden = true;
    if (def.hidePlayer) this.player.setModelVisible(false);
    this.player.setWeaponStowed(true); // (empty-handed in the scene; back in his hand after)
    this.enemyManager.setSceneHidden(true);
    const actors = new CutsceneActors(this.scene, this.shadowGenerator);
    this.cutsceneActors = actors;
    this.enemyManager.removeAllies(); // (a fight's allies go with it: the next scene stages whoever's still about)
    this.cutscenes.prepare(def, this.player.getCameraRestPose(), () => {
      actors.dispose();
      if (this.cutsceneActors === actors) this.cutsceneActors = null;
      for (const npcId of def.hideNpcs ?? []) this.npcManager.setSceneHidden(npcId, false);
      this.sceneHiddenNpcs = new Set();
      this.sceneCrowdsHidden = null;
      this.updateCrowdSuppression();
      this.scenePlayerHidden = false;
      this.npcManager.setLabelsShown(true);
      CrowdManager.labelsHidden = false;
      if (def.hidePlayer) this.player.setModelVisible(true);
      this.player.setWeaponStowed(false);
      this.enemyManager.setSceneHidden(false);
      this.player.setCameraOverride(false);
      // A scene that's put him somewhere else (back to the city, out on the road) or let time pass (a night, days, years) brings the
      // Budmobile along, once he has it — waiting beside him, not left where it was before the scene.
      if ((def.playerAt || def.timeOfDay !== undefined) && this.hasBudmobile() && !this.budmobile.hasRider()) {
        const bud = this.budmobile.getPosition();
        const p = this.player.getPosition();
        // (Only where it stands clear — never on top of him.)
        const spot = Math.hypot(bud.x - p.x, bud.z - p.z) > 25 ? this.budSpotNearPlayer(true) : null;
        if (spot) this.budmobile.setPose(spot);
      }
      const finish = () => {
        this.markCheckpoint(); // (the end of a cutscene is a checkpoint)
        this.wilds.refreshAll(); // (the trees round where play resumes, rebuilt for the camera back behind him)
        this.setSequenceRunning(false);
        done?.();
        // A scene that ended on black (into the next one): if nothing follows straight on, lift it — never hand back a black screen.
        if (!this.sequenceRunning && !this.cutscenes.isActive() && this.fadeOpacity > 0.01) this.bridge.emit("screenFade", { opacity: 0, durationMs: 600 });
      };
      if (this.worldSettled()) return finish();
      // Not all in yet (people, grass, shaders around where play resumes). Usually it's a moment away — wait for it without a word;
      // if it isn't, hold the screen dark rather than hand over a stuttering game.
      void (async () => {
        await this.waitForWorld(POST_CUTSCENE_QUIET_WAIT_MS);
        if (this.disposed) return;
        if (!this.worldSettled()) {
          this.bridge.emit("screenFade", { opacity: 1, durationMs: 250 });
          await Promise.all([this.wait(350), this.waitForWorld(POST_CUTSCENE_WAIT_MS)]);
          if (this.disposed) return;
          this.bridge.emit("screenFade", { opacity: 0, durationMs: 450 });
        }
        finish();
      })();
    });
    // The cast loads first (a moment, under the cutscene's black bars), then it rolls — but never held up past ACTORS_WAIT_MS: on a
    // phone a scene of six people each in a model of their own could keep the screen black for half a minute (or, a load gone wrong,
    // for good). Whoever's still loading steps in as they arrive.
    let rolled = false;
    const roll = () => {
      if (rolled || this.disposed) return;
      rolled = true;
      // The last scene ended on black (a fade out into this one): this one fades in, unless its own first moments say otherwise.
      if (this.fadeOpacity > 0.01) this.bridge.emit("screenFade", { opacity: 0, durationMs: 900 });
      this.cutscenes.begin();
    };
    void actors.load(def).then(roll, roll);
    setTimeout(roll, ACTORS_WAIT_MS);
  }

  /**
   * The Battle Area is shut but for a Survival Challenge: outside one, nobody gets in (on foot or over the wall on the Budmobile) —
   * he's eased back out; in one, nobody gets out — he's eased back in.
   */
  /** Where the player (or the Budmobile under him) last was that's allowed — what he's put back to when he strays up the giant. */
  private lastOffGiant: { x: number; z: number } | null = null;
  private giantNoticed = false;

  /**
   * The Sleeping Giant is closed above High Haven — on foot and in the air: the Hotbox sits shut on its shrine, and nobody goes up
   * to it yet. Anywhere on the giant whose ground stands more than MOUNTAIN_CLOSED_ABOVE over High Haven, he's put back where he
   * was (with a word on why, the first time). High Haven itself, and the trail up to it, stay open.
   */
  /**
   * Out over the open sea (the Budmobile flies out past the beaches): the screen darkens over STRAY_SECONDS — turned back in time, it
   * clears — and if he's still out there then, the sea has him: he dies, and wakes on land (the Budmobile back at its home).
   */
  private keepToTheIsland(dt: number) {
    const p = this.player.getPosition();
    const out = !this.match && !this.player.isDead() && !this.isCutscenePlaying() && Math.hypot(p.x, p.z) > coastAt(p.x, p.z) + GameEngine.STRAY_MARGIN;
    this.strayed = out ? this.strayed + dt : Math.max(0, this.strayed - dt * 2);
    if (this.strayed < GameEngine.STRAY_SECONDS) return;
    this.strayed = 0;
    this.budmobile.returnHome();
    this.player.receiveDamage(this.player.getMaxHealth() * 100);
    this.bridge.emit("playerHealthChanged", { current: 0, max: this.player.getMaxHealth() });
    this.bridge.emit("playerDied", undefined);
  }
  /** How far out past the coast (m) the open sea begins, and how long (s) he may stay out over it. */
  private static readonly STRAY_MARGIN = 90;
  private static readonly STRAY_SECONDS = 3;
  /** How long he's been out over the open sea (s; easing back off once he's turned back). */
  private strayed = 0;
  /** Out over the open sea: how far through the time he's allowed there (0..1) — the screen darkens with it. */
  getStrayed(): number {
    return Math.min(1, this.strayed / GameEngine.STRAY_SECONDS);
  }

  private keepOffTheGiant() {
    const riding = this.budmobile.hasRider() || this.horse.hasRider();
    const p = this.budmobile.hasRider() ? this.budmobile.getPosition() : this.horse.hasRider() ? this.horse.getPosition() : this.player.getPosition();
    const onGiant = p.x > GIANT_BOUNDS.minX && p.x < GIANT_BOUNDS.maxX && p.z > GIANT_BOUNDS.minZ && p.z < GIANT_BOUNDS.maxZ && giantShape(p.x, p.z) > 1;
    const closed = onGiant && sampleTerrainHeight(p.x, p.z) > HIGH_HAVEN.h + MOUNTAIN_CLOSED_ABOVE;
    if (!closed || this.player.isDead() || this.cutscenes.isActive()) {
      if (!closed) this.lastOffGiant = { x: p.x, z: p.z };
      return;
    }
    const back = this.lastOffGiant ?? { x: HIGH_HAVEN.x, z: HIGH_HAVEN.z };
    p.x = back.x;
    p.z = back.z;
    if (!riding) p.y = Math.max(p.y, sampleGroundHeight(p.x, p.z) + 0.9);
    if (!this.giantNoticed) {
      this.giantNoticed = true; // (the hint once a session; after that the push back says it)
      this.bridge.emit("mountainSealed", undefined);
    }
  }

  private keepToBattleArea() {
    const p = this.budmobile.hasRider() ? this.budmobile.getPosition() : this.horse.hasRider() ? this.horse.getPosition() : this.player.getPosition();
    // (The arena: in a challenge, kept inside it; outside one, not to be walked into.)
    const inside = this.survival.isActive() || !!this.match;
    const arena = BATTLE_ARENA;
    const { center, wallRadius } = arena;
    // (Right in the middle there's no way out to push along: out toward the gate.)
    const mid = Math.hypot(p.x - center.x, p.z - center.z) < 0.5;
    const dx = mid ? Math.sin(arena.gate.bearing) : p.x - center.x;
    const dz = mid ? Math.cos(arena.gate.bearing) : p.z - center.z;
    const d = Math.hypot(dx, dz);
    const limit = inside ? wallRadius - 3 : wallRadius + 3;
    const wrong = inside ? d > limit : d < limit;
    if (!wrong || this.player.isDead()) return;
    p.x = center.x + (dx / d) * limit;
    p.z = center.z + (dz / d) * limit;
  }

  /** The arena the Survival Challenge is taken on. */
  private survivalArena: ArenaSite = BATTLE_ARENA;

  /** The Survival Challenge going (for the UI). */
  /** Whether he's on the Budmobile. */
  isRiding(): boolean {
    return (this.budmobile?.hasRider() ?? false) || (this.horse?.hasRider() ?? false);
  }

  isSurvivalActive(): boolean {
    return this.survival.isActive();
  }

  /** The Survival Challenge's difficulties as the gate shows them (open or locked at his level, and his records). */
  getSurvivalChoices(): SurvivalChoice[] {
    return this.survival.choices(this.progression.getLevel());
  }

  /**
   * Begins a Survival Challenge at `optionId` (chosen at the gate) — only if his level has opened it (checked here, not just in the
   * menu): the screen goes dark, he's put inside by the gate at full health, and the first round's breather begins as it comes back.
   */
  async startSurvival(optionId: SurvivalOptionId) {
    if (this.survival.isActive() || this.sequenceRunning || this.player.isDead()) return;
    if (!this.survival.canStart(optionId, this.progression.getLevel())) return;
    this.setSequenceRunning(true);
    this.bridge.emit("screenFade", { opacity: 1, durationMs: FADE_OUT_MS });
    await this.wait(FADE_OUT_MS + 100);
    if (this.disposed) return;
    this.budmobile.forceDismount();
    this.horse.forceDismount();
    const gate = this.survivalArena.gate;
    const inside = gate.inside;
    this.player.restoreState(inside.x, inside.z, gate.bearing + Math.PI, this.player.getMaxHealth());
    this.player.snapCameraBehind();
    // The Zombies runs: from nothing (shared/zombies) — alone here, the economy's his own.
    if (survivalOption(optionId).zombies)
      this.zombiesRun.start(this.runAuthority ?? new LocalAuthority(this.playerName, this.progression.getLevel(), cauldronCostFor(optionId)), this.survivalArena.center);
    this.survival.arena = this.survivalArena;
    this.survival.start(optionId, this.progression.getLevel());
    const magic = this.player.getMagic();
    if (magic.active && magic.element && this.player.forbiddenMagic(magic.element)) this.player.toggleMagic(); // (Kush put away at the gate)
    this.bridge.emit("screenFade", { opacity: 0, durationMs: FADE_IN_MS });
    await this.wait(FADE_IN_MS * 0.5);
    if (this.disposed) return;
    this.setSequenceRunning(false);
  }

  /**
   * Ends it — he fell, or finished it: outside the gate at full health, the payout handed over (see SurvivalMode.end: all of it
   * finished, +25%; all the XP and a quarter of the gold, fallen), the records saved, and the summary for the screen.
   */
  private async finishSurvival(reason: "died" | "completed") {
    if (!this.survival.isActive()) return;
    const option = this.survival.getOption().id;
    const local = this.zombiesRun.authority?.localId ?? "local";
    const last = this.zombiesRun.active ? this.zombiesRun.end() : null;
    const summary = this.survival.end(reason, last, local);
    this.loot.claimPrizes(); // (a boss's chest he never got to open is his all the same)
    this.setSequenceRunning(true);
    if (reason === "died") await this.wait(DEATH_SCREEN_MS);
    else await this.wait(400);
    if (this.disposed) return;
    this.bridge.emit("screenFade", { opacity: 1, durationMs: FADE_OUT_MS });
    await this.wait(FADE_OUT_MS + 100);
    if (this.disposed) return;
    const out = this.survivalArena.gate.outside;
    if (reason === "died") {
      this.player.respawn(new Vector3(out.x, sampleTerrainHeight(out.x, out.z) + GROUND_OFFSET, out.z));
      this.bridge.emit("playerRespawned", undefined);
    } else this.player.restoreState(out.x, out.z, this.survivalArena.gate.bearing, this.player.getMaxHealth());
    this.player.snapCameraBehind();
    if (summary.xp > 0) this.progression.grantXp(summary.xp);
    if (summary.gold > 0) this.bridge.emit("goldChanged", summary.gold);
    this.bridge.emit("survivalEnded", summary);
    if (reason === "completed") this.bridge.emit("survivalCompleted", { option });
    this.bridge.emit("requestSave", { reason: "survival" });
    this.bridge.emit("screenFade", { opacity: 0, durationMs: FADE_IN_MS });
    await this.wait(FADE_IN_MS * 0.5);
    if (this.disposed) return;
    this.setSequenceRunning(false);
  }

  /** The first time the player comes up to the Battle Area's gate: a word on what it is. */
  private checkBattleArea() {
    if (!this.missions || this.missions.hasFlag("entered-battle-area")) return;
    const p = this.player.getPosition();
    if (Math.hypot(p.x - BATTLE_GATE.outside.x, p.z - BATTLE_GATE.outside.z) > 45) return;
    this.missions.addFlag("entered-battle-area");
    this.bridge.emit("battleAreaEntered", undefined);
  }

  /**
   * The first time the player comes to a city's gate: its tour (content/cutscenes/story/arrivals.ts) — once per game per city, and
   * only when nothing else is going on (no other scene, no fight about them).
   */
  private checkCityArrival() {
    // (Not in the flashbacks: the tours are of Clipper's day — "the seat of King Doobie El Hashish".)
    if (this.sequenceRunning || this.cutscenes.isActive() || this.player.isDead() || !this.missions || this.persona) return;
    const p = this.player.getPosition();
    const city = arrivalAt(p.x, p.z);
    if (!city || this.missions.hasFlag(`arrived-${city}`)) return;
    if (this.enemyManager.getAllEnemies().some((e) => !e.isDead() && (e.getState() === "chase" || e.getState() === "attack"))) return;
    this.missions.addFlag(`arrived-${city}`);
    this.playCutscene(`arrive_${city}`);
  }

  /** Who's out of the streets: a playing cutscene's (hideCrowdsNear), and every place the story has emptied (EMPTIED_PLACES). */
  private updateCrowdSuppression() {
    this.crowdSuppressionTimer = 0.5;
    const scene = this.sceneCrowdsHidden;
    const emptied = EMPTIED_PLACES.filter((p) => this.missions?.hasFlag(p.flag) && !(p.until && this.missions.hasFlag(p.until)));
    for (const crowd of this.crowdManagers) {
      const arena = this.bossFight?.arena;
      const hidden = (scene !== null && crowd.isNear(scene.x, scene.z, scene.radius)) || emptied.some((p) => crowd.isNear(p.x, p.z, p.radius)) || !!arena; // (a boss fight: nobody about but him and his foe)
      crowd.setSuppressed(hidden);
    }
  }

  /** Carries out a cutscene's timeline event (see babylon/cutscenes/types.ts for the kinds). */
  private handleCutsceneEvent(event: CutsceneEvent) {
    switch (event.type) {
      case "fade":
        this.bridge.emit("screenFade", { opacity: event.opacity, durationMs: event.durationMs });
        break;
      case "tint":
        this.bridge.emit("screenTint", { opacity: event.opacity, durationMs: event.durationMs });
        break;
      case "intro": {
        const at = this.cutsceneActors?.headOf(event.actor);
        if (!at) break;
        this.cutsceneActors?.handle({ at: event.at, type: "face", actor: event.actor, toward: { x: this.player.camera.position.x, z: this.player.camera.position.z } });
        this.cutscenes.startIntro(at.clone(), event.name, event.title);
        break;
      }
      case "sound":
        this.sounds.play(event.soundId);
        break;
      case "flag":
        this.missions.addFlag(event.flag);
        break;
      case "say": {
        if (event.actor) {
          const actors = this.cutsceneActors;
          const head = actors?.headOf(event.actor);
          if (head) this.speech.say(`actor-${event.actor}`, () => actors?.headOf(event.actor!) ?? head, event.text, { seconds: event.seconds ?? 3, heightAbove: 2.4 });
          break;
        }
        const pos = event.npcId ? this.npcManager.getPosition(event.npcId) : null;
        if (!pos || !event.npcId) break;
        const at = new Vector3(pos.x, sampleGroundHeight(pos.x, pos.z), pos.z);
        this.speech.say(`npc-${event.npcId}`, () => at, event.text, { seconds: event.seconds ?? 3, heightAbove: 2.6 });
        break;
      }
      case "act":
      case "move":
      case "place":
      case "face":
      case "hide":
      case "appear":
        this.cutsceneActors?.handle(event);
        break;
    }
  }

  /** Story mode: missions, their objectives and cutscenes. */
  private createMissions() {
    this.missions = new MissionManager(this.bridge, {
      grantXp: (amount) => this.progression.grantXp(amount),
      grantGold: (amount) => this.bridge.emit("goldChanged", amount),
      playCutscene: (id, done) => this.playCutscene(id, done),
      npcPosition: (npcId) => this.npcManager.getPosition(npcId),
      safeHousePosition: () => this.cityDef.safeHouses[0]?.door ?? null,
      vehiclePosition: () => {
        const p = this.budmobile.getPosition();
        return { x: p.x, z: p.z };
      },
      setCast: (cast) => {
        for (const npc of this.cityDef.npcs) {
          const spot = cast[npc.id];
          if (spot === undefined || spot === "default") this.npcManager.resetStoryPlacement(npc.id);
          else this.npcManager.setStoryPlacement(npc.id, spot === "hidden" ? null : spot);
        }
      },
      spawnSquad: (squad, skip) => {
        const ids = this.enemyManager.spawnSquad(squad.members.slice(skip));
        if (squad.charge) for (const id of ids) this.enemyManager.getEnemyById(id)?.provoke();
        if (squad.allies) this.enemyManager.spawnAllies(squad.allies);
        return ids;
      },
      removeEnemies: (ids) => this.enemyManager.removeEnemies(ids),
      enemyPosition: (id) => {
        const enemy = this.enemyManager.getEnemyById(id);
        if (!enemy || enemy.isDead()) return null;
        const p = enemy.getPosition();
        return { x: p.x, z: p.z };
      },
      addStoryObject: (o) => this.interactables.add(this.scene, { id: o.id, kind: "story", label: o.label, action: o.action, position: { x: o.x, z: o.z }, radius: 2.4 }),
      removeStoryObject: (id) => this.interactables.remove(id),
      startBossFight: (o) => this.startBossFight(o),
      endBossFight: () => this.endBossFight(),
      hasMagic: () => !!this.player.getMagic().element,
      setPersona: (persona) => this.applyPersona(persona),
    });
  }

  /** Who he's played as now (the story's flashbacks — see content/story/personas), and his own power while he is (put back after). */
  private persona: PersonaId | null = null;
  private personaOwnMagic: { element: MagicElement | null; energy: number } | null = null;

  /**
   * The story's flashbacks: played as King Zaza, or his son — their look, their level and weapons, their herbs and their magic, full
   * — or Clipper again (null), his own back as they were. Nothing of his is touched meanwhile, and nothing earned is his.
   */
  private applyPersona(id: PersonaId | null) {
    if (id === this.persona) return;
    const was = this.persona;
    this.persona = id;
    const def = id ? PERSONAS[id] : null;
    this.enemyManager.oldDays = !!def;
    if (def) {
      if (!was) {
        const own = this.player.getMagic();
        this.personaOwnMagic = { element: own.element, energy: own.energy };
      }
      this.progression.setPersona({ level: def.level, weapons: new Map(def.weapons.map((w) => [w.kind, w.level])) });
      this.player.setSkin(def.skin);
      this.player.setMagic(def.magic, 1);
      this.healPlayerShare(1); // (at his own full strength — the King's, the prince's)
    } else {
      this.progression.setPersona(null);
      this.player.setSkin("ninja");
      this.healPlayerShare(1);
      const own = this.personaOwnMagic;
      this.personaOwnMagic = null;
      this.player.setMagic(own?.element ?? null, own?.energy ?? 0);
    }
    if (def) this.announcePersona();
    else {
      this.bridge.emit("arsenalChanged", null);
      this.bridge.emit("personaChanged", null);
    }
  }

  /** Who he's played as, told to the screen (again — a game loads before the screen's listening: it asks once it is). Nothing if himself. */
  announcePersona() {
    const def = this.persona ? PERSONAS[this.persona] : null;
    if (!def) return;
    this.bridge.emit("arsenalChanged", def ? { weapons: def.weapons.map((w) => ({ kind: w.kind, tier: 0 })), persona: true } : null);
    this.bridge.emit("personaChanged", def ? { name: def.name, herbs: def.herbs } : null);
  }

  /**
   * A story boss fight (the "boss" objective): the boss put in the ring, the ring of light raised round it, and everyone else cleared
   * out of it — nobody else may join in, and the player can't leave it (see updateBossFight). Returns the boss's enemy id.
   */
  private startBossFight(objective: Extract<Objective, { kind: "boss" }>): string {
    this.endBossFight();
    // The first great fight (Chapter One's challenger): how magic works.
    if (this.persona && !this.missions.hasFlag("seen-magic-tutorial")) this.bridge.emit("magicTutorialDue", undefined);
    // (Its ring of light a good deal wider than the story's own — room to move, to read his spells and get out of them.)
    const o = { ...objective, arena: { ...objective.arena, radius: objective.arena.radius * ARENA_GROW } };
    this.budmobile.forceDismount();
    this.horse.forceDismount();
    const [id] = this.enemyManager.spawnSquad([o.boss]);
    const boss = this.enemyManager.getEnemyById(id);
    if (boss) {
      boss.healthFloor = Math.max(0, o.until - 0.06); // (never beaten outright — the story takes over at `until`)
      boss.barFloor = o.until; // (its bar empty there)
      if (boss.sorcery) boss.sorcery.arena = o.arena;
      boss.provoke(o.arena.radius * 4);
    }
    // (Whoever fights beside him, in the ring with him.)
    const allies = o.allies?.length ? this.enemyManager.spawnSquad(o.allies) : [];
    for (const ally of allies) this.enemyManager.getEnemyById(ally)?.provoke(o.arena.radius * 4);
    this.bossFight = { id, allies, arena: o.arena, until: o.until, barrier: new ArenaBarrier(this.scene, o.arena), broken: false, clearAt: 0 };
    this.clearArena();
    // Just him and his foe: everyone else out of the world till it's over.
    this.npcManager.setFightHidden(true);
    this.updateCrowdSuppression();
    return id;
  }

  /** The wyvern in the open country (see DragonBoss) — never in a match: the others' games know nothing of it. */
  private dragonBoss: DragonBoss | null = null;
  private createDragonBoss() {
    this.dragonBoss = new DragonBoss({
      scene: this.scene,
      player: this.player,
      combat: this.combatManager,
      shadows: this.shadowGenerator,
      present: () => !this.match && !this.persona && !this.bossFight && !this.survival.isActive() && !this.missions.hasFlag(DRAGON_BEATEN),
      held: () => this.sequenceRunning || this.cutscenes.isActive() || this.player.isTalking(),
      clearRing: () => {
        if (this.budmobile.hasRider()) this.budmobile.forceDismount();
        if (this.horse.hasRider()) this.horse.forceDismount();
        const others = this.enemyManager.getAllEnemies().filter((e) => inWyvernRest(e.getPosition().x, e.getPosition().z, 6));
        if (others.length) this.enemyManager.removeEnemies(others.map((e) => e.id));
      },
      playSound: (id) => this.playSound(id),
      beaten: (x, z) => {
        const { chest, chestGold } = DRAGON_BOSS.reward;
        const p = this.player.getPosition();
        this.loot.dropPrize(chest, x, z, Math.atan2(p.x - x, p.z - z), endlessPrize(3, [...this.ownedWeapons]), endlessPrizeLevel(3, this.progression.getLevel()), chestGold);
        this.missions.addFlag(DRAGON_BEATEN);
        this.bridge.emit("requestSave", { reason: "wyvern" });
      },
    });
    this.bridge.on("playerRespawned", () => this.dragonBoss?.playerRespawned());
  }

  /** For the HUD's bar at the top of the screen, or null. */
  getDragonBar(): DragonBarView | null {
    return this.cutscenes.isActive() ? null : (this.dragonBoss?.getBar() ?? null);
  }

  private endBossFight() {
    const fight = this.bossFight;
    if (!fight) return;
    this.bossFight = null;
    this.npcManager.setFightHidden(false);
    this.updateCrowdSuppression();
    this.enemyManager.getEnemyById(fight.id)?.sorcery?.stop();
    this.enemyManager.removeEnemies([fight.id, ...fight.allies]);
    fight.barrier.dispose();
  }

  /** Everyone but the boss gone from round the ring. */
  private clearArena() {
    const fight = this.bossFight;
    if (!fight) return;
    const others = this.enemyManager
      .getAllEnemies()
      .filter((e) => e.id !== fight.id && !fight.allies.includes(e.id))
      .map((e) => e.id);
    if (others.length) this.enemyManager.removeEnemies(others);
  }

  /** Each frame of a boss fight: the player kept inside the ring, the others kept out, and the story told once the boss is worn down. */
  private updateBossFight() {
    const fight = this.bossFight;
    if (!fight) return;
    if (this.elapsed >= fight.clearAt) {
      fight.clearAt = this.elapsed + 1;
      this.clearArena();
    }
    const p = this.player.getPosition();
    const dx = p.x - fight.arena.x;
    const dz = p.z - fight.arena.z;
    const d = Math.hypot(dx, dz);
    const limit = fight.arena.radius - 0.8;
    if (d > limit && !this.player.isDead() && !this.cutscenes.isActive()) {
      p.x = fight.arena.x + (dx / d) * limit;
      p.z = fight.arena.z + (dz / d) * limit;
    }
    // Nor out over the top: under the dome's roof wherever he is in it (flying, floating, a leap) — he meets it and can go no higher.
    const roof = fight.barrier.roofAt(Math.min(d, limit)) - 1.9;
    if (p.y > roof && !this.cutscenes.isActive()) this.player.capHeight(roof);
    const boss = this.enemyManager.getEnemyById(fight.id);
    // (Worn down to `until` — and his friends beaten too, dead or gone.)
    const alliesDown = fight.allies.every((id) => {
      const ally = this.enemyManager.getEnemyById(id);
      return !ally || ally.isDead() || ally.fled || ally.getState() === "flee";
    });
    if (boss && !fight.broken && alliesDown && boss.getCurrentHealth() / boss.getMaxHealth() <= fight.until + 1e-3) {
      fight.broken = true;
      boss.sorcery?.stop();
      this.bridge.emit("bossBroken", fight.id);
    }
  }

  /** The conversation an NPC has right now in the story (null: their usual one, from their placement). */
  dialogueFor(npcId: string): string | null {
    return this.missions.dialogueFor(npcId);
  }

  /** A conversation just closed — talk objectives count it now. */
  endDialogue(npcId: string) {
    this.bridge.emit("dialogueEnded", npcId);
  }

  /** Where the named characters are now, for the minimap. */
  getNpcMarkers(): { id: string; x: number; z: number }[] {
    return this.npcManager.getVisiblePositions();
  }

  /** Holds the whole world still (nothing moves, nobody attacks) while a screen like the controls is up — it's still drawn. */
  setWorldPaused(paused: boolean) {
    this.worldPaused = paused;
    this.refreshInputEnabled();
  }

  /**
   * The pause menu: the one menu that pauses the game — the world held still till it's closed. (The bag, the map, the shops only
   * take his controls: the world goes on round him. Not in a match: the others' game doesn't stop for one.)
   */
  setMenuPaused(paused: boolean) {
    this.menuPaused = paused && !this.match;
    this.refreshInputEnabled();
  }
  private menuPaused = false;

  /** Records a story flag (saved with the game). */
  addStoryFlag(flag: string) {
    this.missions.addFlag(flag);
  }

  /** Whether the story has recorded `flag` (e.g. "chapter-1-complete"). */
  hasStoryFlag(flag: string): boolean {
    return this.missions.hasFlag(flag);
  }

  getMissionStatus(): MissionStatus | null {
    return this.missions.getStatus();
  }

  /** Where the current objective is (minimap marker), or null. */
  // ---------- The big map ----------

  /** The waypoint set on the big map (shown on the minimap), or null. */
  getWaypoint(): { x: number; z: number } | null {
    return this.waypoint;
  }

  setWaypoint(at: { x: number; z: number } | null) {
    this.waypoint = at ? { x: at.x, z: at.z } : null;
  }

  /** Clears a waypoint the player has reached. */
  private updateWaypoint(dt: number) {
    this.waypointTimer -= dt;
    if (this.waypointTimer > 0 || !this.waypoint) return;
    this.waypointTimer = 0.5;
    const p = this.player.getPosition();
    if (Math.hypot(this.waypoint.x - p.x, this.waypoint.z - p.z) < 18) this.waypoint = null;
  }

  getObjectiveMarker(): { x: number; z: number } | null {
    return this.missions.getObjectiveMarker();
  }

  /** The objective's beacon in the world: where it stands, or null — none, or a scene playing. */
  private objectiveBeacon!: ObjectiveBeacon;
  private waypointBeacon!: ObjectiveBeacon;
  private objectiveShown(): { x: number; z: number } | null {
    if (this.cutscenes.isActive() || this.sequenceRunning || this.player.isDead()) return null;
    return this.missions.getObjectiveMarker();
  }

  /**
   * For the HUD's pointer to the objective: where on the screen it is (0–1 across and down; clamped to the screen's edge when it's off
   * it or behind him, `edge` then true), how far off (m), and which way round to point (rad, 0 = up). Null with no objective.
   */
  getObjectiveIndicator(): { x: number; y: number; edge: boolean; angle: number; distance: number } | null {
    return this.indicatorFor(this.objectiveShown());
  }

  /** The waypoint he's set on the map, as the objective's marker is shown (see getObjectiveIndicator) — not in a scene. */
  getWaypointIndicator(): { x: number; y: number; edge: boolean; angle: number; distance: number } | null {
    return this.cutscenes.isActive() || this.sequenceRunning ? null : this.indicatorFor(this.waypoint);
  }

  private indicatorFor(at: { x: number; z: number } | null): { x: number; y: number; edge: boolean; angle: number; distance: number } | null {
    const camera = this.scene.activeCamera;
    if (!at || !camera) return null;
    const p = this.player.getPosition();
    const distance = Math.hypot(at.x - p.x, at.z - p.z);
    const target = new Vector3(at.x, sampleGroundHeight(at.x, at.z) + 2.2, at.z);
    const engine = this.scene.getEngine();
    const w = engine.getRenderWidth();
    const h = engine.getRenderHeight();
    const s = Vector3.Project(target, Matrix.IdentityReadOnly, this.scene.getTransformMatrix(), new Viewport(0, 0, w, h));
    let x = s.x / w - 0.5;
    let y = s.y / h - 0.5;
    const behind = Vector3.Dot(target.subtract(camera.position), camera.getForwardRay(1).direction) < 0;
    if (behind) {
      // (Behind him: along the bottom edge, on the side it lies.)
      x = -x;
      y = Math.max(Math.abs(y), 0.6);
    }
    // (Kept inside the HUD's frame — clear of the weapon slots at the side, the mission's title above and the bars below.)
    const mx = 0.38;
    const my = 0.3;
    const off = behind || Math.abs(x) > mx || Math.abs(y) > my;
    if (off) {
      // (Pushed out to that frame's edge the way it lies.)
      const k = Math.min(mx / Math.max(Math.abs(x), 1e-4), my / Math.max(Math.abs(y), 1e-4));
      x *= k;
      y *= k;
    }
    return { x: x + 0.5, y: y + 0.5, edge: off, angle: Math.atan2(x, -y), distance };
  }

  // ---------- Saving ----------

  /**
   * A checkpoint: where he'll come back after dying — the last place the game was saved (by hand or on its own), a cutscene ended,
   * or he rested. Only where he stands safely: alive, on dry ground, not in a Survival run, not up the closed mountain.
   */
  private markCheckpoint() {
    if (this.player.isDead() || this.survival.isActive()) return;
    const riding = this.budmobile.hasRider();
    const bud = this.budmobile.getPose();
    // (Riding: beside the Budmobile, on the ground under it.)
    const p = riding ? { x: bud.x - Math.sin(bud.yaw) * 2.8, z: bud.z - Math.cos(bud.yaw) * 2.8 } : this.player.getPosition();
    if (isDeepWater(p.x, p.z) || inBattleArea(p.x, p.z, 4)) return;
    if (inWyvernRest(p.x, p.z, 8) && !this.missions?.hasFlag(DRAGON_BEATEN)) return; // (he'd wake at its feet)
    if (giantShape(p.x, p.z) > 1 && sampleTerrainHeight(p.x, p.z) > HIGH_HAVEN.h + MOUNTAIN_CLOSED_ABOVE) return;
    this.respawnPoint = { x: p.x, z: p.z };
  }

  /** A screen's up that has to be closed first (the Survival summary): a cutscene due waits for it, and starts as it closes. */
  private uiHold = false;
  setUiHold(hold: boolean) {
    this.uiHold = hold;
  }

  /** The engine's part of a save — see EngineState. */
  exportState(): EngineState {
    this.markCheckpoint(); // (a save is a checkpoint)
    // Saved while dead: you'll be back at the respawn point. While riding: standing beside the Budmobile.
    let at = this.player.getPosition();
    const bud = this.budmobile.getPose();
    if (this.player.isDead()) at = new Vector3(this.respawnPoint.x, 0, this.respawnPoint.z);
    // In a Survival Challenge: a save puts him back outside the gate (the challenge isn't one to come back to).
    else if (this.survival.isActive()) at = new Vector3(this.survivalArena.gate.outside.x, 0, this.survivalArena.gate.outside.z);
    else if (this.budmobile.hasRider()) at = new Vector3(bud.x - Math.sin(bud.yaw) * 2.8, 0, bud.z - Math.cos(bud.yaw) * 2.8);
    return {
      player: {
        cityId: this.cityDef.id,
        x: at.x,
        z: at.z,
        facing: this.player.getFacingYaw(),
        health: this.player.isDead() || this.survival.isActive() ? this.player.getMaxHealth() : this.player.getCurrentHealth(),
        respawn: { ...this.respawnPoint },
        ammo: this.player.exportAmmo(),
      },
      progression: this.progression.exportState(),
      story: this.missions.exportState(),
      vehicles: { budmobile: bud, horse: this.horse.getPose() },
      world: { clock: this.elapsed, waypoint: this.waypoint },
      stats: this.stats.exportState(),
      loot: this.loot.exportState(),
      challenges: this.challenges.exportState(),
      garage: { ...this.garage },
      shield: this.shieldLevel,
      survival: this.survival.exportRecords(),
      // (During a Zombies run his own power's put aside — that's what's saved, never the run's.)
      // (Nor a flashback's: the King's fire and Cone's Kush are theirs, never Clipper's.)
      magic: {
        element: this.zombiesRun?.savedMagic ? this.zombiesRun.savedMagic.element : this.persona ? (this.personaOwnMagic?.element ?? null) : this.player.getMagic().element,
        awake: this.skullAwake,
        souls: this.magicSouls,
        energy: this.zombiesRun?.savedMagic ? this.zombiesRun.savedMagic.energy : this.persona ? (this.personaOwnMagic?.energy ?? 0) : this.player.getMagic().energy,
      },
    };
  }

  /** Puts the world back the way a save left it. Called once, before the opening shot. */
  private applySave(save: SaveGame) {
    this.progression.importState(save.progression);
    this.player.refreshMaxHealth();
    this.enemyManager.setPlayerLevel(this.progression.getLevel());
    this.respawnPoint = { ...save.player.respawn };
    this.player.restoreState(save.player.x, save.player.z, save.player.facing, save.player.health);
    this.player.importAmmo(save.player.ammo);
    const bud = save.vehicles.budmobile;
    if (bud) this.budmobile.setPose(bud);
    // (The horse where it was left — not back at the safe house.)
    const horse = save.vehicles.horse;
    if (horse) this.horse.setPose(horse);
    this.elapsed = save.world.clock ?? 0;
    this.waypoint = save.world.waypoint ?? null;
    this.stats.importState(save.stats);
    this.loot.importState(save.loot);
    this.challenges.importState(save.challenges);
    this.survival.importRecords(save.survival as Partial<SurvivalRecords> | undefined);
    this.challenges.resetTravel();
    for (const u of GARAGE_UPGRADES) this.garage[u.id] = Math.max(0, Math.min(u.prices.length, Math.round(save.garage?.[u.id] ?? 0)));
    this.shieldLevel = Math.max(0, Math.min(SHIELD_MAX_LEVEL, Math.round(save.shield ?? 0)));
    this.player.setShieldLevel(this.shieldLevel);
    this.applyGarage();
    this.magicSouls = Math.max(0, Math.min(SOULS_TO_UNLOCK, Math.floor(save.magic?.souls ?? 0)));
    this.skullAwake = !!save.magic?.awake || this.magicSouls > 0;
    const element = save.magic?.element;
    this.player.setMagic(isMagicElement(element) ? element : null, save.magic?.energy ?? 0);
    this.refreshSkull();
    // A save from an older version of the story: the story starts over, and so does the player — at home in Splifford.
    if (this.missions.importState(save.story).restarted) {
      const spawn = this.cityDef.spawnPoint;
      this.respawnPoint = { ...spawn };
      this.player.restoreState(spawn.x, spawn.z, Math.PI, save.player.health);
      const parking = this.cityDef.safeHouses[0]?.parking;
      if (parking) this.budmobile.setPose({ x: parking.x, z: parking.z, yaw: parking.yaw });
      this.horse.returnHome();
    }
    // (A save made during a flashback once kept that flashback's power as his own: he had Kush from the start. It's his only once he's earned it.)
    if (!this.missions.hasFlag(GHOST_TAUGHT) && this.magicSouls < SOULS_TO_UNLOCK) this.player.setMagic(null, 0);
  }

  /** Player settings (services/settings): look speed, inverted look, volume. */
  applySettings(settings: { lookSensitivity: number; invertLookY: boolean; firstPerson?: boolean; cameraDistance?: number; autoAim?: boolean; masterVolume: number; graphics?: GraphicsSettings }) {
    this.player.setLookSettings(settings.lookSensitivity, settings.invertLookY);
    if (settings.cameraDistance) this.player.setCameraDistance(settings.cameraDistance);
    this.player.autoAim = settings.autoAim !== false;
    this.player.setFirstPerson(!!settings.firstPerson);
    this.sounds.setMasterVolume(settings.masterVolume);
    if (settings.graphics) this.applyGraphics(settings.graphics);
  }

  isCutscenePlaying(): boolean {
    return this.cutscenes.isActive();
  }

  /** Skips the cutscene that's playing, if it allows it (the touch "Skip" button). */
  /** On to the next line of a cutscene's dialogue (a click or tap while someone's speaking). */
  advanceCutsceneLine() {
    this.cutscenes.advanceLine();
  }

  skipCutscene() {
    this.cutscenes.skip();
  }

  /**
   * Pokémon-style rest: the screen goes dark for a moment, the player
   * wakes up at full health (and stamina), and a notification says so.
   */
  private async restAtSafeHouse(id: string) {
    if (this.sequenceRunning || this.player.isDead()) return;
    const house = this.cityDef.safeHouses.find((h) => h.id === id);
    if (!house) return;
    this.setSequenceRunning(true);
    this.bridge.emit("screenFade", { opacity: 1, durationMs: FADE_OUT_MS });
    await this.wait(FADE_OUT_MS + 50);
    if (this.disposed) return;
    this.player.restoreFully();
    await this.wait(REST_DARK_MS);
    if (this.disposed) return;
    this.bridge.emit("screenFade", { opacity: 0, durationMs: FADE_IN_MS });
    // Resting is saving: you'll come back here if you die.
    this.respawnPoint = { ...house.door };
    this.bridge.emit("safeHouseRested", { name: house.name });
    this.bridge.emit("requestSave", { reason: "rest" });
    await this.wait(FADE_IN_MS * 0.5);
    if (this.disposed) return;
    this.setSequenceRunning(false);
  }

  /**
   * Death: the fall plays and "YOU DIED" stays up while the player lies
   * there (no moving, no attacking). Then the screen fades to black, the
   * player is put back on their feet at the last checkpoint (the last save,
   * cutscene's end or rest), and the load-in shot plays again.
   */
  private async runDeathSequence() {
    this.setSequenceRunning(true);
    await this.wait(DEATH_SCREEN_MS);
    if (this.disposed) return;
    this.bridge.emit("screenFade", { opacity: 1, durationMs: FADE_OUT_MS });
    await this.wait(FADE_OUT_MS + 100);
    if (this.disposed) return;
    // Back at the last checkpoint (see markCheckpoint); the Budmobile stays where it was left. A mission that has him start over if he
    // falls (the King's) puts him back at its start instead, and begins again.
    const restart = this.missions?.restartPoint() ?? null;
    const p = restart ?? this.respawnPoint;
    this.player.respawn(new Vector3(p.x, sampleTerrainHeight(p.x, p.z) + GROUND_OFFSET, p.z));
    if (restart) {
      this.player.restoreState(restart.x, restart.z, restart.yaw, this.player.getMaxHealth());
      this.missions.restartMission();
    }
    this.bridge.emit("playerRespawned", undefined);
    this.playLoadIn(false); // ends the sequence (input back) once the camera is in place
  }

  /** Plays a sound from content/audio/sounds.ts. */
  playSound(id: string) {
    this.sounds.play(id);
  }

  /** Where the player respawns after dying — for when saving at a safe house is added. */
  setRespawnPoint(point: WorldPosition) {
    this.respawnPoint = point;
  }

  /** Equips (or, with null, holsters) the player's weapon — called from React once the weapon wheel selection is made. */
  setEquippedWeapon(kind: WeaponKind | null) {
    this.player.equipWeapon(kind);
  }

  /** Leaves something on the ground in front of him (out of his bag, or what wouldn't fit in it). */
  dropGroundItem(item: GroundItem) {
    if (item.type === "weapon") this.ownedWeapons.delete(item.kind);
    this.groundItems.drop(item, this.player.getPosition(), this.player.getFacingYaw());
  }

  /** It's back in his bag. */
  takeGroundItem(id: string) {
    this.groundItems.take(id);
  }

  /** A weapon he's sold: it starts over from level 1, should he ever get another. */
  forgetWeapon(kind: WeaponKind) {
    this.progression.resetWeapon(kind);
  }

  /** The staff's energy (for its bar): 0–1, whether it's drained, and the share it must be back to before it fires again. */
  /** The mutant whose big bar the HUD shows (see updateCombat's health bars), or null. */
  private mutantBarOf: Enemy | null = null;
  /** For the HUD's big bar: the nearest mutant after him (its name, level, health and the strip just lost, where it roars), or null. */
  getMutantBar(): Enemy["bigBar"] | null {
    const e = this.mutantBarOf ?? this.mutantBarFell?.e;
    // (Gone from the world, or a Survival round over: nothing's left for it to show.)
    if (!e || this.cutscenes.isActive() || this.survival.betweenRounds() || !this.enemyManager.getEnemyById(e.id)) return null;
    // (Just fallen: its bar stays a moment, run down to nothing — it used to vanish with health still showing on it.)
    if (e.isDead()) return this.mutantBarFell && this.elapsed - this.mutantBarFell.at < 1.2 ? e.bigBar : null;
    return e.bigBar;
  }
  /** The big bar's foe just fallen, and when. */
  private mutantBarFell: { e: Enemy; at: number } | null = null;

  // ---------- Magic (the Haze Cave's skull, and the power it gives) ----------

  /** Whether the skull's been touched (woken) — souls only go to it after — and the souls brought it so far (see SOULS_TO_UNLOCK). */
  private skullAwake = false;
  private magicSouls = 0;

  /**
   * Whether the skull will wake to his touch: once the ghost has told him how (Chapter Five) — or it's woken, filled or given its gift
   * already (a game from before the ghost).
   */
  private skullCanWake(): boolean {
    return !!this.missions?.hasFlag(GHOST_TAUGHT) || this.skullAwake || this.magicSouls > 0 || !!this.player.getMagic().element;
  }

  // ---------- The Haze Cave's ghost (Chapter Five) ----------

  /** The ghost standing in the cave while it waits for him (see updateRuinsGhost) — the scenes play their own. */
  private ruinsGhost: GhostFigure | null = null;
  private ruinsGhostLoading = false;
  /** Whether the skull would wake (see skullCanWake) when last looked — it's offered again once that changes. */
  private skullTaught = false;

  /**
   * The ghost in the cave, facing the skull, while it waits for Clipper (the mission k5-ghost, till they've met): made when he's near the
   * ruins, faded out for the scenes (they play their own) and gone once it's done. And the skull offered as soon as it'll wake.
   */
  private updateRuinsGhost(dt: number, playerPos: Vector3) {
    if (!this.missions) return;
    const taught = this.skullCanWake();
    if (taught !== this.skullTaught) {
      this.skullTaught = taught;
      this.refreshSkull();
    }
    const waiting = this.missions.activeMissionId === GHOST_MISSION && !this.missions.hasFlag(GHOST_MET);
    const want = waiting && inLostRuins(playerPos.x, playerPos.z, 260) && !this.cutscenes.isActive();
    if (want && !this.ruinsGhost && !this.ruinsGhostLoading) {
      this.ruinsGhostLoading = true;
      GhostFigure.create(this.scene)
        .then((ghost) => {
          this.ruinsGhostLoading = false;
          if (this.disposed) return ghost.dispose();
          const at = HAZE_CAVE.ghost;
          ghost.place(at.x, at.z, Math.atan2(HAZE_CAVE.skull.x - at.x, HAZE_CAVE.skull.z - at.z));
          this.ruinsGhost = ghost;
        })
        .catch((err) => {
          this.ruinsGhostLoading = false;
          console.warn("The ghost failed to load:", err);
        });
    }
    const ghost = this.ruinsGhost;
    if (!ghost) return;
    ghost.show(want, this.cutscenes.isActive());
    ghost.update(dt);
    if (!waiting && !ghost.visible) {
      ghost.dispose();
      this.ruinsGhost = null;
    }
  }

  /** One more soul at the skull: its bar and glow up — full, it may be touched. */
  private addSoul() {
    const was = this.magicSouls;
    this.magicSouls = Math.min(SOULS_TO_UNLOCK, this.magicSouls + 1);
    if (was < SOULS_TO_UNLOCK && this.magicSouls >= SOULS_TO_UNLOCK) this.lostRuins.skullFilled(); // (its souls up and away, its stars)
    this.refreshSkull();
  }

  /** The skull's count for the HUD: shown in the ruins once it's woken, till it's full (and never once its gift's taken). */
  getSkullSouls(): { souls: number; need: number; show: boolean } {
    const p = this.player.getPosition();
    const show = this.skullAwake && !this.player.getMagic().element && this.magicSouls < SOULS_TO_UNLOCK && inLostRuins(p.x, p.z, 10);
    return { souls: this.magicSouls, need: SOULS_TO_UNLOCK, show };
  }

  /** The skull as things stand: how full, whether it's been claimed, and whether it can be touched now. */
  private refreshSkull() {
    const claimed = !!this.player.getMagic().element;
    this.lostRuins.setSkullPower(claimed ? 1 : this.magicSouls / SOULS_TO_UNLOCK, claimed, this.skullAwake);
    // (Touched while it sleeps — once the ghost's told him to (see skullCanWake) — and once more, full. After, whenever he likes: to
    // change his power.)
    const offer = claimed || (this.skullAwake ? this.magicSouls >= SOULS_TO_UNLOCK : this.skullCanWake());
    this.interactables.remove("haze-skull");
    if (offer)
      this.interactables.add(this.scene, { id: "haze-skull", kind: "skull", label: "the crystal skull", action: claimed ? "change your power at" : "touch", position: RUINS_SKULL, radius: 6.5 }); // (from any side of its steps)
  }

  /**
   * His power, chosen at the skull (the React panel's answer to "magicChoice"): the first time, its bar full to start and the scene of
   * it coming into him; after, changed for another — the bar left as it was.
   */
  chooseMagic(element: MagicElement) {
    if (!isMagicElement(element)) return; // (nor one not to be had yet — see MAGIC_ELEMENTS' locked)
    const current = this.player.getMagic().element;
    if (current) {
      // Changed, at the skull: the new power in his hands — its bar as it was (changing never fills it) — and the skull's stars.
      if (element === current) return;
      this.player.setMagic(element);
      this.lostRuins.skullFilled();
      this.bridge.emit("requestSave", { reason: "magic" });
      return;
    }
    if (this.magicSouls < SOULS_TO_UNLOCK) return;
    this.player.setMagic(element, 1);
    this.refreshSkull();
    this.playCutscene("magicUnlocked", () => {
      this.bridge.emit("magicUnlocked", undefined);
      this.bridge.emit("requestSave", { reason: "magic" });
    });
  }

  /** The magic bar for the HUD: his element (null: none), how full, and whether it's up. */
  getMagic(): { element: MagicElement | null; energy: number; active: boolean } {
    return this.player.getMagic();
  }

  /** The ability bar (a computer's): this magic's abilities and their waits (see PlayerController.getAbilityBar). */
  getAbilityBar() {
    return this.player.getAbilityBar();
  }

  /** One of the bar's abilities clicked. */
  triggerAbility(id: AbilitySlot) {
    this.player.triggerAbility(id);
  }

  /** A bud's worth (Granddaddy Purple): his magic bar full at once. */
  refillMagic() {
    const element = this.player.getMagic().element;
    if (element) this.player.setMagic(element, 1);
  }

  /** The magic key's button (touch). */
  toggleMagic(): boolean {
    return this.player.toggleMagic();
  }

  getStaffEnergy(): { fraction: number; drained: boolean; unlockAt: number } {
    return this.player.getStaffEnergy();
  }

  getEquippedWeaponKind(): WeaponKind | null {
    return this.player.getEquippedWeaponKind();
  }

  /** Q opens the weapon wheel; 1 to 7 use what's in those slots of the bag (the bar at the bottom of the screen) — only while input is enabled, so neither fires while a dialogue/combat overlay is up. */
  private setupWeaponWheelToggle() {
    this.scene.onKeyboardObservable.add((kbInfo) => {
      if (!this.inputEnabled) return;
      if (kbInfo.type !== KeyboardEventTypes.KEYDOWN) return;
      const key = kbInfo.event.key.toLowerCase();
      if (key === "q") {
        // (With magic up, Q is its second ability — the wheel waits till it's put away.)
        if (!this.player.getMagic().active) this.bridge.emit("weaponWheelToggled", undefined);
      } else {
        // (By the key itself: with Shift held — sprinting — a number key types a symbol.)
        const digit = kbInfo.event.code.replace(/^(Digit|Numpad)/, "");
        const slot = /^[1-7]$/.test(digit) ? Number(digit) - 1 : -1;
        if (slot >= 0) this.bridge.emit("weaponHotkey", slot);
      }
    });
  }

  /** V toggles melee lock-on — spec section 7: "the player must press a dedicated lock-on button." Was Tab; switched away from it since Tab is commonly intercepted for browser/OS focus-navigation before a page's own keydown handler ever sees it, which — unlike an ordinary bound key — doesn't reliably depend on this app's own code at all. Same input-enabled guard as the weapon wheel toggle, for the same reason. */
  private setupLockOnToggle() {
    this.scene.onKeyboardObservable.add((kbInfo) => {
      if (!this.inputEnabled) return;
      if (kbInfo.type === KeyboardEventTypes.KEYDOWN && kbInfo.event.key.toLowerCase() === "v") {
        this.player.toggleLockOn();
      }
    });
  }

  // ---------- Touch controls (mobile has no keyboard, so every keyboard
  // action needs an equivalent a touch UI can call directly) ----------

  /** The on-screen joystick — x/z each in [-1, 1], analog. Pass (0, 0) on release. */
  setVirtualMove(x: number, z: number) {
    this.player.setVirtualMove(x, z);
  }

  setVirtualSprint(active: boolean) {
    this.player.setVirtualSprint(active);
  }

  /** Same effect as holding/releasing Space. */
  setJumpHeld(pressed: boolean) {
    this.player.setVirtualKey(" ", pressed);
  }

  /** Applies a real-time heal from a UI-triggered item use (e.g. a healing leaf) — delegates straight to the player's own heal(). */
  healPlayer(amount: number): boolean {
    return this.player.heal(amount);
  }

  /** Heals this share of the player's full health at once (a strain). */
  healPlayerShare(share: number): boolean {
    return this.player.heal(Math.max(1, Math.round(this.player.getMaxHealth() * share)));
  }

  /** Heals this share of the player's full health over `seconds` (a strain). */
  startPlayerRegen(share: number, seconds: number) {
    this.player.startRegen(this.player.getMaxHealth() * share, seconds);
  }

  /** Raises a stat by this share of its base value for `seconds` (a strain): the same boost, felt the same, at any level. */
  applyStatBuffShare(stat: StatName, share: number, seconds: number, source: string) {
    const base = this.progression.getBaseStats()[stat];
    this.progression.addBuff(stat, Math.max(1, Math.round(base * share)), seconds, source);
  }

  /**
   * A rest at a Coffeeshop — like a safe house's, Pokémon-style: the screen goes dark for a moment and comes back with the player at full
   * health and stamina. Resolves true once they're rested (false if they couldn't: dead, or something else already playing).
   */
  async restAtCoffeeshop(): Promise<boolean> {
    if (this.sequenceRunning || this.player.isDead()) return false;
    this.setSequenceRunning(true);
    this.bridge.emit("screenFade", { opacity: 1, durationMs: FADE_OUT_MS });
    await this.wait(FADE_OUT_MS + 50);
    if (this.disposed) return false;
    this.player.restoreFully();
    await this.wait(REST_DARK_MS);
    if (this.disposed) return false;
    this.bridge.emit("screenFade", { opacity: 0, durationMs: FADE_IN_MS });
    await this.wait(FADE_IN_MS * 0.5);
    if (this.disposed) return false;
    this.setSequenceRunning(false);
    return true;
  }

  /** Turns the view by a thumb's slide (px) — the attack button's drag on a touch screen. */
  lookBy(dx: number, dy: number) {
    this.player.lookBy(dx, dy);
  }

  /** Same effect as pressing/releasing the left mouse button (attack is edge-triggered on the press). */
  setAttackHeld(pressed: boolean) {
    this.player.setAttackHeld(pressed);
  }

  /** The touch aim button — toggles aim, since touch has no right button to hold. */
  triggerAimToggle() {
    this.player.toggleAim();
  }

  /** Same effect as pressing E — talks to the NPC in range, or uses the thing in range (safe house door). */
  /** The touch prompt's second button (G on a keyboard). */
  triggerInteractAlt() {
    this.interactables.triggerAlt();
  }

  triggerInteract() {
    if (this.budmobile.hasRider()) this.budmobile.tryDismount();
    else if (this.horse.hasRider()) this.horse.requestDismount();
    else if (this.npcManager.getNearbyId()) this.npcManager.triggerInteract();
    else this.interactables.triggerInteract();
  }

  /** Switches whichever NPC is speaking to its talking animation — called from React whenever the active dialogue's NPC changes. */
  // ---------- Passers-by (content/dialogue/crowdChatter) ----------

  /** How near (m) a passer-by must be to be talked to. */
  private static readonly PASSER_BY_REACH = 2.3;

  /** The nearest passer-by to talk to near `pos`, as an id ("crowd:<crowd>:<person>") — or null. */
  private passerByNear(pos: Vector3): string | null {
    let best: { id: string; d: number } | null = null;
    this.crowdManagers.forEach((crowd, ci) => {
      const home = crowd.homeSpot;
      if (Math.abs(home.x - pos.x) > 400 || Math.abs(home.z - pos.z) > 400) return;
      const near = crowd.nearestTalkable(pos.x, pos.z, GameEngine.PASSER_BY_REACH);
      if (near && (!best || near.distance < best.d)) best = { id: `crowd:${ci}:${near.index}`, d: near.distance };
    });
    // (And the people standing at their doors — "crowd:g:<n>": talked to just as a passer-by is.)
    const greeter = this.doorstepGreeters?.nearestTalkable(pos.x, pos.z, GameEngine.PASSER_BY_REACH);
    if (greeter && (!best || greeter.distance < (best as { d: number }).d)) best = { id: `crowd:g:${greeter.index}`, d: greeter.distance };
    return (best as { id: string } | null)?.id ?? null;
  }

  /** A doorstep greeter's place among them, from their id ("crowd:g:<n>") — or null: it's not one. */
  private greeterOf(id: string): number | null {
    const [, g, index] = id.split(":");
    return g === "g" ? Number(index) : null;
  }

  /** A passer-by's crowd and place in it, from their id. */
  private passerBy(id: string): { crowd: CrowdManager; index: number } | null {
    const [, ci, index] = id.split(":");
    const crowd = this.crowdManagers[Number(ci)];
    return crowd ? { crowd, index: Number(index) } : null;
  }

  /** What a passer-by is called over their head (their look), for the "talk to" prompt. */
  passerByName(id: string): string | null {
    const g = this.greeterOf(id);
    if (g !== null) {
      const skin = this.doorstepGreeters.skinOf(g);
      return skin ? crowdTitle(skin) : null;
    }
    const p = this.passerBy(id);
    if (!p) return null;
    const pos = p.crowd.positionOf(p.index);
    const who = pos ? p.crowd.nearestTalkable(pos.x, pos.z, 0.01) : null;
    return who ? crowdTitle(who.skin) : null;
  }

  /** A fresh conversation with a passer-by — by who they are, where, and what they were doing (null: they've gone). */
  passerByChat(id: string): DialogueTree | null {
    const g = this.greeterOf(id);
    if (g !== null) {
      const skin = this.doorstepGreeters.skinOf(g);
      const at = this.doorstepGreeters.positionOf(g);
      return skin && at ? buildCrowdChat(id, skin, this.placeFor(at.x, at.z), "standing") : null;
    }
    const p = this.passerBy(id);
    const pos = p?.crowd.positionOf(p.index);
    if (!p || !pos) return null;
    const who = p.crowd.nearestTalkable(pos.x, pos.z, 0.01);
    if (!who) return null;
    const home = p.crowd.homeSpot;
    return buildCrowdChat(id, who.skin, this.placeFor(home.x, home.z), p.crowd.activityOf(p.index));
  }

  /** What kind of place (x, z) is in, and its name — for what people there talk about. */
  private placeFor(x: number, z: number): CrowdPlace {
    if (Math.hypot(x, z) < CITY_RADIUS + 10) return { kind: "capital", name: "Kushtar" };
    if (Math.hypot(x - SPLIFFORD_CENTER.x, z - SPLIFFORD_CENTER.z) < 140) return { kind: "splifford", name: "Splifford" };
    if (inHashenza(x, z) || Math.hypot(x - MAINLAND_PLAZA.x, z - MAINLAND_PLAZA.z) < 60) return { kind: "hashenza", name: "Hashenza" };
    const town = townAt(x, z, 40);
    if (town) return { kind: "town", name: town.id.charAt(0).toUpperCase() + town.id.slice(1), townId: town.id };
    const hamlet = hamletAt(x, z, 30);
    if (hamlet) return { kind: "village", name: hamlet.name };
    return { kind: "road", name: "the road" };
  }

  setTalkingNpc(npcId: string | null) {
    // A passer-by: they stop and turn to him (and the camera comes in on them); otherwise whoever was stopped goes on.
    const greeter = npcId ? this.greeterOf(npcId) : null;
    if (greeter !== null) {
      const at = this.doorstepGreeters.positionOf(greeter);
      this.doorstepGreeters.beginChat(greeter, this.player.getPosition());
      if (at) this.player.setConversationPartner(new Vector3(at.x, sampleGroundHeight(at.x, at.z), at.z));
      return;
    }
    if (npcId?.startsWith("crowd:")) {
      const p = this.passerBy(npcId);
      const pos = p?.crowd.positionOf(p.index);
      if (p && pos) {
        p.crowd.beginChat(p.index, this.player.getPosition());
        this.player.setConversationPartner(new Vector3(pos.x, sampleGroundHeight(pos.x, pos.z), pos.z));
      }
      return;
    }
    for (const crowd of this.crowdManagers) crowd.endChat();
    this.doorstepGreeters?.endChat();
    this.npcManager.setTalkingNpc(npcId);
    // The camera comes in on whoever Clipper's talking to (see PlayerController.setConversationPartner).
    const at = npcId ? this.npcManager.getPosition(npcId) : null;
    this.player.setConversationPartner(at ? new Vector3(at.x, sampleGroundHeight(at.x, at.z), at.z) : null);
  }

  getPlayerPosition(): Vector3 {
    return this.player.getPosition();
  }

  /** Current body facing, in radians — for the minimap's direction arrow. */
  getPlayerFacing(): number {
    return this.player.getFacingYaw();
  }

  /** The camera's own look direction, in the same yaw convention as getPlayerFacing() — for the minimap's rotation, which should track where the player is actually looking, not which way the character body happens to be walking. */
  getCameraForwardYaw(): number {
    return this.player.getCameraForwardYaw();
  }

  /** 0-1, the melee combo follow-up window's remaining fraction — for a UI countdown indicator. See PlayerController.getMeleeComboWindowFraction(). */
  getMeleeComboWindowFraction(): number {
    return this.player.getMeleeComboWindowFraction();
  }

  /** 0-1, how much of the current gun reload is left — for the reload ring. 0 when not reloading. */
  // ---------- Leveling (used by the React UI) ----------

  getProgression(): ProgressionSnapshot {
    return this.progression.getSnapshot();
  }

  /** For the performance overlay (?perf): frame rate, frame time, what's drawn and where the governor has the graphics. */
  getPerfStats(): { fps: number; frameMs: number; activeMeshes: number; scale: number; detail: number; enemies: number; enemiesLoaded: number; enemiesShown: number; enemiesInView: number } {
    const alive = this.enemyManager.getAllEnemies().filter((e) => !e.isDead());
    const shown = alive.filter((e) => e.modelShown);
    const planes = this.scene.frustumPlanes;
    const step = this.governor?.step;
    return {
      fps: this.engine.getFps(),
      frameMs: this.engine.getDeltaTime(),
      activeMeshes: this.scene.getActiveMeshes().length,
      scale: step?.scale ?? this.currentScale,
      detail: step?.detail ?? 0,
      enemies: alive.length,
      enemiesLoaded: alive.filter((e) => e.modelLoaded).length,
      enemiesShown: shown.length,
      enemiesInView: planes ? shown.filter((e) => Frustum.IsPointInFrustum(e.getPosition(), planes)).length : shown.length,
    };
  }

  /** The player's health now (for the UI, which starts listening only after the save has set it). */
  getPlayerHealth(): { current: number; max: number } {
    return { current: this.player.getCurrentHealth(), max: this.player.getMaxHealth() };
  }

  /** Something was bought in a shop (the story's buy objectives listen for it). */
  reportPurchase(what: "weapon" | "herb") {
    this.bridge.emit("itemBought", what);
  }

  /** A town's place was used (the story's visit objectives listen for it). */
  reportVisit(place: "coffee" | "feats") {
    this.bridge.emit("placeVisited", place);
  }

  /** XP for buying something in the shop (half the price). */
  grantPurchaseXp(price: number) {
    this.progression.grantXp(purchaseXp(price));
    this.challenges.count("purchases");
  }

  // ---------- Loot & challenges ----------

  /** The weapons the player has (React's list) — a chest's weapon they already have is an upgrade or gold. */
  // ---------- Multiplayer ----------

  /** The match on (null: the story, or a solo run). */
  private match: MatchSession | null = null;
  /** The mode of the match being played (see startMatch) — the legends' gauntlet online gives magic for free. */
  private matchMode: string | null = null;
  /** Last frame was Survival's sunny hold (see the clock in the loop). */
  private wasSunny = false;

  get inMatch(): boolean {
    return !!this.match;
  }

  /** His id in the match ("local" with none). */
  matchLocalId(): string {
    return this.match?.me ?? "local";
  }

  /**
   * A Multiplayer match begins: him inside the arena (each player at his own spot by the gate), the others shown, the Zombies run's
   * economy the server's — and, on the host's game, the rounds and the foes, as a solo run would have them.
   */
  private startMatch(link: NetLink, start: MatchStart) {
    this.matchMode = start.mode;
    this.enemyManager.wildSpawns = false;
    this.enemyManager.clearSurvivors();
    for (const e of this.enemyManager.getAllEnemies()) if (!e.isDead()) e.despawnReady = true;
    const session = new MatchSession(this.scene, link, start, this.player, this.enemyManager, this.bridge, this.player.camera, {
      onRound: (m) =>
        this.bridge.emit("survivalState", {
          round: m.round,
          phase: m.phase,
          countdown: m.countdown,
          enemiesLeft: m.left,
          option: survivalOption(start.mode as SurvivalOptionId).name,
          finalRound: survivalOption(start.mode as SurvivalOptionId).finalRound,
          boss: m.boss ? { name: m.boss.name, health: m.boss.hp, maxHealth: m.boss.maxHp } : null,
        }),
      addDrop: (id, strain, x, z) => this.survival.placeDrop(id, strain, x, z),
      removeDrop: (id, mine, strain) => {
        this.survival.removeDrop(id);
        if (mine && strain) this.bridge.emit("itemFound", { strainId: strain });
      },
      soulFrom: (at) => this.zombiesRun.soulFrom(at),
      onDown: () => this.bridge.emit("matchDown", undefined),
      onRevived: () => {
        const inside = BATTLE_GATE.inside;
        this.player.respawn(new Vector3(inside.x, sampleTerrainHeight(inside.x, inside.z) + GROUND_OFFSET, inside.z));
        this.bridge.emit("playerRespawned", undefined);
        this.bridge.emit("matchRevived", undefined);
      },
      onOver: (result) => {
        this.survival.end("abandoned");
        this.zombiesRun.end();
        this.bridge.emit("matchOver", result);
      },
      note: (text) => this.bridge.emit("zombiesNote", { text }),
      onAllLoaded: () => {
        if (session.isHost) this.survival.start(start.mode as SurvivalOptionId, this.progression.getLevel(), true);
      },
    });
    this.match = session;
    // Where he starts: by the gate, side by side with the others (by his place among them).
    const index = Math.max(
      0,
      start.players.findIndex((p) => p.id === start.you),
    );
    const inside = BATTLE_GATE.inside;
    const side = (index - (start.players.length - 1) / 2) * 3;
    this.player.restoreState(inside.x + Math.cos(BATTLE_GATE.bearing) * side, inside.z - Math.sin(BATTLE_GATE.bearing) * side, BATTLE_GATE.bearing + Math.PI, this.player.getMaxHealth());
    this.player.snapCameraBehind();
    // The survival side: drops through the server; the host's rounds told to everyone.
    this.survival.netPickup = (id) => session.requestPickup(id);
    this.survival.carrying = (strain) => session.carrying(strain);
    if (session.isHost) {
      this.survival.onDropMade = (id, strain, x, z) => session.dropMade(id, strain, x, z);
      let lastSent = "";
      this.survival.onStatus = (status) => {
        const key = `${status.round}:${status.phase}:${status.countdown}:${status.enemiesLeft}:${status.boss ? Math.round(status.boss.health) : ""}`;
        if (key === lastSent) return;
        lastSent = key;
        session.sendRound(status);
      };
    }
    this.zombiesRun.start(session.authority);
    this.bridge.emit("matchStarted", { host: session.isHost });
    // In once his world has loaded — and the rounds begin once everyone's has (the host starts them: onAllLoaded).
    this.fadeInWhenReady(() => {
      session.loaded();
      this.zombiesRun.announceArsenal();
      this.bridge.emit("arsenalEquip", START_WEAPON); // (the run's first weapon in hand, now he can hold it)
      if (start.players.length > 1) this.bridge.emit("zombiesNote", { text: "Waiting for the others to load…" });
    });
  }

  /** A healing strain used in a match: the server heals him (it counts what he carries) — true if it's taken care of. */
  netUseStrain(strainId: string): boolean {
    if (!this.match) return false;
    this.match.useStrain(strainId);
    return true;
  }

  /** Leaving a match (the pause menu). */
  leaveMatch() {
    this.match?.leave();
  }

  // ---------- Zombies runs ----------

  /** Multiplayer's run authority (the server's word), set before a run starts there — null: alone, the economy's local. */
  runAuthority: RunAuthority | null = null;
  /** The name a run shows for him. */
  playerName = "Clipper";

  getZombiesView(): ZombiesView | null {
    return this.zombiesRun.view();
  }

  getWorkbench(): WorkbenchRow[] {
    return this.zombiesRun.workbench();
  }

  /** The Zombies runs' leaf stall: the leaves and what they cost. */
  buyRunLeaf(strainId: string) {
    this.zombiesRun.buyLeaf(strainId);
  }

  /** A leaf taking effect: its light swirling round him, in its colour. */
  playLeafEffect(colour: string) {
    this.player.playHealFx(colour);
  }

  upgradeRunWeapon(kind: WeaponKind) {
    this.zombiesRun.upgrade(kind);
  }

  chooseRunMagic(element: MagicElement) {
    this.zombiesRun.chooseMagic(element);
  }

  upgradeRunMagic() {
    this.zombiesRun.upgradeMagic();
  }

  /** The bag's strains, as GameScreen has them (see inventoryCounts). */
  setInventoryCounts(counts: Record<string, number>) {
    this.inventoryCounts = new Map(Object.entries(counts));
  }

  setOwnedWeapons(weapons: WeaponKind[]) {
    this.ownedWeapons = new Set(weapons);
  }

  getChallenges(): ChallengesSnapshot {
    return this.challenges.getSnapshot();
  }

  /** Claims a finished challenge at a Stoners Hall: its chest appears in front of the player and opens. False if it can't be claimed. */
  claimChallenge(id: string): ChestRarity | null {
    const rarity = this.challenges.claim(id);
    if (!rarity) return null;
    const p = this.player.getPosition();
    this.loot.openReward(rarity, p.x, p.z, this.player.getFacingYaw());
    return rarity;
  }

  /** XP for finishing a conversation with an NPC (small, with a per-NPC cooldown). */
  grantInteractionXp(npcId: string) {
    this.progression.grantInteractionXp(npcId);
  }

  /** A temporary stat boost from an item. */
  applyStatBuff(stat: StatName, amount: number, seconds: number, source: string) {
    this.progression.addBuff(stat, amount, seconds, source);
  }

  /** Remaining seconds on each active buff — the HUD polls this for its countdowns. */
  getBuffTimers(): { source: string; stat: StatName; amount: number; remaining: number }[] {
    return this.progression.getBuffs().map((b) => ({ ...b }));
  }

  /** 0-1 sprint stamina, and whether the player is out of breath. */
  /** A combo's shield (see PlayerController.grantComboShield) — GameScreen grants it at the combo's milestones; the health bar shows it. */
  grantComboShield(share: number) {
    if (!this.match) this.player.grantComboShield(share); // (not online: there his health is the server's)
  }
  getComboShield(): { hp: number; max: number; left: number } {
    return this.player.getComboShield();
  }

  getRegen(): { left: number; seconds: number } {
    return this.player.getRegen();
  }

  /** Sour Diesel: his stamina full at once. */
  refillStamina() {
    this.player.refillStamina();
  }

  getStamina(): { fraction: number; exhausted: boolean } {
    return this.player.getStamina();
  }

  /** The sprint attack's charge — its bar under the stamina. */
  getLeapCharge(): { fraction: number; ready: boolean; show: boolean } {
    return this.player.getLeapCharge();
  }

  /** The armour (shield) bar under the health bar. */
  getArmour(): { fraction: number; current: number; max: number; broken: boolean; blocking: boolean } {
    return this.player.getArmour();
  }

  /** Iron Haze: the shield bar refilled, and its most raised by `boost` for `seconds`. */
  boostArmour(boost: number, seconds: number) {
    this.player.boostArmour(boost, seconds);
  }

  /** A line said by an NPC where they stand (a speech bubble over them) — a dealer's greeting, say. */
  npcSay(npcId: string, text: string, seconds = 2.2) {
    const pos = this.npcManager.getPosition(npcId);
    if (!pos) return;
    const at = new Vector3(pos.x, sampleGroundHeight(pos.x, pos.z), pos.z);
    this.speech.say(`npc-${npcId}`, () => at, text, { seconds, heightAbove: 2.6 });
  }

  /** A White Widow: frees him of anything holding him, and keeps it off him for `seconds`. */
  cleansePlayer(seconds: number) {
    this.player.cleanse(seconds);
  }

  /** The Haze beam's button on a touch screen (held). */
  setHazeBeamHeld(held: boolean) {
    this.player.setVirtualBeam(held);
  }

  /** The touch screen's third-ability button (thunder's storm, ice's ball, wind's sphere, grass's tornado; fire's meteor). */
  setAbility3Held(held: boolean) {
    this.player.setVirtualAbility3(held);
  }


  /** The shield button on a touch screen: held, the guard's up (with a blade, axe or hammer in hand). */
  setBlockHeld(held: boolean) {
    this.player.setVirtualBlock(held);
  }

  /** The roll button on a touch screen: a dodge roll (Shift's tap on a keyboard). */
  roll() {
    this.player.requestRoll();
  }

  getReloadFraction(): number {
    return this.player.getReloadFraction();
  }

  /** The equipped gun's ammo, or null when no gun is equipped. */
  getAmmo(): { inMagazine: number; magazineSize: number; reloading: boolean; reserve: number } | null {
    return this.player.getAmmo();
  }

  /** Gun rounds (magazine + spare) — for the Headshop's restock. */
  getGunAmmo(kind: WeaponKind = "gun"): { magazine: number; reserve: number; maxReserve: number } {
    const a = this.player.exportAmmo()[kind];
    return { magazine: a?.magazine ?? 0, reserve: a?.reserve ?? 0, maxReserve: getGunConfig(kind)?.maxReserve ?? 0 };
  }

  /** Adds spare rounds; returns how many fitted. */
  addAmmo(rounds: number, kind: WeaponKind = "gun"): number {
    return this.player.addAmmo(kind, rounds);
  }

  /** Throttled so React re-renders ~10x/sec instead of every frame. */
  private syncPositionToReact(dt: number) {
    this.positionSyncTimer += dt;
    if (this.positionSyncTimer < GameEngine.POSITION_SYNC_INTERVAL) return;
    this.positionSyncTimer = 0;
    const pos = this.player.getPosition();
    this.bridge.emit("positionChanged", { x: pos.x, z: pos.z });
  }

  /** Only emits on an actual change, not every frame — cheap enough to just check directly, no throttling needed. */
  private syncAimingToReact() {
    const aiming = this.player.isAiming();
    if (aiming !== this.lastAimingState) {
      this.lastAimingState = aiming;
      this.bridge.emit("aimingChanged", aiming);
    }
  }

  dispose() {
    if (this.shaderSourceTimer) clearInterval(this.shaderSourceTimer);
    this.disposed = true;
    // A run left mid-way (back to the menu, the game closed) is lost: it pays nothing, and the save already puts him outside the gate.
    this.match?.leave();
    this.match?.dispose();
    this.match = null;
    if (this.zombiesRun?.active) this.zombiesRun.end();
    if (this.survival?.isActive()) this.survival.end("abandoned");
    markLoadSettled(0); // closed normally (back to the menu) — not a crash
    markPlaying(false);
    if (this.visibilityHandler) {
      document.removeEventListener("visibilitychange", this.visibilityHandler);
    }
    this.sounds.dispose();
    this.dragonBoss?.dispose();
    this.budmobile?.dispose();
    this.horse?.dispose();
    this.speech?.dispose();
    window.removeEventListener("resize", this.handleResize);
    window.removeEventListener("orientationchange", this.handleResize);
    window.visualViewport?.removeEventListener("resize", this.handleResize);
    this.resizeObserver?.disconnect();
    this.player.dispose();
    this.enemyManager.dispose();
    this.damageNumbers.dispose();
    this.goldManager.dispose();
    this.weather.dispose();
    this.engine.dispose();
  }

  /**
   * The look: northern light in the spirit of Skyrim — firm contrast,
   * held-back colour, a warm sun against cool blue shade — all inside the
   * one image-processing pass the pipeline already runs, so it costs
   * nothing extra per frame.
   *  - Neutral filmic tone mapping (KHR PBR Neutral): highlights roll off
   *    softly without the saturation/contrast push ACES adds.
   *  - Exposure and saturation held back so it never looks over-bright.
   *  - Softer bloom, only on genuinely bright things, and a light vignette.
   */
  private setupPostProcessing() {
    // Phones skip the HDR buffer and bloom (memory and GPU time — see Quality.ts); the colour grading, anti-aliasing and sharpening stay.
    const fancy = QUALITY.fancyPostProcessing;
    // The light in the air (contact shading, light shafts, the haze lit toward the sun) — before the pipeline: the scene's drawn into its buffer.
    if (fancy && this.engine.webGLVersion >= 2) this.atmosphere = new Atmosphere(this.scene, this.player.camera);
    const pipeline = new DefaultRenderingPipeline("defaultPipeline", fancy, this.scene, [this.player.camera]);
    this.pipeline = pipeline;
    pipeline.fxaaEnabled = false;
    // The scene renders into the pipeline's off-screen buffer, where the canvas's own anti-aliasing doesn't apply — multisample that buffer
    // instead (WebGL2; on a phone's tile-based GPU this is resolved on-chip and cheap).
    if (this.engine.webGLVersion >= 2) pipeline.samples = QUALITY.msaaSamples;
    pipeline.bloomEnabled = fancy;
    // (Only what's really bright — the sun off the water, a flame — and only a little: it had the effects and the water glowing.)
    // (Never the fog or the sky: on High the pale mist glowed and the distance washed out — only flames, magic and sun on water.)
    pipeline.bloomThreshold = 0.97;
    pipeline.bloomWeight = 0.09;
    // Worked out on a quarter-size copy (the kernel halved with it, so it spreads just as far): the glow's soft anyway, and that's a
    // seventh of the frame rate back where it's busy.
    pipeline.bloomKernel = 16;
    pipeline.bloomScale = 0.25;
    pipeline.sharpenEnabled = QUALITY.sharpen;
    pipeline.sharpen.edgeAmount = 0.12;
    const ip = pipeline.imageProcessing;
    ip.toneMappingEnabled = true;
    ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_KHR_PBR_NEUTRAL;
    ip.exposure = 0.94; // (2026-11-29: a filmic grade — more contrast, warm light over teal shade, a little colour back; was exposure 1.06, contrast 1.1, saturation 0, highlights 60/3/-10, shadows 20)
    ip.contrast = 1.25;
    // A storybook grade (the user's reference: a painted, stylised valley): colour full and clean, the shade a cool teal-blue, the
    // light warm, and the contrast a touch softer, as paint is.
    const curves = new ColorCurves();
    // (Eerie since 2026-11-12: drained colour, cold blue-green shadows, a faint sickly green through the midtones, pale highlights.
    // Was the storybook grade: saturation +16, shadows 195/22/18, midtones 175/4, highlights 40/7/10.)
    // (2026-11-14: a little colour back — the green of the references — shadows a deep teal, midtones leaning green.)
    // (2026-11-15: brighter and gentler — the shade a soft teal, a light green lean through the midtones, colour as it is.)
    curves.globalSaturation = -4;
    curves.shadowsHue = 175;
    curves.shadowsDensity = 26;
    curves.shadowsSaturation = 16;
    curves.midtonesHue = 140;
    curves.midtonesDensity = 7;
    curves.highlightsHue = 38;
    curves.highlightsDensity = 10;
    curves.highlightsSaturation = 0;
    ip.colorCurvesEnabled = true;
    ip.colorCurves = curves;
    // A fine film grain over the picture, every preset alike: a gritty, real look (the user preferred the grit of Medium to the softness of High).
    // (7 till 2026-11-29: blown up on a Retina screen, rendered at 1.25× and sharpened, it was the "pixelated fog". Fine and faint now, and
    // a touch of dithering so the smooth fog and sky never band into steps.)
    pipeline.grainEnabled = true;
    pipeline.grain.intensity = 4;
    ip.ditheringEnabled = true;
    ip.ditheringIntensity = 1.5 / 255;
    pipeline.grain.animated = true;
    pipeline.imageProcessing.vignetteEnabled = true;
    pipeline.imageProcessing.vignetteWeight = 1.6; // (a light frame round the picture — 2.4 was a horror game's)
    pipeline.imageProcessing.vignetteStretch = 0.55;
    pipeline.imageProcessing.vignetteColor = new Color4(0, 0, 0, 1);
    // The modern motion feel — camera and speed blur, a swing's jolt (see MotionFx): on a computer, and with the effects setting on.
    this.motionFx = new MotionFx(this.player.camera);
    this.updateSharpen();
  }
  private motionFx: MotionFx | null = null;
  private atmosphere: Atmosphere | null = null;
  private particleCuller: ParticleCuller | null = null;
  /** Whether the motion effects run (Auto: a computer's quality; else the graphics settings' "effects"). */
  /** How much of the motion effect (MotionFx) the graphics have: full on high and ultra, a lighter touch on medium (2026-11-27), none lower. */
  private motionFxStrength = QUALITY.name === "high" ? 1 : QUALITY.name === "low" ? MOTION_FX_MEDIUM : 0;

  /**
   * The ladder the PerformanceGovernor walks: at the bottom, a little less
   * sharpness (last resort, never below Quality.minRenderScale) with the
   * least world detail; above that, full sharpness with more and more of
   * the world drawn. It starts at full sharpness and the profile's default
   * detail — what the loading screen loads — and adapts from there.
   */
  /** A town's people (see the constructor's crowd list). */
  private townCrowds(t: (typeof TOWN_DESIGNS)[number]): CrowdManager[] {
    const { site } = t;
    const at = (bearing: number, r: number) => ({ x: site.center.x + Math.sin(bearing) * r, z: site.center.z + Math.cos(bearing) * r });
    const square = site.lake ? at(site.mainBearing + 0.6, t.rings[0]) : site.center; // Dankonia's middle is its lake
    const squareClearance = site.lake ? 1 : site.id === "ganjagrad" ? 8 : 4;
    const crowds = [new CrowdManager(this.scene, square, site.lake ? 10 : t.plazaRadius - 2, 18, squareClearance, this.shadowGenerator, "wander", true, { minCount: 9 })];
    // Walking each of its streets (the main streets and the rings — content/cities/towns' townStreets) and back, or round.
    // (A third more since 2026-11-29b — the user: people walking about the towns. Was one per 40 points.)
    for (const st of townStreets(t)) {
      if (st.width < 3.5 || st.pts.length < 8) continue;
      const route: Point[] = st.pts;
      crowds.push(new CrowdManager(this.scene, route[0], 1, Math.max(1, Math.round(route.length / 30)), 0, this.shadowGenerator, "road", false, { route, minCount: 1 }));
    }
    // Out among its houses: in each sixth of the town, a few going from door to door (see houseSpots).
    const spots = this.houseSpots(TOWN_BUILDINGS, site.id, site.center, site.flatRadius);
    for (let k = 0; k < 6; k++) {
      const mine = spots.filter((p) => {
        const a = Math.atan2(p.x - site.center.x, p.z - site.center.z) + Math.PI;
        return Math.floor((a / (Math.PI * 2)) * 6) % 6 === k;
      });
      if (mine.length < 6) continue;
      const mid = { x: mine.reduce((n, p) => n + p.x, 0) / mine.length, z: mine.reduce((n, p) => n + p.z, 0) / mine.length };
      const reach = Math.max(...mine.map((p) => Math.hypot(p.x - mid.x, p.z - mid.z)));
      crowds.push(new CrowdManager(this.scene, mid, reach, 3, 0, this.shadowGenerator, "wander", true, { minCount: 1, spots: mine, steadyWalk: true, standerShare: 0.2 }));
    }
    // A couple in front of each landmark, and two at the gate.
    for (const spot of Object.values(t.landmarks)) {
      crowds.push(new CrowdManager(this.scene, at(spot.bearing, spot.distance - spot.radius - 3), 3.5, 3, 0.5, this.shadowGenerator, "wander", true, { minCount: 2 }));
    }
    crowds.push(new CrowdManager(this.scene, at(site.mainBearing, site.flatRadius - 6), 1.5, 2, 0, this.shadowGenerator, "wander", true, { minCount: 2 }));
    return crowds;
  }

  /** Travellers on every road between the towns, and little groups stopped beside them (never in a town, on the water or at a countryside place). */
  private roadCrowds(): CrowdManager[] {
    const crowds: CrowdManager[] = [];
    const settled = (p: Point) =>
      Math.hypot(p.x, p.z) < 260 ||
      Math.hypot(p.x - SPLIFFORD_CENTER.x, p.z - SPLIFFORD_CENTER.z) < SPLIFFORD_CLEAR_RADIUS ||
      townAt(p.x, p.z, 20) !== null ||
      hamletAt(p.x, p.z, 20) !== null ||
      isWater(p.x, p.z, 4) ||
      OUTSKIRT_SPOTS.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 30);
    NAMED_ROADS.forEach(({ line }, ri) => {
      const length = line.length * 3;
      crowds.push(new CrowdManager(this.scene, line[0], 1, Math.max(1, Math.min(3, Math.round(length / 500))), 0, this.shadowGenerator, "road", false, { route: line, minCount: 2 }));
      // Roadside: every ~480 m, on alternate sides.
      for (let i = 55, k = ri; i < line.length - 20; i += 160, k++) {
        const a = line[i - 1];
        const b = line[i + 1];
        const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        const side = k % 2 ? 1 : -1;
        const off = ROAD_HALF_WIDTH + 4 + (k % 3);
        const p = { x: line[i].x + ((b.z - a.z) / len) * off * side, z: line[i].z - ((b.x - a.x) / len) * off * side };
        if (settled(p)) continue;
        crowds.push(new CrowdManager(this.scene, p, 2.2, 1 + (k % 2), 0.5, this.shadowGenerator, "wander", true, { open: true, minCount: 1 }));
      }
    });
    return crowds;
  }

  /**
   * Hashenza's people (content/world/hashenza): out on the piazza, crossing the bridges back and forth, coming and going on the
   * causeway, waiting by its gate on the shore, and standing about in pairs on the walks in front of the houses — never in the water
   * or a wall (every step they take is checked against the city's walks and bridges).
   */
  private hashenzaCrowds(): CrowdManager[] {
    const walkable = (x: number, z: number) => !isDeepWater(x, z) && !hashenzaSolid(x, z, 0.35);
    const crowds: CrowdManager[] = [new CrowdManager(this.scene, HASHENZA_PIAZZA, 8, 5, 1.5, this.shadowGenerator, "wander", true, { walkable, minCount: 3 })];
    CITY_BRIDGES.forEach((bridge, i) => {
      if (bridge.kind === "main" || (bridge.kind === "small" && i % 3 !== 0)) return;
      const great = bridge.kind === "great";
      const route = bridgeWalk(bridge);
      crowds.push(new CrowdManager(this.scene, route[0], 1, great ? 3 : 1, 0, this.shadowGenerator, "road", false, { route, sideOffset: great ? 1.2 : 0, minCount: great ? 2 : 1, walkable }));
    });
    const causeway = bridgeWalk(MAIN_BRIDGE, 3);
    crowds.push(new CrowdManager(this.scene, causeway[0], 1, 5, 0, this.shadowGenerator, "road", false, { route: causeway, sideOffset: 2.2, minCount: 2, walkable }));
    crowds.push(new CrowdManager(this.scene, MAINLAND_PLAZA, MAINLAND_PLAZA.radius - 3, 4, 2, this.shadowGenerator, "wander", true, { walkable, minCount: 2 }));
    // On the arrival square, round its fountain.
    const square = planToWorld((LANDING_SQUARE.u0 + LANDING_SQUARE.u1) / 2, (LANDING_SQUARE.w0 + LANDING_SQUARE.w1) / 2);
    crowds.push(new CrowdManager(this.scene, square, 14, 5, 6, this.shadowGenerator, "wander", true, { walkable, minCount: 3 }));
    DOORSTEPS.forEach((spot, i) => {
      if (i % 3 === 0) crowds.push(new CrowdManager(this.scene, spot, 1.2, 2, 0.4, this.shadowGenerator, "wander", true, { walkable, minCount: 2, open: true }));
    });
    return crowds;
  }

  /**
   * The way up the Sleeping Giant is guarded: as the player nears a spot
   * on it, a small band is waiting there (tougher the higher up). Left far
   * behind, they're gone again; beaten, the spot stays quiet a good while.
   */
  private updateGiantEncounters(dt: number, playerPos: Vector3) {
    this.giantEncounterTimer -= dt;
    if (this.giantEncounterTimer > 0) return;
    this.giantEncounterTimer = 1;
    this.updateGatekeeper(playerPos);
    // The wilds' own kinds (not the plugs, and not a mogger — their escorts would crowd a mountain path; a mutant only now and then).
    const archetypes = COMBAT_CONFIG.enemyArchetypes.filter((a) => a.region === "wild" && !a.escort && !a.mutant).map((a) => a.id);
    const mutantAbout = this.giantEncounters.some((e) => e.ids.some((id) => this.enemyManager.getEnemyById(id)?.config.mutant));
    this.giantEncounters.forEach((e, n) => {
      const dist = Math.hypot(e.spot.x - playerPos.x, e.spot.z - playerPos.z);
      if (e.ids.length > 0) {
        const alive = e.ids.filter((id) => {
          const enemy = this.enemyManager.getEnemyById(id);
          return enemy && !enemy.isDead();
        });
        if (alive.length === 0) {
          e.ids = [];
          e.readyAt = this.elapsed + 420; // beaten: seven minutes' peace
        } else if (dist > 420) {
          this.enemyManager.removeEnemies(e.ids);
          e.ids = [];
        }
        return;
      }
      if (dist > 130 || dist < 35 || this.elapsed < e.readyAt || !this.inputEnabled) return;
      // (Rarely, the first of them a mutant — one up the mountain at a time.)
      const mutant = !mutantAbout && Math.random() < MOUNTAIN_MUTANT_CHANCE;
      const mutants: EnemyArchetypeId[] = ["mutant1", "mutant2", "mutant3"];
      e.ids = this.enemyManager.spawnSquad(
        // On the path, in a loose line along it (never out on the mountainside).
        Array.from({ length: e.spot.count }, (_, i) => {
          const w = giantWayPoint(e.spot.x, e.spot.z);
          const along = (i - (e.spot.count - 1) / 2) * 2.6;
          const across = (i % 2 ? 1 : -1) * 0.9;
          const at = { x: w.x + w.dx * along + w.dz * across, z: w.z + w.dz * along - w.dx * across, levelBonus: e.spot.levelBonus };
          if (mutant && i === 0) {
            const { min, max } = MOUNTAIN_MUTANT_HEIGHT;
            return { ...at, archetype: mutants[Math.floor(Math.random() * mutants.length)], height: min + Math.random() * (max - min) };
          }
          return { ...at, archetype: archetypes[(n + i) % archetypes.length] };
        }),
      );
    });
  }

  /**
   * The Gatekeeper, on the giant's foot beside the trail (GATEKEEPER): there whenever the player comes near, until he's beaten — then
   * gone for good. The first time the player comes up to him, a short scene shows him off (his roar, his name), and the fight starts as
   * it ends; until then he stands quiet at his post.
   */
  private updateGatekeeper(playerPos: Vector3) {
    if (!this.missions || this.missions.hasFlag(GATEKEEPER_BEATEN)) return;
    const dist = Math.hypot(GATEKEEPER.x - playerPos.x, GATEKEEPER.z - playerPos.z);
    const keeper = this.gatekeeperId ? this.enemyManager.getEnemyById(this.gatekeeperId) : undefined;
    if (this.gatekeeperId && (!keeper || keeper.isDead())) {
      if (keeper?.isDead()) this.missions.addFlag(GATEKEEPER_BEATEN);
      this.gatekeeperId = null; // (cleared away by something else: back when he's near again)
      return;
    }
    if (!keeper) {
      if (dist > GATEKEEPER_NEAR || !this.inputEnabled || this.survival.isActive()) return;
      const [id] = this.enemyManager.spawnSquad([{ archetype: "mutant2", x: GATEKEEPER.x, z: GATEKEEPER.z, name: GATEKEEPER_BOSS.name, levelBonus: 1, height: GATEKEEPER_HEIGHT }]);
      const spawned = this.enemyManager.getEnemyById(id);
      if (!spawned) return;
      this.gatekeeperId = id;
      spawned.makeBoss(GATEKEEPER_BOSS);
      spawned.postYaw = Math.atan2(GATEKEEPER.toward.x - GATEKEEPER.x, GATEKEEPER.toward.z - GATEKEEPER.z);
      spawned.peaceful = !this.missions.hasFlag(GATEKEEPER_MET); // (quiet till he's been shown off — see below)
      return;
    }
    if (dist > 420) {
      this.enemyManager.removeEnemies([keeper.id]);
      this.gatekeeperId = null;
      return;
    }
    if (this.missions.hasFlag(GATEKEEPER_MET) || dist > GATEKEEPER_MEET || !keeper.shown) return;
    if (this.sequenceRunning || this.cutscenes.isActive() || this.player.isDead() || this.survival.isActive()) return;
    this.missions.addFlag(GATEKEEPER_MET);
    this.playCutscene("gatekeeper");
    // (The fight's held while the scene plays: his roar starts as it does, and once it's over he comes at him.)
    setTimeout(() => {
      if (this.disposed || keeper.isDead()) return;
      keeper.peaceful = false;
      keeper.introduce(GATEKEEPER_ROAR_SECONDS);
    }, CUTSCENE_LEAD_MS + 400);
  }

  /** A hamlet's people: some about its square (round the well), a couple out by the gardens behind it. */
  private hamletCrowds(h: HamletSite): CrowdManager[] {
    const back = h.roadBearing + Math.PI;
    const planted = villagePlan(h).gardens[0];
    const garden = planted ? { x: planted.x, z: planted.z } : { x: h.center.x + Math.sin(back) * 13, z: h.center.z + Math.cos(back) * 13 };
    // Not every village's as busy: by a number of its own (the same every game), one in five lively, half middling, the rest quiet.
    const own = Math.abs(Math.sin(h.center.x * 12.9898 + h.center.z * 78.233) * 43758.5453) % 1;
    // (About half as many again since 2026-11-27 — the user: more people in the villages. Were 4/10/4, 3/5/3, 2/3/2.)
    // (And again 2026-11-29 — the user: barely any people in the villages. Were 6/15/6, 5/8/4, 3/5/3.)
    // (And 10 % more again 2026-11-29b, walking up to the houses — see houseSpots — and along the lanes. Were 8/2/21/9, 7/1/12/7, 4/1/7/5.)
    const folk = own < 0.2 ? { square: 9, garden: 2, about: 23, least: 10 } : own < 0.7 ? { square: 8, garden: 1, about: 13, least: 8 } : { square: 4, garden: 1, about: 8, least: 6 };
    const crowds = [
      // Round the well, never through it (its stone ring and roof reach about 1.3 m out).
      new CrowdManager(this.scene, h.center, villagePlan(h).squareRadius - 2, folk.square, 2.6, this.shadowGenerator, "wander", true, {
        minCount: 3, // (1 till 2026-11-29)
        keepOut: [{ x: h.center.x, z: h.center.z, radius: 2 }],
      }),
      // Most of them spread out over the village: about its lanes, between the houses (they walk round the houses, not through them).
      // (A river village's folk keep out of the river — over it only by the bridge: they waded across it, waist deep, at Twinbridge.)
      new CrowdManager(this.scene, h.center, h.flatRadius - 2, Math.round(folk.about * 1.4), 14, this.shadowGenerator, "wander", true, { minCount: folk.least, standerShare: 0.45, steadyWalk: true, outward: true, spots: this.houseSpots(HAMLET_BUILDINGS, h.id, h.center, h.flatRadius), ...(h.river ? { walkable: (x: number, z: number) => onRiverVillageBridge(x, z) !== null || !isWater(x, z, 4) } : {}) }),
    ];
    if (folk.garden) crowds.push(new CrowdManager(this.scene, garden, 3, folk.garden, 0.5, this.shadowGenerator, "wander", true, { open: true, minCount: 1 }));
    // Someone walking the village's longest lane, up and back (the lane in from the road counts).
    const lane = villagePlan(h).lanes.reduce<{ line: Point[]; width: number; len: number } | null>((best, l) => {
      let len = 0;
      for (let i = 1; i < l.line.length; i++) len += Math.hypot(l.line[i].x - l.line[i - 1].x, l.line[i].z - l.line[i - 1].z);
      return !best || len > best.len ? { line: l.line, width: l.width, len } : best;
    }, null);
    if (lane && lane.len > 20 && lane.line.length >= 4) {
      const route = this.denseRoute(lane.line, 1.5);
      crowds.push(new CrowdManager(this.scene, route[0], 1, own < 0.7 ? 2 : 1, 0, this.shadowGenerator, "road", false, { route, minCount: 1, sideOffset: Math.min(1.3, lane.width * 0.3) }));
    }
    return crowds;
  }

  /** Places by a place's houses where its people walk to (CrowdOptions.spots): in front of each door and its front corners. */
  private houseSpots(buildings: { id: string; position: Point; depth: number; width: number; facingYaw?: number }[], id: string, center: Point, reach: number): Point[] {
    const out: Point[] = [];
    for (const b of buildings) {
      if (!b.id.startsWith(`${id}-`) || Math.hypot(b.position.x - center.x, b.position.z - center.z) > reach) continue;
      const yaw = b.facingYaw ?? 0;
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      const out1 = b.depth / 2 + 1.7;
      const side = b.width / 2 - 0.6;
      out.push({ x: b.position.x + fx * out1, z: b.position.z + fz * out1 });
      for (const s of [-1, 1]) out.push({ x: b.position.x + fx * out1 + fz * side * s, z: b.position.z + fz * out1 - fx * side * s });
    }
    return out;
  }

  /** A line's points no further apart than `step` m (a "road" crowd steps along its route a few points at a time). */
  private denseRoute(line: Point[], step: number): Point[] {
    const out: Point[] = [line[0]];
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1];
      const b = line[i];
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / step));
      for (let k = 1; k <= n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n });
    }
    return out;
  }

  /** The lowest render scale the governor may go to on this screen (see Quality.screenRenderScale). */
  private minRenderScale = 1;

  private setupGovernor(renderScale: number) {
    const ladder: GovernorStep[] = [];
    // (In eighths: a step down in sharpness is a small one, not a quarter at once.)
    for (let scale = this.minRenderScale; scale < renderScale - 1e-6; scale += 0.125) ladder.push({ scale, detail: 0 });
    DETAIL_LEVELS.forEach((_, detail) => ladder.push({ scale: renderScale, detail }));
    const start = ladder.findIndex((s) => s.scale === renderScale && s.detail === QUALITY.startDetail);
    this.currentScale = renderScale;
    this.updateSharpen();
    this.governor = new PerformanceGovernor(ladder, start, (step) => {
      if (!this.graphicsAuto) return; // the player fixed the graphics in the settings
      this.setRenderScale(step.scale);
      this.applyDetail(step.detail);
    });
  }

  /** Device pixels per CSS pixel the scene renders at. */
  private setRenderScale(scale: number) {
    if (Math.abs(scale - this.currentScale) < 1e-3) return;
    this.currentScale = scale;
    this.engine.setHardwareScalingLevel(1 / scale);
    this.updateSharpen();
  }

  /** Below the screen's own resolution, the picture's sharpened back (in the motion pass — see MotionFx.setSharpen): more the further below. */
  private updateSharpen() {
    const native = Math.max(1, window.devicePixelRatio || 1);
    const short = 1 - Math.min(1, this.currentScale / native);
    this.motionFx?.setSharpen(short < 0.08 ? 0 : Math.min(0.45, 0.15 + short * 0.8)); // (gentler since 2026-11-29: was up to 0.7)
  }

  /** How much of the world is drawn in full (DETAIL_LEVELS), the grass by the player's own setting too. */
  private applyDetail(detail: number) {
    const d = DETAIL_LEVELS[Math.max(0, Math.min(DETAIL_LEVELS.length - 1, detail))];
    this.wilds.setDrawDistances(d.forestNear, d.forestFar * QUALITY.treeFarRange);
    this.grass.setRange(d.grass * this.grassShare);
    this.meadowGrass.setRange(d.grass * this.grassShare);
    this.grassBlades?.setRange(d.grass * this.grassShare);
    this.farGrass.setRange(d.grass * this.grassShare);
    this.carpetGrass.setRange(d.grass * this.grassShare);
    this.flowers.setRange(d.grass * this.grassShare);
    this.carpetFar.setRange(d.grass * this.grassShare);
    this.city.setDetailRange(d.houseDetails);
  }

  /**
   * The graphics settings (services/settings): on Auto, the game's own
   * choice for the device, adapted by the PerformanceGovernor to hold
   * 60 fps; otherwise exactly what the player picked. All applied at once.
   */
  private applyGraphics(g: GraphicsSettings) {
    const pipeline = this.pipeline;
    const msaa = this.engine.webGLVersion >= 2;
    this.graphicsAuto = g.preset === "auto";
    this.glowAllowed = this.graphicsAuto || g.effects;
    this.motionFxStrength = this.graphicsAuto ? (QUALITY.name === "high" ? 1 : QUALITY.name === "low" ? MOTION_FX_MEDIUM : 0) : g.effects ? 1 : g.preset === "medium" ? MOTION_FX_MEDIUM : 0;
    this.atmosphere?.setEnabled(this.graphicsAuto || g.effects);
    if (this.graphicsAuto) {
      this.grassShare = 1;
      this.sun.shadowEnabled = true;
      if (pipeline) {
        if (msaa) pipeline.samples = QUALITY.msaaSamples;
        pipeline.bloomEnabled = QUALITY.fancyPostProcessing;
        pipeline.sharpenEnabled = QUALITY.sharpen;
      }
      this.governor?.reapply();
      return;
    }
    const native = Math.min(window.devicePixelRatio || 1, 2);
    this.setRenderScale(Math.max(0.5, native * g.resolution));
    this.grassShare = [0, 0.55, 1][g.grass] ?? 1;
    this.applyDetail(g.viewDistance);
    this.sun.shadowEnabled = g.shadows;
    if (pipeline) {
      if (msaa) pipeline.samples = g.antialiasing;
      pipeline.bloomEnabled = g.effects;
      // (Cheap passes kept on every preset: without multisampling, FXAA smooths the edges; the sharpen keeps the picture crisp.)
      pipeline.fxaaEnabled = g.antialiasing <= 1;
      pipeline.sharpenEnabled = true;
    }
  }

  /**
   * Babylon keeps a copy of every mesh's geometry in the page's memory
   * beside the one on the GPU. Only what's collided with, aimed at or
   * reshaped later needs it — for the rest of the still world (most of it)
   * the copy goes: tens of megabytes a phone hasn't got to spare.
   */
  private shaderSourceTimer: ReturnType<typeof setInterval> | null = null;

  /**
   * Every compiled shader keeps its whole source text (a PBR shader's is a few hundred kilobytes) beside the program on the GPU, for
   * rebuilding it after a lost GPU context — which this game never does (it reloads: see doNotHandleContextLost). With every material,
   * plugin and light variant that was over 40 MB of a phone's memory: dropped from each once it's built (Babylon's own clearCodeCache).
   */
  private releaseShaderSources() {
    const effects = (this.engine as unknown as { _compiledEffects?: Record<string, Effect> })._compiledEffects ?? {};
    for (const key in effects) {
      const effect = effects[key];
      if (!effect.isReady()) continue;
      effect.clearCodeCache();
      const raw = effect as unknown as { _rawVertexSourceCode: string; _rawFragmentSourceCode: string };
      raw._rawVertexSourceCode = "";
      raw._rawFragmentSourceCode = "";
    }
  }

  private releaseGeometryCopies() {
    for (const mesh of this.scene.meshes) if (mesh instanceof Mesh && this.dropsGeometryCopy(mesh)) mesh.geometry!.clearCachedData();
  }

  /** Whether a mesh's CPU copy of its geometry isn't needed (nothing picks it, collides with it or moves it): see releaseGeometryCopies. */
  private dropsGeometryCopy(mesh: Mesh): boolean {
    // (Marked by its builder: a static, drawn-only merge whose copy it used to drop at once.)
    if (mesh.metadata?.dropCopy) return !!mesh.geometry && !mesh.skeleton;
    if (mesh.metadata?.keepCopy) return false; // (still to be copied from: a model that came in while the world was being built)
    if (mesh.isPickable || mesh.checkCollisions || mesh.skeleton || mesh.morphTargetManager) return false;
    if (!mesh.isWorldMatrixFrozen || mesh.hasThinInstances || mesh.instances.length > 0) return false;
    const geometry = mesh.geometry;
    if (!geometry || geometry.getVertexBuffers() === null) return false;
    return !Object.values(geometry.getVertexBuffers()!).some((b) => b.isUpdatable());
  }

  /**
   * The city is built from hundreds of small static pieces — building
   * batches per 70 m patch, ground patches, curb strips, street lamps —
   * each its own draw call, its own visibility check and its own entry in
   * the shadow pass. Pieces sharing a material within a larger patch are
   * merged into one mesh here: the picture is identical, the frame is far
   * cheaper (most of all on phones). Only names known never to be looked
   * up, moved or hidden later are touched.
   */
  private mergeStaticMeshes() {
    const casters = new Set(this.shadowGenerator.getShadowMap()?.renderList ?? []);
    const groups = new Map<string, Mesh[]>();
    for (const mesh of this.scene.meshes) {
      if (!(mesh instanceof Mesh) || !MERGEABLE_MESH_PREFIXES.some((p) => mesh.name.startsWith(p))) continue;
      if (!mesh.material || mesh.skeleton || mesh.hasThinInstances || mesh.instances.length > 0 || mesh.getChildren().length > 0 || mesh.parent) continue;
      if (!mesh.isEnabled() || !mesh.isVisible || mesh.visibility !== 1 || mesh.checkCollisions || mesh.getTotalVertices() === 0) continue;
      if (mesh.computeWorldMatrix(true).determinant() < 0) continue; // mirrored: merged, its faces would turn inside out
      const c = mesh.getBoundingInfo().boundingSphere.centerWorld;
      const key = [
        mesh.material.uniqueId,
        Math.floor(c.x / STATIC_MERGE_CELL),
        Math.floor(c.z / STATIC_MERGE_CELL),
        mesh.receiveShadows,
        mesh.isPickable,
        casters.has(mesh),
        mesh.getVerticesDataKinds().sort().join(),
      ].join("|");
      const list = groups.get(key);
      if (list) list.push(mesh);
      else groups.set(key, [mesh]);
    }
    let i = 0;
    for (const meshes of groups.values()) {
      if (meshes.length < 2) continue;
      const { receiveShadows, isPickable } = meshes[0];
      const caster = casters.has(meshes[0]);
      const merged = Mesh.MergeMeshes(meshes, true, true, undefined, false, false);
      if (!merged) continue;
      merged.name = `static-merged-${i++}`;
      merged.receiveShadows = receiveShadows;
      merged.isPickable = isPickable;
      if (caster) this.shadowGenerator.addShadowCaster(merged);
      // (Its CPU copy, if nothing picks it, goes with the rest in releaseGeometryCopies — with the rest.)
    }
    // Houses far away aren't drawn at all — by then they're lost in the haze (the towns are 500+ m from each other and the capital).
    for (const mesh of this.scene.meshes) {
      if (mesh instanceof Mesh && /^(static-merged-|city-batch-)/.test(mesh.name)) mesh.addLODLevel(STATIC_DRAW_DISTANCE, null);
    }
    // The same for the towns' own landmark buildings (their shops, halls and inns, each several materials — several draws apiece) —
    // all but the capital's three great ones, which stand out over the land from anywhere.
    for (const mesh of this.scene.meshes) {
      if (!(mesh instanceof Mesh) || !mesh.name.startsWith("building-") || !mesh.isVisible || !mesh.material || mesh.skeleton) continue;
      if (/^building-(palace-gate|ancient-library|rathaus-hall)/.test(mesh.name) || mesh.getLODLevels().length > 0) continue;
      mesh.addLODLevel(STATIC_DRAW_DISTANCE, null);
    }
  }

  /**
   * Everything built so far that never moves (terrain, city, wall,
   * streets, props, grass) gets its world matrix frozen, so Babylon stops
   * recomputing thousands of them every frame. Characters, weapons and
   * effects are created later (or move), so they're unaffected; the few
   * moving things that already exist are skipped by name.
   */
  private freezeStaticMeshes() {
    const moving = (name: string) =>
      name === "player" ||
      name.startsWith("player-") ||
      name.startsWith("tree-canopy") || // sways in the wind
      name === "skyDome" ||
      name === "eerieSkyDome" ||
      name.startsWith("wilds-collider") || // moved onto the trees nearest the player
      name.startsWith("budmobile") ||
      name.startsWith("horse") ||
      name === "cloudLayer" ||
      name === "sunDisc" ||
      // (The night sky goes with the eye every frame too — frozen, the moon and its halo stood for good where they were made: on the
      // ground at the world's middle, in Kushtar, a flat disc seen from one side only.)
      name === "moonDisc" ||
      name === "moonHalo" ||
      name === "nightStars" ||
      name === "horizonHaze" ||
      name.startsWith("impact-wave") || // the slam's wave and the bursts: made at load, put where each blow lands
      name.startsWith("burst-");
    // Characters move however they're named: anything skinned, or inside a loaded model's root (the player, people and enemies
    // whose models came in while the world was still being built — frozen, the body stayed where it loaded while the weapon in
    // its hand went on with the player).
    const insideModel = (mesh: AbstractMesh) => {
      for (let n: Node | null = mesh.parent; n; n = n.parent) if (n.name.endsWith("__root__")) return true;
      return false;
    };
    for (const mesh of this.scene.meshes) {
      // (And anything marked as moving — `metadata.moves`: the objective's and the waypoint's beacons, put where they're wanted each
      // frame. Frozen, both stood for good where they were made, at the world's middle in Kushtar — and out in the land none showed.)
      if (moving(mesh.name) || mesh.skeleton || insideModel(mesh) || mesh.metadata?.moves) continue;
      mesh.freezeWorldMatrix();
    }
  }

  /**
   * Hundreds of invisible boxes exist only to be walked into (every
   * building has one). Babylon still looks at each of them every frame
   * when working out what's on screen; the ones already invisible and
   * frozen here never change, so they're left out of that pass. They
   * still collide and can still be picked.
   */
  /**
   * Which meshes Babylon even looks at each frame. It would check every
   * mesh in the world — over three thousand, from the capital to towns
   * 1.4 km off, and thousands of invisible collision boxes — every frame,
   * which on a phone cost more than drawing the picture. Instead: the
   * invisible static boxes never; the static scenery (frozen in place) by
   * where it is, in a grid, only the cells within sight of the camera
   * (redone when the camera crosses into another cell); and everything
   * that moves or is drawn its own way (characters, the trees' instance
   * lists, the sky, the terrain) always.
   */
  private setupSpatialCulling() {
    const CELL = 150;
    const REACH = 760; // past every static draw distance (620 at most)
    const skip = new Set(this.scene.meshes.filter((m) => m.isWorldMatrixFrozen && !m.isVisible));
    const always = new Set<AbstractMesh>();
    const grid = new Map<number, AbstractMesh[]>();
    const cellOf = new Map<AbstractMesh, number>();
    // Each cell's box round all its meshes — a cell wholly outside the view is passed over without looking at its meshes one by one.
    const cellBox = new Map<number, Float32Array>();
    const key = (i: number, j: number) => (i + 128) * 512 + (j + 128);
    const place = (m: AbstractMesh) => {
      if (skip.has(m)) return;
      const sphere = m.getBoundingInfo().boundingSphere;
      if (!m.isWorldMatrixFrozen || m.alwaysSelectAsActiveMesh || m.infiniteDistance || sphere.radiusWorld > CELL) {
        always.add(m);
        return;
      }
      const k = key(Math.floor(sphere.centerWorld.x / CELL), Math.floor(sphere.centerWorld.z / CELL));
      const list = grid.get(k);
      if (list) list.push(m);
      else grid.set(k, [m]);
      cellOf.set(m, k);
      const { minimumWorld: lo, maximumWorld: hi } = m.getBoundingInfo().boundingBox;
      const box = cellBox.get(k);
      if (!box) cellBox.set(k, new Float32Array([lo.x, lo.y, lo.z, hi.x, hi.y, hi.z]));
      else {
        box[0] = Math.min(box[0], lo.x);
        box[1] = Math.min(box[1], lo.y);
        box[2] = Math.min(box[2], lo.z);
        box[3] = Math.max(box[3], hi.x);
        box[4] = Math.max(box[4], hi.y);
        box[5] = Math.max(box[5], hi.z);
      }
    };
    // Kept in the scene's own order (meshes sharing a material sit together there, so drawing them in that order switches shaders least).
    const order = new Map<AbstractMesh, number>();
    this.scene.meshes.forEach((m, i) => order.set(m, i));
    let nextOrder = this.scene.meshes.length;
    this.scene.meshes.forEach(place);
    let candidates: AbstractMesh[] | null = null;
    /** Each candidate's cell (-1: always checked), alongside `candidates`. */
    let candidateCells: number[] = [];
    const visible: AbstractMesh[] = [];
    const cellIn = new Map<number, boolean>();
    let lastCell = NaN;
    /** Whether a cell's box is at least partly inside the view (against each frustum plane, its corner furthest along the plane's normal). */
    const boxInView = (b: Float32Array, planes: Plane[]) => {
      for (const p of planes) {
        const n = p.normal;
        if (n.x * (n.x >= 0 ? b[3] : b[0]) + n.y * (n.y >= 0 ? b[4] : b[1]) + n.z * (n.z >= 0 ? b[5] : b[2]) + p.d < 0) return false;
      }
      return true;
    };
    // Anything added later (characters, rebuilt instance lists, effects) is checked every frame. (Babylon tells of new meshes a
    // moment late — so the world's own, already sorted or long since merged away, are told of only now: those are passed over.)
    // (A mesh come or gone changes the list in place: it was thrown away and made again — every cell in reach gathered and the lot
    // sorted, ~2500 meshes — each time, and the grass's patches and the characters come and go every few frames as he walks.)
    const addAlways = (m: AbstractMesh) => {
      if (always.has(m)) return;
      always.add(m);
      order.set(m, nextOrder++); // (the newest, last in the order: added at the end, the list stays sorted)
      if (candidates) {
        candidates.push(m);
        candidateCells.push(-1);
      }
    };
    this.scene.onNewMeshAddedObservable.add((m) => {
      if (m.isDisposed() || skip.has(m) || cellOf.has(m) || always.has(m)) return;
      addAlways(m);
    });
    this.drawFromNow = addAlways;
    this.scene.onMeshRemovedObservable.add((m) => {
      skip.delete(m);
      const wasListed = always.delete(m) || cellOf.has(m);
      order.delete(m);
      const k = cellOf.get(m);
      if (k !== undefined) {
        const list = grid.get(k);
        if (list) list.splice(list.indexOf(m), 1);
        cellOf.delete(m);
      }
      if (candidates && wasListed) {
        const i = candidates.lastIndexOf(m); // (most that go were added lately: from the end)
        if (i >= 0) {
          candidates.splice(i, 1);
          candidateCells.splice(i, 1);
        }
      }
    });
    const reachCells = Math.ceil(REACH / CELL);
    this.scene.getActiveMeshCandidates = () => {
      const camera = this.scene.activeCamera;
      const p = camera ? camera.globalPosition : Vector3.ZeroReadOnly;
      const ci = Math.floor(p.x / CELL);
      const cj = Math.floor(p.z / CELL);
      const cell = key(ci, cj);
      if (!candidates || cell !== lastCell) {
        lastCell = cell;
        const list: AbstractMesh[] = [...always];
        for (let di = -reachCells; di <= reachCells; di++) {
          for (let dj = -reachCells; dj <= reachCells; dj++) {
            if (Math.hypot(di, dj) * CELL > REACH + CELL) continue;
            const inCell = grid.get(key(ci + di, cj + dj));
            if (inCell) for (const m of inCell) list.push(m);
          }
        }
        list.sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
        candidates = list;
        candidateCells = list.map((m) => cellOf.get(m) ?? -1);
      }
      // Every frame: only the meshes of cells the camera can see (and the always-checked ones).
      const planes = this.scene.frustumPlanes;
      if (!planes || planes.length === 0) return { data: candidates, length: candidates.length };
      cellIn.clear();
      visible.length = 0;
      for (let i = 0; i < candidates.length; i++) {
        const k = candidateCells[i];
        if (k >= 0) {
          let seen = cellIn.get(k);
          if (seen === undefined) {
            const box = cellBox.get(k);
            seen = !box || boxInView(box, planes);
            cellIn.set(k, seen);
          }
          if (!seen) continue;
        }
        visible.push(candidates[i]);
      }
      return { data: visible, length: visible.length };
    };
  }

  /**
   * The shadow map only covers ~45 m round the player, but Babylon walks
   * its whole caster list — ~800 meshes — every frame. A few times a
   * second, the list is cut to the static casters near the player, plus
   * everything that moves (characters and the like are added to it as
   * they load, and kept).
   */
  private setupShadowCulling() {
    const shadowMap = this.shadowGenerator.getShadowMap();
    if (!shadowMap?.renderList) return;
    // (On a phone or tablet, the buildings' shadows out to 45 m: fewer drawn again into the map each frame — and the map, fitted round
    // fewer, spread over less ground, its shadows sharper for it.)
    const REACH = QUALITY.name === "high" ? 75 : 45;
    // People's and vehicles' shadows: out to the edge of the map on a computer; on a phone or tablet only those close by (theirs are small, and each is a skinned model drawn again).
    const MOVING_REACH = QUALITY.name === "high" ? 55 : 30;
    const MAX_MOVING_CASTERS = QUALITY.name === "high" ? 120 : 36;
    const isStatic = (m: AbstractMesh) => m.isWorldMatrixFrozen && !m.alwaysSelectAsActiveMesh && m.getBoundingInfo().boundingSphere.radiusWorld < 150;
    // The caster list itself is never edited (every change to it makes Babylon re-prepare those meshes' materials): the map
    // is drawn from a cut-down copy instead — the static casters near the player, and the moving ones (people, vehicles) near enough to cast into it.
    const near: AbstractMesh[] = [];
    const moving: { m: AbstractMesh; d: number }[] = [];
    shadowMap.getCustomRenderList = () => near;
    this.shadowCull = () => {
      const p = this.player.getPosition();
      near.length = 0;
      moving.length = 0;
      for (const m of shadowMap.renderList!) {
        if (m.isDisposed()) continue;
        // Instanced meshes spread over the map (the wilds' near trees) keep their own lists to what's near — their own box says nothing about where they are.
        if (m.alwaysSelectAsActiveMesh || m.hasThinInstances) {
          near.push(m);
          continue;
        }
        const s = m.getBoundingInfo().boundingSphere;
        const d = Math.hypot(s.centerWorld.x - p.x, s.centerWorld.z - p.z);
        if (isStatic(m)) {
          if (d < REACH + s.radiusWorld) near.push(m);
        } else if (d < MOVING_REACH + s.radiusWorld) moving.push({ m, d });
      }
      // The people (and vehicles): only the nearest few hundred parts cast — a crowd of a hundred and fifty drawn again into the
      // shadow map was a frame's worth on its own, and the far ones' shadows are lost in the blur anyway.
      moving.sort((a, b) => a.d - b.d);
      for (let i = 0; i < moving.length && i < MAX_MOVING_CASTERS; i++) near.push(moving[i].m);
    };
    this.shadowCull();
  }

  /**
   * Compiles the shadow map's shaders for every shadow caster in the world now, behind the loading screen (each kind once — the
   * shaders are shared). Left to the moment each first came near the player, they compiled mid-game: a hitch each time the player
   * came somewhere new. Never holds the load up for long (a texture still arriving can keep a caster from being ready).
   */
  private async prewarmShadowShaders(cancelled: () => boolean) {
    if (cancelled()) return;
    await Promise.race([this.shadowGenerator.forceCompilationAsync().catch(() => undefined), new Promise((resolve) => setTimeout(resolve, 8000))]);
  }
  /** Rotates the sun, drives the sky shader, and lerps ambient/fog across a compressed day/night cycle. */
  /** The sun's shadow camera over him, moved only by whole texels of its map: otherwise every shadow's edge shimmers as he walks. */
  private placeSun(over: Vector3, dir: Vector3) {
    const z = Vector3.Normalize(dir);
    const x = Vector3.Cross(Vector3.Up(), z).normalize();
    const y = Vector3.Cross(z, x);
    const texel = this.sun.shadowFrustumSize / QUALITY.shadowMapSize;
    const snap = (v: number) => Math.round(v / texel) * texel;
    const at = x.scale(snap(Vector3.Dot(over, x))).addInPlace(y.scale(snap(Vector3.Dot(over, y)))).addInPlace(z.scale(Vector3.Dot(over, z)));
    this.sun.position = at.subtractInPlace(dir.scale(60));
  }

  /** Rotates the sun, drives the sky shader, and lerps ambient/fog across a compressed day/night cycle. */
  private updateDayNightCycle(dt: number) {
    // The light changes slowly (a day is ten minutes): worked out DAY_NIGHT_HZ times a second, not every frame — only where the sun's
    // shadow is centred follows him every frame (its map covers a fixed area round him).
    this.dayNightWait -= dt;
    this.dayNightDt += dt;
    if (this.dayNightWait > 0 && this.dayNightPrimed) {
      this.placeSun(this.player.getPosition(), this.sun.direction);
      return;
    }
    this.dayNightWait = 1 / GameEngine.DAY_NIGHT_HZ;
    this.dayNightPrimed = true;
    dt = this.dayNightDt;
    this.dayNightDt = 0;
    const t = (this.elapsed % DAY_LENGTH_SECONDS) / DAY_LENGTH_SECONDS;
    const angle = t * Math.PI * 2;

    const playerPos = this.player.getPosition();
    const sunHeight = Math.sin(angle);
    // 0 at night, 1 by day, easing through dusk and dawn rather than switching at the horizon.
    const daylight = smoothstep01((sunHeight + 0.12) / 0.42);
    const night = 1 - daylight;
    // By day the light is the sun; once it's down, the moon — from the other side of the sky, high, cool and silver — so the night is
    // readable and still has shadows. They swap at the horizon, where both are at their dimmest.
    // (Never straight overhead: at most ~50° up, so there's always a sunlit side, a shaded side and a shadow with a shape — 2026-12-22, was 73° at noon.)
    const dir = sunHeight > 0 ? new Vector3(Math.cos(angle) * 0.75, -Math.max(0.15, sunHeight * 0.72), -0.58) : new Vector3(-Math.cos(angle) * 0.5, -Math.max(0.35, -sunHeight), 0.3);
    this.sun.direction = dir;
    // Offset from the *player's* current position, not world origin —
    // the shadow map only covers a fixed area (shadowFrustumSize) around
    // wherever the light is placed, so it has to follow the player.
    this.placeSun(playerPos, dir);

    const weatherNow = this.weather.update(dt, playerPos);
    // The sky always follows the sun itself (it handles its own night), not the moonlight.
    this.sky.update(new Vector3(Math.cos(angle) * 0.75, -Math.max(0.15, sunHeight * 0.72), -0.58), weatherNow.sky, dt);
    // The night sky — stars, the moon where its light comes from — and, on a clear night out in the open, fireflies.
    this.sky.updateNight(night, new Vector3(-Math.cos(angle) * 0.5, -Math.max(0.35, -sunHeight), 0.3), weatherNow.sky.cloudCoverage);
    const groundY = sampleGroundHeight(playerPos.x, playerPos.z);
    const outdoors = playerPos.y > groundY - 2 ? 1 : 0;
    this.villageLife?.update(playerPos.x, groundY, playerPos.z, outdoors * (this.cutscenes?.isAerial() ? 0 : 1) * (1 - climateWeight(playerPos.x, playerPos.z, "snow")), dt); // (none in the snow)
    // (The wind's ribbons only out in the open country, not in the towns and villages — 2026-11-27.)
    this.windDrift?.update(playerPos.x, groundY, playerPos.z, outdoors * (this.cutscenes?.isAerial() ? 0 : 1) * (1 - (this.villageLife?.presence ?? 0)), dt);
    this.fireflies.update(playerPos.x, groundY, playerPos.z, smoothstep01((night - 0.5) / 0.4) * smoothstep01((weatherNow.lightMultiplier - 0.6) / 0.3) * outdoors); // (none under heavy cloud or rain)

    const brightness = daylight;
    this.currentBrightness = brightness; // read by updateCombat(), called separately from the main render loop — see that method for why combat processing was deliberately pulled out of this one
    // Atmospheric haze: cool blue-grey by day, a deep moonlit blue at night (never black — the distance still reads).
    // Low in the sky the sun gilds the haze too (less under cloud, where it can't get through).
    const warmth = 1 - Math.max(0, sunHeight);
    const golden = daylight * Math.pow(warmth, 3) * 0.55 * smoothstep01((weatherNow.lightMultiplier - 0.45) / 0.5);
    let fogColor = Color3.Lerp(Color3.Lerp(NIGHT_FOG, DAY_FOG, brightness), GOLDEN_FOG, golden).multiply(weatherNow.fogTint);
    // (On a computer, a cinematic veil: the haze a little thicker and drawn toward a soft blue-violet by day — the distance dreamlike.)
    if (GameEngine.CINEMATIC_FOG) fogColor = Color3.Lerp(fogColor, CINEMATIC_FOG_TINT, 0.3 * brightness);
    // (Always a clear blue in the distance, by day: whatever the weather or the low sun mixes in, half of it kept the sky's blue — never a grey smoke.)
    fogColor = Color3.Lerp(fogColor, Color3.Lerp(NIGHT_FOG, DAY_FOG, brightness), 0.45 * brightness);
    this.scene.fogColor = fogColor;
    // The horizon dissolves into the same haze (see SkyBuilder.updateHaze), higher up the sky the thicker the weather.
    this.sky.updateHaze(fogColor, 0.14 * Math.pow(weatherNow.fogDensityMultiplier, 1.3));
    // One great fog: the sky the fog's own colour, land and sky one grey (not for the aerial shots — see SkyBuilder.setFogged).
    this.sky.setFogged(!this.cutscenes?.isAerial(), fogColor, Color3.Lerp(NIGHT_ZENITH, DAY_ZENITH, brightness).multiply(weatherNow.fogTint), Math.min(1, 0.35 + weatherNow.sky.cloudCoverage * 0.7), dt);
    // Weather dims the same day/night intensities rather than replacing
    // them — noon under a storm is still meaningfully brighter than
    // midnight under the same storm, just dimmer than a clear noon.
    // Shaded sides still get a good fill from the sky, so they stay
    // readable. Lightning lights everything up for an instant.
    const flash = weatherNow.flash;
    // The eye adjusts a little at night: everything lit a quarter brighter.
    const eye = 1 + night * NIGHT_EYE;
    // (A little less sky fill and a little more sun than a painted look: shade reads cool and deep, sunlit sides warm.)
    // (2026-11-29, a more cinematic light: by day less sky fill and more sun, so the sunlit and shaded sides part and shadows read — night as it was.)
    const clouds = this.passingClouds(weatherNow.sky.cloudCoverage, daylight);
    // (2026-12-22: by day the fill drowned the sun — its shadows were all there, but too faint to see, and everything looked flat. Less of it, and
    // a sun twice as strong: what's lit is as bright as it was, what's in shade is properly in shade.)
    this.ambient.intensity = ((0.5 - brightness * 0.22 + clouds * 0.06) * weatherNow.lightMultiplier + flash * 1.4) * eye; // (a good sky fill: shade readable, not black)
    // The characters' fill: a gentle lift by day, a good deal more at night and under heavy cloud.
    this.characterFill.intensity = (0.28 + night * 0.67 + (1 - weatherNow.lightMultiplier) * 0.3) * eye;
    this.ambient.diffuse = Color3.Lerp(NIGHT_SKY_LIGHT, DAY_SKY_LIGHT, brightness);
    // The sky's light on every PBR surface (the houses, the props, the ground's materials) follows the day too, and is the sky's own
    // green-grey, not the neutral studio light of the environment map it comes from (2026-11-29, the user: the houses' light should fit
    // in, the whole game's light one theme — by night the houses were still lit as if by day).
    this.tintEnvironment();
    const envLight = (0.36 + 0.14 * brightness) * (0.55 + 0.45 * weatherNow.lightMultiplier) * eye + flash * 0.6;
    if (Math.abs(this.scene.environmentIntensity - envLight) > 0.004) this.scene.environmentIntensity = envLight;
    const sunLight = daylight * 6.6 * (1 - clouds); // (a soft sun through the mist — 1.55 was too dim) // (a stronger sun over less sky fill: sunlit and shaded sides part more, as in real daylight)
    const moonLight = night * 0.7;
    this.sun.intensity = (Math.max(sunLight, moonLight) * weatherNow.lightMultiplier + flash * 0.8) * eye;
    // Sunlight turns gold toward the horizon (low sun), near white overhead; moonlight is cool silver.
    const sunColor = Color3.Lerp(NOON_SUN, LOW_SUN, Math.pow(warmth, 2.2));
    this.sun.diffuse = Color3.Lerp(MOON_LIGHT, sunColor, smoothstep01(sunHeight / 0.1 + 0.5));
    // The sun's light off the ground, lighting undersides and shaded walls from below in the ground's own colour: green over the fields,
    // sandy over paving, bright and blue over snow (2026-12-22: one light's colour, so it costs nothing, on a phone either).
    const paved = this.villageLife?.presence ?? 0;
    const underfoot = Color3.Lerp(Color3.Lerp(FIELD_BOUNCE, PAVING_BOUNCE, paved), SNOW_BOUNCE, climateWeight(playerPos.x, playerPos.z, "snow"));
    const bounced = daylight * (1 - clouds) * weatherNow.lightMultiplier * (0.35 + 0.65 * Math.max(0, -dir.y)) * outdoors;
    this.ambient.groundColor = Color3.Lerp(NIGHT_GROUND_LIGHT, DAY_GROUND_LIGHT, brightness).add(underfoot.multiply(this.sun.diffuse).scale(bounced * 1.5));
    // Its glow in the sky and the haze: most when it's low, little under cloud, a breath of it from the moon.
    const inAir = (Math.max(daylight * (0.5 + 0.5 * warmth) * (1 - clouds), night * 0.12) * smoothstep01((weatherNow.lightMultiplier - 0.35) / 0.55)) * outdoors;
    // (And only when he looks toward it: turned away, the haze and the sky are plain; it comes up as the view swings round to the sun.)
    const toSun = smoothstep01((-Vector3.Dot(this.player.camera.getDirection(Vector3.LeftHandedForwardReadOnly), dir) / dir.length() - 0.68) / 0.27);
    this.sky.setSunGlow(dir, this.sun.diffuse, inAir * (0.3 + 0.7 * toSun));
    this.sky.gradeItself(!this.scene.imageProcessingConfiguration.applyByPostProcess);
    this.atmosphere?.setSun(dir, this.sun.diffuse, inAir * toSun);
    // (Thinner at night: under the moon the distance reads further, as silhouettes.)
    this.scene.fogDensity = (this.cutscenes?.isAerial() ? 0.12 : 1) * GameEngine.BASE_FOG_DENSITY * (GameEngine.CINEMATIC_FOG ? 1.1 : 1) * Math.pow(weatherNow.fogDensityMultiplier, 0.6) * (1 - 0.1 * night); // (the mist hangs on at night too; a foggy day thicker, but squared fog needs less to show it)
    // (The eye adjusting a little at night is in the light intensities above — NIGHT_EYE. Never by changing the exposure: every change of it
    // marks every material in the scene dirty, ~90 ms of work on a desktop — and through dusk and dawn that was every frame for a minute.)
    this.city.setNightIntensity(night);
    if (this.glowLayer) this.glowLayer.isEnabled = this.glowAllowed && night > 0.12;
    this.towns.setNightIntensity(night);
    this.hashenza?.setNightIntensity(night);
  }

  /**
   * All combat/enemy per-frame processing — deliberately its own
   * top-level method, called from the main render loop after
   * player.update() rather than folded into updateDayNightCycle (which
   * is where it used to live, purely because that's where the
   * brightness value it needs was already being computed). That
   * coupling was a real structural risk: if anything earlier in
   * updateDayNightCycle ever threw, everything after it in the same
   * callback — including the player's own per-frame update, which is
   * where lock-on validity gets rechecked — would silently not run that
   * frame. Splitting this out means a problem in combat processing can
   * no longer take the player's own update hostage, and vice versa.
   */
  /**
   * Clouds drifting over the sun (2026-11-29): how much of the sunlight a passing cloud takes, 0 to PASSING_CLOUD_SHADE. Only on a part-cloudy
   * day (a clear sky has nothing to pass, an overcast one is grey anyway); the light dims and comes back over several seconds, never a flicker.
   */
  private passingClouds(coverage: number, daylight: number) {
    const t = this.elapsed;
    const n = Math.sin(t / 23) * 0.5 + Math.sin(t / 37 + 1.7) * 0.3 + Math.sin(t / 61 + 4.1) * 0.2; // -1..1, slow and irregular
    const cover = smoothstep01((n - 0.05) / 0.5);
    const partCloudy = smoothstep01((coverage - 0.15) / 0.2) * (1 - smoothstep01((coverage - 0.75) / 0.2));
    return cover * partCloudy * daylight * GameEngine.PASSING_CLOUD_SHADE;
  }
  private static readonly PASSING_CLOUD_SHADE = 0.35;

  /**
   * Once the environment map has loaded: its diffuse light (the spherical harmonics every PBR material's sky fill comes from) tinted to
   * the hemispheric sky light's colour (DAY_SKY_LIGHT), so the textured houses take the same green-grey fill as everything else.
   */
  private tintEnvironment() {
    if (this.environmentTinted) return;
    const env = this.scene.environmentTexture;
    if (!env || !env.isReady()) return;
    const from = env.sphericalPolynomial;
    if (!from) return;
    this.environmentTinted = true;
    const t = ENVIRONMENT_TINT;
    const to = new SphericalPolynomial();
    for (const key of ["x", "y", "z", "xx", "yy", "zz", "xy", "yz", "zx"] as const) to[key] = from[key].multiplyByFloats(t.r, t.g, t.b);
    env.sphericalPolynomial = to;
  }
  private environmentTinted = false;
  /** How often the day's light is worked out (a second): see updateDayNightCycle. */
  private static readonly DAY_NIGHT_HZ = 20;
  private dayNightWait = 0;
  private dayNightDt = 0;
  private dayNightPrimed = false;

  /** The most enemy health bars shown at once (the nearest that want one). */
  private static readonly MAX_HEALTH_BARS = 12;

  private updateCombat(dt: number) {
    const playerPos = this.player.getPosition();
    // Real-time enemies hold still through a sequence (rest, death, cutscene) — otherwise they could keep hitting a player who can't
    // move or fight back. Not for the bag, the map or a shop: only the pause menu pauses the game (see setMenuPaused).
    if (!this.sequenceRunning) this.enemyManager.update(dt, this.currentBrightness);

    // Spec section 13: an enemy's attack radius is normally hidden, only
    // shown for whichever one (if any) the player currently has locked
    // on — this is the per-frame sync between PlayerController's own
    // lock-on state and each Enemy's radiusMesh visibility.
    const lockedId = this.player.getLockedTargetId();
    // Which bars are wanted, nearest first — at most MAX_HEALTH_BARS of them (a crowd's every bar was most of a busy frame's cost);
    // the one locked on, aimed at or just hit always among them.
    const wanted: { e: Enemy; d: number }[] = [];
    let mutant: { e: Enemy; d: number } | null = null;
    this.enemyManager.getAllEnemies().forEach((e) => {
      const isLocked = e.id === lockedId;
      // (A mutant's only while it swings — not while it roars or comes on.)
      e.setRadiusVisible(isLocked && !e.sorcery && (!e.config.mutant || e.getState() === "attack"));
      // Health bar, Call of Duty style: shown while the crosshair is on
      // the enemy (out to ENEMY_HEALTHBAR_AIM_RANGE), for a few seconds
      // after it's been hit, when it's locked on, or when the player is
      // inside its attack radius. Never over a body that's mid-collapse.
      const alive = !e.isDead() && !e.peaceful; // (a city guard still on his side: no foe's bar over him)
      const withinAttackRadius = alive && Vector3.Distance(playerPos, e.getPosition()) <= e.config.meleeRadius;
      const aimedAt = alive && this.player.isAimingAt(e, GameEngine.ENEMY_HEALTHBAR_AIM_RANGE);
      const recentlyHit = alive && e.getTimeSinceLastHit() < GameEngine.ENEMY_HEALTHBAR_AFTER_HIT_SECONDS;
      // And whenever it's near enough to have noticed the player (or is after them already) — from well off.
      const distance = Vector3.Distance(playerPos, e.getPosition());
      const noticed = alive && (distance <= GameEngine.ENEMY_HEALTHBAR_SEEN_RANGE || e.getState() === "chase" || e.getState() === "attack" || e.getState() === "alert");
      const show = alive && (isLocked || withinAttackRadius || aimedAt || recentlyHit || noticed);
      // A mutant's bar is the HUD's big one (over a giant's head it was out of sight): the nearest of them, the one locked on first.
      if (e.hasBigBar) {
        e.setHealthBarVisible(false);
        const d = isLocked ? -1 : distance;
        if (show && (!mutant || d < mutant.d)) mutant = { e, d };
        return;
      }
      if (show) wanted.push({ e, d: isLocked || aimedAt || recentlyHit ? -1 : distance });
      else e.setHealthBarVisible(false);
    });
    const barred = this.mutantBarOf;
    if (barred && barred.isDead() && this.mutantBarFell?.e !== barred) this.mutantBarFell = { e: barred, at: this.elapsed };
    this.mutantBarOf = (mutant as { e: Enemy; d: number } | null)?.e ?? null;
    wanted.sort((a, b) => a.d - b.d);
    wanted.forEach(({ e }, i) => e.setHealthBarVisible(i < GameEngine.MAX_HEALTH_BARS));
    this.speech.update(dt);
    this.damageNumbers.update(dt);
    this.shieldHitFx?.update(dt);
    this.goldManager.update(dt, playerPos);
  }
}
