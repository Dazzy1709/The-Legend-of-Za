// src/babylon/world/RiverBuilder.ts
// The water of Splifford's river and harbour (content/world/geography.ts),
// the moat, and the Long Lake, the lagoon and its channel (lagoon.ts):
// a ribbon following the river's course, sitting on the water level the
// terrain carved the bed to, and a round basin for the harbour. The
// texture drifts downstream so the river visibly flows.

import { BROOK_DEPTH, BROOK_HALF_WIDTH, BROOK_LINE, PONDS } from "../../content/world/geography";
import { Color3, Mesh, MeshBuilder, Scene, StandardMaterial, Texture, VertexData } from "@babylonjs/core";
import {
  HARBOR_CENTER,
  HARBOR_RADIUS,
  MOAT_INNER,
  MOAT_LEVEL,
  MOAT_OUTER,
  RIVER_DRAW_RADIUS,
  RIVER_HALF_WIDTH,
  RIVER_LINE,
  SPLIFFORD_CENTER,
} from "../../content/world/geography";
import { COAST_MAX, COAST_RADIUS, HARBOR_LEVEL, LAKE_LEVEL, brookCut, brookLevel, coastAt, riverLevelAt, sampleTerrainHeight } from "./TerrainBuilder";
import { LAGOON_BOUNDS, lagoonWaterDistance, lakeShoreDistance } from "../../content/world/lagoon";
import { createWaterTexture } from "./TextureFactory";

/** The water surface sits this far under the carved water level, so the bank's edge always shows above it. */
const SURFACE_DROP = 0.22;
/** The ribbon reaches a little past the water's edge, under the bank, so no gap shows. */
const EDGE_OVERLAP = 1.6;
/** (The river's: its banks wander in and out, up to this much past its usual width.) */
const RIBBON_OVERLAP = 6.5;
/** Metres of river one repeat of the water texture covers. */
const TEXTURE_LENGTH = 14;
const FLOW_SPEED = 0.06; // texture repeats per second, downstream

export class RiverBuilder {
  private texture: Texture;

  constructor(scene: Scene) {
    const material = new StandardMaterial("riverMat", scene);
    this.texture = createWaterTexture(scene);
    this.texture.uScale = 1;
    this.texture.vScale = 1;
    material.diffuseTexture = this.texture;
    material.specularColor = new Color3(0.2, 0.22, 0.24); // (a softer glint: the sun off it bloomed into a glare with the effects on)
    material.specularPower = 48;
    material.alpha = 0.84;
    material.backFaceCulling = false;
    // (The sea, the lake and the lagoon: a clear blue-green over deeper water, lit a little of itself so it's never a black sheet.)
    material.diffuseColor = new Color3(0.62, 0.86, 0.92);
    material.emissiveColor = new Color3(0.02, 0.08, 0.11);

    // The river's clearer: green over its stones, its bed showing through.
    const clear = material.clone("riverClearMat");
    this.shareWater(clear);
    clear.alpha = 0.6;
    clear.diffuseColor = new Color3(0.72, 1, 0.86);
    clear.emissiveColor = new Color3(0.04, 0.15, 0.12);
    this.buildRibbon(scene, clear);
    this.buildBrook(scene, clear);
    for (const p of PONDS) {
      // (Its water as high as the lowest of its banks, a hand under.)
      let level = Infinity;
      for (let k = 0; k < 24; k++) level = Math.min(level, sampleTerrainHeight(p.x + Math.sin((k / 24) * Math.PI * 2) * p.r, p.z + Math.cos((k / 24) * Math.PI * 2) * p.r));
      const pond = MeshBuilder.CreateDisc(`pond-water`, { radius: p.r + 1.5, tessellation: 36 }, scene);
      pond.rotation.x = Math.PI / 2;
      pond.position.set(p.x, level - 0.12, p.z);
      pond.material = clear;
      pond.isPickable = false;
      pond.freezeWorldMatrix();
    }

    if (HARBOR_RADIUS > 0) {
      const harbor = MeshBuilder.CreateDisc("harbor-water", { radius: HARBOR_RADIUS + EDGE_OVERLAP, tessellation: 40 }, scene);
      harbor.rotation.x = Math.PI / 2;
      harbor.position.set(HARBOR_CENTER.x, HARBOR_LEVEL - SURFACE_DROP + 0.01, HARBOR_CENTER.z);
      harbor.material = material;
      harbor.isPickable = false;
      harbor.freezeWorldMatrix();
    }

    this.buildMoat(scene, material);
    this.buildLagoon(scene, material);
    this.buildSea(scene, material);
  }

  /**
   * The sea round the island, at the lake's level (the lagoon's channel opens into it): along the coast, square cells wherever the
   * ground lies under it (not the lagoon's — that's drawn already); past the end of the land, one plain ring out to the horizon, drawn
   * solid (nothing under it to see through to — and cheaper so, filling half the view out there).
   */
  private buildSea(scene: Scene, material: StandardMaterial) {
    const cell = 24;
    const y = LAKE_LEVEL - SURFACE_DROP;
    const inner = COAST_RADIUS - 180;
    const outer = COAST_MAX + 200;
    /** How far out the cells go toward (x, z): the open sea's ring takes over from there (following the coast round). */
    const reach = (x: number, z: number) => coastAt(x, z) + 200;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let x = -outer; x < outer; x += cell) {
      for (let z = -outer; z < outer; z += cell) {
        const cx = x + cell / 2;
        const cz = z + cell / 2;
        const d = Math.hypot(cx, cz);
        if (d < inner || d > reach(cx, cz) + cell) continue;
        if (d < coastAt(cx, cz) - 140 || lagoonWaterDistance(cx, cz) <= 14) continue;
        // (Under the sea anywhere in the cell — its corners and middle — else it's land.)
        const low = Math.min(sampleTerrainHeight(cx, cz), sampleTerrainHeight(x, z), sampleTerrainHeight(x + cell, z), sampleTerrainHeight(x, z + cell), sampleTerrainHeight(x + cell, z + cell));
        if (low > LAKE_LEVEL) continue;
        const v = positions.length / 3;
        for (const [px, pz] of [
          [x, z],
          [x + cell, z],
          [x, z + cell],
          [x + cell, z + cell],
        ]) {
          positions.push(px, y, pz);
          uvs.push(px / TEXTURE_LENGTH, pz / TEXTURE_LENGTH);
        }
        indices.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
      }
    }
    this.flatWater(scene, "sea-water", material, positions, uvs, indices);

    // The open sea: a ring from the cells' outer edge (a little under them, no seam) out to the horizon.
    const far = 14000;
    const ring: number[] = [];
    const ringUvs: number[] = [];
    const ringIdx: number[] = [];
    const segments = 256; // (enough that its inner edge follows the headlands' shores)
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      for (const r of [reach(Math.sin(a), Math.cos(a)) - cell, far]) {
        const px = Math.sin(a) * r;
        const pz = Math.cos(a) * r;
        ring.push(px, y - 0.04, pz);
        ringUvs.push(px / TEXTURE_LENGTH, pz / TEXTURE_LENGTH);
      }
      if (i < segments) {
        const v = i * 2;
        ringIdx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
      }
    }
    const open = material.clone("seaMat");
    this.shareWater(open);
    open.alpha = 1;
    open.backFaceCulling = false;
    this.flatWater(scene, "sea-open", open, ring, ringUvs, ringIdx);
  }

  /**
   * The Long Lake, Hashenza's lagoon and the channel (content/world/lagoon):
   * one flat sheet of water in square cells, wherever the water reaches (and
   * a little under the shore, so no gap shows at its edge).
   */
  private buildLagoon(scene: Scene, material: StandardMaterial) {
    const cell = 16;
    const y = LAKE_LEVEL - SURFACE_DROP;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const { minX, maxX, minZ, maxZ } = LAGOON_BOUNDS;
    for (let x = minX; x < maxX; x += cell) {
      for (let z = minZ; z < maxZ; z += cell) {
        if (lagoonWaterDistance(x + cell / 2, z + cell / 2) > 14) continue;
        const v = positions.length / 3;
        for (const [px, pz] of [
          [x, z],
          [x + cell, z],
          [x, z + cell],
          [x + cell, z + cell],
        ]) {
          positions.push(px, y, pz);
          uvs.push(px / TEXTURE_LENGTH, pz / TEXTURE_LENGTH);
        }
        indices.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
      }
    }
    this.flatWater(scene, "lagoon-water", material, positions, uvs, indices);
  }

  private flatWater(scene: Scene, name: string, material: StandardMaterial, positions: number[], uvs: number[], indices: number[]) {
    const data = new VertexData();
    data.positions = positions;
    data.indices = indices;
    data.uvs = uvs;
    data.normals = positions.map((_, i) => (i % 3 === 1 ? 1 : 0));
    const mesh = new Mesh(name, scene);
    data.applyToMesh(mesh);
    mesh.material = material;
    mesh.isPickable = false;
    mesh.freezeWorldMatrix();
    mesh.doNotSyncBoundingInfo = true;
  }

  /** Kushtar's moat: one flat ring of water round the wall, reaching a little under both banks. */
  private buildMoat(scene: Scene, material: StandardMaterial) {
    const segments = 160;
    const inner = MOAT_INNER - EDGE_OVERLAP;
    const outer = MOAT_OUTER + EDGE_OVERLAP;
    const y = MOAT_LEVEL - SURFACE_DROP;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      for (const r of [inner, outer]) {
        const x = Math.sin(a) * r;
        const z = Math.cos(a) * r;
        positions.push(x, y, z);
        uvs.push(x / TEXTURE_LENGTH, z / TEXTURE_LENGTH);
      }
      if (i < segments) {
        const v = i * 2;
        indices.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
      }
    }
    const data = new VertexData();
    data.positions = positions;
    data.indices = indices;
    data.uvs = uvs;
    data.normals = positions.map((_, i) => (i % 3 === 1 ? 1 : 0));
    const mesh = new Mesh("moat-water", scene);
    data.applyToMesh(mesh);
    mesh.material = material;
    mesh.isPickable = false;
    mesh.freezeWorldMatrix();
  }

  /** The brook: a narrow ribbon of water down in its channel (TerrainBuilder.brookCut), its surface a little under the lower bank; broken where it runs under a road. */
  private buildBrook(scene: Scene, material: StandardMaterial) {
    const n = BROOK_LINE.length;
    const level = BROOK_LINE.map((_, i) => brookLevel(i) - 0.05);
    const kept = BROOK_LINE.map((p, i) => brookCut(p.x, p.z) > BROOK_DEPTH * 0.3 && sampleTerrainHeight(p.x, p.z) < level[i] - 0.15 && !PONDS.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < q.r + 1) && level[i] > LAKE_LEVEL + 0.3);
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    let along = 0;
    let lastKept = -2;
    for (let i = 0; i < n; i++) {
      const p = BROOK_LINE[i];
      if (i) along += Math.hypot(p.x - BROOK_LINE[i - 1].x, p.z - BROOK_LINE[i - 1].z);
      if (!kept[i]) continue;
      const prev = BROOK_LINE[Math.max(0, i - 1)];
      const next = BROOK_LINE[Math.min(n - 1, i + 1)];
      const len = Math.hypot(next.x - prev.x, next.z - prev.z) || 1;
      const nx = -(next.z - prev.z) / len;
      const nz = (next.x - prev.x) / len;
      const half = BROOK_HALF_WIDTH + 0.45;
      const row = positions.length / 6;
      positions.push(p.x + nx * half, level[i], p.z + nz * half, p.x - nx * half, level[i], p.z - nz * half);
      uvs.push(along / TEXTURE_LENGTH, 0, along / TEXTURE_LENGTH, 0.25);
      if (lastKept === i - 1 && row > 0) {
        const a = (row - 1) * 2;
        indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
      lastKept = i;
    }
    if (!indices.length) return;
    const data = new VertexData();
    data.positions = positions;
    data.indices = indices;
    data.uvs = uvs;
    data.normals = positions.map((_, i) => (i % 3 === 1 ? 1 : 0));
    const mesh = new Mesh("brook-water", scene);
    data.applyToMesh(mesh);
    mesh.material = material;
    mesh.isPickable = false;
    mesh.freezeWorldMatrix();
  }

  private buildRibbon(scene: Scene, material: StandardMaterial) {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    let along = 0;
    let rows = 0;
    for (let i = 0; i < RIVER_LINE.length; i++) {
      const p = RIVER_LINE[i];
      if (Math.hypot(p.x - SPLIFFORD_CENTER.x, p.z - SPLIFFORD_CENTER.z) > RIVER_DRAW_RADIUS) continue;
      if (lakeShoreDistance(p.x, p.z) < -6) continue; // out in the lake its own water takes over
      const prev = RIVER_LINE[Math.max(0, i - 1)];
      const next = RIVER_LINE[Math.min(RIVER_LINE.length - 1, i + 1)];
      const dx = next.x - prev.x;
      const dz = next.z - prev.z;
      const len = Math.hypot(dx, dz) || 1;
      // Perpendicular to the flow.
      const nx = -dz / len;
      const nz = dx / len;
      const half = RIVER_HALF_WIDTH + RIBBON_OVERLAP;
      const y = riverLevelAt(i, 0) - SURFACE_DROP;
      if (rows > 0) along += Math.hypot(p.x - RIVER_LINE[i - 1].x, p.z - RIVER_LINE[i - 1].z);
      positions.push(p.x + nx * half, y, p.z + nz * half, p.x - nx * half, y, p.z - nz * half);
      // Along the river in u, across it in v: the texture's ripple lines run with the current, not across it.
      uvs.push(along / TEXTURE_LENGTH, 0, along / TEXTURE_LENGTH, 1);
      if (rows > 0) {
        const a = (rows - 1) * 2;
        indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
      rows++;
    }
    // The surface is flat: every normal points straight up (whichever way the triangles wind), so it's lit from above.
    const normals = positions.map((_, i) => (i % 3 === 1 ? 1 : 0));
    const data = new VertexData();
    data.positions = positions;
    data.indices = indices;
    data.uvs = uvs;
    data.normals = normals;
    const mesh = new Mesh("river-water", scene);
    data.applyToMesh(mesh);
    mesh.material = material;
    mesh.isPickable = false;
    mesh.freezeWorldMatrix();
  }

  /** A copy of the water's material goes on using its one texture (a copy of a drawn texture is never ready, and what's on it never shows). */
  private shareWater(material: StandardMaterial) {
    const copy = material.diffuseTexture;
    material.diffuseTexture = this.texture;
    if (copy !== this.texture) copy?.dispose();
  }

  /** Drifts the water downstream. Call every frame. */
  update(dt: number) {
    this.texture.uOffset = (this.texture.uOffset - dt * FLOW_SPEED) % 1;
  }
}
