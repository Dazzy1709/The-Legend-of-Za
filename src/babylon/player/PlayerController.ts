// src/babylon/player/PlayerController.ts
import {
  type AbstractMesh,
  ArcRotateCamera,
  Camera,
  Color3,
  Color4,
  DynamicTexture,
  FresnelParameters,
  KeyboardEventTypes,
  Mesh,
  MeshBuilder,
  type Node,
  ParticleSystem,
  type PBRMaterial,
  Quaternion,
  Ray,
  Scene,
  Space,
  StandardMaterial,
  TransformNode,
  Vector3,
  VertexBuffer,
  VertexData,
} from "@babylonjs/core";
import { type NinjaAnimation, type RootPath, rootPathAt, SkeletalCharacter } from "../characters/SkeletalCharacter";
import type { CharacterSkinId } from "../../content/characters/skins";
import { BlockBarrier } from "./BlockBarrier";
import { heavyBlow, notePlayerStrike } from "../combat/strikeSignal";
import { LAKE_LEVEL, isDeepWater, sampleGroundHeight, sampleTerrainHeight, smoothstep, tooSteepToClimb } from "../world/TerrainBuilder";
import { outsideEladoria } from "../../content/world/coast";
import { hashenzaRoof, hashenzaSolid, nearHashenza } from "../../content/world/hashenza";

/** One hit of a melee chain: its clip, how fast it plays, when it's cut off (ms at that pace), when the blade lands (a share of that),
 * and where in the clip it starts (s — a clip with several blows is played a blow at a time). */
interface ChainHit {
  animation: NinjaAnimation;
  speed: number;
  cutoffMs: number;
  hitFraction: number;
  /** Clip seconds of wind-up skipped at its start: the swing's under way at once (the blow lands that much sooner). */
  skip?: number;
}

/** How far the player keeps from Hashenza's walls (they have no colliders — see hashenzaSolid): about the body's own half-width. */
/** The magic whose jump floats (a gathering, then up and drifting down); the others jump as anyone does. */
const FLOATS = new Set<MagicElement>(["fire", "haze", "kush", "wind"]);
const PLAYER_WALL_GAP = 0.5;
import {
  LEFT_FIST_GRIP,
  LEFT_HAND_GRIP_OFFSET,
  MELEE_FIST_GRIP,
  MELEE_HAND_GRIP_OFFSET,
  createWeapon,
  heldMeleeRotation,
  heldUprightRotation,
  type WeaponHandle,
  type WeaponKind,
} from "../combat/Weapons";
import { AWAKEN_LEVEL, type WeaponAbility, WEAPON_DEFS, isMelee, isStaff, staffDrainFactor, weaponAbilityAt, weaponReach, weaponTierIndex } from "../../content/items/weaponCatalog";
import { StaffBeam } from "../combat/StaffBeam";
import { ElementBursts, type BurstElement } from "../combat/ElementBursts";
import { LightningHits } from "./LightningHits";
import { HealFx } from "./HealFx";
import { AIR_KICK_LOOK, LandingDustFx } from "./LandingDustFx";
import { GroundRuptureFx, RUPTURE_SPEED } from "./GroundRuptureFx";
import { RollWindFx } from "./RollWindFx";
import { ImpactWaveFx, type WaveLook } from "./ImpactWaveFx";
import { FireFx } from "../combat/FireFx";
import { BladeAuraFx, bladeElement } from "./BladeAuraFx";
import { StaffSpells, type SpellHost } from "../combat/StaffSpells";
import { MAGIC_SURGE, inLostRuins } from "../../content/world/geography";
import { rayHitDistance } from "../core/ColliderIndex";
import { COMBAT_CONFIG, getGunConfig, GUN_CONFIGS } from "../combat/CombatConfig";
import { CombatManager, bodyAt, type Combatant } from "../combat/CombatManager";
import { EventBridge } from "../core/EventBridge";
import { maxHealthForEndurance, sprintSecondsForCardio, statForLevel, type ProgressionSystem } from "../progression/Progression";
import { collidersNear, roundPushOut, solidBlocks, solidTopUnder } from "../core/ColliderIndex";
import { QUALITY } from "../core/Quality";
import { shieldFactor } from "../../content/items/shield";
import { caveFloorAt } from "../../content/world/giant";
import { getCaveMesh } from "../world/GiantBuilder";
import { BEAM, MagicPowers } from "../combat/MagicPowers";
import { ELEMENT_POWER, FIRE_POWER, HAZE_MAGIC, MAGIC_ELEMENTS, KUSH_POWER, MAGIC_MIN_TO_USE, MAGIC_SECONDS, type MagicElement } from "../../content/magic";

const MOVE_SPEED = 4.6; // units/sec walking, at full acceleration (was 3 — felt sluggish)
const SPRINT_MULTIPLIER = 2.15; // sprint ~10 units/sec (was 2.6: too quick to steer in a fight)
const WALK_ANIMATION_SPEED = 1.2; // the walk clip's pace: a calmer stride (the legs and arms a little slower) at the same walking speed
const JUMP_SPEED = 9;
/** For this long after he lands, his feet are held to the ground frame by frame (see SkeletalCharacter.groundSnap). */
const LANDING_SNAP_MS = 550;
/** A landing's weight: nothing to speak of from this drop (m), all of it from this one; and how fast the knees give (s). */
const LANDING_LIGHT = 0.5;
const LANDING_HEAVY = 6;
const LANDING_GIVE = 0.07;
const GRAVITY = -25;
/**
 * The shield (B or the shield button, whatever's in his hands — or the right mouse button with a blade, an axe or a hammer): an orb of
 * Haze light all round him, as Super Smash Bros.' shield — it catches blows from every side. He stands still behind it (it's no walk);
 * up and down quickly, so it's a moment's answer in a fight. Each blow caught costs the armour bar what it would have done; what the bar
 * can't hold goes on through, BLOCK_OVERFLOW of it, to his health. The bar fills again once he's let it down a while; emptied, the shield
 * breaks and can't go up again till it's back to BLOCK_REARM. The Waffenschmied strengthens it (content/items/shield).
 */
const BLOCK_OVERFLOW = 0.6;
/** Everything he deals — blade, fists, gun, staff, magic — this much harder than his strength and weapon alone (the user, 2026-11-27: his base damage higher, twice). */
export const PLAYER_DAMAGE_BOOST = 1.6; // (1.3 on 2026-11-27, raised again to 1.6 the same day — the user: more base damage)
/** How much of a swing's follow-through (after its blow) plays out — the rest is cut. (0.62 till 2026-11-26: the user found the swings
 * cut off too soon — nearly all of it now.) */
const SWING_TAIL = 0.92;
const BLOCK_REGEN_DELAY = 2;
/** The bar fills slowly standing about (~40 s), faster on the move (walking: ×2.1, running: ×2.9) — of the bar a second. */
const BLOCK_REGEN_SHARE = 0.025;
const BLOCK_REGEN_WALKING = 2.1;
const BLOCK_REGEN_RUNNING = 2.9;
const BLOCK_REARM = 0.3;
/** After he lets the shield go it still holds this long (s). */
const BLOCK_GRACE = 0.1;
/** The shield's clips (the mages' own — see Enemy's shield): up (0.5 s of clip — snappy), and back down (1.3 s of it, quick). */
const BLOCK_RAISE_SPEED = 2.4;
/** The last of a swing (s) the shield may cut short — a hair, no more: before that the swing plays out. */
const SHIELD_SWING_TAIL = 0.1;
const BLOCK_LOWER_SPEED = 4.5;

/** The armour bar's size: from the defense stat and the level (× the shield's level — see content/items/shield). */
export function armourFor(defense: number, level: number): number {
  return Math.round(defense * 2.2 + level * 3.3);
}

/** The ground this far below his feet (m) and he's falling, not walking down; a drop of more than FALL_SAFE hurts, FALL_DEADLY kills. */
const FALL_START = 1.6;
const FALL_SAFE = 14;
const FALL_DEADLY = 45;
/**
 * Each jump clip's own moments (s, read off its hips): where it's played from as he springs (its feet leaving the ground — the crouch
 * before it is already behind him by the time he's off), the top of the jump, the fall's pose (held
 * there while he's still well up), and the feet coming down — timed to meet the ground as he really does (see timeJumpClip).
 */
const JUMP_CLIP_TIMES: Partial<Record<NinjaAnimation, [start: number, peak: number, fall: number, land: number]>> = {
  jumping: [0.48, 0.75, 0.97, 1.12],
  jumpingForward: [0.02, 0.35, 0.55, 0.66],
  jumpingBackward: [0.09, 0.32, 0.47, 0.57],
  jumpingIdle: [0.03, 0.27, 0.45, 0.57],
  moveFrontFlip: [0.13, 0.55, 1.08, 1.22],
};
/** How fast (× its own pace) a jump clip runs on from the top of the jump into the fall's pose. */
const JUMP_FALL_PACE = 1;
/**
 * The air slam — a swing in a double jump's air: the combo's fourth swing (MELEE_CHAIN's last), the whole of it, spin and all — from
 * `from` (its clip's own seconds) to the blade about to come down (`hold`), paced (× its own, between `slowest` and `quickest`) to get
 * there just as he lands, gravity × `gravity` meanwhile — and played on through the blow from where he lands. Held at `hold` only if
 * he's still well up even at its slowest.
 */
const AIR_SLAM = { from: 0, hold: 1.13, gravity: 1.3, slowest: 0.6, quickest: 2.5 };
/** The player's clips: the first six are what it takes to be seen walking about; the rest (fighting, the pistol, the Budmobile) load behind them. */
const PLAYER_CLIPS: NinjaAnimation[] = [
  "idle",
  "walkForward",
  "playerWalk",
  "swordDraw",
  "swordSheath",
  "meleeRunJumpAttack",
  "running",
  "jumping",
  "walkBackward",
  "runningBackward",
  "jumpingForward",
  "jumpingBackward",
  "jumpingIdle",
  "pistolIdle",
  "pistolAiming",
  "pistolStrafeLeft",
  "pistolStrafeRight",
  "pistolStrafeForward",
  "pistolStrafeBackward",
  "pistolRun",
  "reload",
  "punching",
  "hookPunch",
  "meleeAttackDownward",
  "meleeAttackHorizontal",
  "meleeAttack360",
  "meleeShieldSlash",
  "swordBlockRaise",
  "swordBlockHold",
  "swordBlockLower",
  "torchIdle",
  "torchWalkBack",
  "torchWalkLeft",
  "torchWalkRight",
  "torchWalk",
  "headHit",
  "fallingBackDeath",
  "budMount",
  "budHover",
  "budDismount",
  "horseMount",
  "horseSit",
  "horseSitSword",
  "horseDismount",
  // The footwork (see updateFootwork) — each only once it's been converted and packed (npm run animations); until then he goes without.
  "moveRollStanding",
  "moveFrontFlip",
  "moveTurnLeft",
  "moveTurnRight",
  "moveStopWalking",
  "moveStopRunning",
  "moveChangeDirWalk",
  "moveChangeDirRun",
  "moveFastRun",
  "moveStartWalking",
  "moveJog",
];

/** The ability bar's slots (see getAbilityBar): the attack (F), the second (Q), the third (E), the fourth (R — kush only), the float (Space). */
export type AbilitySlot = "attack" | "second" | "third" | "jump";

const GROUND_OFFSET = 1; // capsule half-height above the terrain surface
/** First person: the eye a little in front of the head's middle (so the face isn't in view) and a little up from it. */
/** What the camera can't be inside: houses, walls, rock — not the trees' trunks (it would lurch in at every one) nor the Budmobile. */
function isCameraSolid(m: AbstractMesh): boolean {
  return m.checkCollisions && m.name !== "player" && !m.name.startsWith("wilds-collider") && !m.name.toLowerCase().includes("budmobile");
}
const FP_EYE_FORWARD = 0.2;
const FP_EYE_RAISE = 0.08;
/** Where his eyes are over his middle (m) before his head's been found. */
const FP_EYE_HEIGHT = 0.62;
const FP_NEAR = 0.18;
/** The view's width in first person (across the screen) and its height behind him (Babylon's own default). */
const FP_FOV = (80 * Math.PI) / 180;
const TP_FOV = 0.8;
/** The staff held in view (camera space: right, up, forward — m), and its lean: forward (pitch) and across (roll). */
const VIEW_STAFF_AT = new Vector3(0.38, -0.72, 0.85);
const VIEW_STAFF_PITCH = 0.3;
const VIEW_STAFF_ROLL = -0.12;
/** Its size in view (the hand it's usually in is scaled with his model). */
const VIEW_WEAPON_SCALE = 0.9;
/** In a Holy Haze circle: blows this much harder, and hits taken cut to this share. */
const HAZE_DAMAGE_BUFF = 1.25;
const HAZE_DEFENSE_BUFF = 0.7;
/** …on his feet this much quicker; and all of it lasts this long (s) after he's stepped out. */
const HAZE_AGILITY_BUFF = 1.15;
const HAZE_LINGER = 2;
// The movement's feel, after the original Fable (the user's wish): grounded and deliberate — some weight to get going and to stop, and a turn's a curve he runs round, not a cut. In a fight it all answers quicker (× FIGHT_RESPONSE), so a dodge and a step in still come when asked.
const ACCEL = 7; // how fast velocity ramps up toward the target (2026-11-26: looser — was 10)
/** …and with his momentum up (a run kept going — see momentum): quicker still. */
const ACCEL_MOMENTUM = 9; // (was 12)
/** In a fight (see inFight): all of these answer this many times quicker, eased in and out over a moment. */
const FIGHT_RESPONSE = 1.9;
const DECEL = 6.5; // …and down to a stop: his weight carries a little (was 10 — stiff, he stopped dead)
const MOUSE_SENSITIVITY = 0.0048;
/** Touch-drag look speed at sensitivity 1 — Babylon's angularSensibility, where lower turns faster (its default, 1000, felt sluggish). */
const TOUCH_LOOK_SENSIBILITY = 230; // was 400 — on a phone a swipe should swing the view round, not nudge it
const AIM_SENSITIVITY_MULTIPLIER = 0.7; // a little slower while aiming, for precision — not so slow it feels stuck
const TERRAIN_FOLLOW_SPEED = 12; // how fast Y catches up to the ground when not jumping
/** How quickly a run swings round to a new direction (see the movement's easing) — per second, as an exponential's rate. */
const MOVE_TURN_RATE = 7.5; // (2026-11-26: looser, a curve not a cut — was 11) // (with his momentum up: quick — a change of way on the run is a cut, not a curve — but damped a touch: 75 was a snap)
/** …and without it (from a walk, from standing): a touch more weight to a turn — still a cut, hardly a curve (was 22: it swung wide). */
const MOVE_TURN_BASE = 9.5; // (was 14)
/** The sprint picks up: a stride or two at a walk's pace first (s), then up to the run by this long held. */
const SPRINT_WALK_FIRST = 0.03;
const SPRINT_RAMP = 0.5; // (eased up to it — a quicker ramp read as a jolt into the run)
/** His momentum: built up over this long (s) running flat out, and gone over this long once he isn't (see momentum). */
const MOMENTUM_BUILD = 0.6;
const MOMENTUM_FADE = 0.35;
const FACING_TURN_RATE = 15; // (2026-11-28: sharper again — 9.5 felt slow; 2026-11-26: was 13) // (eased exponentially: the body round with the cut, a little weight in it — 50 snapped round)
/** …never turning slower than this (rad/s): the turn ends crisply, on the new way, not creeping the last of it (a touch of a MOBA's clean pivot). */
const FACING_TURN_MIN = 5; // (3 till 2026-11-28)
/**
 * How quickly the camera's look-at point follows him (per second, exponential): along the ground, and up and down — Dark Souls' soft
 * lag, the view trailing his run a little and catching up as he stops (a roll carries him off ahead of it and it follows).
 */
const CAMERA_FOLLOW_RATE = 16; // (2026-11-17: 12 that morning, 6.5 and 4 before — it still felt heavy)
const CAMERA_FOLLOW_RATE_UP = 12;
/** Looking round: how quickly the view turns through what the mouse (or a thumb) asked for — a few frames, smooth (per second). Aiming: quicker. */
// (2026-11-17: the mouse no longer goes through this at all — it turns the view 1:1, at once; this eases thumbs and auto-aim only. Was 20.)
const LOOK_SMOOTH = 38;
const LOOK_SMOOTH_AIM = 45;
/** The furthest (m) the camera's look-at point trails him. */
const CAMERA_MAX_LAG = 0.4; // (was 0.6, 1.4)
const CAMERA_TARGET_HEIGHT = 1.55; // over his shoulders — he sits a little low in the picture, the way ahead open above him
/** Left alone this long (s), the camera drifts round behind the way he runs (see applyCameraDrift) — and how quickly (per second). */
const CAMERA_DRIFT_AFTER = 1.8; // (2026-11-17: was 0.7 — swinging round behind him so soon fought the player's own hand and felt heavy) // (soon: as in Fable, the view keeps swinging round behind the way he runs)
// (Gentle: it turned the view under him as he walked — and with it the way "forward" goes, so a straight walk curved.)
/** Riding a horse: how soon (s, left alone) and how quickly the view swings round behind it (see applyRideCamera). */
const RIDE_DRIFT_AFTER = 0.9;
/** …and how quickly the view follows it along and up and down (softer than on foot: see followCameraTarget). */
const RIDE_FOLLOW_RATE = 7;
const RIDE_FOLLOW_RATE_UP = 3;
const RIDE_DRIFT_RATE = 1.5;
const CAMERA_DRIFT_RATE = 0.4; // (was 0.85)
/** Locked on: how quickly it swings round behind him to look past him at his foe (per second). */
const CAMERA_LOCK_RATE = 3.5;
/** The closest the player can zoom the camera in (the ground can still pull it closer — see applyCameraGroundClamp). */
const CAMERA_MIN_RADIUS = 3;
/** How far above the ground the camera always stays. */
const CAMERA_GROUND_CLEARANCE = 0.35;
/** The closest the ground may push the camera in toward the player. */
const CAMERA_GROUND_MIN_RADIUS = 0.6;
/** The player level the combo's fourth swing unlocks at (before it, the third ends the combo). */
export const FOURTH_SWING_LEVEL = 8;
const CHARACTER_Y_OFFSET = -0.97; // (measured: the rig's soles sit ~2cm under its anchor, so this puts them on the ground) — converts the capsule's tracked center to the character rig's feet-level anchor
const AIM_CAMERA_RADIUS = 4.5;
const AIM_RADIUS_EASE_RATE = 6;
const MUZZLE_FLASH_LIFETIME = 0.06;
const BULLET_RANGE = 40;
const BULLET_SPEED = 260; // units/sec — a 40-unit shot is there in ~0.15 s (was 140: it looked sluggish)
// A bright core plus a trailing streak — much bigger than a single small
// shape, so there's actually something visible for the few frames a
// short-range shot is in flight at this speed.
const BULLET_CORE_DIAMETER = 0.07; // (only how it looks: what it hits is the ray, unchanged)
const BULLET_STREAK_LENGTH = 1.1;
const BULLET_STREAK_DIAMETER = 0.035;
const SHELL_GRAVITY = -20;
const SHELL_GROUND_CLEARANCE = 0.02;
const SHELL_EJECT_SPEED = 2.2; // sideways speed, units/sec
const SHELL_EJECT_UP_SPEED = 2.4;
const SHELL_LIFETIME_AFTER_LAND = 2.5; // seconds a landed shell stays visible before it fades away
const MOVE_ANIM_THRESHOLD = 0.3; // units/sec below which the character is considered "not moving" for animation purposes
const DIRECTION_DEADZONE = 0.25; // how strongly a movement vector must lean forward/back vs left/right before that axis "wins" the animation pick
/** A roll pressed while the body's still busy (a swing's blow going out) waits this long (s) for it to be free. */
const ROLL_BUFFER_SECONDS = 0.3;
/**
 * The roll's pace (× its clip's own: a quick dodge, not a tumble — from standing, its crouch to set off skipped too, see beginFootwork),
 * and what it takes from the stamina bar (seconds of sprint).
 */
const ROLL_PACE = 1.9;
const ROLL_STAMINA = 1.2;
/** A roll whose clip carries no travel of its own (an in-place download): how far it takes him (m), off hard and easing out. */
const ROLL_FALLBACK_DISTANCE = 4.2;
/** The roll's reach against its clip's own (×): a real leap clear. */
const ROLL_TRAVEL = 1.6;
/** From this far through a roll (share of its clip), a swing takes him out of it into the fight… */
const ROLL_CANCEL_SHARE = 0.78;
/** …and a direction held picks him up out of it into his walk or run (later: sooner, he popped up into the run out of the roll's middle). */
const ROLL_STEER_SHARE = 0.84;
/** Between one roll and the next (s). */
const ROLL_COOLDOWN = 0.28;
/** Out of a roll the other way: the body comes round over this long (s), at this rate (per second, eased). */
const SOFT_TURN_SECONDS = 0.2;
const SOFT_TURN_RATE = 42; // (snappy: straight into the next thing, in a fight)
/** A swing thrown in that same moment comes round this fast. */
const SOFT_SWING_TURN_RATE = 45;
/**
 * The auto-lock (on by default; off in the settings): a swing with no foe in its cone turns to the first foe that came within
 * AUTO_LOCK_RADIUS of him (m); a spell or a staff's shot fired with a foe within AUTO_AIM_ANGLE of the crosshair (radians — a small
 * circle round it, unseen) goes to the one nearest its middle, the view easing onto him. Neither is drawn.
 */
const AUTO_LOCK_RADIUS = 3;
const AUTO_AIM_ANGLE = 0.13;
const AUTO_AIM_RANGE = 70;
/** Where on a foe the auto-lock puts a shot: his chest (m over his feet, for a man's height — scaled with his size). */
const CHEST_HEIGHT = 1.32;
/** How quickly the body turns onto a swing's locked way (per second, eased — a smooth turn, not a snap). */
const SWING_TURN_RATE = 15;
/** How quickly the body comes round onto a roll's or a footwork turn's own way (per second, exponential): a quarter turn in ~0.08 s. */
const FOOTWORK_TURN_RATE = 38;
/** How long a combo's shield lasts at most (s) — see grantComboShield. */
const COMBO_SHIELD_SECONDS = 10;
/** The stop, the about-turn and the turn on the spot: their pace (× the clip's own) — short and snappy. */
const STOP_PACE = 1.6;
const STOP_WALKING_PACE = 2.9;
/** The sprint's own stop only after a real run: this long (s) flat out — a shorter dash ends in the walk's quicker stop. */
const RUN_STOP_AFTER = 2.5;
/** In the air his feet have nothing to push on: steering's slow and heavy there (velocity easing and turning, per second). */
const AIR_ACCEL = 2.6;
const AIR_TURN = 3.6;
/** In a jump: how much of a push to a side drifts him that way (× the push), and how far a push back slows the take-off's pace (×) — never back the way he came. */
const AIR_SIDE = 0.45;
const AIR_BRAKE = 0.5;
const ABOUT_TURN_PACE = 2.6;
const TURN_PACE = 3.4; // (a quick glance round and he's off — the turn's no wait before the walk)
/** The footwork clips' own travel, how much of it moves him: a stop's slide and an about-turn's plant, only some — he steers, not the clip. */
const STOP_TRAVEL = 0.5;
/** A walk's stop slides less again: a step and he's still. */
const WALK_STOP_TRAVEL = 0.3;
/**
 * Setting off from standing (walking or into a run): the start clip's lean and push-off, quick — a tiny, sharp build-up before the
 * stride, not a glide straight off at speed. Its span (s of the clip: the still stand before and the walk after left out), its pace
 * (quicker into a run), and how quickly he's turned to the way he's going.
 */
const START_FROM = 0.32;
const START_UNTIL = 1.0;
const START_PACE = 3.1;
const START_SPRINT_PACE = 3.5; // (set off at a run: its load-up a little quicker)
const START_FACE_SECONDS = 0.1;
const ABOUT_TURN_TRAVEL = 0.2; // (its plant and push-off hardly carry him: a turn on the spot, not a loop)
/** A foe this close (m), or one locked onto: a fight — the stops and turns stay out of it (the roll doesn't), every press answered at once. */
const FIGHT_RANGE = 22;
/** An about-turn on the move: asked to go at least this far round (radians) from the way he's going. */
const ABOUT_TURN_ANGLE = (5 * Math.PI) / 6; // (only a real about-turn plants his feet: any less, he just runs round it)
/** A turn on the spot: standing (at least STILL_FOR_TURN s), asked to go at least this far round (radians) from the way he faces. */
const TURN_ON_SPOT_ANGLE = Math.PI / 2;
const STILL_FOR_TURN = 0.3;
/** The fast run's own pace across the ground (m/s) — its clip runs on the spot, so this is its stride's: the run's, a quicker cadence. */
const FAST_RUN_OWN_SPEED = 9; // (its stride's real reach: at 6.4 the legs ran far too quick for the ground covered)
/** His walk ("Run Forward" — moveJog), this much quicker than the walk it replaced. */
/** His walk (m/s): his own Walking clip's stride, a little quickened — the user (2026-11-27) wanted a real walk, the speed fitting the
 * clip. (Was MOVE_SPEED × 1.38, a jog: 6.3 m/s.) The clip's own pace across the ground, till it's read off the clip. */
const PLAYER_WALK_OWN_SPEED = 1.5;
const PLAYER_WALK_SPEED = PLAYER_WALK_OWN_SPEED * 1.3 * 1.3 * 1.2 * 1.2; // (30 % quicker again, 2026-11-27: ~2.5 m/s; later 20 % more, ~3 m/s; 2026-11-28 20 % more again, ~3.65 m/s)
/** How much further each step of his walk carries him than the clip's own stride (the user, 2026-11-28: more ground every step — not quicker steps). */
const PLAYER_WALK_STRIDE = 1.18;
/** The walk's steps against its clip's own: longer (×), its legs a slower cadence for the ground they cover. */
const WALK_STRIDE = 1.35;
// How long after firing a shot sprinting is disallowed — a short beat so
// a shot reads as a deliberate stop-and-fire, without making it feel slow
// to break back into a run.
const SPRINT_LOCKOUT_AFTER_SHOT = 0.15;
/** The bones a shot (and a reload) animates — both arms from the shoulders down. Legs, hips, spine and head keep the walk/run/strafe clip, so walking and shooting both show at once. */
const SHOT_OVERLAY_BONES = ["mixamorig:LeftShoulder", "mixamorig:RightShoulder"];
/** The staff arm (the left), held in its idle pose while the rest of him walks or runs. */
const STAFF_ARM_BONES = ["mixamorig:LeftShoulder"];
/** Small upward camera kick per shot (radians) — recoil feel without throwing off aim. */
const SHOT_RECOIL = 0.012;
/** How fast (per second, eased) the body turns back to face the crosshair with a gun out — quick, but not an instant snap. */
const GUN_FACE_TURN_RATE = 18;
/** How many seconds of sprint a second of sprinting costs (×): 2 since 2026-11-27, was 1. */
const STAMINA_DRAIN = 2;
/** After running out of stamina, sprinting is allowed again once it's refilled to this fraction. */
const EXHAUSTION_RECOVERED = 0.3;
/** How far the arms kick up per shot (radians), and how fast that settles back (per second, exponential). */
const ARM_RECOIL_KICK = 0.16;
/**
 * Where the support (left) hand holds the gun, relative to the gun hand:
 * a little along the barrel, out to the left, and a touch below — the
 * left palm cupping the right hand on the grip. The left arm is bent to
 * reach it each frame (two-bone IK), so both hands are on the weapon
 * whatever the clip, the aim pitch or the recoil.
 */
const SUPPORT_GRIP_FORWARD = 0.03;
const SUPPORT_GRIP_LEFT = 0.07;
const SUPPORT_GRIP_DOWN = 0.035;
const ARM_RECOIL_RECOVERY = 14;
/** After a shot the arms stay in the aiming pose this long (seconds), then go back to the walk/run/idle arms — unless still aiming. */
const AIM_POSE_HOLD_AFTER_SHOT = 0.6;
/** The torso pitches with the camera so the gun points where you look — this caps how far (radians) up or down. */
const MAX_AIM_PITCH = 0.9;
/** The hit reaction always shows for at least this long, then moving cuts it short so the run picks straight back up. */
const HEAD_HIT_MIN_SECONDS = 0.3;
// How long after a melee combo's first hit finishes the player has to
// land the follow-up before the chain resets back to the first attack —
// Skyrim/Smite-style: you can't cancel into the next hit early (the
// first swing always plays out fully), but there's a real window
// afterward to continue the combo rather than it always resetting
// instantly.
const MELEE_COMBO_WINDOW = 2.0;
// The longest single swing in MELEE_CHAIN is under 2.5s (the finisher's
// own cutoffMs) — 3.5s gives real margin above that while still being
// far short of "the player would notice their character standing
// there not attacking." This is a safety net, not a normal-path timer:
// meleeLockedFacing is meant to clear via the swing's own onComplete
// callback every time. But that callback only fires if nothing else
// has called .play() on the player's character since the swing
// started (SkeletalCharacter.play() invalidates any pending callback
// from an earlier call the moment a newer one starts) — so any
// interruption of the melee animation mid-swing, from any source,
// permanently stranded meleeLockedFacing as non-null with nothing to
// ever clear it again. And because update() force-holds facingYaw
// equal to meleeLockedFacing every single frame while it's set, a
// stuck lock didn't just misdirect one swing — it froze the player's
// entire body facing in place forever, silently making every future
// attack, at any enemy, aim at whatever direction happened to be
// locked at the moment it got stuck.
const MELEE_LOCKED_FACING_MAX_HOLD = 3.5;
// Same underlying risk as meleeLockedFacing above, and the more severe
// half of it: actionAnimationPlaying = false lives in that exact same
// onComplete callback (plus an equivalent one on the gun-firing path),
// so anything that stops that callback from firing leaves this stuck
// true too — and attack()'s very first line is `if
// (this.actionAnimationPlaying) return`, so a stuck-true value doesn't
// just misdirect the next swing, it blocks every future swing from
// starting at all, melee or gun. 4.0s covers the longest melee swing
// (under 2.5s) plus real margin, same reasoning as the constant above.
const ACTION_ANIMATION_MAX_HOLD = 4.0;
// Safety net for playingHeadHit — same reasoning as
// MELEE_LOCKED_FACING_MAX_HOLD/ACTION_ANIMATION_MAX_HOLD: the flag is
// supposed to clear via headHit's own onComplete callback, but that
// callback only fires if nothing else called .play() on this character in
// the meantime. Since playingHeadHit also drives isInvulnerable(), a
// stuck-true value would make the player permanently unable to take
// damage. The clip plays for about 1s (HEAD_HIT_SPEED); 2.2s is margin.
const HEAD_HIT_MAX_HOLD = 2.2;
/**
 * The melee indicator: a flat fan (reach 1 m, ±`halfAngle` either side of +Z), faint inside and brighter toward its rim, with a fine
 * bright edge — scaled to the weapon's reach and turned with the swing (see update()).
 */
/**
 * The sprint attack's line on the ground: a strip 1 m long and 1 m either side (scaled to its length and width when laid down — see
 * fitSwingCone), its two long sides fine bright lines, faint between, fading out toward its far end; cut along its length so it lies
 * over the ground's bumps.
 */
function createLeapLine(scene: Scene): Mesh {
  const steps = 24;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  // Across: the outer edge, the inner edge, the middle, mirrored — five columns.
  const xs = [-1, -0.975, 0, 0.975, 1]; // (its edges thin lines — ±0.94 till 2026-11-28)
  const alphaAt = [0.32, 0.32, 0.1, 0.32, 0.32];
  for (let j = 0; j <= steps; j++) {
    const z = j / steps;
    const fade = j === 0 ? 0.3 : 1 - Math.pow(z, 3) * 0.85;
    for (let c = 0; c < xs.length; c++) {
      positions.push(xs[c], 0, z);
      colors.push(1, 0.96, 0.85, alphaAt[c] * fade);
    }
  }
  for (let j = 0; j < steps; j++) {
    for (let c = 0; c < xs.length - 1; c++) {
      const a = j * xs.length + c;
      const b = a + xs.length;
      indices.push(a, b, b + 1, a, b + 1, a + 1);
    }
  }
  const mesh = new Mesh("player-leap-line", scene);
  const data = new VertexData();
  data.positions = positions;
  data.colors = colors;
  data.indices = indices;
  data.normals = positions.map((_, i) => (i % 3 === 1 ? 1 : 0));
  data.applyToMesh(mesh, true);
  mesh.hasVertexAlpha = true;
  return mesh;
}

function createSwingCone(scene: Scene, halfAngle: number): Mesh {
  const steps = 28;
  const positions: number[] = [0, 0, 0];
  const colors: number[] = [1, 1, 1, 0.02];
  const ring = (r: number, alpha: number) => {
    const start = positions.length / 3;
    for (let i = 0; i <= steps; i++) {
      const a = -halfAngle + (2 * halfAngle * i) / steps;
      positions.push(Math.sin(a) * r, 0, Math.cos(a) * r);
      colors.push(1, 0.96, 0.85, alpha);
    }
    return start;
  };
  // (Its rim a thin line — 4 % of its reach till 2026-11-28, now 1.5 %.)
  const mid = ring(0.95, 0.12);
  const edgeIn = ring(0.985, 0.32);
  const edgeOut = ring(1, 0.32);
  const indices: number[] = [];
  for (let i = 0; i < steps; i++) {
    indices.push(0, mid + i, mid + i + 1);
    indices.push(mid + i, edgeIn + i, edgeIn + i + 1, mid + i, edgeIn + i + 1, mid + i + 1);
    indices.push(edgeIn + i, edgeOut + i, edgeOut + i + 1, edgeIn + i, edgeOut + i + 1, edgeIn + i + 1);
  }
  // The two straight sides, as fine bright lines (a whole circle has none).
  for (const a of halfAngle < Math.PI - 0.01 ? [-halfAngle, halfAngle] : []) {
    const s0 = positions.length / 3;
    const nx = Math.cos(a) * 0.009;
    const nz = -Math.sin(a) * 0.009;
    positions.push(-nx, 0, -nz, nx, 0, nz, Math.sin(a) - nx, 0, Math.cos(a) - nz, Math.sin(a) + nx, 0, Math.cos(a) + nz);
    colors.push(1, 0.96, 0.85, 0.05, 1, 0.96, 0.85, 0.05, 1, 0.96, 0.85, 0.3, 1, 0.96, 0.85, 0.3);
    indices.push(s0, s0 + 1, s0 + 3, s0, s0 + 3, s0 + 2);
  }
  const normals = positions.map((_, i) => (i % 3 === 1 ? 1 : 0));
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.colors = colors;
  data.normals = normals;
  const mesh = new Mesh("player-melee-radius", scene);
  data.applyToMesh(mesh, true); // (updatable: it's laid over the ground each time Clipper moves — see fitSwingCone)
  mesh.hasVertexAlpha = true;
  return mesh;
}

/** About how far an enemy's body reaches out from its middle — the swing cone counts it hit once its body does. */
const ENEMY_BODY_RADIUS = 0.4;

/** Body facing at spawn. */
const SPAWN_FACING_YAW = -Math.PI / 2;
/** The gameplay camera's resting tilt and distance. */
const CAMERA_REST_BETA = 1.4; // (low, right behind him: looking along the land, not down on it)
const CAMERA_REST_RADIUS = 6.5; // (7.5 till 2026-11-27: the user wanted it a bit closer)
/** His body's reach (m) against a ruin's given footprints (ColliderIndex.solidBlocks). */
const PLAYER_SOLID_RADIUS = 0.35;
/** The distance the settings allow (m). */
export const CAMERA_DISTANCE_RANGE = { min: 4, max: 14 };

/**
 * The orbit-camera angle that puts the camera straight behind a body
 * facing `yaw` (yaw: 0 = +Z, atan2(x, z) convention), looking the way it
 * faces. The camera looks along (-cos alpha, -sin alpha).
 */
export function cameraAlphaBehind(yaw: number): number {
  return Math.atan2(-Math.cos(yaw), -Math.sin(yaw));
}

interface ActiveBullet {
  core: Mesh;
  streak: Mesh;
  direction: Vector3;
  start: Vector3;
  end: Vector3;
  elapsed: number;
  duration: number;
  willHit: boolean;
  /** The enemy this bullet will hit on arrival, if any — damage is applied when the bullet visibly lands, not when it's fired. */
  target: Combatant | null;
  /** Raw damage this bullet deals on arrival (strength + the gun's level damage), and the gun that fired it. */
  damage: number;
  weapon: WeaponKind;
}

interface ActiveShell {
  mesh: Mesh;
  velocity: Vector3;
  angularVelocity: Vector3;
  landed: boolean;
  ageSinceLanded: number;
}

/** Orients a mesh built along its local Y axis (a cylinder, by default) to point along `direction`, in place. */
function orientAlongDirection(mesh: Mesh, direction: Vector3) {
  const up = Vector3.Up();
  const dot = Vector3.Dot(up, direction);
  if (dot < 0.9999 && dot > -0.9999) {
    const rotAxis = Vector3.Cross(up, direction).normalize();
    const angle = Math.acos(dot);
    mesh.rotationQuaternion = null;
    mesh.rotate(rotAxis, angle);
  } else if (dot < 0) {
    mesh.rotate(Vector3.Right(), Math.PI);
  }
}

function isCoarsePointer(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;
}

export class PlayerController implements Combatant {
  readonly id = "player";
  readonly isEnemy = false;
  /** Level, stats, weapon levels — set by GameEngine right after construction (setProgression). */
  private progression: ProgressionSystem | null = null;
  private currentHealth: number = maxHealthForEndurance(statForLevel(1, "endurance"));
  /** Seconds of sprint left (cardio). Empty = exhausted until it refills to EXHAUSTION_RECOVERED. */
  private stamina = sprintSecondsForCardio(statForLevel(1, "cardio"));
  private exhausted = false;
  /** True on frames the player is actually sprinting (input + stamina + not locked out) — drives speed, stamina and the run animation. */
  private sprinting = false;
  private combatManager: CombatManager | null = null;
  private bridge: EventBridge | null = null;
  private getEnemies: (() => Combatant[]) | null = null;
  private lockedTarget: Combatant | null = null;
  private meleeRadiusMesh: Mesh | null = null;
  /** The swing cone's own show (0..1): eased away while the shield's up, back after (see update). */
  private coneShow = 1;
  /** The combo's fourth swing's: a whole circle round him (it hits all round — see FINISHER_REACH), shown instead of the cone when it's next. */
  private finisherRingMesh: Mesh | null = null;
  private meleeRadiusMaterial: StandardMaterial | null = null;
  private deathHandled = false;
  private playingHeadHit = false;
  /** When he last flinched (performance.now), and how long before he can flinch again. */
  private lastFlinchAt = -Infinity;
  private static readonly FLINCH_COOLDOWN_MS = 2500;
  private headHitElapsed = 0;
  private readonly spawnPosition: Vector3;
  private disposedFlag = false;
  /** Seconds left holding the arms in the aiming pose after a shot. */
  private aimPoseHold = 0;
  /** Current upward arm-recoil angle (radians) — kicked by each shot, settles back to 0. */
  private armRecoil = 0;
  private afterAnimationsObserver: import("@babylonjs/core").Observer<Scene> | null = null;
  /** Shared, lazily-created materials for per-shot effects (muzzle flash, bullet, spark, shell) — one each, reused by every shot rather than a new material per mesh that was never disposed. */
  private effectMaterials = new Map<string, StandardMaterial>();
  readonly mesh: Mesh;
  readonly camera: ArcRotateCamera;
  /**
   * Nullable — the real skinned ninja model loads asynchronously (a glTF
   * fetch + per-instance animation retargeting), so it isn't available the
   * instant the controller is constructed. Everything that touches it
   * guards for null; movement/physics/combat logic all work identically
   * whether or not the visual has finished loading, it just won't be
   * visible yet.
   */
  private character: SkeletalCharacter | null = null;
  private pendingShadowRegister: ((mesh: import("@babylonjs/core").AbstractMesh) => void) | null = null;

  private keys: Record<string, boolean> = {};
  /** What each physical key was pressed as (see the keyboard observer): it's let go of as that. */
  private keyByCode = new Map<string, string>();
  /** Keys pressed since they were last looked at — a tap quicker than a frame (a slow one) still counts. */
  private keyTaps = new Set<string>();
  /** This frame's taps (see keyTaps — taken each frame, so none is left over for later). */
  private frameTaps = new Set<string>();
  private inputEnabled = true;
  private velocity = Vector3.Zero(); // horizontal velocity, smoothed toward target each frame
  /** How long the sprint's been held (s), and his momentum (0..1 — see the sprint's pick-up in update). */
  private sprintFor = 0;
  /** How long he's been running flat out without letting up (s) — the run's own stop needs a real run (see RUN_STOP_AFTER). */
  private runFor = 0;
  /** Just out of a roll: the body's still coming round, gently (s left — see SOFT_TURN_SECONDS). */
  private softTurn = 0;
  private momentum = 0;
  private velocityY = 0;
  private jumping = false;
  /** Jumps taken, and the one whose clip is playing (a new take-off restarts it — see updateCharacterVisual). */
  private jumpCount = 0;
  private playedJump = 0;
  /** Locked in once, at the moment the jump starts (based on input at takeoff) — not re-evaluated every frame while airborne. Without this, changing movement direction mid-air (e.g. jumping forward, then pressing sideways) would switch to a different jump clip and restart the animation from frame 0, which read as the jump animation randomly resetting mid-air. Actual movement/translation is completely unaffected by this — it's driven separately by `velocity`, so redirecting in the air already worked fine; only the animation choice needed locking. */
  private airborneAnimation: NinjaAnimation | null = null;
  /** Where the jump clip's been put (its own seconds, -1: not yet), and the air time this jump sprang at (see timeJumpClip). */
  private jumpClipT = -1;
  private jumpRiseFrom = 0;
  /** The way he took off (flat, unit) and how fast — kept through the jump (see the air steering in update); null: from standing. */
  private airDir: { x: number; z: number } | null = null;
  private airSpeed = 0;
  /** The way he's asked to go (the last frame's): the double jump kicks off that way. */
  private airInput = Vector3.Zero();
  /** The air slam's dive under way (see startAirSlam), and how far into its clip it is (s). */
  private airSlam = false;
  private slamClipT = 0;
  /** The air slam's finisher camera already cut in on the way down (see the fall), its blow re-timed on the landing. */
  private slamCamStarted = false;
  private facingYaw = SPAWN_FACING_YAW; // current body facing — eased toward movement direction each frame, held while standing still
  private pointerLocked = false;
  private useMouseLook: boolean;
  private pointerLockChangeHandler?: () => void;
  private mouseMoveHandler?: (e: PointerEvent) => void;
  /** The window losing the focus (switched away from): every key counts as let go — their own let-go never reaches the game. */
  private blurHandler = () => {
    this.keys = {};
    this.keyByCode.clear();
  };
  /** Rounds left in each gun's magazine, by weapon kind — kept across weapon swaps. Missing = full. */
  private ammoInMagazine = new Map<WeaponKind, number>();
  /** Spare rounds for the gun, beyond its magazine. Missing = a full supply (see GunConfig.maxReserve). */
  private ammoReserve = new Map<WeaponKind, number>();
  /** Seconds left on the current reload (0 = not reloading), and the reload's total length. */
  private reloadRemaining = 0;
  private reloadDuration = 0;
  private prevReloadKey = false;
  private prevAimKey = false;
  /** Left mouse button (or the touch attack button) currently held — attack/fire is edge-triggered on its press. */
  private attackHeld = false;
  private prevAttackHeld = false;
  /** Right mouse button currently held — aims while held, like most shooters. */
  private aimHeld = false;
  /** Toggled aim — by the R key, or the touch aim button (touch has no right button to hold). */
  private aimToggled = false;
  private canvasMouseDownHandler?: (e: PointerEvent) => void;
  private mouseUpHandler?: (e: PointerEvent) => void;
  /** Mouse buttons (the `buttons` bitmask) held as of the last pointer event — compared to spot presses and releases. */
  private heldButtons = 0;
  private contextMenuHandler?: (e: MouseEvent) => void;
  private equippedWeapon: WeaponHandle | null = null;
  private aiming = false;
  private preAimRadius: number | null = null;
  private activeBullets: ActiveBullet[] = [];
  private activeShells: ActiveShell[] = [];
  private virtualMove = { x: 0, z: 0 };
  private virtualSprint = false;
  /** True while a one-shot melee/shoot animation is playing — suppresses the movement-driven animation picker until it finishes. */
  private actionAnimationPlaying = false;
  /**
   * A footwork clip playing out (see updateFootwork): a roll, a stop, an about-turn, a turn on the spot — him moved and turned along the
   * clip's own path (`startYaw` its frame; `yawScale` how much of its turn he takes, so it ends facing the way he's asked).
   */
  private footwork: {
    kind: "roll" | "stop" | "aboutTurn" | "turn" | "start";
    clip: NinjaAnimation;
    /** Which way he faced as it began (a start turns him from there to its own way, quickly). */
    faceFrom: number;
    path: RootPath | null;
    startYaw: number;
    yawScale: number;
    travelScale: number;
    /** A roll whose clip carries no travel: how far it takes him (m), drawn here instead. */
    fallback: number;
    pace: number;
    elapsed: number;
    /** Where in its clip (s) it starts — a lead-in with no travel skipped — and where it's done: settled, the rest only standing about. */
    from: number;
    until: number;
    startSpeed: number;
  } | null = null;
  /** Which way the footwork has him facing this frame. */
  private footworkYaw = 0;
  private rollBuffered = 0;
  private rollCooldown = 0;
  /** How long he's been standing still with nothing pressed (s), and whether a direction was pressed last frame. */
  private stillFor = 0;
  private prevInputOn = false;
  /** The fast run's own pace across the ground (m/s, read off its clip) — null till known, 0 if it carries none. */
  private fastRunSpeed: number | null = null;
  /** Safety net for actionAnimationPlaying — see the reset logic in update(). */
  private actionAnimationElapsed = 0;
  /** Counts down after firing a shot — sprinting (both movement speed and animation) is disallowed while this is above 0. See SPRINT_LOCKOUT_AFTER_SHOT. */
  private sprintLockoutTimer = 0;
  /** Index into MELEE_CHAIN of whichever hit plays next if a follow-up press lands within the window — 0 whenever there's no active chain (the next press always starts fresh from MELEE_CHAIN[0] in that case, regardless of what this holds). */
  private comboNextHitIndex = 0;
  /** Counts down once a hit finishes; > 0 means a follow-up press right now continues the chain (plays MELEE_CHAIN[comboNextHitIndex]) rather than restarting it. Reaching 0 resets the chain back to the start. */
  private comboWindowTimer = 0;
  /** The facing direction a melee attack locked in at the moment it started — held fixed for the attack's whole duration (see update()'s facing block) rather than continuing to track movement/camera, the same "commit to a direction" feel Smite's directional abilities have. */
  private meleeLockedFacing: number | null = null;
  /** True while sprinting with a gun and not aiming/shooting — the body faces the run direction instead of the crosshair. */
  private gunSprinting = false;
  /** Seconds left in the current melee swing (0 = not swinging), and which hit of MELEE_CHAIN it is. */
  private meleeSwingRemaining = 0;
  /** How much longer the current swing roots the player: till a little after its blow lands — after that, moving cuts its follow-through short (to kite). */
  private meleeRootRemaining = 0;
  /** The current swing's whole length (s), and the share of it at its end a chained press may cut. */
  private meleeSwingTotal = 0;
  /** Where in its clip the current swing began (s — the air slam's picks up from where he lands; 0 otherwise). */
  private swingClipFrom = 0;
  private static readonly CHAIN_EARLY_SHARE = 0.45; // (the next of the first three may cut in a little sooner: a quick flurry)
  /** The finisher's leap: how much higher it goes than its clip (the rise only — it still comes down where the clip lands, on the blow). */
  private static readonly FINISHER_LEAP = 2.1;
  /** How fast (× its own pace) the current swing's clip plays. */
  private meleeSwingClipRate = 1;
  /**
   * The swings that carry Clipper with them (the finisher's leap): where the clip takes the hips, every 1/15 s of it, measured off the clip
   * itself — how high over (or, landing deep, under) where they started (`lift`, m), and how far forward (`travel`, m, from the start).
   * Retargeting carries only the bones' turns, not the hips' own travel, and that's taken out of the clip besides: the game moves him
   * instead — forward with his capsule, up and down with his body — so the leap goes where it looks like it goes, his feet on the ground
   * at both ends of it.
   */
  private static readonly SWING_PATHS: Partial<Record<NinjaAnimation, { lift: number[]; travel: number[] }>> = {
    // (The sprint attack's: two strides, the leap up and on, the blade slammed down and the landing deep — read off its clip, 2026-11-27.)
    meleeRunJumpAttack: {
      lift: [0,  0.009,  0.009,  -0.007,  -0.034,  -0.058,  -0.056,  -0.051,  -0.085,  -0.157,  -0.237,  -0.291,  -0.285,  -0.101,  0.218,  0.548,  0.81,  0.968,  1.029,  1.045,  1.018,  0.935,  0.747,  0.466,  0.118,  -0.18,  -0.276,  -0.306,  -0.311,  -0.299,  -0.285,  -0.27,  -0.253,  -0.234,  -0.22,  -0.208,  -0.191,  -0.161,  -0.128,  -0.106,  -0.096,  -0.081,  -0.085,  -0.102,  -0.118,  -0.125,  -0.123,  -0.115,  -0.108,  -0.103,  -0.097,  -0.088,  -0.078,  -0.069,  -0.061,  -0.057],
      travel: [0,  0.064,  0.163,  0.303,  0.479,  0.681,  0.883,  1.064,  1.222,  1.374,  1.537,  1.713,  1.905,  2.1,  2.301,  2.494,  2.671,  2.834,  2.983,  3.121,  3.255,  3.392,  3.53,  3.667,  3.814,  3.868,  3.841,  3.818,  3.805,  3.793,  3.785,  3.778,  3.77,  3.762,  3.76,  3.753,  3.734,  3.705,  3.674,  3.651,  3.632,  3.588,  3.54,  3.478,  3.412,  3.358,  3.325,  3.312,  3.31,  3.314,  3.32,  3.328,  3.336,  3.342,  3.348,  3.351],
    },
    meleeShieldSlash: {
      lift: [
        0, 0.004, 0.01, -0.001, -0.011, 0.011, 0.055, 0.111, 0.168, 0.249, 0.365, 0.448, 0.501, 0.508, 0.444, 0.34, 0.203, 0.029, -0.128, -0.255, -0.346, -0.364, -0.347, -0.331, -0.313, -0.269, -0.21,
        -0.125, -0.033, 0.056, 0.098, 0.085, 0.067, 0.058, 0.049,
      ],
      travel: [
        0, 0.083, 0.178, 0.271, 0.356, 0.459, 0.577, 0.699, 0.798, 0.854, 0.877, 0.897, 0.921, 0.952, 0.985, 1.02, 1.049, 1.07, 1.103, 1.147, 1.188, 1.21, 1.223, 1.233, 1.24, 1.251, 1.263, 1.273,
        1.28, 1.287, 1.299, 1.31, 1.313, 1.315, 1.316,
      ],
    },
  };
  /** The share of the current swing's travel it actually goes (less, locked onto someone close: he stops a step short of them). */
  private swingTravelScale = 1;
  /** A swing's small step forward with the stroke: how fast (m/s), and how much longer (s) — up to the moment the blow lands. */
  private meleeLungeSpeed = 0;
  private meleeLungeRemaining = 0;
  /** How far each hit of MELEE_CHAIN steps in (m), and a punch. */
  private static readonly LUNGE_BY_HIT = [0.06, 0.3, 0.45, 0]; // (the opener the faintest lean; the finisher's leap carries him on its own)
  private static readonly PUNCH_LUNGE = 0.32;
  /** The current step's whole length (s) — it's quickest as it starts and eases off into the blow (see the swing's movement). */
  private meleeLungeTotal = 0;
  /** The camera's push in on a blow landing (m), easing back out — the weight of it felt. */
  private swingKick = 0;
  private meleeSwingIndex = 0;
  /** Safety net for meleeLockedFacing — see the reset logic in update(). */
  private meleeLockedFacingElapsed = 0;

  constructor(
    private scene: Scene,
    private canvas: HTMLCanvasElement,
    spawn: Vector3,
  ) {
    this.mesh = MeshBuilder.CreateCapsule("player", { height: 1.8, radius: 0.35 }, scene);
    this.mesh.position = spawn;
    // A clone, not the same reference as this.mesh.position — that one
    // gets mutated continuously by ordinary movement, so it can't also
    // double as "the fixed point to return to on respawn."
    this.spawnPosition = spawn.clone();
    // No checkCollisions here on purpose: moveWithCollisions() below doesn't
    // actually read this flag at all (it always collision-checks against
    // the scene, regardless) — the only thing this flag would do is make
    // the player mesh itself an *obstacle* for other collision-aware
    // objects. Since the camera orbits right around this same mesh
    // (camera.target = player position), that turned the camera's own
    // collision sweep into a fight against its own target — it would jam
    // up almost immediately after the first bit of movement, unable to
    // pull back out to its normal orbit distance. Buildings/walls still
    // block the player fine via their own checkCollisions=true.
    this.mesh.ellipsoid = new Vector3(0.35, 0.9, 0.35);

    // Where a swing lands: a cone on the ground in front of Clipper, like a skillshot's indicator — exactly the reach and arc the hit
    // detection uses (resolveMeleeDamageWindow), so what's shown is what's hit. Made for a reach of 1 m and scaled to the weapon's.
    this.meleeRadiusMesh = createSwingCone(scene, COMBAT_CONFIG.player.attackArcHalfAngle);
    this.meleeRadiusMesh.isPickable = false;
    this.meleeRadiusMesh.isVisible = false; // only shown with a melee weapon or bare fists — see update()
    this.meleeRadiusMaterial = new StandardMaterial("player-melee-radius-mat", scene);
    // Pale and see-through (a guide, not a hazard warning): its colours and fade are in the cone's own vertex colours.
    this.meleeRadiusMaterial.diffuseColor = Color3.Black();
    this.meleeRadiusMaterial.specularColor = Color3.Black();
    this.meleeRadiusMaterial.emissiveColor = new Color3(1, 1, 1);
    this.meleeRadiusMaterial.disableLighting = true;
    this.meleeRadiusMaterial.backFaceCulling = false;
    this.meleeRadiusMaterial.alpha = 0.78; // a touch fainter than its vertex colours alone
    this.meleeRadiusMesh.material = this.meleeRadiusMaterial;
    this.finisherRingMesh = createSwingCone(scene, Math.PI);
    this.finisherRingMesh.isPickable = false;
    this.finisherRingMesh.isVisible = false;
    this.finisherRingMesh.material = this.meleeRadiusMaterial;
    // The capsule stays purely for collision — the visible character is the
    // real skinned ninja model (loading async, below), matching the
    // NPCs/crowd so "Clipper Zaza" reads as part of the same world.
    this.mesh.isVisible = false;

    const mat = new StandardMaterial("playerMat", scene);
    mat.diffuseColor = new Color3(0.85, 0.65, 0.2);
    mat.specularColor = Color3.Black();
    this.mesh.material = mat;

    // Kick off the character load without blocking the constructor — the
    // rest of PlayerController (movement, camera, input) works immediately;
    // the visible model just pops in once it's ready, a moment later.
    // The first six are what it takes to be seen walking about; the rest (fighting, the pistol, the Budmobile) load behind them.
    SkeletalCharacter.create(scene, "player", PLAYER_CLIPS, "ninja", 6)
      .then((character) => {
        this.character = character;
        character.pauseOffscreen = false; // the player's own clips always run (cutscene cameras look away from them)
        character.position = this.mesh.position.add(new Vector3(0, CHARACTER_Y_OFFSET, 0));
        // A weapon may have already been equipped (via the wheel) before the
        // model finished loading — attach it now that there's a hand to
        // attach it to. Same for shadow-caster registration, requested by
        // GameEngine right after construction, before the model exists yet.
        this.attachEquippedWeaponToHand();
        if (this.pendingShadowRegister) character.addShadowCasters(this.pendingShadowRegister);
      })
      .catch((err) => {
        // Most commonly: the scene was disposed while the model was still
        // loading (a fast unmount — React StrictMode's dev-mode double-
        // invoke does this on every initial mount). Nothing to recover —
        // this controller instance is on its way out too — but this keeps
        // it from surfacing as an uncaught promise rejection in the console.
        console.warn("Player character failed to load:", err);
      });

    // Third-person camera. Orbits freely around the player via mouse-drag
    // (desktop, pointer-locked) or touch-drag (mobile) — see
    // setupMouseLook()/attachControl below — completely independent of
    // which way the character's body is currently facing. It starts
    // straight behind the character, looking the way they face.
    this.camera = new ArcRotateCamera("camera", cameraAlphaBehind(SPAWN_FACING_YAW), CAMERA_REST_BETA, CAMERA_REST_RADIUS, this.mesh.position.add(new Vector3(0, CAMERA_TARGET_HEIGHT, 0)), scene);
    // (The double jump's rings made and their shaders compiled now, while the world loads — not on the first double jump, which hitched.)
    this.airKick = new LandingDustFx(scene, AIR_KICK_LOOK);
    this.airKick.warm();
    // (And the sprint attack's: its split in the ground, the slam's wave and burst — the first leap hitched as each was made then.)
    this.rupture = new GroundRuptureFx(scene);
    this.rupture.warm();
    this.landingDust = new LandingDustFx(scene);
    this.landingDust.warm();
    this.impactWave = new ImpactWaveFx(scene);
    this.impactWave.warm();
    this.bursts = new ElementBursts(scene);
    this.bursts.warmUp();
    this.leapLineMesh = createLeapLine(scene);
    this.leapLineMesh.isPickable = false;
    this.leapLineMesh.isVisible = false;
    this.leapLineMesh.metadata = { moves: true };
    this.leapLineMesh.material = this.meleeRadiusMaterial;
    this.camera.lowerRadiusLimit = CAMERA_MIN_RADIUS;
    this.camera.upperRadiusLimit = 16;
    this.camera.lowerBetaLimit = 0.06; // just short of straight down
    // Well past level, so the camera can drop low and look up — the
    // ground pulls it in toward the player there (applyCameraGroundClamp)
    // rather than letting it sink below the floor.
    this.camera.upperBetaLimit = 2.75;
    this.camera.panningSensibility = 0; // orbit-only, never pans away from the player
    this.camera.pinchPrecision = 1e9; // no pinch-zoom: two thumbs on the screen (moving + looking) kept zooming the camera
    this.applyTouchLook();
    this.useMouseLook = !isCoarsePointer();
    this.camera.attachControl(canvas, true); // touch-drag to look on mobile, plus wheel-zoom
    // On desktop the mouse already turns the camera just by moving (see
    // setupMouseLook), so Babylon's own click-drag orbit would double up.
    if (!isCoarsePointer()) this.camera.inputs.removeByType("ArcRotateCameraPointersInput");
    // A fixed distance, the one in the settings (setCameraDistance) — no wheel zoom.
    this.camera.inputs.removeByType("ArcRotateCameraMouseWheelInput");

    // Babylon's default camera inertia is 0.9 — a heavy damping factor
    // applied to all rotation input, meaning any fresh drag/look input has
    // to "wind up" over many frames before it visibly responds. Minecraft's
    // own mouse look has zero smoothing at all — 1:1 direct response — so
    // this needs to be fully off, not just reduced.
    this.camera.inertia = 0;

    this.setupMouseLook();
    // Procedural gun pose (aim pitch + recoil) has to be layered on top of
    // the animation every frame, i.e. right after the animation system
    // has written this frame's bone rotations.
    this.afterAnimationsObserver = scene.onAfterAnimationsObservable.add(() => {
      this.applyGunPose();
      this.hideHead();
      this.holdViewWeapon();
      this.gripMeleeWeapon();
      this.deepenFinisher();
      this.plantBlade();
      this.squareBeamStance();
    });

    scene.onKeyboardObservable.add((kbInfo) => {
      const e = kbInfo.event;
      const down = kbInfo.type === KeyboardEventTypes.KEYDOWN;
      // The roll's key: the one bottom left, beside Shift — read by where it sits, so it's Y on a German keyboard and Z on an English one.
      // A letter with Alt held types something else on a Mac — Option+D is "∂" — so it's read by where it sits on the
      // keyboard; and a key's let go of as whatever it was pressed as (keyByCode). D held, Alt pressed (once the roll's key), D let go: its "∂" came
      // up instead, "d" stayed down for good — and he walked off to the right on his own.
      let key = e.code === "KeyZ" ? "roll" : e.altKey && /^Key[A-Z]$/.test(e.code) ? e.code.slice(3).toLowerCase() : e.key.toLowerCase();
      if (!down) key = this.keyByCode.get(e.code) ?? key;
      if (key === "alt" || e.altKey) e.preventDefault(); // (not the browser's menu bar)
      if (down) this.keyByCode.set(e.code, key);
      else this.keyByCode.delete(e.code);
      this.keys[key] = down;
      if (down && !e.repeat) this.keyTaps.add(key);
    });
  }

  /**
   * Desktop: click the canvas to lock the pointer, then mouse movement
   * directly sets the camera angle — no smoothing, no easing, the same 1:1
   * response Minecraft's own mouse look has. Touch devices skip this and
   * keep the default drag-to-orbit from attachControl above, since pointer
   * lock isn't a good fit for mobile.
   */
  private setupMouseLook() {
    if (!this.useMouseLook) return;

    // Left button: attack/fire. Right button: aim while held. The first
    // click on an unlocked canvas only captures the mouse — it doesn't
    // also fire a shot.
    //
    // Pointer events, not mouse events: Babylon cancels the canvas's
    // pointerdown, and the browser then drops every mousedown/mousemove/
    // mouseup until the button is released — so holding a button and
    // dragging never turned the camera. Pointer events always arrive.
    // A pointer only gets one pointerdown however many buttons are
    // pressed (a second button arrives as a pointermove), so presses and
    // releases are read off the `buttons` bitmask on every event.
    const applyButtons = (buttons: number) => {
      const pressed = buttons & ~this.heldButtons;
      const released = this.heldButtons & ~buttons;
      this.heldButtons = buttons;
      if (pressed & 1) this.attackHeld = true;
      if (pressed & 2) this.aimHeld = true;
      if (released & 1) this.attackHeld = false;
      if (released & 2) this.aimHeld = false;
    };
    this.canvasMouseDownHandler = (e: PointerEvent) => {
      if (e.pointerType === "touch" || !this.inputEnabled) return;
      this.draggingLook = true;
      if (document.pointerLockElement !== this.canvas) {
        this.heldButtons = e.buttons; // this press only captures the mouse
        this.capturePointer();
        return;
      }
      applyButtons(e.buttons);
    };
    this.canvas.addEventListener("pointerdown", this.canvasMouseDownHandler);
    // Released anywhere, not just over the canvas.
    this.mouseUpHandler = (e: PointerEvent) => {
      // A click on the HUD (the minimap, a weapon slot…) leaves the keys going to the game, not to what was clicked.
      if (this.inputEnabled) setTimeout(() => this.refocus(), 0);
      if (e.pointerType === "touch") return;
      if (e.buttons === 0) this.draggingLook = false;
      applyButtons(e.buttons);
    };
    document.addEventListener("pointerup", this.mouseUpHandler);
    // Right-click aims, so it must never open the browser's context menu.
    this.contextMenuHandler = (e: MouseEvent) => e.preventDefault();
    this.canvas.addEventListener("contextmenu", this.contextMenuHandler);

    this.pointerLockChangeHandler = () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
      if (!this.pointerLocked) {
        this.attackHeld = false;
        this.aimHeld = false;
      }
    };
    document.addEventListener("pointerlockchange", this.pointerLockChangeHandler);

    // The camera follows the mouse whenever it moves over the game — no
    // click needed — and while a button is held it keeps following even
    // once the cursor leaves the game area. Clicking also captures the
    // pointer (pointer lock) for unlimited turning. Moving over the
    // HUD/menus without a button held doesn't turn the camera.
    this.mouseMoveHandler = (e: PointerEvent) => {
      if (e.pointerType === "touch" || !this.inputEnabled) return;
      if (this.draggingLook || this.pointerLocked) applyButtons(e.buttons); // a second button pressed or released mid-hold
      if (e.buttons === 0) this.draggingLook = false;
      if (!this.pointerLocked && e.target !== this.canvas && !this.draggingLook) return;
      const sensitivity = (this.aiming ? MOUSE_SENSITIVITY * AIM_SENSITIVITY_MULTIPLIER : MOUSE_SENSITIVITY) * this.lookSensitivity;
      // (Gathered and turned through in full on the next frame — see applyLook: 1:1 with the hand, no easing; easing read as weight.)
      this.lookDirect.x -= e.movementX * sensitivity;
      this.lookDirect.y -= e.movementY * sensitivity * (this.invertLookY ? -1 : 1);
    };
    document.addEventListener("pointermove", this.mouseMoveHandler);
    window.addEventListener("blur", this.blurHandler);
  }

  /**
   * Hides the cursor and hands all mouse movement to the camera (pointer
   * lock), so the camera can turn without limit and the cursor never hits
   * the window edge. Requested directly inside the click (browsers only
   * allow it during a user action — an earlier version first asked for
   * raw, unaccelerated input, which macOS browsers refuse, and the plain
   * fallback then arrived too late to be allowed, so the lock never took).
   * If locking isn't allowed at all (e.g. an embedded frame), mouse-move
   * look without the lock still works.
   */
  private capturePointer() {
    const request = this.canvas.requestPointerLock?.() as Promise<void> | undefined;
    request?.catch?.(() => {});
  }

  /**
   * Moves the camera's look-at point to the player. Plain `camera.target =`
   * makes Babylon recompute the camera's angle from where the camera stood
   * last frame, which threw away any mouse turning since then whenever
   * the player had moved — so looking around felt stuck while walking or
   * aiming. Passing cloneAlphaBetaRadius keeps the angle and zoom as they
   * are and just moves the camera along with the player.
   */
  private followCameraTarget() {
    // Beaming with the staff, the view eases over Clipper's right shoulder (so the beam from the staff in his left hand reads as a line
    // into the crosshair, not a dot straight down the view); back to centre when it stops.
    const want = this.staffRaised ? PlayerController.BEAM_SHOULDER : 0;
    this.shoulder += (want - this.shoulder) * Math.min(1, (this.lastDt || 0.016) * 5);
    const target = this.mesh.position.add(new Vector3(0, CAMERA_TARGET_HEIGHT, 0));
    // A third-person camera's soft follow: a little behind him (the run reads as motion, not a fixed picture), a little softer up and
    // down (a step, a bump in the road, a landing doesn't jolt the view) — never more than CAMERA_MAX_LAG behind, held there smoothly
    // however fast he goes (it used to snap to him past 4 m: on the Budmobile, every few frames — he seemed to lurch back and forth).
    // On the Budmobile it rides with him (its own sway is motion enough). Snapped only if he's moved far at once (a teleport, a
    // cutscene's hand-back).
    const dt = this.lastDt || 0.016;
    const was = this.followed;
    if (!was || Vector3.DistanceSquared(was, target) > 400 || this.fpActive || this.cameraOverride || (this.externalControl && !this.rideCamera)) this.followed = target.clone();
    else {
      // (On a horse, softer still: the view rides along smoothly rather than with every step of its stride.)
      const k = 1 - Math.exp(-(this.rideCamera ? RIDE_FOLLOW_RATE : CAMERA_FOLLOW_RATE) * dt);
      const ky = 1 - Math.exp(-(this.rideCamera ? RIDE_FOLLOW_RATE_UP : CAMERA_FOLLOW_RATE_UP) * dt);
      was.set(was.x + (target.x - was.x) * k, was.y + (target.y - was.y) * ky, was.z + (target.z - was.z) * k);
      const gap = Vector3.Distance(was, target);
      if (gap > CAMERA_MAX_LAG) Vector3.LerpToRef(target, was, CAMERA_MAX_LAG / gap, was);
      target.copyFrom(was);
    }
    if (Math.abs(this.shoulder) > 0.005) {
      const a = this.camera.alpha;
      // The camera's right, on the ground (it looks along (-cos a, -sin a)).
      target.addInPlace(new Vector3(-Math.sin(a), 0, Math.cos(a)).scale(this.shoulder));
    }
    this.camera.setTarget(target, false, false, true);
  }
  /**
   * Dark Souls' camera. Left alone a moment (no look with the mouse or a thumb), it drifts round behind the way he's going — gently, at
   * full rate from a walk on — but never swings round when he runs at it. Locked onto a foe, it swings behind him to look past him at
   * them, and keeps there.
   */
  private applyCameraDrift(dt: number) {
    const looked = Math.abs(this.camera.alpha - this.driftAlpha) > 1e-5;
    this.lookIdle = looked ? 0 : this.lookIdle + dt;
    const free = !this.aiming && !this.fpActive && !this.cameraOverride && !this.conversationWith && this.conversationWeight === 0 && !this.staffRaised && !this.externalControl;
    if (free) {
      const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
      if (this.lockedTarget) {
        const to = this.lockedTarget.getPosition().subtract(this.mesh.position);
        if (to.x * to.x + to.z * to.z > 0.25) {
          const delta = wrap(cameraAlphaBehind(Math.atan2(to.x, to.z)) - this.camera.alpha);
          this.camera.alpha += delta * (1 - Math.exp(-CAMERA_LOCK_RATE * dt));
        }
      } else if (this.lookIdle > CAMERA_DRIFT_AFTER) {
        const speed = Math.hypot(this.velocity.x, this.velocity.z);
        if (speed > MOVE_ANIM_THRESHOLD * 3) {
          const delta = wrap(cameraAlphaBehind(Math.atan2(this.velocity.x, this.velocity.z)) - this.camera.alpha);
          // (Running at the camera — more than about three-quarters round from it — it stays: he runs toward you, as in Dark Souls.)
          if (Math.abs(delta) < 2.3) this.camera.alpha += delta * (1 - Math.exp(-CAMERA_DRIFT_RATE * Math.min(1, speed / this.moveSpeed(false)) * dt));
        }
      }
    }
    this.driftAlpha = this.camera.alpha;
  }
  /**
   * On a horse (see vehicles/Horse): which way it's heading and how fast — the camera follows him softly, as on foot, and left alone a
   * moment it swings round behind the horse, sooner and quicker the faster it goes (as in Red Dead Redemption 2).
   */
  rideCamera: { yaw: number; speed: number } | null = null;
  private applyRideCamera(dt: number) {
    const ride = this.rideCamera!;
    const looked = Math.abs(this.camera.alpha - this.driftAlpha) > 1e-5;
    this.lookIdle = looked ? 0 : this.lookIdle + dt;
    if (this.lookIdle > RIDE_DRIFT_AFTER && ride.speed > 0.8) {
      const delta = Math.atan2(Math.sin(cameraAlphaBehind(ride.yaw) - this.camera.alpha), Math.cos(cameraAlphaBehind(ride.yaw) - this.camera.alpha));
      const rate = RIDE_DRIFT_RATE * Math.min(1, 0.35 + ride.speed / 9) * Math.min(1, (this.lookIdle - RIDE_DRIFT_AFTER) / 0.6 + 0.15);
      this.camera.alpha += delta * (1 - Math.exp(-rate * dt));
    }
    this.driftAlpha = this.camera.alpha;
  }
  /** A camera knock from outside (a horse's landing, being thrown off it) — see cameraImpulse. */
  kickCamera(o: { alpha?: number; beta?: number; fov?: number; dur?: number; rise?: number }) {
    this.cameraImpulse(o);
  }

  /** The camera's turn as the drift left it last frame — moved since, it's been looked round (see applyCameraDrift); and since when (s). */
  private driftAlpha = 0;
  private lookIdle = 0;

  /** What the mouse or a thumb has asked the view to turn by and it hasn't yet (radians across, down) — see applyLook. */
  private lookPending = { x: 0, y: 0 };
  /** What the mouse has moved since last frame (radians across, down) — turned through in full, at once (see applyLook). */
  private lookDirect = { x: 0, y: 0 };
  /** Turns the view: all of the mouse's movement at once, and part of what thumbs / auto-aim asked (eased: thumbs' events come jerky). */
  private applyLook(dt: number) {
    if (!this.inputEnabled) {
      this.lookPending.x = this.lookPending.y = 0;
      this.lookDirect.x = this.lookDirect.y = 0;
      return;
    }
    let dx = this.lookDirect.x;
    let dy = this.lookDirect.y;
    this.lookDirect.x = this.lookDirect.y = 0;
    if (Math.abs(this.lookPending.x) > 1e-5 || Math.abs(this.lookPending.y) > 1e-5) {
      const k = 1 - Math.exp(-(this.aiming || this.fpActive ? LOOK_SMOOTH_AIM : LOOK_SMOOTH) * dt);
      dx += this.lookPending.x * k;
      dy += this.lookPending.y * k;
      this.lookPending.x -= this.lookPending.x * k;
      this.lookPending.y -= this.lookPending.y * k;
    }
    if (Math.abs(dx) < 1e-7 && Math.abs(dy) < 1e-7) return;
    const lower = this.camera.lowerBetaLimit ?? 0.06;
    const upper = this.camera.upperBetaLimit ?? Math.PI - 0.06;
    this.camera.alpha += dx;
    this.camera.beta = Math.min(upper, Math.max(lower, this.camera.beta + dy));
  }

  /** Where the camera's following (see followCameraTarget) — eased after him. */
  private followed: Vector3 | null = null;
  /** How far (m) the view sits over the right shoulder now, and how far while beaming. */
  private shoulder = 0;
  private lastDt = 0;
  private static readonly BEAM_SHOULDER = 0.85;

  /** Whether the mouse was captured when a menu/dialogue paused input — so it's captured again when the game resumes. */
  private relockOnResume = false;
  /** A mouse button pressed on the game is still held — camera keeps following the mouse even outside the game area. */
  private draggingLook = false;

  /**
   * The keys reach the game only while its canvas has the focus — after a click on a shop's button, the weapon wheel or the map it
   * stayed there, and nothing answered until the game was clicked. So it's handed back (never from a text field being typed in).
   */
  private refocus() {
    const active = document.activeElement as HTMLElement | null;
    if (active === this.canvas || (active && (active.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)))) return;
    this.canvas.focus({ preventScroll: true });
  }

  setInputEnabled(enabled: boolean) {
    if (enabled === this.inputEnabled) return;
    this.inputEnabled = enabled;
    if (enabled) setTimeout(() => this.refocus(), 0);
    if (!enabled) {
      this.keys = {};
      this.keyByCode.clear();
      this.attackHeld = false;
      this.aimHeld = false;
      this.aimToggled = false;
      this.relockOnResume = document.pointerLockElement === this.canvas;
      if (this.relockOnResume) document.exitPointerLock();
    } else if (this.relockOnResume && this.useMouseLook) {
      // Closing a menu is itself a click, so the browser still allows the lock here.
      this.relockOnResume = false;
      this.capturePointer();
    }
  }

  /**
   * Removes the raw `document`/`canvas` listeners this controller attached.
   * Without this, React 18 StrictMode's dev-mode double-mount (mount ->
   * cleanup -> mount again, on every initial render) leaves a second,
   * stale set of these listeners permanently attached — since they're
   * plain DOM listeners, not scoped to the Babylon scene, disposing the
   * engine/scene doesn't remove them on its own.
   */
  dispose() {
    this.disposedFlag = true;
    this.beam?.dispose();
    this.spells?.dispose();
    this.bursts?.dispose();
    this.airKick?.dispose();
    this.rollWind?.dispose();
    this.impactWave?.dispose();
    this.rupture?.dispose();
    this.leapLineMesh?.dispose();
    this.finishOverlay?.remove();
    this.swingFlames?.fire.dispose(false);
    this.swingFlames?.embers.dispose(false);
    this.windTrail?.dispose();
    this.barrier?.dispose();
    if (this.canvasMouseDownHandler) this.canvas.removeEventListener("pointerdown", this.canvasMouseDownHandler);
    if (this.mouseUpHandler) document.removeEventListener("pointerup", this.mouseUpHandler);
    if (this.contextMenuHandler) this.canvas.removeEventListener("contextmenu", this.contextMenuHandler);
    if (this.pointerLockChangeHandler) document.removeEventListener("pointerlockchange", this.pointerLockChangeHandler);
    if (this.mouseMoveHandler) document.removeEventListener("pointermove", this.mouseMoveHandler);
    window.removeEventListener("blur", this.blurHandler);
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    this.effectMaterials.forEach((m) => m.dispose());
    if (this.afterAnimationsObserver) this.scene.onAfterAnimationsObservable.remove(this.afterAnimationsObserver);
    this.effectMaterials.clear();
  }

  getPosition(): Vector3 {
    return this.mesh.position;
  }

  /** Returns the shared effect material named `key`, creating it with `setup` the first time it's asked for. */
  private effectMaterial(key: string, setup: (mat: StandardMaterial) => void): StandardMaterial {
    let mat = this.effectMaterials.get(key);
    if (!mat) {
      mat = new StandardMaterial(key, this.scene);
      mat.diffuseColor = Color3.Black();
      mat.specularColor = Color3.Black();
      setup(mat);
      this.effectMaterials.set(key, mat);
    }
    return mat;
  }

  // ---- Combatant ----
  isDead(): boolean {
    return this.currentHealth <= 0;
  }
  isInvulnerable(): boolean {
    // "While the user is in the Head_Hit animation, he can't take
    // damage" — bracketed by the animation's own start/onComplete
    // below, so this window matches the clip's actual playback length
    // (already accounting for its 2x speedRatio) rather than a
    // separately-guessed timer that could drift out of sync with it.
    return this.playingHeadHit;
  }
  getCurrentHealth(): number {
    return this.currentHealth;
  }
  getMaxHealth(): number {
    return this.progression?.getMaxHealth() ?? maxHealthForEndurance(statForLevel(1, "endurance"));
  }
  getLevel(): number {
    return this.progression?.getLevel() ?? 1;
  }

  /** How many hits the combo runs to: three (the third ends it) until FOURTH_SWING_LEVEL, then the fourth — the hardest hit, the biggest trail — joins it. */
  private comboLength(): number {
    return this.getLevel() >= FOURTH_SWING_LEVEL ? PlayerController.MELEE_CHAIN.length : PlayerController.MELEE_CHAIN.length - 1;
  }
  getDefense(): number {
    return this.progression?.getStats().defense ?? statForLevel(1, "defense");
  }

  setProgression(progression: ProgressionSystem) {
    this.progression = progression;
    this.currentHealth = this.getMaxHealth();
    this.stamina = progression.getSprintSeconds();
    this.lastMaxHealth = this.getMaxHealth();
  }

  private lastMaxHealth = maxHealthForEndurance(statForLevel(1, "endurance"));

  /**
   * Call when level/stats change. A higher max health (level up, an
   * endurance buff) adds the difference to current health; a lower one
   * (a buff wearing off) just caps it.
   */
  refreshMaxHealth() {
    const max = this.getMaxHealth();
    if (max === this.lastMaxHealth) return;
    if (!this.isDead()) {
      this.currentHealth = max > this.lastMaxHealth ? this.currentHealth + (max - this.lastMaxHealth) : Math.min(this.currentHealth, max);
    }
    this.lastMaxHealth = max;
    this.bridge?.emit("playerHealthChanged", { current: this.currentHealth, max });
  }

  /** 0-1 stamina for the HUD bar, and whether the player is exhausted (can't sprint until it refills). */
  /** Stamina full at once (Sour Diesel). */
  refillStamina() {
    this.stamina = this.progression?.getSprintSeconds() ?? sprintSecondsForCardio(statForLevel(1, "cardio"));
    this.exhausted = false;
  }

  /** The sprint attack's charge (its bar under the stamina): how full, whether it's ready, and whether the bar's worth showing. */
  getLeapCharge(): { fraction: number; ready: boolean; show: boolean } {
    const melee = !!this.equippedWeapon && isMelee(this.equippedWeapon.kind) && !this.magicOn;
    return { fraction: this.leapCharge, ready: this.leapCharge >= 1, show: melee }; // (kept up with a blade in hand, never ebbing — the user, 2026-11-28)
  }

  /** Sprinting, the charge full, a blade in hand, breath enough: a press now is the sprint attack. */
  private leapReady(): boolean {
    return (
      this.sprinting &&
      this.leapCharge >= 1 &&
      !this.jumping &&
      this.meleeSwingRemaining <= 0 &&
      !!this.equippedWeapon &&
      isMelee(this.equippedWeapon.kind) &&
      !this.magicOn &&
      !this.sheathed &&
      this.stamina >= PlayerController.RUN_JUMP.cost &&
      !this.exhausted
    );
  }
  private leapCharge = 0;
  /** How long (s) he's been running flat out, on end (the leap's charge only fills after a second of it). */
  private leapRunFor = 0;

  getStamina(): { fraction: number; exhausted: boolean } {
    const max = this.progression?.getSprintSeconds() ?? sprintSecondsForCardio(statForLevel(1, "cardio"));
    return { fraction: Math.max(0, Math.min(1, this.stamina / max)), exhausted: this.exhausted };
  }

  /** Raw damage of one attack with `weapon` (null = unarmed): strength + the weapon's level damage, times `multiplier`. The target's defense comes off in CombatManager. */
  private rawDamage(weapon: WeaponKind | null, multiplier = 1): number {
    const strength = this.progression?.getStats().strength ?? statForLevel(1);
    const weaponDamage = weapon ? (this.progression?.getWeaponDamage(weapon) ?? 0) : 0;
    return (strength + weaponDamage) * multiplier * PLAYER_DAMAGE_BOOST * (this.hazeBlessed ? HAZE_DAMAGE_BUFF : 1);
  }
  /** Standing in a Holy Haze circle (see StaffSpells) — and for HAZE_LINGER after stepping out of it: hitting harder, taking less, quicker on his feet. */
  private get hazeBlessed(): boolean {
    return this.hazeBlessing > 0;
  }
  /** Seconds the circle's blessing has left (topped up while he's in one). */
  private hazeBlessing = 0;
  /** The push left in him from a great blow (m/s, along the ground). */
  private thrown = Vector3.Zero();
  /** Thrown back: `push` is the way and how hard (m/s). It dies away in about half a second. */
  knockBack(push: Vector3) {
    if (this.isDead() || this.externalControl) return;
    this.thrown.set(push.x, 0, push.z);
  }
  /** Whether he's in the middle of a dodge roll. */
  isRolling(): boolean {
    return this.footwork?.kind === "roll";
  }
  /** Whether he's talking to someone. */
  isTalking(): boolean {
    return this.conversationWith !== null;
  }
  receiveDamage(amount: number): number {
    if (this.hazeBlessed) amount *= HAZE_DEFENSE_BUFF;
    // (A combo's shield takes it first — see grantComboShield.)
    if (this.comboShield.hp > 0 && amount > 0) {
      const took = Math.min(this.comboShield.hp, amount);
      this.comboShield.hp -= took;
      amount -= took;
    }
    const before = this.currentHealth;
    this.currentHealth = Math.max(0, this.currentHealth - amount);
    // (Struck: the view knocked a little aside and back — more for a heavy blow.)
    if (amount > 0 && !this.externalControl) {
      const k = Math.min(1, amount / Math.max(1, this.getMaxHealth() * 0.15));
      this.cameraImpulse({ alpha: (Math.random() < 0.5 ? -1 : 1) * (0.005 + 0.012 * k), beta: 0.005 + 0.01 * k, fov: -0.006 - 0.008 * k, dur: 0.5, rise: 0.09 });
    }
    if (this.currentHealth <= 0 && !this.deathHandled) {
      // The actual critical bug this was covering for: there was no
      // recovery path from this at all. isDead() correctly guards
      // CombatManager's own applyDamage against a dead source ever
      // landing a hit — which is exactly right *while* dead — but
      // nothing ever un-set deathHandled/restored health, so once the
      // player's own health reached 0 even once, every future swing
      // for the rest of the session would silently do nothing,
      // forever, with no death screen or health bar anywhere in the
      // UI to explain why. Fighting multiple enemies clustered
      // together (more simultaneous attackers landing hits) made this
      // far more likely to trigger than fighting them one at a time
      // from a safer distance — which lines up exactly with "only
      // after killing several in close range."
      this.deathHandled = true;
      // Death overrides whatever was playing, mid-swing or not — that's
      // fine (even desirable: the player should visibly die regardless
      // of what they were doing), but interrupting a swing this way is
      // exactly the "another .play() call fires before the swing's own
      // onComplete" scenario that used to permanently strand
      // actionAnimationPlaying/meleeLockedFacing — the safety nets
      // would still catch it eventually, but resetting both explicitly
      // right here means there's no window at all between dying and
      // respawning where either could be left in a stale state.
      this.actionAnimationPlaying = false;
      this.actionAnimationElapsed = 0;
      this.meleeLockedFacing = null;
      this.meleeLockedFacingElapsed = 0;
      this.meleeSwingRemaining = 0;
      // Down for good until GameEngine's death sequence respawns them:
      // the fall plays in full (arms included, so no aim/reload overlay)
      // and holds on its last frame.
      this.aiming = false;
      this.aimToggled = false;
      this.aimPoseHold = 0;
      this.reloadRemaining = 0;
      this.velocity.set(0, 0, 0);
      this.character?.stopUpperBody();
      this.character?.play("fallingBackDeath", false);
    } else if (amount > 0 && this.externalControl) {
      // Riding the Budmobile: the damage counts, but the rider stays in the riding clip — no flinch.
    } else if (amount > 0 && (this.actionAnimationPlaying || this.meleeSwingRemaining > 0 || this.staffFiring)) {
      // Hit mid-attack (a swing, or the staff firing): the damage counts, but the attack goes on — no flinch to cut it short.
    } else if (amount > 0 && performance.now() < this.steadyUntil) {
      // A White Widow in him: the damage counts, but nothing staggers him.
    } else if (amount > 0 && performance.now() - this.lastFlinchAt < PlayerController.FLINCH_COOLDOWN_MS) {
      // Just flinched: the damage counts, but not another flinch straight away — in a crowd, one after another held him stunned.
    } else if (amount > 0) {
      this.lastFlinchAt = performance.now();
      // Not attacking: the flinch interrupts whatever else was playing.
      // The action flags are reset explicitly (as the death branch does),
      // so nothing can be left reading as stuck.
      this.actionAnimationPlaying = false;
      this.actionAnimationElapsed = 0;
      this.meleeLockedFacing = null;
      this.meleeLockedFacingElapsed = 0;
      // speedRatio 1.1 — was 2.0, then 1.3, then 1.0, then 0.7, still
      // reading as "too snappy/fast" the whole way down. Turns out the
      // actual cause wasn't speed at all: blending had never been
      // enabled for headHit specifically (checked SkeletalCharacter's
      // own retargeting setup — it was scoped to just the melee attack
      // chain), so every entry into this animation was a hard,
      // instant pose cut regardless of playback speed. That's now
      // fixed at the source. The clip used to be overridden by the
      // movement animations on the very next frame (see
      // updateCharacterVisual), which is why it never seemed to play at
      // any speed; now that it plays through, 1.15x (about 1s) keeps it
      // snappy without being too brief to read.
      this.playingHeadHit = true;
      this.character?.play(
        "headHit",
        false,
        () => {
          this.playingHeadHit = false;
          if (!this.deathHandled) this.character?.play("idle");
        },
        PlayerController.HEAD_HIT_SPEED,
      );
    }
    return before - this.currentHealth;
  }

  /** Healing still to come (a strain's slow mend): how much, and how much a second. */
  private regenLeft = 0;
  private regenRate = 0;
  private regenOwed = 0;

  /** Heals `amount` spread over `seconds` (a fresh one replaces any still running, keeping whichever has more left). */
  /** A slow mend still coming: the health yet to come and the seconds it takes (for the HUD's preview of it on the health bar). */
  /**
   * A combo's shield (see grantComboShield): grey over his health, it takes the blows first — so a long chain can go on without
   * running off to mend. It lasts COMBO_SHIELD_SECONDS at most, and is gone sooner once it's spent.
   */
  private comboShield = { hp: 0, max: 0, left: 0 };
  /** A combo's milestone reached: a shield worth `share` of his health (a stronger one takes over; the clock starts again). */
  grantComboShield(share: number) {
    if (this.isDead()) return;
    const amount = this.getMaxHealth() * share;
    this.comboShield.hp = Math.max(this.comboShield.hp, amount);
    this.comboShield.max = this.comboShield.hp;
    this.comboShield.left = COMBO_SHIELD_SECONDS;
  }
  /** The combo shield seen on him: the faintest grey sheen round his body while it holds — fading as it's spent or runs out. */
  private comboAura: Mesh | null = null;
  private comboAuraMat: StandardMaterial | null = null;
  private comboAuraClock = 0;
  private updateComboAura(dt: number) {
    const on = this.comboShield.hp > 0;
    if (!on && !this.comboAura) return;
    if (!this.comboAura) {
      const mesh = MeshBuilder.CreateSphere("combo-aura", { diameter: 1.7, segments: 16 }, this.scene);
      const m = new StandardMaterial("combo-aura-mat", this.scene);
      m.diffuseColor = Color3.Black();
      m.specularColor = Color3.Black();
      m.emissiveColor = new Color3(0.6, 0.62, 0.66);
      m.disableLighting = true;
      m.disableDepthWrite = true;
      m.alphaMode = 2;
      // (Babylon adds this to the alpha: a little at the rim, nothing over his face.)
      m.opacityFresnelParameters = new FresnelParameters();
      m.opacityFresnelParameters.leftColor = new Color3(0.06, 0.06, 0.06); // (half, 2026-11-28 — too bright; out of the glow pass too)
      m.opacityFresnelParameters.rightColor = Color3.Black();
      m.opacityFresnelParameters.power = 3.5;
      mesh.material = m;
      mesh.isPickable = false;
      mesh.metadata = { moves: true };
      this.comboAura = mesh;
      this.comboAuraMat = m;
    }
    this.comboAura.setEnabled(on);
    if (!on || !this.comboAuraMat) return;
    this.comboAuraClock += dt;
    const p = this.mesh.position;
    this.comboAura.position.set(p.x, p.y - GROUND_OFFSET + 0.95, p.z);
    this.comboAura.scaling.set(1, 1.18, 1);
    // (Fainter as it's spent; a flicker in its last two seconds.)
    const share = this.comboShield.max > 0 ? this.comboShield.hp / this.comboShield.max : 0;
    const ending = this.comboShield.left < 2 ? 0.5 + 0.5 * Math.sin(this.comboAuraClock * 14) : 1;
    this.comboAuraMat.alpha = 0.02 * (0.4 + 0.6 * share) * ending;
    this.comboAura.visibility = 0.4 + 0.6 * share * ending;
  }

  getComboShield(): { hp: number; max: number; left: number } {
    return this.comboShield.hp > 0 ? { ...this.comboShield } : { hp: 0, max: 0, left: 0 };
  }

  getRegen(): { left: number; seconds: number } {
    return this.regenLeft > 0 && !this.isDead() ? { left: this.regenLeft, seconds: this.regenLeft / Math.max(0.001, this.regenRate) } : { left: 0, seconds: 0 };
  }

  startRegen(amount: number, seconds: number) {
    if (amount <= this.regenLeft) return;
    this.regenLeft = amount;
    this.regenRate = amount / Math.max(0.1, seconds);
    this.spawnHealBubbles();
  }

  /** Until when (performance.now ms) nothing staggers or slows him — a White Widow's cure (see cleanse). */
  private steadyUntil = 0;

  /** Frees him of anything holding him — a slow, a stagger — and keeps them off him for `seconds`. */
  cleanse(seconds: number) {
    this.slowLeft = 0;
    this.slowFactor = 1;
    if (this.playingHeadHit) {
      this.playingHeadHit = false;
      this.headHitElapsed = 0;
      if (!this.deathHandled) this.character?.play("idle");
    }
    this.steadyUntil = performance.now() + seconds * 1000;
    this.spawnHealBubbles();
  }

  private tickRegen(dt: number) {
    if (this.regenLeft <= 0 || this.isDead()) return;
    const step = Math.min(this.regenLeft, this.regenRate * dt);
    this.regenLeft -= step;
    this.regenOwed += step;
    if (this.regenOwed >= 1 || this.regenLeft <= 0) {
      const n = Math.max(1, Math.floor(this.regenOwed));
      this.regenOwed -= n;
      if (this.currentHealth < this.getMaxHealth()) this.heal(n, false);
    }
  }

  /** Applies a real-time heal from a UI-triggered item use (e.g. a healing leaf) — capped at max, and emits the same playerHealthChanged event damage does. */
  heal(amount: number, bubbles = true): boolean {
    if (this.isDead()) return false;
    const before = this.currentHealth;
    this.currentHealth = Math.min(this.getMaxHealth(), this.currentHealth + amount);
    // The amount actually mended, for its little green "+" over him.
    if (this.currentHealth > before) this.bridge?.emit("playerHealed", { amount: this.currentHealth - before, position: { x: this.mesh.position.x, z: this.mesh.position.z } });
    this.bridge?.emit("playerHealthChanged", { current: this.currentHealth, max: this.getMaxHealth() });
    if (bubbles) this.spawnHealBubbles();
    return true;
  }

  /** A heal's light round him (see HealFx): green, unless a leaf has just played its own. */
  private spawnHealBubbles() {
    if (performance.now() - this.leafFxAt > 150) this.playHealFx("emerald");
  }

  private healFx: HealFx | null = null;
  private leafFxAt = -Infinity;

  /** A leaf taking effect: its light swirling round him, in its own colour (a strain's colour name). */
  playHealFx(colour: string) {
    this.healFx ??= new HealFx(this.scene);
    this.healFx.play(colour);
    this.leafFxAt = performance.now();
  }

  /**
   * Full health, back on their feet at `position` (default: the original
   * spawn point). Called by GameEngine's death sequence.
   */
  // ---------- Multiplayer ----------

  /** The clip his body's playing (sent to the others in a match). */
  currentClip(): string | null {
    return this.character?.currentClipName() ?? null;
  }

  /** How fast he's moving over the ground (m/s). */
  /** How near a full sprint he's going (0-1) — for the motion effects. */
  sprintShare(): number {
    return Math.max(0, Math.min(1, (this.getSpeed() - MOVE_SPEED * 1.15) / (MOVE_SPEED * (SPRINT_MULTIPLIER - 1.15))));
  }

  getSpeed(): number {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  /**
   * In a match, his health is the server's (server/match.ts): followed here — lower, as a blow (he flinches; at nothing he's down),
   * higher, as a heal. As a share, so his own max (a strain's boost) still reads right.
   */
  followServerHealth(hp: number, max: number) {
    if (this.isDead() || max <= 0) return;
    const target = Math.round((hp / max) * this.getMaxHealth());
    if (target < this.currentHealth - 0.5) {
      this.receiveDamage(this.currentHealth - target);
      this.bridge?.emit("playerHealthChanged", { current: this.currentHealth, max: this.getMaxHealth() });
      this.bridge?.emit("playerDamaged", { amount: 1 });
      if (this.isDead()) this.bridge?.emit("playerDied", undefined);
    } else if (target > this.currentHealth + 0.5) this.heal(target - this.currentHealth, false);
  }

  /** (The host, in a match) another player's blow, checked by the server, landed on `target` — as a blow of his own, with no weapon's XP. */
  strikeFor(target: Combatant, damage: number) {
    if (!this.combatManager || target.isDead()) return;
    const id = this.combatManager.beginAttackInstance();
    try {
      this.combatManager.applyDamage(this, target, damage, id, null, true);
    } finally {
      this.combatManager.endAttackInstance(id);
    }
  }

  respawn(position?: Vector3) {
    this.currentHealth = this.getMaxHealth();
    this.deathHandled = false;
    this.restoreStamina();
    this.mesh.position.copyFrom(position ?? this.spawnPosition);
    this.setFacingYaw(SPAWN_FACING_YAW);
    this.velocity.set(0, 0, 0);
    this.thrown.set(0, 0, 0);
    this.velocityY = 0;
    this.character?.play("idle"); // fallingBackDeath played once (loop=false) and would otherwise stay frozen on its last frame through the whole respawn wait
    this.bridge?.emit("playerHealthChanged", { current: this.currentHealth, max: this.getMaxHealth() });
  }

  /** Puts the camera at rest straight behind him at once (after he's been moved somewhere, under a dark screen). */
  snapCameraBehind() {
    const pose = this.getCameraRestPose();
    this.camera.alpha = pose.alpha;
    this.camera.beta = pose.beta;
    this.camera.radius = pose.radius;
    this.camera.setTarget(pose.target, false, false, true);
  }

  /** The camera sitting at rest straight behind the player — where a load-in cutscene ends. */
  getCameraRestPose(): { alpha: number; beta: number; radius: number; target: Vector3 } {
    return {
      alpha: cameraAlphaBehind(this.facingYaw),
      beta: CAMERA_REST_BETA,
      radius: this.restDistance(),
      target: this.mesh.position.add(new Vector3(0, CAMERA_TARGET_HEIGHT, 0)),
    };
  }

  /** Player settings: look speed multiplier and inverted vertical look. */
  private lookSensitivity = 1;
  /** Seen through his own eyes (the settings' first-person view) — see applyFirstPersonCamera. */
  private firstPerson = false;
  /** Whether the first-person view is in use this frame (not in a cutscene, a conversation, on the Budmobile or dead: those are seen from behind). */
  private fpActive = false;
  /** Where his eyes are, eased (the head's own bob through a run, smoothed). */
  private eye: Vector3 | null = null;
  /** His head, shrunk away while the view's inside it. */
  private hiddenHead: TransformNode | null = null;

  setFirstPerson(on: boolean) {
    this.firstPerson = on;
  }
  private invertLookY = false;

  /** The camera's distance behind him (the settings' choice) — the camera eases there when it's free to. */
  private cameraDistance = CAMERA_REST_RADIUS;
  private restDistance(): number {
    return this.cameraDistance + this.cameraPull;
  }
  /** How much further back the camera rests (m) — a fight with something too big to see from close behind him (see DragonBoss). */
  cameraPull = 0;
  /** Set by DragonBoss: how far from `from` along `dir` a great beast's body is met (null: not within `reach`) — the camera stays in front of it. */
  cameraBlock: ((from: Vector3, dir: Vector3, reach: number) => number | null) | null = null;
  setCameraDistance(distance: number) {
    this.cameraDistance = Math.max(CAMERA_DISTANCE_RANGE.min, Math.min(CAMERA_DISTANCE_RANGE.max, distance));
  }

  setLookSettings(sensitivity: number, invertY: boolean) {
    this.lookSensitivity = Math.max(0.25, Math.min(3, sensitivity));
    this.invertLookY = invertY;
    this.applyTouchLook();
  }

  /** Turns the view by a thumb's slide of (dx, dy) px, as a touch-drag on the screen would (the attack button's drag). */
  lookBy(dx: number, dy: number) {
    if (!this.inputEnabled) return;
    const sensibility = TOUCH_LOOK_SENSIBILITY / this.lookSensitivity;
    this.lookPending.x -= dx / sensibility;
    this.lookPending.y -= (dy / sensibility) * (this.invertLookY ? -1 : 1);
  }

  /** Touch-drag look (Babylon's own pointer input) follows the same sensitivity and invert settings as the mouse. */
  private applyTouchLook() {
    const sensibility = TOUCH_LOOK_SENSIBILITY / this.lookSensitivity;
    this.camera.angularSensibilityX = sensibility;
    this.camera.angularSensibilityY = this.invertLookY ? -sensibility : sensibility;
  }

  /** True while a vehicle (the Budmobile) drives the player — see setExternalControl. */
  private externalControl = false;

  /**
   * Hands the player's body to a vehicle (true) or takes it back (false).
   * While handed over, the player doesn't move, attack or aim on their
   * own; the vehicle sets the position, facing and animation, and reads
   * the controls through getFlightInput(). The weapon is put away.
   */
  setExternalControl(active: boolean) {
    if (active === this.externalControl) return;
    this.externalControl = active;
    this.velocity.set(0, 0, 0);
    this.aiming = false;
    this.aimToggled = false;
    this.aimPoseHold = 0;
    this.attackHeld = false;
    this.reloadRemaining = 0;
    this.meleeSwingRemaining = 0;
    this.meleeLockedFacing = null;
    // (A horse putting his blade away as he goes to it: that goes on — its clip on his upper body, the blade in his hand till it's in.)
    if (!(active && this.rideBlade)) this.character?.stopUpperBody();
    if (active) this.setMagicOn(false); // (onto the Budmobile, into a scene: the magic put away, its bar where it was)
    if (!(active && this.rideBlade)) this.equippedWeapon?.root.setEnabled(!active && !this.magicOn);
    if (!active && !this.isDead()) this.character?.play("idle");
  }

  /**
   * A horse (vehicles/Horse) handling his blade while it drives him: put away as he goes to get on, drawn again once he's in the
   * saddle and held there, put away before he gets down. While on, the draw and sheathing run on and the blade shows in his hand.
   */
  private rideBlade = false;
  setRideBlade(on: boolean) {
    this.rideBlade = on;
  }
  /** A blade in his hands to ride with: a melee weapon equipped, not stowed, no magic up. */
  hasBladeEquipped(): boolean {
    return !!this.equippedWeapon && isMelee(this.equippedWeapon.kind) && !this.weaponStowed && !this.magicOn;
  }
  bladeDrawn(): boolean {
    return this.meleeDrawn();
  }
  /** His blade put away (its clip on his upper body), then `then` — at once if it's away already. */
  sheathBlade(then: () => void) {
    if (!this.meleeDrawn()) return then();
    this.startSheath(then);
  }
  /** His blade taken out (its clip on his upper body), then `then` — at once if there's none to draw. */
  drawBlade(then: () => void) {
    if (!this.hasBladeEquipped() || !this.sheathed) return then();
    this.startDraw(then);
  }
  /** His blade away at once, no clip (thrown off a horse, a scene taking him). */
  stowBladeNow() {
    if (this.drawAnim) this.drawAnim = null;
    this.sheathed = true;
    this.showWeapon(false, true);
  }
  /** Back on his feet: the blade he had out goes back into his hand, as soon as he's free to draw it. */
  redrawSoon() {
    if (this.hasBladeEquipped() && this.sheathed) this.drawPending = true;
  }

  isExternallyControlled(): boolean {
    return this.externalControl;
  }

  getCharacter(): SkeletalCharacter | null {
    return this.character;
  }

  /** His weapon put away (a cutscene: he talks empty-handed) or back in his hand. */
  setWeaponStowed(stowed: boolean) {
    this.weaponStowed = stowed;
    if (stowed) {
      this.setMagicOn(false);
      this.magic?.clear();
    }
    this.showWeapon(!stowed && !this.externalControl && !this.magicOn);
    if (stowed) {
      // (Its magic gone with it — a spell loosed just before a cutscene went on glowing, frozen, all through the scene: a fresh set
      // is made when it's next cast.)
      this.spells?.dispose();
      this.spells = null;
      this.beam?.showCrown(null);
      this.beam?.update(0, null, null, 0, false);
    }
  }
  private weaponStowed = false;

  /** Shows or hides the player's model (a cutscene actor plays Clipper instead). */
  setModelVisible(visible: boolean) {
    this.character?.setActive(visible);
    this.equippedWeapon?.root.setEnabled(visible && !this.externalControl && !this.weaponStowed);
  }

  /** Turns the body (and the capsule) to face `yaw`. */
  setFacingYaw(yaw: number) {
    this.facingYaw = yaw;
    this.mesh.rotation.y = yaw;
    this.character?.setFacing(yaw);
  }

  /**
   * The movement controls as flight input: `x`/`z` is the wished
   * direction in the world (relative to where the camera looks; length
   * up to 1), plus rise (Space / jump button), sink (C or Ctrl / attack
   * button on touch) and boost (Shift / sprint).
   */
  getFlightInput(): { x: number; z: number; up: boolean; down: boolean; boost: boolean; walk: boolean } {
    const forward = new Vector3(-Math.cos(this.camera.alpha), 0, -Math.sin(this.camera.alpha));
    const right = new Vector3(forward.z, 0, -forward.x);
    let x: number;
    let z: number;
    if (Math.hypot(this.virtualMove.x, this.virtualMove.z) > 0.05) {
      x = forward.x * this.virtualMove.z + right.x * this.virtualMove.x;
      z = forward.z * this.virtualMove.z + right.z * this.virtualMove.x;
    } else {
      let f = 0;
      let r = 0;
      if (this.keys["w"] || this.keys["arrowup"]) f += 1;
      if (this.keys["s"] || this.keys["arrowdown"]) f -= 1;
      if (this.keys["d"] || this.keys["arrowright"]) r += 1;
      if (this.keys["a"] || this.keys["arrowleft"]) r -= 1;
      const len = Math.hypot(f, r) || 1;
      x = (forward.x * f + right.x * r) / len;
      z = (forward.z * f + right.z * r) / len;
    }
    return {
      x,
      z,
      up: !!this.keys[" "],
      down: !!this.keys["c"] || !!this.keys["control"] || this.attackHeld,
      boost: !!this.keys["shift"] || this.virtualSprint,
      // (On a horse: held, it walks — C or Ctrl, as the Budmobile sinks.)
      walk: !!this.keys["c"] || !!this.keys["control"],
    };
  }

  /** Puts the player at a saved spot, facing a saved way, with saved health (at least 1). */
  restoreState(x: number, z: number, facing: number, health: number) {
    this.mesh.position.set(x, sampleGroundHeight(x, z) + GROUND_OFFSET, z);
    this.velocity.set(0, 0, 0);
    this.setFacingYaw(facing);
    this.currentHealth = Math.max(1, Math.min(this.getMaxHealth(), Math.round(health)));
    this.bridge?.emit("playerHealthChanged", { current: this.currentHealth, max: this.getMaxHealth() });
  }

  /** Resting at a safe house or a Coffeeshop: full health and a full stamina bar, with the heal sparkle. */
  restoreFully(): boolean {
    if (this.isDead()) return false;
    this.currentHealth = this.getMaxHealth();
    this.restoreStamina();
    this.bridge?.emit("playerHealthChanged", { current: this.currentHealth, max: this.getMaxHealth() });
    this.spawnHealBubbles();
    return true;
  }

  private restoreStamina() {
    this.stamina = this.progression?.getSprintSeconds() ?? sprintSecondsForCardio(statForLevel(1, "cardio"));
    this.exhausted = false;
  }

  /**
   * Wires the player into the combat systems built in GameEngine —
   * called once, after CombatManager/EnemyManager exist, rather than
   * threaded through the constructor: EnemyManager itself needs a
   * reference to this player (for chase/attack distance checks), so
   * constructing player -> combat -> enemies -> back into player would
   * be circular if this weren't a late-bound setter instead.
   */
  setCombatSystems(combat: CombatManager, bridge: EventBridge, getEnemies: () => Combatant[]) {
    this.combatManager = combat;
    this.bridge = bridge;
    this.getEnemies = getEnemies;
    bridge.emit("playerHealthChanged", { current: this.currentHealth, max: this.getMaxHealth() });
  }

  /**
   * Manual lock-on toggle (spec section 7: "the player must press a
   * dedicated lock-on button"). Selecting a new target when none is
   * locked; clearing the current one if one already is — a second press
   * cancels rather than re-searching, matching "the player manually
   * cancels lock-on" as one of the few things that's allowed to drop a
   * lock (spec section 8).
   */
  toggleLockOn() {
    if (this.lockedTarget) {
      this.lockedTarget = null;
      this.bridge?.emit("lockOnChanged", { enemyId: null });
      return;
    }
    if (!this.getEnemies) return;
    const cfg = COMBAT_CONFIG.player;
    const myPos = this.getPosition();
    const forward = new Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw)).normalize();

    const candidates = this.getEnemies()
      .filter((e) => !e.isDead() && !(e as { peaceful?: boolean }).peaceful) // (not a city guard still on his side)
      .map((e) => {
        const toTarget = e.getPosition().subtract(myPos);
        toTarget.y = 0;
        const dist = toTarget.length();
        return { enemy: e, dist, toTarget };
      })
      .filter((c) => c.dist <= cfg.lockOnRadius && c.dist > 0.01);

    // Prefer targets within the forward cone; only fall back to "closest
    // regardless of facing" if nothing forward-facing qualifies (spec
    // section 8: "do not select enemies far behind the player unless
    // there is no reasonable forward target").
    const forwardCandidates = candidates.filter((c) => {
      const angle = Math.acos(Vector3.Dot(forward, c.toTarget.normalize()));
      return angle <= cfg.lockOnForwardConeHalfAngle;
    });
    const pool = forwardCandidates.length > 0 ? forwardCandidates : candidates;
    if (pool.length === 0) return;

    pool.sort((a, b) => a.dist - b.dist);
    this.lockedTarget = pool[0].enemy;
    this.bridge?.emit("lockOnChanged", { enemyId: this.lockedTarget.id });
  }

  /** Called every frame — drops the lock if the target died, went out of range, or otherwise became invalid, per spec section 8/35 ("lock-on must clear automatically" when locked onto something that dies; "the target moves beyond the maximum lock-on distance"). */
  private updateLockOnValidity() {
    if (!this.lockedTarget) return;
    if (this.lockedTarget.isDead()) {
      this.lockedTarget = null;
      this.bridge?.emit("lockOnChanged", { enemyId: null });
      return;
    }
    const dist = Vector3.Distance(this.getPosition(), this.lockedTarget.getPosition());
    if (dist > COMBAT_CONFIG.player.lockOnMaxDistance) {
      this.lockedTarget = null;
      this.bridge?.emit("lockOnChanged", { enemyId: null });
    }
  }

  getLockedTargetId(): string | null {
    return this.lockedTarget?.id ?? null;
  }

  /** Registers a shadow-caster callback for the character mesh — applied immediately if the model has already loaded, or queued for when it does. */
  addShadowCasters(register: (mesh: import("@babylonjs/core").AbstractMesh) => void) {
    this.pendingShadowRegister = register; // (kept: a new look takes it up too — see setSkin)
    if (this.character) this.character.addShadowCasters(register);
  }

  /** The look he's played with now (see setSkin). */
  private skin: CharacterSkinId = "ninja";

  /**
   * Played in another look (the story's flashbacks: King Zaza, his son) — or his own again ("ninja"). The new model's loaded first,
   * then swapped in where the old one stood (his weapon moved to its hand, its shadow, its magic clips); the old one's let go.
   */
  setSkin(skin: CharacterSkinId) {
    if (skin === this.skin) return;
    this.skin = skin;
    void SkeletalCharacter.create(this.scene, "player", PLAYER_CLIPS, skin, 6)
      .then((character) => {
        if (this.skin !== skin) {
          character.dispose(); // (changed again meanwhile)
          return;
        }
        const old = this.character;
        character.pauseOffscreen = false;
        character.position = this.mesh.position.add(new Vector3(0, CHARACTER_Y_OFFSET, 0));
        character.setFacing(this.facingYaw);
        this.character = character;
        this.attachEquippedWeaponToHand();
        if (this.pendingShadowRegister) character.addShadowCasters(this.pendingShadowRegister);
        if (this.magicElement) this.loadMagicClips();
        old?.dispose();
      })
      .catch((err) => console.warn("Player look failed to load:", err));
  }

  /** On-screen joystick input — x/z each in [-1, 1], magnitude encodes how far it's pushed (analog, not just 8-way). Called continuously while touched; pass (0, 0) on release. */
  setVirtualMove(x: number, z: number) {
    this.virtualMove.x = Math.max(-1, Math.min(1, x));
    this.virtualMove.z = Math.max(-1, Math.min(1, z));
  }

  setVirtualSprint(active: boolean) {
    this.virtualSprint = active;
  }

  /** The touch attack button — same as holding the left mouse button. */
  setAttackHeld(pressed: boolean) {
    this.attackHeld = pressed;
  }

  /** The touch aim button — touch has no right button to hold, so it toggles aim instead. */
  toggleAim() {
    this.aimToggled = !this.aimToggled;
  }

  /** Lets a touch button simulate a physical key — used for jump, which already reads `this.keys[" "]` every frame regardless of what set it. */
  setVirtualKey(key: string, pressed: boolean) {
    this.keys[key] = pressed;
  }

  /**
   * A melee weapon is parented directly to "mixamorig:RightHand"'s own
   * TransformNode (see attachEquippedWeaponToHand), and that bone's
   * origin sits at the wrist joint, not out at the palm — with zero
   * position offset (the previous behavior) the whole weapon sat back
   * toward the forearm instead of actually gripped in the hand. This
   * nudges the weapon's root along the hand bone's own local axis (the
   * same axis its child finger bones extend along in this rig) out to
   * roughly where a closed fist actually is, so the grip lands in the
   * palm instead of at the wrist.
   *
   * This is a single tunable value, not a derived/verified one — nudge
   * it directly (small steps) if a weapon still reads as sitting
   * slightly off. Each axis below is labeled with what it visibly moved
   * last time this was tuned by eye, as a starting point for further
   * adjustment:
   *  - x: moves the grip inward/outward across the palm
   *  - y: moves the grip up/down along the bone, toward the fingers (+)
   *       or back toward the wrist (-)
   *  - z: shifts the grip forward/back through the palm
   */
  // (The grip's place in the palm: Weapons.MELEE_HAND_GRIP_OFFSET.)

  /** The pistol's rotation and grip position relative to the "mixamorig:RightHand" bone — see equipWeapon. */
  private static readonly PISTOL_GRIP_ROTATION = new Quaternion(-0.4534, -0.4368, -0.57, 0.528);
  private static readonly PISTOL_GRIP_OFFSET = new Vector3(0, 0.08, 0.02);

  /**
   * The blows' effects compiled as they'll really be drawn. (They're warmed as they're made too, but the scene's fog, lights and
   * post-processing aren't set up by then, so those were other shaders — and the first finisher still stopped to compile. 2026-12-22.)
   */
  warmEffects() {
    this.airKick?.warm();
    this.rupture?.warm();
    this.landingDust?.warm();
    this.impactWave?.warm();
    this.bursts?.warmUp();
    this.lightning?.warm();
    this.violetLightning?.warm();
    if (this.meleeRadiusMesh) this.meleeRadiusMaterial?.forceCompilation(this.meleeRadiusMesh);
  }

  /** Swaps the held weapon — pass null to holster. Safe to call with the currently-equipped kind (no-op). */
  equipWeapon(kind: WeaponKind | null) {
    const swapping = this.swapping;
    this.swapping = false;
    this.swapPending = undefined;
    // (Choosing a weapon — even the one under it — puts the magic away.)
    if (this.magicOn) {
      this.setMagicOn(false);
      if (this.equippedWeapon?.kind === kind) return;
    }
    // Its own key again: drawn if it's sheathed, put away if it's out.
    if (this.equippedWeapon?.kind === kind) {
      if (kind && isMelee(kind) && !this.drawAnim && this.canDrawNow()) {
        if (this.sheathed) this.startDraw();
        else this.startSheath();
      }
      return;
    }
    // Another weapon while a blade's out: the blade put away first, then the new one taken out (as GTA's switch) — both quick, one
    // straight into the other (the user, 2026-11-27). Chosen on the wheel (his input's off while it's open): the moment it closes.
    if (this.meleeDrawn() && !this.drawAnim) {
      if (this.canDrawNow()) {
        this.startSheath(() => {
          this.swapping = true;
          this.equipWeapon(kind);
        }, true);
        return;
      }
      if (!this.externalControl && !this.weaponStowed && !this.magicOn && !this.isDead()) {
        this.swapPending = kind;
        return;
      }
    }
    this.drawAnim = null;
    this.drawQueuedAttack = false;
    this.reloadRemaining = 0; // switching weapons abandons a reload in progress (the magazine keeps what it had)
    this.aimToggled = false; // a new weapon starts un-aimed
    this.character?.stopUpperBody();
    if (this.aiming && kind !== "gun") this.setAiming(false); // don't leave the aim pose/zoom stuck on a weapon that can't aim
    this.finishWeaponTween();
    this.equippedWeapon?.dispose();
    this.equippedWeapon = null;

    if (!kind) return;

    // (Its lightning made and compiled with it, not in the middle of the first blow.)
    const ability = weaponAbilityAt(kind, this.progression?.getWeaponLevel(kind) ?? 1);
    if (ability === "thunderclap" && !this.lightning) (this.lightning = new LightningHits(this.scene)).warm();
    if (ability === "violetStorm" && !this.violetLightning) this.violetBolts().warm();

    const weapon = createWeapon(this.scene, kind, "player");
    this.handFix = 1; // (a new weapon: at its own size till it's in his hand)
    // Each weapon's model is built pointing "up" from its grip origin.
    // Melee weapons (sword/pickaxe) get their actual "point down"
    // orientation from orientMeleeWeaponUp(), called every frame in
    // update() — a fixed value here couldn't reliably produce that in
    // world space at all, since it's applied in the hand bone's own
    // (non-obvious) local space. This is just a reasonable starting
    // value before that first runs. The gun stays fixed here, since it
    // doesn't need this treatment — aiming forward is already what a
    // held, ready-to-fire gun should look like regardless of the hand
    // bone's own orientation quirks.
    if (isStaff(kind)) {
      // In the left fist like a torch, upright (the torch clips hold it in the left hand — see Weapons.LEFT_FIST_GRIP).
      weapon.root.rotationQuaternion = LEFT_FIST_GRIP.clone();
      weapon.root.position.copyFrom(LEFT_HAND_GRIP_OFFSET); // (set each frame with its angle — see orientMeleeWeaponUp)
    } else if (isMelee(kind)) {
      weapon.root.rotation.x = Math.PI;
      // See MELEE_HAND_GRIP_OFFSET — moves the grip from the wrist joint
      // into the palm. orientMeleeWeaponUp() only ever touches
      // rotation, never position, so this holds for as long as the
      // weapon stays equipped.
      weapon.root.position.copyFrom(MELEE_HAND_GRIP_OFFSET);
    } else {
      // The pistol's root is its grip (see Weapons.ts). This places it in
      // the palm and turns it so that, in the aiming pose, the barrel points
      // straight along the aim and the gun stands upright — worked out from
      // the right hand bone's actual orientation in Pistol_Aiming, then
      // checked by eye. Outside that pose it simply follows the hand.
      weapon.root.rotationQuaternion = PlayerController.PISTOL_GRIP_ROTATION.clone();
      weapon.root.position.copyFrom(PlayerController.PISTOL_GRIP_OFFSET);
    }
    this.equippedWeapon = weapon;
    this.sheathed = isMelee(kind); // (a blade comes sheathed — drawn just below if he's free to)
    this.attachEquippedWeaponToHand();
    // (Drawn: grown into his hand rather than popping in.)
    if (weapon.root.isEnabled() && !this.magicOn && !this.weaponStowed && !this.externalControl) {
      this.weaponTween = null;
      this.showWeapon(false, true);
      this.showWeapon(true);
    }
    // Chosen in play: taken out at once — the quick draw. (Chosen on the weapon wheel, his input's off while it's open: drawn the moment
    // it closes — it was left for the first swing, the user, 2026-11-27.)
    this.drawPending = false;
    if (isMelee(kind)) {
      if (this.canDrawNow()) this.startDraw(null, swapping);
      else if (!this.externalControl && !this.weaponStowed && !this.magicOn) this.drawPending = true;
    }
  }

  // ---- The sheath (2026-11-26): a blade's drawn and put away, GTA-quick, on his upper body while his legs go on ----
  /** A blade in its sheath (hidden) — drawn on the attack, on choosing it, or its key again; put away for a sprint. */
  private sheathed = true;
  private drawAnim: { kind: "draw" | "sheath"; t: number; dur: number; at: number; fired: boolean; then: (() => void) | null } | null = null;
  /** An attack pressed while drawing (or sheathed): the swing straight after the draw. */
  private drawQueuedAttack = false;
  private static readonly DRAW_SPEED = 1.15; // (Mixamo's Draw Sword 1 — 0.5 s of clip, 2026-11-27)
  /** How far through the draw his hand has the hilt (the blade shown from then). */
  private static readonly DRAW_GRAB = 0.25; // (measured: his hand's on the hilt at the clip's first quarter, then pulls it out)
  private static readonly SHEATH_SPEED = 1.9;
  /** How far through the sheathing the blade's in (hidden from then). */
  private static readonly SHEATH_RELEASE = 0.76; // (measured: his hand's down at the scabbard by three-quarters of Sheath Sword 1)
  /** With a blade out he goes a little slower (and can't sprint — see the movement). */
  private static readonly DRAWN_PACE = 0.86;

  /** A blade out in his hand (not sheathed, magic not up). */
  meleeDrawn(): boolean {
    return !!this.equippedWeapon && isMelee(this.equippedWeapon.kind) && !this.sheathed && !this.magicOn && !this.weaponStowed;
  }
  private canDrawNow(): boolean {
    return !!this.character && this.inputEnabled && !this.externalControl && !this.weaponStowed && !this.magicOn && !this.isDead();
  }
  /** A swap's draw and sheathing go this much quicker (and the sheathing hands over to the draw before its very end). */
  private static readonly SWAP_QUICK = 1.45;
  /** Mid-swap: the new weapon's being taken out straight after the old one's put away (see equipWeapon). */
  private swapping = false;
  /** A swap chosen while he couldn't move (the weapon wheel open): made the moment he can. */
  private swapPending: WeaponKind | null | undefined = undefined;
  private startDraw(then: (() => void) | null = null, quick = false) {
    if (!this.equippedWeapon || !isMelee(this.equippedWeapon.kind) || !this.sheathed) {
      then?.();
      return;
    }
    const clip = this.character?.isAnimationLoaded("swordDraw") ? this.character.getAnimationDuration("swordDraw") : 0;
    const speed = PlayerController.DRAW_SPEED * (quick ? PlayerController.SWAP_QUICK : 1);
    const dur = clip > 0 ? clip / speed : 0.22;
    this.drawAnim = { kind: "draw", t: 0, dur, at: dur * PlayerController.DRAW_GRAB, fired: false, then };
    if (clip > 0) this.character?.playUpperBody("swordDraw", speed);
  }
  private startSheath(then: (() => void) | null = null, quick = false) {
    if (!this.equippedWeapon || !isMelee(this.equippedWeapon.kind) || this.sheathed) {
      then?.();
      return;
    }
    this.drawQueuedAttack = false;
    const clip = this.character?.isAnimationLoaded("swordSheath") ? this.character.getAnimationDuration("swordSheath") : 0;
    const speed = PlayerController.SHEATH_SPEED * (quick ? PlayerController.SWAP_QUICK : 1);
    const full = clip > 0 ? clip / speed : 0.22;
    // (In a swap, handed over to the draw a little before its end — the hand's already back off the scabbard by then.)
    const dur = quick ? full * 0.86 : full;
    this.drawAnim = { kind: "sheath", t: 0, dur, at: full * PlayerController.SHEATH_RELEASE, fired: false, then };
    if (clip > 0) this.character?.playUpperBody("swordSheath", speed);
  }
  /** Each frame: the draw or sheathing on its way — the blade shown (or put away) at its moment, the next thing after. */
  private drawPending = false;
  private updateDraw(dt: number) {
    if (this.swapPending !== undefined && !this.drawAnim && this.canDrawNow()) this.equipWeapon(this.swapPending);
    if (this.drawPending && !this.drawAnim) {
      if (this.externalControl || this.weaponStowed || this.magicOn || !this.equippedWeapon || !isMelee(this.equippedWeapon.kind) || !this.sheathed) this.drawPending = false;
      else if (this.canDrawNow()) {
        this.drawPending = false;
        this.startDraw();
      }
    }
    const d = this.drawAnim;
    if (!d) return;
    // (Interrupted — magic up, a cutscene, dead: the blade's left as it should be, the move dropped.)
    if (this.magicOn || (this.externalControl && !this.rideBlade) || this.weaponStowed || this.isDead()) {
      if (d.kind === "draw" && !d.fired) this.sheathed = true;
      if (d.kind === "sheath") this.sheathed = true;
      this.drawAnim = null;
      this.drawQueuedAttack = false;
      return;
    }
    d.t += dt;
    if (!d.fired && d.t >= d.at) {
      d.fired = true;
      if (d.kind === "draw") {
        this.sheathed = false;
        this.showWeapon(true);
      } else {
        this.showWeapon(false);
        this.sheathed = true;
      }
    }
    if (d.t < d.dur) return;
    this.drawAnim = null;
    d.then?.();
    if (d.kind === "draw" && this.drawQueuedAttack) {
      this.drawQueuedAttack = false;
      this.attack();
    }
  }

  /** Taking his weapon in hand or putting it away: it grows into his hand or shrinks out of it over this long, rather than popping. */
  private static readonly WEAPON_DRAW_SECONDS = 0.22;
  private weaponTween: { root: TransformNode; base: Vector3; t: number; show: boolean } | null = null;

  /** His weapon shown or hidden — eased (see WEAPON_DRAW_SECONDS), or at once (`now`). */
  private showWeapon(show: boolean, now = false) {
    if (show && this.sheathed && this.equippedWeapon && isMelee(this.equippedWeapon.kind)) show = false; // (a sheathed blade stays out of sight)
    const root = this.equippedWeapon?.root;
    if (!root) return;
    const tw = this.weaponTween;
    if (tw && tw.root !== root) this.finishWeaponTween();
    const current = this.weaponTween;
    const base = current ? current.base : root.scaling.clone();
    if (now) {
      this.weaponTween = null;
      root.scaling.copyFrom(base);
      root.setEnabled(show);
      return;
    }
    const shown = current ? current.show : root.isEnabled();
    if (show === shown) return;
    // (From wherever it's got to, if it was on its way the other way.)
    const t = current ? 1 - current.t : 0;
    this.weaponTween = { root, base, t, show };
    if (show) {
      if (!root.isEnabled()) root.scaling.copyFrom(base.scale(0.01));
      root.setEnabled(true);
    }
  }

  private finishWeaponTween() {
    const tw = this.weaponTween;
    this.weaponTween = null;
    if (!tw || tw.root.isDisposed()) return;
    tw.root.scaling.copyFrom(tw.base);
    if (!tw.show) tw.root.setEnabled(false);
  }

  private updateWeaponTween(dt: number) {
    const tw = this.weaponTween;
    if (!tw) return;
    if (tw.root.isDisposed()) {
      this.weaponTween = null;
      return;
    }
    tw.t = Math.min(1, tw.t + dt / PlayerController.WEAPON_DRAW_SECONDS);
    // (Out quickly and settling in, in; shrinking away, slow then gone.)
    const k = tw.show ? 1 - Math.pow(1 - tw.t, 3) : 1 - tw.t * tw.t;
    tw.root.scaling.copyFrom(tw.base.scale(Math.max(0.01, k)));
    if (tw.t >= 1) this.finishWeaponTween();
  }

  /** Parents the currently-equipped weapon mesh to the character's hand — split out because the character may not have finished loading yet when equipWeapon() is first called. */
  private attachEquippedWeaponToHand() {
    if (!this.equippedWeapon || !this.character) return;
    const kind = this.equippedWeapon.kind;
    const hand = this.character.getHandNode(isStaff(kind) ? "left" : "right");
    if (!hand) return;
    const root = this.equippedWeapon.root;
    root.parent = hand;
    // Sized to his body whatever scale his model's bones are in: some rigs keep theirs in centimetres (King Zaza's), and a weapon simply
    // parented to the hand came out a hundredth its size — a speck in the fist, unseen. (Its place in the palm scaled the same.)
    this.finishWeaponTween();
    hand.computeWorldMatrix(true);
    this.character.root.computeWorldMatrix(true);
    const k = Math.abs(this.character.root.absoluteScaling.x) / (Math.abs(hand.absoluteScaling.x) || 1);
    root.scaling.scaleInPlace(k / this.handFix);
    root.position.scaleInPlace(k / this.handFix);
    this.handFix = k;
  }
  /** What a held weapon's scaled by to undo his hand bone's own scale (1 for most rigs — see attachEquippedWeaponToHand). */
  private handFix = 1;

  /**
   * Forces a melee weapon to point straight down in *world* space,
   * regardless of whatever orientation the hand bone itself currently
   * has — needed because a fixed local rotation (what this replaced)
   * can't actually guarantee a world-space result at all: the weapon is
   * parented to the hand bone, so its final world orientation is the
   * hand's own world rotation combined with the weapon's local one, and
   * the hand bone's rest orientation isn't simply "pointing down the
   * arm" the way a hand hanging at rest might suggest — Mixamo bones
   * carry their own, generally non-obvious rotation. A fixed local
   * value can only ever be correct for one specific hand orientation;
   * this computes the correct local rotation fresh from whatever the
   * hand's *current* world rotation actually is, every time it's
   * called, so it holds regardless of pose. Verified the actual formula
   * numerically (two different, arbitrary simulated hand rotations) —
   * inverse(handWorldRotation) composed with the desired world
   * orientation reliably makes the weapon's own "up" axis point at
   * world (0,-1,0) either way.
   *
   * Deliberately NOT called during a melee swing (see the
   * actionAnimationPlaying guard at the call site) — during the attack
   * itself the weapon should swing naturally with the hand's own
   * animated motion, not be held artificially locked downward through
   * it.
   */

  private orientMeleeWeaponUp(dt: number) {
    if (!this.equippedWeapon || !this.character) return;
    if (isStaff(this.equippedWeapon.kind)) {
      // The staff: carried upright like a walking stick (standing, walking, running) — gripped in the raised fist like a torch while it
      // fires. Eased between the two.
      const hand = this.character.getHandNode("left");
      if (!hand) return;
      const goal = this.staffRaised ? 1 : 0;
      const rate = dt * (goal > this.fistGrip ? 12 : 6);
      this.fistGrip = goal > this.fistGrip ? Math.min(goal, this.fistGrip + rate) : Math.max(goal, this.fistGrip - rate);
      // On the move its top's tipped a little further forward and out from his side, clear of the shoulder.
      const moving = Math.min(1, Math.hypot(this.velocity.x, this.velocity.z) / 3) * (1 - this.fistGrip); // (not raised to fire)
      const upright = heldUprightRotation(hand, this.facingYaw, PlayerController.STAFF_LEAN + moving * 0.1, PlayerController.STAFF_ROLL * moving);
      const root = this.equippedWeapon.root;
      const q = this.fistGrip <= 0 ? upright : Quaternion.Slerp(upright, LEFT_FIST_GRIP, this.fistGrip);
      root.rotationQuaternion = q;
      // Gripped a hand's span up its shaft — along the staff itself, whichever way it's turned in the hand — so the fist closes round
      // it and the crown stands clear of the crosshair. On the move, lifted a little in the hand, its foot off the ground.
      const gripDown = PlayerController.STAFF_GRIP_DOWN.scale(1 - moving * 0.6);
      root.position.copyFrom(LEFT_HAND_GRIP_OFFSET).addInPlace(gripDown.rotateByQuaternionToRef(q, Vector3.Zero())).scaleInPlace(this.handFix);
      return;
    }
    if (!isMelee(this.equippedWeapon.kind)) return;
    const hand = this.character.getHandNode("right");
    if (!hand) return;
    // Standing, walking or running: the look tuned at spawn facing, turned with the body (see Weapons.holdMeleeWeapon). Anything else
    // — a swing, a jump, a hit, climbing on — and it's gripped for real in the fist (MELEE_FIST_GRIP), going wherever the hand goes,
    // so it never hangs in the air or turns into the body. Eased between the two, never snapped.
    const anim = this.character.getCurrentAnimationName();
    const relaxed =
      !this.jumping &&
      this.meleeSwingRemaining <= 0 &&
      !this.actionAnimationPlaying &&
      (anim === "idle" || anim === "walkForward" || anim === "moveJog" || anim === "running" || anim === "moveFastRun" || anim === null);
    const goal = relaxed ? 0 : 1;
    const rate = dt * (goal > this.fistGrip ? 14 : 5); // into the fist at once; back to the resting angle gently
    this.fistGrip = goal > this.fistGrip ? Math.min(goal, this.fistGrip + rate) : Math.max(goal, this.fistGrip - rate);
    const held = heldMeleeRotation(hand, this.facingYaw);
    const root = this.equippedWeapon.root;
    root.rotationQuaternion = this.fistGrip <= 0 ? held : Quaternion.Slerp(held, MELEE_FIST_GRIP, this.fistGrip);
    this.plantDt = dt; // (the blade's tipped into the floor once this frame's pose is in: see plantBlade)
  }

  /** How far the blade's driven into the floor (0–1, see plantBlade), and how much longer it's held there after a slam's blow (s). */
  private plantW = 0;
  private plantHold = 0;
  /** This frame's dt, set as the weapon's turned in the hand (null: it wasn't this frame — nothing to tip). */
  private plantDt: number | null = null;

  /**
   * The slams' blade meets the floor (the user, 2026-11-27: it stopped short in the air): coming down into the leap's blow, and held a
   * moment after any slam's — the 4th swing's, the air slam's — it's tipped about the grip so its point reaches the ground (as far as
   * its length allows from where the hand is). Eased in and out, never snapped; nothing done while the point's already down.
   */
  private plantBlade() {
    const dt = this.plantDt;
    this.plantDt = null;
    const root = this.equippedWeapon?.root;
    if (dt === null || !root) return;
    const R = PlayerController.RUN_JUMP;
    let goal = 0;
    if (this.sprintSlamBlow && this.character?.isCurrent(R.animation)) {
      const k = Math.max(0, Math.min(1, (this.swingClipTime() - (R.blow - 0.6)) / 0.5)); // (down by just before the blow)
      goal = k * k * (3 - 2 * k);
    } else if (this.plantHold > 0) {
      this.plantHold -= dt;
      goal = 1;
    }
    this.plantW = goal >= this.plantW ? goal : Math.max(goal, this.plantW - dt / 0.22);
    const tip = this.equippedWeapon?.tip;
    const parent = root.parent as TransformNode | null;
    if (this.plantW <= 0.001 || !tip || !parent) return;
    // This frame's pose, down the chain from the body to the blade's point (each world matrix from its parent's, fresh).
    const chain: TransformNode[] = [];
    for (let n: Node | null = parent; n; n = n.parent) if (n instanceof TransformNode) chain.unshift(n);
    for (const n of chain) n.computeWorldMatrix(true);
    root.computeWorldMatrix(true);
    tip.computeWorldMatrix(true);
    const grip = root.getAbsolutePosition().clone();
    const point = tip.getAbsolutePosition();
    const axis = point.subtract(grip);
    const length = axis.length();
    const floor = sampleGroundHeight(point.x, point.z) + 0.03;
    if (length < 0.2 || point.y <= floor) return;
    // Its heading kept, its point tipped down to the floor.
    let hx = axis.x;
    let hz = axis.z;
    let h = Math.hypot(hx, hz);
    if (h < 1e-3) {
      hx = Math.sin(this.facingYaw);
      hz = Math.cos(this.facingYaw);
      h = 1;
    }
    const down = Math.max(-1, Math.min(1, (floor - grip.y) / length));
    const across = Math.sqrt(1 - down * down);
    // Both ways turned into the hand's own frame, the turn between them made there, after the grip's own.
    const inv = parent.getWorldMatrix().clone().invert();
    const from = Vector3.TransformNormal(axis, inv).normalize();
    const to = Vector3.TransformNormal(new Vector3((hx / h) * across, down, (hz / h) * across), inv).normalize();
    const turn = new Quaternion();
    Quaternion.FromUnitVectorsToRef(from, to, turn);
    const eased = Quaternion.Slerp(Quaternion.Identity(), turn, this.plantW);
    // (Some weapons are held by plain angles, no quaternion: this threw, and lost the frame.)
    root.rotationQuaternion = eased.multiply(root.rotationQuaternion ?? Quaternion.FromEulerVector(root.rotation));
  }
  // ---------- A melee weapon's glow ----------

  /** Its look last set up for (kind, level, how many parts it had loaded), and till the next look at it. */
  private glowKey = "";
  private glowCheck = 0;
  private auraTexture: DynamicTexture | null = null;

  /**
   * A melee weapon glows faintly in its tier's colour, a little more with every level, and from AWAKEN_LEVEL it's wreathed in an aura —
   * a soft haze of its colour drifting off the blade. Its parts get their own materials for it (the models share theirs). Looked at
   * twice a second: it only changes when the weapon, its level or its loaded parts do.
   */
  private updateWeaponGlow(dt: number) {
    this.glowCheck -= dt;
    const w = this.equippedWeapon;
    const melee = !!w && isMelee(w.kind) && !this.externalControl;
    if (this.glowCheck > 0) return;
    this.glowCheck = 0.5;
    if (!melee || !w) return;
    const level = this.progression?.getWeaponLevel(w.kind) ?? 1;
    const parts = w.root.getChildMeshes(false).filter((m) => m.material);
    const key = `${w.kind}:${level}:${parts.length}`;
    if (key === this.glowKey) return;
    this.glowKey = key;
    const tier = PlayerController.TRAIL_TIER_COLOURS[weaponTierIndex(level)];
    // A power awake in it (frost, fire…): its colour through the tier's — blue for frost — a soft coat over the blade, and its aura.
    const ability = weaponAbilityAt(w.kind, level);
    const colour = ability ? Color3.Lerp(tier, PlayerController.ABILITY_COLOURS[ability], ability === "violetStorm" ? 1 : 0.6) : tier;
    const awake = level >= AWAKEN_LEVEL || !!ability;
    // Barely there at first, building with the levels; a steady glow once it's awake.
    const strength = ability === "violetStorm" ? 0.55 : awake ? 0.22 : 0.02 + 0.16 * Math.pow((level - 1) / (AWAKEN_LEVEL - 1), 1.6);
    for (const m of parts) {
      if (!m.metadata?.ownGlowMaterial) {
        m.material = m.material!.clone(`${m.material!.name}-glow`);
        m.metadata = { ...(m.metadata ?? {}), ownGlowMaterial: true };
      }
      const mat = m.material as StandardMaterial | PBRMaterial;
      mat.emissiveColor = colour.scale(strength);
    }
  }

  /** Each weapon power's own colour, for the glow over a blade that has it. */
  private static readonly ABILITY_COLOURS: Record<WeaponAbility, Color3> = {
    frostbite: new Color3(0.45, 0.78, 1),
    kindle: new Color3(1, 0.42, 0.1),
    fireBurst: new Color3(1, 0.38, 0.06),
    frostBurst: new Color3(0.5, 0.82, 1),
    thunderclap: new Color3(0.38, 0.58, 1),
    violetStorm: new Color3(0.62, 0.2, 1),
    bloodsap: new Color3(0.9, 0.12, 0.2),
    keenEdge: new Color3(0.92, 0.95, 1),
    quake: new Color3(0.85, 0.6, 0.25),
  };

  /** How far a carried staff leans, its top tipped forward (radians) — the way a staff is walked with. */
  private static readonly STAFF_LEAN = 0.3;
  /** How far a staff's top is tipped out, away from the body, when walking or running (radians). */
  private static readonly STAFF_ROLL = 0.06;
  /** How far down the staff's own length (from its grip point) the hand holds it. */
  private static readonly STAFF_GRIP_DOWN = new Vector3(0, -0.25, 0);
  /** How far into the real fist grip a melee weapon is (0 = its resting angle, 1 = gripped). */
  private fistGrip = 0;

  getEquippedWeaponKind(): WeaponKind | null {
    return this.equippedWeapon?.kind ?? null;
  }

  /**
   * With a gun: hold the arms in the aiming pose while aiming or right
   * after a shot, otherwise let them follow the walk/run/idle clip. Left
   * alone while a reload (its own arm overlay) is playing.
   */
  private updateGunArms() {
    if (!this.character || this.externalControl) return;
    const overlay = this.character.getUpperBodyOverlay();
    if (this.reloadRemaining > 0) return;
    const hasGun = !!getGunConfig(this.equippedWeapon?.kind) && !this.magicOn;
    const wantAimArms = hasGun && (this.aiming || this.aimPoseHold > 0) && !this.playingHeadHit;
    if (wantAimArms) {
      this.character.holdUpperBody("pistolAiming", SHOT_OVERLAY_BONES);
    } else if (overlay?.held && overlay.name === "pistolAiming") {
      this.character.stopUpperBody();
    }
  }

  /**
   * Runs right after the animation system each frame. With a gun out:
   * pitches the chest with the camera so the gun points where the player
   * is looking — up and down, following the mouse/trackpad or touch-drag
   * just like movement does — and adds the arms' upward recoil kick.
   * Purely additive on top of whatever the clips set this frame.
   */
  private applyGunPose() {
    if (!this.character || this.externalControl || !getGunConfig(this.equippedWeapon?.kind) || this.isDead()) return;
    if (this.gunSprinting) return; // running the other way from the camera — no aim lean
    // Character's right-hand axis in world space (local +X turned by the body's yaw).
    const right = new Vector3(Math.cos(this.facingYaw), 0, -Math.sin(this.facingYaw));
    // beta > PI/2 means the orbit camera sits below its target, i.e. looking up.
    const pitchUp = Math.max(-MAX_AIM_PITCH, Math.min(MAX_AIM_PITCH, this.camera.beta - Math.PI / 2));
    // Babylon is left-handed: a positive turn about "right" tips forward
    // downward, so looking up needs a negative one. Split across two spine
    // bones so the bend reads as a natural lean, not a hinge.
    for (const bone of ["mixamorig:Spine1", "mixamorig:Spine2"]) {
      this.character.getBoneNode(bone)?.rotate(right, -pitchUp * 0.5, Space.WORLD);
    }
    if (this.armRecoil > 0.001) {
      for (const bone of ["mixamorig:RightArm", "mixamorig:LeftArm"]) {
        this.character.getBoneNode(bone)?.rotate(right, -this.armRecoil, Space.WORLD);
      }
    }
    // Both hands on the weapon (not while reloading — that clip moves the hands itself — or flinching).
    if (this.reloadRemaining <= 0 && !this.playingHeadHit && !this.externalControl) this.placeSupportHand(right);
  }

  /** Recomputes a node's world matrix along with every ancestor's, top down (after bones were rotated this frame). */
  private refreshWorld(node: TransformNode) {
    const chain: TransformNode[] = [];
    for (let n: Node | null = node; n; n = n.parent) if (n instanceof TransformNode) chain.unshift(n);
    for (const n of chain) n.computeWorldMatrix(true);
  }

  /**
   * Bends the left arm so the left hand lands on the gun beside the right
   * (see SUPPORT_GRIP_*). Two-bone IK in world space: the elbow is bent to
   * make the shoulder-to-wrist distance right, then the whole arm is
   * swung to point at the grip, then turned about that line so the elbow
   * hangs down and out rather than up.
   */
  private placeSupportHand(charRight: Vector3) {
    const ch = this.character;
    const muzzle = this.equippedWeapon?.muzzle;
    if (!ch || !muzzle) return;
    const shoulder = ch.getBoneNode("mixamorig:LeftArm");
    const elbow = ch.getBoneNode("mixamorig:LeftForeArm");
    const wrist = ch.getBoneNode("mixamorig:LeftHand");
    const gunHand = ch.getBoneNode("mixamorig:RightHand");
    if (!shoulder || !elbow || !wrist || !gunHand) return;

    this.refreshWorld(muzzle);
    const grip = gunHand.getAbsolutePosition().clone();
    const barrel = muzzle.getAbsolutePosition().subtract(grip);
    if (barrel.lengthSquared() < 1e-6) return;
    barrel.normalize();
    const along = (v: Vector3) => v.subtract(barrel.scale(Vector3.Dot(barrel, v))).normalize();
    const left = along(charRight.scale(-1));
    const down = along(new Vector3(0, -1, 0));
    const target = grip.add(barrel.scale(SUPPORT_GRIP_FORWARD)).add(left.scale(SUPPORT_GRIP_LEFT)).add(down.scale(SUPPORT_GRIP_DOWN));

    this.refreshWorld(wrist);
    const S = shoulder.getAbsolutePosition().clone();
    const E = elbow.getAbsolutePosition().clone();
    const W = wrist.getAbsolutePosition().clone();
    const upper = Vector3.Distance(S, E);
    const lower = Vector3.Distance(E, W);
    const reach = Math.min(upper + lower - 0.001, Math.max(Math.abs(upper - lower) + 0.001, Vector3.Distance(S, target)));

    // 1. Elbow angle for that reach.
    const toS = S.subtract(E).normalize();
    const toW = W.subtract(E).normalize();
    const current = Math.acos(Math.max(-1, Math.min(1, Vector3.Dot(toS, toW))));
    const wanted = Math.acos(Math.max(-1, Math.min(1, (upper * upper + lower * lower - reach * reach) / (2 * upper * lower))));
    let hinge = Vector3.Cross(toS, toW);
    if (hinge.lengthSquared() < 1e-8) hinge = charRight.clone();
    hinge.normalize();
    this.rotateTowards(elbow, wrist, hinge, wanted - current, () => {
      const s = shoulder.getAbsolutePosition();
      const e = elbow.getAbsolutePosition();
      const w = wrist.getAbsolutePosition();
      return Math.abs(Math.acos(Math.max(-1, Math.min(1, Vector3.Dot(s.subtract(e).normalize(), w.subtract(e).normalize())))) - wanted);
    });

    // 2. Swing the arm so the wrist points at the grip.
    const W2 = wrist.getAbsolutePosition().subtract(S).normalize();
    const T = target.subtract(S).normalize();
    const swingAxis = Vector3.Cross(W2, T);
    if (swingAxis.lengthSquared() > 1e-10) {
      const swing = Math.acos(Math.max(-1, Math.min(1, Vector3.Dot(W2, T))));
      this.rotateTowards(shoulder, wrist, swingAxis.normalize(), swing, () => Vector3.Distance(wrist.getAbsolutePosition(), target));
    }

    // 3. Elbow down and out: turn the arm about the shoulder-to-grip line.
    const axis = target.subtract(S).normalize();
    const pole = down.add(left).normalize();
    const elbowNow = elbow.getAbsolutePosition().subtract(S);
    const elbowDir = elbowNow.subtract(axis.scale(Vector3.Dot(axis, elbowNow)));
    const poleDir = pole.subtract(axis.scale(Vector3.Dot(axis, pole)));
    if (elbowDir.lengthSquared() > 1e-8 && poleDir.lengthSquared() > 1e-8) {
      elbowDir.normalize();
      poleDir.normalize();
      const twist = Math.acos(Math.max(-1, Math.min(1, Vector3.Dot(elbowDir, poleDir))));
      this.rotateTowards(shoulder, elbow, axis, twist * 0.8, () => -Vector3.Dot(elbow.getAbsolutePosition().subtract(S).normalize(), poleDir));
    }
  }

  /**
   * Rotates `node` about `axis` (world space) by `angle`, then checks
   * with `error` (lower is better, measured after recomputing `probe`'s
   * world position) — and if that made things worse, the rotation sense
   * was backwards for this rig, so it turns the other way instead.
   */
  private rotateTowards(node: TransformNode, probe: TransformNode, axis: Vector3, angle: number, error: () => number) {
    if (Math.abs(angle) < 1e-5) return;
    this.refreshWorld(probe);
    const before = error();
    node.rotate(axis, angle, Space.WORLD);
    this.refreshWorld(probe);
    if (error() > before) {
      node.rotate(axis, -2 * angle, Space.WORLD);
      this.refreshWorld(probe);
    }
  }

  private getRoundsInMagazine(): number {
    const kind = this.equippedWeapon?.kind;
    const gun = getGunConfig(kind);
    if (!kind || !gun) return 0;
    return this.ammoInMagazine.get(kind) ?? gun.magazineSize;
  }

  private getReserve(kind: WeaponKind): number {
    return this.ammoReserve.get(kind) ?? getGunConfig(kind)?.maxReserve ?? 0;
  }

  /** Starts reloading the equipped gun, unless it's already reloading, its magazine is full or there are no spare rounds. */
  private startReload() {
    const kind = this.equippedWeapon?.kind;
    const gun = getGunConfig(kind);
    if (!kind || !gun || this.reloadRemaining > 0 || this.getRoundsInMagazine() >= gun.magazineSize || this.getReserve(kind) <= 0) return;
    this.reloadDuration = gun.reloadSeconds;
    this.reloadRemaining = gun.reloadSeconds;
    // The reload clip on the arms only, like the shot — legs and torso keep
    // walking/running, so the player can reload on the move. Its speed is
    // fitted to the gun's reload time, so the animation and the actual
    // reload always finish together.
    const clipSeconds = this.character?.getAnimationDuration("reload") ?? 0;
    if (clipSeconds > 0) {
      this.character?.playUpperBody("reload", clipSeconds / gun.reloadSeconds, gun.reloadSeconds * 1000, undefined, SHOT_OVERLAY_BONES);
    }
  }

  private updateReload(dt: number) {
    if (this.reloadRemaining <= 0) return;
    this.reloadRemaining = Math.max(0, this.reloadRemaining - dt);
    const kind = this.equippedWeapon?.kind;
    const gun = getGunConfig(kind);
    if (this.reloadRemaining === 0 && kind && gun) {
      // Tops the magazine up from the spare rounds.
      const loaded = this.getRoundsInMagazine();
      const taken = Math.min(gun.magazineSize - loaded, this.getReserve(kind));
      this.ammoInMagazine.set(kind, loaded + taken);
      this.ammoReserve.set(kind, this.getReserve(kind) - taken);
    }
  }

  /** Adds spare rounds (bought at the Headshop), up to what can be carried. Returns how many fitted. */
  addAmmo(kind: WeaponKind, rounds: number): number {
    const gun = getGunConfig(kind);
    if (!gun) return 0;
    const before = this.getReserve(kind);
    const after = Math.min(gun.maxReserve, before + Math.max(0, rounds));
    this.ammoReserve.set(kind, after);
    return after - before;
  }

  /** Rounds per gun (magazine + spare), for the save. */
  exportAmmo(): Partial<Record<WeaponKind, { magazine: number; reserve: number }>> {
    const out: Partial<Record<WeaponKind, { magazine: number; reserve: number }>> = {};
    for (const kind of Object.keys(GUN_CONFIGS) as WeaponKind[]) {
      const gun = GUN_CONFIGS[kind]!;
      out[kind] = { magazine: this.ammoInMagazine.get(kind) ?? gun.magazineSize, reserve: this.getReserve(kind) };
    }
    return out;
  }

  importAmmo(ammo: Partial<Record<WeaponKind, { magazine: number; reserve: number }>> | undefined) {
    for (const [kind, a] of Object.entries(ammo ?? {}) as [WeaponKind, { magazine: number; reserve: number }][]) {
      const gun = getGunConfig(kind);
      if (!gun || !a) continue;
      this.ammoInMagazine.set(kind, Math.max(0, Math.min(gun.magazineSize, Math.floor(a.magazine))));
      this.ammoReserve.set(kind, Math.max(0, Math.min(gun.maxReserve, Math.floor(a.reserve))));
    }
  }

  /** 0-1, how much of the current reload is left (1 = just started, 0 = not reloading) — for the reload ring. */
  getReloadFraction(): number {
    return this.reloadDuration > 0 ? this.reloadRemaining / this.reloadDuration : 0;
  }

  /** The equipped gun's ammo, or null when no gun is equipped. */
  getAmmo(): { inMagazine: number; magazineSize: number; reloading: boolean; reserve: number } | null {
    const kind = this.equippedWeapon?.kind;
    const gun = getGunConfig(kind);
    if (!kind || !gun) return null;
    return { inMagazine: this.getRoundsInMagazine(), magazineSize: gun.magazineSize, reloading: this.reloadRemaining > 0, reserve: this.getReserve(kind) };
  }

  isAiming(): boolean {
    return this.aiming;
  }

  /** Current body facing, in radians — for anything outside this controller that needs it (e.g. a minimap direction arrow), rather than recomputing it independently. */
  getFacingYaw(): number {
    return this.facingYaw;
  }

  /**
   * The camera's own forward direction, expressed as a yaw in the exact
   * same convention as getFacingYaw() (atan2(x, z) — 0 = world +z/north,
   * increasing toward +x/east) — NOT the same value as getFacingYaw()
   * itself. The body's facing now always tracks its own travel
   * direction (see update()), which is genuinely a different direction
   * from wherever the camera is currently pointed whenever the player is
   * strafing, standing still while looking around, or mid-turn — this
   * is specifically for anything that should track where the player is
   * actually looking (e.g. the minimap's rotation), not which way the
   * character model happens to be walking.
   */
  getCameraForwardYaw(): number {
    const alpha = this.camera.alpha;
    const fx = -Math.cos(alpha);
    const fz = -Math.sin(alpha);
    return Math.atan2(fx, fz);
  }

  /** 0-1, the melee combo follow-up window's remaining fraction (1 = window just opened, 0 = expired or not active) — for a UI countdown indicator. 0 whenever there's no active window, not just when it's expired, so the UI can use "> 0" to decide whether to show anything at all. */
  getMeleeComboWindowFraction(): number {
    return this.comboWindowTimer / MELEE_COMBO_WINDOW;
  }

  /** Playback speed of the hit reaction — Head_Hit.glb is 1.167s natively, so ~1s here. */
  private static readonly HEAD_HIT_SPEED = 1.15;

  /**
   * The full 4-hit melee combo, in order. Each entry plays back at
   * `speed` (a speedRatio passed to SkeletalCharacter.play()) and is cut
   * off after `cutoffMs` regardless of the clip's own full length —
   * these are deliberately two independent knobs, not one: an earlier
   * version sped the clips themselves way up (3.0x/4.2x) to make the
   * combo feel snappy, but that made the swings' own motion look
   * unnaturally fast. Then an even earlier version kept speed close to
   * natural (1.1x) but that meant the cutoff — needed to keep the combo
   * feeling quick — landed so early relative to the clip's own slower
   * pace that the swing barely read as happening before being
   * interrupted. 1.4x is the middle ground: real weight to the motion
   * (not a "quick swoop"), while still moving fast enough that a
   * meaningful, visible chunk of each swing plays out before the next
   * action interrupts it — since play() for whatever comes next (the
   * following combo hit, or movement once the chain ends) fires the
   * instant control returns, cutting the previous clip off mid-motion
   * rather than letting it sit through its own full, lengthy tail.
   *
   * cutoffMs is set to roughly 65% of each clip's own full length at its
   * `speed` — was previously a smaller, non-uniform fraction per hit
   * (26%-54%, aiming for comparable absolute visible time rather than a
   * consistent percentage), but that read as cutting off too fast across
   * the board, so this switched to a larger, consistent fraction of each
   * clip's own length instead. Order in this array is the actual combo
   * order (Downward -> Horizontal -> Combo V2 -> 360) — 360 was moved to
   * last/4th (was 3rd) and Combo V2 to 3rd (was 4th) on request, so this
   * is also where the hit order itself lives, not just timing.
   *
   * Natural lengths, measured directly from each clip's own baked
   * keyframe data before picking speed/cutoffMs, not guessed: Downward
   * 1.83s, Horizontal 1.43s, 360 2.43s, Combo V2 3.47s, all confirmed
   * 30fps.
   *
   * Starting points, not measured results — I can't watch any of this
   * play out myself, so if a swing still cuts off before it reads as
   * happening, or the motion itself still looks too fast/slow, `speed`
   * and `cutoffMs` on the relevant entry are the two independent
   * numbers to adjust for it specifically, without needing to retune
   * the whole chain.
   */
  // Each swing plays nearly to its end (~92%), quicker rather than cut short: stopped two-thirds of the way through, the body was
  // left mid-twist — the spin a third of a turn short — and snapped back to standing as the swing ended. `hitFraction` is when
  // the blade lands, as a share of cutoffMs (the same moment of each clip as before).
  private static readonly MELEE_CHAIN: ChainHit[] = [
    // (The first three quick, one after another — each played ~15 % faster than it was, the same stretch of its clip; the fourth a touch
    // slower and heavier, its leap higher — see FINISHER_LEAP.)
    // (2026-11-26: each a little slower — about 10 % — and the spin and the finisher on through the whole of their clips; each blow
    // where it was in its clip. Clips: 1.83 / 1.43 / 2.43 / 2.27 s.)
    { animation: "meleeAttackDownward", speed: 2.5, cutoffMs: 716, hitFraction: 0.333 }, // (the opener quick, its blow where it was)
    { animation: "meleeAttackHorizontal", speed: 1.95, cutoffMs: 672, hitFraction: 0.355, skip: 0.17 }, // (its slow wind-up left out: it starts at once)
    { animation: "meleeAttack360", speed: 2.3, cutoffMs: 1022, hitFraction: 0.357 }, // the spin, to its end
    { animation: "meleeShieldSlash", speed: 1.8, cutoffMs: 1222, hitFraction: 0.564 }, // the finisher: a spinning leap into a slash, landing deep, and up out of it
  ];
  /**
   * Melee weapons swing through MELEE_CHAIN, one hit per press, chaining
   * to the next hit only on a follow-up press within the window; the
   * gun fires. No-op with nothing equipped.
   *
   * The melee branch deliberately ignores a press while the previous
   * swing is still playing (`actionAnimationPlaying`) rather than
   * interrupting it — every swing always plays to its own (cut-off,
   * see MELEE_CHAIN) end before anything else can happen, matching
   * Skyrim's own melee commitment rather than allowing attack-spam to
   * cancel animations early. Whether *this* particular press continues
   * the chain or restarts it from the first hit depends on
   * comboWindowTimer, which only starts counting down once the
   * previous hit's own animation has actually finished (set in its
   * onComplete below) — so the follow-up window begins after a swing
   * ends, not from when it started. Landing the final hit (or letting
   * the window lapse at any point) resets back to the first hit.
   */
  /**
   * Spec section 4/26: hits 1-3 of the chain are single 40-damage swings
   * (one damage window each); the 4th/final animation is a genuine
   * three-swing finisher, and must land three independent 20-damage
   * windows within its own single clip, not one lump 60-damage hit.
   * There's no animation-marker/event system on these clips (checked —
   * this project's animation playback has no such hook anywhere), so
   * per spec section 26's own fallback ("use timed attack windows...
   * if animation events/markers are [not] available"), each window is a
   * scheduled callback at a fraction of the swing's own already-
   * established wall-clock cutoffMs duration.
   */
  private scheduleAttackDamageWindows(hitIndex: number, cutoffMs: number, skipMs = 0) {
    const isFinalHit = hitIndex === PlayerController.MELEE_CHAIN.length - 1;
    // Was [0.3, 0.55, 0.8] — "way too late," per direct feedback on
    // this specific swing only (the other 3 hits' own [0.5] single
    // window isn't part of this complaint). Shifted meaningfully
    // earlier: this clip's actual visible swing motions almost
    // certainly land earlier in its timeline than the back half, which
    // is more likely follow-through/recovery than active striking.
    // One hit per swing; the fourth — the leap that ends the combo — lands a quarter harder.
    const hit = PlayerController.MELEE_CHAIN[hitIndex];
    const windowFractions = [hit.hitFraction];
    const multiplier = isFinalHit ? COMBAT_CONFIG.player.finisherMultiplier : 1;
    const weapon = this.equippedWeapon?.kind ?? null; // the weapon this swing started with gets the credit

    windowFractions.forEach((frac) => {
      this.afterGame((cutoffMs * frac - skipMs) / 1000, () => {
        if (this.disposedFlag) return;
        if (this.blockPhase === "raise" || this.blockPhase === "hold") return; // (the swing given up for the guard before its blow went out)
        this.resolveMeleeDamageWindow(this.rawDamage(weapon, multiplier), weapon, isFinalHit);
      });
    });
  }

  /** One damage window's worth of hit detection — finds every valid enemy in the melee radius+arc right now and damages each exactly once, via one fresh CombatManager attack instance per window (spec section 4: "each swing can hit a valid enemy once during its own damage window", and section 27: multiple enemies can share one window's hit, but not multiple windows' worth from the same window). */
  private resolveMeleeDamageWindow(damage: number, weapon: WeaponKind | null, finisher = false, finisherReach = PlayerController.FINISHER_REACH) {
    if (!this.combatManager || !this.getEnemies) {
      // Was a completely silent early-return before — if combatManager
      // or getEnemies were ever unset after being set once in
      // setCombatSystems (they never should be, since nothing else
      // reassigns them, but this makes that assumption visible instead
      // of an invisible dead end), this is exactly the kind of thing
      // that would look identical to "damage just stops working" with
      // literally nothing in the console to explain why.
      console.warn("resolveMeleeDamageWindow: combatManager or getEnemies missing — damage window silently skipped.");
      return;
    }
    const cfg = COMBAT_CONFIG.player;
    const facing = this.meleeLockedFacing ?? this.facingYaw;
    // (The combo's fourth swing hits all round him, a fifth further — the circle shown for it.)
    const reach = weaponReach(weapon, cfg.meleeRadius) * (finisher ? finisherReach : 1);
    const targets = this.combatManager.findTargetsInArc(
      this.getPosition(),
      facing,
      reach,
      finisher ? Math.PI : cfg.attackArcHalfAngle,
      this.getEnemies(),
      false, // excludeIsEnemy=false: this is a player attack, so it should only ever hit isEnemy targets, which findTargetsInArc's own c.isEnemy===excludeIsEnemy check already guarantees
      ENEMY_BODY_RADIUS, // (an enemy whose body reaches into the cone on the ground is hit — what's shown is what's hit)
    );
    const attackInstanceId = this.combatManager.beginAttackInstance();
    let landed = false;
    try {
      // Each target's own applyDamage call is isolated — a killing blow
      // can trigger a chain of side effects (death state, a death
      // animation play call, gold drop, etc.), and if any one of those
      // ever threw, an unguarded forEach would abort right there: the
      // remaining targets in *this same swing* would never get damaged,
      // and — worse — endAttackInstance below would never run, since a
      // thrown error skips everything after it. The finally block
      // guarantees cleanup happens regardless.
      targets.forEach((t) => {
        try {
          const before = t.getCurrentHealth();
          // (The combo's last blow and the air slam throw whoever they fell.)
          if (finisher ? heavyBlow(() => this.combatManager!.applyDamage(this, t, damage, attackInstanceId, weapon)) : this.combatManager!.applyDamage(this, t, damage, attackInstanceId, weapon)) {
            this.weaponAbility(weapon, t, before - t.getCurrentHealth(), damage);
            if (finisher) t.knockFlinch?.(); // (the combo's last blow staggers whoever it catches — not a mutant)
            landed = true;
            t.flashHit?.();
            this.hitSpark(t.getPosition());
          }
        } catch (err) {
          console.error(`applyDamage threw for target "${t.id}" — isolated, other targets in this swing still processed:`, err);
        }
      });
      // The combo's last blow, all round him as the blade comes down — whether it caught anyone or not: the fire and frost weapons'
      // great burst erupting from the ground (and hurting more); any other weapon's the dirt kicked up where it slams into the ground.
      const ability = weapon ? weaponAbilityAt(weapon, this.progression?.getWeaponLevel(weapon) ?? 1) : undefined;
      // The slam's wave across the floor where the blade comes down: in its effect's colour, its effect flying up inside it, if it has one.
      if (finisher) {
        this.plantHold = Math.max(this.plantHold, 0.16); // (its blade left in the floor a moment: see plantBlade)
        this.impactWave ??= new ImpactWaveFx(this.scene);
        const p = this.getPosition();
        const yaw = this.meleeLockedFacing ?? this.facingYaw;
        const x = p.x + Math.sin(yaw) * 1.1;
        const z = p.z + Math.cos(yaw) * 1.1;
        const look: WaveLook = ability === "fireBurst" || ability === "kindle" ? "fire" : ability === "frostBurst" || ability === "frostbite" ? "frost" : ability === "thunderclap" ? "thunder" : ability === "violetStorm" ? "violet" : "plain";
        // (A frame on — each slam's work spread over its frames: see nextFrames.)
        this.nextFrames.push(() => this.impactWave!.play(new Vector3(x, sampleGroundHeight(x, z), z), reach * 1.25, look));
      }
      if (finisher && (ability === "fireBurst" || ability === "frostBurst")) {
        this.elementBurst(ability === "fireBurst" ? "fire" : "frost", this.getPosition(), reach, damage * 0.6, null);
      } else if (finisher && ability === "thunderclap") {
        this.thunderShock(this.getPosition(), reach * 1.7, damage * 0.5);
      } else if (finisher && ability === "violetStorm") {
        // Slammed into the ground: where it strikes, the great ring and bolts raking out, and the rest of the blow struck on everyone close.
        this.thunderShock(this.getPosition(), reach * 2, damage * 0.55, true);
        const p = this.getPosition();
        const yaw = this.meleeLockedFacing ?? this.facingYaw;
        const gx = p.x + Math.sin(yaw) * 1.1;
        const gz = p.z + Math.cos(yaw) * 1.1;
        this.violetBolts().slash(new Vector3(gx, sampleGroundHeight(gx, gz) + 0.2, gz), new Vector3(0, 1, 0), 2.4);
      } else if (finisher) {
        this.bursts ??= new ElementBursts(this.scene);
        const at = this.getPosition().clone();
        this.nextFrames.push(() => this.bursts!.play("earth", new Vector3(at.x, sampleGroundHeight(at.x, at.z) + 1, at.z), reach));
      }
    } finally {
      this.combatManager.endAttackInstance(attackInstanceId);
    }
    // The Violet Shadow's slash, whether it caught anyone or not: lightning leaping off the blade along its way.
    if (weapon && weaponAbilityAt(weapon, this.progression?.getWeaponLevel(weapon) ?? 1) === "violetStorm" && !finisher) {
      const p = this.getPosition();
      const yaw = this.meleeLockedFacing ?? this.facingYaw;
      this.violetBolts().slash(new Vector3(p.x + Math.sin(yaw) * 0.9, p.y + 1.15, p.z + Math.cos(yaw) * 0.9), new Vector3(Math.sin(yaw), 0, Math.cos(yaw)), 1.5);
    }
    // The slam's weight whether it caught anyone or not (the 4th swing, the jump slam): the screen jolted a little, a rush of blur
    // (2026-11-28, the user: more power). The leap has its own, stronger (see leapImpact).
    if (finisher && !this.leaping) {
      this.shake(0.1, 0.3);
      this.motionPulse = Math.max(this.motionPulse, 0.85);
      this.cameraImpulse({ beta: -0.012, fov: 0.02, dur: 0.45, rise: 0.04 });
    }
    // The finisher camera (the 4th swing, the air slam, the leap) — usually cut in already, just before the blow (queueFinishCam); this
    // is its fallback, on the blow itself.
    if (finisher) this.startFinishCam(targets.length > 0 ? targets[0].getPosition() : this.finishAim(), 0);
    // The swing catches for an instant on what it hit.
    if (landed) {
      this.character?.hitPause(finisher ? 110 : 75, 0.12);
      this.swingKick = finisher ? 0.32 : 0.16; // (the camera leans in on the blow — see update) (subtle: 0.5 / 0.28, then 0.7 / 0.4, now less)
      this.shake(finisher ? 0.07 : 0.025, finisher ? 0.22 : 0.12);
      this.motionPulse = finisher ? 1 : 0.65; // (the screen's own jolt of blur and colour — see MotionFx)
    }
  }

  private sparks: ParticleSystem | null = null;

  /**
   * Where a blow lands: a small, quick burst of warm sparks off the target's side toward Clipper, at chest height — one shared particle
   * system, moved to each hit and given a handful to throw (no new system or texture per hit).
   */
  private hitSpark(target: Vector3) {
    if (!this.sparks) {
      const size = 32;
      const tex = new DynamicTexture("hit-spark-tex", size, this.scene, false);
      const ctx = tex.getContext() as CanvasRenderingContext2D;
      const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
      g.addColorStop(0, "rgba(255,255,255,1)");
      g.addColorStop(0.35, "rgba(255,230,170,0.8)");
      g.addColorStop(1, "rgba(255,200,120,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, size, size);
      tex.update();
      const ps = new ParticleSystem("hit-sparks", 120, this.scene);
      ps.particleTexture = tex;
      ps.emitter = Vector3.Zero();
      ps.minEmitBox = new Vector3(-0.08, -0.08, -0.08);
      ps.maxEmitBox = new Vector3(0.08, 0.08, 0.08);
      ps.color1 = new Color4(1, 0.92, 0.7, 0.6);
      ps.color2 = new Color4(1, 0.75, 0.4, 0.5);
      ps.colorDead = new Color4(1, 0.5, 0.2, 0);
      // (Streaks, stretched along the way each flies — sparks off steel, not dots.)
      ps.billboardMode = ParticleSystem.BILLBOARDMODE_STRETCHED;
      // (Bigger since 2026-11-27: more of them, larger, flung further and lasting a little longer.)
      ps.minSize = 0.035;
      ps.maxSize = 0.075;
      ps.minScaleY = 3.5;
      ps.maxScaleY = 7;
      ps.minLifeTime = 0.15;
      ps.maxLifeTime = 0.32;
      ps.minEmitPower = 4;
      ps.maxEmitPower = 9;
      ps.direction1 = new Vector3(-1, 0.4, -1);
      ps.direction2 = new Vector3(1, 1.4, 1);
      ps.gravity = new Vector3(0, -9, 0);
      ps.emitRate = 0;
      ps.updateSpeed = 0.016;
      ps.blendMode = ParticleSystem.BLENDMODE_ADD;
      ps.start();
      this.sparks = ps;
    }
    const me = this.mesh.position;
    const dx = me.x - target.x;
    const dz = me.z - target.z;
    const d = Math.hypot(dx, dz) || 1;
    // A little in front of the target, toward Clipper; at chest height off the target's own ground.
    const at = new Vector3(target.x + (dx / d) * 0.35, sampleGroundHeight(target.x, target.z) + 1.15, target.z + (dz / d) * 0.35);
    (this.sparks.emitter as Vector3).copyFrom(at);
    this.sparks.manualEmitCount = Math.round(24 * QUALITY.particleScale);
    this.hitBurst(at);
    if (this.equippedWeapon) this.slashFlash(at); // (a blade's cut — a fist's blow is no slash)
  }

  /** A blow's star of light where it lands: thrown wide and gone in a blink, pooled. */
  private hitBursts: { mesh: Mesh; life: number }[] = [];
  private nextHitBurst = 0;
  private static readonly BURST_LIFE = 0.12;

  private hitBurst(at: Vector3) {
    if (!this.hitBursts.length) {
      const size = 128;
      const tex = new DynamicTexture("hit-burst-tex", size, this.scene, false);
      const ctx = tex.getContext() as CanvasRenderingContext2D;
      const c = size / 2;
      const glow = ctx.createRadialGradient(c, c, 0, c, c, c * 0.55);
      glow.addColorStop(0, "rgba(255,255,255,0.95)");
      glow.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, size, size);
      ctx.fillStyle = "#fff";
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2 + Math.random() * 0.35;
        const far = c * (i % 2 ? 0.62 : 0.95);
        const w = 5 + Math.random() * 3;
        ctx.beginPath();
        ctx.moveTo(c - Math.sin(a) * w, c + Math.cos(a) * w);
        ctx.lineTo(c + Math.cos(a) * far, c + Math.sin(a) * far);
        ctx.lineTo(c + Math.sin(a) * w, c - Math.cos(a) * w);
        ctx.closePath();
        ctx.fill();
      }
      tex.update();
      tex.hasAlpha = true;
      const mat = new StandardMaterial("hit-burst-mat", this.scene);
      mat.diffuseColor = Color3.Black();
      mat.specularColor = Color3.Black();
      mat.emissiveColor = new Color3(1, 0.86, 0.6);
      mat.opacityTexture = tex;
      mat.disableLighting = true;
      mat.disableDepthWrite = true;
      mat.alphaMode = 1; // additive
      for (let i = 0; i < 4; i++) {
        const mesh = MeshBuilder.CreatePlane(`hit-burst-${i}`, { size: 1.3 }, this.scene); // (1.15, then 1.6, now between)
        mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
        mesh.material = mat;
        mesh.isPickable = false;
        mesh.setEnabled(false);
        this.hitBursts.push({ mesh, life: 0 });
      }
    }
    const b = this.hitBursts[this.nextHitBurst];
    this.nextHitBurst = (this.nextHitBurst + 1) % this.hitBursts.length;
    b.mesh.position.copyFrom(at);
    b.mesh.rotation.z = Math.random() * Math.PI * 2;
    b.life = PlayerController.BURST_LIFE;
    b.mesh.setEnabled(true);
  }

  /** The cut's flash: a few thin bright streaks, pooled. */
  private slashes: { mesh: Mesh; holder: TransformNode; life: number; roll: number }[] = [];
  private nextSlash = 0;
  private static readonly SLASH_LIFE = 0.09;

  /**
   * A blade's cut, seen: a thin, bright streak across the foe at the blow — slanted the way blades cut — flicking out to its length and
   * gone in a tenth of a second. Facing the camera.
   */
  private slashFlash(at: Vector3) {
    if (!this.slashes.length) {
      const w = 128;
      const h = 16;
      const tex = new DynamicTexture("slash-tex", { width: w, height: h }, this.scene, false);
      const ctx = tex.getContext() as CanvasRenderingContext2D;
      const img = ctx.createImageData(w, h);
      for (let y = 0; y < h; y++) {
        const v = Math.abs(y / (h - 1) - 0.5) * 2;
        for (let x = 0; x < w; x++) {
          const u = x / (w - 1);
          // Sharp: a hairline, thickest a little past its middle, tapering to points at both ends.
          const thick = Math.sin(Math.PI * Math.pow(u, 0.8)) * 0.9;
          const a = Math.max(0, 1 - v / Math.max(0.05, thick)) ** 2;
          const i = (y * w + x) * 4;
          img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
          img.data[i + 3] = Math.round(255 * a);
        }
      }
      ctx.putImageData(img, 0, 0);
      tex.update();
      tex.hasAlpha = true;
      const mat = new StandardMaterial("slash-mat", this.scene);
      mat.diffuseColor = Color3.Black();
      mat.specularColor = Color3.Black();
      mat.emissiveColor = new Color3(1, 0.97, 0.9);
      mat.opacityTexture = tex;
      mat.disableLighting = true;
      mat.disableDepthWrite = true;
      mat.alphaMode = 1; // additive
      for (let i = 0; i < 3; i++) {
        // (Facing the camera through its holder, so its own turn — the slant of the cut — stays its own.)
        const holder = new TransformNode(`slash-holder-${i}`, this.scene);
        holder.billboardMode = Mesh.BILLBOARDMODE_ALL;
        const mesh = MeshBuilder.CreatePlane(`slash-${i}`, { width: 1.9, height: 0.14 }, this.scene); // (a hairline: thin and sharp — 2026-11-27)
        mesh.parent = holder;
        mesh.material = mat;
        mesh.isPickable = false;
        mesh.setEnabled(false);
        this.slashes.push({ mesh, holder, life: 0, roll: 0 });
      }
    }
    const s = this.slashes[this.nextSlash];
    this.nextSlash = (this.nextSlash + 1) % this.slashes.length;
    s.holder.position.copyFrom(at);
    s.roll = (Math.random() < 0.5 ? 1 : -1) * (0.35 + Math.random() * 0.45);
    s.life = PlayerController.SLASH_LIFE;
    s.mesh.setEnabled(true);
  }

  private updateSlashes(dt: number) {
    for (const b of this.hitBursts) {
      if (b.life <= 0) continue;
      b.life -= dt;
      const t = 1 - Math.max(0, b.life) / PlayerController.BURST_LIFE;
      b.mesh.scaling.setAll(0.35 + 0.9 * Math.pow(t, 0.45));
      b.mesh.visibility = (1 - t) * (1 - t);
      if (b.life <= 0) b.mesh.setEnabled(false);
    }
    for (const s of this.slashes) {
      if (s.life <= 0) continue;
      s.life -= dt;
      const t = 1 - Math.max(0, s.life) / PlayerController.SLASH_LIFE;
      // Flicked out to its full length in the first third, then thinning away.
      s.mesh.scaling.set(0.35 + 0.75 * Math.min(1, t * 3), 1 - t * 0.6, 1);
      s.mesh.rotation.z = s.roll;
      s.mesh.visibility = 1 - t * t;
      if (s.life <= 0) s.mesh.setEnabled(false);
    }
  }

  /**
   * The finisher's slash, driven deeper: through the stroke (from the blade coming over until it's rising again) the spine bends further
   * forward and the sword arm reaches further down and out — the blade comes down near the ground and sweeps on forward, not stopping
   * at knee height. Eased in and out, laid over the clip after it's posed each frame.
   */
  private deepenFinisher() {
    const anim = this.character?.getCurrentAnimationName();
    if (!this.character || this.meleeSwingRemaining <= 0 || (anim !== "meleeShieldSlash" && anim !== "meleeRunJumpAttack")) return;
    const clipT = this.swingClipTime(); // seconds into the clip
    // (The leap's the same, bent down into its blow — the blade's to meet the floor: see plantBlade.)
    const b = PlayerController.RUN_JUMP.blow;
    const [from, peak, until] = anim === "meleeShieldSlash" ? PlayerController.FINISHER_DIG : [b - 0.45, b, b + 0.55];
    if (clipT <= from || clipT >= until) return;
    const w = clipT < peak ? (clipT - from) / (peak - from) : 1 - (clipT - peak) / (until - peak);
    const k = Math.sin((w * Math.PI) / 2); // eased
    for (const [bone, angle] of PlayerController.FINISHER_DIG_BONES) {
      const node = this.character.getBoneNode(bone);
      if (node?.rotationQuaternion) node.rotationQuaternion.multiplyInPlace(Quaternion.RotationAxis(PlayerController.FIST_AXIS, angle * k));
    }
  }
  /**
   * Beaming while walking: the sidestep and back-step torch walks twist the hips (and so the torch stance laid over them) by up to 60°
   * off the way Clipper faces. Here the spine is turned back by that much, so whatever the legs are doing his shoulders and head stay
   * square to the crosshair — as in the standing torch stance. Eased, so a change of direction doesn't jerk him round.
   */
  private squareBeamStance() {
    const c = this.character;
    const walking = this.staffRaised && !!c && (c.getCurrentAnimationName() ?? "").startsWith("torchWalk");
    if (!c || (!walking && Math.abs(this.stanceTwist) < 0.01)) {
      this.stanceTwist = 0;
      return;
    }
    const chest = c.getBoneNode("mixamorig:Spine2");
    const spine = c.getBoneNode("mixamorig:Spine");
    if (!chest || !spine) return;
    let want = 0;
    if (walking) {
      // This frame's pose, down the chain from the hips (each world matrix from its parent's, fresh).
      for (const n of ["Hips", "Spine", "Spine1", "Spine2"]) c.getBoneNode(`mixamorig:${n}`)?.computeWorldMatrix(true);
      const f = Vector3.TransformNormal(Vector3.Forward(), chest.getWorldMatrix());
      let off = Math.atan2(f.x, f.z) - this.facingYaw - PlayerController.TORCH_CHEST_YAW;
      off = Math.atan2(Math.sin(off), Math.cos(off));
      want = -off;
    }
    this.stanceTwist += (want - this.stanceTwist) * Math.min(1, (this.lastDt || 0.016) * 14);
    spine.rotate(Vector3.Up(), this.stanceTwist, Space.WORLD);
  }
  private stanceTwist = 0;
  /** Where the chest points in the standing torch stance, off the way the body faces (measured: −32°). */
  private static readonly TORCH_CHEST_YAW = (-32 * Math.PI) / 180;

  /** When (clip seconds) the finisher's dig starts, is deepest, and is gone. */
  private static readonly FINISHER_DIG: [number, number, number] = [1.0, 1.3, 1.85];
  /** How much further each bone bends through it (radians, forward about its own X). */
  private static readonly FINISHER_DIG_BONES: [string, number][] = [
    ["mixamorig:Spine", 0.16],
    ["mixamorig:Spine1", 0.16],
    ["mixamorig:Spine2", 0.12],
    ["mixamorig:RightArm", 0.35],
  ];

  /** The fingers' bend into a fist round a melee weapon's grip (about the finger bones' own X; checked close up, side-on). */
  private static readonly FIST_AXIS = new Vector3(1, 0, 0);

  /** With a melee weapon in hand, the right hand closes round its grip (the clips leave it open, as for an empty hand). */
  private gripMeleeWeapon() {
    if (this.character && isStaff(this.equippedWeapon?.kind)) {
      this.character.curlFingers("Left", PlayerController.FIST_AXIS, 1.4, PlayerController.FIST_AXIS, -0.6);
      return;
    }
    if (!this.character || !isMelee(this.equippedWeapon?.kind)) return;
    this.character.curlFingers("Right", PlayerController.FIST_AXIS, 1.4, PlayerController.FIST_AXIS, 0.6);
  }

  /** Makes the weapons' bursts now and compiles their shaders (while the world loads) — see ElementBursts.warmUp. */
  warmUpEffects() {
    this.bursts ??= new ElementBursts(this.scene);
    this.bursts.warmUp();
  }

  /** The fire and frost weapons' bursts (the look; the damage is dealt here). */
  private bursts: ElementBursts | null = null;
  private static readonly HIT_BURST_RADIUS = 2.3;

  /**
   * A fire or frost burst at `center` (on the ground under it): everyone in `radius` but `spare` hurt for `damage` (less toward its
   * edge) and burned or slowed — and the flash, wave and sparks of it.
   */
  private elementBurst(element: BurstElement, center: Vector3, radius: number, damage: number, spare: Combatant | null) {
    this.bursts ??= new ElementBursts(this.scene);
    // (The combo's last blow — no one spared — blasts out from him; a blade's own burst round one it hits only flares.)
    this.bursts.play(element, new Vector3(center.x, sampleGroundHeight(center.x, center.z) + 1, center.z), radius, !spare);
    if (!this.combatManager || !this.getEnemies) return;
    const weapon = this.equippedWeapon?.kind ?? null;
    for (const e of this.getEnemies()) {
      if (e === spare || e.isDead()) continue;
      const p = bodyAt(e, center);
      const d = Math.hypot(p.x - center.x, p.z - center.z);
      if (d > radius) continue;
      const id = this.combatManager.beginAttackInstance();
      try {
        // (The great burst throws whoever it fells, as the blow itself does — see heavyBlow; a hit's own small burst doesn't.)
        const hit = () => this.combatManager!.applyDamage(this, e, damage * (1 - 0.4 * (d / radius)), id, weapon);
        if (spare ? hit() : heavyBlow(hit)) {
          if (element === "fire") e.burn?.(2.5);
          else e.slow?.(0.5, 2);
          if (!spare) e.knockFlinch?.(); // (the combo's last blow's great burst: everyone in it reels)
        }
      } finally {
        this.combatManager.endAttackInstance(id);
      }
    }
  }

  /** The Sativa Broadsword's lightning (its Thunderclap: the look's LightningHits'). */
  private lightning: LightningHits | null = null;
  /** The Violet Shadow's, the same in purple. */
  private violetLightning: LightningHits | null = null;
  private violetBolts(): LightningHits {
    return (this.violetLightning ??= new LightningHits(this.scene, true));
  }

  /** The Thunderclap's burst round `at` (his feet): a ring of lightning out to `radius`, everyone in it struck for `damage` (less toward its edge) and jolted. */
  private thunderShock(at: Vector3, radius: number, damage: number, violet = false) {
    if (violet) this.violetBolts().shock(at, radius);
    else {
      this.lightning ??= new LightningHits(this.scene);
      this.lightning.shock(at, radius);
    }
    if (!this.combatManager || !this.getEnemies) return;
    const weapon = this.equippedWeapon?.kind ?? null;
    for (const e of this.getEnemies()) {
      if (e.isDead()) continue;
      const p = bodyAt(e, at);
      const d = Math.hypot(p.x - at.x, p.z - at.z);
      if (d > radius) continue;
      const id = this.combatManager.beginAttackInstance();
      try {
        if (heavyBlow(() => this.combatManager!.applyDamage(this, e, damage * (1 - 0.4 * (d / radius)), id, weapon))) {
          e.electrify?.(0.6);
          e.knockFlinch?.();
        }
      } finally {
        this.combatManager.endAttackInstance(id);
      }
    }
  }

  /** A special weapon's power, on a target it has just hit for `dealt` (see WEAPON_DEFS' abilities). */
  private weaponAbility(weapon: WeaponKind | null, target: Combatant, dealt: number, raw: number) {
    const ability = weapon ? weaponAbilityAt(weapon, this.progression?.getWeaponLevel(weapon) ?? 1) : undefined;
    if (!ability || !weapon) return;
    if (ability === "frostbite") target.slow?.(0.5, 3);
    else if (ability === "thunderclap" || ability === "violetStorm") {
      // A crack of lightning on the foe: a star of short bolts, and a jolt.
      const bolts = ability === "violetStorm" ? this.violetBolts() : (this.lightning ??= new LightningHits(this.scene));
      const p = target.getPosition();
      const at = new Vector3(p.x, p.y + 1.2, p.z);
      bolts.hit(at);
      target.electrify?.(0.25);
    } else if (ability === "quake") target.slow?.(0.15, 0.8);
    else if (ability === "bloodsap") {
      if (dealt > 0) this.heal(Math.max(1, Math.round(dealt * 0.1)), false);
    } else if (ability === "kindle") {
      target.burn?.(3.2);
      for (let k = 1; k <= 3; k++) {
        setTimeout(() => {
          if (this.disposedFlag || !this.combatManager || target.isDead()) return;
          const burn = this.combatManager.beginAttackInstance();
          this.combatManager.applyDamage(this, target, raw / 6, burn, weapon);
          this.combatManager.endAttackInstance(burn);
        }, k * 1000);
      }
    } else if (ability === "fireBurst" || ability === "frostBurst") {
      // A small burst round the foe the blow landed on: its neighbours caught in it (it took the blow itself).
      this.elementBurst(ability === "fireBurst" ? "fire" : "frost", target.getPosition(), PlayerController.HIT_BURST_RADIUS, raw * 0.35, target);
      if (ability === "fireBurst") target.burn?.(2.5);
      else target.slow?.(0.5, 2);
    } else if (ability === "keenEdge" && Math.random() < 0.25 && !target.isDead()) {
      // A clean cut: the same blow again, at once.
      const cut = this.combatManager?.beginAttackInstance();
      if (cut && this.combatManager) {
        this.combatManager.applyDamage(this, target, raw, cut, weapon);
        this.combatManager.endAttackInstance(cut);
      }
    }
  }

  attack() {
    // Any new attack (melee or gun) calls character.play() on this same
    // character, which invalidates whatever animation's own onComplete
    // callback was still pending — including headHit's. Since headHit
    // was changed to be interruptible (see receiveDamage's own comment)
    // so it can now fire even mid-swing, the reverse became newly
    // possible too: attacking again while headHit is still playing
    // would silently strand playingHeadHit at true forever, since its
    // onComplete (the only place that clears it) would simply never
    // run. That's a much worse failure than a skipped animation — it
    // permanently blocks isInvulnerable() at true, meaning the player
    // could never take damage, or therefore ever play headHit, again.
    // Explicitly resetting it here, the same way headHit's own branch
    // resets actionAnimationPlaying/meleeLockedFacing when it
    // interrupts a swing, closes that loop in both directions.
    this.playingHeadHit = false;
    this.headHitElapsed = 0;
    if (this.magicOn) {
      this.castMagic();
      return;
    }
    // A blade in its sheath: drawn first (quick), the swing straight after; mid-draw, the swing waits for it.
    if (this.equippedWeapon && isMelee(this.equippedWeapon.kind)) {
      if (this.drawAnim) {
        if (this.drawAnim.kind === "draw") this.drawQueuedAttack = true;
        return;
      }
      if (this.sheathed) {
        this.drawQueuedAttack = true;
        this.startDraw();
        return;
      }
    }
    if (!this.equippedWeapon) {
      this.punch();
      return;
    }
    if (isStaff(this.equippedWeapon.kind)) return; // the staff's beam is held, not pressed (see updateStaff)
    const gun = getGunConfig(this.equippedWeapon.kind);
    if (gun) {
      if (this.reloadRemaining > 0) return; // can't fire mid-reload
      const rounds = this.getRoundsInMagazine();
      if (rounds <= 0) {
        this.startReload();
        return;
      }
      this.ammoInMagazine.set(this.equippedWeapon.kind, rounds - 1);
      this.flashCue("line", { yaw: this.cameraForwardYaw(), length: 20, wait: 0 }); // (the shot's way, flashed)
      this.fireGun(this.rawDamage(this.equippedWeapon.kind), this.equippedWeapon.kind);
      if (rounds - 1 <= 0) this.startReload(); // last round fired — reload straight away
      return;
    }
    // In a double jump's air: the slam (see startAirSlam).
    if (this.jumping && this.airJumped && this.meleeSwingRemaining <= 0 && this.hazeFlight !== "air" && !this.fireWings) {
      this.startAirSlam();
      return;
    }
    // Sprinting, blade in hand, breath enough: the sprint attack (see startSprintSlam).
    // (Only once he's been sprinting a second — up to speed, the blur come on: a tap of sprint and a swing is a swing.)
    if (this.leapReady()) {
      this.startSprintSlam();
      return;
    }
    if (this.meleeSwingRemaining > 0) {
      // A swing is committed to playing out — but its last bit of follow-through can be cut by the next hit of the chain, so the
      // combo flows (not the finisher's, and not a punch's).
      const chaining = this.meleeSwingIndex >= 0 && this.meleeSwingIndex < this.comboLength() - 1 && this.meleeRootRemaining <= 0;
      if (!chaining || this.meleeSwingRemaining > this.meleeSwingTotal * PlayerController.CHAIN_EARLY_SHARE) return;
      this.meleeSwingRemaining = 0;
      this.finishMeleeSwing();
    }

    // The swing goes the way the camera looks (see beginMeleeCommit) — the body turns round onto it.
    this.beginMeleeCommit();
    this.meleeLockedFacingElapsed = 0; // fresh swing, fresh safety-net budget
    // Lock-on biases the swing's own facing toward the locked target —
    // spec section 9: "calculate the attack direction toward the locked
    // enemy... do not extend the attack radius." This only changes which
    // way the swing faces, never whether it can reach.
    this.updateLockOnValidity();
    let autoReach = 0;
    if (this.lockedTarget) {
      const toTarget = this.lockedTarget.getPosition().subtract(this.getPosition());
      if (Math.hypot(toTarget.x, toTarget.z) > 0.01) {
        this.meleeLockedFacing = Math.atan2(toTarget.x, toTarget.z);
      }
    } else if (this.autoAim) {
      // The auto-lock: nobody in the swing's cone, but a foe close by — the swing goes round to him (the first who came near).
      const near = this.autoLockTarget(this.meleeLockedFacing ?? this.facingYaw);
      // (The auto-lock is the one thing that turns a swing away from where the camera looks.)
      if (near) {
        const to = near.getPosition().subtract(this.getPosition());
        this.meleeLockedFacing = Math.atan2(to.x, to.z);
        // (And a little way toward him, if he's beyond the blade's reach.)
        autoReach = Math.min(1, Math.max(0, Math.hypot(to.x, to.z) - weaponReach(this.equippedWeapon.kind, COMBAT_CONFIG.player.meleeRadius) * 0.8));
      }
    }

    const hitIndex = this.comboWindowTimer > 0 ? this.comboNextHitIndex : 0;
    const hit = PlayerController.MELEE_CHAIN[hitIndex];
    // Each weapon its own pace: a light blade's swing is played quicker, a maul's slower (and it hits harder for it — see WEAPON_DEFS).
    const pace = WEAPON_DEFS[this.equippedWeapon.kind].speed;
    const cutoffMs = hit.cutoffMs / pace;
    this.comboWindowTimer = 0; // consumed either way — a fresh window opens when this swing ends, unless it was the finisher
    this.meleeSwingIndex = hitIndex;
    // Its follow-through after the blow, cut a little short (SWING_TAIL): the next swing, a step or the guard comes that much sooner.
    // (Its wind-up skipped, if it has one to skip: all of it that much sooner.)
    const skipMs = ((hit.skip ?? 0) / (hit.speed * pace)) * 1000;
    const hitMs = cutoffMs * hit.hitFraction - skipMs;
    const endMs = hitMs + cutoffMs * (1 - hit.hitFraction) * SWING_TAIL;
    this.meleeSwingRemaining = endMs / 1000;
    this.meleeRootRemaining = (cutoffMs * Math.min(1, hit.hitFraction + 0.2) - skipMs) / 1000;
    this.meleeSwingTotal = endMs / 1000;
    this.meleeSwingClipRate = hit.speed * pace;
    this.swingClipFrom = hit.skip ?? 0;
    this.startLunge(PlayerController.LUNGE_BY_HIT[hitIndex] + autoReach, hitMs / 1000);
    // The view goes with the swing (see cameraImpulse) — loosely and only a little (2026-11-27, the user: the first take felt stiff and
    // odd): one soft drift the blade's way round (the camera's alpha runs against his facing, so toward the blade's side is a negative
    // alpha), easing in over the swing and out after it; the finisher a soft breath out of the view.
    {
      const blow = Math.max(0, hitMs / 1000 - 0.05);
      const way = -Math.sign(PlayerController.TRAIL_BY_HIT[hitIndex]?.toAngle ?? 1);
      const soft = { delay: blow * 0.5, rise: Math.max(0.14, blow * 0.7), dur: 0.75 };
      if (hitIndex === 0) this.cameraImpulse({ ...soft, beta: -0.01, fov: -0.006 });
      else if (hitIndex === 1) this.cameraImpulse({ ...soft, alpha: way * 0.016, fov: -0.005 });
      else if (hitIndex === 2) this.cameraImpulse({ ...soft, alpha: way * 0.02, fov: -0.007, dur: 0.85 });
      else this.cameraImpulse({ ...soft, beta: -0.014, fov: 0.016, dur: 0.9 });
    }
    const path = PlayerController.SWING_PATHS[hit.animation];
    if (path) this.swingTravelScale = this.travelAllowed(path.travel[path.travel.length - 1]) / path.travel[path.travel.length - 1];
    this.bridge?.emit("comboChanged", { hitIndex, length: this.comboLength(), resetting: false });
    this.scheduleAttackDamageWindows(hitIndex, cutoffMs, skipMs);

    // The full-body swing, so its whole form shows. The player can still
    // move, slowly (MELEE_SWING_MOVE_FACTOR). Its end is timed by
    // meleeSwingRemaining (see finishMeleeSwing), not by the animation,
    // so nothing can leave the swing stuck.
    this.character?.play(hit.animation, false, undefined, hit.speed * pace, cutoffMs - skipMs);
    if (hit.skip) this.character?.seekCurrent(hit.skip, false, hit.speed * pace);
    this.swingTrail(cutoffMs - skipMs, hitIndex, hitMs / (cutoffMs - skipMs));
    this.cueBlow(hitMs / 1000);
    if (hitIndex === PlayerController.MELEE_CHAIN.length - 1) this.queueFinishCam(hitMs / 1000);
  }

  /**
   * The swing trails' colours, by the weapon's tier (weaponCatalog's WEAPON_TIERS — green, blue, purple, gold).
   */
  private static readonly TRAIL_TIER_COLOURS = [new Color3(0.2, 1, 0.45), new Color3(0.25, 0.6, 1), new Color3(0.8, 0.35, 1), new Color3(1, 0.78, 0.1)];
  /**
   * How each hit of MELEE_CHAIN draws its trail, by hitIndex: the opener none, the second a faint, narrow arc, the third's spin a
   * brighter one, the finisher's leap the full, brightest sweep. The sweep is the stroke's own, measured off the animations (where the blade goes round the body, as an angle from
   * straight ahead, + to Clipper's right): the second hit cuts from his left across the front to his right just as the blow lands; the
   * third spins from his right across the front and round behind him; the finisher's leap's light sweeps in from far round on his right,
   * low and wide across the front to his left, where the blade comes down. It sets off the moment the blade swings out (the weapon's
   * tip past arm's length — so it's in step with the swing whatever its pace), from where the blade is, already `lead` long behind it,
   * and runs on to `toAngle` (radians from straight ahead) over `ms`; `y` is its height, `span` the longest its tail grows, `reach` how
   * far out it is (× the usual).
   */
  private static readonly TRAIL_BY_HIT: ({
    alpha: number;
    width: number;
    y: number;
    span: number;
    lead: number;
    toAngle: number;
    ms: number;
    back?: number;
    reach?: number;
    /** Watched for from this share of the clip before the blow (else a little). */
    early?: number;
  } | null)[] = [
    // (The opener's chop: a short, faint arc coming down across the front — from his left to his right, as the blade does (measured).)
    // (2026-11-27: each a third wider and a touch brighter, reaching a little further — the user wanted bigger swings.)
    // (Later the same day: thin, see-through and quick — a sharp line of light, not a band. Was 0.38–0.48 wide, 0.32–0.44, 200–240 ms.)
    { alpha: 0.22, width: 0.2, y: 0.95, span: 2.3, lead: 0.85, toAngle: 1.35, ms: 150, back: 0.35, early: 0.14, reach: 1.1 },
    { alpha: 0.26, width: 0.23, y: 0.95, span: 3.3, lead: 1.2, toAngle: 2.1, ms: 165, reach: 1.1 },
    { alpha: 0.3, width: 0.26, y: 1.05, span: 4.6, lead: 1.3, toAngle: -3.3, ms: 175, reach: 1.1 },
    // (The finisher's: low, as the blade comes down near the ground, ending just left of straight ahead where it strikes.)
    // (Quick and sharp: sweeping round in a moment, set off early, gone fast — see swingTrail.)
    { alpha: 0.4, width: 0.4, y: 0.45, span: 5, lead: 1.5, toAngle: -0.35, ms: 130, back: 2.3, reach: 1.35 },
  ];
  private static readonly TRAIL_SEGMENTS = 28;
  /** The trails' frost-light (each tier's own colour only a hint in it). */
  private static readonly TRAIL_GLOW = new Color3(0.35, 0.85, 1);
  private trailMaterials = new Map<number, StandardMaterial>();
  private trailGlow: StandardMaterial | null = null;

  /** The trails' glow (see swingTrail): their own colours, added — so the sweep shines (and blooms, on a computer). */
  private trailGlowMaterial(): StandardMaterial {
    if (this.trailGlow) return this.trailGlow;
    const m = new StandardMaterial("swingTrailGlow", this.scene);
    m.diffuseColor = Color3.Black();
    m.specularColor = Color3.Black();
    m.emissiveColor = new Color3(1, 1, 1);
    m.disableLighting = true;
    m.backFaceCulling = false;
    m.alpha = 0.22;
    m.alphaMode = 1; // additive
    m.disableDepthWrite = true;
    this.trailGlow = m;
    return m;
  }

  /**
   * A swing's trail — not a line behind the blade but the swing itself: a crescent of light swept round Clipper at the stroke's height
   * and a little past arm's length, its head running the way the stroke runs, its tail fading behind, gone as the stroke ends. Grows
   * with the combo: faint on the first hit, brighter on each — the full sweep on the fourth, the finisher (quicker, and snappier). A
   * blade of frost-light: ice-blue with a white-hot edge, and a glow of its own laid over it (an added copy — see `glow`).
   */
  private swingTrail(cutoffMs: number, hitIndex: number, hitFraction: number) {
    const look = PlayerController.TRAIL_BY_HIT[hitIndex];
    const kind = this.equippedWeapon?.kind;
    const tip = this.equippedWeapon?.tip;
    if (!look || !kind || !tip || kind === "gun") return;
    const tier = weaponTierIndex(this.progression?.getWeaponLevel(kind) ?? 1);
    const key = hitIndex;
    let material = this.trailMaterials.get(key);
    if (!material) {
      material = new StandardMaterial(`swingTrail-${hitIndex}`, this.scene);
      material.diffuseColor = Color3.Black();
      material.specularColor = Color3.Black();
      material.disableLighting = true;
      material.backFaceCulling = false;
      material.alpha = look.alpha;
      // Blended (not added): added light all but vanished over bright stone in the sun — this reads over any ground, and its white edge
      // and ice-blue still look lit (emissive, unlit).
      material.alphaMode = 2;
      this.trailMaterials.set(key, material);
    }
    // (An element's sweep a touch softer than a plain blade's: the blade itself carries the element now — see updateBladeAura.)
    material.alpha = look.alpha * (weaponAbilityAt(kind, this.progression?.getWeaponLevel(kind) ?? 1) ? 0.72 : 1);
    material.emissiveColor = Color3.White(); // (its colour's in its vertices: a white-hot edge, the tier's colour behind it)
    // A fire weapon's sweep is a band of flame (as flame breathing's in Demon Slayer), flames streaming off its head; the Sativa
    // Broadsword's is blue, its lightning's; any other's the frost-light.
    const ability = weaponAbilityAt(kind, this.progression?.getWeaponLevel(kind) ?? 1);
    const flame = ability === "fireBurst" || ability === "kindle";
    const tint = flame
      ? PlayerController.FLAME_TINT
      : ability === "thunderclap"
        ? PlayerController.THUNDER_TINT
        : ability === "violetStorm"
          ? PlayerController.VIOLET_TINT
        : Color3.Lerp(PlayerController.TRAIL_TIER_COLOURS[tier], PlayerController.TRAIL_GLOW, 0.75);
    const edge = flame ? PlayerController.FLAME_EDGE : Color3.White();
    const flames = flame ? this.swingFlameParts() : null;

    // Out where the blade travels — a little past arm's length, further for a longer weapon.
    const reach = 1.15 * (WEAPON_DEFS[kind].reach ?? 1) * (look.reach ?? 1);
    const n = PlayerController.TRAIL_SEGMENTS;
    // Three rows of it across its width: the cutting edge, a line just inside it, and its inner edge — so the edge is a thin, sharp,
    // white-hot line and the colour glows soft behind it (two rows smeared one into the other, flat).
    const ROWS = 3;
    const EDGE = 0.16; // (how far in from the edge the second row is, × the width)
    const positions = new Float32Array((n + 1) * ROWS * 3);
    const colors = new Float32Array((n + 1) * ROWS * 4);
    const indices: number[] = [];
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < ROWS - 1; k++) {
        const a = i * ROWS + k;
        const b = a + ROWS;
        indices.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    const data = new VertexData();
    data.positions = positions;
    data.colors = colors;
    data.indices = indices;
    const mesh = new Mesh("swingTrail", this.scene);
    data.applyToMesh(mesh, true);
    mesh.material = material;
    mesh.hasVertexAlpha = true;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true; // its bounds change every frame
    mesh.setEnabled(false);
    // Its glow: the same sweep again (sharing its shape as it's redrawn), added on top — light, not paint.
    const glow = mesh.clone("swingTrailGlow");
    glow.material = this.trailGlowMaterial();
    glow.setEnabled(false);

    // Watched from a little before the blow until a little after; if the blade's never seen swinging out (a short weapon), it sets off
    // at the blow regardless.
    // (Set off a beat later than the blade first swings out, and lingering after — a trail left behind the cut.)
    const finisher = hitIndex === PlayerController.TRAIL_BY_HIT.length - 1;
    // (A beat earlier in and out since 2026-11-27 — the finisher's slam as it was.)
    const watchFrom = cutoffMs * Math.max(0, hitFraction - (look.early !== undefined ? look.early + (finisher ? 0 : 0.05) : finisher ? 0.22 : 0.11));
    const latest = cutoffMs * Math.min(1, hitFraction + (finisher ? 0.02 : 0.08));
    const fadeMs = finisher ? 360 : 180; // (quick for the swings; the finisher's eased away a little longer, not snapped off)
    const facing = this.meleeLockedFacing ?? this.facingYaw;
    const dir = Math.sign(look.toAngle); // (which way round the stroke runs: toward toAngle's side)
    const centre = this.mesh.position; // live: the arc moves with the swing's step forward
    let begin = -1; // when it set off, where from (its tail's end) and where its head started
    let start = 0;
    let headFrom = 0;
    let end = Infinity;
    const headTo = facing + look.toAngle;
    let t = 0;
    const tick = this.scene.onBeforeRenderObservable.add(() => {
      t += this.scene.getEngine().getDeltaTime();
      if (this.disposedFlag || t >= end + fadeMs || t > cutoffMs + fadeMs) {
        this.scene.onBeforeRenderObservable.remove(tick);
        glow.dispose();
        mesh.dispose();
        if (flames) flames.fire.emitRate = flames.embers.emitRate = 0;
        return;
      }
      if (t < watchFrom) return;
      if (begin < 0) {
        const p = tip.getAbsolutePosition();
        const dx = p.x - centre.x;
        const dz = p.z - centre.z;
        if (dx * dx + dz * dz < 0.81 && t < latest) return;
        // Off: from where the blade is now (or, at the blow, straight ahead), on round to the stroke's end.
        let from = t < latest ? Math.atan2(dx, dz) : facing;
        while ((headTo - from) * dir < 0) from -= dir * 2 * Math.PI;
        while ((headTo - from) * dir > 2 * Math.PI) from += dir * 2 * Math.PI;
        begin = t;
        // (`back`: its head sets off that much further round behind the blade, so the sweep comes from further away.)
        headFrom = from - dir * (look.back ?? 0);
        start = headFrom - dir * look.lead;
        end = begin + look.ms;
      }
      // The head eases out along the stroke: fast through the blow, settling at its end.
      const u = Math.min(1, (t - begin) / look.ms);
      const head = headFrom + (headTo - headFrom) * (1 - (1 - u) * (1 - u));
      // The tail: up to `span` behind the head, shrinking into it once the stroke is done; and the whole fading out after.
      const after = Math.min(1, Math.max(0, t - end) / fadeMs);
      const length = Math.min(Math.abs(head - start), look.span) * (1 - after * after);
      const fade = 0.5 + 0.5 * Math.cos(Math.PI * after); // (eased out, never cut)
      const baseY = centre.y - GROUND_OFFSET + look.y;
      for (let i = 0; i <= n; i++) {
        const f = i / n; // 0 tail … 1 head
        const angle = head - dir * length * (1 - f);
        // A crescent: thin at the tail, full behind the head, tapering a little into the head itself.
        const w = look.width * (0.15 + 0.85 * Math.sin(Math.min(1, f * 1.1) * Math.PI * 0.5)) * (f > 0.88 ? Math.max(0.05, 1 - (f - 0.88) * 7) : 1); // (to a point at its head)
        const sn = Math.sin(angle);
        const cs = Math.cos(angle);
        // A band tilted like a blade's sweep (the outer edge a touch lower), so it reads as a slash in the air, not a mark on the ground.
        // Sharp, as a slice: its cutting edge a hard white line, the tier's colour glowing behind it and gone toward its inner edge —
        // and brightest by far at its head.
        const alpha = Math.pow(f, 2.4) * fade;
        for (let k = 0; k < ROWS; k++) {
          const across = k === 0 ? 0 : k === 1 ? EDGE : 1; // (0: the cutting edge … 1: the inner edge)
          const o = (i * ROWS + k) * 3;
          positions[o] = centre.x + sn * (reach + w * (0.5 - across));
          positions[o + 1] = baseY - w * 0.25 + w * 0.6 * across;
          positions[o + 2] = centre.z + cs * (reach + w * (0.5 - across));
          const q = (i * ROWS + k) * 4;
          const white = k === 0 ? 0.85 : k === 1 ? 0.25 : 0;
          colors[q] = tint.r + (edge.r - tint.r) * white;
          colors[q + 1] = tint.g + (edge.g - tint.g) * white;
          colors[q + 2] = tint.b + (edge.b - tint.b) * white;
          colors[q + 3] = alpha * (k === 0 ? 1 : k === 1 ? 0.75 : 0.05);
        }
      }
      mesh.updateVerticesData(VertexBuffer.PositionKind, positions);
      mesh.updateVerticesData(VertexBuffer.ColorKind, colors);
      mesh.setEnabled(true);
      glow.setEnabled(true);
      if (flames) {
        // Flames streaming off its head while it sweeps round (and embers flung off), dying away as it ends.
        const sn = Math.sin(head);
        const cs = Math.cos(head);
        flames.at.set(centre.x + sn * reach, baseY, centre.z + cs * reach);
        const on = u < 1 ? 1 : 0;
        flames.fire.emitRate = 170 * QUALITY.particleScale * on * (finisher ? 1.4 : 1);
        flames.embers.emitRate = 150 * QUALITY.particleScale * on;
      }
    });
  }

  private bladeAura: BladeAuraFx | null = null;

  /** A little of a special weapon's element on its blade, whenever it's in his hand (see BladeAuraFx). */
  private updateBladeAura(dt: number) {
    const kind = this.equippedWeapon?.kind;
    const melee = kind && isMelee(kind) && !this.externalControl && this.equippedWeapon?.root.isEnabled(); // (only a blade in his hand: stowed, nothing)
    const element = melee ? bladeElement(weaponAbilityAt(kind, this.progression?.getWeaponLevel(kind) ?? 1)) : null;
    if (!element && !this.bladeAura) return;
    this.bladeAura ??= new BladeAuraFx(this.scene);
    this.bladeAura.update(dt, element, this.character?.getHandNode("right") ?? null, this.equippedWeapon?.tip ?? null);
  }

  /** A fire weapon's sweep: its flame tongues; and its embers (Demon Slayer's sparks), made the first time one's swung. */
  private swingFlames: { fire: ParticleSystem; embers: ParticleSystem; at: Vector3 } | null = null;
  private static readonly FLAME_TINT = new Color3(1, 0.45, 0.06);
  private static readonly FLAME_EDGE = new Color3(1, 0.95, 0.62);
  private static readonly THUNDER_TINT = new Color3(0.3, 0.5, 1);
  private static readonly VIOLET_TINT = new Color3(0.62, 0.22, 1);

  private swingFlameParts() {
    if (this.swingFlames) return this.swingFlames;
    const at = new Vector3();
    const fire = new ParticleSystem("swing-flames", 260, this.scene);
    FireFx.of(this.scene).flame(fire, 0.5, 0.95);
    fire.emitter = at;
    fire.minEmitBox = new Vector3(-0.25, -0.25, -0.25);
    fire.maxEmitBox = new Vector3(0.25, 0.25, 0.25);
    fire.direction1 = new Vector3(-0.4, 0.6, -0.4);
    fire.direction2 = new Vector3(0.4, 1.4, 0.4);
    fire.minEmitPower = 0.3;
    fire.maxEmitPower = 1;
    fire.minLifeTime = 0.22;
    fire.maxLifeTime = 0.42;
    fire.emitRate = 0;
    fire.start();
    const embers = new ParticleSystem("swing-embers", 300, this.scene);
    FireFx.of(this.scene).spark(embers, 0.07, 0.16);
    embers.emitter = at;
    embers.minEmitBox = new Vector3(-0.3, -0.3, -0.3);
    embers.maxEmitBox = new Vector3(0.3, 0.3, 0.3);
    embers.direction1 = new Vector3(-1.5, 0.5, -1.5);
    embers.direction2 = new Vector3(1.5, 2.5, 1.5);
    embers.minEmitPower = 2;
    embers.maxEmitPower = 5;
    embers.minLifeTime = 0.35;
    embers.maxLifeTime = 0.8;
    embers.emitRate = 0;
    embers.start();
    this.swingFlames = { fire, embers, at };
    return this.swingFlames;
  }

  /** Where the swing playing now (one with a SWING_PATHS entry) has the hips — `which` of its tracks, `ahead` s further on in the clip. */
  private swingPath(which: "lift" | "travel", ahead = 0): number | null {
    if (this.meleeSwingRemaining <= 0 || this.airSlam) return null; // (diving: the fall itself carries him)
    const name = this.character?.getCurrentAnimationName();
    const track = name ? PlayerController.SWING_PATHS[name]?.[which] : undefined;
    if (!track) return null;
    const k = (this.swingClipTime() + ahead) * 15;
    const i = Math.max(0, Math.min(track.length - 2, Math.floor(k)));
    const f = Math.max(0, Math.min(1, k - i));
    return track[i] + (track[i + 1] - track[i]) * f;
  }

  /** How far (s) into its clip the swing playing now is. */
  private swingClipTime(): number {
    return this.airSlam ? this.slamClipT : this.swingClipFrom + (this.meleeSwingTotal - this.meleeSwingRemaining) * this.meleeSwingClipRate;
  }

  /** How high the swing playing now lifts (or lowers) Clipper's body (the finisher's leap; 0 otherwise). */
  private swingLift(): number {
    const lift = this.swingPath("lift") ?? 0;
    const leap = this.character?.getCurrentAnimationName() === "meleeRunJumpAttack" ? PlayerController.RUN_JUMP.leap : PlayerController.FINISHER_LEAP;
    return lift > 0 ? lift * leap : lift;
  }

  /** How fast (m/s) the swing playing now carries Clipper forward, by its own travel (null: it doesn't). */
  private swingTravelSpeed(): number | null {
    const now = this.swingPath("travel");
    if (now === null) return null;
    const step = 1 / 30;
    return (((this.swingPath("travel", step) ?? now) - now) / step) * this.meleeSwingClipRate * this.swingTravelScale;
  }

  /** How far forward (m, up to `distance`) Clipper may go: never past the target he's locked on (a step short of it). */
  private travelAllowed(distance: number): number {
    const target = this.lockedTarget?.getPosition();
    return target ? Math.min(distance, Math.max(0, Math.hypot(target.x - this.mesh.position.x, target.z - this.mesh.position.z) - 1.3)) : distance;
  }

  /**
   * Steps Clipper forward with a swing — `distance` metres over `seconds`, up to the blow — so the stroke carries his weight into it. Never
   * past the target he's locked on (he stops a step short of it rather than shoving into it).
   */
  private startLunge(distance: number, seconds: number) {
    distance = this.travelAllowed(distance);
    this.meleeLungeRemaining = Math.max(0.05, seconds);
    this.meleeLungeTotal = this.meleeLungeRemaining;
    this.meleeLungeSpeed = distance / this.meleeLungeRemaining;
  }

  // ---------- The staff ----------
  //
  // Held down, the staff pours out a constant beam of lightning at whatever's under the crosshair (like the pistol aims) — like an
  // inhibitor's: the longer it stays on, the harder it hits and the thicker it grows. It runs on its own energy, drained while it fires
  // and filling back up after; run dry, it won't fire again until it's back to half. Firing, Clipper faces the crosshair, the staff
  // raised (the torch stance on his upper body), and walks rather than runs — the torch walk, forward, back or sideways as he goes.

  /** The beam and the crown's glow (made the first time the staff's in hand). */
  private beam: StaffBeam | null = null;
  /** Whether the beam is on this frame. */
  private staffFiring = false;
  /** The staff's energy, and whether it's run dry (then it won't fire until it's back to STAFF_UNLOCK). */
  private staffEnergy = 100; // (STAFF_MAX_ENERGY)
  private staffDrained = false;
  /** Since it last fired (s). */
  private sinceBeam = Infinity;
  private static readonly STAFF_MAX_ENERGY = 100;
  /** Back to this share of full before a drained staff fires again. */
  private static readonly STAFF_UNLOCK = 0.5;
  /** How long (s) after it last fired before its energy starts coming back (at the staff's own rate — WEAPON_DEFS' staff.recharge). */
  private static readonly STAFF_RECHARGE_DELAY = 0.8;
  /** Walking pace while firing (m/s), sprint held or not. */
  private static readonly STAFF_FIRE_WALK = 2.6;

  /** The staff's energy as the HUD shows it: 0–1, and whether it's drained (waiting for STAFF_UNLOCK). */
  getStaffEnergy(): { fraction: number; drained: boolean; unlockAt: number } {
    return { fraction: this.staffEnergy / PlayerController.STAFF_MAX_ENERGY, drained: this.staffDrained, unlockAt: PlayerController.STAFF_UNLOCK };
  }

  /** Whether the staff's beam is on. */
  isBeaming(): boolean {
    return this.staffFiring;
  }

  /**
   * The staff raised — firing, or aimed (right mouse / the aim button) ready to fire: the torch stance, facing the crosshair, the view
   * over the shoulder, a steady walk. Everything but the beam itself is the same either way.
   */
  private get staffRaised(): boolean {
    return isStaff(this.equippedWeapon?.kind) && !this.externalControl && (this.staffFiring || this.aiming);
  }

  private updateStaff(dt: number, triggerDown: boolean) {
    const hasStaff = isStaff(this.equippedWeapon?.kind) && !!this.character && !this.externalControl && !this.weaponStowed && !this.magicOn;
    const stats = hasStaff ? WEAPON_DEFS[this.equippedWeapon!.kind].staff! : null;
    if (hasStaff) this.beam ??= new StaffBeam(this.scene);
    if (stats) this.beam?.setElement(stats.element);
    // The crown: a little past the tip node, up the staff's own length (its root's +Y), where the cherry sits.
    let tip: Vector3 | null = null;
    const root = this.equippedWeapon?.root;
    if (hasStaff && this.equippedWeapon?.tip && root) {
      const up = Vector3.TransformNormal(Vector3.Up(), root.getWorldMatrix()).normalize();
      tip = this.equippedWeapon.tip.getAbsolutePosition().add(up.scale(0.14));
    }
    this.beam?.showCrown(tip);

    if (this.staffDrained && this.staffEnergy >= PlayerController.STAFF_MAX_ENERGY * PlayerController.STAFF_UNLOCK) this.staffDrained = false;
    const firing = hasStaff && triggerDown && !this.staffDrained && this.staffEnergy > 0 && this.inputEnabled && !this.isDead() && !this.playingHeadHit;
    if (firing !== this.staffFiring) {
      this.staffFiring = firing;
      if (firing) this.flashCue("line", { yaw: this.cameraForwardYaw(), length: 16, wait: 0 }); // (as the beam starts)
    }
    // The torch stance on the upper body while the staff's raised (firing or aimed); let go of it as soon as it isn't.
    if (this.staffRaised) this.character?.holdUpperBody("torchIdle");
    else if (this.character?.getUpperBodyOverlay()?.name === "torchIdle") this.character.stopUpperBody();
    // Every staff casts its own way (StaffSpells: lightning, frost, shadow, lava, holy light); what's loosed runs on after.
    const spellElement = stats?.element ?? null;
    if (spellElement || this.spells) {
      this.spells ??= new StaffSpells(this.spellHost());
      const aim = spellElement ? this.assistedAim(this.getAimRay(), firing && spellElement !== "frost") : null;
      const crown = tip ?? this.mesh.position.add(new Vector3(0, 1.6, 0));
      const weapon = this.equippedWeapon?.kind ?? null;
      const cost = this.spells.update(
        dt,
        spellElement,
        aim && stats ? { firing, crown, aimOrigin: aim.origin, aimDirection: aim.direction, baseDamage: this.rawDamage(weapon, 1), dps: stats.dps } : null,
      );
      if (firing && spellElement) {
        this.sinceBeam = 0;
        // (Harder on it at a low level, gentler as the staff's levelled — see staffDrainFactor.)
        this.staffEnergy = Math.max(0, this.staffEnergy - cost * staffDrainFactor(this.progression?.getWeaponLevel(weapon!) ?? 1));
        if (this.staffEnergy <= 0) this.staffDrained = true;
        // (The Holy Haze's beam is drawn by the staff's own beam — green; the others cast without one.)
        const holy = this.spells.holyBeam;
        this.beam?.update(dt, holy?.from ?? null, holy?.to ?? null, holy?.power ?? 0, holy?.hit ?? false);
        return;
      }
    }
    if (!firing) {
      this.sinceBeam += dt;
      // (Recharging at the rate of whichever staff is in hand — any staff, or none: the slowest.)
      // (In the Lost Haze Ruins, where magic's thick in the air, far faster.)
      const recharge = (stats?.recharge ?? 6) * (inLostRuins(this.mesh.position.x, this.mesh.position.z) ? MAGIC_SURGE : 1);
      if (this.sinceBeam > PlayerController.STAFF_RECHARGE_DELAY) this.staffEnergy = Math.min(PlayerController.STAFF_MAX_ENERGY, this.staffEnergy + recharge * dt);
    }
    this.beam?.update(dt, null, null, 0, false);
  }

  /** The other staffs' spells (made the first time one's in hand). */
  private spells: StaffSpells | null = null;

  /** What the staffs' spells need of the player: who's about, how to land a blow, healing. */
  // ---------- Magic ----------
  // His own power (content/magic), once the skull in the Haze Cave has given it him: taken up like a specialist's ability in place of
  // his weapon (X, or its button) while its bar has something in it — filled by kills, run down as it's used and by each spell — and
  // put away again when the bar's empty, a weapon's chosen, he gets on the Budmobile or a scene begins (the bar stays where it was).

  /** The element he has (null: none yet), how full its bar is (0..1), and whether it's taken up now. */
  private magicElement: MagicElement | null = null;
  private magicEnergy = 0;
  private magicOn = false;
  private magic: MagicPowers | null = null;
  /** Till the next spell may be cast (s), a spell gathering (its time and how long it takes), and how long he still faces his aim. */
  private magicCooldown = 0;
  private magicCharge: { t: number } | null = null;
  private magicFacing = 0;
  private prevMagicKey = false;
  /**
   * A spell's cast clip (Mage_UserCast, 2.7 s of its own) is played at this pace — a second, start to end: the gathering, the hand
   * thrust out (the spell goes then, MAGIC_CHARGE in — 1.6 s of the clip's own: it winds back till ~1.1 s, the hand's furthest out at
   * ~1.75 s; measured), and back. One spell a clip at most (see castMagic).
   */
  private static readonly MAGIC_CAST_PACE = 2.7;
  /** The clip's begun this far in (s, its own) — the wind-up skipped, so the snap of the hand is right away: the spell goes with it. */
  private static readonly MAGIC_CAST_FROM = 1.05;
  private static readonly MAGIC_CHARGE = (1.6 - PlayerController.MAGIC_CAST_FROM) / PlayerController.MAGIC_CAST_PACE;
  /** An ability's cast clip begins right at the thrust (its effect goes as he presses — the hand flung out with it). */
  private static readonly ABILITY_CAST_FROM = 1.55;
  /** Casting the attack he walks (this share of his pace) — never stopped dead, so it flows on a keyboard. */
  private static readonly CAST_WALK = 0.6;
  private castWalk = 0;
  /** He stands still from a spell's gathering till a moment after it's gone (s) — then he's free to move, its clip ending as he does. */
  private static readonly MAGIC_RECOVER = 0.15;
  /** What's left of that stillness (s). */
  private magicCasting = 0;
  /** Floating this long (s), the spring up done: the floating loop takes over from the float clip's held pose. */
  private static readonly FLOAT_LOOP_AFTER = 0.45;

  /** Each ability-bar slot's wait as it began (s) — so the bar can show how much of it is left. */
  private waitOf: Record<AbilitySlot, number> = { attack: 0, second: 0, third: 0, jump: 0 };

  /**
   * His abilities now, for the bar along the bottom (a computer's): which there are with this magic up, each one's wait left (s) and
   * how long it was. Null with no magic up.
   */
  getAbilityBar(): { element: MagicElement; slots: { id: AbilitySlot; wait: number; of: number; recast?: number; locked?: boolean }[] } | null {
    const element = this.magicElement;
    if (!this.magicOn || !element) return null;
    const ids: AbilitySlot[] =
      element === "fire" ? ["attack", "second", "third", "jump"] : element === "haze" ? ["attack", "second", "jump"] : ["attack", "second", "third", "jump"];
    const now = (id: AbilitySlot) =>
      id === "attack"
        ? this.magicCooldown
        : id === "second"
          ? element === "haze"
            ? this.hazeBeamGap
            : this.abilityWait.second
          : id === "third"
            ? this.abilityWait.third
              : 0;
    return {
      element,
      slots: ids.map((id) => {
        const wait = now(id);
        // (Its length taken as the wait was when it began: the most it's been since it was last nothing.)
        this.waitOf[id] = wait <= 0 ? 0 : Math.max(this.waitOf[id], wait);
        // (Kush in its dome: E's a recast — a blink across it — ready now, however long the dome's own wait.)
        const recast = element === "kush" && id === "third" && this.magic ? this.magic.kush.domeRecasts(this.mesh.position) : 0;
        // (Ice's E: only with frozen floor down.)
        const locked = element === "ice" && id === "third" && !!this.magic && !this.magic.elements.hasFrost();
        return recast > 0 ? { id, wait: 0, of: 0, recast } : { id, wait, of: this.waitOf[id], locked };
      }),
    };
  }

  /** One of the bar's abilities clicked: as though its key were pressed. */
  triggerAbility(id: AbilitySlot) {
    if (!this.magicOn || this.externalControl || !this.inputEnabled) return;
    if (id === "attack") {
      if (this.magicElement === "haze") this.hazeAttack();
      else this.castMagic();
    } else if (id === "second") this.keyTaps.add("q");
    else if (id === "third") this.keyTaps.add("e");
    else {
      // (The jump: held a moment, as a key would be.)
      this.keys[" "] = true;
      setTimeout(() => (this.keys[" "] = false), 180);
    }
  }

  /** How steeply his aim points up (radians; down's negative) — he leans with it as he fires (see applyBodyLean). */
  private aimRise = 0;

  /** His power (a save's, or the skull's gift) and its bar. */
  setMagic(element: MagicElement | null, energy = this.magicEnergy) {
    if (element !== this.magicElement) this.setMagicOn(false); // (a power changed: the old one put away first — its hands, its marker)
    this.magicElement = element;
    this.magicEnergy = Math.max(0, Math.min(1, energy));
    if (element) {
      this.loadMagicClips();
      // (Its spell made ready now — at a load, a choosing — not at its first cast, where it stalled the game a moment.)
      this.magic ??= new MagicPowers(this.magicHost());
      this.magic.warm(element);
    }
  }

  getMagic(): { element: MagicElement | null; energy: number; active: boolean } {
    // (Free to take up — the legends' gauntlet online: shown ready, full.)
    const free = !this.magicOn && !!this.magicElement && this.freeMagic() && !this.forbiddenMagic(this.magicElement);
    return { element: this.magicElement, energy: free ? 1 : this.magicEnergy, active: this.magicOn };
  }

  /** A kill's worth of charge into the bar (not while it's in use). */
  addMagicCharge(share: number) {
    if (!this.magicElement || this.magicOn) return;
    this.magicEnergy = Math.min(1, this.magicEnergy + share);
  }

  /** X (or its button): takes his magic up — if he has some in the bar and is free to — or puts it away. */
  /** Held under `y` (his middle): up against a ceiling — a boss fight's dome — he goes no higher, and his rise is spent. */
  capHeight(y: number) {
    if (this.mesh.position.y <= y) return;
    this.mesh.position.y = y;
    this.velocityY = Math.min(0, this.velocityY);
  }

  /** Magic he can't take up here (set by GameEngine — Kush in the Survival Challenge). */
  forbiddenMagic: (element: MagicElement) => boolean = () => false;
  /** Whether taking magic up costs nothing here (the bar filled as it's taken up) — set by GameEngine: the legends' gauntlet online. */
  freeMagic: () => boolean = () => false;

  toggleMagic(): boolean {
    if (this.magicOn) {
      this.setMagicOn(false);
      return true;
    }
    if (this.magicElement && this.freeMagic() && !this.forbiddenMagic(this.magicElement)) this.magicEnergy = 1;
    if (!this.magicElement || this.magicEnergy < MAGIC_MIN_TO_USE || this.externalControl || this.weaponStowed || this.isDead() || !this.inputEnabled) return false;
    if (this.forbiddenMagic(this.magicElement)) return false;
    this.setMagicOn(true);
    return true;
  }

  private loadMagicClips() {
    for (const clip of ["mageIdle", "mageWalk", "mageRun", "mageCast", "magePull", "magePush", "mageFloat", "mageBeam", "mageThrown"] as NinjaAnimation[]) void this.character?.loadAnimation(clip);
  }

  private setMagicOn(on: boolean) {
    if (on === this.magicOn) return;
    this.magicOn = on;
    this.magicCharge = null;
    this.magicFacing = 0;
    this.magicCasting = 0;
    this.castWalk = 0;
    this.kushTime = null;
    this.magic?.kush.timeGather(null);
    this.windDash = null; // (a dash left half-done blocked every ability after)
    this.abilityBuffer = { second: 0, third: 0 };
    // Its sign: a quick shockwave of its colour out from him as it's taken up; drawn back into him, collapsing, as it's put away.
    if (this.magicElement && this.magic && !this.isDead()) {
      const middle = this.mesh.position.clone();
      if (on) this.magic.fx.activate(this.magicElement, middle);
      else this.magic.fx.deactivate(this.magicElement, middle);
    }
    this.magic?.kush.timeGather(null);
    // (His weapon out of sight while the magic's up — and back in hand after: put away and drawn, not popping.)
    this.showWeapon(!on && !this.weaponStowed && !this.externalControl);
    if (on) {
      if (this.aiming) this.setAiming(false);
      this.aimToggled = false;
      this.staffFiring = false;
      this.beam?.showCrown(null);
      this.magic ??= new MagicPowers(this.magicHost());
      this.loadMagicClips();
    } else {
      this.magic?.aim(null, null, null);
      this.magic?.hands(null, null, null);
      if (this.character?.getUpperBodyOverlay()?.name === "mageCast") this.character.stopUpperBody();
      // (Haze put away: what it held gone, its beam out — a flight he's on still comes down, gently.)
      this.hazePhase = "none";
      this.hazeStored = false;
      this.hazeBeamTime = 0;
      this.hazeBeamCharge = -1;
      this.hazeQueued = false;
      this.magic?.hazeCharge(null);
      if (this.hazeFlight === "charge") this.hazeFlight = "none";
      if (this.hazeFlight === "none") this.hazeClipLeft = 0;
      this.magic?.hazeAura(null);
      this.magic?.hazeBeam(null, null, 0, 0, 0);
      // (Fire put away: the wings go — he comes down, no fall hurting him this time — and a meteor under way goes on down.)
      this.endFireWings();
      if (this.wingsDrawn) this.magic?.fire.setWings(null, 0);
      this.wingsDrawn = false;
      if (this.character?.getUpperBodyOverlay()?.name === "torchIdle") this.character.stopUpperBody();
    }
    this.bridge?.emit("magicChanged", { active: on });
  }

  /** A spell begun: the cast clip over his upper body (he stands still till just after it goes), turned to his aim; it lets go MAGIC_CHARGE in. */
  private castMagic() {
    if (!this.magicOn || !this.magicElement || !this.character) return;
    notePlayerStrike();
    // Kush's orb still flying: the attack takes him to it in a blink — it stops there — and a shockwave bursts out of him. (Whatever
    // else he's just done — a blink across the dome too: it never waits.)
    if (this.magicElement === "kush" && !this.magicCharge) {
      const at = this.magic?.kush.orbAt();
      if (at) {
        this.magic!.kush.stopOrb();
        this.kushBlink(at);
        return;
      }
    }
    if (this.magicCooldown > 0 || this.magicCharge) return;
    if (this.magicElement === "haze") return; // (Haze's attack is its own — see hazeAttack)
    this.magicCooldown = MAGIC_ELEMENTS[this.magicElement].every;
    this.castWalk = PlayerController.MAGIC_CHARGE + PlayerController.MAGIC_RECOVER;
    this.sprinting = false;
    this.magicCharge = { t: 0 };
    this.magicFacing = PlayerController.MAGIC_CHARGE + PlayerController.MAGIC_RECOVER + 0.1; // (then he turns the way he runs)
    // (Its way flashed on the ground once, just before the spell flies.)
    this.flashCue("line", { yaw: this.cameraForwardYaw(), length: 14, wait: Math.max(0, PlayerController.MAGIC_CHARGE - PlayerController.CUE_SECONDS) });
    this.character.playUpperBody("mageCast", PlayerController.MAGIC_CAST_PACE, undefined, undefined, undefined, PlayerController.MAGIC_CAST_FROM);
  }

  /** The magic key (an edge), and the attack held: a spell each time one may go (Haze: each press, its next stroke — see hazeAttack). */
  private updateMagicInput(attackDown: boolean) {
    const key = !!this.keys["x"];
    if (key && !this.prevMagicKey) this.toggleMagic();
    this.prevMagicKey = key;
    const press = attackDown && !this.prevHazeAttack;
    this.prevHazeAttack = attackDown;
    if (!this.magicOn || this.blockPhase === "raise" || this.blockPhase === "hold") return; // (behind the shield: no spell)
    if (this.magicElement === "haze") {
      if (press) this.hazeAttack();
    } else if (attackDown) this.castMagic();
  }

  // ---------- Haze magic (telekinesis — content/magic's HAZE_MAGIC; its looks are MagicPowers') ----------

  /** The pull gathering, then pulling (he's held still through both); the push gathering (he moves as he likes). */
  private hazePhase: "none" | "pullCharge" | "pulling" | "pushCharge" = "none";
  private hazeT = 0;
  /** The attack pressed during the pull: the push, as soon as it's done. */
  private hazeQueued = false;
  /** The pull's energy, held round him — the next press lets it go. */
  private hazeStored = false;
  private prevHazeAttack = false;
  /** How long the beam's been held (it grows); how far into gathering for it (< 0: not gathering); the touch button's hold. */
  private hazeBeamTime = 0;
  private hazeBeamCharge = -1;
  /** The breath after a burst before the next can gather (s). */
  private hazeBeamGap = 0;
  private virtualBeam = false;
  /** Floating: gathering for it, still on the ground — then up in the air, coming down slowly all the while (see updateHazeFlight). */
  private hazeFlight: "none" | "charge" | "air" = "none";
  private hazeFlightT = 0;
  /** One of Haze's own clips playing the whole body (the pull, the push, the float's gathering or landing) for this long yet — the
   * movement's own clips wait meanwhile (see updateAnimation) — though once `hazeClipFirm` has run out, moving ends it (the push's
   * last part, the landing). */
  private hazeClipLeft = 0;
  private hazeClipFirm = 0;
  /** Set by GameEngine: everything enemies have thrown within `radius` of `at`, dissolved (the push). */
  dissolveProjectiles: ((at: Vector3, radius: number) => void) | null = null;
  freezeProjectiles: ((at: Vector3, radius: number, seconds: number) => void) | null = null;
  /** Set by GameEngine: everything enemies have thrown within `radius` of `at`, sent back the way it came (`hit`: what it does to a foe it meets; `each`: where each turned). True if any did. */
  deflectProjectiles: ((at: Vector3, radius: number, hit: (e: Combatant, damage: number) => void, each?: (at: Vector3) => void) => boolean) | null = null;

  /** A foe's blow reaching him: caught on the lightning cage (and back on the foe), if it's up. */
  deflectBlow(enemy: Combatant): boolean {
    return !!this.magic?.elements.cage.catchBlow(enemy);
  }

  /** The touch screen's beam button (held). */
  setVirtualBeam(held: boolean) {
    this.virtualBeam = held;
  }

  /** Whether the Haze beam's being fired (see updateHaze). */
  private get hazeBeaming(): boolean {
    return this.hazeBeamTime > 0 || this.hazeBeamCharge >= 0;
  }

  /**
   * The attack, with Haze up: gathered nothing yet — the pull (Banshō Ten'in); holding it — the push (Shinra Tensei). Each its own
   * clip, he held still through it; the power goes as his hands do (see updateHaze).
   */
  private hazeAttack() {
    // (Pressed while the pull's still drawing them in: kept, and the push goes the moment it's done — not lost.)
    if (this.hazePhase === "pullCharge") {
      this.hazeQueued = true;
      return;
    }
    this.flashCue("line", { yaw: this.cameraForwardYaw(), length: 12 }); // (its way flashed as it goes — see flashCue)
    // (Pressed while it's drawing them in: he lets go at once — it needn't run its course.)
    if (this.hazePhase === "pulling") {
      this.magic?.endHazePull();
      this.hazePhase = "none";
      this.hazeStored = true;
    }
    if (this.hazePhase !== "none" || this.magicCooldown > 0 || !this.character || this.hazeBeaming || this.hazeFlight === "charge") return;
    const P = HAZE_MAGIC;
    this.hazeT = 0;
    this.sprinting = false;
    if (!this.hazeStored) {
      this.hazePhase = "pullCharge";
      this.magicEnergy = Math.max(0, this.magicEnergy - P.pull.cost);
      // (Held still till the pull is done, its clip played out or not.)
      this.playHazeClip("magePull", P.pull.pace, Math.max(P.pull.end / P.pull.pace, P.pull.reach / P.pull.pace + P.pull.seconds));
    } else {
      this.hazePhase = "pushCharge";
      this.magicEnergy = Math.max(0, this.magicEnergy - P.push.cost);
      // (Played out in full — held still through the thrust and a moment after, free to move off for the rest.)
      // (From `from`: the slow start left out.)
      const left = this.character.clipLength("magePush") - P.push.from;
      this.playHazeClip("magePush", P.push.pace, left / P.push.pace, (P.push.still - P.push.from) / P.push.pace);
      this.pushLiftT = 0;
      this.character.seekCurrent(P.push.from, false);
    }
  }

  /** One of Haze's clips, the whole body, at `pace`, for `seconds` — he's held still (and facing the aim) for the first `still` of them. */
  private playHazeClip(name: "magePull" | "magePush" | "mageFloat" | "mageBeam" | "reactCheering", pace: number, seconds: number, still = seconds) {
    this.character?.play(name, false, undefined, pace);
    this.hazeClipLeft = seconds;
    this.hazeClipFirm = still;
    this.magicCasting = Math.max(this.magicCasting, still);
    this.magicFacing = Math.max(this.magicFacing, still);
  }

  /** Haze up, each frame: the pull and the push gathering and going, the energy held, the beam — and the marker. */
  private updateHaze(dt: number, feet: Vector3, aim: { origin: Vector3; direction: Vector3 }) {
    const P = HAZE_MAGIC;
    const magic = this.magic!;
    const chest = feet.add(new Vector3(0, 1.1, 0));
    this.hazeT += dt;
    // (The pull as his arm's out at its fullest; the push as his hands thrust forward.)
    if (this.hazePhase === "pullCharge" && this.hazeT >= P.pull.reach / P.pull.pace) {
      magic.hazePull(feet, this.magicDamage() * P.pull.hold);
      this.hazePhase = "pulling";
      this.hazeT = 0;
      // (The rest of its clip slowed to last exactly as long as the pull does — his arm out, drawing them in, the whole while.)
      if (this.character?.isCurrent("magePull")) this.character.seekCurrent(P.pull.reach, false, (P.pull.end - P.pull.reach) / P.pull.seconds);
      if (this.hazeQueued) {
        this.hazeQueued = false;
        this.hazeAttack();
      }
    } else if (this.hazePhase === "pulling" && this.hazeT >= P.pull.seconds) {
      this.hazePhase = "none";
      this.hazeStored = true;
    } else if (this.hazePhase === "pushCharge" && this.hazeT >= (P.push.thrust - P.push.from) / P.push.pace) {
      magic.hazePush(chest, this.magicDamage() * P.push.damage);
      this.hazePhase = "none";
      this.hazeStored = false;
      // (A new pull waits; but he's his own again at once — moving, or on with the fight.)
      this.magicCooldown = P.pull.cooldown;
      this.hazeClipLeft = Math.min(this.hazeClipLeft, 0.35);
      this.hazeClipFirm = Math.min(this.hazeClipFirm, 0.06);
      this.magicCasting = Math.min(this.magicCasting, 0.06);
      this.magicFacing = Math.min(this.magicFacing, 0.06);
    }
    // (The energy gathered held all round him — his whole body inside it — not a ball at his chest.)
    // (Not while he pulls: then the mist over the floor's the look, and a bubble round him only hid it.)
    magic.hazeAura(this.hazeStored ? feet.add(new Vector3(0, 0.05, 0)) : null);
    // The beam, in bursts: pressed (right mouse or R, or its button) — a moment gathering (its clip's wind-back, light swelling between
    // his hands), then a second of it, wherever the crosshair is, harder through the burst; then its clip plays out and, after a breath,
    // the next can gather (held, they keep coming). Each burst a small bite of the bar, paid as it goes.
    const B = P.beam;
    this.hazeBeamGap = Math.max(0, this.hazeBeamGap - dt);
    const pressed = (this.aimHeld || this.virtualBeam || !!this.keys["q"] || this.frameTaps.has("q")) && this.magicEnergy >= B.shot && !this.externalControl;
    const between = this.handsMiddle() ?? chest;
    if (pressed && !this.hazeBeaming && this.hazeBeamGap <= 0 && this.hazePhase === "none" && this.hazeFlight !== "charge") {
      this.hazeBeamCharge = 0;
      this.playHazeClip("mageBeam", (B.fire - B.from) / B.charge, B.charge);
      this.character?.seekCurrent(B.from, false);
    }
    if (this.hazeBeamCharge >= 0) {
      if (this.externalControl) {
        // (Taken out of his hands — a cutscene: nothing loosed.)
        this.hazeBeamCharge = -1;
        this.hazeClipLeft = 0;
        this.magicCasting = 0;
        magic.hazeCharge(null);
      } else {
        // (Once gathering, it goes — a tap's a burst. He stands to it: the clip's his whole body, so moving would only slide him.)
        this.magicCasting = Math.max(this.magicCasting, 0.1);
        this.hazeBeamCharge += dt;
        magic.hazeCharge(between, Math.min(1, this.hazeBeamCharge / B.charge));
        if (this.hazeBeamCharge >= B.charge) {
          this.hazeBeamCharge = -1;
          magic.hazeCharge(null);
          this.hazeBeamTime = 1e-4;
          this.magicEnergy = Math.max(0, this.magicEnergy - B.shot);
        }
      }
    }
    if (this.hazeBeamTime > 0 && this.hazeBeamTime < B.burst && !this.externalControl) {
      this.hazeBeamTime += dt;
      const grown = Math.min(1, this.hazeBeamTime / B.grow);
      const width = B.start + (B.most - B.start) * grown;
      const dir = this.hazeBeamAim(aim, between);
      const from = between.add(dir.scale(0.4));
      magic.hazeBeam(from, dir, width, this.magicDamage() * B.dps * (1 + B.dpsGrow * grown), dt);
      this.magicFacing = Math.max(this.magicFacing, 0.3);
      this.magicCasting = Math.max(this.magicCasting, 0.15);
      // (Its pose, thrust out, held — see updateAnimation.)
      this.hazeClipLeft = Math.max(this.hazeClipLeft, 0.2);
      this.hazeClipFirm = Math.max(this.hazeClipFirm, 0.2);
      this.character?.holdPose("mageBeam", B.hold);
      magic.setHazeMark("beam", width);
    } else {
      if (this.hazeBeamTime > 0) {
        magic.hazeBeam(null, null, 0, 0, 0);
        this.hazeBeamGap = B.gap;
        // (The burst done: the clip plays out from there — he draws his hands back in.)
        if (this.character?.isCurrent("mageBeam")) {
          this.character.seekCurrent(B.release, false, B.releasePace);
          // (A short draw back, still on his feet — then his own walk again at once: no gliding off in the beam's pose.)
          this.hazeClipLeft = Math.min(B.settle, (this.character.clipLength("mageBeam") - B.release) / B.releasePace);
          this.hazeClipFirm = this.hazeClipLeft;
          this.magicCasting = Math.max(this.magicCasting, this.hazeClipLeft);
        }
      }
      this.hazeBeamTime = 0;
      magic.setHazeMark(this.hazeStored ? "push" : "pull");
    }
  }

  /**
   * Where the beam goes from `from`: to where the crosshair meets the world — a wall, a foe's ground, the floor below him when he's up
   * in the air — else straight along the crosshair's line. No locking onto foes: it goes where it's aimed. (Only on his feet is the
   * ground right in front of him passed over, or it'd go into the ground at his toes.)
   */
  private hazeBeamAim(aim: { origin: Vector3; direction: Vector3 }, from: Vector3): Vector3 {
    const range = HAZE_MAGIC.beam.range;
    const near = 0.5; // (the aim's line starts just behind him — see getAimRay)
    const airborne = this.jumping || this.hazeFlight === "air";
    let target: Vector3 | null = null;
    const wall = rayHitDistance(this.scene, aim.origin, aim.direction, near + range, (m) => m.checkCollisions && m !== this.mesh) ?? Infinity;
    for (let t = near; t < Math.min(wall, near + range); t += 0.5) {
      const q = aim.origin.add(aim.direction.scale(t));
      if (q.y < sampleGroundHeight(q.x, q.z)) {
        target = q;
        break;
      }
    }
    if (!target && wall < Infinity) target = aim.origin.add(aim.direction.scale(wall));
    // (On his feet, the view looking down on him puts the crosshair on the ground a stride or two ahead at rest: that's "ahead", not
    // "into the ground at my toes" — the crosshair's line, kept near level.)
    if (target && !airborne && Math.hypot(target.x - from.x, target.z - from.z) < 6) target = null;
    if (!target) {
      const d = aim.direction.clone();
      if (!airborne) d.y = Math.max(d.y, -0.12);
      return d.normalize();
    }
    return target.subtract(from).normalize();
  }

  /** The push's lift (m): up a little in the moment before it bursts out of him, and down again after (see HAZE_MAGIC.push). */
  private pushLiftT = -1;
  private pushLift(): number {
    if (this.pushLiftT < 0) return 0;
    const P = HAZE_MAGIC.push;
    const blast = (P.thrust - P.from) / P.pace;
    const t = this.pushLiftT;
    const smooth = (x: number) => {
      const c = Math.max(0, Math.min(1, x));
      return c * c * (3 - 2 * c);
    };
    if (t < blast) return P.lift * smooth((t - (blast - P.rise)) / P.rise);
    return P.lift * (1 - smooth((t - blast) / P.settle));
  }

  /** Midway between his hands (where the beam gathers and leaves from), or null with no body to ask. */
  private handsMiddle(): Vector3 | null {
    const l = this.character?.getHandNode("left")?.getAbsolutePosition();
    const r = this.character?.getHandNode("right")?.getAbsolutePosition();
    return l && r ? Vector3.Center(l, r) : null;
  }

  /** Haze up, the jump pressed on the ground: a moment gathering for it, still, in the float clip's crouch (see updateVerticalMotion). */
  private hazeGather(): boolean {
    const L = HAZE_MAGIC.lift;
    // (Fire's jump is the same — its gathering the burning shockwave's going out: see FIRE_POWER.)
    // (Only fire, Haze, Kush and wind float — thunder, ice and grass jump as anyone does: see FLOATS.)
    const fire = this.fireUp;
    // (No float takes from the bar — Haze's neither: its abilities alone do.)
    const cost = 0;
    if (
      !this.magicOn ||
      !this.magicElement ||
      !FLOATS.has(this.magicElement) ||
      this.magicEnergy < cost ||
      this.hazePhase !== "none" ||
      this.hazeBeaming ||
      this.magicCasting > 0 ||
      this.windDash ||
      this.kushTime
    )
      return false;
    this.magicEnergy -= cost;
    this.magicCharge = null; // (a spell gathering gives way to the jump)
    this.flightKind = fire ? "fire" : "haze";
    if (fire) {
      const p = this.mesh.position;
      this.magic?.fire.shockwave(new Vector3(p.x, p.y - GROUND_OFFSET, p.z), L.charge, this.magicDamage() * FIRE_POWER.wave.damage);
    }
    this.hazeFlight = "charge";
    this.hazeFlightT = 0;
    this.sprinting = false;
    // (Paced so his hands touch the ground just as the gathering's done — that's when he goes up.)
    this.playHazeClip("mageFloat", (L.takeoff - L.from) / L.charge, L.charge);
    this.character?.seekCurrent(L.from, false);
    return true;
  }

  /**
   * In the air on Haze (he moves about as he likes): heavy going up — the throw upward pulled back hard — a weightless moment at the
   * top, then down lightly, drifting, never falling fast (see HAZE_MAGIC.lift). His upward speed this frame.
   */
  private updateHazeFlight(dt: number): number {
    if (this.flightKind === "fire") return this.updateFireFlight(dt);
    const L = HAZE_MAGIC.lift;
    const v = this.velocityY;
    const g = v > L.hang ? L.riseGravity : v > -L.hang ? L.hangGravity : L.gravity;
    return Math.max(-L.fallMax, v + g * dt);
  }

  // ---------- Thunder, ice, wind and grass: their second and third abilities (content/magic's ELEMENT_POWER; ElementPowers draws them) ----------

  /** The touch screen's third-ability button (held). */
  private virtualAbility3 = false;
  setVirtualAbility3(held: boolean) {
    this.virtualAbility3 = held;
  }
  /** Each ability's wait (s) before it can go again; and last frame's keys (pressed, not held). */
  private abilityWait = { second: 0, third: 0 };
  private prevAbilityKeys = { second: false, third: false };
  /** Set by GameEngine: whether there's something here E would use (then E's for that, not an ability). */
  interactNearby: (() => boolean) | null = null;
  /** A press kept a moment (s) if it couldn't go yet (mid-cast, mid-dash) — it goes as soon as it can, never lost. */
  private abilityBuffer = { second: 0, third: 0 };
  /** Kush's time stop gathering (he stands still): how far in (s). */
  private kushTime: { t: number } | null = null;
  /** Wind's dash: gathering, then across the ground in a blink from `from` to `to`. */
  private windDash: { phase: "charge" | "go"; t: number; from: Vector3; to: Vector3; damage: number } | null = null;

  /**
   * Each frame with thunder, ice, wind, grass or kush up: their second (Q, or the right mouse button), third (E — unless there's
   * something here to use with it) and, kush only, fourth (R) abilities; and wind's dash under way.
   */
  private updateElementAbilities(dt: number, feet: Vector3, aim: { origin: Vector3; direction: Vector3 }, hand: Vector3 | null) {
    const element = this.magicElement;
    const P = ELEMENT_POWER;
    const free = !this.externalControl;
    const eFree = !this.interactNearby?.(); // (E's for using what's here, when there's something)
    const secondKey = (this.aimHeld || this.virtualBeam || !!this.keys["q"]) && free;
    const thirdKey = ((!!this.keys["e"] && eFree) || this.virtualAbility3) && free;
    if ((secondKey && !this.prevAbilityKeys.second) || (this.frameTaps.has("q") && free)) this.abilityBuffer.second = 0.4;
    if ((thirdKey && !this.prevAbilityKeys.third) || (this.frameTaps.has("e") && eFree && free)) this.abilityBuffer.third = 0.4;
    this.prevAbilityKeys.second = secondKey;
    this.prevAbilityKeys.third = thirdKey;
    this.abilityBuffer.second = Math.max(0, this.abilityBuffer.second - dt);
    this.abilityBuffer.third = Math.max(0, this.abilityBuffer.third - dt);
    this.updateWindDash(dt);
    this.updateKushTime(dt, feet);
    if (element === "lightning") this.magic?.elements.cage.follow(feet.subtract(new Vector3(0, 0.88, 0)));
    if (element === "wind" && hand) {
      const airborne = this.jumping || this.hazeFlight === "air";
      this.magic?.windFollow(new Vector3(feet.x, hand.y, feet.z), airborne ? this.hazeBeamAim(aim, hand) : aim.direction, airborne || aim.direction.y > PlayerController.SKYWARD);
    }
    if (!element || this.windDash || this.kushTime || this.hazeFlight === "charge") return;
    const wait = P.cooldown[element as keyof typeof P.cooldown];
    if (!wait) return;
    const second = this.abilityBuffer.second > 0 && this.abilityWait.second <= 0;
    // (Kush in its own dome: E blinks him across it, the way he faces — no waiting, a few times a dome.)
    if (element === "kush" && this.abilityBuffer.third > 0) {
      const to = this.magic!.kush.domeJump(feet, new Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw)));
      if (to) {
        this.abilityBuffer.third = 0;
        this.magicCharge = null;
        this.kushBlink(to);
      }
    }
    // (Ice's E needs frozen floor down — its Q's, on the ground.)
    const third = this.abilityBuffer.third > 0 && this.abilityWait.third <= 0 && (element !== "ice" || this.magic!.elements.hasFrost());
    // (An ability cuts in over the attack's cast — it never waits on it.)
    if (second || third) this.magicCharge = null;
    const from = hand ?? feet.add(new Vector3(0, 1.3, 0));
    const blow = this.magicDamage();
    const flat = new Vector3(aim.direction.x, 0, aim.direction.z).normalize();
    const powers = this.magic!.elements;
    if (second) {
      this.abilityWait.second = wait.second;
      this.abilityBuffer.second = 0;
      if (element === "kush") {
        // The time stop: a second gathering, still — then it goes (see updateKushTime).
        this.kushTime = { t: 0 };
        this.sprinting = false;
        // (The float's crouch, paced so his hands meet the ground just as it goes.)
        const L = HAZE_MAGIC.lift;
        this.playHazeClip("mageFloat", (L.takeoff - L.from) / KUSH_POWER.time.charge, KUSH_POWER.time.charge);
        this.character?.seekCurrent(L.from, false);
        return;
      }
      if (element === "lightning") powers.thunderCage(feet.subtract(new Vector3(0, 0.88, 0)), blow);
      else if (element === "ice") {
        powers.iceNova(feet, blow * P.ice.nova.damage);
        // (On the ground: the floor it swept frozen a while.)
        if (!this.jumping && this.hazeFlight !== "air") powers.iceFrost(feet, P.ice.nova.radius);
      } else if (element === "grass") powers.grassStun(feet, blow * P.grass.stun.damage);
      else if (element === "wind") {
        // The dash: as far as it goes (a wall, deep water) along the way he looks.
        const D = P.wind.dash;
        const chest = feet.add(new Vector3(0, 0.3, 0));
        let reach = Math.min(D.distance, rayHitDistance(this.scene, chest, flat, D.distance, (m) => m.checkCollisions && m !== this.mesh) ?? D.distance);
        reach = Math.max(0, reach - 0.8);
        while (reach > 1 && isDeepWater(feet.x + flat.x * reach, feet.z + flat.z * reach)) reach -= 1;
        this.windDash = { phase: "charge", t: 0, from: feet.clone(), to: feet.add(flat.scale(reach)), damage: blow * D.damage };
        this.facingYaw = Math.atan2(flat.x, flat.z);
      }
      if (element !== "wind") this.castPose();
    }
    if (third) {
      this.abilityWait.third = wait.third;
      this.abilityBuffer.third = 0;
      if (element === "kush") this.magic!.kush.spiritDome(feet);
      else if (element === "lightning") {
        // Out to where the crosshair meets the ground (as far as it reaches).
        const S = P.thunder.storm;
        let target = feet.add(flat.scale(S.range));
        for (let t = 2; t < S.range + 12; t += 1) {
          const q = aim.origin.add(aim.direction.scale(t));
          if (q.y <= sampleGroundHeight(q.x, q.z)) {
            target = q;
            break;
          }
        }
        const off = new Vector3(target.x - feet.x, 0, target.z - feet.z);
        if (off.length() > S.range) target = feet.add(off.normalize().scale(S.range));
        target.y = sampleGroundHeight(target.x, target.z);
        powers.thunderStorm(from, target, blow * S.damage);
      } else if (element === "ice") powers.iceEruption(blow * P.ice.eruption.damage);
      else if (element === "wind") powers.windDomain(feet, blow * P.wind.domain.damage);
      else if (element === "grass") powers.grassCyclone(feet.clone(), blow * P.grass.cyclone.damage);
      this.castPose();
    }
  }

  /** A quick cast: the cast clip over his upper body from its thrust (the hand flung out as the ability goes), turned to his aim. */
  private castPose() {
    this.castWalk = Math.max(this.castWalk, 0.3);
    this.magicFacing = Math.max(this.magicFacing, 0.45);
    this.character?.playUpperBody("mageCast", PlayerController.MAGIC_CAST_PACE, undefined, undefined, undefined, PlayerController.ABILITY_CAST_FROM);
  }

  /** Kush's blink: there at once (on the ground under `to`, not into deep water), a shockwave bursting out of him where he lands. */
  private kushBlink(to: Vector3) {
    if (isDeepWater(to.x, to.z)) return;
    const ground = sampleGroundHeight(to.x, to.z);
    const was = this.mesh.position.clone();
    this.mesh.position.set(to.x, ground + GROUND_OFFSET, to.z);
    this.magic?.kush.blinkFx(was, this.mesh.position.clone());
    this.velocity.setAll(0);
    this.velocityY = 0;
    this.magic?.kush.shockwave(this.mesh.position.clone(), this.magicDamage() * KUSH_POWER.shock.damage);
    // (Coming up out of the landing — the float's crouch, hands on the ground, and rising.)
    const L = KUSH_POWER.landing;
    this.playHazeClip("mageFloat", L.pace, L.seconds, L.still);
    this.character?.seekCurrent(L.from, false);
  }

  /** Kush's time stop gathering: he stands still, the spirit lightning drawn in round him — then it goes. */
  private updateKushTime(dt: number, feet: Vector3) {
    const k = this.kushTime;
    if (!k) return;
    k.t += dt;
    this.magicCasting = Math.max(this.magicCasting, 0.1);
    this.magicFacing = 0;
    const T = KUSH_POWER.time;
    this.magic?.kush.timeGather(feet.add(new Vector3(0, 1, 0)), Math.min(1, k.t / T.charge));
    if (k.t < T.charge) return;
    this.kushTime = null;
    this.magic?.kush.timeStop(feet.clone());
    this.castPose();
  }

  /** Wind's dash under way: a moment gathering (crouched, still), then across the ground to its end in a blink — cutting all he passes. */
  private updateWindDash(dt: number) {
    const d = this.windDash;
    if (!d) return;
    const D = ELEMENT_POWER.wind.dash;
    d.t += dt;
    this.magicCasting = Math.max(this.magicCasting, 0.1);
    if (d.phase === "charge") {
      const p = this.mesh.position;
      this.magic?.elements.windCharge(new Vector3(p.x, p.y, p.z), Math.min(1, d.t / D.charge));
      if (d.t >= D.charge) {
        this.magic?.elements.windCharge(null);
        d.phase = "go";
        d.t = 0;
        this.magic?.elements.windDash(d.from, d.to, d.damage);
      }
      return;
    }
    const k = Math.min(1, d.t / D.seconds);
    const e = 1 - (1 - k) * (1 - k);
    this.mesh.position.x = d.from.x + (d.to.x - d.from.x) * e;
    this.mesh.position.z = d.from.z + (d.to.z - d.from.z) * e;
    if (k >= 1) this.windDash = null;
  }

  // ---------- Fire magic's own (content/magic's FIRE_POWER; its looks are FirePowers') ----------

  /** Whether fire magic is up in his hands now. */
  private get fireUp(): boolean {
    return this.magicOn && this.magicElement === "fire";
  }
  /** Which magic's flight he's on (the jump's, see hazeGather). */
  private flightKind: "haze" | "fire" = "haze";
  /** Fire's wings: on, and the flight's seconds left. */
  private fireWings = false;
  private fireFlyLeft = 0;
  /** This time off the ground: how long (s), and whether the wings have been and gone already (once a time). */
  private airTime = 0;
  private fireFlewThisAir = false;
  /** No fall hurts him this time in the air (fire's wings were his). */
  private noFallHurt = false;
  /** The jump pressed this frame (not held from before) — and last frame's. */
  private jumpPressed = false;
  private prevJumpKey = false;
  /** Fire's meteor: the ring forming over his head, then down its beam. */
  private meteor: { phase: "down"; t: number; damage: number; top: number } | null = null;
  private prevMeteorKey = false;
  /** The wings drawn last frame (so they're told to go). */
  private wingsDrawn = false;

  private startFireWings() {
    this.fireWings = true;
    this.fireFlyLeft = FIRE_POWER.wings.seconds;
    this.fireFlewThisAir = true;
    this.noFallHurt = true;
  }

  private endFireWings() {
    this.fireWings = false;
    this.fireFlyLeft = 0;
  }

  /**
   * In the air on fire's wings: the launch heavy at first (as Haze's), then flying — the jump held, up (to a ceiling over the ground);
   * let go, drifting down slowly. The wings gone, down lightly; the meteor: still while its ring forms, then straight down. His upward
   * speed this frame.
   */
  private updateFireFlight(dt: number): number {
    const W = FIRE_POWER.wings;
    const L = HAZE_MAGIC.lift;
    const v = this.velocityY;
    if (this.meteor) return -FIRE_POWER.meteor.speed;
    if (this.fireWings) {
      if (v > 2) return v + L.riseGravity * dt;
      const want = this.keys[" "] ? (this.heightOverGround < W.ceiling ? W.rise : 0) : -W.sink;
      return v + (want - v) * Math.min(1, dt * 3);
    }
    return Math.max(-L.fallMax, v + L.gravity * dt);
  }

  /** Fire up, each frame: the meteor (the aim, in the air only) and the wings on his back. */
  private flameLeft = 0;
  private prevFlameKey = false;

  private updateFire(dt: number, feet: Vector3) {
    // (Fire has the one: Q — and E or R as well, so any ability key does it.)
    const key = (this.aimHeld || this.virtualBeam || !!this.keys["q"] || !!this.keys["e"] || !!this.keys["r"] || this.virtualAbility3) && !this.externalControl;
    const press = ((key && !this.prevMeteorKey) || this.frameTaps.has("q") || this.frameTaps.has("e") || this.frameTaps.has("r")) && this.abilityWait.second <= 0;
    this.prevMeteorKey = key;
    // The flamethrower (E or R, on the ground; walking as he likes): a short burst, out of his hand, the way he's looking.
    const F = FIRE_POWER.flame;
    const flameKey = ((!!this.keys["e"] && !this.interactNearby?.()) || !!this.keys["r"] || this.virtualAbility3) && !this.externalControl;
    const flamePress = (flameKey && !this.prevFlameKey) || this.frameTaps.has("r") || (this.frameTaps.has("e") && !this.interactNearby?.());
    this.prevFlameKey = flameKey;
    if (flamePress && !this.jumping && this.hazeFlight === "none" && this.flameLeft <= 0 && this.abilityWait.third <= 0) {
      this.flameLeft = F.seconds;
      this.abilityWait.third = F.cooldown;
      this.castWalk = Math.max(this.castWalk, F.seconds);
      this.magicFacing = Math.max(this.magicFacing, F.seconds + 0.1);
      this.sprinting = false;
      this.character?.playUpperBody("mageCast", PlayerController.MAGIC_CAST_PACE, undefined, undefined, undefined, PlayerController.MAGIC_CAST_FROM);
    }
    if (this.flameLeft > 0) {
      this.flameLeft -= dt;
      const hand = this.character?.getHandNode("right")?.getAbsolutePosition();
      const aim = this.getAimRay().direction;
      this.magic?.fire.flamethrower(hand ?? new Vector3(feet.x, feet.y + 1.3, feet.z), new Vector3(aim.x, Math.max(-0.2, Math.min(0.35, aim.y)), aim.z), dt, this.magicDamage() * F.dps);
    }
    const M = FIRE_POWER.meteor;
    if (press && this.jumping && !this.meteor && this.hazeFlight !== "charge") {
      this.abilityWait.second = FIRE_POWER.meteor.cooldown;
      // (Straight down at once — no ring first: he's the front of its beam.)
      this.meteor = { phase: "down", t: 0, damage: this.magicDamage() * M.damage, top: feet.y };
      this.endFireWings();
      this.hazeFlight = "air";
      this.flightKind = "fire";
      this.noFallHurt = true;
      this.velocityY = -M.speed;
    }
    if (this.meteor) {
      this.magicCasting = Math.max(this.magicCasting, 0.15); // (he goes nowhere but down)
      this.meteor.t += dt;
      this.magic!.fire.meteorBeam(new Vector3(feet.x, this.meteor.top + 2, feet.z), feet.clone(), this.meteor.damage);
    }
    // The wings on his upper back, turned his way.
    if (this.fireWings || this.wingsDrawn) {
      const spine = this.character?.getBoneNode("mixamorig:Spine2")?.getAbsolutePosition() ?? feet.add(new Vector3(0, 0.45, 0));
      const back = new Vector3(-Math.sin(this.facingYaw) * 0.2, 0.05, -Math.cos(this.facingYaw) * 0.2);
      this.magic!.fire.setWings(this.fireWings ? spine.add(back) : null, this.facingYaw);
      this.wingsDrawn = this.fireWings;
    }
  }

  /** Each frame: the bar running down, a spell gathering and going, the marker on the ground, his hands — and what's loosed, flying on. */
  private updateMagic(dt: number) {
    [this.frameTaps, this.keyTaps] = [this.keyTaps, this.frameTaps];
    this.keyTaps.clear();
    const jumpKey = !!this.keys[" "];
    this.jumpPressed = jumpKey && !this.prevJumpKey;
    this.prevJumpKey = jumpKey;
    this.magic?.update(dt);
    if (this.pushLiftT >= 0) {
      this.pushLiftT += dt;
      const P = HAZE_MAGIC.push;
      if (this.pushLiftT > (P.thrust - P.from) / P.pace + P.settle || !this.magicOn) this.pushLiftT = -1;
    }
    this.hazeClipLeft = Math.max(0, this.hazeClipLeft - dt);
    this.hazeClipFirm = Math.max(0, this.hazeClipFirm - dt);
    // (Run down whether the magic's up or not: put away — or run dry — in the air, a landing's moment of stillness was left standing
    // for good, and he couldn't move or attack again.)
    this.magicCooldown = Math.max(0, this.magicCooldown - dt);
    this.abilityWait.second = Math.max(0, this.abilityWait.second - dt);
    this.abilityWait.third = Math.max(0, this.abilityWait.third - dt);
    this.magicCasting = Math.max(0, this.magicCasting - dt);
    this.castWalk = Math.max(0, this.castWalk - dt);
    this.magicFacing = Math.max(0, this.magicFacing - dt);
    if (!this.magicOn) return;
    if (this.isDead()) {
      this.setMagicOn(false);
      return;
    }
    // (Haze never runs down by itself — only as it's used.)
    if (this.magicElement !== "haze") this.magicEnergy = Math.max(0, this.magicEnergy - dt / MAGIC_SECONDS);
    const element = this.magicElement!;
    // (The auto-lock's circle round the crosshair, as he fires — not for Haze's powers.)
    const aim = this.assistedAim(this.getAimRay(), element !== "haze" && this.firingMagic());
    this.aimRise = Math.asin(Math.max(-1, Math.min(1, aim.direction.y)));
    const feet = new Vector3(this.mesh.position.x, this.mesh.position.y, this.mesh.position.z);
    const hand = (side: "left" | "right") => this.character?.getHandNode(side)?.getAbsolutePosition() ?? null;
    const right = hand("right");
    if (element === "haze") {
      this.updateHaze(dt, feet, aim);
      this.magic!.aim(null, null, null); // (no marker on the ground for a spell — see below)
      this.magic!.hands(element, hand("left"), right);
      if (this.magicEnergy <= 0) this.setMagicOn(false);
      return;
    }
    if (element === "fire") this.updateFire(dt, feet);
    else this.updateElementAbilities(dt, feet, aim, right);
    if (this.magicCharge) {
      this.magicCharge.t += dt;
      if (this.magicCharge.t >= PlayerController.MAGIC_CHARGE) {
        this.magicCharge = null;
        // (From the marker's own line — his middle, at his hand's height — not the hand off to one side of it.)
        const from = new Vector3(feet.x, right?.y ?? feet.y + 1.3, feet.z);
        // (Thunder's beam to the crosshair itself — what it's on, up or down; the others straight out along the way he looks.)
        // (In the air every spell goes to the crosshair too — down at the ground below as well.)
        const airborne = this.jumping || this.hazeFlight === "air";
        // (Aimed up — at something in the air, over a wall — it goes up the crosshair's way too, not flattened along the ground.)
        const skyward = aim.direction.y > PlayerController.SKYWARD;
        this.magic!.cast(element, from, element === "lightning" || airborne ? this.hazeBeamAim(aim, from) : aim.direction, this.magicDamage(), airborne || skyward);
        // (The lightning beam along under a storm cloud still hanging there — or him under one: it rains again. He stands to it a moment.)
        if (element === "lightning") {
          this.magic!.elements.stormAgain(from, aim.direction, BEAM.range);
          this.magicCasting = Math.max(this.magicCasting, 0.22);
        }
      }
    }
    // (No marker on the ground for any spell — no lane, cone or circle: the spell's own look shows where it goes.)
    this.magic!.aim(null, null, null);
    this.magic!.hands(element, hand("left"), right);
    if (this.magicEnergy <= 0) this.setMagicOn(false);
  }

  /** How far up the crosshair's line must point (its rise, as a sine) for a spell cast on the ground to go up it rather than out level. */
  private static readonly SKYWARD = 0.06;

  /** One spell's base blow: what his weapon (or his fists) would do, a good deal more — it's magic. */
  private magicDamage(): number {
    const weapon = this.equippedWeapon?.kind ?? null;
    return (weapon ? this.rawDamage(weapon, 1.25) : this.rawDamage(null, 1.7)) * this.magicScale;
  }
  /** × his magic's damage (a Zombies run's Cauldron, raised for gold — see shared/zombies' MAGIC_DAMAGE_LEVELS). */
  magicScale = 1;

  private magicHost(): import("../combat/MagicPowers").MagicHost {
    const spell = this.spellHost();
    return {
      scene: this.scene,
      enemies: spell.enemies,
      // (His own magic: no weapon's blow — the one in his hand learns nothing from its kills — but a shot, for a mage's shield.)
      hit: (target, damage) => {
        if (!this.combatManager || target.isDead()) return 0;
        const id = this.combatManager.beginAttackInstance();
        try {
          const before = target.getCurrentHealth();
          this.combatManager.applyDamage(this, target, damage, id, null, true);
          return before - target.getCurrentHealth();
        } finally {
          this.combatManager.endAttackInstance(id);
        }
      },
      worldHit: spell.worldHit,
      dissolveProjectiles: (at, radius) => this.dissolveProjectiles?.(at, radius),
      freezeProjectiles: (at, radius, seconds) => this.freezeProjectiles?.(at, radius, seconds),
      deflectProjectiles: (at, radius, hit, each) => !!this.deflectProjectiles?.(at, radius, hit, each),
      blow: () => this.magicDamage(),
      shake: (strength, seconds) => this.shake(strength, seconds),
    };
  }

  private spellHost(): SpellHost {
    return {
      scene: this.scene,
      enemies: () => this.getEnemies?.() ?? [],
      hit: (target, damage) => {
        if (!this.combatManager || target.isDead()) return 0;
        const weapon = this.equippedWeapon?.kind ?? null;
        const id = this.combatManager.beginAttackInstance();
        try {
          const before = target.getCurrentHealth();
          this.combatManager.applyDamage(this, target, damage, id, weapon);
          return before - target.getCurrentHealth();
        } finally {
          this.combatManager.endAttackInstance(id);
        }
      },
      heal: (amount) => {
        if (this.currentHealth < this.getMaxHealth()) this.heal(amount, false);
      },
      maxHealth: () => this.getMaxHealth(),
      blessed: (inside) => {
        if (inside) this.hazeBlessing = HAZE_LINGER;
      },
      playerPosition: () => this.mesh.position,
      worldHit: (origin, direction, length) => rayHitDistance(this.scene, origin, direction, length, (m) => m.checkCollisions && m !== this.mesh),
    };
  }

  /**
   * Unarmed attack: a punch, the same moves the enemies throw —
   * alternating a quick jab and a heavier hook, one punch per press.
   * Unlike weapon swings there's no combo chain or finisher; each punch
   * stands alone. Damage is strength alone (no weapon); reach matches a weapon.
   */
  private punch() {
    if (this.meleeSwingRemaining > 0) return;
    const p = PlayerController.PUNCHES[this.nextPunch];
    this.nextPunch = (this.nextPunch + 1) % PlayerController.PUNCHES.length;

    this.beginMeleeCommit(); // punch the way the camera looks
    this.updateLockOnValidity();
    if (this.lockedTarget) {
      const toTarget = this.lockedTarget.getPosition().subtract(this.getPosition());
      if (Math.hypot(toTarget.x, toTarget.z) > 0.01) this.meleeLockedFacing = Math.atan2(toTarget.x, toTarget.z);
    }
    this.meleeSwingIndex = -1; // not part of the weapon combo chain
    this.meleeSwingRemaining = p.cutoffMs / 1000;
    this.meleeRootRemaining = (p.cutoffMs * Math.min(1, p.hitFraction + 0.2)) / 1000;
    this.startLunge(PlayerController.PUNCH_LUNGE, (p.cutoffMs * p.hitFraction) / 1000);
    setTimeout(() => {
      if (this.disposedFlag) return;
      this.resolveMeleeDamageWindow(this.rawDamage(null, p.damageMultiplier), null);
    }, p.cutoffMs * p.hitFraction);
    this.character?.play(p.animation, false, undefined, p.speed, p.cutoffMs);
    this.cueBlow((p.cutoffMs * p.hitFraction) / 1000);
  }

  /**
   * Starts a melee swing or punch: the facing locks to wherever the body
   * already points, and the player stops dead — no walking until the
   * animation has played out.
   */
  /** The way the camera looks, flat on the ground (a yaw like facingYaw's). */
  private cameraForwardYaw(): number {
    return Math.atan2(-Math.cos(this.camera.alpha), -Math.sin(this.camera.alpha));
  }

  /** A swing's or a blow's moment for the motion effects (0-1, decaying — read by GameEngine's MotionFx). */
  motionPulse = 0;

  private beginMeleeCommit() {
    this.motionPulse = Math.max(this.motionPulse, 0.3);
    this.flashCue("swing", { wait: Infinity }); // (its reach flashed once, just before its blow — timed by cueBlow, once that's known)
    notePlayerStrike(); // (the foes see it coming — see Enemy's guard)
    // Every swing and punch goes the way the camera looks — he may walk and look anywhere, but he strikes where you're looking.
    this.meleeLockedFacing = this.cameraForwardYaw();
    this.meleeLockedFacingElapsed = 0;
    this.velocity.set(0, 0, 0);
    this.sprinting = false;
  }

  /** Index into PUNCHES of the next unarmed punch. */
  private nextPunch = 0;

  /**
   * The unarmed punches, alternated. Timings from the clips themselves:
   * Punching.glb (0.8s) lands ~0.2s in; Hook_Punch.glb (2.2s) winds up
   * and lands ~0.9s in. `hitFraction` is when the hit lands, as a share
   * of `cutoffMs` (how long the punch takes before you can act again).
   */
  private static readonly PUNCHES: { animation: NinjaAnimation; speed: number; cutoffMs: number; hitFraction: number; damageMultiplier: number }[] = [
    { animation: "punching", speed: 1.3, cutoffMs: 600, hitFraction: 0.3, damageMultiplier: 1 },
    { animation: "hookPunch", speed: 2.2, cutoffMs: 920, hitFraction: 0.44, damageMultiplier: 1.25 }, // played to ~92% (cut at two-thirds it snapped back mid-swing)
  ];

  /**
   * The air slam: the combo's fourth swing, the whole of it, on the way down — his flight carried on as it was (never stopped up there),
   * the clip paced to reach the blade coming down as he lands (see updateVerticalMotion), and from there on through the blow (landAirSlam).
   */
  private startAirSlam() {
    const kind = this.equippedWeapon?.kind;
    if (!kind) return;
    const last = PlayerController.MELEE_CHAIN.length - 1;
    const hit = PlayerController.MELEE_CHAIN[last];
    const vx = this.velocity.x;
    const vz = this.velocity.z;
    this.beginMeleeCommit();
    this.velocity.x = vx; // (on through the air as he was going)
    this.velocity.z = vz;
    this.airSlam = true;
    this.slamCamStarted = false;
    this.slamClipT = AIR_SLAM.from;
    this.swingClipFrom = 0;
    this.meleeSwingIndex = last;
    this.comboWindowTimer = 0;
    this.meleeSwingClipRate = hit.speed * WEAPON_DEFS[kind].speed;
    // (Its clock runs from the landing — till then it's held open.)
    this.meleeSwingRemaining = this.meleeSwingTotal = this.meleeRootRemaining = 30;
    this.swingTravelScale = 1;
    this.bridge?.emit("comboChanged", { hitIndex: last, length: this.comboLength(), resetting: false });
    this.character?.play(hit.animation, false, undefined, this.meleeSwingClipRate);
    this.character?.seekCurrent(AIR_SLAM.from, true);
  }

  /**
   * The sprint attack (2026-11-27, the user's clip — the stoners' leap, with a blade): from a sprint, a couple of strides, a leap up and on,
   * the blade slammed into the ground — the finisher's blow and its shock round him there. He's held in it, carried along its own path
   * (SWING_PATHS: forward with his sprint's way on, up with his body), and it costs a good draught of his stamina.
   */
  // (2026-11-27, later: quicker in and out, the whole clip to its end, further forward; later again not so far and higher, the blow at
  // the clip's own moment the blade meets the ground (read off its clock each frame, not a timer that drifted from it).)
  // (Later still, the user: into it quicker — begun at its second stride, `from`, where its pace matches a sprint's, so there's no
  // check in his run going in — and out of it quicker: after the blow it plays on at `outSpeed`, cut at `clipEnd`, and any move takes him
  // out of it `rootAfter` clip-seconds after the blow. Its circle smaller (`reach`, × the weapon's), and a split in the ground straight
  // ahead `line` m long, `lineWidth` m either side, striking what it runs through for `lineDamage` of the blow. Readied by its own
  // charge, filled running (`charge` s of it), emptied by one leap.)
  private static readonly RUN_JUMP = {
    animation: "meleeRunJumpAttack" as NinjaAnimation,
    from: 0.5,
    speed: 2.1,
    blow: 1.66,
    outSpeed: 2.8,
    clipEnd: 3.0,
    rootAfter: 0.75, // (0.3 cut it too soon — the user)
    leap: 1.55,
    carry: 1.7,
    cost: 1.6,
    damage: 1.15,
    reach: 0.9,
    line: 15,
    lineWidth: 1.3,
    lineDamage: 0.75,
    charge: 2.6, // (s of sprinting to fill it — 0.9 filled far too fast, 3.5 a little slow)
  };
  private sprintSlamBlow: WeaponKind | null = null;
  /** The sprint attack under way (its follow-through can be walked out of — see the movement). */
  private leaping = false;

  private startSprintSlam() {
    const kind = this.equippedWeapon!.kind;
    const R = PlayerController.RUN_JUMP;
    this.stamina = Math.max(0, this.stamina - R.cost);
    this.leapCharge = 0;
    this.beginMeleeCommit();
    this.meleeLockedFacingElapsed = 0;
    this.updateLockOnValidity();
    this.meleeLockedFacing = this.facingYaw;
    if (this.lockedTarget) {
      const to = this.lockedTarget.getPosition().subtract(this.getPosition());
      if (Math.hypot(to.x, to.z) > 0.01) this.meleeLockedFacing = Math.atan2(to.x, to.z);
    }
    const rate = R.speed * WEAPON_DEFS[kind].speed;
    const toBlow = (R.blow - R.from) / rate;
    this.comboWindowTimer = 0;
    this.comboNextHitIndex = 0;
    this.meleeSwingIndex = -1; // (no combo after it)
    this.meleeSwingClipRate = rate;
    this.swingClipFrom = R.from;
    // (Till the blow, then re-timed for the quicker follow-through — see sprintSlamTick.)
    this.meleeSwingRemaining = this.meleeSwingTotal = (R.clipEnd - R.from) / rate;
    this.meleeRootRemaining = this.meleeSwingTotal;
    const path = PlayerController.SWING_PATHS[R.animation]!;
    const at = (t: number) => path.travel[Math.min(path.travel.length - 1, Math.round(t * 15))];
    const travel = at(R.blow) - at(R.from);
    // (His sprint carried on into it — further than the clip's own strides — but never through a wall or off a drop: see travelAllowed.)
    this.swingTravelScale = this.travelAllowed(travel * R.carry) / travel;
    this.leaping = true;
    // (The ground where it'll land and along its split looked at now, a bit each frame on the way up — the first look at a new patch is
    // slow, and all of it on the blow's frame was a hitch.)
    {
      const yaw = this.meleeLockedFacing ?? this.facingYaw;
      const p = this.mesh.position;
      const reachAhead = travel * this.swingTravelScale;
      const bx = p.x + Math.sin(yaw) * reachAhead;
      const bz = p.z + Math.cos(yaw) * reachAhead;
      for (let row = -2; row <= 2; row++)
        this.nextFrames.push(() => {
          for (let col = -2; col <= 2; col++) sampleGroundHeight(bx + col * 1.6, bz + row * 1.6);
        });
      for (let seg = 0; seg < 5; seg++)
        this.nextFrames.push(() => {
          for (let k = 0; k < 4; k++) {
            const d = 1 + (seg * 4 + k) * 0.8;
            for (const side of [-1, 0, 1]) sampleGroundHeight(bx + Math.sin(yaw) * d + Math.cos(yaw) * side * 1.2, bz + Math.cos(yaw) * d - Math.sin(yaw) * side * 1.2);
          }
        });
    }
    this.character?.play(R.animation, false, undefined, rate);
    this.character?.seekCurrent(R.from, false, rate);
    this.cameraImpulse({ beta: 0.014, fov: 0.012, dur: toBlow, rise: toBlow * 0.75 });
    this.sprintSlamBlow = kind; // (struck at its moment in the clip: see sprintSlamTick)
    const last = PlayerController.MELEE_CHAIN.length - 1;
    this.swingTrail(toBlow * 1000 + 200, last, (toBlow * 1000) / (toBlow * 1000 + 200));
    this.cueBlow(toBlow);
    {
      const yaw = this.meleeLockedFacing ?? this.facingYaw;
      const reach = travel * this.swingTravelScale * 0.8;
      const p = this.mesh.position;
      this.queueFinishCam(toBlow, PlayerController.FINISH_LEAD_AIR, new Vector3(p.x + Math.sin(yaw) * reach, p.y, p.z + Math.cos(yaw) * reach));
    }
  }

  /** Each frame: the sprint attack's blow, the moment its clip has the blade meet the ground — and its follow-through, quicker. */
  private sprintSlamTick() {
    const kind = this.sprintSlamBlow;
    if (!kind) return;
    const R = PlayerController.RUN_JUMP;
    if (this.meleeSwingRemaining <= 0 || !this.character?.isCurrent(R.animation) || this.isDead()) {
      this.sprintSlamBlow = null;
      return;
    }
    if (this.swingClipTime() < R.blow) return;
    this.sprintSlamBlow = null;
    this.plantHold = 0.2; // (the blade held in the floor a moment: see plantBlade)
    // The follow-through: on from here at its own, quicker pace, his feet barely carried (the clip steps back as it recovers).
    const out = R.outSpeed * WEAPON_DEFS[kind].speed;
    this.swingClipFrom = R.blow;
    this.meleeSwingClipRate = out;
    this.meleeSwingRemaining = this.meleeSwingTotal = (R.clipEnd - R.blow) / out;
    this.meleeRootRemaining = R.rootAfter / out;
    this.swingTravelScale = 0.2;
    this.character.seekCurrent(R.blow, false, out);
    if (this.blockPhase === "raise" || this.blockPhase === "hold") return;
    this.leapImpact(kind);
  }

  /** The sprint attack's blow: its circle round him, the split racing out ahead, and everything shaken by it. */
  private leapImpact(kind: WeaponKind) {
    const R = PlayerController.RUN_JUMP;
    const damage = this.rawDamage(kind, COMBAT_CONFIG.player.finisherMultiplier * R.damage);
    this.resolveMeleeDamageWindow(damage, kind, true, PlayerController.FINISHER_REACH * R.reach);
    // The weight of it: a freeze on the blow, the screen jolted and kicked, dust thrown out round his feet.
    this.character?.hitPause(130, 0.06);
    this.shake(0.16, 0.42);
    this.motionPulse = Math.max(this.motionPulse, 1);
    this.cameraImpulse({ beta: -0.035, fov: 0.045, dur: 0.7, rise: 0.04 });
    const p = this.getPosition();
    const feet = new Vector3(p.x, sampleGroundHeight(p.x, p.z), p.z);
    // (The dust and the split begun on the next frames, not this one: all of it at once was a hitch on the blow.)
    this.nextFrames.push(() => {
      this.landingDust ??= new LandingDustFx(this.scene);
      this.landingDust.play(feet, 1);
    });
    const ability = weaponAbilityAt(kind, this.progression?.getWeaponLevel(kind) ?? 1);
    // Round him where he lands: a blast of its own, in the weapon's element (earth's dirt for a plain blade) — on top of the slam's wave.
    {
      const element: BurstElement = ability === "fireBurst" || ability === "kindle" ? "fire" : ability === "frostBurst" || ability === "frostbite" ? "frost" : "earth";
      const radius = weaponReach(kind, COMBAT_CONFIG.player.meleeRadius) * PlayerController.FINISHER_REACH * R.reach * 1.2;
      this.nextFrames.push(() => {
        this.bursts ??= new ElementBursts(this.scene);
        this.bursts.play(element, new Vector3(feet.x, feet.y + 1, feet.z), radius, true);
      });
    }
    // The split straight ahead, in the weapon's colour.
    const yaw = this.meleeLockedFacing ?? this.facingYaw;
    const look: WaveLook = ability === "fireBurst" || ability === "kindle" ? "fire" : ability === "frostBurst" || ability === "frostbite" ? "frost" : ability === "thunderclap" ? "thunder" : ability === "violetStorm" ? "violet" : "plain";
    const from = new Vector3(p.x + Math.sin(yaw) * 0.6, feet.y, p.z + Math.cos(yaw) * 0.6);
    this.nextFrames.unshift(() => {
      this.rupture ??= new GroundRuptureFx(this.scene);
      this.rupture.play(from, yaw, R.line, R.lineWidth, look);
    });
    // What it runs through is struck as the front reaches it (not those the circle's blow already caught).
    if (!this.combatManager || !this.getEnemies) return;
    const circle = weaponReach(kind, COMBAT_CONFIG.player.meleeRadius) * PlayerController.FINISHER_REACH * R.reach;
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    for (const e of this.getEnemies()) {
      if (e.isDead()) continue;
      const q = bodyAt(e, p);
      const dx = q.x - from.x;
      const dz = q.z - from.z;
      const along = dx * sin + dz * cos;
      const side = Math.abs(dx * cos - dz * sin);
      if (along < -0.5 || along > R.line + ENEMY_BODY_RADIUS || side > R.lineWidth + ENEMY_BODY_RADIUS) continue;
      if (Math.hypot(q.x - p.x, q.z - p.z) <= circle + ENEMY_BODY_RADIUS) continue;
      setTimeout(
        () => {
          if (this.disposedFlag || e.isDead() || !this.combatManager) return;
          const id = this.combatManager.beginAttackInstance();
          try {
            const before = e.getCurrentHealth();
            if (heavyBlow(() => this.combatManager!.applyDamage(this, e, damage * R.lineDamage, id, kind))) {
              this.weaponAbility(kind, e, before - e.getCurrentHealth(), damage * R.lineDamage);
              e.knockFlinch?.();
              e.flashHit?.();
              this.hitSpark(e.getPosition());
            }
          } finally {
            this.combatManager.endAttackInstance(id);
          }
        },
        (Math.max(0, along) / RUPTURE_SPEED) * 1000,
      );
    }
  }

  /** The air slam down: on through the blow from here, as the fourth swing would go (its hit, its trail, its dig and its landing deep). */
  private landAirSlam() {
    this.airSlam = false;
    const last = PlayerController.MELEE_CHAIN.length - 1;
    const hit = PlayerController.MELEE_CHAIN[last];
    // (Something else took the body on the way down — a hit, say: nothing left to land.)
    if (!this.character?.isCurrent(hit.animation) || this.meleeSwingRemaining <= 0) return;
    const clip = (hit.cutoffMs / 1000) * hit.speed; // (the swing's span in its clip's own seconds)
    const blow = clip * hit.hitFraction;
    const at = Math.min(this.slamClipT, blow);
    const rate = this.meleeSwingClipRate;
    this.swingClipFrom = at;
    this.meleeSwingTotal = this.meleeSwingRemaining = (clip * (hit.hitFraction + (1 - hit.hitFraction) * SWING_TAIL) - at) / rate;
    this.meleeRootRemaining = (clip * Math.min(1, hit.hitFraction + 0.2) - at) / rate;
    this.character.seekCurrent(at, false, rate);
    const toBlow = (blow - at) / rate;
    const weapon = this.equippedWeapon?.kind ?? null;
    this.afterGame(toBlow, () => {
      if (this.disposedFlag || this.blockPhase === "raise" || this.blockPhase === "hold") return;
      this.resolveMeleeDamageWindow(this.rawDamage(weapon, COMBAT_CONFIG.player.finisherMultiplier), weapon, true);
    });
    this.swingTrail(this.meleeSwingTotal * 1000, last, toBlow / this.meleeSwingTotal);
    this.cueBlow(toBlow);
    if (this.slamCamStarted && this.finishCam) {
      if (this.finishCam.endAt === null) this.finishCam.toBlow = toBlow;
    }
    else this.queueFinishCam(toBlow);
  }

  /** Called when a swing's time is up: frees the facing lock and opens the combo window for the next hit (or resets after the finisher). */
  private finishMeleeSwing() {
    this.swingClipFrom = 0;
    this.leaping = false;
    this.meleeLockedFacing = null;
    this.meleeLockedFacingElapsed = 0;
    if (this.meleeSwingIndex < 0) return; // a punch: no combo chain
    const isLastHit = this.meleeSwingIndex >= this.comboLength() - 1;
    if (isLastHit) {
      this.comboNextHitIndex = 0; // chain complete — next press starts over from the first hit
      this.bridge?.emit("comboChanged", { hitIndex: this.meleeSwingIndex, length: this.comboLength(), resetting: true });
    } else {
      this.comboNextHitIndex = this.meleeSwingIndex + 1;
      this.comboWindowTimer = MELEE_COMBO_WINDOW;
    }
  }

  /** Holds the gun up in an aiming pose and eases the camera in closer. Ignored unless a gun is equipped. */
  setAiming(active: boolean) {
    // (The pistol, and a staff — aimed, it's raised in the torch stance, ready to fire.)
    const canAim = active && (this.equippedWeapon?.kind === "gun" || isStaff(this.equippedWeapon?.kind));
    if (canAim && !this.aiming) {
      this.preAimRadius = this.restDistance(); // entering aim — back to his distance after
    }
    this.aiming = canAim;
  }

  /**
   * Muzzle flash + a real bullet that travels from the gun to wherever the
   * crosshair is actually aimed, plus an ejected shell casing that
   * actually falls under gravity.
   *
   * Explicitly re-snaps facing to the camera direction right before
   * firing, rather than relying solely on update()'s per-frame lock —
   * belt-and-suspenders so a shot always visibly reads as fired exactly
   * where the crosshair is pointed, with nothing (an animation transition,
   * an interrupted turn) able to leave even one stale frame between "was
   * facing something else" and "fires."
   */
  private fireGun(damage: number, weapon: WeaponKind) {
    if (!this.equippedWeapon?.muzzle) return;
    notePlayerStrike();

    const alphaNow = this.camera.alpha;
    const snapForward = new Vector3(-Math.cos(alphaNow), 0, -Math.sin(alphaNow));
    this.facingYaw = Math.atan2(snapForward.x, snapForward.z);
    this.mesh.rotation.y = this.facingYaw;
    this.character?.setFacing(this.facingYaw);

    // GTA-style: the arms snap to (and stay in) the aiming pose — see
    // updateGunArms — with a small upward kick per shot (applyGunPose),
    // while the legs and torso keep whatever walk/run/strafe clip is
    // going, so walking and shooting both show at once.
    this.aimPoseHold = AIM_POSE_HOLD_AFTER_SHOT;
    this.armRecoil = Math.min(ARM_RECOIL_KICK * 1.6, this.armRecoil + ARM_RECOIL_KICK);
    this.updateGunArms();
    // The view kicks up a little too (beta grows = the orbit camera drops = it looks higher).
    this.camera.beta = Math.min(this.camera.upperBetaLimit ?? Math.PI - 0.06, this.camera.beta + SHOT_RECOIL);

    // Can't sprint for a moment after firing, whether the shot was fired
    // standing still or on the move.
    this.sprintLockoutTimer = SPRINT_LOCKOUT_AFTER_SHOT;

    const muzzleWorldPos = this.equippedWeapon.muzzle.getAbsolutePosition().clone();

    // Deliberately NOT `camera.target.subtract(camera.position)` — Babylon
    // only recomputes `camera.position` lazily (inside getViewMatrix(),
    // normally triggered by scene.render()), so reading it here, before
    // render has run for this frame, returns wherever the camera was at
    // the *end of the previous frame*. Deriving the direction straight from
    // alpha/beta instead has no dependency on any lazily-updated camera
    // state at all.
    const alpha = this.camera.alpha;
    const beta = this.camera.beta;
    const direction = new Vector3(-Math.cos(alpha) * Math.sin(beta), -Math.cos(beta), -Math.sin(alpha) * Math.sin(beta));

    // The camera's own position, freshly derived the same way (never read
    // camera.position directly, same staleness reasoning as above) —
    // needed so the shot can be aimed from where the crosshair actually
    // is, not from the gun.
    const cameraTarget = this.camera.target instanceof Vector3 ? this.camera.target : this.mesh.position;
    const radius = this.camera.radius;
    const cameraPos = cameraTarget.add(new Vector3(Math.cos(alpha) * Math.sin(beta) * radius, Math.cos(beta) * radius, Math.sin(alpha) * Math.sin(beta) * radius));

    const forward = new Vector3(-Math.cos(alpha), 0, -Math.sin(alpha));
    const right = new Vector3(forward.z, 0, -forward.x);

    this.spawnMuzzleFlash(muzzleWorldPos);
    this.spawnBullet(muzzleWorldPos, direction, cameraPos, damage, weapon);
    this.spawnShellCasing(muzzleWorldPos, right, forward);
  }

  private spawnMuzzleFlash(position: Vector3) {
    const flash = MeshBuilder.CreateSphere("muzzleFlash", { diameter: 0.18 }, this.scene);
    flash.position = position;
    // Critical: this spawns at literally the exact same point fireGun()'s
    // raycast starts from, one line before that raycast runs. A ray
    // starting inside/at a mesh's own position hits it immediately — every
    // single shot was self-hitting its own muzzle flash before this was
    // added, which is what made bullets look like they never left the gun.
    flash.isPickable = false;
    flash.material = this.effectMaterial("muzzleFlashMat", (m) => (m.emissiveColor = new Color3(1, 0.85, 0.4)));
    setTimeout(() => flash.dispose(), MUZZLE_FLASH_LIFETIME * 1000);
  }

  /**
   * Fires a real, visible projectile: a bright core plus a trailing streak
   * behind it. The raycast to find the landing point starts from
   * `aimOrigin` (the camera's position) rather than `origin` (the muzzle)
   * — that's what makes the shot land on whatever's actually under the
   * crosshair rather than wherever a line drawn from the gun happens to
   * go, which is a parallel but different line. The *visible* bullet still
   * starts at the muzzle and animates to that same landing point, so it
   * reads as fired from the gun and converging on the target.
   */
  private spawnBullet(origin: Vector3, direction: Vector3, aimOrigin: Vector3, damage: number, weapon: WeaponKind) {
    const ray = new Ray(aimOrigin, direction, BULLET_RANGE);
    const hit = this.scene.pickWithRay(ray, (mesh) => mesh !== this.mesh && mesh.isPickable !== false);
    // Enemies are tested geometrically (closest live enemy whose body the
    // aim ray passes through, in front of whatever world geometry the ray
    // hit) rather than via the pick result, since nothing maps a picked
    // skinned-mesh part back to its Enemy instance.
    const worldHitDist = hit?.hit ? hit.distance : BULLET_RANGE;
    const target = this.findGunTarget(aimOrigin, direction, worldHitDist);
    // Hitscan, like Garry's Mod: the hit lands the instant you fire; the
    // tracer below is just the visual flying to the same point.
    if (target) this.applyGunDamage(target.enemy, damage, weapon);
    const endPoint = target ? aimOrigin.add(direction.scale(target.distance)) : (hit?.pickedPoint ?? aimOrigin.add(direction.scale(BULLET_RANGE)));
    const bulletDirection = endPoint.subtract(origin).normalize();
    const distance = Vector3.Distance(origin, endPoint);

    const core = MeshBuilder.CreateSphere("bulletCore", { diameter: BULLET_CORE_DIAMETER }, this.scene);
    core.position = origin.clone();
    core.isPickable = false;
    core.material = this.effectMaterial("bulletCoreMat", (m) => (m.emissiveColor = new Color3(1, 0.98, 0.85)));

    const streak = MeshBuilder.CreateCylinder("bulletStreak", { height: BULLET_STREAK_LENGTH, diameter: BULLET_STREAK_DIAMETER }, this.scene);
    orientAlongDirection(streak, bulletDirection);
    streak.isPickable = false;
    streak.material = this.effectMaterial("bulletStreakMat", (m) => {
      m.emissiveColor = new Color3(1, 0.82, 0.4);
      m.alpha = 0.75;
    });

    this.activeBullets.push({
      core,
      streak,
      direction: bulletDirection.clone(),
      start: origin.clone(),
      end: endPoint,
      elapsed: 0,
      duration: Math.max(0.02, distance / BULLET_SPEED),
      willHit: !!hit?.hit || !!target,
      target: null, // damage was already applied at fire time (hitscan)
      damage,
      weapon,
    });
  }

  /**
   * Where the crosshair is pointing: a ray from the camera's position
   * along its look direction. Derived from alpha/beta/radius rather than
   * camera.position, which Babylon only refreshes during render (see
   * fireGun's own note).
   */
  getAimRay(): { origin: Vector3; direction: Vector3 } {
    const alpha = this.camera.alpha;
    const beta = this.camera.beta;
    const direction = new Vector3(-Math.cos(alpha) * Math.sin(beta), -Math.cos(beta), -Math.sin(alpha) * Math.sin(beta));
    const target = this.camera.target instanceof Vector3 ? this.camera.target : this.mesh.position;
    // (The crosshair's own line — but taken up just behind him, not back at the camera: with the camera pressed to a wall behind him,
    // the line from there met that wall first, and every spell and staff shot went back into it.)
    const origin = target.subtract(direction.scale(Math.min(this.camera.radius, 0.6)));
    return { origin, direction };
  }

  /** The auto-lock, on or off (the settings' choice — on by default). */
  autoAim = true;
  /** Foes within AUTO_LOCK_RADIUS of him, and when each came near (performance.now ms) — the first to come is the one a swing turns to. */
  private nearSince = new Map<Combatant, number>();

  /** Keeps nearSince up to date (each frame): who's come within reach of the auto-lock, and since when. */
  private trackNearFoes() {
    const enemies = this.getEnemies?.();
    if (!enemies) return;
    const p = this.mesh.position;
    const now = performance.now();
    for (const e of enemies) {
      if (e.isDead() || !e.isEnemy) continue;
      const d = Vector3.Distance(e.getPosition(), p);
      if (d <= AUTO_LOCK_RADIUS) {
        if (!this.nearSince.has(e)) this.nearSince.set(e, now);
      } else if (d > AUTO_LOCK_RADIUS + 0.6) this.nearSince.delete(e);
    }
    for (const e of this.nearSince.keys()) if (e.isDead()) this.nearSince.delete(e);
  }

  /** A swing's auto-lock: null if a foe's already in the swing's cone (`facing`) — else the first foe to have come near, or null. */
  private autoLockTarget(facing: number): Combatant | null {
    this.trackNearFoes();
    const enemies = this.getEnemies?.() ?? [];
    const p = this.mesh.position;
    const cfg = COMBAT_CONFIG.player;
    const reach = weaponReach(this.equippedWeapon?.kind ?? null, cfg.meleeRadius) + ENEMY_BODY_RADIUS;
    for (const e of enemies) {
      if (e.isDead() || !e.isEnemy) continue;
      const to = bodyAt(e, p, new Vector3(Math.sin(facing), 0, Math.cos(facing)), 2.4).subtract(p);
      const d = Math.hypot(to.x, to.z);
      if (d > reach) continue;
      const off = Math.abs(Math.atan2(Math.sin(Math.atan2(to.x, to.z) - facing), Math.cos(Math.atan2(to.x, to.z) - facing)));
      if (off <= cfg.attackArcHalfAngle) return null; // (one's in the cone: the swing goes as it is)
    }
    let first: Combatant | null = null;
    let since = Infinity;
    for (const [e, t] of this.nearSince) if (!e.isDead() && t < since && Vector3.Distance(e.getPosition(), p) <= AUTO_LOCK_RADIUS + 0.6) [first, since] = [e, t];
    return first;
  }

  /** Whether he's firing his magic this frame (a press of its attack or one of its abilities) — when the auto-lock aims it. */
  private firingMagic(): boolean {
    return (
      this.attackHeld ||
      !!this.keys["f"] ||
      !!this.keys["q"] ||
      !!this.keys["e"] ||
      !!this.keys["r"] ||
      this.aimHeld ||
      this.virtualBeam ||
      this.virtualAbility3 ||
      ["f", "q", "e"].some((k) => this.frameTaps.has(k))
    );
  }

  /**
   * The auto-lock for what's shot (a spell, a staff's shot): with `firing` and a foe within AUTO_AIM_ANGLE of the crosshair's line (the
   * one nearest its middle), the shot goes at him — and the view eases round onto him, the crosshair with it (see applyLook). Else
   * the crosshair's own line.
   */
  private assistedAim(aim: { origin: Vector3; direction: Vector3 }, firing: boolean): { origin: Vector3; direction: Vector3 } {
    if (!this.autoAim || !firing || this.lockedTarget) return aim;
    const enemies = this.getEnemies?.();
    if (!enemies) return aim;
    let best: Vector3 | null = null;
    let bestAngle = AUTO_AIM_ANGLE;
    for (const e of enemies) {
      if (e.isDead() || !e.isEnemy) continue;
      const chest = e.getPosition().add(new Vector3(0, CHEST_HEIGHT * (e.sizeScale ?? 1), 0)); // (the chest — a giant's that much higher)
      const to = chest.subtract(aim.origin);
      const d = to.length();
      if (d < 1 || d > AUTO_AIM_RANGE) continue;
      const angle = Math.acos(Math.max(-1, Math.min(1, Vector3.Dot(to.scale(1 / d), aim.direction))));
      if (angle < bestAngle) [best, bestAngle] = [chest, angle];
    }
    if (!best) return aim;
    const direction = best.subtract(aim.origin).normalize();
    // The view onto him, eased: what's left to turn (across and down) goes in to be turned through smoothly.
    const wantAlpha = Math.atan2(-direction.z, -direction.x);
    const wantBeta = Math.acos(Math.max(-1, Math.min(1, -direction.y)));
    this.lookPending.x = Math.atan2(Math.sin(wantAlpha - this.camera.alpha), Math.cos(wantAlpha - this.camera.alpha));
    this.lookPending.y = wantBeta - this.camera.beta;
    return { origin: aim.origin, direction };
  }

  /** True if the crosshair ray passes through this combatant's body (same body model as gun targeting, slightly more forgiving), within `maxDistance`. */
  isAimingAt(target: Combatant, maxDistance: number): boolean {
    const { origin, direction } = this.getAimRay();
    const center = target.getPosition().add(new Vector3(0, 1.0, 0));
    const along = Vector3.Dot(center.subtract(origin), direction);
    if (along < 0 || along > maxDistance) return false;
    const closest = origin.add(direction.scale(along));
    return Math.hypot(closest.x - center.x, closest.z - center.z) <= 0.7 && Math.abs(closest.y - center.y) <= 1.0;
  }

  /** The nearest live enemy the aim ray passes through (treating each as a vertical body ~0.45 units in radius, chest-height centered), no farther than `maxDistance` along the ray. */
  private findGunTarget(origin: Vector3, direction: Vector3, maxDistance: number): { enemy: Combatant; distance: number } | null {
    if (!this.getEnemies) return null;
    const BODY_RADIUS = 0.45;
    const BODY_CENTER_HEIGHT = 1.0;
    let best: { enemy: Combatant; distance: number } | null = null;
    for (const enemy of this.getEnemies()) {
      if (enemy.isDead()) continue;
      const size = enemy.sizeScale ?? 1; // (a giant's chest is that much higher, its body that much bigger)
      const center = enemy.getPosition().add(new Vector3(0, BODY_CENTER_HEIGHT * size, 0));
      const along = Vector3.Dot(center.subtract(origin), direction);
      if (along < 0 || along > maxDistance + BODY_RADIUS) continue;
      const closest = origin.add(direction.scale(along));
      // Horizontal miss distance against the body radius, vertical against roughly head-to-knee height.
      const dx = closest.x - center.x;
      const dz = closest.z - center.z;
      if (Math.hypot(dx, dz) > BODY_RADIUS * size || Math.abs(closest.y - center.y) > 0.9 * size) continue;
      if (!best || along < best.distance) best = { enemy, distance: along };
    }
    return best;
  }

  private applyGunDamage(target: Combatant, damage: number, weapon: WeaponKind) {
    if (!this.combatManager || this.disposedFlag) return;
    const attackInstanceId = this.combatManager.beginAttackInstance();
    try {
      this.combatManager.applyDamage(this, target, damage, attackInstanceId, weapon);
    } finally {
      this.combatManager.endAttackInstance(attackInstanceId);
    }
  }

  /** Advances every in-flight bullet; disposes it and spawns a hit spark on arrival. Called every frame from update(). */
  private updateBullets(dt: number) {
    if (this.activeBullets.length === 0) return;
    const stillFlying: ActiveBullet[] = [];

    for (const bullet of this.activeBullets) {
      bullet.elapsed += dt;
      const t = Math.min(1, bullet.elapsed / bullet.duration);
      const pos = Vector3.Lerp(bullet.start, bullet.end, t);
      bullet.core.position = pos;
      bullet.streak.position = pos.subtract(bullet.direction.scale(BULLET_STREAK_LENGTH / 2));

      if (t >= 1) {
        bullet.core.dispose();
        bullet.streak.dispose();
        if (bullet.willHit) this.spawnHitSpark(bullet.end);
        if (bullet.target) this.applyGunDamage(bullet.target, bullet.damage, bullet.weapon);
      } else {
        stillFlying.push(bullet);
      }
    }

    this.activeBullets = stillFlying;
  }

  private spawnHitSpark(position: Vector3) {
    const spark = MeshBuilder.CreateSphere("hitSpark", { diameter: 0.12 }, this.scene);
    spark.position = position;
    spark.isPickable = false;
    spark.material = this.effectMaterial("hitSparkMat", (m) => (m.emissiveColor = new Color3(1, 0.95, 0.7)));
    setTimeout(() => spark.dispose(), MUZZLE_FLASH_LIFETIME * 2 * 1000);
  }

  /** Ejects a small brass shell casing sideways from the gun — real gravity, real tumbling rotation, lands on the actual terrain height under it. */
  private spawnShellCasing(origin: Vector3, right: Vector3, forward: Vector3) {
    const shell = MeshBuilder.CreateCylinder("shell", { height: 0.09, diameter: 0.035 }, this.scene);
    shell.position = origin.clone();
    shell.rotation.x = Math.PI / 2; // lying on its side, like a real casing in flight
    // A quick second shot fires from this same muzzle point before the
    // previous shell has fallen clear — without this, that second shot's
    // raycast could self-hit the still-airborne casing from the first.
    shell.isPickable = false;

    shell.material = this.effectMaterial("shellMat", (m) => {
      m.diffuseColor = new Color3(0.72, 0.58, 0.24);
      m.emissiveColor = new Color3(0.18, 0.14, 0.05);
      m.specularColor = new Color3(0.4, 0.35, 0.2);
    });

    const jitter = (Math.random() - 0.5) * 0.6;
    const velocity = right
      .scale(SHELL_EJECT_SPEED + jitter)
      .add(new Vector3(0, SHELL_EJECT_UP_SPEED, 0))
      .add(forward.scale(-0.5 - Math.random() * 0.4)); // kicks slightly backward, away from the direction fired

    this.activeShells.push({
      mesh: shell,
      velocity,
      angularVelocity: new Vector3(8 + Math.random() * 10, 6 + Math.random() * 8, 8 + Math.random() * 10),
      landed: false,
      ageSinceLanded: 0,
    });
  }

  /** Falls each ejected shell under gravity, tumbles it, settles it on the ground, and cleans it up after a couple of seconds. Called every frame from update(). */
  private updateShells(dt: number) {
    if (this.activeShells.length === 0) return;
    const stillActive: ActiveShell[] = [];

    for (const shell of this.activeShells) {
      if (!shell.landed) {
        shell.velocity.y += SHELL_GRAVITY * dt;
        shell.mesh.position.addInPlace(shell.velocity.scale(dt));
        shell.mesh.rotation.x += shell.angularVelocity.x * dt;
        shell.mesh.rotation.y += shell.angularVelocity.y * dt;
        shell.mesh.rotation.z += shell.angularVelocity.z * dt;

        const groundY = sampleTerrainHeight(shell.mesh.position.x, shell.mesh.position.z);
        if (shell.mesh.position.y <= groundY + SHELL_GROUND_CLEARANCE) {
          shell.mesh.position.y = groundY + SHELL_GROUND_CLEARANCE;
          shell.landed = true;
          shell.velocity.setAll(0);
        }
      } else {
        shell.ageSinceLanded += dt;
        if (shell.ageSinceLanded >= SHELL_LIFETIME_AFTER_LAND) {
          shell.mesh.dispose();
          continue;
        }
      }
      stillActive.push(shell);
    }

    this.activeShells = stillActive;
  }

  /**
   * The camera moving with what he does (the user, 2026-11-27: each swing felt weak, the camera stiff): small eased nudges of its turn
   * (alpha), tilt (beta) and field of view — a swing sweeps the view the way the blade goes and dips it on a chop, the finisher punches
   * it out, a landing gives. Each frame's nudge is taken off again before anything else moves the camera (see update), so they never add
   * up, never fight the mouse, and are gone the moment nothing's asked for.
   */
  private camImpulses: { delay: number; t: number; dur: number; rise: number; alpha: number; beta: number; fov: number }[] = [];
  private camApplied = { alpha: 0, beta: 0, fov: 0 };

  /** A nudge of the view: `alpha`/`beta` (rad), `fov` (rad) at its height — reached in `rise` s, eased away over the rest of `dur`. */
  private cameraImpulse(o: { alpha?: number; beta?: number; fov?: number; delay?: number; dur?: number; rise?: number }) {
    if (this.camImpulses.length > 8) this.camImpulses.shift();
    this.camImpulses.push({ delay: o.delay ?? 0, t: 0, dur: o.dur ?? 0.32, rise: o.rise ?? 0.06, alpha: o.alpha ?? 0, beta: o.beta ?? 0, fov: o.fov ?? 0 });
  }

  /** Last frame's nudge taken off the camera (first thing each frame). */
  private undoCameraImpulse() {
    const a = this.camApplied;
    if (a.alpha || a.beta || a.fov) {
      this.camera.alpha -= a.alpha;
      this.camera.beta -= a.beta;
      this.camera.fov -= a.fov;
      a.alpha = a.beta = a.fov = 0;
    }
  }

  /** This frame's nudge laid on (last thing each frame, behind him only). */
  private applyCameraImpulse(dt: number, allowed: boolean) {
    let alpha = 0;
    let beta = 0;
    let fov = 0;
    for (let i = this.camImpulses.length - 1; i >= 0; i--) {
      const m = this.camImpulses[i];
      if (m.delay > 0) {
        m.delay -= dt;
        continue;
      }
      m.t += dt;
      if (m.t >= m.dur) {
        this.camImpulses.splice(i, 1);
        continue;
      }
      // (Up to its height quickly and smoothly, then easing away.)
      // (Eased in and out both ways — a slow swell and a slow settle, nothing snapping: the camera loose, not jerked.)
      const k = m.t < m.rise ? 0.5 - 0.5 * Math.cos((m.t / m.rise) * Math.PI) : 0.5 + 0.5 * Math.cos(((m.t - m.rise) / (m.dur - m.rise)) * Math.PI);
      alpha += m.alpha * k;
      beta += m.beta * k;
      fov += m.fov * k;
    }
    if (!allowed) {
      this.camImpulses.length = 0;
      return;
    }
    // (The tilt kept inside the camera's own limits — clamped there, it would have drifted when taken off again.)
    const lo = this.camera.lowerBetaLimit ?? 0.01;
    const hi = this.camera.upperBetaLimit ?? Math.PI - 0.01;
    const b = Math.max(lo, Math.min(hi, this.camera.beta + beta)) - this.camera.beta;
    this.camera.alpha += alpha;
    this.camera.beta += b;
    this.camera.fov += fov;
    this.camApplied.alpha = alpha;
    this.camApplied.beta = b;
    this.camApplied.fov = fov;
  }

  /** The view's jolt (see shake): how strong (m) at its start, and how long it has left of how long. */
  private shakeStrength = 0;
  private shakeLeft = 0;
  private shakeSeconds = 1;

  /** Jolts the view — a heavy spell going, a blast near — `strength` (m), fading out over `seconds`. A weaker jolt meanwhile is lost in it. */
  shake(strength: number, seconds: number) {
    const now = this.shakeLeft > 0 ? this.shakeStrength * (this.shakeLeft / this.shakeSeconds) : 0;
    if (strength < now) return;
    this.shakeStrength = strength;
    this.shakeLeft = this.shakeSeconds = Math.max(0.01, seconds);
  }

  private updateShake(dt: number) {
    if (this.shakeLeft <= 0) return;
    this.shakeLeft -= dt;
    const s = this.shakeLeft > 0 ? this.shakeStrength * (this.shakeLeft / this.shakeSeconds) : 0;
    this.camera.targetScreenOffset.set((Math.random() * 2 - 1) * s, (Math.random() * 2 - 1) * s);
  }

  update(dt: number) {
    this.lastDt = dt;
    this.tickGameTimers(dt);
    this.undoCameraImpulse();
    this.applyLook(dt);
    if (this.autoAim) this.trackNearFoes();
    if (this.comboShield.hp > 0) {
      this.comboShield.left -= dt;
      if (this.comboShield.left <= 0 || this.isDead()) this.comboShield.hp = 0;
    }
    this.updateComboAura(dt);
    this.updateShake(dt);
    this.updateWeaponTween(dt);
    this.updateSlashes(dt);
    if (this.healFx) {
      const at = this.mesh.position;
      this.healFx.update(dt, new Vector3(at.x, at.y - GROUND_OFFSET, at.z));
    }
    if (this.hazeBlessing > 0) this.hazeBlessing -= dt;
    this.tickRegen(dt);
    this.bursts?.update(dt);
    // (Rolling: a faint rush of air streaming off him.)
    // (Only through the roll's rush itself — its first half, the user 2026-11-28: it trailed on too long — gone as he comes up.)
    const fw = this.footwork;
    const rolling = fw?.kind === "roll" && (fw.from + fw.elapsed * fw.pace - fw.from) / Math.max(0.01, fw.until - fw.from) < 0.5;
    if (rolling) this.rollWind ??= new RollWindFx(this.scene);
    this.rollWind?.update(dt, rolling, this.mesh.position.subtract(new Vector3(0, GROUND_OFFSET, 0)), this.velocity);
    this.impactWave?.update(dt);
    this.nextFrames.shift()?.();
    this.rupture?.update(dt);
    // Last frame's ground pull-in is undone first, so zooming and aiming
    // work on the camera distance the player actually chose.
    this.camera.radius += this.groundPullIn;
    this.groundPullIn = 0;
    const wasFp = this.fpActive;
    this.fpActive = this.firstPerson && !this.cameraOverride && !this.externalControl && !this.deathHandled && this.conversationWeight === 0 && !this.conversationWith && !!this.character;
    if (wasFp && !this.fpActive) {
      // Back behind him: the usual distance, and his head back on.
      this.camera.radius = this.restDistance();
      this.eye = null;
    }
    this.camera.lowerRadiusLimit = this.fpActive ? 0.01 : CAMERA_MIN_RADIUS;
    // (Up close his own arms and weapon are a hand's breadth off: the near clipping plane comes in for them — only then, it costs depth precision far off.)
    this.camera.minZ = this.fpActive ? FP_NEAR : 1;
    // First person sees wide, as GTA's does (80° across the screen); behind him, the usual view.
    if (this.fpActive !== wasFp) {
      this.camera.fovMode = this.fpActive ? Camera.FOVMODE_HORIZONTAL_FIXED : Camera.FOVMODE_VERTICAL_FIXED;
      this.camera.fov = this.fpActive ? FP_FOV : TP_FOV;
    }
    // A touch of speed in the view: wider as he sprints, back as he slows (2026-11-26 — the modern feel); the pulse fading.
    this.motionPulse = Math.max(0, this.motionPulse - dt * 3.2);
    if (this.leaping && this.sprintSlamBlow) this.motionPulse = Math.max(this.motionPulse, 1); // (the leap's flight blurred as a sprint is — the user, 2026-11-28)
    if (!this.fpActive && !this.cameraOverride && !this.externalControl) {
      const sprintShare = Math.max(0, Math.min(1, (this.getSpeed() - MOVE_SPEED * 1.15) / (MOVE_SPEED * (SPRINT_MULTIPLIER - 1.15))));
      const wantFov = TP_FOV + 0.055 * sprintShare; // (was 0.075, then 0.04; 0.055 since 2026-11-27 — the camera more alive)
      if (Math.abs(wantFov - this.camera.fov) > 1e-4) this.camera.fov += (wantFov - this.camera.fov) * Math.min(1, dt * 4);
    }
    this.updateFrame(dt);
    this.updateMagic(dt);
    this.updateDraw(dt);
    if (this.fpActive) {
      this.applyFirstPersonCamera(dt);
      this.camImpulses.length = 0; // (the eye's steady in first person — see applyFirstPersonCamera)
      return;
    }
    if (!this.cameraOverride) {
      this.applyConversationCamera(dt);
      this.applyFinishCam();
      this.applyCameraGroundClamp();
      this.applyCameraCityClamp();
      this.applyCameraWallClamp(dt);
      // A blow landing: the camera pushed in a touch and easing back (undone next frame with the ground's pull-in).
      if (this.swingKick > 0.005) {
        this.camera.radius -= this.swingKick;
        this.groundPullIn += this.swingKick;
        this.swingKick *= Math.max(0, 1 - dt * 5); // (easing back softly)
      }
    }
    this.applyCameraImpulse(dt, !this.fpActive && !this.cameraOverride && !this.externalControl && this.conversationWeight === 0);
  }

  /**
   * First person (a Skyrim / Call of Duty view): the camera at his eyes, a hand's breadth in front of his face, looking wherever the
   * mouse turns it — his body below him (his arms, his weapon, his legs when he looks down), his head shrunk away so the view isn't
   * inside it (see hideHead). His body always faces where he looks (see updateFrame's strafing).
   */
  private applyFirstPersonCamera(dt: number) {
    const a = this.camera.alpha;
    const forward = new Vector3(-Math.cos(a), 0, -Math.sin(a));
    const body = this.mesh.position;
    // Steady, as Skyrim's is: the eye rides with his body, not his head — the clips' bob and sway (a stride, a swing) left out, so the
    // view, the crosshair and the cones on the ground hold still. Only how high his head sits (standing, crouched, landing) and how far
    // it leans out ahead of him (a run bends him forward) are followed — slowly — so the eye always stays in front of his face.
    const head = this.character?.getBoneNode("mixamorig:Head");
    let rise = FP_EYE_HEIGHT;
    let lean = 0;
    if (head) {
      head.computeWorldMatrix(true);
      const h = head.getAbsolutePosition();
      rise = h.y - body.y;
      lean = Math.max(0, (h.x - body.x) * forward.x + (h.z - body.z) * forward.z);
    }
    const ease = Math.min(1, dt * 5);
    this.eyeRise = this.eye ? this.eyeRise + (rise - this.eyeRise) * ease : rise;
    this.eyeLean = this.eye ? this.eyeLean + (lean - this.eyeLean) * ease : lean;
    const reach = FP_EYE_FORWARD + Math.max(this.eyeLean, lean * 0.85); // (never behind where his face is now)
    // (Where he'll be this frame — the body's moved on since last frame's pose.)
    const x = body.x + this.velocity.x * dt + forward.x * reach;
    const z = body.z + this.velocity.z * dt + forward.z * reach;
    this.eye ??= new Vector3();
    this.eye.set(x, body.y + this.eyeRise + FP_EYE_RAISE, z);
    this.camera.radius = 0.02;
    this.camera.setTarget(this.eye, false, false, true);
  }
  private eyeRise = 0;
  private eyeLean = 0;

  // ---------- First person: the weapon in view (as Skyrim's) ----------

  /** The weapon in view hangs off this, which rides with the camera. */
  private viewNode: TransformNode | null = null;
  /** Whether the weapon's in view now (off his hand), and his body hidden for it. */
  private viewHeld = false;
  private viewClock = 0;

  /**
   * In first person a staff is held in view rather than in his hand — low on the right, steady, swaying a little as he walks — and
   * raised forward as it fires (its spell still comes from its crown); his body's hidden meanwhile (his clips hold it up in front of his
   * face). Blades, axes and hammers stay in his own hand, his body shown: his own swing, with his arms and his reach, as GTA's first
   * person shows it. Run after the clips have posed him, every frame.
   */
  private holdViewWeapon() {
    const w = this.equippedWeapon;
    const want = this.fpActive && !!w && isStaff(w.kind) && !!this.character;
    if (want !== this.viewHeld) {
      this.viewHeld = want;
      this.setBodyShown(!want);
      if (!want && w) {
        // Back into his hand, as it's first held (a fresh copy: its grip, turn and offset set as on equipping).
        const kind = w.kind;
        this.equippedWeapon?.dispose();
        this.equippedWeapon = null;
        this.equipWeapon(kind);
        return;
      }
    }
    if (!want || !w) return;
    if (!this.viewNode) {
      this.viewNode = new TransformNode("view-weapon", this.scene);
      this.viewNode.parent = this.camera;
    }
    if (w.root.parent !== this.viewNode) {
      // As big in view as it is in his hand (whatever scale his model's bones carry).
      w.root.computeWorldMatrix(true);
      const size = Math.abs(w.root.absoluteScaling.y) * VIEW_WEAPON_SCALE;
      w.root.parent = this.viewNode;
      w.root.scaling.setAll(size);
    }
    const dt = this.lastDt || 0.016;
    this.viewClock += dt;
    // His stride, felt: a little bob and sway in time with it.
    const pace = Math.min(1, Math.hypot(this.velocity.x, this.velocity.z) / 6);
    const step = this.viewClock * (5 + pace * 5);
    // Raised to fire: forward and up toward the crosshair.
    this.viewRaise += ((this.staffRaised ? 1 : 0) - this.viewRaise) * Math.min(1, dt * 10);
    const pos = VIEW_STAFF_AT.add(new Vector3(-0.04, 0.07, 0.1).scale(this.viewRaise));
    pos.x += Math.sin(step) * 0.014 * pace;
    pos.y += Math.sin(step * 2) * 0.012 * pace;
    this.viewNode.position.copyFrom(pos);
    this.viewNode.rotation.set(0, 0, 0);
    w.root.position.setAll(0);
    w.root.rotationQuaternion = Quaternion.RotationYawPitchRoll(0, VIEW_STAFF_PITCH + 0.3 * this.viewRaise, VIEW_STAFF_ROLL);
  }
  private viewRaise = 0;

  /** His body shown or hidden (in first person, with a weapon held in view) — its shadow stays. */
  private setBodyShown(shown: boolean) {
    for (const m of this.character?.root.getChildMeshes(false) ?? []) m.isVisible = shown;
  }

  /** In first person his head is shrunk to nothing (after the clips have posed it): the view would be inside it. Put back otherwise. */
  private hideHead() {
    const want = this.fpActive ? (this.character?.getBoneNode("mixamorig:Head") ?? null) : null;
    if (this.hiddenHead && this.hiddenHead !== want) {
      this.hiddenHead.scaling.setAll(1);
      this.hiddenHead = null;
    }
    if (want) {
      want.scaling.setAll(0.001);
      this.hiddenHead = want;
    }
  }

  /** Each swing indicator's own shape (reach 1 m, flat), and where it was last fitted to the ground. */
  private swingConeFits = new Map<Mesh, { shape: Float32Array; x: number; z: number; yaw: number; reach: number }>();

  /** Whether the combo's fourth swing (the one that hits all round him) is next, or under way. */
  private get finisherUp(): boolean {
    const last = PlayerController.MELEE_CHAIN.length - 1;
    if (this.comboLength() <= last || !this.equippedWeapon) return false; // (punches have no combo)
    return (this.meleeSwingRemaining > 0 && this.meleeSwingIndex === last) || (this.meleeSwingRemaining <= 0 && this.comboWindowTimer > 0 && this.comboNextHitIndex === last);
  }
  /** How much further the fourth swing reaches than the others — all round him. */
  private static readonly FINISHER_REACH = 1.2;

  /** Lays the swing cone over the ground in front of Clipper: turned to `yaw`, `reach` metres long, each vertex 0.12 m above the ground there. */
  private fitSwingCone(cone: Mesh, yaw: number, reach: number, width = reach, length = reach) {
    const p = this.mesh.position;
    let f = this.swingConeFits.get(cone);
    if (!f) {
      f = { shape: new Float32Array(cone.getVerticesData(VertexBuffer.PositionKind)!), x: NaN, z: NaN, yaw: NaN, reach: NaN };
      this.swingConeFits.set(cone, f);
    }
    if (Math.abs(p.x - f.x) < 0.05 && Math.abs(p.z - f.z) < 0.05 && Math.abs(yaw - f.yaw) < 0.01 && reach === f.reach) {
      cone.position.y = sampleGroundHeight(p.x, p.z);
      return;
    }
    Object.assign(f, { x: p.x, z: p.z, yaw, reach });
    const shape = f.shape;
    const out = new Float32Array(shape.length);
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    const baseY = sampleGroundHeight(p.x, p.z);
    for (let i = 0; i < shape.length; i += 3) {
      const lx = shape[i] * width;
      const lz = shape[i + 2] * length;
      const wx = lx * cos + lz * sin;
      const wz = -lx * sin + lz * cos;
      out[i] = wx;
      out[i + 1] = sampleGroundHeight(p.x + wx, p.z + wz) - baseY + 0.12;
      out[i + 2] = wz;
    }
    cone.position.set(p.x, baseY, p.z);
    cone.rotation.y = 0;
    cone.scaling.setAll(1);
    cone.updateVerticesData(VertexBuffer.PositionKind, out);
    cone.refreshBoundingInfo();
  }

  /** Who the player is talking to (where they stand), and how far in the camera has come (0 = the usual camera, 1 = on them). */
  private conversationWith: Vector3 | null = null;
  private conversationWeight = 0;
  /** The camera as the player had it when the conversation began — it goes back there afterwards. */
  private conversationHome: { alpha: number; beta: number; radius: number } | null = null;

  /** Talking to someone standing at `at` (null: the conversation's over). The camera eases in on them, and Clipper turns to face them. */
  setConversationPartner(at: Vector3 | null) {
    if (at && !this.conversationWith) {
      this.conversationHome = { alpha: this.camera.alpha, beta: this.camera.beta, radius: this.camera.radius };
      this.conversationFrom = this.getPosition().clone();
    }
    if (!at) this.conversationFrom = null;
    this.conversationWith = at ? at.clone() : null;
    if (at) {
      const p = this.getPosition();
      this.facingYaw = Math.atan2(at.x - p.x, at.z - p.z);
    }
  }

  /**
   * In a conversation: over Clipper's shoulder onto whoever he's talking to, a little closer than usual — panned and zoomed in over
   * most of a second, and back out the same way to where the player had the camera.
   */
  private applyConversationCamera(dt: number) {
    const goal = this.conversationWith ? 1 : 0;
    const step = dt / 0.75;
    // (Already there: left alone — it used to step back down every other frame, and the camera shook with it.)
    if (goal > this.conversationWeight) this.conversationWeight = Math.min(goal, this.conversationWeight + step);
    else if (goal < this.conversationWeight) this.conversationWeight = Math.max(goal, this.conversationWeight - step);
    const w = this.conversationWeight;
    if (w <= 0) {
      if (this.conversationHome && !this.conversationWith) this.conversationHome = null;
      return;
    }
    const home = this.conversationHome;
    const other = this.conversationWith ?? this.lastConversationWith;
    if (!home || !other) return;
    this.lastConversationWith = other;
    const k = w * w * (3 - 2 * w);
    // Where he stood as it began — standing up against them, the body is nudged a few millimetres back and forth every frame, and
    // the camera followed every nudge (the shaking in conversations).
    const me = this.conversationFrom ?? this.getPosition();
    const dx = me.x - other.x;
    const dz = me.z - other.z;
    const apart = Math.max(0.5, Math.hypot(dx, dz));
    // Looking at a point most of the way from Clipper to them, at face height; from behind Clipper, a little off to his side.
    const ground = sampleGroundHeight(other.x, other.z);
    const look = new Vector3(me.x + (other.x - me.x) * 0.7, Math.max(ground, me.y - GROUND_OFFSET) + 1.5, me.z + (other.z - me.z) * 0.7);
    const alpha = Math.atan2(dz, dx) + 0.42;
    const radius = apart * 0.7 + 2.6;
    const da = Math.atan2(Math.sin(alpha - home.alpha), Math.cos(alpha - home.alpha));
    this.camera.alpha = home.alpha + da * k;
    this.camera.beta = home.beta + (1.38 - home.beta) * k;
    this.camera.radius = home.radius + (radius - home.radius) * k;
    const target = this.camera.target.clone();
    this.camera.setTarget(Vector3.Lerp(target, look, k), false, false, true);
  }
  /**
   * The finisher camera (2026-11-29, the user: Smash Bros' finish zoom, moved like Mortal Kombat's fatality camera). When a finisher's
   * blow lands (the combo's 4th swing, the air slam, the sprint leap), time all but stops for a moment and the camera cuts in close and
   * low from the side, a white flash and the edges darkened round it; it sweeps slowly round the two of them through the slow motion, then
   * time picks up and the camera eases back to where it was. Real time drives it (performance.now), not the slowed dt.
   */
  private startFinishCam(victim: Vector3, lead: number, from?: Vector3) {
    const now = performance.now() / 1000;
    if (lead <= PlayerController.SLOW_END + 0.02) return; // (too late for it: it ends before the blow lands)
    if (this.finishCam || now - this.lastFinishCam < PlayerController.FINISH_CAM_COOLDOWN) return;
    if (this.fpActive || this.cameraOverride || this.externalControl || this.deathHandled || this.conversationWeight > 0) return;
    const me = from ?? this.getPosition();
    const dx = victim.x - me.x;
    const dz = victim.z - me.z;
    const apart = Math.hypot(dx, dz);
    const line = apart > 0.05 ? Math.atan2(dz, dx) : this.camera.alpha + Math.PI;
    // From his side of the line, a three-quarter view from behind him (whichever side the camera's on already).
    const offA = Math.atan2(Math.sin(this.camera.alpha - line), Math.cos(this.camera.alpha - line));
    const side = offA >= 0 ? 1 : -1;
    const ground = sampleGroundHeight(me.x, me.z);
    const feet = from ? ground : Math.max(ground, me.y - GROUND_OFFSET);
    const mid = Math.min(apart, 3) * (from ? 0.15 : 0.45); // (a landing spot: kept near him, or he's at the frame's edge in the air)
    this.finishCam = {
      t0: now,
      lead,
      toBlow: lead, // (game seconds to the blow — counted down in tickGameTimers, slowed with the world)
      endAt: null, // (real time it let go, just before the blow)
      span: PlayerController.FINISH_IN + (lead - PlayerController.SLOW_END) / PlayerController.SLOW_SCALE, // (about how long it's in, real seconds)
      home: { alpha: this.camera.alpha, beta: this.camera.beta, radius: this.camera.radius + this.groundPullIn }, // (the distance he chose, before this frame's pull-ins)
      focus: new Vector3(me.x + Math.cos(line) * mid, feet + 1.05, me.z + Math.sin(line) * mid),
      alpha: line + side * (Math.PI / 2 + 0.55),
      sweep: -side * 0.6,
      radius: Math.max(2.4, Math.min(apart, 3) * 0.6 + 2.1) * 1.15, // (a touch further out since 2026-11-29b)
    };
    this.lastFinishCam = now;
    this.motionPulse = Math.max(this.motionPulse, 1);
  }
  /**
   * Every finisher swing (2026-11-29, the user: on every one, not only when it hits, and a beat earlier — just before the blow lands):
   * the camera cuts in FINISH_LEAD (game s) before its blow and the wind-up plays in slow motion, over just before the blow lands.
   */
  private queueFinishCam(toBlow: number, leadWanted = PlayerController.FINISH_LEAD, at?: Vector3) {
    const lead = Math.min(leadWanted, toBlow);
    // (On the game's clock, as the blow's own damage is: it lands exactly on the blow.)
    this.afterGame(toBlow - lead, () => {
      if (this.disposedFlag || this.meleeSwingRemaining <= 0 || this.blockPhase === "raise" || this.blockPhase === "hold") return;
      this.startFinishCam(this.finishAim(at), lead, at);
    });
  }

  /** Who the finisher's for: the nearest foe close in front of him, or (none) a point a stride ahead of him. */
  private finishAim(from?: Vector3): Vector3 {
    const me = from ?? this.getPosition();
    const yaw = this.meleeLockedFacing ?? this.facingYaw;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    let best: Vector3 | null = null;
    let bestD = 4.5;
    for (const e of this.getEnemies?.() ?? []) {
      if (e.isDead()) continue;
      const q = e.getPosition();
      const dx = q.x - me.x;
      const dz = q.z - me.z;
      const d = Math.hypot(dx, dz);
      if (d < bestD && dx * fx + dz * fz > -0.3 * d) {
        bestD = d;
        best = q;
      }
    }
    return best ?? new Vector3(me.x + fx * 1.6, me.y, me.z + fz * 1.6);
  }
  private finishCam: { t0: number; lead: number; toBlow: number; endAt: number | null; span: number; home: { alpha: number; beta: number; radius: number }; focus: Vector3; alpha: number; sweep: number; radius: number } | null = null;
  private lastFinishCam = -99;
  /** Timers on the game's clock (slowed with it — a finisher's slow motion before its blow holds its damage back with the blade). */
  private gameTimers: { left: number; fn: () => void }[] = [];
  private afterGame(seconds: number, fn: () => void) {
    if (seconds <= 0) fn();
    else this.gameTimers.push({ left: seconds, fn });
  }
  private tickGameTimers(dt: number) {
    const f = this.finishCam;
    if (f) {
      const was = f.toBlow;
      f.toBlow -= dt;
      if (f.endAt === null && f.toBlow <= PlayerController.SLOW_END) f.endAt = performance.now() / 1000;
      if (was > 0 && f.toBlow <= 0) this.finishFlashAt = performance.now() / 1000; // (the white flash on the blow, at full speed again)
    }
    if (this.gameTimers.length === 0) return;
    const due: (() => void)[] = [];
    this.gameTimers = this.gameTimers.filter((t) => {
      t.left -= dt;
      if (t.left > 0) return true;
      due.push(t.fn);
      return false;
    });
    for (const fn of due) fn();
  }
  private finishOverlay: HTMLDivElement | null = null;
  private finishFlashAt = -99;
  private static readonly FINISH_CAM_COOLDOWN = 1.2; // (only so two finishers' blows can't stack one on the other)
  /** How long before the blow the camera starts cutting in (real seconds, at full speed). */
  private static readonly FINISH_LEAD = 0.24;
  /** The same for the jump attacks and the leap — cut in earlier, on the way down (2026-11-29b). */
  private static readonly FINISH_LEAD_AIR = 0.3;
  /**
   * The finisher camera's beats (2026-11-29d, the user: the slow-motion camera over just before the blow lands): cut in (FINISH_IN, real
   * s), the wind-up in slow motion (SLOW_SCALE), then SLOW_END game seconds before the blow time's back to full speed and the camera
   * goes home in FINISH_BACK (real s) — the blow itself lands at full speed, in the usual view, with a white flash.
   */
  private static readonly FINISH_IN = 0.12;
  private static readonly FINISH_BACK = 0.08;
  private static readonly SLOW_SCALE = 0.3;
  private static readonly SLOW_END = 0.1;

  /** How fast the world runs (1 normally): slowed through a finisher's wind-up, back to full speed just before its blow lands. */
  timeScale(): number {
    const f = this.finishCam;
    if (!f || f.endAt !== null) return 1;
    const into = Math.min(1, (f.lead - f.toBlow) / 0.03); // (eased down into it over its first few hundredths)
    return 1 - (1 - PlayerController.SLOW_SCALE) * into;
  }

  private applyFinishCam() {
    const f = this.finishCam;
    const overlay = (this.finishOverlay ??= this.makeFinishOverlay());
    if (!f) {
      // (The blow's white flash, if it came after the camera let go.)
      const flash = Math.max(0, 1 - (performance.now() / 1000 - this.finishFlashAt) / 0.16);
      if (overlay && flash > 0) {
        overlay.style.opacity = String(flash);
        overlay.style.background = `radial-gradient(ellipse at center, rgba(255,255,255,${(flash * 0.55).toFixed(3)}) 0%, rgba(255,255,255,${(flash * 0.25).toFixed(3)}) 35%, rgba(0,0,0,0) 100%)`;
      } else if (overlay && overlay.style.opacity !== "0") overlay.style.opacity = "0";
      return;
    }
    const P = PlayerController;
    const now = performance.now() / 1000;
    const back = f.endAt === null ? 0 : (now - f.endAt) / P.FINISH_BACK;
    if (back >= 1 || this.externalControl || this.deathHandled || this.cameraOverride) {
      this.camera.alpha = f.home.alpha;
      this.camera.beta = f.home.beta;
      this.camera.radius = f.home.radius;
      this.finishCam = null;
      if (overlay) overlay.style.opacity = "0";
      return;
    }
    const ease = (x: number) => x * x * x * (x * (x * 6 - 15) + 10);
    // In fast (eased out), held through the slowed wind-up, home quickly just before the blow.
    const since = now - f.t0;
    const k = (since < P.FINISH_IN ? 1 - Math.pow(1 - since / P.FINISH_IN, 3) : 1) * (1 - ease(Math.min(1, back)));
    const sweepU = Math.min(1, since / f.span);
    const alpha = f.alpha + f.sweep * ease(sweepU);
    const radius = f.radius * (0.86 + 0.2 * sweepU);
    const beta = 1.47 - 0.14 * sweepU; // (low, looking up at them, rising as it swings round)
    const da = Math.atan2(Math.sin(alpha - f.home.alpha), Math.cos(alpha - f.home.alpha));
    this.camera.alpha = f.home.alpha + da * k;
    this.camera.beta = f.home.beta + (beta - f.home.beta) * k;
    this.camera.radius = f.home.radius + (radius - f.home.radius) * k;
    this.camera.setTarget(Vector3.Lerp(this.camera.target.clone(), f.focus, k), false, false, true);
    if (overlay) {
      // The edges held dark through the slow motion (the flash on the blow: see below).
      const flash = Math.max(0, 1 - (now - this.finishFlashAt) / 0.16);
      overlay.style.opacity = String(Math.max(flash, k * 0.9));
      overlay.style.background = `radial-gradient(ellipse at center, rgba(255,255,255,${(flash * 0.55).toFixed(3)}) 0%, rgba(255,255,255,${(flash * 0.25).toFixed(3)}) 35%, rgba(0,0,0,${(k * 0.55).toFixed(3)}) 100%)`;
    }
  }

  private makeFinishOverlay(): HTMLDivElement | null {
    if (typeof document === "undefined") return null;
    const el = document.createElement("div");
    el.style.cssText = "position:fixed;inset:0;pointer-events:none;opacity:0;z-index:5;";
    document.body.appendChild(el);
    return el;
  }
  private lastConversationWith: Vector3 | null = null;
  private conversationFrom: Vector3 | null = null;

  /**
   * In Hashenza the houses have no colliders (see hashenzaSolid): the camera is pulled in along its line to just short of the first
   * wall behind the player, below the roofs — so on the narrow walks it never ends up inside a house.
   */
  private applyCameraCityClamp() {
    const target = this.camera.target;
    if (!nearHashenza(target.x, target.z)) return;
    const sinBeta = Math.sin(this.camera.beta);
    const ox = Math.cos(this.camera.alpha) * sinBeta;
    const oy = Math.cos(this.camera.beta);
    const oz = Math.sin(this.camera.alpha) * sinBeta;
    const desired = this.camera.radius;
    for (let t = 0.8; t < desired; t += 0.35) {
      const roof = hashenzaRoof(target.x + ox * t, target.z + oz * t, 0.3);
      if (roof === null || target.y + oy * t > LAKE_LEVEL + roof) continue;
      const radius = Math.max(CAMERA_GROUND_MIN_RADIUS, t - 0.35);
      this.groundPullIn += desired - radius;
      this.camera.lowerRadiusLimit = Math.min(this.camera.lowerRadiusLimit ?? CAMERA_MIN_RADIUS, radius);
      this.camera.radius = radius;
      return;
    }
  }

  /**
   * Keeps the camera out of houses, walls and rock: anything solid between Clipper and the camera brings it in in front of it — at once
   * as it closes in, easing back out (not snapping) once the way's clear again.
   */
  private wallRayFrame = 0;
  private wallRayHit: number | null | undefined = undefined;

  private applyCameraWallClamp(dt: number) {
    const target = this.camera.target;
    const sinBeta = Math.sin(this.camera.beta);
    const dir = new Vector3(Math.cos(this.camera.alpha) * sinBeta, Math.cos(this.camera.beta), Math.sin(this.camera.alpha) * sinBeta);
    const desired = this.camera.radius;
    if (desired < 0.5) return;
    // (Tested every other frame — the triangles of the walls about him were a twentieth of a phone's frame; between, the last answer.)
    if ((this.wallRayFrame = (this.wallRayFrame + 1) % 2) === 0 || this.wallRayHit === undefined) this.wallRayHit = rayHitDistance(this.scene, target, dir, desired + 0.3, isCameraSolid);
    const hit = this.wallRayHit;
    let needed = hit !== null && hit > 0.25 ? Math.max(0, desired - Math.max(CAMERA_GROUND_MIN_RADIUS, hit - 0.35)) : 0;
    // The land itself between him and the camera (a hillside, the mountain behind him): in front of it, never through it.
    for (let d = 1; !this.inCave && d <= desired; d += 0.75) {
      const x = target.x + dir.x * d;
      const z = target.z + dir.z * d;
      if (target.y + dir.y * d > sampleGroundHeight(x, z) + 0.35) continue;
      needed = Math.max(needed, desired - Math.max(CAMERA_GROUND_MIN_RADIUS, d - 0.6));
      break;
    }
    const beast = this.cameraBlock?.(target, dir, desired) ?? null;
    if (beast !== null) needed = Math.max(needed, desired - Math.max(CAMERA_GROUND_MIN_RADIUS, beast));
    this.wallPull = Math.max(needed, this.wallPull - dt * 6);
    if (this.wallPull <= 0.01) return;
    const radius = Math.max(CAMERA_GROUND_MIN_RADIUS, desired - this.wallPull);
    this.groundPullIn += desired - radius;
    this.camera.lowerRadiusLimit = Math.min(this.camera.lowerRadiusLimit ?? CAMERA_MIN_RADIUS, radius);
    this.camera.radius = radius;
  }
  private wallPull = 0;

  /** How much the ground pushed the camera in this frame (undone at the start of the next). */
  private groundPullIn = 0;
  /** A cutscene is driving the camera — no ground clamp. */
  private cameraOverride = false;

  /** While true (a cutscene), the camera is left entirely to whoever is driving it. */
  setCameraOverride(active: boolean) {
    this.cameraOverride = active;
  }

  /**
   * Keeps the camera above the ground. Swinging it low (looking up) would
   * otherwise sink it into the floor; instead, like GTA, it slides in
   * along its line toward the player, staying just above the ground —
   * so looking up from low down shows the player from near their feet.
   */
  private applyCameraGroundClamp() {
    if (this.inCave) {
      this.applyCameraCaveClamp();
      return;
    }
    const cosBeta = Math.cos(this.camera.beta);
    if (cosBeta >= 0) return; // camera above the look-at point — the ground can't be in the way
    const target = this.camera.target;
    const sinBeta = Math.sin(this.camera.beta);
    const cosAlpha = Math.cos(this.camera.alpha);
    const sinAlpha = Math.sin(this.camera.alpha);
    const desired = this.camera.radius;
    let radius = desired;
    // Twice: the ground height under the pulled-in camera can differ a little from under the far one.
    for (let i = 0; i < 2; i++) {
      const x = target.x + radius * cosAlpha * sinBeta;
      const z = target.z + radius * sinAlpha * sinBeta;
      const minY = sampleTerrainHeight(x, z) + CAMERA_GROUND_CLEARANCE;
      const y = target.y + radius * cosBeta;
      if (y >= minY) break;
      radius = Math.max(CAMERA_GROUND_MIN_RADIUS, (target.y - minY) / -cosBeta);
    }
    if (radius >= desired) return;
    this.groundPullIn = desired - radius;
    this.camera.lowerRadiusLimit = Math.min(CAMERA_MIN_RADIUS, radius); // or Babylon clamps it straight back out
    this.camera.radius = radius;
  }

  /** In the caves the camera stays inside the rock passage: pulled in along its line to just short of the wall or roof behind it. */
  private applyCameraCaveClamp() {
    const rock = getCaveMesh();
    if (!rock) return;
    const target = this.camera.target;
    const sinBeta = Math.sin(this.camera.beta);
    const out = new Vector3(Math.cos(this.camera.alpha) * sinBeta, Math.cos(this.camera.beta), Math.sin(this.camera.alpha) * sinBeta);
    const desired = this.camera.radius;
    const hit = new Ray(target, out, desired + 0.6).intersectsMesh(rock, false);
    if (!hit.hit || hit.distance >= desired + 0.5) return;
    const radius = Math.max(CAMERA_GROUND_MIN_RADIUS, hit.distance - 0.5);
    if (radius >= desired) return;
    this.groundPullIn = desired - radius;
    this.camera.lowerRadiusLimit = Math.min(CAMERA_MIN_RADIUS, radius);
    this.camera.radius = radius;
  }

  private updateFrame(dt: number) {
    // Safety net for actionAnimationPlaying — see ACTION_ANIMATION_MAX_HOLD's
    // own comment. Unconditional (not nested inside the melee-only block
    // below) since this flag also gates gun-firing, and needs to unstick
    // regardless of which weapon triggered it.
    if (this.actionAnimationPlaying) {
      this.actionAnimationElapsed += dt;
      if (this.actionAnimationElapsed > ACTION_ANIMATION_MAX_HOLD) {
        console.warn(
          "actionAnimationPlaying held past its safety timeout — force-clearing. Same underlying cause as the meleeLockedFacing warning: the swing/shot's own onComplete callback never fired.",
        );
        this.actionAnimationPlaying = false;
        this.actionAnimationElapsed = 0;
      }
    } else {
      this.actionAnimationElapsed = 0;
    }

    // Same safety-net pattern, for playingHeadHit — see
    // HEAD_HIT_MAX_HOLD's own comment for why a stuck-true value here
    // is a more serious failure than the other two flags' own stuck
    // states (permanent invulnerability, not just a frozen animation
    // or misdirected swing).
    // (Something else took over from the flinch — a swing, a roll, a cast: its onComplete will never come, so it's over now, not after
    // the safety timeout — he was left unhittable for two seconds whenever he struck back mid-flinch.)
    if (this.playingHeadHit && this.headHitElapsed > 0.05 && this.character && this.character.getCurrentAnimationName() !== "headHit") this.playingHeadHit = false;
    if (this.playingHeadHit) {
      this.headHitElapsed += dt;
      if (this.headHitElapsed > HEAD_HIT_MAX_HOLD) {
        console.warn("playingHeadHit held past its safety timeout — force-clearing. Left unfixed, this would leave the player permanently unable to take damage.");
        this.playingHeadHit = false;
        this.headHitElapsed = 0;
      }
    } else {
      this.headHitElapsed = 0;
    }

    if (this.meleeRadiusMesh) {
      // The attack's reach on the ground — only flashed, quickly, as an attack starts and as it ends (the user, 2026-11-27: never shown
      // all the time). Swings and punches their cone (the combo's fourth swing its circle; the leap its circle and line), the staff and
      // spells a line the way they go. See flashCue.
      const cue = this.cue;
      if (cue && cue.wait > 0) cue.wait -= dt;
      else if (cue) cue.left -= dt;
      const live = !!cue && cue.wait <= 0 && cue.left > 0 && !this.conversationWith && !this.externalControl && !this.cameraOverride && !this.isDead();
      if (cue && cue.left <= 0) this.cue = null;
      // (Behind the shield there's no swing to show: it pops away.)
      const shielded = this.blockPhase === "raise" || this.blockPhase === "hold";
      this.coneShow += ((shielded ? 0 : 1) - this.coneShow) * Math.min(1, dt * 14);
      const melee = live && cue!.kind === "swing";
      const leap = melee && (cue!.leap ?? this.leaping);
      const ring = melee && !leap && (cue!.ring ?? this.finisherUp);
      const line = live && (cue!.kind === "line" || leap);
      const indicator = !melee || this.coneShow < 0.02 ? null : ring || leap ? this.finisherRingMesh : this.meleeRadiusMesh;
      this.meleeRadiusMesh.isVisible = indicator === this.meleeRadiusMesh;
      if (this.finisherRingMesh) this.finisherRingMesh.isVisible = !!indicator && indicator === this.finisherRingMesh;
      if (this.leapLineMesh) this.leapLineMesh.isVisible = line;
      if (live) {
        const t = 1 - cue!.left / PlayerController.CUE_SECONDS;
        const env = Math.min(1, t / 0.3) * Math.min(1, (1 - t) / 0.12); // (in quickly, held, out in a blink as the blow lands: a flash)
        this.meleeRadiusMaterial!.alpha = 0.2 * env * Math.min(1, this.coneShow * 1.3);
        const yaw = cue!.yaw ?? this.meleeLockedFacing ?? this.facingYaw;
        const feetY = Math.max(sampleGroundHeight(this.mesh.position.x, this.mesh.position.z), this.mesh.position.y - GROUND_OFFSET);
        if (indicator) {
          const reach = weaponReach(this.equippedWeapon?.kind ?? null, COMBAT_CONFIG.player.meleeRadius) * (ring ? PlayerController.FINISHER_REACH : leap ? PlayerController.FINISHER_REACH * PlayerController.RUN_JUMP.reach : 1);
          this.fitSwingCone(indicator, yaw, reach);
          const k = 0.85 + 0.15 * env;
          indicator.scaling.set(k, 1, k);
          indicator.position.y = feetY; // (in a jump, up with his feet)
        }
        if (line && this.leapLineMesh) {
          const R = PlayerController.RUN_JUMP;
          if (leap) this.fitSwingCone(this.leapLineMesh, yaw, 1, R.lineWidth, R.line);
          else this.fitSwingCone(this.leapLineMesh, yaw, 100 + cue!.length, 0.35, cue!.length); // (its reach only the refit's key)
          this.leapLineMesh.position.y = feetY;
        }
      }
    }
    this.updateLockOnValidity();
    if (this.externalControl) {
      // A vehicle is driving: it places the body and plays its clips.
      // The camera still follows (and mouse look still turns it).
      this.velocity.set(0, 0, 0);
      if (!this.rideBlade) this.equippedWeapon?.root.setEnabled(false);
      // (His feet no longer held to the ground under him: left on, they pulled his hips down into the horse — or the bud — reaching for it.)
      if (this.character?.groundFeet) {
        this.character.groundSnap = false;
        this.character.landCrouch = 0;
        this.character.groundFeet = false;
      }
      if (this.rideCamera) this.applyRideCamera(dt);
      this.followCameraTarget();
      this.character?.update(dt);
      return;
    }
    if (!this.inputEnabled || this.deathHandled) {
      // Paused (menu, dialogue, cutscene) or dead: no movement or
      // attacks, but the body still animates in place — idle, or the
      // death fall — and still settles onto the ground. A swing under way still runs out and ends properly (opening the
      // weapon wheel mid-finisher left him stuck in its leap, turning on the spot).
      this.velocity.set(0, 0, 0);
      this.footwork = null;
      this.rollBuffered = 0;
      this.tickMeleeSwing(dt);
      this.updateVerticalMotion(dt, false);
      this.followCameraTarget();
      this.updateCharacterVisual(dt, 0, 0);
      this.character?.setFacing(this.facingYaw); // e.g. through a cutscene, already facing the way play starts
      return;
    }

    // Movement is always relative to the camera's current facing (its
    // "alpha"), so "forward" is whatever direction the camera is looking
    // at that instant — this is what makes W consistently move toward the
    // top of the screen no matter how the camera has been turned. Note
    // this is about which world-direction W moves the character, not
    // which way the character's body faces — see the facing block below.
    const forward = new Vector3(-Math.cos(this.camera.alpha), 0, -Math.sin(this.camera.alpha));
    const right = new Vector3(forward.z, 0, -forward.x);

    // Two input sources: the on-screen joystick (analog — partial
    // deflection gives partial speed, exactly the vector's own magnitude
    // since forward/right are an orthonormal basis) or the keyboard
    // (digital — always full speed in whichever combination of directions
    // is held, normalized so diagonals aren't faster). Whichever the
    // player is actually using wins; they're never combined.
    this.sprintLockoutTimer = Math.max(0, this.sprintLockoutTimer - dt);
    this.updateReload(dt);
    // Sprinting needs stamina (cardio): it drains while sprinting and
    // refills otherwise; run it dry and you're exhausted until it's back
    // to EXHAUSTION_RECOVERED.
    // (Nor while a spell's being cast — he stands still till just after it goes; see below.)
    const canSprint = this.sprintLockoutTimer <= 0 && !this.exhausted && this.stamina > 0 && this.blockPhase === "none" && this.magicCasting <= 0 && this.castWalk <= 0;
    // Counts down only once a combo hit has actually finished (set in
    // attack()'s onComplete, not here) — reaching 0 means the follow-up
    // window has expired, so the next attack press starts the chain
    // over from the first hit rather than continuing it.
    this.tickMeleeSwing(dt);
    const joystickMagnitude = Math.hypot(this.virtualMove.x, this.virtualMove.z);
    let targetVelocity: Vector3;
    let localForwardAxis = 0; // -1..1, how much of the *input* points forward/backward (independent of speed)
    let localRightAxis = 0;
    if (joystickMagnitude > 0.05) {
      const wish = forward.scale(this.virtualMove.z).add(right.scale(this.virtualMove.x));
      this.sprinting = this.wantsSprint(this.virtualSprint) && canSprint;
      const speed = this.moveSpeed(this.sprinting);
      targetVelocity = wish.scale(speed);
      localForwardAxis = this.virtualMove.z;
      localRightAxis = this.virtualMove.x;
    } else {
      let wish = Vector3.Zero();
      if (this.keys["w"] || this.keys["arrowup"]) {
        wish = wish.add(forward);
        localForwardAxis += 1;
      }
      if (this.keys["s"] || this.keys["arrowdown"]) {
        wish = wish.subtract(forward);
        localForwardAxis -= 1;
      }
      if (this.keys["d"] || this.keys["arrowright"]) {
        wish = wish.add(right);
        localRightAxis += 1;
      }
      if (this.keys["a"] || this.keys["arrowleft"]) {
        wish = wish.subtract(right);
        localRightAxis -= 1;
      }
      this.sprinting = this.wantsSprint(!!this.keys["shift"] && wish.length() > 0.001) && canSprint;
      const speed = this.moveSpeed(this.sprinting);
      targetVelocity = wish.length() > 0.001 ? wish.normalize().scale(speed) : Vector3.Zero();
    }
    // (The way he's asked to go, before anything below holds him back — the footwork steers by it.)
    const inputVelocity = targetVelocity.clone();
    this.airInput.copyFrom(inputVelocity);
    // Gun up (aiming, or just fired): running only straight ahead. Strafing
    // or backing up while shooting is a walk.
    const gunUp = !!getGunConfig(this.equippedWeapon?.kind) && (this.aiming || this.aimPoseHold > 0);
    const mostlyForward = localForwardAxis > 0.5 && Math.abs(localRightAxis) < 0.5;
    if (this.sprinting && gunUp && !mostlyForward) {
      this.sprinting = false;
      targetVelocity = targetVelocity.scale(1 / SPRINT_MULTIPLIER);
    }
    // Firing the staff: a steady walk, whatever the direction — even with sprint held.
    if (this.staffRaised) {
      if (this.sprinting) targetVelocity = targetVelocity.scale(1 / SPRINT_MULTIPLIER);
      this.sprinting = false;
      targetVelocity = targetVelocity.scale(PlayerController.STAFF_FIRE_WALK / MOVE_SPEED);
    }
    // On fire's wings: quicker through the air.
    if (this.fireWings) targetVelocity = targetVelocity.scale(FIRE_POWER.wings.speed);
    // Casting the attack: a steady walk, no sprint (it flows — never stopped dead).
    if (this.castWalk > 0 && this.magicCasting <= 0) {
      if (this.sprinting) targetVelocity = targetVelocity.scale(1 / SPRINT_MULTIPLIER);
      this.sprinting = false;
      targetVelocity = targetVelocity.scale(PlayerController.CAST_WALK);
    }
    // An ability that roots him (Haze's pull, the time stop's gathering): he stands still till it's gone.
    if (this.magicCasting > 0) {
      targetVelocity = Vector3.Zero();
      this.velocity.setAll(0); // (stopped, not slowing — easing to a halt slid him along in a cast's pose)
    }
    // Slowed (a sorcerer's frost): everything that much slower for a while.
    if (this.slowLeft > 0) {
      this.slowLeft -= dt;
      targetVelocity = targetVelocity.scale(this.slowFactor);
    }
    // Running picks up: a stride or two at a walk's pace, then up to the run (SPRINT_RAMP) — and kept going flat out, he gathers
    // momentum: quicker off the mark and all but instant turns (see the easing below); slowed or stopped, it ebbs and the weight's back.
    this.sprintFor = this.sprinting && Math.hypot(this.velocity.x, this.velocity.z) > 0.5 ? this.sprintFor + dt : this.sprinting ? this.sprintFor : 0; // (from when he's actually off)
    // The sprint attack's charge: filled quickly running flat out, kept when he stops (never ebbing); one leap empties it (see getLeapCharge).
    // (Only once he's truly running — at a sprint's pace, for a second on end: not the run key held standing, or the first steps of it.)
    this.leapRunFor = this.sprinting && this.sprintShare() > 0.85 ? this.leapRunFor + dt : 0;
    if (this.leapRunFor >= 1) this.leapCharge = Math.min(1, this.leapCharge + dt / PlayerController.RUN_JUMP.charge);
    if (this.sprinting) {
      const walk = this.moveSpeed(false);
      const run = this.moveSpeed(true);
      targetVelocity = targetVelocity.scale((walk + (run - walk) * smoothstep(SPRINT_WALK_FIRST, SPRINT_RAMP, this.sprintFor)) / run);
    }
    const flatOut = this.sprinting && Math.hypot(this.velocity.x, this.velocity.z) > this.moveSpeed(false) * 1.2;
    if (flatOut) this.runFor += dt;
    else if (Math.hypot(this.velocity.x, this.velocity.z) < this.moveSpeed(false) * 1.05) this.runFor = 0;
    this.momentum = Math.min(1, Math.max(0, this.momentum + (flatOut ? dt / MOMENTUM_BUILD : -dt / MOMENTUM_FADE)));
    this.updateStamina(dt);

    // A melee swing or punch roots the player until a little after its blow lands; from then on, moving cuts the follow-through short
    // and Clipper's off again at once (to kite).
    if (this.meleeSwingRemaining > 0) {
      if (this.airSlam)
        targetVelocity = new Vector3(this.velocity.x, 0, this.velocity.z); // (the slam: on through the air as he was going)
      else if (this.meleeRootRemaining > 0 || targetVelocity.lengthSquared() < 1e-4) {
        targetVelocity = Vector3.Zero();
        this.sprinting = false;
        // The little step with the stroke — or a leap's own travel — the way the swing faces.
        const travel = this.swingTravelSpeed();
        if (travel !== null || this.meleeLungeRemaining > 0) {
          // The step: driven off hard and easing into the blow (twice the average pace at its start, nothing at its end).
          const k = this.meleeLungeTotal > 0 ? this.meleeLungeRemaining / this.meleeLungeTotal : 0;
          this.meleeLungeRemaining = Math.max(0, this.meleeLungeRemaining - dt);
          const yaw = this.meleeLockedFacing ?? this.facingYaw;
          targetVelocity = new Vector3(Math.sin(yaw), 0, Math.cos(yaw)).scaleInPlace(travel ?? this.meleeLungeSpeed * 2 * k);
        }
      } else if (this.keys["shift"] || this.virtualSprint || this.leaping) {
        // (Sprinting off cuts the follow-through short, as ever — walking doesn't: the swing plays out, he stands till it has. The sprint
        // attack's, any move at all: out of it at once — the user, 2026-11-27.)
        this.meleeSwingRemaining = 0;
        this.meleeRootRemaining = 0;
        this.actionAnimationPlaying = false;
        this.finishMeleeSwing();
      } else {
        targetVelocity = Vector3.Zero();
        this.sprinting = false;
      }
    }

    // Ease current velocity toward the target instead of snapping — this is
    // the "smoother" feel: quick taps don't jerk the character, and
    // stopping glides to a halt over a couple of frames.
    // Speeding up a little quicker than slowing down — a touch of momentum (a fifth of the way to GTA's weight; the rest is as it was).
    targetVelocity = this.updateFootwork(dt, inputVelocity, targetVelocity);
    // Behind the shield he stands still (it's no walk) — stopped at once, not sliding to a halt.
    if (this.blockPhase === "raise" || this.blockPhase === "hold") {
      targetVelocity = Vector3.Zero();
      this.velocity.setAll(0);
    }
    // In a jump (not flight): the take-off's way and pace kept — a push to a side drifts him that way, a push back slows him, but nothing
    // swings him round back the way he came (the camera turning after him turned "sideways" further and further round, and he drifted back).
    if (this.jumping && this.airDir && !this.fireWings && this.hazeFlight !== "air" && this.meleeSwingRemaining <= 0) {
      const d = this.airDir;
      const along = targetVelocity.x * d.x + targetVelocity.z * d.z;
      const sideX = targetVelocity.x - along * d.x;
      const sideZ = targetVelocity.z - along * d.z;
      const ahead = along > 0.1 ? Math.max(this.airSpeed, along) : along < -0.1 ? this.airSpeed * AIR_BRAKE : this.airSpeed;
      targetVelocity = new Vector3(d.x * ahead + sideX * AIR_SIDE, 0, d.z * ahead + sideZ * AIR_SIDE);
    }
    const slowing = targetVelocity.lengthSquared() < this.velocity.lengthSquared();
    // (Eased the same at any frame rate — a smooth curve, not a step a frame.)
    // (In a jump: heavy, slow to steer — see AIR_ACCEL. Not flying on fire's wings or floating on magic: that's flight, steered freely.)
    const heavyAir = this.jumping && !this.fireWings && this.hazeFlight !== "air";
    // (In a fight, quicker on his feet: see FIGHT_RESPONSE.)
    this.fightFeet += ((this.inFight() ? 1 : 0) - this.fightFeet) * (1 - Math.exp(-4 * dt));
    const response = 1 + (FIGHT_RESPONSE - 1) * this.fightFeet;
    const accelT = 1 - Math.exp(-(heavyAir ? AIR_ACCEL : (slowing ? DECEL : ACCEL + (ACCEL_MOMENTUM - ACCEL) * this.momentum) * response) * dt);
    const has = Math.hypot(this.velocity.x, this.velocity.z);
    const wants = Math.hypot(targetVelocity.x, targetVelocity.z);
    // (Not in a jump: there the run carries on as it was, only slowly given up — see AIR_ACCEL — not swung round.)
    if (has > 0.6 && wants > 0.6 && !this.windDash && !heavyAir) {
      // Changing direction on the move, as in a third-person game: the run swings round to the new way (a curve — never slowing through
      // a standstill in the middle of the turn), its pace easing to the new one meanwhile. A full about-turn still turns quickly.
      let delta = Math.atan2(targetVelocity.x, targetVelocity.z) - Math.atan2(this.velocity.x, this.velocity.z);
      delta = Math.atan2(Math.sin(delta), Math.cos(delta));
      const heading = Math.atan2(this.velocity.x, this.velocity.z) + delta * (1 - Math.exp(-(heavyAir ? AIR_TURN : (MOVE_TURN_BASE + (MOVE_TURN_RATE - MOVE_TURN_BASE) * this.momentum) * response) * dt));
      const speed = has + (wants - has) * accelT;
      this.velocity.set(Math.sin(heading) * speed, this.velocity.y, Math.cos(heading) * speed);
    } else this.velocity = Vector3.Lerp(this.velocity, targetVelocity, accelT);

    // Thrown back by a great blow (see knockBack): carried along the ground, walls still stopping him, and quickly spent.
    if (this.thrown.lengthSquared() > 0.05) {
      this.mesh.moveWithCollisions(this.thrown.scale(dt));
      this.thrown.scaleInPlace(Math.exp(-5 * dt));
    }
    if (this.velocity.length() > 0.01) {
      const fromX = this.mesh.position.x;
      const fromZ = this.mesh.position.z;
      // Only the solid things near the player are checked (see core/ColliderIndex).
      this.mesh.surroundingMeshes = collidersNear(fromX, fromZ, 6 + this.velocity.length() * dt);
      this.mesh.moveWithCollisions(this.velocity.scale(dt));
      // No swimming: open water (river, harbour, lake) stops you at the edge — sliding along it where you can; Hashenza's houses
      // stop you the same way (they have no colliders of their own), and nobody goes past the border of Eladoria.
      // (Already somewhere barred — set down inside a house or in the water from the Budmobile, say — nothing holds you there: you walk out.)
      // A ruin's block or pillar too, while his feet are below its top — mid-jump as well as walking (its mesh alone let a jump sail in).
      const feetY = this.mesh.position.y - GROUND_OFFSET;
      const barred = (x: number, z: number) => isDeepWater(x, z) || outsideEladoria(x, z) || hashenzaSolid(x, z, PLAYER_WALL_GAP) || solidBlocks(x, z, PLAYER_SOLID_RADIUS, feetY);
      if (!barred(fromX, fromZ) && barred(this.mesh.position.x, this.mesh.position.z)) {
        const toX = this.mesh.position.x;
        const toZ = this.mesh.position.z;
        if (!barred(toX, fromZ)) this.mesh.position.z = fromZ;
        else if (!barred(fromX, toZ)) this.mesh.position.x = fromX;
        else {
          this.mesh.position.x = fromX;
          this.mesh.position.z = fromZ;
        }
      }
      const out = roundPushOut(this.mesh.position.x, this.mesh.position.z, PLAYER_SOLID_RADIUS, feetY);
      if (out) {
        this.mesh.position.x = out.x;
        this.mesh.position.z = out.z;
      }
      // Too steep to walk up (a mountainside, a cliff): he can't climb it — sliding along it where the way's gentler. Down is always open.
      if (!this.inCave) {
        const tooSteep = (x: number, z: number) => tooSteepToClimb(fromX, fromZ, x, z);
        const toX = this.mesh.position.x;
        const toZ = this.mesh.position.z;
        if (tooSteep(toX, toZ)) {
          if (!tooSteep(toX, fromZ)) this.mesh.position.z = fromZ;
          else if (!tooSteep(fromX, toZ)) this.mesh.position.x = fromX;
          else {
            this.mesh.position.x = fromX;
            this.mesh.position.z = fromZ;
          }
        }
      }
    }

    // Facing behavior: with a gun equipped, the character faces the
    // camera direction — crosshair-style, WASD becomes pure strafing —
    // since aiming needs to track where the camera's actually pointed.
    // Otherwise (unarmed, sword, pickaxe) the character turns to face
    // wherever it's actually moving, like a standard third-person action
    // game: pushing left visibly turns the character to face left instead
    // of just sidestepping while still facing the camera. Either way the
    // camera itself is completely unaffected — it orbits freely on the
    // player's own mouse/touch input regardless of which way the body
    // faces.
    //
    // Exception: a melee swing in progress (meleeLockedFacing set in
    // attack()) skips all of this entirely — facing was already snapped
    // to the camera direction the instant the swing started and stays
    // exactly there for the swing's whole duration, regardless of
    // subsequent movement or camera turning. That's the actual "commits
    // to a direction" feel being asked for: without this, a strafe/turn
    // mid-swing would keep re-aiming the attack's own direction, the
    // same way isStrafing already continuously re-aims for guns.
    if (this.footwork) {
      // (A roll the way it goes; a turn along the clip's own turn — eased round over a few frames, not snapped: a quarter turn in a
      // single frame read as a jolt.)
      const turn = Math.atan2(Math.sin(this.footworkYaw - this.facingYaw), Math.cos(this.footworkYaw - this.facingYaw));
      this.facingYaw += Math.abs(turn) < 0.02 ? turn : turn * (1 - Math.exp(-FOOTWORK_TURN_RATE * dt));
    } else if (this.softTurn > 0 && this.meleeLockedFacing === null) {
      // (Just out of a roll: round to the way he's going in a moment.)
      this.softTurn -= dt;
      if (this.velocity.length() > 0.05) {
        const turn = Math.atan2(Math.sin(Math.atan2(this.velocity.x, this.velocity.z) - this.facingYaw), Math.cos(Math.atan2(this.velocity.x, this.velocity.z) - this.facingYaw));
        this.facingYaw += turn * (1 - Math.exp(-SOFT_TURN_RATE * dt));
      }
    } else if (this.meleeLockedFacing !== null) {
      // Safety net — see MELEE_LOCKED_FACING_MAX_HOLD's own comment for
      // why this exists at all. Normal path: this stays at 0 because
      // attack()'s onComplete callback resets meleeLockedFacing (and
      // isn't reached from here again) well before dt could ever
      // accumulate this far.
      this.meleeLockedFacingElapsed += dt;
      if (this.meleeLockedFacingElapsed > MELEE_LOCKED_FACING_MAX_HOLD) {
        console.warn(
          "meleeLockedFacing held past its safety timeout — force-clearing. This means the swing's own onComplete callback never fired (likely interrupted by another animation mid-swing); if this warning keeps appearing, that interruption is the thing to track down.",
        );
        this.meleeLockedFacing = null;
        this.meleeLockedFacingElapsed = 0;
      } else {
        // (Round onto it eased — quickly, but a turn, not a snap: an auto-locked swing especially.)
        const turn = Math.atan2(Math.sin(this.meleeLockedFacing - this.facingYaw), Math.cos(this.meleeLockedFacing - this.facingYaw));
        // (A swing straight out of a roll goes round at once: the roll's the way he dodged, the swing's the way he means it.)
        this.facingYaw += turn * (1 - Math.exp(-(this.softTurn > 0 ? SOFT_SWING_TURN_RATE : SWING_TURN_RATE) * dt));
        this.softTurn = Math.max(0, this.softTurn - dt);
      }
    } else {
      // GTA-style gun movement: aiming, shooting or walking, the body faces
      // the crosshair and strafes; sprinting (without aiming/shooting) it
      // turns and runs the way it's going, gun in hand — instead of
      // sliding sideways in a walk-speed strafe at sprint speed.
      const hasGun = !!getGunConfig(this.equippedWeapon?.kind);
      this.gunSprinting = hasGun && this.sprinting && !this.aiming && this.aimPoseHold <= 0;
      const isStrafing = (hasGun && !this.gunSprinting) || this.magicFacing > 0 || this.staffRaised || this.fpActive || this.blockPhase === "raise" || this.blockPhase === "hold"; // (guard up: he faces where he looks — the way it covers) // (the staff's beam goes where the crosshair is; in first person he faces where he looks)
      if (isStrafing) {
        // Eased rather than snapped, so leaving a sprint swings the body back round to the crosshair smoothly.
        let delta = Math.atan2(forward.x, forward.z) - this.facingYaw;
        delta = Math.atan2(Math.sin(delta), Math.cos(delta));
        this.facingYaw += delta * Math.min(1, dt * GUN_FACE_TURN_RATE);
      } else if (this.velocity.length() > 0.05) {
        const targetYaw = Math.atan2(this.velocity.x, this.velocity.z);
        let delta = targetYaw - this.facingYaw;
        delta = Math.atan2(Math.sin(delta), Math.cos(delta)); // wrap to [-PI, PI] so it always turns the short way
        const eased = Math.abs(delta) * (1 - Math.exp(-FACING_TURN_RATE * (1 + (FIGHT_RESPONSE - 1) * this.fightFeet) * dt));
        this.facingYaw += Math.sign(delta) * Math.min(Math.abs(delta), Math.max(eased, FACING_TURN_MIN * dt));
      }
      // else: standing still and not strafing — hold the last facing
      // rather than snapping back to the camera direction.
    }
    this.mesh.rotation.y = this.facingYaw;
    this.updateBladeAura(dt);
    this.applyBodyLean(dt);
    this.updateWindTrail();

    this.updateVerticalMotion(dt);
    this.applyCameraDrift(dt);
    this.followCameraTarget();
    this.updateCharacterVisual(dt, localForwardAxis, localRightAxis);
    // After updateCharacterVisual (which just ran character.update(dt),
    // so the hand bone's pose for this frame is already resolved) and
    // gated on not being mid-swing — see orientMeleeWeaponUp's own
    // comment for why a melee weapon needs this every frame rather than
    // a fixed rotation set once at equip time.
    this.orientMeleeWeaponUp(dt);
    this.updateWeaponGlow(dt);
    this.updateWeaponInput(dt);
    this.aimPoseHold = Math.max(0, this.aimPoseHold - dt);
    this.armRecoil *= Math.exp(-ARM_RECOIL_RECOVERY * dt);
    this.updateGunArms();
    this.updateBullets(dt);
    this.updateShells(dt);
  }

  /**
   * F attacks/fires and R toggles aim (the left/right mouse buttons do the
   * same: left click fires, holding right click aims); G reloads. Attacks
   * are edge-triggered — one action per press.
   */
  private updateStamina(dt: number) {
    const max = this.progression?.getSprintSeconds() ?? sprintSecondsForCardio(statForLevel(1, "cardio"));
    if (this.progression?.hasUnlimitedSprint()) {
      this.stamina = max;
      this.exhausted = false;
      return;
    }
    if (this.sprinting) {
      this.stamina = Math.max(0, this.stamina - dt * STAMINA_DRAIN); // (twice as fast since 2026-11-27 — the user: stamina used up way faster)
      if (this.stamina === 0) this.exhausted = true;
    } else {
      // Refills over ~20s from empty whenever you're not actually sprinting.
      this.stamina = Math.min(max, this.stamina + (max / 20) * dt);
    }
    if (this.exhausted && this.stamina >= max * EXHAUSTION_RECOVERED) this.exhausted = false;
    if (this.stamina > max) this.stamina = max; // cardio buff ended
  }

  /**
   * The footwork, Dark Souls-like. The dodge roll — a tap of Shift (held, it's the sprint), or the touch screen's roll button: from
   * standing or walking the standing roll, out of a run the sprinting one; the way he's steering, or the way he faces. The stop, when he
   * lets go on the move with no other way held. The about-turn, when on the move he's asked back the way he came. The turn on the spot,
   * when standing he's asked off to a side or behind — GTA-style: he turns (a small step), then sets off. Each clip's own travel and turn
   * move him (read off it — see SkeletalCharacter.rootPath), so he ends where it has him land. Returns the velocity he's to have.
   */
  private updateFootwork(dt: number, input: Vector3, target: Vector3): Vector3 {
    // (The roll's own key: Y / Z — pressed, it's a roll at once.)
    if (this.frameTaps.has("roll")) this.rollBuffered = ROLL_BUFFER_SECONDS;
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    this.rollBuffered = Math.max(0, this.rollBuffered - dt);
    this.rollCooldown = Math.max(0, this.rollCooldown - dt);
    const inputOn = input.lengthSquared() > 1e-4;
    const walk = this.moveSpeed(false);
    const wasStill = this.stillFor >= STILL_FOR_TURN;
    this.stillFor = !inputOn && speed < MOVE_ANIM_THRESHOLD ? this.stillFor + dt : 0;
    const prevInputOn = this.prevInputOn;
    this.prevInputOn = inputOn;
    const character = this.character;
    // (Something else has taken the body — a swing, a hit, the guard, a jump, a scene: the footwork's given up.)
    if (this.footwork && (!character || !character.isCurrent(this.footwork.clip) || this.jumping || this.blockPhase === "raise" || this.blockPhase === "hold")) this.footwork = null;
    if (!character) return target;

    if (this.rollBuffered > 0 && this.footwork?.kind !== "roll" && this.canRoll()) {
      this.rollBuffered = 0;
      this.startRoll(input);
    } else if (!this.footwork && this.plainFeet() && (prevInputOn !== inputOn || inputOn) && !this.inFight()) {
      const inputYaw = Math.atan2(input.x, input.z);
      const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
      const running = speed > walk * 1.15;
      // (The run's own stop only after a real run; a quick dash ends in the walk's — quicker, snappier.)
      const longRun = running && this.runFor >= RUN_STOP_AFTER;
      if (prevInputOn && !inputOn && speed > walk * 0.55) {
        // Let go on the move: the stop — his weight caught, a step or two.
        this.beginFootwork("stop", longRun ? "moveStopRunning" : "moveStopWalking", longRun ? STOP_PACE : STOP_WALKING_PACE, this.facingYaw, null, speed);
      } else if (inputOn && speed > walk * 0.55 && Math.abs(wrap(inputYaw - Math.atan2(this.velocity.x, this.velocity.z))) > ABOUT_TURN_ANGLE) {
        // Asked back the way he came: the about-turn, planted and pushed off the other way.
        this.beginFootwork("aboutTurn", running ? "moveChangeDirRun" : "moveChangeDirWalk", ABOUT_TURN_PACE, this.facingYaw, inputYaw, speed);
      } else if (inputOn && !prevInputOn && wasStill && Math.abs(wrap(inputYaw - this.facingYaw)) > TURN_ON_SPOT_ANGLE) {
        // Standing, asked off to a side or behind: the turn on the spot, the side it's asked — the one whose own turn goes that way.
        const want = wrap(inputYaw - this.facingYaw);
        const turns = (["moveTurnLeft", "moveTurnRight"] as const).filter((c) => {
          const turned = character.rootPath(c)?.yaw.at(-1) ?? 0;
          return Math.abs(turned) > 0.5 && Math.sign(turned) === Math.sign(want);
        });
        if (turns.length) this.beginFootwork("turn", turns[0], TURN_PACE, this.facingYaw, inputYaw, 0);
      } else if (inputOn && !prevInputOn && wasStill) {
        // Setting off from standing, the way he faces or near it: the start's lean and push-off first (see START_*).
        this.beginFootwork("start", "moveStartWalking", this.sprinting ? START_SPRINT_PACE : START_PACE, inputYaw, null, 0);
      }
    }

    const fw = this.footwork;
    if (!fw) return target;
    // Along the clip's own path, this frame's stretch of it (in its frame: the way he faced as it began), into the world.
    const before = fw.from + fw.elapsed * fw.pace;
    fw.elapsed += dt;
    const t = fw.from + fw.elapsed * fw.pace;
    let dx = 0;
    let dz = 0;
    if (fw.fallback > 0) {
      // (Off hard, easing out — over the first four-fifths of it.)
      const out = (u: number) => 1 - (1 - Math.min(1, u / (fw.until * 0.8))) ** 2;
      dz = (out(t) - out(before)) * fw.fallback;
    } else if (fw.path) {
      const a = rootPathAt(fw.path, before);
      const b = rootPathAt(fw.path, t);
      dx = (b.x - a.x) * fw.travelScale;
      dz = (b.z - a.z) * fw.travelScale;
    }
    const sin = Math.sin(fw.startYaw);
    const cos = Math.cos(fw.startYaw);
    if (dt > 1e-4) {
      this.velocity.x = (dx * cos + dz * sin) / dt;
      this.velocity.z = (dz * cos - dx * sin) / dt;
    }
    this.footworkYaw = fw.startYaw + (fw.path ? rootPathAt(fw.path, t).yaw * fw.yawScale : 0);
    if (fw.kind === "start") {
      // (Round to the way he's setting off, in a moment — eased, not snapped.)
      const k = Math.min(1, fw.elapsed / START_FACE_SECONDS);
      const delta = Math.atan2(Math.sin(fw.startYaw - fw.faceFrom), Math.cos(fw.startYaw - fw.faceFrom));
      this.footworkYaw = fw.faceFrom + delta * k * k * (3 - 2 * k);
    }
    const done = t >= fw.until;
    // (Steered: out of a stop at once, out of a roll's last part into the walk or run — eased on from where it leaves him.)
    // (And out of a turn on the spot once it's well round, a way still held: he's off — the turn's a moment's load-up, not a wait.)
    const steered =
      inputOn && (fw.kind === "stop" || (fw.kind === "roll" && t >= fw.from + (fw.until - fw.from) * ROLL_STEER_SHARE) || (fw.kind === "turn" && t >= fw.from + (fw.until - fw.from) * 0.28));
    // (A start let go of — or steered well off its way — is over at once: his feet do what he asks.)
    const inputYawNow = Math.atan2(input.x, input.z);
    const abandoned = fw.kind === "start" && (!inputOn || Math.abs(Math.atan2(Math.sin(inputYawNow - fw.startYaw), Math.cos(inputYawNow - fw.startYaw))) > 1);
    if (done || steered || abandoned) {
      this.footwork = null;
      if (character.getUpperBodyOverlay()?.name === "mageIdle") character.stopUpperBody();
      if (fw.kind === "roll") {
        this.rollCooldown = ROLL_COOLDOWN;
        this.softTurn = SOFT_TURN_SECONDS;
        // Out of a roll steered somewhere: off that way (no swing round from the roll's own line) — from a walk's pace, building up, and
        // the body brought round over a moment (SOFT_TURN_SECONDS), not snapped: it popped out of the roll facing back the other way.
        if (inputOn) {
          const yaw = Math.atan2(input.x, input.z);
          const pace = this.moveSpeed(false) * (this.keys["shift"] || this.virtualSprint ? 1 : 0.55); // (running on: carried on at a walk's pace into it)
          this.velocity.x = Math.sin(yaw) * pace;
          this.velocity.z = Math.cos(yaw) * pace;
          // (Back up to the run from there over SPRINT_RAMP — the momentum from before the roll leapt him into it at once.)
          this.momentum = 0;
          this.sprintFor = 0;
        }
      }
      if (fw.kind === "aboutTurn" || fw.kind === "turn") this.facingYaw = this.footworkYaw;
      if (fw.kind === "turn" || ((fw.kind === "stop" || fw.kind === "roll") && !inputOn)) {
        // (Settled where it left him: the clip's last little shuffle isn't a walk — left over, it turned him round after it.)
        this.velocity.x = 0;
        this.velocity.z = 0;
      }
      if (fw.kind === "aboutTurn" && inputOn) {
        // Off the other way at the pace he turned at — the run carried on, not built up again from nothing (nor past the pace asked).
        const carry = Math.min(Math.hypot(target.x, target.z), Math.max(Math.hypot(this.velocity.x, this.velocity.z), fw.startSpeed * 0.6));
        this.velocity.x = Math.sin(this.facingYaw) * carry;
        this.velocity.z = Math.cos(this.facingYaw) * carry;
      }
      return target;
    }
    this.sprinting = false; // (while it plays — not the frame it ends: the sprint's clip comes straight back, not a step of the walk)
    return new Vector3(this.velocity.x, this.velocity.y, this.velocity.z);
  }

  /** Starts a footwork clip (see updateFootwork) — or doesn't, its clip not in yet. `turnTo`: the way it's to leave him facing. */
  private beginFootwork(kind: "roll" | "stop" | "aboutTurn" | "turn" | "start", clip: NinjaAnimation, pace: number, startYaw: number, turnTo: number | null, startSpeed: number): boolean {
    const character = this.character;
    const seconds = character?.clipLength(clip) ?? 0;
    if (!character || seconds <= 0) return false;
    const path = character.rootPath(clip);
    let yawScale = 0;
    if (turnTo !== null) {
      // Its own turn stretched or shortened to end facing the way asked — the way round the clip turns.
      const turned = path?.yaw.at(-1) ?? 0;
      if (Math.abs(turned) < 0.5) return false; // (no turn read off it: it would leave him facing the wrong way)
      let want = Math.atan2(Math.sin(turnTo - startYaw), Math.cos(turnTo - startYaw));
      if (Math.sign(want) !== Math.sign(turned)) want += Math.sign(turned) * 2 * Math.PI;
      yawScale = Math.min(2.2, Math.max(0.5, want / turned));
    }
    let travelScale = kind === "roll" ? ROLL_TRAVEL : kind === "turn" ? 0 : 1; // (a turn on the spot turns him — no step he didn't ask for)
    let fallback = 0;
    const last = path ? path.times.length - 1 : 0;
    const travel = path ? Math.hypot(path.x[last], path.z[last]) : 0;
    if (kind === "roll" && travel < 0.3) fallback = ROLL_FALLBACK_DISTANCE;
    if ((kind === "stop" || kind === "aboutTurn") && path && startSpeed > 0) {
      // (Its slide matched to how fast he was going: the clip's own pace over its first moment, against his.)
      const early = rootPathAt(path, 0.15);
      const own = (Math.hypot(early.x, early.z) / 0.15) * pace;
      if (own > 0.3) travelScale = Math.min(1.6, Math.max(0.4, startSpeed / own));
      travelScale *= kind === "stop" ? (clip === "moveStopWalking" ? WALK_STOP_TRAVEL : STOP_TRAVEL) : ABOUT_TURN_TRAVEL;
    }
    // Its span: a roll from where it really sets off (from standing, its crouch to go skipped — a dodge answers at once), each of them
    // over once it's settled — moved and turned as far as it goes (a stop's clip stands about a good while after).
    let from = 0;
    let until = seconds;
    if (path && travel >= 0.3) {
      if (kind === "roll") {
        let i = 0;
        while (i < last && Math.hypot(path.x[i], path.z[i]) < travel * 0.1) i++;
        from = Math.max(0, path.times[i] - 0.1);
      }
      // (Over once it's all but there — the last creep of a stop's weight settling left to the blend into standing.)
      const near = Math.max(0.05, travel * 0.08);
      const endYaw = path.yaw[last];
      let j = last;
      while (j > 0 && Math.hypot(path.x[j - 1] - path.x[last], path.z[j - 1] - path.z[last]) < near && Math.abs(path.yaw[j - 1] - endYaw) < 0.06) j--;
      // (A roll's let run on a little past where it lands — coming up out of it — or it looked cut off.)
      until = Math.min(seconds, Math.max(from + 0.3, path.times[j] + (kind === "roll" ? 0.2 : 0.12)));
    } else if (path && turnTo !== null) {
      const endYaw = path.yaw[last];
      let j = last;
      while (j > 0 && Math.abs(path.yaw[j - 1] - endYaw) < 0.06) j--;
      until = Math.min(seconds, path.times[j] + 0.1);
    }
    if (kind === "start") {
      from = START_FROM;
      until = Math.min(seconds, START_UNTIL);
    }
    this.footwork = { kind, clip, faceFrom: this.facingYaw, path, startYaw, yawScale, travelScale, fallback, pace, elapsed: 0, from, until, startSpeed };
    this.footworkYaw = startYaw;
    character.play(clip, false, undefined, pace);
    if (from > 0) character.seekCurrent(from, false);
    // (His magic up: only the legs step it — above the hips he keeps the mage's hands. Not in a roll: that's the whole body's.)
    if (this.magicOn && kind !== "roll") character.holdUpperBody("mageIdle");
    if (kind === "roll") {
      this.cameraImpulse({ fov: 0.022, dur: 0.6, rise: 0.12 });
      this.motionPulse = Math.max(this.motionPulse, 0.75); // (and the blur of the rush, stronger than a swing's)
    } // (a rush in the view as he throws himself aside)
    return true;
  }

  /** Whether he can roll now: on his feet, free of the guard, a cast, a flight, a scene — a swing only once its blow's gone out. */
  private canRoll(): boolean {
    const staminaOk = this.progression?.hasUnlimitedSprint() || (this.stamina > 0 && !this.exhausted);
    return (
      !!this.character &&
      !this.jumping &&
      (this.blockPhase === "none" || this.blockPhase === "lower") &&
      this.magicCasting <= 0 &&
      this.hazePhase === "none" &&
      this.hazeFlight === "none" &&
      !this.hazeBeaming &&
      !this.fireWings &&
      !this.windDash &&
      !this.externalControl &&
      !this.cameraOverride &&
      !this.deathHandled &&
      !this.conversationWith &&
      this.rollCooldown <= 0 &&
      (this.meleeSwingRemaining <= 0 || this.meleeRootRemaining <= 0) &&
      !!staminaOk
    );
  }

  /** The roll (the one roll, from standing, walking or a run alike), the way he's steering or else the way he faces. */
  private startRoll(input: Vector3) {
    const character = this.character;
    if (!character) return;
    const clip: NinjaAnimation = "moveRollStanding";
    if (character.clipLength(clip) <= 0) return; // (not in yet: no roll without its clip)
    const yaw = input.lengthSquared() > 1e-4 ? Math.atan2(input.x, input.z) : this.facingYaw;
    // (Out of a swing's follow-through, out of the shield coming down, out of a flinch: the roll has the body.)
    if (this.meleeSwingRemaining > 0) {
      this.meleeSwingRemaining = 0;
      this.meleeRootRemaining = 0;
      this.finishMeleeSwing();
      this.meleeSwingIndex = -1;
    }
    this.actionAnimationPlaying = false;
    this.playingHeadHit = false;
    this.hazeClipLeft = 0;
    if (this.blockPhase === "lower") this.blockPhase = "none";
    if (!this.progression?.hasUnlimitedSprint()) {
      this.stamina = Math.max(0, this.stamina - ROLL_STAMINA);
      if (this.stamina === 0) this.exhausted = true;
    }
    this.beginFootwork("roll", clip, ROLL_PACE, yaw, null, 0); // (the body eases round onto it — see FOOTWORK_TURN_RATE; the roll itself goes its way at once)
  }

  /** How much he's on his fighting feet (0..1, eased — see FIGHT_RESPONSE). */
  private fightFeet = 0;

  /** In a fight: locked onto a foe, or one close by and alive (see FIGHT_RANGE). */
  private inFight(): boolean {
    if (this.lockedTarget) return true;
    const enemies = this.getEnemies?.();
    if (!enemies) return false;
    const p = this.mesh.position;
    return enemies.some((e) => !e.isDead() && Vector3.DistanceSquared(e.getPosition(), p) < FIGHT_RANGE * FIGHT_RANGE);
  }

  /** Plain on his feet — no gun, no staff raised, no flight or Haze spell, nothing else under way: where the stops and turns play (his magic up too). */
  private plainFeet(): boolean {
    return (
      !!this.character &&
      this.hazePhase === "none" &&
      this.hazeFlight === "none" &&
      !this.hazeBeaming &&
      !getGunConfig(this.equippedWeapon?.kind) &&
      !this.staffRaised &&
      this.blockPhase === "none" &&
      !this.jumping &&
      this.meleeSwingRemaining <= 0 &&
      !this.actionAnimationPlaying &&
      !this.playingHeadHit &&
      this.hazeClipLeft <= 0 &&
      this.magicCasting <= 0 &&
      this.castWalk <= 0 &&
      !this.fpActive &&
      !this.windDash &&
      !this.fireWings &&
      !this.externalControl &&
      !this.cameraOverride &&
      !this.conversationWith
    );
  }

  /** A roll under way and into its last part (ROLL_CANCEL_SHARE): he's coming up out of it. */
  private rollNearlyUp(): boolean {
    const fw = this.footwork;
    return fw?.kind === "roll" && fw.from + fw.elapsed * fw.pace >= fw.from + (fw.until - fw.from) * ROLL_CANCEL_SHARE;
  }

  /** The touch screen's roll button (see updateFootwork). */
  requestRoll() {
    this.rollBuffered = ROLL_BUFFER_SECONDS;
  }

  private updateWeaponInput(dt: number) {
    const attackDown = this.attackHeld || !!this.keys["f"];
    // (The shield coming down gives way to a swing at once — from the shield straight back into the fight.)
    if (attackDown && !this.prevAttackHeld && this.blockPhase === "lower") this.blockPhase = "none";
    if (attackDown && !this.prevAttackHeld && this.blockPhase === "none" && (this.footwork?.kind !== "roll" || this.rollNearlyUp())) {
      // (Out of a roll's last part, straight into the swing.)
      if (this.footwork?.kind === "roll") {
        this.footwork = null;
        this.rollCooldown = ROLL_COOLDOWN;
      }
      this.attack();
    }
    this.updateStaff(dt, attackDown);
    this.updateMagicInput(attackDown);
    this.prevAttackHeld = attackDown;

    const aimKey = !!this.keys["r"];
    if (aimKey && !this.prevAimKey && !this.magicOn) this.aimToggled = !this.aimToggled;
    this.prevAimKey = aimKey;

    const reloadKey = !!this.keys["g"];
    if (reloadKey && !this.prevReloadKey) this.startReload();
    this.prevReloadKey = reloadKey;

    this.updateBlock(dt);
    const wantAim = (this.aimHeld || this.aimToggled) && (!!getGunConfig(this.equippedWeapon?.kind) || isStaff(this.equippedWeapon?.kind));
    if (wantAim !== this.aiming) this.setAiming(wantAim);

    if (this.aiming) {
      this.camera.radius += (AIM_CAMERA_RADIUS - this.camera.radius) * Math.min(1, dt * AIM_RADIUS_EASE_RATE);
    } else if (this.preAimRadius !== null) {
      this.camera.radius += (this.preAimRadius - this.camera.radius) * Math.min(1, dt * AIM_RADIUS_EASE_RATE);
      if (Math.abs(this.camera.radius - this.preAimRadius) < 0.05) this.preAimRadius = null;
    } else if (!this.cameraOverride && this.conversationWeight === 0 && !this.conversationWith) {
      // (Back to his chosen distance after anything that moved it — a cutscene, a changed setting.)
      this.camera.radius += (this.restDistance() - this.camera.radius) * Math.min(1, dt * AIM_RADIUS_EASE_RATE);
    }
  }

  /**
   * Keeps the visible character rig tracking the (invisible) collision
   * capsule, and picks which of the ninja's animation clips should be
   * playing right now — based on equipped weapon, movement speed, and
   * which direction (relative to facing) the player is actually moving.
   * `localForwardAxis`/`localRightAxis` are the raw -1..1 input axes (not
   * world-space velocity), so a light joystick push still correctly picks
   * a walk (not run) animation regardless of how movement easing has
   * smoothed the actual velocity.
   */
  private updateCharacterVisual(dt: number, localForwardAxis: number, localRightAxis: number) {
    if (!this.character) return;
    this.character.position.x = this.mesh.position.x;
    this.character.position.y = this.mesh.position.y + CHARACTER_Y_OFFSET + this.swingLift() + this.pushLift();
    this.character.position.z = this.mesh.position.z;
    this.character.update(dt);
    if (this.deathHandled) return; // the death fall plays out and holds

    // A one-shot attack/fire or hit-reaction animation is playing itself
    // out — don't let the movement picker below interrupt it; it'll resume
    // control via the onComplete callback passed to play() when the clip
    // actually finishes. headHit was missing from this check, so the
    // picker replaced it with idle/walk on the very next frame — no
    // speedRatio could make it visible while that was happening.
    if (this.playingHeadHit) {
      // Moving (or jumping) after a brief minimum ends the hit reaction
      // early so the walk/run comes straight back, instead of the player
      // sliding along stuck in the flinch for its full length.
      const wantsToMove = Math.abs(localForwardAxis) > 0.05 || Math.abs(localRightAxis) > 0.05 || this.jumping;
      if (wantsToMove && this.headHitElapsed >= HEAD_HIT_MIN_SECONDS) {
        this.playingHeadHit = false;
        this.headHitElapsed = 0;
      } else {
        return;
      }
    }
    // A footwork clip playing out (see updateFootwork) — it has the body till it's done.
    if (this.footwork) return;
    // A full-body swing or punch is playing — let it finish. (So is the guard: its own clips — see updateBlock.)
    if (this.blockPhase === "hold") return; // (the shield's clip held on its last frame — he stands still behind it)
    // (The shield coming down: a step ends it at once — his walk, not a glide in its pose.)
    if (this.blockPhase === "lower" && (Math.abs(localForwardAxis) > DIRECTION_DEADZONE || Math.abs(localRightAxis) > DIRECTION_DEADZONE)) this.blockPhase = "none";
    if (this.actionAnimationPlaying || this.meleeSwingRemaining > 0 || this.blockPhase !== "none") return;

    const speed = this.velocity.length();
    const moving = speed > MOVE_ANIM_THRESHOLD;
    // (The run's clip as soon as he's off with the sprint held — paced to his speed as it builds; through the walk's on the way, the
    // start went start → walk → run, two blends in a moment, and read as a hitch.)
    const sprinting = moving && this.sprinting && speed > this.moveSpeed(false) * 0.6;
    const weaponKind = this.equippedWeapon?.kind ?? null;

    // One of Haze's own clips (see playHazeClip) — the landing's let go of once he moves.
    if (this.hazeClipLeft > 0) {
      const steering = Math.abs(localForwardAxis) > DIRECTION_DEADZONE || Math.abs(localRightAxis) > DIRECTION_DEADZONE;
      if (!(this.hazeClipFirm <= 0 && (steering || this.jumping))) return;
      this.hazeClipLeft = 0;
    }
    if (this.jumping && this.hazeFlight === "air") {
      // Floating: the float clip's spring up into the air first; then, up there, the floating clip — drifting, looping.
      this.airborneAnimation = "jumping";
      if (this.airTime < PlayerController.FLOAT_LOOP_AFTER && !this.character.isCurrent("mageThrown")) this.character.holdPose("mageFloat", HAZE_MAGIC.lift.air);
      else if (!this.character.isCurrent("mageThrown")) this.character.play("mageThrown", true, undefined, 0.9);
      return;
    }
    if (this.jumping) {
      if (!this.airborneAnimation) {
        // Just left the ground this frame — decide the jump animation
        // once, from input at the moment of takeoff, and keep playing
        // it for the whole time airborne regardless of how input
        // changes mid-air. Like GTA: you can still redirect your actual
        // movement in the air (unaffected by this — see velocity/
        // moveWithCollisions in update()), the jump animation itself
        // just doesn't restart or switch mid-flight.
        // Standing still (no stick, not moving): the standing jump — otherwise the walking/running ones, as before.
        const still = !moving && Math.abs(localForwardAxis) < DIRECTION_DEADZONE && Math.abs(localRightAxis) < DIRECTION_DEADZONE;
        this.airborneAnimation = still ? "jumpingIdle" : Math.abs(localForwardAxis) < DIRECTION_DEADZONE ? "jumping" : localForwardAxis > 0 ? "jumpingForward" : "jumpingBackward";
      }
      // Each jump plays its clip from the start at take-off — a fresh jump straight after a landing starts it afresh, never carrying the
      // last one's on — timed to the jump itself (see timeJumpClip).
      if (this.playedJump !== this.jumpCount) {
        this.playedJump = this.jumpCount;
        this.jumpClipT = -1;
        this.character.play(this.airborneAnimation, false);
      }
      this.timeJumpClip(this.airborneAnimation, dt);
      return;
    }
    this.airborneAnimation = null; // landed — clear so the next jump picks fresh (and the landing hands straight back to moving)

    if (this.magicOn) {
      // His magic taken up: a mage's stance, walk and run (a cast plays over the upper body — see castMagic — the legs go on).
      if (!moving) this.character.play("mageIdle");
      // (At the pace of his own run and walk — matched to the speed the legs went far too quick, too many steps for the ground covered.)
      else if (sprinting) this.character.play("mageRun", true, undefined, this.runClipPace(speed));
      else this.character.play("mageWalk", true, undefined, WALK_ANIMATION_SPEED);
    } else if (weaponKind === "gun") {
      // Gun-equipped: body faces the camera (see update()), so this stays
      // camera-relative strafing exactly as before. Standing still now
      // distinguishes a dedicated held-up aiming pose from the more
      // relaxed idle-with-pistol stance. Reverted back to plain
      // strafe-left/right for sideways movement (both walk and sprint) —
      // the "arc turn" variants tried previously bake an actual turning
      // motion into the hip/leg bones, which visibly fights a root
      // that's forced to face the camera every frame: removeRootMotion()
      // only strips *position* channels, not rotation, so the arc clip's
      // own baked rotation was fighting setFacing()'s lock, reading as
      // "the character (capsule) moves sideways but the sprite doesn't."
      // A strafe animation is built for exactly this locked-facing,
      // lateral-translation case, which is why reverting to it is the
      // actual fix rather than a workaround.
      if (!moving) {
        // Aiming or just fired: the full aiming pose, not the relaxed idle.
        this.character.play(this.aiming || this.aimPoseHold > 0 ? "pistolAiming" : "pistolIdle");
      } else if (this.gunSprinting) {
        // Body already faces the way it's running (see update()), so this is always a forward run.
        this.character.play("pistolRun");
      } else if (Math.abs(localForwardAxis) >= Math.abs(localRightAxis)) {
        if (localForwardAxis >= 0) {
          this.character.play(sprinting ? "pistolRun" : "pistolStrafeForward");
        } else {
          this.character.play("pistolStrafeBackward");
        }
      } else {
        this.character.play(localRightAxis >= 0 ? "pistolStrafeRight" : "pistolStrafeLeft");
      }
    } else if (isStaff(weaponKind) && this.staffRaised) {
      // Firing the staff: the torch stance on the upper body (held by updateStaff), and under it the torch walk the way Clipper's
      // actually going — he faces the crosshair, so forward, back or sideways, each its own clip, at the pace he's moving. Standing,
      // the whole torch stance. (Not firing, the staff's carried like any other weapon: the usual idle, walk and run below.)
      if (!moving) this.character.play("torchIdle");
      else {
        const yaw = this.facingYaw;
        const ahead = this.velocity.x * Math.sin(yaw) + this.velocity.z * Math.cos(yaw);
        const side = this.velocity.x * Math.cos(yaw) - this.velocity.z * Math.sin(yaw);
        // (The sideways steps paced far slower than their clips' own stride: at their natural pace the legs scissored about twice as
        // fast as he actually drifted sideways.)
        const [clip, pace]: [NinjaAnimation, number] =
          Math.abs(ahead) >= Math.abs(side) ? (ahead >= 0 ? ["torchWalk", 1.47] : ["torchWalkBack", 1.21]) : side >= 0 ? ["torchWalkRight", 2.6] : ["torchWalkLeft", 2.85];
        this.character.play(clip, true, undefined, speed / pace);
      }
    } else if (isStaff(weaponKind)) {
      // A staff carried: the legs (and the free arm) walk or run as ever, but the staff arm keeps its idle hold — the staff upright at
      // his side, steady, the way one's really carried — so the swinging hand never brings it across his chest or face.
      if (!moving) this.character.play("idle");
      else {
        if (sprinting) this.character.play(...this.sprintClip(speed));
        else this.character.play(...this.walkClip(speed));
        this.character.holdUpperBody("idle", STAFF_ARM_BONES);
      }
    } else {
      if (!moving) this.character.play("idle");
      else if (sprinting) this.character.play(...this.sprintClip(speed));
      else this.character.play(...this.walkClip(speed));
    }
  }

  /** His walk's clip and pace: the jog once it's in (paced to the ground he covers by its own stride — the feet never slide), else the walk. */
  private walkClip(speed: number): [NinjaAnimation, boolean, undefined, number] {
    if (this.jogSpeed === null && this.character?.clipLength("moveJog")) {
      const path = this.character.rootPath("moveJog");
      const last = path ? path.times.length - 1 : 0;
      const own = path && path.seconds > 0 ? Math.hypot(path.x[last], path.z[last]) / path.seconds : 0;
      this.jogSpeed = own > 1 ? own : 3;
    }
    // (His own walk since 2026-11-27 — the user's Walking clip — paced to the ground he covers by its own stride, so the feet never slide.)
    if (this.character?.clipLength("playerWalk")) {
      if (this.walkOwnSpeed === null) {
        const path = this.character.rootPath("playerWalk");
        const last = path ? path.times.length - 1 : 0;
        const own = path && path.seconds > 0 ? Math.hypot(path.x[last], path.z[last]) / path.seconds : 0;
        this.walkOwnSpeed = own > 0.5 ? own : PLAYER_WALK_OWN_SPEED;
      }
      return ["playerWalk", true, undefined, Math.min(2.2, Math.max(0.55, speed / (this.walkOwnSpeed * PLAYER_WALK_STRIDE)))];
    }
    if (this.jogSpeed !== null && this.character?.clipLength("moveJog")) return ["moveJog", true, undefined, Math.min(3, Math.max(0.6, speed / (this.jogSpeed * WALK_STRIDE)))]; // (the legs kept to the ground he covers, in long strides)
    return ["walkForward", true, undefined, WALK_ANIMATION_SPEED];
  }
  /** The jog's own pace across the ground (m/s, read off its clip) — null till known. */
  private jogSpeed: number | null = null;
  /** His walk's own pace across the ground (m/s, read off its clip) — null till known. */
  private walkOwnSpeed: number | null = null;

  /** The sprint's clip and pace: the fast run once it's in (paced to the ground he covers, by its own stride), else the run. */
  private sprintClip(speed: number): [NinjaAnimation, boolean, undefined, number] {
    if (this.fastRunSpeed === null && this.character?.clipLength("moveFastRun")) {
      const path = this.character.rootPath("moveFastRun");
      const last = path ? path.times.length - 1 : 0;
      const own = path && path.seconds > 0 ? Math.hypot(path.x[last], path.z[last]) / path.seconds : 0;
      this.fastRunSpeed = own > 1 ? own : FAST_RUN_OWN_SPEED;
    }
    if (this.fastRunSpeed !== null && this.character?.clipLength("moveFastRun")) {
      const pace = Math.min(1.35, Math.max(0.8, speed / this.fastRunSpeed));
      return ["moveFastRun", true, undefined, pace];
    }
    return ["running", true, undefined, this.runClipPace(speed)];
  }

  /** The run clip quickened with a faster run (Agility), so the feet keep up with the ground — never slowed below its own pace. */
  private runClipPace(speed: number): number {
    return Math.min(1.3, Math.max(1, speed / (MOVE_SPEED * SPRINT_MULTIPLIER)));
  }

  /** How fast he goes on foot (m/s): walking or sprinting — the higher his Agility, the quicker (fully on a sprint, half as much walking). */
  private moveSpeed(sprinting: boolean): number {
    const agility = (this.progression?.getRunSpeedFactor() ?? 1) * (this.hazeBlessed ? HAZE_AGILITY_BUFF : 1);
    const pace = this.meleeDrawn() ? PlayerController.DRAWN_PACE : 1; // (a blade out: a little slower)
    return sprinting ? MOVE_SPEED * SPRINT_MULTIPLIER * agility : PLAYER_WALK_SPEED * (1 + (agility - 1) / 2) * pace;
  }

  /**
   * Sprint asked for: with the blade as it is — out, it stays in his hand (the user: the sword vanished as he sprinted, put away
   * with no sheath to show it going into). Only not in the middle of drawing or putting it away.
   */
  private wantsSprint(asked: boolean): boolean {
    if (!asked) return false;
    return !this.drawAnim || this.drawAnim.fired;
  }

  /** A swing's clock and the combo's follow-up window, counting down (also while paused — see update). */
  private tickMeleeSwing(dt: number) {
    this.sprintSlamTick();
    if (this.meleeSwingRemaining > 0) {
      this.meleeSwingRemaining = Math.max(0, this.meleeSwingRemaining - dt);
      this.meleeRootRemaining = Math.max(0, this.meleeRootRemaining - dt);
      if (this.meleeSwingRemaining === 0) this.finishMeleeSwing();
    }
    // (Held while the guard's up: blocking never breaks the chain — the next swing after it carries on where it was.)
    if (this.comboWindowTimer > 0 && this.blockPhase === "none") {
      this.comboWindowTimer = Math.max(0, this.comboWindowTimer - dt);
      if (this.comboWindowTimer === 0) {
        this.comboNextHitIndex = 0;
        this.bridge?.emit("comboChanged", { hitIndex: 0, length: this.comboLength(), resetting: true });
      }
    }
  }

  /**
   * A jump's clip, timed to the jump itself: up to the clip's top as he rises to his, then on into the fall's pose — held there while he's
   * still well up, however far he drops — and played on out of it just in time for its feet to come down as his do.
   */
  private timeJumpClip(clip: NinjaAnimation, dt: number) {
    const character = this.character;
    const times = JUMP_CLIP_TIMES[clip];
    if (!character || !times) return;
    if (!character.isCurrent(clip)) character.play(clip, false);
    const [start, peak, fall, land] = times;
    const g = -GRAVITY * (this.airSlam ? AIR_SLAM.gravity : 1);
    const v = this.velocityY;
    let t: number;
    if (v > 0) {
      const up = this.airTime - this.jumpRiseFrom;
      t = start + (peak - start) * Math.min(1, up / Math.max(1e-3, up + v / g));
    } else {
      // Down: on at its own pace into the fall's pose and held there — or quicker, all the way, if the ground's nearer than that. Out of
      // the hold once there's just time left to come down at its pace. (Never a jump forward: only ever the pace changes.)
      const toGround = (v + Math.sqrt(v * v + 2 * g * Math.max(0, this.heightOverGround))) / g;
      const from = Math.max(this.jumpClipT, peak);
      const needed = (land - from) / Math.max(1e-3, toGround);
      if (needed >= JUMP_FALL_PACE) t = from + dt * needed;
      else t = from < fall ? Math.min(fall, from + dt * JUMP_FALL_PACE) : from;
    }
    t = Math.min(land, Math.max(t, this.jumpClipT));
    this.jumpClipT = t;
    character.seekCurrent(t, true);
  }

  /** The body's lean (radians): into a turn (roll), and forward as he picks up speed (pitch) — eased. */
  private leanRoll = 0;
  private leanPitch = 0;
  private lastLeanYaw = 0;
  private lastLeanSpeed = 0;

  /**
   * A little life in the body as it moves: leaning into a turn the faster he runs, tipping forward a touch as he speeds up and back as
   * he pulls up — a few degrees at most, eased in and out (the way a GTA character carries its weight, only far subtler).
   */
  /**
   * Sprinting, a very light trail of wind behind him: a few faint streaks loosed about his body that stay where they were let go, so
   * he runs out of them — drawn out along their own drift (stretched billboards), white and barely there.
   */
  private windTrail: ParticleSystem | null = null;
  private windEmitter = new Vector3();
  private updateWindTrail() {
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    const on = this.sprinting && speed > MOVE_SPEED * 1.4 && !this.externalControl;
    if (!on && !this.windTrail) return;
    if (!this.windTrail) {
      const ps = new ParticleSystem("wind-trail", 40, this.scene);
      ps.particleTexture = this.softDotTexture();
      ps.emitter = this.windEmitter;
      ps.minEmitBox = new Vector3(-0.32, 0.25, -0.32);
      ps.maxEmitBox = new Vector3(0.32, 1.55, 0.32);
      ps.minSize = 0.022;
      ps.maxSize = 0.045;
      ps.minScaleY = 5;
      ps.maxScaleY = 8;
      ps.minLifeTime = 0.22;
      ps.maxLifeTime = 0.38;
      ps.minEmitPower = 0.3;
      ps.maxEmitPower = 0.8;
      ps.color1 = new Color4(1, 1, 1, 0.07);
      ps.color2 = new Color4(0.85, 0.92, 1, 0.04);
      ps.colorDead = new Color4(1, 1, 1, 0);
      ps.billboardMode = ParticleSystem.BILLBOARDMODE_STRETCHED;
      ps.blendMode = ParticleSystem.BLENDMODE_ADD;
      ps.emitRate = 0;
      ps.start();
      this.windTrail = ps;
    }
    const p = this.mesh.position;
    this.windEmitter.set(p.x, p.y - GROUND_OFFSET, p.z);
    // Drifting gently back the way he came (they're stretched along it).
    if (speed > 0.1) {
      const bx = -this.velocity.x / speed;
      const bz = -this.velocity.z / speed;
      this.windTrail.direction1.set(bx - 0.15, 0.02, bz - 0.15);
      this.windTrail.direction2.set(bx + 0.15, 0.08, bz + 0.15);
    }
    this.windTrail.emitRate = on ? 16 : 0;
  }

  /** A small soft white dot, for faint particles (the weapon's aura, the wind behind him). */
  private softDotTexture(): DynamicTexture {
    if (this.auraTexture) return this.auraTexture;
    const size = 32;
    this.auraTexture = new DynamicTexture("weapon-aura-tex", size, this.scene, false);
    const ctx = this.auraTexture.getContext() as CanvasRenderingContext2D;
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, "rgba(255,255,255,0.9)");
    g.addColorStop(0.4, "rgba(255,255,255,0.35)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    this.auraTexture.update();
    return this.auraTexture;
  }

  private applyBodyLean(dt: number) {
    if (!this.character) return;
    let yawRate = dt > 0 ? (this.facingYaw - this.lastLeanYaw) / dt : 0;
    if (Math.abs(this.facingYaw - this.lastLeanYaw) > Math.PI) yawRate = 0; // (wrapped round)
    this.lastLeanYaw = this.facingYaw;
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    const accel = dt > 0 ? (speed - this.lastLeanSpeed) / dt : 0;
    this.lastLeanSpeed = speed;
    const grounded = !this.jumping && this.meleeSwingRemaining <= 0;
    const rollTarget = grounded ? Math.max(-0.11, Math.min(0.11, -yawRate * Math.min(1, speed / 9) * 0.035)) : 0; // (a lean into the turn — loose and alive, not stiff; was ±0.06)
    let pitchTarget = grounded ? Math.max(-0.06, Math.min(0.075, accel * 0.008)) : 0;
    // Firing magic: bent toward where it goes — down, leaning forward over it; up, leaning back (most of all in the air).
    if (this.magicOn && this.magicFacing > 0) {
      const most = this.jumping ? 0.5 : 0.16;
      pitchTarget = Math.max(-most, Math.min(most, -this.aimRise * (this.jumping ? 0.75 : 0.3)));
    }
    const ease = Math.min(1, dt * 7);
    this.leanRoll += (rollTarget - this.leanRoll) * ease;
    this.leanPitch += (pitchTarget - this.leanPitch) * ease;
    if (Math.abs(this.leanRoll) < 0.002 && Math.abs(this.leanPitch) < 0.002) this.character.setFacing(this.facingYaw);
    else this.character.setOrientation(this.facingYaw, this.leanPitch, this.leanRoll);
  }

  // ---- Blocking (see BLOCK_HALF_ANGLE) ----
  private blockPhase: "none" | "raise" | "hold" | "lower" = "none";
  private blockTimer = 0;
  private armour = -1; // (filled on first use)
  private armourIdle = 0;
  private guardBroken = false;
  private virtualBlock = false;
  private barrier: BlockBarrier | null = null;

  /** The mobile shield button (held). */
  setVirtualBlock(held: boolean) {
    this.virtualBlock = held;
  }

  private armourMax(): number {
    const stats = this.progression?.getStats();
    return Math.round(armourFor(stats?.defense ?? statForLevel(1, "defense"), this.getLevel()) * shieldFactor(this.shieldLevel) * (this.armourBoostLeft > 0 ? 1 + this.armourBoost : 1));
  }

  /** The shield's level from the Waffenschmied (see content/items/shield). */
  private shieldLevel = 0;
  setShieldLevel(level: number) {
    this.shieldLevel = level;
  }
  /** The shield put his weapon away (drawn again as it comes down). */
  private shieldHidWeapon = false;
  /** Whether the shield's clips have been asked for yet (loaded the first time it's wanted). */
  private shieldClipsLoading = false;

  /** An Iron Haze: the bar's most raised by `boost` (a share) for `seconds`, and filled right up (the guard mended, if it was broken). */
  private armourBoost = 0;
  private armourBoostLeft = 0;
  boostArmour(boost: number, seconds: number) {
    this.armourBoost = boost;
    this.armourBoostLeft = seconds;
    this.armour = this.armourMax();
    this.guardBroken = false;
    this.spawnHealBubbles();
  }

  /** The armour (shield) bar, for the HUD. */
  getArmour(): { fraction: number; current: number; max: number; broken: boolean; blocking: boolean } {
    const max = this.armourMax();
    if (this.armour < 0) this.armour = max;
    return {
      fraction: max > 0 ? Math.min(1, this.armour / max) : 0,
      current: Math.round(this.armour),
      max,
      broken: this.guardBroken,
      blocking: this.blockPhase === "raise" || this.blockPhase === "hold",
    };
  }

  /** Whether a melee weapon is in his hand (blocking needs one: a blade, an axe, a hammer — not fists, a staff or a gun). */
  private holdsMeleeWeapon(): boolean {
    const kind = this.equippedWeapon?.kind;
    return !!kind && !getGunConfig(kind) && !isStaff(kind) && !this.weaponStowed;
  }

  /** The guard each frame: up or down as asked (and allowed), its clips, the armour bar filling again, the barrier. */
  private updateBlock(dt: number) {
    if (this.armourBoostLeft > 0) this.armourBoostLeft = Math.max(0, this.armourBoostLeft - dt);
    const max = this.armourMax();
    if (this.armour < 0) this.armour = max;
    this.armour = Math.min(this.armour, max);
    if (!this.shieldClipsLoading && this.character) {
      this.shieldClipsLoading = true;
      // (Tried again a little later if it fails — a slow or short-of-memory phone: till then the guard's own clips stand in, see shieldClip.)
      Promise.all([this.character.loadAnimation("mageShieldStart"), this.character.loadAnimation("mageShieldEnd")]).catch(() => {
        setTimeout(() => (this.shieldClipsLoading = false), 3000);
      });
    }
    // (B and the shield button whatever's in his hands, his magic up too; the right button only with a blade in hand — it's his aim,
    // the staff's or the Haze beam's, otherwise.)
    const want =
      (!!this.keys["c"] || !!this.keys["b"] || this.virtualBlock || (this.aimHeld && this.holdsMeleeWeapon() && !this.magicOn)) &&
      !this.hazeBeaming &&
      this.hazePhase === "none" &&
      this.hazeFlight !== "charge" &&
      !this.guardBroken &&
      this.footwork?.kind !== "roll" &&
      !this.externalControl &&
      !this.cameraOverride &&
      !this.deathHandled &&
      // Not mid-swing: only in its very last moment (SHIELD_SWING_TAIL) does the guard cut the rest short — held earlier, it comes up then.
      this.meleeSwingRemaining <= SHIELD_SWING_TAIL &&
      !this.actionAnimationPlaying;
    const up = this.blockPhase === "raise" || this.blockPhase === "hold";
    if (want && !up) {
      if (this.meleeSwingRemaining > 0) {
        // The swing's follow-through given up for the guard — the chain carries on from it after (see finishMeleeSwing).
        this.meleeSwingRemaining = 0;
        this.meleeRootRemaining = 0;
        this.finishMeleeSwing();
        this.meleeSwingIndex = -1;
      }
      this.blockPhase = "raise";
      this.playingHeadHit = false;
      // (His weapon put away while the shield's up — the clip's arms are spread for the orb, not round a hilt: held, the blade
      // twisted about in them — and drawn again as it comes down.)
      if (!this.magicOn && !this.weaponStowed && this.equippedWeapon) {
        this.showWeapon(false);
        this.shieldHidWeapon = true;
      }
      const raise = this.shieldClip("start");
      const clip = this.character?.getAnimationDuration(raise) ?? 0;
      this.blockTimer = clip > 0 ? clip / BLOCK_RAISE_SPEED : 0.2;
      this.character?.play(raise, false, undefined, BLOCK_RAISE_SPEED); // (held on its last frame while it's up)
    } else if (!want && up) this.lowerGuard();
    if (this.shieldHidWeapon && (this.blockPhase === "lower" || this.blockPhase === "none")) {
      this.shieldHidWeapon = false;
      if (!this.magicOn && !this.weaponStowed && !this.externalControl) this.showWeapon(true);
    }
    // Behind the shield it's always the shield's own pose — over anything else (a cast over his arms, a hit's flinch, a magic clip, the
    // air): taken up again at once whenever something else has the body.
    if ((this.blockPhase === "raise" || this.blockPhase === "hold") && this.character) {
      this.playingHeadHit = false;
      this.hazeClipLeft = 0;
      this.hazeClipFirm = 0;
      if (this.character.getUpperBodyOverlay()) this.character.stopUpperBody();
      // (Held on its last frame — made so every frame: once the quick clip had run out it stopped, and nothing held its pose.)
      const raise = this.shieldClip("start");
      if (this.blockPhase === "hold") this.character.holdPose(raise, Math.max(0, this.character.clipLength(raise) - 0.02));
      else if (!this.character.isCurrent(raise)) this.character.play(raise, false, undefined, BLOCK_RAISE_SPEED);
    }
    if (this.blockPhase === "raise" || this.blockPhase === "lower") {
      this.blockTimer -= dt;
      if (this.blockTimer <= 0) {
        if (this.blockPhase === "raise")
          this.blockPhase = "hold"; // (the clip's last frame, held)
        else this.blockPhase = "none"; // (the movement picker takes over again)
      }
    }
    // The bar fills again once the guard's been down a while.
    if (this.blockPhase === "none" || this.blockPhase === "lower") {
      this.armourIdle += dt;
      if (this.armourIdle > BLOCK_REGEN_DELAY) {
        const speed = Math.hypot(this.velocity.x, this.velocity.z);
        const pace = speed > MOVE_SPEED * 1.3 ? BLOCK_REGEN_RUNNING : speed > 0.5 ? BLOCK_REGEN_WALKING : 1;
        this.armour = Math.min(max, this.armour + max * BLOCK_REGEN_SHARE * pace * dt);
      }
    } else this.armourIdle = 0;
    if (this.guardBroken && this.armour >= max * BLOCK_REARM) this.guardBroken = false;
    // His feet kept on the ground whenever he stands on it — on a slope, the uphill one lifted out of the hill (see
    // SkeletalCharacter.groundFeet) — and through the guard, a deep crouch (its clips hold the hips where they start), at once.
    // (Not in the air, not lifted by a swing's leap, not riding, not in the caves, not lying dead.)
    const guarding = this.blockPhase !== "none" && !this.jumping; // (in the air it's no crouch on the ground)
    // (Just landed: the jump's landing crouch, its hips held where the clip starts them, put his feet in the ground — held on it at once
    // till it's over, rather than eased back up out of it.)
    const landing = performance.now() - this.landedAt < LANDING_SNAP_MS;
    // (His body trails the ground a little on a slope — up or down, running — and that's still standing on it; a swing's leap that
    // lifts him isn't.)
    const grounded =
      guarding ||
      (!this.jumping &&
        this.footwork?.kind !== "roll" &&
        !this.externalControl &&
        !this.inCave &&
        !this.isDead() &&
        Math.abs(this.heightOverGround) < 0.8 &&
        Math.abs(this.swingLift()) < 0.05 &&
        this.pushLift() < 0.05);
    if (this.character) {
      this.character.groundSnap = guarding || landing;
      this.character.landCrouch = this.landCrouch(dt);
      if (this.character.groundFeet !== grounded) this.character.groundFeet = grounded;
    }
    this.blockGrace = Math.max(0, this.blockGrace - dt);
    if (this.blockPhase !== "none" || this.barrier) {
      this.barrier ??= new BlockBarrier(this.scene);
      // (Let go: it's gone from sight at once — the grace after is felt, not seen.)
      this.barrier.setRaised(this.blockPhase === "raise" || this.blockPhase === "hold");
      const p = this.mesh.position;
      // (It comes out of his hands — between them — as it goes up.)
      const l = this.character?.getBoneNode("mixamorig:LeftHand")?.getAbsolutePosition();
      const r = this.character?.getBoneNode("mixamorig:RightHand")?.getAbsolutePosition();
      const hands = l && r ? l.add(r).scaleInPlace(0.5) : null;
      this.barrier.update(dt, new Vector3(p.x, p.y - GROUND_OFFSET, p.z), max > 0 ? this.armour / max : 0, hands);
    }
  }

  /**
   * The shield's clip going up (`start`) or down (`end`): the mage's, loaded after the rest — till it's in, the sword guard's own (always
   * there), so the shield never comes up with him frozen in whatever he was doing.
   */
  private shieldClip(phase: "start" | "end"): NinjaAnimation {
    const mage = phase === "start" ? "mageShieldStart" : "mageShieldEnd";
    if ((this.character?.clipLength(mage) ?? 0) > 0) return mage;
    return phase === "start" ? "swordBlockRaise" : "swordBlockLower";
  }

  /** Let go of the shield: it still holds this much longer (s) — a blow a breath late is still caught. */
  private blockGrace = 0;

  private lowerGuard() {
    if (!this.guardBroken) this.blockGrace = BLOCK_GRACE;
    this.blockPhase = "lower";
    const lower = this.shieldClip("end");
    const clip = this.character?.getAnimationDuration(lower) ?? 0;
    this.blockTimer = clip > 0 ? clip / BLOCK_LOWER_SPEED : 0.18;
    this.character?.play(lower, false, undefined, BLOCK_LOWER_SPEED);
  }

  /**
   * A blow coming at him from `from` (CombatManager asks before it lands): with his guard up and the blow from in front or the side, the
   * armour bar takes it; what it can't hold goes through (BLOCK_OVERFLOW of it) and the guard breaks. Returns what reaches his health.
   */
  blockBlow(amount: number, from: Vector3): number {
    if (this.blockPhase !== "raise" && this.blockPhase !== "hold" && this.blockGrace <= 0) return amount;
    void from; // (the orb's all round him: from any side)
    this.barrier?.flash();
    this.armourIdle = 0;
    if (amount <= this.armour) {
      this.armour -= amount;
      this.character?.hitPause(60, 0.2);
      this.bridge?.emit("playerBlocked", { amount, broken: false });
      return 0;
    }
    const through = (amount - this.armour) * BLOCK_OVERFLOW;
    this.armour = 0;
    this.guardBroken = true;
    this.blockGrace = 0;
    if (this.blockPhase === "raise" || this.blockPhase === "hold") this.lowerGuard();
    this.bridge?.emit("playerBlocked", { amount, broken: true });
    return through;
  }

  /** The highest he's been since leaving the ground (for the fall's height). */
  private fallFrom = 0;
  /** Slowed to this share of his pace for this long (s) — see slow. */
  private slowFactor = 1;
  private slowLeft = 0;

  /** Slows him to `factor` of his pace for `seconds` (the stronger of this and any slow already on him). */
  slow(factor: number, seconds: number) {
    if (performance.now() < this.steadyUntil) return; // (a White Widow's in him)
    if (this.slowLeft <= 0 || factor < this.slowFactor) this.slowFactor = factor;
    this.slowLeft = Math.max(this.slowLeft, seconds);
  }

  /** How far his body is over the ground under it (m, as last measured — it follows the ground a little behind). */
  private heightOverGround = 0;
  /** When he last came down from a jump or a fall (performance.now ms). */
  private landedAt = -Infinity;

  /** Landed after dropping `drop` metres: past FALL_SAFE it hurts — more the further — and from FALL_DEADLY it kills. */
  /** His weight coming down: how deep his legs give (m), how long he's rising again (s), what's left of it. */
  private landDip = { depth: 0, rise: 0, t: Infinity };
  private landingDust: LandingDustFx | null = null;

  /**
   * Coming down: the knees give and he rises out of it, dust thrown out along the ground, a jolt in the view — all by how far he fell.
   * From high up it takes the run out of him for a moment too.
   */
  private feelLanding(drop: number) {
    const force = Math.max(0, Math.min(1, (drop - LANDING_LIGHT) / (LANDING_HEAVY - LANDING_LIGHT)));
    this.landDip = { depth: 0.1 + force * 0.24, rise: 0.17 + force * 0.34, t: 0 };
    // (The view gives with him: a dip and a breath of zoom, more the harder he comes down.)
    if (drop > LANDING_LIGHT * 0.6) this.cameraImpulse({ beta: 0.008 + force * 0.02, fov: -0.005 - force * 0.012, dur: 0.45 + force * 0.3, rise: 0.08 });
    this.landingDust ??= new LandingDustFx(this.scene);
    const p = this.mesh.position;
    this.landingDust.play(new Vector3(p.x, p.y - GROUND_OFFSET, p.z), force);
    if (force > 0.45) this.slow(0.62, 0.12 + force * 0.25);
  }

  /** How far his hips are down from a landing right now (m). */
  private landCrouch(dt: number): number {
    const d = this.landDip;
    if (d.t > LANDING_GIVE + d.rise) return 0;
    d.t += dt;
    if (d.t < LANDING_GIVE) {
      const u = d.t / LANDING_GIVE;
      return d.depth * u * (2 - u); // (down fast, the legs taking it)
    }
    const u = Math.min(1, (d.t - LANDING_GIVE) / d.rise);
    return d.depth * (1 - u * u * (3 - 2 * u));
  }

  private landFrom(drop: number) {
    // (Haze magic his: no fall ever hurts him.)
    if (this.magicElement === "haze" && this.magicOn) return;
    if (drop <= FALL_SAFE || this.externalControl || this.cameraOverride || this.isDead()) return;
    const share = Math.min(1, (drop - FALL_SAFE) / (FALL_DEADLY - FALL_SAFE));
    const amount = Math.max(1, Math.round(this.getMaxHealth() * share));
    this.receiveDamage(amount);
    this.bridge?.emit("playerHealthChanged", { current: this.currentHealth, max: this.getMaxHealth() });
    this.bridge?.emit("playerDamaged", { amount });
    if (this.isDead()) this.bridge?.emit("playerDied", undefined);
  }

  /** Under the mountain, in the Sleeping Giant's caves (the ground there is the cave's floor, not the mountainside above). */
  private inCave = false;

  /** He's jumped off the air this time up (see airJump) — not again till he lands. */
  private airJumped = false;
  /** The jump key's been let go of since he left the ground (so the press that jumped him can't also double-jump him). */
  private jumpLetGo = false;
  private airKick: LandingDustFx | null = null;
  private rollWind: RollWindFx | null = null;
  private impactWave: ImpactWaveFx | null = null;
  private rupture: GroundRuptureFx | null = null;
  /** Bits of work put off a frame each (one a frame, in order) — a heavy moment spread out (see leapImpact). */
  private nextFrames: (() => void)[] = [];
  /** The sprint attack's line on the ground ahead, shown with its circle while it's ready (see the indicators in update). */
  private leapLineMesh: Mesh | null = null;
  /** The attack indicator's flash under way (see flashCue): what it shows, which way, how long it has left. */
  private cue: { wait: number; left: number; kind: "swing" | "line"; yaw?: number; length: number; ring?: boolean; leap?: boolean } | null = null;
  private static readonly CUE_SECONDS = 0.17; // (0.24 till 2026-11-28: a short flash right before the blow, gone as it lands)
  /** How long after an attack sets off its flash comes, when its blow's moment isn't known (see cueBlow). */
  private static readonly CUE_DELAY = 0.15;

  /**
   * Flashes the attack's reach on the ground for a moment — an attack starting or ending. `swing`: the swing's cone (or the fourth
   * swing's circle, or the leap's circle and line — `ring`/`leap` say which, else it's read off the swing under way); `line`: `length` m
   * the way `yaw` goes (the staff's beam, a spell).
   */
  /**
   * The swing's flash timed to its blow, `seconds` off (the user, 2026-11-28: once, right before the attack — not as it starts and ends):
   * at its brightest a moment before the blade lands.
   */
  private cueBlow(seconds: number) {
    if (this.cue?.kind === "swing") this.cue.wait = Math.max(0, seconds - PlayerController.CUE_SECONDS); // (gone the moment it lands)
  }

  private flashCue(kind: "swing" | "line", opts: { yaw?: number; length?: number; ring?: boolean; leap?: boolean; wait?: number } = {}) {
    this.cue = { wait: opts.wait ?? PlayerController.CUE_DELAY, left: PlayerController.CUE_SECONDS, kind, length: opts.length ?? 0, yaw: opts.yaw, ring: opts.ring, leap: opts.leap };
  }

  /** A wave of light across the ground under him (a Survival round won: gold). */
  groundWave(radius: number, look: WaveLook) {
    this.impactWave ??= new ImpactWaveFx(this.scene);
    const at = this.getPosition();
    this.impactWave.play(new Vector3(at.x, sampleGroundHeight(at.x, at.z), at.z), radius, look);
  }

  /** A Survival round won: a moment's cheer, given up the moment he moves. */
  cheer() {
    const character = this.character;
    if (!character || this.isDead() || this.jumping || this.footwork || this.magicOn) return;
    void character.loadAnimation("reactCheering").then(() => {
      if (this.character !== character || this.jumping || this.footwork || this.meleeSwingRemaining > 0 || this.velocity.length() > MOVE_ANIM_THRESHOLD) return;
      this.playHazeClip("reactCheering", 1, 2.4, 0);
    });
  }

  /**
   * The double jump (as Genji's): up off the air itself, with a front flip on the way and down onto his feet — a ring of force bursting
   * out under him where he kicked off (One Piece's Sky Walk). The flip is his jump clip this time (see updateCharacterVisual: a new
   * jump's clip played once, paced to come down as he does).
   */
  private airJump() {
    this.airJumped = true;
    this.velocityY = JUMP_SPEED * 1.05;
    this.motionPulse = Math.max(this.motionPulse, 0.8); // (the double jump's burst: a strong rush of blur)
    this.jumpRiseFrom = this.airTime;
    // (Kicked off the way he's asked — at least at a walk's pace; asked nowhere, on the way he was going.)
    const asked = Math.hypot(this.airInput.x, this.airInput.z);
    if (asked > 0.1) {
      const x = this.airInput.x / asked;
      const z = this.airInput.z / asked;
      const speed = Math.max(Math.hypot(this.velocity.x, this.velocity.z), this.moveSpeed(false));
      this.velocity.x = x * speed;
      this.velocity.z = z * speed;
      // (His body turned round to it as ever, eased — not snapped there in one frame: kicking off to the side or back, he jerked round.)
    }
    this.takeOff();
    this.fallFrom = this.mesh.position.y;
    this.airborneAnimation = "moveFrontFlip";
    this.jumpCount++;
    const p = this.mesh.position;
    // (The kick off the air: the burst a landing had — the user's pick for it, 2026-11-27; the Sky Walk rings retired.)
    this.airKick ??= new LandingDustFx(this.scene, AIR_KICK_LOOK);
    this.airKick.play(new Vector3(p.x, p.y - GROUND_OFFSET, p.z), 1);
  }

  /** Leaving the ground (or kicking off the air): the way and pace he goes with, kept through the air. */
  private takeOff() {
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    this.airDir = speed > 1 ? { x: this.velocity.x / speed, z: this.velocity.z / speed } : null;
    this.airSpeed = speed;
  }

  private updateVerticalMotion(dt: number, canJump = true) {
    const cave = caveFloorAt(this.mesh.position.x, this.mesh.position.z, this.mesh.position.y - GROUND_OFFSET);
    this.inCave = cave !== null;
    // (Landed on a ruin's block or pillar: its top is his ground — he stands on it, not in it.)
    const terrain = cave ?? sampleGroundHeight(this.mesh.position.x, this.mesh.position.z, this.mesh.position.y - GROUND_OFFSET);
    const top = solidTopUnder(this.mesh.position.x, this.mesh.position.z, PLAYER_SOLID_RADIUS * 0.5, this.mesh.position.y - GROUND_OFFSET);
    const groundY = Math.max(terrain, top ?? -Infinity) + GROUND_OFFSET;
    this.heightOverGround = this.mesh.position.y - groundY;

    if (this.jumping) {
      this.airTime += dt;
      // A fall with fire up: a second or more in the air, the jump calls the wings (no shockwave — nothing under him to send it over).
      const W = FIRE_POWER.wings;
      if (this.fireUp && this.hazeFlight !== "air" && !this.fireWings && !this.meteor && !this.fireFlewThisAir && this.airTime > W.airborne && this.jumpPressed) {
        this.hazeFlight = "air";
        this.flightKind = "fire";
        this.velocityY = Math.max(this.velocityY, -1);
        this.startFireWings();
      }
      if (this.fireWings) {
        this.fireFlyLeft -= dt;
        if (this.fireFlyLeft <= 0) this.endFireWings();
      }
      // The double jump: once in the air (a jump, or off an edge), jump again — a fresh press, the first one let go of — once.
      if (!this.keys[" "]) this.jumpLetGo = true;
      if (
        !this.fireWings &&
        canJump &&
        this.jumpLetGo &&
        this.keys[" "] &&
        this.airTime > 0.08 &&
        !this.airJumped &&
        this.hazeFlight !== "air" &&
        !this.meteor &&
        !this.externalControl &&
        this.blockPhase === "none"
      )
        this.airJump();
      if (this.hazeFlight === "air") this.velocityY = this.updateHazeFlight(dt);
      else this.velocityY += GRAVITY * dt * (this.airSlam ? AIR_SLAM.gravity : 1);
      // (The slam on the way down: its clip paced to reach the blade coming down as he lands.)
      if (this.airSlam && this.character?.isCurrent("meleeShieldSlash")) {
        const g = -GRAVITY * AIR_SLAM.gravity;
        const v = this.velocityY;
        const toGround = (v + Math.sqrt(v * v + 2 * g * Math.max(0, this.heightOverGround))) / g;
        const base = this.meleeSwingClipRate;
        const pace = Math.min(base * AIR_SLAM.quickest, Math.max(base * AIR_SLAM.slowest, (AIR_SLAM.hold - this.slamClipT) / Math.max(1e-3, toGround)));
        this.slamClipT = Math.min(AIR_SLAM.hold, this.slamClipT + dt * pace);
        this.character.seekCurrent(this.slamClipT, true);
        // (The finisher camera cut in just before the blade lands — on the way down, not on the landing.)
        if (!this.slamCamStarted) {
          const hit = PlayerController.MELEE_CHAIN[PlayerController.MELEE_CHAIN.length - 1];
          const blow = (hit.cutoffMs / 1000) * hit.speed * hit.hitFraction;
          const toBlow = toGround + Math.max(0, blow - AIR_SLAM.hold) / base;
          if (toBlow <= PlayerController.FINISH_LEAD_AIR) {
            this.slamCamStarted = true;
            const p = this.mesh.position;
            const land = new Vector3(p.x + this.velocity.x * toGround, p.y, p.z + this.velocity.z * toGround);
            this.startFinishCam(this.finishAim(land), toBlow, land);
          }
        }
      }
      this.mesh.position.y += this.velocityY * dt;
      // Flying (any magic's float): jets of flame of its colour streaming down from his feet.
      const flying = this.hazeFlight === "air" && this.magicOn && !!this.magicElement && !this.meteor;
      const foot = (side: "Left" | "Right") => this.character?.getBoneNode(`mixamorig:${side}Foot`)?.getAbsolutePosition() ?? null;
      const p = this.mesh.position;
      this.magic?.fx.flightJets(
        flying ? this.magicElement : null,
        flying ? (foot("Left") ?? p.subtract(new Vector3(0.12, GROUND_OFFSET - 0.1, 0))) : null,
        flying ? (foot("Right") ?? p.subtract(new Vector3(-0.12, GROUND_OFFSET - 0.1, 0))) : null,
      );
      this.fallFrom = Math.max(this.fallFrom, this.mesh.position.y);
      if (this.mesh.position.y <= groundY) {
        this.mesh.position.y = groundY;
        this.velocityY = 0;
        this.jumping = false;
        if (this.hazeFlight !== "air" && !this.airSlam && !this.meteor && !this.externalControl) this.feelLanding(this.fallFrom - groundY);
        if (this.hazeFlight === "air") {
          // (Down: the float clip's landing played on from where it touches down.)
          this.hazeFlight = "none";
          this.magic?.hazeHover(null);
          this.magic?.fx.flightJets(null, null, null);
          const L = HAZE_MAGIC.lift;
          // (From the floating loop: the float clip's landing taken up again.)
          if (this.character?.isCurrent("mageThrown")) this.character.play("mageFloat", false);
          if (this.character?.isCurrent("mageFloat")) {
            this.character.seekCurrent(L.land, false, L.landPace);
            this.hazeClipLeft = (this.character.clipLength("mageFloat") - L.land) / L.landPace;
            this.hazeClipFirm = L.landStill;
          }
        }
        this.landedAt = performance.now();
        this.character?.playLandSquash(); // the "juice" that makes a landing actually read as an impact
        // (Fire's meteor, down: its wave of fire where he lands.)
        if (this.meteor) {
          const p = this.mesh.position;
          this.magic?.fire.meteorImpact(new Vector3(p.x, p.y - GROUND_OFFSET, p.z));
          this.meteor = null;
          this.magicCasting = Math.max(this.magicCasting, 0.35);
        }
        this.endFireWings();
        if (this.airSlam) this.landAirSlam();
        this.airDir = null;
        this.airJumped = false;
        this.jumpLetGo = false;
        this.airTime = 0;
        this.fireFlewThisAir = false;
        if (this.noFallHurt) this.noFallHurt = false;
        else this.landFrom(this.fallFrom - groundY);
      }
      return;
    }

    if (this.hazeFlight === "charge") {
      // Gathering for a float (see hazeGather): then up, as the clip springs.
      this.hazeFlightT += dt;
      if (this.hazeFlightT >= HAZE_MAGIC.lift.charge) {
        this.hazeFlight = "air";
        this.hazeClipLeft = 0;
        this.jumping = true;
        this.jumpCount++;
        this.velocityY = HAZE_MAGIC.lift.speed * (this.magicElement === "wind" ? ELEMENT_POWER.wind.jump : this.flightKind === "fire" ? FIRE_POWER.jump : 1);
        if (this.flightKind === "fire") this.magic?.fire.jumpBlast(this.mesh.position.clone());
        this.fallFrom = this.mesh.position.y;
        if (this.flightKind === "fire") this.startFireWings();
        else if (this.magicElement === "haze") this.magic?.hazeLift(this.mesh.position.clone());
        else if (this.magicElement) {
          // The others' lift: a burst of their colour under his feet — and ice's freezes everyone close by.
          const p = this.mesh.position;
          const feet = new Vector3(p.x, p.y - GROUND_OFFSET, p.z);
          this.magic?.liftBurst(this.magicElement, feet);
          if (this.magicElement === "ice") {
            const J = ELEMENT_POWER.ice.jumpFreeze;
            this.magic?.elements.iceNova(feet, 0, J.radius, J.seconds, 0.25);
          }
        }
        return;
      }
    } else if (canJump && this.keys[" "] && this.footwork?.kind !== "roll" && !this.hazeGather()) {
      this.footwork = null;
      this.jumping = true;
      this.jumpCount++;
      this.velocityY = JUMP_SPEED;
      this.motionPulse = Math.max(this.motionPulse, 0.45); // (a rush of blur as he springs up — see MotionFx)
      this.jumpRiseFrom = this.airTime;
      this.takeOff();
      this.fallFrom = this.mesh.position.y;
      // (Thunder, ice and grass up: a plain jump, its colour bursting under his feet as he springs — and ice's freezes everyone close by.)
      if (this.magicOn && this.magicElement && !FLOATS.has(this.magicElement)) {
        const p = this.mesh.position;
        const feet = new Vector3(p.x, p.y - GROUND_OFFSET, p.z);
        this.magic?.liftBurst(this.magicElement, feet);
        if (this.magicElement === "ice") {
          const J = ELEMENT_POWER.ice.jumpFreeze;
          this.magic?.elements.iceNova(feet, 0, J.radius, J.seconds, 0.25);
        }
      }
      return;
    }

    // Off an edge (the ground falls away well below his feet): he drops — and a long enough drop hurts.
    if (this.mesh.position.y - groundY > FALL_START && !this.externalControl) {
      this.jumping = true;
      this.velocityY = 0;
      this.takeOff();
      this.fallFrom = this.mesh.position.y;
      return;
    }

    // Smoothly follow terrain height rather than snapping — keeps slopes
    // and rolling hills from causing visible pops.
    const t = Math.min(1, TERRAIN_FOLLOW_SPEED * dt);
    this.mesh.position.y = this.mesh.position.y + (groundY - this.mesh.position.y) * t;
  }
}
