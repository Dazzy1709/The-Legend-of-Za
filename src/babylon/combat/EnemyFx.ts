// src/babylon/combat/EnemyFx.ts
// What the enemies throw and shake, as it looks and lands — all of it pooled, nothing made mid-fight:
//  - the mages' blue fire orbs: shot straight and fast at the player, on until they meet him, the ground or a wall, and bursting there in a small blue flash of flame that hurts him if he's in it. A moment before one lands a very faint circle
//    shows where (and how wide) — a warning, not a target painted on him.
//  - a mutant's landing: a ring of shock, a cloud of dust and clods of earth thrown up round it as it comes down from its leap.
//  - a mutant's blow: a gust — a great crescent of air swept through, streaks of wind blown on out of it and dust kicked up off the
//    ground in front (see gust).
// EnemyManager launches them and is told what landed on the player.

import { EnemyMoveFx } from "./EnemyMoveFx";
import {
  Color3,
  Color4,
  DynamicTexture,
  type Material,
  Mesh,
  MeshBuilder,
  ParticleSystem,
  Quaternion,
  type Scene,
  SceneLoader,
  StandardMaterial,
  TransformNode,
  Vector3,
  VertexData,
} from "@babylonjs/core";
import { WEAPONS_FOLDER } from "../../content/assetPaths";
import { sampleGroundHeight } from "../world/TerrainBuilder";
import { rayHitDistance } from "../core/ColliderIndex";
import type { EnemyWarning } from "./Enemy";

/** An orb's burst reaches this far (m) — what its warning circle shows. */
export const ORB_BLAST_RADIUS = 1.35;
/** How fast it flies (m/s, in a straight line), and how far it goes at most. */
const ORB_SPEED = 26;
const ORB_RANGE = 45;
/** Its warning circle comes up this long before it lands (s). */
const ORB_WARNING = 0.5;
const ORB_POOL = 10;
const BURST_POOL = 5;
const WAVE_POOL = 4;
const SWOOSH_POOL = 6;
const GUST_POOL = 3;
/** A mutant's gust lasts this long (s) — longer than a man's swoosh, as its arm's longer. */
const GUST_LIFE = 0.42;
/** A swoosh's life (s), and the arc it sweeps through (radians either side of the way it's swung). */
const SWOOSH_LIFE = 0.26;
const SWOOSH_SWEEP = 1.1;

/**
 * What's thrown: a mage's orb; a Stoner's magic fist (thrown from its punch, bursting where it lands) or its great slam fist (driven
 * down into the ground before it, bursting wide); or an archer's arrow (no burst: it strikes whom it hits, else sticks in the ground).
 */
const NOBODY: Vector3[] = [];

export type ShotKind = "orb" | "fist" | "slam" | "arrow";
/** Each kind's flight speed (m/s) and burst (m: how far round where it lands it hurts; 0: only whom it strikes). */
const SHOTS: Record<ShotKind, { speed: number; blast: number }> = {
  orb: { speed: ORB_SPEED, blast: ORB_BLAST_RADIUS },
  fist: { speed: 21, blast: 1.9 },
  slam: { speed: 17, blast: 3.4 },
  arrow: { speed: 30, blast: 0 }, // (fast, but slow enough to be seen coming)
};

interface Orb {
  kind: ShotKind;
  /** Its looks, one per kind (shown as it's thrown as that). */
  looks: Record<ShotKind, TransformNode | null>;
  node: TransformNode;
  trail: ParticleSystem;
  /** Its whole flight, worked out as it's thrown: where it is each 1/30 s, and where it ends. */
  path: Vector3[];
  t: number;
  live: boolean;
  /** Where it ends: the point, and which way the surface there faces. */
  end: Vector3;
  normal: Vector3;
  damage: number;
  warning: Mesh;
  warningMat: StandardMaterial;
  /** Who threw it (passed back with what it hit). */
  owner: unknown;
  /** Held still in the air this long yet (s) — stopped in time (Kush magic). */
  frozen?: number;
  /** Sent back the way it came (his lightning cage): it's the foes it strikes now, not him. */
  reflected?: boolean;
  /** Crackling sparks thrown off a magic fist in flight. */
  sparks: ParticleSystem;
  /** A magic fist's pulsing light round it and the rings of force spinning round its wrist. */
  aura: Mesh;
  rings: Mesh[];
}

/** An orb that's burst where the player was (EnemyManager deals its damage). */
export interface OrbHit {
  owner: unknown;
  damage: number;
  /** Which of the players it struck (see update's `players`). */
  target: number;
}

export class EnemyFx {
  private root: TransformNode;
  private dot: DynamicTexture;
  private orbs: Orb[] = [];
  private bursts: { flames: ParticleSystem; shards: ParticleSystem; flash: Mesh; life: number; big: number }[] = [];
  private nextBurst = 0;
  private waves: { ring: Mesh; mat: StandardMaterial; dust: ParticleSystem; cloud: ParticleSystem; clods: ParticleSystem; life: number; radius: number; strength: number }[] = [];
  private swooshes: { mesh: Mesh; mat: StandardMaterial; life: number; total: number; brightness: number; yaw: number; overhead: boolean }[] = [];
  private gusts: { wind: ParticleSystem; dust: ParticleSystem }[] = [];
  private nextGust = 0;
  private nextSwoosh = 0;
  private nextWave = 0;
  private hits: OrbHit[] = [];

  /** The newer foe moves' looks (a rankyaku's cut of air, a mogger's bolts and warp). */
  readonly moves: EnemyMoveFx;

  constructor(private scene: Scene) {
    this.moves = new EnemyMoveFx(scene);
    this.root = new TransformNode("enemy-fx", scene);
    this.dot = softDot(scene);
    const core = glow(scene, "mage-orb-core", new Color3(0.55, 0.85, 1), 1);
    const halo = glow(scene, "mage-orb-halo", new Color3(0.15, 0.45, 1), 0.85, this.dot);
    const ring = ringTexture(scene);
    for (let i = 0; i < ORB_POOL; i++) {
      const node = new TransformNode(`mage-orb-${i}`, scene);
      node.parent = this.root;
      const ball = MeshBuilder.CreateSphere(`mage-orb-ball-${i}`, { diameter: 0.34, segments: 8 }, scene);
      ball.material = core;
      ball.parent = node;
      ball.isPickable = false;
      const h = MeshBuilder.CreatePlane(`mage-orb-glow-${i}`, { size: 1.3 }, scene);
      h.billboardMode = Mesh.BILLBOARDMODE_ALL;
      h.material = halo;
      h.parent = node;
      h.isPickable = false;
      const trail = particles(scene, `mage-orb-trail-${i}`, 160, this.dot, ball); // (a magic fist's stream of fire needs the room)
      trail.minSize = 0.14;
      trail.maxSize = 0.34;
      trail.minLifeTime = 0.2;
      trail.maxLifeTime = 0.4;
      trail.minEmitPower = 0.1;
      trail.maxEmitPower = 0.4;
      trail.color1 = new Color4(0.35, 0.7, 1, 0.8);
      trail.color2 = new Color4(0.15, 0.35, 1, 0.6);
      trail.colorDead = new Color4(0.05, 0.1, 0.4, 0);
      node.setEnabled(false);
      // Its warning: a faint ring the size of its burst, where it'll land.
      const warning = MeshBuilder.CreateDisc(`mage-orb-warning-${i}`, { radius: ORB_BLAST_RADIUS, tessellation: 32 }, scene);
      const warningMat = new StandardMaterial(`mage-orb-warning-mat-${i}`, scene);
      warningMat.diffuseColor = Color3.Black();
      warningMat.specularColor = Color3.Black();
      warningMat.emissiveColor = new Color3(0.35, 0.65, 1);
      warningMat.opacityTexture = ring;
      warningMat.disableLighting = true;
      warningMat.backFaceCulling = false;
      warningMat.zOffset = -3;
      warningMat.alpha = 0;
      warning.material = warningMat;
      warning.isPickable = false;
      warning.parent = this.root;
      warning.setEnabled(false);
      // A magic fist (Akaza's kind): a great fist of white-hot light (knuckles forward, +Z) in a shell of electric cyan, a glow pulsing
      // round it and rings of force spinning round its wrist — a slam's the same, bigger.
      const fist = new TransformNode(`stoner-fist-${i}`, scene);
      fist.parent = node;
      const coreMat = this.fistMaterial();
      const shellMat = this.fistShellMaterial();
      // (Each part a rounded lump of light — a heart of white and a cyan shell round it — so it reads as a fist of energy, not a block.)
      const part = (w: number, h: number, d: number, x: number, y: number, z: number) => {
        for (const [mat, grow] of [
          [coreMat, 0.9],
          [shellMat, 1.35],
        ] as const) {
          const b = MeshBuilder.CreateSphere(`stoner-fist-part-${i}`, { diameter: 1, segments: 8 }, scene);
          b.scaling.set(w * grow, h * grow, d * grow);
          b.position.set(x, y, z);
          b.material = mat;
          b.parent = fist;
          b.isPickable = false;
        }
      };
      part(0.56, 0.46, 0.5, 0, 0, 0); // (the fist)
      for (let f = 0; f < 4; f++) part(0.15, 0.17, 0.2, -0.19 + f * 0.125, 0.09 - Math.abs(f - 1.5) * 0.02, 0.26); // (its knuckles)
      part(0.17, 0.18, 0.32, 0.3, -0.08, 0.06); // (its thumb)
      part(0.34, 0.34, 0.6, 0, 0, -0.42); // (its wrist, fading behind)
      const aura = MeshBuilder.CreatePlane(`stoner-fist-aura-${i}`, { size: 2.8 }, scene);
      aura.billboardMode = Mesh.BILLBOARDMODE_ALL;
      aura.material = this.fistAuraMaterial();
      aura.parent = fist;
      aura.isPickable = false;
      const rings: Mesh[] = [];
      for (let r = 0; r < 2; r++) {
        const ringMesh = MeshBuilder.CreateTorus(`stoner-fist-ring-${i}-${r}`, { diameter: 0.95 + r * 0.35, thickness: 0.045, tessellation: 28 }, scene);
        ringMesh.rotation.x = Math.PI / 2; // (round the line of its flight)
        ringMesh.position.z = -0.35 - r * 0.45;
        ringMesh.material = shellMat;
        ringMesh.parent = fist;
        ringMesh.isPickable = false;
        rings.push(ringMesh);
      }
      fist.setEnabled(false);
      // Its crackle: white-blue sparks flung off it, streaking.
      const sparks = particles(scene, `stoner-fist-sparks-${i}`, 120, this.dot, ball);
      sparks.billboardMode = ParticleSystem.BILLBOARDMODE_STRETCHED;
      sparks.minEmitBox = new Vector3(-0.4, -0.4, -0.4);
      sparks.maxEmitBox = new Vector3(0.4, 0.4, 0.4);
      sparks.direction1 = new Vector3(-1, -1, -1);
      sparks.direction2 = new Vector3(1, 1, 1);
      sparks.minEmitPower = 3;
      sparks.maxEmitPower = 8;
      sparks.minSize = 0.04;
      sparks.maxSize = 0.1;
      sparks.minLifeTime = 0.1;
      sparks.maxLifeTime = 0.24;
      sparks.color1 = new Color4(0.9, 0.98, 1, 1);
      sparks.color2 = new Color4(0.45, 0.85, 1, 0.9);
      sparks.colorDead = new Color4(0.1, 0.3, 1, 0);
      this.orbs.push({
        kind: "orb",
        looks: { orb: null, fist, slam: fist, arrow: null },
        sparks,
        aura,
        rings,
        node,
        trail,
        path: [],
        t: 0,
        live: false,
        end: new Vector3(),
        normal: Vector3.Up(),
        damage: 0,
        warning,
        warningMat,
        owner: null,
      });
    }
    const flashMat = glow(scene, "mage-burst-flash", new Color3(0.4, 0.75, 1), 1, this.dot);
    for (let i = 0; i < BURST_POOL; i++) {
      const flames = particles(scene, `mage-burst-${i}`, 70, this.dot, new Vector3());
      flames.minEmitBox = new Vector3(-0.5, 0, -0.5);
      flames.maxEmitBox = new Vector3(0.5, 0.2, 0.5);
      flames.minSize = 0.25;
      flames.maxSize = 0.7;
      flames.minLifeTime = 0.25;
      flames.maxLifeTime = 0.5;
      flames.direction1 = new Vector3(-1.2, 2.2, -1.2);
      flames.direction2 = new Vector3(1.2, 3.4, 1.2);
      flames.minEmitPower = 1;
      flames.maxEmitPower = 2.2;
      flames.gravity = new Vector3(0, 1.5, 0);
      flames.color1 = new Color4(0.45, 0.8, 1, 0.9);
      flames.color2 = new Color4(0.15, 0.4, 1, 0.75);
      flames.colorDead = new Color4(0.05, 0.08, 0.35, 0);
      flames.addSizeGradient(0, 0.6);
      flames.addSizeGradient(1, 1.4);
      flames.targetStopDuration = 0.12;
      const flash = MeshBuilder.CreatePlane(`mage-burst-flash-${i}`, { size: 1 }, scene);
      flash.billboardMode = Mesh.BILLBOARDMODE_ALL;
      flash.material = flashMat;
      flash.parent = this.root;
      flash.isPickable = false;
      flash.setEnabled(false);
      // A magic fist's splash: shards of light flung out all round, streaking (see burstOrb).
      const shards = particles(scene, `stoner-burst-shards-${i}`, 160, this.dot, new Vector3());
      shards.billboardMode = ParticleSystem.BILLBOARDMODE_STRETCHED;
      shards.direction1 = new Vector3(-1, 0.15, -1);
      shards.direction2 = new Vector3(1, 1.1, 1);
      shards.minEmitPower = 9;
      shards.maxEmitPower = 20;
      shards.minSize = 0.12;
      shards.maxSize = 0.3;
      shards.minLifeTime = 0.14;
      shards.maxLifeTime = 0.32;
      shards.color1 = new Color4(0.85, 0.97, 1, 1);
      shards.color2 = new Color4(0.35, 0.8, 1, 0.95);
      shards.colorDead = new Color4(0.05, 0.25, 1, 0);
      shards.targetStopDuration = 0.08;
      this.bursts.push({ flames, shards, flash, life: 0, big: 1 });
    }
    for (let i = 0; i < WAVE_POOL; i++) {
      const ringMesh = MeshBuilder.CreateDisc(`mutant-wave-${i}`, { radius: 1, tessellation: 48 }, scene);
      ringMesh.rotation.x = Math.PI / 2;
      const mat = new StandardMaterial(`mutant-wave-mat-${i}`, scene);
      mat.diffuseColor = Color3.Black();
      mat.specularColor = Color3.Black();
      mat.emissiveColor = new Color3(0.85, 0.75, 0.6);
      mat.opacityTexture = ring;
      mat.disableLighting = true;
      mat.backFaceCulling = false;
      mat.zOffset = -3;
      mat.alpha = 0;
      ringMesh.material = mat;
      ringMesh.isPickable = false;
      ringMesh.parent = this.root;
      ringMesh.setEnabled(false);
      const dust = particles(scene, `mutant-dust-${i}`, 160, this.dot, new Vector3());
      dust.blendMode = ParticleSystem.BLENDMODE_STANDARD;
      dust.minSize = 0.8;
      dust.maxSize = 2.2;
      dust.minLifeTime = 0.6;
      dust.maxLifeTime = 1.2;
      dust.minEmitPower = 5;
      dust.maxEmitPower = 9;
      dust.color1 = new Color4(0.46, 0.38, 0.28, 0.75);
      dust.color2 = new Color4(0.36, 0.3, 0.23, 0.6);
      dust.colorDead = new Color4(0.4, 0.36, 0.3, 0);
      dust.addSizeGradient(0, 0.5);
      dust.addSizeGradient(1, 1.8);
      dust.targetStopDuration = 0.15;
      // A slower cloud left hanging over where it came down, rising and spreading as it thins.
      const cloud = particles(scene, `mutant-cloud-${i}`, 60, this.dot, new Vector3());
      cloud.blendMode = ParticleSystem.BLENDMODE_STANDARD;
      cloud.minLifeTime = 1.6;
      cloud.maxLifeTime = 2.8;
      cloud.minEmitPower = 0.6;
      cloud.maxEmitPower = 2;
      cloud.gravity = new Vector3(0, 0.5, 0);
      cloud.color1 = new Color4(0.52, 0.44, 0.34, 0.6);
      cloud.color2 = new Color4(0.42, 0.36, 0.29, 0.5);
      cloud.colorDead = new Color4(0.5, 0.46, 0.4, 0);
      cloud.addSizeGradient(0, 0.6);
      cloud.addSizeGradient(1, 2.2);
      cloud.targetStopDuration = 0.2;
      // Clods of earth thrown up and falling back.
      const clods = particles(scene, `mutant-clods-${i}`, 90, this.dot, new Vector3());
      clods.blendMode = ParticleSystem.BLENDMODE_STANDARD;
      clods.minLifeTime = 0.7;
      clods.maxLifeTime = 1.3;
      clods.gravity = new Vector3(0, -22, 0);
      clods.color1 = new Color4(0.24, 0.17, 0.1, 1);
      clods.color2 = new Color4(0.33, 0.25, 0.15, 1);
      clods.colorDead = new Color4(0.3, 0.23, 0.15, 0);
      clods.targetStopDuration = 0.1;
      this.waves.push({ ring: ringMesh, mat, dust, cloud, clods, life: 0, radius: 1, strength: 1 });
    }
    // The swooshes: a crescent of pale air, brightest along its leading edge, fading back along the arc it's come through.
    const swooshTex = swooshTexture(scene);
    for (let i = 0; i < SWOOSH_POOL; i++) {
      const mesh = crescent(scene, `enemy-swoosh-${i}`);
      const mat = new StandardMaterial(`enemy-swoosh-mat-${i}`, scene);
      mat.diffuseColor = Color3.Black();
      mat.specularColor = Color3.Black();
      mat.emissiveColor = new Color3(0.93, 0.94, 0.97);
      mat.opacityTexture = swooshTex;
      mat.disableLighting = true;
      mat.backFaceCulling = false;
      mat.disableDepthWrite = true;
      mat.alpha = 0;
      mesh.material = mat;
      mesh.isPickable = false;
      mesh.parent = this.root;
      mesh.setEnabled(false);
      this.swooshes.push({ mesh, mat, life: 0, total: SWOOSH_LIFE, brightness: 0.55, yaw: 0, overhead: false });
    }
    // A mutant's gust: streaks of wind blown out ahead of its blow, and the dust it kicks up off the ground.
    for (let i = 0; i < GUST_POOL; i++) {
      const wind = particles(scene, `mutant-gust-wind-${i}`, 140, this.dot, new Vector3());
      wind.billboardMode = ParticleSystem.BILLBOARDMODE_STRETCHED;
      wind.minLifeTime = 0.22;
      wind.maxLifeTime = 0.45;
      wind.color1 = new Color4(0.95, 0.96, 1, 0.75);
      wind.color2 = new Color4(0.82, 0.86, 0.95, 0.55);
      wind.colorDead = new Color4(0.7, 0.75, 0.85, 0);
      wind.targetStopDuration = 0.12;
      const dust = particles(scene, `mutant-gust-dust-${i}`, 90, this.dot, new Vector3());
      dust.blendMode = ParticleSystem.BLENDMODE_STANDARD;
      dust.minLifeTime = 0.9;
      dust.maxLifeTime = 1.7;
      dust.gravity = new Vector3(0, 0.4, 0);
      dust.color1 = new Color4(0.47, 0.39, 0.29, 0.7);
      dust.color2 = new Color4(0.38, 0.32, 0.25, 0.55);
      dust.colorDead = new Color4(0.5, 0.46, 0.4, 0);
      dust.addSizeGradient(0, 0.5);
      dust.addSizeGradient(1, 1.9);
      dust.targetStopDuration = 0.15;
      this.gusts.push({ wind, dust });
    }
  }

  /**
   * Shoots an orb from `from` straight at `target` and on past it: its whole flight is worked out now — the line, and the first thing it
   * meets (the ground, or a wall in its way) — so its warning can show where it'll end.
   */
  throwOrb(from: Vector3, target: Vector3, damage: number, owner: unknown, kind: ShotKind = "orb"): Orb | null {
    const orb = this.orbs.find((o) => !o.live);
    if (!orb) return null;
    orb.kind = kind;
    orb.reflected = false;
    orb.frozen = 0;
    const speed = SHOTS[kind].speed;
    const dir = target.subtract(from).normalize();
    const v = dir.scale(speed);
    // Its look: the orb's ball and glow, or a fist (or an arrow) turned along its flight.
    const ownLook = kind === "orb";
    // (Hidden, not switched off: the ball carries its trails, which must go on following it.)
    for (const child of orb.node.getChildren()) if (child.name.startsWith("mage-orb")) (child as Mesh).isVisible = ownLook;
    for (const k of ["fist", "arrow"] as const) orb.looks[k]?.setEnabled(false);
    const look = kind === "arrow" ? this.arrowLook(orb) : kind === "orb" ? null : orb.looks.fist;
    if (look) {
      look.setEnabled(true);
      look.scaling.setAll(kind === "slam" ? 3.6 : kind === "fist" ? 2.2 : kind === "arrow" ? 1.7 : 1);
      look.rotationQuaternion = Quaternion.FromUnitVectorsToRef(kind === "arrow" ? Vector3.Up() : Vector3.Forward(), dir, look.rotationQuaternion ?? new Quaternion());
    }
    // Its trail: a magic fist's a great stream of blue fire behind it; an arrow's a faint pale streak, so it's seen in flight.
    const t = orb.trail;
    const magicFist = kind === "fist" || kind === "slam";
    // (An arrow's: a streak of blue light behind it, like a laser's — and blue fire licking all along it, see its sparks.)
    t.minSize = kind === "arrow" ? 0.14 : kind === "slam" ? 1.2 : kind === "fist" ? 0.7 : 0.14;
    t.maxSize = kind === "arrow" ? 0.24 : kind === "slam" ? 2.4 : kind === "fist" ? 1.5 : 0.34;
    t.minLifeTime = kind === "arrow" ? 0.16 : magicFist ? 0.28 : 0.2;
    t.maxLifeTime = kind === "arrow" ? 0.26 : magicFist ? 0.5 : 0.4;
    t.minEmitBox.setAll(magicFist ? -0.35 * (kind === "slam" ? 1.6 : 1) : 0);
    t.maxEmitBox.setAll(magicFist ? 0.35 * (kind === "slam" ? 1.6 : 1) : 0);
    t.color1.set(...((kind === "arrow" ? [0.6, 0.9, 1, 0.95] : magicFist ? [0.55, 0.92, 1, 0.9] : [0.35, 0.7, 1, 0.8]) as [number, number, number, number]));
    t.color2.set(...((kind === "arrow" ? [0.15, 0.45, 1, 0.8] : magicFist ? [0.1, 0.45, 1, 0.8] : [0.15, 0.35, 1, 0.6]) as [number, number, number, number]));
    orb.sparks.emitRate = kind === "slam" ? 180 : kind === "fist" ? 100 : kind === "arrow" ? 90 : 0;
    // (On an arrow they're its blue flame — licking close round it; off a fist, sparks flung wide.)
    const arrow = kind === "arrow";
    orb.sparks.minEmitPower = arrow ? 0.4 : 3;
    orb.sparks.maxEmitPower = arrow ? 1.4 : 8;
    orb.sparks.minEmitBox.setAll(arrow ? -0.18 : -0.4);
    orb.sparks.maxEmitBox.setAll(arrow ? 0.18 : 0.4);
    orb.sparks.minSize = arrow ? 0.06 : 0.04;
    orb.sparks.maxSize = arrow ? 0.14 : 0.1;
    if (orb.sparks.emitRate && !orb.sparks.isStarted()) orb.sparks.start();
    const path: Vector3[] = [from.clone()];
    const step = 1 / 30;
    let p = from.clone();
    orb.normal = Vector3.Up();
    for (let k = 1; k < (30 * ORB_RANGE) / speed; k++) {
      const next = p.add(v.scale(step));
      // A wall (anything solid) in the way this step: it ends against it, facing back the way it came.
      const seg = next.subtract(p);
      const len = seg.length();
      const wall = len > 1e-4 ? rayHitDistance(this.scene, p, seg.scale(1 / len), len, (m) => m.checkCollisions) : null;
      if (wall !== null) {
        const at = p.add(seg.scale(wall / len));
        path.push(at);
        orb.normal = new Vector3(-seg.x, 0, -seg.z).normalize();
        break;
      }
      const floor = sampleGroundHeight(next.x, next.z);
      if (next.y <= floor) {
        next.y = floor;
        path.push(next);
        break;
      }
      path.push(next);
      p = next;
    }
    orb.path = path;
    orb.end.copyFrom(path[path.length - 1]);
    orb.t = 0;
    orb.live = true;
    orb.damage = damage;
    orb.owner = owner;
    orb.node.position.copyFrom(from);
    orb.node.setEnabled(true);
    orb.trail.emitRate = kind === "arrow" ? 320 : kind === "slam" ? 300 : kind === "fist" ? 220 : 55;
    if (!orb.trail.isStarted()) orb.trail.start();
    // The warning lies on whatever it'll hit: flat on the ground, or up against the wall.
    const w = orb.warning;
    w.position.copyFrom(orb.end).addInPlace(orb.normal.scale(0.06));
    w.metadata = { size: SHOTS[kind].blast / ORB_BLAST_RADIUS }; // (its ring the size of its burst; none for an arrow)
    if (orb.normal.y > 0.9) w.rotation.set(Math.PI / 2, 0, 0);
    else w.rotation.set(0, Math.atan2(orb.normal.x, orb.normal.z), 0);
    orb.warningMat.alpha = 0;
    w.setEnabled(false);
    return orb;
  }

  /** What a thing sent back does to a foe it passes, from `from` to `to` (`reach`: how wide it is; `skip`: those it's struck, if it flies on through) — true if it struck one (set by EnemyManager). */
  reflectHit: ((from: Vector3, to: Vector3, reach: number, damage: number, skip?: Set<unknown>) => boolean) | null = null;

  /** Every orb within `radius` of `at`, coming at him: turned, back along the way it came. `each`: where each turned. True if any did. */
  deflectOrbs(at: Vector3, radius: number, each?: (at: Vector3) => void): boolean {
    let any = false;
    for (const orb of this.orbs) {
      if (!orb.live || orb.reflected) continue;
      const p = orb.node.position.clone();
      if (Math.hypot(p.x - at.x, p.z - at.z) > radius || p.y < at.y - 1 || p.y > at.y + radius + 1) continue;
      const back = orb.path[0].subtract(p);
      const flat = Math.hypot(back.x, back.z);
      if (flat < 0.5) continue;
      const to = p.add(back.scale((ORB_RANGE + 2) / back.length()));
      const { damage, owner, kind } = orb;
      orb.live = false;
      const again = this.throwOrb(p, to, damage, owner, kind);
      if (again) again.reflected = true;
      each?.(p);
      any = true;
    }
    return any;
  }

  /** One frame: the orbs fly (and burst — what landed on the player is returned), the bursts and shock waves fade. `player`: his middle. */
  /** Each frame; `players`: everyone an orb may strike (the local player alone — or, in Multiplayer on the host, everyone). */
  update(dt: number, players: Vector3[]): OrbHit[] {
    this.hits.length = 0;
    this.moves.reflectHit = this.reflectHit;
    for (const hit of this.moves.update(dt, players)) this.hits.push(hit);
    this.clock += dt;
    if (this.warnCircles.length || this.warnCones.length) this.updateWarnings(dt);
    for (const orb of this.orbs) {
      if (!orb.live) continue;
      if (orb.frozen && orb.frozen > 0) {
        orb.frozen -= dt; // (stopped in time: where it is, as it is)
        continue;
      }
      orb.t += dt;
      const f = orb.t * 30;
      const i = Math.floor(f);
      const last = orb.path.length - 1;
      const left = (last - f) / 30;
      const targets = orb.reflected ? NOBODY : players;
      if (i >= last) {
        this.burstOrb(orb, orb.end, targets);
        continue;
      }
      if (orb.kind === "fist" || orb.kind === "slam") {
        orb.rings.forEach((r, k) => {
          r.rotation.z += dt * (k ? -9 : 12);
          r.scaling.setAll(1 + 0.12 * Math.sin(this.clock * 30 + k * 2));
        });
        orb.aura.scaling.setAll(1 + 0.18 * Math.sin(this.clock * 24));
      }
      const a = orb.path[i];
      const b = orb.path[i + 1];
      const before = orb.node.position.clone();
      orb.node.position.set(a.x + (b.x - a.x) * (f - i), a.y + (b.y - a.y) * (f - i), a.z + (b.z - a.z) * (f - i));
      // Into his body on the way (anywhere along this frame's flight — an arrow covers a metre and more a frame): it bursts on him.
      const pos = orb.node.position;
      const reach = orb.kind === "slam" ? 1.3 : orb.kind === "fist" ? 0.95 : 0.55; // (a great fist strikes wide)
      if (orb.reflected) {
        if (this.reflectHit?.(before, pos, reach, orb.damage)) this.burstOrb(orb, pos.clone(), NOBODY);
        continue;
      }
      const struck = players.find((player) => {
        for (let k = 1; k <= 4; k++) {
          const q = k / 4;
          const x = before.x + (pos.x - before.x) * q;
          const y = before.y + (pos.y - before.y) * q;
          const z = before.z + (pos.z - before.z) * q;
          if (Math.hypot(x - player.x, z - player.z) < reach && Math.abs(y - player.y) < 1.1 + reach - 0.55) return true;
        }
        return false;
      });
      if (struck) {
        this.burstOrb(orb, new Vector3(struck.x, pos.y, struck.z), players);
        continue;
      }
      if (left < ORB_WARNING && orb.kind !== "arrow") {
        orb.warning.setEnabled(true);
        const k = 1 - left / ORB_WARNING;
        orb.warningMat.alpha = 0.22 * Math.min(1, k * 1.6);
        orb.warning.scaling.setAll((0.75 + 0.25 * k) * (orb.warning.metadata?.size ?? 1));
      }
    }
    for (const b of this.bursts) {
      if (b.life <= 0) continue;
      b.life -= dt;
      const k = Math.max(0, b.life / 0.22);
      b.flash.scaling.setAll((1.2 + (1 - k) * 2.6) * b.big);
      b.flash.visibility = k;
      if (b.life <= 0) b.flash.setEnabled(false);
    }
    for (const w of this.waves) {
      if (w.life <= 0) continue;
      w.life -= dt;
      const t = 1 - Math.max(0, w.life) / 0.6;
      w.ring.scaling.setAll(1 + t * w.radius);
      w.mat.alpha = 0.75 * w.strength * (1 - t);
      if (w.life <= 0) w.ring.setEnabled(false);
    }
    for (const s of this.swooshes) {
      if (s.life <= 0) continue;
      s.life -= dt;
      const t = 1 - Math.max(0, s.life) / s.total;
      // Swept through its arc (fast, easing at its end), and fading as it goes.
      const sweep = SWOOSH_SWEEP * (1 - 2 * (1 - Math.pow(1 - t, 2)));
      // (Its plane tipped across the body: a little for a sideways swing, steeply for one coming down from above.)
      s.mesh.rotation.set(0, s.yaw + sweep, s.overhead ? -1.15 : -0.25);
      s.mat.alpha = s.brightness * Math.sin(Math.PI * Math.min(1, t * 1.15));
      if (s.life <= 0) s.mesh.setEnabled(false);
    }
    return this.hits;
  }

  private burstOrb(orb: Orb, at: Vector3, players: Vector3[]) {
    orb.live = false;
    orb.node.setEnabled(false);
    orb.trail.emitRate = 0;
    orb.sparks.emitRate = 0;
    orb.warning.setEnabled(false);
    const blast = SHOTS[orb.kind].blast;
    if (orb.kind === "arrow") {
      // An arrow bursts on nobody: it strikes whom it struck (into his body on the way — see update), else it's spent in the ground.
      if (orb.damage > 0 && at !== orb.end) {
        players.forEach((player, target) => {
          if (Math.hypot(at.x - player.x, at.z - player.z) < 0.7 && Math.abs(at.y - player.y) < 1.2) this.hits.push({ owner: orb.owner, damage: orb.damage, target });
        });
      }
      return;
    }
    const b = this.bursts[this.nextBurst];
    this.nextBurst = (this.nextBurst + 1) % BURST_POOL;
    (b.flames.emitter as Vector3).copyFrom(at);
    b.flames.manualEmitCount = orb.kind === "slam" ? 140 : orb.kind === "fist" ? 80 : 46;
    b.flames.reset();
    b.flames.start();
    b.flash.position.copyFrom(at).addInPlace(orb.normal.scale(0.4));
    b.flash.setEnabled(true);
    b.life = 0.22;
    b.big = orb.kind === "slam" ? 3 : orb.kind === "fist" ? 1.8 : 1;
    if (orb.kind === "fist" || orb.kind === "slam") {
      // The splash: shards of light flung out, and a ring of force rolling out over the ground.
      (b.shards.emitter as Vector3).copyFrom(at);
      b.shards.manualEmitCount = orb.kind === "slam" ? 150 : 80;
      b.shards.reset();
      b.shards.start();
      this.landingWave(at, blast * 1.6, orb.kind === "slam" ? 0.9 : 0.5, true);
    }
    // On him: his feet to his head, against the burst. (A cosmetic orb — another game's, shown here — strikes nobody.)
    if (orb.damage <= 0) return;
    players.forEach((player, target) => {
      const feet = player.y - 1;
      const dy = at.y < feet ? feet - at.y : at.y > feet + 1.9 ? at.y - feet - 1.9 : 0;
      if (Math.hypot(at.x - player.x, at.z - player.z, dy) <= blast) this.hits.push({ owner: orb.owner, damage: orb.damage, target });
    });
  }

  private fistMat: StandardMaterial | null = null;

  /** The magic fists' light: a deep electric blue, glowing (it blooms on a computer). */
  private fistMaterial(): StandardMaterial {
    if (this.fistMat) return this.fistMat;
    const m = new StandardMaterial("stoner-fist-mat", this.scene);
    m.diffuseColor = Color3.Black();
    m.specularColor = Color3.Black();
    m.emissiveColor = new Color3(0.75, 0.97, 1.2); // (white-hot at its heart)
    m.disableLighting = true;
    m.alpha = 0.9;
    m.alphaMode = 1; // (light, added on)
    this.fistMat = m;
    return m;
  }

  private fistShell: StandardMaterial | null = null;

  /** Its shell (and the rings round its wrist): electric cyan, glowing through — light added over the world. */
  private fistShellMaterial(): StandardMaterial {
    if (this.fistShell) return this.fistShell;
    const m = glow(this.scene, "stoner-fist-shell", new Color3(0.15, 0.65, 1.3), 0.4);
    m.backFaceCulling = false;
    m.disableDepthWrite = true;
    this.fistShell = m;
    return m;
  }

  private fistAura: StandardMaterial | null = null;

  /** The light round it. */
  private fistAuraMaterial(): StandardMaterial {
    if (this.fistAura) return this.fistAura;
    const m = glow(this.scene, "stoner-fist-aura", new Color3(0.3, 0.75, 1.3), 0.65, this.dot); // (soft enough that the fist shows through it)
    m.disableDepthWrite = true;
    this.fistAura = m;
    return m;
  }

  private arrowModel: Mesh | null = null;
  private arrowLoading = false;

  /** An archer's arrow for this orb's flight (the model, loaded the first time one's shot; a plain shaft till then). */
  private arrowLook(orb: Orb): TransformNode {
    if (orb.looks.arrow) return orb.looks.arrow;
    const holder = new TransformNode(`archer-arrow-${this.orbs.indexOf(orb)}`, this.scene);
    holder.parent = orb.node;
    const shaft = MeshBuilder.CreateCylinder("archer-arrow-shaft", { height: 0.85, diameter: 0.035, tessellation: 5 }, this.scene);
    shaft.material = this.fistShellMaterial(); // (blue light till the model's in)
    shaft.position.y = 0.42;
    shaft.parent = holder;
    shaft.isPickable = false;
    orb.looks.arrow = holder;
    const fit = () => {
      if (!this.arrowModel) return;
      shaft.dispose();
      const copy = this.arrowModel.clone("archer-arrow-model", holder);
      if (copy) copy.setEnabled(true);
    };
    if (this.arrowModel) fit();
    else if (!this.arrowLoading) {
      this.arrowLoading = true;
      void SceneLoader.ImportMeshAsync("", WEAPONS_FOLDER, "archerArrow.glb", this.scene).then((r) => {
        const meshes = r.meshes.filter((m): m is Mesh => m instanceof Mesh && m.getTotalVertices() > 0);
        if (!meshes.length) return;
        const merged = meshes.length === 1 ? meshes[0] : Mesh.MergeMeshes(meshes, true, true, undefined, false, true);
        if (!merged) return;
        merged.setParent(null);
        merged.setEnabled(false);
        merged.isPickable = false;
        // (Wrapped in the archers' blue magic: it glows blue all over.)
        const mat = merged.material as (Material & { emissiveColor?: Color3 }) | null;
        if (mat && "emissiveColor" in mat) mat.emissiveColor = new Color3(0.25, 0.6, 1.3);
        this.arrowModel = merged;
        for (const o of this.orbs)
          if (o.looks.arrow) {
            o.looks.arrow.getChildMeshes().forEach((m) => m.dispose());
            const copy = merged.clone("archer-arrow-model", o.looks.arrow);
            if (copy) copy.setEnabled(true);
          }
      });
    }
    return holder;
  }

  /**
   * A blow swung through the air at `at` (the swinger's chest), facing `yaw`: a pale grey swoosh sweeping across in front of it the
   * way it swings — right to left, or down from above for an overhead blow — out to `reach`.
   */
  swoosh(at: Vector3, yaw: number, reach: number, overhead: boolean, life = SWOOSH_LIFE, brightness = 0.55) {
    const s = this.swooshes[this.nextSwoosh];
    this.nextSwoosh = (this.nextSwoosh + 1) % SWOOSH_POOL;
    s.mesh.position.copyFrom(at);
    s.mesh.scaling.setAll(Math.max(0.6, reach * 0.55));
    s.yaw = yaw;
    s.overhead = overhead;
    s.life = s.total = life;
    s.brightness = brightness;
    s.mesh.setEnabled(true);
  }

  /**
   * A mutant's blow at `at` (its chest), facing `yaw`, out to `reach`: the air it moves — two great crescents swept through (the
   * second wider, a beat behind), streaks of wind blown on out ahead of it, and the ground's dust kicked up in front where it passes.
   */
  gust(at: Vector3, yaw: number, reach: number, overhead: boolean) {
    this.swoosh(at, yaw, reach * 1.1, overhead, GUST_LIFE, 1);
    this.swoosh(at.add(new Vector3(0, -0.12 * reach, 0)), yaw - 0.2, reach * 1.35, overhead, GUST_LIFE * 1.2, 0.7);
    const g = this.gusts[this.nextGust];
    this.nextGust = (this.nextGust + 1) % GUST_POOL;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const k = reach / 9; // (a 10 m mutant's reach: 9 m or so)
    // Wind: from the arc in front of it, blown on out ahead and to the sides.
    const front = at.add(new Vector3(fx * reach * 0.55, -0.25 * reach * 0.3, fz * reach * 0.55));
    (g.wind.emitter as Vector3).copyFrom(front);
    const side = reach * 0.45;
    g.wind.minEmitBox = new Vector3(-Math.abs(fz) * side, -0.6 * k, -Math.abs(fx) * side);
    g.wind.maxEmitBox = new Vector3(Math.abs(fz) * side, 0.9 * k, Math.abs(fx) * side);
    g.wind.direction1 = new Vector3(fx - fz * 0.7, -0.05, fz + fx * 0.7);
    g.wind.direction2 = new Vector3(fx + fz * 0.7, 0.15, fz - fx * 0.7);
    g.wind.minEmitPower = 14 * k;
    g.wind.maxEmitPower = 24 * k;
    g.wind.minSize = 0.3 * k;
    g.wind.maxSize = 0.7 * k;
    g.wind.manualEmitCount = 120;
    g.wind.reset();
    g.wind.start();
    // Dust: off the ground in front, out to its reach.
    const gx = at.x + fx * reach * 0.7;
    const gz = at.z + fz * reach * 0.7;
    (g.dust.emitter as Vector3).set(gx, sampleGroundHeight(gx, gz) + 0.2, gz);
    g.dust.minEmitBox = new Vector3(-reach * 0.35, 0, -reach * 0.35);
    g.dust.maxEmitBox = new Vector3(reach * 0.35, 0.3, reach * 0.35);
    g.dust.direction1 = new Vector3(fx - 0.6, 0.25, fz - 0.6);
    g.dust.direction2 = new Vector3(fx + 0.6, 0.7, fz + 0.6);
    g.dust.minEmitPower = 3 * k;
    g.dust.maxEmitPower = 7 * k;
    g.dust.minSize = 1.6 * k;
    g.dust.maxSize = 3.6 * k;
    g.dust.manualEmitCount = 70;
    g.dust.reset();
    g.dust.start();
  }

  /** A mutant come down from its leap at `at` (or a body falling, `strength` less): a ring of shock out to `radius` and dust thrown up round it. */
  landingWave(at: Vector3, radius: number, strength = 1, magic = false) {
    const w = this.waves[this.nextWave];
    this.nextWave = (this.nextWave + 1) % WAVE_POOL;
    // (A magic fist's ring of force is its light's cyan, and throws up only a little dust.)
    w.mat.emissiveColor.set(...((magic ? [0.35, 0.85, 1.3] : [0.85, 0.75, 0.6]) as [number, number, number]));
    if (magic) strength = Math.min(strength, 0.85);
    w.ring.position.set(at.x, sampleGroundHeight(at.x, at.z) + 0.15, at.z);
    w.ring.setEnabled(true);
    w.radius = radius;
    w.strength = strength;
    w.life = 0.6;
    const e = w.dust.emitter as Vector3;
    e.set(at.x, w.ring.position.y + 0.3, at.z);
    w.dust.minEmitBox = new Vector3(-radius * 0.25, 0, -radius * 0.25);
    w.dust.maxEmitBox = new Vector3(radius * 0.25, 0.4, radius * 0.25);
    w.dust.direction1 = new Vector3(-1, 0.15, -1);
    w.dust.direction2 = new Vector3(1, 0.5, 1);
    // (Sized to it: a 12 m mutant's landing throws up far more than a 5 m one's.)
    const k = Math.max(0.5, radius / 9);
    w.dust.minSize = 2 * k;
    w.dust.maxSize = 4.5 * k;
    w.dust.minEmitPower = 5 * k;
    w.dust.maxEmitPower = 10 * k;
    w.dust.manualEmitCount = Math.round(140 * strength);
    w.dust.reset();
    w.dust.start();
    // The cloud left hanging, and the clods thrown up (a body's fall throws up neither).
    if (strength < 0.9) return;
    const c = w.cloud;
    (c.emitter as Vector3).copyFrom(e);
    c.minEmitBox = new Vector3(-radius * 0.45, 0, -radius * 0.45);
    c.maxEmitBox = new Vector3(radius * 0.45, 0.6 * k, radius * 0.45);
    c.direction1 = new Vector3(-1, 0.4, -1);
    c.direction2 = new Vector3(1, 1, 1);
    c.minSize = 3 * k;
    c.maxSize = 6 * k;
    c.manualEmitCount = 55;
    c.reset();
    c.start();
    const d = w.clods;
    (d.emitter as Vector3).copyFrom(e);
    d.minEmitBox = new Vector3(-radius * 0.2, 0, -radius * 0.2);
    d.maxEmitBox = new Vector3(radius * 0.2, 0.2, radius * 0.2);
    d.direction1 = new Vector3(-1, 1.6, -1);
    d.direction2 = new Vector3(1, 2.6, 1);
    d.minEmitPower = 3.5 * Math.sqrt(k) * 1.6;
    d.maxEmitPower = 7 * Math.sqrt(k) * 1.6;
    d.minSize = 0.25 * k;
    d.maxSize = 0.6 * k;
    d.manualEmitCount = 80;
    d.reset();
    d.start();
  }

  /**
   * Has every shader these need compiled now (while the world's loading) rather than the first time each is seen — on a phone that
   * first time was a visible hitch, in the middle of a fight.
   */
  warmUp() {
    this.root.getChildMeshes(false).forEach((m) => m.material?.forceCompilation(m));
    for (const ps of this.scene.particleSystems) if (/^(mage-|mutant-)/.test(ps.name)) ps.isReady();
  }

  // ---------- A boss's warnings ----------

  private warnCircles: { mesh: Mesh; mat: StandardMaterial; life: number; total: number }[] = [];
  private warnLanes: { mesh: Mesh; mat: StandardMaterial; life: number; total: number }[] = [];
  private warnCones: { mesh: Mesh; mat: StandardMaterial; life: number; total: number }[] = [];

  /**
   * A boss's blow about to land, shown on the ground in red: the circle it'll hit (a slam, a leap's landing) or the lane it'll charge
   * down — faint at first, brighter and pulsing faster as the moment comes; gone as it lands.
   */
  warn(w: EnemyWarning) {
    if (!this.warnCircles.length) this.buildWarnings();
    if (w.kind === "cone") {
      const c = this.warnCones.find((x) => x.life <= 0) ?? this.warnCones[0];
      c.mesh.position.set(w.at.x, sampleGroundHeight(w.at.x, w.at.z) + 0.08, w.at.z);
      c.mesh.rotation.y = w.yaw;
      c.mesh.scaling.setAll(w.radius);
      c.life = c.total = w.seconds;
      c.mesh.setEnabled(true);
      return;
    }
    if (w.kind === "circle") {
      const c = this.warnCircles.find((x) => x.life <= 0) ?? this.warnCircles[0];
      c.mesh.position.set(w.at.x, sampleGroundHeight(w.at.x, w.at.z) + 0.1, w.at.z);
      c.mesh.scaling.setAll(w.radius);
      c.life = c.total = w.seconds;
      c.mesh.setEnabled(true);
      return;
    }
    const l = this.warnLanes.find((x) => x.life <= 0) ?? this.warnLanes[0];
    const mid = w.at.add(w.dir.scale(w.length / 2));
    l.mesh.position.set(mid.x, Math.max(sampleGroundHeight(w.at.x, w.at.z), sampleGroundHeight(mid.x, mid.z)) + 0.1, mid.z);
    l.mesh.rotation.set(Math.PI / 2, Math.atan2(w.dir.x, w.dir.z), 0);
    l.mesh.scaling.set(w.width, w.length, 1);
    l.life = l.total = w.seconds;
    l.mesh.setEnabled(true);
  }

  private buildWarnings() {
    const ring = ringTexture(this.scene);
    const red = (name: string, opacity: DynamicTexture | null) => {
      const m = new StandardMaterial(name, this.scene);
      m.diffuseColor = Color3.Black();
      m.specularColor = Color3.Black();
      m.emissiveColor = new Color3(1, 0.16, 0.08);
      if (opacity) m.opacityTexture = opacity;
      m.disableLighting = true;
      m.backFaceCulling = false;
      m.zOffset = -4;
      m.alpha = 0;
      return m;
    };
    for (let i = 0; i < 4; i++) {
      const mesh = MeshBuilder.CreateDisc(`boss-warn-circle-${i}`, { radius: 1, tessellation: 48 }, this.scene);
      mesh.rotation.x = Math.PI / 2;
      const mat = red(`boss-warn-circle-mat-${i}`, ring);
      mesh.material = mat;
      mesh.isPickable = false;
      mesh.parent = this.root;
      mesh.setEnabled(false);
      this.warnCircles.push({ mesh, mat, life: 0, total: 1 });
    }
    const laneTex = laneTexture(this.scene);
    for (let i = 0; i < 2; i++) {
      const mesh = MeshBuilder.CreatePlane(`boss-warn-lane-${i}`, { size: 1 }, this.scene);
      const mat = red(`boss-warn-lane-mat-${i}`, laneTex);
      mesh.material = mat;
      mesh.isPickable = false;
      mesh.parent = this.root;
      mesh.setEnabled(false);
      this.warnLanes.push({ mesh, mat, life: 0, total: 1 });
    }
    // The blows' cones: a fan on the ground, a unit's reach either side of straight ahead (+Z), fading toward its edge.
    const CONE_HALF = 0.95; // (radians either side: a blow's sweep)
    const STEPS = 14;
    // (Faint as the player's own swing cone: next to nothing at its middle, brightest at its rim — see PlayerController's createSwingCone.)
    const positions = [0, 0, 0];
    const colors = [1, 1, 1, 0.05];
    const indices: number[] = [];
    for (let i = 0; i <= STEPS; i++) {
      const a = -CONE_HALF + (2 * CONE_HALF * i) / STEPS;
      positions.push(Math.sin(a), 0, Math.cos(a));
      colors.push(1, 1, 1, 0.5);
      if (i > 0) indices.push(0, i, i + 1, 0, i + 1, i);
    }
    for (let i = 0; i < 8; i++) {
      const mesh = new Mesh(`blow-warn-cone-${i}`, this.scene);
      const data = new VertexData();
      data.positions = positions;
      data.indices = indices;
      data.colors = colors;
      data.applyToMesh(mesh);
      mesh.hasVertexAlpha = true;
      const mat = red(`blow-warn-cone-mat-${i}`, null);
      mat.emissiveColor.set(1, 0.5, 0.34); // (a warm warning, not a hard red)
      mesh.material = mat;
      mesh.isPickable = false;
      mesh.parent = this.root;
      mesh.setEnabled(false);
      this.warnCones.push({ mesh, mat, life: 0, total: 1 });
    }
  }

  private updateWarnings(dt: number) {
    for (const w of this.warnCones) {
      if (w.life <= 0) continue;
      w.life -= dt;
      // A flash: fading up, held a moment, fading away as the blow lands (eased both ways). Faint — fainter than his own cone.
      const k = 1 - Math.max(0, w.life) / w.total;
      const up = Math.min(1, k / 0.35);
      const down = Math.min(1, (1 - k) / 0.3);
      w.mat.alpha = 0.42 * up * up * (3 - 2 * up) * down * down * (3 - 2 * down);
      if (w.life <= 0) w.mesh.setEnabled(false);
    }
    for (const w of [...this.warnCircles, ...this.warnLanes]) {
      if (w.life <= 0) continue;
      w.life -= dt;
      const k = 1 - Math.max(0, w.life) / w.total; // 0 → 1 as it comes
      const pulse = 0.5 + 0.5 * Math.sin(this.clock * (6 + k * 18));
      w.mat.alpha = (0.25 + 0.45 * k) * (0.75 + 0.25 * pulse);
      if (w.life <= 0) w.mesh.setEnabled(false);
    }
  }
  private clock = 0;

  /** Every orb in flight within `radius` of `at` (on the ground): gone, burst into nothing (Haze magic's Shinra Tensei). */
  /** Every orb within `radius` of `at` stopped where it is in the air for `seconds` (Kush magic's time stop) — then on its way. */
  freezeOrbs(at: Vector3, radius: number, seconds: number) {
    for (const orb of this.orbs) {
      if (!orb.live) continue;
      const p = orb.node.position;
      if (Math.hypot(p.x - at.x, p.z - at.z) <= radius) orb.frozen = seconds;
    }
  }

  dissolveOrbs(at: Vector3, radius: number) {
    for (const orb of this.orbs) {
      if (!orb.live) continue;
      const p = orb.node.position;
      if (Math.hypot(p.x - at.x, p.z - at.z) > radius) continue;
      orb.live = false;
      orb.node.setEnabled(false);
      orb.trail.emitRate = 0;
      orb.warning.setEnabled(false);
    }
  }

  /** Puts every orb out (a challenge reset, the player gone). */
  clear() {
    this.moves.clear();
    for (const orb of this.orbs) {
      orb.live = false;
      orb.node.setEnabled(false);
      orb.trail.emitRate = 0;
      orb.warning.setEnabled(false);
    }
    for (const w of [...this.warnCircles, ...this.warnLanes, ...this.warnCones]) {
      w.life = 0;
      w.mesh.setEnabled(false);
    }
  }

  dispose() {
    this.moves.dispose();
    for (const orb of this.orbs) orb.trail.dispose(false);
    for (const b of this.bursts) b.flames.dispose(false);
    for (const w of this.waves) [w.dust, w.cloud, w.clods].forEach((ps) => ps.dispose(false));
    for (const g of this.gusts) [g.wind, g.dust].forEach((ps) => ps.dispose(false));
    this.root.dispose(false, true);
    this.dot.dispose();
  }
}

function particles(scene: Scene, name: string, capacity: number, texture: DynamicTexture, emitter: Vector3 | Mesh): ParticleSystem {
  const ps = new ParticleSystem(name, capacity, scene);
  ps.particleTexture = texture;
  ps.emitter = emitter;
  ps.minEmitBox = Vector3.Zero();
  ps.maxEmitBox = Vector3.Zero();
  ps.blendMode = ParticleSystem.BLENDMODE_ADD;
  ps.emitRate = 0;
  return ps;
}

function glow(scene: Scene, name: string, colour: Color3, alpha: number, texture?: DynamicTexture): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = Color3.Black();
  m.specularColor = Color3.Black();
  m.emissiveColor = colour;
  m.disableLighting = true;
  m.alpha = alpha;
  if (texture) m.opacityTexture = texture;
  m.alphaMode = 1; // additive
  return m;
}

function softDot(scene: Scene): DynamicTexture {
  const size = 64;
  const tex = new DynamicTexture("enemy-fx-dot", size, scene, false);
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

/** A thin bright rim with a faint fill inside it — the warning circles and the shock ring. */
function ringTexture(scene: Scene): DynamicTexture {
  const size = 128;
  const tex = new DynamicTexture("enemy-fx-ring", size, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const c = size / 2;
  const g = ctx.createRadialGradient(c, c, 0, c, c, c);
  g.addColorStop(0, "rgba(255,255,255,0.1)");
  g.addColorStop(0.8, "rgba(255,255,255,0.22)");
  g.addColorStop(0.93, "rgba(255,255,255,1)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  tex.update();
  tex.hasAlpha = true;
  return tex;
}

/**
 * A swoosh's shape: a flat crescent lying across the way it faces (+z), an arc round its middle, thick in the middle of its run and
 * thin at its ends; u runs along the arc (0 its tail, 1 its leading edge), v across it.
 */
function crescent(scene: Scene, name: string): Mesh {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const segs = 20;
  for (let k = 0; k <= segs; k++) {
    const u = k / segs;
    // (Its tail on the left, its leading edge on the right: swept leftward, the bright edge leads.)
    const a = SWOOSH_SWEEP * 0.9 - u * SWOOSH_SWEEP * 1.8;
    const thick = 0.15 * Math.sin(Math.PI * u) + 0.02;
    for (const r of [1 - thick, 1]) {
      positions.push(Math.sin(a) * r, 0, Math.cos(a) * r);
      uvs.push(u, r === 1 ? 1 : 0);
    }
    if (k > 0) {
      const b = (k - 1) * 2;
      indices.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
    }
  }
  const mesh = new Mesh(name, scene);
  const data = new VertexData();
  data.positions = positions;
  data.uvs = uvs;
  data.indices = indices;
  data.applyToMesh(mesh);
  mesh.alwaysSelectAsActiveMesh = true;
  return mesh;
}

/** A swoosh's look: brightest at its leading edge (u 1) and its outer rim (v 1), fading back along the arc and in toward its middle. */
function swooshTexture(scene: Scene): DynamicTexture {
  const size = 64;
  const tex = new DynamicTexture("enemy-swoosh-tex", size, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    const v = 1 - y / (size - 1);
    for (let x = 0; x < size; x++) {
      const u = x / (size - 1);
      const a = Math.pow(u, 1.6) * (0.35 + 0.65 * Math.pow(v, 1.5)) * Math.min(1, (1 - u) * 12);
      const i = (y * size + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(255 * a);
    }
  }
  ctx.putImageData(img, 0, 0);
  tex.update();
  tex.hasAlpha = true;
  return tex;
}

/** A charge's lane: solid along its middle, fading at its sides, with arrows of brighter red running along it (the way it'll come). */
function laneTexture(scene: Scene): DynamicTexture {
  const w = 64;
  const h = 256;
  const tex = new DynamicTexture("boss-lane-tex", { width: w, height: h }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = Math.abs(x / (w - 1) - 0.5) * 2;
      const edge = u > 0.85 ? 1 : 0.25 * (1 - u * 0.6);
      // Chevrons every 32 px pointing along it.
      const cy = (y + u * 14) % 32;
      const chevron = cy < 6 ? 0.55 : 0;
      const i = (y * w + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(255 * Math.min(1, edge + chevron));
    }
  }
  ctx.putImageData(img, 0, 0);
  tex.update();
  tex.hasAlpha = true;
  return tex;
}
