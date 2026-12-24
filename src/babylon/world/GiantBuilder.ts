// src/babylon/world/GiantBuilder.ts
// What people built on the Sleeping Giant (his shape, the trail's line and
// the caves' course are content/world/giant; the ground itself is
// TerrainBuilder's): the old stone bridge over the river where the way
// begins, the trail with its lanterns and cairns, the caves through him —
// rock passages, two halls of green crystal, torches, a timbered mouth at
// each end — the great stair, and on the shrine on his chest the Hotbox: a
// vast, abandoned church of black stone over the altar, its great gate shut.
//
// Plain low-poly pieces merged into one mesh per material and place, like
// the towns. The caves are drawn unlit, their light baked into the rock
// (daylight at the mouths, torch-glow, the crystals' green) — the sun
// doesn't reach in there.

import { heightBlendEdge } from "./HeightBlendEdge";
import { LitMaterial } from "./LitMaterial";
import { Color3, Material, Mesh, MeshBuilder, PBRMaterial, Scene, ShadowGenerator, Texture, Vector3, VertexBuffer, VertexData } from "@babylonjs/core";
import { CAVE, CAVE_LOWER_MOUTH, CAVE_UPPER_MOUTH, GIANT_BRIDGE, GIANT_MOVED, GIANT_STAIRS, GIANT_TRAIL, SHRINE, caveAt, giantSnow, giantWayPoint, type CaveNode } from "../../content/world/giant";
import { GIANT_TRACK, HEMPFORD_BRIDGE, riverVillageBridge } from "../../content/world/geography";
import { textureSetFile } from "../../content/assetPaths";
import { createPbrTextureSetMaterial } from "./PbrTextureSet";
import { GIANT_WAY_HALF_WIDTH, giantBridgeDeck, hempfordBridgeDeck, riverVillageBridgeDeck, sampleDrawnTerrainHeight, sampleTerrainHeight } from "./TerrainBuilder";
import { createGateSignTexture } from "./TextureFactory";
import { applyWorldScaledUV } from "./UvUtils";
import { createBox } from "./fastBox";
import { SmokeEffect } from "./SmokeEffect";

/** The point on the way up the hut stands off: on the long straight across the snowfields, above High Haven and on toward the shrine. */
const HUT_TRAIL_POINT = { x: -960 + GIANT_MOVED.x, z: 740 + GIANT_MOVED.z };

/** Nothing here is drawn from further off than this (the shrine: from much further — it's the landmark). */
const DRAW_DISTANCE = 520;
const SHRINE_DRAW_DISTANCE = 1500;

/** A light baked into the cave's rock: where, its colour, and how far it reaches. */
interface CaveLight {
  x: number;
  y: number;
  z: number;
  color: Color3;
  reach: number;
}

function smooth(a: number, b: number, v: number): number {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function noise(a: number, b: number, c = 0): number {
  const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

let caveMesh: Mesh | null = null;
/** The caves' rock (their inside), for keeping the camera within it (see PlayerController). */
export function getCaveMesh(): Mesh | null {
  return caveMesh;
}

export class GiantBuilder {
  private parts = new Map<Material, Mesh[]>();
  private tiled = new Map<Material, number>();
  private noShadow = new Set<Material>();

  /** The trail's materials: a ground material's twin that fades at its edges. */
  private worn = new Map<Material, Material>();
  private m: Record<"stone" | "rock" | "paving" | "dirt" | "snowPath" | "wood" | "gold" | "lamp" | "flame" | "crystal" | "red" | "roof" | "iron" | "cavePaving" | "slate" | "glow", Material>;

  constructor(
    private scene: Scene,
    private shadows?: ShadowGenerator,
  ) {
    const pbr = (name: string, diffuseFile: string, normalFile: string, tile: number, tint?: [number, number, number], ground = false) => {
      const mat = createPbrTextureSetMaterial(scene, { name, diffuseFile, normalFile, uScale: 1, vScale: 1 });
      if (tint) (mat as PBRMaterial).albedoColor = new Color3(...tint);
      if (ground) {
        mat.zOffset = -2; // lies on the ground: pulled forward so it never flickers into it
        this.noShadow.add(mat);
      }
      this.tiled.set(mat, tile);
      return mat;
    };
    const flat = (name: string, color: [number, number, number], emissive?: [number, number, number]) => {
      const mat = new LitMaterial(`giant-${name}`, scene);
      mat.diffuseColor = new Color3(...color);
      mat.specularColor = Color3.Black();
      if (emissive) {
        mat.emissiveColor = new Color3(...emissive);
        mat.disableLighting = true;
        this.noShadow.add(mat);
      }
      return mat;
    };
    this.m = {
      stone: pbr("stone_wall_05", "stone_wall_05_diff_1k.jpg", "stone_wall_05_nor_gl_1k.png", 2.5, [1.05, 1.02, 0.98]),
      paving: pbr("stone_tile_wall", "stone_tile_wall_diff_1k.jpg", "stone_tile_wall_nor_gl_1k.png", 3, [0.8, 0.79, 0.76], true),
      rock: pbr("rock_wall_09", "rock_wall_09_diff_1k.jpg", "rock_wall_09_nor_gl_1k.png", 4, [2.0, 2.2, 2.5]), // a dark photo: lifted to grey
      dirt: pbr("brown_mud_03", "brown_mud_03_diff_1k.jpg", "brown_mud_03_nor_gl_1k.png", 4, [1.7, 1.5, 1.2], true),
      snowPath: pbr("snow_floor", "snow_floor_diff_512.jpg", "snow_floor_nor_gl_256.png", 4, [1.05, 1.07, 1.12], true),
      wood: pbr("dark_wooden_planks", "dark_wooden_planks_diff_1k.jpg", "dark_wooden_planks_nor_gl_1k.png", 2),
      gold: (() => {
        const g = flat("gold", [0.9, 0.7, 0.25]);
        (g as LitMaterial).specularColor = new Color3(0.8, 0.65, 0.3);
        (g as LitMaterial).emissiveColor = new Color3(0.16, 0.11, 0.02);
        return g;
      })(),
      lamp: flat("lamp", [1, 0.85, 0.55], [1, 0.78, 0.4]),
      flame: flat("flame", [1, 0.55, 0.15], [1, 0.5, 0.12]),
      crystal: flat("crystal", [0.3, 1, 0.5], [0.3, 1, 0.5]),
      red: flat("red", [0.62, 0.12, 0.1]),
      // The cave's road: unlit like the rock round it (the sun doesn't reach), a worn grey just lighter than the floor.
      cavePaving: flat("cave-paving", [0.34, 0.33, 0.32], [0.34, 0.33, 0.32]),
      roof: flat("roof", [0.2, 0.42, 0.36]),
      iron: flat("iron", [0.15, 0.15, 0.17]),
      slate: flat("slate", [0.2, 0.21, 0.23]),
      // The green that seeps out under the Hotbox's gate and through its broken rose window (dim: something's in there).
      glow: flat("glow", [0.1, 0.45, 0.2], [0.12, 0.55, 0.25]),
    };

    this.buildBridge(GIANT_BRIDGE, giantBridgeDeck);
    this.buildBridge(HEMPFORD_BRIDGE, hempfordBridgeDeck); // (Hempford's, over the river from Splifford — the same old stone)
    const twin = riverVillageBridge();
    if (twin) this.buildBridge(twin, riverVillageBridgeDeck); // (and Twinbridge's, between its two banks)
    this.flush("giant-bridge", DRAW_DISTANCE, true);
    this.buildTrail();
    this.flush("giant-trail", DRAW_DISTANCE);
    this.buildStairs();
    this.flush("giant-stairs", 900);
    this.buildHut();
    this.flush("giant-hut", DRAW_DISTANCE, true);
    this.buildCaves();
    this.flush("giant-caves", DRAW_DISTANCE);
    this.buildShrine();
    this.flush("giant-shrine", SHRINE_DRAW_DISTANCE, true);
  }

  // ---------- The hut in the snow ----------

  /**
   * A lone hut up in the snow, well above High Haven on the way toward the
   * shrine: a log cabin with a red roof under snow, lit windows, a smoking
   * chimney, a lantern by the door and firewood stacked against its side —
   * set back off the path on a stone footing, with a trodden track to it.
   */
  private buildHut() {
    const onTrail = HUT_TRAIL_POINT;
    const w = giantWayPoint(onTrail.x, onTrail.z);
    // Off to the side of the path where the ground's flatter (its footing has less to make up).
    const sideX = w.dz;
    const sideZ = -w.dx;
    const off = 13;
    const flatness = (s: number) => Math.abs(sampleTerrainHeight(w.x + sideX * s * off, w.z + sideZ * s * off) - sampleTerrainHeight(w.x, w.z));
    const s = flatness(1) <= flatness(-1) ? 1 : -1;
    const cx = w.x + sideX * s * off;
    const cz = w.z + sideZ * s * off;
    const yaw = Math.atan2(-sideX * s, -sideZ * s); // its door faces back toward the path
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const rx = fz;
    const rz = -fx;
    const at = (right: number, front: number) => ({ x: cx + rx * right + fx * front, z: cz + rz * right + fz * front });
    const W = 5.6;
    const D = 4.6;
    // The footing: down to the lowest ground under it, the floor a step above the highest.
    const corners = [at(-W / 2, -D / 2), at(W / 2, -D / 2), at(-W / 2, D / 2), at(W / 2, D / 2)].map((p) => sampleDrawnTerrainHeight(p.x, p.z));
    const low = Math.min(...corners) - 0.4;
    const floor = Math.max(...corners) + 0.35;
    this.box(this.m.stone, cx, (low + floor) / 2, cz, W + 0.6, floor - low, D + 0.6, yaw);
    const wallH = 2.5;
    const wall = (right: number, front: number, w: number, d: number, h = wallH, y = floor + wallH / 2) => {
      const p = at(right, front);
      this.box(this.m.wood, p.x, y, p.z, w, h, d, yaw);
    };
    // Log walls: back and sides whole, the front either side of the door with a lintel over it.
    wall(0, -D / 2 + 0.15, W, 0.3);
    wall(-W / 2 + 0.15, 0, 0.3, D);
    wall(W / 2 - 0.15, 0, 0.3, D);
    wall(-(W / 2 + 0.55) / 2, D / 2 - 0.15, W / 2 - 0.55, 0.3);
    wall((W / 2 + 0.55) / 2, D / 2 - 0.15, W / 2 - 0.55, 0.3);
    wall(0, D / 2 - 0.15, 1.1, 0.3, 0.55, floor + wallH - 0.275);
    // Log ends at the corners (round, a little proud of the walls).
    for (const [r, f] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      const p = at((r * W) / 2, (f * D) / 2);
      this.cylinder(this.m.wood, p.x, floor + wallH / 2, p.z, 0.42, wallH + 0.1, 8);
    }
    // The door (red, ajar a touch), its step, and lit windows either side.
    const door = at(0, D / 2 + 0.02);
    this.box(this.m.red, door.x, floor + 0.98, door.z, 1.05, 1.95, 0.08, yaw);
    const step = at(0, D / 2 + 0.6);
    this.box(this.m.stone, step.x, floor - 0.12, step.z, 1.6, 0.25, 0.9, yaw);
    for (const r of [-1, 1]) {
      const win = at(r * (W / 2 + 0.02), 0);
      this.box(this.m.lamp, win.x, floor + 1.4, win.z, 0.08, 0.7, 0.9, yaw);
      this.box(this.m.wood, win.x, floor + 1.4, win.z, 0.14, 0.08, 1.1, yaw);
    }
    const back = at(0, -D / 2 - 0.02);
    this.box(this.m.lamp, back.x, floor + 1.4, back.z, 0.8, 0.6, 0.08, yaw);
    // The roof: two red slopes with snow lying on them, the ridge along its length.
    const pitch = 0.62;
    const half = D / 2 + 0.55;
    const slope = half / Math.cos(pitch);
    for (const f of [-1, 1]) {
      const c = at(0, (f * half) / 2);
      const y = floor + wallH + Math.tan(pitch) * (half / 2) - 0.05;
      this.box(this.m.red, c.x, y, c.z, W + 0.9, 0.16, slope, yaw, f * pitch);
      const snowAt = at(0, (f * half) / 2);
      this.box(this.m.snowPath, snowAt.x, y + 0.13, snowAt.z, W + 0.7, 0.1, slope * 0.92, yaw, f * pitch);
    }
    // The gable ends, filled in with boards.
    for (const r of [-1, 1]) {
      const g = at((r * W) / 2, 0);
      const peak = Math.tan(pitch) * (D / 2);
      for (let k = 0; k < 3; k++) {
        const hk = peak * (1 - (k + 0.5) / 3);
        this.box(this.m.wood, g.x, floor + wallH + (k * peak) / 3 + peak / 6, g.z, 0.25, peak / 3, (hk / peak) * D, yaw);
      }
    }
    // The chimney, at the back, smoking.
    const ch = at(W / 2 - 1, -D / 4);
    const chTop = floor + wallH + Math.tan(pitch) * (D / 2) + 0.9;
    this.box(this.m.stone, ch.x, (floor + chTop) / 2 + 0.5, ch.z, 0.7, chTop - floor - 1, 0.7, yaw);
    this.hutSmoke = new SmokeEffect(this.scene, new Vector3(ch.x, chTop + 0.2, ch.z), "chimney");
    this.hutSmoke.setRunning(false);
    this.hutAt = { x: cx, z: cz };
    // Firewood stacked along the far side, and a chopping block with the axe in it.
    const pile = at(-W / 2 - 0.55, -0.3);
    for (let row = 0; row < 3; row++) {
      for (let k = 0; k < 6 - row; k++) {
        const p = at(-W / 2 - 0.55, -1.4 + k * 0.42 + row * 0.21);
        this.box(this.m.wood, p.x, floor - 0.1 + row * 0.34, p.z, 0.9, 0.32, 0.34, yaw, 0, (k % 2) * 0.08); // a log end-on to the wall
      }
    }
    this.box(this.m.wood, pile.x, floor + 0.95, pile.z, 0.9, 0.08, 3, yaw);
    const block = at(W / 2 + 1.3, D / 2 + 0.6);
    this.cylinder(this.m.wood, block.x, sampleDrawnTerrainHeight(block.x, block.z) + 0.3, block.z, 0.6, 0.6, 9);
    this.lantern(at(1.05, D / 2 + 0.7).x, at(1.05, D / 2 + 0.7).z, 2.2);
    // Solid walls, and a trodden track from the path to the door.
    const mid = at(0, 0);
    this.solid(mid.x, floor + wallH / 2, mid.z, W + 0.4, wallH + 2, D + 0.4, yaw);
    this.strip(() => this.m.dirt, { x: w.x, z: w.z }, at(0, D / 2 + 1.2), 1.6);
  }

  private hutSmoke: SmokeEffect | null = null;
  private hutAt: { x: number; z: number } | null = null;

  /** Call every frame: the hut's chimney only smokes while someone's near enough to see it. */
  update(_dt: number, playerPos: Vector3) {
    if (this.hutSmoke && this.hutAt) this.hutSmoke.setRunning(Math.abs(playerPos.x - this.hutAt.x) < 180 && Math.abs(playerPos.z - this.hutAt.z) < 180);
  }

  // ---------- Pieces ----------

  private add(material: Material, mesh: Mesh): Mesh {
    const list = this.parts.get(material);
    if (list) list.push(mesh);
    else this.parts.set(material, [mesh]);
    return mesh;
  }

  /** A box centred at (x, y, z), turned `yaw` and tipped `pitch` (about its own X). */
  private box(material: Material, x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0, pitch = 0, roll = 0): Mesh {
    const m = createBox("giant-part", { width: w, height: h, depth: d }, this.scene);
    m.position.set(x, y, z);
    m.rotation.set(pitch, yaw, roll);
    m.bakeCurrentTransformIntoVertices();
    return this.add(material, m);
  }

  private cylinder(material: Material, x: number, y: number, z: number, diameter: number, height: number, tessellation = 10, diameterTop?: number): Mesh {
    const m = MeshBuilder.CreateCylinder("giant-part", { diameter, diameterTop: diameterTop ?? diameter, height, tessellation }, this.scene);
    m.position.set(x, y, z);
    m.bakeCurrentTransformIntoVertices();
    return this.add(material, m);
  }

  /** Something solid people bump into (invisible; named like a building, so crowds route round it too). */
  private solid(x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0) {
    const b = createBox(`building-giant-${this.solids++}`, { width: w, height: h, depth: d }, this.scene);
    b.position.set(x, y, z);
    b.rotation.y = yaw;
    b.isVisible = false;
    b.isPickable = false;
    b.checkCollisions = true;
    b.freezeWorldMatrix();
  }
  private solids = 0;

  /** A lantern on a post, standing on the ground at (x, z). */
  private lantern(x: number, z: number, height = 2.6) {
    const y = sampleDrawnTerrainHeight(x, z);
    this.cylinder(this.m.iron, x, y + height / 2, z, 0.13, height, 6);
    this.box(this.m.lamp, x, y + height + 0.18, z, 0.36, 0.42, 0.36);
    this.box(this.m.iron, x, y + height + 0.44, z, 0.5, 0.08, 0.5);
  }

  /** A strip of path laid over the ground from a to b, in short lengths that follow its rise and fall. */
  private strip(
    material: (x: number, z: number) => Material,
    a: { x: number; z: number },
    b: { x: number; z: number },
    width: number,
    heightAt: (x: number, z: number) => number = sampleDrawnTerrainHeight,
  ) {
    const total = Math.hypot(b.x - a.x, b.z - a.z);
    if (total < 0.05) return;
    const pieces = Math.max(1, Math.ceil(total / 3.5));
    const yaw = Math.atan2(b.x - a.x, b.z - a.z);
    for (let i = 0; i < pieces; i++) {
      const x0 = a.x + ((b.x - a.x) * i) / pieces;
      const z0 = a.z + ((b.z - a.z) * i) / pieces;
      const x1 = a.x + ((b.x - a.x) * (i + 1)) / pieces;
      const z1 = a.z + ((b.z - a.z) * (i + 1)) / pieces;
      const y0 = heightAt(x0, z0);
      const y1 = heightAt(x1, z1);
      const len = total / pieces;
      this.box(material((x0 + x1) / 2, (z0 + z1) / 2), (x0 + x1) / 2, (y0 + y1) / 2 + 0.03, (z0 + z1) / 2, width, 0.1, Math.hypot(len, y1 - y0) + 0.35, yaw, -Math.atan2(y1 - y0, len));
    }
  }

  /**
   * A worn path along `line`, lying on the ground as the roads between the
   * towns do: it follows the ground across its width as well as along it,
   * its edges wander and thin out to nothing rather than ending in a kerb.
   * `solid`: how much of it there is at a spot (0–1).
   */
  private ribbon(name: string, line: { x: number; z: number }[], material: Material, solid: (x: number, z: number) => number) {
    // The line in short steps, so it bends with the ground.
    const pts: { x: number; z: number }[] = [line[0]];
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i];
      const b = line[i + 1];
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 2.4));
      for (let j = 1; j <= n; j++) pts.push({ x: a.x + ((b.x - a.x) * j) / n, z: a.z + ((b.z - a.z) * j) / n });
    }
    // Its corners rounded off (a sharp one would fold the inside edge over itself).
    for (let pass = 0; pass < 4; pass++) {
      const from = pts.map((q) => ({ x: q.x, z: q.z }));
      for (let i = 1; i < pts.length - 1; i++) pts[i] = { x: (from[i - 1].x + from[i].x * 2 + from[i + 1].x) / 4, z: (from[i - 1].z + from[i].z * 2 + from[i + 1].z) / 4 };
    }
    const across = [-1, -0.7, -0.35, 0, 0.35, 0.7, 1];
    const cols = across.length;
    const positions: number[] = [];
    const indices: number[] = [];
    const colors: number[] = [];
    let any = false;
    pts.forEach((p, i) => {
      const prev = pts[Math.max(0, i - 2)];
      const next = pts[Math.min(pts.length - 1, i + 2)];
      const len = Math.hypot(next.x - prev.x, next.z - prev.z) || 1;
      const nx = -(next.z - prev.z) / len;
      const nz = (next.x - prev.x) / len;
      const half = GIANT_WAY_HALF_WIDTH * (0.8 + 0.2 * Math.sin(i * 0.19 + 0.6));
      for (const a of across) {
        const outer = Math.abs(a) === 1;
        const w = a * half + Math.sign(a) * (outer ? 0.55 + (noise(i * 1.3, a * 7.7) - 0.5) * 0.7 : Math.abs(a) === 0.7 ? (noise(i * 0.7, a * 3.1) - 0.5) * 0.4 : 0);
        const x = p.x + nx * w;
        const z = p.z + nz * w;
        const alpha = outer ? 0 : solid(x, z);
        if (alpha > 0.01) any = true;
        positions.push(x, sampleDrawnTerrainHeight(x, z) + 0.07, z);
        colors.push(1, 1, 1, alpha);
      }
      if (i > 0) {
        const a0 = (i - 1) * cols;
        const b0 = i * cols;
        for (let c = 0; c < cols - 1; c++) indices.push(a0 + c, b0 + c + 1, b0 + c, a0 + c, a0 + c + 1, b0 + c + 1);
      }
    });
    if (!any) return;
    let normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);
    if (normals[1] < 0) {
      for (let i = 0; i < indices.length; i += 3) [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
      normals = [];
      VertexData.ComputeNormals(positions, indices, normals);
    }
    const data = new VertexData();
    data.positions = positions;
    data.indices = indices;
    data.normals = normals;
    data.colors = colors;
    const mesh = new Mesh(name, this.scene);
    data.applyToMesh(mesh);
    let worn = this.worn.get(material);
    if (!worn) {
      worn = material.clone(`${material.name}-worn`)!;
      worn.zOffset = -6;
      this.worn.set(material, worn);
    }
    mesh.material = worn;
    heightBlendEdge(worn);
    applyWorldScaledUV(mesh, this.tiled.get(material) ?? 4);
    mesh.hasVertexAlpha = true;
    mesh.alphaIndex = 1; // with the roads: before anything else see-through
    mesh.isPickable = false;
    mesh.receiveShadows = true;
    mesh.freezeWorldMatrix();
    mesh.addLODLevel(DRAW_DISTANCE, null);
    // (Its CPU copy dropped in GameEngine.releaseGeometryCopies.)
    mesh.metadata = { ...(mesh.metadata ?? {}), dropCopy: true };
  }

  // ---------- The bridge ----------

  /** An old humped stone bridge: a deck from bank to bank on two piers, with parapets (`deck`: its height `t` of the way across). */
  private buildBridge(bridge: { west: { x: number; z: number }; east: { x: number; z: number }; halfWidth: number }, giantBridgeDeck: (t: number) => number) {
    const { west, east, halfWidth } = bridge;
    const length = Math.hypot(east.x - west.x, east.z - west.z);
    const yaw = Math.atan2(east.x - west.x, east.z - west.z);
    const side = { x: Math.cos(yaw), z: -Math.sin(yaw) };
    const pieces = 14;
    for (let i = 0; i < pieces; i++) {
      const t0 = i / pieces;
      const t1 = (i + 1) / pieces;
      const tm = (t0 + t1) / 2;
      const x = west.x + (east.x - west.x) * tm;
      const z = west.z + (east.z - west.z) * tm;
      const y0 = giantBridgeDeck(t0);
      const y1 = giantBridgeDeck(t1);
      const len = length / pieces;
      const pitch = -Math.atan2(y1 - y0, len);
      const y = (y0 + y1) / 2;
      this.box(this.m.stone, x, y - 0.3, z, halfWidth * 2 + 0.9, 0.6, Math.hypot(len, y1 - y0) + 0.1, yaw, pitch);
      for (const s of [-1, 1]) this.box(this.m.stone, x + side.x * s * (halfWidth + 0.25), y + 0.45, z + side.z * s * (halfWidth + 0.25), 0.4, 0.95, Math.hypot(len, y1 - y0) + 0.1, yaw, pitch);
    }
    // Two piers down into the riverbed, and a pillar with a lantern at each corner.
    for (const t of [0.33, 0.67]) {
      const x = west.x + (east.x - west.x) * t;
      const z = west.z + (east.z - west.z) * t;
      const top = giantBridgeDeck(t) - 0.6;
      const bed = sampleTerrainHeight(x, z) - 0.5;
      this.box(this.m.stone, x, (top + bed) / 2, z, halfWidth * 2 + 0.2, top - bed, 1.6, yaw);
    }
    for (const t of [0, 1]) {
      for (const s of [-1, 1]) {
        const x = west.x + (east.x - west.x) * t + side.x * s * (halfWidth + 0.25);
        const z = west.z + (east.z - west.z) * t + side.z * s * (halfWidth + 0.25);
        const y = giantBridgeDeck(t);
        this.box(this.m.stone, x, y + 0.7, z, 0.7, 2, 0.7, yaw);
        this.box(this.m.lamp, x, y + 1.95, z, 0.4, 0.45, 0.4, yaw);
        this.box(this.m.iron, x, y + 2.22, z, 0.56, 0.08, 0.56, yaw);
      }
    }
    // The parapets are solid.
    const mid = { x: (west.x + east.x) / 2, z: (west.z + east.z) / 2 };
    for (const s of [-1, 1]) this.solid(mid.x + side.x * s * (halfWidth + 0.3), giantBridgeDeck(0.5), mid.z + side.z * s * (halfWidth + 0.3), 0.5, 8, length, yaw);
  }

  // ---------- The trail ----------

  /** The path from the bridge to the lower cave mouth — earth below, trodden snow higher up — with lanterns and cairns along it, and a sign where it starts. */
  private buildTrail() {
    const line = [...GIANT_TRAIL, { x: CAVE[0].x, z: CAVE[0].z }, { x: CAVE[CAVE_LOWER_MOUTH].x, z: CAVE[CAVE_LOWER_MOUTH].z }];
    let walked = 0;
    let nextLantern = 30;
    let nextCairn = 75;
    let k = 0;
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i];
      const b = line[i + 1];
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      walked += len;
      const sx = (b.z - a.z) / len;
      const sz = -(b.x - a.x) / len;
      if (walked > nextLantern) {
        nextLantern += 58;
        const s = k++ % 2 ? 1 : -1;
        this.lantern(b.x + sx * s * (GIANT_WAY_HALF_WIDTH + 0.7), b.z + sz * s * (GIANT_WAY_HALF_WIDTH + 0.7));
      }
      if (walked > nextCairn) {
        nextCairn += 96;
        const s = k % 2 ? 1 : -1;
        const cx = b.x + sx * s * (GIANT_WAY_HALF_WIDTH + 1.6);
        const cz = b.z + sz * s * (GIANT_WAY_HALF_WIDTH + 1.6);
        const cy = sampleDrawnTerrainHeight(cx, cz);
        // A little pile of flat stones, each smaller than the one under it.
        for (let j = 0; j < 4; j++)
          this.box(this.m.stone, cx + (noise(cx, j) - 0.5) * 0.12, cy + 0.12 + j * 0.22, cz + (noise(cz, j) - 0.5) * 0.12, 0.8 - j * 0.16, 0.22, 0.7 - j * 0.14, noise(cx, cz, j) * 3);
      }
    }
    // A cart track from the Splifford–Blazington road down to the bridge, so the way is found from the road.
    const junction = GIANT_TRACK[1];
    // Earth below, trodden snow higher up — each worn into the ground at its edges, the one thinning into the other where the snow begins.
    const snowAt = (x: number, z: number) => smooth(0.3, 0.6, giantSnow(x, z));
    this.ribbon("giant-trail-earth", line, this.m.dirt, (x, z) => 1 - snowAt(x, z));
    this.ribbon("giant-trail-snow", line, this.m.snowPath, snowAt);
    this.ribbon("giant-track-earth", [GIANT_BRIDGE.east, junction], this.m.dirt, () => 1);
    this.lantern(junction.x - 3, junction.z + 3);

    // The sign at the bridge's west end: where this way goes.
    const start = GIANT_TRAIL[0];
    const next = GIANT_TRAIL[1];
    const yaw = Math.atan2(start.x - next.x, start.z - next.z); // facing back toward the bridge
    const sx = start.x + Math.cos(yaw) * 4.2 - Math.sin(yaw) * 2;
    const sz = start.z - Math.sin(yaw) * 4.2 - Math.cos(yaw) * 2;
    const sy = sampleDrawnTerrainHeight(sx, sz);
    const sign = new LitMaterial("giant-sign", this.scene);
    sign.diffuseTexture = createGateSignTexture(this.scene, "The Sleeping Giant", "Up to High Haven", 512, 128);
    sign.specularColor = Color3.Black();
    sign.emissiveColor = new Color3(0.1, 0.09, 0.07);
    this.noShadow.add(sign);
    for (const o of [-1.7, 1.7]) this.box(this.m.wood, sx + Math.cos(yaw) * o, sy + 1.5, sz - Math.sin(yaw) * o, 0.2, 3, 0.2, yaw);
    this.box(this.m.wood, sx, sy + 2.15, sz, 3.8, 1.1, 0.12, yaw);
    const plane = MeshBuilder.CreatePlane("giant-part", { width: 3.6, height: 0.9 }, this.scene);
    plane.position.set(sx + Math.sin(yaw) * 0.08, sy + 2.15, sz + Math.cos(yaw) * 0.08);
    plane.rotation.y = yaw + Math.PI;
    plane.bakeCurrentTransformIntoVertices();
    this.add(sign, plane);
  }

  // ---------- The great stair ----------

  /** From the upper cave mouth up to the shrine: stone steps between low walls, lanterns up both sides, a gate at the foot and at the head. */
  private buildStairs() {
    const [foot, head] = GIANT_STAIRS;
    const run = Math.hypot(head.x - foot.x, head.z - foot.z);
    const rise = head.h - foot.h;
    const yaw = Math.atan2(head.x - foot.x, head.z - foot.z);
    const dir = { x: Math.sin(yaw), z: Math.cos(yaw) };
    const side = { x: Math.cos(yaw), z: -Math.sin(yaw) };
    const steps = Math.ceil(rise / 0.34);
    const tread = run / steps;
    const width = 8.5;
    for (let i = 0; i < steps; i++) {
      const d = (i + 0.5) * tread;
      const top = foot.h + ((i + 1) * rise) / steps;
      // Each step a slab deep enough to bury its back under the next one.
      this.box(this.m.stone, foot.x + dir.x * d, top - 0.45, foot.z + dir.z * d, width, 0.9, tread + 0.5, yaw);
    }
    // The low walls, in lengths that climb with the steps; a lantern on every sixth.
    const lengths = Math.ceil(run / 3);
    for (let i = 0; i < lengths; i++) {
      const d = ((i + 0.5) * run) / lengths;
      const y = foot.h + (rise * (i + 0.5)) / lengths;
      const pitch = -Math.atan2(rise, run);
      for (const s of [-1, 1]) {
        const x = foot.x + dir.x * d + side.x * s * (width / 2 + 0.3);
        const z = foot.z + dir.z * d + side.z * s * (width / 2 + 0.3);
        this.box(this.m.stone, x, y + 0.35, z, 0.6, 1.3, Math.hypot(run, rise) / lengths + 0.2, yaw, pitch);
        if (i % 6 === 2) {
          this.box(this.m.stone, x, y + 1.5, z, 0.7, 1.6, 0.7, yaw);
          this.box(this.m.lamp, x, y + 2.55, z, 0.45, 0.5, 0.45, yaw);
          this.box(this.m.roof, x, y + 2.9, z, 0.85, 0.16, 0.85, yaw);
        }
      }
    }
    for (const s of [-1, 1])
      this.solid(foot.x + dir.x * (run / 2) + side.x * s * (width / 2 + 0.35), foot.h + rise / 2, foot.z + dir.z * (run / 2) + side.z * s * (width / 2 + 0.35), 0.7, rise + 6, run, yaw);
    // The gates: two red posts and two beams, the upper one swept wider.
    for (const [d, y] of [
      [2, foot.h + (rise * 2) / run],
      [run - 1.5, head.h],
    ]) {
      const x = foot.x + dir.x * d;
      const z = foot.z + dir.z * d;
      const post = width / 2 + 0.3;
      for (const s of [-1, 1]) this.cylinder(this.m.red, x + side.x * s * post, y + 3.2, z + side.z * s * post, 0.55, 6.4, 10);
      this.box(this.m.red, x, y + 5.3, z, post * 2 + 1.4, 0.45, 0.5, yaw);
      this.box(this.m.red, x, y + 6.5, z, post * 2 + 2.6, 0.5, 0.65, yaw);
      this.box(this.m.gold, x, y + 6.85, z, post * 2 + 3, 0.22, 0.85, yaw);
      this.box(this.m.gold, x, y + 5.9, z, 0.9, 0.75, 0.2, yaw);
    }
  }

  // ---------- The caves ----------

  /** The caves' centreline, every couple of metres, from just outside the lower mouth to just outside the upper one. */
  private caveLine(): { x: number; z: number; floor: number; w: number; h: number; along: number }[] {
    const out: { x: number; z: number; floor: number; w: number; h: number; along: number }[] = [];
    let along = 0;
    const lerp = (a: CaveNode, b: CaveNode, t: number) => {
      const e = t * t * (3 - 2 * t);
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, floor: a.floor + (b.floor - a.floor) * t, w: a.w + (b.w - a.w) * e, h: a.h + (b.h - a.h) * e };
    };
    for (let i = CAVE_LOWER_MOUTH - 1; i <= CAVE_UPPER_MOUTH; i++) {
      const a = CAVE[i];
      const b = CAVE[i + 1];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const n = Math.max(1, Math.round(len / 2.4));
      // Only the last few metres of the stretches outside the mouths.
      const from = i === CAVE_LOWER_MOUTH - 1 ? Math.max(0, 1 - 0.8 / len) : 0;
      const to = i === CAVE_UPPER_MOUTH ? Math.min(1, 0.8 / len) : 1;
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        if (t < from - 1e-6 || t > to + 1e-6 || (k === 0 && out.length > 0 && i > CAVE_LOWER_MOUTH - 1)) continue;
        const p = lerp(a, b, t);
        if (out.length) along += Math.hypot(p.x - out[out.length - 1].x, p.z - out[out.length - 1].z);
        out.push({ ...p, along });
      }
    }
    return out;
  }

  /**
   * The caves: the rock passage and its halls as one tube seen from inside
   * (its light baked in), invisible walls to keep people in it, a timbered
   * mouth at each end, torches along the passages and crystals in the halls.
   */
  private buildCaves() {
    const line = this.caveLine();
    const lights: CaveLight[] = [];
    const daylight = new Color3(0.95, 0.97, 1);
    const torch = new Color3(1, 0.62, 0.28);
    const green = new Color3(0.3, 1, 0.55);
    for (const index of [CAVE_LOWER_MOUTH, CAVE_UPPER_MOUTH]) lights.push({ x: CAVE[index].x, y: CAVE[index].floor + 2.5, z: CAVE[index].z, color: daylight, reach: 13 });

    const dirAt = (i: number) => {
      const a = line[Math.max(0, i - 1)];
      const b = line[Math.min(line.length - 1, i + 1)];
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      return { x: (b.x - a.x) / len, z: (b.z - a.z) / len };
    };

    // Torches along the passages (alternating walls); crystals wherever it opens into a hall.
    let nextTorch = 9;
    line.forEach((p, i) => {
      const d = dirAt(i);
      const side = { x: d.z, z: -d.x };
      if (p.w < 5.5 && p.along > nextTorch) {
        nextTorch = p.along + 17;
        const s = Math.round(p.along / 17) % 2 ? 1 : -1;
        const x = p.x + side.x * s * (p.w - 0.35);
        const z = p.z + side.z * s * (p.w - 0.35);
        this.box(this.m.wood, x, p.floor + 1.5, z, 0.12, 0.9, 0.12, 0, 0, s * 0.25);
        this.box(this.m.flame, x - side.x * s * 0.12, p.floor + 2.1, z - side.z * s * 0.12, 0.26, 0.42, 0.26);
        lights.push({ x, y: p.floor + 2.1, z, color: torch, reach: 9 });
      }
      if (p.w >= 7 && i % 3 === 0) {
        // A cluster of crystals growing from the floor near one wall (and sometimes one hanging from the roof).
        const s = i % 2 ? 1 : -1;
        const off = p.w * (0.45 + noise(p.x, p.z) * 0.4);
        const cx = p.x + side.x * s * off;
        const cz = p.z + side.z * s * off;
        const count = 3 + Math.floor(noise(p.z, p.x) * 3);
        for (let c = 0; c < count; c++) {
          const tall = 0.9 + noise(cx, c) * 1.9;
          const shard = MeshBuilder.CreateCylinder("giant-part", { diameterTop: 0, diameterBottom: 0.3 + noise(cz, c) * 0.35, height: tall, tessellation: 5 }, this.scene);
          shard.position.set(cx + (noise(c, cx) - 0.5) * 1.1, p.floor + tall / 2 - 0.1, cz + (noise(c, cz) - 0.5) * 1.1);
          shard.rotation.set((noise(cx, cz, c) - 0.5) * 0.7, noise(c, 3) * 6, (noise(cz, cx, c) - 0.5) * 0.7);
          shard.bakeCurrentTransformIntoVertices();
          this.add(this.m.crystal, shard);
        }
        lights.push({ x: cx, y: p.floor + 1.2, z: cz, color: green, reach: 11 });
      }
    });

    // The tube: at each point of the line a ring — the floor's two edges, then an arch over from one to the other, roughened.
    const ARCH = 9;
    const positions: number[] = [];
    const uvs: number[] = [];
    const colors: number[] = [];
    const ringSize = ARCH + 2;
    line.forEach((p, i) => {
      const d = dirAt(i);
      const side = { x: d.z, z: -d.x };
      const ring: [number, number][] = [
        [-p.w, 0],
        [p.w, 0],
      ];
      for (let k = 1; k < ARCH; k++) {
        const a = (k / ARCH) * Math.PI;
        const rough = 1 + (noise(i * 0.7, k * 1.3) - 0.5) * 0.22;
        ring.push([Math.cos(a) * p.w * rough, Math.sin(a) * p.h * rough]);
      }
      ring.push([-p.w, 0]); // closing the arch back at the first edge (its own vertex, for the texture's seam)
      ring.forEach(([lx, ly], k) => {
        const x = p.x + side.x * lx;
        const y = p.floor + ly;
        const z = p.z + side.z * lx;
        positions.push(x, y, z);
        uvs.push(p.along / 3.2, (k / (ringSize - 1)) * Math.max(4, (p.w * 2 + p.h * 2) / 3.2));
        // The light that reaches this bit of rock: a faint ambient, plus each lamp's glow falling off with distance.
        let r = 0.1;
        let g = 0.1;
        let b = 0.115;
        for (const light of lights) {
          const dist = Math.hypot(x - light.x, y - light.y, z - light.z);
          if (dist > light.reach * 2.4) continue;
          const f = 1 / (1 + (dist / (light.reach * 0.45)) ** 2);
          r += light.color.r * f;
          g += light.color.g * f;
          b += light.color.b * f;
        }
        const shade = k <= 1 || k === ringSize - 1 ? 0.85 : 1; // the floor a touch darker
        colors.push(Math.min(1.25, r) * shade, Math.min(1.25, g) * shade, Math.min(1.25, b) * shade, 1);
      });
    });
    const indices: number[] = [];
    for (let i = 0; i < line.length - 1; i++) {
      for (let k = 0; k < ringSize - 1; k++) {
        const a = i * ringSize + k;
        const b = (i + 1) * ringSize + k;
        indices.push(a, b, b + 1, a, b + 1, a + 1);
      }
    }
    // Seen from inside: if the first face looks outward, turn them all round.
    const normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);
    if (normals[1] < 0) {
      for (let i = 0; i < indices.length; i += 3) [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
    }
    const tube = new Mesh("giant-cave", this.scene);
    const data = new VertexData();
    data.positions = positions;
    data.indices = indices;
    data.uvs = uvs;
    data.colors = colors;
    data.applyToMesh(tube);
    const rock = new LitMaterial("giant-cave-rock", this.scene);
    const stoneTexture = new Texture(textureSetFile("rock_wall_09", "rock_wall_09_diff_1k.jpg"), this.scene);
    rock.diffuseTexture = stoneTexture;
    rock.diffuseColor = new Color3(1.9, 1.95, 2.05);
    rock.emissiveColor = Color3.White(); // unlit: the texture times the light baked into the rock (its vertex colours)
    rock.disableLighting = true;
    rock.specularColor = Color3.Black();
    tube.material = rock;
    tube.isPickable = false;
    tube.freezeWorldMatrix();
    tube.addLODLevel(DRAW_DISTANCE, null);
    caveMesh = tube;

    // The road through: worn paving down the middle of the passages and across the halls, from mouth to mouth — and on, outside,
    // to the foot of the great stair, so the way to the shrine is one unbroken road.
    const floorAt = (x: number, z: number) => caveAt(x, z)?.floor ?? sampleDrawnTerrainHeight(x, z);
    for (let i = 0; i < line.length - 1; i++)
      this.strip(
        () => this.m.cavePaving,
        line[i],
        line[i + 1],
        4,
        (x, z) => floorAt(x, z) + 0.02,
      );
    const upper = CAVE[CAVE_UPPER_MOUTH];
    const stairFoot = GIANT_STAIRS[0];
    this.strip(() => this.m.paving, upper, stairFoot, 8.5);

    // Walls nobody walks through: a strip along each side of the floor.
    const wallPositions: number[] = [];
    const wallIndices: number[] = [];
    line.forEach((p, i) => {
      const d = dirAt(i);
      const side = { x: d.z, z: -d.x };
      for (const s of [-1, 1]) {
        const x = p.x + side.x * s * (p.w - 0.15);
        const z = p.z + side.z * s * (p.w - 0.15);
        wallPositions.push(x, p.floor - 1, z, x, p.floor + 3.5, z);
      }
      if (i < line.length - 1) {
        const v = i * 4;
        // Both ways round, so it stops people whichever way its faces look.
        for (const o of [0, 2]) wallIndices.push(v + o, v + o + 4, v + o + 5, v + o, v + o + 5, v + o + 1, v + o, v + o + 5, v + o + 4, v + o, v + o + 1, v + o + 5);
      }
    });
    const walls = new Mesh("building-giant-cave-walls", this.scene);
    const wallData = new VertexData();
    wallData.positions = wallPositions;
    wallData.indices = wallIndices;
    wallData.applyToMesh(walls);
    walls.isVisible = false;
    walls.isPickable = false;
    walls.checkCollisions = true;
    walls.freezeWorldMatrix();

    // The mouths: rough stone jambs, a great lintel, and timbers shoring them up.
    for (const index of [CAVE_LOWER_MOUTH, CAVE_UPPER_MOUTH]) {
      const node = CAVE[index];
      const other = CAVE[index === CAVE_LOWER_MOUTH ? index - 1 : index + 1]; // the point outside
      const yaw = Math.atan2(other.x - node.x, other.z - node.z); // looking out
      const side = { x: Math.cos(yaw), z: -Math.sin(yaw) };
      const out = { x: Math.sin(yaw), z: Math.cos(yaw) };
      const x0 = node.x + out.x * 1.2;
      const z0 = node.z + out.z * 1.2;
      for (const s of [-1, 1]) {
        const x = x0 + side.x * s * (node.w + 1.6);
        const z = z0 + side.z * s * (node.w + 1.6);
        this.box(this.m.rock, x, node.floor + 3.2, z, 3.2, 8.4, 3.4, yaw + s * 0.12, 0, s * -0.06);
        this.box(this.m.rock, x + side.x * s * 2.2, node.floor + 1.6, z + side.z * s * 2.2, 3, 4.6, 3.6, yaw - s * 0.3);
        this.box(this.m.wood, x0 + side.x * s * (node.w + 0.05), node.floor + node.h / 2, z0 + side.z * s * (node.w + 0.05), 0.45, node.h + 0.3, 0.45, yaw);
      }
      this.box(this.m.rock, x0, node.floor + node.h + 2.3, z0, node.w * 2 + 8.5, 3.4, 3.8, yaw, 0, 0.03);
      // Behind that face, the mouth is walled and roofed in rough stone for its first few metres under the mountain — the
      // ground is opened there for the way in, and this is what closes the opening round the passage.
      const ix = node.x - out.x * 4.2;
      const iz = node.z - out.z * 4.2;
      for (const s of [-1, 1]) this.box(this.m.rock, ix + side.x * s * (node.w + 2.9), node.floor + (node.h + 6) / 2 - 1, iz + side.z * s * (node.w + 2.9), 5.6, node.h + 6, 12.5, yaw);
      this.box(this.m.rock, ix, node.floor + node.h + 2.6, iz, node.w * 2 + 11.4, 4.6, 12.5, yaw);
      this.box(this.m.wood, x0, node.floor + node.h + 0.35, z0, node.w * 2 + 1.2, 0.5, 0.5, yaw);
      // A torch either side of the way in.
      for (const s of [-1, 1]) {
        const x = x0 + out.x * 1.9 + side.x * s * (node.w + 0.3);
        const z = z0 + out.z * 1.9 + side.z * s * (node.w + 0.3);
        this.box(this.m.wood, x, node.floor + 1.1, z, 0.14, 2.2, 0.14);
        this.box(this.m.flame, x, node.floor + 2.4, z, 0.3, 0.46, 0.3);
      }
    }
  }

  // ---------- The shrine and the Hotbox ----------

  /**
   * The shrine: paved ground on the giant's chest and the old round stepped dais — and over the altar, built round it and far
   * bigger than the shrine ever was, the Hotbox: an abandoned church of dark stone, a long nave under a steep slate roof, buttressed
   * down both sides, a great tower at its front with a spire, and in the tower's foot a gate twice the height of a house, shut and
   * barred. Its windows are black or boarded, rubble lies against its walls, the fire-bowls and lanterns round it are long cold —
   * and a dim green light seeps out under the gate and through the broken rose window above it. Nobody gets in (it's solid).
   */
  private buildShrine() {
    const { x: cx, z: cz, h: y } = SHRINE;
    const head = GIANT_STAIRS[1];
    const yaw = Math.atan2(head.x - cx, head.z - cz); // toward the head of the stair: the gate faces it
    const at = (angle: number, r: number) => ({ x: cx + Math.sin(yaw + angle) * r, z: cz + Math.cos(yaw + angle) * r });
    /** `side` metres to the right of the church's long axis, `fwd` toward its gate. */
    const loc = (side: number, fwd: number) => ({ x: cx + Math.sin(yaw) * fwd + Math.cos(yaw) * side, z: cz + Math.cos(yaw) * fwd - Math.sin(yaw) * side });
    const block = (material: Material, side: number, fwd: number, bottom: number, w: number, h: number, d: number, roll = 0, pitch = 0) => {
      const p = loc(side, fwd);
      return this.box(material, p.x, y + bottom + h / 2, p.z, w, h, d, yaw, pitch, roll);
    };
    /** A round thing set in a wall, facing forward (a rose window). */
    const disc = (material: Material, side: number, fwd: number, height: number, diameter: number, thickness: number, tessellation = 16) => {
      const m = MeshBuilder.CreateCylinder("giant-part", { diameter, height: thickness, tessellation }, this.scene);
      const p = loc(side, fwd);
      m.position.set(p.x, y + height, p.z);
      m.rotation.set(Math.PI / 2, yaw, 0);
      m.bakeCurrentTransformIntoVertices();
      return this.add(material, m);
    };

    const paving = MeshBuilder.CreateDisc("giant-part", { radius: 24, tessellation: 40 }, this.scene);
    paving.rotation.x = Math.PI / 2;
    paving.position.set(cx, y + 0.06, cz);
    paving.bakeCurrentTransformIntoVertices();
    this.add(this.m.paving, paving);
    // The old dais: three round steps (the church stands on it; its edges show either side).
    this.cylinder(this.m.stone, cx, y + 0.2, cz, 21, 0.4, 24);
    this.cylinder(this.m.stone, cx, y + 0.6, cz, 19.4, 0.4, 24);
    this.cylinder(this.m.stone, cx, y + 1, cz, 17.8, 0.4, 24);

    // ----- The nave: 16 m wide, 28 long, walls 18 high, under a steep roof -----
    const naveBack = -16;
    const naveFront = 12;
    const naveLen = naveFront - naveBack;
    const naveMid = (naveBack + naveFront) / 2;
    const wallH = 18;
    const halfW = 8;
    block(this.m.stone, 0, naveMid, -0.6, halfW * 2, wallH + 0.6, naveLen);
    // A plinth of rougher stone round its foot, and a cornice under the eaves.
    block(this.m.rock, 0, naveMid, -0.6, halfW * 2 + 0.7, 2.2, naveLen + 0.7);
    block(this.m.rock, 0, naveMid, wallH - 0.5, halfW * 2 + 0.8, 0.6, naveLen + 0.6);
    // The gable volume (a square turned 45°, its top half the roof's shape), and the slate roof laid over it, overhanging.
    const ridge = halfW + 0.4;
    block(this.m.stone, 0, naveMid, wallH - (ridge * Math.SQRT2) / 2, ridge * Math.SQRT2, ridge * Math.SQRT2, naveLen, Math.PI / 4);
    const eave = halfW + 1.4;
    for (const s of [-1, 1]) block(this.m.slate, (s * eave) / 2, naveMid, wallH + ridge - eave / 2 + 0.05, eave * Math.SQRT2 + 0.6, 0.5, naveLen + 1.6, -s * (Math.PI / 4));
    // The ridge: a line of iron, a cross at the back end (bent, half fallen over).
    block(this.m.iron, 0, naveMid, wallH + halfW + 1.2, 0.35, 0.35, naveLen + 1.6);
    block(this.m.iron, 0, naveBack - 0.2, wallH + halfW + 1.2, 0.3, 4.2, 0.3, 0.35);
    block(this.m.iron, 0.55, naveBack - 0.2, wallH + halfW + 3.5, 2.2, 0.28, 0.28, 0.35);

    // Buttresses down both sides, stepping in as they rise; between them tall, narrow windows — black, or boarded up.
    for (const s of [-1, 1]) {
      for (const f of [-14.5, -8.5, -2.5, 3.5, 9.5]) {
        block(this.m.stone, s * (halfW + 0.9), f, -0.6, 1.8, 9.6, 1.7);
        block(this.m.stone, s * (halfW + 0.6), f, 9, 1.2, 6.5, 1.5);
        block(this.m.rock, s * (halfW + 0.85), f, 8.8, 2, 0.45, 1.9, 0, 0);
        block(this.m.rock, s * (halfW + 0.55), f, 15.3, 1.4, 0.4, 1.7);
      }
      for (const [i, f] of [-11.5, -5.5, 0.5, 6.5].entries()) {
        block(this.m.rock, s * (halfW + 0.02), f, 5.2, 0.2, 9.4, 2.2); // the frame
        block(this.m.iron, s * (halfW + 0.08), f, 5.6, 0.2, 8.4, 1.5); // the dark inside
        block(this.m.rock, s * (halfW + 0.04), f, 14.2, 0.24, 1.3, 1.2, 0, 0); // a pointed head, roughly
        if ((i + (s > 0 ? 1 : 0)) % 2 === 0) {
          // Boarded up: planks across, at odd angles.
          for (const [k, h] of [6.6, 8.3, 10.4, 12.2].entries()) block(this.m.wood, s * (halfW + 0.22), f, h, 0.14, 0.32, 2.3, ((k % 2) - 0.5) * 0.3);
        }
      }
    }

    // ----- The tower: over the gate, 9 m square, 40 high, a belfry and a spire -----
    const towerFwd = 16.5;
    const towerW = 9.5;
    const towerH = 40;
    block(this.m.stone, 0, towerFwd, -0.6, towerW, towerH + 0.6, towerW);
    block(this.m.rock, 0, towerFwd, -0.6, towerW + 0.8, 2.6, towerW + 0.8);
    for (const h of [14, 26]) block(this.m.rock, 0, towerFwd, h, towerW + 0.6, 0.55, towerW + 0.6); // string-courses
    // Corner buttresses up the tower.
    for (const sx of [-1, 1]) for (const sf of [-1, 1]) block(this.m.stone, sx * (towerW / 2 + 0.3), towerFwd + sf * (towerW / 2 + 0.3), -0.6, 1.4, 30, 1.4);
    // The belfry: open arches each side (black), a cornice, corner pinnacles, the spire.
    for (const [side, fwd, w, d] of [
      [0, towerFwd + towerW / 2 + 0.02, 2.4, 0.2],
      [0, towerFwd - towerW / 2 - 0.02, 2.4, 0.2],
      [towerW / 2 + 0.02, towerFwd, 0.2, 2.4],
      [-towerW / 2 - 0.02, towerFwd, 0.2, 2.4],
    ] as const) {
      for (const o of [-1.7, 1.7]) {
        const sideways = d > 1 ? 0 : o;
        const along = d > 1 ? o : 0;
        block(this.m.iron, side + sideways, fwd + along, 31, w, 6, d);
      }
    }
    block(this.m.rock, 0, towerFwd, towerH - 0.4, towerW + 1, 0.8, towerW + 1);
    const top = loc(0, towerFwd);
    this.cylinder(this.m.slate, top.x, y + towerH + 9, top.z, towerW * 1.18, 18, 8, 0.15);
    this.cylinder(this.m.iron, top.x, y + towerH + 19, top.z, 0.25, 3, 6);
    for (const sx of [-1, 1]) {
      for (const sf of [-1, 1]) {
        const p = loc(sx * (towerW / 2), towerFwd + sf * (towerW / 2));
        this.cylinder(this.m.stone, p.x, y + towerH + 1.2, p.z, 1.3, 2.4, 6);
        this.cylinder(this.m.slate, p.x, y + towerH + 4.4, p.z, 1.4, 4, 6, 0.05);
      }
    }

    // ----- The gate: in the tower's front, 7 m wide and 12 high, shut, barred with iron -----
    const face = towerFwd + towerW / 2;
    const gateW = 7;
    const gateH = 11;
    // A deep stone surround stepping out in three orders, and a pointed head over it.
    for (const [k, grow] of [0, 1.1, 2.2].entries()) {
      const half = gateW / 2 + 0.5 + grow;
      const fwd = face + 0.25 + k * 0.25;
      for (const sx of [-1, 1]) {
        block(this.m.rock, sx * half, fwd, 0, 1, gateH + 0.4, 0.6);
        block(this.m.rock, (sx * half) / 2, fwd, gateH + 0.4 + half / 2 - 0.5, half * Math.SQRT2 + 0.8, 1, 0.6, -sx * (Math.PI / 4));
      }
    }
    // The leaves: dark oak, planked, a pointed head (a square turned 45°).
    block(this.m.wood, 0, face + 0.1, 0, gateW, gateH, 0.5);
    block(this.m.wood, 0, face + 0.1, gateH - (gateW / 2) * Math.SQRT1_2, (gateW / 2) * Math.SQRT2, (gateW / 2) * Math.SQRT2, 0.5, Math.PI / 4);
    block(this.m.iron, 0, face + 0.4, 0, 0.18, gateH + 1.6, 0.12); // where the two leaves meet
    // Iron straps across both leaves, studs along them, two great rings — and the bar, a beam of iron across the whole gate.
    for (const h of [1.6, 4.4, 7.2, 9.6]) {
      block(this.m.iron, 0, face + 0.4, h, gateW - 0.3, 0.28, 0.12);
      for (let i = -3; i <= 3; i++) if (i !== 0) block(this.m.iron, i * 0.95, face + 0.48, h + 0.05, 0.16, 0.16, 0.12);
    }
    for (const sx of [-1, 1]) {
      const p = loc(sx * 0.9, face + 0.62);
      const ring = MeshBuilder.CreateTorus("giant-part", { diameter: 1.1, thickness: 0.14, tessellation: 14 }, this.scene);
      ring.position.set(p.x, y + 5.1, p.z);
      ring.rotation.set(Math.PI / 2, yaw, 0);
      ring.bakeCurrentTransformIntoVertices();
      this.add(this.m.iron, ring);
    }
    block(this.m.iron, 0, face + 0.75, 5.7, gateW + 3.4, 0.55, 0.45);
    for (const sx of [-1, 1]) block(this.m.iron, sx * (gateW / 2 + 1.2), face + 0.7, 5.3, 0.7, 1.3, 0.6); // its brackets
    // The light under the gate — a thin line of green, the only sign of anything inside.
    block(this.m.glow, 0, face + 0.38, 0.02, gateW - 0.4, 0.09, 0.05);
    // The rose window above it: a stone ring, its tracery mostly broken out, the same dim green behind.
    disc(this.m.rock, 0, face + 0.15, 19, 5.4, 0.5, 20);
    disc(this.m.glow, 0, face + 0.32, 19, 4.4, 0.2, 20);
    for (let i = 0; i < 3; i++) block(this.m.iron, 0, face + 0.5, 19 - 2.2, 0.16, 4.4, 0.1, (i * Math.PI) / 3);

    // Rubble along its walls: fallen stones, a broken-off pinnacle.
    for (let i = 0; i < 16; i++) {
      const r = noise(i, 3.3);
      const s = i % 2 === 0 ? 1 : -1;
      const f = naveBack + 1 + noise(i, 8.1) * (naveLen + 3);
      const side = s * (halfW + 2.3 + r * 2.4);
      const size = 0.4 + noise(i, 1.7) * 0.9;
      const p = loc(side, f);
      this.box(this.m.rock, p.x, y + size * 0.35, p.z, size * 1.3, size * 0.7, size, yaw + r * 3, noise(i, 5.2) * 0.4, 0);
    }
    {
      const p = loc(-6.5, face + 4.2);
      this.box(this.m.stone, p.x, y + 0.45, p.z, 1.3, 0.9, 2.6, yaw + 0.9, 0, 0.12);
      this.box(this.m.slate, p.x + 0.9, y + 0.5, p.z - 0.6, 1.2, 1, 1.2, yaw + 0.3, 0.6, 0.3);
    }

    // The cold fire-bowls round it, and a dark stone lantern either side of the way in from the stair.
    for (let i = 0; i < 4; i++) {
      const p = at((i / 4) * Math.PI * 2 + Math.PI / 4, 18.5);
      this.cylinder(this.m.stone, p.x, y + 0.7, p.z, 0.7, 1.4, 8);
      this.cylinder(this.m.iron, p.x, y + 1.6, p.z, 1.7, 0.5, 10, 0.9);
      this.solid(p.x, y + 1.5, p.z, 1.4, 3, 1.4);
    }
    for (const s of [-1, 1]) {
      const p = loc(s * 7.5, 25);
      this.box(this.m.stone, p.x, y + 0.9, p.z, 0.9, 1.8, 0.9, yaw);
      this.box(this.m.iron, p.x, y + 2.15, p.z, 0.7, 0.7, 0.7, yaw);
      this.box(this.m.slate, p.x, y + 2.65, p.z, 1.3, 0.25, 1.3, yaw);
    }

    // Solid: the nave (and its buttresses), the tower and the gate's surround.
    const nave = loc(0, naveMid);
    this.solid(nave.x, y + 10, nave.z, halfW * 2 + 3.6, 22, naveLen + 0.4, yaw);
    const tower = loc(0, towerFwd);
    this.solid(tower.x, y + 10, tower.z, towerW + 3, 22, towerW + 2.4, yaw);
  }

  // ---------- Merging ----------

  /** One mesh per material for what's been built since the last flush: not drawn beyond `drawDistance`; `shadows`: it casts them. */
  private flush(name: string, drawDistance: number, shadows = false) {
    let i = 0;
    for (const [material, meshes] of this.parts) {
      for (const m of meshes) {
        for (const kind of m.getVerticesDataKinds()) {
          if (kind !== VertexBuffer.PositionKind && kind !== VertexBuffer.NormalKind && kind !== VertexBuffer.UVKind) m.removeVerticesData(kind);
        }
        if (!m.isVerticesDataPresent(VertexBuffer.UVKind)) m.setVerticesData(VertexBuffer.UVKind, new Float32Array(m.getTotalVertices() * 2));
      }
      const merged = meshes.length === 1 ? meshes[0] : Mesh.MergeMeshes(meshes, true, true, undefined, false, false);
      if (!merged) continue;
      merged.name = `${name}-${i++}`;
      merged.material = material;
      const tile = this.tiled.get(material);
      if (tile) applyWorldScaledUV(merged, tile);
      merged.isPickable = false;
      merged.receiveShadows = true;
      merged.freezeWorldMatrix();
      merged.addLODLevel(drawDistance, null);
      if (shadows && !this.noShadow.has(material)) this.shadows?.addShadowCaster(merged);
      // (Its CPU copy dropped in GameEngine.releaseGeometryCopies.)
      merged.metadata = { ...(merged.metadata ?? {}), dropCopy: true };
    }
    this.parts.clear();
  }
}
