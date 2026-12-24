// src/babylon/combat/Enemy.ts
import { disposeCharacterLater } from "../characters/characterBudget";
import {
  type AbstractMesh,
  Color3,
  Color4,
  DynamicTexture,
  FresnelParameters,
  GlowLayer,
  Mesh,
  MeshBuilder,
  ParticleSystem,
  Scene,
  SceneLoader,
  ShadowGenerator,
  StandardMaterial,
  TransformNode,
  Vector3,
} from "@babylonjs/core";
import { rootPathAt, SkeletalCharacter, type CharacterSkinDef, type NinjaAnimation } from "../characters/SkeletalCharacter";
import { CHARACTER_SKINS } from "../../content/characters/skins";
import { BoltFx } from "./BoltFx";
import { FireFx } from "./FireFx";
import { IceFx } from "./IceFx";
import type { BossMove } from "../../content/survival/options";
import { createWeapon, MELEE_FIST_GRIP, gripInHand, type WeaponHandle } from "./Weapons";
import { isDeepWater, sampleGroundHeight, tooSteepToClimb } from "../world/TerrainBuilder";
import { inHashenza } from "../../content/world/hashenza";
import { isHeavyBlow, sincePlayerStrike } from "./strikeSignal";
import { ArcherKit, STONER_RUN_STRIDE, STONER_WALK_STRIDE, StonerKit, type EnemyKit, type KitHost } from "./EnemyKits";
import type { ShotKind } from "./EnemyFx";
import { WEAPONS_FOLDER } from "../../content/assetPaths";
import { LEFT_FIST_GRIP, LEFT_HAND_GRIP_OFFSET } from "./Weapons";
import { steerStep, solidBlocks } from "../core/ColliderIndex";
import type { Combatant } from "./CombatManager";
import { attackClipSeconds, attackWindow, type EnemyArchetypeConfig } from "./CombatConfig";
import { RAGE_AT, Sorcery } from "./Sorcery";
import { maxHealthForEndurance, sprintSecondsForCardio, statsForLevel, type Stats } from "../progression/Progression";
import type { SpeechBubbles } from "../speech/SpeechBubbles";
import { Barker } from "../speech/Barker";
import { MAGIC_SURGE, hamletAt, inLostRuins, townAt } from "../../content/world/geography";
import { QUALITY } from "../core/Quality";
import { forestDensity } from "../world/WildsBuilder";

/** How fast the knights' heavy walk (bigSwordWalk) goes at its own pace, at a man's size (m/s): its pace follows how fast it really goes. */
const BIG_SWORD_STRIDE = 1.47;

/** Thrown back dying: how fast its clip plays, and how much further than the clip's own travel it goes (a bit more throw to it). */
const FLY_BACK_PACE = 1.15;
const FLY_BACK_FARTHER = 1.8;

/** What share of a blow's damage a sorcerer (King Doobie) takes. */
const SORCERER_ARMOUR = 0.45;

/** How long a fleeing foe runs (and its parting words stay up) before it's gone. */
const FLEE_SECONDS = 4.5;

/** What a foe's newer moves show this frame (see EnemyMoveFx). */
export type FoeMove =
  | { kind: "slash"; from: Vector3; to: Vector3; damage: number }
  | { kind: "bolts"; from: Vector3; yaw: number; range: number; half: number }
  | { kind: "warp"; at: Vector3 };
const NO_MOVES: FoeMove[] = [];

export type EnemyState = "idle" | "wander" | "alert" | "chase" | "attack" | "hitReaction" | "death" | "return" | "shield" | "leap" | "slam" | "charge" | "flee" | "stagger" | "guard" | "snap";

/**
 * Spotting the player: the enemy stops, faces them and taunts (taps its
 * wrist — "time's up") while a speech bubble says something, then runs
 * at them. The taunt plays a little fast and is cut off here at most, so
 * it reads as a beat, not a wait.
 */
const SPOT_TAUNT_SPEED = 1.25;
const SPOT_TAUNT_MAX_SECONDS = 2.2;
/** While chasing, a line every so often (seconds between tries, and the chance each try). */
const CHASE_CHATTER_MIN = 4;
const CHASE_CHATTER_MAX = 8;
const CHASE_CHATTER_CHANCE = 0.65;
/**
 * Its flinches (its hit clip played at `pace`, held `seconds`): a long, slow reel each time another quarter of its health is gone (see
 * takeDamage); a quick jolt when its guard's broken. From FLINCH_AGAIN_AT down it moves HURT_PACE as fast.
 */
// (2026-11-27, the user: they should flinch a bit longer — each played ~30 % slower, held as much longer: the same stretch of the clip.
// Was 1.35 / 0.95, 2.8 / 0.3, 1.8 / 0.6.)
const FLINCHES = {
  first: { pace: 0.95, seconds: 1.35 },
  jolt: { pace: 2.0, seconds: 0.42 },
  knocked: { pace: 1.25, seconds: 0.86 },
};
const FLINCH_AGAIN_AT = 0.5;
/** How long a looping clip holds before another loop may replace it (s) — see setAnimation. */
const LOOP_HOLD_SECONDS = 0.22;
/** Slower than this (m/s) while trying to walk, for this long (s), and it counts as stuck — see setAnimation. */
const BLOCKED_SPEED = 0.35;
const BLOCKED_HOLD_SECONDS = 0.4;
/** How far past its casting range (or keep-off line) a mage goes before it changes what it's doing (m). */
const MAGE_RANGE_SLACK = 2;
const HURT_PACE = 0.85;
/** Health bar, level badge and name label size (1 = the original size). */
const HEALTH_BAR_SIZE = 1.4;
/** A mutant's roar (sped up a little, and given in full), and how long it must be let be before it runs again. */
const MUTANT_ROAR_SPEED = 1.35;
const MUTANT_ROAR_MAX_SECONDS = 4.2;
/** Once a mutant's lost this share of its health it stops and roars, for this long (s) — once only; after, it fights on to the end. */
const MUTANT_RAGE_AT = 0.35;
const MUTANT_RAGE_SECONDS = 4;
const MUTANT_CALM_SECONDS = 0.8;
/**
 * A mutant's leap: from this far off (m) it can jump at the player, coming down up to LEAP_REACH on — where it lands, a shock out to
 * LEAP_BLAST hurts him. Its clip (Mutant_Jump, played at LEAP_PACE) leaves the ground at LEAP_TAKEOFF and lands at LEAP_LAND (its
 * own seconds); it's back on its feet LEAP_RECOVER after. One every LEAP_COOLDOWN (s) at most — the first a little after its roar.
 */
const LEAP_MIN = 17;
const LEAP_MAX = 48;
const LEAP_REACH = 40;
const LEAP_BLAST = 9;
const LEAP_PACE = 0.95;
/** How high (m, a 10 m mutant's) its leap carries it over the clip's own jump, and where along it the top is. */
const LEAP_ARC = 9;
const LEAP_APEX = 0.42;
const LEAP_TAKEOFF = 0.52;
const LEAP_LAND = 1.62;
const LEAP_RECOVER = 0.6;
const LEAP_COOLDOWN = 4.5;
const LEAP_FIRST = 2.5;
/**
 * A boss's moves (content/survival/options): its first a few seconds after its roar, then one every BOSS_MOVE_GAP–+3 s (× its moveGap).
 * The slam: SLAM_WINDUP of wind-up (its circle shown), then the blow, SLAM_RECOVER standing after. The charge: CHARGE_WINDUP rearing up
 * (its lane shown), then down it at CHARGE_SPEED (m/s, more for a bigger one), CHARGE_RECOVER heaving after. × its swing's damage.
 */
const BOSS_FIRST_MOVE = 4;
const BOSS_MOVE_GAP = 5;
const SLAM_WINDUP = 1.45;
const SLAM_RECOVER = 1.4;
const SLAM_DAMAGE = 1.4;
const CHARGE_WINDUP = 1.2;
const CHARGE_SPEED = 13;
const CHARGE_RECOVER = 1.7;
const CHARGE_DAMAGE = 1.6;
/**
 * A mage's fight: it comes to within MAGE_CAST_RANGE and keeps there — backing off if he comes nearer than MAGE_KEEP_OFF — strafing
 * side to side (MAGE_STRAFE_* seconds at a time, at MAGE_STRAFE_SPEED), standing still a moment between, and casting from there.
 */
const MAGE_CAST_RANGE = 17;
const MAGE_KEEP_OFF = 7;
const MAGE_STRAFE_MIN = 0.8;
const MAGE_STRAFE_MAX = 1.7;
const MAGE_STRAFE_SPEED = 3.2;
/** How fast its strafe clips cross the ground at their own pace (m/s, measured: a foot's travel × 2 over the clip's length). Paced slower than that, its feet slid and it seemed to float. */
const MAGE_STRAFE_STRIDE = 3.6;
const MAGE_STAND_SECONDS = 0.3;
/**
 * Its shield: as strong as this share of its health, worn down by what it catches. Raised when it's being shot at (it holds it till
 * the shots stop MAGE_SHIELD_LINGER, or MAGE_SHIELD_MAX at most); refilling MAGE_SHIELD_REFILL of itself a second — once broken,
 * MAGE_SHIELD_REBUILD, and not raised again till it's whole. Raised only with at least MAGE_SHIELD_MIN of it.
 */
const MAGE_SHIELD_SHARE = 0.55 * 1.25; // (a quarter stronger, 2026-10-23)
const MAGE_SHIELD_LINGER = 1.6;
const MAGE_SHIELD_MAX = 6;
const MAGE_SHIELD_REFILL = 0.04;
const MAGE_SHIELD_REBUILD = 0.22;
const MAGE_SHIELD_MIN = 0.3;
/** Its shield comes up and goes down at these paces (the clips are 0.5 s and 1.3 s). */
const SHIELD_UP_PACE = 1;
const SHIELD_DOWN_PACE = 1.4;
const SHIELD_COLOUR = new Color3(0.35, 0.7, 1);
const SHIELD_BROKEN_COLOUR = new Color3(0.2, 0.32, 0.55);
/** Once the player has hit this enemy, it keeps chasing until the player is this far away (instead of its usual chaseRadius/returnRadius). */
const PROVOKED_LEASH = 70;
/** An enemy without a taunt (see EnemyArchetypeConfig.spotTaunt) just turns to the player for this long before coming on. */
const SPOT_TURN_SECONDS = 0.35;
/** World size and texture resolution of the "Level N" badge and the name label on the health-bar group. */
const LEVEL_BADGE_SIZE = { width: 0.27, height: 0.3 };
const LEVEL_BADGE_PX = { width: 90, height: 100 };
const NAME_LABEL_SIZE = { width: 1.5, height: 0.22 };
const NAME_LABEL_PX = { width: 420, height: 62 };
/** Beyond this distance from the player an idle enemy is switched off (hidden, not animated). */
const ENEMY_ACTIVE_RADIUS = QUALITY.name === "high" ? 62 : 48; // (nearer on a phone: less to animate; one that's engaged stays up however far)
/**
 * At most this many swinging at him at once, and this long (ms, ± a quarter) between one swing starting and the next (see mayStrike) —
 * shorter the more of them are on him (MELEE_CROWD_STAGGER_MS with MELEE_CROWD or more in reach): surrounded is deadly, but never
 * all at once.
 */
const MAX_MELEE_ATTACKERS = 4;
/** A Survival round's foes: this share of their usual wait between blows. */
const SWARM_COOLDOWN = 0.55;
const MELEE_STAGGER_MS = 300;
const MELEE_CROWD = 3;
const MELEE_CROWD_STAGGER_MS = 190;
/** Out of range this long, an enemy's model is freed (and reloaded if the player comes back) — long enough not to churn walking about. */
const CHARACTER_UNLOAD_SECONDS = 12;
/**
 * Models are built one at a time, this far apart (ms): a gang (or a wood full of them) coming into range all at once used to build
 * five or ten skeletons in the same frame — on a phone, a stall of a second or two. One this close to him loads at once regardless.
 */
const CHARACTER_LOAD_SPACING_MS = 90;
const CHARACTER_LOAD_URGENT = 28;
const FACING_TURN_RATE = 7; // radians/sec at most, easing toward the target facing — not an instant snap
/** How quickly a turn closes in (its share a second): the bulk of it at once, its end eased. */
const FACING_EASE = 9;
/** How quickly its pace builds up to, and drops back from, what it's going at (a share a second). */
const ENEMY_ACCELERATION = 4;
const ENEMY_DECELERATION = 7;
const DEATH_SOLID_DURATION = 3; // seconds a dead body stays fully visible before it starts fading (then gone over the rest of deathDespawnDelay)
// The fallingBackDeath clip's own bone motion (measured native duration
// 2.633s) apparently doesn't lower the character's root transform down
// to ground level on its own — likely a retargeting height mismatch —
// so the standing-height root stayed fixed while the animation posed
// the character as if lying down, reading as the body floating in mid-
// air at standing height rather than actually resting on the floor.
// This explicitly lowers the root over the course of the fall instead
// of relying on the clip alone to do it.
/** A falling body's lowest point is kept this far over the ground (× its size: bones run through the middle of the limbs), for this long. */
export const DEATH_REST_HEIGHT = 0.12;
const DEATH_SETTLE_SECONDS = 3;
/** The bones whose lowest is the body's lowest point. */
export const SETTLE_BONES = [
  "mixamorig:Hips",
  "mixamorig:Spine2",
  "mixamorig:Head",
  "mixamorig:LeftHand",
  "mixamorig:RightHand",
  "mixamorig:LeftForeArm",
  "mixamorig:RightForeArm",
  "mixamorig:LeftLeg",
  "mixamorig:RightLeg",
  "mixamorig:LeftFoot",
  "mixamorig:RightFoot",
];

/** The killing blow: how long the body all but freezes on it (ms), then how far it's thrown back (m) and over how long (s). */
const KILL_PAUSE_MS = 90;
/** A hit that doesn't kill: the catch in its motion (ms), the jolt back off it (m), and how often at most (s). */
const HIT_PAUSE_MS = 85;
const HIT_JOLT = 0.26;
const HIT_FEEL_GAP = 0.12;
const KNOCKBACK_DISTANCE = 1.3;
const KNOCKBACK_SECONDS = 0.45;

/** How high (m) the player's feet must be above an enemy's for its swing to pass under them — only near the top of a jump. */
const JUMP_CLEARANCE = 1.3;

/** How wide (m, from the middle) an enemy is, for keeping out of buildings. */
const ENEMY_FOOT_RADIUS = 0.4;
/** The broader kinds' bodies (m) — the rest are BODY_RADIUS's 0.42. */
const BODY_RADII: Record<string, number> = { kushers: 0.5, moggers: 0.48, leonard: 0.5 };
/** The hit flash's colour (see flashHit). */
const HIT_FLASH_COLOUR = new Color3(1, 0.93, 0.8);
/** The faint sheen over a slowed (frozen) or burning enemy. */
const STATUS_FROST = new Color3(0.55, 0.82, 1);
const STATUS_BURN = new Color3(1, 0.42, 0.08);
const STATUS_TIME = new Color3(0.45, 1, 0.3);
const STATUS_SHOCK = new Color3(0.55, 0.8, 1);

/** A small soft dot for the status particles — one per scene, shared. */
const statusDots = new WeakMap<Scene, DynamicTexture>();
/** The status badges by an enemy's bar, in their order: frozen (a snowflake), slowed (down-chevrons), burning (a flame), shocked (a bolt). */
const STATUS_ICONS = ["frozen", "slowed", "burning", "shocked"] as const;
const STATUS_ICON_SIZE = 0.2;
const statusIconCache = new WeakMap<Scene, StandardMaterial[]>();

/** The badges' materials, one per kind, made once per scene and shared by every enemy. */
function statusIconMaterials(scene: Scene): StandardMaterial[] {
  const had = statusIconCache.get(scene);
  if (had) return had;
  const colours = ["#38bdf8", "#60a5fa", "#f97316", "#facc15"];
  const mats = STATUS_ICONS.map((kind, i) => {
    const tex = new DynamicTexture(`enemy-status-tex-${kind}`, 64, scene, true);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 64, 64);
    ctx.fillStyle = colours[i];
    ctx.strokeStyle = "#0c0a09";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(32, 32, 28, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = "#fff";
    ctx.fillStyle = "#fff";
    ctx.lineWidth = 5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    if (kind === "frozen") {
      for (let k = 0; k < 3; k++) {
        const a = (k * Math.PI) / 3;
        ctx.moveTo(32 + Math.cos(a) * 17, 32 + Math.sin(a) * 17);
        ctx.lineTo(32 - Math.cos(a) * 17, 32 - Math.sin(a) * 17);
      }
      ctx.stroke();
    } else if (kind === "slowed") {
      ctx.moveTo(19, 18);
      ctx.lineTo(32, 30);
      ctx.lineTo(45, 18);
      ctx.moveTo(19, 33);
      ctx.lineTo(32, 45);
      ctx.lineTo(45, 33);
      ctx.stroke();
    } else if (kind === "burning") {
      ctx.moveTo(32, 12);
      ctx.bezierCurveTo(46, 26, 48, 38, 40, 48);
      ctx.bezierCurveTo(36, 53, 28, 53, 24, 48);
      ctx.bezierCurveTo(16, 38, 22, 28, 27, 22);
      ctx.bezierCurveTo(28, 30, 31, 32, 33, 30);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.moveTo(36, 10);
      ctx.lineTo(21, 35);
      ctx.lineTo(31, 35);
      ctx.lineTo(27, 54);
      ctx.lineTo(44, 27);
      ctx.lineTo(33, 27);
      ctx.closePath();
      ctx.fill();
    }
    tex.update();
    tex.hasAlpha = true;
    const m = new StandardMaterial(`enemy-status-mat-${kind}`, scene);
    m.diffuseColor = Color3.Black();
    m.specularColor = Color3.Black();
    m.emissiveTexture = tex;
    m.opacityTexture = tex;
    m.disableLighting = true;
    m.backFaceCulling = false;
    return m;
  });
  statusIconCache.set(scene, mats);
  return mats;
}

const heldCache = new WeakMap<Scene, { ice: StandardMaterial; stun: StandardMaterial }>();

/** The held looks' materials (one each per scene): see-through pale-blue ice; a bright leaf-green ring. */
function heldMaterials(scene: Scene): { ice: StandardMaterial; stun: StandardMaterial } {
  let m = heldCache.get(scene);
  if (!m) {
    const ice = new StandardMaterial("enemy-ice-mat", scene);
    ice.diffuseTexture = IceFx.of(scene).crystalMaterial.diffuseTexture;
    ice.diffuseColor = new Color3(0.5, 0.6, 0.75);
    ice.emissiveColor = new Color3(0.45, 0.58, 0.78);
    ice.specularColor = new Color3(1, 1, 1);
    ice.specularPower = 64;
    ice.alpha = 0.46;
    const stun = new StandardMaterial("enemy-stun-mat", scene);
    stun.diffuseColor = Color3.Black();
    stun.specularColor = Color3.Black();
    stun.emissiveColor = new Color3(0.55, 1, 0.3);
    stun.disableLighting = true;
    m = { ice, stun };
    heldCache.set(scene, m);
  }
  return m;
}

function statusDot(scene: Scene): DynamicTexture {
  let tex = statusDots.get(scene);
  if (tex) return tex;
  const size = 32;
  tex = new DynamicTexture("status-dot", size, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.45, "rgba(255,255,255,0.4)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  tex.update();
  statusDots.set(scene, tex);
  return tex;
}

/** A warning on the ground before a boss's blow lands (EnemyFx draws it): a circle, or a lane it'll charge down. */
export type EnemyWarning =
  | { kind: "circle"; at: Vector3; radius: number; seconds: number }
  | { kind: "lane"; at: Vector3; dir: Vector3; length: number; width: number; seconds: number }
  /** A blow's reach, flashed on the ground in front of it just before it lands (every fist, blade and knife). */
  | { kind: "cone"; at: Vector3; yaw: number; radius: number; seconds: number };

/**
 * Every fighter's guard (not a mage's — it has its bubble — nor a mutant, a sorcerer or a boss): a round shield up in front of its
 * chest, as the player's — it stands still behind it, turned to him, and every blow, spell or shot from the front is caught. Raised
 * now and then as he swings or casts close by (GUARD_CHANCE) and, sometimes, once he's landed one (GUARD_AFTER_HIT); held a moment;
 * then down, and not again for a while. It can take so much (GUARD_SHARE of its health) — more, and it breaks: the foe reels.
 */
const GUARD_CHANCE = 0.38;
const GUARD_AFTER_HIT = 0.33;
const GUARD_SECONDS: [number, number] = [0.8, 1.7];
const GUARD_COOLDOWN: [number, number] = [2.6, 4.8];
const GUARD_BROKEN_COOLDOWN = 7;
const GUARD_SHARE = 0.24;
/** Caught from in front: within this of straight ahead (radians). */
const GUARD_ARC = 1.75;
/** How far a swing or a cast is noticed (m beyond its own reach). */
const GUARD_NOTICE = 3;

/**
 * The guard's shield (shared by every foe): a round lens of clean glass before its chest, in the manner of Super Smash Bros.' shields
 * (and the player's own — see BlockBarrier) — clear through its middle, a bright pale rim, nothing drawn on it.
 */
function guardShieldMaterial(scene: Scene): StandardMaterial {
  const cached = scene.getMaterialByName("enemy-guard-shield") as StandardMaterial | null;
  if (cached) return cached;
  const m = new StandardMaterial("enemy-guard-shield", scene);
  m.diffuseColor = Color3.Black();
  m.specularColor = Color3.Black();
  m.emissiveColor = new Color3(0.55, 0.8, 1);
  m.disableLighting = true;
  m.disableDepthWrite = true;
  m.alphaMode = 2;
  m.emissiveFresnelParameters = new FresnelParameters();
  // (A touch darker at its rim than his — so a foe's reads apart from his own.)
  m.emissiveFresnelParameters.leftColor = new Color3(0.52, 0.62, 0.74);
  m.emissiveFresnelParameters.rightColor = new Color3(0.22, 0.34, 0.48);
  m.emissiveFresnelParameters.power = 5;
  // (Clear through its face, a faint sheen at its rim — as the player's own: Babylon adds this to the alpha, so it's kept low.)
  m.opacityFresnelParameters = new FresnelParameters();
  m.opacityFresnelParameters.leftColor = new Color3(0.26, 0.26, 0.26);
  m.opacityFresnelParameters.rightColor = new Color3(0.01, 0.01, 0.01);
  m.opacityFresnelParameters.power = 5; // (its rim a fine line)
  return m;
}

/** The clips each kit plays beyond its kind's usual ones (see EnemyKits). */
const KIT_CLIPS: Record<"stoner" | "archer", NinjaAnimation[]> = {
  stoner: ["stonerWalk", "stonerRun", "stonerTaunt", "stonerPunch", "stonerSlam", "stonerRankyaku", "mageIdle", "hookPunch", "punching"],
  archer: ["archerRun", "archerCrouch", "archerStrafeLeft", "archerStrafeRight", "archerWalkBack", "archerDraw", "archerShoot", "archerJump", "archerMartelo", "archerMmaKick", "archerStab"],
};

/**
 * A mogger's snap (its Fireball clip): once he's come this near (m), eight bolts at once in a cone before its hands — one every SNAP_COOLDOWN (s), its other moves
 * going on meanwhile. The clip's played at SNAP_PACE; its hands are right out at SNAP_RELEASE of its own seconds, and it's left off at SNAP_ENDS.
 */
const SNAP_FROM = 9.5;
const SNAP_RANGE = 8;
const SNAP_HALF = 0.6;
const SNAP_COOLDOWN = 4;
const SNAP_PACE = 1.75;
const SNAP_RELEASE = 1.98;
const SNAP_ENDS = 3;
const SNAP_DAMAGE = 1;
/** A mogger's warp: out in a swirl, and in again somewhere this far (m) off (between them, s) — sooner if he's right on top of it. */
const WARP_NEAREST = 5;
const WARP_FURTHEST = 10;
const WARP_GAP: [number, number] = [5, 9];
const WARP_WHEN_CLOSE = 4.5;
/** A mogger's hover: how high (m), how quickly it rises and settles (m/s), how long it stays up (s) and between (s). */
const HOVER_HEIGHT = 1.5;
const HOVER_RATE = 1.5;
const HOVER_SECONDS: [number, number] = [3.5, 6.5];
const HOVER_GAP: [number, number] = [4, 8];

/** A melee blow's tell: shown this long (s) before it lands — a flash, there and gone, not a long warning. */
const BLOW_TELL_SECONDS = 0.6; // (0.46 till 2026-11-27: the user wanted the warning a little sooner before the blow)

/** (Nothing to hand over — shared, so asking every frame makes nothing.) */
const NONE: never[] = [];

/** Every foe's run after him, against its own run speed: a little slower, so he can kite a pack and get clear. */
const CHASE_PACE = 0.82;

/**
 * The enemies' name and level labels, one of each for all who show the same ("Lv 12", "Hazer"): a label drawn for every enemy as it
 * was made — a canvas, its text, a texture sent up, a material of its own — was the biggest part of what a new enemy cost, a hitch as
 * a gang came in. Counted, and let go once the last enemy wearing it is gone.
 */
const LABELS = new WeakMap<Scene, Map<string, { material: StandardMaterial; users: number }>>();

function sharedLabel(scene: Scene, key: string, px: { width: number; height: number }, paint: (ctx: CanvasRenderingContext2D, w: number, h: number) => void): StandardMaterial {
  let labels = LABELS.get(scene);
  if (!labels) LABELS.set(scene, (labels = new Map()));
  const have = labels.get(key);
  if (have) {
    have.users++;
    return have.material;
  }
  const texture = new DynamicTexture(`enemy-label-${key}-tex`, px, scene, true);
  texture.hasAlpha = true;
  const ctx = texture.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, px.width, px.height);
  paint(ctx, px.width, px.height);
  texture.update();
  const material = new StandardMaterial(`enemy-label-${key}-mat`, scene);
  material.diffuseColor = Color3.Black();
  material.specularColor = Color3.Black();
  material.emissiveTexture = texture;
  material.opacityTexture = texture;
  material.disableLighting = true;
  labels.set(key, { material, users: 1 });
  return material;
}

/** The health bar's fill in HEALTH_BANDS shades — a bright red full, a deep dark red nearly gone (shared, made the first time each's needed). */
const HEALTH_BANDS = 6;
const HEALTH_FILLS = new WeakMap<Scene, StandardMaterial[]>();
function healthFill(scene: Scene, band: number): StandardMaterial {
  let fills = HEALTH_FILLS.get(scene);
  if (!fills) HEALTH_FILLS.set(scene, (fills = []));
  if (fills[band]) return fills[band];
  const k = band / (HEALTH_BANDS - 1); // 0 full … 1 all but gone
  const shade = (full: [number, number, number], low: [number, number, number]) =>
    `rgb(${full.map((c, i) => Math.round(c + (low[i] - c) * k)).join(",")})`;
  const texture = new DynamicTexture(`enemy-label-bar-fill-${band}-tex`, { width: 8, height: 32 }, scene, true);
  texture.hasAlpha = true;
  const ctx = texture.getContext() as unknown as CanvasRenderingContext2D;
  const w = 8;
  const h = 32;
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, shade([255, 106, 85], [150, 30, 26]));
  g.addColorStop(0.22, shade([226, 56, 44], [118, 14, 12]));
  g.addColorStop(0.6, shade([176, 26, 22], [84, 6, 6]));
  g.addColorStop(1, shade([110, 12, 11], [46, 2, 3]));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = `rgba(255, 235, 220, ${0.35 - 0.2 * k})`;
  ctx.fillRect(0, h * 0.12, w, h * 0.14); // (a thin sheen along its top)
  texture.update();
  const material = new StandardMaterial(`enemy-label-bar-fill-${band}-mat`, scene);
  material.diffuseColor = Color3.Black();
  material.specularColor = Color3.Black();
  material.emissiveTexture = texture;
  material.opacityTexture = texture;
  material.disableLighting = true;
  fills[band] = material;
  return material;
}

function releaseLabel(scene: Scene, key: string) {
  const labels = LABELS.get(scene);
  const have = labels?.get(key);
  if (!have) return;
  if (--have.users > 0) return;
  labels!.delete(key);
  have.material.emissiveTexture?.dispose();
  have.material.dispose();
}

export class Enemy implements Combatant {
  /** How fast it runs after him (m/s): its own run, eased off a little (see CHASE_PACE) — he can kite and get away. */
  private get chaseSpeed(): number {
    return this.config.runSpeed * CHASE_PACE;
  }

  readonly id: string;
  readonly isEnemy = true;
  readonly config: EnemyArchetypeConfig;

  private character: SkeletalCharacter | null = null;
  /** The skinned model comes and goes with the player's distance (see updateCharacterPresence); the enemy itself stays. */
  private characterLoading = false;
  /** When the next model may start building (shared by all — see CHARACTER_LOAD_SPACING_MS). */
  private static nextLoadAt = 0;
  private farSeconds = 0;
  private scene!: Scene;
  private shadows?: ShadowGenerator;
  private spawnedAt = 0;
  private radiusMesh: Mesh | null = null;
  /** Billboarded group holding the health bar and the level badge beside it, so the badge stays beside the bar from any angle. */
  private healthBarRoot: TransformNode | null = null;
  private healthBarBg: Mesh | null = null;
  /** "Level 4" in a rounded badge beside the health bar, and the enemy's type above it. */
  private levelBadge: Mesh | null = null;
  private nameLabel: Mesh | null = null;
  /** The shared label each plane wears now (see sharedLabel), to give back when it changes or the enemy goes. */
  private levelLabelKey = "";
  private nameLabelKey = "";
  private healthBarFill: Mesh | null = null;
  /** The health just lost, a paler strip behind the fill that drains after it — and how full each looks now (they ease, not jump). */
  private healthBarTrail: Mesh | null = null;
  private shownHealth = 1;
  private shownTrail = 1;
  private readonly healthBarWidth = 1.1;
  /** Grows with distance from the player so the bar stays readable far away (see update()). */
  private healthBarScale = 1;
  private currentHealth: number;
  /** Character level — 1-2 above the player's (EnemyManager keeps it in sync). */
  private level: number;
  private stats: Stats;
  private maxHealth: number;
  /** Seconds of running left (cardio). Out of stamina, a chase drops to a walk until it recovers. */
  private stamina: number;
  private exhausted = false;
  /** A mutant has roared at the player (it does once, the first time it sees him close — see updateChase). */
  private roared = false;
  /** Since its last blow landed on the player (s). */
  private sinceLanded = Infinity; // set by the first flinch (see takeDamage)
  /** How many quarters of its health it has flinched at so far — it flinches on the first hit and again each time another 25% is gone. */
  /** The flinch it's in (see FLINCHES). */
  private flinchKind: keyof typeof FLINCHES = "first";
  private position: Vector3;
  private facingYaw = 0;
  private state: EnemyState = "idle";
  private stateTimer = 0;
  /** Set when the player hits this enemy: it chases until the player is PROVOKED_LEASH away, ignoring its usual limits. */
  private provoked = false;
  /** How far away the player has to get before a provoked enemy gives up (longer in the Battle Area — see provoke). */
  private leash = PROVOKED_LEASH;
  /** A Survival round's foe: back at him quicker after each blow (their turns still come one by one — see mayStrike). */
  swarm = false;
  private timeSinceLastHit = 999;
  /** Speech bubbles (null if the game has none). */
  private readonly barker: Barker | null;
  private chatterTimer = 0;
  /** How long this enemy's spotting taunt lasts. */
  private spotTauntSeconds = SPOT_TAUNT_MAX_SECONDS;
  private home: { x: number; z: number };
  /** How fast it walks home while wandering (a gang keeps to its slowest member's pace) — its own walk speed if not set. */
  private wanderSpeed: number | null = null;
  /** Slowed (a frost weapon's hits): how long for, and to what share of its pace. */
  private slowRemaining = 0;
  private slowFactor = 1;
  /** Walking along behind a moving gang: keeps its stride going even when it's caught up with its place for a moment (else it stopped and started every few steps). */
  private following = false;
  private readonly spawnHome: { x: number; z: number };
  private chaseOrigin: { x: number; z: number };
  private attackCooldownTimer = 0;
  private attackDamageWindowOpen = false;
  private attackHasHitPlayer = false;
  private deathElapsed = 0;
  private disposed = false;
  private clock = 0;
  /** Its pace now (m/s) — eased toward what it's going at (see moveToward); and when it last moved (its clock). */
  private pace = 0;
  private movedAt = -1;
  /** How long it's been trying to walk and getting nowhere (s), where it was as last frame began, and that frame's length. */
  /** When the kit's current looping clip began. */
  private kitClipAt = -9;
  private blockedFor = 0;
  private prevSpot = new Vector3();
  private prevDt = 0;
  // ---- a mutant's leap ----
  private leapCooldown = LEAP_FIRST;
  private leapFrom = new Vector3();
  private leapTo: Vector3 | null = null;
  private leapLanded = false;
  /** Come down from a leap (EnemyManager shakes the ground and hurts the player if he's in it — see consumeLanding). */
  private landed: Vector3 | null = null;
  // ---- a mage's ----
  /** Its shield: how much it can still catch, and whether it's broken (refilling, not to be raised till whole). */
  private shield = 0;
  private shieldBroken = false;
  /** When (its clock) a shot last came at it — it raises its shield while they keep coming. */
  private lastShotAt = -Infinity;
  /** Its shield, up or coming down (state "shield"). */
  private shieldPhase: "up" | "down" = "up";
  /** Its strafe: which way (1 right, -1 left) and how much longer; then a moment standing (see updateMage). */
  private strafeSide = 1;
  /** When its strafe last turned round on something in the way (a second turn soon after: it stops instead — see updateMageChase). */
  private strafeTurnedAt = -9;
  /** Whether it's within its casting range / backing off from him — each left only a little past its line, so it doesn't dither on it. */
  private inCastRange = false;
  private backingOff = false;
  /** When its current looping clip began (see setAnimation). */
  private lastAnimationAt = -9;
  private strafeLeft = 0;
  private standLeft = MAGE_STAND_SECONDS;
  /** A mage's strafe: how much it closes in (+) or falls back (−) as it goes sideways. */
  private strafeAdvance = 0;

  /**
   * Its own way of fighting — set once, at random, so no two come at him alike (not a boss's or a mutant's: theirs is their own):
   * its pace; whether it comes in from one side (`flank`) or weaving (`weave`); how long it waits between blows (`patience`); whether it
   * circles him while it waits its turn; how often it steps back after a blow; whether it stops a moment to size him up; and a mage's
   * distance, and how often it casts twice running.
   */
  private readonly temper = {
    pace: 0.85 + Math.random() * 0.3,
    flank: Math.random() < 0.5 ? (Math.random() < 0.5 ? -1 : 1) * (0.4 + Math.random() * 0.6) : 0,
    weave: Math.random() < 0.5 ? 0.4 + Math.random() * 0.9 : 0,
    weaveRate: 0.6 + Math.random() * 0.9,
    patience: 0.75 + Math.random() * 0.7,
    circles: Math.random() < 0.55,
    backs: Math.random() * 0.45,
    hesitates: Math.random() < 0.35,
    range: 0.65 + Math.random() * 0.35,
    doubles: Math.random() * 0.35,
  };
  private circleSide = Math.random() < 0.5 ? -1 : 1;
  private circleSwap = 1 + Math.random() * 2;
  private backoffLeft = 0;
  private hesitated = false;
  private hesitateLeft = 0;

  /** Whether it fights its own way (see temper) — every foe but a boss, a mutant or a sorcerer. */
  private get varied(): boolean {
    return !this.config.mutant && !this.boss && !this.sorcery;
  }

  /** Where it heads for, closing on him: off to its side of him as it comes (flanking), weaving — straight in once it's near. */
  private approachPoint(playerPos: Vector3, playerDistance: number): { x: number; z: number } {
    if (!this.varied || playerDistance < this.reach * 1.6) return { x: playerPos.x, z: playerPos.z };
    const dx = this.position.x - playerPos.x;
    const dz = this.position.z - playerPos.z;
    const d = Math.hypot(dx, dz) || 1;
    let lateral = this.temper.flank * Math.min(5, d * 0.45);
    lateral += this.temper.weave * Math.sin(this.clock * this.temper.weaveRate * Math.PI * 2) * Math.min(1, d / 8);
    return { x: playerPos.x + (-dz / d) * lateral, z: playerPos.z + (dx / d) * lateral };
  }

  /** A blow (or a cast) done: how long till its next — its own patience, a little different each time. */
  private nextCooldown(base: number): number {
    const swarming = this.swarm ? SWARM_COOLDOWN : 1;
    return (this.varied ? base * this.temper.patience * (0.8 + Math.random() * 0.5) : base) * swarming;
  }
  /** Its cast has let go: EnemyManager throws the orb (see consumeCast). */
  private castReady = false;
  private handOrb: TransformNode | null = null;
  private handNode: TransformNode | null = null;
  private handOf: SkeletalCharacter | null = null;
  /** The weapon in its hand (config.weapon), while its model's in. */
  private heldWeapon: WeaponHandle | null = null;
  private bubble: Mesh | null = null;
  private bubbleGlow = 0;
  private shieldBarBg: Mesh | null = null;
  private shieldBarFill: Mesh | null = null;
  private shieldBarMat: StandardMaterial | null = null;
  /** Set false only once the death collapse+fade has fully finished — EnemyManager uses this to know when it's safe to actually remove/despawn this instance (spec section 22, step 10). */
  despawnReady = false;
  /**
   * A guard of the capital, while the crown's not yet against him (EnemyManager's city knights): it stands its post or walks its round
   * and leaves him be — until he strikes it (then it fights like any other).
   */
  peaceful = false;
  /** Which way it faces standing at its post (null: no post — it just stands where it stops). */
  postYaw: number | null = null;
  /** A mutant has given its roar at MUTANT_RAGE_AT (see "stagger"). */
  private raged = false;
  /** It ran (see fleeWhenLow) and is out of the fight: EnemyManager lets it go — it isn't dead, it got away. */
  fled = false;
  /** Breaks off and runs once its health falls to this share of its most (0: fights to the death), saying `fleeLine` as it goes. */
  private fleeAt = 0;
  private fleeLine = "";
  private readonly speechBubbles: SpeechBubbles | null;
  /** A sorcerer's fighting (King Doobie): his spells, his floating, his guard — see Sorcery. */
  readonly sorcery: Sorcery | null = null;
  /** Never below this share of its health (a fight the story ends before it's won — King Doobie's). */
  healthFloor = 0;
  /** On the player's side (a story fight's allies — see EnemyManager): fights the other foes, can't be hit by him, no bar over it. */
  allied = false;
  /** Where its big bar reads empty (a story boss's: the share of health where the story takes over) — the bar's drawn from there up. */
  barFloor = 0;
  /**
   * Multiplayer, on a game that isn't the host's: this foe only shows what the host's says it's doing (set each snapshot — see
   * EnemyManager.applyPuppets). No mind of its own: it goes where it's told, plays what it's told, and dies only when the host says so.
   */
  puppet: { x: number; y: number; z: number; yaw: number; state: string; hp: number; maxHp: number } | null = null;
  private puppetState = "";
  /** Its pace × this (a story chase he's meant to be able to outrun). */
  paceFactor = 1;
  private sorceryClip: NinjaAnimation | null = null;

  constructor(scene: Scene, id: string, config: EnemyArchetypeConfig, spawnPos: { x: number; z: number }, level: number, shadows?: ShadowGenerator, speech?: SpeechBubbles) {
    this.id = id;
    this.speechBubbles = speech ?? null;
    this.barker = speech && config.voice ? new Barker(speech, `enemy-${id}`, config.voice, () => this.speechAnchor(), 0.12) : null;
    this.config = config;
    this.level = level;
    this.stats = statsForLevel(level);
    this.maxHealth = this.computeMaxHealth();
    this.currentHealth = this.maxHealth;
    this.stamina = sprintSecondsForCardio(this.stats.cardio);
    this.home = { ...spawnPos };
    this.spawnHome = { ...spawnPos };
    this.chaseOrigin = { ...spawnPos };
    const groundY = sampleGroundHeight(spawnPos.x, spawnPos.z);
    this.position = new Vector3(spawnPos.x, groundY, spawnPos.z);

    // Spec section 13: this enemy's own attack radius is normally
    // hidden, and only becomes visible while the player has this
    // specific enemy locked on — see setRadiusVisible, driven each frame
    // from PlayerController's own getLockedTargetId(). Built once here
    // (not created/destroyed on every lock/unlock) and just toggled.
    this.radiusMesh = MeshBuilder.CreateDisc(`enemy-radius-${id}`, { radius: config.meleeRadius, tessellation: 24 }, scene);
    this.radiusMesh.rotation.x = Math.PI / 2;
    this.radiusMesh.isPickable = false;
    this.radiusMesh.isVisible = false;
    const radiusMat = new StandardMaterial(`enemy-radius-mat-${id}`, scene);
    radiusMat.diffuseColor = new Color3(0.95, 0.75, 0.15);
    radiusMat.emissiveColor = new Color3(0.6, 0.45, 0.05);
    radiusMat.alpha = 0.16;
    radiusMat.backFaceCulling = false;
    this.radiusMesh.material = radiusMat;
    this.radiusMesh.position = this.position.clone();

    // A floating health bar with the enemy's level in a round badge beside
    // it. All three parts hang off one billboarded node (always facing the
    // camera), so the badge stays beside the bar from any angle. The fill
    // drains from the right as health drops. Hidden by default;
    // setHealthBarVisible controls it (see GameEngine.updateCombat).
    this.healthBarRoot = new TransformNode(`enemy-hpbar-${id}`, scene);
    this.healthBarRoot.billboardMode = Mesh.BILLBOARDMODE_ALL;
    this.healthBarRoot.setEnabled(false);

    // The bar in the game's own look (2026-11-27, the user: more modern, more in keeping, still red): a dark glass frame with a thin
    // gold rim and rounded ends, the health a deep crimson with a soft sheen along its top, what's just been lost a warm pale ember
    // behind it. Shared by every enemy (see sharedLabel) — drawn once.
    this.healthBarBg = MeshBuilder.CreatePlane(`enemy-hpbar-bg-${id}`, { width: this.healthBarWidth + 0.09, height: 0.15 }, scene);
    this.healthBarBg.parent = this.healthBarRoot;
    this.healthBarBg.isPickable = false;
    this.healthBarBg.material = sharedLabel(scene, "bar|frame", { width: 320, height: 44 }, (ctx, w, h) => {
      const r = h / 2 - 3;
      const round = (x: number, y: number, ww: number, hh: number, rr: number) => {
        ctx.beginPath();
        ctx.moveTo(x + rr, y);
        ctx.arcTo(x + ww, y, x + ww, y + hh, rr);
        ctx.arcTo(x + ww, y + hh, x, y + hh, rr);
        ctx.arcTo(x, y + hh, x, y, rr);
        ctx.arcTo(x, y, x + ww, y, rr);
        ctx.closePath();
      };
      round(3, 3, w - 6, h - 6, r);
      const glass = ctx.createLinearGradient(0, 0, 0, h);
      glass.addColorStop(0, "rgba(34, 22, 18, 0.88)");
      glass.addColorStop(1, "rgba(12, 7, 6, 0.92)");
      ctx.fillStyle = glass;
      ctx.fill();
      ctx.lineWidth = 3;
      const rim = ctx.createLinearGradient(0, 0, 0, h);
      rim.addColorStop(0, "#e6c77a");
      rim.addColorStop(1, "#8a6a2c");
      ctx.strokeStyle = rim;
      ctx.stroke();
    });
    this.healthBarBg.renderingGroupId = 0;

    this.healthBarTrail = MeshBuilder.CreatePlane(`enemy-hpbar-trail-${id}`, { width: this.healthBarWidth, height: 0.062 }, scene);
    this.healthBarTrail.parent = this.healthBarRoot;
    this.healthBarTrail.position.z = -0.001;
    this.healthBarTrail.isPickable = false;
    this.healthBarTrail.material = sharedLabel(scene, "bar|trail", { width: 8, height: 32 }, (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      // What a blow just took: white, a moment before it drains away (the user, 2026-11-28 — it was a brown that read as dark).
      g.addColorStop(0, "#ffffff");
      g.addColorStop(1, "#e6e2de");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    });

    this.healthBarFill = MeshBuilder.CreatePlane(`enemy-hpbar-fill-${id}`, { width: this.healthBarWidth, height: 0.062 }, scene);
    this.healthBarFill.parent = this.healthBarRoot;
    this.healthBarFill.position.z = -0.002; // just in front of the background (the camera sees the plane's -Z side)
    this.healthBarFill.isPickable = false;
    this.healthBarFill.material = healthFill(scene, 0);
    // (Drawn strictly frame, then the white of what was lost, then the health over it — 1 mm apart they fought in the depth buffer, and the
    // white could cover the whole bar: the user, 2026-11-28.)
    this.healthBarBg!.alphaIndex = 0;
    this.healthBarTrail.alphaIndex = 1;
    this.healthBarFill.alphaIndex = 2;
    this.healthBarFill.position.z = -0.004;
    (this.healthBarTrail.material as StandardMaterial).disableDepthWrite = true;

    const levelLabel = this.createLabel(scene, `enemy-level-${id}`, LEVEL_BADGE_SIZE);
    this.levelBadge = levelLabel.mesh;
    this.levelBadge.position.set(-this.healthBarWidth / 2 - LEVEL_BADGE_SIZE.width / 2 - 0.02, 0.005, -0.003);
    this.drawLevelBadge();

    const nameLabel = this.createLabel(scene, `enemy-name-${id}`, NAME_LABEL_SIZE);
    this.nameLabel = nameLabel.mesh;
    this.nameLabel.position.set(0, 0.19, -0.002); // just above the bar
    this.drawNameLabel();

    if (config.sorcerer) this.sorcery = new Sorcery(scene, this.sorceryHost(), config.sorcerer === true ? "doobie" : config.sorcerer);
    if (config.kit) this.kit = config.kit === "stoner" ? new StonerKit(this.kitHost()) : new ArcherKit(this.kitHost());

    // A mage's shield: its own slim blue bar under the health bar.
    if (config.mage) {
      this.shield = this.shieldMax;
      this.shieldBarBg = MeshBuilder.CreatePlane(`enemy-shieldbar-bg-${id}`, { width: this.healthBarWidth + 0.04, height: 0.07 }, scene);
      this.shieldBarBg.parent = this.healthBarRoot;
      this.shieldBarBg.position.y = -0.115;
      this.shieldBarBg.isPickable = false;
      this.shieldBarBg.material = this.healthBarBg.material; // (the bar's own frame, shared)
      this.shieldBarFill = MeshBuilder.CreatePlane(`enemy-shieldbar-fill-${id}`, { width: this.healthBarWidth, height: 0.04 }, scene);
      this.shieldBarFill.parent = this.healthBarRoot;
      this.shieldBarFill.position.set(0, -0.115, -0.002);
      this.shieldBarFill.isPickable = false;
      this.shieldBarMat = new StandardMaterial(`enemy-shieldbar-mat-${id}`, scene);
      this.shieldBarMat.diffuseColor = Color3.Black();
      this.shieldBarMat.emissiveColor = SHIELD_COLOUR;
      this.shieldBarMat.disableLighting = true;
      this.shieldBarFill.material = this.shieldBarMat;
    }

    // Keep the bars crisp: the scene's glow layer would otherwise bloom
    // their emissive colors into large blurry smears at a distance.
    scene.effectLayers
      ?.filter((layer): layer is GlowLayer => layer instanceof GlowLayer)
      .forEach((glow) => {
        glow.addExcludedMesh(this.healthBarBg!);
        glow.addExcludedMesh(this.healthBarFill!);
        glow.addExcludedMesh(this.healthBarTrail!);
        glow.addExcludedMesh(this.levelBadge!);
        glow.addExcludedMesh(this.nameLabel!);
        if (this.shieldBarBg) glow.addExcludedMesh(this.shieldBarBg);
        if (this.shieldBarFill) glow.addExcludedMesh(this.shieldBarFill);
      });

    this.scene = scene;
    this.shadows = shadows;
    this.spawnedAt = performance.now();
    // The model itself loads once the player comes near (see updateCharacterPresence) — most enemies spend their life far out in the wilds.
  }

  // ---- Combatant ----
  isDead(): boolean {
    return this.state === "death";
  }
  isInvulnerable(): boolean {
    return this.state === "death" || this.state === "flee" || !!this.sorcery?.invulnerable;
  }

  /** What Sorcery moves, plays and hits through. */
  // ---------- A kit's fight (the Stoners', the archers' — see EnemyKits) ----------

  private kit: EnemyKit | null = null;
  private kitClip: NinjaAnimation | null = null;
  private shots: { kind: ShotKind; from: Vector3; to: Vector3; damage: number }[] = [];
  private dashTrail: ParticleSystem | null = null;
  private props = new Map<string, TransformNode>();
  private holdingNow: "bow" | "knife" | null = null;

  /** The shots its kit has let go this frame (EnemyManager throws them). */
  consumeShots(): { kind: ShotKind; from: Vector3; to: Vector3; damage: number }[] {
    if (!this.shots.length) return NONE;
    const out = this.shots;
    this.shots = [];
    return out;
  }

  /** Lurking where it is, out of a fight (an archer in the bushes): the roaming leaves it be. */
  get lurking(): boolean {
    return !!this.kit?.lurking;
  }

  private kitHost(): KitHost {
    const cfg = this.config;
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- (read live by the getters below)
    const enemy = this;
    return {
      position: this.position,
      facing: () => this.facingYaw,
      face: (toward, dt) => this.faceToward(new Vector3(toward.x, 0, toward.z), dt),
      moveTo: (target, speed, dt, instant) => {
        const x = this.position.x;
        const z = this.position.z;
        this.moveToward(target, speed, dt, instant);
        return Math.hypot(this.position.x - x, this.position.z - z) > speed * dt * 0.2;
      },
      play: (clip, loop, pace = 1) => {
        if (!this.character) return;
        if (loop && this.kitClip === clip) return;
        // (A loop just begun holds a moment before another loop replaces it — see setAnimation's LOOP_HOLD_SECONDS.)
        if (loop && this.kitClip && this.clock - this.kitClipAt < LOOP_HOLD_SECONDS) return;
        this.kitClip = loop ? clip : null;
        this.kitClipAt = this.clock;
        if (!loop && (clip === "stonerPunch" || clip === "stonerSlam")) this.handCharge = (this.character.getAnimationDuration(clip) || 1) / pace;
        this.lastAnimation = null;
        this.character.play(clip, loop, undefined, pace);
      },
      clipSeconds: (clip) => this.character?.getAnimationDuration(clip) || 1,
      hasClip: (clip) => !!this.character?.isAnimationLoaded(clip),
      feetOnGround: (on) => {
        if (this.character && this.character.groundFeet !== on) this.character.groundFeet = on;
      },
      place: (at, height) => {
        this.position.set(at.x, sampleGroundHeight(at.x, at.z, this.position.y) + height, at.z);
        if (this.character) {
          this.character.position = this.position;
          this.character.groundFeet = height <= 0.05;
        }
      },
      warnCircle: (at, radius, seconds) => this.warnings.push({ kind: "circle", at: new Vector3(at.x, 0, at.z), radius, seconds }),
      hand: (side) => this.character?.getHandNode(side)?.getAbsolutePosition().clone() ?? null,
      foot: (side) => this.character?.getFootNode(side)?.getAbsolutePosition().clone() ?? null,
      rootPath: (clip) => this.character?.rootPath(clip) ?? null,
      coneHit: (radius, half, damage) => this.impacts.push({ at: this.position.clone(), radius, damage, cone: { yaw: this.facingYaw, half } }),
      slash: (from, to, damage) => this.foeMoves.push({ kind: "slash", from: from.clone(), to: to.clone(), damage }),
      guard: () => this.raiseGuard(),
      damage: () => this.getAttackDamage(),
      shoot: (kind, from, to, damage) => this.shots.push({ kind, from: new Vector3(from.x, from.y, from.z), to: new Vector3(to.x, to.y, to.z), damage }),
      impact: (at, radius, damage) => this.impacts.push({ at: new Vector3(at.x, at.y, at.z), radius, damage }),
      groundShock: (at, radius) => {
        this.landed = new Vector3(at.x, at.y, at.z);
        this.slamRing = radius;
        this.softLanding = true;
      },
      warnCone: (radius, seconds) => this.warnings.push({ kind: "cone", at: this.position.clone(), yaw: this.facingYaw, radius, seconds }),
      trail: (on) => this.dashTrailOn(on),
      holding: (what) => this.holdProp(what),
      inCover: () => {
        const { x, z } = this.position;
        return forestDensity(x, z) > 0.2 || hamletAt(x, z, 60) !== null || townAt(x, z, 60) !== null;
      },
      walkSpeed: cfg.walkSpeed,
      runSpeed: cfg.runSpeed,
      sight: cfg.detectionRadius,
      // (Provoked — a Survival round's foes are, from the moment they're there — its leash is the provoking one: before, a Stoner or
      // an archer gave up on him at its usual chase distance and stood about till he came near.)
      get leash() {
        return enemy.provoked ? Math.max(cfg.chaseRadius, enemy.leash) : cfg.chaseRadius;
      },
      get hunting() {
        return enemy.provoked;
      },
      giveUp: () => this.setState("return"),
    };
  }

  /** A Stoner's dash: a trail of its blue magic streaming off it while it goes. */
  private dashTrailOn(on: boolean) {
    if (!this.dashTrail) {
      const dot = new DynamicTexture(`stoner-trail-tex-${this.id}`, 32, this.scene, false);
      const ctx = dot.getContext() as CanvasRenderingContext2D;
      const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
      g.addColorStop(0, "rgba(255,255,255,1)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 32, 32);
      dot.update();
      const ps = new ParticleSystem(`stoner-trail-${this.id}`, 160, this.scene);
      ps.particleTexture = dot;
      ps.emitter = this.position;
      ps.minEmitBox = new Vector3(-0.3, 0.2, -0.3);
      ps.maxEmitBox = new Vector3(0.3, 1.7, 0.3);
      ps.color1 = new Color4(0.55, 0.92, 1, 0.9);
      ps.color2 = new Color4(0.15, 0.5, 1, 0.75);
      ps.colorDead = new Color4(0.05, 0.15, 0.6, 0);
      ps.minSize = 0.25;
      ps.maxSize = 0.6;
      ps.minLifeTime = 0.35;
      ps.maxLifeTime = 0.7;
      ps.emitRate = 0;
      ps.blendMode = ParticleSystem.BLENDMODE_ADD;
      ps.minEmitPower = 0;
      ps.maxEmitPower = 0.2;
      ps.start();
      this.dashTrail = ps;
    }
    this.dashTrail.emitRate = on ? 320 : 0;
  }

  /** A Stoner's hands, lit with its magic: how long yet they blaze (a punch or slam being thrown), and their light and flames. */
  private handCharge = 0;
  private handLights: { glow: Mesh; flames: ParticleSystem; at: Vector3 }[] | null = null;
  private handLevel = 0;

  /** A Stoner's fists lit up: a glow and blue fire round each — faint while it fights, blazing as it throws a punch or a slam. */
  private updateHandGlow(dt: number) {
    this.handCharge = Math.max(0, this.handCharge - dt);
    const fighting = this.state === "chase" || this.state === "attack" || this.state === "alert";
    const want = this.isDead() || !this.character ? 0 : this.handCharge > 0 ? 1 : fighting ? 0.35 : 0;
    this.handLevel += (want - this.handLevel) * Math.min(1, dt * 10);
    if (this.handLevel < 0.02 && !this.handLights) return;
    if (!this.handLights) {
      const mat = new StandardMaterial(`stoner-hand-glow-${this.id}`, this.scene);
      mat.diffuseColor = Color3.Black();
      mat.specularColor = Color3.Black();
      mat.emissiveColor = new Color3(0.35, 0.85, 1.3);
      mat.disableLighting = true;
      mat.disableDepthWrite = true;
      mat.alphaMode = 1;
      mat.opacityTexture = statusDot(this.scene);
      this.handLights = (["left", "right"] as const).map((side) => {
        const glow = MeshBuilder.CreatePlane(`stoner-hand-${side}-${this.id}`, { size: 1 }, this.scene);
        glow.billboardMode = Mesh.BILLBOARDMODE_ALL;
        glow.material = mat;
        glow.isPickable = false;
        const at = new Vector3();
        const flames = new ParticleSystem(`stoner-hand-fire-${side}-${this.id}`, 90, this.scene);
        flames.particleTexture = statusDot(this.scene);
        flames.emitter = at;
        flames.minEmitBox = new Vector3(-0.08, -0.08, -0.08);
        flames.maxEmitBox = new Vector3(0.08, 0.08, 0.08);
        flames.direction1 = new Vector3(-0.4, 0.8, -0.4);
        flames.direction2 = new Vector3(0.4, 1.6, 0.4);
        flames.minEmitPower = 0.4;
        flames.maxEmitPower = 1.2;
        flames.minSize = 0.12;
        flames.maxSize = 0.32;
        flames.minLifeTime = 0.15;
        flames.maxLifeTime = 0.35;
        flames.color1 = new Color4(0.7, 0.96, 1, 0.95);
        flames.color2 = new Color4(0.2, 0.6, 1, 0.8);
        flames.colorDead = new Color4(0.05, 0.15, 0.7, 0);
        flames.blendMode = ParticleSystem.BLENDMODE_ADD;
        flames.emitRate = 0;
        flames.start();
        return { glow, flames, at };
      });
    }
    for (const [i, side] of (["left", "right"] as const).entries()) {
      const light = this.handLights[i];
      const hand = this.character?.getHandNode(side);
      const on = this.handLevel > 0.02 && !!hand;
      light.glow.setEnabled(on);
      light.flames.emitRate = on ? 140 * this.handLevel : 0;
      if (!on || !hand) continue;
      light.at.copyFrom(hand.getAbsolutePosition());
      light.glow.position.copyFrom(light.at);
      light.glow.scaling.setAll((0.45 + 0.75 * this.handLevel) * this.sizeScale * (1 + 0.12 * Math.sin(this.clock * 28 + i)));
      light.glow.visibility = Math.min(1, this.handLevel * 1.4);
    }
  }

  /**
   * Its bow or knife kept at its own size in the world, whatever the hand's scale is now: worked out once, as it was taken in hand, a
   * bow taken up while the body was squashed (landing) or not yet at its size stayed that much too big for good.
   */
  private keepPropsTrue() {
    const hand = this.character?.getHandNode("left");
    if (!hand) return;
    const k = 1 / (Math.abs(hand.absoluteScaling.x) || 1);
    for (const holder of this.props.values()) {
      if (!holder.isEnabled() || Math.abs(holder.scaling.x - k) < 1e-3) continue;
      holder.scaling.setAll(k);
      holder.position.copyFrom(LEFT_HAND_GRIP_OFFSET).scaleInPlace(k);
    }
  }

  /** An archer's hands: its bow in its left (drawn from), or its knife in its right — the other put away. */
  private holdProp(what: "bow" | "knife") {
    this.holdingNow = what;
    if (!this.character) return;
    for (const [name, node] of this.props) node.setEnabled(name === (what === "bow" ? "archerBow" : "archerKnife"));
    const file = what === "bow" ? "archerBow" : "archerKnife";
    if (this.props.has(file)) return;
    // (Both in its left: the bow it draws from, and the knife it stabs with — as the archer's own clips have them.)
    const hand = this.character.getHandNode("left");
    if (!hand) return;
    const holder = new TransformNode(`${file}-${this.id}`, this.scene);
    this.props.set(file, holder);
    hand.computeWorldMatrix(true);
    const k = 1 / (Math.abs(hand.absoluteScaling.x) || 1);
    holder.parent = hand;
    holder.scaling.setAll(k);
    holder.position.copyFrom(LEFT_HAND_GRIP_OFFSET).scaleInPlace(k);
    holder.rotationQuaternion = LEFT_FIST_GRIP.clone();
    void SceneLoader.ImportMeshAsync("", WEAPONS_FOLDER, `${file}.glb`, this.scene).then((r) => {
      if (this.disposed || holder.isDisposed()) {
        r.meshes.forEach((m) => m.dispose());
        return;
      }
      for (const m of r.meshes) {
        if (!m.parent) m.parent = holder;
        m.isPickable = false;
      }
      holder.setEnabled(this.holdingNow === what);
    });
  }

  private sorceryHost(): import("./Sorcery").SorceryHost {
    return {
      position: this.position,
      facing: () => this.facingYaw,
      face: (toward, dt) => this.faceToward(toward, dt),
      moveTo: (target, speed, dt) => {
        const x = this.position.x;
        const z = this.position.z;
        this.moveToward(target, speed, dt);
        return Math.hypot(this.position.x - x, this.position.z - z) > speed * dt * 0.2;
      },
      play: (clip, loop, pace = 1) => {
        if (!this.character) return;
        // (A loop already playing is left to play on; a one-shot always starts afresh.)
        if (loop && this.sorceryClip === clip) return;
        this.sorceryClip = loop ? clip : null;
        this.lastAnimation = null;
        this.character.play(clip, loop, undefined, pace);
      },
      playUpper: (clip, pace) => {
        this.character?.playUpperBody(clip, pace);
      },
      clipSeconds: (clip) => this.character?.getAnimationDuration(clip) ?? 0,
      hands: () => (["left", "right"] as const).map((side) => this.character?.getHandNode(side)?.getAbsolutePosition() ?? null),
      damage: () => this.getAttackDamage(),
      impact: (at, radius, damage, slow) => this.impacts.push({ at: at.clone(), radius, damage, slow }),
      healthShare: () => this.currentHealth / this.maxHealth,
      setGrounded: (on) => {
        if (this.character && this.character.groundFeet !== on) this.character.groundFeet = on;
      },
    };
  }
  getPosition(): Vector3 {
    return this.position;
  }
  getCurrentHealth(): number {
    return this.currentHealth;
  }
  getMaxHealth(): number {
    return this.maxHealth;
  }
  getLevel(): number {
    return this.level;
  }
  getDefense(): number {
    return this.stats.defense;
  }
  /** Grown (or shrunk) from its kind's own size — a Survival Challenge's mutants come bigger round by round (see setGrowth). */
  private growth = 1;

  /** Grows it to `factor` × its kind's size: its body, its reach, its leap. Before it's first seen (its model takes it on as it loads). */
  setGrowth(factor: number) {
    this.growth = factor;
    this.radiusMesh?.scaling.setAll(factor);
    if (this.character) this.character.baseScale = this.characterScale;
  }

  /** A mutant's roar, the whole clip spread over `seconds`. (Its roar on first sight is done with, too.) */
  private roar(seconds: number) {
    const roar = (this.config.animations.taunt ?? "mutantRoar") as NinjaAnimation;
    const clip = this.character?.getAnimationDuration(roar) ?? 0;
    this.character?.play(roar, false, undefined, clip > 0 ? clip / seconds : 1);
    this.roared = true;
  }

  /**
   * Shown off as it's met (the Gatekeeper's first sight of him — a cutscene, the fight held meanwhile): its roar, over `seconds`, and
   * once play's back, straight at him.
   */
  introduce(seconds: number) {
    this.roar(seconds);
    this.chaseOrigin = { x: this.position.x, z: this.position.z };
    this.state = "chase";
    this.stateTimer = 0;
  }

  /** Whether its model's in and showing (it loads as he comes near). */
  get shown(): boolean {
    return this.character !== null;
  }

  private flinch(kind: keyof typeof FLINCHES) {
    this.flinchKind = kind;
    this.setState("hitReaction");
  }

  /** Caught by the combo's last blow (its burst, or its dirt): it reels, whatever else — not a mutant, nor one shielding or down. */
  knockFlinch() {
    // (No longer a reel of its own — 2026-11-27, the user: a foe flinches only as each quarter of its health goes (see takeDamage),
    // whatever the blow; the combo's last swing and the air slam still send it flying when they kill it.)
  }

  /** How far its blows reach (its kind's, grown with it). */
  private get reach(): number {
    return this.config.meleeRadius * this.growth;
  }

  /** Its model's scale: its skin's own drawn size, grown. */
  private get characterScale(): number {
    return ((CHARACTER_SKINS[this.config.skin] as CharacterSkinDef).drawScale ?? 1) * this.growth;
  }

  /** How tall it stands against the usual (see Combatant.sizeScale). */
  get sizeScale(): number {
    return (this.config.size ?? 1) * this.growth;
  }

  /** How much a mage's shield can catch, whole. */
  private get shieldMax(): number {
    return this.maxHealth * MAGE_SHIELD_SHARE;
  }

  private caught = false;
  consumeCaught(): boolean {
    const was = this.caught;
    this.caught = false;
    return was;
  }

  /** A shot about to land: a mage with its shield up catches it (wearing the shield down — and breaking it, if it's had all it can take). */
  blockShot(damage: number): boolean {
    if (this.guards && !this.isDead()) return this.guardCatches(damage);
    if (!this.config.mage || this.isDead()) return false;
    this.lastShotAt = this.clock;
    if (this.state !== "shield" || this.shieldPhase !== "up" || this.stateTimer < 0.15) return false;
    this.shield = Math.max(0, this.shield - damage);
    this.bubbleGlow = 1;
    if (this.shield <= 0) {
      this.shieldBroken = true;
      this.lowerShield();
    }
    return true;
  }
  getRewards(): { gold: number; xpMultiplier: number } {
    // A Survival Challenge's foes drop nothing (the challenge pays out at its end instead — see SurvivalMode).
    if (this.noRewards) return { gold: 0, xpMultiplier: 0 };
    return { gold: Math.round(this.config.gold * this.goldMultiplier), xpMultiplier: this.config.xpMultiplier * this.xpBonus };
  }

  /** What beating it would be worth outside a Survival Challenge (what that pays out on, at its end). */
  getBaseRewards(): { gold: number; xpMultiplier: number } {
    return { gold: this.config.gold, xpMultiplier: this.config.xpMultiplier };
  }

  /** A Survival Challenge's foe: no gold, no XP of its own (see getRewards). */
  noRewards = false;
  /** Drops this much more gold than its kind (the tougher gangs round the towns' outskirts). */
  goldMultiplier = 1;
  /** Worth this much more XP than its kind (the gangs on the first road out — see EnemyManager's road gangs). */
  xpBonus = 1;

  private computeMaxHealth(): number {
    return Math.round(maxHealthForEndurance(this.stats.endurance) * this.config.healthMultiplier * (this.boss?.health ?? 1));
  }

  /** Re-levels this enemy (the player leveled up) — stats follow the new level, health keeps the same fraction. */
  setLevel(level: number) {
    if (level === this.level || this.isDead()) return;
    const fraction = this.currentHealth / this.maxHealth;
    this.level = level;
    this.stats = statsForLevel(level);
    const shieldFraction = this.config.mage ? this.shield / this.shieldMax : 0;
    this.maxHealth = this.computeMaxHealth();
    this.currentHealth = Math.max(1, Math.round(this.maxHealth * fraction));
    this.shield = shieldFraction * this.shieldMax;
    this.updateHealthBarFill();
    this.drawLevelBadge();
  }
  /**
   * Brought into a fight by its pack, or the whole Battle Area rallying (see EnemyManager): goes after the player as if it had been
   * hit itself — unless it's already at it — and keeps after him till he's `leash` away.
   */
  provoke(leash = PROVOKED_LEASH) {
    if (this.isDead()) return;
    this.leash = Math.max(this.leash, leash);
    if (this.provoked) return;
    const unengaged = this.state === "idle" || this.state === "wander" || this.state === "return" || this.state === "alert";
    if (!unengaged) return;
    this.provoked = true;
    this.chaseOrigin = { x: this.position.x, z: this.position.z };
    this.setState("chase");
  }
  /** A story foe who won't die here (Sir Bobby in Hashbury): beaten down to `share` of its health, it shouts `line` and runs for it. */
  fleeWhenLow(share: number, line: string) {
    this.fleeAt = share;
    this.fleeLine = line;
  }

  receiveDamage(amount: number): number {
    if (this.state === "flee") return 0;
    // (A puppet's health is the host's: the blow's shown — and sent there — but nothing's taken here.)
    if (this.puppet) {
      if (this.state === "death") return 0;
      if (amount > 0) this.feelHit();
      return amount;
    }
    this.peaceful = false; // struck: whatever it was, it fights now
    if (this.guardCatches(amount)) {
      this.caught = true;
      return 0; // (its guard's up, and it came from in front)
    }
    const before = this.currentHealth;
    // (A sorcerer's armour of power: every blow on him counts for only a share of what it would on anyone else.)
    if (this.sorcery) amount *= SORCERER_ARMOUR;
    this.currentHealth = Math.max(this.maxHealth * this.healthFloor, this.currentHealth - amount);
    if (this.sorcery) {
      // A sorcerer takes it without flinching or turning (he's fighting already): his shield's the only answer.
      const dealt = before - this.currentHealth;
      if (dealt > 0) this.feelHit();
      this.sorcery.struck();
      this.provoked = true;
      this.timeSinceLastHit = 0;
      this.updateHealthBarFill();
      if (this.currentHealth <= 0) this.setState("death");
      return dealt;
    }
    if (this.fleeAt > 0 && this.currentHealth <= this.maxHealth * this.fleeAt) {
      // Beaten — but it gets away: never below a sliver, out of the fight, off at a run.
      this.currentHealth = Math.max(1, this.currentHealth);
      this.updateHealthBarFill();
      this.setState("flee");
      this.setHealthBarVisible(false);
      this.speechBubbles?.say(`enemy-${this.id}-flee`, () => this.speechAnchor(), this.fleeLine, { seconds: FLEE_SECONDS, heightAbove: 0.3 });
      return before - this.currentHealth;
    }
    const actual = before - this.currentHealth;
    if (this.currentHealth > 0 && actual > 0) this.feelHit();
    this.timeSinceLastHit = 0; // "only taunt... when they haven't been attacked in 3 seconds" — see updateChase's own taunt roll
    this.updateHealthBarFill();
    // A mage shot at (see blockShot — the shot that's just landed): no flinch — up with its shield at once, if it can (not mid-cast).
    const shot = this.config.mage && this.lastShotAt === this.clock && this.state !== "attack" && this.state !== "shield" && this.state !== "death";
    if (shot && this.currentHealth > 0 && this.canShield()) {
      if (!this.provoked) this.barker?.bark("provoked", 1, true);
      this.provoked = true;
      this.chaseOrigin = { x: this.position.x, z: this.position.z };
      this.setState("shield");
      return actual;
    }
    if (this.currentHealth <= 0) {
      this.setState("death"); // spec section 21: ATTACK -> DEATH pre-empts everything, including any in-progress hit reaction
    } else {
      const unengaged = this.state === "idle" || this.state === "wander" || this.state === "return";
      if (unengaged && !this.provoked) this.barker?.bark("provoked", 1, true);
      else this.barker?.bark("hurt", 0.35);
      this.provoked = true;
      // Hit while not engaged (idle, walking home, spotting): go straight after the player (a quarter of it gone, it reels first — below).
      if (unengaged || this.state === "alert") {
        this.chaseOrigin = { x: this.position.x, z: this.position.z };
        this.setState("chase");
      }
    }
    // A mutant shrugs off blows — but the first time MUTANT_RAGE_AT of its health is gone, it stops and roars (see "stagger").
    if (this.config.mutant && !this.raged && this.currentHealth > 0 && this.state !== "leap" && 1 - this.currentHealth / this.maxHealth >= MUTANT_RAGE_AT) {
      this.raged = true;
      this.setState("stagger");
    }
    // Each quarter of its health gone, it reels — always, before anything else it might do (see below).
    const quarters = (health: number) => Math.floor((1 - health / this.maxHealth) * 4 + 1e-6);
    const reels = this.currentHealth > 0 && actual > 0 && quarters(this.currentHealth) > quarters(before) && !this.config.mutant && this.state !== "shield";
    // Now and then, struck, it gets its guard up at once (rather than reel) — and the next ones meet the shield.
    if (!reels && this.currentHealth > 0 && actual > 0 && Math.random() < GUARD_AFTER_HIT && this.raiseGuard()) return actual;
    // (A mutant never flinches otherwise — see EnemyArchetypeConfig.mutant.)
    if (this.currentHealth > 0 && !this.config.mutant && this.state !== "shield") {
      // Flinches (a hit reaction that interrupts its attack) each time another quarter of its health is gone — at 75 %, 50 % and 25 %
      // — whatever the blow (2026-11-27, the user); in between, hits don't stop it, so it can fight back. Down to nothing, it dies.
      if (reels) this.flinch("first");
    }
    return actual;
  }

  private setState(next: EnemyState) {
    if (next !== "chase") {
      this.kit?.interrupt();
      this.kitClip = null;
    }
    // Note on the STATE_PRIORITY check that used to sit here: it looked
    // like a real guard but never actually returned early, so it did
    // nothing. Investigated adding a real return — but every call site
    // in this class is inside update()'s own switch(this.state), which
    // already means only the current state's own logic can ever call
    // this in the first place (other cases simply don't run when
    // this.state doesn't match them). A real priority check would have
    // incorrectly blocked legitimate downward transitions too — attack
    // finishing and calling setState("chase"), hitReaction finishing
    // and calling setState("chase"/"wander") — since those go from a
    // higher-priority state to a lower one on purpose. So the dead
    // check is removed entirely rather than "fixed": it wasn't actually
    // protecting anything real, given the switch structure itself
    // already prevents the scenario it described.
    if (this.state === "death") return; // death is terminal; nothing un-sets it
    this.state = next;
    this.stateTimer = 0;
    // Several states start a one-shot clip directly with character.play()
    // (point, the attack swing, headHit, death) without going through
    // setAnimation, so lastAnimation can still name whatever looping clip
    // was playing before. Without this reset, the next state's
    // setAnimation("idle"/"running") would be skipped as "already
    // playing" and the enemy would freeze on the one-shot's last frame —
    // e.g. arms out at the end of a punch, which reads as a T-pose.
    this.lastAnimation = null;
    if (next === "attack") {
      this.swing = null; // a fresh swing (see updateAttack)
      this.castThrown = false;
      this.swooshed = false;
      this.telegraphed = false;
      this.attackDamageWindowOpen = false;
      this.attackHasHitPlayer = false;
      this.barker?.bark("attacking", 0.3);
    }
    if (next === "alert") {
      // Spotted: the wrist-tapping taunt and a line — or, for the kinds that don't talk, just a turn toward the player.
      if (this.config.mutant) this.roared = true;
      if (this.config.spotTaunt) {
        // (A mutant's roar is its own, and it gives it the whole of it before it charges.)
        const taunt = (this.config.animations.taunt ?? "taunt") as NinjaAnimation;
        const speed = this.config.mutant ? MUTANT_ROAR_SPEED : SPOT_TAUNT_SPEED;
        const clip = this.character?.getAnimationDuration(taunt) ?? 0;
        this.spotTauntSeconds = clip > 0 ? Math.min(this.config.mutant ? MUTANT_ROAR_MAX_SECONDS : SPOT_TAUNT_MAX_SECONDS, clip / speed) : 1;
        this.character?.play(taunt, false, undefined, speed);
      } else {
        this.spotTauntSeconds = SPOT_TURN_SECONDS;
        this.character?.play(this.idleClip);
      }
      this.barker?.bark("spotted", 1, true);
    }
    if (next === "stagger") {
      // Its roar, the whole of it over MUTANT_RAGE_SECONDS — then (see the update) straight back at him.
      this.attackDamageWindowOpen = false;
      this.roar(MUTANT_RAGE_SECONDS);
      this.barker?.bark("provoked", 1, true);
    }
    if (next === "chase") this.chatterTimer = CHASE_CHATTER_MIN * 0.6;
    if (next === "death") {
      this.barker?.bark("defeated", 0.5, true);
      // The killing blow lands: a beat's catch (the body all but freezes), a bright flash over it, and it's thrown back off the blow
      // as it falls (see updateDeath) — and EnemyManager puffs the dust up round it (consumeFall).
      const away = new Vector3(this.position.x - this.lastPlayer.x, 0, this.position.z - this.lastPlayer.z);
      this.knockback = away.lengthSquared() > 1e-4 ? away.normalize() : new Vector3(-Math.sin(this.facingYaw), 0, -Math.cos(this.facingYaw));
      this.fell = true;
      this.killFlash();
      this.handOrb?.setEnabled(false); // (a mage's magic goes out with it)
      this.bubble?.setEnabled(false);
      this.castReady = false;
      // Felled by a great blow (see strikeSignal's heavyBlow): turned to face it and thrown back through the air — the clip's own flight, the
      // body following it over the ground (see updateDeath).
      this.flyBack = isHeavyBlow() && !this.config.mutant && (this.character?.getAnimationDuration("flyingBackDeath") ?? 0) > 0;
      if (this.flyBack && this.character) {
        this.faceToward(this.lastPlayer, 1);
        this.flyTravelled = 0;
        this.character.play("flyingBackDeath", false, undefined, FLY_BACK_PACE);
      } else {
        this.character?.play(this.config.animations.death as NinjaAnimation, false);
        this.character?.hitPause(KILL_PAUSE_MS, 0.08);
      }
      if (this.character) this.character.groundFeet = false; // lying down: its feet aren't what it stands on
    }
    if (next === "hitReaction") {
      // Only entered on a flinch (see takeDamage).
      this.castReady = false;
      this.character?.play((this.config.animations.hit ?? "headHit") as NinjaAnimation, false, undefined, FLINCHES[this.flinchKind].pace);
    }
    if (next === "guard") {
      this.guardHeld = false;
      this.attackDamageWindowOpen = false;
      this.castReady = false;
      const block = this.config.animations.block;
      this.character?.play((block ?? "swordBlockRaise") as NinjaAnimation, !!block, undefined, block ? 1 : 2.2);
    }
    if (next === "shield") {
      this.shieldPhase = "up";
      this.character?.play(this.config.animations.shieldUp as NinjaAnimation, false, undefined, SHIELD_UP_PACE); // (held on its last frame)
    }
    if (next === "leap") {
      this.leapFrom.copyFrom(this.position);
      this.leapTo = null;
      this.leapLanded = false;
      this.character?.play(this.config.animations.leap as NinjaAnimation, false, undefined, this.config.hop?.pace ?? LEAP_PACE);
    }
    if (next === "snap") {
      this.snapped = false;
      this.snapWarned = false;
      this.castReady = false;
      this.character?.play("mageFireball", false, undefined, SNAP_PACE);
    }
    if (next === "chase" && this.config.mage) {
      this.strafeLeft = 0;
      this.standLeft = MAGE_STAND_SECONDS;
    }
  }

  /**
   * A puppet's frame (see `puppet`): eased to where the host has it, turned its way, its health the host's, and its clips from the
   * state the host's in — an attack's swing, a flinch, a leap, its death. True: it's dead (nothing more to do this frame).
   */
  private updatePuppet(dt: number, playerPos: Vector3, playerDistance: number): boolean {
    const p = this.puppet!;
    if (this.state === "death") {
      this.updateDeath(dt);
      this.character?.update(dt);
      return true;
    }
    const k = Math.min(1, dt * 12);
    const moved = Math.hypot(p.x - this.position.x, p.z - this.position.z);
    this.position.set(this.position.x + (p.x - this.position.x) * k, this.position.y + (p.y - this.position.y) * k, this.position.z + (p.z - this.position.z) * k);
    if (this.character) this.character.position = this.position;
    let turn = p.yaw - this.facingYaw;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    this.facingYaw += turn * k;
    this.character?.setFacing(this.facingYaw);
    if (p.maxHp > 0 && (p.hp !== this.currentHealth || p.maxHp !== this.maxHealth)) {
      this.maxHealth = p.maxHp;
      this.currentHealth = Math.max(1, p.hp); // (it dies only when the host says so)
      this.updateHealthBarFill();
    }
    // A sorcerer's spells shown on this side too (their blows are the host's to land — see EnemyManager).
    if (this.sorcery) {
      this.sorcery.update(dt, playerPos, playerDistance);
      return false;
    }
    if (p.state !== this.puppetState) {
      this.puppetState = p.state;
      const st = p.state as EnemyState;
      if (st === "attack") {
        const clips = this.config.animations.attacks ?? [this.config.animations.attack];
        this.lastAnimation = null;
        this.character?.play(clips[Math.floor(Math.random() * clips.length)] as NinjaAnimation, false, undefined, this.config.attackRate);
        this.state = "attack";
      } else if (st === "hitReaction" || st === "alert" || st === "stagger" || st === "leap" || st === "shield") {
        this.state = this.state === st ? this.state : "idle";
        this.setState(st);
      } else this.state = st;
    }
    // Moving: its walk or run, by how fast the host has it going; still: its idle.
    if (this.state !== "attack" && this.state !== "hitReaction" && this.state !== "alert" && this.state !== "stagger" && this.state !== "leap" && this.state !== "shield") {
      const speed = moved / Math.max(0.016, dt);
      if (speed > 0.6 || moved > 0.15) this.setAnimation(this.getWalkAnimation());
      else this.setAnimation(this.idleClip);
    }
    return false;
  }

  /** A puppet's death, when the host says so: it falls as any foe does. */
  puppetDie() {
    if (this.state === "death") return;
    this.currentHealth = 0;
    this.updateHealthBarFill();
    this.setState("death");
  }

  /** Seconds since this enemy last took damage (large if never). */
  getTimeSinceLastHit(): number {
    return this.timeSinceLastHit;
  }

  /** Which way it faces (atan2(dx, dz)). */
  getFacingYaw(): number {
    return this.facingYaw;
  }

  getState(): EnemyState {
    return this.state;
  }

  setRadiusVisible(visible: boolean) {
    if (this.radiusMesh) this.radiusMesh.isVisible = visible && this.shownBeforeScene === null;
  }

  /** Driven from GameEngine each frame — spec follow-up: "should also show when in their attacking radius, not just when locking on" (both conditions are checked by the caller; this just applies whatever the caller already decided). */
  /**
   * Out of sight through a cutscene: nobody's updated then, and whoever was walking or running stood frozen mid-stride in the
   * background of the scene. (Whether it was showing before, to show it again after.)
   */
  setSceneHidden(hidden: boolean) {
    if (hidden === (this.shownBeforeScene !== null)) return;
    if (hidden) {
      this.shownBeforeScene = this.character?.isActive() ?? false;
      this.character?.setActive(false);
      this.healthBarRoot?.setEnabled(false);
      if (this.radiusMesh) this.radiusMesh.isVisible = false;
      this.handOrb?.setEnabled(false);
      this.bubble?.setEnabled(false);
      this.frostFx?.stop();
      this.emberFx?.stop();
    } else {
      if (this.shownBeforeScene) this.character?.setActive(true);
      this.shownBeforeScene = null;
    }
  }
  private shownBeforeScene: boolean | null = null;

  setHealthBarVisible(visible: boolean) {
    if (this.shownBeforeScene !== null) visible = false;
    this.healthBarRoot?.setEnabled(visible && !this.allied);
  }

  /** A text plane on the health-bar group; what it shows is a shared label (see sharedLabel), worn by every enemy showing the same. */
  private createLabel(scene: Scene, name: string, size: { width: number; height: number }) {
    const mesh = MeshBuilder.CreatePlane(name, size, scene);
    mesh.parent = this.healthBarRoot;
    mesh.isPickable = false;
    return { mesh };
  }

  /** Its level on a small dark shield with a gold rim, a touch of red in it, at the bar's left end. */
  private drawLevelBadge() {
    if (!this.levelBadge) return;
    const text = String(this.level);
    const key = `level2|${text}`;
    if (key === this.levelLabelKey) return;
    this.levelBadge.material = sharedLabel(this.levelBadge.getScene(), key, LEVEL_BADGE_PX, (ctx, w, h) => {
      // A heater shield: flat top with rounded shoulders, curving down to a point.
      const m = 5;
      ctx.beginPath();
      ctx.moveTo(m + 8, m);
      ctx.lineTo(w - m - 8, m);
      ctx.quadraticCurveTo(w - m, m, w - m, m + 8);
      ctx.lineTo(w - m, h * 0.5);
      ctx.quadraticCurveTo(w - m, h * 0.82, w / 2, h - m);
      ctx.quadraticCurveTo(m, h * 0.82, m, h * 0.5);
      ctx.lineTo(m, m + 8);
      ctx.quadraticCurveTo(m, m, m + 8, m);
      ctx.closePath();
      const face = ctx.createLinearGradient(0, 0, 0, h);
      face.addColorStop(0, "#5a1612");
      face.addColorStop(1, "#230807");
      ctx.fillStyle = face;
      ctx.fill();
      ctx.lineWidth = 4;
      const rim = ctx.createLinearGradient(0, 0, 0, h);
      rim.addColorStop(0, "#f0d48a");
      rim.addColorStop(1, "#9a7330");
      ctx.strokeStyle = rim;
      ctx.stroke();
      ctx.font = `700 ${text.length > 2 ? 34 : 42}px Georgia, "Times New Roman", serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 5;
      ctx.lineJoin = "round";
      ctx.strokeStyle = "rgba(20, 4, 3, 0.9)";
      ctx.strokeText(text, w / 2, h * 0.46);
      ctx.fillStyle = "#f6dc9a";
      ctx.fillText(text, w / 2, h * 0.46);
    });
    if (this.levelLabelKey) releaseLabel(this.levelBadge.getScene(), this.levelLabelKey);
    this.levelLabelKey = key;
  }

  /** The enemy's type ("Leonard", "James", ...) above the health bar — in the game's serif, warm ivory with a dark edge, spaced out. */
  private drawNameLabel() {
    if (!this.nameLabel) return;
    const text = this.config.displayName;
    const key = `name2|${text}`;
    if (key === this.nameLabelKey) return;
    this.nameLabel.material = sharedLabel(this.nameLabel.getScene(), key, NAME_LABEL_PX, (ctx, w, h) => {
      ctx.font = `600 34px Georgia, "Times New Roman", serif`;
      (ctx as unknown as { letterSpacing: string }).letterSpacing = "3px";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 7;
      ctx.lineJoin = "round";
      ctx.strokeStyle = "rgba(24, 6, 4, 0.82)";
      ctx.strokeText(text, w / 2, h / 2 + 2);
      const g = ctx.createLinearGradient(0, h * 0.2, 0, h * 0.8);
      g.addColorStop(0, "#fbe9d2");
      g.addColorStop(1, "#e7b29a");
      ctx.fillStyle = g;
      ctx.fillText(text, w / 2, h / 2 + 2);
    });
    if (this.nameLabelKey) releaseLabel(this.nameLabel.getScene(), this.nameLabelKey);
    this.nameLabelKey = key;
  }

  private updateHealthBarFill() {
    // (The bars ease to the new health in easeHealthBar, every frame.)
  }

  /** A mutant's bar, for the HUD's big one (see GameEngine.getMutantBar): its health and the paler strip of what's just gone (eased, 0..1), and whether it's roared at MUTANT_RAGE_AT yet. */
  get bigBar(): { name: string; level: number; health: number; trail: number; rageAt: number; raged: boolean } {
    const rageAt = this.sorcery ? RAGE_AT : 1 - MUTANT_RAGE_AT;
    // (Scaled so it's empty just where the fight ends — at 0, or where the story takes over.)
    const k = (v: number) => Math.max(0, Math.min(1, (v - this.barFloor) / (1 - this.barFloor)));
    return {
      name: this.boss?.name ?? this.config.displayName,
      level: this.level,
      health: this.isDead() ? 0 : k(this.shownHealth),
      trail: k(this.shownTrail),
      rageAt: k(rageAt),
      raged: this.sorcery ? this.currentHealth / this.maxHealth <= RAGE_AT : this.raged,
    };
  }

  /** Whether its bar's the HUD's big one (a mutant's, a sorcerer's): over a giant's head, or a boss's, a little bar won't do. */
  get hasBigBar(): boolean {
    return !!this.config.mutant || !!this.sorcery;
  }

  /** The bar drains smoothly to the health left — quickly — and the paler strip of what was lost follows it down a moment later. */
  private easeHealthBar(dt: number) {
    if (!this.healthBarFill || !this.healthBarTrail) return;
    const frac = Math.max(0, this.currentHealth / this.maxHealth);
    this.shownHealth += (frac - this.shownHealth) * Math.min(1, dt * 14);
    if (this.shownHealth < frac) this.shownHealth = frac; // healing shows at once
    const trailRate = this.timeSinceLastHit > 0.45 ? 4 : 0;
    this.shownTrail = Math.max(this.shownHealth, this.shownTrail + (this.shownHealth - this.shownTrail) * Math.min(1, dt * trailRate));
    // Each drains from the right: shrinks, and slides left by half of what's gone.
    const place = (bar: Mesh, f: number) => {
      bar.scaling.x = Math.max(0.0001, f);
      bar.position.x = (-(1 - f) * this.healthBarWidth) / 2;
    };
    place(this.healthBarFill, this.shownHealth);
    // Darker red the less it has left.
    const band = Math.min(HEALTH_BANDS - 1, Math.floor((1 - this.shownHealth) * HEALTH_BANDS));
    const fill = healthFill(this.healthBarFill.getScene(), band);
    if (this.healthBarFill.material !== fill) this.healthBarFill.material = fill;
    place(this.healthBarTrail, this.shownTrail);
  }

  /** Relocates this enemy's wander "home" (e.g. toward a city entry point at night) without moving it there instantly — it still has to walk, via its own ordinary wander/chase movement, same as always. */
  setHome(pos: { x: number; z: number }) {
    this.home = pos;
  }

  /** The pace it wanders at (null: its own walking speed) — see EnemyManager's roaming gangs. */
  setWanderSpeed(speed: number | null) {
    this.wanderSpeed = speed;
  }

  /** Whether it's walking along behind a moving gang (see `following`). */
  setFollowing(following: boolean) {
    this.following = following;
  }

  /** Reverts to this enemy's original spawn location — called at dawn for any enemy whose home was relocated into the city overnight. */
  resetHomeToSpawn() {
    this.home = { ...this.spawnHome };
  }

  /**
   * Advances this enemy one frame. playerPos/playerCombatant are only
   * used for detection/chase/attack distance checks — actual damage
   * application happens through CombatManager, called by EnemyManager
   * once this method reports its attack damage window is open (see
   * consumeAttackWindow below), keeping this class focused on state/
   * movement rather than owning the damage path itself (spec section 39
   * — Damage System is its own module).
   */
  /** Stamina refills (over ~3s from empty) whenever the enemy isn't running a chase; exhaustion ends at 60%. */
  private recoverStamina(dt: number) {
    const max = sprintSecondsForCardio(this.stats.cardio);
    const runningNow = this.state === "chase" && !this.exhausted;
    if (!runningNow) this.stamina = Math.min(max, this.stamina + (max / 3) * dt);
    if (this.exhausted && this.stamina >= max * 0.6) this.exhausted = false;
  }

  update(dt: number, playerPos: Vector3, playerDistance: number) {
    if (this.disposed) return;
    try {
      this.updateInner(dt, playerPos, playerDistance);
    } finally {
      this.showPending();
    }
  }

  /** Waiting to be seen till it's in what it's really doing (see the character's load). */
  private pendingAppear = false;
  private showPending() {
    if (!this.pendingAppear || this.disposed || !this.character) return;
    this.pendingAppear = false;
    this.character.appearIn(this.lastAnimation ?? this.idleClip);
  }

  private updateInner(dt: number, playerPos: Vector3, playerDistance: number) {
    this.lastPlayer.copyFrom(playerPos);
    this.stateTimer += dt;
    this.recoverStamina(dt);
    if (this.attackCooldownTimer > 0) this.attackCooldownTimer -= dt;
    if (this.guardCooldown > 0) this.guardCooldown -= dt;
    if (this.slowRemaining > 0) this.slowRemaining -= dt;
    if (this.burnRemaining > 0) this.burnRemaining -= dt;
    if (this.electricRemaining > 0) this.electricRemaining -= dt;
    this.timeSinceLastHit += dt;
    this.sinceLanded += dt;
    // Did it try to walk last frame (moveToward) and get nowhere — pressed against a wall, a fence, the water's edge? Then it stands
    // rather than running on the spot (see setAnimation).
    const tried = this.movedAt === this.clock && this.prevDt > 0;
    const movedLast = Math.hypot(this.position.x - this.prevSpot.x, this.position.z - this.prevSpot.z);
    this.blockedFor = tried && movedLast / this.prevDt < BLOCKED_SPEED ? this.blockedFor + this.prevDt : 0;
    this.prevSpot.set(this.position.x, 0, this.position.z);
    this.prevDt = dt;
    this.clock += dt;
    if (this.clock - this.movedAt > 0.1) this.pace = Math.max(0, this.pace - this.pace * Math.min(1, dt * ENEMY_DECELERATION)); // standing: its way back to a standstill
    if (this.leapCooldown > 0) this.leapCooldown -= dt;
    if (this.snapCooldown > 0) this.snapCooldown -= dt;
    if (this.warpCooldown > 0) this.warpCooldown -= dt;
    if (this.config.mage) this.refillShield(dt);
    this.barker?.update(dt);
    this.updateStatusLook(dt);

    // Held fast (frozen in ice, stunned): nothing it does — its clip stopped where it was — till it's let go.
    const held = this.heldRemaining > 0 && !this.isDead() && !this.puppet;
    if (this.heldRemaining > 0) this.heldRemaining -= dt;
    this.updateHeldLook(held);
    if (held) this.character?.setFrozen(true);
    else if (this.wasHeld) {
      this.character?.setFrozen(false);
      if (this.state === "hitReaction" || this.state === "attack") this.setState("chase");
    }
    this.wasHeld = held;
    if (held) {
      // (Nothing — see above.)
    } else if (this.updateMoved(dt)) {
      // (Moved by magic: its clip — see magicMove.)
    } else if (this.puppet) {
      if (this.updatePuppet(dt, playerPos, playerDistance)) return;
    }
    // A sorcerer fights his own way (see Sorcery) — till he's down.
    else if (this.sorcery && this.state !== "death") this.sorcery.update(dt, playerPos, playerDistance);
    else
      switch (this.state) {
        case "death":
          this.updateDeath(dt);
          // (Its clips still step on — without it, the fall's cross-fade never came in and the body stood on in its last pose.)
          this.character?.update(dt);
          return; // death overrides all movement/animation logic below — nothing else runs once dead
        case "idle":
        case "wander":
          this.updateWander(dt);
          if (this.peaceful) break; // (a city guard: he's one of them still)
          if (this.tryAttack(playerPos, playerDistance)) break; // already inside its melee circle: strike right away
          if (playerDistance <= this.config.detectionRadius) this.setState("alert");
          break;
        case "alert":
          this.faceToward(playerPos, dt);
          if (this.tryAttack(playerPos, playerDistance)) break;
          if (this.stateTimer >= this.spotTauntSeconds) {
            this.chaseOrigin = { x: this.position.x, z: this.position.z };
            this.setState("chase");
          }
          break;
        case "chase":
          if (this.kit) this.kit.update(dt, playerPos, playerDistance);
          else if (this.config.mage) this.updateMage(dt, playerPos, playerDistance);
          else this.updateChase(dt, playerPos, playerDistance);
          break;
        case "attack":
          this.updateAttack(playerPos, playerDistance, dt);
          break;
        case "shield":
          this.updateShield(playerPos, dt);
          break;
        case "guard":
          this.updateGuard(playerPos, dt);
          break;
        case "leap":
          this.updateLeap(dt, playerPos, playerDistance);
          break;
        case "snap":
          this.updateSnap(dt, playerPos);
          break;
        case "slam":
          this.updateSlam(playerPos);
          break;
        case "charge":
          this.updateCharge(dt, playerPos);
          break;
        case "hitReaction":
          if (this.stateTimer >= FLINCHES[this.flinchKind].seconds) {
            if (this.provoked || playerDistance <= this.config.detectionRadius) this.chaseOrigin = { x: this.position.x, z: this.position.z };
            this.setState(this.provoked || playerDistance <= this.config.detectionRadius ? "chase" : "wander");
          }
          break;
        case "return":
          this.updateReturn(dt);
          break;
        case "stagger":
          // Roaring (see setState); then back at him, at once.
          if (this.stateTimer >= MUTANT_RAGE_SECONDS) {
            this.chaseOrigin = { x: this.position.x, z: this.position.z };
            this.setState("chase");
          }
          break;
        case "flee": {
          // Straight away from him at a run; out of sight soon after.
          const dx = this.position.x - playerPos.x;
          const dz = this.position.z - playerPos.z;
          const d = Math.max(0.01, Math.hypot(dx, dz));
          this.moveToward({ x: this.position.x + (dx / d) * 6, z: this.position.z + (dz / d) * 6 }, this.chaseSpeed * 1.15, dt);
          this.setAnimation(this.getWalkAnimation());
          if (this.stateTimer >= FLEE_SECONDS) this.fled = true;
          break;
        }
      }

    if (this.radiusMesh) {
      this.radiusMesh.position.x = this.position.x;
      this.radiusMesh.position.z = this.position.z;
      this.radiusMesh.position.y = this.position.y + 0.03;
    }
    if (this.hasBigBar) this.easeHealthBar(dt); // (its bar's the HUD's big one, shown or not — see bigBar)
    if (this.healthBarRoot?.isEnabled()) {
      if (!this.hasBigBar) this.easeHealthBar(dt);
      // Constant-ish on-screen size: 1x up close, growing with distance (capped).
      const scale = HEALTH_BAR_SIZE * Math.min(4, Math.max(1, playerDistance / 10));
      if (Math.abs(scale - this.healthBarScale) > 0.01) {
        this.healthBarScale = scale;
        this.healthBarRoot.scaling.setAll(scale);
      }
      const barY = this.position.y + 2.25 * this.sizeScale + 0.1 * scale; // above the head, rising a little as the bar grows
      this.healthBarRoot.position.set(this.position.x, barY, this.position.z);
    }
    // Far away (and not engaged): hidden and not animated — costs nothing until the player comes near.
    const active = playerDistance < ENEMY_ACTIVE_RADIUS || (this.state !== "idle" && this.state !== "wander");
    if (this.config.archmage) this.updateHover(dt);
    this.updateCharacterPresence(active, dt, playerDistance);
    this.character?.setActive(active);
    if (this.lastAnimation === "bigSwordWalk") this.character?.play("bigSwordWalk", true, undefined, this.gaitPace("bigSwordWalk"));
    if (active) this.character?.update(dt);
    if (this.config.mage) this.updateMageLook(dt, active && playerDistance < 70);
    if (!this.isDead()) this.watchForStrikes(playerDistance);
    this.updateGuardLook(dt);
    if (this.config.kit === "stoner") this.updateHandGlow(dt);
    if (this.props.size) this.keepPropsTrue();
  }

  /**
   * Loads the skinned model when the enemy becomes relevant, and frees it
   * again after a while out of range — a hidden character still holds its
   * whole skeleton and clips (over a megabyte each), and most of the
   * population waits far out in the wilds.
   */
  private updateCharacterPresence(active: boolean, dt: number, playerDistance: number) {
    if (active) {
      this.farSeconds = 0;
      if (!this.character && !this.characterLoading) {
        const now = performance.now();
        if (now < Enemy.nextLoadAt && playerDistance > CHARACTER_LOAD_URGENT) return; // (its turn soon)
        Enemy.nextLoadAt = now + CHARACTER_LOAD_SPACING_MS;
        this.loadCharacter();
      }
      return;
    }
    this.farSeconds += dt;
    if (this.character && this.farSeconds > CHARACTER_UNLOAD_SECONDS) {
      this.heldWeapon?.dispose();
      this.heldWeapon = null;
      for (const prop of this.props.values()) prop.dispose(); // (an archer's bow and knife go with its model)
      this.props.clear();
      disposeCharacterLater(this.scene, this.character); // (in turn, not all at once — see characterBudget)
      this.character = null;
      this.lastAnimation = null;
    }
  }

  /** Its model's in memory, and whether it's being drawn (not hidden far off) — for the performance overlay. */
  get modelLoaded(): boolean {
    return !!this.character;
  }
  get modelShown(): boolean {
    return !!this.character?.root.isEnabled();
  }
  /** Frames saved up while far off and calm (see EnemyManager: it's only looked at every so often out there). */
  farDt = 0;

  private loadCharacter() {
    this.characterLoading = true;
    const config = this.config;
    SkeletalCharacter.create(
      this.scene,
      `enemy-${this.id}`,
      [
        "idle",
        config.animations.walk,
        config.animations.run,
        config.animations.attack,
        config.animations.injuredRun,
        config.animations.death,
        config.animations.spawn,
        ...(config.spotTaunt ? [config.animations.taunt ?? "taunt"] : []),
        ...(config.animations.attacks ?? []),
        ...(config.mutant ? [] : ["flyingBackDeath" as NinjaAnimation]),
        // (Its guard — see Enemy's guard: its own block, or the player's raise, hold and lower.)
        ...(!config.mage && !config.mutant && !config.sorcerer ? (config.animations.block ? [config.animations.block] : ["swordBlockRaise", "swordBlockHold", "swordBlockLower"]) : []),
        ...[config.animations.idle, config.animations.strafeLeft, config.animations.strafeRight, config.animations.shieldUp, config.animations.shieldDown, config.animations.leap].filter(
          (clip): clip is string => !!clip,
        ),
        config.animations.hit ?? "headHit", // without it the hit reaction silently never plays
        ...(config.kit ? KIT_CLIPS[config.kit] : []),
        ...(config.archmage ? ["mageFireball"] : []),
      ] as NinjaAnimation[],
      config.skin,
      undefined,
      true, // (shown once it's in what it's really doing — see below)
    )
      .then((character) => {
        character.groundFeet = true; // feet on the ground, even on a slope (see SkeletalCharacter.groundFeet)
        character.crossFades = true; // (one clip easing into the next, never a cut)
        if (config.kit === "archer") window.setTimeout(() => this.holdProp(this.holdingNow ?? "bow"), 0); // (its bow, once its hands are there)
        // Its weapon, gripped in its right fist (going wherever the hand goes, through every swing).
        if (config.weapon) {
          this.heldWeapon?.dispose();
          const hand = character.getHandNode("right");
          if (hand) {
            this.heldWeapon = createWeapon(this.scene, config.weapon, `enemy-${this.id}`);
            gripInHand(this.heldWeapon, hand, Math.abs(character.root.scaling.x));
            this.heldWeapon.root.rotationQuaternion = MELEE_FIST_GRIP.clone();
          }
        }
        if (this.growth !== 1) {
          character.baseScale = this.characterScale;
          character.root.scaling.setAll(this.characterScale);
        }
        this.characterLoading = false;
        if (this.disposed) {
          character.dispose();
          return;
        }
        character.position = this.position;
        character.setFacing(this.facingYaw);
        if (this.shadows) character.addShadowCasters((m) => this.shadows!.addShadowCaster(m));
        this.character = character;
        this.lastAnimation = null;
        // Seen first already in what it's doing — walking, running, standing — and faded in (2026-11-29, the user: no short pose
        // first): shown once its own next update has chosen its clip (see update's end). A Survival round's foe: its entrance clip.
        if (this.state === "death") {
          character.groundFeet = false;
          character.appearIn(config.animations.death as NinjaAnimation, false);
        } else if (this.id.startsWith("survival-") && performance.now() - this.spawnedAt < 3000) {
          character.appearIn(config.animations.spawn as NinjaAnimation, false);
          character.play(config.animations.spawn as NinjaAnimation, false, () => {
            if (!this.disposed && this.character === character) character.play(this.idleClip);
          });
        } else {
          this.pendingAppear = true;
          // (Never left unseen: shown in whatever it's in by then, if no update came — far off, a puppet.)
          window.setTimeout(() => this.showPending(), 500);
        }
      })
      .catch((err) => {
        this.characterLoading = false;
        console.warn(`Enemy "${this.id}" character failed to load:`, err);
      });
  }

  private updateWander(dt: number) {
    // Walks to its home whenever that's moved — EnemyManager moves it: a roaming gang's next spot out in the wilds, a plug's
    // way into the city at night and back out at dawn — and otherwise stands about.
    const away = Math.hypot(this.home.x - this.position.x, this.home.z - this.position.z);
    const pace = this.wanderSpeed ?? this.config.walkSpeed;
    // Lurking (an archer in the bushes): crouched where it is.
    const pose = this.kit?.idlePose;
    if (pose && !this.following && away <= 1) {
      if (this.lastAnimation !== pose.clip) {
        this.lastAnimation = pose.clip;
        this.character?.play(pose.clip, true, undefined, pose.pace);
      }
      return;
    }
    if (this.following) {
      // Behind the gang: always striding, a touch slower once it's at its place so it doesn't overrun it.
      if (away > 0.2) this.moveToward(this.home, away < 1.2 ? pace * 0.8 : pace, dt);
      this.setAnimation(this.getWalkAnimation());
    } else if (away > 1) {
      this.moveToward(this.home, pace, dt);
      this.setAnimation(this.getWalkAnimation());
    } else {
      // At its post: turned the way it keeps watch.
      if (this.postYaw !== null) this.faceToward(new Vector3(this.position.x + Math.sin(this.postYaw), 0, this.position.z + Math.cos(this.postYaw)), dt);
      this.setAnimation(this.idleClip);
    }
  }

  /** Its standing-about clip (a mage's own stance; everyone else's the shared idle). */
  private get idleClip(): NinjaAnimation {
    return this.config.animations.idle as NinjaAnimation;
  }

  private updateChase(dt: number, playerPos: Vector3, playerDistance: number) {
    // A mutant's first sight of him up close (even one set on him from afar — the Survival Challenge's): it stops and roars first.
    if (this.config.mutant && !this.roared && this.character && playerDistance <= this.config.detectionRadius) {
      this.setState("alert");
      return;
    }
    // A boss: now and then, one of its moves (see bossMove).
    if (this.boss && this.roared && this.character && this.bossMove(dt, playerPos, playerDistance)) return;
    // A Kusher well off from him: up and over at him, the same great jump.
    const hop = this.config.hop;
    if (hop && !this.boss && this.leapCooldown <= 0 && playerDistance >= hop.nearest && playerDistance <= hop.furthest && this.character?.isAnimationLoaded(this.config.animations.leap as NinjaAnimation)) {
      this.faceToward(playerPos, 1);
      this.setState("leap");
      return;
    }
    // A mutant well off from him (and on its feet a while): it leaps at him.
    if (
      !this.boss &&
      this.config.mutant &&
      this.roared &&
      this.leapCooldown <= 0 &&
      playerDistance >= LEAP_MIN &&
      playerDistance <= LEAP_MAX &&
      this.character?.isAnimationLoaded(this.config.animations.leap as NinjaAnimation)
    ) {
      this.faceToward(playerPos, 1);
      this.setState("leap");
      return;
    }
    // Straight at the player — no stopping to taunt mid-chase — with a
    // line shouted now and then.
    this.chatterTimer -= dt;
    if (this.chatterTimer <= 0) {
      this.chatterTimer = CHASE_CHATTER_MIN + Math.random() * (CHASE_CHATTER_MAX - CHASE_CHATTER_MIN);
      this.barker?.bark("chasing", CHASE_CHATTER_CHANCE);
    }
    const distFromOrigin = Math.hypot(this.position.x - this.chaseOrigin.x, this.position.z - this.chaseOrigin.z);
    // Provoked (the player hit it): only a very long way away ends the
    // chase. Otherwise the usual chase/return limits apply.
    const giveUp = this.provoked ? playerDistance > this.leash : playerDistance > this.config.chaseRadius || distFromOrigin > this.config.returnRadius;
    if (giveUp) {
      this.provoked = false;
      this.leash = PROVOKED_LEASH;
      this.barker?.bark("gaveUp", 0.8);
      this.setState("return");
      return;
    }
    // Stepping back a moment after its blow (some do): facing him, away.
    if (this.varied && this.backoffLeft > 0) {
      this.backoffLeft -= dt;
      const ax = this.position.x - playerPos.x;
      const az = this.position.z - playerPos.z;
      this.step(ax, az, this.config.walkSpeed * this.temper.pace, dt);
      this.faceToward(playerPos, dt * 2);
      this.setAnimation(this.config.animations.walk as NinjaAnimation);
      return;
    }
    if (playerDistance <= this.reach && this.attackCooldownTimer <= 0 && this.mayStrike()) {
      this.setState("attack");
      return;
    }
    // Stop short of overlapping the player's own skeleton — spec section
    // 17 — rather than walking into melee range and then attacking as
    // one continuous motion.
    const standoff = this.reach * 0.85;
    if (playerDistance > standoff) {
      // Cardio: running drains stamina; once it's empty the enemy keeps
      // chasing at a walk until it has recovered most of it.
      // A mutant runs only while it's been let be a while — not hurt, and not just landed a blow; otherwise it lumbers on at a walk.
      const running = this.config.mutant ? this.timeSinceLastHit > MUTANT_CALM_SECONDS && this.sinceLanded > MUTANT_CALM_SECONDS * 0.75 : !this.exhausted;
      if (running && !this.config.mutant) {
        this.stamina -= dt;
        if (this.stamina <= 0) {
          this.stamina = 0;
          this.exhausted = true;
        }
      }
      // (Some stop a moment, closing, to size him up — once each time they come at him.)
      if (playerDistance > 14) this.hesitated = false;
      if (this.varied && this.temper.hesitates && !this.hesitated && playerDistance < 10 && playerDistance > this.reach * 1.8) {
        this.hesitated = true;
        this.hesitateLeft = 0.35 + Math.random() * 0.6;
      }
      if (this.hesitateLeft > 0) {
        this.hesitateLeft -= dt;
        this.faceToward(playerPos, dt * 2);
        this.setAnimation(this.idleClip);
        return;
      }
      const pace = this.varied ? this.temper.pace : 1;
      this.moveToward(this.approachPoint(playerPos, playerDistance), (running ? this.chaseSpeed : this.config.walkSpeed) * pace, dt);
      this.setAnimation(running ? this.getWalkAnimation() : (this.config.animations.walk as NinjaAnimation));
    } else if (this.varied && this.temper.circles) {
      // Waiting its turn (or its breath): circling him, now one way, now the other.
      this.circleSwap -= dt;
      if (this.circleSwap <= 0) {
        this.circleSwap = 1 + Math.random() * 2.2;
        this.circleSide = -this.circleSide;
      }
      const tx = playerPos.x - this.position.x;
      const tz = playerPos.z - this.position.z;
      const len = Math.hypot(tx, tz) || 1;
      if (!this.step((tz / len) * this.circleSide, (-tx / len) * this.circleSide, this.config.walkSpeed * 0.55 * this.temper.pace, dt)) this.circleSide = -this.circleSide;
      this.faceToward(playerPos, dt * 3);
      this.setAnimation(this.config.animations.walk as NinjaAnimation);
    } else {
      this.faceToward(playerPos, dt);
      this.setAnimation(this.idleClip);
    }
  }

  /**
   * Whether it may swing now — a crowd takes turns, as zombies do in Call of Duty: no more than MAX_MELEE_ATTACKERS swinging at him at
   * once, and each swing a moment (MELEE_STAGGER) after the last one began; the rest close in and wait their turn. (Mages, mutants and
   * bosses fight on their own terms.) Claims the turn when it says yes.
   */
  private mayStrike(): boolean {
    if (this.config.mage || this.config.mutant || this.boss) return true;
    const now = performance.now();
    for (const e of Enemy.striking) if (e.disposed || e.state !== "attack") Enemy.striking.delete(e);
    // (Those in reach and ready this last moment — a crowd round him when there are MELEE_CROWD or more.)
    Enemy.ready.set(this, now);
    for (const [e, at] of Enemy.ready) if (now - at > 400 || e.disposed) Enemy.ready.delete(e);
    if (Enemy.striking.size >= MAX_MELEE_ATTACKERS || now < Enemy.nextStrikeAt) return false;
    Enemy.striking.add(this);
    const gap = Enemy.ready.size >= MELEE_CROWD ? MELEE_CROWD_STAGGER_MS : MELEE_STAGGER_MS;
    Enemy.nextStrikeAt = now + gap * (0.75 + Math.random() * 0.5);
    return true;
  }
  /** The melee swings at him right now, and when the next may start (shared by all — see mayStrike). */
  private static striking = new Set<Enemy>();
  private static nextStrikeAt = 0;
  /** Who asked for a turn lately (in reach, ready to swing) and when (ms). */
  private static ready = new Map<Enemy, number>();

  /** Starts a swing if the player is inside this enemy's melee circle and it's off cooldown. Returns whether it did. */
  private tryAttack(playerPos: Vector3, playerDistance: number): boolean {
    if (this.kit) return false; // (a kit fights its own way — see EnemyKits)
    if (playerDistance > this.reach || this.attackCooldownTimer > 0 || !this.mayStrike()) return false;
    this.faceToward(playerPos, 1); // turn straight to the player for the swing
    this.setState("attack");
    return true;
  }

  /** This swing's clip and how long it lasts (s) — chosen as it starts (a mutant's from its several). */
  private swing: { clip: NinjaAnimation; seconds: number } | null = null;

  private updateAttack(playerPos: Vector3, playerDistance: number, dt: number) {
    // The swing's start: once, however long the first frame was (it used to wait for a first frame under 0.05 s — at a tablet's or
    // phone's frame rate that never came, and it hit without ever swinging).
    if (!this.swing) {
      const clips = this.config.animations.attacks ?? [this.config.animations.attack];
      const clip = clips[Math.floor(Math.random() * clips.length)] as NinjaAnimation;
      this.swing = { clip, seconds: this.config.animations.attacks ? attackClipSeconds(clip) / this.config.attackRate : this.config.attackSpeed };
      const dx = playerPos.x - this.position.x;
      const dz = playerPos.z - this.position.z;
      if (Math.hypot(dx, dz) > 0.01) {
        this.facingYaw = Math.atan2(dx, dz);
        this.character?.setFacing(this.facingYaw);
      }
      this.character?.play(clip, false, undefined, this.config.attackRate);
      // A mutant's blow: where it'll reach shown on the ground for the moment before it lands (its wind-up) — a flash, not a long tell.
      if (this.config.mutant) {
        const windUp = this.swing.seconds * attackWindow(clip)[0];
        this.warnings.push({ kind: "circle", at: this.position.clone(), radius: this.reach, seconds: Math.max(0.25, windUp) });
      }
    }
    // Facing snaps to the player once, right as the swing starts, then
    // holds for the whole attack — the same "melee snap" the player's
    // own swings use (meleeLockedFacing in PlayerController), rather
    // than continuously re-tracking the player through the entire
    // windup/active/recovery sequence. Per request: enemies should
    // share the same core combat feel as the player, just with their
    // own stats/animations/skin.
    const cfg = this.config;
    const length = this.swing.seconds;
    // (Its blow lands where its clip's does — a mutant's swipe late in its swing, its punch early.)
    const [opens, closes] = attackWindow(this.swing.clip);
    const windUp = length * opens;
    const windowEnd = length * closes;
    if (cfg.mage) {
      // A mage stands to cast: turned on him as it gathers the orb, and lets go of it at its clip's throw (see consumeCast).
      if (this.stateTimer < windUp) this.faceToward(playerPos, dt);
      else if (!this.castThrown) {
        this.castThrown = true;
        this.castReady = true;
      }
      if (this.stateTimer >= length) {
        // (Its own rhythm — and now and then a second cast hard on the first.)
        this.attackCooldownTimer = this.varied && Math.random() < this.temper.doubles ? 0.25 : this.nextCooldown(cfg.attackCooldown);
        this.setState("chase");
      }
      return;
    }
    // The blow's reach flashed on the ground in front of it, just before it lands (not a mutant's: it has its circle).
    if (!this.telegraphed && !cfg.mutant && this.stateTimer >= windUp - Math.min(BLOW_TELL_SECONDS, windUp)) {
      this.telegraphed = true;
      this.warnings.push({ kind: "cone", at: this.position.clone(), yaw: this.facingYaw, radius: this.reach, seconds: Math.min(BLOW_TELL_SECONDS, windUp) + 0.06 });
    }
    if (this.stateTimer >= windUp && !this.swooshed) {
      // The blow coming through: its swoosh in the air (see consumeSwoosh).
      this.swooshed = true;
      this.swooshReady = true;
    }
    if (this.stateTimer < windUp) {
      this.attackDamageWindowOpen = false;
    } else if (this.stateTimer < windowEnd) {
      // Active damage window — EnemyManager reads attackDamageWindowOpen
      // via consumeAttackWindow() and, if the player is genuinely still
      // within range right now, calls CombatManager.applyDamage exactly
      // once for this swing (attackHasHitPlayer guards the "once" part
      // here too, as a second backstop alongside CombatManager's own
      // per-attack-instance tracking).
      // (Not if the player is high in a jump — the swing passes under their feet. playerPos is the player's middle, a metre above their feet.)
      const overHead = playerPos.y - 1 - this.position.y > JUMP_CLEARANCE;
      this.attackDamageWindowOpen = playerDistance <= this.reach && !this.attackHasHitPlayer && !overHead;
    } else {
      this.attackDamageWindowOpen = false;
      if (this.stateTimer >= length) {
        this.attackCooldownTimer = this.nextCooldown(cfg.attackCooldown);
        if (this.varied && Math.random() < this.temper.backs) this.backoffLeft = 0.45 + Math.random() * 0.7;
        this.setState("chase"); // re-evaluate range next frame via chase's own attack-range check, rather than deciding it again here
      }
    }
  }

  /** A mage's cast that's let go this frame: where from (the magic in its hand) — EnemyManager throws the orb. Null otherwise. */
  consumeCast(): Vector3 | null {
    if (!this.castReady) return null;
    this.castReady = false;
    if (this.isDead()) return null;
    return this.handOrb?.isEnabled() ? this.handOrb.position.clone() : this.position.add(new Vector3(0, 1.5, 0));
  }

  /** A blow coming through this frame: where (its chest), which way it faces, how far it reaches and whether it comes down from above. */
  consumeSwoosh(): { at: Vector3; yaw: number; reach: number; overhead: boolean } | null {
    if (!this.swooshReady) return null;
    this.swooshReady = false;
    if (this.isDead() || !this.swing) return null;
    const overhead = this.swing.clip === "meleeAttackDownward";
    return { at: this.position.add(new Vector3(0, 1.15 * this.sizeScale, 0)), yaw: this.facingYaw, reach: this.reach, overhead };
  }
  private swooshed = false;
  private swooshReady = false;
  private telegraphed = false;

  /** A mutant come down from its leap (or a boss's slam) this frame: where — EnemyManager shakes the ground (and hurts the player if he's within `radius`, a leap's landing). */
  consumeLanding(): { at: Vector3; radius: number; slam: boolean; soft: boolean; strength: number } | null {
    const at = this.landed;
    this.landed = null;
    const slam = this.slamRing > 0;
    const radius = slam ? this.slamRing : (this.config.hop?.blast ?? LEAP_BLAST) * this.growth;
    this.slamRing = 0;
    const soft = this.softLanding;
    this.softLanding = false;
    return at && !this.isDead() ? { at, radius, slam, soft, strength: this.config.hop ? 0.55 : 1 } : null;
  }

  private castThrown = false;

  // ---- A mogger's ----
  private snapCooldown = 1;
  private snapped = false;
  private snapWarned = false;
  private warpCooldown = 3;
  private hoverHeight = 0;
  private hoverWanted = false;
  private hoverTimer = 2 + Math.random() * 3;
  private hovering = false;
  private foeMoves: FoeMove[] = [];

  // ---- A mage's fight ----

  /**
   * A mage after the player: coming on (running) till he's in range, then keeping its distance — backing off if he comes close —
   * strafing side to side, standing a moment, casting, and strafing again. Shot at (and its shield up to it), it shields instead.
   */
  private updateMage(dt: number, playerPos: Vector3, playerDistance: number) {
    this.chatterTimer -= dt;
    if (this.chatterTimer <= 0) {
      this.chatterTimer = CHASE_CHATTER_MIN + Math.random() * (CHASE_CHATTER_MAX - CHASE_CHATTER_MIN);
      this.barker?.bark("chasing", CHASE_CHATTER_CHANCE);
    }
    const distFromOrigin = Math.hypot(this.position.x - this.chaseOrigin.x, this.position.z - this.chaseOrigin.z);
    const giveUp = this.provoked ? playerDistance > this.leash : playerDistance > this.config.chaseRadius || distFromOrigin > this.config.returnRadius;
    if (giveUp) {
      this.provoked = false;
      this.leash = PROVOKED_LEASH;
      this.barker?.bark("gaveUp", 0.8);
      this.setState("return");
      return;
    }
    // Being shot at: up with the shield, if it's whole enough (and he's not right on top of it — then a shield's no use).
    const shotAt = this.clock - this.lastShotAt < 0.6;
    if (shotAt && this.canShield() && playerDistance > 3) {
      this.faceToward(playerPos, 1);
      this.setState("shield");
      return;
    }
    // A mogger's own: the snap when he's come near, and its warp — out of his reach, or just to keep him guessing.
    if (this.config.archmage && this.character) {
      if (this.snapCooldown <= 0 && playerDistance <= SNAP_FROM && this.character.isAnimationLoaded("mageFireball")) {
        this.faceToward(playerPos, 1);
        this.setState("snap");
        return;
      }
      if (this.warpCooldown <= 0 && (playerDistance < WARP_WHEN_CLOSE || Math.random() < dt * 0.22)) this.warp(playerPos, playerDistance);
    }
    // (Each keeps to its own distance.)
    const castRange = MAGE_CAST_RANGE * (this.varied ? this.temper.range : 1);
    const outOfRange = playerDistance > castRange + (this.inCastRange ? MAGE_RANGE_SLACK : 0);
    this.inCastRange = !outOfRange;
    if (outOfRange) {
      // Out of range: come on, running (a walk once it's out of breath).
      const running = !this.exhausted;
      if (running) {
        this.stamina -= dt;
        if (this.stamina <= 0) {
          this.stamina = 0;
          this.exhausted = true;
        }
      }
      this.moveToward(this.approachPoint(playerPos, playerDistance), (running ? this.chaseSpeed : this.config.walkSpeed) * this.temper.pace, dt);
      this.setAnimation(running ? this.getWalkAnimation() : (this.config.animations.walk as NinjaAnimation));
      return;
    }
    this.faceToward(playerPos, dt * 2);
    const tx = playerPos.x - this.position.x;
    const tz = playerPos.z - this.position.z;
    const len = Math.hypot(tx, tz) || 1;
    // Its right, with it facing him.
    const rx = tz / len;
    const rz = -tx / len;
    this.backingOff = playerDistance < MAGE_KEEP_OFF + (this.backingOff ? MAGE_RANGE_SLACK * 0.75 : 0);
    if (this.backingOff) {
      // Too close: back off, sidelong.
      const side = this.strafeSide;
      this.step((-tx / len) * 0.75 + rx * side * 0.65, (-tz / len) * 0.75 + rz * side * 0.65, MAGE_STRAFE_SPEED, dt);
      this.setAnimation((side > 0 ? this.config.animations.strafeRight : this.config.animations.strafeLeft) as NinjaAnimation, MAGE_STRAFE_SPEED / MAGE_STRAFE_STRIDE);
      this.faceToward(playerPos, dt * 2);
      if (this.attackCooldownTimer <= 0 && playerDistance > 3.5 && Math.random() < dt * 0.6) this.setState("attack"); // (now and then it stands its ground and casts)
      return;
    }
    if (this.strafeLeft > 0) {
      this.strafeLeft -= dt;
      // (Sideways — closing in or falling back a little as it goes, its own way.)
      const adv = this.strafeAdvance;
      if (!this.step(rx * this.strafeSide + (tx / len) * adv, rz * this.strafeSide + (tz / len) * adv, MAGE_STRAFE_SPEED * this.temper.pace, dt)) {
        // (Something in the way: the other way — but blocked that way too, it stops and stands rather than flip-flopping on the spot.)
        if (this.clock - this.strafeTurnedAt < 0.6) this.strafeLeft = 0;
        else {
          this.strafeSide = -this.strafeSide;
          this.strafeTurnedAt = this.clock;
        }
      }
      this.setAnimation((this.strafeSide > 0 ? this.config.animations.strafeRight : this.config.animations.strafeLeft) as NinjaAnimation, MAGE_STRAFE_SPEED / MAGE_STRAFE_STRIDE);
      this.faceToward(playerPos, dt * 2);
      if (this.strafeLeft <= 0) this.standLeft = MAGE_STAND_SECONDS * (this.varied ? 0.4 + Math.random() * 2.6 : 1);
      return;
    }
    // Between strafes: standing still a moment — then casting, if it's ready, or off to one side again.
    this.setAnimation(this.idleClip);
    this.standLeft -= dt;
    if (this.standLeft > 0) return;
    if (this.attackCooldownTimer <= 0) {
      this.faceToward(playerPos, 1);
      this.setState("attack");
      return;
    }
    this.strafeSide = Math.random() < 0.5 ? -1 : 1;
    this.strafeLeft = (MAGE_STRAFE_MIN + Math.random() * (MAGE_STRAFE_MAX - MAGE_STRAFE_MIN)) * (this.varied ? 0.7 + Math.random() * 0.8 : 1);
    this.strafeAdvance = this.varied ? (Math.random() - 0.5) * 0.9 : 0;
  }

  /** Its hands thrust out, and the bolts go — a warning flashed just before; then it's back to its other moves. */
  private updateSnap(dt: number, playerPos: Vector3) {
    const t = this.stateTimer;
    const release = SNAP_RELEASE / SNAP_PACE;
    if (t < release - 0.14) this.faceToward(playerPos, dt * 5);
    if (!this.snapWarned && t >= release - 0.44) {
      this.snapWarned = true;
      this.warnings.push({ kind: "cone", at: this.position.clone(), yaw: this.facingYaw, radius: SNAP_RANGE, seconds: 0.44 });
    }
    if (!this.snapped && t >= release) {
      this.snapped = true;
      this.snapCooldown = SNAP_COOLDOWN;
      const hands = this.character?.getHandNode("right")?.getAbsolutePosition();
      const from = new Vector3(this.position.x + Math.sin(this.facingYaw) * 0.75, (hands?.y ?? this.position.y + 1.2) + 0.05, this.position.z + Math.cos(this.facingYaw) * 0.75);
      this.foeMoves.push({ kind: "bolts", from, yaw: this.facingYaw, range: SNAP_RANGE, half: SNAP_HALF });
      this.impacts.push({ at: this.position.clone(), radius: SNAP_RANGE, damage: this.getAttackDamage() * SNAP_DAMAGE, cone: { yaw: this.facingYaw, half: SNAP_HALF } });
    }
    if (t >= SNAP_ENDS / SNAP_PACE) this.setState("chase");
  }

  /** Out in a swirl, and in again in another, a little way off (away from him, if he's close) on open ground. */
  private warp(playerPos: Vector3, playerDistance: number) {
    this.warpCooldown = WARP_GAP[0] + Math.random() * (WARP_GAP[1] - WARP_GAP[0]);
    const away = Math.atan2(this.position.x - playerPos.x, this.position.z - playerPos.z);
    for (let tries = 0; tries < 8; tries++) {
      const a = playerDistance < MAGE_KEEP_OFF ? away + (Math.random() - 0.5) * 2 : Math.random() * Math.PI * 2;
      const r = WARP_NEAREST + Math.random() * (WARP_FURTHEST - WARP_NEAREST);
      const x = this.position.x + Math.sin(a) * r;
      const z = this.position.z + Math.cos(a) * r;
      if (isDeepWater(x, z) || inHashenza(x, z)) continue;
      const y = sampleGroundHeight(x, z, this.position.y);
      if (Math.abs(y - sampleGroundHeight(this.position.x, this.position.z, this.position.y)) > 3) continue;
      if (!steerStep(x, z, 0.1, 0, ENEMY_FOOT_RADIUS, y) || solidBlocks(x, z, ENEMY_FOOT_RADIUS, y)) continue;
      const left = new Vector3(this.position.x, this.position.y - this.hoverHeight, this.position.z);
      this.position.set(x, y, z);
      this.foeMoves.push({ kind: "warp", at: left }, { kind: "warp", at: new Vector3(x, y, z) });
      this.faceToward(playerPos, 1);
      return;
    }
  }

  /** A mogger, in a fight, rises off the ground a while and settles again (it can do all it does from up there). */
  private updateHover(dt: number) {
    const inFight = this.state === "chase" || this.state === "attack" || this.state === "shield" || this.state === "snap";
    this.hoverTimer -= dt;
    if (!inFight || this.isDead()) this.hoverWanted = false;
    else if (this.hoverTimer <= 0) {
      this.hoverWanted = !this.hoverWanted;
      const [a, b] = this.hoverWanted ? HOVER_SECONDS : HOVER_GAP;
      this.hoverTimer = a + Math.random() * (b - a);
    }
    const want = this.hoverWanted ? HOVER_HEIGHT + Math.sin(this.clock * 2.3) * 0.08 : 0;
    const step = HOVER_RATE * dt;
    this.hoverHeight += Math.max(-step, Math.min(step, want - this.hoverHeight));
    if (this.hoverHeight < 0.01 && !this.hoverWanted) {
      if (this.hovering) {
        this.hovering = false;
        if (this.character && !this.isDead()) this.character.groundFeet = true;
      }
      return;
    }
    this.hovering = true;
    if (this.character) this.character.groundFeet = false;
    this.position.y = sampleGroundHeight(this.position.x, this.position.z, this.position.y - this.hoverHeight) + this.hoverHeight;
    if (this.character) this.character.position = this.position;
  }

  /** Its new moves' looks this frame (EnemyManager shows them, and flies the slash). */
  consumeFoeMoves(): FoeMove[] {
    if (!this.foeMoves.length) return NO_MOVES;
    const out = this.foeMoves;
    this.foeMoves = [];
    return out;
  }

  /** Its shield up: standing behind it, turned on him, till the shots stop (or it's held it long enough, or it breaks). */
  private updateShield(playerPos: Vector3, dt: number) {
    this.faceToward(playerPos, dt);
    if (this.shieldPhase === "up") {
      if (this.clock - this.lastShotAt > MAGE_SHIELD_LINGER || this.stateTimer > MAGE_SHIELD_MAX) this.lowerShield();
      return;
    }
    const down = (this.character?.getAnimationDuration(this.config.animations.shieldDown as NinjaAnimation) ?? 1.3) / SHIELD_DOWN_PACE;
    if (this.stateTimer >= down) {
      this.attackCooldownTimer = Math.min(this.attackCooldownTimer, 0.3);
      this.setState("chase");
    }
  }

  /** Down with the shield (let go of, or broken). */
  private lowerShield() {
    this.shieldPhase = "down";
    this.stateTimer = 0;
    this.lastAnimation = null;
    this.character?.play(this.config.animations.shieldDown as NinjaAnimation, false, undefined, SHIELD_DOWN_PACE);
  }

  /** Whether its shield can go up now: whole enough (not broken and rebuilding), and its model in to show it. */
  private canShield(): boolean {
    return !this.shieldBroken && this.shield >= this.shieldMax * MAGE_SHIELD_MIN && !!this.character;
  }

  /** The shield refills while it's not up: slowly — quickly once broken, till it's whole again. */
  private refillShield(dt: number) {
    if (this.state === "shield" && this.shieldPhase === "up") return;
    const max = this.shieldMax;
    // (In the Lost Haze Ruins, where magic's thick in the air, far faster.)
    const surge = inLostRuins(this.position.x, this.position.z) ? MAGIC_SURGE : 1;
    this.shield = Math.min(max, this.shield + max * (this.shieldBroken ? MAGE_SHIELD_REBUILD : MAGE_SHIELD_REFILL) * surge * dt);
    if (this.shieldBroken && this.shield >= max) this.shieldBroken = false;
  }

  /**
   * How a mage looks beyond its clips: the ball of magic in its right hand, its shield's bubble (glowing up as it's raised, flaring
   * as it catches a shot, gone when it breaks) and its shield bar.
   */
  private updateMageLook(dt: number, near: boolean) {
    const alive = !this.isDead() && !!this.character && near;
    if (alive && !this.handOrb) this.handOrb = magicOrb(this.scene, this.id);
    // Its hand, found again whenever its model's been (re)loaded — a model freed far off and loaded again has a new hand, and the old
    // one left the magic (and every orb thrown from it) hanging where the first model was.
    if (alive && this.handOf !== this.character) {
      this.handOf = this.character;
      this.handNode = this.character!.getHandNode("right");
    }
    if (this.handOrb) {
      this.handOrb.setEnabled(alive && !!this.handNode);
      if (alive && this.handNode) {
        this.handNode.computeWorldMatrix(true);
        this.handOrb.position.copyFrom(this.handNode.getAbsolutePosition());
        const pulse = 1 + Math.sin(this.clock * 9) * 0.08;
        // (It swells as a cast gathers, and is gone a moment as it's thrown.)
        const gathering = this.state === "attack" && !this.castThrown ? 1 + Math.min(1, this.stateTimer / 0.6) * 0.6 : this.state === "attack" ? 0.35 : 1;
        this.handOrb.scaling.setAll(pulse * gathering);
      }
    }
    // The bubble.
    const raised = this.state === "shield" && this.shieldPhase === "up" ? Math.min(1, this.stateTimer / 0.35) : 0;
    this.bubbleGlow = Math.max(0, this.bubbleGlow - dt * 4);
    const look = alive ? raised * 0.34 + this.bubbleGlow * 0.3 : 0; // (plain to see, flaring as it's struck)
    if (look > 0.01 && !this.bubble) this.bubble = shieldBubble(this.scene, this.id);
    if (this.bubble) {
      this.bubble.setEnabled(look > 0.01);
      if (look > 0.01) {
        this.bubble.visibility = look;
        this.bubble.position.set(this.position.x, this.position.y + 1.05, this.position.z);
        this.bubble.scaling.setAll(0.85 + raised * 0.15 + this.bubbleGlow * 0.06);
      }
    }
    // The bar.
    if (this.shieldBarFill && this.healthBarRoot?.isEnabled()) {
      const f = Math.max(0.0001, this.shield / this.shieldMax);
      this.shieldBarFill.scaling.x = f;
      this.shieldBarFill.position.x = (-(1 - f) * this.healthBarWidth) / 2;
      this.shieldBarMat!.emissiveColor = this.shieldBroken ? SHIELD_BROKEN_COLOUR : SHIELD_COLOUR;
    }
  }

  /** Steps along (dx, dz) (a direction) at `speed` — round walls, never into deep water — without turning. False if it couldn't. */
  private step(dx: number, dz: number, speed: number, dt: number): boolean {
    const len = Math.hypot(dx, dz) || 1;
    const d = speed * (this.slowRemaining > 0 ? this.slowFactor : 1) * dt;
    const next = steerStep(this.position.x, this.position.z, (dx / len) * d, (dz / len) * d, ENEMY_FOOT_RADIUS, this.position.y);
    if (!next || isDeepWater(next.x, next.z) || inHashenza(next.x, next.z)) return false;
    const moved = Math.hypot(next.x - this.position.x, next.z - this.position.z);
    this.position.set(next.x, sampleGroundHeight(next.x, next.z, this.position.y), next.z);
    if (this.character) this.character.position = this.position;
    return moved > d * 0.3;
  }

  // ---- A mutant's leap ----

  /** Crouching, then up and over to where he was as it left the ground, and down — the ground shaken where it lands. */
  private updateLeap(dt: number, playerPos: Vector3, playerDistance: number) {
    const t = this.stateTimer;
    const hop = this.config.hop;
    const pace = hop?.pace ?? LEAP_PACE;
    const takeoff = LEAP_TAKEOFF / pace;
    const land = LEAP_LAND / pace;
    if (t < takeoff) {
      this.faceToward(playerPos, dt * 2);
      return;
    }
    if (!this.leapTo) {
      if (this.character) this.character.groundFeet = false; // (in the air: its own clip lifts it — crouching and landing, its feet are kept down)
      // Where it'll come down: at him (a little short — not on top of him), as far as it can leap; not into deep water.
      const dx = playerPos.x - this.leapFrom.x;
      const dz = playerPos.z - this.leapFrom.z;
      const d = Math.hypot(dx, dz) || 1;
      const reach = Math.max(0, Math.min(hop?.reach ?? LEAP_REACH, playerDistance - this.reach * 0.7));
      const x = this.leapFrom.x + (dx / d) * reach;
      const z = this.leapFrom.z + (dz / d) * reach;
      this.leapTo = isDeepWater(x, z) || inHashenza(x, z) ? this.leapFrom.clone() : new Vector3(x, sampleGroundHeight(x, z), z);
      // Where it'll come down, shown on the ground while it's in the air.
      this.warnings.push({ kind: "circle", at: this.leapTo.clone(), radius: (hop?.blast ?? LEAP_BLAST) * this.growth, seconds: land - takeoff });
    }
    if (t < land) {
      const k = (t - takeoff) / (land - takeoff);
      const e = k * k * (3 - 2 * k);
      const x = this.leapFrom.x + (this.leapTo.x - this.leapFrom.x) * e;
      const z = this.leapFrom.z + (this.leapTo.z - this.leapFrom.z) * e;
      // Up in a high arc on top of the clip's own lift — rising a little longer than it falls, so it hangs a moment and comes down hard.
      const up = k < LEAP_APEX ? 1 - ((LEAP_APEX - k) / LEAP_APEX) ** 2 : 1 - ((k - LEAP_APEX) / (1 - LEAP_APEX)) ** 2;
      const ground = sampleGroundHeight(this.leapFrom.x, this.leapFrom.z) * (1 - k) + this.leapTo.y * k;
      this.position.set(x, Math.max(sampleGroundHeight(x, z, this.position.y), ground + up * (hop?.arc ?? LEAP_ARC) * this.growth), z);
      if (this.character) this.character.position = this.position;
      return;
    }
    if (!this.leapLanded) {
      this.leapLanded = true;
      this.position.copyFrom(this.leapTo);
      if (this.character) this.character.position = this.position;
      this.landed = this.position.clone();
      if (this.character) this.character.groundFeet = true;
    }
    if (t >= land + (hop?.recover ?? LEAP_RECOVER)) {
      this.leapCooldown = hop ? hop.gap[0] + Math.random() * (hop.gap[1] - hop.gap[0]) : LEAP_COOLDOWN;
      this.chaseOrigin = { x: this.position.x, z: this.position.z };
      this.setState("chase");
    }
  }

  /** EnemyManager calls this once per frame per enemy; a true result means "this enemy's swing is live right now — go ahead and try CombatManager.applyDamage against the player." Marks attackHasHitPlayer itself so a single swing can't repeatedly report an open window after the first successful hit. */
  consumeAttackWindow(): boolean {
    if (!this.attackDamageWindowOpen) return false;
    // (Dragged in by magic: its swing comes to nothing.)
    if (this.noAttackLeft > 0 || this.moved) {
      this.attackDamageWindowOpen = false;
      return false;
    }
    this.sinceLanded = 0;
    this.attackHasHitPlayer = true;
    this.attackDamageWindowOpen = false;
    return true;
  }

  /** Raw damage of one hit: strength, scaled by this archetype — the player's defense is applied by CombatManager. */
  getAttackDamage(): number {
    return this.stats.strength * this.config.damageMultiplier * (this.boss?.damage ?? 1);
  }

  // ---- A boss (the Survival Challenge's) ----

  /** Its strength and moves (content/survival/options' BossSpec) — null for any other enemy. */
  private boss: { name: string; health: number; damage: number; moves: BossMove[]; moveGap: number } | null = null;
  private bossTimer = BOSS_FIRST_MOVE;
  /** Where its warnings are to be shown (EnemyManager draws them), and its blows landing (EnemyManager hurts him if he's in them). */
  private warnings: EnemyWarning[] = [];
  private impacts: { at: Vector3; radius: number; damage: number; slow?: { factor: number; seconds: number }; cone?: { yaw: number; half: number } }[] = [];
  private slamAt = new Vector3();
  private slamHit = false;
  private chargeDir = new Vector3();
  private chargeLeft = 0;
  private chargeHit = false;

  /** Makes it a boss: `spec`'s strength and moves (its size is setGrowth's). Its health's filled to the new most. */
  // ---------- Its guard (see GUARD_CHANCE) ----------

  private guardCooldown = 1 + Math.random() * 2;
  private guardFor = 0;
  private guardHealth = 0;
  private guardStrikeSeen = 0;
  private guardMesh: Mesh | null = null;
  private guardPop = 0;
  /** Its guard clip on from the raise to the hold. */
  private guardHeld = false;

  /** Whether it fights behind a guard at all (a mage has its bubble; a mutant, a sorcerer or a boss none). */
  private get guards(): boolean {
    // (Only the Holy Royal Knights since 2026-11-29 — the user: only they and the mages shield themselves; mages have their bubble.)
    return this.config.id === "knight" && !this.config.mage && !this.boss && !this.puppet;
  }

  /** Up with the guard now, if it may (in a fight, not mid-swing, not too soon after the last). */
  private raiseGuard(): boolean {
    if (!this.guards || this.guardCooldown > 0 || this.peaceful || this.isDead()) return false;
    if (this.state !== "chase" && this.state !== "alert" && this.state !== "idle" && this.state !== "wander" && this.state !== "hitReaction") return false;
    this.guardFor = GUARD_SECONDS[0] + Math.random() * (GUARD_SECONDS[1] - GUARD_SECONDS[0]);
    this.guardHealth = this.maxHealth * GUARD_SHARE;
    this.setState("guard");
    return true;
  }

  /** He's set off a blow or a cast close by (strikeSignal): now and then, up with the guard to meet it. */
  private watchForStrikes(playerDistance: number) {
    if (!this.guards || this.guardCooldown > 0 || this.state === "guard") return;
    const since = sincePlayerStrike();
    if (since > 0.15 || this.clock - this.guardStrikeSeen < 0.3) return;
    this.guardStrikeSeen = this.clock;
    if (playerDistance > this.reach + GUARD_NOTICE) return;
    if (Math.random() < GUARD_CHANCE) this.raiseGuard();
  }

  /** A blow (or spell, or shot) on it from (toward) the player: true if its guard caught it — worn down, and broken if it's had enough. */
  private guardCatches(amount: number): boolean {
    if (this.state !== "guard" || this.stateTimer < 0.12) return false;
    const toward = Math.atan2(this.lastPlayer.x - this.position.x, this.lastPlayer.z - this.position.z);
    if (Math.abs(Math.atan2(Math.sin(toward - this.facingYaw), Math.cos(toward - this.facingYaw))) > GUARD_ARC) return false;
    this.guardHealth -= amount;
    this.guardPop = 1.25; // (it rings: a jolt bigger, easing back)
    if (this.guardHealth <= 0) {
      // Broken: down it goes, and the foe reels.
      this.guardCooldown = GUARD_BROKEN_COOLDOWN;
      this.flinch("jolt");
    }
    return true;
  }

  /** Behind its guard: still, turned to him, the shield up — till its moment's up. */
  private updateGuard(playerPos: Vector3, dt: number) {
    this.faceToward(playerPos, dt);
    if (this.stateTimer > 0.25 && !this.guardHeld) {
      this.guardHeld = true;
      this.character?.play((this.config.animations.block ?? "swordBlockHold") as NinjaAnimation, true);
    }
    if (this.stateTimer >= this.guardFor) {
      this.guardCooldown = GUARD_COOLDOWN[0] + Math.random() * (GUARD_COOLDOWN[1] - GUARD_COOLDOWN[0]);
      if (!this.config.animations.block) this.character?.play("swordBlockLower", false, undefined, 1.6);
      this.chaseOrigin = { x: this.position.x, z: this.position.z };
      this.setState("chase");
    }
  }

  /** The shield before its chest while the guard's up (popping up, ringing as it's struck); away otherwise. */
  private updateGuardLook(dt: number) {
    const up = this.state === "guard";
    if (!up && !this.guardMesh?.isEnabled()) return;
    if (!this.guardMesh) {
      // (A flattened ball: a lens, so its rim catches the light all round as glass does.)
      this.guardMesh = MeshBuilder.CreateSphere(`enemy-guard-${this.id}`, { diameter: 1, segments: 20 }, this.scene);
      this.guardMesh.material = guardShieldMaterial(this.scene);
      this.guardMesh.isPickable = false;
    }
    if (!up) {
      this.guardMesh.setEnabled(false);
      return;
    }
    this.guardMesh.setEnabled(true);
    const size = this.sizeScale;
    const grow = Math.min(1, this.stateTimer / 0.12);
    this.guardPop = Math.max(1, this.guardPop - dt * 2.5);
    const fx = Math.sin(this.facingYaw);
    const fz = Math.cos(this.facingYaw);
    this.guardMesh.position.set(this.position.x + fx * 0.48 * size, this.position.y + 1.18 * size, this.position.z + fz * 0.48 * size);
    this.guardMesh.rotation.set(0, this.facingYaw, 0);
    const scale = size * grow * this.guardPop;
    this.guardMesh.scaling.set(scale * 1.05, scale * 1.15, scale * 0.035); // (a thin pane of glass, not a thick lens — thinner still since 2026-11-29)
    this.guardMesh.visibility = 0.62; // (plain to see: it's what he has to get round)
  }

  makeBoss(spec: { name: string; health: number; damage: number; moves: BossMove[]; moveGap: number }) {
    this.boss = { ...spec };
    this.maxHealth = this.computeMaxHealth();
    this.currentHealth = this.maxHealth;
    this.updateHealthBarFill();
  }

  /** A boss's name (null: not a boss). */
  get bossName(): string | null {
    return this.boss?.name ?? null;
  }

  /** Warnings and blows since last asked (EnemyManager draws and resolves them). */
  consumeWarnings(): EnemyWarning[] {
    if (!this.warnings.length) return NONE;
    const out = this.warnings;
    this.warnings = [];
    return out;
  }
  consumeImpacts(): { at: Vector3; radius: number; damage: number; slow?: { factor: number; seconds: number }; cone?: { yaw: number; half: number } }[] {
    if (!this.impacts.length) return NONE;
    const out = this.impacts;
    this.impacts = [];
    return out;
  }

  /** Whether one of its moves starts now — the ones it has, that suit how far he is; one after another, with a pause between. */
  private bossMove(dt: number, playerPos: Vector3, playerDistance: number): boolean {
    if (!this.boss) return false;
    this.bossTimer -= dt;
    if (this.bossTimer > 0) return false;
    const close = playerDistance < this.reach * 2;
    const options = this.boss.moves.filter(
      (m) => (m === "slam" && close) || (m === "charge" && playerDistance > 10 && playerDistance < 45) || (m === "leap" && playerDistance >= LEAP_MIN && playerDistance <= LEAP_MAX),
    );
    if (!options.length) return false;
    const move = options[Math.floor(Math.random() * options.length)];
    this.bossTimer = (BOSS_MOVE_GAP + Math.random() * 3) * this.boss.moveGap;
    this.faceToward(playerPos, 1);
    if (move === "leap") {
      if (!this.character?.isAnimationLoaded(this.config.animations.leap as NinjaAnimation)) return false;
      this.setState("leap");
      return true;
    }
    if (move === "slam") {
      // Wind-up: it rears back roaring — the circle its fists will come down in shown in front of it the whole time.
      const fwd = new Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
      this.slamAt = this.position.add(fwd.scale(this.reach * 0.55));
      this.slamHit = false;
      this.setState("slam");
      this.character?.play((this.config.animations.taunt ?? "idle") as NinjaAnimation, false, undefined, 1.8);
      this.warnings.push({ kind: "circle", at: this.slamAt.clone(), radius: this.reach * 0.85, seconds: this.slamWindup });
      return true;
    }
    // The charge: it rears up, the lane it'll run down marked on the ground to him and past.
    const dx = playerPos.x - this.position.x;
    const dz = playerPos.z - this.position.z;
    const d = Math.hypot(dx, dz) || 1;
    this.chargeDir.set(dx / d, 0, dz / d);
    this.chargeLeft = Math.min(48, d + 10);
    this.chargeHit = false;
    this.setState("charge");
    this.character?.play((this.config.animations.taunt ?? "idle") as NinjaAnimation, false, undefined, 1.8);
    this.warnings.push({ kind: "lane", at: this.position.clone(), dir: this.chargeDir.clone(), length: this.chargeLeft, width: this.bodyRadius * 2 + 2.2, seconds: CHARGE_WINDUP });
    return true;
  }

  /** The slam's wind-up (quicker for a fiercer boss). */
  private get slamWindup(): number {
    return SLAM_WINDUP * Math.max(0.8, this.boss?.moveGap ?? 1);
  }

  private updateSlam(playerPos: Vector3) {
    const t = this.stateTimer;
    if (t < this.slamWindup) return;
    if (!this.slamHit) {
      // Down come the fists.
      this.slamHit = true;
      this.character?.play("mutantPunch" as NinjaAnimation, false, undefined, 1.6);
      this.impacts.push({ at: this.slamAt.clone(), radius: this.reach * 0.85, damage: this.getAttackDamage() * SLAM_DAMAGE });
      this.landed = this.slamAt.clone();
      this.slamRing = this.reach * 0.85;
    }
    if (t >= this.slamWindup + SLAM_RECOVER) {
      this.faceToward(playerPos, 1);
      this.setState("chase");
    }
  }
  private slamRing = 0;
  /** That landing's a kit's small shock of magic, not a giant's quake (see KitHost.groundShock). */
  private softLanding = false;

  private updateCharge(dt: number, playerPos: Vector3) {
    const t = this.stateTimer;
    if (t < CHARGE_WINDUP) return;
    if (this.chargeLeft > 0) {
      // Down the lane, flat out — through him if he's still in it.
      if (this.lastAnimation !== "mutantRun") this.setAnimation("mutantRun" as NinjaAnimation, 1.5);
      const step = Math.min(this.chargeLeft, CHARGE_SPEED * Math.sqrt(this.growth) * dt);
      const next = steerStep(this.position.x, this.position.z, this.chargeDir.x * step, this.chargeDir.z * step, ENEMY_FOOT_RADIUS, this.position.y);
      const moved = next ? Math.hypot(next.x - this.position.x, next.z - this.position.z) : 0;
      if (next && !isDeepWater(next.x, next.z)) {
        this.position.set(next.x, sampleGroundHeight(next.x, next.z, this.position.y), next.z);
        if (this.character) this.character.position = this.position;
      }
      this.chargeLeft = moved < step * 0.3 ? 0 : this.chargeLeft - step; // (stopped short by a wall: it's over)
      if (!this.chargeHit && Math.hypot(playerPos.x - this.position.x, playerPos.z - this.position.z) < this.bodyRadius + 1.4) {
        this.chargeHit = true;
        this.impacts.push({ at: this.position.clone(), radius: this.bodyRadius + 1.6, damage: this.getAttackDamage() * CHARGE_DAMAGE });
      }
      if (this.chargeLeft <= 0) {
        this.stateTimer = CHARGE_WINDUP; // (its recovery counts from here)
        this.chargeRecoverFrom = this.clock;
        this.setAnimation(this.idleClip);
      }
      return;
    }
    // Spent: it stands heaving a moment — the time to hit back.
    if (this.clock - this.chargeRecoverFrom >= CHARGE_RECOVER) this.setState("chase");
  }
  private chargeRecoverFrom = 0;

  private updateReturn(dt: number) {
    const arrived = this.moveToward(this.home, this.config.walkSpeed, dt);
    this.setAnimation(arrived ? this.idleClip : this.getWalkAnimation());
    if (arrived) this.setState("wander");
  }

  /** Death — spec section 22: the death clip itself is started once in setState; this lowers the body onto the ground, keeps it fully visible for DEATH_SOLID_DURATION, then fades it out over the rest of deathDespawnDelay. */
  /** Dying thrown back: over the ground as far along as the clip's own flight has got, up against whatever's in the way. */
  private flyBack = false;
  private flyTravelled = 0;
  private updateFlyBack(seconds: number) {
    const path = this.character?.rootPath("flyingBackDeath");
    if (!path || !this.knockback || this.deathElapsed > seconds) return;
    const at = rootPathAt(path, this.deathElapsed * FLY_BACK_PACE);
    const want = Math.hypot(at.x, at.z) * FLY_BACK_FARTHER;
    const step = want - this.flyTravelled;
    if (step <= 0) return;
    this.flyTravelled = want;
    const next = steerStep(this.position.x, this.position.z, this.knockback.x * step, this.knockback.z * step, ENEMY_FOOT_RADIUS, this.position.y);
    if (next && !isDeepWater(next.x, next.z)) {
      this.position.x = next.x;
      this.position.z = next.z;
      if (this.character) this.character.position = this.position;
    }
  }

  private updateDeath(dt: number) {
    this.deathElapsed += dt;
    // Thrown back off the killing blow: quickly at first, coming to rest (after the beat's catch).
    const t0 = KILL_PAUSE_MS / 1000;
    const flySeconds = this.flyBack && this.character ? this.character.getAnimationDuration("flyingBackDeath") / FLY_BACK_PACE : 0;
    if (this.flyBack) this.updateFlyBack(flySeconds);
    else if (this.knockback && this.deathElapsed > t0 && this.deathElapsed < t0 + KNOCKBACK_SECONDS) {
      const k = (this.deathElapsed - t0) / KNOCKBACK_SECONDS;
      const v = (KNOCKBACK_DISTANCE / KNOCKBACK_SECONDS) * 2 * (1 - k); // (decelerating: covers the distance by its end)
      const next = steerStep(this.position.x, this.position.z, this.knockback.x * v * dt, this.knockback.z * v * dt, ENEMY_FOOT_RADIUS, this.position.y);
      if (next && !isDeepWater(next.x, next.z)) {
        this.position.x = next.x;
        this.position.z = next.z;
        if (this.character) this.character.position = this.position;
      }
    }
    // The body down onto the ground as it falls: its lowest point (whatever of it lies lowest — its back, its head, a hand) kept on
    // the ground under it. (The death clips' own hips don't come down to the floor on these skins: the body hung in the air — a
    // giant's well up.) Watched while it falls and settles, then left be.
    // (Not while it's in the air, thrown: only once the clip's brought it down.)
    if (this.character && this.deathElapsed < DEATH_SETTLE_SECONDS + flySeconds * 0.6 && this.deathElapsed >= flySeconds * 0.6) {
      const low = this.character.lowestBone(SETTLE_BONES);
      if (low !== null) {
        const gap = low - (sampleGroundHeight(this.position.x, this.position.z, this.position.y) + DEATH_REST_HEIGHT * this.sizeScale);
        // (Down freely, up only a little — a body never springs off the ground.)
        this.position.y -= Math.max(-0.05, gap) * Math.min(1, dt * 10);
        this.character.position = this.position;
      }
    }
    // The fall itself is now the real fallingBackDeath clip (triggered
    // once in setState), not a procedural rotation — this only still
    // handles the body lingering afterward: fully visible for
    // DEATH_SOLID_DURATION, then fading out over what's left of
    // deathDespawnDelay.
    if (this.character && this.deathElapsed > DEATH_SOLID_DURATION) {
      // Absolute 10-second mark, not a percentage of deathDespawnDelay
      // — "the body stays for 10 seconds and then starts disappearing"
      // is a fixed duration regardless of which archetype died or how
      // long its own total despawn delay happens to be.
      const fadeDuration = Math.max(0.1, this.config.deathDespawnDelay - DEATH_SOLID_DURATION);
      const fadeT = Math.max(0, 1 - (this.deathElapsed - DEATH_SOLID_DURATION) / fadeDuration);
      this.character.root.getChildMeshes().forEach((m) => (m.visibility = fadeT));
    }
    if (this.deathElapsed >= this.config.deathDespawnDelay) this.despawnReady = true;
  }

  /** Slows it to `factor` of its pace for `seconds` (a fresh hit renews it). */
  /** Its body's meshes (for the hit flash), found once its model is in. */
  private flashMeshes: AbstractMesh[] | null = null;
  private flashToken = 0;
  /** Till when (performance.now) the hit flash has the body's overlay. */
  private flashUntil = 0;

  /**
   * A blow has landed: a soft warm-white flash over its body that fades in a sixth of a second. Drawn as the meshes' own overlay (no
   * material touched: its kind share theirs), and only for that moment.
   */
  flashHit() {
    if (!this.character || this.isDead()) return;
    this.flashUntil = performance.now() + 180;
    if (!this.flashMeshes || this.flashMeshes.some((m) => m.isDisposed())) this.flashMeshes = this.character.root.getChildMeshes(false).filter((m) => m.getTotalVertices() > 0);
    const token = ++this.flashToken;
    const steps = [0.26, 0.17, 0.09, 0.03, 0];
    steps.forEach((alpha, i) =>
      setTimeout(() => {
        if (token !== this.flashToken || !this.flashMeshes) return;
        for (const m of this.flashMeshes) {
          if (m.isDisposed()) continue;
          m.renderOverlay = alpha > 0;
          m.overlayColor = HIT_FLASH_COLOUR;
          m.overlayAlpha = alpha;
        }
      }, i * 35),
    );
  }

  /**
   * A hit, felt: a bright flash over it, a beat's catch in whatever it's doing, and a jolt back off the blow — whatever it was hit
   * with (at most every HIT_FEEL_GAP: a staff's stream mustn't make it flicker and judder without end). A mutant's too big to jolt.
   */
  private feelHit() {
    if (this.clock - this.lastFelt < HIT_FEEL_GAP) return;
    this.lastFelt = this.clock;
    this.flashHit();
    this.character?.hitPause(HIT_PAUSE_MS, 0.12);
    if (this.config.mutant || this.state === "leap") return;
    const away = new Vector3(this.position.x - this.lastPlayer.x, 0, this.position.z - this.lastPlayer.z);
    const d = away.length();
    if (d > 1e-3) this.nudge((away.x / d) * HIT_JOLT, (away.z / d) * HIT_JOLT);
  }
  private lastFelt = -Infinity;

  /** Where the player was last frame (which way a killing blow throws it). */
  private lastPlayer = new Vector3();
  /** Which way the killing blow throws it, and whether it's just fallen (see consumeFall). */
  private knockback: Vector3 | null = null;
  private fell = false;

  /** Just killed this frame: where it fell and how big it is (EnemyManager puffs up the dust). Null otherwise. */
  consumeFall(): { at: Vector3; size: number } | null {
    if (!this.fell) return null;
    this.fell = false;
    return { at: this.position.clone(), size: this.sizeScale };
  }

  /** The killing blow's flash: bright, a little longer than a hit's. */
  private killFlash() {
    if (!this.character) return;
    if (!this.flashMeshes || this.flashMeshes.some((m) => m.isDisposed())) this.flashMeshes = this.character.root.getChildMeshes(false).filter((m) => m.getTotalVertices() > 0);
    this.flashUntil = performance.now() + 260;
    const token = ++this.flashToken;
    [0.55, 0.35, 0.2, 0.08, 0].forEach((alpha, i) =>
      setTimeout(() => {
        if (token !== this.flashToken || !this.flashMeshes) return;
        for (const m of this.flashMeshes) {
          if (m.isDisposed()) continue;
          m.renderOverlay = alpha > 0;
          m.overlayColor = HIT_FLASH_COLOUR;
          m.overlayAlpha = alpha;
        }
      }, i * 50),
    );
  }

  /** How wide its body is (m): two never stand closer than theirs added up (see EnemyManager's separate). */
  get bodyRadius(): number {
    return BODY_RADII[this.config.id] ?? 0.42 * this.sizeScale;
  }

  /** Shoved `dx`, `dz` (another body in its space): along the ground, round walls, never into deep water. */
  nudge(dx: number, dz: number) {
    // (Not in a leap: its arc has its place — a shove set it on the ground for a frame, and it flickered between there and the air.)
    if (this.disposed || this.isDead() || this.state === "leap") return;
    const next = steerStep(this.position.x, this.position.z, dx, dz, ENEMY_FOOT_RADIUS, this.position.y);
    if (!next || isDeepWater(next.x, next.z) || inHashenza(next.x, next.z)) return;
    this.position.set(next.x, sampleGroundHeight(next.x, next.z, this.position.y), next.z);
    if (this.character) this.character.position = this.position;
  }

  /** Held fast for `seconds`: frozen in a block of ice, or stunned (leaves whirling round its head). See update. */
  /** Moved by magic, in its own clips (see Combatant.magicMove): nothing else it does meanwhile. A mutant or a boss is too big for it. */
  magicMove(kind: "pulled" | "thrown", seconds: number) {
    // (No blow lands from it while it's dragged in — the big ones too, which keep their own clips.)
    if (kind === "pulled") this.noAttackLeft = Math.max(this.noAttackLeft, seconds);
    if (this.isDead() || this.puppet || this.config.mutant || this.boss || this.sorcery) return;
    this.moved = { kind, left: seconds };
    const clip: NinjaAnimation = kind === "pulled" ? "magePulled" : "mageThrown";
    void this.character?.loadAnimation(clip).then(() => {
      if (this.moved?.kind === kind) this.character?.play(clip, kind === "thrown", undefined, kind === "pulled" ? 1.1 : 1);
    });
  }
  /** Being moved by magic — or getting up after it ("standUp"). */
  private moved: { kind: "pulled" | "thrown" | "standUp"; left: number } | null = null;
  /** No blow of its may land for this long yet (s) — being pulled. */
  private noAttackLeft = 0;

  /** Each frame it's being moved by magic: its clip on, and when it's done — thrown: up again (its own clip); then back at him. */
  private updateMoved(dt: number): boolean {
    this.noAttackLeft = Math.max(0, this.noAttackLeft - dt);
    const m = this.moved;
    if (!m || this.isDead()) {
      this.moved = null;
      return false;
    }
    m.left -= dt;
    if (m.left > 0) return true;
    if (m.kind === "thrown") {
      const pace = 1.7;
      this.moved = { kind: "standUp", left: (this.character?.clipLength("mageStandUp") || 2.3) / pace };
      void this.character?.loadAnimation("mageStandUp").then(() => {
        if (this.moved?.kind === "standUp") this.character?.play("mageStandUp", false, undefined, pace);
      });
      return true;
    }
    this.moved = null;
    this.chaseOrigin = { x: this.position.x, z: this.position.z };
    this.setState("chase");
    this.lastAnimation = null;
    return false;
  }

  hold(seconds: number, look: "ice" | "stun" | "time") {
    if (this.isDead() || this.puppet) return;
    this.heldRemaining = Math.max(this.heldRemaining, seconds);
    this.heldLook = look;
  }
  private heldRemaining = 0;
  private heldLook: "ice" | "stun" | "time" = "ice";
  private wasHeld = false;
  private iceBlock: Mesh | null = null;
  private stunRing: Mesh | null = null;

  /** The ice block round it, or the ring of leaves whirling over its head — while it's held. */
  private updateHeldLook(held: boolean) {
    const ice = held && this.heldLook === "ice";
    const stun = held && this.heldLook === "stun";
    if (ice && !this.iceBlock) {
      this.iceBlock = IceFx.of(this.scene).block(`enemy-ice-${this.id}`, heldMaterials(this.scene).ice);
    }
    if (stun && !this.stunRing) {
      this.stunRing = MeshBuilder.CreateTorus(`enemy-stun-${this.id}`, { diameter: 0.9, thickness: 0.07, tessellation: 24 }, this.scene);
      this.stunRing.material = heldMaterials(this.scene).stun;
      this.stunRing.isPickable = false;
    }
    if (this.iceBlock) {
      this.iceBlock.setEnabled(ice);
      if (ice) {
        const s = this.sizeScale;
        this.iceBlock.position.set(this.position.x, this.position.y + 1.1 * s, this.position.z);
        this.iceBlock.scaling.setAll(s * (this.heldRemaining < 0.3 ? 0.9 + this.heldRemaining / 3 : 1)); // (cracking away at the end)
        this.iceBlock.rotation.y = this.getFacingYaw?.() ?? 0;
      }
    }
    if (this.stunRing) {
      this.stunRing.setEnabled(stun);
      if (stun) {
        this.stunRing.position.set(this.position.x, this.position.y + 2.15 * this.sizeScale, this.position.z);
        this.stunRing.scaling.setAll(this.sizeScale);
        this.stunRing.rotation.y += 0.12;
        this.stunRing.rotation.x = 0.25 * Math.sin(this.clock * 6);
      }
    }
  }

  slow(factor: number, seconds: number) {
    this.slowFactor = factor;
    this.slowRemaining = Math.max(this.slowRemaining, seconds);
  }

  /** Electricity through it for `seconds` (a lightning hit) — its body flickers an electric blue (see updateStatusLook). */
  electrify(seconds: number) {
    this.electricRemaining = Math.max(this.electricRemaining, seconds);
  }
  private electricRemaining = 0;

  /** Set burning for `seconds` (a fire weapon's hit — the burn's damage itself is dealt by whoever lit it); only how it looks. */
  burn(seconds: number) {
    this.burnRemaining = Math.max(this.burnRemaining, seconds);
  }

  private burnRemaining = 0;
  /** Its status's own faint particles (frost glinting off it, embers rising), made when first needed and kept. */
  private frostFx: ParticleSystem | null = null;
  private emberFx: ParticleSystem | null = null;
  private statusPhase = Math.random() * 6;
  private statusTinted = false;

  /**
   * Slowed (frost), a faint icy sheen over its body and a few frost glints; burning, a faint flickering orange glow and a few
   * embers rising off it. Both barely there, and only while they last — drawn as the body's own overlay, like the hit flash (which
   * goes over it for its moment).
   */
  private updateStatusLook(dt: number) {
    const slowed = this.slowRemaining > 0 && this.slowFactor < 0.9 && !this.isDead();
    const burning = this.burnRemaining > 0 && !this.isDead();
    const electric = this.electricRemaining > 0 && !this.isDead();
    const iced = this.heldRemaining > 0 && this.heldLook === "ice" && !this.isDead();
    const timeStopped = this.heldRemaining > 0 && this.heldLook === "time" && !this.isDead();
    this.updateStatusIcons((slowed && this.slowFactor <= 0.5) || iced, slowed && this.slowFactor > 0.5, burning, electric);
    const loaded = !!this.character;
    // (Lightning through it: arcs jumping over its body.)
    if (electric && loaded && Math.random() < dt * 11) BoltFx.of(this.scene).crackle(this.position, this.sizeScale);
    this.statusParticles(slowed && loaded, burning && loaded);
    if (!loaded || (!slowed && !burning && !electric && !timeStopped && !this.statusTinted)) return;
    if (performance.now() < this.flashUntil) return; // the hit flash has the overlay for now
    if (!this.flashMeshes || this.flashMeshes.some((m) => m.isDisposed())) this.flashMeshes = this.character!.root.getChildMeshes(false).filter((m) => m.getTotalVertices() > 0);
    this.statusPhase += dt * 9;
    const flicker = 0.85 + Math.sin(this.statusPhase) * 0.1 + Math.sin(this.statusPhase * 2.3) * 0.05;
    // (Electricity flickers hard — on and off, bright and dim — over anything else.)
    // (Stopped in time: a still green sheen, a crackle of spirit lightning flicking over it now and then.)
    const colour = timeStopped ? STATUS_TIME : electric ? STATUS_SHOCK : burning ? STATUS_BURN : STATUS_FROST;
    const alpha = timeStopped ? (Math.random() < 0.08 ? 0.45 : 0.28) : electric ? (Math.random() < 0.3 ? 0.05 : 0.18 + Math.random() * 0.22) : burning ? 0.1 * flicker : slowed ? 0.12 : 0;
    for (const m of this.flashMeshes) {
      if (m.isDisposed()) continue;
      m.renderOverlay = alpha > 0;
      m.overlayColor = colour;
      m.overlayAlpha = alpha;
    }
    this.statusTinted = alpha > 0;
  }

  /** Its status shown as small badges beside its health bar — frozen, slowed, burning, shocked — made the first time one's needed. */
  private statusIcons: Mesh[] | null = null;
  private statusIconPulse = 0;
  private updateStatusIcons(frozen: boolean, slowed: boolean, burning: boolean, shocked: boolean) {
    const on = [frozen, slowed, burning, shocked];
    if (!this.statusIcons) {
      if (!on.some(Boolean) || !this.healthBarRoot) return;
      const mats = statusIconMaterials(this.scene);
      this.statusIcons = STATUS_ICONS.map((kind, i) => {
        const m = MeshBuilder.CreatePlane(`enemy-status-${kind}-${this.id}`, { size: STATUS_ICON_SIZE }, this.scene);
        m.parent = this.healthBarRoot;
        m.material = mats[i];
        m.isPickable = false;
        m.setEnabled(false);
        this.scene.effectLayers?.forEach((l) => l instanceof GlowLayer && l.addExcludedMesh(m));
        return m;
      });
    }
    this.statusIconPulse += 0.06;
    let slot = 0;
    this.statusIcons.forEach((m, i) => {
      m.setEnabled(on[i]);
      if (!on[i]) return;
      // In a row to the right of the bar, gently pulsing.
      m.position.set(this.healthBarWidth / 2 + 0.06 + STATUS_ICON_SIZE * (0.5 + slot * 1.1), 0, -0.003);
      m.scaling.setAll(1 + 0.08 * Math.sin(this.statusIconPulse * 3 + i));
      slot++;
    });
  }

  private statusParticles(frost: boolean, fire: boolean) {
    const at = this.position;
    if (frost && !this.frostFx) {
      const ps = new ParticleSystem(`frost-${this.id}`, 14, this.scene);
      ps.particleTexture = statusDot(this.scene);
      ps.emitter = at;
      ps.minEmitBox = new Vector3(-0.35, 0.3, -0.35);
      ps.maxEmitBox = new Vector3(0.35, 1.8, 0.35);
      ps.minSize = 0.03;
      ps.maxSize = 0.07;
      ps.minLifeTime = 0.5;
      ps.maxLifeTime = 0.9;
      ps.direction1 = new Vector3(-0.05, -0.25, -0.05);
      ps.direction2 = new Vector3(0.05, -0.1, 0.05);
      ps.minEmitPower = 0.2;
      ps.maxEmitPower = 0.4;
      ps.color1 = new Color4(0.75, 0.92, 1, 0.55);
      ps.color2 = new Color4(0.55, 0.8, 1, 0.35);
      ps.colorDead = new Color4(0.6, 0.85, 1, 0);
      ps.blendMode = ParticleSystem.BLENDMODE_ADD;
      this.frostFx = ps;
    }
    if (fire && !this.emberFx) {
      const ps = new ParticleSystem(`embers-${this.id}`, 18, this.scene);
      FireFx.of(this.scene).flame(ps, 0.35, 0.7);
      ps.emitter = at;
      ps.minEmitBox = new Vector3(-0.3, 0.2, -0.3);
      ps.maxEmitBox = new Vector3(0.3, 1.4, 0.3);
      ps.minLifeTime = 0.35;
      ps.maxLifeTime = 0.7;
      ps.direction1 = new Vector3(-0.15, 0.8, -0.15);
      ps.direction2 = new Vector3(0.15, 1.2, 0.15);
      ps.minEmitPower = 0.3;
      ps.maxEmitPower = 0.8;
      this.emberFx = ps;
    }
    this.toggleFx(this.frostFx, frost, 9);
    this.toggleFx(this.emberFx, fire, 14);
  }

  private toggleFx(ps: ParticleSystem | null, on: boolean, rate: number) {
    if (!ps) return;
    ps.emitRate = on ? rate : 0;
    if (on && !ps.isStarted()) ps.start();
  }

  private moveToward(target: { x: number; z: number }, speed: number, dt: number, instant = false): boolean {
    const dx = target.x - this.position.x;
    const dz = target.z - this.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.15) return true;
    // Its pace builds up and eases off rather than jumping (GTA-like: a step or two to get going, a step or two to slow).
    // (Badly hurt, it's slower — see FLINCH_AGAIN_AT.)
    const hurt = !this.config.mutant && this.currentHealth / this.maxHealth <= FLINCH_AGAIN_AT ? HURT_PACE : 1;
    const want = speed * hurt * this.paceFactor * (this.slowRemaining > 0 ? this.slowFactor : 1);
    this.pace += (want - this.pace) * Math.min(1, dt * (want > this.pace ? ENEMY_ACCELERATION : ENEMY_DECELERATION));
    if (instant) this.pace = want; // (a dash, a leap: at full speed at once)
    this.pace = Math.max(this.pace, Math.min(want, 0.6)); // (it starts moving at once, just slowly)
    this.movedAt = this.clock;
    const step = Math.min(dist, this.pace * dt);
    // Round buildings and walls, not through them: slid along whatever's in the way (see steerStep).
    const next = steerStep(this.position.x, this.position.z, (dx / dist) * step, (dz / dist) * step, ENEMY_FOOT_RADIUS, this.position.y);
    if (!next) return false;
    let nx = next.x;
    let nz = next.z;
    // Not up a mountain wall or a cliff after him: along it where it's gentler that way, or it stops at its foot.
    const { x, z } = this.position;
    if (tooSteepToClimb(x, z, nx, nz)) {
      if (!tooSteepToClimb(x, z, nx, z)) nz = z;
      else if (!tooSteepToClimb(x, z, x, nz)) nx = x;
      else return false;
    }
    if (isDeepWater(nx, nz) || inHashenza(nx, nz)) return true; // can't wade in after the player — stops at the water's edge, and at Hashenza's gate
    this.position.set(nx, sampleGroundHeight(nx, nz, this.position.y), nz);
    this.faceToward(new Vector3(target.x, 0, target.z), dt);
    if (this.character) this.character.position = this.position;
    return false;
  }

  private faceToward(target: Vector3, dt: number) {
    const dx = target.x - this.position.x;
    const dz = target.z - this.position.z;
    if (Math.hypot(dx, dz) < 0.01) return;
    const targetYaw = Math.atan2(dx, dz);
    let diff = targetYaw - this.facingYaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    // Eased into the turn and out of it (most of the way quickly, the last of it gently), never faster than FACING_TURN_RATE.
    const maxStep = FACING_TURN_RATE * dt;
    this.facingYaw += Math.max(-maxStep, Math.min(maxStep, diff * Math.min(1, dt * FACING_EASE)));
    this.character?.setFacing(this.facingYaw);
  }

  private lastAnimation: NinjaAnimation | null = null;
  private setAnimation(name: NinjaAnimation, pace = this.gaitPace(name)) {
    // (Up in the air there's nothing to walk on: it just hangs there, in its stance, as it drifts.)
    if (this.hovering && this.hoverHeight > 0.25 && (name === this.config.animations.strafeLeft || name === this.config.animations.strafeRight || name === this.config.animations.walk || name === this.config.animations.run)) {
      name = this.idleClip;
      pace = 1;
    }
    // (Stuck against something it can't get past: it stands in its stance — running on the spot looked broken.)
    if (this.blockedFor > BLOCKED_HOLD_SECONDS && /run|walk|jog/i.test(name) && !/strafe/i.test(name)) {
      name = this.idleClip;
      pace = 1;
    }
    if (!this.character || this.lastAnimation === name) return;
    // (A loop just begun holds a moment before another loop takes over: an AI on the edge of two choices — run or strafe, left or
    // right, stand or go — flipped its clip every frame or two, a visible stutter. A one-shot before it clears lastAnimation: no hold.)
    if (this.lastAnimation && this.clock - this.lastAnimationAt < LOOP_HOLD_SECONDS) return;
    this.lastAnimation = name;
    this.lastAnimationAt = this.clock;
    this.character.play(name, true, undefined, pace);
  }

  /** The wild gangs' own walk and run, paced to how fast this kind actually goes (the clips cover ~1.6 m/s and ~5.5 m/s). */
  private gaitPace(name: NinjaAnimation): number {
    if (name === "enemyWalk") return Math.min(1.4, Math.max(0.7, this.config.walkSpeed / 1.6));
    if (name === "enemyRun") return Math.min(1.25, Math.max(0.75, this.chaseSpeed / 5.5));
    // (A mutant's stride is as long as it is big: the clips cover ~1.1 m/s and ~4.6 m/s at 2.15 × the usual size.)
    const stride = this.sizeScale / 2.15;
    if (name === "mutantWalk") return Math.min(1.5, Math.max(0.6, this.config.walkSpeed / (1.1 * stride)));
    if (name === "mutantRun") return Math.min(1.5, Math.max(0.6, this.chaseSpeed / (4.6 * stride)));
    if (name === "mageWalk") return Math.min(1.4, Math.max(0.7, this.config.walkSpeed / 2.1));
    if (name === "mageRun") return Math.min(1.3, Math.max(0.75, this.chaseSpeed / 5.1));
    // (The Stoners' own: ~0.87 m/s and ~3.2 m/s at their own pace — slower, their feet slid along under them and they seemed to float.)
    if (name === "stonerWalk") return Math.min(2.2, Math.max(0.7, this.config.walkSpeed / STONER_WALK_STRIDE));
    if (name === "stonerRun") return Math.min(2, Math.max(0.75, this.chaseSpeed / STONER_RUN_STRIDE));
    // (Step for step with the ground going by — it never seems to glide — from a slow start to its full stride.)
    if (name === "bigSwordWalk") return Math.min(2, Math.max(0.5, this.pace / (BIG_SWORD_STRIDE * this.sizeScale)));
    return 1;
  }

  /** Below 50% health, the injured-run clip replaces the ordinary walk animation for every kind of movement (wander/chase/return) — per request. */
  private getWalkAnimation(): NinjaAnimation {
    const injured = this.currentHealth / this.maxHealth < 0.5 && !this.config.mutant;
    if (injured) return this.config.animations.injuredRun as NinjaAnimation;
    // "The enemies should have the same run animation as the user" — the
    // player uses "running" while sprinting/chasing and "walkForward"
    // for ordinary movement (see PlayerController's own sprinting
    // check); this now mirrors that distinction instead of always
    // playing "walkForward" regardless of actual speed. Only the chase
    // state actually moves at config.runSpeed (updateChase, below) —
    // wander and return both use the slower walkSpeed — so that's the
    // one state this checks for.
    return (this.state === "chase" ? this.config.animations.run : this.config.animations.walk) as NinjaAnimation;
  }

  /** Where speech bubbles sit: just above the health bar (or the head, when the bar's hidden). */
  private speechAnchor(): Vector3 {
    const tall = this.sizeScale;
    const top = this.healthBarRoot?.isEnabled() ? 2.25 * tall + 0.1 * this.healthBarScale + 0.42 * this.healthBarScale : 2.2 * tall;
    return new Vector3(this.position.x, this.position.y + top, this.position.z);
  }

  dispose() {
    this.disposed = true;
    // (A hit's flash still fading mustn't land on its body after it's gone: bodies are parked and worn again — see SkeletalCharacter.park.)
    this.flashToken++;
    this.flashMeshes = null;
    this.guardMesh?.dispose(false, false);
    this.dashTrail?.dispose();
    const handMat = this.handLights?.[0].glow.material;
    for (const l of this.handLights ?? []) {
      l.flames.dispose();
      l.glow.dispose(false, false);
    }
    handMat?.dispose();
    this.barker?.silence();
    this.frostFx?.dispose(false);
    this.emberFx?.dispose(false);
    this.handOrb?.dispose(false, false);
    this.heldWeapon?.dispose();
    this.bubble?.dispose(false, false);
    this.character?.dispose();
    // Their own materials too: a mesh's dispose leaves its material behind, and every enemy that came and went
    // used to leave five in the scene for good (a long journey through the wilds piled up hundreds).
    this.shieldBarFill?.material?.dispose();
    this.shieldBarFill?.dispose();
    this.shieldBarBg?.dispose(); // (its material's the health bar's)
    this.radiusMesh?.material?.dispose();
    this.radiusMesh?.dispose();
    // (The bar's frame, trail and fill are shared — see sharedLabel — given back, not disposed.)
    const barScene = this.healthBarBg?.getScene();
    for (const mesh of [this.healthBarBg, this.healthBarTrail, this.healthBarFill]) mesh?.dispose();
    if (barScene && this.healthBarBg) for (const key of ["bar|frame", "bar|trail"]) releaseLabel(barScene, key);
    // (The labels' materials are shared — given back, and only let go once no one's wearing them.)
    const labelScene = this.levelBadge?.getScene() ?? this.nameLabel?.getScene();
    this.levelBadge?.dispose();
    this.nameLabel?.dispose();
    if (labelScene && this.levelLabelKey) releaseLabel(labelScene, this.levelLabelKey);
    if (labelScene && this.nameLabelKey) releaseLabel(labelScene, this.nameLabelKey);
    this.levelLabelKey = this.nameLabelKey = "";
    this.healthBarRoot?.dispose();
    this.iceBlock?.dispose();
    this.stunRing?.dispose();
  }
}

/** The mages' shared looks, one set per scene: the ball of magic's core and glow, and the shield's bubble. */
const mageLooks = new WeakMap<Scene, { core: StandardMaterial; glow: StandardMaterial; bubble: StandardMaterial }>();
function mageLook(scene: Scene) {
  let look = mageLooks.get(scene);
  if (look) return look;
  const plain = (name: string, colour: Color3) => {
    const m = new StandardMaterial(name, scene);
    m.diffuseColor = Color3.Black();
    m.specularColor = Color3.Black();
    m.emissiveColor = colour;
    m.disableLighting = true;
    m.alphaMode = 1; // additive
    return m;
  };
  const core = plain("mage-orb-core", new Color3(0.7, 0.92, 1));
  const glow = plain("mage-orb-glow", new Color3(0.3, 0.62, 1));
  glow.opacityTexture = statusDot(scene);
  // The bubble: clear in the middle, glowing toward its rim.
  const bubble = plain("mage-shield", new Color3(0.3, 0.62, 1));
  bubble.backFaceCulling = true;
  bubble.opacityFresnelParameters = new FresnelParameters();
  bubble.opacityFresnelParameters.bias = 0.12;
  bubble.opacityFresnelParameters.power = 2.2;
  bubble.opacityFresnelParameters.leftColor = Color3.White();
  bubble.opacityFresnelParameters.rightColor = Color3.Black();
  look = { core, glow, bubble };
  mageLooks.set(scene, look);
  return look;
}

/** The magic a mage holds in its right hand: a small bright core in a soft blue glow, pulsing. */
function magicOrb(scene: Scene, id: string): TransformNode {
  const look = mageLook(scene);
  const node = new TransformNode(`mage-hand-orb-${id}`, scene);
  const core = MeshBuilder.CreateSphere(`mage-hand-orb-core-${id}`, { diameter: 0.24, segments: 8 }, scene);
  core.material = look.core;
  core.parent = node;
  core.isPickable = false;
  const glow = MeshBuilder.CreatePlane(`mage-hand-orb-glow-${id}`, { size: 0.9 }, scene);
  glow.billboardMode = Mesh.BILLBOARDMODE_ALL;
  glow.material = look.glow;
  glow.parent = node;
  glow.isPickable = false;
  return node;
}

/** A mage's shield: a bubble round it, faintly blue, brightest at its rim. */
function shieldBubble(scene: Scene, id: string): Mesh {
  const bubble = MeshBuilder.CreateSphere(`mage-shield-${id}`, { diameter: 2.5, segments: 12 }, scene);
  bubble.material = mageLook(scene).bubble;
  bubble.isPickable = false;
  bubble.visibility = 0;
  return bubble;
}
