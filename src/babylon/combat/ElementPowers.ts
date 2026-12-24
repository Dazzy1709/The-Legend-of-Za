// src/babylon/combat/ElementPowers.ts
// The second and third abilities of thunder, ice, wind and grass (their numbers in content/magic's ELEMENT_POWER; PlayerController says
// when). Each is made the first time it's used and reused after — pools of meshes and particles, nothing built mid-fight.
//  - thunder: the lightning cage round him (LightningCage); the bolt, the storm cloud over its end and the deluge of lightning from it;
//  - ice: the flashing orb that freezes everyone it reaches; the ball of ice, its circle and the icicles bursting up all over it;
//  - wind: the dash's trail (cut through with little slashes); the sphere of wind and its slashes everywhere in it;
//  - grass: the stunning burst; the two winds that become the great leaf tornado, point down, gliding and growing, and its burst.

import { heavyBlow } from "./strikeSignal";
import { LightningCage } from "./LightningCage";
import {
  Color3,
  Color4,
  DynamicTexture,
  FresnelParameters,
  Matrix,
  type InstancedMesh,
  Mesh,
  MeshBuilder,
  ParticleSystem,
  type Scene,
  StandardMaterial,
  Texture,
  TransformNode,
  Vector3,
  VertexBuffer,
  VertexData,
} from "@babylonjs/core";
import { bodyAt, type Combatant } from "./CombatManager";
import { BoltFx } from "./BoltFx";
import { drape } from "./fxKit";
import { IceFx, paintNeedles } from "./IceFx";
import { glow, leafStormTexture, leafTexture, painted, slashTexture, softDot, softenFunnel, sprite, stormSlashes, windCutTexture, windSwirlTexture, type MagicHost } from "./MagicPowers";
import { sampleGroundHeight } from "../world/TerrainBuilder";
import { ELEMENT_POWER } from "../../content/magic";

const P = ELEMENT_POWER;
const BODY = 1.0;
const bodyRadius = (e: Combatant) => (e.bodyRadius ?? 0.5) * (e.sizeScale ?? 1);
const flatDist = (e: Combatant, at: Vector3) => {
  const p = bodyAt(e, at);
  return Math.hypot(p.x - at.x, p.z - at.z) - bodyRadius(e);
};

/** How fast the ice ball's icicles shoot up out of the ground (m/s) — a few metres, no more. */
const ICICLE_RISE = 11;
/** Frozen floors down at once (ice's Q) — a new one past this takes the oldest's place. */
const FROST_MAX = 4;
/** Storm clouds hanging at once at most (the oldest makes way). */
const MAX_CLOUDS = 5;
/** A storm strike's own length (m): the cloud's height over the ground, near enough (only squeezed a little to fit). */

/**
 * Spikes bursting up out of the ground as a ring of force passes over them (ice's crystals, grass's thorns): each stands a moment and sinks away. A pool made once and laid
 * out afresh for each cast.
 */
class GroundBurst {
  private spikes: { mesh: Mesh | InstancedMesh; x: number; z: number; ground: number; at: number; t: number; size: number; height: number; lean: number; yaw: number }[] = [];
  private from = new Vector3();
  private going = false;

  constructor(
    private make: (i: number) => Mesh | InstancedMesh,
    private count: number,
    private size: [number, number],
    private height: [number, number],
    private life = 0.9,
    /** Ice: crumbled away where it stands (told how much of it's left) rather than sinking back. */
    private melt?: (mesh: Mesh | InstancedMesh, left: number) => void,
  ) {}

  start(at: Vector3, radius: number) {
    if (!this.spikes.length) {
      this.spikes = Array.from({ length: this.count }, (_, i) => {
        const mesh = this.make(i);
        mesh.isPickable = false;
        mesh.setEnabled(false);
        return { mesh, x: 0, z: 0, ground: 0, at: 0, t: -1, size: 1, height: 1, lean: 0, yaw: 0 };
      });
    }
    this.from.copyFrom(at);
    this.going = true;
    for (const s of this.spikes) {
      const a = Math.random() * Math.PI * 2;
      // (More out toward its rim, where there's more ground to cover; none at his very feet.)
      s.at = radius * (0.14 + 0.86 * Math.sqrt(Math.random()));
      s.x = at.x + Math.cos(a) * s.at;
      s.z = at.z + Math.sin(a) * s.at;
      s.ground = sampleGroundHeight(s.x, s.z, at.y);
      s.t = -1;
      s.size = this.size[0] + Math.random() * (this.size[1] - this.size[0]);
      s.height = this.height[0] + Math.random() * (this.height[1] - this.height[0]);
      // (Leaning away from where it came, as if blown.)
      s.lean = 0.2 + Math.random() * 0.45;
      s.yaw = a;
      s.mesh.setEnabled(false);
    }
  }

  /** `reach`: how far the ring has got. */
  update(dt: number, reach: number) {
    if (!this.going) return;
    let live = false;
    for (const s of this.spikes) {
      if (s.t < 0) {
        live = true;
        if (reach < s.at) continue;
        s.t = 0;
        s.mesh.setEnabled(true);
        // (`yaw` here is the way out from the middle as cos → x, sin → z.)
        if (this.melt) IceFx.lean(s.mesh, Math.PI / 2 - s.yaw, s.lean);
        else s.mesh.rotation.set(Math.sin(s.yaw + Math.PI / 2) * s.lean, Math.random() * 6, Math.cos(s.yaw + Math.PI / 2) * -s.lean);
      }
      if (s.t >= this.life) continue;
      live = true;
      s.t += dt;
      // Up in a blink, stood there, then sinking back into the ground as it thins.
      const up = Math.min(1, s.t / 0.07);
      const down = Math.max(0, (s.t - this.life * 0.6) / (this.life * 0.4));
      if (this.melt) {
        IceFx.stand(s.mesh, s.x, s.ground, s.z, s.size, s.height, up);
        this.melt(s.mesh, 1 - down);
        if (s.t >= this.life) s.mesh.setEnabled(false);
        continue;
      }
      const k = up * (1 - down * down);
      s.mesh.scaling.set(s.size * (1 - down * 0.5), Math.max(0.01, s.height * k), s.size * (1 - down * 0.5));
      s.mesh.position.set(s.x, s.ground + (s.height * k) / 2 - 0.05, s.z);
      if (s.t >= this.life) s.mesh.setEnabled(false);
    }
    this.going = live;
  }

  clear() {
    this.going = false;
    for (const s of this.spikes) s.mesh.setEnabled(false);
  }
}

export class ElementPowers {
  private scene: Scene;
  private root: TransformNode;
  private dot: DynamicTexture;
  private clock = 0;

  constructor(private host: MagicHost) {
    this.scene = host.scene;
    this.root = new TransformNode("element-powers", this.scene);
    this.dot = softDot(this.scene);
    this.cage = new LightningCage(host, this.scene, this.root);
  }

  // ======================= Thunder =======================

  /** The lightning cage round him (its own file: it's a whole ability). */
  readonly cage: LightningCage;

  /** Q: the cage up round him (`at`, the ground at his feet), and a storm cloud over him set raining. */
  thunderCage(at: Vector3, blow: number) {
    this.cage.cast(at, blow);
    this.stormAgain(at);
  }

  /** The zap out to where a storm's to be: a bolt shot from his hand to its end over boltSeconds. */
  private zap: { t: number; to: Vector3; damage: number; on: boolean } | null = null;
  /** The storm clouds hanging in the air (each `stay` s), raining lightning while `rain` lasts. */
  private clouds: { node: TransformNode; puffs: Mesh[]; area: Mesh; at: Vector3; t: number; rain: number; next: number; tick: number; damage: number }[] = [];

  /**
   * A zap of lightning from his hand (`from`) zigzagging out to `to` — and once it's got there, a storm cloud over its end, raining
   * lightning onto the ground under it for `seconds`. The cloud hangs on (`stay` s): his lightning beam or field near it sets it raining
   * again (stormAgain).
   */
  thunderStorm(from: Vector3, to: Vector3, damage: number) {
    const z = (this.zap ??= { t: 0, to: new Vector3(), damage: 0, on: false });
    const S = P.thunder.storm;
    const fx = BoltFx.of(this.scene);
    fx.strike(from, to, { width: 0.95, wild: 0.8, life: S.boltSeconds + S.linger, grow: S.boltSeconds, forks: 5 });
    fx.strike(from, to, { width: 0.4, wild: 1.5, life: S.boltSeconds + S.linger * 0.7, grow: S.boltSeconds, forks: 3 });
    fx.star(from, 1.2, 6, "blue", 1.1, 0.18);
    fx.flash(from, 1.8);
    z.t = 0;
    z.to.copyFrom(to);
    z.damage = damage;
    z.on = true;
  }

  private updateZap(dt: number) {
    const z = this.zap;
    if (!z || !z.on) return;
    z.t += dt;
    if (z.t < P.thunder.storm.boltSeconds) return;
    z.on = false;
    this.cloudAt(z.to, z.damage);
  }

  /** A storm cloud over `to` (its ground): it gathers, rains lightning for `seconds` — the first strike right where the zap landed — and hangs on. */
  private cloudAt(to: Vector3, damage: number) {
    const S = P.thunder.storm;
    // (Too many: the oldest one makes way.)
    let c = this.clouds.find((x) => x.t >= S.stay);
    if (!c && this.clouds.length >= MAX_CLOUDS) c = this.clouds.reduce((a, b) => (a.t > b.t ? a : b));
    if (!c) {
      this.cloudMat ??= (() => {
        const m = sprite(this.scene, "thunder-cloud-mat", cloudTexture(this.scene));
        m.emissiveColor = new Color3(0.09, 0.09, 0.14);
        return m;
      })();
      this.areaMat ??= glow(this.scene, "thunder-storm-area-mat", new Color3(0.55, 0.78, 1), 0.7);
      const i = this.clouds.length;
      const node = new TransformNode(`thunder-cloud-${i}`, this.scene);
      node.parent = this.root;
      const puffs = Array.from({ length: 22 }, (_, j) => {
        const m = MeshBuilder.CreatePlane(`thunder-cloud-${i}-puff-${j}`, { size: 1 }, this.scene);
        m.billboardMode = Mesh.BILLBOARDMODE_ALL;
        m.material = this.cloudMat!;
        m.parent = node;
        m.isPickable = false;
        const a = (j / 22) * Math.PI * 2 + Math.random();
        const r = Math.sqrt(Math.random()) * S.cloudRadius;
        m.position.set(Math.cos(a) * r, (Math.random() - 0.5) * 1.6, Math.sin(a) * r);
        m.scaling.setAll(6 + Math.random() * 5);
        return m;
      });
      // The storm's reach on the ground: a ring of light under it — where its lightning comes down — lying on the ground's rises and
      // dips (laid on it afresh wherever the storm comes down; see stormRing).
      const area = MeshBuilder.CreateTube(`thunder-storm-area-${i}`, { path: this.stormRing(Vector3.Zero(), true), radius: 0.035, tessellation: 4, updatable: true }, this.scene);
      area.material = this.areaMat;
      area.parent = this.root;
      area.isPickable = false;
      c = { node, puffs, area, at: new Vector3(), t: 0, rain: 0, next: 0, tick: 0, damage: 0 };
      this.clouds.push(c);
    }
    const ground = sampleGroundHeight(to.x, to.z);
    c.at.set(to.x, ground, to.z);
    c.t = 0;
    c.rain = S.seconds;
    c.next = 0;
    c.tick = 0;
    c.damage = damage;
    c.node.position.set(to.x, ground + S.cloudHeight, to.z);
    c.node.setEnabled(true);
    MeshBuilder.CreateTube(c.area.name, { path: this.stormRing(c.at), radius: 0.035, tessellation: 4, instance: c.area });
    c.area.setEnabled(true);
    this.strike(c, c.at, true);
  }
  private cloudMat: StandardMaterial | null = null;
  private areaMat: StandardMaterial | null = null;

  /** The storm's ring round `at` (its ground), each point of it set on the ground there, a little over it; `flat`: just round, for a start. */
  private stormRing(at: Vector3, flat = false): Vector3[] {
    const r = P.thunder.storm.cloudRadius;
    return Array.from({ length: 73 }, (_, k) => {
      const a = (k / 72) * Math.PI * 2;
      const x = at.x + Math.cos(a) * r;
      const z = at.z + Math.sin(a) * r;
      return new Vector3(x, flat ? 0 : sampleGroundHeight(x, z) + 0.12, z);
    });
  }

  /**
   * His lightning at `at` (the field round him) — or along a line (`dir`, `length`: the beam) — near a cloud still hanging there, or
   * him under one: that cloud rains lightning again for a while.
   */
  stormAgain(at: Vector3, dir: Vector3 | null = null, length = 0) {
    const S = P.thunder.storm;
    for (const c of this.clouds) {
      if (c.t >= S.stay - 0.5) continue;
      let d = Math.hypot(c.at.x - at.x, c.at.z - at.z);
      if (dir && length > 0) {
        // (The beam's line: how close it passes under the cloud.)
        const flat = new Vector3(dir.x, 0, dir.z).normalize();
        const t = Math.max(0, Math.min(length, (c.at.x - at.x) * flat.x + (c.at.z - at.z) * flat.z));
        d = Math.min(d, Math.hypot(c.at.x - (at.x + flat.x * t), c.at.z - (at.z + flat.z * t)));
      }
      if (d <= S.cloudRadius + S.near) c.rain = Math.max(c.rain, S.again);
    }
  }

  private updateClouds(dt: number) {
    const S = P.thunder.storm;
    for (const c of this.clouds) {
      if (c.t >= S.stay) continue;
      c.t += dt;
      // Gathering fast, churning — and thinning away at the end of its stay.
      const grow = Math.min(1, c.t / 0.3);
      const fade = Math.max(0, Math.min(1, (S.stay - c.t) / 1));
      c.node.scaling.setAll(0.4 + 0.6 * grow);
      c.node.rotation.y += dt * 0.25;
      const raining = c.rain > 0;
      // (Darker and heavier while it rains; lighter, drifting, while it waits.)
      const v = (raining ? 0.7 : 0.45) * grow * fade; // (see-through a little — the sky behind it)
      for (const p of c.puffs) p.visibility = v;
      c.area.visibility = (raining ? 1 : 0.35) * grow * fade * (0.8 + 0.2 * Math.sin(c.t * 12));
      if (raining) {
        c.rain -= dt;
        c.next -= dt;
        // Its blows: everyone under it hurt a little every tick while it rains (its strikes only show it).
        c.tick -= dt;
        while (c.tick <= 0) {
          c.tick += S.tick;
          for (const e of this.host.enemies()) {
            if (e.isDead() || flatDist(e, c.at) > S.cloudRadius) continue;
            if (heavyBlow(() => this.host.hit(e, (c.damage * S.tick) / S.seconds)) > 0) e.electrify?.(0.3);
          }
        }
        while (c.next <= 0) {
          c.next += 1 / S.rate;
          const a = Math.random() * Math.PI * 2;
          const r = Math.sqrt(Math.random()) * S.cloudRadius * 0.85;
          this.strike(c, new Vector3(c.at.x + Math.cos(a) * r, 0, c.at.z + Math.sin(a) * r), false);
        }
      }
      if (c.t >= S.stay) {
        c.node.setEnabled(false);
        c.area.setEnabled(false);
      }
    }
  }

  /** One lightning strike out of cloud `c` onto (x, z): the bolt, a flash, sparks, and a heavy blow to whoever's by it. */
  private strike(c: (typeof this.clouds)[number], at: Vector3, first: boolean) {
    const S = P.thunder.storm;
    const ground = sampleGroundHeight(at.x, at.z);
    const top = c.node.position.y - 1;
    const spot = new Vector3(at.x, ground, at.z);
    const from = new Vector3(at.x + (Math.random() - 0.5) * 3, top, at.z + (Math.random() - 0.5) * 3);
    const fx = BoltFx.of(this.scene);
    fx.strike(from, spot, { width: first ? 1.1 : 0.5 + Math.random() * 0.3, life: 0.3, grow: 0.05, forks: first ? 5 : 2 });
    if (first) fx.blast(spot, S.cloudRadius * 0.6);
    else if (Math.random() < 0.5) fx.hitGround(spot, 1.1);
    else {
      fx.star(new Vector3(at.x, ground + 0.12, at.z), 1.2, 5, "blue", 0.9, 0.2);
      fx.sparks(8, spot, 5);
    }
    // (The first strike jolts the ground under him a little; the rest of the volley doesn't shake at all.)
    if (first) {
      for (const e of this.host.enemies()) if (!e.isDead() && flatDist(e, at) <= S.cloudRadius) e.knockFlinch?.();
      this.host.shake?.(0.07, 0.15);
    }
  }

  // ======================= Ice =======================

  private nova: {
    sphere: Mesh;
    mat: StandardMaterial;
    frost: ParticleSystem;
    ring: Mesh;
    ringMat: StandardMaterial;
    crystals: GroundBurst;
    mist: ParticleSystem;
    at: Vector3;
    t: number;
    radius: number;
    seconds: number;
    freeze: number;
    damage: number;
    hit: Set<Combatant>;
  } | null = null;

  /**
   * A flashing orb of ice swelling out from him (`at`) to `radius` over `seconds` — gone as it gets there — everyone it reaches hurt
   * (`damage`) and frozen in a block of ice for `freeze` s.
   */
  iceNova(at: Vector3, damage: number, radius: number = P.ice.nova.radius, freeze: number = P.ice.nova.freeze, seconds: number = P.ice.nova.seconds) {
    if (!this.nova) {
      const sphere = MeshBuilder.CreateSphere("ice-nova", { diameter: 2, segments: 24 }, this.scene);
      const mat = glow(this.scene, "ice-nova-mat", new Color3(0.72, 0.85, 1), 0.6);
      mat.backFaceCulling = false;
      mat.disableDepthWrite = true;
      mat.emissiveFresnelParameters = new FresnelParameters();
      mat.emissiveFresnelParameters.leftColor = Color3.White();
      mat.emissiveFresnelParameters.rightColor = new Color3(0.25, 0.38, 0.62);
      mat.opacityFresnelParameters = new FresnelParameters();
      mat.opacityFresnelParameters.leftColor = Color3.White();
      mat.opacityFresnelParameters.rightColor = new Color3(0.1, 0.1, 0.1);
      sphere.material = mat;
      sphere.parent = this.root;
      sphere.isPickable = false;
      sphere.setEnabled(false);
      const frost = this.particles("ice-nova-frost", 400, new Color4(0.9, 0.97, 1, 1), new Color4(0.6, 0.85, 1, 1), 0.1, 0.3, 0.3, 0.7);
      frost.startPositionFunction = (_m, pos) => {
        const n = this.nova!;
        const r = n.radius * Math.min(1, n.t / n.seconds);
        const a = Math.random() * Math.PI * 2;
        pos.set(n.at.x + Math.cos(a) * r, n.at.y - 1 + Math.random() * 2, n.at.z + Math.sin(a) * r);
      };
      frost.minEmitPower = 0.2;
      frost.maxEmitPower = 0.8;
      IceFx.of(this.scene).glint(frost, 0.1, 0.3);
      const ring = MeshBuilder.CreateGround("ice-nova-ring", { width: 2, height: 2, subdivisions: 18, updatable: true }, this.scene);
      ring.alwaysSelectAsActiveMesh = true;
      const ringMat = sprite(this.scene, "ice-nova-ring-mat", frostRingTexture(this.scene), true);
      ringMat.zOffset = -3;
      ring.material = ringMat;
      ring.parent = this.root;
      ring.isPickable = false;
      ring.setEnabled(false);
      const ice = IceFx.of(this.scene);
      const crystals = new GroundBurst((i) => ice.crystal(`ice-nova-crystal-${i}`), 34, [0.45, 1.05], [1.1, 3.1], 1.7, (m, left) => ice.melt(m as InstancedMesh, left));
      const mist = this.particles("ice-nova-mist", 110, new Color4(0.8, 0.94, 1, 0.2), new Color4(0.62, 0.84, 1, 0.1), 1.6, 3.4, 0.8, 1.4);
      mist.particleTexture = IceFx.of(this.scene).cloud;
      mist.blendMode = ParticleSystem.BLENDMODE_STANDARD;
      mist.startPositionFunction = (_m, pos) => {
        const n = this.nova!;
        const a = Math.random() * Math.PI * 2;
        const r = n.radius * Math.sqrt(Math.random()) * Math.min(1, n.t / n.seconds + 0.2);
        const x = n.at.x + Math.cos(a) * r;
        const z = n.at.z + Math.sin(a) * r;
        pos.set(x, sampleGroundHeight(x, z, n.at.y) + 0.35, z);
      };
      mist.direction1 = new Vector3(-0.5, 0.05, -0.5);
      mist.direction2 = new Vector3(0.5, 0.3, 0.5);
      mist.minEmitPower = 0.4;
      mist.maxEmitPower = 1;
      this.nova = { sphere, mat, frost, ring, ringMat, crystals, mist, at: new Vector3(), t: 0, radius, seconds, freeze, damage, hit: new Set() };
    }
    const n = this.nova;
    n.at.copyFrom(at); // (round him, wherever he is)
    n.t = 0;
    n.radius = radius;
    n.seconds = seconds;
    n.freeze = freeze;
    n.damage = damage;
    n.hit.clear();
    n.sphere.setEnabled(true);
    n.frost.emitRate = 700;
    const ground = sampleGroundHeight(at.x, at.z, at.y);
    drape(n.ring, new Vector3(at.x, ground, at.z), radius, 0.24);
    n.ring.setEnabled(true);
    const spread = IceFx.around(n.at, radius * 0.9, 2.4);
    IceFx.of(this.scene).glitter(radius * 18, spread, 1.4);
    IceFx.of(this.scene).fog(radius * 3, IceFx.around(n.at, radius * 0.8, 0.5, 0.3), 2);
    n.crystals.start(new Vector3(at.x, at.y, at.z), radius);
    n.mist.manualEmitCount = 90;
  }

  private updateNova(dt: number) {
    const n = this.nova;
    if (!n) return;
    n.crystals.update(dt, n.radius * Math.min(1, n.t / n.seconds));
    // (The frost's ring goes on a little past the orb, fading where it lies.)
    if (n.ring.isEnabled()) {
      const left = Math.max(0, 1 - Math.max(0, n.t - n.seconds) / 0.7);
      const grown = Math.max(0.5, n.radius * (1 - (1 - Math.min(1, n.t / n.seconds)) ** 2));
      n.ring.scaling.set(grown, 1, grown);
      n.ringMat.alpha = 0.45 * left;
      if (left <= 0) n.ring.setEnabled(false);
      if (!n.sphere.isEnabled()) n.t += dt;
    }
    if (!n.sphere.isEnabled()) return;
    n.t += dt;
    const k = Math.min(1, n.t / n.seconds);
    const r = Math.max(0.6, n.radius * k);
    n.sphere.position.copyFrom(n.at);
    n.sphere.scaling.set(r, r * 0.75, r);
    // Flashing as it goes — a shimmer of cold light, not a strobe.
    n.mat.alpha = (0.42 + 0.14 * Math.sin(n.t * 70)) * (1 - 0.6 * k);
    for (const e of this.host.enemies()) {
      if (e.isDead() || n.hit.has(e) || flatDist(e, n.at) > r) continue;
      n.hit.add(e);
      if (n.damage > 0) this.host.hit(e, n.damage);
      e.hold?.(n.freeze, "ice");
    }
    if (k >= 1) {
      n.sphere.setEnabled(false);
      n.frost.emitRate = 0;
    }
  }

  // ---- The frozen floor (Q, on the ground — as many as he lays) and its eruption (E) ----

  private frosts: { mesh: Mesh; mat: StandardMaterial; at: Vector3; radius: number; left: number; inside: Map<Combatant, number> }[] = [];
  private frostTex: DynamicTexture | null = null;
  private eruption: {
    spikes: { mesh: InstancedMesh; t: number; at: Vector3; size: number; height: number }[];
    mist: ParticleSystem;
    chips: ParticleSystem;
    left: number;
    tick: number;
    next: number;
    damage: number;
  } | null = null;

  /**
   * The floor round `at` (his feet) frozen out to `radius` for a while: rough, scratched ice laid over the ground's own rises and dips.
   * Each Q lays another (up to FROST_MAX at once — the oldest goes first).
   */
  iceFrost(at: Vector3, radius: number) {
    const F = P.ice.frost;
    let f = this.frosts.find((x) => x.left <= 0);
    if (!f && this.frosts.length < FROST_MAX) {
      const mesh = MeshBuilder.CreateGround(`ice-frost-${this.frosts.length}`, { width: 2, height: 2, subdivisions: 36, updatable: true }, this.scene);
      const mat = new StandardMaterial(`ice-frost-mat-${this.frosts.length}`, this.scene);
      const tex = (this.frostTex ??= frostTexture(this.scene));
      mat.diffuseTexture = tex;
      mat.useAlphaFromDiffuseTexture = true;
      tex.hasAlpha = true;
      mat.emissiveColor = new Color3(0.34, 0.4, 0.5);
      mat.diffuseColor = new Color3(0.55, 0.6, 0.66);
      mat.specularColor = new Color3(0.9, 0.95, 1);
      mat.specularPower = 48;
      // (Pulled well forward in depth: from afar the ground's coarser and its depth less exact — without it the ice sank under it.)
      mat.zOffset = -2;
      mat.zOffsetUnits = -60;
      mat.backFaceCulling = false;
      mesh.material = mat;
      mesh.parent = this.root;
      mesh.isPickable = false;
      mesh.alwaysSelectAsActiveMesh = true;
      mesh.setEnabled(false);
      f = { mesh, mat, at: new Vector3(), radius: 1, left: 0, inside: new Map() };
      this.frosts.push(f);
    }
    f ??= this.frosts.reduce((a, b) => (b.left < a.left ? b : a));
    f.at.set(at.x, sampleGroundHeight(at.x, at.z), at.z);
    f.radius = radius;
    f.left = F.seconds;
    f.inside.clear();
    // Laid over the ground: each point of it raised to the ground under it — a hand's breadth above: the paving drawn in the city
    // stands up to a few centimetres off where the ground's sampled, and from afar ice laid closer sank out of sight under it.
    const pos = f.mesh.getVerticesData(VertexBuffer.PositionKind)!;
    for (let i = 0; i < pos.length; i += 3) {
      const x = at.x + pos[i] * radius;
      const z = at.z + pos[i + 2] * radius;
      pos[i + 1] = sampleGroundHeight(x, z) + 0.2;
    }
    // (Its x and z stay the unit grid — scaled up to its size; its y the real heights, unscaled.)
    f.mesh.updateVerticesData(VertexBuffer.PositionKind, pos);
    f.mesh.position.set(at.x, 0, at.z);
    f.mesh.scaling.set(radius, 1, radius);
    f.mesh.refreshBoundingInfo();
    f.mesh.setEnabled(true);
  }

  /** Whether there's frozen floor down now (the eruption needs it). */
  hasFrost(): boolean {
    return this.frosts.some((f) => f.left > 0);
  }

  private updateFrost(dt: number) {
    const F = P.ice.frost;
    for (const f of this.frosts) {
      if (f.left <= 0) continue;
      f.left -= dt;
      f.mat.alpha = Math.min(1, f.left / 0.8, (F.seconds - f.left) / 0.25 + 0.2);
      // (Glints coming up off it all the while.)
      if (Math.random() < dt * 14) IceFx.of(this.scene).glitter(2, IceFx.around(f.at, f.radius * 0.9, 0.5), 0.5);
      // Those on it: slowed — and too long on it, frozen.
      for (const e of this.host.enemies()) {
        if (e.isDead() || flatDist(e, f.at) > f.radius) {
          f.inside.delete(e);
          continue;
        }
        e.slow?.(F.slow, 0.3);
        const t = (f.inside.get(e) ?? 0) + dt;
        if (t >= F.freezeAfter) {
          e.hold?.(F.freeze, "ice");
          f.inside.set(e, -F.freeze); // (frozen: the count starts again once it thaws)
        } else f.inside.set(e, t);
      }
      if (f.left <= 0) f.mesh.setEnabled(false);
    }
  }

  /** A random point on the frozen floor (any of it), or null with none down. */
  private onFrost(out: Vector3): Vector3 | null {
    const down = this.frosts.filter((f) => f.left > 0);
    if (!down.length) return null;
    // (Each by its size: a bigger floor gets more of it.)
    let pick = Math.random() * down.reduce((n, f) => n + f.radius * f.radius, 0);
    const f = down.find((x) => (pick -= x.radius * x.radius) <= 0) ?? down[0];
    const a = Math.random() * Math.PI * 2;
    const d = Math.sqrt(Math.random()) * f.radius * 0.95;
    out.set(f.at.x + Math.cos(a) * d, 0, f.at.z + Math.sin(a) * d);
    out.y = sampleGroundHeight(out.x, out.z);
    return out;
  }

  /**
   * E, with frost down: bright icicles — the ice spikes' own (the attack's) — shooting up out of every frozen floor for a while, cold
   * mist rolling over it and chips of ice flying; a blow to everyone on any of it every tick.
   */
  iceEruption(damage: number) {
    if (!this.hasFrost()) return;
    const E = P.ice.eruption;
    if (!this.eruption) {
      const spikes = Array.from({ length: 90 }, (_, i) => {
        return { mesh: IceFx.of(this.scene).crystal(`ice-erupt-${i}`), t: 9, at: new Vector3(), size: 1, height: 1 };
      });
      const spot = new Vector3();
      const mist = this.particles("ice-erupt-mist", 500, new Color4(0.85, 0.95, 1, 0.22), new Color4(0.6, 0.82, 1, 0.14), 1.4, 2.8, 1, 1.8);
      mist.startPositionFunction = (_m, pos) => pos.copyFrom(this.onFrost(spot)?.addInPlaceFromFloats(0, 0.3, 0) ?? new Vector3(0, -999, 0));
      mist.direction1 = new Vector3(-0.4, 0.15, -0.4);
      mist.direction2 = new Vector3(0.4, 0.5, 0.4);
      mist.minEmitPower = 0.3;
      mist.maxEmitPower = 0.9;
      mist.particleTexture = IceFx.of(this.scene).cloud;
      mist.blendMode = ParticleSystem.BLENDMODE_STANDARD;
      const chips = this.particles("ice-erupt-chips", 600, new Color4(0.9, 0.98, 1, 1), new Color4(0.6, 0.88, 1, 0.9), 0.06, 0.2, 0.3, 0.6);
      chips.startPositionFunction = (_m, pos) => pos.copyFrom(this.onFrost(spot)?.addInPlaceFromFloats(0, 0.4, 0) ?? new Vector3(0, -999, 0));
      chips.direction1 = new Vector3(-1, 2, -1);
      chips.direction2 = new Vector3(1, 4, 1);
      chips.minEmitPower = 2;
      chips.maxEmitPower = 5;
      chips.gravity = new Vector3(0, -5, 0);
      IceFx.of(this.scene).glint(chips, 0.1, 0.3);
      chips.minLifeTime = 0.5;
      chips.maxLifeTime = 1.1;
      this.eruption = { spikes, mist, chips, left: 0, tick: 0, next: 0, damage: 0 };
    }
    const r = this.eruption;
    r.left = E.seconds;
    r.tick = 0;
    r.next = 0;
    r.damage = damage;
    this.host.shake?.(0.15, 0.4);
  }

  private updateEruption(dt: number) {
    const r = this.eruption;
    if (!r) return;
    const E = P.ice.eruption;
    const on = r.left > 0 && this.hasFrost();
    r.mist.emitRate = on ? 260 : 0;
    r.chips.emitRate = on ? 220 : 0;
    if (on) {
      r.left -= dt;
      // Icicles out of the ice everywhere on it — every floor of it — shooting well up, one after another.
      r.next -= dt;
      while (r.next <= 0) {
        r.next += 1 / (E.rate * Math.min(2, this.frosts.filter((f) => f.left > 0).length));
        const s = r.spikes.find((x) => x.t > 1) ?? r.spikes[0];
        if (!this.onFrost(s.at)) break;
        s.t = 0;
        IceFx.lean(s.mesh, Math.random() * Math.PI * 2, 0.1 + Math.random() * 0.45);
        s.height = 1.3 + Math.random() * 2;
        s.size = s.height * (0.24 + Math.random() * 0.1);
        s.mesh.setEnabled(true);
      }
      // Everyone on the ice: a blow every tick.
      r.tick -= dt;
      if (r.tick <= 0) {
        r.tick = E.tick;
        for (const e of this.host.enemies()) {
          if (e.isDead() || !this.frosts.some((f) => f.left > 0 && flatDist(e, f.at) <= f.radius)) continue;
          if (this.host.hit(e, r.damage) > 0) e.slow?.(0.45, 0.6);
        }
      }
    }
    for (const s of r.spikes) {
      if (s.t > 1) continue;
      s.t += dt;
      // (Up in a blink — stood a moment — then crumbling away.)
      IceFx.stand(s.mesh, s.at.x, s.at.y, s.at.z, s.size, s.height, Math.min(1, s.t / 0.09));
      IceFx.of(this.scene).melt(s.mesh, Math.min(1, (0.6 - s.t) / 0.28));
      if (s.t > 0.6) {
        s.t = 9;
        s.mesh.setEnabled(false);
      }
    }
  }

  /** Every ice ball out (and its icicles) — a new one never cuts the last short; and the one being thrown. */
  private iceBalls: NonNullable<ElementPowers["iceBall"]>[] = [];
  private iceBall: {
    ball: Mesh;
    trail: ParticleSystem;
    ring: Mesh;
    ringMat: StandardMaterial;
    spikes: { mesh: InstancedMesh; t: number; at: Vector3; hit: boolean }[];
    shards: ParticleSystem;
    fog: ParticleSystem;
    at: Vector3;
    dir: Vector3;
    travelled: number;
    flying: boolean;
    landed: Vector3;
    t: number;
    next: number;
    damage: number;
  } | null = null;

  /** A ball of ice thrown from his hand (`from`, along `dir`): where it lands, a great circle — and icicles bursting up out of the ground all over it. */
  throwIceBall(from: Vector3, dir: Vector3, damage: number, airborne = false) {
    this.iceBall = this.iceBalls.find((x) => !x.flying && x.t > P.ice.ball.seconds + 0.5) ?? null;
    if (!this.iceBall) {
      // A rough-cut lump of ice, its facets catching the light, a pale glow in its heart.
      const ball = MeshBuilder.CreateIcoSphere("ice-ball", { radius: 0.62, subdivisions: 1, flat: true }, this.scene);
      ball.material = IceFx.of(this.scene).crystalMaterial;
      const heart = MeshBuilder.CreateSphere("ice-ball-heart", { diameter: 1.7, segments: 8 }, this.scene);
      heart.billboardMode = Mesh.BILLBOARDMODE_ALL;
      heart.material = glow(this.scene, "ice-ball-heart-mat", new Color3(0.4, 0.75, 1), 0.28, this.dot);
      heart.parent = ball;
      heart.isPickable = false;
      ball.parent = this.root;
      ball.isPickable = false;
      ball.setEnabled(false);
      const trail = this.particles("ice-ball-trail", 200, new Color4(0.9, 0.97, 1, 1), new Color4(0.6, 0.85, 1, 0.8), 0.15, 0.4, 0.2, 0.45);
      trail.emitter = ball;
      trail.startPositionFunction = undefined as unknown as ParticleSystem["startPositionFunction"];
      trail.createSphereEmitter(0.4, 1);
      trail.minEmitPower = 0.2;
      trail.maxEmitPower = 0.8;
      IceFx.of(this.scene).glint(trail, 0.1, 0.3);
      const ring = MeshBuilder.CreateGround("ice-ball-ring", { width: 2, height: 2, subdivisions: 18, updatable: true }, this.scene);
      ring.alwaysSelectAsActiveMesh = true;
      const ringMat = sprite(this.scene, "ice-ball-ring-mat", frostRingTexture(this.scene), true);
      ringMat.zOffset = -2;
      ring.material = ringMat;
      ring.parent = this.root;
      ring.isPickable = false;
      ring.setEnabled(false);
      const spikes = Array.from({ length: 44 }, (_, i) => {
        return { mesh: IceFx.of(this.scene).crystal(`ice-ball-spike-${i}`), t: 9, at: new Vector3(), hit: false };
      });
      const shards = this.particles("ice-ball-shards", 400, new Color4(0.95, 1, 1, 1), new Color4(0.65, 0.88, 1, 1), 0.1, 0.3, 0.3, 0.6);
      shards.createSphereEmitter(0.6, 1);
      shards.minEmitPower = 3;
      shards.maxEmitPower = 7;
      shards.gravity = new Vector3(0, -10, 0);
      // Cold rolling off the circle where it lands.
      let mine: NonNullable<ElementPowers["iceBall"]> | null = null;
      const fog = this.particles("ice-ball-fog", 90, new Color4(0.82, 0.94, 1, 0.2), new Color4(0.62, 0.84, 1, 0.1), 1.6, 3.2, 0.8, 1.4);
      fog.particleTexture = IceFx.of(this.scene).cloud;
      fog.blendMode = ParticleSystem.BLENDMODE_STANDARD;
      fog.startPositionFunction = (_m, pos) => {
        const l = mine!.landed;
        const a = Math.random() * Math.PI * 2;
        const r = Math.sqrt(Math.random()) * P.ice.ball.radius;
        const x = l.x + Math.cos(a) * r;
        const z = l.z + Math.sin(a) * r;
        pos.set(x, sampleGroundHeight(x, z, l.y) + 0.3, z);
      };
      fog.direction1 = new Vector3(-0.5, 0.05, -0.5);
      fog.direction2 = new Vector3(0.5, 0.3, 0.5);
      fog.minEmitPower = 0.3;
      fog.maxEmitPower = 0.9;
      this.iceBall = { ball, trail, ring, ringMat, spikes, shards, fog, at: new Vector3(), dir: new Vector3(), travelled: 0, flying: false, landed: new Vector3(), t: 0, next: 0, damage: 0 };
      mine = this.iceBall;
      this.iceBalls.push(this.iceBall);
    }
    const b = this.iceBall;
    b.at.copyFrom(from);
    // (Thrown out level or a little up — never at the ground by his feet, where the view looking down on him puts the crosshair.)
    b.dir.copyFrom(dir);
    if (!airborne) b.dir.y = Math.max(b.dir.y, 0.08); // (from the air: wherever the crosshair is, down too)
    b.dir.normalize();
    b.travelled = 0;
    b.flying = true;
    b.t = -1;
    b.damage = damage;
    b.ball.position.copyFrom(from);
    b.ball.setEnabled(true);
    b.trail.emitRate = 160;
  }

  private updateIceBall(dt: number) {
    for (const b of this.iceBalls) this.updateOneIceBall(b, dt);
  }

  private updateOneIceBall(b: NonNullable<ElementPowers["iceBall"]>, dt: number) {
    if (!b) return;
    const B = P.ice.ball;
    if (b.flying) {
      const step = B.speed * dt;
      // (Dropping a little as it flies: thrown, not shot.)
      b.dir.y -= dt * 0.35;
      b.dir.normalize();
      const wall = this.host.worldHit(b.at, b.dir, step);
      let end = wall ?? step;
      for (const e of this.host.enemies()) {
        if (e.isDead()) continue;
        const p = bodyAt(e, b.at, b.dir);
        const c = new Vector3(p.x, p.y + BODY * (e.sizeScale ?? 1), p.z);
        if (Vector3.Distance(c, b.at) < bodyRadius(e) + 0.8) end = 0;
      }
      b.at.addInPlace(b.dir.scale(end));
      b.travelled += end;
      b.ball.position.copyFrom(b.at);
      b.ball.rotation.x += dt * 8;
      b.ball.rotation.y += dt * 5;
      const ground = sampleGroundHeight(b.at.x, b.at.z);
      if (end < step || b.at.y <= ground + 0.3 || b.travelled >= B.range) {
        b.flying = false;
        b.ball.setEnabled(false);
        b.trail.emitRate = 0;
        b.landed.set(b.at.x, ground, b.at.z);
        b.t = 0;
        b.next = 0;
        drape(b.ring, b.landed, B.radius, 0.14);
        b.ring.setEnabled(true);
        (b.shards.emitter as Vector3).set(b.at.x, ground + 0.5, b.at.z);
        b.shards.manualEmitCount = 120;
        b.fog.manualEmitCount = 70;
        this.host.shake?.(0.15, 0.3);
      }
      return;
    }
    if (b.t < 0) return;
    b.t += dt;
    const k = Math.min(1, b.t / 0.25);
    const fade = Math.min(1, (B.seconds + 0.5 - b.t) / 0.5);
    b.ring.scaling.set(B.radius * (0.3 + 0.7 * k), 1, B.radius * (0.3 + 0.7 * k));
    b.ringMat.alpha = 0.85 * Math.max(0, fade);
    // The icicles: small sharp ones shot up out of the ground all over the circle, a few metres, and gone.
    if (b.t < B.seconds) {
      b.next -= dt;
      while (b.next <= 0) {
        b.next += 1 / B.rate;
        const s = b.spikes.find((x) => x.t > 1) ?? b.spikes[0];
        const a = Math.random() * Math.PI * 2;
        const r = Math.sqrt(Math.random()) * B.radius * 0.95;
        s.at.set(b.landed.x + Math.cos(a) * r, 0, b.landed.z + Math.sin(a) * r);
        s.at.y = sampleGroundHeight(s.at.x, s.at.z);
        s.t = 0;
        s.hit = false;
        // (Small and sharp — the ice spikes' own, shot up out of the ground, a little askew.)
        s.mesh.rotation.set((Math.random() - 0.5) * 0.6, Math.random() * Math.PI, (Math.random() - 0.5) * 0.6);
        const size = 0.34 + Math.random() * 0.3;
        s.mesh.scaling.set(size, size * (3.4 + Math.random() * 1.6), size);
        s.mesh.setEnabled(true);
      }
    }
    for (const s of b.spikes) {
      if (s.t > 1) continue;
      s.t += dt;
      // Out of the ground and up, fast — gone high overhead (shrinking away as it goes).
      const h = s.mesh.scaling.y;
      const rise = ICICLE_RISE * s.t;
      s.mesh.position.set(s.at.x, s.at.y - h * 0.5 + rise, s.at.z);
      IceFx.of(this.scene).melt(s.mesh, Math.min(1, (0.36 - s.t) / 0.18));
      if (!s.hit && rise > h * 0.4) {
        s.hit = true;
        for (const e of this.host.enemies()) {
          if (e.isDead() || flatDist(e, s.at) > P.ice.ball.spikeRadius) continue;
          if (this.host.hit(e, b.damage) > 0) e.slow?.(0.4, 1);
        }
      }
      if (s.t > 0.36) {
        s.t = 9;
        s.mesh.setEnabled(false);
      }
    }
    if (b.t > B.seconds + 0.5) {
      b.t = -1;
      b.ring.setEnabled(false);
    }
  }

  // ======================= Wind =======================

  private trail: { ribbon: Mesh; mat: StandardMaterial; cuts: { mesh: Mesh; life: number }[]; t: number } | null = null;

  /** The dash from `from` to `to`: everyone along it (twice his width) cut, and a trail of wind left behind, little slashes through it, fading. */
  windDash(from: Vector3, to: Vector3, damage: number) {
    const D = P.wind.dash;
    if (!this.trail) {
      const ribbon = MeshBuilder.CreatePlane("wind-trail", { width: 1, height: 1 }, this.scene);
      const mat = sprite(this.scene, "wind-trail-mat", windTrailTexture(this.scene), true);
      ribbon.material = mat;
      // (A second sheet across the first, lying flat: seen from any side — behind him too — it's a streak, never a thin line.)
      const flat = MeshBuilder.CreatePlane("wind-trail-flat", { width: 1, height: 1 }, this.scene);
      flat.material = mat;
      flat.rotation.x = Math.PI / 2;
      flat.parent = ribbon;
      flat.isPickable = false;
      ribbon.parent = this.root;
      ribbon.isPickable = false;
      ribbon.setEnabled(false);
      const cutMat = sprite(this.scene, "wind-cut-mat", windCutTexture(this.scene), true);
      cutMat.alpha = 0.6;
      const cuts = Array.from({ length: 10 }, (_, i) => {
        const mesh = MeshBuilder.CreatePlane(`wind-cut-${i}`, { width: 2.4, height: 0.6 }, this.scene);
        mesh.material = cutMat;
        mesh.parent = this.root;
        mesh.isPickable = false;
        mesh.setEnabled(false);
        return { mesh, life: 0 };
      });
      this.trail = { ribbon, mat, cuts, t: 9 };
    }
    const tr = this.trail;
    const along = to.subtract(from);
    const length = Math.max(0.5, along.length());
    const mid = Vector3.Center(from, to);
    tr.ribbon.position.set(mid.x, mid.y + 1, mid.z);
    tr.ribbon.rotation.set(0, Math.atan2(along.x, along.z) + Math.PI / 2, 0);
    tr.ribbon.scaling.set(length, 1.8, 1);
    tr.ribbon.setEnabled(true);
    tr.t = 0;
    tr.cuts.forEach((c, i) => {
      const k = (i + Math.random()) / tr.cuts.length;
      const p = from.add(along.scale(k));
      c.mesh.position.set(p.x + (Math.random() - 0.5) * 1.2, p.y + 0.4 + Math.random() * 1.4, p.z + (Math.random() - 0.5) * 1.2);
      c.mesh.rotation.set(0, Math.atan2(along.x, along.z) + Math.PI / 2 + (Math.random() - 0.5), (Math.random() - 0.5) * 2.4);
      c.life = 0.15 + i * 0.03 + Math.random() * 0.2;
      c.mesh.setEnabled(true);
    });
    this.windWall(from, to, damage);
    // Everyone he passed through.
    for (const e of this.host.enemies()) {
      if (e.isDead()) continue;
      const p = bodyAt(e, to);
      const t = Math.max(0, Math.min(1, Vector3.Dot(new Vector3(p.x - from.x, 0, p.z - from.z), new Vector3(along.x, 0, along.z)) / (length * length)));
      const near = new Vector3(from.x + along.x * t, 0, from.z + along.z * t);
      if (Math.hypot(p.x - near.x, p.z - near.z) - bodyRadius(e) > D.halfWidth) continue;
      if (this.host.hit(e, damage) > 0) e.knockFlinch?.();
    }
  }

  /** Every wind wall left down (each lasts its time); and the one being laid. */
  private walls: NonNullable<ElementPowers["wall"]>[] = [];
  private wall: { strip: Mesh; sheet: Mesh; tex: DynamicTexture; mat: StandardMaterial; dust: ParticleSystem; from: Vector3; to: Vector3; t: number; tick: number; damage: number } | null = null;

  /** The wall of wind the dash leaves on the ground from `from` to `to`: churning, cutting all in it a while (`wall`), then gone. */
  private windWall(from: Vector3, to: Vector3, dashDamage: number) {
    const W = P.wind.wall;
    this.wall = this.walls.find((x) => x.t > 8) ?? null;
    if (!this.wall) {
      let mine: NonNullable<ElementPowers["wall"]> | null = null;
      const tex = windTrailTexture(this.scene);
      tex.wrapU = Texture.WRAP_ADDRESSMODE;
      const mat = sprite(this.scene, "wind-wall-mat", tex, true);
      // A low standing sheet of wind along the way, and its streaks over the ground.
      const sheet = MeshBuilder.CreatePlane("wind-wall", { width: 1, height: 1 }, this.scene);
      sheet.material = mat;
      sheet.parent = this.root;
      sheet.isPickable = false;
      const strip = MeshBuilder.CreatePlane("wind-wall-floor", { width: 1, height: 1 }, this.scene);
      strip.material = mat;
      strip.parent = this.root;
      strip.isPickable = false;
      const dust = this.particles("wind-wall-dust", 200, new Color4(0.85, 0.95, 1, 0.2), new Color4(0.75, 0.9, 1, 0.1), 0.4, 1, 0.3, 0.7);
      dust.startPositionFunction = (_m, pos) => {
        const w = mine!;
        const k = Math.random();
        const x = w.from.x + (w.to.x - w.from.x) * k + (Math.random() - 0.5) * W.halfWidth * 2;
        const z = w.from.z + (w.to.z - w.from.z) * k + (Math.random() - 0.5) * W.halfWidth * 2;
        pos.set(x, sampleGroundHeight(x, z) + Math.random() * W.height, z);
      };
      dust.direction1 = new Vector3(-2, 0.5, -2);
      dust.direction2 = new Vector3(2, 1.5, 2);
      this.wall = { strip, sheet, tex, mat, dust, from: new Vector3(), to: new Vector3(), t: 9, tick: 0, damage: 0 };
      mine = this.wall;
      this.walls.push(mine);
    }
    const w = this.wall;
    w.from.copyFrom(from);
    w.to.copyFrom(to);
    w.t = 0;
    w.tick = W.tick;
    w.damage = dashDamage * (W.damage / P.wind.dash.damage);
    const along = to.subtract(from);
    const length = Math.max(1, Math.hypot(along.x, along.z));
    const yaw = Math.atan2(along.x, along.z) + Math.PI / 2;
    const mid = Vector3.Center(from, to);
    const ground = sampleGroundHeight(mid.x, mid.z);
    w.sheet.position.set(mid.x, ground + W.height * 0.5, mid.z);
    w.sheet.rotation.set(0, yaw, 0);
    w.sheet.scaling.set(length, W.height, 1);
    w.strip.position.set(mid.x, ground + 0.1, mid.z);
    w.strip.rotation.set(Math.PI / 2, yaw, 0);
    w.strip.scaling.set(length, W.halfWidth * 2, 1);
    w.tex.uScale = Math.max(1, length / 6);
    w.sheet.setEnabled(true);
    w.strip.setEnabled(true);
    w.dust.emitRate = 60;
  }

  private updateWall(dt: number) {
    for (const w of this.walls) this.updateOneWall(w, dt);
  }

  private updateOneWall(w: NonNullable<ElementPowers["wall"]>, dt: number) {
    if (!w || w.t > 8) return;
    const W = P.wind.wall;
    w.t += dt;
    w.tex.uOffset -= dt * 1.8; // (the wind racing along it)
    w.mat.alpha = 0.34 * Math.min(1, w.t / 0.1) * Math.max(0, Math.min(1, (W.seconds - w.t) / 0.5));
    w.tick -= dt;
    if (w.tick <= 0 && w.t < W.seconds) {
      w.tick = W.tick;
      const ax = w.to.x - w.from.x;
      const az = w.to.z - w.from.z;
      const len2 = Math.max(1e-4, ax * ax + az * az);
      for (const e of this.host.enemies()) {
        if (e.isDead()) continue;
        const p = bodyAt(e, Vector3.Center(w.from, w.to));
        const k = Math.max(0, Math.min(1, ((p.x - w.from.x) * ax + (p.z - w.from.z) * az) / len2));
        if (Math.hypot(p.x - (w.from.x + ax * k), p.z - (w.from.z + az * k)) - bodyRadius(e) > W.halfWidth) continue;
        this.host.hit(e, w.damage);
      }
    }
    if (w.t >= W.seconds) {
      w.t = 9;
      w.sheet.setEnabled(false);
      w.strip.setEnabled(false);
      w.dust.emitRate = 0;
    }
  }

  private gatherWind: ParticleSystem | null = null;
  /** The dash gathering round him (`at`, his middle; null: done): wind drawn in about him, harder as it's nearly there (`k` 0..1). */
  windCharge(at: Vector3 | null, k = 0) {
    if (!at && !this.gatherWind) return;
    if (!this.gatherWind) {
      const ps = this.particles("wind-gather", 200, new Color4(0.95, 1, 1, 0.9), new Color4(0.8, 0.93, 1, 0.6), 0.12, 0.3, 0.2, 0.35);
      ps.emitter = new Vector3();
      ps.createSphereEmitter(2, 0);
      ps.minEmitPower = -7;
      ps.maxEmitPower = -4;
      this.gatherWind = ps;
    }
    if (at) (this.gatherWind.emitter as Vector3).copyFrom(at);
    this.gatherWind.emitRate = at ? 120 + 300 * k : 0;
  }

  private updateTrail(dt: number) {
    const tr = this.trail;
    if (!tr || tr.t > 1) return;
    tr.t += dt;
    tr.mat.alpha = Math.max(0, 1 - tr.t / 0.6) * 0.42;
    for (const c of tr.cuts) {
      if (c.life <= 0) continue;
      c.life -= dt;
      c.mesh.visibility = Math.max(0, Math.min(1, c.life / 0.15));
      if (c.life <= 0) c.mesh.setEnabled(false);
    }
    if (tr.t > 0.6) {
      tr.ribbon.setEnabled(false);
      tr.t = 9;
    }
  }

  private domain: {
    sphere: Mesh;
    mat: StandardMaterial;
    shell: Mesh;
    slashes: { mesh: Mesh; life: number; vel: Vector3 }[];
    gust: ParticleSystem;
    at: Vector3;
    t: number;
    tick: number;
    next: number;
    damage: number;
  } | null = null;

  /** A sphere of wind thrown out round him (`at`) — and in it, for a few seconds, slashes everywhere, cutting everything in it. */
  windDomain(at: Vector3, damage: number) {
    const W = P.wind.domain;
    if (!this.domain) {
      const sphere = MeshBuilder.CreateSphere("wind-domain", { diameter: 2, segments: 24 }, this.scene);
      const mat = glow(this.scene, "wind-domain-mat", new Color3(0.8, 0.95, 1), 0.12);
      mat.backFaceCulling = false;
      mat.disableDepthWrite = true;
      mat.opacityFresnelParameters = new FresnelParameters();
      mat.opacityFresnelParameters.leftColor = Color3.White();
      mat.opacityFresnelParameters.rightColor = new Color3(0.05, 0.05, 0.05);
      sphere.material = mat;
      sphere.parent = this.root;
      sphere.isPickable = false;
      sphere.setEnabled(false);
      const shell = MeshBuilder.CreateSphere("wind-domain-shell", { diameter: 2, segments: 20 }, this.scene);
      const shellMat = glow(this.scene, "wind-domain-shell-mat", new Color3(0.9, 1, 1), 0.22, windSwirlTexture(this.scene));
      shellMat.backFaceCulling = false;
      shellMat.disableDepthWrite = true;
      shell.material = shellMat;
      shell.parent = sphere;
      shell.scaling.setAll(0.97);
      shell.isPickable = false;
      const slashMat = sprite(this.scene, "wind-domain-slash-mat", windCutTexture(this.scene), true);
      slashMat.alpha = 0.72;
      // Air tearing round inside it: soft and barely seen, always moving.
      const gust = this.particles("wind-domain-gust", 160, new Color4(0.8, 0.93, 1, 0.16), new Color4(0.68, 0.88, 1, 0.08), 0.8, 2.2, 0.3, 0.65);
      gust.startPositionFunction = (_m, pos) => {
        const d = this.domain!;
        const a = Math.random() * Math.PI * 2;
        const r = (0.3 + 0.7 * Math.random()) * d.sphere.scaling.x;
        pos.set(d.at.x + Math.cos(a) * r, d.at.y + (Math.random() - 0.35) * r * 0.7, d.at.z + Math.sin(a) * r);
      };
      gust.startDirectionFunction = (_w, dir, particle) => {
        const d = this.domain!;
        dir.set(-(particle.position.z - d.at.z), 0.1, particle.position.x - d.at.x).normalize();
      };
      gust.minEmitPower = 14;
      gust.maxEmitPower = 26;
      const slashes = Array.from({ length: W.slashes }, (_, i) => {
        const mesh = MeshBuilder.CreatePlane(`wind-domain-slash-${i}`, { width: 1, height: 0.25 }, this.scene);
        mesh.material = slashMat;
        mesh.parent = this.root;
        mesh.isPickable = false;
        mesh.setEnabled(false);
        return { mesh, life: 0, vel: new Vector3() };
      });
      this.domain = { sphere, mat, shell, slashes, gust, at: new Vector3(), t: 9, tick: 0, next: 0, damage: 0 };
    }
    const d = this.domain;
    d.at.copyFrom(at); // (round him, wherever he is)
    d.t = 0;
    d.tick = 0;
    d.next = 0;
    d.damage = damage;
    d.sphere.position.copyFrom(d.at);
    d.sphere.setEnabled(true);
    d.gust.emitRate = 130;
    this.host.shake?.(0.12, 0.4);
  }

  private updateDomain(dt: number) {
    const d = this.domain;
    if (!d || d.t > 8) return;
    const W = P.wind.domain;
    d.t += dt;
    const grow = Math.min(1, d.t / W.grow);
    const r = W.radius * (1 - (1 - grow) * (1 - grow));
    const fade = Math.min(1, (W.seconds + 0.3 - d.t) / 0.3);
    d.sphere.scaling.setAll(Math.max(0.3, r));
    d.sphere.visibility = Math.max(0, fade);
    d.shell.rotation.y += dt * 9;
    d.shell.rotation.x += dt * 2.6;
    // The slashes: everywhere in it — in the air, on the ground — each a flick of light gone in a blink.
    if (d.t < W.seconds) {
      d.next -= dt;
      while (d.next <= 0) {
        d.next += 0.012;
        const s = d.slashes.find((x) => x.life <= 0) ?? d.slashes[Math.floor(Math.random() * d.slashes.length)];
        const a = Math.random() * Math.PI * 2;
        const rr = Math.sqrt(Math.random()) * r;
        const onGround = Math.random() < 0.3;
        const x = d.at.x + Math.cos(a) * rr;
        const z = d.at.z + Math.sin(a) * rr;
        const y = onGround ? sampleGroundHeight(x, z) + 0.08 : d.at.y + (Math.random() - 0.4) * r * 0.8;
        s.mesh.position.set(x, y, z);
        s.mesh.rotation.set(onGround ? Math.PI / 2 : Math.random() * Math.PI, Math.random() * Math.PI * 2, Math.random() * Math.PI);
        const len = 1.5 + Math.random() * 3.5;
        s.mesh.scaling.set(len, len * 0.6, 1);
        // (Flung along its own length — a cut racing across the sphere, not a flicker in place.)
        Vector3.TransformNormalToRef(Vector3.Right(), Matrix.RotationYawPitchRoll(s.mesh.rotation.y, s.mesh.rotation.x, s.mesh.rotation.z), s.vel);
        s.vel.scaleInPlace((Math.random() < 0.5 ? -1 : 1) * W.slashSpeed);
        if (onGround) s.vel.y = 0;
        s.life = 0.1 + Math.random() * 0.1;
        s.mesh.setEnabled(true);
      }
    }
    for (const s of d.slashes) {
      if (s.life <= 0) continue;
      s.life -= dt;
      s.mesh.position.addInPlace(s.vel.scale(dt));
      s.mesh.visibility = Math.max(0, s.life / 0.12);
      if (s.life <= 0) s.mesh.setEnabled(false);
    }
    d.tick -= dt;
    if (d.tick <= 0 && d.t < W.seconds) {
      d.tick = W.tick;
      for (const e of this.host.enemies()) {
        if (e.isDead() || flatDist(e, d.at) > r) continue;
        this.host.hit(e, d.damage);
      }
    }
    if (d.t >= W.seconds) d.gust.emitRate = 0;
    if (d.t > W.seconds + 0.3) {
      d.t = 9;
      d.sphere.setEnabled(false);
      for (const s of d.slashes) {
        s.life = 0;
        s.mesh.setEnabled(false);
      }
    }
  }

  // ======================= Grass =======================

  private stun: {
    sphere: Mesh;
    mat: StandardMaterial;
    leaves: ParticleSystem;
    ring: Mesh;
    ringMat: StandardMaterial;
    thorns: GroundBurst;
    ringFade: number;
    at: Vector3;
    t: number;
    damage: number;
    hit: Set<Combatant>;
  } | null = null;

  /** A burst of green force out from him (`at`), as the push: everyone it reaches hurt a little and stunned. */
  grassStun(at: Vector3, damage: number) {
    const G = P.grass.stun;
    if (!this.stun) {
      const sphere = MeshBuilder.CreateSphere("grass-stun", { diameter: 2, segments: 24 }, this.scene);
      const mat = glow(this.scene, "grass-stun-mat", new Color3(0.5, 1, 0.3), 0.55);
      mat.backFaceCulling = false;
      mat.disableDepthWrite = true;
      mat.emissiveFresnelParameters = new FresnelParameters();
      mat.emissiveFresnelParameters.leftColor = new Color3(0.85, 1, 0.7);
      mat.emissiveFresnelParameters.rightColor = new Color3(0.1, 0.3, 0.05);
      mat.opacityFresnelParameters = new FresnelParameters();
      mat.opacityFresnelParameters.leftColor = Color3.White();
      mat.opacityFresnelParameters.rightColor = new Color3(0.08, 0.08, 0.08);
      sphere.material = mat;
      sphere.parent = this.root;
      sphere.isPickable = false;
      sphere.setEnabled(false);
      const leaves = new ParticleSystem("grass-stun-leaves", 260, this.scene);
      leaves.particleTexture = leafTexture(this.scene);
      leaves.emitter = new Vector3();
      leaves.createSphereEmitter(1, 1);
      leaves.minEmitPower = 8;
      leaves.maxEmitPower = 16;
      leaves.minLifeTime = 0.4;
      leaves.maxLifeTime = 0.8;
      leaves.minSize = 0.3;
      leaves.maxSize = 0.7;
      leaves.minAngularSpeed = -9;
      leaves.maxAngularSpeed = 9;
      leaves.color1 = new Color4(1, 1, 1, 1);
      leaves.color2 = new Color4(0.85, 1, 0.8, 1);
      leaves.colorDead = new Color4(0.8, 1, 0.7, 0);
      leaves.blendMode = ParticleSystem.BLENDMODE_STANDARD;
      leaves.emitRate = 0;
      leaves.start();
      const ring = MeshBuilder.CreateDisc("grass-stun-ring", { radius: 1, tessellation: 56 }, this.scene);
      ring.rotation.x = Math.PI / 2;
      const ringMat = sprite(this.scene, "grass-stun-ring-mat", grassRingTexture(this.scene));
      ringMat.zOffset = -3;
      ring.material = ringMat;
      ring.parent = this.root;
      ring.isPickable = false;
      ring.setEnabled(false);
      // Thorns bursting up in its wake.
      const thornMat = new StandardMaterial("grass-thorn-mat", this.scene);
      thornMat.diffuseColor = new Color3(0.3, 0.58, 0.16);
      thornMat.emissiveColor = new Color3(0.09, 0.22, 0.05);
      thornMat.specularColor = new Color3(0.2, 0.3, 0.1);
      const thorn = MeshBuilder.CreateCylinder("grass-thorn", { height: 1, diameterTop: 0, diameterBottom: 1, tessellation: 5 }, this.scene);
      thorn.convertToFlatShadedMesh();
      thorn.material = thornMat;
      thorn.parent = this.root;
      thorn.setEnabled(false);
      const thorns = new GroundBurst((i) => thorn.clone(`grass-thorn-${i}`)!, 40, [0.16, 0.42], [0.9, 2.6], 1.1);
      this.stun = { sphere, mat, leaves, ring, ringMat, thorns, ringFade: 0, at: new Vector3(), t: 9, damage: 0, hit: new Set() };
    }
    const s = this.stun;
    s.at.copyFrom(at);
    s.t = 0;
    s.damage = damage;
    s.hit.clear();
    s.sphere.setEnabled(true);
    (s.leaves.emitter as Vector3).copyFrom(s.at);
    s.leaves.manualEmitCount = 200;
    s.ring.position.set(at.x, sampleGroundHeight(at.x, at.z, at.y) + 0.16, at.z);
    s.ring.setEnabled(true);
    s.thorns.start(at, G.radius);
    this.host.shake?.(0.12, 0.3);
  }

  private updateStun(dt: number) {
    const s = this.stun;
    if (!s) return;
    const G = P.grass.stun;
    s.thorns.update(dt, s.t > 1 ? G.radius : G.radius * (1 - (1 - Math.min(1, s.t / G.seconds)) ** 2));
    if (s.t > 1) {
      // (The trampled ring it leaves, fading a while after.)
      s.ringFade = Math.max(0, s.ringFade - dt / 0.8);
      s.ringMat.alpha = 0.85 * s.ringFade;
      if (s.ringFade <= 0) s.ring.setEnabled(false);
      return;
    }
    s.ringFade = 1;
    s.t += dt;
    const k = Math.min(1, s.t / G.seconds);
    const r = G.radius * (1 - (1 - k) * (1 - k));
    s.sphere.position.copyFrom(s.at);
    s.sphere.scaling.setAll(Math.max(0.5, r));
    s.mat.alpha = 0.34 * (1 - k);
    s.ring.scaling.set(Math.max(0.5, r), Math.max(0.5, r), 1);
    s.ringMat.alpha = 0.85;
    for (const e of this.host.enemies()) {
      if (e.isDead() || s.hit.has(e) || flatDist(e, s.at) > r) continue;
      s.hit.add(e);
      this.host.hit(e, s.damage);
      e.hold?.(G.stun, "stun");
      this.vine(e, G.stun);
    }
    if (k >= 1) {
      s.sphere.setEnabled(false);
      s.t = 9;
    }
  }

  /** Every tornado out (each goes on till it's spent — a new one never cuts the last short); and the one being set going. */
  private twisters: NonNullable<ElementPowers["twister"]>[] = [];
  private twister: {
    winds: Mesh[];
    root: TransformNode;
    spin: TransformNode;
    outer: Mesh;
    inner: Mesh;
    slashes: Mesh;
    leaves: ParticleSystem;
    burst: ParticleSystem;
    ring: Mesh;
    ringMat: StandardMaterial;
    at: Vector3;
    dir: Vector3;
    t: number;
    tick: number;
    damage: number;
    phase: "winds" | "storm" | "fading" | "gone";
    stuck: boolean;
    /** Till its next pull (s), and what's left of the pull under way (s). */
    pullIn: number;
    pulling: number;
  } | null = null;

  /**
   * Two winds flung forward from his hand (`from`, along `dir`) that come together into a great tornado of leaves, its point to the
   * ground — gliding slowly on, growing huge, till a wall stops it; hurting and slowing all in it every tick. Spent, it bursts: a blast
   * of wind out from it, hurting all round.
   */
  grassTornado(from: Vector3, dir: Vector3, damage: number) {
    this.twister = this.twisters.find((x) => x.phase === "gone") ?? null;
    if (!this.twister) {
      let mine: NonNullable<ElementPowers["twister"]> | null = null;
      const winds = [0, 1].map((i) => {
        const m = MeshBuilder.CreatePlane(`grass-wind-${i}`, { width: 2.4, height: 0.8 }, this.scene);
        m.material = sprite(this.scene, `grass-wind-mat-${i}`, slashTexture(this.scene, "rgba(190,255,90,0.85)"), true);
        m.billboardMode = Mesh.BILLBOARDMODE_Y;
        m.parent = this.root;
        m.isPickable = false;
        m.setEnabled(false);
        return m;
      });
      const root = new TransformNode("grass-twister", this.scene);
      root.parent = this.root;
      const spin = new TransformNode("grass-twister-spin", this.scene);
      spin.parent = root;
      const streaks = leafStormTexture(this.scene);
      const funnel = (name: string, colour: Color3, alpha: number, scale: number) => {
        // (Its point down at the ground, opening up and out above — a tornado.)
        const mesh = MeshBuilder.CreateCylinder(name, { height: 1, diameterTop: 1.6, diameterBottom: 0.45, tessellation: 28, subdivisions: 6, cap: Mesh.NO_CAP }, this.scene);
        const m = sprite(this.scene, `${name}-mat`, streaks);
        m.emissiveColor = colour.scale(0.25);
        m.alpha = alpha;
        softenFunnel(mesh);
        mesh.material = m;
        mesh.scaling.set(scale, 1, scale);
        mesh.position.y = 0.5;
        mesh.parent = spin;
        mesh.isPickable = false;
        return mesh;
      };
      const outer = funnel("grass-twister-outer", new Color3(0.8, 1, 0.35), 0.82, 1);
      const inner = funnel("grass-twister-inner", new Color3(0.45, 0.95, 0.2), 0.78, 0.6);
      // Grass and dust torn round in a ring at its foot.
      const foot = MeshBuilder.CreateDisc("grass-twister-foot", { radius: 0.62, tessellation: 40 }, this.scene);
      foot.rotation.x = Math.PI / 2;
      foot.position.y = 0.012;
      const footMat = sprite(this.scene, "grass-twister-foot-mat", grassRingTexture(this.scene));
      footMat.zOffset = -3;
      foot.material = footMat;
      foot.parent = spin;
      foot.isPickable = false;
      const slashes = new Mesh("grass-twister-slashes", this.scene);
      stormSlashes().applyToMesh(slashes);
      slashes.material = sprite(this.scene, "grass-twister-slashes-mat", slashTexture(this.scene, "rgba(190,255,90,0.85)"), true);
      slashes.position.y = 0.5;
      slashes.rotation.x = Math.PI; // (as its funnel: wide at the top)
      slashes.parent = spin;
      slashes.isPickable = false;
      const leaf = leafTexture(this.scene);
      const leaves = new ParticleSystem("grass-twister-leaves", 300, this.scene);
      leaves.particleTexture = leaf;
      leaves.emitter = new Vector3();
      leaves.startPositionFunction = (_m, pos) => {
        const tw = mine!;
        const w = tw.root.scaling.x;
        const y = Math.random();
        const r = (0.1 + 0.7 * y) * w * (0.8 + Math.random() * 0.5);
        const a = Math.random() * Math.PI * 2;
        pos.set(tw.root.position.x + Math.cos(a) * r, tw.root.position.y + y * tw.root.scaling.y, tw.root.position.z + Math.sin(a) * r);
      };
      leaves.direction1 = new Vector3(-1, 0.5, -1);
      leaves.direction2 = new Vector3(1, 1.5, 1);
      leaves.minEmitPower = 1;
      leaves.maxEmitPower = 3;
      leaves.minLifeTime = 0.3;
      leaves.maxLifeTime = 0.6;
      leaves.minSize = 0.4;
      leaves.maxSize = 0.9;
      leaves.minAngularSpeed = -10;
      leaves.maxAngularSpeed = 10;
      leaves.color1 = new Color4(1, 1, 1, 1);
      leaves.color2 = new Color4(0.85, 1, 0.8, 1);
      leaves.colorDead = new Color4(0.8, 1, 0.7, 0);
      leaves.blendMode = ParticleSystem.BLENDMODE_STANDARD;
      leaves.emitRate = 0;
      leaves.start();
      const burst = new ParticleSystem("grass-twister-burst", 300, this.scene);
      burst.particleTexture = leaf;
      burst.emitter = new Vector3();
      burst.createSphereEmitter(2, 1);
      burst.minEmitPower = 10;
      burst.maxEmitPower = 20;
      burst.gravity = new Vector3(0, -6, 0);
      burst.minLifeTime = 0.5;
      burst.maxLifeTime = 1;
      burst.minSize = 0.4;
      burst.maxSize = 0.9;
      burst.minAngularSpeed = -8;
      burst.maxAngularSpeed = 8;
      burst.color1 = new Color4(1, 1, 1, 1);
      burst.colorDead = new Color4(0.8, 1, 0.7, 0);
      burst.blendMode = ParticleSystem.BLENDMODE_STANDARD;
      burst.emitRate = 0;
      burst.start();
      const ring = MeshBuilder.CreateTorus("grass-twister-pop", { diameter: 2, thickness: 0.25, tessellation: 48 }, this.scene);
      const ringMat = glow(this.scene, "grass-twister-pop-mat", new Color3(0.75, 1, 0.5), 0.8);
      ring.material = ringMat;
      ring.parent = this.root;
      ring.isPickable = false;
      ring.setEnabled(false);
      root.setEnabled(false);
      this.twister = {
        winds,
        root,
        spin,
        outer,
        inner,
        slashes,
        leaves,
        burst,
        ring,
        ringMat,
        at: new Vector3(),
        dir: new Vector3(),
        t: 0,
        tick: 0,
        damage: 0,
        phase: "gone",
        stuck: false,
        pullIn: 0,
        pulling: 0,
      };
      mine = this.twister;
      this.twisters.push(mine);
    }
    const tw = this.twister;
    tw.at.set(from.x, sampleGroundHeight(from.x, from.z), from.z);
    tw.dir.set(dir.x, 0, dir.z).normalize();
    tw.t = 0;
    tw.tick = 0;
    tw.damage = damage;
    tw.stuck = false;
    tw.pullIn = P.grass.tornado.pullEvery;
    tw.pulling = 0;
    // (Straight out of his hand as a tornado — no winds first.)
    tw.at.addInPlace(tw.dir.scale(2.5));
    tw.phase = "storm";
    tw.root.setEnabled(true);
    tw.leaves.emitRate = 200;
    for (const w of tw.winds) w.setEnabled(false);
  }

  private cyclone: {
    outer: Mesh;
    inner: Mesh;
    outerMat: StandardMaterial;
    innerMat: StandardMaterial;
    leaves: ParticleSystem;
    at: Vector3;
    t: number;
    tick: number;
    pull: number;
    damage: number;
  } | null = null;

  /**
   * E: a great leaf cyclone where he cast it (`at`) — its eye there, a wall of whirling wind and leaves out to its radius, staying put:
   * everyone in it hurt every tick and dragged in towards its eye every moment, for a while.
   */
  grassCyclone(at: Vector3, damage: number) {
    const C = P.grass.cyclone;
    if (!this.cyclone) {
      const streaks = leafStormTexture(this.scene);
      const funnel = (name: string, colour: Color3, alpha: number) => {
        // (Narrower at the bottom, opening out above: a great funnel round him.)
        const mesh = MeshBuilder.CreateCylinder(name, { height: 1, diameterTop: 2, diameterBottom: 1.4, tessellation: 40, subdivisions: 6, cap: Mesh.NO_CAP }, this.scene);
        const m = sprite(this.scene, `${name}-mat`, streaks);
        m.emissiveColor = colour.scale(0.25);
        m.alpha = alpha;
        softenFunnel(mesh);
        mesh.material = m;
        mesh.parent = this.root;
        mesh.isPickable = false;
        mesh.setEnabled(false);
        return { mesh, m };
      };
      const outer = funnel("grass-cyclone-outer", new Color3(0.7, 1, 0.35), 0.5);
      const inner = funnel("grass-cyclone-inner", new Color3(0.4, 0.9, 0.2), 0.35);
      const leaves = new ParticleSystem("grass-cyclone-leaves", 900, this.scene);
      leaves.particleTexture = leafTexture(this.scene);
      leaves.emitter = new Vector3();
      // Leaves whirling round him: born anywhere in it, flung round the way it turns, rising a little.
      leaves.startPositionFunction = (_m, pos) => {
        const c = this.cyclone!;
        const a = Math.random() * Math.PI * 2;
        const r = (0.25 + 0.75 * Math.sqrt(Math.random())) * C.radius;
        pos.set(c.at.x + Math.cos(a) * r, c.at.y - 0.8 + Math.random() * C.height * (r / C.radius), c.at.z + Math.sin(a) * r);
      };
      leaves.startDirectionFunction = (_w, dir, particle) => {
        const c = this.cyclone!;
        const dx = particle.position.x - c.at.x;
        const dz = particle.position.z - c.at.z;
        dir.set(-dz, 0.15 * Math.hypot(dx, dz), dx).normalize();
      };
      leaves.minEmitPower = 9;
      leaves.maxEmitPower = 15;
      leaves.minLifeTime = 0.6;
      leaves.maxLifeTime = 1.1;
      leaves.minSize = 0.22;
      leaves.maxSize = 0.5;
      leaves.minAngularSpeed = -9;
      leaves.maxAngularSpeed = 9;
      leaves.color1 = new Color4(1, 1, 1, 1);
      leaves.color2 = new Color4(0.85, 1, 0.8, 1);
      leaves.colorDead = new Color4(0.8, 1, 0.7, 0);
      leaves.blendMode = ParticleSystem.BLENDMODE_STANDARD;
      leaves.emitRate = 0;
      leaves.start();
      this.cyclone = { outer: outer.mesh, inner: inner.mesh, outerMat: outer.m, innerMat: inner.m, leaves, at: new Vector3(), t: 99, tick: 0, pull: 0, damage: 0 };
    }
    const c = this.cyclone;
    c.at.copyFrom(at);
    c.t = 0;
    c.tick = 0;
    c.pull = 0;
    c.damage = damage;
    c.outer.setEnabled(true);
    c.inner.setEnabled(true);
    c.leaves.emitRate = 600;
    this.host.shake?.(0.15, 0.4);
  }

  private updateCyclone(dt: number) {
    const c = this.cyclone;
    const C = P.grass.cyclone;
    if (!c || c.t >= C.seconds + 0.5) return;
    c.t += dt;
    const grow = Math.min(1, c.t / 0.35);
    const fade = Math.max(0, Math.min(1, (C.seconds + 0.5 - c.t) / 0.5));
    const R = C.radius * (0.3 + 0.7 * grow);
    const ground = sampleGroundHeight(c.at.x, c.at.z);
    for (const [m, scale] of [
      [c.outer, 1],
      [c.inner, 0.82],
    ] as const) {
      m.position.set(c.at.x, ground + (C.height * scale) / 2, c.at.z);
      m.scaling.set(R * scale, C.height * scale, R * scale);
    }
    c.outer.rotation.y += dt * 3.5;
    c.inner.rotation.y += dt * 5;
    c.outerMat.alpha = 0.62 * fade;
    c.innerMat.alpha = 0.42 * fade;
    if (c.t >= C.seconds) {
      c.leaves.emitRate = 0;
      if (c.t >= C.seconds + 0.5) {
        c.outer.setEnabled(false);
        c.inner.setEnabled(false);
      }
      return;
    }
    // All in it: hurt every tick; drawn in towards him every moment.
    c.tick -= dt;
    const hurt = c.tick <= 0;
    if (hurt) c.tick = C.tick;
    c.pull -= dt;
    const pull = c.pull <= 0;
    if (pull) c.pull = C.pullEvery;
    if (!hurt && !pull) return;
    for (const e of this.host.enemies()) {
      if (e.isDead() || flatDist(e, c.at) > R) continue;
      if (hurt) this.host.hit(e, c.damage);
      if (pull) {
        const p = e.getPosition();
        const dx = c.at.x - p.x;
        const dz = c.at.z - p.z;
        const d = Math.hypot(dx, dz);
        if (d > 1.5) e.nudge?.((dx / d) * Math.min(C.pull, d - 1.5), (dz / d) * Math.min(C.pull, d - 1.5));
      }
    }
  }

  /** The vines round each foe the stun has rooted: wound up round it as it's caught, and unwound as it's let go. */
  private vines: { meshes: Mesh[]; leaves: Mesh; enemy: Combatant | null; left: number; t: number }[] = [];
  private vineMat: StandardMaterial | null = null;
  private vineLeafMat: StandardMaterial | null = null;

  /** A foe rooted for `seconds`: vines wind up round it from the ground, holding it there. */
  private vine(e: Combatant, seconds: number) {
    let v = this.vines.find((x) => x.enemy === e) ?? this.vines.find((x) => !x.enemy);
    if (!v) {
      if (!this.vineMat) {
        const m = new StandardMaterial("grass-vine-mat", this.scene);
        m.diffuseColor = new Color3(0.26, 0.46, 0.13);
        m.emissiveColor = new Color3(0.05, 0.11, 0.025);
        m.specularColor = new Color3(0.1, 0.15, 0.05);
        this.vineMat = m;
      }
      const i = this.vines.length;
      // Three vines, a helix each (unit round, unit tall — scaled to the foe), wobbling a little as they climb.
      const meshes = [0, 1, 2].map((j) => {
        const path: Vector3[] = [];
        const turns = 2.2 + j * 0.3;
        for (let k = 0; k <= 48; k++) {
          const f = k / 48;
          const a = (j / 3) * Math.PI * 2 + f * turns * Math.PI * 2 * (j % 2 ? -1 : 1);
          const r = 0.55 + 0.07 * Math.sin(f * 17 + j);
          path.push(new Vector3(Math.cos(a) * r, f * 1.9, Math.sin(a) * r));
        }
        // (Its real size, a foe of the usual build — only scaled evenly, so a vine stays round, not a flattened band.)
        const mesh = MeshBuilder.CreateTube(`grass-vine-${i}-${j}`, { path, radius: 0.045, tessellation: 6, cap: Mesh.CAP_END }, this.scene);
        mesh.material = this.vineMat;
        mesh.parent = this.root;
        mesh.isPickable = false;
        mesh.setEnabled(false);
        return mesh;
      });
      // And leaves sprouting along them, opening as they've wound up.
      const leaves = new Mesh(`grass-vine-${i}-leaves`, this.scene);
      vineLeaves().applyToMesh(leaves);
      this.vineLeafMat ??= (() => {
        const m = new StandardMaterial("grass-vine-leaf-mat", this.scene);
        m.diffuseTexture = leafTexture(this.scene);
        m.useAlphaFromDiffuseTexture = true;
        m.diffuseTexture.hasAlpha = true;
        m.transparencyMode = 1;
        m.emissiveColor = new Color3(0.12, 0.22, 0.06);
        m.specularColor = Color3.Black();
        m.backFaceCulling = false;
        return m;
      })();
      leaves.material = this.vineLeafMat;
      leaves.parent = this.root;
      leaves.isPickable = false;
      leaves.setEnabled(false);
      v = { meshes, leaves, enemy: null, left: 0, t: 0 };
      this.vines.push(v);
    }
    if (v.enemy !== e) v.t = 0;
    v.enemy = e;
    v.left = Math.max(v.left, seconds);
    for (const m of v.meshes) m.setEnabled(true);
  }

  private updateVines(dt: number) {
    for (const v of this.vines) {
      const e = v.enemy;
      if (!e) continue;
      v.t += dt;
      v.left -= dt;
      if (v.left <= 0 || e.isDead()) {
        v.enemy = null;
        for (const m of v.meshes) m.setEnabled(false);
        v.leaves.setEnabled(false);
        continue;
      }
      // Up round it fast as it's caught; back down as it's let go.
      const grown = Math.min(1, v.t / 0.3, v.left / 0.3);
      const p = e.getPosition();
      const size = e.sizeScale ?? 1;
      const round = (bodyRadius(e) * 0.9 + 0.1) / 0.55;
      for (const m of v.meshes) {
        m.position.set(p.x, p.y, p.z);
        m.scaling.set(round * size, size, round * size);
        const sub = m.subMeshes[0];
        const total = m.getTotalIndices();
        const ring = 5 * 6;
        sub.indexCount = Math.max(ring, Math.min(total, Math.round((total * grown) / ring) * ring));
      }
      const open = Math.max(0, (grown - 0.45) / 0.55);
      v.leaves.setEnabled(open > 0);
      v.leaves.position.set(p.x, p.y, p.z);
      v.leaves.scaling.set(round * size, size, round * size);
      v.leaves.visibility = 1;
      v.leaves.rotation.y = 0;
      const lsub = v.leaves.subMeshes[0];
      const ltotal = v.leaves.getTotalIndices();
      lsub.indexCount = Math.max(6, Math.round((ltotal * open) / 6) * 6);
    }
  }

  private updateTwister(dt: number) {
    for (const tw of this.twisters) this.updateOneTwister(tw, dt);
  }

  private updateOneTwister(tw: NonNullable<ElementPowers["twister"]>, dt: number) {
    if (!tw || tw.phase === "gone") return;
    const T = P.grass.tornado;
    tw.t += dt;
    const side = new Vector3(tw.dir.z, 0, -tw.dir.x);
    if (tw.phase === "winds") {
      // The two winds: out from his hand side by side, curling in to meet a few strides on.
      const k = Math.min(1, tw.t / 0.4);
      tw.winds.forEach((w, i) => {
        const off = (i ? 1 : -1) * 1.6 * Math.sin(k * Math.PI) * (1 - k * 0.6);
        const p = tw.at.add(tw.dir.scale(1 + k * 2.5)).add(side.scale(off));
        w.position.set(p.x, sampleGroundHeight(p.x, p.z) + 1.2, p.z);
        w.rotation.z = (i ? 1 : -1) * k * 2;
      });
      if (k >= 1) {
        for (const w of tw.winds) w.setEnabled(false);
        tw.at.addInPlace(tw.dir.scale(3.5));
        tw.phase = "storm";
        tw.t = 0;
        tw.root.setEnabled(true);
        tw.leaves.emitRate = 200;
      }
      return;
    }
    tw.outer.rotation.y += dt * 11;
    tw.inner.rotation.y -= dt * 16;
    tw.slashes.rotation.y += dt * 22;
    if (tw.phase === "fading") {
      const k = Math.min(1, tw.t / 0.3);
      tw.spin.scaling.set(1 + k * 0.6, 1 - k, 1 + k * 0.6);
      const r = tw.root.scaling.x * (0.6 + 2.2 * k);
      tw.ring.scaling.set(r, 1, r);
      tw.ringMat.alpha = 0.8 * (1 - k);
      if (k >= 1) {
        tw.phase = "gone";
        tw.root.setEnabled(false);
        tw.ring.setEnabled(false);
        tw.spin.scaling.setAll(1);
      }
      return;
    }
    // Gliding on (till a wall), growing wider and wider the whole time it goes.
    const g = Math.min(1, tw.t / T.seconds);
    const width = T.from + (T.to - T.from) * g;
    if (!tw.stuck) {
      const step = T.speed * dt;
      const wall = this.host.worldHit(new Vector3(tw.at.x, tw.at.y + 1.5, tw.at.z), tw.dir, step + width * 0.4);
      if (wall !== null) tw.stuck = true;
      else tw.at.addInPlace(tw.dir.scale(step));
      tw.at.y = sampleGroundHeight(tw.at.x, tw.at.z);
    }
    tw.root.position.copyFrom(tw.at);
    tw.root.scaling.set(width, width * 2, width);
    // Every few seconds it draws in everyone near it — lightly, a short pull toward its middle.
    tw.pullIn -= dt;
    if (tw.pullIn <= 0) {
      tw.pullIn = T.pullEvery;
      tw.pulling = 0.35;
    }
    if (tw.pulling > 0) {
      tw.pulling -= dt;
      for (const e of this.host.enemies()) {
        if (e.isDead()) continue;
        const p = e.getPosition();
        const dx = tw.at.x - p.x;
        const dz = tw.at.z - p.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.6 || d > width * 1.3) continue;
        const step = Math.min(d - 0.5, (T.pull / 0.35) * dt);
        e.nudge?.((dx / d) * step, (dz / d) * step);
      }
    }
    // All in it: hurt every tick, and held back a little.
    tw.tick -= dt;
    if (tw.tick <= 0) {
      tw.tick = T.tick;
      for (const e of this.host.enemies()) {
        if (e.isDead() || flatDist(e, tw.at) > width * 0.5) continue;
        this.host.hit(e, tw.damage);
        e.slow?.(T.slow, T.tick + 0.2);
      }
    }
    if (tw.t >= T.seconds) {
      // Spent: it bursts — a blast of wind out from it.
      tw.phase = "fading";
      tw.t = 0;
      tw.leaves.emitRate = 0;
      (tw.burst.emitter as Vector3).set(tw.at.x, tw.at.y + width * 0.6, tw.at.z);
      tw.burst.manualEmitCount = 220;
      tw.ring.position.set(tw.at.x, tw.at.y + 0.8, tw.at.z);
      tw.ring.setEnabled(true);
      for (const e of this.host.enemies()) {
        if (e.isDead() || flatDist(e, tw.at) > width * 1.2) continue;
        if (this.host.hit(e, tw.damage * T.pop * 3) > 0) e.knockFlinch?.();
      }
      this.host.shake?.(0.2, 0.35);
    }
  }

  // ======================= Shared =======================

  update(dt: number) {
    this.clock += dt;
    this.cage.update(dt);
    this.updateZap(dt);
    this.updateClouds(dt);
    this.updateNova(dt);
    this.updateIceBall(dt);
    this.updateTrail(dt);
    this.updateWall(dt);
    this.updateVines(dt);
    this.updateCyclone(dt);
    this.updateFrost(dt);
    this.updateEruption(dt);
    this.updateDomain(dt);
    this.updateStun(dt);
    this.updateTwister(dt);
  }

  /** Everything put away at once (a cutscene, death). */
  clear() {
    for (const w of this.walls) w.t = P.wind.wall.seconds;
    this.updateWall(0);
    this.windCharge(null);
    for (const v of this.vines) v.left = 0;
    for (const f of this.frosts) {
      f.left = 0;
      f.mesh.setEnabled(false);
    }
    if (this.eruption) {
      this.eruption.left = 0;
      this.eruption.mist.emitRate = 0;
      this.eruption.chips.emitRate = 0;
      for (const sp of this.eruption.spikes) {
        sp.t = 9;
        sp.mesh.setEnabled(false);
      }
    }
    if (this.cyclone) {
      this.cyclone.t = P.grass.cyclone.seconds + 1;
      this.cyclone.leaves.emitRate = 0;
      this.cyclone.outer.setEnabled(false);
      this.cyclone.inner.setEnabled(false);
    }
    this.updateVines(0);
    this.cage.clear();
    if (this.zap) {
      this.zap.on = false;
    }
    for (const c of this.clouds) {
      c.t = P.thunder.storm.stay;
      c.node.setEnabled(false);
      c.area.setEnabled(false);
    }
    if (this.nova) {
      this.nova.t = 99;
      this.nova.ring.setEnabled(false);
      this.nova.crystals.clear();
    }
    this.updateNova(0);
    for (const b of this.iceBalls) {
      b.flying = false;
      b.ball.setEnabled(false);
      b.trail.emitRate = 0;
      b.t = 99;
    }
    this.updateIceBall(0);
    if (this.trail) this.trail.t = 0.7;
    this.updateTrail(0);
    if (this.domain) this.domain.t = 99;
    if (this.domain) {
      this.domain.gust.emitRate = 0;
      this.domain.sphere.setEnabled(false);
      for (const s of this.domain.slashes) s.mesh.setEnabled(false);
    }
    if (this.stun) {
      this.stun.t = 9;
      this.stun.ringFade = 0;
      this.stun.sphere.setEnabled(false);
      this.stun.thorns.clear();
    }
    this.updateStun(0);
    for (const tw of this.twisters) {
      tw.phase = "gone";
      tw.root.setEnabled(false);
      tw.ring.setEnabled(false);
      tw.leaves.emitRate = 0;
      for (const w of tw.winds) w.setEnabled(false);
    }
  }

  dispose() {
    this.root.dispose(false, true);
    this.dot.dispose();
  }

  private particles(name: string, capacity: number, a: Color4, b: Color4, minSize: number, maxSize: number, minLife: number, maxLife: number): ParticleSystem {
    const ps = new ParticleSystem(name, capacity, this.scene);
    ps.particleTexture = this.dot;
    ps.emitter = new Vector3();
    ps.color1 = a;
    ps.color2 = b;
    ps.colorDead = new Color4(b.r, b.g, b.b, 0);
    ps.minSize = minSize;
    ps.maxSize = maxSize;
    ps.minLifeTime = minLife;
    ps.maxLifeTime = maxLife;
    ps.direction1 = new Vector3(-0.5, 1, -0.5);
    ps.direction2 = new Vector3(0.5, 1.5, 0.5);
    ps.blendMode = ParticleSystem.BLENDMODE_ADD;
    ps.emitRate = 0;
    ps.start();
    return ps;
  }
}

/**
 * The frozen floor (the user's picture): pale blue ice, cloudy patches of white frost and bluer clear ice over it, scored all over with
 * fine scratches every way, its edge ragged — fading out round its rim.
 */
function frostTexture(scene: Scene): DynamicTexture {
  return painted(scene, "ice-frost-tex", 512, 512, (ctx) => {
    const c = 256;
    // The ice, fading out at a ragged rim.
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i <= 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      const r = 236 + (Math.random() - 0.5) * 30;
      if (i === 0) ctx.moveTo(c + Math.cos(a) * r, c + Math.sin(a) * r);
      else ctx.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.clip();
    const base = ctx.createRadialGradient(c, c, 0, c, c, 256);
    base.addColorStop(0, "rgba(150,188,238,0.92)");
    base.addColorStop(0.7, "rgba(104,146,214,0.8)");
    base.addColorStop(1, "rgba(80,120,200,0)");
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 512, 512);
    // Patches: white frost and bluer clear ice, cloudy, uneven.
    for (let i = 0; i < 70; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const r = 20 + Math.random() * 70;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      const white = Math.random() < 0.55;
      g.addColorStop(0, white ? "rgba(225,238,255,0.4)" : "rgba(62,100,176,0.45)");
      g.addColorStop(1, "rgba(200,220,245,0)");
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // Scratches, every way: long faint ones and short bright ones.
    for (let i = 0; i < 900; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const a = Math.random() * Math.PI;
      const len = Math.random() < 0.2 ? 60 + Math.random() * 160 : 8 + Math.random() * 40;
      ctx.strokeStyle = `rgba(255,255,255,${0.15 + Math.random() * 0.45})`;
      ctx.lineWidth = Math.random() < 0.85 ? 0.6 : 1.2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
      ctx.stroke();
    }
    // Frost needles sprung up all over it, bright (the ice's own look — see IceFx).
    paintNeedles(ctx, c, c, 238, 1700);
    ctx.restore();
  });
}

/** Leaves along the vines (unit round, unit tall, as they are): little leaves standing off the helixes, in order up them. */
function vineLeaves(): VertexData {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const normals: number[] = [];
  const count = 22;
  for (let k = 0; k < count; k++) {
    const f = (k + 0.5) / count;
    const a = k * 2.4;
    const r = 0.58;
    const cx = Math.cos(a) * r;
    const cz = Math.sin(a) * r;
    const y = f * 1.85;
    const size = 0.17 + ((k * 7) % 5) * 0.022;
    const ox = Math.cos(a);
    const oz = Math.sin(a);
    const tx = -oz;
    const tz = ox;
    const base = positions.length / 3;
    // (Tilted out from the vine, tip up.)
    for (const [u, v] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]) {
      const side = (u - 0.5) * size;
      const out = v * size * 1.25;
      positions.push(cx + tx * side + ox * out * 0.7, y + out * 0.7, cz + tz * side + oz * out * 0.7);
      uvs.push(u, v);
      normals.push(ox, 0.5, oz);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const data = new VertexData();
  data.positions = positions;
  data.uvs = uvs;
  data.normals = normals;
  data.indices = indices;
  return data;
}

/** Grass flattened and thrown outward in a ring: blades and dust, dark and pale, thickest at its rim. */
function grassRingTexture(scene: Scene): DynamicTexture {
  return painted(scene, "grass-ring-tex", 256, 256, (ctx) => {
    const c = 128;
    const g = ctx.createRadialGradient(c, c, 30, c, c, 126);
    g.addColorStop(0, "rgba(60,110,30,0)");
    g.addColorStop(0.72, "rgba(70,125,35,0.22)");
    g.addColorStop(0.9, "rgba(120,180,60,0.5)");
    g.addColorStop(1, "rgba(120,180,60,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    ctx.lineCap = "round";
    for (let i = 0; i < 300; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 40 + Math.sqrt(Math.random()) * 82;
      const len = 5 + Math.random() * 15;
      const twist = 0.5 + Math.random() * 0.5;
      const pale = Math.random() < 0.3;
      ctx.strokeStyle = pale
        ? `rgba(190,235,110,${(0.25 + Math.random() * 0.55).toFixed(3)})`
        : `rgba(${40 + Math.floor(Math.random() * 45)},${100 + Math.floor(Math.random() * 60)},${25 + Math.floor(Math.random() * 25)},${(0.3 + Math.random() * 0.6).toFixed(3)})`;
      ctx.lineWidth = 0.8 + Math.random() * 1.7;
      ctx.beginPath();
      ctx.moveTo(c + Math.cos(a) * r, c + Math.sin(a) * r);
      ctx.lineTo(c + Math.cos(a + twist * (len / r)) * (r + len * 0.6), c + Math.sin(a + twist * (len / r)) * (r + len * 0.6));
      ctx.stroke();
    }
  });
}

/** A thunder cloud's puff: dark grey-blue, soft-edged, billowing. */
function cloudTexture(scene: Scene): DynamicTexture {
  return painted(scene, "thunder-cloud-tex", 128, 128, (ctx) => {
    for (let i = 0; i < 22; i++) {
      const x = 64 + (Math.random() - 0.5) * 60;
      const y = 64 + (Math.random() - 0.5) * 40;
      const r = 16 + Math.random() * 26;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      const v = 30 + Math.floor(Math.random() * 30);
      g.addColorStop(0, `rgba(${v},${v + 4},${v + 14},0.75)`);
      g.addColorStop(1, `rgba(${v},${v + 4},${v + 14},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
    }
  });
}

/** The ice ball's circle: frost — a bright ring at its edge, needles of white over a pale blue inside. */
function frostRingTexture(scene: Scene): DynamicTexture {
  return painted(scene, "ice-ring-tex", 256, 256, (ctx) => {
    const c = 128;
    const g = ctx.createRadialGradient(c, c, 0, c, c, 128);
    g.addColorStop(0, "rgba(170,220,255,0.25)");
    g.addColorStop(0.88, "rgba(190,230,255,0.4)");
    g.addColorStop(0.95, "rgba(240,250,255,0.95)");
    g.addColorStop(1, "rgba(220,240,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    paintNeedles(ctx, c, c, 120, 420);
  });
}

/** The dash's trail (along it: u): streaks of white wind, thinning out to its ends. */
function windTrailTexture(scene: Scene): DynamicTexture {
  return painted(scene, "wind-trail-tex", 512, 128, (ctx) => {
    ctx.lineCap = "round";
    for (let i = 0; i < 40; i++) {
      const y = 64 + (Math.random() - 0.5) * 90;
      const x0 = Math.random() * 200;
      const len = 150 + Math.random() * 300;
      const g = ctx.createLinearGradient(x0, 0, x0 + len, 0);
      g.addColorStop(0, "rgba(230,250,255,0)");
      g.addColorStop(0.5, "rgba(230,250,255,0.75)");
      g.addColorStop(1, "rgba(230,250,255,0)");
      ctx.strokeStyle = g;
      ctx.lineWidth = 1 + Math.random() * 4;
      ctx.beginPath();
      ctx.moveTo(x0, y);
      ctx.lineTo(x0 + len, y + (Math.random() - 0.5) * 10);
      ctx.stroke();
    }
  });
}
