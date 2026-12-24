// src/babylon/world/LostRuinsBuilder.ts
// The Lost Haze Ruins (content/world/geography's LOST_RUINS): a basin of sand in the south-west, on no map — the ruins of a people
// nobody remembers, half buried, and the great cave in the cliff behind them that magic is said to come from. Only mages go there.
//  - in from the east under a broken gateway, down an avenue of columns (broken off at all heights, some fallen) to the cave;
//  - a temple's floor to the north, its columns standing round it, an altar at its head; a ring of broken wall to the south; roofless
//    houses about, their walls broken off; obelisks (one fallen); blocks strewn everywhere, half sunk in the sand;
//  - blue crystals growing out of the sand, thickest toward the cave — the magic in the place, made stone;
//  - the cave: a great hill of sand high as a tower, its mouth a wide, smooth arch of sandstone between two pillars; inside, sandstone
//    walls warm with the daylight from the mouth and blue with its crystals' glow (both baked in), a sand floor, and at its back, on
//    a pillar, a skull of blue crystal, glowing;
//  - and a sandstorm that never quite stops: sand blowing through, a yellow haze over the distance, and here and there a blue mote of
//    the magic in it — a desert out of an old adventure (the user's picture: the Desert Resort of Pokémon Black and White).
//
// Built to be cheap, as the Battle Area is: merged by material into one mesh per 80 m tile, the whole of it switched off while the
// player is far away, each solid piece giving its own footprint for the people walking about (core/ColliderIndex.addFootprint).

import { LitMaterial } from "./LitMaterial";
import {
  Color3,
  Color4,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  type Material,
  ParticleSystem,
  type Scene,
  type ShadowGenerator,
  StandardMaterial,
  Texture,
  TransformNode,
  Vector3,
  VertexData,
  VertexBuffer,
} from "@babylonjs/core";
import { LOST_RUINS, RUINS_CAVE, RUINS_LAYOUT, RUINS_ROAD, RUINS_SKULL, inLostRuins, inRuinsCave, ruinsRoadAt } from "../../content/world/geography";
import { addFootprint, addRoundSolid } from "../core/ColliderIndex";
import { textureSetFile } from "../../content/assetPaths";
import { createPbrTextureSetMaterial } from "./PbrTextureSet";
import { RUINS_CAP, RUINS_CAVE_FLOOR, RUINS_HEIGHT, ruinsCapHeight, ruinsRoadHeight, sampleGroundHeight } from "./TerrainBuilder";
import { applyWorldScaledUV } from "./UvUtils";
import { createBox } from "./fastBox";

const C = LOST_RUINS.center;
const G = RUINS_HEIGHT;
const K = RUINS_CAVE;
/** Each merged tile, and how far off the whole of it is switched off. */
const TILE = 80;
const DRAW_DISTANCE = 900;
/** The cave's floor, down under the ruins. */
const F = RUINS_CAVE_FLOOR;
/** The avenue: along this line (z) from the gateway (x) in to the top of the road down (the cave's mouth is at its foot). */
const WAY_Z = RUINS_LAYOUT.wayZ;
const GATE_X = RUINS_LAYOUT.gateX;
const ROAD = RUINS_ROAD;
const ROAD_TOP_X = ROAD.from.x + ROAD.length;
const MOUTH_X = ROAD_TOP_X;
/** The temple (north) and the ring of wall (south): their middles. */
const TEMPLE = RUINS_LAYOUT.temple;
const RING = RUINS_LAYOUT.ring;
/** The sand's cap over the cave (out to here from its middle), and the broken wall round it. */
const CAP_R = K.radius + RUINS_CAP + 0.6;
const CAP_WALL_R = K.radius + 11;
/** The road's walls: this thick (out from its edge). */
const WALL_THICK = 6.5;
/** How long a soul takes to reach the skull (s), and where the bar under the skull is (on its pillar's face, toward the mouth). */
const SOUL_SECONDS = 1.8;
/** The skull filled: its two souls circle it this long (s), then leap up and are gone in FILLED_LEAP; the stars after. */
const FILLED_CIRCLE = 2.2;
const FILLED_LEAP = 0.4;
const FILLED_SECONDS = 5;
/** The skull's pillar, at the back of the cave. */
const PILLAR = { x: RUINS_SKULL.x, z: RUINS_SKULL.z, height: 5.2 };
const BAR_AT = { x: PILLAR.x + Math.sin(K.mouthBearing) * 1.75, y: F + 1.2 + PILLAR.height * 0.62, z: PILLAR.z + Math.cos(K.mouthBearing) * 1.75 };

function seed(x: number, z: number, k = 0): number {
  const s = Math.sin(x * 47.13 + z * 21.71 + k * 13.37) * 41231.97;
  return s - Math.floor(s);
}

/** A smooth noise for the rock (a few waves, no texture needed). */
function lumps(a: number, b: number): number {
  return Math.sin(a * 5.1 + b * 2.3) * 0.5 + Math.sin(a * 11.7 - b * 4.1 + 1.3) * 0.3 + Math.sin(a * 23.3 + b * 9.7 + 0.4) * 0.2;
}

/** How far a cave dome's rock bulges at `theta` round it, `phi` up it (a share of its radius): out only outside, in only inside. */
function domeLump(theta: number, phi: number, rough: number, inward: boolean): number {
  const fromMouth = Math.abs(Math.atan2(Math.sin(theta - K.mouthBearing), Math.cos(theta - K.mouthBearing)));
  return (lumps(theta * 1.7, phi * 2.3) * 0.5 + (inward ? -0.5 : 0.5)) * rough * Math.min(1, Math.max(0, (fromMouth - 0.3) / 0.6));
}

/** The cave's inner rock: how rough (see domeLump). */
const CAVE_ROUGH = 0.1;

/** A light baked into the cave's rock: where, its colour, how far it reaches. */
interface CaveLight {
  x: number;
  y: number;
  z: number;
  color: Color3;
  reach: number;
}

export class LostRuinsBuilder {
  private root: TransformNode;
  private parts = new Map<string, { material: Material; meshes: Mesh[] }>();
  private sandstone: Material;
  private paving: Material;
  private sand: Material;
  private crystal: StandardMaterial;
  private skull: LitMaterial;
  private dark: LitMaterial;
  private lights: CaveLight[] = [];
  /** The sandstorm round him while he's in the ruins (sand blowing through, a haze over the distance, a blue mote here and there), and the motes rising round the skull. */
  private haze: ParticleSystem;
  private dust: ParticleSystem;
  private magic: ParticleSystem;
  private motes: ParticleSystem;
  private halo: Mesh;
  private enabled = true;
  private clock = 0;

  constructor(
    private scene: Scene,
    private shadows?: ShadowGenerator,
  ) {
    this.root = new TransformNode("lost-ruins", scene);
    const tinted = (m: Material, c: [number, number, number]) => {
      (m as unknown as { albedoColor: Color3 }).albedoColor = new Color3(...c);
      return m;
    };
    // Sandstone, pale and warm; worn paving; and sand (the ground's own — the cave's hill is made of it).
    this.sandstone = tinted(
      createPbrTextureSetMaterial(scene, {
        name: "stone_wall_05",
        diffuseFile: "stone_wall_05_diff_1k.jpg",
        normalFile: "stone_wall_05_nor_gl_1k.png",
        roughnessFile: "stone_wall_05_rough_1k.png",
        uScale: 1,
        vScale: 1,
      }),
      [2.55, 2.1, 1.48],
    );
    this.paving = tinted(
      createPbrTextureSetMaterial(scene, { name: "medieval_blocks_03", diffuseFile: "medieval_blocks_03_diff_1k.jpg", normalFile: "medieval_blocks_03_nor_gl_1k.png", uScale: 1, vScale: 1 }),
      [2.2, 1.85, 1.35],
    );
    this.sand = tinted(createPbrTextureSetMaterial(scene, { name: "sand_01", diffuseFile: "sand_01_diff_1k.jpg", roughnessFile: "sand_01_rough_1k.jpg", uScale: 1, vScale: 1 }), [1.15, 1.02, 0.86]);
    // The magic in the place, made stone: crystal glowing blue — and the skull, brighter, a little paler.
    this.crystal = new StandardMaterial("ruins-crystal", scene);
    this.crystal.diffuseColor = new Color3(0.1, 0.25, 0.4);
    this.crystal.emissiveColor = new Color3(0.25, 0.62, 1);
    this.crystal.specularColor = new Color3(0.9, 0.95, 1);
    this.crystal.specularPower = 96;
    this.skull = new LitMaterial("ruins-skull", scene);
    this.skull.diffuseColor = new Color3(0.2, 0.45, 0.7);
    this.skull.emissiveColor = new Color3(0.42, 0.8, 1);
    this.skull.specularColor = Color3.White();
    this.skull.specularPower = 128;
    this.dark = new LitMaterial("ruins-dark", scene);
    this.dark.diffuseColor = new Color3(0.02, 0.04, 0.08);
    this.dark.emissiveColor = new Color3(0.01, 0.05, 0.12);
    this.dark.specularColor = Color3.Black();

    this.buildGateway();
    this.buildAvenue();
    this.buildTemple();
    this.buildRing();
    this.buildHouses();
    this.buildObelisks();
    this.buildRubble();
    this.buildCrystals();
    this.buildSkullPillar();
    this.buildCave();
    this.flush();
    this.halo = this.buildHalo();
    this.haze = this.buildSandstorm();
    this.dust = this.buildDust();
    this.magic = this.buildMagic();
    this.motes = this.buildMotes();
  }

  /** The haze round him while he's in the ruins (thicker in the cave), the skull's glow breathing; the whole switched off far away. */
  update(playerPos: Vector3, dt: number) {
    this.clock += dt;
    const fromMiddle = Math.hypot(playerPos.x - C.x, playerPos.z - C.z);
    const inside = inLostRuins(playerPos.x, playerPos.z, 10);
    const cave = inRuinsCave(playerPos.x, playerPos.z, 4);
    // (Outside: the sandstorm blowing through and its haze; in the cave, out of the wind: only the magic in the air, thicker.)
    for (const ps of [this.haze, this.dust, this.magic]) if (inside) (ps.emitter as Vector3).set(playerPos.x, sampleGroundHeight(playerPos.x, playerPos.z) + 0.2, playerPos.z);
    this.haze.emitRate = inside && !cave ? 70 : 0;
    this.dust.emitRate = inside && !cave ? 2.2 : 0;
    this.magic.emitRate = inside ? (cave ? 14 : 4) : 0;
    // The skull's glow: dim till souls come to it, brighter with each, blazing once it's full — and calm after it's given its gift.
    const power = this.skullClaimed ? 0.55 : this.skullPower;
    const full = !this.skullClaimed && this.skullPower >= 1;
    const breath = (full ? 0.8 : 0.85) + (full ? 0.2 : 0.15) * Math.sin(this.clock * (full ? 3.2 : 1.6));
    const k = (0.25 + 0.75 * power) * (full ? 1.45 : 1) * breath;
    this.skull.emissiveColor.set(0.42 * k, 0.8 * k, Math.min(1.6, k));
    this.halo.scaling.setAll((3 + 4.5 * power + (full ? 3 : 0)) * (0.92 + 0.08 * Math.sin(this.clock * 1.6)));
    this.motes.emitRate = fromMiddle < 260 ? 4 + 18 * power + (full ? 30 : 0) : 0;
    this.updateSouls(dt);
    this.updateFilled(dt);
    const near = fromMiddle < DRAW_DISTANCE;
    if (near === this.enabled) return;
    this.enabled = near;
    this.root.setEnabled(near);
    this.halo.setEnabled(near);
  }

  // ---------- The souls ----------
  // Each mage that falls in the cave gives the skull its soul: a wisp of blue light rising off the body and flying to it, filling the
  // bar under it (GameEngine counts them — see SOULS_TO_UNLOCK). Full, it blazes (see skullFilled), and he may touch it.

  private skullPower = 0;
  private skullClaimed = false;
  private bar: { frame: Mesh; fill: Mesh } | null = null;
  private souls: { mesh: Mesh; trail: ParticleSystem; from: Vector3; age: number; live: boolean; done: () => void }[] = [];

  /** How full the skull is (0..1), whether it's given its gift already (then: no bar, a calm glow, for good), and whether it's been woken (its bar only shows then). */
  setSkullPower(fraction: number, claimed: boolean, awake = true) {
    this.skullPower = Math.max(0, Math.min(1, fraction));
    this.skullClaimed = claimed;
    const bar = this.skullBar();
    bar.frame.setEnabled(!claimed && awake);
    bar.fill.setEnabled(!claimed && awake && this.skullPower > 0.001);
    // (Filling from its left end.)
    const width = 2.6;
    bar.fill.scaling.x = Math.max(0.001, this.skullPower);
    const side = { x: Math.cos(K.mouthBearing), z: -Math.sin(K.mouthBearing) };
    const left = -width / 2 + (width * this.skullPower) / 2;
    bar.fill.position.set(BAR_AT.x + side.x * left, BAR_AT.y, BAR_AT.z + side.z * left);
  }

  /** The bar on the face of the skull's pillar: a dark frame, and the blue filling it. */
  private skullBar(): { frame: Mesh; fill: Mesh } {
    if (this.bar) return this.bar;
    const frame = createBox("ruins-skull-bar", { width: 2.8, height: 0.34, depth: 0.12 }, this.scene);
    frame.material = this.dark;
    frame.position.set(BAR_AT.x - Math.sin(K.mouthBearing) * 0.04, BAR_AT.y, BAR_AT.z - Math.cos(K.mouthBearing) * 0.04);
    const fill = createBox("ruins-skull-bar-fill", { width: 2.6, height: 0.2, depth: 0.14 }, this.scene);
    fill.material = this.skull;
    for (const m of [frame, fill]) {
      m.rotation.y = K.mouthBearing;
      m.parent = this.root;
      m.isPickable = false;
    }
    this.bar = { frame, fill };
    return this.bar;
  }

  /** A soul off a fallen mage at `from` (its body), flying to the skull; `done` when it gets there. */
  sendSoul(from: Vector3, done: () => void) {
    let s = this.souls.find((x) => !x.live);
    if (!s) {
      const mesh = MeshBuilder.CreatePlane("ruins-soul", { size: 0.9 }, this.scene);
      mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
      mesh.material = this.halo.material;
      mesh.isPickable = false;
      const trail = new ParticleSystem("ruins-soul-trail", 60, this.scene);
      trail.particleTexture = this.dot();
      trail.emitter = mesh;
      trail.minSize = 0.08;
      trail.maxSize = 0.25;
      trail.minLifeTime = 0.3;
      trail.maxLifeTime = 0.6;
      trail.color1 = new Color4(0.6, 0.9, 1, 1);
      trail.color2 = new Color4(0.3, 0.6, 1, 0.8);
      trail.colorDead = new Color4(0.2, 0.4, 1, 0);
      trail.minEmitPower = 0;
      trail.maxEmitPower = 0.2;
      trail.blendMode = ParticleSystem.BLENDMODE_ADD;
      trail.emitRate = 0;
      trail.start();
      s = { mesh, trail, from: new Vector3(), age: 0, live: false, done };
      this.souls.push(s);
    }
    s.from.copyFrom(from);
    s.age = 0;
    s.live = true;
    s.done = done;
    s.mesh.setEnabled(true);
    s.trail.emitRate = 70;
  }

  private updateSouls(dt: number) {
    const to = new Vector3(PILLAR.x, F + 1.2 + PILLAR.height + 1.2, PILLAR.z);
    for (const s of this.souls) {
      if (!s.live) continue;
      s.age += dt;
      // Rising off the body a moment, then away to the skull in an arc, quickening.
      const t = Math.min(1, s.age / SOUL_SECONDS);
      const rise = Math.min(1, s.age / 0.4);
      const e = t * t * (3 - 2 * t);
      const p = Vector3.Lerp(s.from.add(new Vector3(0, 1.4 * rise, 0)), to, e);
      p.y += Math.sin(Math.PI * e) * 4;
      s.mesh.position.copyFrom(p);
      s.mesh.scaling.setAll(0.8 + 0.3 * Math.sin(s.age * 12));
      if (t >= 1) {
        s.live = false;
        s.mesh.setEnabled(false);
        s.trail.emitRate = 0;
        s.done();
      }
    }
  }

  // ---------- Full ----------
  // The thirtieth soul in: two souls circle the skull, rising, leap up and are gone — and stars burst out of it.

  private filled: { age: number; wisps: Mesh[]; trails: ParticleSystem[]; stars: ParticleSystem; burst: boolean } | null = null;

  /** The skull's just been filled: its little show (see updateFilled). */
  skullFilled() {
    if (!this.filled) {
      const wisps = [0, 1].map(() => {
        const m = MeshBuilder.CreatePlane("ruins-full-soul", { size: 1.5 }, this.scene);
        m.billboardMode = Mesh.BILLBOARDMODE_ALL;
        m.material = this.halo.material;
        m.isPickable = false;
        m.setEnabled(false);
        return m;
      });
      // (Each with a bright tail, so the two are seen going round.)
      const trails = wisps.map((w) => {
        const t = new ParticleSystem("ruins-full-soul-trail", 90, this.scene);
        t.particleTexture = this.dot();
        t.emitter = w;
        t.minSize = 0.15;
        t.maxSize = 0.4;
        t.minLifeTime = 0.35;
        t.maxLifeTime = 0.7;
        t.minEmitPower = 0;
        t.maxEmitPower = 0.2;
        t.color1 = new Color4(0.75, 0.95, 1, 1);
        t.color2 = new Color4(0.4, 0.7, 1, 0.9);
        t.colorDead = new Color4(0.2, 0.4, 1, 0);
        t.blendMode = ParticleSystem.BLENDMODE_ADD;
        t.emitRate = 0;
        t.start();
        return t;
      });
      const stars = new ParticleSystem("ruins-skull-stars", 80, this.scene);
      stars.particleTexture = this.star();
      stars.emitter = this.skullTop();
      stars.minEmitBox = new Vector3(-0.2, -0.2, -0.2);
      stars.maxEmitBox = new Vector3(0.2, 0.2, 0.2);
      stars.direction1 = new Vector3(-1, 0.4, -1);
      stars.direction2 = new Vector3(1, 1.6, 1);
      stars.minEmitPower = 2;
      stars.maxEmitPower = 4.5;
      stars.gravity = new Vector3(0, -2.5, 0);
      stars.minLifeTime = 0.9;
      stars.maxLifeTime = 1.6;
      stars.minSize = 0.35;
      stars.maxSize = 0.75;
      stars.minAngularSpeed = -3;
      stars.maxAngularSpeed = 3;
      stars.color1 = new Color4(1, 0.95, 0.7, 1);
      stars.color2 = new Color4(0.65, 0.88, 1, 1);
      stars.colorDead = new Color4(0.4, 0.6, 1, 0);
      stars.blendMode = ParticleSystem.BLENDMODE_ADD;
      stars.emitRate = 0;
      stars.start();
      this.filled = { age: 0, wisps, trails, stars, burst: false };
    }
    this.filled.age = 0;
    this.filled.burst = false;
    for (const w of this.filled.wisps) w.setEnabled(true);
    for (const t of this.filled.trails) t.emitRate = 120;
  }

  private skullTop(): Vector3 {
    return new Vector3(PILLAR.x, F + 1.2 + PILLAR.height + 1.2, PILLAR.z);
  }

  private updateFilled(dt: number) {
    const f = this.filled;
    if (!f || f.age > FILLED_SECONDS) return;
    f.age += dt;
    const at = this.skullTop();
    f.wisps.forEach((w, i) => {
      if (f.age < FILLED_CIRCLE) {
        // Round and round the skull, quickening, rising.
        const t = f.age / FILLED_CIRCLE;
        const a = i * Math.PI + t * t * Math.PI * 6;
        const r = 1.5 - 0.4 * t;
        w.position.set(at.x + Math.sin(a) * r, at.y - 0.4 + 2.2 * t, at.z + Math.cos(a) * r);
        w.scaling.setAll(0.9 + 0.2 * Math.sin(f.age * 14 + i));
      } else if (f.age < FILLED_CIRCLE + FILLED_LEAP) {
        // A leap straight up, shrinking away to nothing.
        const t = (f.age - FILLED_CIRCLE) / FILLED_LEAP;
        w.position.y += dt * (6 + 26 * t);
        w.scaling.setAll(Math.max(0.01, 1 - t));
      } else {
        w.setEnabled(false);
        f.trails[i].emitRate = 0;
      }
    });
    if (!f.burst && f.age >= FILLED_CIRCLE + FILLED_LEAP + 0.15) {
      f.burst = true;
      f.stars.manualEmitCount = 70;
    }
  }

  /** A little four-pointed star. */
  private star(): DynamicTexture {
    const tex = new DynamicTexture("ruins-star", 64, this.scene, false);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.35, "rgba(255,255,255,0.85)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const r = i % 2 === 0 ? 31 : 7;
      ctx.lineTo(32 + Math.sin(a) * r, 32 - Math.cos(a) * r);
    }
    ctx.closePath();
    ctx.fill();
    tex.update();
    tex.hasAlpha = true;
    return tex;
  }

  // ---------- Building blocks ----------

  /** A box (bottom at y), turned by yaw (and tipped by tilt), into the tile it stands in. */
  private box(material: Material, x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0, tilt = 0, roll = 0, onGround = true): Mesh {
    const b = createBox("ruins-part", { width: w, height: h, depth: d }, this.scene);
    b.position.set(x, y + h / 2, z);
    b.rotation.set(tilt, yaw, roll);
    this.add(material, b, x, z, onGround);
    return b;
  }

  /** A round column piece (bottom at y), standing — or lying (`lying`: along yaw). */
  private column(material: Material, x: number, y: number, z: number, diameter: number, h: number, yaw = 0, lying = false): Mesh {
    const c = MeshBuilder.CreateCylinder("ruins-column", { height: h, diameterTop: diameter * 0.92, diameterBottom: diameter, tessellation: 12 }, this.scene);
    if (lying) {
      c.position.set(x, y + diameter / 2, z);
      c.rotation.set(Math.PI / 2, yaw, 0);
    } else c.position.set(x, y + h / 2, z);
    this.add(material, c, x, z);
    return c;
  }

  /** How far the ground at (x, z) is above the basin's level (the sand's swells; down in the cave, its floor far below). */
  private lift(x: number, z: number): number {
    return sampleGroundHeight(x, z) - G;
  }

  /** A part (made at the basin's level) into the tile it stands in — set on the ground where it stands. */
  private add(material: Material, mesh: Mesh, x: number, z: number, onGround = true) {
    if (onGround) mesh.position.y += this.lift(x, z);
    mesh.computeWorldMatrix(true);
    if (material !== this.crystal && material !== this.skull && material !== this.dark) applyWorldScaledUV(mesh, 2.5);
    const key = `${Math.floor((x - C.x) / TILE)},${Math.floor((z - C.z) / TILE)}|${material.name}`;
    let list = this.parts.get(key);
    if (!list) this.parts.set(key, (list = { material, meshes: [] }));
    list.meshes.push(mesh);
  }

  private flush() {
    for (const [key, { material, meshes }] of this.parts) {
      const merged = Mesh.MergeMeshes(meshes, true, true, undefined, false, false);
      if (!merged) continue;
      merged.name = `ruins-${key}`;
      merged.material = material;
      merged.parent = this.root;
      const solid = material === this.sandstone;
      merged.checkCollisions = solid;
      merged.isPickable = solid || material === this.paving;
      merged.receiveShadows = true;
      merged.metadata = { footprintsGiven: true };
      merged.freezeWorldMatrix();
      if (solid) this.shadows?.addShadowCaster(merged, false);
    }
    this.parts.clear();
  }

  /** Something solid people walk round: its footprint (centre, yaw, size, height). */
  private solid(x: number, z: number, yaw: number, w: number, d: number, h: number) {
    const ground = sampleGroundHeight(x, z);
    addFootprint(x, z, yaw, w / 2, d / 2, ground - 1, ground + h);
  }

  /** Whether a spot's clear of the avenue, the temple, the ring and the cave (for things strewn about). */
  private open(x: number, z: number, margin = 0): boolean {
    if (Math.abs(z - WAY_Z) < 11 + margin && x > MOUTH_X - 4 && x < GATE_X + 8) return false;
    if (Math.abs(x - TEMPLE.x) < TEMPLE.w / 2 + 5 + margin && Math.abs(z - TEMPLE.z) < TEMPLE.d / 2 + 5 + margin) return false;
    if (Math.hypot(x - RING.x, z - RING.z) < RING.r + 5 + margin) return false;
    if (Math.hypot(x - K.x, z - K.z) < CAP_WALL_R + 6 + margin) return false;
    const road = ruinsRoadAt(x, z);
    if (road && Math.abs(road.off) < ROAD.halfWidth + 6 + margin && road.along < ROAD.length + 8) return false;
    return inLostRuins(x, z, -30 - margin); // (well in from the edge, where the ground's level)
  }

  // ---------- The ruins ----------

  /** The way in, from the east: two great pylons and what's left of the lintel between them — half of it lying in the sand. */
  private buildGateway() {
    for (const side of [-1, 1]) {
      const z = WAY_Z + side * 9.5;
      this.box(this.sandstone, GATE_X, G - 0.5, z, 5, 13.5, 5);
      this.box(this.sandstone, GATE_X, G + 13, z, 5.8, 1.1, 5.8); // (its cornice)
      this.box(this.sandstone, GATE_X, G - 0.5, z, 6.4, 1.6, 6.4); // (its foot)
      this.solid(GATE_X, z, 0, 6.4, 6.4, 14);
    }
    // The lintel: the north half still up, the south half fallen.
    this.box(this.sandstone, GATE_X, G + 14.1, WAY_Z + 4.6, 4.4, 2.2, 11);
    this.box(this.sandstone, GATE_X - 6, G - 0.4, WAY_Z - 3.5, 4.4, 2.2, 10, 0.55, 0, 0.12);
    this.solid(GATE_X - 6, WAY_Z - 3.5, 0.55, 4.4, 10, 2);
    // The worn paving of the way, broken up by the sand: slabs, some missing, some tipped.
    for (let x = GATE_X + 4; x > MOUTH_X + 1; x -= 3.2) {
      for (let k = -2; k <= 2; k++) {
        if (seed(x, k, 1) < 0.22) continue;
        const z = WAY_Z + k * 2.6 + (seed(x, k, 2) - 0.5) * 0.3;
        this.box(this.paving, x, G - 0.15 + seed(x, k, 3) * 0.12, z, 3, 0.3, 2.5, (seed(x, k, 4) - 0.5) * 0.08, (seed(x, k, 5) - 0.5) * 0.05);
      }
    }
  }

  /** The avenue: a column either side every 11 m, from the gateway in to the cave — broken off at all heights, a few lying in the sand. */
  private buildAvenue() {
    let i = 0;
    for (let x = GATE_X - 10; x > MOUTH_X + 6; x -= 11, i++) {
      for (const side of [-1, 1]) {
        const z = WAY_Z + side * 7.5;
        const k = i * 2 + (side > 0 ? 1 : 0);
        this.box(this.sandstone, x, G - 0.4, z, 2.2, 1.2, 2.2); // its base
        const fallen = seed(k, 7) < 0.22;
        const h = fallen ? 1.2 + seed(k, 8) * 1.5 : 2.5 + seed(k, 8) * 7.5;
        this.column(this.sandstone, x, G + 0.8, z, 1.5, h);
        if (!fallen && h > 8.5) this.box(this.sandstone, x, G + 0.8 + h, z, 2.3, 0.8, 2.3); // (its capital, on the tallest)
        if (fallen) {
          // The rest of it, lying where it fell (outward, away from the way), in two drums.
          const yaw = Math.PI / 2 + side * (0.5 + seed(k, 9) * 0.6);
          const len = 3 + seed(k, 10) * 2.5;
          const ox = x + Math.sin(yaw) * (len / 2 + 1.6);
          const oz = z + Math.cos(yaw) * (len / 2 + 1.6);
          this.column(this.sandstone, ox, G - 0.35, oz, 1.5, len, yaw, true);
          this.solid(ox, oz, yaw, 1.5, len, 1.2);
        }
        this.solid(x, z, 0, 2.2, 2.2, fallen ? 3 : h + 1);
      }
    }
  }

  /** The temple to the north: a broad floor up a low step, columns round it, the back wall half standing, and an altar with a crystal on it. */
  private buildTemple() {
    const { x: tx, z: tz, w, d } = TEMPLE;
    this.box(this.paving, tx, G - 0.3, tz, w, 0.55, d);
    this.box(this.sandstone, tx, G - 0.4, tz, w + 1.2, 0.35, d + 1.2);
    // The columns round its edge: seven along each long side, five across the front (the back's the wall).
    const place = (x: number, z: number, k: number) => {
      this.box(this.sandstone, x, G + 0.2, z, 1.8, 0.7, 1.8);
      const h = seed(k, 21) < 0.25 ? 1 + seed(k, 22) * 2 : 4 + seed(k, 22) * 5.5;
      this.column(this.sandstone, x, G + 0.9, z, 1.3, h);
      this.solid(x, z, 0, 1.8, 1.8, h + 1);
    };
    for (let k = 0; k < 7; k++) {
      const x = tx - w / 2 + 1.6 + (k / 6) * (w - 3.2);
      place(x, tz - d / 2 + 1.6, k);
      place(x, tz + d / 2 - 1.6, k + 10);
    }
    for (let k = 1; k < 4; k++) place(tx + w / 2 - 1.6, tz - d / 2 + 1.6 + (k / 4) * (d - 3.2), k + 20);
    // The back wall (west), broken along its top.
    for (let k = 0; k < 6; k++) {
      const z = tz - d / 2 + 2 + (k / 5) * (d - 4);
      const h = 3 + seed(k, 31) * 6;
      this.box(this.sandstone, tx - w / 2 + 0.8, G + 0.2, z, 1.4, h, d / 5.4);
      this.solid(tx - w / 2 + 0.8, z, 0, 1.4, d / 5.4, h);
    }
    // The altar, at its head, a crystal growing from it.
    this.box(this.sandstone, tx - w / 2 + 6, G + 0.2, tz, 3.4, 1.3, 5.5);
    this.solid(tx - w / 2 + 6, tz, 0, 3.4, 5.5, 1.5);
    this.crystalCluster(tx - w / 2 + 6, G + 1.5, tz, 1.4, 7);
  }

  /** To the south, a ring of wall — a theatre, a court, nobody knows — broken down to stumps on one side. */
  private buildRing() {
    const n = 26;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      if (k % 9 === 4) continue; // (its ways in)
      const x = RING.x + Math.sin(a) * RING.r;
      const z = RING.z + Math.cos(a) * RING.r;
      const h = 0.8 + (0.5 + 0.5 * Math.cos(a - 0.6)) * (2 + seed(k, 41) * 5);
      const len = ((Math.PI * 2 * RING.r) / n) * 1.05;
      this.box(this.sandstone, x, G - 0.3, z, len, h + 0.3, 1.3, a + Math.PI / 2);
      this.solid(x, z, a + Math.PI / 2, len, 1.3, h);
    }
    // Its floor: a few rings of steps down into it, sand in the middle.
    for (let r = 1; r <= 3; r++) {
      const ring = MeshBuilder.CreateTorus("ruins-step", { diameter: (RING.r - r * 2.2) * 2, thickness: 1.4, tessellation: 40 }, this.scene);
      ring.position.set(RING.x, G - 0.5 + (3 - r) * 0.18, RING.z);
      ring.scaling.y = 0.5;
      this.add(this.paving, ring, RING.x, RING.z);
    }
  }

  /** Houses about the basin, their roofs long gone and their walls broken off at all heights, a doorway in each. */
  private buildHouses() {
    let placed = 0;
    for (let k = 0; k < 60 && placed < 13; k++) {
      const a = seed(k, 51) * Math.PI * 2;
      const r = 45 + seed(k, 52) * 65;
      const x = C.x + Math.sin(a) * r;
      const z = C.z + Math.cos(a) * r;
      const w = 6 + seed(k, 53) * 5;
      const d = 5 + seed(k, 54) * 4;
      if (!this.open(x, z, Math.max(w, d) / 2 + 2)) continue;
      placed++;
      const yaw = seed(k, 55) * Math.PI * 2;
      const t = 0.7;
      const cs = Math.cos(yaw);
      const sn = Math.sin(yaw);
      const at = (lx: number, lz: number) => ({ x: x + lx * cs + lz * sn, z: z - lx * sn + lz * cs });
      // Each wall in a few pieces of their own height; the front one with its doorway gap.
      const wall = (lx: number, lz: number, len: number, along: "x" | "z", door: boolean, j: number) => {
        const pieces = 3;
        for (let p = 0; p < pieces; p++) {
          if (door && p === 1) continue;
          const off = (p - 1) * (len / pieces);
          const h = 1 + seed(k, j * 5 + p, 56) * 4.5;
          const c = along === "x" ? at(lx + off, lz) : at(lx, lz + off);
          const pw = along === "x" ? len / pieces + 0.05 : t;
          const pd = along === "x" ? t : len / pieces + 0.05;
          this.box(this.sandstone, c.x, G - 0.3, c.z, pw, h + 0.3, pd, yaw);
          this.solid(c.x, c.z, yaw, pw, pd, h);
        }
      };
      wall(0, d / 2, w, "x", true, 0);
      wall(0, -d / 2, w, "x", false, 1);
      wall(w / 2, 0, d, "z", false, 2);
      wall(-w / 2, 0, d, "z", false, 3);
      // Fallen blocks round it.
      for (let b = 0; b < 3; b++) {
        const o = at((seed(k, b, 57) - 0.5) * (w + 4), d / 2 + 1 + seed(k, b, 58) * 2.5);
        this.box(this.sandstone, o.x, G - 0.25, o.z, 0.8 + seed(k, b, 59), 0.6 + seed(k, b, 60) * 0.5, 0.8 + seed(k, b, 61) * 0.6, seed(k, b, 62) * 3, (seed(k, b, 63) - 0.5) * 0.4);
      }
    }
  }

  /** Obelisks, leaning — and one fallen and broken in two. */
  private buildObelisks() {
    const spots = [
      { x: C.x + 60, z: C.z + 26, fallen: false },
      { x: C.x + 60, z: C.z - 20, fallen: false },
      { x: C.x - 24, z: C.z - 36, fallen: true },
    ];
    spots.forEach((o, k) => {
      const h = 11 + seed(k, 71) * 4;
      if (o.fallen) {
        const yaw = 0.9;
        this.box(this.sandstone, o.x, G - 0.5, o.z, 1.8, 1.8, h * 0.55, yaw);
        const ox = o.x + Math.sin(yaw) * h * 0.38;
        const oz = o.z + Math.cos(yaw) * h * 0.38;
        this.box(this.sandstone, ox, G - 0.3, oz, 1.5, 1.5, h * 0.4, yaw + 0.25, 0, 0.3);
        this.solid(o.x, o.z, yaw, 1.8, h * 0.55, 1.5);
        this.solid(ox, oz, yaw + 0.25, 1.5, h * 0.4, 1.3);
        return;
      }
      const tilt = (seed(k, 72) - 0.5) * 0.12;
      const shaft = MeshBuilder.CreateCylinder("ruins-obelisk", { height: h, diameterTop: 1.1, diameterBottom: 2.2, tessellation: 4 }, this.scene);
      shaft.position.set(o.x, G - 0.4 + h / 2, o.z);
      shaft.rotation.set(tilt, Math.PI / 4, 0);
      this.add(this.sandstone, shaft, o.x, o.z);
      const tip = MeshBuilder.CreateCylinder("ruins-obelisk-tip", { height: 1.4, diameterTop: 0, diameterBottom: 1.1, tessellation: 4 }, this.scene);
      tip.position.set(o.x + Math.sin(tilt) * 0, G - 0.4 + h + 0.7, o.z + Math.sin(tilt) * h);
      tip.rotation.set(tilt, Math.PI / 4, 0);
      this.add(this.crystal, tip, o.x, o.z); // (capped with crystal, glowing)
      this.box(this.sandstone, o.x, G - 0.4, o.z, 3.2, 1, 3.2);
      this.solid(o.x, o.z, 0, 3.2, 3.2, h);
    });
  }

  /** Blocks strewn over the sand, half sunk in it at all angles. */
  private buildRubble() {
    for (let k = 0; k < 70; k++) {
      const a = seed(k, 81) * Math.PI * 2;
      const r = 12 + seed(k, 82) * 105;
      const x = C.x + Math.sin(a) * r;
      const z = C.z + Math.cos(a) * r;
      if (!this.open(x, z, 1)) continue;
      const s = 0.6 + seed(k, 83) * 1.6;
      this.box(this.sandstone, x, G - s * 0.35, z, s * (1 + seed(k, 84)), s, s * (0.8 + seed(k, 85) * 0.7), seed(k, 86) * 3, (seed(k, 87) - 0.5) * 0.6, (seed(k, 88) - 0.5) * 0.5);
      if (s > 1.3) this.solid(x, z, seed(k, 86) * 3, s * 1.6, s * 1.4, s * 0.7);
    }
  }

  /** A cluster of crystal growing out of the ground at (x, y, z): `n` hexagonal points, `size` the biggest's height (m). */
  private crystalCluster(x: number, y: number, z: number, size: number, n: number, light = true) {
    for (let k = 0; k < n; k++) {
      const h = size * (0.45 + seed(x, z + k, 101) * 0.75);
      const shard = MeshBuilder.CreateCylinder("ruins-crystal", { height: h, diameterTop: 0, diameterBottom: h * 0.32, tessellation: 6 }, this.scene);
      const a = seed(x + k, z, 102) * Math.PI * 2;
      const spread = k === 0 ? 0 : size * 0.3;
      shard.position.set(x + Math.sin(a) * spread, y + h * 0.4, z + Math.cos(a) * spread);
      shard.rotation.set(k === 0 ? 0 : Math.cos(a) * 0.55, seed(x, z + k, 103) * 3, k === 0 ? 0 : -Math.sin(a) * 0.55);
      this.add(this.crystal, shard, x, z);
    }
    if (light) this.lights.push({ x, y: y + this.lift(x, z) + size * 0.6, z, color: new Color3(0.08, 0.25, 0.6), reach: 4 + size * 1.6 }); // (a blue pool round it on the warm sandstone)
  }

  /** The crystals: here and there over the ruins, thicker toward the cave — and inside it, all round its wall and up its roof. */
  private buildCrystals() {
    for (let k = 0; k < 26; k++) {
      const a = seed(k, 111) * Math.PI * 2;
      const r = 20 + seed(k, 112) * 95;
      let x = C.x + Math.sin(a) * r;
      const z = C.z + Math.cos(a) * r;
      if (seed(k, 113) < 0.5) x = x - (x - K.x) * 0.45; // (half of them drawn in toward the cave)
      if (!this.open(x, z)) continue;
      const size = 1 + seed(k, 114) * 2.2;
      this.crystalCluster(x, G - 0.2, z, size, 3 + Math.floor(seed(k, 115) * 4), false);
      this.solid(x, z, 0, size * 0.8, size * 0.8, size);
    }
    // Inside: round the foot of its wall, and a few hanging from its roof.
    for (let k = 0; k < 16; k++) {
      const a = K.mouthBearing + 0.75 + (k / 16) * (Math.PI * 2 - 1.5);
      const r = K.radius - 2.5 - seed(k, 121) * 2;
      const size = 1.6 + seed(k, 122) * 2.8;
      this.crystalCluster(K.x + Math.sin(a) * r, G - 0.1, K.z + Math.cos(a) * r, size, 4 + Math.floor(seed(k, 123) * 4));
      this.solid(K.x + Math.sin(a) * r, K.z + Math.cos(a) * r, a, size * 0.8, size * 0.8, size); // (walked round, not through)
    }
    for (let k = 0; k < 10; k++) {
      const a = seed(k, 131) * Math.PI * 2;
      const r = seed(k, 132) * K.radius * 0.6;
      const x = K.x + Math.sin(a) * r;
      const z = K.z + Math.cos(a) * r;
      const roof = G + K.height * Math.sqrt(Math.max(0, 1 - (r / K.radius) ** 2)) - 0.6;
      const h = 2 + seed(k, 133) * 3;
      const shard = MeshBuilder.CreateCylinder("ruins-crystal", { height: h, diameterTop: h * 0.3, diameterBottom: 0, tessellation: 6 }, this.scene);
      shard.position.set(x, roof - h / 2, z);
      this.add(this.crystal, shard, x, z);
      this.lights.push({ x, y: roof - h + this.lift(x, z), z, color: new Color3(0.06, 0.18, 0.45), reach: 7 });
    }
  }

  // ---------- The skull ----------

  /** At the back of the cave: a pillar of rough stone up a few steps, and on it a skull of blue crystal, glowing. */
  private buildSkullPillar() {
    const { x, z, height: h } = PILLAR;
    for (let s = 0; s < 3; s++) {
      const step = MeshBuilder.CreateCylinder("ruins-pillar-step", { height: 0.4, diameter: 9 - s * 1.8, tessellation: 20 }, this.scene);
      step.position.set(x, G + 0.2 + s * 0.4, z);
      this.add(this.sandstone, step, x, z);
      addRoundSolid({ x, z, r: 4.5 - s * 0.9, bottom: F - 1, top: F + 0.4 * (s + 1), standable: "step" }); // (walked up, not through)
    }
    const pillar = MeshBuilder.CreateCylinder("ruins-pillar", { height: h, diameterTop: 2.6, diameterBottom: 3.6, tessellation: 9 }, this.scene);
    pillar.position.set(x, G + 1.2 + h / 2, z);
    this.add(this.sandstone, pillar, x, z);
    const cap = MeshBuilder.CreateCylinder("ruins-pillar-cap", { height: 0.5, diameter: 3.2, tessellation: 9 }, this.scene);
    cap.position.set(x, G + 1.2 + h + 0.25, z);
    this.add(this.sandstone, cap, x, z);
    this.solid(x, z, 0, 3.1, 3.1, h + 2); // (the pillar's own girth: he can walk right up to it, from any side)
    // The skull, facing the mouth: its crown, its cheekbones, its jaw and teeth — eye sockets and nose dark.
    const top = G + 1.2 + h + 0.5;
    const face = K.mouthBearing; // (looks out east, down the cave at whoever comes in)
    const fx = Math.sin(face);
    const fz = Math.cos(face);
    const sx = Math.cos(face);
    const sz = -Math.sin(face);
    const at = (fwd: number, up: number, side: number) => new Vector3(x + fx * fwd + sx * side, top + up, z + fz * fwd + sz * side);
    const part = (mesh: Mesh, p: Vector3, material: Material, scale: [number, number, number]) => {
      mesh.position.copyFrom(p);
      mesh.scaling.set(...scale);
      mesh.rotation.y = face;
      this.add(material, mesh, x, z);
    };
    part(MeshBuilder.CreateSphere("ruins-skull-crown", { diameter: 2, segments: 14 }, this.scene), at(-0.1, 1.25, 0), this.skull, [1.0, 0.92, 1.12]);
    part(MeshBuilder.CreateSphere("ruins-skull-face", { diameter: 2, segments: 12 }, this.scene), at(0.45, 0.75, 0), this.skull, [0.82, 0.62, 0.7]);
    part(createBox("ruins-skull-jaw", { width: 1.1, height: 0.5, depth: 0.85 }, this.scene), at(0.55, 0.25, 0), this.skull, [1, 1, 1]);
    for (let t = -2; t <= 2; t++) part(createBox("ruins-skull-tooth", { width: 0.16, height: 0.24, depth: 0.12 }, this.scene), at(0.98, 0.48, t * 0.2), this.skull, [1, 1, 1]);
    for (const side of [-1, 1]) {
      part(MeshBuilder.CreateSphere("ruins-skull-eye", { diameter: 0.62, segments: 8 }, this.scene), at(1.08, 1.05, side * 0.42), this.dark, [0.7, 1, 1]);
      part(MeshBuilder.CreateSphere("ruins-skull-cheek", { diameter: 0.5, segments: 8 }, this.scene), at(0.92, 0.68, side * 0.62), this.skull, [1, 0.8, 1]);
    }
    part(MeshBuilder.CreateCylinder("ruins-skull-nose", { height: 0.4, diameterTop: 0, diameterBottom: 0.36, tessellation: 3 }, this.scene), at(1.12, 0.72, 0), this.dark, [1, 1, 0.6]);
    this.lights.push({ x, y: top + 1 + this.lift(x, z), z, color: new Color3(0.2, 0.45, 0.9), reach: 15 });
  }

  /** The skull's glow: a soft blue light hanging round it (always facing the camera). */
  private buildHalo(): Mesh {
    const tex = new DynamicTexture("ruins-halo", 64, this.scene, false);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "rgba(255,255,255,0.9)");
    g.addColorStop(0.35, "rgba(255,255,255,0.3)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    tex.update();
    tex.hasAlpha = true;
    const halo = MeshBuilder.CreatePlane("ruins-skull-halo", { size: 1 }, this.scene);
    halo.billboardMode = Mesh.BILLBOARDMODE_ALL;
    const m = new StandardMaterial("ruins-halo-mat", this.scene);
    m.diffuseColor = Color3.Black();
    m.specularColor = Color3.Black();
    m.emissiveColor = new Color3(0.25, 0.55, 1);
    m.opacityTexture = tex;
    m.disableLighting = true;
    m.alphaMode = 1;
    m.disableDepthWrite = true;
    halo.material = m;
    halo.position.set(PILLAR.x, F + 1.2 + PILLAR.height + 1.4, PILLAR.z);
    halo.isPickable = false;
    return halo;
  }

  // ---------- The cave ----------

  /**
   * The cave, dug into the ground: its hall a dome of sandstone seen from within, unlit but for the light baked into it (the day's,
   * warm, from the mouth; the crystals' blue), on a sand floor the same; over it, the sand closed like a low cap, ringed by broken
   * wall; and from the east the road down into it — paved, walled both sides, under a great gateway at its top, into the hall
   * through a wide, smooth arch. Walls given as footprints all round but the way in.
   */
  private buildCave() {
    const daylight = { x: K.x + K.radius + 2, y: F + 7, z: K.z, color: new Color3(1.1, 0.85, 0.55), reach: 30 };
    const lights = [...this.lights.filter((l) => inRuinsCave(l.x, l.z, 2)), daylight];
    const unlit = (name: string, set: string, file: string, color: Color3) => {
      const m = new LitMaterial(name, this.scene);
      m.diffuseTexture = new Texture(textureSetFile(set, file), this.scene);
      m.diffuseColor = color;
      m.emissiveColor = Color3.White(); // unlit: the texture times the light baked into it (its vertex colours)
      m.disableLighting = true;
      m.specularColor = Color3.Black();
      return m;
    };
    // The hall, its mouth cut out at the foot of the road.
    const inMouth = (x: number, y: number, z: number) => {
      const lateral = Math.abs(z - K.z);
      const h = y - F;
      return x > K.x && h < K.mouthHeight && lateral < K.mouthHalf * Math.sqrt(Math.max(0, 1 - (h / K.mouthHeight) ** 2));
    };
    const inner = this.dome(K.radius, K.height, CAVE_ROUGH, true, lights, F, inMouth);
    inner.material = unlit("ruins-cave-wall", "stone_wall_05", "stone_wall_05_diff_1k.jpg", new Color3(2.4, 2.0, 1.5));
    // The cap of sand over it: low, gently domed, the road's way cut out of it.
    // (Only out past the hall's wall: over the hall the cap's whole — no looking down into it.)
    const overRoad = (x: number, _y: number, z: number) => x > K.x + K.radius - 1 && Math.abs(z - K.z) < ROAD.halfWidth + 1.2;
    const cap = this.dome(CAP_R, 3.4, 0, false, null, G - 0.9, overRoad);
    // (Laid to the hill over the hall — what's walked on — its rim tucked under the ground round it.)
    const capAt = cap.getVerticesData(VertexBuffer.PositionKind)!;
    for (let i = 0; i < capAt.length; i += 3) {
      const r = Math.hypot(capAt[i] - K.x, capAt[i + 2] - K.z);
      capAt[i + 1] = ruinsCapHeight(capAt[i], capAt[i + 2]) + 0.03 - Math.max(0, r - (K.radius + 3.2)) * 0.4;
    }
    cap.setVerticesData(VertexBuffer.PositionKind, capAt);
    const capNormals = cap.getVerticesData(VertexBuffer.NormalKind) ?? new Array(capAt.length).fill(0);
    VertexData.ComputeNormals(capAt, cap.getIndices(), capNormals);
    cap.setVerticesData(VertexBuffer.NormalKind, capNormals);
    cap.refreshBoundingInfo();
    cap.material = this.sand;
    cap.receiveShadows = true;
    for (const m of [cap, inner]) {
      m.parent = this.root;
      m.checkCollisions = true; // (the camera stays inside the hall, and nobody walks through it)
      m.isPickable = false;
      m.metadata = { footprintsGiven: true };
      m.freezeWorldMatrix();
    }
    cap.checkCollisions = false; // (walked on by the ground's own height: its triangles only caught his feet at the hill's rim)
    const floor = this.caveFloor(lights, unlit("ruins-cave-sand", "sand_01", "sand_01_diff_1k.jpg", new Color3(1.5, 1.32, 1.08)));
    floor.parent = this.root;
    floor.freezeWorldMatrix();
    // The mouth's rim: a smooth round of stone following the arch, and the face of the rock over it, up to the sand.
    const path: Vector3[] = [];
    for (let k = 0; k <= 28; k++) {
      const psi = (k / 28) * Math.PI;
      path.push(new Vector3(K.x + K.radius + 0.7, G + K.mouthHeight * Math.sin(psi) - 0.6, K.z + K.mouthHalf * Math.cos(psi)));
    }
    this.add(this.sandstone, MeshBuilder.CreateTube("ruins-cave-rim", { path, radius: 1.6, tessellation: 14, cap: Mesh.CAP_ALL }, this.scene), K.x + K.radius, K.z);
    const faceBottom = F + K.mouthHeight - 1.2;
    const faceTop = G + 2.8;
    this.box(this.sandstone, K.x + K.radius + 1.2, faceBottom, K.z, 2, faceTop - faceBottom, (ROAD.halfWidth + 1.4) * 2, 0, 0, 0, false);
    for (const side of [-1, 1]) {
      // (Beside the arch, from the floor up to the face.)
      const w = ROAD.halfWidth + 1.4 - K.mouthHalf;
      this.box(this.sandstone, K.x + K.radius + 1.2, F - 0.5, K.z + side * (K.mouthHalf + w / 2), 2, faceBottom - F + 0.6, w, 0, 0, 0, false);
    }
    this.buildRoad();
    // The hall's walls, for the people walking about: pieces all round but across the mouth — each where the rock really is at the
    // foot of the wall, its bulges in and all (on a plain circle round it, they walked metres into the rock where it bulges in).
    const walls = 120;
    for (let k = 0; k < walls; k++) {
      const a = (k / walls) * Math.PI * 2;
      let foot = K.radius;
      for (const phi of [0, 0.06, 0.12, 0.18]) foot = Math.min(foot, K.radius * Math.cos(phi) * (1 + domeLump(a, phi, CAVE_ROUGH, true)));
      const r = foot + 0.4; // (its inner face 1 m inside the rock's)
      const x = K.x + Math.sin(a) * r;
      const z = K.z + Math.cos(a) * r;
      if (x > K.x && Math.abs(z - K.z) < K.mouthHalf - 0.4) continue;
      addFootprint(x, z, a, ((Math.PI * 2 * foot) / walls) * 0.75, 1.4, F - 2, F + K.height);
    }
  }

  /**
   * The road down into the cave: paving from the top (level with the ground) down to the cave's floor, a wall each side (the sand
   * held back) as high as the ground beside it, and at its top a great gateway — two pillars and what's left of a lintel.
   */
  private buildRoad() {
    const hw = ROAD.halfWidth;
    // The paving: a strip down its length, a metre at a time, at the road's own height (see TerrainBuilder.ruinsRoadHeight).
    const positions: number[] = [];
    const indices: number[] = [];
    const steps = Math.ceil(ROAD.length + 2);
    for (let i = 0; i <= steps; i++) {
      const along = i - 1;
      const y = ruinsRoadHeight(along) + 0.03;
      positions.push(ROAD.from.x + along, y, K.z - hw, ROAD.from.x + along, y, K.z + hw);
      if (i < steps) indices.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);
    const road = new Mesh("ruins-road", this.scene);
    const data = new VertexData();
    data.positions = positions;
    data.indices = indices;
    data.normals = normals;
    data.applyToMesh(road);
    if (normals[1] < 0) road.flipFaces(true);
    road.material = this.paving;
    applyWorldScaledUV(road, 3);
    road.parent = this.root;
    road.receiveShadows = true;
    road.isPickable = true;
    road.freezeWorldMatrix();
    // The walls either side, piece by piece down its length — each from below the road up to the ground beside it, and broad (they
    // stand over where the ground's dug away behind them).
    for (let along = 0; along < ROAD.length + 2; along += 4) {
      const bottom = ruinsRoadHeight(along + 2) - 0.8;
      const top = G + 1.3;
      if (top - bottom < 0.6) continue;
      for (const side of [-1, 1]) {
        const x = ROAD.from.x + along + 2;
        const z = K.z + side * (hw + WALL_THICK / 2);
        this.box(this.sandstone, x, bottom, z, 4.2, top - bottom, WALL_THICK, 0, 0, 0, false);
        addFootprint(x, z, 0, 2.1, WALL_THICK / 2, bottom, top);
      }
    }
    // The gateway at the top.
    const gx = ROAD_TOP_X - 1;
    for (const side of [-1, 1]) {
      const z = K.z + side * (hw + 2.8);
      this.box(this.sandstone, gx, G - 0.6, z, 3.4, 15, 3.4);
      this.box(this.sandstone, gx, G + 14.2, z, 4.2, 1.2, 4.2);
      this.box(this.sandstone, gx, G - 0.6, z, 4.6, 2, 4.6);
      this.solid(gx, z, 0, 4.6, 4.6, 15);
    }
    this.box(this.sandstone, gx, G + 15.2, K.z + 2.5, 3, 2, hw * 2 + 3, 0, 0, 0.04);
  }

  /**
   * A dome round the cave's middle: `radius` across its foot, `height` at its crown, roughened by `rough`; the mouth's arch
   * cut out of it. Seen from inside (`inward`) or out. Inside, each vertex coloured with the light that reaches it.
   */
  private dome(radius: number, height: number, rough: number, inward: boolean, lights: CaveLight[] | null, base: number, cut: (x: number, y: number, z: number) => boolean): Mesh {
    const around = inward ? 64 : 128; // (the cap finer: its cut for the road stays clean)
    const up = 18;
    const positions: number[] = [];
    const colors: number[] = [];
    const uvs: number[] = [];
    for (let j = 0; j <= up; j++) {
      const phi = (j / up) * (Math.PI / 2);
      for (let i = 0; i <= around; i++) {
        const theta = (i / around) * Math.PI * 2;
        // (Out from its foot only, outside — in only, inside: the two never pass through each other.)
        // (Smooth round the mouth, so its arch meets the rock cleanly.)
        const n = j === up ? 0 : domeLump(theta, phi, rough, inward);
        const r = radius * Math.cos(phi) * (1 + n);
        const y = base - 1.2 + (height + 1.2) * Math.sin(phi) * (1 + n * 0.5);
        const x = K.x + Math.sin(theta) * r;
        const z = K.z + Math.cos(theta) * r;
        positions.push(x, y, z);
        // (Inside, round the wall; the cap, from above — its sand lying as the ground's does.)
        if (inward) uvs.push((theta * radius) / 5, (y - base) / 5);
        else uvs.push(x / 6, z / 6);
        if (lights) {
          let cr = 0.36;
          let cg = 0.27;
          let cb = 0.17;
          for (const l of lights) {
            const d = Math.hypot(x - l.x, y - l.y, z - l.z);
            if (d > l.reach * 2.6) continue;
            const f = 1 / (1 + (d / (l.reach * 0.45)) ** 2);
            cr += l.color.r * f;
            cg += l.color.g * f;
            cb += l.color.b * f;
          }
          colors.push(Math.min(1.2, cr), Math.min(1.2, cg), Math.min(1.25, cb), 1);
        }
      }
    }
    const row = around + 1;
    const indices: number[] = [];
    for (let j = 0; j < up; j++) {
      for (let i = 0; i < around; i++) {
        const a = j * row + i;
        const b = (j + 1) * row + i;
        const cx = (positions[a * 3] + positions[(b + 1) * 3]) / 2;
        const cy = (positions[a * 3 + 1] + positions[(b + 1) * 3 + 1]) / 2;
        const cz = (positions[a * 3 + 2] + positions[(b + 1) * 3 + 2]) / 2;
        if (cut(cx, cy, cz)) continue; // (the way in)
        indices.push(a, b, b + 1, a, b + 1, a + 1);
      }
    }
    // Facing out (or in): turned round if the first face points the wrong way.
    let normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);
    const first = indices[0];
    const outwards = (positions[first * 3] - K.x) * normals[first * 3] + (positions[first * 3 + 2] - K.z) * normals[first * 3 + 2] > 0;
    if (outwards === inward) {
      for (let i = 0; i < indices.length; i += 3) [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
      normals = [];
      VertexData.ComputeNormals(positions, indices, normals);
    }
    const mesh = new Mesh(inward ? "ruins-cave-inside" : "ruins-cave-dome", this.scene);
    const data = new VertexData();
    data.positions = positions;
    data.indices = indices;
    data.normals = normals;
    data.uvs = uvs;
    if (lights) data.colors = colors;
    data.applyToMesh(mesh);
    return mesh;
  }

  /** The cave's floor: a disc over the sand under the dome, unlit, the crystals' glow (and the day's at the mouth) on it. */
  private caveFloor(lights: CaveLight[], material: Material): Mesh {
    const rings = 12;
    const sides = 48;
    const positions: number[] = [K.x, F + 0.06, K.z];
    const uvs: number[] = [0, 0];
    const colors: number[] = [];
    const shade = (x: number, z: number) => {
      let r = 0.36;
      let g = 0.27;
      let b = 0.17;
      for (const l of lights) {
        const d = Math.hypot(x - l.x, F - l.y, z - l.z);
        if (d > l.reach * 2.6) continue;
        const f = 1 / (1 + (d / (l.reach * 0.45)) ** 2);
        r += l.color.r * f;
        g += l.color.g * f;
        b += l.color.b * f;
      }
      colors.push(Math.min(1.1, r) * 0.9, Math.min(1.1, g) * 0.9, Math.min(1.15, b) * 0.9, 1);
    };
    shade(K.x, K.z);
    for (let r = 1; r <= rings; r++) {
      const rr = (r / rings) * (K.radius + 1);
      for (let k = 0; k < sides; k++) {
        const a = (k / sides) * Math.PI * 2;
        const x = K.x + Math.sin(a) * rr;
        const z = K.z + Math.cos(a) * rr;
        positions.push(x, F + 0.06, z);
        uvs.push((x - K.x) / 5, (z - K.z) / 5);
        shade(x, z);
      }
    }
    const indices: number[] = [];
    for (let k = 0; k < sides; k++) indices.push(0, 1 + k, 1 + ((k + 1) % sides));
    for (let r = 1; r < rings; r++) {
      const a0 = 1 + (r - 1) * sides;
      const a1 = 1 + r * sides;
      for (let k = 0; k < sides; k++) {
        const k1 = (k + 1) % sides;
        indices.push(a0 + k, a1 + k, a1 + k1, a0 + k, a1 + k1, a0 + k1);
      }
    }
    const normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);
    const mesh = new Mesh("ruins-cave-floor", this.scene);
    const data = new VertexData();
    data.positions = positions;
    data.indices = indices;
    data.normals = normals;
    data.uvs = uvs;
    data.colors = colors;
    data.applyToMesh(mesh);
    if (normals[1] < 0) mesh.flipFaces(true);
    const m = (material as LitMaterial).clone("ruins-cave-floor-mat");
    m.zOffset = -6; // (over the sand under it)
    mesh.material = m;
    mesh.isPickable = true;
    return mesh;
  }

  // ---------- The haze ----------

  /** A soft dot for the haze and the motes. */
  private dot(): DynamicTexture {
    const tex = new DynamicTexture("ruins-dot", 32, this.scene, false);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 32, 32);
    tex.update();
    tex.hasAlpha = true;
    return tex;
  }

  /** Which way the sandstorm blows (from the east, down the avenue toward the cave, a little to the south). */
  private static readonly WIND = new Vector3(-1, 0.03, -0.32).normalize();

  /** The sandstorm round him: fine sand blowing through low and fast, in streaks. */
  private buildSandstorm(): ParticleSystem {
    const ps = new ParticleSystem("ruins-sandstorm", 260, this.scene);
    ps.particleTexture = this.dot();
    ps.emitter = new Vector3(C.x, G, C.z);
    ps.minEmitBox = new Vector3(-28, 0, -28);
    ps.maxEmitBox = new Vector3(28, 5, 28);
    const w = LostRuinsBuilder.WIND;
    ps.direction1 = w.add(new Vector3(-0.1, -0.02, -0.12));
    ps.direction2 = w.add(new Vector3(0.1, 0.06, 0.12));
    ps.minEmitPower = 9;
    ps.maxEmitPower = 15;
    ps.minLifeTime = 1.2;
    ps.maxLifeTime = 2.2;
    ps.billboardMode = ParticleSystem.BILLBOARDMODE_STRETCHED; // (streaks along the way it blows)
    ps.minSize = 0.03;
    ps.maxSize = 0.07;
    ps.minScaleY = 6;
    ps.maxScaleY = 14;
    ps.color1 = new Color4(0.95, 0.82, 0.58, 0.55);
    ps.color2 = new Color4(0.86, 0.7, 0.46, 0.4);
    ps.colorDead = new Color4(0.86, 0.7, 0.46, 0);
    ps.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    ps.emitRate = 0;
    ps.start();
    return ps;
  }

  /** And its haze: great soft clouds of dust drifting by out round him, yellowing the distance — few, slow. */
  private buildDust(): ParticleSystem {
    const ps = new ParticleSystem("ruins-dust", 30, this.scene);
    ps.particleTexture = this.dot();
    ps.emitter = new Vector3(C.x, G, C.z);
    ps.minEmitBox = new Vector3(-60, 0, -60);
    ps.maxEmitBox = new Vector3(60, 9, 60);
    const w = LostRuinsBuilder.WIND;
    ps.direction1 = w.add(new Vector3(-0.15, 0, -0.15));
    ps.direction2 = w.add(new Vector3(0.15, 0.05, 0.15));
    ps.minEmitPower = 2;
    ps.maxEmitPower = 4;
    ps.minLifeTime = 8;
    ps.maxLifeTime = 12;
    ps.minSize = 14;
    ps.maxSize = 24;
    ps.addColorGradient(0, new Color4(0.92, 0.78, 0.55, 0));
    ps.addColorGradient(0.3, new Color4(0.92, 0.78, 0.55, 0.16));
    ps.addColorGradient(0.75, new Color4(0.9, 0.75, 0.52, 0.12));
    ps.addColorGradient(1, new Color4(0.9, 0.75, 0.52, 0));
    ps.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    ps.emitRate = 0;
    ps.start();
    return ps;
  }

  /** The magic in the air: blue motes drifting up here and there (thick in the cave). */
  private buildMagic(): ParticleSystem {
    const ps = new ParticleSystem("ruins-magic", 90, this.scene);
    ps.particleTexture = this.dot();
    ps.emitter = new Vector3(C.x, G, C.z);
    ps.minEmitBox = new Vector3(-18, 0, -18);
    ps.maxEmitBox = new Vector3(18, 3, 18);
    ps.direction1 = new Vector3(-0.2, 0.4, -0.2);
    ps.direction2 = new Vector3(0.2, 0.9, 0.2);
    ps.minEmitPower = 0.2;
    ps.maxEmitPower = 0.6;
    ps.minLifeTime = 3;
    ps.maxLifeTime = 6;
    ps.minSize = 0.06;
    ps.maxSize = 0.2;
    ps.color1 = new Color4(0.55, 0.85, 1, 0.9);
    ps.color2 = new Color4(0.3, 0.6, 1, 0.7);
    ps.colorDead = new Color4(0.2, 0.4, 1, 0);
    ps.blendMode = ParticleSystem.BLENDMODE_ADD;
    ps.emitRate = 0;
    ps.start();
    return ps;
  }

  /** Bright motes rising round the skull, always (seen from the mouth as you come in). */
  private buildMotes(): ParticleSystem {
    const ps = new ParticleSystem("ruins-skull-motes", 60, this.scene);
    ps.particleTexture = this.dot();
    ps.emitter = new Vector3(PILLAR.x, F + 1.2 + PILLAR.height, PILLAR.z);
    ps.minEmitBox = new Vector3(-2.2, 0, -2.2);
    ps.maxEmitBox = new Vector3(2.2, 2.4, 2.2);
    ps.direction1 = new Vector3(-0.2, 0.6, -0.2);
    ps.direction2 = new Vector3(0.2, 1.2, 0.2);
    ps.minEmitPower = 0.3;
    ps.maxEmitPower = 0.8;
    ps.minLifeTime = 2;
    ps.maxLifeTime = 4;
    ps.minSize = 0.05;
    ps.maxSize = 0.16;
    ps.color1 = new Color4(0.6, 0.9, 1, 1);
    ps.color2 = new Color4(0.3, 0.6, 1, 0.9);
    ps.colorDead = new Color4(0.2, 0.4, 1, 0);
    ps.blendMode = ParticleSystem.BLENDMODE_ADD;
    ps.emitRate = 0;
    ps.start();
    return ps;
  }
}
