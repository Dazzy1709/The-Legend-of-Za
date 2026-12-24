// src/babylon/combat/EnemyKits.ts
// How the two newer kinds of foe fight — each its own way, three moves each (the Enemy hosts it, as it hosts a sorcerer's Sorcery):
//
//  Stoners   blue demons the Za's magic took. From a way off they kick the air so hard it cuts (rankyaku): a crescent flying at him,
//            widening as it goes. They come at him: a dash forward, far and fast, leaving a trail of its magic; straight on
//            into the leap — up off its feet and down onto him, its fist driven into the ground at the clip's end, a small shock of
//            magic bursting out from there; then, close in, a few plain swings of its fists. A while into the fight its magic's up:
//            the swings mix with punches that throw a fist of magic at him (Akaza's), from close or from further off. Run from one, and
//            once he's well off (most of the way out of its sight) it stands and taunts him — quick, mocking.
//
//  Archers   the King's secret assassins. Tough; they see him from far off. Seen, they creep at him crouched till he's in bow range;
//            there they strafe from side to side and stand to shoot — a quick draw and loose, now and then a fan of three. Close in
//            (INNER), they leap at him, knife out, and mix a two-kick combination, a stab and their guard; a flurry, a moment's step back, and
//            at him again — leaping back in if he gets away. (Out of a fight they run about the country, or lurk crouched in the bushes.)
//
// Their guard (blocking) and their flinches are the Enemy's own, as everyone's.

import { Vector3 } from "@babylonjs/core";
import type { NinjaAnimation, RootPath } from "../characters/SkeletalCharacter";
import type { ShotKind } from "./EnemyFx";

export interface KitHost {
  /** Where its feet are. */
  readonly position: Vector3;
  facing(): number;
  face(toward: { x: number; z: number }, dt: number): void;
  /** Steps toward `target` at `speed`; false if something's in the way. `instant`: at that speed at once (a dash), not building up to it. */
  moveTo(target: { x: number; z: number }, speed: number, dt: number, instant?: boolean): boolean;
  /** Put right at `at`, `height` m over the ground there (its feet left to its clip while it's off the ground) — a leap's arc. */
  place(at: { x: number; z: number }, height: number): void;
  /** Its feet kept to the ground (the usual) or left to its clip (a dive). */
  feetOnGround(on: boolean): void;
  /** Where a blow's to land, shown on the ground round `at` — `radius` wide, for `seconds`. */
  warnCircle(at: { x: number; z: number }, radius: number, seconds: number): void;
  play(clip: NinjaAnimation, loop: boolean, pace?: number): void;
  clipSeconds(clip: NinjaAnimation): number;
  /** Whether a clip's in yet (its pack comes in the background: asked before a move that goes by its clip). */
  hasClip(clip: NinjaAnimation): boolean;
  /** A hand's place in the world (null before its model's in). */
  hand(side: "left" | "right"): Vector3 | null;
  /** A foot's place in the world (null before its model's in). */
  foot(side: "left" | "right"): Vector3 | null;
  /** A clip's own travel, in world metres at its size (see SkeletalCharacter.rootPath). */
  rootPath(clip: NinjaAnimation): RootPath | null;
  /** A blow in the cone before it: out to `radius` m, within `half` (radians) either side of where it faces. */
  coneHit(radius: number, half: number, damage: number): void;
  /** A rankyaku: the cut of air kicked off `from` at `to`. */
  slash(from: Vector3, to: Vector3, damage: number): void;
  /** Up with its guard, if it may (false: not now). */
  guard(): boolean;
  /** One blow's worth of its damage. */
  damage(): number;
  /** Throws `kind` from `from` at `to`. */
  shoot(kind: ShotKind, from: Vector3, to: Vector3, damage: number): void;
  /** A blow landing round `at` (on him if he's within `radius`). */
  impact(at: Vector3, radius: number, damage: number): void;
  /** A small shock of its magic bursting out over the ground from `at` (the look: its blow's `impact`). */
  groundShock(at: Vector3, radius: number): void;
  /** Its blow's reach flashed before it, just before it lands. */
  warnCone(radius: number, seconds: number): void;
  /** The magic trail behind a dash (on while it dashes). */
  trail(on: boolean): void;
  /** Whether it's in cover where it is (the woods, or by a village or town) — where an archer lies in wait. */
  inCover(): boolean;
  /** What's in its hands (an archer's bow, or its knife). */
  holding(what: "bow" | "knife"): void;
  /** Its walk and run (m/s), and how far off it sees him and gives up on him. */
  readonly walkSpeed: number;
  readonly runSpeed: number;
  readonly sight: number;
  readonly leash: number;
  /** Set on him wherever he is (a Survival round's foes, a provoked one): it comes for him, not waiting for him to come in range. */
  readonly hunting: boolean;
  /** Out of it: back to where it came from (he's got away). */
  giveUp(): void;
}

export interface EnemyKit {
  /** A frame of its fight. */
  update(dt: number, player: Vector3, distance: number): void;
  /** Out of the fight (spotting him, guarding, flinching, gone home): its move in hand dropped. */
  interrupt(): void;
  /** Out of a fight, standing about: its own way (an archer lurking, crouched) — null: the usual idle. */
  readonly idlePose: { clip: NinjaAnimation; pace: number } | null;
  /** Lurking where it is (no roaming about). */
  readonly lurking: boolean;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const chest = (p: Vector3) => p.add(new Vector3(0, 0.25, 0));

// ---------------------------------------------------------------------------------------------------------------------------------
// The Stoners
// ---------------------------------------------------------------------------------------------------------------------------------

/** How fast its walk and run clips go across the ground at their own pace (m/s, read off them). */
export const STONER_WALK_STRIDE = 0.87;
export const STONER_RUN_STRIDE = 3.24;
/** Its dash forward: from further off than this it dashes in (m), stopping this far short of him — up to this far at a go — and how long that takes (s). */
const STONER_DASH_FROM = 11;
const STONER_DASH_SHORT = 6;
const STONER_DASH_MOST = 18;
const STONER_DASH_SPEED = 34;
const STONER_DASH_GAP: [number, number] = [2.5, 4];
/** Its leap onto him: from this near (and not when he's right there), between leaps (s), how long it's in the air, how high it goes, and its blow. */
const STONER_LEAP_RANGE = 11;
const STONER_LEAP_NEAREST = 2.4;
const STONER_LEAP_GAP: [number, number] = [3.5, 6];
const STONER_LEAP_HEIGHT = 3.4;
/** The shock its slam sends out, and its blow (× its damage). */
// (Each cone's warning ~0.14 s sooner since 2026-11-27 — the user: a little earlier before they hit.)
const STONER_SHOCK_RADIUS = 3;
const STONER_LEAP_DAMAGE = 1.25;
/** Its plain swings: from this close, a few at a time with this gap between (s), then a breather (s) — and each blow. */
const STONER_REACH = 1.8;
const STONER_FLURRY: [number, number] = [2, 3];
const STONER_SWING_GAP = 0.4;
const STONER_REST: [number, number] = [1.6, 2.6];
const STONER_SWING_PACE = 1.15;
const STONER_SWING_DAMAGE = 0.8;
/** Where in a plain swing's clip it lands (a share of the clip). */
const STONER_SWING_LANDS: Record<"hookPunch" | "punching", number> = { hookPunch: 0.42, punching: 0.36 };
/** Its magic's up after this long in the fight (s, close enough to count): then Akaza's punches — from this far at most, between them (s), and every so many blows when close. */
const STONER_MAGIC_AFTER = 13;
const STONER_PUNCH_RANGE = 20;
const STONER_PUNCH_GAP: [number, number] = [3, 4.6];
const STONER_CLOSE_FIGHT = 15;
/** In this close its magic needs no time to rise: its punches and its flying leap one on another, between the plain blows (s between punches). */
const STONER_CLOSE_MIX = 7;
const STONER_CLOSE_PUNCH_GAP: [number, number] = [1.5, 2.6];
/** Its rankyaku: from this far (m), between them (s), how fast the clip's played; the moment (its own seconds) the foot's right out, and where it's left off (s). */
const RANKYAKU_NEAREST = 6;
const RANKYAKU_FURTHEST = 28;
const RANKYAKU_GAP: [number, number] = [6, 10];
const RANKYAKU_PACE = 1.3;
const RANKYAKU_KICK = 1.33;
const RANKYAKU_ENDS = 2.45;
const RANKYAKU_DAMAGE = 1.3;
/**
 * The leap's one clip (its slam), played through at `pace`, and its own moments (s into it, read off its hips): the run-up's last step
 * and off the ground, the landing, and the fist driven into the ground — the leap's arc and its blow go by them, so it's up when the clip
 * springs and down when it lands.
 */
const STONER_LEAP_CLIP = { pace: 1.6, takeoff: 0.55, land: 1.53, blow: 1.75 };
/** Where in its clips the fist's let go (a share of the clip). */
const PUNCH_RELEASE = 0.42;
/** He's running off: once he's this share of its sight away, and getting further — it taunts him. */
const TAUNT_FROM = 0.7;

type StonerMove =
  | { kind: "punch" | "slam"; t: number; seconds: number; released: boolean }
  | { kind: "rankyaku"; t: number; released: boolean }
  | { kind: "swing"; clip: "hookPunch" | "punching"; t: number; seconds: number; landed: boolean; warned: boolean }
  | { kind: "dash"; t: number; to: { x: number; z: number }; seconds: number }
  | { kind: "leap"; t: number; from: { x: number; z: number }; to: { x: number; z: number } }
  | null;

export class StonerKit implements EnemyKit {
  readonly idlePose = null;
  readonly lurking = false;
  private move: StonerMove = null;
  /** Whether it's within reach of its fists (left only a little past the line — see update). */
  private inReach = false;
  private punchIn = rand(...STONER_PUNCH_GAP);
  private restIn = 0;
  private dashIn = rand(0.3, 1);
  private leapIn = 0;
  private rankyakuIn = rand(1.5, 4);
  private lastDistance = 0;
  private fleeing = 0;
  private taunting = false;
  /** How long it's been at him (see STONER_MAGIC_AFTER), and which side of its next plain swing it throws. */
  private fighting = 0;
  private swingsLeft = rand(...STONER_FLURRY);
  private leftHand = false;

  constructor(private host: KitHost) {}

  interrupt() {
    if (this.move?.kind === "dash" || this.move?.kind === "leap") this.host.trail(false);
    if (this.move?.kind === "leap") this.host.place(this.host.position, 0);
    if (this.move?.kind === "rankyaku") this.host.feetOnGround(true);
    this.move = null;
    this.taunting = false;
  }

  update(dt: number, player: Vector3, distance: number) {
    const h = this.host;
    this.punchIn -= dt;
    this.restIn -= dt;
    this.dashIn -= dt;
    this.leapIn -= dt;
    this.rankyakuIn -= dt;
    if (distance > h.leash) {
      this.interrupt();
      this.fighting = 0;
      h.giveUp();
      return;
    }
    if (distance < STONER_CLOSE_FIGHT) this.fighting += dt;
    // Is he running off? (Further each moment, by a stride a second or more.)
    this.fleeing = distance - this.lastDistance > dt * 1.5 ? this.fleeing + dt : Math.max(0, this.fleeing - dt * 2);
    this.lastDistance = distance;
    if (this.move) return this.runMove(dt, player, distance);
    // Well off and still going: it stands and taunts him, quick and mocking — till he turns back (or is gone).
    // (Not hunting him — a Survival round's foes come on: stood taunting, they seemed not to fight at all.)
    if (!h.hunting && distance > h.sight * TAUNT_FROM && (this.fleeing > 0.35 || this.taunting)) {
      if (!this.taunting) h.play("stonerTaunt", true, 2.2);
      this.taunting = true;
      h.face(player, dt);
      if (distance < h.sight * (TAUNT_FROM - 0.12)) this.taunting = false;
      return;
    }
    this.taunting = false;
    const magicUp = this.fighting >= STONER_MAGIC_AFTER;
    // Far enough for it to fly: a kick that cuts the air.
    if (this.rankyakuIn <= 0 && distance >= RANKYAKU_NEAREST && distance <= RANKYAKU_FURTHEST && h.hasClip("stonerRankyaku")) return this.startRankyaku(player);
    // A long way off: dash in at him — straight on into the leap.
    if (this.dashIn <= 0 && distance > STONER_DASH_FROM) return this.startDash(player, distance);
    // In range of a leap (he's not right on top of it): up and onto him.
    if (this.leapIn <= 0 && distance <= STONER_LEAP_RANGE && distance >= STONER_LEAP_NEAREST) return this.startLeap(player);
    // Its magic up: a fist of it thrown at him, close or far.
    // (Or close in, whatever the time: its Akaza punch and its flying leap, one on the other.)
    if ((magicUp || distance <= STONER_CLOSE_MIX) && this.restIn <= 0 && this.punchIn <= 0 && distance <= STONER_PUNCH_RANGE) return this.startPunch(player, distance);
    // Close in: its fists.
    // (A little slack once it's in: stood on the edge of its reach, it flicked between its walk and its stance as he moved.)
    this.inReach = distance <= STONER_REACH + (this.inReach ? 0.7 : 0);
    if (this.inReach) {
      h.face(player, dt * 4);
      if (this.restIn <= 0) return this.startSwing();
      h.play("mageIdle", true);
      return;
    }
    // Else coming on, running — walking its last steps.
    const running = distance > 4;
    const speed = running ? h.runSpeed * (h.hunting ? 1 : 0.85) : h.walkSpeed * 1.6;
    h.moveTo(player, speed, dt);
    // (Its clips paced to the ground it covers — step for step, never gliding.)
    h.play(running ? "stonerRun" : "stonerWalk", true, speed / (running ? STONER_RUN_STRIDE : STONER_WALK_STRIDE));
    h.face(player, dt * 3);
  }

  private startSwing() {
    const h = this.host;
    const clip = this.leftHand ? "punching" : "hookPunch";
    this.leftHand = !this.leftHand;
    this.move = { kind: "swing", clip, t: 0, seconds: h.clipSeconds(clip) / STONER_SWING_PACE, landed: false, warned: false };
    h.play(clip, false, STONER_SWING_PACE);
    this.swingsLeft--;
    if (this.swingsLeft <= 0) {
      this.swingsLeft = Math.round(rand(...STONER_FLURRY));
      this.restIn = this.move.seconds + rand(...STONER_REST);
    } else this.restIn = this.move.seconds + STONER_SWING_GAP;
  }

  private startPunch(player: Vector3, distance: number) {
    const h = this.host;
    const pace = 1.25;
    this.move = { kind: "punch", t: 0, seconds: h.clipSeconds("stonerPunch") / pace, released: false };
    h.face(player, 1);
    h.play("stonerPunch", false, pace);
    const close = distance <= STONER_CLOSE_MIX;
    this.punchIn = rand(...(close ? STONER_CLOSE_PUNCH_GAP : STONER_PUNCH_GAP));
    // (Close in, straight on from it into its leap, if he's given it room — else a plain blow or two.)
    this.restIn = close ? rand(0.2, 0.6) : rand(...STONER_REST);
    if (close) this.leapIn = Math.min(this.leapIn, 0.5);
  }

  private startRankyaku(player: Vector3) {
    const h = this.host;
    this.move = { kind: "rankyaku", t: 0, released: false };
    this.rankyakuIn = rand(...RANKYAKU_GAP);
    this.restIn = Math.max(this.restIn, 0.4);
    h.face(player, 1);
    h.feetOnGround(false); // (it's off the ground through the kick: its clip's height is its own)
    h.play("stonerRankyaku", false, RANKYAKU_PACE);
  }

  private startLeap(player: Vector3) {
    const h = this.host;
    // Coming down right on him (a step short, the fist's reach), where he's standing now — shown on the ground while it's in the air.
    const dx = player.x - h.position.x;
    const dz = player.z - h.position.z;
    const d = Math.hypot(dx, dz) || 1;
    const short = Math.min(d, 0.9);
    const to = { x: player.x - (dx / d) * short, z: player.z - (dz / d) * short };
    this.move = { kind: "leap", t: 0, from: { x: h.position.x, z: h.position.z }, to };
    this.leapIn = rand(...STONER_LEAP_GAP);
    this.dashIn = Math.max(this.dashIn, 1.5);
    h.face(player, 1);
    // (Its slam clip, the whole of it: the leap goes by it — see runMove.)
    h.play("stonerSlam", false, STONER_LEAP_CLIP.pace);
    h.warnCircle(to, STONER_SHOCK_RADIUS, STONER_LEAP_CLIP.blow / STONER_LEAP_CLIP.pace);
  }

  private startDash(player: Vector3, distance: number) {
    const h = this.host;
    const far = Math.min(STONER_DASH_MOST, distance - STONER_DASH_SHORT);
    const k = far / Math.max(0.01, distance);
    const to = { x: h.position.x + (player.x - h.position.x) * k, z: h.position.z + (player.z - h.position.z) * k };
    this.move = { kind: "dash", t: 0, to, seconds: far / STONER_DASH_SPEED };
    this.dashIn = rand(...STONER_DASH_GAP);
    this.leapIn = 0; // (straight on into the leap)
    h.trail(true);
    h.play("stonerRun", true, 2.2);
  }

  private runMove(dt: number, player: Vector3, distance: number) {
    const h = this.host;
    const m = this.move!;
    m.t += dt;
    if (m.kind === "rankyaku") {
      const kick = RANKYAKU_KICK / RANKYAKU_PACE;
      // (Turned on him right up to the spin; then it's committed.)
      if (m.t < kick - 0.2) h.face(player, dt * 5);
      if (!m.released && m.t >= kick) {
        m.released = true;
        const f = h.facing();
        const foot = h.foot("right");
        // (Off its foot, as it sweeps past the front of the spin — thrown from just before the body, so it doesn't leave from behind it.)
        const from = new Vector3(h.position.x + Math.sin(f) * 0.9, foot ? Math.max(foot.y, h.position.y + 1.2) : h.position.y + 1.5, h.position.z + Math.cos(f) * 0.9);
        const to = chest(player);
        h.slash(from, new Vector3(to.x, Math.max(to.y, from.y - 0.4), to.z), h.damage() * RANKYAKU_DAMAGE);
      }
      if (m.t >= RANKYAKU_ENDS / RANKYAKU_PACE) {
        h.feetOnGround(true);
        this.move = null;
      }
      return;
    }
    if (m.kind === "leap") {
      // By its clip: the run-up on the spot, off the ground as the clip springs — up in an arc onto him, over its top as the clip's is,
      // down as the clip lands — and its fist driven into the ground as the clip drives it.
      const L = STONER_LEAP_CLIP;
      const c = m.t * L.pace;
      const u = Math.max(0, Math.min(1, (c - L.takeoff) / (L.land - L.takeoff)));
      const e = u * u * (3 - 2 * u);
      if (u > 0) {
        h.trail(u < 1);
        h.place({ x: m.from.x + (m.to.x - m.from.x) * e, z: m.from.z + (m.to.z - m.from.z) * e }, 4 * u * (1 - u) * STONER_LEAP_HEIGHT);
      } else h.face(player, dt * 3);
      if (c >= L.blow) {
        h.place(m.to, 0);
        h.trail(false);
        // (The fist in the ground: a small shock out from it — and the blow, on whoever's in it.)
        const at = new Vector3(m.to.x, h.position.y, m.to.z);
        h.groundShock(at, STONER_SHOCK_RADIUS);
        h.impact(at, STONER_SHOCK_RADIUS, h.damage() * STONER_LEAP_DAMAGE);
        this.move = { kind: "slam", t: m.t, seconds: h.clipSeconds("stonerSlam") / L.pace, released: true }; // (rising from it)
        this.restIn = Math.max(this.restIn, m.t < h.clipSeconds("stonerSlam") / L.pace ? h.clipSeconds("stonerSlam") / L.pace - m.t + 0.25 : 0.25);
      }
      return;
    }
    if (m.kind === "dash") {
      const blocked = !h.moveTo(m.to, STONER_DASH_SPEED, dt, true);
      h.face(m.to, dt * 3);
      if (blocked || m.t >= m.seconds || Math.hypot(m.to.x - h.position.x, m.to.z - h.position.z) < 0.6) {
        h.trail(false);
        this.move = null;
      }
      return;
    }
    if (m.kind === "swing") {
      const lands = STONER_SWING_LANDS[m.clip] * m.seconds;
      if (!m.landed) {
        h.face(player, dt * 4);
        if (distance > STONER_REACH * 0.7) h.moveTo(player, 2.4, dt); // (the weight going into it)
      }
      if (!m.warned && m.t >= lands - 0.36) {
        m.warned = true;
        h.warnCone(STONER_REACH, 0.38);
      }
      if (!m.landed && m.t >= lands) {
        m.landed = true;
        const f = h.facing();
        h.impact(h.position.add(new Vector3(Math.sin(f) * 1, 0, Math.cos(f) * 1)), 1.15, h.damage() * STONER_SWING_DAMAGE);
      }
      if (m.t >= m.seconds) this.move = null;
      return;
    }
    if (!m.released) h.face(player, dt * 2);
    // (A slam here is only the leap's, rising from it: its blow's been struck.)
    if (!m.released && m.t >= m.seconds * PUNCH_RELEASE) {
      m.released = true;
      const fist = h.hand("right") ?? h.position.add(new Vector3(0, 1.4, 0));
      h.shoot("fist", fist, chest(player).add(new Vector3((Math.random() - 0.5) * 0.8, -0.2, (Math.random() - 0.5) * 0.8)), h.damage());
    }
    if (m.t >= m.seconds) this.move = null;
  }
}

// ---------------------------------------------------------------------------------------------------------------------------------
// The archers
// ---------------------------------------------------------------------------------------------------------------------------------

/** Its bow's range (m): beyond, it creeps in crouched; and how close it creeps before it shoots. */
const BOW_RANGE = 34;
const BOW_STAND = 28;
/** Inside this, it's at him with its knife (leaping in). */
const INNER = 19;
/**
 * Between INNER and this, it's too close for its bow and not yet close enough for its knife: it backs away, bow out, to get its range
 * back — till he comes inside INNER, when it's at him at once.
 */
const GIVE_GROUND = 21;
/** Close in it strikes this many blows at a go, one straight on another, before a moment's step back. */
const FLURRY: [number, number] = [6, 10];
/** It leaps back in if he's got this far away — not again till this long (s) after the last. */
const LEAP_AGAIN_FROM = 4.5;
const LEAP_GAP = 1.5;
/** Between shots (s), and the odds a shot's a fan of three. */
const SHOT_GAP: [number, number] = [0.7, 1.4];
const VOLLEY = 0.22;
/** Strafing between shots: how long (s), how fast (× its walk) — the strafe clips' own stride, so its feet don't slide (it looked to hover). */
const STRAFE_SECONDS: [number, number] = [0.8, 1.7];
const STRAFE_PACE = 0.55;
const STRAFE_CLIP_PACE = 1.1;
/** Its quick draw (pace × its clip) and its loose. */
const DRAW_PACE = 2.6;
const SHOOT_PACE = 1.6;
/** Its leap at him (a dive and roll): how long, and where it lands (m short of him) — it strikes the moment it's up. */
const LEAP_SECONDS = 1.4;
const LEAP_SHORT = 1.2;
/** Closer than this there's no room to dive: it fights him where it is. */
const LEAP_NEAREST = 3.2;
/** How far along the dive it's got (0..1) by each tenth of the clip, read off its hips: over the ground as the clip goes, not on its own curve. */
const LEAP_TRAVEL = [0, 0.1, 0.2, 0.3, 0.38, 0.47, 0.55, 0.66, 0.78, 0.84, 0.88, 1];
/** How far through the leap it's already into its blow (the roll's end and the strike run together). */
const LEAP_STRIKE_AT = 0.85; // (the hips well on their way up: cut sooner, it went into its blow from flat on the ground)
/** Its blow straight out of the roll: this much quicker than its usual (it rolled up and paused before the blow went in). */
const LEAP_STRIKE_PACE = 1.45;
/** How fast it steps in as its blow winds up (m/s): the weight going into it. */
const STRIKE_STEP = 3.2;
/** Its stab: reach, the moment (a share of its clip) it's right out, where the clip's left off, and how fast it's played. */
const MELEE_REACH = 1.9;
const STAB_LANDS = 0.3;
const STAB_ENDS_AT = 0.72;
const STAB_PACE = 1.3;
/**
 * Its kick combination: the Martelo, its left leg swung right out, and — as that foot comes down in front — straight on into the MMA kick off the right. Each clip's
 * own moments (s): the leg fully stretched (the blow falls there, not a moment before), and where it's left off for the next. Its reach, and how wide its cone is either side.
 */
const COMBO = [
  { clip: "archerMartelo" as NinjaAnimation, pace: 1.3, stretched: 0.52, ends: 0.95, damage: 0.75 },
  { clip: "archerMmaKick" as NinjaAnimation, pace: 1.25, stretched: 0.76, ends: 1.5, damage: 0.95 },
];
const KICK_REACH = 2.15;
const KICK_CONE = 0.72;
/** How near it starts its combination (it steps in as it goes). */
const KICK_FROM = 2.4;
/** The odds, each time it's choosing, of its guard (not again till this long after, s) and, of the rest, of the combination over the stab. */
const CLOSE_GUARD = 0.14;
const CLOSE_GUARD_GAP: [number, number] = [3.5, 6];
const CLOSE_COMBO = 0.65;
/** Backing off to range again (s). */
const BACK_OFF_SECONDS = 0.4;

type ArcherMove =
  | { kind: "draw" | "loose"; t: number; seconds: number; volley: boolean }
  | { kind: "strafe"; t: number; seconds: number; side: 1 | -1 }
  | { kind: "leap"; t: number; from: { x: number; z: number }; to: { x: number; z: number } }
  | { kind: "stab"; t: number; seconds: number; landed: boolean; warned: boolean }
  | { kind: "combo"; stage: number; pace: number; t: number; from: { x: number; z: number }; yaw: number; path: RootPath | null; landed: boolean; warned: boolean }
  | { kind: "back"; t: number }
  | null;

export class ArcherKit implements EnemyKit {
  private move: ArcherMove = null;
  /** Lying in wait till then (performance.now ms); not again till `coverNext`; and when it last looked about it for cover. */
  private coverUntil = 0;
  private coverNext = 0;
  private coverLooked = 0;
  private shotIn = rand(0.4, 1);
  private leapIn = 0;
  private guardIn = rand(0.5, 2);
  /** Blows struck since it last came in close, and how many till it steps back (see FLURRY). */
  private blows = 0;
  private flurry = Math.round(rand(...FLURRY));
  private knife = false;

  constructor(private host: KitHost) {}

  /**
   * Out across the land it's always on the move, running; come into cover (the woods, or by a village or town), it crouches there and
   * lies in wait a while — then it's off again.
   */
  get lurking(): boolean {
    const now = performance.now();
    if (now < this.coverUntil) return true;
    if (now < this.coverNext || now - this.coverLooked < 1000) return false;
    this.coverLooked = now;
    if (!this.host.inCover()) return false;
    this.coverUntil = now + rand(20, 40) * 1000;
    this.coverNext = this.coverUntil + rand(25, 45) * 1000;
    return true;
  }

  get idlePose() {
    return this.lurking ? { clip: "archerCrouch" as NinjaAnimation, pace: 0.02 } : null;
  }

  interrupt() {
    this.move = null;
    this.host.feetOnGround(true);
  }

  private arm(knife: boolean) {
    if (knife === this.knife) return;
    this.knife = knife;
    this.host.holding(knife ? "knife" : "bow");
  }

  update(dt: number, player: Vector3, distance: number) {
    const h = this.host;
    this.shotIn -= dt;
    if (distance > h.leash) {
      this.interrupt();
      h.giveUp();
      return;
    }
    this.leapIn -= dt;
    this.guardIn -= dt;
    if (this.move) return this.runMove(dt, player, distance);
    // Close in: at him with the knife — leaping in if there's ground to cover; on top of him, blow on blow.
    if (distance <= INNER) {
      this.arm(true);
      if (this.blows >= this.flurry) return this.start({ kind: "back", t: 0 });
      if (this.leapIn <= 0 && distance > (this.blows === 0 ? LEAP_NEAREST : LEAP_AGAIN_FROM)) {
        this.leapIn = LEAP_GAP;
        const k = (distance - LEAP_SHORT) / distance;
        return this.start({ kind: "leap", t: 0, from: { x: h.position.x, z: h.position.z }, to: { x: h.position.x + (player.x - h.position.x) * k, z: h.position.z + (player.z - h.position.z) * k } });
      }
      if (distance > KICK_FROM) {
        h.moveTo(player, h.runSpeed * 1.25, dt);
        h.face(player, dt * 4);
        h.play("archerRun", true, 1.2);
        return;
      }
      // Its guard, its kicks and its knife, mixed.
      if (this.guardIn <= 0 && Math.random() < CLOSE_GUARD && h.guard()) {
        this.guardIn = rand(...CLOSE_GUARD_GAP);
        return;
      }
      return Math.random() < CLOSE_COMBO && h.hasClip("archerMartelo") && h.hasClip("archerMmaKick") ? this.startCombo(false, player) : this.strike(false);
    }
    this.blows = 0;
    this.arm(false);
    // Too close for its bow, not yet close enough for its knife: it gives ground, bow out, to get its range back.
    if (distance < GIVE_GROUND) return this.start({ kind: "back", t: 0 });
    // Out of bow range: creeping in, crouched — or, hunting him (a Survival round), running in till it has him in range.
    if (distance > BOW_RANGE) {
      const run = h.hunting && distance > BOW_RANGE + 4;
      h.moveTo(player, run ? h.runSpeed : h.walkSpeed * 0.7, dt);
      h.face(player, dt * 2);
      h.play(run ? "archerRun" : "archerCrouch", true);
      return;
    }
    // In range: shoot when it's due (standing still), else strafe a little.
    if (this.shotIn <= 0) return this.start({ kind: "draw", t: 0, seconds: this.host.clipSeconds("archerDraw") / DRAW_PACE, volley: Math.random() < VOLLEY });
    if (distance > BOW_STAND && Math.random() < dt * 0.8) {
      h.moveTo(player, h.walkSpeed * 0.7, dt);
      h.play("archerCrouch", true);
      return;
    }
    this.start({ kind: "strafe", t: 0, seconds: rand(...STRAFE_SECONDS), side: Math.random() < 0.5 ? 1 : -1 });
  }

  private start(move: NonNullable<ArcherMove>) {
    const h = this.host;
    this.move = move;
    if (move.kind === "draw") h.play("archerDraw", false, DRAW_PACE);
    if (move.kind === "strafe") h.play(move.side > 0 ? "archerStrafeRight" : "archerStrafeLeft", true, STRAFE_CLIP_PACE);
    if (move.kind === "leap") {
      h.feetOnGround(false); // (the dive's hips are its clip's: kept to the ground they dragged it down through the leap)
      h.play("archerJump", false, h.clipSeconds("archerJump") / LEAP_SECONDS);
    }
    if (move.kind === "back") h.play("archerWalkBack", true);
  }

  private strike(quick: boolean) {
    this.host.feetOnGround(true);
    const pace = STAB_PACE * (quick ? LEAP_STRIKE_PACE : 1);
    this.move = { kind: "stab", t: 0, seconds: (this.host.clipSeconds("archerStab") * STAB_ENDS_AT) / pace, landed: false, warned: false };
    this.host.play("archerStab", false, pace);
  }

  private startCombo(quick: boolean, player: Vector3) {
    this.host.feetOnGround(true);
    this.host.face(player, 1);
    this.comboStage(0, quick ? 1.2 : 1);
  }

  private comboStage(stage: number, quicker: number) {
    const h = this.host;
    const K = COMBO[stage];
    const pace = K.pace * quicker;
    this.move = { kind: "combo", stage, pace, t: 0, from: { x: h.position.x, z: h.position.z }, yaw: h.facing(), path: h.rootPath(K.clip), landed: false, warned: false };
    h.play(K.clip, false, pace);
  }

  private runMove(dt: number, player: Vector3, distance: number) {
    const h = this.host;
    const m = this.move!;
    m.t += dt;
    switch (m.kind) {
      case "strafe": {
        // Across his front, still facing him.
        const toward = { x: (player.x - h.position.x) / Math.max(0.01, distance), z: (player.z - h.position.z) / Math.max(0.01, distance) };
        const to = { x: h.position.x + toward.z * m.side * 3, z: h.position.z - toward.x * m.side * 3 };
        if (!h.moveTo(to, h.walkSpeed * STRAFE_PACE, dt)) m.side = m.side > 0 ? -1 : 1;
        h.face(player, dt * 4);
        if (m.t >= m.seconds || distance <= GIVE_GROUND) this.move = null;
        return;
      }
      case "draw":
        h.face(player, dt * 6);
        if (m.t >= m.seconds) this.move = { kind: "loose", t: 0, seconds: h.clipSeconds("archerShoot") / SHOOT_PACE, volley: m.volley };
        if (this.move?.kind === "loose") {
          h.play("archerShoot", false, SHOOT_PACE);
          // Loosed: at his chest (a step aside and it misses) — or a fan of three.
          const from = h.hand("left") ?? h.position.add(new Vector3(0, 1.45, 0));
          const aim = chest(player);
          const shots = m.volley ? [-0.07, 0, 0.07] : [0];
          for (const spread of shots) {
            const dx = aim.x - from.x;
            const dz = aim.z - from.z;
            const c = Math.cos(spread);
            const s = Math.sin(spread);
            const to = { x: from.x + dx * c - dz * s + (Math.random() - 0.5) * 0.6, y: aim.y + (Math.random() - 0.5) * 0.3, z: from.z + dx * s + dz * c + (Math.random() - 0.5) * 0.6 };
            h.shoot("arrow", from, new Vector3(to.x, to.y, to.z), h.damage() * 0.45);
          }
          this.shotIn = rand(...SHOT_GAP);
        }
        return;
      case "loose":
        if (m.t >= m.seconds) this.move = null;
        return;
      case "leap": {
        // A dive at him and a roll, knife out, landing a step short: quick off the ground, easing as it rolls up — and into its blow
        // as it comes up, no pause between.
        const u = Math.min(1, m.t / LEAP_SECONDS);
        const place = (u / LEAP_STRIKE_AT) * (LEAP_TRAVEL.length - 1);
        const at = Math.min(LEAP_TRAVEL.length - 2, Math.floor(place));
        const left = Math.min(1, LEAP_TRAVEL[at] + (LEAP_TRAVEL[at + 1] - LEAP_TRAVEL[at]) * (place - at));
        const want = { x: m.from.x + (m.to.x - m.from.x) * left, z: m.from.z + (m.to.z - m.from.z) * left };
        const gap = Math.hypot(want.x - h.position.x, want.z - h.position.z);
        if (gap > 0.01) h.moveTo(want, Math.min(18, gap / Math.max(dt, 1e-3)), dt, true);
        if (u < 0.25) h.face(player, dt * 6); // (set off at him; no turning in mid-air)
        if (u >= LEAP_STRIKE_AT) {
          if (distance <= KICK_FROM && Math.random() < CLOSE_COMBO && h.hasClip("archerMartelo") && h.hasClip("archerMmaKick")) this.startCombo(true, player);
          else this.strike(true);
        }
        return;
      }
      case "combo": {
        const K = COMBO[m.stage];
        const own = m.t * m.pace;
        const lands = K.stretched / m.pace;
        // The clip's own step in and back, over the ground (its standing foot stays where it's planted).
        if (m.path) {
          const { times, x, z } = m.path;
          let i = 0;
          while (i < times.length - 2 && times[i + 1] < own) i++;
          const q = Math.max(0, Math.min(1, (own - times[i]) / Math.max(1e-4, times[i + 1] - times[i])));
          const px = x[i] + (x[i + 1] - x[i]) * q - x[0];
          const pz = z[i] + (z[i + 1] - z[i]) * q - z[0];
          const c = Math.cos(m.yaw);
          const s = Math.sin(m.yaw);
          const want = { x: m.from.x + px * c + pz * s, z: m.from.z - px * s + pz * c };
          const gap = Math.hypot(want.x - h.position.x, want.z - h.position.z);
          if (gap > 0.01) h.moveTo(want, Math.min(14, gap / Math.max(dt, 1e-3)), dt, true);
        }
        // (Turned on him as it winds up; the leg once on its way, it's committed.)
        if (m.t < lands * 0.55) h.face(player, dt * 4);
        if (!m.warned && m.t >= lands - 0.34) {
          m.warned = true;
          h.warnCone(KICK_REACH, 0.36);
        }
        if (!m.landed && m.t >= lands) {
          m.landed = true;
          this.blows++;
          h.coneHit(KICK_REACH, KICK_CONE, h.damage() * K.damage);
        }
        if (own >= K.ends) {
          if (m.stage + 1 < COMBO.length) this.comboStage(m.stage + 1, m.pace / K.pace);
          else this.move = null;
        }
        return;
      }
      case "stab": {
        const lands = (STAB_LANDS / STAB_ENDS_AT) * m.seconds;
        if (!m.landed) {
          h.face(player, dt * 4);
          if (distance > MELEE_REACH * 0.65) h.moveTo(player, STRIKE_STEP, dt);
        }
        if (!m.warned && m.t >= lands - 0.36) {
          m.warned = true;
          h.warnCone(MELEE_REACH, 0.4);
        }
        if (!m.landed && m.t >= lands) {
          m.landed = true;
          this.blows++;
          const f = h.facing();
          h.impact(h.position.add(new Vector3(Math.sin(f) * 1.1, 0, Math.cos(f) * 1.1)), 1.2, h.damage() * 1.15);
        }
        if (m.t >= m.seconds) this.move = null;
        return;
      }
      case "back": {
        // Back off to its range, facing him, bow out again.
        const away = { x: (h.position.x - player.x) / Math.max(0.01, distance), z: (h.position.z - player.z) / Math.max(0.01, distance) };
        h.moveTo({ x: h.position.x + away.x * 3, z: h.position.z + away.z * 3 }, h.walkSpeed * 0.9, dt);
        h.face(player, dt * 4);
        // (Giving ground with its bow out: on till it's got its range — or he's come in, when it's at him.)
        if (!this.knife && (distance >= GIVE_GROUND || distance <= INNER)) {
          this.move = null;
          return;
        }
        if (this.knife && m.t >= BACK_OFF_SECONDS) {
          this.blows = 0;
          this.flurry = Math.round(rand(...FLURRY));
          this.move = null;
        }
        return;
      }
    }
  }
}
