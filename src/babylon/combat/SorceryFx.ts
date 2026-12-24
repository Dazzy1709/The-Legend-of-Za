// src/babylon/combat/SorceryFx.ts
// What King Doobie's sorcery looks like (see Sorcery for when and where): every piece of it made once per scene and reused —
//  - its warnings on the ground: a ring (where the frost will bite, where a fire will break out, where a bolt will fall), a lane (the
//    wind blades' path) and a cone (the vines' whip) — faint at first, brighter as the moment comes;
//  - the frost nova: a wall of ice-light racing out round him in a ring (like the arena's own), spikes of ice thrust up along it as it
//    reaches its edge, and a freezing mist swept out with it;
//  - the wind blades: spinning crescents of pale air, trailing wisps;
//  - the fire: lava bursting up out of the ground, its embers thrown up and falling;
//  - the vines: two great tendrils of green magic rising out of the ground either side of him — light, not wood, each wound round
//    with a thinner one and shedding sparks — clapped together like a whip, and the burst of magic where they meet;
//  - the storm: a dark cloud spread over everything round him, flickering, and the bolts it throws down;
//  - on him: the blue aura he floats on, a magic orb in each hand, the sparks of a charging spell, his shield and his barrier.
// Only the look: Sorcery says where and when, and its hits are dealt through the enemy's impacts.

import { Color3, Color4, DynamicTexture, Mesh, MeshBuilder, ParticleSystem, type Scene, StandardMaterial, TransformNode, Vector3, VertexData } from "@babylonjs/core";
import { sampleGroundHeight } from "../world/TerrainBuilder";
import { ElementBursts } from "./ElementBursts";

export const SORCERY_COLORS = {
  frost: new Color3(0.55, 0.85, 1),
  wind: new Color3(0.85, 0.95, 1),
  fire: new Color3(1, 0.42, 0.08),
  grass: new Color3(0.35, 0.95, 0.35),
  lightning: new Color3(0.4, 0.7, 1),
  /** Kush — the spirit realm's light, toxic green lightning (King Zaza's, in the Survival Challenge). */
  kush: new Color3(0.55, 1, 0.3),
};

const RING_POOL = 24;
/** The frost wall: how long it takes to reach its full ring (s), and how tall it stands (m). */
const FROST_WALL_OUT = 0.35;
const FROST_WALL_HEIGHT = 2.6;
const SPIKES = 26;
const BLADE_POOL = 6;
const BOLT_POOL = 10; // (a shock's ring of them at once — see Sorcery's Aubrey)
const BOLT_SEGMENTS = 9;
const BOLT_HEIGHT = 13;

interface Mark {
  mesh: Mesh;
  mat: StandardMaterial;
  life: number;
  total: number;
}

const instances = new WeakMap<Scene, SorceryFx>();

export class SorceryFx {
  /** The scene's one (made the first time it's asked for). */
  static for(scene: Scene): SorceryFx {
    let fx = instances.get(scene);
    if (!fx) {
      fx = new SorceryFx(scene);
      instances.set(scene, fx);
    }
    return fx;
  }

  private root: TransformNode;
  private dot: DynamicTexture;
  private ringTex: DynamicTexture;
  private clock = 0;
  private rings: Mark[] = [];
  private lanes: Mark[] = [];
  private cones: Mark[] = [];
  private novaRing: Mark;
  private spikes: Mesh[] = [];
  private spikeLife = 0;
  private spikeAt = new Vector3();
  private spikeRadius = 1;
  /** The frost nova's wall of ice-light, racing out round him. */
  private frostWall: Mesh;
  private frostWallMat: StandardMaterial;
  private frostWallAge = -1;
  /** The vines' sparks, shed off each as it rises and swings. */
  private vineSparks: ParticleSystem[] = [];
  private mist: ParticleSystem;
  private blades: { mesh: Mesh; mat: StandardMaterial; trail: ParticleSystem }[] = [];
  private bursts: ElementBursts;
  private lava: ParticleSystem[] = [];
  private nextLava = 0;
  private vines: Mesh[] = [];
  private tendrils: Mesh[] = [];
  private vineRoots: TransformNode[] = [];
  /** Each vine's line as it's bent this frame, in the world (where its sparks come off). */
  private vinePoints: Vector3[][] = [];
  private leaves: ParticleSystem;
  private cloud: Mesh;
  private cloudMat: StandardMaterial;
  private cloudGlow: Mesh;
  private cloudGlowMat: StandardMaterial;
  private cloudLife = 0;
  private cloudTotal = 1;
  private bolts: { mesh: Mesh; mat: StandardMaterial; flash: Mesh; life: number; path: Vector3[] }[] = [];
  private nextBolt = 0;
  private sparks: ParticleSystem;
  private aura: Mesh;
  private auraMat: StandardMaterial;
  private auraMotes: ParticleSystem;
  private orbs: Mesh[] = [];
  private shield: Mesh;
  private shieldMat: StandardMaterial;
  private barrier: Mesh;
  private barrierMat: StandardMaterial;

  private constructor(private scene: Scene) {
    this.root = new TransformNode("sorcery-fx", scene);
    this.dot = softDot(scene);
    this.ringTex = ringTexture(scene);
    // The warnings.
    for (let i = 0; i < RING_POOL; i++) this.rings.push(this.mark(MeshBuilder.CreateDisc(`sorcery-ring-${i}`, { radius: 1, tessellation: 40 }, scene), this.ringTex, true));
    for (let i = 0; i < 2; i++) this.lanes.push(this.mark(MeshBuilder.CreatePlane(`sorcery-lane-${i}`, { size: 1 }, scene), laneTexture(scene), true));
    this.cones.push(this.mark(fan(scene, "sorcery-cone", 0.95), null, false));
    // The frost nova: a ring racing out, ice spikes, a freezing mist.
    this.novaRing = this.mark(MeshBuilder.CreateDisc("sorcery-nova", { radius: 1, tessellation: 56 }, scene), this.ringTex, true);
    const ice = glow(scene, "sorcery-ice", new Color3(0.7, 0.92, 1), 0.85);
    ice.alphaMode = 1;
    for (let i = 0; i < SPIKES; i++) {
      const spike = MeshBuilder.CreateCylinder(`sorcery-spike-${i}`, { height: 1, diameterTop: 0, diameterBottom: 0.45, tessellation: 5 }, scene);
      spike.material = ice;
      this.hide(spike);
      this.spikes.push(spike);
    }
    this.frostWall = MeshBuilder.CreateCylinder("sorcery-frost-wall", { height: 1, diameter: 2, tessellation: 64, cap: Mesh.NO_CAP }, scene);
    this.frostWallMat = glow(scene, "sorcery-frost-wall-mat", new Color3(0.6, 0.88, 1), 0, iceWallTexture(scene));
    this.frostWallMat.alphaMode = 1;
    this.frostWallMat.backFaceCulling = false;
    this.frostWallMat.disableDepthWrite = true;
    this.frostWall.material = this.frostWallMat;
    this.hide(this.frostWall);
    this.mist = particles(scene, "sorcery-mist", 120, this.dot, new Vector3());
    this.mist.blendMode = ParticleSystem.BLENDMODE_ADD;
    this.mist.color1 = new Color4(0.8, 0.93, 1, 0.45);
    this.mist.color2 = new Color4(0.5, 0.78, 1, 0.35);
    this.mist.colorDead = new Color4(0.5, 0.8, 1, 0);
    this.mist.minLifeTime = 0.8;
    this.mist.maxLifeTime = 1.6;
    this.mist.addSizeGradient(0, 0.6);
    this.mist.addSizeGradient(1, 1.8);
    // The wind blades.
    for (let i = 0; i < BLADE_POOL; i++) {
      const mesh = crescent(scene, `sorcery-blade-${i}`);
      const mat = glow(scene, `sorcery-blade-mat-${i}`, SORCERY_COLORS.wind, 0.8, crescentTexture(scene));
      mat.alphaMode = 1;
      mat.backFaceCulling = false;
      mesh.material = mat;
      this.hide(mesh);
      const trail = particles(scene, `sorcery-blade-trail-${i}`, 60, this.dot, mesh);
      trail.blendMode = ParticleSystem.BLENDMODE_ADD;
      trail.minEmitBox = new Vector3(-1, 0, -0.2);
      trail.maxEmitBox = new Vector3(1, 0.2, 0.2);
      trail.color1 = new Color4(0.9, 0.97, 1, 0.5);
      trail.color2 = new Color4(0.7, 0.85, 1, 0.35);
      trail.colorDead = new Color4(0.7, 0.85, 1, 0);
      trail.minSize = 0.25;
      trail.maxSize = 0.6;
      trail.minLifeTime = 0.15;
      trail.maxLifeTime = 0.35;
      trail.emitRate = 0;
      this.blades.push({ mesh, mat, trail });
    }
    // The fire.
    this.bursts = new ElementBursts(scene);
    for (let i = 0; i < 4; i++) {
      const lava = particles(scene, `sorcery-lava-${i}`, 90, this.dot, new Vector3());
      lava.blendMode = ParticleSystem.BLENDMODE_ADD;
      lava.color1 = new Color4(1, 0.7, 0.2, 1);
      lava.color2 = new Color4(1, 0.25, 0.04, 1);
      lava.colorDead = new Color4(0.3, 0.05, 0, 0);
      lava.direction1 = new Vector3(-0.5, 3, -0.5);
      lava.direction2 = new Vector3(0.5, 5, 0.5);
      lava.gravity = new Vector3(0, -14, 0);
      lava.minLifeTime = 0.5;
      lava.maxLifeTime = 1;
      lava.minSize = 0.25;
      lava.maxSize = 0.6;
      lava.minEmitPower = 2;
      lava.maxEmitPower = 4.5;
      this.lava.push(lava);
    }
    // The vines: a tendril of green magic each side — a glowing core and a thinner one wound round it, shedding sparks — bent anew
    // every frame (see vinesAt): slithering as they rise, then lashed over and forward like whips.
    const vineMat = glow(scene, "sorcery-vine-mat", new Color3(0.3, 1, 0.45), 0.85);
    vineMat.alphaMode = 1;
    vineMat.backFaceCulling = false;
    const tendrilMat = glow(scene, "sorcery-tendril-mat", new Color3(0.75, 1, 0.6), 0.9);
    tendrilMat.alphaMode = 1;
    for (let side = 0; side < 2; side++) {
      const root = new TransformNode(`sorcery-vine-root-${side}`, scene);
      root.parent = this.root;
      const path = vineShape(side === 0 ? -1 : 1, 0, 0);
      const vine = MeshBuilder.CreateTube(`sorcery-vine-${side}`, { path, radiusFunction: vineRadius, tessellation: 10, cap: Mesh.CAP_START, updatable: true }, scene);
      vine.material = vineMat;
      vine.parent = root;
      vine.isPickable = false;
      vine.alwaysSelectAsActiveMesh = true; // (bent every frame: its bounds would lag behind it)
      const tendril = MeshBuilder.CreateTube(`sorcery-tendril-${side}`, { path: woundRound(path, side), radius: 0.07, tessellation: 5, updatable: true }, scene);
      tendril.material = tendrilMat;
      tendril.parent = root;
      tendril.isPickable = false;
      tendril.alwaysSelectAsActiveMesh = true;
      const points: Vector3[] = path.map((p) => p.clone());
      this.vinePoints.push(points);
      const sparks = particles(scene, `sorcery-vine-sparks-${side}`, 120, this.dot, new Vector3());
      // (Shed from anywhere along it, as it is this frame.)
      sparks.startPositionFunction = (_matrix, position) => {
        const a = points[Math.floor(Math.random() * points.length)];
        position.set(a.x + (Math.random() - 0.5) * 0.4, a.y + (Math.random() - 0.5) * 0.4, a.z + (Math.random() - 0.5) * 0.4);
      };
      sparks.blendMode = ParticleSystem.BLENDMODE_ADD;
      sparks.color1 = new Color4(0.6, 1, 0.55, 1);
      sparks.color2 = new Color4(0.3, 0.95, 0.5, 0.9);
      sparks.colorDead = new Color4(0.2, 0.7, 0.3, 0);
      sparks.minSize = 0.06;
      sparks.maxSize = 0.18;
      sparks.minLifeTime = 0.3;
      sparks.maxLifeTime = 0.7;
      sparks.minEmitPower = 0.3;
      sparks.maxEmitPower = 1.2;
      sparks.gravity = new Vector3(0, 0.8, 0);
      this.vineSparks.push(sparks);
      root.setEnabled(false);
      this.vineRoots.push(root);
      this.vines.push(vine);
      this.tendrils.push(tendril);
    }
    this.leaves = particles(scene, "sorcery-leaves", 80, this.dot, new Vector3());
    this.leaves.blendMode = ParticleSystem.BLENDMODE_ADD;
    this.leaves.color1 = new Color4(0.55, 1, 0.5, 1);
    this.leaves.color2 = new Color4(0.3, 1, 0.6, 1);
    this.leaves.colorDead = new Color4(0.2, 0.7, 0.3, 0);
    this.leaves.direction1 = new Vector3(-2, 1, -2);
    this.leaves.direction2 = new Vector3(2, 3, 2);
    this.leaves.gravity = new Vector3(0, -6, 0);
    this.leaves.minSize = 0.12;
    this.leaves.maxSize = 0.3;
    this.leaves.minLifeTime = 0.6;
    this.leaves.maxLifeTime = 1.2;
    this.leaves.minEmitPower = 2;
    this.leaves.maxEmitPower = 5;
    // The storm cloud: a dark, soft-edged disc high over him, its underside flickering with the bolts.
    this.cloud = MeshBuilder.CreateDisc("sorcery-cloud", { radius: 1, tessellation: 48 }, scene);
    this.cloud.rotation.x = Math.PI / 2;
    this.cloudMat = new StandardMaterial("sorcery-cloud-mat", scene);
    this.cloudMat.diffuseColor = Color3.Black();
    this.cloudMat.specularColor = Color3.Black();
    this.cloudMat.emissiveColor = new Color3(0.13, 0.14, 0.19);
    this.cloudMat.opacityTexture = cloudTexture(scene);
    this.cloudMat.disableLighting = true;
    this.cloudMat.backFaceCulling = false;
    this.cloud.material = this.cloudMat;
    this.hide(this.cloud);
    this.cloudGlow = MeshBuilder.CreateDisc("sorcery-cloud-glow", { radius: 1, tessellation: 48 }, scene);
    this.cloudGlow.rotation.x = Math.PI / 2;
    this.cloudGlowMat = glow(scene, "sorcery-cloud-glow-mat", SORCERY_COLORS.lightning, 0, this.cloudMat.opacityTexture as DynamicTexture);
    this.cloudGlowMat.alphaMode = 1;
    this.cloudGlowMat.backFaceCulling = false;
    this.cloudGlow.material = this.cloudGlowMat;
    this.hide(this.cloudGlow);
    // The bolts.
    for (let i = 0; i < BOLT_POOL; i++) {
      const path = Array.from({ length: BOLT_SEGMENTS + 1 }, (_, k) => new Vector3(0, (k / BOLT_SEGMENTS) * BOLT_HEIGHT, 0));
      const mesh = MeshBuilder.CreateTube(`sorcery-bolt-${i}`, { path, radius: 0.09, tessellation: 5, updatable: true }, scene);
      const mat = glow(scene, `sorcery-bolt-mat-${i}`, new Color3(0.85, 0.93, 1), 1);
      mat.alphaMode = 1;
      mesh.material = mat;
      this.hide(mesh);
      const flash = MeshBuilder.CreatePlane(`sorcery-bolt-flash-${i}`, { size: 1 }, scene);
      flash.billboardMode = Mesh.BILLBOARDMODE_ALL;
      const flashMat = glow(scene, `sorcery-bolt-flash-mat-${i}`, SORCERY_COLORS.lightning, 1, this.dot);
      flashMat.alphaMode = 1;
      flash.material = flashMat;
      this.hide(flash);
      this.bolts.push({ mesh, mat, flash, life: 0, path });
    }
    // On him.
    this.sparks = particles(scene, "sorcery-sparks", 80, this.dot, new Vector3());
    this.sparks.blendMode = ParticleSystem.BLENDMODE_ADD;
    this.sparks.color1 = new Color4(0.7, 0.88, 1, 1);
    this.sparks.color2 = new Color4(0.35, 0.6, 1, 1);
    this.sparks.colorDead = new Color4(0.2, 0.4, 1, 0);
    this.sparks.minEmitBox = new Vector3(-0.9, 0, -0.9);
    this.sparks.maxEmitBox = new Vector3(0.9, 2.2, 0.9);
    this.sparks.direction1 = new Vector3(-1.5, -0.5, -1.5);
    this.sparks.direction2 = new Vector3(1.5, 1.5, 1.5);
    this.sparks.minSize = 0.05;
    this.sparks.maxSize = 0.14;
    this.sparks.minLifeTime = 0.08;
    this.sparks.maxLifeTime = 0.22;
    this.sparks.minEmitPower = 2;
    this.sparks.maxEmitPower = 5;
    this.sparks.emitRate = 0;
    this.sparks.start();
    this.aura = MeshBuilder.CreateDisc("sorcery-aura", { radius: 1, tessellation: 40 }, scene);
    this.aura.rotation.x = Math.PI / 2;
    this.auraMat = glow(scene, "sorcery-aura-mat", new Color3(0.35, 0.65, 1), 0, this.dot);
    this.auraMat.alphaMode = 1;
    this.auraMat.backFaceCulling = false;
    this.aura.material = this.auraMat;
    this.hide(this.aura);
    this.auraMotes = particles(scene, "sorcery-aura-motes", 70, this.dot, new Vector3());
    this.auraMotes.blendMode = ParticleSystem.BLENDMODE_ADD;
    this.auraMotes.color1 = new Color4(0.5, 0.8, 1, 0.8);
    this.auraMotes.color2 = new Color4(0.3, 0.55, 1, 0.6);
    this.auraMotes.colorDead = new Color4(0.2, 0.4, 1, 0);
    this.auraMotes.minEmitBox = new Vector3(-0.6, -0.2, -0.6);
    this.auraMotes.maxEmitBox = new Vector3(0.6, 0.2, 0.6);
    this.auraMotes.direction1 = new Vector3(-0.3, -1, -0.3);
    this.auraMotes.direction2 = new Vector3(0.3, -0.4, 0.3);
    this.auraMotes.minSize = 0.08;
    this.auraMotes.maxSize = 0.2;
    this.auraMotes.minLifeTime = 0.4;
    this.auraMotes.maxLifeTime = 0.8;
    this.auraMotes.minEmitPower = 0.5;
    this.auraMotes.maxEmitPower = 1.2;
    this.auraMotes.emitRate = 0;
    this.auraMotes.start();
    const orbMat = glow(scene, "sorcery-orb-mat", new Color3(0.55, 0.85, 1), 1, this.dot);
    orbMat.alphaMode = 1;
    for (let i = 0; i < 2; i++) {
      const orb = MeshBuilder.CreatePlane(`sorcery-orb-${i}`, { size: 0.55 }, scene);
      orb.billboardMode = Mesh.BILLBOARDMODE_ALL;
      orb.material = orbMat;
      this.hide(orb);
      this.orbs.push(orb);
    }
    this.shield = MeshBuilder.CreateSphere("sorcery-shield", { diameter: 2.6, segments: 20 }, scene);
    this.shieldMat = glow(scene, "sorcery-shield-mat", new Color3(0.45, 0.75, 1), 0);
    this.shieldMat.alphaMode = 1;
    this.shieldMat.backFaceCulling = false;
    this.shieldMat.disableDepthWrite = true;
    this.shield.material = this.shieldMat;
    this.hide(this.shield);
    this.barrier = MeshBuilder.CreateSphere("sorcery-barrier", { diameter: 3.4, segments: 24 }, scene);
    this.barrierMat = glow(scene, "sorcery-barrier-mat", new Color3(0.3, 0.6, 1), 0, hexTexture(scene));
    this.barrierMat.alphaMode = 1;
    this.barrierMat.backFaceCulling = false;
    this.barrierMat.disableDepthWrite = true;
    this.barrier.material = this.barrierMat;
    this.hide(this.barrier);
    scene.onBeforeRenderObservable.add(() => this.update(Math.min(0.1, scene.getEngine().getDeltaTime() / 1000)));
  }

  // ---------- Warnings ----------

  /** A ring on the ground at `at`, `radius` wide, in `color`, for `seconds` (brightening as its moment comes). */
  ring(at: Vector3, radius: number, color: Color3, seconds: number) {
    const m = this.rings.find((r) => r.life <= 0) ?? this.rings[0];
    m.mesh.position.set(at.x, sampleGroundHeight(at.x, at.z) + 0.08, at.z);
    m.mesh.rotation.set(Math.PI / 2, 0, 0);
    m.mesh.scaling.set(radius, radius, 1);
    this.show(m, color, seconds);
  }

  /** A lane on the ground from `at` along `dir`, `length` long and `width` wide. */
  lane(at: Vector3, dir: Vector3, length: number, width: number, color: Color3, seconds: number) {
    const m = this.lanes.find((r) => r.life <= 0) ?? this.lanes[0];
    const mid = at.add(dir.scale(length / 2));
    m.mesh.position.set(mid.x, sampleGroundHeight(mid.x, mid.z) + 0.09, mid.z);
    m.mesh.rotation.set(Math.PI / 2, Math.atan2(dir.x, dir.z), 0);
    m.mesh.scaling.set(width, length, 1);
    this.show(m, color, seconds);
  }

  /** A cone on the ground from `at`, facing `yaw`, out to `range` (its spread fixed: see fan). */
  cone(at: Vector3, yaw: number, range: number, color: Color3, seconds: number) {
    const m = this.cones[0];
    m.mesh.position.set(at.x, sampleGroundHeight(at.x, at.z) + 0.1, at.z);
    m.mesh.rotation.set(0, yaw, 0);
    m.mesh.scaling.set(range, 1, range);
    this.show(m, color, seconds);
  }

  // ---------- The spells ----------

  /** Frost: a wall of ice-light racing out round him in a ring to `radius`, spikes of ice along its edge as it gets there, a freezing mist. */
  frostNova(at: Vector3, radius: number) {
    const ground = sampleGroundHeight(at.x, at.z);
    const m = this.novaRing;
    m.mesh.position.set(at.x, ground + 0.12, at.z);
    m.mesh.rotation.set(Math.PI / 2, 0, 0);
    this.show(m, SORCERY_COLORS.frost, 0.6);
    this.frostWall.position.set(at.x, ground, at.z);
    this.frostWall.setEnabled(true);
    this.frostWallAge = 0;
    this.spikeAt.set(at.x, ground, at.z);
    this.spikeRadius = radius;
    this.spikeLife = 1.6;
    this.spikes.forEach((s, i) => {
      // (Round the ring's edge — not under him: where the wall comes to a stop.)
      const a = (i / SPIKES) * Math.PI * 2 + Math.random() * 0.15;
      const r = radius * (0.9 + Math.random() * 0.12);
      s.position.set(at.x + Math.sin(a) * r, ground, at.z + Math.cos(a) * r);
      s.rotation.set((Math.random() - 0.5) * 0.5, 0, (Math.random() - 0.5) * 0.5);
      s.metadata = 0.9 + Math.random() * 1.6; // (its height)
      s.setEnabled(true);
    });
    this.burst(this.mist, at.x, ground + 0.3, at.z, 0.5, 0.5, 90, radius * 0.9, radius * 1.4);
  }

  /** A wind blade `i` (0..5): placed at `at`, turned to `yaw` and spun to `spin` (radians) — or put away (null). */
  blade(i: number, at: Vector3 | null, yaw = 0, spin = 0) {
    const b = this.blades[i];
    if (!at) {
      if (b.mesh.isEnabled()) b.mesh.setEnabled(false);
      b.trail.emitRate = 0;
      return;
    }
    b.mesh.setEnabled(true);
    b.mesh.position.copyFrom(at);
    b.mesh.rotation.set(0, yaw + spin, 0);
    if (!b.trail.isStarted()) b.trail.start();
    b.trail.emitRate = 120;
  }

  /** Fire: lava bursting up out of the ground at `at`, `radius` across. */
  eruption(at: Vector3, radius: number) {
    const ground = sampleGroundHeight(at.x, at.z);
    this.bursts.play("fire", new Vector3(at.x, ground + 1, at.z), radius * 1.3);
    const lava = this.lava[this.nextLava];
    this.nextLava = (this.nextLava + 1) % this.lava.length;
    this.burst(lava, at.x, ground + 0.1, at.z, radius * 0.4, 0.1, 70);
  }

  /** The vines: rising (`rise` 0..1) either side of `at`, facing `yaw`; `clap` 0..1 lashes them in to meet in front. Null: gone. */
  vinesAt(at: Vector3 | null, yaw = 0, rise = 0, clap = 0) {
    this.vineRoots.forEach((root, side) => {
      if (!at || rise <= 0) {
        root.setEnabled(false);
        return;
      }
      const s = side === 0 ? -1 : 1;
      const out = 2.2;
      const x = at.x + Math.cos(yaw) * s * out;
      const z = at.z - Math.sin(yaw) * s * out;
      root.setEnabled(true);
      // (Out of the ground: drawn up from below it as they rise.)
      root.position.set(x, sampleGroundHeight(x, z) - (1 - rise) * VINE_LENGTH, z);
      root.rotation.set(0, yaw, 0);
      const path = vineShape(s, clap, this.clock + side * 0.7);
      MeshBuilder.CreateTube("", { path, radiusFunction: vineRadius, instance: this.vines[side] });
      MeshBuilder.CreateTube("", { path: woundRound(path, side), radius: 0.07, instance: this.tendrils[side] });
      root.computeWorldMatrix(true);
      const world = root.getWorldMatrix();
      path.forEach((p, i) => Vector3.TransformCoordinatesToRef(p, world, this.vinePoints[side][i]));
    });
    for (const sp of this.vineSparks) {
      const on = !!at && rise > 0;
      if (on && !sp.isStarted()) sp.start();
      sp.emitRate = on ? 140 : 0;
    }
  }

  /** Leaves and splinters torn off where the vines meet. */
  vineClap(at: Vector3) {
    this.burst(this.leaves, at.x, sampleGroundHeight(at.x, at.z) + 1.5, at.z, 1.2, 1.5, 70);
  }

  /** The storm: its cloud over `at`, `radius` across, for `seconds` (null: gone at once). */
  storm(at: Vector3 | null, radius = 1, seconds = 1) {
    if (!at) {
      this.cloudLife = 0;
      return;
    }
    const y = sampleGroundHeight(at.x, at.z) + BOLT_HEIGHT;
    this.cloud.position.set(at.x, y, at.z);
    this.cloudGlow.position.set(at.x, y - 0.3, at.z);
    this.cloud.scaling.set(radius * 1.25, radius * 1.25, 1);
    this.cloudGlow.scaling.set(radius * 1.1, radius * 1.1, 1);
    this.cloudLife = this.cloudTotal = seconds;
    this.cloud.setEnabled(true);
    this.cloudGlow.setEnabled(true);
  }

  /** A bolt down from the cloud onto `at`. */
  bolt(at: Vector3) {
    const b = this.bolts[this.nextBolt];
    this.nextBolt = (this.nextBolt + 1) % BOLT_POOL;
    const ground = sampleGroundHeight(at.x, at.z);
    // A fresh crooked path each time, from the cloud straight down onto the spot (its ends where they must be, its middle wandering).
    b.path.forEach((p, k) => {
      const t = k / BOLT_SEGMENTS;
      const wander = k === 0 || k === BOLT_SEGMENTS ? 0 : 0.7 * Math.sin(Math.PI * t);
      p.set(at.x + (Math.random() - 0.5) * 2 * wander, ground + BOLT_HEIGHT * (1 - t), at.z + (Math.random() - 0.5) * 2 * wander);
    });
    MeshBuilder.CreateTube("", { path: b.path, radius: 0.09, tessellation: 5, instance: b.mesh });
    b.mesh.setEnabled(true);
    b.flash.position.set(at.x, ground + 0.6, at.z);
    b.flash.setEnabled(true);
    b.life = 0.16;
    this.cloudGlowMat.alpha = 0.55;
    this.bursts.play("frost", new Vector3(at.x, ground + 1, at.z), 0.9);
  }

  /** On him: the aura he floats on (`float` 0..1), at `feet`; his orbs at the two hands; the sparks of a spell charging (`charge`). */
  body(feet: Vector3 | null, float: number, hands: (Vector3 | null)[], charge: number) {
    const on = !!feet;
    this.aura.setEnabled(on && float > 0.02);
    if (feet && float > 0.02) {
      this.aura.position.set(feet.x, feet.y - 0.05, feet.z);
      this.aura.scaling.setAll(1.1 + 0.15 * Math.sin(this.clock * 5));
      this.auraMat.alpha = 0.7 * float;
      (this.auraMotes.emitter as Vector3).copyFrom(feet);
    }
    this.auraMotes.emitRate = on ? 60 * float : 0;
    this.orbs.forEach((orb, i) => {
      const at = hands[i];
      orb.setEnabled(on && !!at);
      if (at) {
        orb.position.copyFrom(at);
        orb.scaling.setAll((1 + 0.12 * Math.sin(this.clock * 8 + i)) * (1 + charge * 0.8));
      }
    });
    if (feet) (this.sparks.emitter as Vector3).copyFrom(feet);
    this.sparks.emitRate = on ? 260 * charge : 0;
  }

  /** His shield (0..1 up) and his barrier (0..1 up), round `middle` (null: both down). */
  guard(middle: Vector3 | null, shield: number, barrier: number) {
    this.shield.setEnabled(!!middle && shield > 0.01);
    this.barrier.setEnabled(!!middle && barrier > 0.01);
    if (!middle) return;
    this.shield.position.copyFrom(middle);
    this.shieldMat.alpha = 0.32 * shield;
    this.shield.scaling.setAll(0.85 + 0.15 * shield);
    this.barrier.position.copyFrom(middle);
    this.barrierMat.alpha = (0.45 + 0.12 * Math.sin(this.clock * 4)) * barrier;
    this.barrier.scaling.setAll(0.9 + 0.1 * barrier);
    this.barrier.rotation.y = this.clock * 0.3;
  }

  /**
   * Whose light it's all in: a sorcerer's own blue lightning, or Kush's toxic green (King Zaza's) — the bolts, their flashes, the
   * storm's glow, the aura he floats on, his orbs, his shield and barrier. (One great boss at a time: set by the one fighting.)
   */
  tint(kush: boolean) {
    if (kush === this.kushTint) return;
    this.kushTint = kush;
    const pick = (blue: Color3, green: Color3) => (kush ? green : blue);
    for (const b of this.bolts) {
      b.mat.emissiveColor.copyFrom(pick(new Color3(0.85, 0.93, 1), new Color3(0.8, 1, 0.65)));
      (b.flash.material as StandardMaterial).emissiveColor.copyFrom(pick(SORCERY_COLORS.lightning, SORCERY_COLORS.kush));
    }
    this.cloudGlowMat.emissiveColor.copyFrom(pick(SORCERY_COLORS.lightning, SORCERY_COLORS.kush));
    this.auraMat.emissiveColor.copyFrom(pick(new Color3(0.35, 0.65, 1), new Color3(0.45, 1, 0.25)));
    (this.orbs[0].material as StandardMaterial).emissiveColor.copyFrom(pick(new Color3(0.55, 0.85, 1), new Color3(0.6, 1, 0.4)));
    this.shieldMat.emissiveColor.copyFrom(pick(new Color3(0.45, 0.75, 1), new Color3(0.5, 1, 0.35)));
    this.barrierMat.emissiveColor.copyFrom(pick(new Color3(0.3, 0.6, 1), new Color3(0.4, 0.95, 0.2)));
    this.sparks.color1 = kush ? new Color4(0.75, 1, 0.6, 1) : new Color4(0.7, 0.88, 1, 1);
    this.sparks.color2 = kush ? new Color4(0.4, 1, 0.25, 1) : new Color4(0.35, 0.6, 1, 1);
  }
  private kushTint = false;

  /** Everything put away (the fight over, a cutscene). */
  clear() {
    for (const m of [...this.rings, ...this.lanes, ...this.cones, this.novaRing]) {
      m.life = 0;
      m.mesh.setEnabled(false);
    }
    this.spikeLife = 0;
    this.spikes.forEach((s) => s.setEnabled(false));
    this.frostWallAge = -1;
    this.frostWall.setEnabled(false);
    for (let i = 0; i < BLADE_POOL; i++) this.blade(i, null);
    this.vinesAt(null);
    this.storm(null);
    this.body(null, 0, [], 0);
    this.guard(null, 0, 0);
  }

  // ---------- Each frame ----------

  private update(dt: number) {
    this.clock += dt;
    this.bursts.update(dt);
    for (const m of [...this.rings, ...this.lanes, ...this.cones]) {
      if (m.life <= 0) continue;
      m.life -= dt;
      const k = 1 - Math.max(0, m.life) / m.total;
      m.mat.alpha = (0.25 + 0.5 * k) * (0.8 + 0.2 * Math.sin(this.clock * (8 + k * 16)));
      if (m.life <= 0) m.mesh.setEnabled(false);
    }
    const n = this.novaRing;
    if (n.life > 0) {
      n.life -= dt;
      const t = 1 - Math.max(0, n.life) / n.total;
      const r = this.spikeRadius * (0.2 + 0.85 * (1 - Math.pow(1 - t, 3)));
      n.mesh.scaling.set(r, r, 1);
      n.mat.alpha = 0.9 * (1 - t);
      if (n.life <= 0) n.mesh.setEnabled(false);
    }
    if (this.frostWallAge >= 0) {
      this.frostWallAge += dt;
      const t = this.frostWallAge;
      // Out from him to the full ring in a blink, standing a moment at its edge, then fading.
      const k = Math.min(1, t / FROST_WALL_OUT);
      const r = this.spikeRadius * (0.12 + 0.88 * (1 - Math.pow(1 - k, 3)));
      const h = FROST_WALL_HEIGHT * Math.min(1, t / 0.12);
      this.frostWall.scaling.set(r, h, r);
      this.frostWall.position.y = this.spikeAt.y + h / 2 - 0.05;
      this.frostWallMat.alpha = 0.85 * (t < FROST_WALL_OUT ? 1 : Math.max(0, 1 - (t - FROST_WALL_OUT) / 0.6));
      if (t > FROST_WALL_OUT + 0.6) {
        this.frostWallAge = -1;
        this.frostWall.setEnabled(false);
      }
    }
    if (this.spikeLife > 0) {
      this.spikeLife -= dt;
      const age = 1.6 - this.spikeLife - FROST_WALL_OUT * 0.8;
      // Thrust up in a blink as the wall reaches them, standing a moment, sinking back into the ground.
      const up = age < 0 ? 0 : age < 0.12 ? age / 0.12 : this.spikeLife < 0.5 ? this.spikeLife / 0.5 : 1;
      for (const s of this.spikes) {
        const h = (s.metadata as number) * up;
        s.scaling.set(1, Math.max(0.01, h), 1);
        s.position.y = this.spikeAt.y + h / 2 - 0.1;
        if (this.spikeLife <= 0) s.setEnabled(false);
      }
    }
    if (this.cloudLife > 0) {
      this.cloudLife -= dt;
      const t = 1 - this.cloudLife / this.cloudTotal;
      const fade = Math.min(1, t * this.cloudTotal * 2, this.cloudLife * 2);
      this.cloudMat.alpha = 0.85 * fade;
      this.cloud.rotation.y += dt * 0.05;
      this.cloudGlowMat.alpha = Math.max(0, this.cloudGlowMat.alpha - dt * 3) + (Math.random() < dt * 3 ? 0.2 * fade : 0);
    }
    if (this.cloudLife <= 0 && this.cloud.isEnabled()) {
      this.cloud.setEnabled(false);
      this.cloudGlow.setEnabled(false);
    }
    for (const b of this.bolts) {
      if (b.life <= 0) continue;
      b.life -= dt;
      const k = Math.max(0, b.life / 0.16);
      b.mat.alpha = k;
      b.flash.scaling.setAll(2.2 + (1 - k) * 2);
      b.flash.visibility = k;
      if (b.life <= 0) {
        b.mesh.setEnabled(false);
        b.flash.setEnabled(false);
      }
    }
  }

  // ---------- Helpers ----------

  private mark(mesh: Mesh, opacity: DynamicTexture | null, flat: boolean): Mark {
    if (flat) mesh.rotation.x = Math.PI / 2;
    const mat = new StandardMaterial(`${mesh.name}-mat`, this.scene);
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    if (opacity) mat.opacityTexture = opacity;
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.zOffset = -4;
    mat.alpha = 0;
    mesh.material = mat;
    this.hide(mesh);
    return { mesh, mat, life: 0, total: 1 };
  }

  private show(m: Mark, color: Color3, seconds: number) {
    m.mat.emissiveColor = color;
    m.life = m.total = Math.max(0.05, seconds);
    m.mesh.setEnabled(true);
  }

  private hide(mesh: Mesh) {
    mesh.parent = this.root;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.setEnabled(false);
  }

  private burst(ps: ParticleSystem, x: number, y: number, z: number, spread: number, up: number, count: number, minPower = 1, maxPower = 3) {
    (ps.emitter as Vector3).set(x, y, z);
    ps.minEmitBox = new Vector3(-spread, 0, -spread);
    ps.maxEmitBox = new Vector3(spread, up, spread);
    if (ps.name === "sorcery-mist") {
      ps.direction1 = new Vector3(-1, 0.1, -1);
      ps.direction2 = new Vector3(1, 0.5, 1);
      ps.minSize = 1;
      ps.maxSize = 2.4;
      ps.minEmitPower = minPower;
      ps.maxEmitPower = maxPower;
    }
    ps.manualEmitCount = count;
    ps.reset();
    ps.start();
  }
}

// ---------- Meshes and textures ----------

/** How long a vine is (m), and how many joints it's bent at. */
const VINE_LENGTH = 6.2;
const VINE_JOINTS = 28;

/**
 * A vine's line, in its root's frame (+Y up, +Z ahead of him, its side `s` out along X): standing up out of the ground and curled
 * back like a snake about to strike, a wave running up it all the while (slithering); then, as `clap` goes 0 → 1, lashed over and
 * down to the front, turning in to meet the other — its root first and its tip last, the tip whipping on past the rest and
 * snapping straight (a whip's crack), not swung stiff like a branch.
 */
function vineShape(s: number, clap: number, time: number): Vector3[] {
  const step = VINE_LENGTH / VINE_JOINTS;
  const LAG = 0.6;
  const points = [new Vector3(0, 0, 0)];
  let at = points[0];
  for (let i = 0; i < VINE_JOINTS; i++) {
    const t = i / (VINE_JOINTS - 1);
    // How far this joint is through the lash: the root starts it, each joint further up a little after — and the tip overshoots.
    const u = Math.max(0, Math.min(1, clap * (1 + LAG) - LAG * t));
    const lash = u >= 1 ? 1 : 1 + 2.70158 * Math.pow(u - 1, 3) + 1.70158 * Math.pow(u - 1, 2);
    const pitch = -0.35 - 0.55 * t * t + lash * (0.6 + 1.9 * t + 0.35 * t * t); // (0: up; on toward ahead, and past it, down)
    const slither = (1 - 0.75 * Math.min(1, lash)) * (0.12 + 0.55 * t);
    const turn = lash * (0.08 + 0.5 * t) + slither * Math.sin(t * 7.5 - time * 7.5); // (in toward the other; and the wave, side to side)
    const sway = slither * 0.6 * Math.cos(t * 6 - time * 6.5);
    const across = Math.sin(pitch);
    const d = new Vector3(-s * across * Math.sin(turn) + Math.sin(sway) * Math.cos(pitch), Math.cos(pitch) * Math.cos(sway), across * Math.cos(turn));
    at = at.add(d.normalize().scale(step));
    points.push(at);
  }
  return points;
}

/** The vine's thickness along it: thick at the root, to a fine point at the tip, a little knotted. */
function vineRadius(i: number): number {
  const t = i / VINE_JOINTS;
  return (0.32 + 0.05 * Math.sin(i * 1.3)) * Math.pow(1 - t, 0.8) + 0.035;
}

/** The thinner one wound round the vine's line: spiralling up it, closer in toward the tip. */
function woundRound(path: Vector3[], side: number): Vector3[] {
  const out: Vector3[] = [];
  const turns = 9;
  for (let k = 0; k <= 48; k++) {
    const f = (k / 48) * (path.length - 1);
    const i = Math.min(path.length - 2, Math.floor(f));
    const c = Vector3.Lerp(path[i], path[i + 1], f - i);
    const along = path[i + 1].subtract(path[i]).normalize();
    const n = Vector3.Cross(along, Math.abs(along.x) < 0.9 ? Vector3.Right() : Vector3.Forward()).normalize();
    const b = Vector3.Cross(along, n);
    const a = (k / 48) * Math.PI * turns + side * Math.PI;
    const r = 0.45 * (1 - k / 48) + 0.08;
    out.push(c.add(n.scale(Math.cos(a) * r)).add(b.scale(Math.sin(a) * r)));
  }
  return out;
}

function particles(scene: Scene, name: string, capacity: number, texture: DynamicTexture, emitter: Vector3 | Mesh): ParticleSystem {
  const ps = new ParticleSystem(name, capacity, scene);
  ps.particleTexture = texture;
  ps.emitter = emitter;
  ps.minEmitBox = Vector3.Zero();
  ps.maxEmitBox = Vector3.Zero();
  ps.emitRate = 0;
  return ps;
}

function glow(scene: Scene, name: string, color: Color3, alpha: number, opacity?: DynamicTexture): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = Color3.Black();
  m.specularColor = Color3.Black();
  m.emissiveColor = color;
  m.disableLighting = true;
  m.alpha = alpha;
  if (opacity) m.opacityTexture = opacity;
  return m;
}

function canvasTexture(scene: Scene, name: string, size: number, alphaAt: (x: number, y: number) => number): DynamicTexture {
  const tex = new DynamicTexture(name, size, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(Math.max(0, Math.min(1, alphaAt((x / (size - 1)) * 2 - 1, (y / (size - 1)) * 2 - 1))) * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  tex.update();
  tex.hasAlpha = true;
  return tex;
}

/** A soft round dot. */
function softDot(scene: Scene): DynamicTexture {
  return canvasTexture(scene, "sorcery-dot", 64, (x, y) => Math.pow(Math.max(0, 1 - Math.hypot(x, y)), 1.6));
}

/** A ring: a bright edge, a faint fill. */
function ringTexture(scene: Scene): DynamicTexture {
  return canvasTexture(scene, "sorcery-ring", 128, (x, y) => {
    const d = Math.hypot(x, y);
    if (d > 1) return 0;
    return 0.18 + Math.exp(-Math.pow((d - 0.93) / 0.05, 2)) * 0.9;
  });
}

/** A lane: bright sides, a faint fill, brightest toward its far end. */
function laneTexture(scene: Scene): DynamicTexture {
  return canvasTexture(scene, "sorcery-lane", 64, (x, y) => (0.16 + 0.7 * Math.exp(-Math.pow((Math.abs(x) - 0.92) / 0.06, 2))) * (0.6 + 0.4 * (1 - y) * 0.5));
}

/** A soft, lumpy cloud. */
function cloudTexture(scene: Scene): DynamicTexture {
  return canvasTexture(scene, "sorcery-cloud", 128, (x, y) => {
    const d = Math.hypot(x, y);
    const lumps = 0.12 * Math.sin(x * 9 + Math.cos(y * 7)) * Math.cos(y * 8 - x * 3);
    return Math.max(0, Math.min(1, (1 - d + lumps) * 2.2)) * 0.95;
  });
}

/** The blade's look: brightest along its outer edge, fading inward and along its tail. */
function crescentTexture(scene: Scene): DynamicTexture {
  return canvasTexture(scene, "sorcery-crescent", 64, (x, y) => ((y + 1) / 2) * (0.35 + 0.65 * ((x + 1) / 2)));
}

/** The frost wall's look: icy streaks running up it, brightest at its foot and gone toward its top (u round it, v up it). */
function iceWallTexture(scene: Scene): DynamicTexture {
  return canvasTexture(scene, "sorcery-ice-wall", 128, (x, y) => {
    const up = (1 - y) / 2; // 0 at its foot, 1 at its top (the texture's v runs down the canvas)
    const streaks = 0.5 + 0.5 * Math.sin(x * 40 + Math.sin(x * 13) * 2) * Math.sin(x * 23);
    return (0.35 + 0.65 * streaks) * Math.pow(1 - up, 1.4) + Math.exp(-Math.pow(up / 0.06, 2)) * 0.5;
  });
}

/** A lattice of light (the barrier). */
function hexTexture(scene: Scene): DynamicTexture {
  return canvasTexture(scene, "sorcery-hex", 128, (x, y) => {
    const gx = x * 7;
    const gy = y * 7;
    const line = (v: number) => Math.max(0, 1 - Math.abs(v - Math.round(v)) / 0.08);
    return 0.12 + Math.max(line(gx), line(gy * 0.866 + gx * 0.5), line(gy * 0.866 - gx * 0.5)) * 0.6;
  });
}

/** A flat cone (a fan) of radius 1 round local +Z, `halfAngle` either side, lying on the ground (vertex alpha fading to its edge). */
function fan(scene: Scene, name: string, halfAngle: number): Mesh {
  const steps = 24;
  const positions = [0, 0, 0];
  const colors = [1, 1, 1, 0.15];
  for (let i = 0; i <= steps; i++) {
    const a = -halfAngle + (2 * halfAngle * i) / steps;
    positions.push(Math.sin(a), 0, Math.cos(a));
    colors.push(1, 1, 1, 0.75);
  }
  const indices: number[] = [];
  for (let i = 1; i <= steps; i++) indices.push(0, i, i + 1);
  const mesh = new Mesh(name, scene);
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.colors = colors;
  data.normals = positions.map((_, i) => (i % 3 === 1 ? 1 : 0));
  data.applyToMesh(mesh);
  mesh.hasVertexAlpha = true;
  return mesh;
}

/** A wind blade: a crescent, flat, curving round local +Z (its sharp edge outward), about 3 m across. */
function crescent(scene: Scene, name: string): Mesh {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const segs = 18;
  for (let k = 0; k <= segs; k++) {
    const u = k / segs;
    const a = -1.2 + u * 2.4;
    const thick = 0.35 * Math.sin(Math.PI * u) + 0.02;
    for (const r of [1.5 - thick, 1.5]) {
      positions.push(Math.sin(a) * r, 0, Math.cos(a) * r - 1.2);
      uvs.push(u, r === 1.5 ? 1 : 0);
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
  return mesh;
}
