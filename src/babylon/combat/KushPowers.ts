// src/babylon/combat/KushPowers.ts
// Kush magic (content/magic's KUSH_POWER; PlayerController says when): Haze's counterpart, the spirit realm's power — light green toxic
// lightning, jagged and forking. Everything it does MARKS foes, and a mark is a poison: toxic light crawling over them and fumes rising off
// them, a little of their health gone every moment for `mark.seconds`:
//  - the spirit orb (the attack): a ball of it flying fast and far, through everyone it passes — a blow and a mark each; pressed
//    again while it flies, he's there in a blink — the orb stops — and a shockwave bursts out of him (as Haze's push);
//  - the time stop (Q): a moment gathering round him, then a green wave racing out and a clock-face of light over the ground — everything it reaches stopped dead, whatever it was
//    doing, what it's thrown hanging in the air, and marked;
//  - the spirit dome (E): a dome of it that stands a while — every foe in it marked; and in it, E again takes him in a blink across it the way
//    he faces, to its far side — a shockwave where he lands — and it's gone.
// Everything's made once and reused.

import { heavyBlow } from "./strikeSignal";
import { Color3, Color4, DynamicTexture, FresnelParameters, Mesh, MeshBuilder, ParticleSystem, type Scene, StandardMaterial, Texture, TransformNode, Vector3 } from "@babylonjs/core";
import { bodyAt, type Combatant } from "./CombatManager";
import { glow, jaggedPath, softDot, type MagicHost } from "./MagicPowers";
import { sampleGroundHeight } from "../world/TerrainBuilder";
import { KUSH_POWER } from "../../content/magic";

const K = KUSH_POWER;
const GREEN = new Color3(0.65, 1, 0.45);
const PALE = new Color3(0.85, 1, 0.75);
/** A blink's streak, where he goes from and where he lands (s). */
const BLINK_SECONDS = 0.16;
const bodyRadius = (e: Combatant) => (e.bodyRadius ?? 0.5) * (e.sizeScale ?? 1);
const flatDist = (e: Combatant, at: Vector3) => {
  const p = bodyAt(e, at);
  return Math.hypot(p.x - at.x, p.z - at.z) - bodyRadius(e);
};

interface Mark {
  enemy: Combatant;
  /** Seconds the mark has left. */
  left: number;
  /** Till its next bite of poison (s). */
  tick: number;
  arcs: Mesh[];
  sigil: Mesh;
}

export class KushPowers {
  private scene: Scene;
  private root: TransformNode;
  private dot: DynamicTexture;
  private lightning: DynamicTexture;
  private clock = 0;

  constructor(private host: MagicHost) {
    this.scene = host.scene;
    this.root = new TransformNode("kush-powers", this.scene);
    this.dot = softDot(this.scene);
    this.lightning = toxicLightningTexture(this.scene);
  }

  // ---------- The spirit orb ----------

  private orbParts: {
    node: TransformNode;
    core: Mesh;
    shell: Mesh;
    shellMat: StandardMaterial;
    arcs: Mesh[];
    sparks: ParticleSystem;
    at: Vector3;
    dir: Vector3;
    height: number;
    free: boolean;
    travelled: number;
    damage: number;
    hit: Set<Combatant>;
    live: boolean;
    fade: number;
  } | null = null;

  /** A small orb of spirit lightning from `from` along `dir`, very fast and far — through every foe it passes (a blow and a mark each). */
  orb(from: Vector3, dir: Vector3, damage: number, free = false) {
    if (!this.orbParts) {
      const node = new TransformNode("kush-orb", this.scene);
      node.parent = this.root;
      const core = MeshBuilder.CreateSphere("kush-orb-core", { diameter: K.orb.radius * 0.8, segments: 16 }, this.scene);
      core.material = glow(this.scene, "kush-orb-core-mat", PALE, 1);
      core.parent = node;
      const shell = MeshBuilder.CreateSphere("kush-orb-shell", { diameter: K.orb.radius * 2, segments: 20 }, this.scene);
      const shellMat = this.lightningMaterial("kush-orb-shell-mat", 0.9);
      shell.material = shellMat;
      shell.parent = node;
      const arcs = Array.from({ length: 4 }, (_, i) => {
        const m = this.bolt(`kush-orb-arc-${i}`, 0.025, 10, 1);
        m.parent = node;
        return m;
      });
      const sparks = this.sparks("kush-orb-sparks", 300);
      sparks.emitter = node.position;
      sparks.createSphereEmitter(K.orb.radius, 1);
      for (const m of [core, shell]) m.isPickable = false;
      node.setEnabled(false);
      this.orbParts = { node, core, shell, shellMat, arcs, sparks, at: new Vector3(), dir: new Vector3(), height: 1.3, free: false, travelled: 0, damage: 0, hit: new Set(), live: false, fade: 0 };
    }
    const o = this.orbParts;
    o.at.copyFrom(from);
    // (From the air: the crosshair's way — down to its height over the ground, then on along it. Aimed up: up it. Else straight out.)
    o.free = free && Math.abs(dir.y) > 0.02; // (or up it, aimed skyward)
    if (o.free) o.dir.copyFrom(dir).normalize();
    else o.dir.set(dir.x, 0, dir.z).normalize();
    o.height = o.free ? 1.3 : Math.max(0.8, from.y - sampleGroundHeight(from.x, from.z));
    o.travelled = 0;
    o.damage = damage;
    o.hit.clear();
    o.live = true;
    o.fade = 0;
    o.node.position.copyFrom(from);
    o.node.scaling.setAll(1);
    o.node.setEnabled(true);
    o.sparks.emitRate = 220; // (a streak of sparks behind it, it's so quick)
  }

  private updateOrb(dt: number) {
    const o = this.orbParts;
    if (!o || !o.node.isEnabled()) return;
    o.shellMat.alpha = 0.85 + 0.15 * Math.sin(this.clock * 30);
    (o.shellMat.emissiveTexture as Texture).uOffset += dt * 0.6;
    o.shell.rotation.y += dt * 3;
    o.shell.rotation.x += dt * 1.7;
    // Lightning crackling out of it, a new shape every few frames.
    for (const a of o.arcs) {
      if (Math.random() < 0.4) {
        a.rotation.set(Math.random() * Math.PI * 2, Math.random() * Math.PI * 2, 0);
        a.scaling.set(1, K.orb.radius * (0.9 + Math.random() * 1.4), 1);
        a.setEnabled(Math.random() < 0.8);
      }
    }
    if (o.fade > 0) {
      // Gone: dissolving in a blink.
      o.fade += dt;
      o.node.scaling.setAll(Math.max(0.01, 1 + o.fade * 3) * Math.max(0, 1 - o.fade / 0.2));
      o.sparks.emitRate = 0;
      if (o.fade > 0.2) o.node.setEnabled(false);
      return;
    }
    if (!o.live) return;
    // (So quick it's taken in small steps — no foe skipped between one frame's place and the next.)
    const total = K.orb.speed * dt;
    const steps = Math.max(1, Math.ceil(total / (K.orb.radius * 0.8)));
    for (let s = 0; s < steps && o.live; s++) {
      const step = total / steps;
      const wall = this.host.worldHit(o.at, o.dir, step + K.orb.radius);
      o.at.addInPlace(o.dir.scale(wall === null ? step : Math.max(0, wall - K.orb.radius)));
      const floor = sampleGroundHeight(o.at.x, o.at.z) + o.height;
      if (!o.free || o.at.y <= floor) {
        o.at.y = floor;
        if (o.free) {
          o.free = false;
          o.dir.y = 0;
          o.dir.normalize();
        }
      }
      o.travelled += step;
      for (const e of this.host.enemies()) {
        if (e.isDead() || o.hit.has(e) || flatDist(e, o.at) > K.orb.radius) continue;
        o.hit.add(e);
        if (this.host.hit(e, o.damage) > 0) e.electrify?.(0.4);
        this.mark(e);
      }
      if (wall !== null || o.travelled >= K.orb.range) {
        o.live = false;
        o.fade = 0.0001;
      }
    }
    o.node.position.copyFrom(o.at);
  }

  /** Where the orb is while it's still flying (he can blink to it), else null. */
  orbAt(): Vector3 | null {
    const o = this.orbParts;
    return o && o.live && o.fade === 0 ? o.at.clone() : null;
  }

  /** He's blinked to the orb: it stops there, bursting into him. */
  stopOrb() {
    const o = this.orbParts;
    if (!o || !o.live) return;
    o.live = false;
    o.fade = 0.0001;
  }

  private pushes: { enemy: Combatant; dx: number; dz: number; left: number }[] = [];

  /**
   * A shockwave out of him where he's blinked to (`at`, his middle) — as Haze's push: a sphere of spirit lightning bursting out, rings,
   * a flash; everyone in its reach hurt, thrown back and marked.
   */
  shockwave(at: Vector3, damage: number) {
    const S = K.shock;
    this.dome(at, S.radius, 0.22, 0.6, false, 0);
    this.ring(at, S.radius, 0.18, 1);
    this.ring(at, S.radius * 1.3, 0.3, 0.7);
    this.flash(at, 7);
    this.blastSparks(at);
    for (const e of this.host.enemies()) {
      if (e.isDead() || flatDist(e, at) > S.radius) continue;
      heavyBlow(() => this.host.hit(e, damage));
      e.electrify?.(0.4);
      e.knockFlinch?.();
      this.mark(e);
      const p = e.getPosition();
      const d = Math.hypot(p.x - at.x, p.z - at.z) || 1;
      this.pushes.push({ enemy: e, dx: (p.x - at.x) / d, dz: (p.z - at.z) / d, left: 0.3 });
    }
    this.host.shake?.(0.3, 0.35);
  }

  private updatePushes(dt: number) {
    for (const p of this.pushes) {
      p.left -= dt;
      const step = (K.shock.knock / 0.3) * dt;
      if (!p.enemy.isDead()) p.enemy.nudge?.(p.dx * step, p.dz * step);
    }
    this.pushes = this.pushes.filter((p) => p.left > 0);
  }

  // ---------- The time stop ----------

  private gather: { sparks: ParticleSystem; arcs: Mesh[]; at: Vector3; k: number; on: boolean } | null = null;

  /** Gathering for the time stop round him (`at`, his middle), `k` of the way there (0..1) — or done (null). */
  timeGather(at: Vector3 | null, k = 0) {
    if (!at && !this.gather) return;
    if (!this.gather) {
      const sparks = this.sparks("kush-gather", 300);
      sparks.emitter = new Vector3();
      sparks.createSphereEmitter(2.2, 0);
      sparks.minEmitPower = -5; // (drawn in toward him)
      sparks.maxEmitPower = -3;
      const arcs = Array.from({ length: 5 }, (_, i) => this.bolt(`kush-gather-arc-${i}`, 0.03, 12, 1.1));
      this.gather = { sparks, arcs, at: new Vector3(), k: 0, on: false };
    }
    const g = this.gather;
    g.on = !!at;
    g.k = k;
    if (at) g.at.copyFrom(at);
    (g.sparks.emitter as Vector3).copyFrom(g.at);
    g.sparks.emitRate = at ? 300 + 600 * k : 0;
    for (const a of g.arcs) {
      if (!at) {
        a.setEnabled(false);
        continue;
      }
      if (Math.random() < 0.5) {
        const angle = Math.random() * Math.PI * 2;
        a.position.set(g.at.x + Math.cos(angle) * 0.3, g.at.y - 0.9 + Math.random() * 1.8, g.at.z + Math.sin(angle) * 0.3);
        a.rotation.set((Math.random() - 0.5) * 2.4, angle, (Math.random() - 0.5) * 2.4);
        a.scaling.set(1, 0.8 + k * 1.8, 1);
        a.setEnabled(Math.random() < 0.3 + 0.6 * k);
      }
    }
  }

  /** The time stop: a green burst out from him (`at`, his middle) — every foe it reaches, and all they've thrown, stopped in time; and marked. */
  timeStop(at: Vector3) {
    const T = K.time;
    this.timeGather(null);
    this.dome(at, T.radius, 0.34, 0.8, false, 0);
    this.ring(new Vector3(at.x, sampleGroundHeight(at.x, at.z, at.y), at.z), T.radius, 0.34, 1);
    this.flash(at, 9);
    this.clockFace(at);
    for (const e of this.host.enemies()) {
      if (e.isDead() || flatDist(e, at) > T.radius) continue;
      e.hold?.(T.seconds, "time");
      this.mark(e);
    }
    this.host.freezeProjectiles?.(at, T.radius, T.seconds);
    this.host.shake?.(0.2, 0.4);
  }

  private clock2: { mesh: Mesh; mat: StandardMaterial; hand: Mesh; handMat: StandardMaterial; t: number; on: boolean } | null = null;

  /** Over the ground while time's stopped: a great clock-face of green light, out as the wave goes, its hand sweeping and stopping dead. */
  private clockFace(at: Vector3) {
    if (!this.clock2) {
      const mesh = MeshBuilder.CreateDisc("kush-clock", { radius: 1, tessellation: 64 }, this.scene);
      mesh.rotation.x = Math.PI / 2;
      const mat = new StandardMaterial("kush-clock-mat", this.scene);
      const tex = clockTexture(this.scene);
      mat.diffuseColor = Color3.Black();
      mat.specularColor = Color3.Black();
      mat.emissiveColor = GREEN;
      mat.opacityTexture = tex;
      mat.disableLighting = true;
      mat.backFaceCulling = false;
      mat.disableDepthWrite = true;
      mat.alphaMode = 1;
      mat.zOffset = -3;
      mesh.material = mat;
      mesh.parent = this.root;
      mesh.isPickable = false;
      const hand = MeshBuilder.CreatePlane("kush-clock-hand", { width: 0.008, height: 0.86 }, this.scene);
      hand.bakeCurrentTransformIntoVertices();
      hand.rotation.x = Math.PI / 2;
      hand.setPivotPoint(new Vector3(0, -0.43, 0));
      const handMat = glow(this.scene, "kush-clock-hand-mat", PALE, 1);
      handMat.backFaceCulling = false;
      hand.material = handMat;
      hand.parent = this.root;
      hand.isPickable = false;
      this.clock2 = { mesh, mat, hand, handMat, t: 0, on: false };
    }
    const c = this.clock2;
    const y = sampleGroundHeight(at.x, at.z, at.y) + 0.2;
    c.mesh.position.set(at.x, y, at.z);
    c.hand.position.set(at.x, y + 0.02, at.z);
    c.t = 0;
    c.on = true;
    c.mesh.setEnabled(true);
    c.hand.setEnabled(true);
  }

  private updateClockFace(dt: number) {
    const c = this.clock2;
    if (!c?.on) return;
    c.t += dt;
    const T = K.time;
    const open = Math.min(1, c.t / 0.34);
    const r = T.radius * (1 - (1 - open) * (1 - open));
    const left = T.seconds - c.t;
    const gone = Math.max(0, Math.min(1, left / 0.35));
    c.mesh.scaling.set(r, r, 1);
    c.mat.alpha = 0.5 * gone * (open < 1 ? 1 : 0.8 + 0.2 * Math.sin(c.t * 7));
    // (Swept a full turn back as the wave goes out; then dead still till time starts again.)
    const sweep = Math.min(1, c.t / 0.5);
    c.hand.rotation.y = -Math.PI * 2 * (1 - (1 - sweep) * (1 - sweep));
    c.hand.scaling.set(r, r, 1);
    c.handMat.alpha = 0.85 * gone;
    if (left <= 0) {
      c.on = false;
      c.mesh.setEnabled(false);
      c.hand.setEnabled(false);
    }
  }

  // ---------- The spirit dome ----------

  private domes: {
    sphere: Mesh;
    mat: StandardMaterial;
    at: Vector3;
    t: number;
    seconds: number;
    stay: number;
    radius: number;
    alpha: number;
    marks: boolean;
    /** The spirit dome's: how many blinks across it are left (it's gone once they're spent). */
    jumps: number;
  }[] = [];

  /**
   * A dome of spirit lightning bursting out from `at` to `radius` over `seconds`, then standing `stay` s more (faint, pulsing) and gone;
   * `marks`: every foe in it, the whole while, is marked.
   */
  private dome(at: Vector3, radius: number, seconds: number, alpha: number, marks: boolean, stay: number): (typeof this.domes)[number] {
    let d = this.domes.find((x) => x.t >= x.seconds + x.stay);
    if (!d) {
      const sphere = MeshBuilder.CreateSphere(`kush-dome-${this.domes.length}`, { diameter: 2, segments: 24 }, this.scene);
      const mat = this.lightningMaterial(`kush-dome-mat-${this.domes.length}`, 0.85);
      mat.opacityFresnelParameters = new FresnelParameters();
      mat.opacityFresnelParameters.leftColor = Color3.White();
      mat.opacityFresnelParameters.rightColor = new Color3(0.15, 0.15, 0.15);
      sphere.material = mat;
      sphere.parent = this.root;
      sphere.isPickable = false;
      d = { sphere, mat, at: new Vector3(), t: 0, seconds: 1, stay: 0, radius: 1, alpha: 1, marks: false, jumps: 0 };
      this.domes.push(d);
    }
    d.at.copyFrom(at); // (round him, wherever he is — the air too)
    d.t = 0;
    d.seconds = seconds;
    d.stay = stay;
    d.radius = radius;
    d.alpha = alpha;
    d.marks = marks;
    d.jumps = 0;
    d.sphere.setEnabled(true);
    this.ring(d.at, radius, seconds, 0.8);
    return d;
  }

  private updateDomes(dt: number) {
    for (const d of this.domes) {
      const life = d.seconds + d.stay;
      if (d.t >= life) continue;
      d.t += dt;
      const k = Math.min(1, d.t / d.seconds);
      const r = Math.max(0.5, d.radius * (1 - (1 - k) * (1 - k)));
      d.sphere.position.copyFrom(d.at);
      d.sphere.scaling.set(r, r * 0.85, r);
      (d.mat.emissiveTexture as Texture).uOffset += dt * 0.5;
      if (d.stay > 0) {
        // Standing: bright as it bursts out, then faint and breathing — fading away at its end.
        const standing = d.t > d.seconds ? 0.35 + 0.08 * Math.sin(d.t * 5) : 1 - 0.65 * k;
        d.mat.alpha = d.alpha * standing * Math.min(1, (life - d.t) / 0.6);
      } else d.mat.alpha = d.alpha * (1 - k * k);
      // (The eye inside it: barely there — from inside, the whole of it lay over the view and washed it green.)
      const eye = this.scene.activeCamera?.globalPosition;
      if (eye && Vector3.Distance(eye, d.at) < r * 1.05) d.mat.alpha *= 0.12;
      if (d.marks) {
        for (const e of this.host.enemies()) if (!e.isDead() && flatDist(e, d.at) <= r) this.mark(e);
      }
      if (d.t >= life) d.sphere.setEnabled(false);
    }
  }

  /** The spirit dome (E): a great dome that stands a while — every foe in it marked (no blow). */
  spiritDome(at: Vector3) {
    const d = this.dome(at, K.dome.radius, K.dome.grow, 0.85, true, K.dome.seconds);
    d.jumps = K.dome.jumps;
    this.host.shake?.(0.12, 0.35);
  }

  /** How many blinks are left in the spirit dome he's in now (0: none — he isn't in one, or it's spent). */
  domeRecasts(at: Vector3): number {
    const d = this.domes.find((x) => x.jumps > 0 && x.marks && x.t < x.seconds + x.stay && Math.hypot(at.x - x.at.x, at.z - x.at.z) < x.radius);
    return d?.jumps ?? 0;
  }

  // ---------- The blink's look ----------

  private blinks: { mesh: Mesh; t: number; arriving: boolean }[] = [];
  private blinkMat: StandardMaterial | null = null;

  /**
   * A blink from `from` to `to` (his middles): where he was, a thin upright streak of green-white light snapping shut in a blink; where
   * he lands, one flaring open and gone — as instant transmission. Quick and faint.
   */
  blinkFx(from: Vector3, to: Vector3) {
    for (const [at, arriving] of [
      [from, false],
      [to, true],
    ] as const) {
      let b = this.blinks.find((x) => x.t >= BLINK_SECONDS);
      if (!b) {
        const mesh = MeshBuilder.CreatePlane(`kush-blink-${this.blinks.length}`, { width: 1, height: 1 }, this.scene);
        this.blinkMat ??= glow(this.scene, "kush-blink-mat", PALE, 0.9, this.dot);
        mesh.material = this.blinkMat;
        mesh.billboardMode = Mesh.BILLBOARDMODE_Y;
        mesh.parent = this.root;
        mesh.isPickable = false;
        b = { mesh, t: BLINK_SECONDS, arriving };
        this.blinks.push(b);
      }
      b.t = 0;
      b.arriving = arriving;
      b.mesh.position.copyFrom(at);
      b.mesh.setEnabled(true);
    }
    this.flash(to, 2.2);
  }

  private updateBlinks(dt: number) {
    for (const b of this.blinks) {
      if (b.t >= BLINK_SECONDS) continue;
      b.t += dt;
      const k = Math.min(1, b.t / BLINK_SECONDS);
      // Leaving: tall and thin, snapping shut sideways. Arriving: opening out of nothing, then shut again.
      const open = b.arriving ? Math.sin(k * Math.PI) : 1 - k;
      b.mesh.scaling.set(0.05 + 0.55 * open, 2.6 * (b.arriving ? 1 : 1 + 0.3 * k), 1);
      b.mesh.visibility = 0.85 * open;
      if (k >= 1) b.mesh.setEnabled(false);
    }
  }

  /**
   * In a spirit dome still standing, with blinks left (E again): where a blink from `from` the way he faces (`dir`) takes him — across
   * to its far side, still inside — that blink used. Null if he isn't in one, or it's none left.
   */
  domeJump(from: Vector3, dir: Vector3): Vector3 | null {
    const d = this.domes.find((x) => x.jumps > 0 && x.marks && x.t < x.seconds + x.stay && Math.hypot(from.x - x.at.x, from.z - x.at.z) < x.radius);
    if (!d) return null;
    const fx = dir.x;
    const fz = dir.z;
    const len = Math.hypot(fx, fz) || 1;
    const ux = fx / len;
    const uz = fz / len;
    // Along the way he faces, out to the dome's rim less a stride (still inside).
    const R = d.radius - 1.5;
    const ox = from.x - d.at.x;
    const oz = from.z - d.at.z;
    const b = ox * ux + oz * uz;
    const c = ox * ox + oz * oz - R * R;
    const t = -b + Math.sqrt(Math.max(0, b * b - c));
    if (t < 1) return null;
    d.jumps--;
    // (The last blink spent: the dome's done — it fades away at once.)
    if (d.jumps === 0) d.t = Math.max(d.t, d.seconds + d.stay - 0.4);
    return new Vector3(from.x + ux * t, from.y, from.z + uz * t);
  }

  // ---------- The marks, and the detonation ----------

  private marks: Mark[] = [];
  private spareArcs: Mesh[] = [];
  private spareSigils: Mesh[] = [];

  /** The fumes rising off everyone poisoned (one system: each new one born on somebody marked). */
  private fumes: ParticleSystem | null = null;
  private fumeParts(): ParticleSystem {
    if (this.fumes) return this.fumes;
    const ps = new ParticleSystem("kush-fumes", 200, this.scene);
    ps.particleTexture = this.dot;
    ps.emitter = new Vector3();
    ps.startPositionFunction = (_m, pos) => {
      const m = this.marks[Math.floor(Math.random() * this.marks.length)];
      if (!m) return pos.set(0, -1000, 0);
      const p = m.enemy.getPosition();
      const size = m.enemy.sizeScale ?? 1;
      const a = Math.random() * Math.PI * 2;
      pos.set(p.x + Math.cos(a) * 0.35 * size, p.y + Math.random() * 1.7 * size, p.z + Math.sin(a) * 0.35 * size);
    };
    ps.direction1 = new Vector3(-0.25, 0.8, -0.25);
    ps.direction2 = new Vector3(0.25, 1.5, 0.25);
    ps.minEmitPower = 0.5;
    ps.maxEmitPower = 1.1;
    ps.minLifeTime = 0.5;
    ps.maxLifeTime = 1.1;
    ps.addSizeGradient(0, 0.08);
    ps.addSizeGradient(0.5, 0.3);
    ps.addSizeGradient(1, 0.5);
    ps.addColorGradient(0, new Color4(0.75, 1, 0.45, 0));
    ps.addColorGradient(0.2, new Color4(0.55, 1, 0.3, 0.42));
    ps.addColorGradient(1, new Color4(0.2, 0.55, 0.1, 0));
    ps.blendMode = ParticleSystem.BLENDMODE_ADD;
    ps.emitRate = 0;
    ps.start();
    this.fumes = ps;
    return ps;
  }

  /** A foe marked (spirit lightning crawling round it, fumes rising off it, a green sigil over its head), poisoned for `mark.seconds` — again: the time renewed. */
  private mark(e: Combatant) {
    const had = this.marks.find((m) => m.enemy === e);
    if (had) {
      had.left = K.mark.seconds;
      return;
    }
    const arcs = Array.from({ length: 2 }, () => this.spareArcs.pop() ?? this.bolt(`kush-mark-arc-${Math.random().toString(36).slice(2, 7)}`, 0.025, 10, 0.8));
    const sigil = this.spareSigils.pop() ?? this.newSigil();
    sigil.setEnabled(true);
    this.marks.push({ enemy: e, left: K.mark.seconds, tick: K.mark.tick, arcs, sigil });
  }

  private sigilMat: StandardMaterial | null = null;
  /** The mark over a foe's head: a small ring of spirit lightning, turning, facing the eye. */
  private newSigil(): Mesh {
    const m = MeshBuilder.CreateDisc(`kush-sigil-${Math.random().toString(36).slice(2, 7)}`, { radius: 0.32, tessellation: 24 }, this.scene);
    this.sigilMat ??= (() => {
      const mat = this.lightningMaterial("kush-sigil-mat", 1);
      mat.emissiveColor = new Color3(0.7, 1, 0.5);
      return mat;
    })();
    m.material = this.sigilMat;
    m.billboardMode = Mesh.BILLBOARDMODE_ALL;
    m.parent = this.root;
    m.isPickable = false;
    return m;
  }

  private unmark(m: Mark) {
    this.marks.splice(this.marks.indexOf(m), 1);
    for (const a of m.arcs) {
      a.setEnabled(false);
      this.spareArcs.push(a);
    }
    m.sigil.setEnabled(false);
    this.spareSigils.push(m.sigil);
  }

  private updateMarks(dt: number) {
    if (this.marks.length || this.fumes) this.fumeParts().emitRate = Math.min(90, this.marks.length * 18);
    for (const m of [...this.marks]) {
      m.left -= dt;
      if (m.enemy.isDead() || m.left <= 0) {
        this.unmark(m);
        continue;
      }
      // The poison: a bite every little while, its whole worth over the mark's whole length.
      m.tick -= dt;
      if (m.tick <= 0) {
        m.tick += K.mark.tick;
        this.host.hit(m.enemy, ((this.host.blow?.() ?? 1) * K.mark.damage * K.mark.tick) / K.mark.seconds);
      }
      const p = m.enemy.getPosition();
      const size = m.enemy.sizeScale ?? 1;
      // Its sigil over its head, turning; lightning crawling round it, a new shape every few frames.
      m.sigil.position.set(p.x, p.y + 2.45 * size, p.z);
      m.sigil.scaling.setAll(size * (0.9 + 0.1 * Math.sin(this.clock * 6)));
      for (const a of m.arcs) {
        if (Math.random() < 0.35) {
          const angle = Math.random() * Math.PI * 2;
          a.position.set(p.x + Math.cos(angle) * 0.35 * size, p.y + Math.random() * 1.8 * size, p.z + Math.sin(angle) * 0.35 * size);
          a.rotation.set((Math.random() - 0.5) * 3, angle, (Math.random() - 0.5) * 3);
          a.scaling.set(1, (0.5 + Math.random() * 0.7) * size, 1);
          a.setEnabled(Math.random() < 0.7);
        }
      }
    }
  }

  // ---------- Shared ----------

  update(dt: number) {
    this.clock += dt;
    this.updateOrb(dt);
    this.updatePushes(dt);
    this.updateBlinks(dt);
    this.updateDomes(dt);
    this.updateClockFace(dt);
    this.updateMarks(dt);
    this.updateRings(dt);
    this.updateFlashes(dt);
    if (this.gather?.on) this.timeGather(this.gather.at, this.gather.k);
  }

  clear() {
    if (this.orbParts) {
      this.orbParts.live = false;
      this.orbParts.node.setEnabled(false);
      this.orbParts.sparks.emitRate = 0;
    }
    this.timeGather(null);
    for (const d of this.domes) {
      d.t = d.seconds;
      d.sphere.setEnabled(false);
    }
    for (const m of [...this.marks]) this.unmark(m);
    if (this.fumes) this.fumes.emitRate = 0;
    if (this.clock2) {
      this.clock2.on = false;
      this.clock2.mesh.setEnabled(false);
      this.clock2.hand.setEnabled(false);
    }
    for (const r of this.rings) r.mesh.setEnabled(false);
    for (const f of this.flashes) f.mesh.setEnabled(false);
  }

  dispose() {
    this.root.dispose(false, true);
    this.dot.dispose();
    this.lightning.dispose();
  }

  // ---------- Pieces ----------

  private rings: { mesh: Mesh; mat: StandardMaterial; t: number; seconds: number; radius: number; alpha: number }[] = [];

  /** A ring of green light racing out over the ground from `at` to `radius` in `seconds`. */
  private ring(at: Vector3, radius: number, seconds: number, alpha: number) {
    let r = this.rings.find((x) => x.t >= x.seconds + 0.25);
    if (!r) {
      const mesh = MeshBuilder.CreateTorus(`kush-ring-${this.rings.length}`, { diameter: 2, thickness: 0.018, tessellation: 64 }, this.scene);
      const mat = glow(this.scene, `kush-ring-mat-${this.rings.length}`, GREEN, 1);
      mesh.material = mat;
      mesh.parent = this.root;
      mesh.isPickable = false;
      r = { mesh, mat, t: 0, seconds: 1, radius: 1, alpha: 1 };
      this.rings.push(r);
    }
    r.mesh.position.set(at.x, at.y + 0.05, at.z);
    r.t = 0;
    r.seconds = seconds;
    r.radius = radius;
    r.alpha = alpha;
    r.mesh.setEnabled(true);
  }

  private updateRings(dt: number) {
    for (const r of this.rings) {
      if (r.t >= r.seconds + 0.25) continue;
      r.t += dt;
      const k = Math.min(1, r.t / r.seconds);
      const rr = Math.max(0.3, r.radius * (1 - (1 - k) * (1 - k)));
      r.mesh.scaling.set(rr, 1, rr);
      r.mat.alpha = r.alpha * (r.t > r.seconds ? Math.max(0, 1 - (r.t - r.seconds) / 0.25) : 1);
      if (r.t >= r.seconds + 0.25) r.mesh.setEnabled(false);
    }
  }

  private flashes: { mesh: Mesh; life: number; size: number }[] = [];

  /** A flash of green-white light at `at`, `size` across, gone in a blink. */
  private flash(at: Vector3, size: number) {
    let f = this.flashes.find((x) => x.life <= 0);
    if (!f) {
      const mesh = MeshBuilder.CreatePlane(`kush-flash-${this.flashes.length}`, { size: 1 }, this.scene);
      mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
      mesh.material = glow(this.scene, "kush-flash-mat", PALE, 0.95, this.dot);
      mesh.parent = this.root;
      mesh.isPickable = false;
      f = { mesh, life: 0, size: 1 };
      this.flashes.push(f);
    }
    f.mesh.position.copyFrom(at);
    f.size = size;
    f.life = 0.22;
    f.mesh.setEnabled(true);
  }

  private updateFlashes(dt: number) {
    for (const f of this.flashes) {
      if (f.life <= 0) continue;
      f.life -= dt;
      const k = Math.max(0, f.life / 0.22);
      f.mesh.scaling.setAll(f.size * (1.3 - 0.3 * k));
      f.mesh.visibility = k;
      if (f.life <= 0) f.mesh.setEnabled(false);
    }
  }

  private blastSparksSystem: ParticleSystem | null = null;
  private blastSparks(at: Vector3) {
    if (!this.blastSparksSystem) {
      const ps = this.sparks("kush-blast-sparks", 600);
      ps.emitter = new Vector3();
      ps.createSphereEmitter(0.5, 1);
      ps.minEmitPower = 6;
      ps.maxEmitPower = 14;
      ps.gravity = new Vector3(0, -8, 0);
      this.blastSparksSystem = ps;
    }
    (this.blastSparksSystem.emitter as Vector3).copyFrom(at);
    this.blastSparksSystem.manualEmitCount = 90;
  }

  /** A jagged bolt of light green lightning (along +y, unit length — scaled to fit), additive. */
  private bolt(name: string, radius: number, points: number, jag: number): Mesh {
    const mesh = MeshBuilder.CreateTube(name, { path: jaggedPath(points, jag, 1), radius, tessellation: 4 }, this.scene);
    mesh.material = glow(this.scene, "kush-bolt-mat", PALE, 1);
    mesh.parent = this.root;
    mesh.isPickable = false;
    mesh.setEnabled(false);
    return mesh;
  }

  private sparks(name: string, capacity: number): ParticleSystem {
    const ps = new ParticleSystem(name, capacity, this.scene);
    ps.particleTexture = this.dot;
    ps.color1 = new Color4(0.8, 1, 0.65, 1);
    ps.color2 = new Color4(0.4, 1, 0.25, 1);
    ps.colorDead = new Color4(0.2, 0.8, 0.1, 0);
    ps.minSize = 0.06;
    ps.maxSize = 0.18;
    ps.minLifeTime = 0.12;
    ps.maxLifeTime = 0.35;
    ps.minEmitPower = 1;
    ps.maxEmitPower = 3;
    ps.blendMode = ParticleSystem.BLENDMODE_ADD;
    ps.emitRate = 0;
    ps.start();
    return ps;
  }

  /** The spirit lightning, as a see-through skin: its curling branches lit green-white, nothing between (added light). */
  private lightningMaterial(name: string, alpha: number): StandardMaterial {
    const m = new StandardMaterial(name, this.scene);
    m.diffuseColor = Color3.Black();
    m.specularColor = Color3.Black();
    m.emissiveTexture = this.lightning;
    m.emissiveColor = new Color3(0.55, 0.95, 0.4);
    m.disableLighting = true;
    m.backFaceCulling = false;
    m.disableDepthWrite = true;
    m.alphaMode = 1;
    m.alpha = alpha;
    return m;
  }
}

/** A clock-face drawn in lines: rings, twelve great ticks and sixty small, as light on nothing. */
function clockTexture(scene: Scene): DynamicTexture {
  const S = 1024;
  const tex = new DynamicTexture("kush-clock-tex", S, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, S, S);
  const c = S / 2;
  ctx.strokeStyle = "#fff";
  ctx.shadowColor = "#fff";
  ctx.shadowBlur = 6;
  for (const [r, w] of [
    [0.985, 3],
    [0.9, 1.2],
    [0.62, 1.5],
    [0.56, 0.8],
    [0.08, 1.5],
  ] as const) {
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.arc(c, c, r * c, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    const great = i % 5 === 0;
    ctx.lineWidth = great ? 3.5 : 1;
    const from = great ? 0.72 : 0.9;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * from * c, c + Math.sin(a) * from * c);
    ctx.lineTo(c + Math.cos(a) * 0.985 * c, c + Math.sin(a) * 0.985 * c);
    ctx.stroke();
  }
  tex.update();
  tex.hasAlpha = true;
  return tex;
}

/**
 * The spirit lightning (the user's picture): curling, branching strands of light green, white where they're brightest, a soft green
 * glow round them, black (nothing, added) between — tiling.
 */
function toxicLightningTexture(scene: Scene): DynamicTexture {
  const S = 256;
  const tex = new DynamicTexture("kush-lightning", S, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, S, S);
  ctx.lineCap = "round";
  ctx.lineJoin = "miter";
  // The bolts first (each a broken line: short straight runs, sharp kinks either side of the way it's heading, forking off now and
  // then into thinner ones) — then drawn twice over the same lines: a green glow, and the white-green core.
  const bolts: { points: [number, number][]; width: number }[] = [];
  const bolt = (x: number, y: number, heading: number, steps: number, width: number, depth: number) => {
    const points: [number, number][] = [[x, y]];
    for (let i = 0; i < steps; i++) {
      const a = heading + (Math.random() - 0.5) * 1.6;
      const run = 5 + Math.random() * 9;
      x += Math.cos(a) * run;
      y += Math.sin(a) * run;
      points.push([x, y]);
      if (depth < 2 && Math.random() < 0.16) bolt(x, y, heading + (Math.random() < 0.5 ? 1 : -1) * (0.5 + Math.random() * 0.7), Math.floor(steps * 0.45), width * 0.5, depth + 1);
    }
    bolts.push({ points, width });
  };
  for (let i = 0; i < 6; i++) bolt(Math.random() * S, Math.random() * S, Math.random() * Math.PI * 2, 22, 1, 0);
  for (const [colour, blur, width] of [
    ["rgba(90,255,80,0.7)", 9, 4.5],
    ["rgba(225,255,210,1)", 2, 1.5],
  ] as const) {
    ctx.strokeStyle = colour;
    ctx.shadowColor = "rgba(90,255,70,1)";
    ctx.shadowBlur = blur;
    for (const b of bolts) {
      ctx.lineWidth = width * b.width;
      // (Drawn at its place and wrapped across each edge, so the texture tiles.)
      for (const [ox, oy] of [
        [0, 0],
        [-S, 0],
        [S, 0],
        [0, -S],
        [0, S],
      ]) {
        ctx.beginPath();
        b.points.forEach(([x, y], k) => (k ? ctx.lineTo(x + ox, y + oy) : ctx.moveTo(x + ox, y + oy)));
        ctx.stroke();
      }
    }
  }
  tex.update();
  tex.wrapU = tex.wrapV = Texture.WRAP_ADDRESSMODE;
  return tex;
}
