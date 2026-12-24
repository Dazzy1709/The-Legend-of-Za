// src/babylon/vehicles/Horse.ts
// The horse: it waits at the safe house in Splifford, saddled and bridled. E beside it and the player walks up to its side, climbs up
// onto its back and swings round into the saddle; then it's ridden the way a horse is in Red Dead Redemption 2 — weight to it, never
// twitchy: it gathers speed and gives it up gradually, turns in curves (wider the faster it goes, it can't sidestep), leans into a
// turn, slows for a tight one, reins in when pulled back against the way it's going and only then swings round, and slows by
// itself before water or a wall ahead. Walk (C / Ctrl, or the stick pushed a little), run (moving) and sprint (Shift) are its own
// gaits — walk, trot, gallop, flat-out gallop — each clip played at the pace that keeps its hooves on the ground at the speed it's
// going, and blended into the next in step. Space jumps. E gets off: it stops, and the rider climbs down to the ground beside it.
// A hard blow or a crash at full gallop knocks the rider off.
//
// The rider's clips (horseMount, horseSit, horseDismount) are placed by their hips: the mount's and dismount's own travel is read
// off them (SkeletalCharacter's ROOT_MOTION) and the body carried along it from where it starts; sitting, the hips are held on the
// saddle — which rides the horse's back bone — so he moves with every stride. The stirrups are hung where his feet are, and the reins
// run from the bit to his hands.

import {
  AbstractMesh,
  AnimationGroup,
  AssetContainer,
  Color3,
  Matrix,
  Mesh,
  MeshBuilder,
  Quaternion,
  Scene,
  SceneLoader,
  ShadowGenerator,
  Space,
  TransformNode,
  Vector3,
} from "@babylonjs/core";
import { LoadingTracker } from "../core/LoadingTracker";
import { VEHICLES_FOLDER } from "../../content/assetPaths";
import type { EventBridge } from "../core/EventBridge";
import type { PlayerController } from "../player/PlayerController";
import type { RideState } from "./Budmobile";
import { LitMaterial } from "../world/LitMaterial";
import { isDeepWater, sampleGroundHeight, tooSteepToClimb } from "../world/TerrainBuilder";
import { outsideEladoria } from "../../content/world/coast";
import { hashenzaSolid } from "../../content/world/hashenza";
import { collidersNear, footBlocked, rayHitDistance, roundPushOut, solidBlocks } from "../core/ColliderIndex";
import { rootPathAt, type RootPath, type SkeletalCharacter } from "../characters/SkeletalCharacter";

export const HORSE_ID = "horse";
/** How close (to its middle) the player must be to get on. */
export const HORSE_INTERACT_RADIUS = 2.9;

// ---------- The model ----------
/** Model units to metres: its back (where the saddle sits) 1.46 m up, the withers 1.6 m — a horse of sixteen hands. */
const SCALE = 1.2;
/** The model's ground (its lowest hoof), and where along it (its +X runs from the nose to the tail) the back is lowest: the saddle. */
const MODEL_GROUND = -0.846;
const SADDLE_X = 0.13;
/** The barrel round the saddle as an ellipse: its middle's height and its half-width (its top is the back's, measured — see buildTack). */
const BARREL_MID = 0.08;
const BARREL_HALF_WIDTH = 0.238;
/** The rest positions of the bones the tack hangs on (rig-source/skeleton.py — model units). */
const SPINE_PIVOT = new Vector3(0.3, 0.18, 0);
const HEAD_PIVOT = new Vector3(-0.65, 0.61, 0);

// ---------- Gaits ----------
interface GaitDef {
  clip: string;
  /** Ground speed (m/s) at the clip's own pace. */
  natural: number;
  minRate: number;
  maxRate: number;
  /** Where in its cycle (0-1) the left hind hoof touches down — clips are switched in step by it. */
  leftHind: number;
}
type GaitName = "walk" | "trot" | "run" | "sprint";
const GAITS: Record<GaitName, GaitDef> = {
  // (Their strides and cycles as scripts/build-horse.mjs makes them — keep the two in step.)
  walk: { clip: "walk", natural: (1.42 / 1.0) * SCALE, minRate: 0.6, maxRate: 1.75, leftHind: 0 },
  trot: { clip: "trot", natural: (2.0 / 0.7) * SCALE, minRate: 0.72, maxRate: 1.58, leftHind: 0.52 },
  run: { clip: "run", natural: (3.7 / 0.5) * SCALE, minRate: 0.52, maxRate: 1.35, leftHind: 0 },
  sprint: { clip: "sprint", natural: (4.8 / (14 / 30)) * SCALE, minRate: 0.8, maxRate: 1.35, leftHind: 0 },
};
/** Speeds (m/s) it settles at: walking, at a trot (the stick half pushed), running, sprinting. */
const WALK_SPEED = 2.4;
const TROT_SPEED = 3.9;
const RUN_SPEED = 6.5; // (just moving: an easy gallop — 2026-11-29, the user: slower; flat out is Shift's)
const SPRINT_SPEED = 14;
/** Into the next gait up past the first speed, back down below the second (no flicking between two at one speed). */
const GAIT_UP: Record<GaitName, number> = { walk: 2.9, trot: 5.2, run: 11.2, sprint: Infinity };
const GAIT_DOWN: Record<GaitName, number> = { walk: 0, trot: 2.55, run: 4.8, sprint: 10.6 };
/**
 * The rider's own rise and fall in the saddle (m), and how many times a cycle: barely at a walk, posting twice a stride at the trot,
 * once a stride at the gallop — a little less flat out, crouched.
 */
const RIDER_BOUNCE: Record<GaitName, { amount: number; perCycle: number; lag: number }> = {
  walk: { amount: 0.018, perCycle: 2, lag: 0.1 },
  trot: { amount: 0.05, perCycle: 2, lag: 0.12 },
  run: { amount: 0.065, perCycle: 1, lag: 0.35 },
  sprint: { amount: 0.05, perCycle: 1, lag: 0.35 },
};
/** How long one gait's clip takes to hand over to the next (s). */
const GAIT_FADE = 0.32;
/** Getting going and giving it up (m/s²): up to a run, up from a run to a sprint, easing off, and reined in hard. */
const ACCEL = 4.4;
const ACCEL_SPRINT = 3.2;
const DECEL = 4.2;
const BRAKE = 8;
/** How fast its acceleration itself changes (per s) — the push into a gallop and the easing off come on smoothly, never at once. */
const ACCEL_RESPONSE = 4.5;
/** Its quickest turn (rad/s): on the spot, walking, at a run, flat out — the faster, the wider its curve. */
const TURN_PIVOT = 1.8;
const TURN_WALK = 1.9;
const TURN_RUN = 1.3;
const TURN_SPRINT = 0.9;
/** How sharply it answers the reins (the turn it wants, per radian off), and how quickly its turning itself comes and goes. */
const TURN_GAIN = 2.6;
const TURN_RESPONSE = 5.5;
/** Pulled back against the way it's going (radians off): it's reined in, and swings round only once it's slow. */
const REIN_BACK = 2.3;
/** Its lean into a turn, and how much the rider takes of the horse's own lean and slope. */
const MAX_LEAN = 0.15;
/** Its middle's height off the ground: what the collider stands on; and how far ahead its chest and head reach, from its middle (m). */
const COLLIDER_HEIGHT = 1.05;
const CHEST_REACH = 1.2;
/** Front and back hooves along it (m from the saddle) — the slope it stands on is read under them. */
const FRONT_HOOVES = 0.55;
const BACK_HOOVES = 0.8;
/** …and either side of its middle (m); and how far ahead and behind there its hooves plant and push off, at most (m). */
const HOOF_SPREAD = 0.16;
const STRIDE_REACH = 0.72;
/** Slamming into a wall faster than this (m/s) throws the rider. */
const CRASH_SPEED = 10.5;

// ---------- Jumping ----------
/**
 * The jump, in three parts on the rig's jump clip (its seconds): gathering and pushing off (from standing, from its crouch; at a
 * gallop, already into the push), all four hooves off the ground (LIFT_OFF to TOUCH_DOWN — stretched over the flight, however long that
 * is, the legs tucked under it the while), and landing — front hooves first — into the stride again (to JUMP_END).
 */
const JUMP_FROM_STANDING = 0.24;
/** Running, it's picked up just as the hind hooves push off (the front ones already up): the gait's own legs, at its own pace, carry it
 * that far — the clip's planted stride before that was paced for a slow approach, and its hooves skated as the horse ran on. */
const JUMP_FROM_RUNNING = 0.32;
/** Faster than this (m/s) it's a running jump. */
const RUNNING_JUMP = 2.2;
/**
 * How fast (m/s, at the clip's own pace) the clip's planted hooves go back under it: the hind ones pushing off, the front ones landing.
 * Played at the horse's speed over these, a planted hoof stays where it's planted.
 */
const PUSH_OFF_SLIDE = (0.62 / 0.3) * SCALE;
const LANDING_SLIDE = (0.55 / 0.2) * SCALE;
/** Where the landing hands back to the stride: the front hooves down, before the clip's hind ones land all but standing still (its
 * approach was a slow one) — and where each gait's cycle is taken up there: its front hooves on the ground, its hind ones coming. */
const LAND_HANDBACK = 0.97;
/**
 * A running jump waits (a moment at most — MAX_JUMP_WAIT) for its stride to bring its hind hooves under it, as a horse times its jump:
 * where in each gait's cycle they're both down (or the one that'll push) — so the gait's legs hand over to the clip's, both pushing off.
 */
const PUSH_WINDOW: Record<GaitName, [number, number]> = { walk: [0.5, 0.64], trot: [0.08, 0.3], run: [0.08, 0.2], sprint: [0.07, 0.18] };
const MAX_JUMP_WAIT = 0.45;
const LANDING_PHASE: Record<GaitName, number> = { walk: 0.3, trot: 0.1, run: 0.45, sprint: 0.45 };
const LIFT_OFF = 0.44;
const TOUCH_DOWN = 0.9;


/** Its flight: how long (s) and how high its arc rises over the clip's own spring (m) — from standing, and flat out at a run. */
// (2026-11-29, the user: more like Red Dead's — a real bound at speed, only a hop from standing.)
const FLIGHT_STANDING = 0.45;
const FLIGHT_RUNNING = 0.7; // (0.8, ARC 0.85 till 2026-11-29: the user found it too high and floaty)
const ARC_STANDING = 0.26;
const ARC_RUNNING = 0.62;
/** The arc's time warped (peak at 0.5^(1/x) ≈ 42 % of the flight): quicker up, a longer heavier fall — a big animal's weight. */
const ARC_WARP = 0.8;
/** In the air: what's lower than this under its belly (above the jump's lift) it passes over — a fence, a low wall, a bench. */
const JUMP_CLEARS = 0.8;
/** The rider gives with the landing (m, down into the saddle) and comes back up over LANDING_SETTLE s. */
const LANDING_GIVE = 0.09;
const LANDING_SETTLE = 0.45;
/** The landing takes this share of its speed. */
const LANDING_LOSS = 0.12;
/** Never a jump straight up: it bounds forward at least this fast (m/s) while it's in the air. */
const JUMP_LEAST_SPEED = 4.5;

// ---------- The rider ----------
/** His hips over the saddle's top (m): sitting bones to the hip joint. */
const SEAT_LIFT = 0.1;
/** The climb (horseMount): how high its feet end up (m over where it starts) — the horse's back is set to meet it. */
const CLIMB_TOP = 1.5;
/** Walking up to its side to climb on (m/s), and how long swinging round into the saddle takes (s). */
const APPROACH_SPEED = 2.1;
const SETTLE_SECONDS = 0.8;
/** Getting down: rising from the saddle to crouch on its back facing out (s); how far into the clip he's standing (clip s); its pace. */
const RISE_SECONDS = 0.45;
const DISMOUNT_UNTIL = 1.42;
const DISMOUNT_RATE = 1.15;
const MOUNT_RATE = 1.05;
/** Leaning forward over its neck (radians, through the spine): at a run, flat out. */
const LEAN_RUN = 0.1;
const LEAN_SPRINT = 0.34;
/** Knocked off: the flight (s), how far out (m). */
const THROWN_SECONDS = 0.55;
const THROWN_OUT = 2.3;
/** The roll he comes out of it in: at the pace of the player's own (PlayerController's ROLL_PACE). */
const ROLL_PACE = 1.9;
/** The capsule (and camera) under his hips by this much while riding — the camera looks at his shoulders. */
const CAPSULE_BELOW_HIPS = 0.85;
/** Riding, the view a little further out (m); flat out it closes in on him by this much — and eases back out as it slows. */
const RIDE_CAMERA_EXTRA = 1.3;
const SPRINT_ZOOM_IN = 1.2;
/** A stirrup's tread under its middle (m) — the foot's sole stands on it. */
const STIRRUP_DROP = 0.046;

/** How far a hoof may stand in the ground (m) before the horse is lifted for it — the grass hides that much. */
const HOOF_SINK_OK = 0.006;
/** The fastest the horse is lifted for its hooves (m/s) — and let back down at 60 % of it. */
const HOOF_LIFT_RATE = 0.3;
/** Each hoof's toe and heel under its fetlock (the hoof bone's pivot) — model units, from the rig's skeleton. */
const HOOF_TIPS: [string, Vector3[]][] = [
  ["FL", [new Vector3(-0.04, -0.116, 0), new Vector3(0.035, -0.112, 0)]],
  ["FR", [new Vector3(-0.04, -0.116, 0), new Vector3(0.035, -0.112, 0)]],
  ["BL", [new Vector3(-0.04, -0.116, 0), new Vector3(0.035, -0.112, 0)]],
  ["BR", [new Vector3(-0.065, -0.116, 0), new Vector3(0.015, -0.112, 0)]],
];

type Phase = "idle" | "approach" | "climb" | "settle" | "riding" | "stopping" | "rise" | "descend" | "thrown";

const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));
const angleDelta = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Every node from the top of `node`'s hierarchy down to it given a fresh world matrix (the pose just set this frame, not the last one's). */
function freshWorld(node: TransformNode): Matrix {
  const chain: TransformNode[] = [];
  for (let n: TransformNode | null = node; n; n = n.parent as TransformNode | null) chain.push(n);
  for (let i = chain.length - 1; i >= 0; i--) chain[i].computeWorldMatrix(true);
  return node.getWorldMatrix();
}
function freshPosition(node: TransformNode): Vector3 {
  freshWorld(node);
  return node.getAbsolutePosition().clone();
}

export class Horse {
  /** Its stall: the safe house in Splifford — where it waits, and goes back to. */
  private readonly home: { x: number; z: number; yaw: number };
  private readonly root: TransformNode;
  private readonly collider: Mesh;
  private readonly position: Vector3;
  private yaw: number;
  private pitch = 0;
  private roll = 0;
  private speed = 0;
  private accel = 0;
  private yawRate = 0;
  private phase: Phase = "idle";
  private loaded = false;

  // The model and its clips.
  private meshes: AbstractMesh[] = [];
  private bones = new Map<string, TransformNode>();
  private clips = new Map<string, AnimationGroup>();
  private weights = new Map<AnimationGroup, number>();
  private gait: GaitName | "idle" = "idle";
  private jump: { t: number; part: "takeoff" | "air" | "land"; air: number; flight: number; arc: number } | null = null;
  private jumpHeld = false;
  private lift = 0;
  /** The camera's swing and the blur's surge (0-1), as the jump lands or it kicks into a gallop. */
  private pulse = 0;
  private headTurn = 0;

  // Tack.
  private saddleTop: TransformNode | null = null;
  private stirrupLeft: { leather: Mesh; iron: Mesh; hang: TransformNode } | null = null;
  private stirrupRight: { leather: Mesh; iron: Mesh; hang: TransformNode } | null = null;
  private reins: { left: Mesh; right: Mesh; bitLeft: TransformNode; bitRight: TransformNode; hornLeft: TransformNode; hornRight: TransformNode } | null = null;
  private leather: LitMaterial | null = null;
  private loose: Mesh[] = [];

  // The rider.
  private side = 1;
  private approach: { from: Vector3; to: Vector3; yaw: number; t: number; seconds: number } | null = null;
  private clip: { t: number; start: Vector3; yaw: number; path: RootPath | null; seconds: number; lift: number; liftTo: number; toesFix: number } | null = null;
  private settle: { t: number; hipsFrom: Vector3; yawFrom: number } | null = null;
  private rise: { t: number; rootFrom: Vector3; yawFrom: number; rootTo: Vector3; yawTo: number } | null = null;
  private thrown: { t: number; from: Vector3; to: Vector3; yaw: number; rolled: boolean; rollT: number; rollFrom: number; rollUntil: number; rollPath: RootPath | null } | null = null;
  private cameraRadiusBefore = 8;
  private cameraExtra = 0;
  private lastHealth = 0;
  private riderLean = 0;
  private lastDt = 1 / 60;
  private readonly afterAnimations;

  constructor(
    private scene: Scene,
    home: { x: number; z: number; yaw: number },
    private player: PlayerController,
    private bridge: EventBridge,
    /** True while getting on or off (the player's own input held off), false after. */
    private onSequence: (running: boolean) => void,
    private shadows: ShadowGenerator | null,
  ) {
    this.home = { ...home };
    this.yaw = home.yaw;
    this.position = new Vector3(home.x, sampleGroundHeight(home.x, home.z), home.z);
    this.root = new TransformNode("horse-rig", scene);
    this.root.rotationQuaternion = Quaternion.Identity();
    // What walls and fences stop: a round body at its middle (its chest is looked ahead of it — see move).
    this.collider = MeshBuilder.CreateBox("horse-collider", { width: 0.8, height: 1.2, depth: 2.2 }, scene);
    this.collider.isVisible = false;
    this.collider.isPickable = false;
    this.collider.checkCollisions = false;
    this.collider.ellipsoid = new Vector3(0.55, 0.5, 0.55);
    this.afterAnimations = scene.onAfterAnimationsObservable.add(() => this.afterPose());
    void this.load();
    this.applyTransform();
  }

  // ---------- Queries ----------

  /** Ridden (or being got on or off). */
  hasRider(): boolean {
    return this.phase !== "idle";
  }
  isParked(): boolean {
    return this.phase === "idle" && this.loaded;
  }
  /** Its middle on the ground — for the prompt and the minimap. While ridden, moved by GameEngine's bounds too. */
  getPosition(): Vector3 {
    return this.position;
  }
  getYaw(): number {
    return this.yaw;
  }
  /** How hard it's going (for the motion blur): from about half (just short of any blur) at a run up past one flat out — surging as it kicks on, and with each stride. */
  speedShare(): number {
    if (!this.riding()) return 0;
    // (The view closes in first as it gathers speed — the blur comes on after, and grows as it nears its top speed.)
    const flatOut = clamp01((this.speed - RUN_SPEED) / (SPRINT_SPEED - RUN_SPEED));
    const blur = smooth(clamp01((flatOut - 0.3) / 0.7));
    if (blur <= 0) return 0;
    return 0.45 + blur * 0.72 + Math.max(0, this.accel) * 0.05 * blur;
  }
  /** The blur's quick pulse (a jump's landing, kicking into a sprint). */
  motionPulse(): number {
    return this.pulse;
  }
  private riding(): boolean {
    return this.phase === "riding" || this.phase === "stopping";
  }
  private rideState(): RideState {
    if (this.phase === "idle") return "parked";
    if (this.phase === "approach" || this.phase === "climb" || this.phase === "settle") return "mounting";
    if (this.riding()) return "riding";
    return "dismounting";
  }
  private setPhase(phase: Phase) {
    const before = this.rideState();
    this.phase = phase;
    if (this.rideState() !== before) this.bridge.emit("rideChanged", { state: this.rideState(), canDismount: this.riding(), vehicle: "horse" });
  }

  // ---------- Getting on and off ----------

  /** E beside it: he walks up to its side (the nearer), climbs up, and swings round into the saddle. */
  mount() {
    if (this.phase !== "idle" || !this.loaded || this.player.isDead()) return;
    const character = this.player.getCharacter();
    if (!character) return;
    void character.loadAnimation("horseMount");
    void character.loadAnimation("horseSit");
    void character.loadAnimation("horseSitSword");
    void character.loadAnimation("horseDismount");
    void character.loadAnimation("moveRollStanding");
    void character.loadAnimation("jumpingForward");
    const me = this.player.getPosition();
    const right = new Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const toMe = me.x - this.position.x;
    const toMeZ = me.z - this.position.z;
    // (The nearer side — unless something stands there: a wall, a cart, the water.)
    const nearer = toMe * right.x + toMeZ * right.z >= 0 ? 1 : -1;
    this.side = this.sideClear(nearer, 0.6) ? nearer : this.sideClear(-nearer, 0.6) ? -nearer : nearer;
    this.setPhase("approach");
    this.onSequence(true);
    // A blade in his hand: put away as he walks up to it (he needs both hands to climb) — and taken out again once he's in the saddle.
    this.bladeWasOut = this.player.bladeDrawn();
    this.ridesWithBlade = this.player.hasBladeEquipped();
    if (this.bladeWasOut) this.player.setRideBlade(true);
    this.player.setExternalControl(true);
    if (this.bladeWasOut) {
      this.sheathing = true;
      this.player.sheathBlade(() => {
        this.sheathing = false;
        this.player.setRideBlade(false);
      });
    }
    this.lastHealth = this.player.getCurrentHealth();
    this.speed = 0;
    this.accel = 0;
    this.yawRate = 0;
    const climbYaw = Math.atan2(-right.x * this.side, -right.z * this.side); // (facing the horse, across it)
    const start = this.climbStart(climbYaw, character);
    const from = new Vector3(me.x, sampleGroundHeight(me.x, me.z), me.z);
    const distance = Math.hypot(start.x - from.x, start.z - from.z);
    this.approach = { from, to: start, yaw: climbYaw, t: 0, seconds: Math.max(0.3, (distance / APPROACH_SPEED) * 1.6) }; // (eased out: it starts at about his walking pace and slows into place)
    if (distance > 0.12) character.play("playerWalk", true, undefined, 1);
    this.cameraRadiusBefore = this.player.camera.radius;
  }

  /** His blade: out when he came to get on; one equipped to ride with (drawn in the saddle); being put away or taken out now. */
  private bladeWasOut = false;
  private ridesWithBlade = false;
  private sheathing = false;
  private drawing = false;
  private sheathedAt = 0;

  /** E while riding: it stops (reined in, if it's going), and he climbs down to one side — the left, unless something's in the way there. */
  requestDismount(): boolean {
    if (!this.riding()) return false;
    this.setPhase("stopping");
    return true;
  }

  /** Off at once, nothing played (he was killed, a scene takes him elsewhere): on the ground beside it. */
  forceDismount() {
    if (this.phase === "idle") return;
    this.putBladeAwayNow();
    const character = this.player.getCharacter();
    const spot = this.besideSpot(this.sideClear(-1, 1.3) ? -1 : 1, 1.3);
    this.player.getPosition().set(spot.x, spot.y + 1, spot.z);
    this.player.setFacingYaw(this.yaw);
    if (character) character.setOrientation(this.yaw, 0, 0);
    this.endRide();
  }

  /** Knocked off — a hard blow, a crash at full gallop: thrown out to the side, a roll as he lands, and back on his feet. */
  knockOff(toward?: number) {
    if (!this.riding()) return;
    const character = this.player.getCharacter();
    if (!character) {
      this.forceDismount();
      return;
    }
    this.putBladeAwayNow();
    const side = toward ?? (this.sideClear(1, THROWN_OUT) ? 1 : -1);
    const from = this.hipsWorld(character) ?? this.position.add(new Vector3(0, 1.6, 0));
    const right = new Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const forward = new Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    // (Out to the side, and on the way it was going — the speed it had carries him.)
    const out = right.scale(side * THROWN_OUT).add(forward.scale(Math.min(3, this.speed * 0.22)));
    const toX = this.position.x + out.x;
    const toZ = this.position.z + out.z;
    const to = new Vector3(toX, sampleGroundHeight(toX, toZ), toZ);
    this.thrown = { t: 0, from, to, yaw: Math.atan2(out.x, out.z), rolled: false, rollT: 0, rollFrom: 0, rollUntil: 1, rollPath: null };
    this.speed *= 0.4;
    this.accel = 0;
    this.player.shake(0.35, 0.45);
    this.player.kickCamera({ beta: 0.03, fov: 0.05, dur: 0.6, rise: 0.08 });
    this.pulse = 1;
    character.play("jumpingForward", false, undefined, 0.8);
    character.seekCurrent(0.3, false, 0.8);
    this.setPhase("thrown");
    this.onSequence(true);
  }

  /** His blade back in its sheath this instant (thrown off, taken off by a scene) — the clips that were putting it away or out dropped. */
  private putBladeAwayNow() {
    if (this.player.bladeDrawn() || this.drawing || this.sheathing) this.player.stowBladeNow();
    this.player.setRideBlade(false);
    this.drawing = this.sheathing = false;
  }

  private endRide() {
    this.approach = this.clip = this.settle = this.rise = this.thrown = null;
    this.jump = null;
    this.jumpWait = -1;
    this.player.rideCamera = null;
    this.player.camera.radius = Math.max(this.cameraRadiusBefore, this.player.camera.radius - this.cameraExtra);
    this.cameraExtra = 0;
    this.player.setExternalControl(false);
    this.setPhase("idle");
    this.onSequence(false);
    this.speed = 0;
    this.accel = 0;
    this.yawRate = 0;
  }

  /** Whether it would stand clear at (x, z) facing `yaw`: nothing solid along its body, no deep water, no step under it. */
  fitsAt(x: number, z: number, yaw: number): boolean {
    const ground = sampleGroundHeight(x, z);
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const nearby = (collidersNear(x, z, 4) ?? []).filter((m) => m !== this.collider && m.isEnabled() && m.checkCollisions);
    for (const along of [-1.15, -0.5, 0, 0.6, 1.25]) {
      for (const across of [-0.4, 0, 0.4]) {
        const px = x + fx * along + fz * across;
        const pz = z + fz * along - fx * across;
        const h = sampleGroundHeight(px, pz);
        if (Math.abs(h - ground) > 0.7 || isDeepWater(px, pz) || outsideEladoria(px, pz) || footBlocked(px, pz, 0.25, ground)) return false;
        for (const m of nearby) {
          const box = m.getBoundingInfo().boundingBox;
          if (box.maximumWorld.y < ground + 0.3 || box.minimumWorld.y > ground + 2.2) continue;
          if (px > box.minimumWorld.x - 0.2 && px < box.maximumWorld.x + 0.2 && pz > box.minimumWorld.z - 0.2 && pz < box.maximumWorld.z + 0.2) return false;
        }
      }
    }
    return true;
  }

  /** Stood at a spot (called to the player at a Werkstatt). */
  setPose(pose: { x: number; z: number; yaw: number }) {
    if (this.phase !== "idle") this.forceDismount();
    this.lastGround = null;
    this.fall = 0;
    this.position.set(pose.x, sampleGroundHeight(pose.x, pose.z), pose.z);
    this.yaw = pose.yaw;
    this.speed = this.accel = this.yawRate = this.pitch = this.roll = 0;
    this.applyTransform();
  }

  /** Where it stands and which way it faces — for saving. (Ridden: where it is under him.) */
  getPose(): { x: number; z: number; yaw: number } {
    return { x: this.position.x, z: this.position.z, yaw: this.yaw };
  }

  /** Back to its stall at the safe house, standing (a new game). */
  returnHome() {
    if (this.phase !== "idle") this.forceDismount();
    this.position.set(this.home.x, sampleGroundHeight(this.home.x, this.home.z), this.home.z);
    this.yaw = this.home.yaw;
    this.speed = this.accel = this.yawRate = this.pitch = this.roll = 0;
    this.applyTransform();
  }

  // ---------- Per frame ----------

  /** Before the player's own update (he's placed on it). */
  update(dt: number) {
    dt = Math.min(dt, 0.1);
    this.lastDt = dt;
    this.pulse = Math.max(0, this.pulse - dt * 2.2);
    if (!this.loaded) return;
    // Out of sight and far off: nothing to draw or pose. (Left behind, it goes home to the safe house meanwhile.)
    const me = this.player.getPosition();
    const away = Math.hypot(me.x - this.position.x, me.z - this.position.z);
    if (this.phase === "idle") {
      // (It stays wherever it was left — through scenes, deaths and a reload — only out of sight it isn't drawn or posed.)
      const shown = away < 160;
      if (shown !== this.root.isEnabled()) {
        this.root.setEnabled(shown);
        for (const m of this.loose) m.setEnabled(shown);
        for (const g of this.clips.values()) if (g.isPlaying || g.isStarted) shown ? g.restart() : g.pause();
      }
      if (!shown) return;
    }
    if (this.riding()) this.ride(dt);
    else this.speed = Math.max(0, this.speed - BRAKE * dt);
    this.settleOnGround(dt);
    this.applyTransform();
    this.animate(dt);
    this.updateRiderTimers(dt);
    this.updateCamera(dt);
  }

  /** The controls, as a rider gives them. */
  private ride(dt: number) {
    const input = this.player.getFlightInput();
    const push = Math.min(1, Math.hypot(input.x, input.z));
    const stopping = this.phase === "stopping";
    let target = 0;
    let wantYaw = this.yaw;
    if (push > 0.08 && !stopping) {
      wantYaw = Math.atan2(input.x, input.z);
      target = input.boost ? SPRINT_SPEED : input.walk ? WALK_SPEED : push < 0.6 ? lerp(WALK_SPEED, TROT_SPEED, clamp01((push - 0.08) / 0.5)) : RUN_SPEED;
    }
    const off = angleDelta(this.yaw, wantYaw);
    // (Against a wall head on: it stands, till it's turned off it — or let go.)
    if (this.blockedYaw !== null && (push <= 0.08 || Math.abs(angleDelta(this.yaw, this.blockedYaw)) > 0.3 || Math.abs(off) > 0.5)) this.blockedYaw = null;
    if (this.blockedYaw !== null && Math.abs(off) <= 0.5) target = 0;
    // Pulled back against the way it's going: reined in — it swings round only once it's slow.
    const reinedIn = push > 0.08 && Math.abs(off) > REIN_BACK && this.speed > 2.2;
    if (reinedIn) target = 0;
    // A tight turn at a run: it gives up some speed through it.
    if (this.speed > 5) target *= 1 - 0.28 * smooth(clamp01((Math.abs(off) - 0.5) / 1.1));
    // Water, a wall, a cliff a little way ahead: it slows by itself before it.
    const look = Math.max(2.2, this.speed * 0.85);
    if (this.speed > 3) {
      // (Looked for ten times a second, not every frame.)
      this.aheadCheck -= dt;
      if (this.aheadCheck <= 0) {
        this.aheadCheck = 0.1;
        this.aheadBlocked = this.blockedAhead(look);
      }
      if (this.aheadBlocked && !this.jump) target = Math.min(target, 2.6);
    } else this.aheadBlocked = false;
    // Its acceleration eases toward what it's asked (so speeding up and slowing down both come on smoothly).
    const want = target - this.speed;
    const up = this.speed >= RUN_SPEED - 0.3 ? ACCEL_SPRINT : ACCEL;
    const wantAccel = want >= 0 ? Math.min(up, want * 1.8) : Math.max(-(reinedIn || stopping ? BRAKE : DECEL), want * 1.8);
    if (wantAccel > this.accel + 1.5 && this.speed > RUN_SPEED - 1 && target >= SPRINT_SPEED) this.pulse = Math.max(this.pulse, 0.55); // (kicked on into a gallop)
    this.accel += (wantAccel - this.accel) * Math.min(1, dt * (wantAccel < this.accel ? ACCEL_RESPONSE * 1.6 : ACCEL_RESPONSE));
    if (this.jump) {
      // (No pushing off in the air — but it carries on forward: a jump bounds over, it doesn't hop on the spot.)
      this.accel = Math.min(this.accel, 0);
      // (From standing, gathering: up to the pace its planted hind hooves push back at — so they push, not slide.)
      if (this.jump.part === "air") this.speed = Math.max(this.speed, JUMP_LEAST_SPEED);
    }
    this.speed = Math.max(0, Math.min(SPRINT_SPEED * 1.05, this.speed + this.accel * dt));
    if (this.speed < 0.05 && target === 0) this.speed = 0;

    // Turning: never faster than it can at the pace it's going, and its turning itself eased in and out — curves, not corners.
    const fast = this.speed;
    const most =
      fast < 0.6 ? TURN_PIVOT : fast < WALK_SPEED ? TURN_WALK : fast < RUN_SPEED ? lerp(TURN_WALK, TURN_RUN, (fast - WALK_SPEED) / (RUN_SPEED - WALK_SPEED)) : lerp(TURN_RUN, TURN_SPRINT, clamp01((fast - RUN_SPEED) / (SPRINT_SPEED - RUN_SPEED)));
    let wantRate = push > 0.08 && !stopping && !reinedIn ? Math.max(-most, Math.min(most, off * TURN_GAIN)) : 0;
    if (this.jump) wantRate *= 0.3;
    this.yawRate += (wantRate - this.yawRate) * Math.min(1, dt * TURN_RESPONSE);
    this.yaw += this.yawRate * dt;

    // Space: a jump (pressed, not held) — running, timed to its stride (see PUSH_WINDOW).
    if (input.up && !this.jumpHeld && !this.jump && !stopping && this.jumpWait < 0) this.jumpWait = 0;
    this.jumpHeld = input.up;
    if (this.jumpWait >= 0 && !this.jump) {
      this.jumpWait += dt;
      const g = this.gait;
      const clip = g === "idle" ? null : this.clips.get(GAITS[g].clip);
      const phase = clip ? this.cyclePhase(clip) : 0;
      const inStep = g === "idle" || this.speed <= RUNNING_JUMP || (phase >= PUSH_WINDOW[g][0] && phase <= PUSH_WINDOW[g][1]);
      if (inStep || this.jumpWait >= MAX_JUMP_WAIT) {
        this.jumpWait = -1;
        this.startJump();
      }
    }

    this.move(dt);
    // Got off: stopped (near enough) — now down he climbs.
    if (stopping && this.speed < 0.45 && !this.jump) this.beginRise();
    // A hard blow (a fifth of his health or more at once) knocks him off.
    const health = this.player.getCurrentHealth();
    if (this.lastHealth - health >= this.player.getMaxHealth() * 0.2 && health > 0) this.knockOff();
    this.lastHealth = health;
  }

  private startJump() {
    const gallop = clamp01(this.speed / RUN_SPEED);
    const running = this.speed > RUNNING_JUMP;
    // (From standing: off at once at the pace its planted hind hooves push back at — they push, they don't slide.)
    if (!running) this.speed = Math.max(this.speed, PUSH_OFF_SLIDE);
    this.jump = { t: running ? JUMP_FROM_RUNNING : JUMP_FROM_STANDING, part: "takeoff", air: 0, flight: lerp(FLIGHT_STANDING, FLIGHT_RUNNING, gallop), arc: lerp(ARC_STANDING, ARC_RUNNING, gallop) };
    // (Played at its own pace from there — its clock kept here alongside. Held at a pace of nothing and moved on by hand, Babylon
    // ignored the frames it was sent to and the legs stood still through the jump.)
    const clip = this.clips.get("jump");
    if (clip) {
      clip.stop();
      clip.play(false);
      clip.speedRatio = this.jumpRate();
      this.seek(clip, this.jump.t);
    }
  }

  /** The jump clip's pace now: over its push off and its landing, matched to the horse's speed (a planted hoof stays put); in the air, its flight stretched over the arc's. */
  private jumpRate(): number {
    const j = this.jump;
    if (!j) return 1;
    if (j.part === "air") return (TOUCH_DOWN - LIFT_OFF) / j.flight;
    return Math.max(0.9, this.speed / (j.part === "takeoff" ? PUSH_OFF_SLIDE : LANDING_SLIDE));
  }
  /** The jump just over: the stride taken up in step with its landing (see LANDING_PHASE). */
  private landSync = false;
  /** A jump asked for, waiting for its stride (s waited; -1: none). */
  private jumpWait = -1;

  /** Forward along its heading, as far as nothing stops it: walls and fences, water and the island's edge, ground too steep, a tree. */
  private move(dt: number) {
    const forward = new Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const step = forward.scale(this.speed * dt);
    const from = this.position.clone();
    if (step.lengthSquared() < 1e-10) return;
    // The chest, ahead of its middle: kept off walls, posts and low things (the round collider only covers its middle).
    const hit = this.nearestAhead(CHEST_REACH + step.length());
    let crashed = false;
    if (hit !== null && hit < CHEST_REACH + step.length()) {
      const room = Math.max(0, hit - CHEST_REACH);
      // (A crash only into something tall: a fence or a low wall it pulls up at — it can be jumped.)
      if (this.speed > CRASH_SPEED && room < step.length() * 0.5 && this.nearestAhead(CHEST_REACH + step.length(), [1.25]) !== null) crashed = true;
      step.scaleInPlace(room / Math.max(1e-6, step.length()));
      if (room <= 0.001) {
        this.speed = 0;
        this.accel = 0;
      }
    }
    // (In a jump the collider's drawn up under its belly — tucked hooves — so what's below that, it sails over.)
    const airborne = !!this.jump;
    this.collider.ellipsoid.y = airborne ? (COLLIDER_HEIGHT + 0.5 - JUMP_CLEARS) / 2 : 0.5;
    this.collider.position.set(this.position.x, this.position.y + (airborne ? (COLLIDER_HEIGHT + 0.5 + JUMP_CLEARS) / 2 : COLLIDER_HEIGHT) + this.lift, this.position.z);
    this.collider.computeWorldMatrix(true);
    this.collider.surroundingMeshes = collidersNear(this.position.x, this.position.z, 8 + step.length());
    this.collider.moveWithCollisions(step);
    this.position.x = this.collider.position.x;
    this.position.z = this.collider.position.z;
    // The things with no collider of their own: deep water, the edge of Eladoria, Hashenza's houses, a ruin's blocks, ground too steep.
    const feetY = this.position.y + this.lift;
    const barred = (x: number, z: number) => {
      const cx = x + forward.x * CHEST_REACH;
      const cz = z + forward.z * CHEST_REACH;
      return isDeepWater(cx, cz) || outsideEladoria(cx, cz) || hashenzaSolid(cx, cz, 0.4) || solidBlocks(cx, cz, 0.4, feetY) || solidBlocks(x, z, 0.5, feetY) || (!this.jump && tooSteepToClimb(from.x, from.z, x, z));
    };
    if (!barred(from.x, from.z) && barred(this.position.x, this.position.z)) {
      this.position.x = from.x;
      this.position.z = from.z;
      if (this.speed > CRASH_SPEED) crashed = true;
      this.speed = Math.min(this.speed, 0.5);
      this.accel = Math.min(0, this.accel);
    }
    for (const [x, z, r] of [
      [this.position.x, this.position.z, 0.5],
      [this.position.x + forward.x * CHEST_REACH * 0.8, this.position.z + forward.z * CHEST_REACH * 0.8, 0.3],
    ] as const) {
      const out = roundPushOut(x, z, r, feetY);
      if (out) {
        this.position.x += out.x - x;
        this.position.z += out.z - z;
      }
    }
    // Its real speed, after whatever stopped it: what the hooves keep pace with. Pressed against something head on, it stands (no
    // walking on the spot) — till it's turned away.
    // (Only a step worth the name counts: the collisions drop a move shorter than their own tolerance, and a horse just setting off
    // read as blocked and never got going.)
    const moved = Math.hypot(this.position.x - from.x, this.position.z - from.z) / Math.max(1e-4, dt);
    const blocked = step.length() > 0.01 && moved < this.speed * 0.35;
    this.pressed = blocked ? this.pressed + dt : 0;
    if (this.pressed > 0.12) {
      this.speed = Math.min(this.speed, moved);
      this.accel = Math.min(0, this.accel);
      this.blockedYaw = this.yaw;
    } else if (moved < this.speed * 0.6 && step.length() > 0.01) this.speed = Math.max(moved, this.speed * 0.6);
    if (crashed && this.riding()) {
      this.speed = 0;
      this.accel = 0;
      this.knockOff();
    }
  }

  private pressed = 0;
  /** Which way it was facing when it came up against something head on: it won't push on that way till it's turned off it. */
  private blockedYaw: number | null = null;
  private aheadCheck = 0;
  private aheadBlocked = false;

  /**
   * How far ahead of its middle the nearest solid thing is, within `length` (null: nothing) — looked for across its chest's width
   * and at two heights: a wall, a lamp post, a well's low wall, a bench.
   */
  private nearestAhead(length: number, heights = this.jump ? [JUMP_CLEARS, 1.4] : [0.6, 1.25]): number | null {
    const f = new Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const right = new Vector3(f.z, 0, -f.x);
    const solid = (m: AbstractMesh) => m.checkCollisions && m !== this.collider && m.isEnabled() && m.name !== "player";
    let best: number | null = null;
    for (const height of heights) {
      for (const across of [-0.32, 0, 0.32]) {
        const from = this.position.add(new Vector3(right.x * across, height + this.lift, right.z * across));
        const d = rayHitDistance(this.scene, from, f, length, solid);
        if (d !== null && (best === null || d < best)) best = d;
      }
    }
    return best;
  }

  /** Whether something it can't go through stands `distance` ahead (or the ground falls into water there). */
  private blockedAhead(distance: number): boolean {
    const f = new Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const x = this.position.x + f.x * (distance + CHEST_REACH);
    const z = this.position.z + f.z * (distance + CHEST_REACH);
    if (isDeepWater(x, z) || outsideEladoria(x, z) || hashenzaSolid(x, z, 0.4)) return true;
    // (Something tall: slowed for well before it. Something low — a fence — only close to: it may be jumped.)
    return this.nearestAhead(distance + CHEST_REACH, [1.25]) !== null || this.nearestAhead(distance * 0.45 + CHEST_REACH, [0.6]) !== null;
  }

  /** Its height and slope from the ground under its hooves, front and back; the jump's lift over it; the lean into a turn. */
  private settleOnGround(dt: number) {
    const f = new Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    // (Under each pair of hooves, the higher of the two sides — so on a side slope or a bump the uphill hoof isn't the one left in the
    // ground. Read off the land as it goes by, smooth: the hooves themselves step down a little lower or higher with every stride.)
    // (And along the stretch each pair's hooves step over in a stride — they plant ahead of where they stand and push off behind it.)
    const r = { x: f.z * HOOF_SPREAD, z: -f.x * HOOF_SPREAD };
    // (The faster, the further its stride spreads — the front hooves planting well out ahead, the hind ones reaching under its belly.)
    const reach = Math.min(STRIDE_REACH, 0.15 + this.speed * 0.045);
    const at = (along: number) => {
      let high = -Infinity;
      for (const d of [-reach, -reach / 3, reach / 3, reach]) {
        const x = this.position.x + f.x * (along + d);
        const z = this.position.z + f.z * (along + d);
        high = Math.max(high, sampleGroundHeight(x + r.x, z + r.z, this.position.y + 1), sampleGroundHeight(x - r.x, z - r.z, this.position.y + 1));
      }
      return high;
    };
    const front = at(FRONT_HOOVES + this.speed * 0.02);
    const back = at(-BACK_HOOVES + this.speed * 0.03);
    const ground = (front * BACK_HOOVES + back * FRONT_HOOVES) / (FRONT_HOOVES + BACK_HOOVES);
    // (Off a ledge it drops — not glued to the ground below — and lands. A ledge, not a slope: the ground fallen away by more in one
    // step than any hillside it can go down — fast down a slope it read as falling, and shook the view as it "landed".)
    const ledge = this.lastGround !== null && this.lastGround - ground > 0.45;
    this.lastGround = ground;
    if (!this.jump && (ledge || (this.fall > 0 && ground < this.position.y - 0.05))) this.fall = Math.min(this.fall + 9.8 * dt, 20);
    else if (this.fall > 0) {
      if (this.fall > 6) this.landed(Math.min(1, this.fall / 10));
      this.fall = 0;
    }
    if (this.fall > 0) this.position.y = Math.max(ground, this.position.y - this.fall * dt);
    else this.position.y += (ground - this.position.y) * Math.min(1, dt * 14);
    const slope = Math.atan2(back - front, FRONT_HOOVES + BACK_HOOVES);
    this.pitch += (Math.max(-0.45, Math.min(0.45, slope)) - this.pitch) * Math.min(1, dt * 12);
    const lean = Math.max(-MAX_LEAN, Math.min(MAX_LEAN, -this.yawRate * this.speed * 0.022));
    this.roll += (lean - this.roll) * Math.min(1, dt * 5);
    // The jump: an arc — up and over and down, a parabola through its flight, on top of the clip's own spring; its nose rising into
    // it and dipping over the top as it comes down (the clip's own pitch carries most of that).
    this.lift = 0;
    this.arcPitch = 0;
    // (Landed: the rider takes it — see placeRider. The horse itself isn't lowered: its hooves would go into the ground.)
    if (this.landingT >= 0) {
      this.landingT += dt;
      if (this.landingT >= LANDING_SETTLE) this.landingT = -1;
    }
    if (this.jump?.part === "air") {
      const u = Math.pow(clamp01(this.jump.air / this.jump.flight), ARC_WARP);
      this.lift = 4 * this.jump.arc * u * (1 - u);
      this.arcPitch = -0.1 * Math.cos(Math.PI * u);
    }
  }
  private fall = 0;
  /** Seconds since a jump landed (its body giving and springing back), -1: none. */
  private landingT = -1;
  private lastGround: number | null = null;
  private arcPitch = 0;

  /** Down on the ground again (k: how hard, 0-1): the view dips a touch with it — shaken only by a real drop. */
  private landed(k: number) {
    this.pulse = Math.max(this.pulse, 0.25 + 0.35 * k);
    if (!this.riding()) return;
    this.player.kickCamera({ beta: 0.004 + 0.01 * k, dur: 0.45, rise: 0.12 });
    if (k > 0.6) this.player.shake(0.06 + 0.1 * (k - 0.6), 0.25);
  }

  private applyTransform() {
    this.root.position.set(this.position.x, this.position.y + this.lift, this.position.z);
    Quaternion.FromEulerAnglesToRef(this.pitch + this.arcPitch, this.yaw, this.roll, this.root.rotationQuaternion!);
    this.collider.position.set(this.position.x, this.position.y + COLLIDER_HEIGHT + this.lift, this.position.z);
  }

  /** After the player's own move: on foot he can't walk through it standing there — put out of its body (a capsule from its chest to its rump). */
  keepPlayerOut() {
    if (this.phase !== "idle" || !this.loaded || !this.root.isEnabled() || this.player.isExternallyControlled()) return;
    const me = this.player.getPosition();
    const f = new Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const dx = me.x - this.position.x;
    const dz = me.z - this.position.z;
    const along = Math.max(-1.05, Math.min(0.95, dx * f.x + dz * f.z));
    const px = this.position.x + f.x * along;
    const pz = this.position.z + f.z * along;
    const ox = me.x - px;
    const oz = me.z - pz;
    const d = Math.hypot(ox, oz);
    const reach = 0.72;
    if (d >= reach || d < 1e-4) return;
    me.x = px + (ox / d) * reach;
    me.z = pz + (oz / d) * reach;
  }

  // ---------- Its clips ----------

  /** Where `group` is in its cycle (0-1). */
  private cyclePhase(group: AnimationGroup | undefined): number {
    if (!group || !group.isPlaying) return 0;
    const at = group.animatables[0]?.masterFrame ?? group.from;
    return clamp01((at - group.from) / Math.max(1e-4, group.to - group.from));
  }
  private seek(group: AnimationGroup, seconds: number) {
    const fps = group.targetedAnimations[0]?.animation.framePerSecond ?? 30;
    group.goToFrame(Math.min(group.to, group.from + seconds * fps));
  }

  /** Which gait its speed calls for — up a gait past one speed, down below a lower one. */
  private pickGait(): GaitName | "idle" {
    const s = this.speed;
    const turning = Math.abs(this.yawRate) > 0.3;
    if (s < 0.12 && !turning) return "idle";
    const g = this.gait === "idle" ? "walk" : this.gait;
    if (s > GAIT_UP[g]) return g === "walk" ? "trot" : g === "trot" ? "run" : "sprint";
    if (s < GAIT_DOWN[g]) return g === "sprint" ? "run" : g === "run" ? "trot" : "walk";
    return g;
  }

  private animate(dt: number) {
    const next = this.pickGait();
    if (next !== this.gait) {
      // In step: the new clip starts where the old one is in its stride (by the left hind hoof's touchdown).
      const oldDef = this.gait === "idle" ? null : GAITS[this.gait];
      const newClip = next === "idle" ? this.clips.get("idle") : this.clips.get(GAITS[next].clip);
      if (newClip && !newClip.isPlaying) {
        newClip.play(true);
        if (oldDef && next !== "idle") {
          const phase = this.cyclePhase(this.clips.get(oldDef.clip)) - oldDef.leftHind + GAITS[next].leftHind;
          newClip.goToFrame(newClip.from + (((phase % 1) + 1) % 1) * (newClip.to - newClip.from));
        }
      }
      this.gait = next;
    }
    // Paces: each gait's clip at the rate that matches its hooves to the ground going by (turning on the spot, a slow step round).
    for (const name of Object.keys(GAITS) as GaitName[]) {
      const g = GAITS[name];
      const clip = this.clips.get(g.clip);
      if (!clip) continue;
      const pace = this.speed < 0.3 ? 0.75 : this.speed / g.natural;
      clip.speedRatio = Math.max(g.minRate, Math.min(g.maxRate, pace));
    }
    // Weights: the current gait's up to 1, the rest down — over GAIT_FADE; the jump over all of them while it lasts.
    const jumpClip = this.clips.get("jump");
    if (this.jump && jumpClip) {
      const j = this.jump;
      if (j.part === "takeoff") {
        j.t += dt * this.jumpRate();
        if (j.t >= LIFT_OFF) {
          j.part = "air";
          j.t = LIFT_OFF;
        }
      } else if (j.part === "air") {
        // (The clip's flight stretched over the arc's: the legs tucked the whole way up and over, reaching for the ground as it comes.)
        j.air += dt;
        j.t = LIFT_OFF + (TOUCH_DOWN - LIFT_OFF) * clamp01(j.air / j.flight);
        if (j.air >= j.flight) {
          j.part = "land";
          j.t = TOUCH_DOWN;
          this.landed(0.25);
          this.landingT = 0;
          this.speed *= 1 - LANDING_LOSS;
        }
      } else {
        j.t += dt * this.jumpRate();
        if (j.t >= LAND_HANDBACK) {
          this.jump = null;
          this.landSync = true;
        }
      }
      if (this.jump) {
        jumpClip.speedRatio = this.jumpRate();
        // (Kept on the clock here — nudged back if the clip ran ahead or fell behind.)
        const at = jumpClip.animatables[0]?.masterFrame;
        const fps = jumpClip.targetedAnimations[0]?.animation.framePerSecond ?? 30;
        if (at !== undefined && Math.abs((at - jumpClip.from) / fps - j.t) > 0.05) this.seek(jumpClip, j.t);
      }
    }
    if (!this.jump && jumpClip?.isPlaying) jumpClip.speedRatio = Math.max(0.9, this.speed / LANDING_SLIDE);
    const k = dt / GAIT_FADE;
    let total = 0;
    for (const [group, w] of this.weights) {
      const isJump = group === jumpClip;
      const current = isJump ? !!this.jump : group === (this.gait === "idle" ? this.clips.get("idle") : this.clips.get(GAITS[this.gait].clip));
      const target = this.jump ? (isJump ? 1 : 0) : current ? 1 : 0;
      // (The jump comes in quickly; and hands back quickly too — the stride takes over as the front hooves land.)
      const nw = Math.max(0, Math.min(1, w + (target > w ? k * (isJump ? 5 : this.landSync ? 5 : 1) : -k * (isJump ? 5 : this.jump ? 5 : 1))));
      this.weights.set(group, nw);
      total += nw;
    }
    for (const [group, w] of this.weights) {
      const share = total > 0 ? w / total : 0;
      if (share <= 0.001) {
        if (group.isPlaying && group !== jumpClip) group.stop();
        if (group === jumpClip && !this.jump && group.isPlaying) group.stop();
        continue;
      }
      if (!group.isPlaying) {
        group.play(group !== jumpClip);
        // (Out of a jump: the stride picked up where its front hooves are down and its hind ones coming — as the landing has them.)
        if (this.landSync && group !== jumpClip && this.gait !== "idle" && group === this.clips.get(GAITS[this.gait].clip)) {
          group.goToFrame(group.from + LANDING_PHASE[this.gait] * (group.to - group.from));
        }
      }
      group.weight = share;
    }
    if (this.landSync && !jumpClip?.isPlaying) this.landSync = false;
  }

  // ---------- Placing and posing (after the clips have posed everyone this frame) ----------

  private afterPose() {
    if (!this.loaded || !this.root.isEnabled()) return;
    this.turnHead();
    this.keepHoovesOut();
    const character = this.player.getCharacter();
    if (character && this.phase !== "idle") this.placeRider(character);
    this.hangTack(character);
  }

  /** Its head into a turn — or, standing, round toward the player coming up to it. */
  private turnHead() {
    let want = -this.yawRate * 0.22;
    if (this.phase === "idle" || this.phase === "approach") {
      const me = this.player.getPosition();
      const bearing = angleDelta(this.yaw, Math.atan2(me.x - this.position.x, me.z - this.position.z));
      const near = Math.hypot(me.x - this.position.x, me.z - this.position.z) < 6;
      want = near && Math.abs(bearing) < 2 ? -Math.max(-0.55, Math.min(0.55, bearing * 0.5)) : 0;
    }
    want = Math.max(-0.5, Math.min(0.5, want));
    this.headTurn += (want - this.headTurn) * Math.min(1, this.lastDt * 4);
    if (Math.abs(this.headTurn) < 0.002) return;
    for (const [name, share] of [
      ["neck1", 0.35],
      ["neck2", 0.4],
      ["head", 0.25],
    ] as const) {
      const bone = this.bones.get(name);
      if (!bone?.rotationQuaternion) continue;
      bone.rotationQuaternion.multiplyInPlace(Quaternion.RotationAxis(Vector3.Up(), this.headTurn * share));
    }
  }

  /**
   * No hoof ever in the ground: on a slope, a bump, over the uneven drawn terrain, landing from a jump — wherever the clip puts a hoof
   * below the ground under it, the whole horse comes up by that much this frame (at once; it settles back down gently).
   */
  private keepHoovesOut() {
    let need = 0;
    const p = new Vector3();
    for (const [leg, tip] of HOOF_TIPS) {
      const hoof = this.bones.get(`${leg}_hoof`);
      if (!hoof) continue;
      const m = freshWorld(hoof);
      for (const local of tip) {
        Vector3.TransformCoordinatesToRef(local, m, p);
        const ground = sampleGroundHeight(p.x, p.z, p.y + 1);
        need = Math.max(need, ground - p.y);
      }
    }
    // (What's left after the land's own height: a hoof stepping a little low here and there. A centimetre into the grass doesn't show;
    // past that the horse comes up — smoothly, never a jolt — and settles back gently.)
    need = Math.max(0, need - HOOF_SINK_OK);
    // (A hoof swinging low past a bump for a frame or two is no reason to move the horse: what it's needed for over the last few
    // frames, the middle of them — and never faster than this a second, up or down: a smooth rise, not a twitch.)
    this.needs.push(need);
    if (this.needs.length > 5) this.needs.shift();
    const steady = [...this.needs].sort((a, b) => a - b)[Math.floor(this.needs.length / 2)];
    const most = (steady > this.hoofLift ? HOOF_LIFT_RATE : HOOF_LIFT_RATE * 0.6) * this.lastDt;
    this.hoofLift += Math.max(-most, Math.min(most, (steady - this.hoofLift) * Math.min(1, this.lastDt * 8)));
    if (this.hoofLift > 0.0005) {
      this.root.position.y += Math.min(0.6, this.hoofLift);
      this.root.computeWorldMatrix(true);
    }
  }
  private hoofLift = 0;
  private needs: number[] = [];

  /** Where the saddle's top is, this frame. */
  private saddleWorld(): Vector3 | null {
    return this.saddleTop ? freshPosition(this.saddleTop) : null;
  }

  private hipsWorld(character: SkeletalCharacter): Vector3 | null {
    const hips = character.getBoneNode("mixamorig:Hips");
    return hips ? freshPosition(hips) : null;
  }

  /** His hips, in his own root's space as the clip has them this frame (his root's scale in it). */
  private hipsInRoot(character: SkeletalCharacter): Vector3 | null {
    const hips = character.getBoneNode("mixamorig:Hips");
    if (!hips) return null;
    const world = freshPosition(hips);
    const rootWorld = freshWorld(character.root);
    const local = Vector3.TransformCoordinates(world, Matrix.Invert(rootWorld));
    return local.multiply(character.root.scaling);
  }

  /** The root placed so his hips come out at `hips` (facing `yaw`, leaning `pitch`/`roll`). */
  private pinHips(character: SkeletalCharacter, hips: Vector3, yaw: number, pitch: number, roll: number) {
    const local = this.hipsInRoot(character);
    character.setOrientation(yaw, pitch, roll);
    if (!local) return;
    const q = character.root.rotationQuaternion!;
    const offset = local.rotateByQuaternionToRef(q, new Vector3());
    character.position.copyFrom(hips.subtract(offset));
  }

  /** The lowest of his toes, this frame. */
  private lowestToe(character: SkeletalCharacter): number | null {
    let lowest = Infinity;
    for (const name of ["mixamorig:LeftToeBase", "mixamorig:RightToeBase"]) {
      const bone = character.getBoneNode(name);
      if (bone) lowest = Math.min(lowest, freshPosition(bone).y);
    }
    return Number.isFinite(lowest) ? lowest : null;
  }

  private placeRider(character: SkeletalCharacter) {
    const capsule = this.player.getPosition();
    const saddle = this.saddleWorld();
    if (!saddle) return;
    const seat = saddle.add(new Vector3(0, SEAT_LIFT, 0));
    switch (this.phase) {
      case "approach": {
        const a = this.approach!;
        // (Walking up and slowing into place — not stopping dead into the climb.)
        const u = clamp01(a.t / a.seconds);
        const k = 1 - (1 - u) * (1 - u);
        const at = Vector3.Lerp(a.from, a.to, k);
        if (character.isCurrent("playerWalk")) character.play("playerWalk", true, undefined, Math.max(0.35, 2 * (1 - u)));
        at.y = sampleGroundHeight(at.x, at.z);
        const walkYaw = Math.hypot(a.to.x - a.from.x, a.to.z - a.from.z) > 0.1 ? Math.atan2(a.to.x - a.from.x, a.to.z - a.from.z) : a.yaw;
        const yaw = walkYaw + angleDelta(walkYaw, a.yaw) * smooth(clamp01((k - 0.55) / 0.45));
        character.position.copyFrom(at);
        character.setOrientation(yaw, 0, 0);
        capsule.set(at.x, at.y + 1, at.z);
        this.player.setFacingYaw(yaw);
        break;
      }
      case "climb":
      case "descend": {
        const c = this.clip!;
        const p = c.path ? rootPathAt(c.path, c.t) : { x: 0, z: 0 };
        const s = Math.sin(c.yaw);
        const co = Math.cos(c.yaw);
        const x = c.start.x + p.x * co + p.z * s;
        const z = c.start.z - p.x * s + p.z * co;
        // Climbing: lifted (or lowered) to the horse's back as he goes up — and, at the top, his feet set down right on it.
        // Getting down: from its back to the ground beside it.
        let y: number;
        if (this.phase === "climb") {
          const k = smooth(clamp01((c.t / c.seconds - 0.15) / 0.65));
          y = c.start.y + c.lift * k + c.toesFix;
          character.position.set(x, y, z);
          character.setOrientation(c.yaw, 0, 0);
          if (c.t / c.seconds > 0.82) {
            const toe = this.lowestToe(character);
            if (toe !== null) c.toesFix += (saddle.y + 0.03 - toe) * Math.min(1, this.lastDt * 12);
          }
        } else {
          const ground = sampleGroundHeight(x, z);
          const down = smooth(clamp01((c.t - 0.45) / 0.3));
          y = lerp(c.start.y + c.lift, ground, down);
          character.position.set(x, y, z);
          character.setOrientation(c.yaw, 0, 0);
        }
        const hips = this.hipsWorld(character);
        if (hips) capsule.set(hips.x, Math.max(sampleGroundHeight(hips.x, hips.z) + 1, hips.y - CAPSULE_BELOW_HIPS), hips.z);
        this.player.setFacingYaw(c.yaw);
        break;
      }
      case "settle": {
        const st = this.settle!;
        const u = clamp01(st.t / SETTLE_SECONDS);
        const k = u * u * u * (u * (u * 6 - 15) + 10); // (smootherstep: no jolt at either end of the swing round)
        const hips = Vector3.Lerp(st.hipsFrom, seat, k);
        hips.y += Math.sin(Math.PI * k) * 0.05;
        const yaw = st.yawFrom + angleDelta(st.yawFrom, this.yaw) * k;
        this.pinHips(character, hips, yaw, this.pitch * 0.5 * k, this.roll * 0.6 * k);
        capsule.set(hips.x, hips.y - CAPSULE_BELOW_HIPS, hips.z);
        this.player.setFacingYaw(yaw);
        break;
      }
      case "riding":
      case "stopping": {
        const bounce = this.riderBounce();
        seat.y += bounce;
        // (Over a jump he stands in the stirrups, as a rider does — and sinks back into the saddle with the landing.)
        if (this.jump?.part === "air") seat.y += 0.07 * Math.sin(Math.PI * clamp01(this.jump.air / this.jump.flight));
        if (this.landingT >= 0) {
          const u = this.landingT / LANDING_SETTLE;
          seat.y -= LANDING_GIVE * Math.sin(Math.PI * Math.min(1, u * 1.5)) * (1 - u);
        }
        this.pinHips(character, seat, this.yaw, this.pitch * 0.5 + bounce * 0.9, this.roll * 0.6);
        this.leanRider(character);
        // The camera goes by the horse's own steady way over the ground — not the saddle's rise and fall with every stride (that shook
        // the view flat out): the height eased after it.
        const want = this.position.y + this.saddleRest + SEAT_LIFT - CAPSULE_BELOW_HIPS;
        this.capsuleY = this.capsuleY === null ? want : this.capsuleY + (want - this.capsuleY) * Math.min(1, this.lastDt * 4);
        capsule.set(this.position.x, this.capsuleY, this.position.z);
        this.player.setFacingYaw(this.yaw);
        break;
      }
      case "riding": {
        // (The blade in his hand or not — changed under him, a weapon swapped — and the pose he sits in goes with it.)
        if (!this.drawing && !this.sheathing) {
          const drawn = this.player.bladeDrawn();
          if (drawn && !character.isCurrent("horseSitSword")) character.play("horseSitSword", true);
          else if (!drawn && character.isCurrent("horseSitSword")) {
            character.play("horseSit", true);
            this.player.setRideBlade(false);
          }
        }
        break;
      }
      case "rise": {
        const r = this.rise!;
        const k = smooth(clamp01(r.t / RISE_SECONDS));
        const yaw = r.yawFrom + angleDelta(r.yawFrom, r.yawTo) * k;
        // (From sitting — placed by his hips — to the dismount's first pose, crouched on its back: placed by its root.)
        const local = this.hipsInRoot(character);
        character.setOrientation(yaw, 0, 0);
        const offset = local ? local.rotateByQuaternionToRef(character.root.rotationQuaternion!, new Vector3()) : Vector3.Zero();
        const fromRoot = local ? seat.subtract(offset) : r.rootFrom;
        const root = Vector3.Lerp(fromRoot, r.rootTo, k);
        // (His hips never lower than the saddle on the way up — as the root goes down before the pose has him standing, they dipped into it.)
        if (local && root.y + offset.y < seat.y) root.y = seat.y - offset.y;
        character.position.copyFrom(root);
        const hips = this.hipsWorld(character);
        if (hips) capsule.set(hips.x, hips.y - CAPSULE_BELOW_HIPS, hips.z);
        this.player.setFacingYaw(yaw);
        break;
      }
      case "thrown": {
        const th = this.thrown!;
        if (!th.rolled) {
          const k = clamp01(th.t / THROWN_SECONDS);
          const at = Vector3.Lerp(th.from, th.to, k);
          // (Up off the saddle and down: an arc, landing hips first.)
          at.y = lerp(th.from.y - 1, th.to.y, k * k) + Math.sin(Math.PI * k) * 0.55;
          character.position.copyFrom(at);
          character.setOrientation(th.yaw, 0.25 * k, 0);
          capsule.set(at.x, Math.max(at.y, th.to.y) + 1, at.z);
        } else {
          const p0 = th.rollPath ? rootPathAt(th.rollPath, th.rollFrom) : { x: 0, z: 0 };
          const p1 = th.rollPath ? rootPathAt(th.rollPath, th.rollT) : { x: 0, z: 0 };
          const p = { x: p1.x - p0.x, z: p1.z - p0.z };
          const s = Math.sin(th.yaw);
          const co = Math.cos(th.yaw);
          const x = th.to.x + p.x * co + p.z * s;
          const z = th.to.z - p.x * s + p.z * co;
          const y = sampleGroundHeight(x, z);
          character.position.set(x, y, z);
          character.setOrientation(th.yaw, 0, 0);
          capsule.set(x, y + 1, z);
        }
        this.player.setFacingYaw(th.yaw);
        break;
      }
    }
  }

  /** Where the saddle's top is over its root standing still (m) — what the camera's height goes by (see placeRider). */
  private saddleRest = 1.52;
  private capsuleY: number | null = null;

  /** His rise and fall in the saddle with its stride (m): each gait's, by how much of it is showing (blended as the gaits change). */
  private riderBounce(): number {
    let y = 0;
    for (const name of Object.keys(GAITS) as GaitName[]) {
      const clip = this.clips.get(GAITS[name].clip);
      if (!clip?.isPlaying) continue;
      const share = Math.max(0, clip.weight);
      if (share <= 0.001) continue;
      const b = RIDER_BOUNCE[name];
      const phase = this.cyclePhase(clip) * b.perCycle - b.lag;
      // (Up off the saddle and back down into it: a smooth hump, the sitting part longer than the rise.)
      const hump = Math.max(0, Math.sin(phase * Math.PI * 2));
      // (More the harder it's going within the gait — a lazy canter rocks him less than a driven one.)
      const drive = Math.max(0.6, Math.min(1.25, this.speed / GAITS[name].natural));
      y += share * b.amount * drive * hump * hump * (this.speed < 0.3 ? 0 : 1);
    }
    y = this.jump ? 0 : y;
    // His body goes with it as a rider's does: tipping a touch forward as he rises out of the saddle, back as he sits down into it.
    const dt = Math.max(1e-3, this.lastDt);
    const rising = (y - this.lastBounce) / dt;
    this.lastBounce = y;
    this.bounceSway += (Math.max(-0.07, Math.min(0.07, rising * 0.3)) - this.bounceSway) * Math.min(1, dt * 12);
    return y;
  }
  private lastBounce = 0;
  private bounceSway = 0;

  /** Riding fast he leans forward over its neck, a jockey's crouch flat out. */
  private leanRider(character: SkeletalCharacter) {
    const run = clamp01((this.speed - TROT_SPEED) / (RUN_SPEED - TROT_SPEED));
    const sprint = clamp01((this.speed - RUN_SPEED) / (SPRINT_SPEED - RUN_SPEED));
    const want = LEAN_RUN * run + (LEAN_SPRINT - LEAN_RUN) * sprint + (this.jump ? (this.jump.part === "air" ? 0.3 : 0.15) : this.landingT >= 0 ? 0.12 : 0);
    this.riderLean += (want - this.riderLean) * Math.min(1, this.lastDt * 4);
    const lean = this.riderLean + this.bounceSway;
    if (Math.abs(lean) < 0.003) return;
    const right = new Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    for (const name of ["mixamorig:Spine", "mixamorig:Spine1", "mixamorig:Spine2"]) character.getBoneNode(name)?.rotate(right, lean / 3, Space.WORLD);
    // (His head back up a little against it: he looks where he's going, not down at the mane.)
    character.getBoneNode("mixamorig:Head")?.rotate(right, -lean * 0.45, Space.WORLD);
  }

  /** The phases' clocks, and what happens as each one ends. */
  private updateRiderTimers(dt: number) {
    const character = this.player.getCharacter();
    if (!character) return;
    switch (this.phase) {
      case "approach": {
        const a = this.approach!;
        a.t += dt;
        if (a.t >= a.seconds) {
          // (There — but still putting his blade away: he stands and finishes first.)
          if (this.sheathing) {
            if (!character.isCurrent("idle")) character.play("idle", true);
          } else this.beginClimb(character);
        }
        break;
      }
      case "climb": {
        const c = this.clip!;
        c.t += dt * MOUNT_RATE;
        if (c.t >= c.seconds) {
          const hips = this.hipsWorld(character);
          this.settle = { t: 0, hipsFrom: hips ?? this.position.add(new Vector3(0, 2, 0)), yawFrom: c.yaw };
          this.clip = null;
          character.play("horseSit", true);
          this.setPhase("settle");
        }
        break;
      }
      case "settle": {
        const st = this.settle!;
        st.t += dt;
        if (st.t >= SETTLE_SECONDS) {
          this.settle = null;
          this.capsuleY = null;
          this.setPhase("riding");
          this.onSequence(false);
          this.player.rideCamera = { yaw: this.yaw, speed: 0 };
          // In the saddle: his blade out again (its draw on his upper body, the horse already his) — and he sits holding it.
          if (this.ridesWithBlade && this.player.hasBladeEquipped()) {
            this.drawing = true;
            this.player.setRideBlade(true);
            this.player.drawBlade(() => {
              this.drawing = false;
              if (this.riding() && this.player.bladeDrawn()) character.play("horseSitSword", true);
              else this.player.setRideBlade(false);
            });
          }
        }
        break;
      }
      case "rise": {
        const r = this.rise!;
        r.t += dt;
        if (r.t >= RISE_SECONDS) this.beginDescend(character);
        break;
      }
      case "descend": {
        const c = this.clip!;
        c.t += dt * DISMOUNT_RATE;
        if (c.t >= DISMOUNT_UNTIL) {
          const at = character.position.clone();
          this.player.getPosition().set(at.x, sampleGroundHeight(at.x, at.z) + 1, at.z);
          this.player.setFacingYaw(c.yaw);
          this.endRide();
          if (this.bladeWasOut) this.player.redrawSoon(); // (on the ground, the blade he had out comes back out)
        }
        break;
      }
      case "thrown": {
        const th = this.thrown!;
        if (!th.rolled) {
          th.t += dt;
          if (th.t >= THROWN_SECONDS) {
            // (Only the roll itself — from where it sets off to just past where it comes up out of it — at the player's own roll's pace.)
            th.rolled = true;
            const path = character.rootPath("moveRollStanding");
            th.rollPath = path;
            th.rollFrom = 0;
            th.rollUntil = character.clipLength("moveRollStanding") || 1;
            if (path && path.times.length > 2) {
              const last = path.times.length - 1;
              const travel = Math.hypot(path.x[last], path.z[last]);
              let i = 0;
              while (i < last && Math.hypot(path.x[i], path.z[i]) < travel * 0.1) i++;
              let j = last;
              while (j > 0 && Math.hypot(path.x[j - 1] - path.x[last], path.z[j - 1] - path.z[last]) < Math.max(0.05, travel * 0.08)) j--;
              th.rollFrom = Math.max(0, path.times[i] - 0.1);
              th.rollUntil = Math.max(th.rollFrom + 0.3, path.times[j] + 0.2);
            }
            th.rollT = th.rollFrom;
            character.play("moveRollStanding", false, undefined, ROLL_PACE);
            character.seekCurrent(th.rollFrom, false, ROLL_PACE);
            this.player.shake(0.18, 0.3);
          }
        } else {
          th.rollT += dt * ROLL_PACE;
          if (th.rollT >= th.rollUntil) {
            const at = character.position.clone();
            this.player.getPosition().set(at.x, sampleGroundHeight(at.x, at.z) + 1, at.z);
            this.player.setFacingYaw(th.yaw);
            this.endRide();
            if (this.bladeWasOut || this.ridesWithBlade) this.player.redrawSoon();
          }
        }
        break;
      }
    }
  }

  /** Where he stands to climb on: across from the saddle, as far out as the climb's own travel carries him in. */
  private climbStart(yaw: number, character: SkeletalCharacter): Vector3 {
    const path = character.rootPath("horseMount");
    const end = path ? rootPathAt(path, path.seconds) : { x: 0, z: 0.55 };
    const saddle = this.saddlePointFlat();
    const s = Math.sin(yaw);
    const c = Math.cos(yaw);
    const x = saddle.x - (end.x * c + end.z * s);
    const z = saddle.z - (-end.x * s + end.z * c);
    return new Vector3(x, sampleGroundHeight(x, z), z);
  }

  /** The saddle's spot on the ground (from the horse's place: it's at its root). */
  private saddlePointFlat(): Vector3 {
    return new Vector3(this.position.x, this.position.y, this.position.z);
  }

  private beginClimb(character: SkeletalCharacter) {
    this.approach = null;
    const climbYaw = Math.atan2(-Math.cos(this.yaw) * this.side, Math.sin(this.yaw) * this.side);
    const start = this.climbStart(climbYaw, character);
    const saddle = this.saddleWorld() ?? this.position.add(new Vector3(0, CLIMB_TOP, 0));
    const seconds = character.clipLength("horseMount") || 1.13;
    this.clip = { t: 0, start, yaw: climbYaw, path: character.rootPath("horseMount"), seconds, lift: saddle.y - (start.y + CLIMB_TOP), liftTo: 0, toesFix: 0 };
    character.play("horseMount", false, undefined, MOUNT_RATE);
    this.setPhase("climb");
  }

  /** Stopped with E pressed: up out of the saddle, turning to face out over the side he'll get down on. */
  private beginRise() {
    const character = this.player.getCharacter();
    if (!character) return this.forceDismount();
    // His blade away first, up here (both hands to climb down) — his right hand back on the reins — then down.
    if (this.sheathing || this.drawing || performance.now() - this.sheathedAt < 320) return;
    if (this.player.bladeDrawn()) {
      this.sheathing = true;
      this.player.sheathBlade(() => {
        this.sheathing = false;
        this.sheathedAt = performance.now();
        this.player.setRideBlade(false);
        character.play("horseSit", true);
      });
      return;
    }
    this.speed = 0;
    this.accel = 0;
    this.side = this.sideClear(-1, 1.5) ? -1 : this.sideClear(1, 1.5) ? 1 : -1;
    const out = new Vector3(Math.cos(this.yaw) * this.side, 0, -Math.sin(this.yaw) * this.side);
    const yawTo = Math.atan2(out.x, out.z);
    const saddle = this.saddleWorld() ?? this.position.add(new Vector3(0, CLIMB_TOP, 0));
    // (The dismount's first pose: on its back, its feet up there — the clip has them 1.5 m over its root.)
    const ground = sampleGroundHeight(saddle.x, saddle.z);
    const rootTo = new Vector3(saddle.x, ground + (saddle.y - (ground + CLIMB_TOP)), saddle.z);
    this.rise = { t: 0, rootFrom: character.position.clone(), yawFrom: this.yaw, rootTo, yawTo };
    // (Held at its first pose by playing it all but still — a paused clip is left out of the blend, and he sank into the horse
    // while sitting faded out with nothing coming in, then jumped up as it started.)
    character.play("horseDismount", false, undefined, 0.02);
    character.seekCurrent(0, false, 0.02);
    this.player.rideCamera = null;
    this.setPhase("rise");
    this.onSequence(true);
  }

  private beginDescend(character: SkeletalCharacter) {
    const r = this.rise!;
    this.rise = null;
    const ground = sampleGroundHeight(r.rootTo.x, r.rootTo.z);
    this.clip = { t: 0, start: new Vector3(r.rootTo.x, ground, r.rootTo.z), yaw: r.yawTo, path: character.rootPath("horseDismount"), seconds: DISMOUNT_UNTIL, lift: r.rootTo.y - ground, liftTo: 0, toesFix: 0 };
    character.seekCurrent(0, false, DISMOUNT_RATE);
    this.setPhase("descend");
  }

  /** A spot `distance` out from the saddle on one side (+1: its right, -1: its left), on the ground. */
  private besideSpot(side: number, distance: number): Vector3 {
    const x = this.position.x + Math.cos(this.yaw) * side * distance;
    const z = this.position.z - Math.sin(this.yaw) * side * distance;
    return new Vector3(x, sampleGroundHeight(x, z), z);
  }

  /** Whether there's room to stand `distance` out to one side: nothing solid, no deep water. */
  private sideClear(side: number, distance: number): boolean {
    const spot = this.besideSpot(side, distance);
    if (isDeepWater(spot.x, spot.z) || outsideEladoria(spot.x, spot.z) || footBlocked(spot.x, spot.z, 0.3, spot.y)) return false;
    const from = this.position.add(new Vector3(0, 1.2, 0));
    const dir = new Vector3(Math.cos(this.yaw) * side, 0, -Math.sin(this.yaw) * side);
    return rayHitDistance(this.scene, from, dir, distance + 0.3, (m) => m.checkCollisions && m !== this.collider && m.isEnabled() && m.name !== "player") === null;
  }

  // ---------- The camera ----------

  private updateCamera(dt: number) {
    const cam = this.player.camera;
    if (this.player.rideCamera) {
      this.player.rideCamera.yaw = this.yaw;
      this.player.rideCamera.speed = this.speed;
    }
    // Further out riding, and further again flat out (eased; the player's own zoom on top).
    const flatOut = smooth(clamp01((this.speed - RUN_SPEED) / (SPRINT_SPEED - RUN_SPEED)));
    const want = this.phase === "idle" ? 0 : this.phase === "approach" || this.phase === "climb" ? RIDE_CAMERA_EXTRA * 0.5 : this.phase === "descend" ? 0 : RIDE_CAMERA_EXTRA - SPRINT_ZOOM_IN * flatOut;
    // (In as it kicks on — out again more slowly as it eases off.)
    const next = this.cameraExtra + (want - this.cameraExtra) * Math.min(1, dt * (want < this.cameraExtra ? 1.8 : 0.9));
    cam.radius += next - this.cameraExtra;
    this.cameraExtra = next;
  }

  // ---------- The tack: saddle, bridle, stirrups and reins ----------

  /** The stirrups where his feet are (or hanging, riderless); the reins from the bit to his hands (or, riderless, to the saddle's horn). */
  private hangTack(character: SkeletalCharacter | null) {
    const seated = character && (this.phase === "riding" || this.phase === "stopping" || (this.phase === "settle" && this.settle!.t > SETTLE_SECONDS * 0.6) || (this.phase === "rise" && this.rise!.t < RISE_SECONDS * 0.3));
    for (const [st, foot, toe] of [
      [this.stirrupLeft, "mixamorig:LeftFoot", "mixamorig:LeftToeBase"],
      [this.stirrupRight, "mixamorig:RightFoot", "mixamorig:RightToeBase"],
    ] as const) {
      if (!st) continue;
      const top = freshPosition(st.hang);
      let iron: Vector3;
      if (seated) {
        const f = character!.getBoneNode(foot);
        const t = character!.getBoneNode(toe);
        // (Its tread under the ball of his foot, his sole on it.)
        iron = f && t ? Vector3.Lerp(freshPosition(f), freshPosition(t), 0.62).add(new Vector3(0, STIRRUP_DROP - 0.06, 0)) : top.add(new Vector3(0, -0.55, 0));
      } else {
        // (Hanging down its side, swinging a little as it moves.)
        const sway = Math.sin(performance.now() / 260) * Math.min(0.04, this.speed * 0.01);
        const f = new Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
        iron = top.add(new Vector3(f.x * sway, -0.52, f.z * sway));
      }
      this.strap(st.leather, top, iron.add(new Vector3(0, 0.044, 0)));
      st.iron.position.copyFrom(iron);
      st.iron.rotationQuaternion ??= new Quaternion();
      Quaternion.FromEulerAnglesToRef(0, this.yaw, 0, st.iron.rotationQuaternion);
    }
    const r = this.reins;
    if (!r || !this.leather) return;
    const handOf = (side: "Left" | "Right"): Vector3 | null => {
      if (!seated) return null;
      const hand = character!.getBoneNode(`mixamorig:${side}Hand`);
      const middle = character!.getBoneNode(`mixamorig:${side}HandMiddle1`);
      if (!hand) return null;
      const h = freshPosition(hand);
      return middle ? Vector3.Lerp(h, freshPosition(middle), 0.7) : h;
    };
    // (His blade in his right hand: both reins in his left.)
    const oneHand = !!seated && this.player.bladeDrawn() && !this.drawing;
    for (const [mesh, bit, horn, side] of [
      [r.left, r.bitLeft, r.hornLeft, "Left"],
      [r.right, r.bitRight, r.hornRight, oneHand ? "Left" : "Right"],
    ] as const) {
      const a = freshPosition(bit);
      const b = handOf(side) ?? freshPosition(horn);
      const length = Vector3.Distance(a, b);
      const sag = Math.max(0.02, 0.12 - length * 0.05);
      const path: Vector3[] = [];
      for (let i = 0; i <= 8; i++) {
        const t = i / 8;
        const p = Vector3.Lerp(a, b, t);
        p.y -= Math.sin(Math.PI * t) * sag;
        path.push(p);
      }
      MeshBuilder.CreateTube(mesh.name, { path, instance: mesh });
    }
  }

  /** A strap (a thin box along its length) from `a` to `b`. */
  private strap(mesh: Mesh, a: Vector3, b: Vector3) {
    const d = b.subtract(a);
    const length = d.length();
    mesh.position.copyFrom(Vector3.Lerp(a, b, 0.5));
    mesh.scaling.set(1, Math.max(0.01, length), 1);
    // (Its length along `d`, its flat face out to the horse's side.)
    const y = d.normalizeToNew();
    const side = new Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const zAxis = side.subtract(y.scale(Vector3.Dot(side, y))).normalize();
    const xAxis = Vector3.Cross(y, zAxis);
    mesh.rotationQuaternion ??= new Quaternion();
    Quaternion.RotationQuaternionFromAxisToRef(xAxis, y, zAxis, mesh.rotationQuaternion);
  }

  /**
   * The saddle and its pad on the back bone, the bridle on the head bone — built here round the model's own shape (the barrel an
   * ellipse, the back's top measured off it) — and the stirrups and reins, moved each frame (see hangTack).
   */
  private buildTack(spine: TransformNode, head: TransformNode) {
    const scene = this.scene;
    const leather = new LitMaterial("horse-leather", scene);
    leather.diffuseColor = new Color3(0.2, 0.105, 0.05);
    leather.roughness = 0.62;
    this.leather = leather;
    const darkLeather = new LitMaterial("horse-leather-dark", scene);
    darkLeather.diffuseColor = new Color3(0.11, 0.06, 0.035);
    darkLeather.roughness = 0.7;
    const pad = new LitMaterial("horse-pad", scene);
    pad.diffuseColor = new Color3(0.42, 0.07, 0.055);
    pad.roughness = 0.95;
    const trim = new LitMaterial("horse-pad-trim", scene);
    trim.diffuseColor = new Color3(0.78, 0.66, 0.42);
    trim.roughness = 0.9;
    const iron = new LitMaterial("horse-iron", scene);
    iron.diffuseColor = new Color3(0.42, 0.41, 0.4);
    iron.metallic = 0.85;
    iron.roughness = 0.38;
    const brass = new LitMaterial("horse-brass", scene);
    brass.diffuseColor = new Color3(0.72, 0.55, 0.24);
    brass.metallic = 0.9;
    brass.roughness = 0.35;

    // In the back bone's own space (model units; its rest turn is none): x along the body (tail +), y up, z across.
    const local = (x: number, y: number, z: number) => new Vector3(x - SPINE_PIVOT.x, y - SPINE_PIVOT.y, z);
    const backTop = (x: number) => {
      const xs = [-0.1, -0.05, 0.05, 0.15, 0.25, 0.35, 0.45];
      const ys = [0.5, 0.463, 0.378, 0.372, 0.386, 0.406, 0.42];
      if (x <= xs[0]) return ys[0];
      for (let i = 1; i < xs.length; i++) if (x <= xs[i]) return lerp(ys[i - 1], ys[i], (x - xs[i - 1]) / (xs[i] - xs[i - 1]));
      return ys[ys.length - 1];
    };
    /** A point on the barrel's surface, `out` off it: at angle `a` from the top (+ toward its left, +z). */
    const onBarrel = (x: number, a: number, out: number) => {
      const half = backTop(x) - BARREL_MID;
      const ny = Math.cos(a) / half;
      const nz = Math.sin(a) / BARREL_HALF_WIDTH;
      const nl = Math.hypot(ny, nz) || 1;
      return local(x, BARREL_MID + Math.cos(a) * half + (ny / nl) * out, Math.sin(a) * BARREL_HALF_WIDTH + (nz / nl) * out);
    };
    /** A shell over the barrel from x0 to x1, from angle -a to a — `thick(x, a)` off its surface. */
    const shell = (name: string, x0: number, x1: number, a: number, thick: (x: number, a: number) => number, mat: LitMaterial, rows = 9, cols = 15, from = -a) => {
      const paths: Vector3[][] = [];
      for (let i = 0; i <= rows; i++) {
        const x = lerp(x0, x1, i / rows);
        const path: Vector3[] = [];
        for (let j = 0; j <= cols; j++) {
          const aa = lerp(from, a, j / cols);
          path.push(onBarrel(x, aa, thick(x, aa)));
        }
        paths.push(path);
      }
      const m = MeshBuilder.CreateRibbon(name, { pathArray: paths, sideOrientation: Mesh.DOUBLESIDE }, scene);
      m.material = mat;
      return m;
    };
    const parts: { mesh: Mesh; parent: TransformNode }[] = [];
    const keep = (mesh: Mesh, parent: TransformNode) => parts.push({ mesh, parent });
    // The pad: a wool blanket under the saddle, longer and lower down the sides, a pale border along its edge.
    keep(shell("horse-pad", -0.06, 0.36, 1.3, () => 0.012, pad), spine);
    keep(shell("horse-pad-edge", -0.075, 0.375, 1.34, () => 0.008, trim, 4, 15), spine);
    // The saddle: its seat dipping between a raised cantle behind and the pommel in front; its skirts down the sides.
    const seatThick = (x: number, a: number) => {
      const u = (x - 0.0) / 0.3;
      const rise = 0.018 + 0.042 * smooth(clamp01((u - 0.75) / 0.25)) + 0.04 * smooth(clamp01((0.18 - u) / 0.18));
      return 0.03 + rise * Math.cos(a * 1.3);
    };
    keep(shell("horse-seat", 0.0, 0.3, 0.62, seatThick, leather), spine);
    // (Each side's skirt from under the seat's edge down the barrel — a little proud of the pad.)
    keep(shell("horse-skirt-left", 0.03, 0.28, 1.2, () => 0.022, darkLeather, 6, 8, 0.5), spine);
    keep(shell("horse-skirt-right", 0.03, 0.28, -0.5, () => 0.022, darkLeather, 6, 8, -1.2), spine);
    // The girth under the belly, buckled up to the skirts.
    // (Down from under one skirt, round the belly — lower than the barrel's ellipse: the belly's 0.25 below its middle — and up the other side.)
    const girthPath: Vector3[] = [];
    for (let j = 0; j <= 22; j++) {
      const a = lerp(1.15, Math.PI * 2 - 1.15, j / 22);
      const half = Math.cos(a) >= 0 ? backTop(0.06) - BARREL_MID : 0.255;
      girthPath.push(local(0.06, BARREL_MID + Math.cos(a) * (half + 0.012), Math.sin(a) * (BARREL_HALF_WIDTH + 0.014)));
    }
    const girth = MeshBuilder.CreateTube("horse-girth", { path: girthPath, radius: 0.016, tessellation: 6 }, scene);
    girth.material = darkLeather;
    keep(girth, spine);
    // The horn.
    const horn = MeshBuilder.CreateCylinder("horse-horn", { height: 0.07, diameterTop: 0.05, diameterBottom: 0.032, tessellation: 10 }, scene);
    horn.position = local(0.02, backTop(0.02) + 0.1, 0);
    horn.rotation.z = -0.25;
    horn.material = leather;
    keep(horn, spine);
    // Brass studs at the skirts' corners.
    for (const [x, z] of [
      [0.04, 1],
      [0.27, 1],
      [0.04, -1],
      [0.27, -1],
    ] as const) {
      const stud = MeshBuilder.CreateSphere("horse-stud", { diameter: 0.022, segments: 6 }, scene);
      stud.position = onBarrel(x, 0.95 * z, 0.03);
      stud.material = brass;
      keep(stud, spine);
    }
    // Where each stirrup leather hangs from (under the skirt, either side).
    const hang = (z: number) => {
      const n = new TransformNode(`horse-stirrup-hang-${z}`, scene);
      n.parent = spine;
      n.position = onBarrel(0.13, 1.05 * z, 0.03);
      return n;
    };
    const stirrup = (z: number) => {
      const leatherStrap = MeshBuilder.CreateBox(`horse-stirrup-leather-${z}`, { width: 0.04, height: 1, depth: 0.008 }, scene);
      leatherStrap.material = darkLeather;
      // (An arch you look through from the front — across the foot, a tread under its ball: x across, y up, z ahead.)
      const ironMesh = MeshBuilder.CreateTorus(`horse-stirrup-iron-${z}`, { diameter: 0.12, thickness: 0.014, tessellation: 14 }, scene);
      ironMesh.scaling.set(1, 1, 0.78);
      ironMesh.rotation.x = Math.PI / 2;
      ironMesh.bakeCurrentTransformIntoVertices();
      const tread = MeshBuilder.CreateBox("horse-stirrup-tread", { width: 0.1, height: 0.012, depth: 0.05 }, scene);
      tread.position.y = -STIRRUP_DROP;
      tread.bakeCurrentTransformIntoVertices();
      const ironAll = Mesh.MergeMeshes([ironMesh, tread], true, true)!;
      ironAll.name = `horse-stirrup-iron-${z}`;
      ironAll.material = iron;
      return { leather: leatherStrap, iron: ironAll, hang: hang(z) };
    };
    // (The model's +z is the horse's left — the rider's left foot's side.)
    this.stirrupLeft = stirrup(1);
    this.stirrupRight = stirrup(-1);

    // The bridle, in the head bone's space: a noseband round the muzzle, a crownpiece behind the ears, cheekpieces down to the bit.
    const hl = (x: number, y: number, z: number) => new Vector3(x - HEAD_PIVOT.x, y - HEAD_PIVOT.y, z);
    const ring = (name: string, cx: number, cy: number, hw: number, hh: number, tilt: number, radius: number) => {
      const path: Vector3[] = [];
      for (let i = 0; i <= 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        const y = Math.cos(a) * hh;
        path.push(hl(cx + Math.sin(tilt) * y, cy + Math.cos(tilt) * y, Math.sin(a) * hw));
      }
      const m = MeshBuilder.CreateTube(name, { path, radius, tessellation: 5 }, scene);
      m.material = darkLeather;
      return m;
    };
    keep(ring("horse-noseband", -0.86, 0.47, 0.098, 0.14, 0.55, 0.011), head);
    keep(ring("horse-crown", -0.71, 0.6, 0.123, 0.205, 0.22, 0.012), head);
    for (const z of [-1, 1]) {
      const cheek = MeshBuilder.CreateTube(
        "horse-cheek",
        { path: [hl(-0.715, 0.57, z * 0.124), hl(-0.79, 0.5, z * 0.118), hl(-0.87, 0.44, z * 0.096), hl(-0.925, 0.405, z * 0.08)], radius: 0.011, tessellation: 5 },
        scene,
      );
      cheek.material = darkLeather;
      keep(cheek, head);
      const bit = MeshBuilder.CreateTorus("horse-bit", { diameter: 0.05, thickness: 0.009, tessellation: 12 }, scene);
      bit.rotation.x = Math.PI / 2;
      bit.position = hl(-0.93, 0.4, z * 0.082);
      bit.material = iron;
      keep(bit, head);
    }
    const bitLeft = new TransformNode("horse-bit-left", scene);
    bitLeft.parent = head;
    bitLeft.position = hl(-0.925, 0.39, 0.085);
    const bitRight = new TransformNode("horse-bit-right", scene);
    bitRight.parent = head;
    bitRight.position = hl(-0.925, 0.39, -0.085);
    const hornLeft = new TransformNode("horse-horn-left", scene);
    hornLeft.parent = spine;
    hornLeft.position = local(0.03, backTop(0.03) + 0.075, 0.03);
    const hornRight = new TransformNode("horse-horn-right", scene);
    hornRight.parent = spine;
    hornRight.position = local(0.03, backTop(0.03) + 0.075, -0.03);
    const rein = (name: string) => {
      // (Nine points, as hangTack redraws it.)
      const m = MeshBuilder.CreateTube(name, { path: Array.from({ length: 9 }, (_, i) => new Vector3(0, 0, i / 8)), radius: 0.0075, tessellation: 5, updatable: true }, scene);
      m.material = leather;
      m.isPickable = false;
      m.alwaysSelectAsActiveMesh = true;
      return m;
    };
    this.reins = { left: rein("horse-rein-left"), right: rein("horse-rein-right"), bitLeft, bitRight, hornLeft, hornRight };
    // Each bone's pieces as one mesh per material (fewer draws), parented to the bone.
    const byKey = new Map<string, { meshes: Mesh[]; parent: TransformNode }>();
    for (const { mesh, parent } of parts) {
      const key = `${parent.name}|${mesh.material!.name}`;
      if (!byKey.has(key)) byKey.set(key, { meshes: [], parent });
      byKey.get(key)!.meshes.push(mesh);
    }
    const all: AbstractMesh[] = [];
    for (const [key, { meshes, parent }] of byKey) {
      const merged = meshes.length > 1 ? Mesh.MergeMeshes(meshes, true, true)! : meshes[0];
      merged.name = `horse-tack-${key.split("|")[1]}`;
      merged.parent = parent;
      all.push(merged);
    }
    for (const m of [this.stirrupLeft.leather, this.stirrupLeft.iron, this.stirrupRight.leather, this.stirrupRight.iron]) all.push(m);
    for (const m of all) {
      m.isPickable = false;
      m.receiveShadows = true;
      this.shadows?.addShadowCaster(m);
    }
    // (Stirrups and reins are placed by hand in world space each frame — shown and hidden with the horse.)
    this.loose = [this.stirrupLeft.leather, this.stirrupLeft.iron, this.stirrupRight.leather, this.stirrupRight.iron, this.reins.left, this.reins.right];
    // (The saddle's top, where the rider's seat is measured from.)
    this.saddleTop = new TransformNode("horse-saddle-top", scene);
    this.saddleTop.parent = spine;
    this.saddleTop.position = local(SADDLE_X, backTop(SADDLE_X) + 0.05, 0);
  }

  // ---------- Loading ----------

  private async load() {
    let container: AssetContainer;
    try {
      container = await LoadingTracker.for(this.scene).track((onProgress) => SceneLoader.LoadAssetContainerAsync(`${VEHICLES_FOLDER}horse/`, "horse.glb", this.scene, onProgress));
    } catch (err) {
      console.warn("horse: model failed to load", err);
      return;
    }
    if (this.scene.isDisposed) return;
    const copy = container.instantiateModelsToScene((name) => `horse-${name}`, false, { doNotInstantiate: true });
    const modelRoot = copy.rootNodes[0] as TransformNode;
    // Turned to face +Z (the model faces its -X), scaled to size, the saddle's spot on the ground at the root.
    const orient = new TransformNode("horse-orient", this.scene);
    orient.parent = this.root;
    orient.rotation.y = -Math.PI / 2;
    orient.scaling.setAll(SCALE);
    orient.position.set(0, -MODEL_GROUND * SCALE, SADDLE_X * SCALE);
    modelRoot.parent = orient;
    for (const node of modelRoot.getDescendants(false)) {
      const bare = node.name.replace(/^horse-/, "");
      if (node instanceof TransformNode) this.bones.set(bare, node);
    }
    for (const group of copy.animationGroups) {
      group.stop();
      const bare = group.name.replace(/^horse-/, "");
      this.clips.set(bare, group);
      this.weights.set(group, 0);
      group.loopAnimation = bare !== "jump";
    }
    this.meshes = modelRoot.getChildMeshes(false).filter((m) => m.getTotalVertices() > 0);
    for (const m of this.meshes) {
      m.isPickable = false;
      m.receiveShadows = true;
      this.shadows?.addShadowCaster(m);
    }
    const spine = this.bones.get("spine");
    const head = this.bones.get("head");
    if (spine && head) this.buildTack(spine, head);
    const idle = this.clips.get("idle");
    if (idle) {
      idle.play(true);
      this.weights.set(idle, 1);
      idle.weight = 1;
    }
    this.loaded = true;
    this.applyTransform();
    const top = this.saddleWorld();
    if (top) this.saddleRest = top.y - this.root.position.y;
  }

  dispose() {
    this.scene.onAfterAnimationsObservable.remove(this.afterAnimations);
    for (const g of this.clips.values()) g.dispose();
    this.root.dispose();
    this.collider.dispose();
    for (const m of [this.stirrupLeft?.leather, this.stirrupLeft?.iron, this.stirrupRight?.leather, this.stirrupRight?.iron, this.reins?.left, this.reins?.right]) m?.dispose();
  }
}

