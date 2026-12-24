// src/babylon/combat/FirePowers.ts
// Fire magic's abilities. (Its look — the flames, the sparks, the circle on the ground — is FireFx's, shared with the fire weapons.)
//  - the fireball (the attack): a huge ball of fire, very quick — a great blast where it ends, going up like a firework, and the ground
//    round it burning a while (its flight and look: Fireballs);
//  - the jump: a great spiral of fire unwinding over the ground from under him (the ground left burning), and an explosion of fire
//    under his feet as he springs;
//  - the wings (the flight that follows): two wings of fire on his upper back, beating as he flies;
//  - the slam (Q, in the air): straight down wrapped in flame, and where he lands an explosion of fire — a blast ring racing out, a
//    flash, flames flung up — and fire spreading out over the ground from the middle to the rim.
// Everything's made once and reused.

import { heavyBlow } from "./strikeSignal";
import { QUALITY } from "../core/Quality";
import { FireFx, heat, sizes } from "./FireFx";
import { Fireballs } from "./Fireballs";
import { Color3, DynamicTexture, Mesh, MeshBuilder, ParticleSystem, type Scene, StandardMaterial, TransformNode, Vector3 } from "@babylonjs/core";
import { bodyAt, type Combatant } from "./CombatManager";
import type { MagicHost } from "./MagicPowers";
import { sampleGroundHeight } from "../world/TerrainBuilder";
import { FIRE_POWER } from "../../content/magic";

const BODY_HEIGHT = 1.0;
const bodyRadius = (e: Combatant) => (e.bodyRadius ?? 0.5) * (e.sizeScale ?? 1);

/** Fire's dive (Q): its tunnel's width (× the beam mesh's own — its foot then about the blast's radius), and how long it takes to slam down after him. */
const TUNNEL_WIDTH = FIRE_POWER.meteor.impact / (FIRE_POWER.meteor.beamRadius * 0.85);
const SLAM_SECONDS = 0.22;

export class FirePowers {
  private scene: Scene;
  private root: TransformNode;
  private clock = 0;
  // the fire racing over the ground (the jump's spiral, the slam's spread)
  private wave: { flames: ParticleSystem; at: Vector3; t: number; seconds: number; damage: number; radius: number; shape: "spiral" | "spread"; on: boolean; hit: Set<Combatant> } | null = null;
  // the wings
  private wings: { root: TransformNode; left: TransformNode; right: TransformNode; embers: ParticleSystem; shown: number; on: boolean } | null = null;
  // the slam
  private meteor: {
    beam: Mesh;
    beamMat: StandardMaterial;
    rings: Mesh[];
    beamFlames: ParticleSystem;
    beamOn: boolean;
    from: Vector3;
    to: Vector3;
    hit: Set<Combatant>;
    damage: number;
    /** The tunnel's top (where it trails from), the slam's time since landing and the ground it slams into. */
    top: number;
    slamT: number;
    ground: number;
  } | null = null;

  constructor(private host: MagicHost) {
    this.scene = host.scene;
    this.root = new TransformNode("fire-powers", this.scene);
  }

  // ---------- The flamethrower ----------

  private thrower: { flames: ParticleSystem; heart: ParticleSystem; sparks: ParticleSystem; from: Vector3; dir: Vector3; tick: number; on: boolean } | null = null;

  /** A frame of the flamethrower: a thick stream of fire out of `from` along `dir`, burning whoever's in its small cone. (Not called in a frame: it's stopped.) */
  flamethrower(from: Vector3, dir: Vector3, dt: number, dps: number) {
    const F = FIRE_POWER.flame;
    if (!this.thrower) {
      const at = new Vector3();
      const aim = new Vector3(0, 0, 1);
      const spreadOut = (out: Vector3, spread: number) => {
        out.set(aim.x + (Math.random() - 0.5) * spread, aim.y + (Math.random() - 0.5) * spread * 0.7, aim.z + (Math.random() - 0.5) * spread);
      };
      const stream = (name: string, capacity: number, spread: number) => {
        const ps = this.flameParticles(name, capacity, 0.5, 0.95, 0.34, 0.56);
        ps.startPositionFunction = (_m, pos) => pos.copyFrom(at);
        ps.startDirectionFunction = (_m, out) => spreadOut(out, spread);
        // (Its flames carried as far as its burn reaches.)
        ps.minEmitPower = 22 * (F.range / 12) * 0.9;
        ps.maxEmitPower = 31 * (F.range / 12) * 0.9;
        ps.gravity = new Vector3(0, 0.8, 0);
        ps.noiseStrength = new Vector3(1, 1, 1);
        ps.addVelocityGradient(0, 1);
        ps.addVelocityGradient(0.5, 0.62);
        ps.addVelocityGradient(1, 0.28);
        return ps;
      };
      // Its body: thick, billowing out as it goes, deep gold and orange with a dark-red edge…
      const flames = stream("fire-thrower", Math.round(620 * QUALITY.particleScale), F.cone * 1.9);
      sizes(flames, 1, 1.5, [
        [0, 0.22],
        [0.35, 0.95],
        [1, 2],
      ]);
      // …a white-hot heart down its middle, light added…
      const heart = stream("fire-thrower-heart", Math.round(240 * QUALITY.particleScale), F.cone * 0.8);
      heart.blendMode = ParticleSystem.BLENDMODE_ADD;
      heart.minLifeTime = 0.2;
      heart.maxLifeTime = 0.34;
      heat(heart, [
        [0, 1, 0.95, 0.75, 0.55],
        [0.5, 1, 0.72, 0.28, 0.35],
        [1, 1, 0.4, 0.05, 0],
      ]);
      // …and hard streaks of sparks flung ahead of it.
      const sparks = new ParticleSystem("fire-thrower-sparks", 80, this.scene);
      FireFx.of(this.scene).spark(sparks, 0.06, 0.13);
      sparks.emitter = new Vector3();
      sparks.billboardMode = ParticleSystem.BILLBOARDMODE_STRETCHED;
      sparks.startPositionFunction = (_m, pos) => pos.copyFrom(at);
      sparks.startDirectionFunction = (_m, out) => spreadOut(out, F.cone * 2.4);
      sparks.minEmitPower = 22;
      sparks.maxEmitPower = 34;
      sparks.minScaleY = 1.5;
      sparks.maxScaleY = 3;
      sparks.minLifeTime = 0.2;
      sparks.maxLifeTime = 0.5;
      sparks.emitRate = 0;
      sparks.start();
      this.thrower = { flames, heart, sparks, from: at, dir: aim, tick: 0, on: false };
    }
    const T = this.thrower;
    T.from.copyFrom(from);
    T.dir.copyFrom(dir).normalize();
    T.on = true;
    T.flames.emitRate = 420 * QUALITY.particleScale;
    T.heart.emitRate = 220 * QUALITY.particleScale;
    T.sparks.emitRate = 45;
    T.tick -= dt;
    if (T.tick > 0) return;
    const TICK = 0.15;
    T.tick = TICK;
    const flat = Math.hypot(T.dir.x, T.dir.z) || 1;
    for (const e of this.host.enemies()) {
      const p = bodyAt(e, from, T.dir);
      const dx = p.x - from.x;
      const dz = p.z - from.z;
      const d = Math.hypot(dx, dz);
      if (d > F.range + 0.6 || Math.abs(p.y - from.y) > 2.6) continue;
      // (Close enough, he's in it whichever side; else within its cone.)
      if (d > 0.9 && (dx * T.dir.x + dz * T.dir.z) / (d * flat) < Math.cos(F.cone + 0.1)) continue;
      if (this.host.hit(e, dps * TICK) > 0) e.burn?.(1);
    }
  }

  // ---------- The fire on the ground: the jump's spiral, the slam's spread — and the ground left burning ----------

  /**
   * Fire racing out over the ground from `at` to `radius` over `seconds`, a blow (`damage`) to each foe it reaches — then the ground it
   * swept burning a while. Its shape: "spiral" (the jump — a great spiral of flame unwinding out from under him) or "spread" (the
   * slam — fire spreading out from the middle to the rim, all over).
   */
  shockwave(at: Vector3, seconds: number, damage: number, shape: "spiral" | "spread" = "spiral", radius: number = FIRE_POWER.wave.radius) {
    if (!this.wave) {
      const flames = this.flameParticles("fire-wave-flames", 900, 0.9, 1.6, 0.3, 0.6);
      this.wave = { flames, at: new Vector3(), t: 0, seconds: 0, damage: 0, radius: 1, shape: "spiral", on: false, hit: new Set() };
      flames.startPositionFunction = (_m, pos) => {
        const w = this.wave!;
        const k = Math.min(1, w.t / Math.max(0.05, w.seconds));
        const p = w.shape === "spiral" ? spiralPoint(w.at, w.radius, Math.random() * k) : spreadPoint(w.at, w.radius * k);
        pos.set(p.x, sampleGroundHeight(p.x, p.z) + 0.15, p.z);
      };
    }
    const w = this.wave;
    w.at.copyFrom(at);
    w.t = 0;
    w.seconds = seconds;
    w.damage = damage;
    w.radius = radius;
    w.shape = shape;
    w.on = true;
    w.hit.clear();
    w.flames.emitRate = (shape === "spiral" ? 700 : 560) * QUALITY.particleScale;
    // The circle burnt into the ground, there till the ground's done burning; round him the light stands up and the fire winds up.
    const fx = FireFx.of(this.scene);
    fx.circle(at, radius * 1.05, seconds + FIRE_POWER.ground.seconds);
    if (shape === "spiral") {
      fx.rise(at, 1.3, 2.6, seconds + 0.5);
      fx.whirl(at, 2.1, 4.6, seconds + 0.7);
      fx.sparks(50, FireFx.around(at, 2.4, 0.6), 2.4);
    }
    this.host.shake?.(0.15, 0.4);
  }

  private updateWave(dt: number) {
    const w = this.wave;
    if (!w || !w.on) return;
    w.t += dt;
    const k = Math.min(1, w.t / Math.max(0.05, w.seconds));
    const r = Math.max(0.3, w.radius * k);
    // Each foe it's reached: its blow, and set alight.
    for (const e of this.host.enemies()) {
      if (e.isDead() || w.hit.has(e)) continue;
      const p = bodyAt(e, w.at);
      if (Math.hypot(p.x - w.at.x, p.z - w.at.z) - bodyRadius(e) > r) continue;
      w.hit.add(e);
      if (this.host.hit(e, w.damage) > 0) {
        e.burn?.(FIRE_POWER.ground.seconds);
        e.knockFlinch?.();
      }
    }
    if (k >= 1) {
      w.on = false;
      w.flames.emitRate = 0;
      this.burnGround(w.at, w.radius, w.damage * FIRE_POWER.ground.share, FIRE_POWER.ground.seconds, w.shape);
    }
  }

  /** Every patch of ground on fire now (each its own — a new one never puts out the last). */
  private grounds: {
    flames: ParticleSystem;
    sparks: ParticleSystem;
    at: Vector3;
    left: number;
    tick: number;
    damage: number;
    radius: number;
    shape: "spiral" | "spread";
  }[] = [];

  /**
   * The ground within `radius` of `at` on fire for `seconds` — flames licking up all over it (or along its spiral), hurting and burning
   * whoever stands in it every tick.
   */
  private burnGround(at: Vector3, radius: number, damage: number, seconds: number = FIRE_POWER.ground.seconds, shape: "spiral" | "spread" = "spread") {
    let g = this.grounds.find((x) => x.left <= 0);
    if (!g) {
      const i = this.grounds.length;
      const flames = this.flameParticles(`fire-ground-flames-${i}`, 240, 0.75, 1.4, 0.45, 0.85);
      let mine: (typeof this.grounds)[number] | null = null;
      const somewhere = (pos: Vector3) => {
        const s = mine!;
        const p = s.shape === "spiral" ? spiralPoint(s.at, s.radius, Math.random()) : spreadPoint(s.at, s.radius);
        pos.set(p.x, sampleGroundHeight(p.x, p.z) + 0.15, p.z);
      };
      flames.startPositionFunction = (_m, pos) => somewhere(pos);
      const sparks = this.sparkParticles(`fire-ground-sparks-${i}`, 60, somewhere);
      g = { flames, sparks, at: new Vector3(), left: 0, tick: 0, damage: 0, radius: 1, shape: "spread" };
      mine = g;
      this.grounds.push(g);
    }
    g.at.copyFrom(at);
    g.radius = radius;
    g.shape = shape;
    g.left = seconds;
    g.tick = 0;
    g.damage = damage;
  }

  private updateGround(dt: number) {
    for (const g of this.grounds) {
      if (g.left <= 0) continue;
      g.left -= dt;
      const fade = Math.min(1, g.left / 0.8);
      g.flames.emitRate = Math.min(190, 34 + g.radius * 15) * fade * QUALITY.particleScale;
      g.sparks.emitRate = Math.min(45, 10 + g.radius * 4) * fade * QUALITY.particleScale;
      g.tick -= dt;
      if (g.tick <= 0) {
        g.tick = FIRE_POWER.ground.tick;
        for (const e of this.host.enemies()) {
          if (e.isDead()) continue;
          const p = bodyAt(e, g.at);
          if (Math.hypot(p.x - g.at.x, p.z - g.at.z) - bodyRadius(e) > g.radius) continue;
          if (this.host.hit(e, g.damage) > 0) e.burn?.(1);
        }
      }
      if (g.left <= 0) {
        g.flames.emitRate = 0;
        g.sparks.emitRate = 0;
      }
    }
  }

  // ---------- The fireball (the attack) ----------

  private balls: Fireballs | null = null;
  private get fireballs(): Fireballs {
    return (this.balls ??= new Fireballs(this.scene, "fire-ball"));
  }

  /** The first ball ready before it's thrown. */
  warm() {
    this.fireballs.warm(1);
  }

  /**
   * The attack: a huge fireball from his hand (`from`) along `dir`, near as quick as a bullet, till it meets a foe, a wall or its range.
   * `free`: straight down the crosshair's way (from the air, or aimed up at something); else out over the ground, keeping its height.
   */
  fireball(from: Vector3, dir: Vector3, damage: number, free = false) {
    const B = FIRE_POWER.ball;
    this.fireballs.launch({
      from,
      dir: free ? dir : new Vector3(dir.x, 0, dir.z),
      speed: B.speed,
      range: B.range,
      size: B.size,
      hug: free ? undefined : B.size * 0.8,
      meets: (at, way, step) => {
        let first = this.host.worldHit(at, way, step + 0.4);
        for (const e of this.host.enemies()) {
          if (e.isDead()) continue;
          const to = bodyAt(e, at, way).add(new Vector3(0, BODY_HEIGHT * (e.sizeScale ?? 1), 0)).subtract(at);
          const along = Vector3.Dot(to, way);
          if (along < -0.5 || along > step + B.size * 0.6) continue;
          if (to.subtract(way.scale(along)).length() > B.size * 0.7 + bodyRadius(e)) continue;
          first = Math.min(first ?? Infinity, Math.max(0, along - 0.4));
        }
        return first;
      },
      end: (at) => this.burst(at, damage),
    });
    this.host.shake?.(0.08, 0.15);
  }

  /** Where the fireball ends: a blast all round, going up like a firework, and the ground left burning. */
  private burst(at: Vector3, damage: number) {
    const B = FIRE_POWER.ball;
    this.fireballs.firework(at, B.blast);
    for (const e of this.host.enemies()) {
      if (e.isDead()) continue;
      const p = bodyAt(e, at);
      const d = Math.hypot(p.x - at.x, p.z - at.z) - bodyRadius(e);
      if (d > B.blast || Math.abs(p.y + BODY_HEIGHT - at.y) > B.blast) continue;
      if (heavyBlow(() => this.host.hit(e, damage * B.damage * (1 - (1 - B.rim) * Math.max(0, d / B.blast)))) > 0) {
        e.burn?.(3);
        e.knockFlinch?.();
      }
    }
    // (Burst up in the air, there's no ground near enough to burn.)
    const ground = sampleGroundHeight(at.x, at.z);
    if (at.y - ground < B.blast * 0.6) {
      const spot = new Vector3(at.x, ground, at.z);
      FireFx.of(this.scene).circle(spot, B.burnRadius * 1.1, B.burnSeconds);
      this.burnGround(spot, B.burnRadius, damage * B.burnDamage, B.burnSeconds);
    }
    this.host.shake?.(0.35, 0.45);
  }

  // ---------- The wings ----------

  /** The wings on (at his upper back, `at`, turned his way `yaw`) — or off (null). Call every frame; they grow in and fade out. */
  setWings(at: Vector3 | null, yaw: number) {
    if (!this.wings && !at) return;
    if (!this.wings) {
      const root = new TransformNode("fire-wings", this.scene);
      root.parent = this.root;
      const tex = wingTexture(this.scene);
      const mat = new StandardMaterial("fire-wing-mat", this.scene);
      mat.diffuseColor = Color3.Black();
      mat.specularColor = Color3.Black();
      mat.emissiveTexture = tex;
      mat.opacityTexture = tex;
      mat.disableLighting = true;
      mat.backFaceCulling = false;
      mat.disableDepthWrite = true;
      mat.alphaMode = 1; // (light: wings of burning fire, not cut-outs)
      const wing = (side: 1 | -1) => {
        // (Hinged at his back: the wing's plane runs out sideways from the hinge, its tip at ±x.)
        const hinge = new TransformNode(`fire-wing-hinge-${side}`, this.scene);
        hinge.parent = root;
        // (Swept up and out from his back, as in the picture: the texture's hinge at its bottom left, its tip high at the top right.)
        const S = FIRE_POWER.wings.span;
        const plane = MeshBuilder.CreatePlane(`fire-wing-${side}`, { width: S * 0.72, height: S * 1.2 }, this.scene);
        plane.material = mat;
        plane.position.x = side * S * 0.33;
        plane.position.y = S * 0.42;
        plane.scaling.x = side; // (mirrored: the left wing's the right one flipped)
        plane.parent = hinge;
        plane.isPickable = false;
        return hinge;
      };
      const left = wing(-1);
      const right = wing(1);
      // (A few sparks off the wings as they beat, not fire pouring from them.)
      const embers = this.sparkParticles("fire-wing-embers", 90, (pos) => {
        const w = this.wings!;
        const side = Math.random() < 0.5 ? w.left : w.right;
        const along = Math.random();
        const S = FIRE_POWER.wings.span;
        pos.copyFrom(Vector3.TransformCoordinates(new Vector3((side === w.left ? -1 : 1) * along * S * 0.8, S * (0.1 + 0.9 * along * along), 0), side.getWorldMatrix()));
      });
      this.wings = { root, left, right, embers, shown: 0, on: false };
    }
    const w = this.wings;
    w.on = !!at;
    if (at) {
      w.root.position.copyFrom(at);
      w.root.rotation.y = yaw;
    }
  }

  private updateWings(dt: number) {
    const w = this.wings;
    if (!w) return;
    w.shown += ((w.on ? 1 : 0) - w.shown) * Math.min(1, dt * (w.on ? 7 : 10));
    const visible = w.shown > 0.02;
    w.root.setEnabled(visible);
    w.embers.emitRate = visible ? 40 * w.shown : 0;
    if (!visible) return;
    // Beating: a slow, smooth sweep about the hinge — held a moment at the top, a long soft downstroke — swept back a little; and the
    // flames breathing (a little swell and flicker) all the while.
    const phase = this.clock * FIRE_POWER.wings.beat;
    const beat = Math.sin(phase) * 0.8 + Math.sin(phase * 2) * 0.12;
    const lift = 0.05 + 0.42 * beat;
    const breathe = 1 + 0.035 * Math.sin(this.clock * 9) + 0.02 * Math.sin(this.clock * 23);
    const s = (0.3 + 0.7 * w.shown) * breathe;
    w.root.scaling.setAll(s);
    w.left.rotation.set(0.15, -0.5, lift);
    w.right.rotation.set(0.15, 0.5, -lift);
  }

  // ---------- The slam (Q, in the air) ----------

  /**
   * He slams straight down, at the heart of a great beam of fire — himself its front, a bright white-gold core in a sheath of flame
   * streaming up behind him, rings of fire turning round its front. `from`: where the slam began (its top); `to`: where he is now (its
   * front) — or null: off. Whoever it passes through: a blow, once.
   */
  meteorBeam(from: Vector3 | null, to: Vector3 | null, damage = 0) {
    const m = this.meteorParts();
    const on = !!from && !!to;
    if (on && !m.beamOn) {
      m.hit.clear();
      m.damage = damage;
    }
    m.beamOn = on;
    // He dives down a tunnel of fire as wide as the blast where he lands, trailing him from above — its rings round his feet.
    if (on || m.slamT >= SLAM_SECONDS) m.beam.setEnabled(on);
    for (const r of m.rings) r.setEnabled(on);
    m.beamFlames.emitRate = on ? 320 * QUALITY.particleScale : 0;
    if (!from || !to) return;
    m.from.copyFrom(from);
    m.to.copyFrom(to);
    // (Its trail behind him no longer than so far.)
    const top = Math.min(from.y, to.y + 14);
    const length = Math.max(0.5, top - to.y);
    m.top = top;
    m.beam.position.set(to.x, to.y - 0.6 + length / 2, to.z);
    m.beam.scaling.set(TUNNEL_WIDTH, length, TUNNEL_WIDTH);
    m.rings.forEach((r, i) => r.position.set(to.x, to.y - 0.9 - i * 0.35, to.z));
    for (const e of this.host.enemies()) {
      if (e.isDead() || m.hit.has(e)) continue;
      const p = bodyAt(e, to);
      if (Math.hypot(p.x - to.x, p.z - to.z) - bodyRadius(e) > FIRE_POWER.meteor.impact * 0.8 || p.y > top || p.y + 2 * (e.sizeScale ?? 1) < to.y - 1.5) continue;
      m.hit.add(e);
      if (heavyBlow(() => this.host.hit(e, m.damage * FIRE_POWER.meteor.beam)) > 0) e.burn?.(3);
    }
  }

  /** Down: where he lands (`at`), a blow to all round, and fire spreading out from the middle over the ground to its rim. */
  meteorImpact(at: Vector3) {
    const m = this.meteorParts();
    this.meteorBeam(null, null);
    const ground = sampleGroundHeight(at.x, at.z);
    const R = FIRE_POWER.meteor.impact;
    for (const e of this.host.enemies()) {
      if (e.isDead()) continue;
      const p = bodyAt(e, at);
      const d = Math.hypot(p.x - at.x, p.z - at.z) - bodyRadius(e);
      if (d > R || Math.abs(p.y + BODY_HEIGHT - ground) > R) continue;
      if (heavyBlow(() => this.host.hit(e, m.damage * (1 - 0.4 * Math.max(0, d / R)))) > 0) {
        e.burn?.(3);
        e.knockFlinch?.();
      }
    }
    this.shockwave(new Vector3(at.x, ground, at.z), 0.35, 0, "spread", R);
    this.blast(at, ground);
    // (The tunnel he came down slams into the ground after him — see updateMeteor.)
    m.slamT = 0;
    m.ground = ground;
    m.to.set(at.x, ground, at.z);
    m.beam.setEnabled(true);
    this.host.shake?.(0.45, 0.55);
  }

  /** The jump's going up: an explosion of fire under his feet as he springs (no blow — the burning ring going out is that). */
  jumpBlast(at: Vector3) {
    const ground = sampleGroundHeight(at.x, at.z);
    this.blast(at, ground);
    this.host.shake?.(0.25, 0.35);
  }

  /** The blast: fire thrown out every way with strings of sparks, light standing up out of the ground, ribbons of flame winding up. */
  private blast(at: Vector3, ground: number) {
    const fx = FireFx.of(this.scene);
    const spot = new Vector3(at.x, ground + 0.9, at.z);
    fx.explode(spot, FIRE_POWER.meteor.impact * 0.62);
    fx.rise(spot, 2, 4.2, 0.9);
    fx.whirl(spot, 3.4, 6, 1.2);
  }

  private meteorParts() {
    if (this.meteor) return this.meteor;
    const R = FIRE_POWER.meteor.beamRadius;
    // The beam: a sheath of streaming flame, and inside it a white-gold heart — brightest down at its front.
    const beam = MeshBuilder.CreateCylinder("fire-meteor-beam", { height: 1, diameterTop: R * 2.6, diameterBottom: R * 1.6, tessellation: 24, cap: Mesh.NO_CAP }, this.scene);
    const beamMat = new StandardMaterial("fire-meteor-beam-mat", this.scene);
    beamMat.diffuseColor = Color3.Black();
    beamMat.specularColor = Color3.Black();
    beamMat.emissiveTexture = columnTexture(this.scene);
    beamMat.opacityTexture = beamMat.emissiveTexture;
    beamMat.disableLighting = true;
    beamMat.backFaceCulling = false;
    beamMat.disableDepthWrite = true;
    beamMat.alphaMode = 1; // (light: fire, not paint)
    beam.material = beamMat;
    beam.parent = this.root;
    beam.isPickable = false;
    beam.setEnabled(false);
    const core = MeshBuilder.CreateCylinder("fire-meteor-core", { height: 1, diameterTop: R * 0.9, diameterBottom: R * 0.6, tessellation: 18, cap: Mesh.NO_CAP }, this.scene);
    const coreMat = flatGlow(this.scene, "fire-meteor-core-mat", new Color3(1, 0.96, 0.82));
    coreMat.alpha = 0.22; // (faint: the tunnel's wide — a bright heart that size would wash everything out)
    core.material = coreMat;
    core.parent = beam;
    core.isPickable = false;
    // Rings of fire turning round its front, at his feet.
    const rings = [0, 1].map((i) => {
      const ring = MeshBuilder.CreateTorus(`fire-meteor-front-${i}`, { diameter: R * (2.4 + i * 0.9), thickness: 0.12, tessellation: 48 }, this.scene);
      const mat = flatGlow(this.scene, `fire-meteor-front-mat-${i}`, new Color3(1, 0.75 - i * 0.2, 0.4 - i * 0.2));
      mat.alpha = 0.55;
      ring.material = mat;
      ring.parent = this.root;
      ring.isPickable = false;
      ring.setEnabled(false);
      return ring;
    });
    const beamFlames = this.flameParticles("fire-meteor-beam-flames", 420, 1, 1.9, 0.2, 0.4);
    beamFlames.emitter = new Vector3();
    beamFlames.startPositionFunction = (_m, pos) => {
      const m = this.meteor!;
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * R * 1.2;
      // (Round him, trailing a little above him as he dives.)
      pos.set(m.to.x + Math.cos(a) * r * 0.6, m.to.y - 1 + Math.random() * 3, m.to.z + Math.sin(a) * r * 0.6);
    };
    this.meteor = { beam, beamMat, rings, beamFlames, beamOn: false, from: new Vector3(), to: new Vector3(), hit: new Set(), damage: 0, top: 0, slamT: 9, ground: 0 };
    return this.meteor;
  }

  private updateMeteor(dt: number) {
    const m = this.meteor;
    if (!m) return;
    if (m.slamT < SLAM_SECONDS) {
      // Landed: the tunnel slams down after him into the ground — its top falling to the floor, flaring as it goes.
      m.slamT += dt;
      const k = Math.min(1, m.slamT / SLAM_SECONDS);
      const length = Math.max(0.05, (m.top - m.ground) * (1 - k * k));
      m.beam.position.set(m.to.x, m.ground - 0.3 + length / 2, m.to.z);
      m.beam.scaling.set(TUNNEL_WIDTH * (1 + 0.25 * k), length, TUNNEL_WIDTH * (1 + 0.25 * k));
      m.beamMat.alpha = 1 - 0.6 * k;
      (m.beamMat.emissiveTexture as DynamicTexture).vOffset += dt * 9;
      if (k >= 1) {
        m.beam.setEnabled(false);
        m.beamMat.alpha = 1;
      }
    }
    if (!m.beamOn) return;
    (m.beamMat.emissiveTexture as DynamicTexture).vOffset += dt * 4.5;
    m.rings[0].rotation.y += dt * 9;
    m.rings[1].rotation.y -= dt * 6;
    m.rings.forEach((r, i) => r.scaling.setAll(1 + 0.08 * Math.sin(this.clock * 20 + i)));
  }

  update(dt: number) {
    this.clock += dt;
    this.updateWave(dt);
    this.updateGround(dt);
    this.balls?.update(dt);
    this.updateWings(dt);
    this.updateMeteor(dt);
    if (this.thrower) {
      if (!this.thrower.on) this.thrower.flames.emitRate = this.thrower.heart.emitRate = this.thrower.sparks.emitRate = 0;
      this.thrower.on = false;
    }
  }

  /** All of it put away at once (a cutscene, death). */
  clear() {
    if (this.wave) {
      this.wave.on = false;
      this.wave.flames.emitRate = 0;
    }
    for (const g of this.grounds) {
      g.left = 0;
      g.flames.emitRate = 0;
      g.sparks.emitRate = 0;
    }
    this.balls?.clear();
    this.setWings(null, 0);
    if (this.meteor) this.meteorBeam(null, null);
  }

  dispose() {
    this.root.dispose(false, true);
    this.balls?.dispose();
    const systems = [
      this.wave?.flames,
      this.wings?.embers,
      this.meteor?.beamFlames,
      ...this.grounds.flatMap((g) => [g.flames, g.sparks]),
    ];
    for (const p of systems) p?.dispose(false); // (their textures are FireFx's, everyone's)
  }

  /** Sparks, each born where `from` puts it, drifting up on the heat. */
  private sparkParticles(name: string, capacity: number, from: (pos: Vector3) => void): ParticleSystem {
    const ps = new ParticleSystem(name, capacity, this.scene);
    FireFx.of(this.scene).spark(ps, 0.06, 0.15);
    ps.emitter = new Vector3();
    ps.startPositionFunction = (_m, pos) => from(pos);
    ps.direction1 = new Vector3(-1, 0.4, -1);
    ps.direction2 = new Vector3(1, 1.8, 1);
    ps.minEmitPower = 0.5;
    ps.maxEmitPower = 1.8;
    ps.minLifeTime = 0.5;
    ps.maxLifeTime = 1.2;
    ps.emitRate = 0;
    ps.start();
    return ps;
  }

  /** A system of real-looking flame (see FireFx): wisps rising, burning out as they go (sizes, life in s). */
  private flameParticles(name: string, capacity: number, minSize: number, maxSize: number, minLife: number, maxLife: number): ParticleSystem {
    const ps = new ParticleSystem(name, capacity, this.scene);
    FireFx.of(this.scene).flame(ps, minSize, maxSize);
    ps.emitter = new Vector3();
    ps.minLifeTime = minLife;
    ps.maxLifeTime = maxLife;
    ps.direction1 = new Vector3(-0.3, 1, -0.3);
    ps.direction2 = new Vector3(0.3, 1.8, 0.3);
    ps.minEmitPower = 1.6;
    ps.maxEmitPower = 3.4;
    ps.isLocal = false;
    ps.emitRate = 0;
    ps.start();
    return ps;
  }

}

/** A plain bright ring of light (its colour, see-through by its alpha). */
function flatGlow(scene: Scene, name: string, colour: Color3): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = Color3.Black();
  m.specularColor = Color3.Black();
  m.emissiveColor = colour;
  m.disableLighting = true;
  m.alphaMode = 1;
  m.alpha = 0.9;
  return m;
}

/**
 * A great wing of fire (the user's picture), its hinge at the bottom left (his back), sweeping up and out to its tip at the top right:
 * made of many flame strands curving up from the hinge, each tapering to a flickering point, and shorter tongues of flame hanging
 * from its lower edge as feathers. White-gold where it meets him, burning through orange to a deep red at the tips; a glow round it.
 */
function wingTexture(scene: Scene): DynamicTexture {
  const W = 256;
  const H = 320;
  const tex = new DynamicTexture("ace-fire-wing", { width: W, height: H }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, W, H);
  const hx = 14;
  const hy = H - 70;
  /** A tapering tongue of flame along a curve from (x0, y0) bowing out past (cx, cy) to its point (x1, y1), `width` wide at its root. */
  const tongue = (x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, width: number) => {
    const n = 18;
    const left: [number, number][] = [];
    const right: [number, number][] = [];
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const u = 1 - t;
      const x = u * u * x0 + 2 * u * t * cx + t * t * x1;
      const y = u * u * y0 + 2 * u * t * cy + t * t * y1;
      const dx = 2 * u * (cx - x0) + 2 * t * (x1 - cx);
      const dy = 2 * u * (cy - y0) + 2 * t * (y1 - cy);
      const len = Math.hypot(dx, dy) || 1;
      // (Thinning to its point, swelling a little a third of the way along — a lick of flame, wavering.)
      const w = width * Math.pow(1 - t, 0.85) * (0.8 + 0.4 * Math.sin(t * Math.PI * 1.4)) * (0.9 + Math.random() * 0.2);
      left.push([x - (dy / len) * w, y + (dx / len) * w]);
      right.push([x + (dy / len) * w, y - (dx / len) * w]);
    }
    ctx.beginPath();
    left.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    for (let k = right.length - 1; k >= 0; k--) ctx.lineTo(right[k][0], right[k][1]);
    ctx.closePath();
    ctx.fill();
  };
  const heat = (alpha: number) => {
    const g = ctx.createRadialGradient(hx, hy, 2, hx, hy, Math.hypot(W, H) * 0.95);
    g.addColorStop(0, `rgba(255,235,170,${alpha})`);
    g.addColorStop(0.12, `rgba(255,200,80,${alpha})`);
    g.addColorStop(0.4, `rgba(255,130,25,${alpha * 0.9})`);
    g.addColorStop(0.7, `rgba(235,70,12,${alpha * 0.75})`);
    g.addColorStop(1, `rgba(170,30,8,${alpha * 0.4})`);
    return g;
  };
  // The wing's body: a soft sweep of glow under the flames, so it reads as one wing, not loose strands.
  ctx.save();
  ctx.filter = "blur(10px)";
  ctx.fillStyle = heat(0.45);
  ctx.beginPath();
  ctx.moveTo(hx, hy);
  ctx.bezierCurveTo(hx + 40, hy - 150, W * 0.55, 30, W - 14, 12);
  ctx.bezierCurveTo(W - 30, 110, W * 0.6, hy - 40, hx + 60, hy + 20);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  // The flames over it: broad, curling tongues, see-through each (they build up where they cross) — from the shoulder fanning up and
  // out to the tall sweep of its leading edge, bowing as they go.
  const strands = 15;
  for (let pass = 0; pass < 2; pass++) {
    ctx.save();
    if (pass === 0) ctx.filter = "blur(4px)";
    ctx.fillStyle = heat(pass === 0 ? 0.5 : 0.42);
    for (let i = 0; i < strands; i++) {
      const f = (i + Math.random() * 0.4) / strands;
      const angle = 0.3 + f * 1.0;
      const reach = (0.55 + 0.45 * f) * H * 0.92;
      const x1 = hx + Math.cos(angle) * reach * 0.85;
      const y1 = hy - Math.sin(angle) * reach;
      // (Each curls: bowed well out and down below its line, then swept up to its point.)
      const cx = hx + Math.cos(angle - 0.6) * reach * 0.62;
      const cy = hy - Math.sin(angle - 0.6) * reach * 0.5;
      tongue(hx + 6 + Math.random() * 10, hy - 4 - Math.random() * 10, cx, cy, Math.min(W - 6, x1), Math.max(6, y1), 9 + 9 * (1 - f) + Math.random() * 5);
    }
    // The feathers: tongues of flame hanging from its lower edge, curling out at their ends, longest midway out.
    for (let i = 0; i < 9; i++) {
      const f = (i + 0.5) / 9;
      const x0 = hx + 30 + f * (W - 80);
      const y0 = hy - 40 - f * 130;
      const drop = (35 + 55 * Math.sin(f * Math.PI)) * (0.8 + Math.random() * 0.4);
      tongue(x0, y0, x0 + 4, y0 + drop * 0.55, x0 + 18 + Math.random() * 14, y0 + drop, 8 + Math.random() * 4);
    }
    ctx.restore();
  }
  tex.update();
  tex.hasAlpha = true;
  return tex;
}

/** The meteor's column (round it: u; along it: v): ragged streaks of flame pouring down it, soft, brighter through the middle. */
function columnTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture("fire-column", { width: 64, height: 256 }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, 64, 256);
  for (let i = 0; i < 70; i++) {
    const x = Math.random() * 64;
    const y = Math.random() * 256;
    const len = 30 + Math.random() * 90;
    const g = ctx.createLinearGradient(0, y, 0, y + len);
    const warm = Math.random();
    g.addColorStop(0, "rgba(255,200,80,0)");
    g.addColorStop(0.3, `rgba(255,${120 + Math.floor(warm * 110)},${20 + Math.floor(warm * 60)},0.8)`);
    g.addColorStop(1, "rgba(200,40,10,0)");
    ctx.fillStyle = g;
    ctx.fillRect(x - 3 - Math.random() * 4, y, 6 + Math.random() * 8, len);
    // (Wrapped round the top, so it runs on seamlessly.)
    if (y + len > 256) ctx.fillRect(x - 3, y - 256, 6, len);
  }
  tex.update();
  tex.hasAlpha = true;
  return tex;
}

/** A point along a spiral over the ground from `at` out to `radius` — `k` of the way along it (0 its heart, 1 its rim), a little ragged. */
function spiralPoint(at: Vector3, radius: number, k: number): Vector3 {
  const turns = 2.6;
  const a = k * turns * Math.PI * 2;
  const r = radius * k + (Math.random() - 0.5) * 0.9;
  return new Vector3(at.x + Math.cos(a) * r, at.y, at.z + Math.sin(a) * r);
}

/** Anywhere within `radius` of `at`. */
function spreadPoint(at: Vector3, radius: number): Vector3 {
  const a = Math.random() * Math.PI * 2;
  const r = Math.sqrt(Math.random()) * radius;
  return new Vector3(at.x + Math.cos(a) * r, at.y, at.z + Math.sin(a) * r);
}
