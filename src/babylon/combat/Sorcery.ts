// src/babylon/combat/Sorcery.ts
// King Doobie's way of fighting (an enemy whose archetype is a `sorcerer` — see Enemy): a mage's, keeping his distance and drifting
// side to side, with five spells — one every few seconds, each shown on the ground before it lands:
//  - ice: a quick charge, then a frozen nova all round him that hurts and slows;
//  - wind: a quicker charge, then three spinning blades of wind down a wide lane (twice — his clip throws twice);
//  - fire: lava bursting up out of the ground under the player, three times, each a moment after its small circle shows (far off);
//  - grass: two great vines rise either side of him and clap together like a whip across the cone in front;
//  - lightning: sparks gather on him, a cloud spreads over everything round him and bolts rain down for some seconds, one at a
//    time and very fast, each where a small blue circle has just shown.
// He floats on a blue aura (not high), on a power that runs down as he does and fills again on the ground; behind his shield now and
// then he can't be hurt. At RAGE_AT of his health he rises high and reels for RAGE_SECONDS inside a barrier nothing gets through,
// then comes down and fights on. His blows are the enemy's impacts (EnemyManager deals them); the look is SorceryFx's.
// Aubrey Gramm fights the same way with lightning alone (see SorceryKit).

import { Vector3 } from "@babylonjs/core";
import type { NinjaAnimation } from "../characters/SkeletalCharacter";
import { sampleGroundHeight } from "../world/TerrainBuilder";
import { SORCERY_COLORS, SorceryFx } from "./SorceryFx";
import { WindDuelist } from "./WindDuelist";

/** What a sorcerer needs from the enemy it fights as. */
export interface SorceryHost {
  /** Where its feet are (moved by moveTo; its height is the ground's — Sorcery lifts it). */
  readonly position: Vector3;
  facing(): number;
  face(toward: Vector3, dt: number): void;
  /** Steps toward `target` at `speed`; false when it can't (something in the way). */
  moveTo(target: { x: number; z: number }, speed: number, dt: number): boolean;
  play(clip: NinjaAnimation, loop: boolean, pace?: number): void;
  /** A clip over the top half only, the legs going on (a cast on the move). */
  playUpper(clip: NinjaAnimation, pace: number): void;
  clipSeconds(clip: NinjaAnimation): number;
  /** Its hands (for the orbs), or null before its model's in. */
  hands(): (Vector3 | null)[];
  /** One blow's worth of its damage (its level's, its kind's). */
  damage(): number;
  /** A blow landing round `at` (on the player if he's within `radius`), and a slow on him if it lands. */
  impact(at: Vector3, radius: number, damage: number, slow?: { factor: number; seconds: number }): void;
  healthShare(): number;
  /** Its feet kept on the ground (not while it floats). */
  setGrounded(on: boolean): void;
}

type Spell = "ice" | "wind" | "fire" | "grass" | "lightning" | "bolts" | "shock" | "blink" | "timeStop" | "dome" | "detonate" | "dash" | "sphere" | "meteor" | "field";

/**
 * Whose sorcery: King Doobie's five elements (floating, raging in his barrier), or Aubrey Gramm's lightning — his storm (smaller,
 * shorter), bolts called down on the player three at a time, and a shock thrown out all round him in a ring of bolts. Aubrey neither
 * floats nor rages; he fights with his two friends beside him, so he leaves longer between spells.
 */
export type SorceryKit = "doobie" | "youngDoobie" | "jurgen" | "kingZaza" | "aubrey" | "aubreyAllOut";
const KITS: Record<
  SorceryKit,
  {
    spells: Spell[];
    floats: boolean;
    rages: boolean; /** Between one spell's end and the next's start (s): Doobie hardly lets up. */
    gap: readonly [number, number];
    /** Its storm: how wide, how long, how long before another — and how wide each of its bolts strikes (m; else STORM's × size). */
    storm: { radius: number; seconds: number; gap: number; hit?: number };
    /** How big its bolts' and shock's rings are, and how far its bolts reach (× BOLTS'/SHOCK's/STORM's own). */
    size?: number;
    /** How quickly he casts (× each spell's own pace). */
    pace?: number;
    /** His lightning's in Kush's toxic green (King Zaza's), not blue. */
    kush?: boolean;
  }
> = {
  // (Doobie's magic is Kush — the spirit realm's green lightning: time stopped, a dome he blinks across, marks set off, green bolts and storm.)
  doobie: { spells: ["timeStop", "bolts", "dome", "shock", "detonate", "lightning", "field"], floats: true, rages: true, gap: [0.7, 1.4], storm: { radius: 22, seconds: 7, gap: 16 }, kush: true },
  // (Doobie young — the duel for the crown, in the flashbacks: the same five, not yet all he'd become — more breath between them, a
  // smaller storm.)
  youngDoobie: { spells: ["bolts", "shock", "detonate", "lightning", "field"], floats: true, rages: true, gap: [1.1, 1.9], storm: { radius: 15, seconds: 4.5, gap: 18 }, kush: true },
  // (Jürgen Skunk, the King's challenger: the player's own wind, fought as a player fights — see WindDuelist.)
  jurgen: { spells: ["wind", "dash", "sphere"], floats: false, rages: false, gap: [0.25, 0.6], storm: { radius: 0, seconds: 0, gap: 999 } }, // (his fight's his own: see WindDuelist)
  // (King J.R. Zaza, the Survival Challenge's last: Kush — he blinks in beside you and a shock of it bursts out of him, calls its green
  // bolts down on you, rains a storm of it. Hardly a breath between, quick at all of it, wide.)
  kingZaza: {
    spells: ["blink", "bolts", "shock", "lightning", "timeStop", "dome", "detonate"],
    floats: true,
    rages: true,
    gap: [0.3, 0.75],
    storm: { radius: 18, seconds: 4, gap: 10, hit: 1.2 },
    size: 1.3,
    pace: 1.25,
    kush: true,
  },
  aubrey: { spells: ["bolts", "shock", "lightning"], floats: false, rages: false, gap: [2, 3.4], storm: { radius: 14, seconds: 3, gap: 12, hit: 1 } },
  // (Aubrey again, at the Lost Haze Ruins — all out this time: little breath between spells, his storm wide, every ring bigger.)
  aubreyAllOut: { spells: ["bolts", "shock", "lightning"], floats: false, rages: false, gap: [1.1, 1.9], storm: { radius: 21, seconds: 3.5, gap: 10, hit: 1.15 }, size: 1.5 },
};
/** Aubrey's bolts (three, each where a ring has just shown — on the player as he was then) and his shock (a ring of bolts round him). */
const BOLTS = { pace: 1.15, casts: [0.95, 1.3, 1.65], warn: 0.55, radius: 1.8, damage: 0.95, range: 30 };
const SHOCK = { pace: 1.3, release: 1.82, radius: 6.5, bolts: 9, damage: 1.05 };
// The player's own powers, in a boss's hands (a ring on the ground first, always, to get out of):
/** Kush: time stopped round him — whoever's inside all but frozen; a dome he blinks across, striking from each side; marks on the ground, set off together. */
const TIME_STOP = { pace: 1, release: 1.4, radius: 13, damage: 0.6, slow: { factor: 0.15, seconds: 2.4 } };
const DOME = { pace: 1, release: 1, radius: 11, blinks: 3, every: 0.55, warn: 0.42, hit: 2.6, damage: 0.85 };
const DETONATE = { pace: 1, at: 0.5, marks: 5, spread: 7, warn: 1.1, radius: 2.5, damage: 1.1 };
/** Wind: a dash straight through him down a lane; a sphere of it round him, dragging at whoever's caught. */
const DASH = { pace: 1.3, release: 0.7, length: 17, width: 2.6, damage: 1.15 };
const SPHERE = { pace: 1.1, release: 1.1, radius: 7.5, damage: 0.95, slow: { factor: 0.6, seconds: 1.6 } };
/** Fire's slam, out of the air onto where he was; lightning's field all round him. */
const METEOR = { pace: 1, fall: 1.25, radius: 7.5, damage: 1.5 };
const FIELD = { pace: 1, release: 1.15, radius: 10, bolts: 14, damage: 0.85 };

/** How far from the player he likes to be (m) — changing after each spell, so he comes in close (frost, vines) and stands off (fire). */
const RANGES = [6.5, 10, 15];
const RANGE_SLACK = 1.6;
const STRAFE_SPEED = 3.2;
const MOVE_SPEED = 4.6;
/** Floating: how high (m), how quickly he rises and sinks, how long his power lasts aloft and how long it takes to fill again. */
const FLOAT_HEIGHT = 1.7;
const FLOAT_RATE = 2.2;
const FLOAT_POWER_SECONDS = 9;
const FLOAT_CHARGE_SECONDS = 6;
/** His shield: up this long, at most once every SHIELD_GAP (s), when he's being hit up close. */
const SHIELD_SECONDS = 2.6;
const SHIELD_GAP = 8;
/** At this share of his health, once: up to RAGE_HEIGHT and RAGE_SECONDS reeling in his barrier, untouchable. */
export const RAGE_AT = 0.65;
const RAGE_SECONDS = 6;
const RAGE_HEIGHT = 5.2;
const RAGE_RISE = 1.4;

// The spells (clip paces, when in the clip — its own seconds — each lets go, reaches and strengths × one blow's damage). The moments
// are the clips' own, worked out from where the hands go (their fastest thrust, their arms' full stretch): the frost flung out at
// 1.82; the wind thrust out at 1.08 and held there (a volley each beat while the arms stay out); the fire summoned with the hand's
// raise at 0.95; the vines called up out of the ground at 0.65 and whipped together at 2.08; the storm drawn down at 1.38.
const ICE = { pace: 1.25, release: 1.82, radius: 8.5, damage: 1.15, slow: { factor: 0.5, seconds: 3 } };
const WIND = { pace: 1.2, releases: [1.08, 1.85, 2.6], blades: [-2.4, 0, 2.4], speed: 21, range: 30, width: 7.2, hitRadius: 1.35, damage: 0.6, spinRate: 14 };
const FIRE = { pace: 1, casts: [0.95, 1.3, 1.65], warn: 0.5, radius: 1.9, damage: 1.0, range: 36 };
const GRASS = { pace: 1.1, sprout: 0.65, clap: 2.08, range: 11.5, halfAngle: 0.95, damage: 1.3 };
const STORM = { pace: 1, cloudAt: 1.38, every: 0.2, warn: 0.32, hitRadius: 1.45, damage: 0.55, nearPlayer: 0.75 }; // (its size, length and how often: the kit's — see KITS)

interface Cast {
  spell: Spell;
  t: number;
  length: number;
  /** What's been let go so far (per spell: releases, casts…), and which of its throws has had its warning shown. */
  done: number;
  warned: number;
  /** Aimed at (a lane's way, a fire's spot) — fixed as it's let go. */
  aim: Vector3;
  yaw: number;
}

/** Kush's blink: how far from the player he lands (m). */
const BLINK_NEAR = 4.5;

/** How fast his eye follows the player (m/s) — about a run: a dash or a blink gets out from under what he's casting. */
const TRACK_SPEED = 9;

export class Sorcery {
  private fx: SorceryFx;
  /** Jürgen's: he fights as the player does (see WindDuelist), none of the rest of this. */
  private duel: WindDuelist | null = null;
  private cast: Cast | null = null;
  private nextSpellIn = 1.5;
  private lastSpell: Spell | null = null;
  private stormReadyAt = 8;
  private clock = 0;
  // Moving about.
  private strafeSide = 1;
  private strafeLeft = 0;
  private wantRange = RANGES[1];
  // Floating.
  private height = 0;
  private floatPower = 1;
  private floating = false;
  // Guarding.
  private shieldLeft = 0;
  private shieldReadyAt = 6;
  private hitsLately = 0;
  private raged = false;
  private rageLeft = 0;
  // In flight: the wind blades, the fires waiting to erupt, the bolts waiting to fall.
  private blades: { at: Vector3; dir: Vector3; travelled: number; hit: boolean }[] = [];
  private fires: { at: Vector3; left: number }[] = [];
  private stormLeft = 0;
  private stormAt = new Vector3();
  private nextBoltIn = 0;
  private bolts: { at: Vector3; left: number; radius: number; damage: number }[] = [];
  /** Where he thinks the player is: following him at no more than TRACK_SPEED — so a blink (Kush's) leaves his spells on the old spot. */
  private target = new Vector3();
  private tracking = false;
  /** The arena he keeps to (null: anywhere). */
  arena: { x: number; z: number; radius: number } | null = null;
  /** What it's thrown that's still in flight or yet to strike within `radius` of `at`: gone (Haze magic's Shinra Tensei). */
  dissolveNear(at: Vector3, radius: number) {
    const near = (p: Vector3) => Math.hypot(p.x - at.x, p.z - at.z) <= radius;
    this.blades = this.blades.filter((b) => !near(b.at));
    this.fires = this.fires.filter((f) => !near(f.at));
    this.bolts = this.bolts.filter((b) => !near(b.at));
  }

  /** Holding still (a cutscene before the fight, or the fight's over): no spells, no moving. */
  held = false;
  /** Its kit's rings and reach (see KITS' size). */
  private get size(): number {
    return KITS[this.kit].size ?? 1;
  }

  constructor(
    scene: import("@babylonjs/core").Scene,
    private host: SorceryHost,
    private kit: SorceryKit = "doobie",
  ) {
    this.fx = SorceryFx.for(scene);
    if (!KITS[kit].floats) this.floatPower = 0;
    if (kit === "jurgen") this.duel = new WindDuelist(scene, host, this.fx, () => this.arena);
  }

  /** Whether nothing can hurt him now (his shield, his barrier). */
  get invulnerable(): boolean {
    return this.shieldLeft > 0 || this.rageLeft > 0;
  }

  /** He was hit (for his shield). */
  struck() {
    this.duel?.struck();
    this.hitsLately += 1;
  }

  /** How high he floats over the ground (m). */
  get lift(): number {
    return this.height;
  }

  update(dt: number, player: Vector3, playerDistance: number) {
    this.clock += dt;
    this.fx.tint(!!KITS[this.kit].kush);
    const off = Vector3.Distance(this.target, player);
    if (!this.tracking || off <= TRACK_SPEED * dt) this.target.copyFrom(player);
    else this.target.addInPlace(player.subtract(this.target).scaleInPlace((TRACK_SPEED * dt) / off));
    this.tracking = true;
    this.hitsLately = Math.max(0, this.hitsLately - dt * 0.8);
    this.updateMissiles(dt);
    this.act(dt, player, playerDistance);
    // (After any step he's taken — a step sets his feet on the ground — lifted to where he floats.)
    this.updateFlight(dt);
    this.updateLook(this.cast && !this.held ? this.chargeShare() : 0);
  }

  private act(dt: number, player: Vector3, playerDistance: number) {
    if (this.duel) return this.duel.update(dt, player, playerDistance, this.held);
    if (this.held) {
      this.host.play("mageIdle", true);
      this.host.face(player, dt);
      return;
    }
    // At RAGE_AT, once: up high, and reeling in his barrier.
    if (!this.raged && KITS[this.kit].rages && this.host.healthShare() <= RAGE_AT) {
      this.raged = true;
      this.cast = null;
      this.rageLeft = RAGE_SECONDS + RAGE_RISE;
      this.host.play("mageIdle", true);
    }
    if (this.rageLeft > 0) {
      const before = this.rageLeft;
      this.rageLeft = Math.max(0, this.rageLeft - dt);
      if (before > RAGE_SECONDS && this.rageLeft <= RAGE_SECONDS) this.host.play("doobieFlinch", true, 1);
      if (this.rageLeft === 0) {
        this.host.play("mageIdle", true);
        this.nextSpellIn = 1;
      }
      this.host.face(player, dt);
      return;
    }
    // Being hit up close: his shield, now and then.
    if (this.shieldLeft > 0) {
      this.shieldLeft -= dt;
      if (this.shieldLeft <= 0) this.host.play("mageShieldEnd", false, 1.2);
      this.host.face(player, dt);
      return;
    }
    if (!this.cast && this.hitsLately >= 2.5 && playerDistance < 5 && this.clock >= this.shieldReadyAt) {
      this.shieldLeft = SHIELD_SECONDS;
      this.shieldReadyAt = this.clock + SHIELD_GAP;
      this.hitsLately = 0;
      this.host.play("mageShieldStart", false, 1.3);
      return;
    }
    if (this.cast) this.updateCast(dt);
    else {
      this.moveAbout(dt, playerDistance);
      this.nextSpellIn -= dt;
      if (this.nextSpellIn <= 0) this.beginSpell(playerDistance);
    }
  }

  /** Everything he's thrown gone (the fight's over, a cutscene); he comes down. */
  stop() {
    this.duel?.clear();
    this.cast = null;
    this.blades = [];
    this.fires = [];
    this.bolts = [];
    this.stormLeft = 0;
    this.fx.clear();
  }

  // ---------- Moving and floating ----------

  private moveAbout(dt: number, playerDistance: number) {
    const p = this.host.position;
    const tx = this.target.x - p.x;
    const tz = this.target.z - p.z;
    const len = Math.hypot(tx, tz) || 1;
    const rx = tz / len;
    const rz = -tx / len;
    let want: { x: number; z: number } | null;
    let speed = STRAFE_SPEED;
    const far = playerDistance > this.wantRange + RANGE_SLACK;
    const near = playerDistance < this.wantRange - RANGE_SLACK;
    if (far) {
      // In toward him, at a slant.
      want = { x: p.x + (tx / len) * 3 + rx * this.strafeSide * 1.2, z: p.z + (tz / len) * 3 + rz * this.strafeSide * 1.2 };
      speed = MOVE_SPEED;
    } else if (near) {
      want = { x: p.x - (tx / len) * 3 + rx * this.strafeSide * 2, z: p.z - (tz / len) * 3 + rz * this.strafeSide * 2 };
    } else {
      this.strafeLeft -= dt;
      if (this.strafeLeft <= 0) {
        this.strafeSide = Math.random() < 0.5 ? -1 : 1;
        this.strafeLeft = 1.5 + Math.random() * 2.5;
      }
      want = { x: p.x + rx * this.strafeSide * 3, z: p.z + rz * this.strafeSide * 3 };
    }
    if (want && this.arena) {
      // (Inside the arena's ring: never out past its edge.)
      const dx = want.x - this.arena.x;
      const dz = want.z - this.arena.z;
      const d = Math.hypot(dx, dz);
      const limit = this.arena.radius - 3;
      if (d > limit) {
        want = { x: this.arena.x + (dx / d) * limit, z: this.arena.z + (dz / d) * limit };
        this.strafeSide = -this.strafeSide;
      }
    }
    if (want && !this.host.moveTo(want, speed, dt)) this.strafeSide = -this.strafeSide;
    this.host.face(this.target, dt * 3);
    const strafing = !far && !near;
    this.host.play(this.floating ? "mageIdle" : strafing ? (this.strafeSide > 0 ? "mageStrafeRight" : "mageStrafeLeft") : "mageWalk", true, strafing ? STRAFE_SPEED / 3.6 : 1);
  }

  private updateFlight(dt: number) {
    if (this.duel) {
      this.height = this.duel.height;
      this.host.setGrounded(this.height < 0.05);
      const at = this.host.position;
      at.y = sampleGroundHeight(at.x, at.z, at.y) + this.height;
      return;
    }
    // Up while his power lasts, down to fill it again; up high for his rage.
    if (this.floating) {
      this.floatPower -= dt / FLOAT_POWER_SECONDS;
      if (this.floatPower <= 0) this.floating = false;
    } else {
      this.floatPower = Math.min(1, this.floatPower + dt / FLOAT_CHARGE_SECONDS);
      if (this.floatPower >= 1 && !this.held && KITS[this.kit].floats && Math.random() < dt * 0.35) this.floating = true;
    }
    const want = this.rageLeft > 0 ? RAGE_HEIGHT : this.floating && !this.held ? FLOAT_HEIGHT : 0;
    const rate = this.rageLeft > RAGE_SECONDS ? (RAGE_HEIGHT - FLOAT_HEIGHT) / RAGE_RISE + 1 : FLOAT_RATE;
    this.height += Math.max(-rate * dt, Math.min(rate * dt, want - this.height));
    this.host.setGrounded(this.height < 0.05);
    const p = this.host.position;
    p.y = sampleGroundHeight(p.x, p.z) + this.height + 0.08 * Math.sin(this.clock * 2.4) * Math.min(1, this.height);
  }

  // ---------- The spells ----------

  private beginSpell(playerDistance: number) {
    const kit = KITS[this.kit];
    const options: Spell[] = [];
    if (playerDistance < SHOCK.radius * this.size + 1) options.push("shock", "shock");
    if (playerDistance > SHOCK.radius * this.size * 0.6) options.push("blink", "blink");
    if (playerDistance < BOLTS.range * this.size) options.push("bolts", "bolts");
    if (playerDistance < ICE.radius + 1.5) options.push("ice", "ice");
    if (playerDistance < GRASS.range - 0.5) options.push("grass", "grass");
    if (playerDistance < WIND.range - 4) options.push("wind");
    if (playerDistance > 6 && playerDistance < FIRE.range) options.push("fire", "fire");
    if (this.clock >= this.stormReadyAt && this.stormLeft <= 0) options.push("lightning", "lightning");
    if (playerDistance < TIME_STOP.radius) options.push("timeStop");
    if (playerDistance < DOME.radius + 3) options.push("dome", "dome");
    if (playerDistance < 28) options.push("detonate", "detonate", "meteor");
    if (playerDistance > 5 && playerDistance < DASH.length) options.push("dash", "dash");
    if (playerDistance < SPHERE.radius + 2) options.push("sphere", "sphere");
    if (playerDistance < FIELD.radius + 1) options.push("field");
    const known = options.filter((s) => kit.spells.includes(s));
    const fresh = known.filter((s) => s !== this.lastSpell);
    const pool = fresh.length ? fresh : known;
    if (!pool.length) {
      this.nextSpellIn = 0.5;
      return;
    }
    let spell = pool[Math.floor(Math.random() * pool.length)];
    this.lastSpell = spell;
    // Kush's blink: there at once, beside him — and a shock bursting out of him where he lands (its ring shown first: get out of it).
    if (spell === "blink") {
      this.blinkBeside();
      spell = "shock";
    }
    const clip = clipOf(spell);
    const pace = paceOf(spell) * (kit.pace ?? 1);
    const length = Math.min(this.host.clipSeconds(clip) || 3, spell === "wind" ? 4.3 : 9) / paceOf(spell); // (in the spell's own time — see updateCast)
    const p = this.host.position;
    const yaw = Math.atan2(this.target.x - p.x, this.target.z - p.z);
    this.cast = { spell, t: 0, length, done: 0, warned: -1, aim: this.target.clone(), yaw };
    this.host.play(clip, false, pace);
    // The warnings that go up as it begins.
    const feet = new Vector3(p.x, sampleGroundHeight(p.x, p.z), p.z);
    if (spell === "ice") this.fx.ring(feet, ICE.radius, SORCERY_COLORS.frost, ICE.release / ICE.pace);
    if (spell === "grass") this.fx.cone(feet, yaw, GRASS.range, SORCERY_COLORS.grass, GRASS.clap / GRASS.pace);
    if (spell === "lightning") this.stormReadyAt = this.clock + kit.storm.gap;
    if (spell === "shock") this.fx.ring(feet, SHOCK.radius * this.size, this.boltColour, SHOCK.release / SHOCK.pace);
    if (spell === "timeStop") this.fx.ring(feet, TIME_STOP.radius, SORCERY_COLORS.kush, TIME_STOP.release / TIME_STOP.pace);
    if (spell === "dome") this.fx.ring(feet, DOME.radius, SORCERY_COLORS.kush, DOME.release + DOME.blinks * DOME.every);
    if (spell === "sphere") this.fx.ring(feet, SPHERE.radius, SORCERY_COLORS.wind, SPHERE.release / SPHERE.pace);
    if (spell === "field") this.fx.ring(feet, FIELD.radius, this.boltColour, FIELD.release / FIELD.pace);
    if (spell === "meteor") {
      const at = new Vector3(this.target.x, sampleGroundHeight(this.target.x, this.target.z), this.target.z);
      this.fx.ring(at, METEOR.radius, SORCERY_COLORS.fire, METEOR.fall / METEOR.pace);
    }
    if (spell === "dash") {
      const dir = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
      this.fx.lane(feet, dir, DASH.length, DASH.width * 2, SORCERY_COLORS.wind, DASH.release / DASH.pace);
    }
  }

  private updateCast(dt: number) {
    const c = this.cast!;
    c.t += dt * (KITS[this.kit].pace ?? 1); // (in the spell's own time: a quicker caster's runs faster)
    const p = this.host.position;
    const feet = new Vector3(p.x, sampleGroundHeight(p.x, p.z), p.z);
    const s = c.t; // (seconds into the spell; its clip's own times are × its pace)
    switch (c.spell) {
      case "ice":
        this.host.face(this.target, dt * 2);
        if (c.done === 0 && s >= ICE.release / ICE.pace) {
          c.done = 1;
          this.fx.frostNova(feet, ICE.radius);
          this.host.impact(feet, ICE.radius, this.host.damage() * ICE.damage, ICE.slow);
        }
        break;
      case "wind": {
        // Each throw: its lane shown as it winds up, then three blades sent down it.
        const next = WIND.releases[c.done];
        if (next !== undefined) {
          const at = next / WIND.pace;
          const warn = 0.6;
          if (s < at) this.host.face(this.target, dt * 4);
          if (s >= at - warn && c.warned !== c.done) {
            c.warned = c.done;
            const yaw = this.host.facing();
            const dir = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
            this.fx.lane(feet.add(dir.scale(1)), dir, WIND.range, WIND.width, SORCERY_COLORS.wind, warn);
          }
          if (s >= at) {
            c.done += 1;
            const yaw = this.host.facing();
            const dir = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
            const right = new Vector3(dir.z, 0, -dir.x);
            for (const off of WIND.blades)
              this.blades.push({
                at: feet
                  .add(right.scale(off))
                  .add(new Vector3(0, 1.1, 0))
                  .add(dir.scale(1.2)),
                dir,
                travelled: 0,
                hit: false,
              });
          }
        }
        break;
      }
      case "fire": {
        this.host.face(this.target, dt * 2);
        const next = FIRE.casts[c.done];
        if (next !== undefined && s >= next / FIRE.pace) {
          c.done += 1;
          // Under him, where he is now (a little way along where he's going, from the second on).
          const at = new Vector3(this.target.x, 0, this.target.z);
          at.y = sampleGroundHeight(at.x, at.z);
          this.fx.ring(at, FIRE.radius, SORCERY_COLORS.fire, FIRE.warn);
          this.fires.push({ at, left: FIRE.warn });
        }
        break;
      }
      case "grass": {
        const sprout = GRASS.sprout / GRASS.pace;
        const clap = GRASS.clap / GRASS.pace;
        const rise = Math.max(0, Math.min(1, (s - sprout) / 0.5));
        // (The lash over and down to the front: the last half second before the clap, root first and tip last — see SorceryFx.vineShape.)
        const swing = s < clap - 0.5 ? 0 : Math.min(1, (s - (clap - 0.5)) / 0.5);
        const back = s > clap + 0.4 ? Math.max(0, 1 - (s - clap - 0.4) / 0.5) : 1;
        this.fx.vinesAt(feet, c.yaw, rise * back, swing);
        if (c.done === 0 && s >= clap) {
          c.done = 1;
          const dir = new Vector3(Math.sin(c.yaw), 0, Math.cos(c.yaw));
          this.fx.vineClap(feet.add(dir.scale(5)));
          // In the cone: within its reach and its spread of the way he faced as it began.
          const to = this.target.subtract(feet);
          to.y = 0;
          const d = to.length();
          const angle = d > 0.01 ? Math.acos(Math.max(-1, Math.min(1, Vector3.Dot(to.normalize(), dir)))) : 0;
          if (d <= GRASS.range && angle <= GRASS.halfAngle) this.host.impact(this.target, 1.5, this.host.damage() * GRASS.damage);
        }
        if (s >= c.length - 0.05) this.fx.vinesAt(null);
        break;
      }
      case "bolts": {
        // Each in turn: a ring where he is now, and the bolt down onto it a moment later.
        this.host.face(this.target, dt * 2);
        const next = BOLTS.casts[c.done];
        if (next !== undefined && s >= next / BOLTS.pace) {
          c.done += 1;
          const at = new Vector3(this.target.x, 0, this.target.z);
          at.y = sampleGroundHeight(at.x, at.z);
          this.fx.ring(at, BOLTS.radius * this.size, this.boltColour, BOLTS.warn);
          this.bolts.push({ at, left: BOLTS.warn, radius: BOLTS.radius * this.size, damage: BOLTS.damage });
        }
        break;
      }
      case "timeStop": {
        this.host.face(this.target, dt * 2);
        if (c.done === 0 && s >= TIME_STOP.release / TIME_STOP.pace) {
          c.done = 1;
          for (let k = 0; k < 10; k++) {
            const a = (k / 10) * Math.PI * 2;
            this.fx.bolt(new Vector3(feet.x + Math.sin(a) * TIME_STOP.radius * 0.8, 0, feet.z + Math.cos(a) * TIME_STOP.radius * 0.8));
          }
          this.host.impact(feet, TIME_STOP.radius, this.host.damage() * TIME_STOP.damage, TIME_STOP.slow);
        }
        break;
      }
      case "dome": {
        // Across the dome from side to side: beside him, each time, a strike on where he stands a moment later.
        this.host.face(this.target, dt * 4);
        if (c.done < DOME.blinks && s >= DOME.release + c.done * DOME.every) {
          c.done += 1;
          this.blinkBeside();
          const at = new Vector3(this.target.x, sampleGroundHeight(this.target.x, this.target.z), this.target.z);
          this.fx.ring(at, DOME.hit, SORCERY_COLORS.kush, DOME.warn);
          this.bolts.push({ at, left: DOME.warn, radius: DOME.hit, damage: DOME.damage });
        }
        break;
      }
      case "detonate": {
        this.host.face(this.target, dt * 2);
        if (c.done === 0 && s >= DETONATE.at) {
          c.done = 1;
          for (let k = 0; k < DETONATE.marks; k++) {
            const a = (k / DETONATE.marks) * Math.PI * 2 + Math.random();
            const r = k === 0 ? 0 : DETONATE.spread * (0.4 + Math.random() * 0.6);
            const x = this.target.x + Math.sin(a) * r;
            const z = this.target.z + Math.cos(a) * r;
            const at = new Vector3(x, sampleGroundHeight(x, z), z);
            this.fx.ring(at, DETONATE.radius, SORCERY_COLORS.kush, DETONATE.warn);
            this.bolts.push({ at, left: DETONATE.warn, radius: DETONATE.radius, damage: DETONATE.damage });
          }
        }
        break;
      }
      case "dash": {
        if (c.done === 0 && s >= DASH.release / DASH.pace) {
          c.done = 1;
          // Through him and out the other side, in a blink of wind: a blow if he's still in the lane.
          const dx = Math.sin(c.yaw);
          const dz = Math.cos(c.yaw);
          const along = Math.max(0, Math.min(DASH.length, (this.target.x - p.x) * dx + (this.target.z - p.z) * dz));
          const nearX = p.x + dx * along;
          const nearZ = p.z + dz * along;
          this.host.impact(new Vector3(nearX, sampleGroundHeight(nearX, nearZ), nearZ), DASH.width, this.host.damage() * DASH.damage);
          for (let t = 0.2; t < 1; t += 0.2)
            this.fx.ring(
              new Vector3(p.x + dx * DASH.length * t, sampleGroundHeight(p.x + dx * DASH.length * t, p.z + dz * DASH.length * t), p.z + dz * DASH.length * t),
              1.1,
              SORCERY_COLORS.wind,
              0.3,
            );
          let x = p.x + dx * DASH.length;
          let z = p.z + dz * DASH.length;
          if (this.arena) {
            const ax = x - this.arena.x;
            const az = z - this.arena.z;
            const d = Math.hypot(ax, az);
            const limit = this.arena.radius - 3;
            if (d > limit) {
              x = this.arena.x + (ax / d) * limit;
              z = this.arena.z + (az / d) * limit;
            }
          }
          p.x = x;
          p.z = z;
        } else if (c.done === 0) this.host.face(c.aim, dt * 3);
        break;
      }
      case "sphere": {
        this.host.face(this.target, dt * 2);
        if (c.done === 0 && s >= SPHERE.release / SPHERE.pace) {
          c.done = 1;
          this.fx.ring(feet, SPHERE.radius, SORCERY_COLORS.wind, 0.35);
          this.host.impact(feet, SPHERE.radius, this.host.damage() * SPHERE.damage, SPHERE.slow);
        }
        break;
      }
      case "meteor": {
        this.host.face(c.aim, dt * 3);
        if (c.done === 0 && s >= METEOR.fall / METEOR.pace) {
          c.done = 1;
          // Down out of the air onto where he was, in a burst of fire.
          const at = new Vector3(c.aim.x, sampleGroundHeight(c.aim.x, c.aim.z), c.aim.z);
          p.x = at.x;
          p.z = at.z;
          this.fx.eruption(at, METEOR.radius * 0.6);
          this.host.impact(at, METEOR.radius, this.host.damage() * METEOR.damage);
        }
        break;
      }
      case "field": {
        this.host.face(this.target, dt * 2);
        if (c.done === 0 && s >= FIELD.release / FIELD.pace) {
          c.done = 1;
          for (let k = 0; k < FIELD.bolts; k++) {
            const a = (k / FIELD.bolts) * Math.PI * 2 + Math.random() * 0.3;
            const r = FIELD.radius * (0.4 + Math.random() * 0.6);
            this.fx.bolt(new Vector3(feet.x + Math.sin(a) * r, 0, feet.z + Math.cos(a) * r));
          }
          this.host.impact(feet, FIELD.radius, this.host.damage() * FIELD.damage);
        }
        break;
      }
      case "shock": {
        this.host.face(this.target, dt * 2);
        if (c.done === 0 && s >= SHOCK.release / SHOCK.pace) {
          c.done = 1;
          // A ring of bolts thrown down all round him at once, and the blow on whoever's inside it.
          for (let k = 0; k < SHOCK.bolts; k++) {
            const a = (k / SHOCK.bolts) * Math.PI * 2 + Math.random() * 0.3;
            const r = SHOCK.radius * this.size * (0.55 + Math.random() * 0.45);
            this.fx.bolt(new Vector3(feet.x + Math.sin(a) * r, 0, feet.z + Math.cos(a) * r));
          }
          this.host.impact(feet, SHOCK.radius * this.size, this.host.damage() * SHOCK.damage);
        }
        break;
      }
      case "lightning": {
        this.host.face(this.target, dt * 2);
        if (c.done === 0 && s >= STORM.cloudAt / STORM.pace) {
          c.done = 1;
          const storm = KITS[this.kit].storm;
          this.stormLeft = storm.seconds;
          this.stormAt.copyFrom(feet);
          this.nextBoltIn = 0.3;
          this.fx.storm(feet, storm.radius, storm.seconds + 0.6);
        }
        break;
      }
    }
    if (c.t >= c.length) {
      this.cast = null;
      this.wantRange = RANGES[Math.floor(Math.random() * RANGES.length)];
      if (c.spell === "grass") this.fx.vinesAt(null);
      const gap = KITS[this.kit].gap;
      this.nextSpellIn = gap[0] + Math.random() * (gap[1] - gap[0]);
      if (c.spell === "lightning") this.nextSpellIn += 1;
    }
  }

  /** How far a spell's charge has got (for the sparks and the orbs): building to its first release. */
  private chargeShare(): number {
    const c = this.cast;
    if (!c) return 0;
    const first =
      c.spell === "ice"
        ? ICE.release / ICE.pace
        : c.spell === "wind"
          ? WIND.releases[0] / WIND.pace
          : c.spell === "lightning"
            ? STORM.cloudAt / STORM.pace
            : c.spell === "shock"
              ? SHOCK.release / SHOCK.pace
              : c.spell === "grass"
                ? GRASS.clap / GRASS.pace
                : FIRE.casts[0] / FIRE.pace;
    if (c.done > 0 && c.spell !== "wind") return 0;
    return Math.max(0, Math.min(1, c.t / first)) * (c.spell === "lightning" ? 1 : 0.6);
  }

  /** The wind blades flying, the fires about to erupt, the storm's bolts. */
  private updateMissiles(dt: number) {
    for (let i = this.blades.length - 1; i >= 0; i--) {
      const b = this.blades[i];
      const step = WIND.speed * dt;
      b.at.addInPlace(b.dir.scale(step));
      b.travelled += step;
      b.at.y = sampleGroundHeight(b.at.x, b.at.z) + 1.1;
      if (!b.hit && Math.hypot(b.at.x - this.target.x, b.at.z - this.target.z) < WIND.hitRadius) {
        b.hit = true;
        this.host.impact(this.target, 1, this.host.damage() * WIND.damage);
      }
      if (b.travelled >= WIND.range) this.blades.splice(i, 1);
    }
    for (let i = 0; i < 6; i++) {
      const b = this.blades[i];
      this.fx.blade(i, b ? b.at : null, b ? Math.atan2(b.dir.x, b.dir.z) : 0, b ? this.clock * WIND.spinRate + i : 0);
    }
    for (let i = this.fires.length - 1; i >= 0; i--) {
      const f = this.fires[i];
      f.left -= dt;
      if (f.left <= 0) {
        this.fx.eruption(f.at, FIRE.radius);
        this.host.impact(f.at, FIRE.radius, this.host.damage() * FIRE.damage);
        this.fires.splice(i, 1);
      }
    }
    if (this.stormLeft > 0) {
      this.stormLeft -= dt;
      this.nextBoltIn -= dt;
      if (this.nextBoltIn <= 0 && this.stormLeft > STORM.warn) {
        this.nextBoltIn = STORM.every * (0.8 + Math.random() * 0.4);
        // Most near him (a little ahead of nothing: he can see it and step), the rest anywhere under the cloud.
        let at: Vector3;
        if (Math.random() < STORM.nearPlayer) {
          const a = Math.random() * Math.PI * 2;
          const r = Math.random() * 2.2;
          at = new Vector3(this.target.x + Math.sin(a) * r, 0, this.target.z + Math.cos(a) * r);
        } else {
          const a = Math.random() * Math.PI * 2;
          const r = Math.sqrt(Math.random()) * KITS[this.kit].storm.radius;
          at = new Vector3(this.stormAt.x + Math.sin(a) * r, 0, this.stormAt.z + Math.cos(a) * r);
        }
        at.y = sampleGroundHeight(at.x, at.z);
        const hit = KITS[this.kit].storm.hit ?? STORM.hitRadius * this.size;
        this.fx.ring(at, hit, this.boltColour, STORM.warn);
        this.bolts.push({ at, left: STORM.warn, radius: hit, damage: STORM.damage });
      }
    }
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.left -= dt;
      if (b.left <= 0) {
        this.fx.bolt(b.at);
        this.host.impact(b.at, b.radius, this.host.damage() * b.damage);
        this.bolts.splice(i, 1);
      }
    }
  }

  /** His lightning's colour: blue, or Kush's green. */
  private get boltColour() {
    return KITS[this.kit].kush ? SORCERY_COLORS.kush : SORCERY_COLORS.lightning;
  }

  /** Kush's blink: a few strides from the player (to one side or behind — inside the arena), at once, a flash where he was and is. */
  private blinkBeside() {
    const p = this.host.position;
    const a = Math.atan2(p.x - this.target.x, p.z - this.target.z) + (Math.random() < 0.5 ? 1 : -1) * (0.9 + Math.random() * 1.4);
    let x = this.target.x + Math.sin(a) * BLINK_NEAR;
    let z = this.target.z + Math.cos(a) * BLINK_NEAR;
    if (this.arena) {
      const dx = x - this.arena.x;
      const dz = z - this.arena.z;
      const d = Math.hypot(dx, dz);
      const limit = this.arena.radius - 3;
      if (d > limit) {
        x = this.arena.x + (dx / d) * limit;
        z = this.arena.z + (dz / d) * limit;
      }
    }
    this.fx.bolt(new Vector3(p.x, 0, p.z));
    p.x = x;
    p.z = z;
    this.fx.bolt(new Vector3(x, 0, z));
  }

  private updateLook(charge: number) {
    const p = this.host.position;
    const ground = sampleGroundHeight(p.x, p.z);
    const float = Math.min(1, this.height / FLOAT_HEIGHT);
    this.fx.body(new Vector3(p.x, p.y, p.z), Math.max(float, this.rageLeft > 0 ? 1 : 0), this.host.hands(), charge);
    const shield = this.shieldLeft > 0 ? Math.min(1, (SHIELD_SECONDS - this.shieldLeft) / 0.3, this.shieldLeft / 0.3) : 0;
    const barrier = this.rageLeft > 0 ? Math.min(1, (RAGE_SECONDS + RAGE_RISE - this.rageLeft) / 0.5, this.rageLeft / 0.5) : 0;
    this.fx.guard(new Vector3(p.x, Math.max(ground, p.y) + 1.1, p.z), shield, barrier);
  }
}

function clipOf(spell: Spell): NinjaAnimation {
  return (
    {
      ice: "doobieFreeze",
      wind: "doobieWind",
      fire: "doobieFire",
      grass: "doobieGrass",
      lightning: "doobieLightning",
      bolts: "doobieFire",
      shock: "doobieFreeze",
      blink: "doobieFreeze",
      timeStop: "doobieLightning",
      dome: "doobieFreeze",
      detonate: "doobieFire",
      dash: "doobieWind",
      sphere: "doobieWind",
      meteor: "doobieFire",
      field: "doobieLightning",
    } as const
  )[spell];
}

function paceOf(spell: Spell): number {
  return {
    ice: ICE.pace,
    wind: WIND.pace,
    fire: FIRE.pace,
    grass: GRASS.pace,
    lightning: STORM.pace,
    bolts: BOLTS.pace,
    shock: SHOCK.pace,
    blink: SHOCK.pace,
    timeStop: TIME_STOP.pace,
    dome: DOME.pace,
    detonate: DETONATE.pace,
    dash: DASH.pace,
    sphere: SPHERE.pace,
    meteor: METEOR.pace,
    field: FIELD.pace,
  }[spell];
}
