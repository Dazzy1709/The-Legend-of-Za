// src/babylon/combat/WindDuelist.ts
// Jürgen Skunk fights as the player fights: his wind is the player's own (the slashes over a cone, the near-instant dash with its trail and
// its wall, the sphere of slashes round him — MagicPowers and ElementPowers themselves, aimed at the player), and he moves as a player does:
// running, turning the way he runs, circling, rolling out of trouble, jumping now and then, closing in with the dash, and a sword combo when
// he's close. The ring before a sphere and the lane before a dash are the only warnings.

import { Vector3, type Scene } from "@babylonjs/core";
import { ELEMENT_POWER } from "../../content/magic";
import { footBlocked, rayHitDistance } from "../core/ColliderIndex";
import type { NinjaAnimation } from "../characters/SkeletalCharacter";
import { sampleGroundHeight } from "../world/TerrainBuilder";
import type { Combatant } from "./CombatManager";
import { MagicPowers } from "./MagicPowers";
import type { SorceryHost } from "./Sorcery";
import { SORCERY_COLORS, type SorceryFx } from "./SorceryFx";

/** His blow against the player's spell numbers (× one of his blows: they're written for the player's magic damage). */
const BLOW = 0.13;
/** How fast he runs (m/s) and how much ground the run clip covers at its own pace; his walk while a cast's going. */
const RUN = 7.6;
const RUN_STRIDE = 5.5;
const CAST_WALK = 3.2;
const STRAFE_STRIDE = 3.6;
/** Further than this he closes in (the dash, if it's ready); nearer than SWORD_RANGE, the sword. */
const CLOSE_IN = 15;
const KEEP = 8;
const SWORD_RANGE = 2.8;
/** Between uses (s), as a player's cooldowns go — each a little loose, so he's not a metronome. */
const SLASH_EVERY: [number, number] = [2.6, 3.8];
const DASH_EVERY: [number, number] = [3.2, 5];
const SPHERE_EVERY: [number, number] = [8, 11];
const ROLL_EVERY: [number, number] = [2.2, 4];
const JUMP_EVERY: [number, number] = [4.5, 8];
/** The warning before each (s). */
const DASH_WARN = 0.32;
const SPHERE_WARN = 0.55;
/** The roll: how long, how fast. The jump: how long, how high. */
const ROLL = { seconds: 0.62, speed: 8.5, pace: 1.9 };
const JUMP = { seconds: 0.85, height: 2.1 };
/** The sword chain: each swing's clip, its pace, when in it the blow lands (a share), how long it takes at that pace is the clip's. */
const CHAIN: { clip: NinjaAnimation; pace: number; lands: number; ends: number }[] = [
  { clip: "meleeAttackDownward", pace: 2, lands: 0.3, ends: 0.62 },
  { clip: "meleeAttackHorizontal", pace: 1.85, lands: 0.3, ends: 0.62 },
  { clip: "meleeAttack360", pace: 2.2, lands: 0.38, ends: 0.72 },
];
const SWORD = { reach: 1.5, damage: 0.42 };
/** Out of reach of the hit-back he doesn't stand about: hit this often lately, he rolls. */
const ROLL_WHEN_HIT = 1.5;

const rand = ([a, b]: [number, number]) => a + Math.random() * (b - a);

type Doing =
  | { kind: "free" }
  | { kind: "dash"; t: number; from: Vector3; to: Vector3; yaw: number; gone: boolean }
  | { kind: "sphere"; t: number }
  | { kind: "roll"; t: number; dir: { x: number; z: number } }
  | { kind: "swing"; t: number; hit: number; seconds: number; landed: boolean };

export class WindDuelist {
  private magic: MagicPowers;
  private doing: Doing = { kind: "free" };
  private slashIn = 1;
  private dashIn = 1.5;
  private sphereIn = 5;
  private rollIn = 2;
  private jumpIn = rand(JUMP_EVERY);
  private jumpT = -1;
  private castLeft = 0;
  private side = 1;
  private sideIn = 0;
  private hitsLately = 0;
  private playerAt = new Vector3();
  /** How high off the ground he is now (a jump). */
  height = 0;

  constructor(
    private scene: Scene,
    private host: SorceryHost,
    private fx: SorceryFx,
    private arena: () => { x: number; z: number; radius: number } | null,
  ) {
    const player: Combatant = {
      id: "duel-player",
      isEnemy: false,
      isDead: () => false,
      isInvulnerable: () => false,
      getPosition: () => this.playerAt,
      getCurrentHealth: () => 1,
      getMaxHealth: () => 1,
      getLevel: () => 1,
      getDefense: () => 0,
      receiveDamage: () => 0,
    };
    this.magic = new MagicPowers({
      scene,
      enemies: () => [player],
      // (His spells' blows are the enemy's impacts, as all his kind's are: they land through EnemyManager, on the real player.)
      hit: (_target, damage) => {
        this.host.impact(this.playerAt, 1.4, damage);
        return damage;
      },
      worldHit: (origin, direction, length) => rayHitDistance(scene, origin, direction, length, (m) => m.checkCollisions),
    });
  }

  struck() {
    this.hitsLately += 1;
  }

  /** Everything of his gone (the fight's over, a cutscene). */
  clear() {
    this.magic.clear();
    this.doing = { kind: "free" };
    this.jumpT = -1;
    this.height = 0;
  }

  private get blow(): number {
    return this.host.damage() * BLOW;
  }

  private feet(): Vector3 {
    const p = this.host.position;
    return new Vector3(p.x, sampleGroundHeight(p.x, p.z, p.y), p.z);
  }

  /** Kept inside the ring of the fight. */
  private inside(at: { x: number; z: number }): { x: number; z: number } {
    const a = this.arena();
    if (!a) return at;
    const dx = at.x - a.x;
    const dz = at.z - a.z;
    const d = Math.hypot(dx, dz);
    const limit = a.radius - 3;
    return d > limit ? { x: a.x + (dx / d) * limit, z: a.z + (dz / d) * limit } : at;
  }

  update(dt: number, player: Vector3, distance: number, held: boolean) {
    this.playerAt.set(player.x, player.y - 1, player.z);
    this.magic.update(dt);
    this.hitsLately = Math.max(0, this.hitsLately - dt * 0.7);
    this.updateJump(dt);
    if (held) {
      this.host.play("idle", true);
      this.host.face(player, dt);
      return;
    }
    for (const k of ["slashIn", "dashIn", "sphereIn", "rollIn", "jumpIn", "castLeft"] as const) this[k] -= dt;
    switch (this.doing.kind) {
      case "dash":
        return this.runDash(dt, this.doing);
      case "sphere":
        return this.runSphere(dt, player, this.doing);
      case "roll":
        return this.runRoll(dt, this.doing);
      case "swing":
        return this.runSwing(dt, player, distance, this.doing);
    }
    // In trouble up close: out of it.
    if (this.rollIn <= 0 && this.hitsLately >= ROLL_WHEN_HIT && distance < 7) return this.startRoll(player);
    if (this.jumpT < 0) {
      if (this.sphereIn <= 0 && distance < ELEMENT_POWER.wind.domain.radius * 0.85) return this.startSphere();
      if (this.dashIn <= 0 && (distance > CLOSE_IN || Math.random() < dt * 0.5)) return this.startDash(player);
      if (distance < SWORD_RANGE) return this.startSwing(0);
    }
    // The slashes, on the move: he keeps walking as they go, as a player does.
    if (this.slashIn <= 0 && distance < 26 && this.castLeft <= 0) {
      this.slashIn = rand(SLASH_EVERY);
      this.castLeft = 1.1;
      this.host.playUpper("mageCast", 1.2);
      const from = this.host.hands()[1] ?? this.feet().add(new Vector3(0, 1.3, 0));
      const dir = new Vector3(player.x - from.x, 0, player.z - from.z).normalize();
      this.magic.cast("wind", from, dir, this.blow);
    }
    if (this.jumpIn <= 0 && this.jumpT < 0 && this.castLeft <= 0) {
      this.jumpIn = rand(JUMP_EVERY);
      this.jumpT = 0;
      this.host.play("jumping", false, 1.3);
    }
    this.move(dt, player, distance);
  }

  private updateJump(dt: number) {
    if (this.jumpT < 0) return;
    this.jumpT += dt;
    const u = this.jumpT / JUMP.seconds;
    if (u >= 1) {
      this.jumpT = -1;
      this.height = 0;
      return;
    }
    this.height = 4 * u * (1 - u) * JUMP.height;
  }

  /** Running as a player runs: in at him, or round him; turned the way he's going — but at him, walking sidelong, while a cast's going. */
  private move(dt: number, player: Vector3, distance: number) {
    const h = this.host;
    const p = h.position;
    const dx = (player.x - p.x) / Math.max(0.01, distance);
    const dz = (player.z - p.z) / Math.max(0.01, distance);
    this.sideIn -= dt;
    if (this.sideIn <= 0) {
      this.side = Math.random() < 0.5 ? -1 : 1;
      this.sideIn = 0.9 + Math.random() * 1.6;
    }
    // In while he's far; round him at a slant, drifting in, once he's in range — the sword's for when he's closed the last of it.
    const inward = distance > KEEP ? 1 : distance > SWORD_RANGE ? 0.45 : 0;
    let wish = { x: dx * inward + dz * this.side * (distance > CLOSE_IN ? 0.25 : 1), z: dz * inward - dx * this.side * (distance > CLOSE_IN ? 0.25 : 1) };
    const len = Math.hypot(wish.x, wish.z) || 1;
    wish = { x: wish.x / len, z: wish.z / len };
    const casting = this.castLeft > 0;
    const speed = casting ? CAST_WALK : RUN;
    const to = this.inside({ x: p.x + wish.x * 3, z: p.z + wish.z * 3 });
    if (!h.moveTo(to, speed, dt)) {
      this.side = -this.side;
      this.sideIn = 1;
    }
    if (casting) {
      h.face(player, dt * 8);
      if (this.jumpT < 0) h.play(this.side > 0 ? "mageStrafeRight" : "mageStrafeLeft", true, CAST_WALK / STRAFE_STRIDE);
    } else {
      h.face(new Vector3(to.x, 0, to.z), dt * 9);
      if (this.jumpT < 0) h.play("running", true, RUN / RUN_STRIDE);
    }
  }

  private startDash(player: Vector3) {
    const h = this.host;
    const feet = this.feet();
    const flat = new Vector3(player.x - feet.x, 0, player.z - feet.z);
    const yaw = Math.atan2(flat.x, flat.z);
    flat.normalize();
    // Through him and out past him, as far as it goes (a wall stops it), and never out of the ring.
    const D = ELEMENT_POWER.wind.dash;
    const chest = feet.add(new Vector3(0, 0.9, 0));
    const want = Math.min(D.distance * 0.6, Vector3.Distance(feet, new Vector3(player.x, feet.y, player.z)) + 7);
    let reach = Math.max(0, Math.min(want, rayHitDistance(this.scene, chest, flat, want, (m) => m.checkCollisions) ?? want) - 0.9);
    while (reach > 1 && footBlocked(feet.x + flat.x * reach, feet.z + flat.z * reach, 0.5, feet.y)) reach -= 1;
    const end = this.inside({ x: feet.x + flat.x * reach, z: feet.z + flat.z * reach });
    const to = new Vector3(end.x, sampleGroundHeight(end.x, end.z, feet.y), end.z);
    this.dashIn = rand(DASH_EVERY);
    this.fx.lane(feet, flat, Vector3.Distance(feet, to), D.halfWidth * 4, SORCERY_COLORS.wind, DASH_WARN);
    this.doing = { kind: "dash", t: 0, from: feet, to, yaw, gone: false };
    h.play("mageIdle", true);
  }

  private runDash(dt: number, d: Extract<Doing, { kind: "dash" }>) {
    const h = this.host;
    const D = ELEMENT_POWER.wind.dash;
    d.t += dt;
    h.face(d.to, dt * 10);
    if (d.t < DASH_WARN) {
      this.magic.elements.windCharge(d.from.add(new Vector3(0, 1, 0)), Math.min(1, d.t / DASH_WARN));
      return;
    }
    if (!d.gone) {
      d.gone = true;
      this.magic.elements.windCharge(null);
      this.magic.elements.windDash(d.from, d.to, this.blow * D.damage);
      h.play("running", true, 2);
    }
    const k = Math.min(1, (d.t - DASH_WARN) / D.seconds);
    const e = 1 - (1 - k) * (1 - k);
    h.position.x = d.from.x + (d.to.x - d.from.x) * e;
    h.position.z = d.from.z + (d.to.z - d.from.z) * e;
    if (k >= 1) this.doing = { kind: "free" };
  }

  private startSphere() {
    this.sphereIn = rand(SPHERE_EVERY);
    this.fx.ring(this.feet(), ELEMENT_POWER.wind.domain.radius, SORCERY_COLORS.wind, SPHERE_WARN);
    this.host.playUpper("mageCast", 1.2);
    this.doing = { kind: "sphere", t: 0 };
    this.host.play("idle", true);
  }

  private runSphere(dt: number, player: Vector3, d: Extract<Doing, { kind: "sphere" }>) {
    d.t += dt;
    this.host.face(player, dt * 6);
    if (d.t < SPHERE_WARN) return;
    this.magic.elements.windDomain(this.feet(), this.blow * ELEMENT_POWER.wind.domain.damage);
    this.doing = { kind: "free" };
  }

  private startRoll(player: Vector3) {
    const p = this.host.position;
    this.rollIn = rand(ROLL_EVERY);
    this.hitsLately = 0;
    // Away and to one side.
    const a = Math.atan2(p.x - player.x, p.z - player.z) + (Math.random() < 0.5 ? 1 : -1) * (0.5 + Math.random() * 0.8);
    const dir = { x: Math.sin(a), z: Math.cos(a) };
    this.doing = { kind: "roll", t: 0, dir };
    this.host.face(new Vector3(p.x + dir.x * 4, 0, p.z + dir.z * 4), 1);
    this.host.play("moveRollStanding", false, ROLL.pace);
  }

  private runRoll(dt: number, d: Extract<Doing, { kind: "roll" }>) {
    const h = this.host;
    d.t += dt;
    const p = h.position;
    h.moveTo(this.inside({ x: p.x + d.dir.x * 3, z: p.z + d.dir.z * 3 }), ROLL.speed, dt);
    if (d.t >= ROLL.seconds) this.doing = { kind: "free" };
  }

  private startSwing(hit: number) {
    const c = CHAIN[hit];
    const seconds = ((this.host.clipSeconds(c.clip) || 1) * c.ends) / c.pace;
    this.doing = { kind: "swing", t: 0, hit, seconds, landed: false };
    this.host.play(c.clip, false, c.pace);
  }

  private runSwing(dt: number, player: Vector3, distance: number, d: Extract<Doing, { kind: "swing" }>) {
    const h = this.host;
    const c = CHAIN[d.hit];
    d.t += dt;
    if (!d.landed) {
      h.face(player, dt * 8);
      if (distance > SWORD.reach * 0.7) h.moveTo(player, 4, dt);
    }
    if (!d.landed && d.t >= (c.lands / c.ends) * d.seconds) {
      d.landed = true;
      const f = h.facing();
      const p = h.position;
      h.impact(new Vector3(p.x + Math.sin(f) * 1.1, sampleGroundHeight(p.x, p.z, p.y), p.z + Math.cos(f) * 1.1), SWORD.reach, h.damage() * SWORD.damage);
    }
    if (d.t < d.seconds) return;
    // The next of the chain if he's still in reach, as a player mashes on; the last, and he's out of there.
    if (d.hit + 1 < CHAIN.length && distance < SWORD_RANGE + 1) return this.startSwing(d.hit + 1);
    this.doing = { kind: "free" };
    if (d.hit + 1 >= CHAIN.length && this.rollIn <= 0) this.startRoll(player);
  }
}
