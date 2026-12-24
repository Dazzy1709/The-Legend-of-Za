// src/babylon/world/BattleAreaBuilder.ts
// The Battle Area (content/world/geography's BATTLE_AREA): a small ruined walled city, packed tight, given over to the enemies of
// every wild kind (EnemyManager's trySpawnBattle). Nobody lives there any more:
//  - a ring of weathered stone wall, broken at the top, with a gate at each of the four quarters under a "Battle Area" sign;
//  - cracked old paving inside, over the whole of it;
//  - the ruins of a city on a grid of streets: houses with their roofs gone and their walls broken off at all heights, a doorway
//    gaping in each, rubble heaped round them;
//  - a great plaza at its heart: a ring of broken columns about a fallen obelisk, braziers still burning.
//  - and the devil's mark on all of it: scorched stone, cracks glowing red-hot through the paving, spikes and skulls along the wall's
//    crest, blood-red banners, hellfire in the braziers and embers drifting up round whoever's inside.
//
// Built to be cheap: everything is merged by material into one mesh per 80 m tile (a handful of draw calls), the whole of it switched
// off while the player is far away — and since a merged tile's box would cover the streets between its ruins, each ruin and each
// piece of wall gives its own footprint for the people walking about (core/ColliderIndex.addFootprint).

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
  TransformNode,
  Vector3,
  VertexData,
} from "@babylonjs/core";
import { BATTLE_AREA, BATTLE_GATE } from "../../content/world/geography";
import { addFootprint } from "../core/ColliderIndex";
import { createPbrTextureSetMaterial } from "./PbrTextureSet";
import { BATTLE_HEIGHT } from "./TerrainBuilder";
import { createGateSignTexture } from "./TextureFactory";
import { applyWorldScaledUV } from "./UvUtils";
import { createBox } from "./fastBox";

const { center: C, wallRadius: WALL_R } = BATTLE_AREA;
const GROUND = BATTLE_HEIGHT;
/** The streets' grid spacing, the plaza's radius, and how far in from the wall the ruins stop. */
const BLOCK = 20;
const PLAZA_R = 24;
const RUIN_MARGIN = 10;
/** Each merged tile, and how far off the whole area is switched off. */
const TILE = 80;
const DRAW_DISTANCE = 900;
const WALL_HEIGHT = 16;
const WALL_DEPTH = 3;
const WALL_SEGMENTS = 24;
/** Half the width of each gate's opening. */
const GATE_HALF = 9;

function seed(x: number, z: number, k = 0): number {
  const s = Math.sin(x * 51.31 + z * 23.97 + k * 17.11) * 39187.53;
  return s - Math.floor(s);
}

export class BattleAreaBuilder {
  private root: TransformNode;
  /** Parts to merge, by tile and material. */
  private parts = new Map<string, { material: Material; meshes: Mesh[] }>();
  private brick: Material;
  private stone: Material;
  private paving: Material;
  private rock: Material;
  private slate: Material;
  private fire: StandardMaterial;
  private iron: LitMaterial;
  private ember: StandardMaterial;
  private bone: LitMaterial;
  private cloth: LitMaterial;
  /** Red embers drifting up all over it — on only while the player's inside. */
  private embers: ParticleSystem;
  private enabled = true;

  constructor(
    private scene: Scene,
    private shadows?: ShadowGenerator,
  ) {
    this.root = new TransformNode("battle-area", scene);
    const tinted = (m: Material, c: [number, number, number]) => {
      (m as unknown as { albedoColor: Color3 }).albedoColor = new Color3(...c);
      return m;
    };
    this.stone = tinted(
      createPbrTextureSetMaterial(scene, {
        name: "stone_wall_05",
        diffuseFile: "stone_wall_05_diff_1k.jpg",
        normalFile: "stone_wall_05_nor_gl_1k.png",
        roughnessFile: "stone_wall_05_rough_1k.png",
        uScale: 1,
        vScale: 1,
      }),
      [0.56, 0.44, 0.4], // (scorched: dark, with red in it)
    );
    this.brick = tinted(
      createPbrTextureSetMaterial(scene, {
        name: "dark_brick_wall",
        diffuseFile: "dark_brick_wall_diff_1k.jpg",
        normalFile: "dark_brick_wall_nor_gl_1k.png",
        roughnessFile: "dark_brick_wall_rough_1k.png",
        uScale: 1,
        vScale: 1,
      }),
      [0.78, 0.5, 0.42],
    );
    this.paving = tinted(
      createPbrTextureSetMaterial(scene, {
        name: "cobblestone",
        diffuseFile: "cobblestone_embedded_asphalt_diff_1k.jpg",
        normalFile: "cobblestone_embedded_asphalt_nor_gl_1k.png",
        roughnessFile: "cobblestone_embedded_asphalt_rough_1k.png",
        uScale: 1,
        vScale: 1,
      }),
      [0.48, 0.38, 0.34],
    );
    this.rock = createPbrTextureSetMaterial(scene, { name: "rock_wall_09", diffuseFile: "rock_wall_09_diff_1k.jpg", normalFile: "rock_wall_09_nor_gl_1k.png", uScale: 1, vScale: 1 });
    this.slate = tinted(
      createPbrTextureSetMaterial(scene, {
        name: "roof_slates_03",
        diffuseFile: "roof_slates_03_diff_1k.jpg",
        normalFile: "roof_slates_03_nor_gl_1k.png",
        roughnessFile: "roof_slates_03_rough_1k.png",
        uScale: 1,
        vScale: 1,
      }),
      [0.38, 0.28, 0.26],
    );
    this.fire = new StandardMaterial("battle-fire", scene);
    this.fire.emissiveColor = new Color3(1, 0.3, 0.07); // (hellfire: red more than orange)
    this.fire.diffuseColor = Color3.Black();
    this.fire.disableLighting = true;
    this.iron = new LitMaterial("battle-iron", scene);
    this.iron.diffuseColor = new Color3(0.14, 0.13, 0.12);
    this.iron.specularColor = new Color3(0.2, 0.2, 0.2);
    // The devil's own: cracks glowing red-hot through the paving, old bone, and blood-red cloth.
    this.ember = new StandardMaterial("battle-ember", scene);
    this.ember.emissiveColor = new Color3(0.62, 0.09, 0.02); // (a deep glow down in the crack, not paint on the stones)
    this.ember.diffuseColor = Color3.Black();
    this.ember.disableLighting = true;
    this.bone = new LitMaterial("battle-bone", scene);
    this.bone.diffuseColor = new Color3(0.78, 0.72, 0.6);
    this.bone.specularColor = new Color3(0.08, 0.08, 0.08);
    this.cloth = new LitMaterial("battle-cloth", scene);
    this.cloth.diffuseColor = new Color3(0.36, 0.03, 0.03);
    this.cloth.specularColor = Color3.Black();
    this.cloth.backFaceCulling = false;

    this.buildGround();
    this.buildWall();
    this.buildRuins();
    this.buildPlaza();
    this.buildHut();
    this.buildRoof();
    this.buildHellmarks();
    this.flush();
    this.embers = this.buildEmbers();
  }

  /** Switches the whole area off while the player is far from it. */
  update(playerPos: Vector3) {
    const fromMiddle = Math.hypot(playerPos.x - C.x, playerPos.z - C.z);
    // The embers drift round him while he's within the walls (only there: they cost a little, and nobody sees them from outside).
    const inside = fromMiddle < WALL_R + 10;
    if (inside) (this.embers.emitter as Vector3).set(playerPos.x, GROUND + 0.5, playerPos.z);
    this.embers.emitRate = inside ? 22 : 0;
    const near = fromMiddle < DRAW_DISTANCE;
    if (near === this.enabled) return;
    this.enabled = near;
    this.root.setEnabled(near);
  }

  // ---------- Building blocks ----------

  /** A box (bottom at y), turned by yaw, into the tile it stands in. */
  private box(material: Material, x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0, tilt = 0) {
    const b = createBox("battle-part", { width: w, height: h, depth: d }, this.scene);
    b.position.set(x, y + h / 2, z);
    b.rotation.set(tilt, yaw, 0);
    this.add(material, b, x, z);
    return b;
  }

  private add(material: Material, mesh: Mesh, x: number, z: number) {
    mesh.computeWorldMatrix(true);
    if (material !== this.fire && material !== this.iron && material !== this.ember && material !== this.bone && material !== this.cloth) applyWorldScaledUV(mesh, 2.5);
    const key = `${Math.floor((x - C.x) / TILE)},${Math.floor((z - C.z) / TILE)}|${material.name}`;
    let list = this.parts.get(key);
    if (!list) this.parts.set(key, (list = { material, meshes: [] }));
    list.meshes.push(mesh);
  }

  private flush() {
    for (const [key, { material, meshes }] of this.parts) {
      const merged = Mesh.MergeMeshes(meshes, true, true, undefined, false, false);
      if (!merged) continue;
      merged.name = `battle-${key}`;
      merged.material = material;
      merged.parent = this.root;
      const solid = material !== this.fire && material !== this.paving && material !== this.ember && material !== this.cloth;
      merged.checkCollisions = solid;
      merged.isPickable = solid || material === this.paving;
      merged.receiveShadows = true;
      merged.metadata = { footprintsGiven: true };
      merged.freezeWorldMatrix();
      if (solid) this.shadows?.addShadowCaster(merged, false);
    }
    this.parts.clear();
  }

  // ---------- The devil's marks ----------

  /**
   * What makes it a hell: cracks glowing red-hot through the paving (out from the plaza, branching as they go), iron spikes along the
   * wall's crest with a skull on some, and blood-red banners hanging down the inside of the wall. All of it merged with the rest.
   */
  private buildHellmarks() {
    // The fissures: from the plaza's edge outward, each a run of short glowing slivers that wanders and forks.
    for (let f = 0; f < 14; f++) {
      let a = (f / 14) * Math.PI * 2 + seed(f, 3) * 0.3;
      let r = PLAZA_R - 6 + seed(f, 4) * 4;
      const length = 18 + seed(f, 5) * (WALL_R - PLAZA_R - 10);
      for (let walked = 0; walked < length;) {
        const step = 0.7 + seed(f, walked, 6) * 1.1;
        const turn = (seed(f, walked, 7) - 0.5) * 0.5; // (jagged: it zigzags as it goes)
        const x0 = C.x + Math.sin(a) * r;
        const z0 = C.z + Math.cos(a) * r;
        a += (turn / Math.max(8, r)) * 2;
        r += step;
        const x1 = C.x + Math.sin(a) * r;
        const z1 = C.z + Math.cos(a) * r;
        const width = 0.05 + seed(f, walked, 8) * 0.1 * (1 - walked / length); // (narrowing as it runs out)
        this.box(this.ember, (x0 + x1) / 2, GROUND + 0.04, (z0 + z1) / 2, width, 0.035, Math.hypot(x1 - x0, z1 - z0) + 0.1, Math.atan2(x1 - x0, z1 - z0) + (seed(f, walked, 15) - 0.5) * 0.7);
        // Now and then a short branch off it.
        if (seed(f, walked, 9) < 0.18) {
          const ba = Math.atan2(x1 - x0, z1 - z0) + (seed(f, walked, 10) < 0.5 ? 0.7 : -0.7);
          const bl = 1.5 + seed(f, walked, 11) * 2.5;
          this.box(this.ember, x1 + Math.sin(ba) * bl * 0.5, GROUND + 0.04, z1 + Math.cos(ba) * bl * 0.5, width * 0.6, 0.035, bl, ba);
        }
        walked += step;
      }
    }
    // Spikes along the crest of the wall, a skull on every third, and banners down its inside face.
    const spikes = 64;
    for (let i = 0; i < spikes; i++) {
      const a = (i / spikes) * Math.PI * 2;
      if (Math.abs(Math.atan2(Math.sin(a - BATTLE_GATE.bearing), Math.cos(a - BATTLE_GATE.bearing))) < (GATE_HALF + 2) / WALL_R) continue; // (not over the gate)
      const x = C.x + Math.sin(a) * WALL_R;
      const z = C.z + Math.cos(a) * WALL_R;
      const top = GROUND + WALL_HEIGHT * 0.72; // (on the lowest the broken crest comes)
      const h = 1.6 + seed(i, 12) * 1.4;
      const spike = MeshBuilder.CreateCylinder("battle-spike", { height: h, diameterTop: 0, diameterBottom: 0.22, tessellation: 5 }, this.scene);
      spike.position.set(x, top + h / 2, z);
      spike.rotation.z = (seed(i, 13) - 0.5) * 0.3;
      this.add(this.iron, spike, x, z);
      if (i % 3 === 0) {
        const skull = MeshBuilder.CreateSphere("battle-skull", { diameter: 0.42, segments: 5 }, this.scene);
        skull.position.set(x, top + h * 0.62, z);
        skull.scaling.set(0.9, 1, 1.1);
        this.add(this.bone, skull, x, z);
      }
      if (i % 5 === 2) {
        const len = 5 + seed(i, 14) * 3;
        const inX = C.x + Math.sin(a) * (WALL_R - WALL_DEPTH / 2 - 0.15);
        const inZ = C.z + Math.cos(a) * (WALL_R - WALL_DEPTH / 2 - 0.15);
        this.box(this.cloth, inX, top - len - 0.4, inZ, 1.6, len, 0.06, a);
      }
    }
  }

  /** Embers drifting up off the hot ground round the player (see update): small, red, glowing, a few at a time. */
  private buildEmbers(): ParticleSystem {
    const ps = new ParticleSystem("battle-embers", 80, this.scene);
    const tex = new DynamicTexture("battle-ember-dot", 32, this.scene, false);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 32, 32);
    tex.update();
    tex.hasAlpha = true;
    ps.particleTexture = tex;
    ps.emitter = new Vector3(C.x, GROUND, C.z);
    ps.minEmitBox = new Vector3(-22, 0, -22);
    ps.maxEmitBox = new Vector3(22, 1, 22);
    ps.direction1 = new Vector3(-0.3, 1, -0.3);
    ps.direction2 = new Vector3(0.3, 1.6, 0.3);
    ps.minEmitPower = 0.6;
    ps.maxEmitPower = 1.4;
    ps.minLifeTime = 2.5;
    ps.maxLifeTime = 4.5;
    ps.minSize = 0.05;
    ps.maxSize = 0.12;
    ps.color1 = new Color4(1, 0.35, 0.08, 1);
    ps.color2 = new Color4(1, 0.15, 0.03, 0.9);
    ps.colorDead = new Color4(0.3, 0.02, 0, 0);
    ps.blendMode = ParticleSystem.BLENDMODE_ADD;
    ps.emitRate = 0;
    ps.start();
    return ps;
  }

  // ---------- The ground ----------

  /** Old cracked paving over the whole of it, out to the foot of the wall: a disc of rings, flat (the ground's levelled here). */
  private buildGround() {
    const rings = 40;
    const sides = 96;
    const positions: number[] = [];
    const indices: number[] = [];
    const radius = WALL_R + 1;
    positions.push(C.x, GROUND + 0.06, C.z);
    for (let r = 1; r <= rings; r++) {
      const rr = (r / rings) * radius;
      for (let k = 0; k < sides; k++) {
        const a = (k / sides) * Math.PI * 2;
        positions.push(C.x + Math.sin(a) * rr, GROUND + 0.06, C.z + Math.cos(a) * rr);
      }
    }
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
    const mesh = new Mesh("battle-ground", this.scene);
    const data = new VertexData();
    data.positions = positions;
    data.indices = indices;
    data.normals = normals;
    data.applyToMesh(mesh);
    // (Faces up: flipped if the winding came out the other way.)
    if (normals[1] < 0) mesh.flipFaces(true);
    mesh.material = this.paving;
    applyWorldScaledUV(mesh, 4);
    mesh.parent = this.root;
    mesh.receiveShadows = true;
    mesh.isPickable = true;
    mesh.freezeWorldMatrix();
  }

  // ---------- The wall ----------

  /**
   * The ring wall — weathered, its top broken off at different heights, unbroken all the way round — with its one gate (BATTLE_GATE)
   * under a sign, shut by a portcullis: the way in is the Survival Challenge, not the gate.
   */
  private buildWall() {
    const segLen = ((2 * Math.PI * WALL_R) / WALL_SEGMENTS) * 1.06;
    const gateHalfAngle = (GATE_HALF + 3) / WALL_R;
    for (let i = 0; i < WALL_SEGMENTS; i++) {
      const a = (i / WALL_SEGMENTS) * Math.PI * 2;
      // Only the piece across the gate's opening is left out — its neighbours reach in to the gate towers (taking them out too left
      // a gap the width of a street either side of the gate).
      const off = Math.atan2(Math.sin(a - BATTLE_GATE.bearing), Math.cos(a - BATTLE_GATE.bearing));
      if (Math.abs(off) < gateHalfAngle) continue;
      const x = C.x + Math.sin(a) * WALL_R;
      const z = C.z + Math.cos(a) * WALL_R;
      const h = WALL_HEIGHT * (0.72 + seed(i, 1) * 0.28);
      this.box(this.stone, x, GROUND - 1.5, z, segLen, h + 1.5, WALL_DEPTH, a);
      // A broken top: a few blocks of what's left of the parapet.
      for (let k = 0; k < 3; k++) {
        if (seed(i, k, 3) < 0.45) continue;
        const along = (k - 1) * segLen * 0.32;
        const bx = x + Math.cos(a) * along;
        const bz = z - Math.sin(a) * along;
        this.box(this.stone, bx, GROUND + h, bz, 2.2, 1 + seed(i, k, 4) * 1.6, WALL_DEPTH * 0.7, a);
      }
      addFootprint(x, z, a, segLen / 2, WALL_DEPTH / 2, GROUND - 2, GROUND + h);
    }
    // The gates: a tower either side, the opening spanned by a lintel with the sign on both faces.
    const signMat = new LitMaterial("battle-sign", this.scene);
    const tex = createGateSignTexture(this.scene, "Battle Area", "Only the strong walk out", 1024, 256);
    signMat.diffuseTexture = tex;
    signMat.emissiveTexture = tex;
    signMat.emissiveColor = new Color3(0.22, 0.2, 0.18);
    signMat.specularColor = Color3.Black();
    signMat.backFaceCulling = false;
    {
      const a = BATTLE_GATE.bearing;
      const out = new Vector3(Math.sin(a), 0, Math.cos(a));
      const across = new Vector3(Math.cos(a), 0, -Math.sin(a));
      const gx = C.x + out.x * WALL_R;
      const gz = C.z + out.z * WALL_R;
      for (const side of [-1, 1]) {
        const tx = gx + across.x * side * (GATE_HALF + 3);
        const tz = gz + across.z * side * (GATE_HALF + 3);
        const tower = MeshBuilder.CreateCylinder("battle-tower", { diameter: 7, height: WALL_HEIGHT + 6, tessellation: 12 }, this.scene);
        tower.position.set(tx, GROUND + (WALL_HEIGHT + 6) / 2 - 1, tz);
        this.add(this.stone, tower, tx, tz);
        addFootprint(tx, tz, a, 3.5, 3.5, GROUND - 2, GROUND + WALL_HEIGHT + 5);
        // A brazier on the tower's foot, either side of the way in.
        this.brazier(gx + across.x * side * (GATE_HALF - 1.5) - out.x * 4, gz + across.z * side * (GATE_HALF - 1.5) - out.z * 4);
      }
      this.box(this.stone, gx, GROUND + 11, gz, GATE_HALF * 2 + 4, 5, WALL_DEPTH + 0.6, a);
      // The portcullis, down: iron bars across the whole opening, and a footing for anyone walking at it.
      for (let k = -6; k <= 6; k++) {
        const bx = gx + across.x * k * (GATE_HALF / 6.5);
        const bz = gz + across.z * k * (GATE_HALF / 6.5);
        this.box(this.iron, bx, GROUND - 0.5, bz, 0.22, 9.6, 0.22, a);
      }
      for (const y of [1.4, 4.2, 7.2]) this.box(this.iron, gx, GROUND + y, gz, GATE_HALF * 2 + 0.6, 0.25, 0.3, a);
      addFootprint(gx, gz, a, GATE_HALF + 1, 0.8, GROUND - 2, GROUND + 9);
      for (const f of [-1, 1]) {
        const sign = MeshBuilder.CreatePlane("battle-sign", { width: 14, height: 3.5 }, this.scene);
        sign.position.set(gx + out.x * f * (WALL_DEPTH / 2 + 0.36), GROUND + 13.5, gz + out.z * f * (WALL_DEPTH / 2 + 0.36));
        sign.rotation.y = a + (f > 0 ? Math.PI : 0);
        sign.material = signMat;
        sign.parent = this.root;
        sign.isPickable = false;
        sign.freezeWorldMatrix();
      }
    }
  }

  // ---------- The ruins ----------

  /** The ruined houses, on a grid of streets: walls broken off at all heights, a doorway in each, rubble round them. */
  private buildRuins() {
    const reach = WALL_R - RUIN_MARGIN;
    for (let gx = -reach; gx <= reach; gx += BLOCK) {
      for (let gz = -reach; gz <= reach; gz += BLOCK) {
        // Each block's middle (the streets run between them).
        const bx = gx + BLOCK / 2;
        const bz = gz + BLOCK / 2;
        const d = Math.hypot(bx, bz);
        if (d > reach - 6 || d < PLAZA_R + 10) continue;
        // The avenues from the gates to the plaza stay clear.
        if (Math.abs(bx) < 12 || Math.abs(bz) < 12) continue;
        const count = seed(bx, bz) < 0.35 ? 2 : 1;
        for (let k = 0; k < count; k++) {
          const w = 6 + seed(bx, bz, k * 3 + 1) * 5;
          const dep = 5 + seed(bx, bz, k * 3 + 2) * 4;
          const offset = count === 2 ? (k ? 1 : -1) * (BLOCK / 4) : (seed(bx, bz, 9) - 0.5) * 6;
          const x = C.x + bx + offset;
          const z = C.z + bz + (seed(bx, bz, k + 11) - 0.5) * 6;
          const yaw = seed(bx, bz, k + 13) < 0.5 ? 0 : Math.PI / 2;
          this.ruin(x, z, w, dep, yaw, seed(bx, bz, k + 17));
        }
      }
    }
  }

  /** One ruined house: four broken walls (the front with a doorway), and a heap of rubble or two. */
  private ruin(x: number, z: number, w: number, d: number, yaw: number, r: number) {
    const mat = r < 0.5 ? this.brick : this.stone;
    const t = 0.6;
    const maxH = 4 + r * 6;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const at = (lx: number, lz: number) => ({ x: x + lx * cos + lz * sin, z: z - lx * sin + lz * cos });
    const wall = (lx: number, lz: number, len: number, along: boolean, k: number) => {
      // Broken off: in two or three pieces of different heights.
      const pieces = 2 + Math.floor(seed(x, z, k) * 2);
      const piece = len / pieces;
      for (let p = 0; p < pieces; p++) {
        const h = maxH * (0.25 + seed(x + p, z, k + 1) * 0.75);
        const off = -len / 2 + (p + 0.5) * piece;
        const c = at(along ? lx + off : lx, along ? lz : lz + off);
        this.box(mat, c.x, GROUND, c.z, along ? piece + 0.02 : t, h, along ? t : piece + 0.02, yaw);
      }
    };
    // The front (local +Z) with its doorway: two pieces either side of a 2.4 m gap.
    const door = 2.4;
    const side = (w - door) / 2;
    for (const s of [-1, 1]) {
      const c = at(s * (door / 2 + side / 2), d / 2);
      this.box(mat, c.x, GROUND, c.z, side, maxH * (0.35 + seed(x, z, 20 + s) * 0.6), t, yaw);
    }
    wall(0, -d / 2, w, true, 30);
    wall(-w / 2, 0, d, false, 40);
    wall(w / 2, 0, d, false, 50);
    // Rubble: tumbled blocks by the walls.
    for (let k = 0; k < 3; k++) {
      const lx = (seed(x, z, 60 + k) - 0.5) * (w + 3);
      const lz = (seed(x, z, 70 + k) - 0.5) * (d + 3);
      const c = at(lx, lz);
      const s = 0.6 + seed(x, z, 80 + k) * 1.2;
      this.box(this.rock, c.x, GROUND - 0.2, c.z, s * 1.4, s * 0.8, s, yaw + seed(x, z, 90 + k), 0.2);
    }
    addFootprint(x, z, yaw, w / 2 + t / 2, d / 2 + t / 2, GROUND, GROUND + maxH);
  }

  // ---------- The roof ----------

  /**
   * A great roof over the whole of it, so the fight's indoors: a stone ring along the top of the wall, a shallow cone of slates
   * rising from it to the middle, and heavy timber beams under it from the ring to a hub — the roof's shadow over everything inside.
   */
  private buildRoof() {
    const rimY = GROUND + WALL_HEIGHT + 1.5;
    const rise = 16;
    const r = WALL_R + 3;
    // The ring the roof sits on.
    const ring = MeshBuilder.CreateTorus("battle-roof-ring", { diameter: WALL_R * 2, thickness: 2.4, tessellation: 64 }, this.scene);
    ring.position.set(C.x, rimY - 0.8, C.z);
    this.add(this.stone, ring, C.x, C.z);
    // The slates: an open cone, both faces drawn (it's seen from under it too).
    const roof = MeshBuilder.CreateCylinder("battle-roof", { height: rise, diameterTop: 6, diameterBottom: r * 2, tessellation: 64, cap: Mesh.NO_CAP, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
    roof.position.set(C.x, rimY + rise / 2, C.z);
    this.add(this.slate, roof, C.x, C.z);
    // A lantern-like cap over the hole at the top.
    this.box(this.stone, C.x, rimY + rise - 0.5, C.z, 5, 2.2, 5);
    // The beams: from the ring up under the slates to a hub over the middle.
    const beams = 16;
    for (let k = 0; k < beams; k++) {
      const a = (k / beams) * Math.PI * 2;
      const len = Math.hypot(WALL_R - 3, rise);
      const tilt = Math.atan2(rise, WALL_R - 3);
      const beam = createBox("battle-roof-beam", { width: 0.9, height: 0.9, depth: len }, this.scene);
      const mid = (WALL_R - 3) / 2 + 3;
      beam.position.set(C.x + Math.sin(a) * mid, rimY + rise / 2 - 1.1, C.z + Math.cos(a) * mid);
      beam.rotation.set(tilt, a, 0);
      this.add(this.iron, beam, C.x + Math.sin(a) * mid, C.z + Math.cos(a) * mid);
    }
  }

  // ---------- The hut by the gate ----------

  /** Inside, by the gate: a little stone hut with a lantern at its door — where a Survival Challenge is ended (BATTLE_GATE.hut). */
  private buildHut() {
    const { hut, hutDoor } = BATTLE_GATE;
    // Its door faces the way in (toward the gate road).
    const yaw = Math.atan2(hutDoor.x - hut.x, hutDoor.z - hut.z);
    const w = 6.5;
    const d = 6;
    const h = 3.6;
    this.box(this.stone, hut.x, GROUND, hut.z, w, h, d, yaw);
    this.box(this.rock, hut.x, GROUND + h, hut.z, w + 0.8, 0.5, d + 0.8, yaw);
    this.box(this.rock, hut.x, GROUND + h + 0.5, hut.z, w - 1.2, 0.6, d - 1.2, yaw);
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const doorAt = (out: number, side: number) => ({ x: hut.x + fx * out + fz * side, z: hut.z + fz * out - fx * side });
    const door = doorAt(d / 2 + 0.05, 0);
    this.box(this.iron, door.x, GROUND, door.z, 1.6, 2.5, 0.12, yaw);
    // Its ring handle: a stone-pale knob on the dark iron.
    const knob = doorAt(d / 2 + 0.14, 0.55);
    this.box(this.stone, knob.x, GROUND + 1.0, knob.z, 0.12, 0.12, 0.1, yaw);
    // A lantern either side of the door, burning.
    for (const side of [-1, 1]) {
      const l = doorAt(d / 2 + 0.25, side * 1.4);
      this.box(this.iron, l.x, GROUND + 2.2, l.z, 0.28, 0.42, 0.28, yaw);
      this.box(this.fire, l.x, GROUND + 2.27, l.z, 0.18, 0.28, 0.18, yaw);
    }
    addFootprint(hut.x, hut.z, yaw, w / 2, d / 2, GROUND, GROUND + h);
  }

  // ---------- The plaza ----------

  /** The heart of the old city: a ring of broken columns round a fallen obelisk, braziers still burning between them. */
  private buildPlaza() {
    const columns = 12;
    for (let k = 0; k < columns; k++) {
      const a = (k / columns) * Math.PI * 2;
      const x = C.x + Math.sin(a) * (PLAZA_R - 8);
      const z = C.z + Math.cos(a) * (PLAZA_R - 8);
      const h = 3 + seed(k, 5) * 8;
      const col = MeshBuilder.CreateCylinder("battle-column", { diameter: 1.6, height: h, tessellation: 10 }, this.scene);
      col.position.set(x, GROUND + h / 2, z);
      this.add(this.stone, col, x, z);
      this.box(this.stone, x, GROUND, z, 2.4, 0.6, 2.4, a);
      addFootprint(x, z, a, 1.2, 1.2, GROUND, GROUND + h);
      if (k % 3 === 1) this.brazier(C.x + Math.sin(a + 0.26) * (PLAZA_R - 14), C.z + Math.cos(a + 0.26) * (PLAZA_R - 14));
    }
    // The obelisk: its stump standing, the rest fallen across the plaza.
    this.box(this.stone, C.x, GROUND, C.z, 4, 1, 4);
    this.box(this.stone, C.x, GROUND + 1, C.z, 2.6, 6, 2.6);
    this.box(this.stone, C.x + 7, GROUND + 0.4, C.z + 2, 2.2, 2.2, 14, 1.1, Math.PI / 2 - 0.08);
    addFootprint(C.x, C.z, 0, 2, 2, GROUND, GROUND + 7);
  }

  /** A brazier: an iron bowl on a short post, its coals glowing. */
  private brazier(x: number, z: number) {
    this.box(this.iron, x, GROUND, z, 0.3, 1.2, 0.3);
    const bowl = MeshBuilder.CreateCylinder("battle-bowl", { diameterTop: 1.3, diameterBottom: 0.6, height: 0.5, tessellation: 10 }, this.scene);
    bowl.position.set(x, GROUND + 1.45, z);
    this.add(this.iron, bowl, x, z);
    const coals = MeshBuilder.CreateCylinder("battle-coals", { diameterTop: 0.4, diameterBottom: 1.1, height: 0.7, tessellation: 8 }, this.scene);
    coals.position.set(x, GROUND + 1.95, z);
    this.add(this.fire, coals, x, z);
  }
}
