// src/babylon/combat/MagicPowers.ts
// Clipper's own magic (content/magic): what each element's spell does and looks like, the ground it'll cover shown before it goes
// (as the staffs show theirs), and his hands alight with it while it's taken up. Every spell hurts everyone in an area, and every
// cast sends a faint shock through the air at his hand (see shockwave):
//  - fire: one great ball of fire, near as quick as a bullet, straight down its lane — bursting on what it meets (and setting alight);
//  - ice: a nailgun's stream of tiny ice spikes, swept from the fan's left edge to its right, insanely fast (each slowing);
//  - wind: a great blade of wind, spinning as it flies, cutting through everyone it passes;
//  - lightning: a huge beam straight ahead, a bolt winding round it — everyone in its path;
//  - grass: a twisting storm of leaves, its point toward the foe, growing as it goes, cutting everyone it passes;
//  - kush: a slow orb of light green spirit lightning, through everyone it passes (see KushPowers — teleporting to it, time, the dome);
//  - haze: telekinesis, its own way (see the Haze section and content/magic's HAZE_MAGIC): Banshō Ten'in and Shinra Tensei, riding
//    the air, and a beam of every element.
// PlayerController says when (the charge, the cast); the hits go through the host. Built lazily, element by element: only the one
// Clipper has is ever made.

import { heavyBlow } from "./strikeSignal";
import {
  Color3,
  Color4,
  DynamicTexture,
  FresnelParameters,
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
import { ElementBursts } from "./ElementBursts";
import { FirePowers } from "./FirePowers";
import { ElementPowers } from "./ElementPowers";
import { KushPowers } from "./KushPowers";
import { HazeMistFx } from "./HazeMistFx";
import { MagicAuraFx } from "./MagicAuraFx";
import { sampleGroundHeight } from "../world/TerrainBuilder";
import { BoltFx } from "./BoltFx";
import { FireFx } from "./FireFx";
import { IceFx } from "./IceFx";
import { FIRE_POWER, HAZE_MAGIC, KUSH_POWER, MAGIC_ELEMENTS, type MagicElement } from "../../content/magic";

export interface MagicHost {
  scene: Scene;
  enemies(): Combatant[];
  /** Deals `damage` to `target` (one blow of its own); what it actually took. */
  hit(target: Combatant, damage: number): number;
  /** How far along a ray the world (anything solid) stops it, if it does within `length`. */
  worldHit(origin: Vector3, direction: Vector3, length: number): number | null;
  /** Everything enemies have thrown within `radius` of `at`: dissolved (the Haze push). */
  dissolveProjectiles?(at: Vector3, radius: number): void;
  /** Everything enemies have thrown within `radius` of `at`: stopped in the air for `seconds` (Kush's time stop). */
  freezeProjectiles?(at: Vector3, radius: number, seconds: number): void;
  /** Everything enemies have thrown within `radius` of `at`: back the way it came (his lightning cage) — `hit`: what it does to a foe it meets; `each`: where each turned. True if any did. */
  deflectProjectiles?(at: Vector3, radius: number, hit: (e: Combatant, damage: number) => void, each?: (at: Vector3) => void): boolean;
  /** One blow of his magic, as it is now. */
  blow?(): number;
  /** The view jolted — a heavy spell going, a blast near — `strength` (m), fading out over `seconds`. */
  shake?(strength: number, seconds: number): void;
}

/** Where on a foe a spell aims and hits (its chest), and how wide it is to hit. */
const BODY_HEIGHT = 1.0;
const chest = (e: Combatant, at?: Vector3, dir?: Vector3) => {
  const p = at ? bodyAt(e, at, dir) : e.getPosition();
  return new Vector3(p.x, p.y + BODY_HEIGHT * (e.sizeScale ?? 1), p.z);
};
const bodyRadius = (e: Combatant) => (e.bodyRadius ?? 0.5) * (e.sizeScale ?? 1);

/** Each spell's reach and size (m), its speed (m/s), and its blow (× one blow's base damage). */
// (A blizzard: a torrent of freezing wind through the whole fan for ICE.storm seconds — its blow on all in it, ICE.stormDamage — and
// sharp icicles burst out through it every way, up and down too (ICE.pitch, radians): each its own small blow, ICE.damage.)
const ICE = { speed: 90, range: 24, count: 40, half: 0.3, pitch: [-0.1, 0.28], damage: 0.8, storm: 0.8, stormDamage: 4 };
// (A quick series of WIND.series cuts, WIND.gap (s) apart — each its own blow; drawn WIND.look × as made.)
// (The attack: a wind barrier before him for `barrier` s, loosing a slash every `gap` s somewhere across a cone `cone` rad either side.)
const WIND = { speed: 44, range: 50, width: 3.8, damage: 1.8, spin: 16, look: 1.3, barrier: 2, gap: 0.1, cone: 0.57, pool: 26, slash: 0.3 };
// (`slash`: each of the barrier's slashes is this share of the blow — twenty-odd go out, any foe in the cone takes several.)
// (Not stronger — but its beam far broader.)
export const BEAM = { range: 60, width: 1.6, seconds: 0.3, damage: 2.2, core: 0.6 };
/** After its blow the lightning beam dissolves over this long (s): thinning, fading, its bolts dying away — not gone in a blink. */
const BEAM_DISSOLVE = 0.18;
// (Growing fast at first — most of its size within the first third of its way — to a great tornado at its end.)
const GRASS = { speed: 36, range: 26, width: 1.2, length: 2.9, grow: 1.2, damage: 7 };
/** A cast's shock in the air: how long its rings last (s), how far out they go (×), how bright they start, how dark (× its colour). */
const WAVE = { seconds: 0.22, stagger: 0.035, reach: 3.2, alpha: 0.3, shade: 0.55 };
/** The ground marker: rows down a lane or fan, and across it (where — ×half its width, or its angle — and how bright). */
const MARK_ROWS = 30;
const MARK_ACROSS: [number, number][] = [
  [-1.12, 0],
  [-1, 1],
  [-0.8, 0.5],
  [-0.3, 0.32],
  [0.3, 0.32],
  [0.8, 0.5],
  [1, 1],
  [1.12, 0],
];
const MARK_RING = 40;
/** How high over the ground (m) the balls and spikes fly — following it, so they go the length of their marker. */
const FLIGHT_HEIGHT = 1.3;

/** The marker on the ground for what a spell will cover: a lane (and the circle where it ends), a fan, or a circle. */
type Mark = { kind: "lane"; length: number; width: number; endWidth: number; end?: number } | { kind: "fan"; length: number; half: number } | { kind: "circle"; radius: number };

function markOf(element: MagicElement): Mark {
  switch (element) {
    case "fire":
      return { kind: "lane", length: FIRE_POWER.ball.range, width: FIRE_POWER.ball.size * 2, endWidth: FIRE_POWER.ball.size * 2, end: FIRE_POWER.ball.blast };
    case "ice":
      return { kind: "fan", length: ICE.range, half: ICE.half };
    case "wind":
      return { kind: "lane", length: WIND.range, width: WIND.width * 1.6, endWidth: WIND.width * 2.1 };
    case "lightning":
      return { kind: "lane", length: BEAM.range, width: BEAM.width, endWidth: BEAM.width };
    case "grass":
      return { kind: "lane", length: GRASS.range, width: GRASS.width, endWidth: GRASS.width * (1 + GRASS.grow) };
    case "kush":
      return { kind: "lane", length: KUSH_POWER.orb.range, width: KUSH_POWER.orb.radius * 2, endWidth: KUSH_POWER.orb.radius * 2 };
    case "haze":
      return { kind: "circle", radius: HAZE_MAGIC.pull.radius };
  }
}

interface Blade {
  root: TransformNode;
  mesh: Mesh;
  /** The single cut (the other look — `mesh` is the crossed pair); one or the other shown. */
  single: Mesh;
  /** The streaks of air it drags behind it. */
  wake: Mesh;
  trail: ParticleSystem;
  live: boolean;
  at: Vector3;
  dir: Vector3;
  travelled: number;
  damage: number;
  hit: Set<Combatant>;
}
export class MagicPowers {
  private scene: Scene;
  private root: TransformNode;
  private dot: DynamicTexture;
  private bursts: ElementBursts;
  private clock = 0;
  // The ground marker: one mesh per shape (lane, fan, circle), redrawn over the ground each frame it's shown.
  private markMat: StandardMaterial;
  private grid: Mesh;
  private gridPos = new Float32Array(MARK_ROWS * MARK_ACROSS.length * 3);
  private gridCol = new Float32Array(MARK_ROWS * MARK_ACROSS.length * 4);
  private laneEnd: Mesh;
  private circle: Mesh;
  // The hands.
  private handFx: ParticleSystem[] = [];
  private handGlow: Mesh[] = [];
  private handsKind: "ice" | "fire" | "plain" = "plain";
  private handElement: MagicElement | null = null;
  // Each element's pieces, made when first wanted.
  private waves: { mesh: Mesh; age: number; delay: number; size: number }[] = [];
  private blades: Blade[] = [];

  constructor(private host: MagicHost) {
    this.scene = host.scene;
    this.root = new TransformNode("magic-powers", this.scene);
    this.dot = softDot(this.scene);
    this.bursts = new ElementBursts(this.scene);
    this.markMat = glow(this.scene, "magic-mark", Color3.White(), 1);
    this.markMat.disableDepthWrite = true;
    this.markMat.zOffset = -4;
    this.markMat.backFaceCulling = false;
    const updatable = (name: string, positions: number, indices: number[]) => {
      const mesh = new Mesh(name, this.scene);
      const data = new VertexData();
      data.positions = new Float32Array(positions * 3);
      data.colors = new Float32Array(positions * 4);
      data.indices = indices;
      data.applyToMesh(mesh, true);
      mesh.material = this.markMat;
      mesh.hasVertexAlpha = true;
      mesh.isPickable = false;
      mesh.alwaysSelectAsActiveMesh = true;
      mesh.parent = this.root;
      mesh.setEnabled(false);
      return mesh;
    };
    // A lane or a fan: rows down it, MARK_ACROSS across. A circle (and a lane's end): its middle, its rim, a feathered ring outside.
    const cols = MARK_ACROSS.length;
    const gridIdx: number[] = [];
    for (let i = 0; i < MARK_ROWS - 1; i++)
      for (let k = 0; k < cols - 1; k++) {
        const a = i * cols + k;
        gridIdx.push(a, a + cols, a + 1, a + 1, a + cols, a + cols + 1);
      }
    this.grid = updatable("magic-mark-grid", MARK_ROWS * cols, gridIdx);
    const n = MARK_RING;
    const ringIdx: number[] = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      ringIdx.push(0, 1 + i, 1 + j, 1 + i, 1 + n + i, 1 + j, 1 + j, 1 + n + i, 1 + n + j);
    }
    this.circle = updatable("magic-mark-circle", 1 + n * 2, ringIdx);
    this.laneEnd = updatable("magic-mark-end", 1 + n * 2, ringIdx);
  }

  // ---------- The marker ----------

  /**
   * Shows the ground `element`'s spell will cover, cast from `from` along `dir` (flat) — or hides it (null). `charge` 0..1 brightens
   * it as the spell gathers. Shaped as the spell goes: a lane as wide as what flies down it (widening where it grows as it goes), a
   * fan for the ice's burst, a circle where the fireball bursts — soft-edged, brightest at its rims, with a shimmer running out along
   * it the way the spell will go.
   */
  aim(element: MagicElement | null, from: Vector3 | null, dir: Vector3 | null, charge = 0) {
    for (const m of [this.grid, this.laneEnd, this.circle]) m.setEnabled(false);
    if (!element || !from || !dir) return;
    const color = MAGIC_ELEMENTS[element].rgb;
    this.markMat.emissiveColor.set(color[0], color[1], color[2]);
    const alpha = 0.2 + 0.35 * charge;
    const flat = new Vector3(dir.x, 0, dir.z).normalize();
    // Haze: round him (the pull's reach, or the push's once it's gathered) — or the beam's lane, as wide as it's grown.
    if (element === "haze") {
      const m = this.hazeMark;
      if (m.kind === "beam") {
        const length = Math.max(2, this.host.worldHit(from.add(new Vector3(0, 1.3, 0)), flat, HAZE_MAGIC.beam.range) ?? HAZE_MAGIC.beam.range);
        this.drawGrid(from, flat, length, alpha, (_t, u) => m.size * 0.5 * u, null);
        // (Only while it gathers — always there, a great circle round him filled the whole view with colour.)
      } else if (charge > 0) this.drawCircle(this.circle, from, m.kind === "push" ? HAZE_MAGIC.push.radius : HAZE_MAGIC.pull.radius, 0.1 + 0.35 * charge);
      return;
    }
    const mark = markOf(element);
    // (Shortened where a wall or rock stops it.)
    const wall = this.host.worldHit(from.add(new Vector3(0, 0.3, 0)), flat, mark.kind === "circle" ? HAZE_MAGIC.pull.radius : mark.length);
    if (mark.kind === "lane") {
      const length = Math.max(2, wall ?? mark.length);
      const end = mark.width + (mark.endWidth - mark.width) * (length / mark.length);
      this.drawGrid(from, flat, length, alpha, (t, u) => (mark.width + (end - mark.width) * t) * 0.5 * u, null);
      if (mark.end) this.drawCircle(this.laneEnd, from.add(flat.scale(length)), mark.end, alpha);
    } else if (mark.kind === "fan") this.drawGrid(from, flat, Math.max(2, wall ?? mark.length), alpha, null, mark.half);
    else this.drawCircle(this.circle, from, mark.radius, alpha);
  }

  /**
   * The lane or the fan: rows down its length, MARK_ACROSS across — `across(t, u)` how far to the side a lane's point is (t 0..1 down
   * it, u -1..1 across), or a fan's `half` angle. Soft at its edges, brighter at its rims, a shimmer running out along it.
   */
  private drawGrid(from: Vector3, dir: Vector3, length: number, alpha: number, across: ((t: number, u: number) => number) | null, half: number | null) {
    const rows = MARK_ROWS;
    const cols = MARK_ACROSS.length;
    const pos = this.gridPos;
    const col = this.gridCol;
    const side = new Vector3(dir.z, 0, -dir.x);
    const yaw = Math.atan2(dir.x, dir.z);
    for (let i = 0; i < rows; i++) {
      const t = i / (rows - 1);
      // (In softly from his feet; the shimmer: a brighter band running out along it, over and over.)
      const fadeIn = Math.min(1, t / 0.06);
      const shimmer = 0.75 + 0.35 * Math.max(0, Math.sin((t * length - this.clock * 14) * 0.45)) ** 6;
      for (let k = 0; k < cols; k++) {
        const [u, a] = MARK_ACROSS[k];
        let x: number;
        let z: number;
        if (half !== null) {
          const ang = yaw + u * half;
          const d = t * length * (Math.abs(u) > 1 ? 1 + 0.03 * (Math.abs(u) - 1) : 1);
          x = from.x + Math.sin(ang) * d;
          z = from.z + Math.cos(ang) * d;
        } else {
          const off = across!(t, u);
          x = from.x + dir.x * length * t + side.x * off;
          z = from.z + dir.z * length * t + side.z * off;
        }
        // (A fan's far edge soft too.)
        const tip = half !== null ? Math.min(1, (1 - t) / 0.08) * 0.5 + 0.5 : Math.min(1, (1 - t) / 0.04);
        pos[(i * cols + k) * 3] = x;
        pos[(i * cols + k) * 3 + 1] = sampleGroundHeight(x, z) + 0.08;
        pos[(i * cols + k) * 3 + 2] = z;
        col.set([1, 1, 1, alpha * a * fadeIn * tip * shimmer], (i * cols + k) * 4);
      }
    }
    this.setMark(this.grid, pos, col);
  }

  /** A circle: soft in its middle, a bright rim, feathered out past it. */
  private drawCircle(mesh: Mesh, at: Vector3, radius: number, alpha: number) {
    const n = MARK_RING;
    const pos = new Float32Array((1 + n * 2) * 3);
    const col = new Float32Array((1 + n * 2) * 4);
    pos.set([at.x, sampleGroundHeight(at.x, at.z) + 0.09, at.z], 0);
    col.set([1, 1, 1, alpha * 0.35], 0);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      for (const [ring, r, k] of [
        [0, radius, 1.4],
        [1, radius * 1.12, 0],
      ] as const) {
        const x = at.x + Math.sin(a) * r;
        const z = at.z + Math.cos(a) * r;
        pos.set([x, sampleGroundHeight(x, z) + 0.09, z], (1 + ring * n + i) * 3);
        col.set([1, 1, 1, Math.min(1, alpha * k)], (1 + ring * n + i) * 4);
      }
    }
    this.setMark(mesh, pos, col);
  }

  private setMark(mesh: Mesh, pos: Float32Array, col: Float32Array) {
    mesh.updateVerticesData(VertexBuffer.PositionKind, pos);
    mesh.updateVerticesData(VertexBuffer.ColorKind, col);
    mesh.setEnabled(true);
  }

  // ---------- The hands ----------

  /** His hands alight with `element` (null: out), at the two hands' places this frame. */
  private handsSince = 0;

  hands(element: MagicElement | null, left: Vector3 | null, right: Vector3 | null) {
    if (element !== this.handElement) {
      this.handElement = element;
      this.handsSince = this.clock;
      if (element) this.dressHands(element);
      for (const ps of this.handFx) {
        if (element) ps.start();
        else ps.stop();
      }
    }
    [left, right].forEach((at, i) => {
      const glowMesh = this.handGlow[i];
      if (!glowMesh) return;
      const on = !!element && !!at;
      glowMesh.setEnabled(on);
      if (on) {
        glowMesh.position.copyFrom(at!);
        // (Swelling in as the magic's taken up, not popping on.)
        const grown = Math.min(1, (this.clock - this.handsSince) / 0.3);
        glowMesh.scaling.setAll((0.55 + Math.sin(this.clock * 9 + i) * 0.06) * (1 - Math.pow(1 - grown, 3)));
        (this.handFx[i].emitter as Vector3).copyFrom(at!);
      }
    });
    if (element === "lightning") this.handBolts([left, right]);
  }

  private nextHandBolt = 0;
  /** Lightning in his hands: arcs jumping about each fist — and now and then one down from it to the ground, crackling where it strikes. */
  private handBolts(hands: (Vector3 | null)[]) {
    if (this.clock < this.nextHandBolt) return;
    this.nextHandBolt = this.clock + 0.05 + Math.random() * 0.09;
    const at = hands[Math.random() < 0.5 ? 0 : 1] ?? hands[0] ?? hands[1];
    if (!at) return;
    const fx = BoltFx.of(this.scene);
    const near = () => at.add(new Vector3((Math.random() - 0.5) * 0.55, (Math.random() - 0.5) * 0.55, (Math.random() - 0.5) * 0.55));
    fx.strike(near(), near(), { width: 0.13, wild: 1.8, life: 0.12, grow: 0.02, forks: 1 });
    if (Math.random() > 0.1) return;
    const x = at.x + (Math.random() - 0.5) * 1.1;
    const z = at.z + (Math.random() - 0.5) * 1.1;
    const foot = new Vector3(x, sampleGroundHeight(x, z, at.y), z);
    if (at.y - foot.y > 3) return; // (flying: none)
    fx.strike(at, foot, { width: 0.24, wild: 1.3, life: 0.26, grow: 0.06, forks: 2 });
    fx.crawl(foot, 0.8, 3, 0.3);
    fx.sparks(6, foot, 3);
  }

  /** Each element's look about the hands: its colour, and how its sparks move (flames rise, spirit lightning crackles, wind swirls...). */
  private dressHands(element: MagicElement) {
    const [r, g, b] = MAGIC_ELEMENTS[element].rgb;
    // (Ice's glints and fire's flames are cut from a sheet, with colours and sizes of their own: each its own two particle systems, so none
    // of it's left on the next element's.)
    const kind = element === "ice" || element === "fire" ? element : "plain";
    const anew = kind !== this.handsKind || !this.handFx.length;
    if (anew) for (const ps of this.handFx) ps.dispose(false);
    this.handsKind = kind;
    for (let i = 0; i < 2; i++) {
      if (anew) {
        const ps = new ParticleSystem(`magic-hand-${i}`, 90, this.scene);
        ps.particleTexture = this.dot;
        ps.emitter = new Vector3();
        ps.minEmitBox = new Vector3(-0.1, -0.1, -0.1);
        ps.maxEmitBox = new Vector3(0.1, 0.1, 0.1);
        ps.blendMode = ParticleSystem.BLENDMODE_ADD;
        this.handFx[i] = ps;
      }
      if (!this.handGlow[i]) {
        const orb = MeshBuilder.CreatePlane(`magic-hand-glow-${i}`, { size: 1 }, this.scene);
        orb.billboardMode = Mesh.BILLBOARDMODE_ALL;
        orb.material = glow(this.scene, `magic-hand-glow-mat-${i}`, Color3.White(), 0.85, this.dot);
        orb.isPickable = false;
        orb.parent = this.root;
        orb.setEnabled(false);
        this.handGlow.push(orb);
      }
      const ps = this.handFx[i];
      (this.handGlow[i].material as StandardMaterial).emissiveColor.set(r, g, b);
      ps.color1 = new Color4(Math.min(1, r * 1.2), Math.min(1, g * 1.2), Math.min(1, b * 1.2), 1);
      ps.color2 = new Color4(r, g, b, 0.85);
      ps.colorDead = new Color4(r * 0.5, g * 0.5, b * 0.5, 0);
      ps.minSize = 0.05;
      ps.maxSize = 0.16;
      ps.minLifeTime = 0.25;
      ps.maxLifeTime = 0.55;
      ps.emitRate = 55;
      ps.minEmitPower = 0.2;
      ps.maxEmitPower = 0.8;
      ps.direction1 = new Vector3(-0.4, 0.4, -0.4);
      ps.direction2 = new Vector3(0.4, 1, 0.4);
      ps.gravity = Vector3.Zero();
      ps.blendMode = ParticleSystem.BLENDMODE_ADD;
      if (element === "fire") {
        FireFx.of(this.scene).flame(ps, 0.2, 0.4);
        ps.gravity = new Vector3(0, 2.4, 0); // (flames lick up)
        ps.noiseStrength = new Vector3(0.5, 0.3, 0.5);
        ps.emitRate = 60;
      } else if (element === "kush") {
        ps.minEmitPower = 2; // (spirit lightning crackling round the hands: quick, darting, light green)
        ps.maxEmitPower = 4;
        ps.minLifeTime = 0.08;
        ps.maxLifeTime = 0.18;
        ps.color1 = new Color4(0.75, 1, 0.55, 1);
        ps.color2 = new Color4(0.35, 1, 0.25, 1);
      } else if (element === "wind") {
        ps.minEmitPower = 1.5; // (a little whirl round the hand)
        ps.maxEmitPower = 2.5;
        ps.minAngularSpeed = -6;
        ps.maxAngularSpeed = 6;
        ps.direction1 = new Vector3(-1, 0.2, -1);
        ps.direction2 = new Vector3(1, 0.5, 1);
        ps.minLifeTime = 0.15;
        ps.maxLifeTime = 0.3;
      } else if (element === "lightning") {
        ps.minEmitPower = 2; // (crackling: quick, darting)
        ps.maxEmitPower = 4;
        ps.minLifeTime = 0.06;
        ps.maxLifeTime = 0.16;
        ps.billboardMode = ParticleSystem.BILLBOARDMODE_STRETCHED;
        ps.minScaleY = 3;
        ps.maxScaleY = 6;
        ps.direction1 = new Vector3(-1, -1, -1);
        ps.direction2 = new Vector3(1, 1, 1);
        ps.emitRate = 90;
      } else if (element === "ice") {
        // (A stream of glints left hanging behind the hand as it moves.)
        IceFx.of(this.scene).glint(ps, 0.05, 0.17);
        ps.gravity = new Vector3(0, -0.35, 0);
        ps.minLifeTime = 0.4;
        ps.maxLifeTime = 1.1;
        ps.emitRate = 80;
      } else if (element === "grass") {
        ps.gravity = new Vector3(0, -1.2, 0);
        ps.minAngularSpeed = -3;
        ps.maxAngularSpeed = 3;
      } else if (element === "haze") {
        ps.minSize = 0.1;
        ps.maxSize = 0.35;
        ps.minLifeTime = 0.6;
        ps.maxLifeTime = 1;
        ps.minEmitPower = 0.1;
        ps.maxEmitPower = 0.4;
      }
    }
  }

  // ---------- Casting ----------

  /**
   * Lets `element`'s spell go from `hand` (on the marker's own line — see PlayerController), along `aim` (from the crosshair), for
   * `damage` (one blow's base). Every spell goes exactly the way its marker shows: flat along the ground (the balls and spikes keep
   * their height over it — see updateBalls), out to the marker's end. (Tipped by the view's pitch, or let go from the hand beside
   * the line, a running cast went off to one side of it, or into the ground short of it.)
   */
  cast(element: MagicElement, hand: Vector3, aimDir: Vector3, damage: number, airborne = false) {
    const flat = new Vector3(aimDir.x, 0, aimDir.z).normalize();
    const ground = sampleGroundHeight(hand.x, hand.z);
    hand = new Vector3(hand.x + flat.x * 0.5, Math.max(hand.y, ground + FLIGHT_HEIGHT), hand.z + flat.z * 0.5);
    // (In the air, it goes where the crosshair is — down at the ground below too — and, once it's down to its height over the ground,
    // on along it; on the ground, straight out over it.)
    const dir = airborne ? aimDir.normalizeToNew() : flat;
    this.shockwave(hand.add(flat.scale(0.4)), flat, element);
    switch (element) {
      case "fire":
        // (The fireball — FirePowers'. Aimed well up — at something flying — it goes up there from the ground too.)
        return aimDir.y > 0.15 ? this.fire.fireball(hand, aimDir.normalizeToNew(), damage, true) : this.fire.fireball(hand, dir, damage, airborne);
      case "kush":
        return this.kush.orb(hand, dir, damage * KUSH_POWER.orb.damage, airborne);
      case "ice":
        return this.iceBurst(hand, dir, damage, airborne);
      case "wind":
        // A wind barrier before him — for a couple of seconds it looses slashes all across a great cone ahead (see updateWindBarrier).
        this.windBarrier(hand, dir, damage * WIND.damage * WIND.slash);
        return;
      case "lightning": {
        // (Straight to the crosshair — up, down, wherever: `aimDir` is already turned there — stopping where it meets the ground.)
        const d = aimDir.normalizeToNew();
        let reach: number = BEAM.range;
        if (d.y < -0.02) {
          for (let t = 1; t < BEAM.range; t += 0.75) {
            const q = hand.add(d.scale(t));
            if (q.y <= sampleGroundHeight(q.x, q.z)) {
              reach = t;
              break;
            }
          }
        }
        return this.fireBeam(hand, d, damage * BEAM.damage, reach);
      }
      case "grass":
        return this.launchTornado(hand, dir, damage * GRASS.damage);
      case "haze":
        return this.warmHaze(); // (its abilities are PlayerController's to call — see the Haze section)
    }
  }

  /** Everyone within `radius` of `at` (on the ground): hurt — less toward the edge — and whatever else the spell does to them. */
  private blast(at: Vector3, radius: number, damage: number, also?: (e: Combatant) => void, spare?: Set<Combatant>) {
    for (const e of this.host.enemies()) {
      if (e.isDead() || spare?.has(e)) continue;
      const p = bodyAt(e, at);
      const d = Math.hypot(p.x - at.x, p.z - at.z) - bodyRadius(e);
      if (d > radius || Math.abs(p.y + BODY_HEIGHT - at.y) > radius + 2.5) continue;
      if (this.host.hit(e, damage * (1 - 0.45 * Math.max(0, d / radius))) > 0) also?.(e);
      spare?.add(e);
    }
  }

  // ---------- The cast: a shock in the air ----------

  /**
   * At the hand as a spell goes: a few rings (thin to thick) bursting out round the way it flies and gone in a blink — its colour,
   * darker. Barely seen; felt.
   */
  private shockwave(at: Vector3, dir: Vector3, element: MagicElement, size = 1) {
    if (!this.waves.length) {
      [0.05, 0.09, 0.15].forEach((thickness, i) => {
        const mesh = MeshBuilder.CreateTorus(`magic-cast-ring-${i}`, { diameter: 1, thickness, tessellation: 40 }, this.scene);
        mesh.material = glow(this.scene, `magic-cast-ring-mat-${i}`, Color3.White(), 0);
        mesh.isPickable = false;
        mesh.parent = this.root;
        mesh.setEnabled(false);
        this.waves.push({ mesh, age: 1, delay: i * WAVE.stagger, size: 1 });
      });
    }
    const [r, g, b] = MAGIC_ELEMENTS[element].rgb;
    const yaw = Math.atan2(dir.x, dir.z);
    for (const w of this.waves) {
      w.age = 0;
      w.size = size;
      (w.mesh.material as StandardMaterial).emissiveColor.set(r * WAVE.shade, g * WAVE.shade, b * WAVE.shade);
      w.mesh.position.copyFrom(at);
      w.mesh.rotation.set(Math.PI / 2, yaw, 0); // (standing across the way it goes)
    }
  }

  private updateWaves(dt: number) {
    for (const w of this.waves) {
      if (w.age > WAVE.seconds + w.delay) continue;
      w.age += dt;
      const t = (w.age - w.delay) / WAVE.seconds;
      const on = t > 0 && t < 1;
      w.mesh.setEnabled(on);
      if (!on) continue;
      const out = 1 - (1 - t) * (1 - t);
      w.mesh.scaling.setAll((0.6 + WAVE.reach * out) * w.size);
      (w.mesh.material as StandardMaterial).alpha = WAVE.alpha * (1 - t) ** 1.5;
    }
  }

  // ---------- Ice: the burst ----------

  private spikes: { mesh: InstancedMesh; live: boolean; at: Vector3; dir: Vector3; speed: number; travelled: number; damage: number }[] = [];
  private chips: ParticleSystem | null = null;
  private chipAt: Vector3[] = [];

  /**
   * A blizzard out of his hand: a roaring torrent of white-blue wind filling the fan (streaks racing out through it, snow driven
   * along), everyone in it struck and slowed — and sharp icicles burst out through it, every way, up and down, some quicker than
   * others, each slowing what it strikes.
   */
  private iceBurst(from: Vector3, aim: Vector3, damage: number, free = false) {
    const at = free ? from.clone() : new Vector3(from.x, sampleGroundHeight(from.x, from.z) + FLIGHT_HEIGHT, from.z);
    // (From the air, tipped down — or up — the crosshair's way; the fan's spread itself round the flat way it points.)
    const tilt = free ? Math.asin(Math.max(-1, Math.min(1, aim.y))) : 0;
    const dir = new Vector3(aim.x, 0, aim.z).normalize();
    this.blizzard(at, dir, tilt);
    for (const e of this.host.enemies()) {
      if (e.isDead()) continue;
      const p = e.getPosition();
      const to = new Vector3(p.x - at.x, 0, p.z - at.z);
      const d = to.length();
      if (d > ICE.range + bodyRadius(e)) continue;
      const off = Math.abs(Math.atan2(Vector3.Cross(dir, to).y, Vector3.Dot(dir, to)));
      if (d > 1 && off > ICE.half + Math.atan2(bodyRadius(e), d)) continue;
      if (this.host.hit(e, damage * ICE.stormDamage) > 0) e.slow?.(0.45, 2.5);
    }
    damage *= ICE.damage;
    for (let k = 0; k < ICE.count; k++) {
      const yawed = turned(dir, (Math.random() * 2 - 1) * ICE.half);
      const pitch = tilt + ICE.pitch[0] + Math.random() * (ICE.pitch[1] - ICE.pitch[0]);
      const d = new Vector3(yawed.x, Math.tan(pitch), yawed.z).normalize();
      this.launchSpike(at.add(new Vector3((Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.4)), d, damage, ICE.speed * (0.7 + Math.random() * 0.5));
    }
    // Mist rolling out along the ground under it, and glitter left hanging all down the fan.
    const ice = IceFx.of(this.scene);
    const down = (out: Vector3) => {
      const way = turned(dir, (Math.random() * 2 - 1) * ICE.half * 0.9);
      const d = 1 + Math.sqrt(Math.random()) * ICE.range * 0.7;
      out.set(at.x + way.x * d, 0, at.z + way.z * d);
      out.y = Math.max(sampleGroundHeight(out.x, out.z) + 0.3, at.y - 1 + aim.y * d) + Math.random() * 0.8;
    };
    if (!this.warming) {
      ice.fog(20, down, 1.6);
      ice.glitter(80, down, 1.8);
    }
    // (And the hand's own burst of frost.)
    this.chipAt.push(at.add(dir.scale(0.8)));
    if (this.chips) this.chips.manualEmitCount = Math.max(0, this.chips.manualEmitCount) + 30;
  }

  private storm: { root: TransformNode; outer: Mesh; inner: Mesh; snow: ParticleSystem; age: number } | null = null;

  /** The blizzard's torrent: two open cones of streaming wind (its point at his hand, opening down the fan), and its driven snow. */
  private blizzard(at: Vector3, dir: Vector3, tilt = 0) {
    if (!this.storm) {
      const root = new TransformNode("magic-blizzard", this.scene);
      root.parent = this.root;
      const tex = blizzardTexture(this.scene);
      const cone = (name: string, widen: number, colour: Color3) => {
        // (Its point, the cylinder's bottom, at the hand; laid along the way it blows by the root.)
        const mesh = MeshBuilder.CreateCylinder(name, { height: 1, diameterTop: 2 * Math.tan(ICE.half) * widen, diameterBottom: 0.15, tessellation: 32, cap: Mesh.NO_CAP }, this.scene);
        mesh.position.y = 0.5;
        // (Faint at its point, full through its middle, blown away to nothing at its far end.)
        const pos = mesh.getVerticesData(VertexBuffer.PositionKind)!;
        const colours: number[] = [];
        for (let i = 0; i < pos.length; i += 3) {
          const t = pos[i + 1] + 0.5;
          colours.push(1, 1, 1, Math.min(1, t / 0.15) * Math.min(1, (1 - t) / 0.45));
        }
        mesh.setVerticesData(VertexBuffer.ColorKind, colours);
        mesh.hasVertexAlpha = true;
        const m = sprite(this.scene, `${name}-mat`, tex.clone() as DynamicTexture, true);
        m.emissiveColor = colour;
        mesh.material = m;
        mesh.parent = root;
        mesh.isPickable = false;
        return mesh;
      };
      const outer = cone("magic-blizzard-outer", 1.05, new Color3(0.36, 0.52, 0.78));
      const inner = cone("magic-blizzard-inner", 0.7, new Color3(0.6, 0.76, 1));
      // Snow and shards of frost driven along in it.
      const snow = new ParticleSystem("magic-blizzard-snow", 500, this.scene);
      snow.particleTexture = this.dot;
      snow.emitter = new Vector3();
      snow.minSize = 0.06;
      snow.maxSize = 0.22;
      snow.minLifeTime = 0.2;
      snow.maxLifeTime = 0.35;
      snow.minEmitPower = 40;
      snow.maxEmitPower = 75;
      snow.color1 = new Color4(1, 1, 1, 1);
      snow.color2 = new Color4(0.75, 0.95, 1, 0.9);
      snow.colorDead = new Color4(0.7, 0.9, 1, 0);
      IceFx.of(this.scene).glint(snow, 0.08, 0.24);
      snow.blendMode = ParticleSystem.BLENDMODE_ADD;
      snow.emitRate = 0;
      snow.start();
      root.setEnabled(false);
      this.storm = { root, outer, inner, snow, age: ICE.storm };
    }
    const s = this.storm;
    s.age = 0;
    s.root.position.copyFrom(at);
    s.root.rotation.set(Math.PI / 2 - tilt, Math.atan2(dir.x, dir.z), 0); // (its +y, the cones' length, laid along the way it blows)
    s.root.setEnabled(true);
    (s.snow.emitter as Vector3).copyFrom(at);
    const side = new Vector3(dir.z, 0, -dir.x);
    const spread = Math.tan(ICE.half);
    s.snow.direction1 = dir.add(side.scale(-spread)).add(new Vector3(0, Math.tan(tilt) - 0.08, 0));
    s.snow.direction2 = dir.add(side.scale(spread)).add(new Vector3(0, Math.tan(tilt) + 0.25, 0));
    s.snow.emitRate = 900;
  }

  private updateStorm(dt: number) {
    const s = this.storm;
    if (!s || s.age >= ICE.storm) return;
    s.age += dt;
    const t = s.age / ICE.storm;
    // Roaring out to its full length in a blink, raging, then blown out.
    const length = ICE.range * Math.min(1, s.age / 0.1);
    s.root.scaling.set(length, length, length);
    for (const [cone, speed] of [
      [s.outer, 3.2],
      [s.inner, 4.6],
    ] as const) {
      const tex = (cone.material as StandardMaterial).emissiveTexture as DynamicTexture;
      tex.vOffset -= dt * speed;
      cone.rotation.y += dt * (cone === s.outer ? 1.5 : -2.2);
      cone.visibility = Math.min(1, (1 - t) / 0.4);
    }
    if (t > 0.65) s.snow.emitRate = 0;
    if (t >= 1) s.root.setEnabled(false);
  }

  private launchSpike(from: Vector3, dir: Vector3, damage: number, speed: number) {
    if (!this.chips) {
      const chips = new ParticleSystem("magic-ice-chips", 260, this.scene);
      chips.particleTexture = this.dot;
      chips.emitter = new Vector3();
      chips.startPositionFunction = (_m, position) => {
        const at = this.chipAt[Math.floor(Math.random() * this.chipAt.length)];
        if (at) position.copyFrom(at);
        else position.set(0, -999, 0);
      };
      chips.direction1 = new Vector3(-1, 0.3, -1);
      chips.direction2 = new Vector3(1, 1.4, 1);
      chips.minEmitPower = 2;
      chips.maxEmitPower = 5;
      IceFx.of(this.scene).glint(chips, 0.09, 0.28);
      chips.gravity = new Vector3(0, -4, 0);
      chips.minLifeTime = 0.35;
      chips.maxLifeTime = 0.9;
      chips.blendMode = ParticleSystem.BLENDMODE_ADD;
      chips.emitRate = 0;
      chips.start();
      this.chips = chips;
    }
    let s = this.spikes.find((x) => !x.live);
    if (!s) {
      if (this.spikes.length >= ICE.count * 2) s = this.spikes[0];
      else {
        const mesh = IceFx.of(this.scene).spike(`magic-ice-spike-${this.spikes.length}`);
        s = { mesh, live: false, at: new Vector3(), dir: new Vector3(), speed: 0, travelled: 0, damage: 0 };
        this.spikes.push(s);
      }
    }
    s.live = true;
    s.at.copyFrom(from);
    s.dir.copyFrom(dir);
    s.speed = speed;
    s.travelled = 0;
    s.damage = damage;
    s.mesh.setEnabled(true);
    s.mesh.position.copyFrom(s.at);
    // (Point first: tipped up or down the way it flies.)
    s.mesh.rotation.set(Math.PI / 2 - Math.asin(Math.max(-1, Math.min(1, dir.y))), Math.atan2(dir.x, dir.z), 0);
    // (Thick cut crystal, no two alike.)
    const thick = 0.24 + Math.random() * 0.14;
    s.mesh.scaling.set(thick, thick * (4.6 + Math.random() * 1.8), thick);
  }

  private updateSpikes(dt: number) {
    this.chipAt.length = 0;
    for (const s of this.spikes) {
      if (!s.live) continue;
      const step = s.speed * dt;
      const next = s.at.add(s.dir.scale(step));
      let end = step;
      let foe: Combatant | null = null;
      const wall = this.host.worldHit(s.at, s.dir, step);
      if (wall !== null) end = wall;
      for (const e of this.host.enemies()) {
        if (e.isDead()) continue;
        const t = alongSegment(chest(e, s.at, s.dir), s.at, next);
        if (t.distance < bodyRadius(e) + 0.35 && t.along * step < end) {
          end = t.along * step;
          foe = e;
        }
      }
      s.travelled += end;
      const ground = sampleGroundHeight(next.x, next.z);
      if (end < step || s.travelled >= ICE.range || next.y < ground + 0.1) {
        s.live = false;
        s.mesh.setEnabled(false);
        const at = s.at.add(s.dir.scale(end));
        at.y = Math.max(at.y, ground + 0.15);
        this.chipAt.push(at);
        if (this.chips) this.chips.manualEmitCount = Math.max(0, this.chips.manualEmitCount) + 5;
        if (foe && this.host.hit(foe, s.damage) > 0) foe.slow?.(0.5, 2);
        continue;
      }
      s.at.copyFrom(next);
      s.mesh.position.copyFrom(next);
    }
  }

  // ---------- Wind: the slash ----------

  /**
   * Two great crescents of cutting wind, their curve leading — flung at the foe like blades, lying nearly flat and canted (a sharp
   * bright edge along the front, feathered streaks off behind) — and a ring of wind whipped round his feet as they go. They cut
   * through everyone they pass.
   */
  private launchBlade(from: Vector3, dir: Vector3, damage: number, ring = true): Blade {
    if (!this.blades.length) {
      const tex = windCutTexture(this.scene);
      // Long thin streaks of air dragged along behind each blade, one piece of cloth to all of them (only its picture scrolls).
      this.wakeTex = windWakeTexture(this.scene);
      const wakeMat = sprite(this.scene, "magic-wind-wake-mat", this.wakeTex, true);
      wakeMat.alpha = 0.34;
      const wakeData = windWake();
      for (let i = 0; i < WIND.pool; i++) {
        const root = new TransformNode(`magic-wind-${i}`, this.scene);
        root.parent = this.root;
        const mesh = new Mesh(`magic-wind-blades-${i}`, this.scene);
        crescents().applyToMesh(mesh);
        const single = new Mesh(`magic-wind-blade-${i}`, this.scene);
        crescents(true).applyToMesh(single);
        const m = sprite(this.scene, `magic-wind-mat-${i}`, tex, true);
        m.emissiveColor = new Color3(0.72, 0.9, 1);
        m.alpha = 0.62; // (cut air: seen through, its edge the only bright thing about it)
        mesh.material = m;
        mesh.parent = root;
        mesh.isPickable = false;
        single.material = m;
        single.parent = root;
        single.isPickable = false;
        const wake = new Mesh(`magic-wind-wake-${i}`, this.scene);
        wakeData.applyToMesh(wake);
        wake.material = wakeMat;
        wake.parent = root;
        wake.isPickable = false;
        const trail = new ParticleSystem(`magic-wind-trail-${i}`, 120, this.scene);
        trail.particleTexture = this.dot;
        trail.emitter = Vector3.Zero();
        trail.minEmitBox = new Vector3(-2, -0.6, 0);
        trail.maxEmitBox = new Vector3(2, 0.8, 0);
        // (Plain motes: drawn stretched along the way they flew, they stood up as one tall line seen from behind.)
        // (Puffs of stirred air, not sparks: big, soft and barely there.)
        trail.minSize = 0.3;
        trail.maxSize = 0.9;
        trail.minLifeTime = 0.2;
        trail.maxLifeTime = 0.45;
        trail.color1 = new Color4(0.8, 0.92, 1, 0.16);
        trail.color2 = new Color4(0.65, 0.85, 1, 0.08);
        trail.colorDead = new Color4(0.7, 0.9, 1, 0);
        trail.blendMode = ParticleSystem.BLENDMODE_ADD;
        trail.emitRate = 0;
        trail.start();
        root.setEnabled(false);
        this.blades.push({ root, mesh, single, wake, trail, live: false, at: new Vector3(), dir: new Vector3(), travelled: 0, damage: 0, hit: new Set() });
      }
    }
    const b = this.blades.find((x) => !x.live) ?? this.blades[0];
    b.live = true;
    // (From the air: from his hand, the crosshair's way — down to its height over the ground, then on along it.)
    b.at.set(from.x, dir.y < 0 ? from.y : sampleGroundHeight(from.x, from.z) + 1.3, from.z);
    b.dir.copyFrom(dir);
    b.travelled = 0;
    b.damage = damage;
    b.hit.clear();
    b.root.setEnabled(true);
    b.root.rotation.set(0, Math.atan2(dir.x, dir.z), 0);
    b.trail.emitRate = 70;
    b.mesh.rotation.z = 0;
    b.single.rotation.z = 0;
    b.mesh.setEnabled(true);
    b.single.setEnabled(false);
    if (ring) this.windRing(new Vector3(from.x, sampleGroundHeight(from.x, from.z) + 0.1, from.z));
    return b;
  }

  private barrier: { disc: Mesh; mat: StandardMaterial; ring: Mesh; at: Vector3; dir: Vector3; tilt: number; t: number; next: number; damage: number } | null = null;

  /** The wind attack: a small round barrier of wind before him (`at`, along `dir`) — a slash loosed from it every moment, for a while. */
  private windBarrier(at: Vector3, dir: Vector3, damage: number) {
    if (!this.barrier) {
      const disc = MeshBuilder.CreateDisc("magic-wind-barrier", { radius: 1, tessellation: 40 }, this.scene);
      const mat = glow(this.scene, "magic-wind-barrier-mat", new Color3(0.85, 0.96, 1), 0.3, windSwirlTexture(this.scene));
      mat.backFaceCulling = false;
      mat.disableDepthWrite = true;
      disc.material = mat;
      const ring = MeshBuilder.CreateTorus("magic-wind-barrier-rim", { diameter: 2, thickness: 0.05, tessellation: 40 }, this.scene);
      ring.material = glow(this.scene, "magic-wind-barrier-rim-mat", new Color3(0.9, 0.98, 1), 0.22);
      ring.rotation.x = Math.PI / 2;
      ring.parent = disc;
      for (const m of [disc, ring]) m.isPickable = false;
      disc.parent = this.root;
      disc.setEnabled(false);
      this.barrier = { disc, mat, ring, at: new Vector3(), dir: new Vector3(), tilt: 0, t: 9, next: 0, damage: 0 };
    }
    const b = this.barrier;
    b.at.copyFrom(at);
    b.dir.set(dir.x, 0, dir.z).normalize();
    b.tilt = Math.asin(Math.max(-1, Math.min(1, dir.y)));
    b.t = 0;
    b.next = 0;
    b.damage = damage;
    b.disc.setEnabled(true);
    this.windRing(new Vector3(at.x, sampleGroundHeight(at.x, at.z) + 0.1, at.z));
  }

  /** The barrier goes with him — each frame, his hand and the way he looks (he moves as he likes while it looses its slashes). */
  windFollow(at: Vector3, dir: Vector3, airborne = false) {
    const b = this.barrier;
    if (!b || b.t >= WIND.barrier) return;
    b.at.copyFrom(at);
    b.dir.set(dir.x, 0, dir.z).normalize();
    b.tilt = airborne ? Math.asin(Math.max(-1, Math.min(1, dir.y))) : 0;
  }

  private updateWindBarrier(dt: number) {
    const b = this.barrier;
    if (!b || b.t >= WIND.barrier + 0.2) return;
    b.t += dt;
    // A small round shield of wind a stride before him, facing the way he looks, spinning — swelling in, fading at its end.
    const front = b.at.add(b.dir.scale(1.4));
    b.disc.position.copyFrom(front);
    b.disc.rotation.set(0, Math.atan2(b.dir.x, b.dir.z), b.disc.rotation.z + dt * 9);
    const grow = Math.min(1, b.t / 0.15);
    const fade = Math.max(0, Math.min(1, (WIND.barrier + 0.2 - b.t) / 0.25));
    b.disc.scaling.setAll(0.72 * grow * (1 + 0.04 * Math.sin(b.t * 30)));
    b.mat.alpha = 0.3 * fade;
    b.disc.visibility = fade;
    if (b.t >= WIND.barrier + 0.2) {
      b.disc.setEnabled(false);
      return;
    }
    if (b.t > WIND.barrier) return;
    // A slash loosed every moment, somewhere across the cone — crossed or single, canted any way; each the same blow.
    b.next -= dt;
    while (b.next <= 0) {
      b.next += WIND.gap;
      const yaw = Math.atan2(b.dir.x, b.dir.z) + (Math.random() * 2 - 1) * WIND.cone;
      const tilt = Math.min(0, b.tilt);
      const dir = new Vector3(Math.sin(yaw) * Math.cos(tilt), Math.sin(tilt), Math.cos(yaw) * Math.cos(tilt));
      const blade = this.launchBlade(front, dir, b.damage, false);
      const crossed = Math.random() < 0.4;
      blade.mesh.setEnabled(crossed);
      blade.single.setEnabled(!crossed);
      (crossed ? blade.mesh : blade.single).rotation.z = (Math.random() * 2 - 1) * 1.2;
    }
  }

  private wakeTex: DynamicTexture | null = null;

  private updateBlades(dt: number) {
    if (this.wakeTex) this.wakeTex.uOffset = (this.wakeTex.uOffset + dt * 2.6) % 1;
    for (const b of this.blades) {
      if (!b.live) continue;
      const step = WIND.speed * dt;
      b.at.addInPlace(b.dir.scale(step));
      b.travelled += step;
      const floor = sampleGroundHeight(b.at.x, b.at.z) + 1.3;
      if (b.at.y <= floor || b.dir.y >= 0) {
        b.at.y = floor;
        if (b.dir.y !== 0) {
          b.dir.y = 0;
          b.dir.normalize();
        }
      }
      b.root.position.copyFrom(b.at);
      // (Opening out a little as they go, and gone in a blink at the end.)
      const k = Math.min(1, b.travelled / WIND.range);
      const fade = Math.min(1, (WIND.range - b.travelled) / 3);
      b.root.scaling.set((1 + 0.25 * k) * WIND.look, (1 + 0.1 * k) * WIND.look, WIND.look);
      b.mesh.visibility = b.single.visibility = Math.max(0, fade) * Math.min(1, 0.4 + b.travelled / 2);
      // (Its wake drawn out behind it as it gets going.)
      b.wake.visibility = b.mesh.visibility;
      b.wake.scaling.z = Math.min(1, 0.1 + b.travelled / 12);
      const t = b.trail;
      (t.emitter as Vector3).copyFrom(b.at);
      t.direction1 = b.dir.scale(-3).add(new Vector3(-0.4, 0, -0.4));
      t.direction2 = b.dir.scale(-3).add(new Vector3(0.4, 0.2, 0.4));
      // Everyone it passes through, once.
      this.blast(b.at, WIND.width, b.damage, (e) => e.knockFlinch?.(), b.hit);
      if (b.travelled > WIND.range || this.host.worldHit(b.at, b.dir, 0.6) !== null) {
        b.live = false;
        b.root.setEnabled(false);
        b.trail.emitRate = 0;
      }
    }
  }

  private ring: { mesh: Mesh; age: number } | null = null;

  /** Wind whipped round his feet as a slash goes: a feathered ring racing out over the ground, gone in a moment. */
  private windRing(at: Vector3) {
    if (!this.ring) {
      const mesh = MeshBuilder.CreateGround("magic-wind-ring", { width: 1, height: 1 }, this.scene);
      const m = sprite(this.scene, "magic-wind-ring-mat", windRingTexture(this.scene), true);
      m.emissiveColor = new Color3(0.8, 0.95, 1);
      mesh.material = m;
      mesh.parent = this.root;
      mesh.isPickable = false;
      this.ring = { mesh, age: 1 };
    }
    this.ring.age = 0;
    this.ring.mesh.position.copyFrom(at);
    this.ring.mesh.setEnabled(true);
  }

  private updateRing(dt: number) {
    const r = this.ring;
    if (!r || r.age >= 0.45) return;
    r.age += dt;
    const t = Math.min(1, r.age / 0.45);
    r.mesh.scaling.setAll(2 + 9 * (1 - (1 - t) ** 2));
    r.mesh.rotation.y += dt * 4;
    r.mesh.visibility = 0.42 * (1 - t);
    if (t >= 1) r.mesh.setEnabled(false);
  }

  // ---------- Lightning: the beam ----------

  private fireBeam(from: Vector3, dir: Vector3, damage: number, reach: number = BEAM.range) {
    const length = Math.max(3, Math.min(reach, this.host.worldHit(from, dir, BEAM.range) ?? BEAM.range));
    const to = from.add(dir.scale(length));
    // A thunderbolt out of his hand to its end, thick and white-hot, two more thrashing round it, thin ones raking off; spikes bursting
    // out of his hand as it goes, and where it strikes the great blast (see BoltFx).
    if (!this.warming) {
      const fx = BoltFx.of(this.scene);
      const life = BEAM.seconds + BEAM_DISSOLVE;
      fx.strike(from, to, { width: 1.5, wild: 0.45, life, grow: 0.06, forks: 5 });
      for (let i = 0; i < 2; i++) fx.strike(from, to, { width: 0.6, wild: 1.1, life: life * (0.75 + i * 0.25), grow: 0.08, forks: 4 });
      fx.star(from, 1.5, 7, "blue", 1.1, 0.2);
      fx.flash(from, 2.4);
      fx.blast(to, 2.8);
      // (And its light run along the ground under it.)
      const under = from.add(dir.scale(Math.min(5, length * 0.4)));
      if (from.y - sampleGroundHeight(from.x, from.z, from.y) < 3) fx.crawl(under, 3.2, 5, 0.4);
    }
    // Everyone in its path: near the line from the hand to its end.
    for (const e of this.host.enemies()) {
      if (e.isDead()) continue;
      const c = chest(e, from, dir);
      const t = Math.max(0, Math.min(1, Vector3.Dot(c.subtract(from), dir) / length));
      const near = from.add(dir.scale(t * length));
      if (Vector3.Distance(near, c) > BEAM.width / 2 + bodyRadius(e)) continue;
      if (heavyBlow(() => this.host.hit(e, damage)) > 0) {
        e.electrify?.(2);
        e.knockFlinch?.();
      }
    }
    this.host.shake?.(0.1, 0.25);
  }

  // ---------- Grass: the leaf storm ----------

  private tornado: {
    root: TransformNode;
    spin: TransformNode;
    outer: Mesh;
    inner: Mesh;
    slashes: Mesh;
    leaves: ParticleSystem;
    burst: ParticleSystem;
    live: boolean;
    fade: number;
    at: Vector3;
    dir: Vector3;
    travelled: number;
    damage: number;
    hit: Set<Combatant>;
  } | null = null;

  /**
   * A twisting storm of leaves and grass, lying on its side with its point toward the foe: two funnels of green turning opposite ways,
   * blades of leaf whirling round it, flung on down its lane and growing as it goes — cutting everyone it passes through.
   */
  private launchTornado(from: Vector3, dir: Vector3, damage: number) {
    if (!this.tornado) {
      const root = new TransformNode("magic-tornado", this.scene);
      root.parent = this.root;
      const spin = new TransformNode("magic-tornado-spin", this.scene);
      spin.parent = root;
      const streaks = leafStormTexture(this.scene);
      const funnel = (name: string, colour: Color3, alpha: number, scale: number) => {
        // (A cone round its own axis: its point at +y — turned onto the way it flies by the root.)
        const mesh = MeshBuilder.CreateCylinder(name, { height: 1, diameterTop: 0.05, diameterBottom: 1, tessellation: 28, subdivisions: 6, cap: Mesh.NO_CAP }, this.scene);
        // (Painted leaves and wind, blended over the world: added to it, it only ever washed out to a pale glow.)
        const m = sprite(this.scene, `${name}-mat`, streaks);
        m.emissiveColor = colour.scale(0.25);
        m.alpha = alpha;
        softenFunnel(mesh);
        mesh.material = m;
        mesh.scaling.set(scale, 1, scale);
        mesh.parent = spin;
        mesh.isPickable = false;
        return mesh;
      };
      const outer = funnel("magic-tornado-outer", new Color3(0.8, 1, 0.35), 0.85, 1);
      const inner = funnel("magic-tornado-inner", new Color3(0.45, 0.95, 0.2), 0.75, 0.6);
      // Slashes of cutting wind whirling round inside it, quicker than the funnels.
      const slashes = new Mesh("magic-tornado-slashes", this.scene);
      stormSlashes().applyToMesh(slashes);
      slashes.material = sprite(this.scene, "magic-tornado-slashes-mat", slashTexture(this.scene, "rgba(190,255,90,0.85)"), true);
      slashes.parent = spin;
      slashes.isPickable = false;
      const leaf = leafTexture(this.scene);
      // The leaves whirling round it (in its own space: they turn with it, and go with it).
      const leaves = new ParticleSystem("magic-tornado-leaves", 140, this.scene);
      leaves.particleTexture = leaf;
      leaves.emitter = outer;
      leaves.isLocal = true;
      leaves.startPositionFunction = (_m, position) => {
        const y = Math.random() - 0.5;
        const r = (0.5 - y) * 0.55 * (0.8 + Math.random() * 0.9); // (some round its skin, some flung out past it)
        const a = Math.random() * Math.PI * 2;
        position.set(Math.cos(a) * r, y, Math.sin(a) * r);
      };
      leaves.direction1 = new Vector3(-0.3, 0.2, -0.3);
      leaves.direction2 = new Vector3(0.3, 0.6, 0.3);
      leaves.minEmitPower = 0.2;
      leaves.maxEmitPower = 0.6;
      leaves.minLifeTime = 0.25;
      leaves.maxLifeTime = 0.5;
      leaves.minSize = 0.35;
      leaves.maxSize = 0.75;
      leaves.minAngularSpeed = -10;
      leaves.maxAngularSpeed = 10;
      leaves.color1 = new Color4(1, 1, 1, 1);
      leaves.color2 = new Color4(0.85, 1, 0.8, 1);
      leaves.colorDead = new Color4(0.8, 1, 0.7, 0);
      leaves.blendMode = ParticleSystem.BLENDMODE_STANDARD;
      leaves.emitRate = 0;
      leaves.start();
      // At its end: the leaves flung out every way.
      const burst = new ParticleSystem("magic-tornado-burst", 50, this.scene);
      burst.particleTexture = leaf;
      burst.emitter = new Vector3();
      burst.createSphereEmitter(1, 1);
      burst.minEmitPower = 5;
      burst.maxEmitPower = 11;
      burst.gravity = new Vector3(0, -6, 0);
      burst.minLifeTime = 0.5;
      burst.maxLifeTime = 1;
      burst.minSize = 0.3;
      burst.maxSize = 0.7;
      burst.minAngularSpeed = -8;
      burst.maxAngularSpeed = 8;
      burst.color1 = new Color4(1, 1, 1, 1);
      burst.color2 = new Color4(0.85, 1, 0.8, 1);
      burst.colorDead = new Color4(0.8, 1, 0.7, 0);
      burst.blendMode = ParticleSystem.BLENDMODE_STANDARD;
      burst.emitRate = 0;
      burst.start();
      root.setEnabled(false);
      this.tornado = { root, spin, outer, inner, slashes, leaves, burst, live: false, fade: 0, at: new Vector3(), dir: new Vector3(), travelled: 0, damage: 0, hit: new Set() };
    }
    const t = this.tornado;
    t.live = true;
    t.fade = 0;
    t.at.copyFrom(from.add(dir.scale(GRASS.length / 2 + 1.5))); // (its tail a stride out from his hand — not filling the view as it starts)
    t.dir.copyFrom(dir); // (from the air, tipped the crosshair's way — down to its height over the ground, then on along it)
    t.travelled = 0;
    t.damage = damage;
    t.hit.clear();
    t.root.rotation.set(Math.acos(Math.max(-1, Math.min(1, dir.y))), Math.atan2(dir.x, dir.z), 0); // (its point, +y, laid along the way it goes)
    t.root.setEnabled(true);
    t.leaves.emitRate = 170;
    this.placeTornado();
  }

  /** How big the leaf storm is now: its width, and its length (m) — growing as it goes. */
  private tornadoSize(): { width: number; length: number } {
    const t = Math.min(1, (this.tornado?.travelled ?? 0) / GRASS.range);
    const g = 1 + GRASS.grow * Math.sqrt(t); // (quickly big, then on to its full size)
    return { width: GRASS.width * g, length: GRASS.length * g };
  }

  private placeTornado() {
    const t = this.tornado!;
    const { width, length } = this.tornadoSize();
    const floor = sampleGroundHeight(t.at.x, t.at.z) + Math.max(FLIGHT_HEIGHT, width * 0.45);
    if (t.dir.y !== 0 && t.at.y > floor) {
      // (Still coming down from the air the crosshair's way.)
      t.root.position.copyFrom(t.at);
    } else {
      if (t.dir.y !== 0) {
        t.dir.y = 0;
        t.dir.normalize();
        t.root.rotation.x = Math.PI / 2;
      }
      t.at.y = floor;
      t.root.position.set(t.at.x, floor, t.at.z);
    }
    t.root.scaling.set(width, length, width);
  }

  private updateTornado(dt: number) {
    const t = this.tornado;
    if (!t || !t.live) return;
    t.outer.rotation.y += dt * 13;
    t.inner.rotation.y -= dt * 19;
    t.slashes.rotation.y += dt * 26;
    if (t.fade > 0) {
      // Spent: blown apart.
      t.fade += dt;
      const k = Math.max(0, 1 - t.fade / 0.2);
      t.spin.scaling.set(1 + (1 - k), k, 1 + (1 - k));
      if (t.fade >= 0.2) {
        t.live = false;
        t.root.setEnabled(false);
        t.spin.scaling.setAll(1);
      }
      return;
    }
    const step = GRASS.speed * dt;
    const wall = this.host.worldHit(t.at, t.dir, step + 0.5);
    const go = wall === null ? step : Math.max(0, wall - 0.5);
    t.at.addInPlace(t.dir.scale(go));
    t.travelled += go;
    this.placeTornado();
    // Everyone it passes through, once: cut, and thrown about.
    const { width, length } = this.tornadoSize();
    const tip = t.at.add(t.dir.scale(length / 2));
    const tail = t.at.subtract(t.dir.scale(length / 2));
    for (const e of this.host.enemies()) {
      if (e.isDead() || t.hit.has(e)) continue;
      const p = bodyAt(e, t.at);
      const s = alongSegment(new Vector3(p.x, 0, p.z), new Vector3(tail.x, 0, tail.z), new Vector3(tip.x, 0, tip.z));
      if (s.distance > width * 0.5 + bodyRadius(e)) continue;
      t.hit.add(e);
      if (this.host.hit(e, t.damage) > 0) {
        e.knockFlinch?.();
        e.slow?.(0.4, 1.5);
      }
    }
    if (go < step || t.travelled >= GRASS.range) {
      t.fade = 0.0001;
      t.leaves.emitRate = 0;
      (t.burst.emitter as Vector3).copyFrom(t.root.position);
      t.burst.manualEmitCount = 45;
    }
  }

  // ---------- Haze: the mind ----------
  // Telekinesis (see content/magic's HAZE_MAGIC; PlayerController says when): Banshō Ten'in — everyone in a great circle dragged in
  // to him; the energy held round him after; Shinra Tensei — a sphere bursting out of him, throwing everyone back and dissolving
  // what's thrown at him; the lift and the hover under his feet; and the beam of every element. All magenta and pink, with a pale
  // cyan-white core (the user's picture).

  private hz: {
    pullSphere: Mesh;
    pullRings: Mesh[];
    streaks: ParticleSystem;
    aura: Mesh;
    auraMotes: ParticleSystem;
    pushSphere: Mesh;
    pushCore: Mesh;
    pushRing: Mesh;
    hover: ParticleSystem;
    beamCore: Mesh;
    beamOuter: Mesh;
    beamHalo: Mesh;
    beamThreads: Mesh;
    portal: Mesh[];
    impact: Mesh;
    sparks: ParticleSystem;
    pullShell: Mesh;
    auraShell: Mesh;
    pushShell: Mesh;
    pushEdge: Mesh;
    vortex: Mesh;
    pushDisc: Mesh;
    footVortex: Mesh;
    dust: ParticleSystem;
    debris: ParticleSystem;
    chargeOrb: Mesh;
    chargeGlow: Mesh;
    chargeMotes: ParticleSystem;
    beamPulses: Mesh[];
    muzzle: Mesh;
    magnet: TransformNode;
    magnetMat: StandardMaterial;
  } | null = null;
  /** The beam gathering: where (between his hands) and how far on (0..1) — null: not gathering. */
  private beamCharge: { at: Vector3; k: number } | null = null;
  /** Where the dust and stones are being drawn in to (the pull) or thrown out from (the push, the float's spring). */
  private dustFrom: { at: Vector3; radius: number; inward: boolean } | null = null;
  /** The pull under way: its middle, how long it's run, everyone being dragged in (and hurt at its end). */
  private pull: { at: Vector3; t: number; hold: number; tick: number; caught: Map<Combatant, number> } | null = null;
  /** The push's sphere going out, and those it's throwing back (each its way, for so long still). */
  private push: { at: Vector3; t: number } | null = null;
  private thrown: { e: Combatant; dir: Vector3; left: number }[] = [];
  /** The beam: its tick, and how long since it last drew (it's put out when it isn't asked for). */
  private beamTick = 0;
  private beamOn = false;
  /** What the haze marker shows (PlayerController says): the pull's circle, the push's, the beam's lane — and its width. */
  private hazeMark: { kind: "pull" | "push" | "beam"; size: number } = { kind: "pull", size: 0 };

  /** What the haze marker shows now (see aim). */
  setHazeMark(kind: "pull" | "push" | "beam", size = 0) {
    this.hazeMark = { kind, size };
  }

  private hazeParts() {
    if (this.hz) return this.hz;
    const scene = this.scene;
    const MAGENTA = new Color3(1, 0.22, 0.82);
    const PINK = new Color3(0.9, 0.45, 1);
    const CYAN = new Color3(0.72, 0.95, 1);
    const sphere = (name: string, colour: Color3, alpha: number) => {
      const m = MeshBuilder.CreateSphere(name, { diameter: 2, segments: 24 }, scene);
      const mat = glow(scene, `${name}-mat`, colour, alpha);
      mat.backFaceCulling = false;
      mat.disableDepthWrite = true;
      // (Brighter at its rim than through its middle: a bubble of force, not a ball of light.)
      mat.emissiveFresnelParameters = new FresnelParameters();
      mat.emissiveFresnelParameters.leftColor = Color3.White();
      mat.emissiveFresnelParameters.rightColor = colour.scale(0.15);
      mat.emissiveFresnelParameters.power = 2;
      // (And clearer through its middle too: seen from within — the camera often is — it's a sheen, not a pink wash over everything.)
      mat.opacityFresnelParameters = new FresnelParameters();
      mat.opacityFresnelParameters.leftColor = Color3.White();
      mat.opacityFresnelParameters.rightColor = new Color3(0.2, 0.2, 0.2);
      mat.opacityFresnelParameters.power = 2;
      m.material = mat;
      return m;
    };
    const ring = (name: string, colour: Color3, thickness: number) => {
      const r = MeshBuilder.CreateTorus(name, { diameter: 2, thickness, tessellation: 64 }, scene);
      r.material = glow(scene, `${name}-mat`, colour, 0.8);
      return r;
    };
    const pullSphere = sphere("haze-pull", MAGENTA, 0.16);
    const pullRings = [0, 1, 2].map((i) => ring(`haze-pull-ring-${i}`, i === 1 ? CYAN : MAGENTA, 0.05));
    // Banshō Ten'in: streaks of force rushing in from every side.
    const streaks = new ParticleSystem("haze-streaks", 420, scene);
    streaks.particleTexture = this.dot;
    streaks.emitter = new Vector3();
    streaks.startPositionFunction = (_m, position) => {
      const p = this.pull;
      if (!p) return position.set(0, -999, 0);
      const a = Math.random() * Math.PI * 2;
      const r = HAZE_MAGIC.pull.radius * (0.55 + Math.random() * 0.45);
      position.set(p.at.x + Math.cos(a) * r, p.at.y + Math.random() * 5, p.at.z + Math.sin(a) * r);
    };
    streaks.startDirectionFunction = (_m, direction, particle) => {
      const p = this.pull;
      if (!p) return direction.set(0, 0, 0);
      direction.copyFrom(p.at.add(new Vector3(0, 1.2, 0)).subtract(particle.position)).scaleInPlace(1 / 0.45);
    };
    streaks.minEmitPower = 1;
    streaks.maxEmitPower = 1;
    streaks.minLifeTime = 0.42;
    streaks.maxLifeTime = 0.45;
    streaks.minSize = 0.12;
    streaks.maxSize = 0.4;
    streaks.color1 = new Color4(1, 0.4, 0.9, 1);
    streaks.color2 = new Color4(0.75, 0.95, 1, 1);
    streaks.colorDead = new Color4(1, 0.6, 1, 0);
    streaks.blendMode = ParticleSystem.BLENDMODE_ADD;
    streaks.emitRate = 0;
    streaks.start();
    // The energy held: a pulsing bubble round him, motes circling in it.
    const aura = sphere("haze-aura", PINK, 0.14);
    const auraMotes = new ParticleSystem("haze-aura-motes", 80, scene);
    auraMotes.particleTexture = this.dot;
    auraMotes.emitter = aura;
    auraMotes.isLocal = true;
    auraMotes.createSphereEmitter(0.95, 0);
    auraMotes.minEmitPower = 0.1;
    auraMotes.maxEmitPower = 0.3;
    auraMotes.minLifeTime = 0.5;
    auraMotes.maxLifeTime = 0.9;
    auraMotes.minSize = 0.04;
    auraMotes.maxSize = 0.1;
    auraMotes.color1 = new Color4(1, 0.5, 1, 1);
    auraMotes.color2 = new Color4(0.75, 0.95, 1, 1);
    auraMotes.colorDead = new Color4(1, 0.5, 1, 0);
    auraMotes.blendMode = ParticleSystem.BLENDMODE_ADD;
    auraMotes.emitRate = 0;
    auraMotes.start();
    // Shinra Tensei: the sphere bursting out, its white-hot heart, and the ring racing over the ground.
    const pushSphere = sphere("haze-push", MAGENTA, 0.38);
    const pushCore = sphere("haze-push-core", CYAN, 0.8);
    const pushRing = ring("haze-push-ring", PINK, 0.08);
    // The air under his feet as he rides it.
    const hover = new ParticleSystem("haze-hover", 120, scene);
    hover.particleTexture = this.dot;
    hover.emitter = new Vector3();
    hover.minEmitBox = new Vector3(-0.35, -0.1, -0.35);
    hover.maxEmitBox = new Vector3(0.35, 0, 0.35);
    hover.direction1 = new Vector3(-0.4, -1.4, -0.4);
    hover.direction2 = new Vector3(0.4, -2.4, 0.4);
    hover.minLifeTime = 0.3;
    hover.maxLifeTime = 0.6;
    hover.minSize = 0.12;
    hover.maxSize = 0.3;
    hover.color1 = new Color4(1, 0.35, 0.9, 1);
    hover.color2 = new Color4(0.75, 0.95, 1, 0.9);
    hover.colorDead = new Color4(1, 0.5, 1, 0);
    hover.blendMode = ParticleSystem.BLENDMODE_ADD;
    hover.emitRate = 0;
    hover.start();
    // The beam (the picture): a pale cyan-white core, magenta round it, a soft pink glow — threads of every element wound through it —
    // rings of force where it leaves his hand, a flare where it strikes.
    const cylinder = (name: string, tex: DynamicTexture | null, colour: Color3, alpha: number) => {
      const c = MeshBuilder.CreateCylinder(name, { height: 1, diameter: 1, tessellation: 20, cap: Mesh.NO_CAP }, scene);
      const mat = tex ? sprite(scene, `${name}-mat`, tex, true) : glow(scene, `${name}-mat`, colour, alpha);
      if (tex) mat.emissiveColor = colour;
      else {
        // (Bright through its middle, fading to nothing at its edges: a beam of light, not a pipe.)
        mat.emissiveFresnelParameters = new FresnelParameters();
        mat.emissiveFresnelParameters.leftColor = Color3.Black();
        mat.emissiveFresnelParameters.rightColor = colour;
        mat.emissiveFresnelParameters.power = 1.6;
      }
      mat.backFaceCulling = false;
      mat.disableDepthWrite = true;
      c.material = mat;
      return c;
    };
    const coreTex = beamCoreTexture(scene);
    coreTex.wrapV = 1;
    const threadsTex = threadsTexture(scene);
    threadsTex.wrapU = 1;
    threadsTex.wrapV = 1;
    // (Hyper Beam: a fat white-hot core gone pink at its edge, a hot pink body, a wide rose glow.)
    const HOT_PINK = new Color3(1, 0.3, 0.72);
    const beamCore = cylinder("haze-beam-core", coreTex, new Color3(1, 0.82, 0.96), 1);
    const beamOuter = cylinder("haze-beam-outer", null, HOT_PINK, 1);
    const beamHalo = cylinder("haze-beam-halo", null, new Color3(1, 0.4, 0.8), 0.32);
    const beamThreads = cylinder("haze-beam-threads", threadsTex, Color3.Black(), 1);
    const portal = [ring("haze-portal-0", MAGENTA, 0.12), ring("haze-portal-1", CYAN, 0.06), ring("haze-portal-2", PINK, 0.09)];
    const impact = MeshBuilder.CreatePlane("haze-impact", { size: 1 }, scene);
    impact.billboardMode = Mesh.BILLBOARDMODE_ALL;
    impact.material = glow(scene, "haze-impact-mat", new Color3(1, 0.45, 0.95), 1, this.dot);
    const sparks = new ParticleSystem("haze-sparks", 160, scene);
    sparks.particleTexture = this.dot;
    sparks.emitter = new Vector3();
    sparks.createSphereEmitter(0.4, 1);
    sparks.minEmitPower = 3;
    sparks.maxEmitPower = 8;
    sparks.gravity = new Vector3(0, -4, 0);
    sparks.minLifeTime = 0.2;
    sparks.maxLifeTime = 0.45;
    sparks.minSize = 0.08;
    sparks.maxSize = 0.22;
    sparks.color1 = new Color4(1, 0.4, 0.9, 1);
    sparks.color2 = new Color4(0.75, 0.95, 1, 1);
    sparks.colorDead = new Color4(1, 0.5, 1, 0);
    sparks.blendMode = ParticleSystem.BLENDMODE_ADD;
    sparks.emitRate = 0;
    sparks.start();
    // Richer: strands of force swirling over each sphere, a vortex on the ground under the pull (and under his feet in the air), the
    // push's thin hard edge running ahead of it and its disc of force over the ground — and the dust and stones they tear up.
    const swirlTex = hazeSwirlTexture(scene);
    swirlTex.wrapU = 1;
    swirlTex.wrapV = 1;
    const shell = (name: string, alpha: number) => {
      const m = MeshBuilder.CreateSphere(name, { diameter: 2, segments: 32 }, scene);
      const mat = sprite(scene, `${name}-mat`, swirlTex, true);
      mat.alpha = alpha;
      m.material = mat;
      return m;
    };
    const pullShell = shell("haze-pull-shell", 0.2);
    const auraShell = shell("haze-aura-shell", 0.35);
    const pushShell = shell("haze-push-shell", 0.55);
    const pushEdge = sphere("haze-push-edge", PINK, 0.55);
    // (Only its rim: a hard edge, see-through within.)
    const edgeMat = pushEdge.material as StandardMaterial;
    edgeMat.emissiveFresnelParameters!.power = 4;
    edgeMat.opacityFresnelParameters!.rightColor = Color3.Black();
    edgeMat.opacityFresnelParameters!.power = 3;
    const vortexTex = hazeVortexTexture(scene);
    const disc = (name: string, alpha: number) => {
      const d = MeshBuilder.CreatePlane(name, { size: 2 }, scene);
      d.rotation.x = Math.PI / 2;
      d.bakeCurrentTransformIntoVertices();
      const mat = sprite(scene, `${name}-mat`, vortexTex, true);
      mat.alpha = alpha;
      d.material = mat;
      return d;
    };
    const vortex = disc("haze-vortex", 0.85);
    const pushDisc = disc("haze-push-disc", 0.9);
    const footVortex = disc("haze-foot-vortex", 0.5);
    const dust = new ParticleSystem("haze-dust", 260, scene);
    dust.particleTexture = this.dot;
    dust.emitter = new Vector3();
    dust.startPositionFunction = (_m, position) => {
      const f = this.dustFrom;
      if (!f) return position.set(0, -999, 0);
      const a = Math.random() * Math.PI * 2;
      const r = f.inward ? f.radius * (0.35 + 0.65 * Math.random()) : 0.4 + Math.random() * 0.8;
      const x = f.at.x + Math.cos(a) * r;
      const z = f.at.z + Math.sin(a) * r;
      position.set(x, sampleGroundHeight(x, z) + 0.15, z);
    };
    dust.startDirectionFunction = (_m, direction, particle) => {
      const f = this.dustFrom;
      if (!f) return direction.set(0, 0, 0);
      const dx = particle.position.x - f.at.x;
      const dz = particle.position.z - f.at.z;
      const d = Math.hypot(dx, dz) || 1;
      const speed = f.inward ? -d / 0.9 : f.radius * (1.2 + Math.random() * 0.8);
      direction.set((dx / d) * speed, f.inward ? 1 + Math.random() * 2.5 : 0.4 + Math.random() * 1.6, (dz / d) * speed);
    };
    dust.minEmitPower = 1;
    dust.maxEmitPower = 1;
    dust.minLifeTime = 0.6;
    dust.maxLifeTime = 0.9;
    dust.minSize = 0.7;
    dust.maxSize = 1.9;
    dust.addSizeGradient(0, 0.5);
    dust.addSizeGradient(1, 1.7);
    dust.minAngularSpeed = -1.5;
    dust.maxAngularSpeed = 1.5;
    dust.color1 = new Color4(0.62, 0.5, 0.58, 0.42);
    dust.color2 = new Color4(0.78, 0.62, 0.74, 0.32);
    dust.colorDead = new Color4(0.7, 0.6, 0.66, 0);
    dust.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    dust.emitRate = 0;
    dust.start();
    const debris = new ParticleSystem("haze-debris", 90, scene);
    debris.particleTexture = hazeStoneTexture(scene);
    debris.emitter = new Vector3();
    debris.startPositionFunction = dust.startPositionFunction;
    debris.startDirectionFunction = (_m, direction, particle) => {
      const f = this.dustFrom;
      if (!f) return direction.set(0, 0, 0);
      const dx = particle.position.x - f.at.x;
      const dz = particle.position.z - f.at.z;
      const d = Math.hypot(dx, dz) || 1;
      const speed = f.inward ? -d / 0.85 : f.radius * (0.9 + Math.random() * 0.9);
      direction.set((dx / d) * speed, f.inward ? 5 + Math.random() * 4 : 4 + Math.random() * 6, (dz / d) * speed);
    };
    debris.minEmitPower = 1;
    debris.maxEmitPower = 1;
    debris.gravity = new Vector3(0, -12, 0);
    debris.minLifeTime = 0.7;
    debris.maxLifeTime = 0.9;
    debris.minSize = 0.12;
    debris.maxSize = 0.34;
    debris.minAngularSpeed = -9;
    debris.maxAngularSpeed = 9;
    debris.color1 = new Color4(0.62, 0.55, 0.6, 1);
    debris.color2 = new Color4(0.45, 0.4, 0.46, 1);
    debris.colorDead = new Color4(0.5, 0.45, 0.5, 0);
    debris.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    debris.emitRate = 0;
    debris.start();
    // The beam gathering between his hands: a white-pink orb swelling, a glow round it, motes rushing in. Firing: rings of force
    // racing down the beam (the Hyper Beam's ripples) and a flare at his hands.
    const chargeOrb = sphere("haze-charge-orb", new Color3(1, 0.75, 0.95), 1);
    const chargeGlow = MeshBuilder.CreatePlane("haze-charge-glow", { size: 1 }, scene);
    chargeGlow.billboardMode = Mesh.BILLBOARDMODE_ALL;
    chargeGlow.material = glow(scene, "haze-charge-glow-mat", new Color3(1, 0.35, 0.8), 1, this.dot);
    const muzzle = MeshBuilder.CreatePlane("haze-muzzle", { size: 1 }, scene);
    muzzle.billboardMode = Mesh.BILLBOARDMODE_ALL;
    muzzle.material = glow(scene, "haze-muzzle-mat", new Color3(1, 0.6, 0.92), 1, this.dot);
    const beamPulses = [0, 1, 2, 3].map((i) => ring(`haze-beam-pulse-${i}`, i % 2 ? new Color3(1, 0.5, 0.85) : new Color3(1, 0.8, 0.97), 0.1));
    const chargeMotes = new ParticleSystem("haze-charge-motes", 90, scene);
    chargeMotes.particleTexture = this.dot;
    chargeMotes.emitter = new Vector3();
    chargeMotes.startPositionFunction = (_m, position) => {
      const c = this.beamCharge;
      if (!c) return position.set(0, -999, 0);
      const dir = new Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      position.copyFrom(c.at.add(dir.scale(1.3 + Math.random() * 0.6)));
    };
    chargeMotes.startDirectionFunction = (_m, direction, particle) => {
      const c = this.beamCharge;
      if (!c) return direction.set(0, 0, 0);
      direction.copyFrom(c.at.subtract(particle.position)).scaleInPlace(1 / 0.28);
    };
    chargeMotes.minEmitPower = 1;
    chargeMotes.maxEmitPower = 1;
    chargeMotes.minLifeTime = 0.27;
    chargeMotes.maxLifeTime = 0.28;
    chargeMotes.minSize = 0.05;
    chargeMotes.maxSize = 0.14;
    chargeMotes.color1 = new Color4(1, 0.45, 0.85, 1);
    chargeMotes.color2 = new Color4(1, 0.85, 1, 1);
    chargeMotes.colorDead = new Color4(1, 0.6, 0.95, 0);
    chargeMotes.blendMode = ParticleSystem.BLENDMODE_ADD;
    chargeMotes.emitRate = 0;
    chargeMotes.start();
    const meshes = [pullSphere, ...pullRings, aura, pushSphere, pushCore, pushRing, beamCore, beamOuter, beamHalo, beamThreads, ...portal, impact];
    meshes.push(chargeOrb, chargeGlow, muzzle, ...beamPulses);
    meshes.push(pullShell, auraShell, pushShell, pushEdge, vortex, pushDisc, footVortex);
    for (const m of meshes) {
      m.isPickable = false;
      m.parent = this.root;
      m.setEnabled(false);
    }
    // The pull's magnet: field lines looping out of him from over his head and back in at his feet, all the way round — as round a
    // magnet's poles — their light running along them, drawn in tighter as the pull closes.
    const magnet = new TransformNode("haze-magnet", scene);
    magnet.parent = this.root;
    const magnetTex = dashTexture(scene);
    const magnetMat = sprite(scene, "haze-magnet-mat", magnetTex, true);
    magnetMat.emissiveTexture = null; // (its colour its own pink; the texture only where it's lit along it)
    magnetMat.emissiveColor = new Color3(1, 0.4, 0.92);
    const LINES = 10;
    for (let i = 0; i < LINES; i++) {
      const line = fieldLine(scene, `haze-magnet-line-${i}`);
      line.material = magnetMat;
      line.rotation.y = (i / LINES) * Math.PI * 2;
      line.parent = magnet;
      line.isPickable = false;
    }
    magnet.setEnabled(false);
    this.hz = {
      ...{ magnet, magnetMat },
      ...{ pullSphere, pullRings, streaks, aura, auraMotes, pushSphere, pushCore, pushRing, hover, beamCore, beamOuter, beamHalo, beamThreads, portal, impact, sparks },
      ...{ pullShell, auraShell, pushShell, pushEdge, vortex, pushDisc, footVortex, dust, debris },
      ...{ chargeOrb, chargeGlow, chargeMotes, beamPulses, muzzle },
    };
    return this.hz;
  }

  /** Banshō Ten'in: from `at` (his feet), everyone within the pull's reach dragged in to him — a light blow (`hold`) to all in its reach every tick while it draws. */
  hazePull(at: Vector3, hold: number) {
    const h = this.hazeParts();
    this.pull = { at: at.clone(), t: 0, hold, tick: HAZE_MAGIC.pull.tick, caught: new Map() };
    // Its look: a mist racing out over the floor to its rim, lying there turning, drawing everything in — and a few stones dragged along with it.
    this.mist ??= new HazeMistFx(this.scene);
    this.mist.start(new Vector3(at.x, sampleGroundHeight(at.x, at.z, at.y), at.z), HAZE_MAGIC.pull.radius);
    h.streaks.emitRate = 0;
    this.dustFrom = { at: at.clone(), radius: HAZE_MAGIC.pull.radius, inward: true };
    h.dust.minLifeTime = 1.3;
    h.dust.maxLifeTime = 1.7;
    h.dust.emitRate = 6;
    h.debris.emitRate = 3;
    this.host.shake?.(0.1, 0.3);
  }

  private mist: HazeMistFx | null = null;

  /** He's let go of the pull before it's done (the push, at once): it ends here. */
  endHazePull() {
    const p = this.pull;
    if (!p || p.t >= HAZE_MAGIC.pull.seconds) return;
    p.t = HAZE_MAGIC.pull.seconds;
  }

  private updatePull(dt: number) {
    const p = this.pull;
    const h = this.hz;
    if (!p || !h) {
      this.mist?.update(dt);
      return;
    }
    p.t += dt;
    const total = HAZE_MAGIC.pull.seconds;
    const fade = HAZE_MAGIC.pull.fade;
    this.mist?.update(dt);
    // A light blow to everyone in its reach, every tick while it draws — steady, nothing big at its end (that's the push's).
    p.tick -= dt;
    if (p.tick <= 0 && p.t < total) {
      p.tick += HAZE_MAGIC.pull.tick;
      for (const e of this.host.enemies()) {
        if (e.isDead()) continue;
        const q = bodyAt(e, p.at);
        if (Math.hypot(q.x - p.at.x, q.z - p.at.z) < HAZE_MAGIC.pull.radius + bodyRadius(e)) this.host.hit(e, p.hold);
      }
    }
    const pull = HAZE_MAGIC.pull;
    // Done drawing (or let go): the mist fading where it lies.
    if (p.t >= total) {
      this.mist?.stop();
      h.dust.emitRate = 0;
      h.debris.emitRate = 0;
    }
    // Everything on it — whoever comes onto it later too — carried slowly round to the middle, at one steady pace (a few strides off him, in reach of the push), setting off gently as the mist gets there.
    const speed = (pull.radius - pull.stop) / total;
    const settle = Math.min(1, p.t / 0.8);
    for (const e of this.host.enemies()) {
      if (p.t >= total) break;
      if (e.isDead() || (e.sizeScale ?? 1) >= 2.5) continue;
      const q = e.getPosition();
      const dx = p.at.x - q.x;
      const dz = p.at.z - q.z;
      const d = Math.hypot(dx, dz);
      if (d > pull.radius + bodyRadius(e)) continue;
      if (!p.caught.has(e)) {
        p.caught.set(e, d);
        e.magicMove?.("pulled", total - p.t + pull.reach / pull.pace);
      }
      const stop = pull.stop + bodyRadius(e);
      if (d <= stop) continue;
      const step = Math.min(d - stop, speed * settle * dt);
      e.nudge?.((dx / d) * step, (dz / d) * step);
    }
    if (p.t >= total + fade) this.pull = null;
  }

  private auraSince = 0;

  /** The energy held round him (his middle — or null: none held). */
  hazeAura(at: Vector3 | null) {
    if (!at && !this.hz) return;
    const h = this.hazeParts();
    if (at && !h.aura.isEnabled()) this.auraSince = this.clock;
    h.aura.setEnabled(!!at);
    h.auraShell.setEnabled(!!at);
    h.auraMotes.emitRate = at ? 30 : 0;
    if (!at) return;
    // (Smooth: swelling in over a third of a second, then breathing slowly — its strands drifting round at a steady pace.)
    const grown = Math.min(1, (this.clock - this.auraSince) / 0.35);
    const ease = 1 - (1 - grown) * (1 - grown);
    // (Round his whole body — taller than wide, his feet to over his head — a see-through bubble he stands in.)
    const s = (1.2 + 0.035 * Math.sin(this.clock * 2.4)) * (0.4 + 0.6 * ease);
    h.aura.position.copyFrom(at);
    h.aura.scaling.set(s, s * 1.35, s);
    h.aura.visibility = (0.5 + 0.08 * Math.sin(this.clock * 1.8)) * ease;
    h.auraShell.position.copyFrom(at);
    h.auraShell.scaling.set(s * 1.03, s * 1.38, s * 1.03);
    h.auraShell.rotation.y = this.clock * 0.9;
    h.auraShell.rotation.x = 0.12 * Math.sin(this.clock * 0.7);
    h.auraShell.visibility = ease;
  }

  /**
   * Shinra Tensei: a sphere bursting out of him at `at` (his middle) — everyone within its reach hurt, reeling and thrown back, and
   * everything thrown at him near enough dissolved.
   */
  hazePush(at: Vector3, damage: number) {
    this.hazeParts();
    this.push = { at: at.clone(), t: 0 };
    const reach = HAZE_MAGIC.push.radius;
    for (const e of this.host.enemies()) {
      if (e.isDead()) continue;
      const p = bodyAt(e, at);
      const d = Math.hypot(p.x - at.x, p.z - at.z);
      if (d > reach + bodyRadius(e)) continue;
      if (heavyBlow(() => this.host.hit(e, damage * (1 - 0.35 * Math.min(1, d / reach)))) > 0) e.knockFlinch?.();
      const dir = d > 0.05 ? new Vector3((p.x - at.x) / d, 0, (p.z - at.z) / d) : new Vector3(Math.random() - 0.5, 0, Math.random() - 0.5).normalize();
      this.thrown.push({ e, dir, left: HAZE_MAGIC.push.knockSeconds });
      e.magicMove?.("thrown", HAZE_MAGIC.push.knockSeconds + 0.35);
    }
    this.host.dissolveProjectiles?.(at, reach * 1.6);
    const h = this.hz!;
    this.dustFrom = { at: at.clone(), radius: reach, inward: false };
    h.dust.minLifeTime = 0.5;
    h.dust.maxLifeTime = 0.95;
    h.dust.manualEmitCount = 70;
    h.debris.manualEmitCount = 18;
    this.shockwave(at, Vector3.Up(), "haze", 5);
    // The pull's own mist, flung back out of him in a splash.
    this.mist ??= new HazeMistFx(this.scene);
    this.mist.splash(new Vector3(at.x, sampleGroundHeight(at.x, at.z, at.y - 1.1), at.z), at, reach);
  }

  private updatePush(dt: number) {
    for (const t of this.thrown) {
      if (t.left <= 0 || t.e.isDead()) continue;
      const step = Math.min(t.left, dt);
      t.left -= dt;
      const speed = HAZE_MAGIC.push.knock / HAZE_MAGIC.push.knockSeconds;
      if ((t.e.sizeScale ?? 1) < 2.5) t.e.nudge?.(t.dir.x * speed * step, t.dir.z * speed * step);
    }
    if (this.thrown.length && this.thrown.every((t) => t.left <= 0)) this.thrown.length = 0;
    const p = this.push;
    const h = this.hz;
    if (!p || !h) return;
    p.t += dt;
    // Out to past its reach in a third of a second, fading as it goes; its heart a flash; the ground's ring racing out further.
    const k = Math.min(1, p.t / 0.35);
    const out = 1 - (1 - k) * (1 - k);
    // (The spheres no bigger than ~10 m across their reach, whatever the push's — past that they filled the view; the ground's ring
    // and disc show how far it goes.)
    const shown = Math.min(HAZE_MAGIC.push.radius, 9);
    const r = 0.6 + (shown * 1.1 - 0.6) * out;
    h.pushSphere.setEnabled(k < 1);
    h.pushSphere.position.copyFrom(p.at);
    h.pushSphere.scaling.setAll(r);
    // (Each shell faded out as it reaches the camera — past it, it washed the whole view pink.)
    const eye = this.scene.activeCamera?.globalPosition;
    const camDist = eye ? Vector3.Distance(eye, p.at) : 1e3;
    const short = (size: number) => Math.max(0, Math.min(1, (camDist - size) / Math.max(3, camDist * 0.6)));
    h.pushSphere.visibility = 0.42 * (1 - k) * short(r); // (faint: the mist flung out of him is the look now)
    h.pushShell.setEnabled(k < 1);
    h.pushShell.position.copyFrom(p.at);
    h.pushShell.scaling.setAll(r * 0.96);
    h.pushShell.rotation.y -= dt * 6;
    h.pushShell.visibility = (1 - k) * short(r);
    // (Its edge out ahead of it, quicker.)
    const ek = Math.min(1, p.t / 0.26);
    h.pushEdge.setEnabled(ek < 1);
    h.pushEdge.position.copyFrom(p.at);
    const edge = 0.8 + shown * 1.2 * (1 - (1 - ek) * (1 - ek));
    h.pushEdge.scaling.setAll(edge);
    h.pushEdge.visibility = (1 - ek * ek) * short(edge);
    const c = Math.min(1, p.t / 0.16);
    h.pushCore.setEnabled(c < 1);
    h.pushCore.position.copyFrom(p.at);
    h.pushCore.scaling.setAll(0.5 + 2.6 * c);
    h.pushCore.visibility = 1 - c;
    const g = Math.min(1, p.t / 0.5);
    // (No flat ring or disc on the ground any more: laid level over rising land they showed as hard straight bands. The splash of mist lies on the ground itself — see HazeMistFx.)
    h.pushRing.setEnabled(false);
    h.pushDisc.setEnabled(false);
    if (k >= 1 && c >= 1 && g >= 1) this.push = null;
  }

  /** Thrust up into the air from `at` (his feet): a ring of force under him. */
  hazeLift(at: Vector3) {
    const h = this.hazeParts();
    this.dustFrom = { at: at.clone(), radius: 3, inward: false };
    h.dust.minLifeTime = 0.5;
    h.dust.maxLifeTime = 0.8;
    h.dust.manualEmitCount = 50;
    h.debris.manualEmitCount = 12;
    this.shockwave(at.add(new Vector3(0, 0.15, 0)), Vector3.Up(), "haze", 1.6);
    this.burst("earth", new Vector3(at.x, sampleGroundHeight(at.x, at.z), at.z), 1.6);
  }

  /** Riding the air: force spilling down from under his feet (null: on the ground). */
  hazeHover(feet: Vector3 | null) {
    if (!feet && !this.hz) return;
    const h = this.hazeParts();
    h.hover.emitRate = feet ? 50 : 0;
    h.footVortex.setEnabled(!!feet);
    if (!feet) return;
    (h.hover.emitter as Vector3).copyFrom(feet);
    // (A wheel of force under his feet, holding him up.)
    h.footVortex.position.copyFrom(feet);
    const fs = 0.85 + 0.06 * Math.sin(this.clock * 6);
    h.footVortex.scaling.set(fs, 1, fs);
    h.footVortex.rotation.y += 0.12;
  }

  /**
   * The beam, this frame: from `from` along `dir`, `width` across (it grows as it's held — see PlayerController), hurting everyone in
   * it `dps` × its width's share a second. Null `from`: it's let go.
   */
  hazeBeam(from: Vector3 | null, dir: Vector3 | null, width: number, dps: number, dt: number) {
    if (!from || !dir) {
      if (this.beamOn && this.hz) {
        const h = this.hz;
        for (const m of [h.beamCore, h.beamOuter, h.beamHalo, h.beamThreads, ...h.portal, h.impact, ...h.beamPulses, h.muzzle]) m.setEnabled(false);
        h.sparks.emitRate = 0;
      }
      this.beamOn = false;
      return;
    }
    const h = this.hazeParts();
    this.beamOn = true;
    const d = dir.normalizeToNew();
    const length = Math.max(2, Math.min(HAZE_MAGIC.beam.range, this.host.worldHit(from, d, HAZE_MAGIC.beam.range) ?? HAZE_MAGIC.beam.range));
    const to = from.add(d.scale(length));
    const mid = Vector3.Center(from, to);
    const pitch = Math.acos(Math.max(-1, Math.min(1, d.y)));
    const yaw = Math.atan2(d.x, d.z);
    const flicker = 1 + 0.06 * Math.sin(this.clock * 40);
    for (const [mesh, across] of [
      [h.beamCore, width * 0.2],
      [h.beamOuter, width * 0.42],
      [h.beamThreads, width * 0.5],
      [h.beamHalo, width * 0.75],
    ] as const) {
      mesh.setEnabled(true);
      mesh.position.copyFrom(mid);
      mesh.rotation.set(pitch, yaw, 0);
      mesh.scaling.set(across * flicker, length, across * flicker);
    }
    const coreTex = (h.beamCore.material as StandardMaterial).emissiveTexture as DynamicTexture;
    coreTex.vScale = length / 8;
    coreTex.vOffset -= dt * 5;
    const threads = (h.beamThreads.material as StandardMaterial).emissiveTexture as DynamicTexture;
    threads.vScale = length / 6;
    threads.vOffset -= dt * 3;
    threads.uOffset += dt * 1.6;
    // The rings of force where it leaves his hand, spinning; the flare where it strikes, and its sparks.
    h.portal.forEach((ring, i) => {
      ring.setEnabled(true);
      ring.position.copyFrom(from.add(d.scale(0.4 + i * 0.35)));
      ring.rotation.set(pitch, yaw, this.clock * (3 + i));
      const s = (0.3 + 0.08 * width) * (1 + 0.25 * i) * (1 + 0.08 * Math.sin(this.clock * 12 + i));
      ring.scaling.set(s, 1, s);
    });
    h.impact.setEnabled(true);
    h.impact.position.copyFrom(to);
    h.impact.scaling.setAll(width * 2.6 * flicker);
    // Rings of force racing down it, one after another, swelling and fading as they go; the flare at his hands.
    h.beamPulses.forEach((ring, i) => {
      const t = (this.clock * 2.2 + i / h.beamPulses.length) % 1;
      ring.setEnabled(true);
      ring.position.copyFrom(from.add(d.scale(length * t)));
      ring.rotation.set(pitch, yaw, 0);
      const across = width * (0.3 + 0.25 * t);
      ring.scaling.set(across, 1.5, across);
      ring.visibility = 0.9 * (1 - t);
    });
    h.muzzle.setEnabled(true);
    h.muzzle.position.copyFrom(from);
    h.muzzle.scaling.setAll(width * (1.1 + 0.15 * Math.sin(this.clock * 30)));
    (h.sparks.emitter as Vector3).copyFrom(to);
    h.sparks.emitRate = 160;
    // Everyone in its path, hurt each tick.
    this.beamTick -= dt;
    if (this.beamTick > 0) return;
    this.beamTick = 0.12;
    for (const e of this.host.enemies()) {
      if (e.isDead()) continue;
      const t = alongSegment(chest(e, from, to.subtract(from).normalize()), from, to);
      if (t.distance > width * 0.5 + bodyRadius(e)) continue;
      if (heavyBlow(() => this.host.hit(e, dps * 0.12)) > 0) e.slow?.(0.6, 0.4);
    }
  }

  /** The beam gathering between his hands (`at`), `k` (0..1) of the way — null: done gathering, or let go. */
  hazeCharge(at: Vector3 | null, k = 0) {
    if (!at && !this.hz) return;
    const h = this.hazeParts();
    h.chargeOrb.setEnabled(!!at);
    h.chargeGlow.setEnabled(!!at);
    h.chargeMotes.emitRate = at ? 220 : 0;
    this.beamCharge = at ? { at: at.clone(), k } : null;
    if (!at) return;
    const size = 0.12 + 0.5 * k * k + 0.03 * Math.sin(this.clock * 40);
    h.chargeOrb.position.copyFrom(at);
    h.chargeOrb.scaling.setAll(size);
    h.chargeGlow.position.copyFrom(at);
    h.chargeGlow.scaling.setAll(0.6 + 2.4 * k);
    h.chargeGlow.visibility = 0.4 + 0.6 * k;
  }

  /** Made ready (see warm): every piece of it built, nothing shown. */
  private warmHaze() {
    this.hazeParts();
  }

  // ---------- Made ready ----------

  private warmed = new Set<MagicElement>();

  /**
   * Makes `element`'s spell ready before it's first cast — its meshes, its painted textures, its shaders — so the first cast doesn't
   * hitch (it did: a moment's stall as the fireball or the leaf storm first went). Cast once far below the world, then put away.
   */
  warm(element: MagicElement) {
    if (this.warmed.has(element)) return;
    this.warmed.add(element);
    // (With no one about to touch, and no burst shown: its pieces only made, never seen.)
    const host = this.host;
    this.host = { ...host, enemies: () => [] };
    this.warming = true;
    try {
      this.cast(element, new Vector3(0, -1000, 0), new Vector3(0, 0, 1), 0);
    } finally {
      this.host = host;
      this.warming = false;
    }
    this.clear();
    this.chipAt.length = 0;
    if (this.chips) this.chips.manualEmitCount = 0;
    for (const mesh of this.root.getChildMeshes(false)) {
      const source = (mesh as InstancedMesh).sourceMesh ?? mesh;
      source.material?.forceCompilation(source as Mesh);
    }
    for (const ps of this.scene.particleSystems) if (ps.name.startsWith("magic-")) ps.isReady();
    if (element === "fire") this.fire.warm();
    this.bursts.warmUp();
  }

  private warming = false;

  /** A burst of `element` (see ElementBursts) — not while a spell's only being made ready (see warm). */
  private burst(element: Parameters<ElementBursts["play"]>[0], at: Vector3, radius: number, blast = false) {
    if (!this.warming) this.bursts.play(element, at, radius, blast);
  }

  // ---------- Each frame ----------

  /**
   * The host as it is at each call — what the element powers are given. (warm() swaps in a host with no one about for a moment; a power
   * first made then kept that one for good, its blows touching no one.)
   */
  private liveHost: MagicHost = new Proxy({} as MagicHost, { get: (_t, key) => this.host[key as keyof MagicHost] });

  /** Thunder's, ice's, wind's and grass's second and third abilities (made the first time one's used). */
  private elementPowers: ElementPowers | null = null;
  get elements(): ElementPowers {
    return (this.elementPowers ??= new ElementPowers(this.liveHost));
  }

  /** The magic's own signs about him — taken up, put away, the jets under his feet in flight (made the first time one's needed). */
  private auraFx: MagicAuraFx | null = null;
  get fx(): MagicAuraFx {
    return (this.auraFx ??= new MagicAuraFx(this.scene, this.dot));
  }

  /** Kush's abilities (made the first time one's used). */
  private kushPowers: KushPowers | null = null;
  get kush(): KushPowers {
    return (this.kushPowers ??= new KushPowers(this.liveHost));
  }

  /** The float's lift for an element without its own: a burst of its colour from under his feet. */
  liftBurst(element: MagicElement, at: Vector3) {
    if (element === "lightning") {
      BoltFx.of(this.scene).blast(at, 2.4, "blue", 1);
      return;
    }
    this.shockwave(at.add(new Vector3(0, 0.3, 0)), Vector3.Up(), element, 3);
    this.burst(element === "ice" ? "frost" : element === "fire" ? "fire" : "earth", at, 2.5);
  }

  /** Fire's own abilities beyond the fireball (made the first time one's used). */
  private firePowers: FirePowers | null = null;
  get fire(): FirePowers {
    return (this.firePowers ??= new FirePowers(this.liveHost));
  }

  update(dt: number) {
    this.clock += dt;
    this.firePowers?.update(dt);
    this.elementPowers?.update(dt);
    this.kushPowers?.update(dt);
    this.auraFx?.update(dt);
    this.updateWaves(dt);
    this.updateRing(dt);
    this.updateSpikes(dt);
    this.updateStorm(dt);
    this.updateWindBarrier(dt);
    this.updateBlades(dt);
    this.updateTornado(dt);
    this.updatePull(dt);
    this.updatePush(dt);
    this.bursts.update(dt);
  }

  /** Everything loosed gone at once (a cutscene, death); the marker and the hands out. */
  clear() {
    this.firePowers?.clear();
    this.elementPowers?.clear();
    this.kushPowers?.clear();
    this.auraFx?.clear();
    this.aim(null, null, null);
    this.hands(null, null, null);
    for (const w of this.waves) {
      w.age = 99;
      w.mesh.setEnabled(false);
    }
    if (this.barrier) {
      this.barrier.t = WIND.barrier + 1;
      this.barrier.disc.setEnabled(false);
    }
    if (this.ring) this.ring.mesh.setEnabled(false);
    if (this.storm) {
      this.storm.age = ICE.storm;
      this.storm.root.setEnabled(false);
      this.storm.snow.emitRate = 0;
    }
    for (const s of this.spikes) {
      s.live = false;
      s.mesh.setEnabled(false);
    }
    if (this.tornado) {
      this.tornado.live = false;
      this.tornado.root.setEnabled(false);
      this.tornado.leaves.emitRate = 0;
    }
    for (const b of this.blades) {
      b.live = false;
      b.root.setEnabled(false);
      b.trail.emitRate = 0;
    }
    if (this.hz) {
      const h = this.hz;
      this.pull = null;
      this.mist?.clear();
      this.push = null;
      this.thrown.length = 0;
      h.streaks.emitRate = 0;
      h.hover.emitRate = 0;
      h.auraMotes.emitRate = 0;
      for (const m of [h.pullSphere, ...h.pullRings, h.aura, h.pushSphere, h.pushCore, h.pushRing]) m.setEnabled(false);
      this.hazeBeam(null, null, 0, 0, 0);
    }
  }

  dispose() {
    this.root.dispose(false, true);
    const systems = [
      this.storm?.snow,
      ...this.handFx,
      ...this.blades.map((b) => b.trail),
      this.hz?.streaks,
      this.hz?.auraMotes,
      this.hz?.hover,
      this.hz?.sparks,
      this.chips,
      this.tornado?.leaves,
      this.tornado?.burst,
    ];
    for (const ps of systems) ps?.dispose(false);
    for (const g of this.handGlow) g.dispose(false, true);
    this.bursts.dispose();
    this.dot.dispose();
  }
}

/** `d` turned `yaw` radians round the up axis. */
function turned(d: Vector3, yaw: number): Vector3 {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return new Vector3(d.x * c + d.z * s, d.y, -d.x * s + d.z * c).normalize();
}

export function glow(scene: Scene, name: string, colour: Color3, alpha: number, texture?: DynamicTexture): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = Color3.Black();
  m.specularColor = Color3.Black();
  m.emissiveColor = colour.clone();
  m.disableLighting = true;
  m.alpha = alpha;
  if (texture) m.opacityTexture = texture;
  m.alphaMode = 1; // additive
  return m;
}

export function softDot(scene: Scene): DynamicTexture {
  const size = 64;
  const tex = new DynamicTexture("magic-dot", size, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.35, "rgba(255,255,255,0.5)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  tex.update();
  tex.hasAlpha = true;
  return tex;
}

/** How near `p` comes to the segment from `a` to `b`: the distance, how far along it (0..1), and the nearest point on it. */
function alongSegment(p: Vector3, a: Vector3, b: Vector3): { distance: number; along: number; point: Vector3 } {
  const ab = b.subtract(a);
  const l2 = ab.lengthSquared();
  const along = l2 < 1e-6 ? 0 : Math.max(0, Math.min(1, Vector3.Dot(p.subtract(a), ab) / l2));
  const point = a.add(ab.scale(along));
  return { distance: Vector3.Distance(p, point), along, point };
}

/** An unlit picture: its colour and its see-through both from `tex` (blended over what's behind — or added to it, glowing). */
export function sprite(scene: Scene, name: string, tex: DynamicTexture, additive = false): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.disableLighting = true;
  m.diffuseColor = Color3.Black();
  m.specularColor = Color3.Black();
  m.emissiveTexture = tex;
  m.opacityTexture = tex;
  m.backFaceCulling = false;
  m.disableDepthWrite = true;
  if (additive) m.alphaMode = 1;
  return m;
}

/** A canvas to paint on, cleared: its size, and what to paint. */
export function painted(scene: Scene, name: string, w: number, h: number, paint: (ctx: CanvasRenderingContext2D) => void): DynamicTexture {
  const tex = new DynamicTexture(name, { width: w, height: h }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, w, h);
  paint(ctx);
  tex.update();
  tex.hasAlpha = true;
  return tex;
}

/** The wind slash (along it: u, round the crescent; v from its sharp edge out to its feathered back): white, streaked, cyan-edged. */
export function slashTexture(scene: Scene, tint?: string): DynamicTexture {
  return painted(scene, tint ? "magic-slash-tinted" : "magic-slash", 256, 64, (ctx) => {
    // The bright edge.
    const edge = ctx.createLinearGradient(0, 0, 0, 64);
    edge.addColorStop(0, "rgba(255,255,255,1)");
    edge.addColorStop(0.18, "rgba(230,250,255,0.95)");
    edge.addColorStop(0.45, "rgba(170,230,240,0.35)");
    edge.addColorStop(1, "rgba(150,220,235,0)");
    ctx.fillStyle = edge;
    ctx.fillRect(0, 0, 256, 64);
    // Feathered streaks off its back.
    for (let i = 0; i < 90; i++) {
      const x = Math.random() * 256;
      const len = 20 + Math.random() * 60;
      const y = 6 + Math.random() * 50;
      ctx.strokeStyle = `rgba(235,252,255,${0.25 + Math.random() * 0.5})`;
      ctx.lineWidth = 1 + Math.random() * 1.5;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + len, y + 2);
      ctx.stroke();
    }
    // (Tinted, for the leaf storm's: its colour over all that's painted.)
    if (tint) {
      ctx.globalCompositeOperation = "source-atop";
      ctx.fillStyle = tint;
      ctx.fillRect(0, 0, 256, 64);
    }
    // Fading off at both its tips.
    ctx.globalCompositeOperation = "destination-in";
    const tips = ctx.createLinearGradient(0, 0, 256, 0);
    tips.addColorStop(0, "rgba(0,0,0,0)");
    tips.addColorStop(0.2, "rgba(0,0,0,1)");
    tips.addColorStop(0.8, "rgba(0,0,0,1)");
    tips.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = tips;
    ctx.fillRect(0, 0, 256, 64);
  });
}

/**
 * Two crescents of wind, the curve of each leading — its middle out in front (+z, the way they fly), its tips swept back behind —
 * a sharp bright edge along the front, feathered off behind it (v); lying nearly flat, one canted above the other.
 */
function crescents(single = false): VertexData {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const N = 32;
  for (const [lift, roll, radius, ahead] of (single
    ? [[0, 0, 2.4, 0]]
    : [
        [0.35, 0.62, 2.4, 0],
        [-0.25, -0.52, 2.1, -0.7],
      ]) as [number, number, number, number][]) {
    const base = positions.length / 3;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const a = (-0.5 + t) * Math.PI * 0.85;
      const thick = 0.12 + 0.8 * Math.sin(t * Math.PI);
      for (const [v, r] of [
        [0, radius],
        [1, radius - thick],
      ] as const) {
        // (Round its arc, lying flat — its middle the furthest forward — then canted about the way it flies.)
        const x0 = Math.sin(a) * r;
        const z = Math.cos(a) * r - radius + ahead;
        const x = x0 * Math.cos(roll);
        const y = x0 * Math.sin(roll) + lift;
        positions.push(x, y, z);
        uvs.push(t, v);
      }
    }
    for (let i = 0; i < N; i++) {
      const p = base + i * 2;
      indices.push(p, p + 1, p + 2, p + 1, p + 3, p + 2);
    }
  }
  const data = new VertexData();
  data.positions = positions;
  data.uvs = uvs;
  data.indices = indices;
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  data.normals = normals;
  return data;
}

/**
 * The slashes inside the leaf storm, in its own space (its point at +y, its base 1 across at y −0.5): arcs of cutting wind round
 * its axis at different heights, each a sharp edge feathered inward, a third of the way round or so.
 */
export function stormSlashes(): VertexData {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const N = 20;
  for (const [y, start, sweep] of [
    [-0.36, 0, 2.4],
    [-0.18, 2.3, 2.2],
    [0, 4.4, 2],
    [0.18, 1.2, 1.8],
    [0.32, 3.6, 1.6],
  ] as const) {
    const base = positions.length / 3;
    const outer = (0.5 - y) * 0.48;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const a = start + t * sweep;
      const thick = outer * (0.12 + 0.3 * Math.sin(t * Math.PI));
      for (const [v, r] of [
        [0, outer],
        [1, outer - thick],
      ] as const) {
        positions.push(Math.cos(a) * r, y + t * 0.06, Math.sin(a) * r);
        uvs.push(t, v);
      }
    }
    for (let i = 0; i < N; i++) {
      const p = base + i * 2;
      indices.push(p, p + 1, p + 2, p + 1, p + 3, p + 2);
    }
  }
  const data = new VertexData();
  data.positions = positions;
  data.uvs = uvs;
  data.indices = indices;
  return data;
}

/** The ring of wind round his feet: feathered streaks swirling round a circle. */
function windRingTexture(scene: Scene): DynamicTexture {
  return painted(scene, "magic-wind-ring", 256, 256, (ctx) => {
    ctx.lineCap = "round";
    for (let i = 0; i < 60; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 100 + Math.random() * 22;
      ctx.strokeStyle = `rgba(235,252,255,${0.3 + Math.random() * 0.6})`;
      ctx.lineWidth = 1.5 + Math.random() * 3;
      ctx.beginPath();
      ctx.arc(128, 128, r, a, a + 0.3 + Math.random() * 0.7);
      ctx.stroke();
    }
  });
}

/** The leaf storm's funnel: bright yellow-green streaks of wind wound round it, glowing (its spin makes them swirl). */
export function spiralTexture(scene: Scene): DynamicTexture {
  return painted(scene, "magic-spiral", 256, 256, (ctx) => {
    ctx.lineCap = "round";
    ctx.shadowColor = "rgba(190,255,90,1)";
    ctx.shadowBlur = 12;
    for (let i = 0; i < 16; i++) {
      const y = Math.random() * 256;
      const x = Math.random() * 256;
      const len = 60 + Math.random() * 150;
      ctx.strokeStyle = `rgba(${200 + Math.floor(Math.random() * 55)},255,${90 + Math.floor(Math.random() * 80)},${0.5 + Math.random() * 0.5})`;
      ctx.lineWidth = 2 + Math.random() * 6;
      for (const shift of [0, -256]) {
        ctx.beginPath();
        ctx.moveTo(x + shift, y);
        ctx.quadraticCurveTo(x + shift + len / 2, y - 10, x + shift + len, y - 24);
        ctx.stroke();
      }
    }
  });
}

/** The wind's cut (along it: u, round the crescent; v from its edge out to its back): one thin bright line, and behind it only long, faint, broken streaks of air. */
export function windCutTexture(scene: Scene): DynamicTexture {
  return painted(scene, "magic-wind-cut", 256, 64, (ctx) => {
    const edge = ctx.createLinearGradient(0, 0, 0, 64);
    edge.addColorStop(0, "rgba(255,255,255,0.95)");
    edge.addColorStop(0.07, "rgba(235,250,255,0.6)");
    edge.addColorStop(0.2, "rgba(190,235,250,0.1)");
    edge.addColorStop(1, "rgba(180,230,250,0)");
    ctx.fillStyle = edge;
    ctx.fillRect(0, 0, 256, 64);
    ctx.lineCap = "round";
    for (let i = 0; i < 46; i++) {
      const y = 5 + Math.random() * Math.random() * 56;
      const x = Math.random() * 230;
      const len = 30 + Math.random() * 110;
      const g = ctx.createLinearGradient(x, 0, x + len, 0);
      const a = (0.1 + Math.random() * 0.34) * (1 - y / 70);
      g.addColorStop(0, "rgba(230,250,255,0)");
      g.addColorStop(0.5, `rgba(230,250,255,${a.toFixed(3)})`);
      g.addColorStop(1, "rgba(230,250,255,0)");
      ctx.strokeStyle = g;
      ctx.lineWidth = 0.6 + Math.random() * 1.5;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + len / 2, y + (Math.random() - 0.5) * 7, x + len, y + (Math.random() - 0.5) * 5);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = "destination-in";
    const tips = ctx.createLinearGradient(0, 0, 256, 0);
    tips.addColorStop(0, "rgba(0,0,0,0)");
    tips.addColorStop(0.16, "rgba(0,0,0,1)");
    tips.addColorStop(0.84, "rgba(0,0,0,1)");
    tips.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = tips;
    ctx.fillRect(0, 0, 256, 64);
  });
}

/** Air streaming (along it: u, tiling so it can scroll): thin wavering threads, gaps between. */
function windWakeTexture(scene: Scene): DynamicTexture {
  const tex = painted(scene, "magic-wind-wake", 256, 64, (ctx) => {
    ctx.lineCap = "round";
    for (let i = 0; i < 26; i++) {
      const y = 6 + Math.random() * 52;
      const x = Math.random() * 256;
      const len = 50 + Math.random() * 130;
      const a = 0.16 + Math.random() * 0.5;
      const wob = (Math.random() - 0.5) * 12;
      for (const shift of [0, -256]) {
        const g = ctx.createLinearGradient(x + shift, 0, x + shift + len, 0);
        g.addColorStop(0, "rgba(235,250,255,0)");
        g.addColorStop(0.5, `rgba(235,250,255,${a.toFixed(3)})`);
        g.addColorStop(1, "rgba(235,250,255,0)");
        ctx.strokeStyle = g;
        ctx.lineWidth = 0.8 + Math.random() * 2;
        ctx.beginPath();
        ctx.moveTo(x + shift, y);
        ctx.bezierCurveTo(x + shift + len * 0.3, y + wob, x + shift + len * 0.7, y - wob, x + shift + len, y);
        ctx.stroke();
      }
    }
  });
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  return tex;
}

/** The wake behind a blade: three long ribbons of air bending away from it, lying nearly flat, spread across its width, fading off behind. */
function windWake(): VertexData {
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const N = 12;
  for (const [x, y, width, length, bend] of [
    [0, 0.05, 1.5, 9, 0.5],
    [-1.5, -0.1, 0.8, 6.5, -0.9],
    [1.5, 0.15, 0.8, 6.5, 0.9],
  ] as const) {
    const base = positions.length / 3;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const cx = x + bend * t * t;
      const cz = -0.3 - t * length;
      const w = (width / 2) * (1 - t * 0.5);
      positions.push(cx - w, y, cz, cx + w, y + 0.06, cz);
      uvs.push(t * 2, 0, t * 2, 1);
      const a = Math.min(1, t / 0.12) * (1 - t) ** 1.3;
      colors.push(1, 1, 1, a, 1, 1, 1, a);
    }
    for (let i = 0; i < N; i++) {
      const p = base + i * 2;
      indices.push(p, p + 1, p + 2, p + 1, p + 3, p + 2);
    }
  }
  const data = new VertexData();
  data.positions = positions;
  data.uvs = uvs;
  data.colors = colors;
  data.indices = indices;
  data.normals = positions.map((_, i) => (i % 3 === 1 ? 1 : 0));
  return data;
}

/** Wind turning about a point: fine curved threads round a calm middle. */
export function windSwirlTexture(scene: Scene): DynamicTexture {
  return painted(scene, "magic-wind-swirl", 256, 256, (ctx) => {
    ctx.lineCap = "round";
    for (let i = 0; i < 52; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 24 + Math.random() * 98;
      ctx.strokeStyle = `rgba(235,250,255,${(0.12 + Math.random() * 0.5).toFixed(3)})`;
      ctx.lineWidth = 0.7 + Math.random() * 2.2;
      ctx.beginPath();
      ctx.arc(128, 128, r, a, a + 0.5 + Math.random() * 1.3);
      ctx.stroke();
    }
  });
}

/** A storm of leaves (round it: u; along it: v — tiles round): dark green wind, paler streaks wound through it, leaves caught up in it. */
export function leafStormTexture(scene: Scene): DynamicTexture {
  return painted(scene, "magic-leaf-storm", 512, 256, (ctx) => {
    const wrap = (x: number, draw: (x: number) => void) => [x - 512, x, x + 512].forEach(draw);
    for (let i = 0; i < 60; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 256;
      const len = 90 + Math.random() * 220;
      const dark = Math.random() < 0.45;
      const shade = dark
        ? `rgba(${28 + Math.random() * 30},${90 + Math.random() * 50},${25 + Math.random() * 20},`
        : `rgba(${140 + Math.random() * 70},${215 + Math.random() * 40},${70 + Math.random() * 60},`;
      const alpha = dark ? 0.32 + Math.random() * 0.4 : 0.14 + Math.random() * 0.4;
      ctx.lineCap = "round";
      ctx.lineWidth = dark ? 5 + Math.random() * 15 : 1 + Math.random() * 3.5;
      wrap(x, (px) => {
        const g = ctx.createLinearGradient(px, 0, px + len, 0);
        g.addColorStop(0, `${shade}0)`);
        g.addColorStop(0.5, `${shade}${alpha.toFixed(3)})`);
        g.addColorStop(1, `${shade}0)`);
        ctx.strokeStyle = g;
        ctx.beginPath();
        ctx.moveTo(px, y);
        ctx.quadraticCurveTo(px + len / 2, y - 12, px + len, y - 30);
        ctx.stroke();
      });
    }
    // The leaves.
    for (let i = 0; i < 70; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 256;
      const s = 5 + Math.random() * 9;
      const rot = -0.3 + (Math.random() - 0.5) * 1.4;
      const fill = `rgb(${50 + Math.random() * 110},${140 + Math.random() * 90},${35 + Math.random() * 35})`;
      wrap(x, (px) => {
        ctx.save();
        ctx.translate(px, y);
        ctx.rotate(rot);
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.moveTo(-s, 0);
        ctx.quadraticCurveTo(0, -s * 0.55, s, 0);
        ctx.quadraticCurveTo(0, s * 0.55, -s, 0);
        ctx.fill();
        ctx.strokeStyle = "rgba(225,255,175,0.7)";
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(-s, 0);
        ctx.lineTo(s, 0);
        ctx.stroke();
        ctx.restore();
      });
    }
  });
}

/** A funnel's ends thinned away (its v the cylinder's own height): no hard rim at its mouth or its point. */
export function softenFunnel(mesh: Mesh) {
  const pos = mesh.getVerticesData(VertexBuffer.PositionKind)!;
  const ys = pos.filter((_, i) => i % 3 === 1);
  const low = Math.min(...ys);
  const high = Math.max(...ys);
  const colours: number[] = [];
  for (let i = 1; i < pos.length; i += 3) {
    const t = (pos[i] - low) / (high - low || 1);
    colours.push(1, 1, 1, Math.min(1, t / 0.14) * Math.min(1, (1 - t) / 0.22));
  }
  mesh.setVerticesData(VertexBuffer.ColorKind, colours);
  mesh.hasVertexAlpha = true;
}

/** A mint leaf for the storm: rich green, lighter down its middle, a pale midrib and veins. */
export function leafTexture(scene: Scene): DynamicTexture {
  return painted(scene, "magic-leaf", 64, 64, (ctx) => {
    const g = ctx.createLinearGradient(10, 0, 54, 0);
    g.addColorStop(0, "#2f8a1c");
    g.addColorStop(0.5, "#6ed23a");
    g.addColorStop(1, "#2a7d18");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(32, 3);
    ctx.quadraticCurveTo(60, 26, 32, 61);
    ctx.quadraticCurveTo(4, 26, 32, 3);
    ctx.fill();
    ctx.strokeStyle = "rgba(210,255,170,0.85)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(32, 6);
    ctx.lineTo(32, 58);
    for (let k = 0; k < 4; k++) {
      const y = 16 + k * 10;
      ctx.moveTo(32, y);
      ctx.lineTo(20, y - 6);
      ctx.moveTo(32, y);
      ctx.lineTo(44, y - 6);
    }
    ctx.stroke();
  });
}

/**
 * The blizzard's torrent (round it: u; out along it: v, from its point): streaks of white wind racing out, blue between, its far end
 * fading — and jagged white glints of ice through it.
 */
function blizzardTexture(scene: Scene): DynamicTexture {
  return painted(scene, "magic-blizzard", 256, 256, (ctx) => {
    ctx.lineCap = "round";
    for (let i = 0; i < 70; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      const len = 40 + Math.random() * 130;
      ctx.strokeStyle = `rgba(${215 + Math.floor(Math.random() * 40)},${240 + Math.floor(Math.random() * 15)},255,${0.25 + Math.random() * 0.6})`;
      ctx.lineWidth = 1.5 + Math.random() * 7;
      for (const shift of [0, -256, 256]) {
        ctx.beginPath();
        ctx.moveTo(x, y + shift);
        ctx.lineTo(x + (Math.random() - 0.5) * 6, y + shift + len);
        ctx.stroke();
      }
    }
    // Shards of ice: sharp white slivers.
    ctx.fillStyle = "rgba(255,255,255,0.95)";
    for (let i = 0; i < 26; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      const l = 8 + Math.random() * 16;
      ctx.beginPath();
      ctx.moveTo(x, y - l);
      ctx.lineTo(x + 2.5, y);
      ctx.lineTo(x, y + l * 0.5);
      ctx.lineTo(x - 2.5, y);
      ctx.fill();
    }
  });
}

/** The lightning's great beam (round it: u; along it: v): white-blue, bright speed-lines racing along it, the rest softer between. */
function beamCoreTexture(scene: Scene): DynamicTexture {
  return painted(scene, "magic-beam-core", 128, 256, (ctx) => {
    ctx.fillStyle = "rgba(190,235,255,0.55)";
    ctx.fillRect(0, 0, 128, 256);
    ctx.lineCap = "round";
    for (let i = 0; i < 60; i++) {
      const x = Math.random() * 128;
      const y = Math.random() * 256;
      const len = 30 + Math.random() * 110;
      ctx.strokeStyle = `rgba(255,255,255,${0.35 + Math.random() * 0.6})`;
      ctx.lineWidth = 1.5 + Math.random() * 4;
      for (const shift of [0, -256, 256]) {
        ctx.beginPath();
        ctx.moveTo(x, y + shift);
        ctx.lineTo(x, y + shift + len);
        ctx.stroke();
      }
    }
  });
}

/** A lightning bolt's line, `length` m along +y: zig-zagging `jag` m off it, pinned at both ends. */
export function jaggedPath(points: number, jag: number, length: number): Vector3[] {
  const out: Vector3[] = [];
  let x = 0;
  let y = 0;
  for (let i = 0; i < points; i++) {
    const t = i / (points - 1);
    const pin = Math.sin(t * Math.PI); // (0 at its ends)
    x += (Math.random() - 0.5) * jag;
    y += (Math.random() - 0.5) * jag;
    x *= 0.8;
    y *= 0.8;
    out.push(new Vector3(x * pin, t * length, y * pin));
  }
  return out;
}

/** Strands of force over a Haze sphere (round it: u, tiling; pole to pole: v) — magenta, pink and a pale cyan, wavering. */
function hazeSwirlTexture(scene: Scene): DynamicTexture {
  return painted(scene, "magic-haze-swirl", 256, 128, (ctx) => {
    const colours = ["255,90,220", "235,150,255", "200,240,255", "255,200,250"];
    ctx.lineCap = "round";
    for (let i = 0; i < 22; i++) {
      const y0 = 10 + Math.random() * 108;
      const amp = 4 + Math.random() * 14;
      const waves = 1 + Math.floor(Math.random() * 3); // (whole waves: it meets itself round the sphere)
      const phase = Math.random() * Math.PI * 2;
      ctx.strokeStyle = `rgba(${colours[i % colours.length]},${0.25 + Math.random() * 0.55})`;
      ctx.lineWidth = 1 + Math.random() * 3.5;
      ctx.beginPath();
      for (let x = 0; x <= 256; x += 4) {
        const y = y0 + amp * Math.sin((x / 256) * Math.PI * 2 * waves + phase);
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  });
}

/** A vortex seen from above: arms of force wheeling in to a bright heart, fading out to nothing at its rim. */
function hazeVortexTexture(scene: Scene): DynamicTexture {
  return painted(scene, "magic-haze-vortex", 256, 256, (ctx) => {
    const c = 128;
    const heart = ctx.createRadialGradient(c, c, 0, c, c, 128);
    heart.addColorStop(0, "rgba(230,245,255,0.8)");
    heart.addColorStop(0.12, "rgba(255,120,235,0.3)");
    heart.addColorStop(0.45, "rgba(200,60,200,0.05)");
    heart.addColorStop(1, "rgba(200,60,200,0)");
    ctx.fillStyle = heart;
    ctx.fillRect(0, 0, 256, 256);
    ctx.lineCap = "round";
    const arms = 7;
    for (let i = 0; i < arms * 2; i++) {
      const a0 = (i / (arms * 2)) * Math.PI * 2;
      const bright = i % 2 === 0;
      for (let t = 0.06; t < 0.98; t += 0.02) {
        const r = t * 124;
        const a = a0 + t * 4.2;
        const r2 = (t + 0.02) * 124;
        const a2 = a0 + (t + 0.02) * 4.2;
        const fade = Math.sin(t * Math.PI);
        ctx.strokeStyle = bright ? `rgba(255,${160 + 80 * (1 - t)},255,${0.7 * fade})` : `rgba(200,235,255,${0.35 * fade})`;
        ctx.lineWidth = (bright ? 7 : 3) * (1 - 0.6 * t);
        ctx.beginPath();
        ctx.moveTo(c + Math.cos(a) * r, c + Math.sin(a) * r);
        ctx.lineTo(c + Math.cos(a2) * r2, c + Math.sin(a2) * r2);
        ctx.stroke();
      }
    }
  });
}

/** A chip of stone, torn up by the pull and the push: a jagged grey shard, lit along one edge. */
function hazeStoneTexture(scene: Scene): DynamicTexture {
  return painted(scene, "magic-haze-stone", 32, 32, (ctx) => {
    ctx.fillStyle = "rgba(150,140,150,1)";
    ctx.beginPath();
    ctx.moveTo(6, 10);
    ctx.lineTo(16, 3);
    ctx.lineTo(28, 9);
    ctx.lineTo(26, 24);
    ctx.lineTo(13, 29);
    ctx.lineTo(4, 21);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "rgba(220,210,220,1)";
    ctx.beginPath();
    ctx.moveTo(6, 10);
    ctx.lineTo(16, 3);
    ctx.lineTo(18, 12);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "rgba(90,80,95,1)";
    ctx.beginPath();
    ctx.moveTo(26, 24);
    ctx.lineTo(13, 29);
    ctx.lineTo(17, 18);
    ctx.closePath();
    ctx.fill();
  });
}

/** Threads of every element wound through the Haze beam (round it: u; along it: v): fire, frost, lightning, leaf, spirit, wind. */
function threadsTexture(scene: Scene): DynamicTexture {
  return painted(scene, "magic-haze-threads", 256, 256, (ctx) => {
    const colours = ["255,140,40", "140,225,255", "120,170,255", "110,235,120", "190,90,255", "235,250,255"];
    ctx.lineCap = "round";
    colours.forEach((rgb, i) => {
      ctx.strokeStyle = `rgba(${rgb},0.75)`;
      ctx.lineWidth = 5;
      const x0 = (i / colours.length) * 256;
      for (const shift of [-256, 0, 256]) {
        ctx.beginPath();
        ctx.moveTo(x0 + shift, 0);
        ctx.lineTo(x0 + shift + 256, 256); // (diagonal: wound round the beam)
        ctx.stroke();
      }
    });
  });
}

/**
 * One of the pull's magnet field lines: a thin tube looping out of a point over his head (0, 0.42, 0) — out to 1 m at half its
 * height — and back in at his feet (the origin), scaled as the field closes. Its UVs run round it (u) and along it (v), for the dash
 * texture's light running along it.
 */
function fieldLine(scene: Scene, name: string): Mesh {
  const steps = 28;
  const sides = 5;
  const radius = 0.0035;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const at = (t: number) => {
    const a = Math.PI * t;
    return new Vector3(Math.sin(a), (0.42 * (1 + Math.cos(a))) / 2, 0);
  };
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = at(t);
    const tangent = at(Math.min(1, t + 0.01))
      .subtract(at(Math.max(0, t - 0.01)))
      .normalize();
    const side = new Vector3(0, 0, 1);
    const normal = Vector3.Cross(tangent, side).normalize();
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const off = normal.scale(Math.cos(a) * radius).add(side.scale(Math.sin(a) * radius));
      positions.push(p.x + off.x, p.y + off.y, p.z + off.z);
      uvs.push(k / sides, t * 3);
    }
  }
  for (let i = 0; i < steps; i++) {
    for (let k = 0; k < sides; k++) {
      const a = i * (sides + 1) + k;
      const b = a + sides + 1;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const mesh = new Mesh(name, scene);
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.uvs = uvs;
  data.applyToMesh(mesh);
  return mesh;
}

/** The field lines' light: bright dashes along them (v), soft between. */
function dashTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture("haze-magnet-dash", { width: 8, height: 64 }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const g = ctx.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, "rgba(255,255,255,0.15)");
  g.addColorStop(0.35, "rgba(255,255,255,1)");
  g.addColorStop(0.5, "rgba(255,255,255,0.9)");
  g.addColorStop(0.75, "rgba(255,255,255,0.12)");
  g.addColorStop(1, "rgba(255,255,255,0.15)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 8, 64);
  tex.update();
  tex.hasAlpha = true;
  tex.wrapV = 1;
  return tex;
}
