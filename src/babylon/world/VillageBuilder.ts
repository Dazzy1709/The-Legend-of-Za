// src/babylon/world/VillageBuilder.ts
// Everything in Splifford that isn't a house (the houses are landmarks
// CityBuilder builds — content/cities/splifford/placements.ts): its dirt
// lanes and little square with a well, the notice board, the harbour's
// quay, pier and jetty with moored boats, hedges round the edge, Kenny's
// Haze garden, lanterns, signposts — plus the dirt road to Kushtar's west
// gate, the old watchtower on it, and the capital's own notice board.
//
// All of it is plain low-poly geometry merged into one mesh per material,
// so the whole village is a handful of draw calls.

import { heightBlendEdge } from "./HeightBlendEdge";
import { LitMaterial } from "./LitMaterial";
import { tentMesh } from "./tentMesh";
import { TRAIL_HALF_WIDTH, trailLines } from "../../content/world/trails";
import { Color3, Material, Mesh, MeshBuilder, PBRMaterial, Scene, ShadowGenerator, VertexBuffer, VertexData } from "@babylonjs/core";
import {
  ROAD_HALF_WIDTH,
  ROAD_LINES,
  HAMLET_LANES,
  HAMLET_LANE_HALF_WIDTH,
  HEMPFORD_BRIDGE,
  riverVillageBridge,
  NAMED_ROADS,
  SPLIFFORD_CENTER,
  SPLIFFORD_FLAT_RADIUS,
  distanceToRoad,
  isWater,
  climateAt,
  climateWeight,
  hamletAt,
  townAt,
  WATCHTOWER,
  inSplifford,
  type Point,
  HAMLET_SITES,
} from "../../content/world/geography";
import { villageMuddy } from "../../content/cities/towns/villageLayouts";
import { GIANT_BRIDGE } from "../../content/world/giant";
import { WELL_DEPTH, WELL_WIDTH, plantWell } from "./WellModels";
import { KUSHTAR_SPOTS } from "../../content/cities/kushtar/placements";
import { SPLIFFORD_FRONT_GARDEN, SPLIFFORD_LANES, SPLIFFORD_SPOTS } from "../../content/cities/splifford/placements";
import { SPLIFFORD } from "../../content/cities/splifford";
import { footprintsMeet } from "../../content/cities/towns/villageLayouts";
import { plantTree } from "./treeSpots";
import { BUILDING_MODEL_SIZE } from "../../types";
import { createPbrTextureSetMaterial } from "./PbrTextureSet";
import { CITY_RADIUS, ROAD_PAVING_LIFT, SPLIFFORD_HEIGHT, sampleDrawnTerrainHeight, sampleTerrainHeight, smoothstep } from "./TerrainBuilder";
import { createSignTexture, createWaySignAtlas } from "./TextureFactory";
import { applyWorldScaledUV } from "./UvUtils";
import { SNOW_PATH, addSnowCover } from "./SnowCover";
import { createBox } from "./fastBox";
import { liftOverCreases } from "./creaseLift";

/** The hedge round Splifford: just inside the edge of its level ground, outside every house (see placements.villageHouses). */
const SPLIFFORD_HEDGE_RADIUS = SPLIFFORD_FLAT_RADIUS - 3;

/** Trees round Splifford's edge, for VegetationBuilder (which plants and sways them). */
export const SPLIFFORD_TREE_SPOTS: { x: number; z: number; scale: number }[] = [
  ...[-38, -26, -12, 8, 22, 36, 48].map((e, i) => ({ ...inSplifford(e, 50 + (i % 2) * 3), scale: 1.1 + (i % 3) * 0.15 })),
  ...[-20, -6, 12, 28, 44].map((n, i) => ({ ...inSplifford(56 + (i % 2) * 2, n), scale: 1 + (i % 2) * 0.2 })),
  { ...inSplifford(-30, 34), scale: 1.25 },
  { ...inSplifford(6, 30), scale: 0.9 },
  { ...inSplifford(42, -22), scale: 1.1 },
  { ...inSplifford(22, -32), scale: 1 },
  { ...inSplifford(-24, -30), scale: 0.95 },
];

function seed(x: number, z: number): number {
  const s = Math.sin(x * 41.73 + z * 17.31) * 9137.5;
  return s - Math.floor(s);
}

export class VillageBuilder {
  private parts = new Map<Material, Mesh[]>();
  /** Materials whose meshes get world-scaled UVs (tiling textures), by tile size. */
  private tiled = new Map<Material, number>();
  private colliders: Mesh[] = [];

  private dirt: Material;
  private roadMat: Material | null = null;
  /** The highways' cobbles between the places (the field keeps its old name: they were sand tracks). */
  private sandMat: Material | null = null;
  /** Materials whose meshes fade at their edges (vertex alpha), and the order they're drawn over each other in. */
  private fading = new Map<Material, number>();
  /** Merged without casting shadows. */
  private noShadow = new Set<Material>();
  private pebbles: Material;
  private planks: Material;
  private darkWood: Material;
  private stone: Material;
  private hedge: LitMaterial;
  private hedgeLight: LitMaterial;
  private leaf: LitMaterial;
  private sail: LitMaterial;
  private lanternGlow: LitMaterial;
  private flowerColors: LitMaterial[];

  constructor(
    private scene: Scene,
    private shadows?: ShadowGenerator,
  ) {
    this.dirt = createPbrTextureSetMaterial(scene, { name: "brown_mud_03", diffuseFile: "brown_mud_03_diff_1k.jpg", normalFile: "brown_mud_03_nor_gl_1k.png", uScale: 1, vScale: 1 });
    // Lightened to a dry, sandy track (the mud texture alone reads dark and wet).
    (this.dirt as PBRMaterial).albedoColor = new Color3(1.9, 1.65, 1.25);
    this.tiled.set(this.dirt, 4);
    this.pebbles = createPbrTextureSetMaterial(scene, {
      name: "pebbles",
      diffuseFile: "ganges_river_pebbles_diff_512.jpg",
      normalFile: "ganges_river_pebbles_nor_gl_512.png",
      roughnessFile: "ganges_river_pebbles_rough_512.jpg",
      uScale: 1,
      vScale: 1,
    });
    this.tiled.set(this.pebbles, 3);
    this.planks = createPbrTextureSetMaterial(scene, {
      name: "weathered_planks",
      diffuseFile: "weathered_planks_diff_1k.jpg",
      normalFile: "weathered_planks_nor_gl_1k.png",
      roughnessFile: "weathered_planks_rough_1k.png",
      uScale: 1,
      vScale: 1,
    });
    this.tiled.set(this.planks, 3);
    this.darkWood = createPbrTextureSetMaterial(scene, {
      name: "dark_wooden_planks",
      diffuseFile: "dark_wooden_planks_diff_1k.jpg",
      normalFile: "dark_wooden_planks_nor_gl_1k.png",
      roughnessFile: "dark_wooden_planks_rough_1k.png",
      uScale: 1,
      vScale: 1,
    });
    this.tiled.set(this.darkWood, 2);
    this.stone = createPbrTextureSetMaterial(scene, {
      name: "stone_wall_05",
      diffuseFile: "stone_wall_05_diff_1k.jpg",
      normalFile: "stone_wall_05_nor_gl_1k.png",
      roughnessFile: "stone_wall_05_rough_1k.png",
      uScale: 1,
      vScale: 1,
    });
    this.tiled.set(this.stone, 2.5);
    this.hedge = this.flat("village-hedge", new Color3(0.2, 0.36, 0.16));
    this.hedgeLight = this.flat("village-hedge-light", new Color3(0.27, 0.43, 0.19));
    this.leaf = this.flat("village-plant", new Color3(0.32, 0.55, 0.22));
    this.sail = this.flat("village-sail", new Color3(0.86, 0.8, 0.66));
    this.sail.backFaceCulling = false;
    this.lanternGlow = this.flat("village-lantern", new Color3(1, 0.8, 0.45));
    this.lanternGlow.emissiveColor = new Color3(1, 0.72, 0.35);
    this.flowerColors = [new Color3(0.92, 0.36, 0.42), new Color3(0.98, 0.82, 0.3), new Color3(0.72, 0.5, 0.92)].map((c, i) => this.flat(`village-flower-${i}`, c));

    this.buildSquare();
    // (No docks or boats: Splifford's harbour went when the village moved off the river.)
    // (No hedge round Splifford any more: it closed it in like a wall.)
    void this.buildHedges;
    this.buildGarden();
    this.buildHouseGardens();
    this.buildFlowerBeds();
    this.buildLanterns();
    this.buildSigns();
    this.buildRoad();
    this.buildTrails();
    this.buildWaySigns();
    this.buildLostPlaces();
    this.buildWatchtower();
    this.buildNoticeBoard(KUSHTAR_SPOTS.noticeBoard, sampleTerrainHeight(KUSHTAR_SPOTS.noticeBoard.x, KUSHTAR_SPOTS.noticeBoard.z), Math.PI);
    this.flush();
  }

  private flat(name: string, color: Color3): LitMaterial {
    const m = new LitMaterial(name, this.scene);
    m.diffuseColor = color;
    m.specularColor = Color3.Black();
    return m;
  }

  private add(material: Material, mesh: Mesh) {
    const list = this.parts.get(material);
    if (list) list.push(mesh);
    else this.parts.set(material, [mesh]);
  }

  /** An invisible box people can't walk through. */
  private solid(x: number, z: number, width: number, depth: number, y: number, height: number, yaw = 0) {
    const box = createBox("village-collider", { width, depth, height }, this.scene);
    box.position.set(x, y + height / 2, z);
    box.rotation.y = yaw;
    box.isVisible = false;
    box.isPickable = false;
    box.checkCollisions = true;
    box.freezeWorldMatrix();
    this.colliders.push(box);
  }

  /** A box in world space (bottom at y), baked so it can be merged. */
  private box(material: Material, x: number, y: number, z: number, width: number, height: number, depth: number, yaw = 0, tilt = 0): Mesh {
    const m = createBox("village-part", { width, height, depth }, this.scene);
    m.position.set(x, y + height / 2, z);
    m.rotation.y = yaw;
    m.rotation.z = tilt;
    m.bakeCurrentTransformIntoVertices();
    this.add(material, m);
    return m;
  }

  private cylinder(material: Material, x: number, y: number, z: number, diameter: number, height: number, tessellation = 10, diameterTop?: number): Mesh {
    const m = MeshBuilder.CreateCylinder("village-part", { diameter, diameterTop: diameterTop ?? diameter, height, tessellation }, this.scene);
    m.position.set(x, y + height / 2, z);
    m.bakeCurrentTransformIntoVertices();
    this.add(material, m);
    return m;
  }

  // ---------- Ground ----------

  /** A flat strip of path between two points of the (flat) village. */
  private lane(from: Point, to: Point, width: number, material = this.dirt, lift = 0.04) {
    const length = Math.hypot(to.x - from.x, to.z - from.z);
    const ground = MeshBuilder.CreateGround("village-lane", { width, height: length }, this.scene);
    ground.position.set((from.x + to.x) / 2, SPLIFFORD_HEIGHT + lift, (from.z + to.z) / 2);
    ground.rotation.y = Math.atan2(to.x - from.x, to.z - from.z);
    ground.bakeCurrentTransformIntoVertices();
    this.add(material, ground);
  }

  /** Splifford's lanes: the same old cobbles as its road, ragged at the edges and rounded where they end. */
  private buildLanes(cobbles: Material) {
    SPLIFFORD_LANES.forEach((l, i) => {
      const from = inSplifford(...l.from);
      const to = inSplifford(...l.to);
      const n = Math.max(2, Math.round(Math.hypot(to.x - from.x, to.z - from.z) / 3));
      const line = Array.from({ length: n + 1 }, (_, k) => ({ x: from.x + ((to.x - from.x) * k) / n, z: from.z + ((to.z - from.z) * k) / n }));
      this.buildRoadLine(line, `splifford-lane-${i}`, cobbles, [0, 0], l.width / 2 + 0.3);
    });
  }

  /**
   * Where a road ends — on another, or in a hamlet's green — a soft round of its own stones over the end: a road meeting a road opens out into it with no corner
   * standing out square, and one that stops, stops in a little patch of paving rather than a cut edge.
   */
  private buildRoadEnds(line: Point[], index: number, cobbles: Material, setts: Material) {
    const twin = riverVillageBridge();
    const bridges = [GIANT_BRIDGE.west, GIANT_BRIDGE.east, HEMPFORD_BRIDGE.west, HEMPFORD_BRIDGE.east, ...(twin ? [twin.west, twin.east] : [])];
    for (const [end, p] of [
      [0, line[0]],
      [1, line[line.length - 1]],
    ] as const) {
      if (bridges.some((b) => Math.hypot(b.x - p.x, b.z - p.z) < 10)) continue;
      const meets = ROAD_LINES.some((other, j) => j !== index && other.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 9));
      const inHamlet = hamletAt(p.x, p.z, 4) !== null;
      if (!meets && !inHamlet) continue;
      const radius = meets ? ROAD_HALF_WIDTH * 2 : 7;
      const positions: number[] = [p.x, sampleDrawnTerrainHeight(p.x, p.z) + ROAD_PAVING_LIFT, p.z];
      const colors: number[] = [1, 1, 1, 1];
      const indices: number[] = [];
      const points = 18;
      const rings: [number, number][] = [
        [0.45, 1],
        [0.72, 0.95],
        [1, 0],
      ];
      rings.forEach(([share, alpha], ring) => {
        for (let k = 0; k < points; k++) {
          const a = (k / points) * Math.PI * 2;
          const ragged = ring === 2 ? 0.85 + seed(p.x + k * 3.1, p.z + end * 7.7) * 0.35 : 1;
          const x = p.x + Math.cos(a) * radius * share * ragged;
          const z = p.z + Math.sin(a) * radius * share * ragged;
          positions.push(x, sampleDrawnTerrainHeight(x, z) + ROAD_PAVING_LIFT, z);
          colors.push(1, 1, 1, alpha);
          const next = (k + 1) % points;
          if (ring === 0) indices.push(0, 1 + k, 1 + next);
          else {
            const inner = 1 + (ring - 1) * points;
            const outer = 1 + ring * points;
            indices.push(inner + k, outer + k, inner + next, inner + next, outer + k, outer + next);
          }
        }
      });
      let normals: number[] = [];
      VertexData.ComputeNormals(positions, indices, normals);
      if (normals[1] < 0) {
        for (let t = 0; t < indices.length; t += 3) [indices[t + 1], indices[t + 2]] = [indices[t + 2], indices[t + 1]];
        normals = [];
        VertexData.ComputeNormals(positions, indices, normals);
      }
      const data = new VertexData();
      data.positions = positions;
      data.indices = indices;
      data.normals = normals;
      data.colors = colors;
      const pad = new Mesh(`road-end-${index}-${end}`, this.scene);
      data.applyToMesh(pad);
      this.add(inPlace(p) ? cobbles : setts, pad);
    }
  }

  private buildSquare() {
    const c = SPLIFFORD_SPOTS.square;
    const disc = MeshBuilder.CreateDisc("village-square", { radius: 7, tessellation: 40 }, this.scene);
    disc.rotation.x = Math.PI / 2;
    disc.position.set(c.x, SPLIFFORD_HEIGHT + 0.07, c.z);
    disc.bakeCurrentTransformIntoVertices();
    this.add(this.pebbles, disc);

    // The well (see WellModels).
    const y = SPLIFFORD_HEIGHT;
    plantWell(c.x, y + 0.07, c.z, 0);
    this.solid(c.x, c.z, WELL_WIDTH, WELL_DEPTH, y, 2.4);

    // Benches either side of the square.
    for (const side of [-1, 1]) {
      const bx = c.x + side * 5;
      this.box(this.planks, bx, y + 0.42, c.z - 3.5, 0.5, 0.08, 2);
      this.box(this.darkWood, bx, y, c.z - 4.3, 0.4, 0.42, 0.12);
      this.box(this.darkWood, bx, y, c.z - 2.7, 0.4, 0.42, 0.12);
    }

    this.buildNoticeBoard(SPLIFFORD_SPOTS.noticeBoard, SPLIFFORD_HEIGHT, Math.PI + 0.5);
  }

  /** A notice board on two posts (the story pins decrees to these). */
  private buildNoticeBoard(at: Point, groundY: number, yaw: number) {
    const sx = Math.cos(yaw);
    const sz = -Math.sin(yaw);
    for (const side of [-1, 1]) this.box(this.darkWood, at.x + sx * side * 0.9, groundY, at.z + sz * side * 0.9, 0.14, 2.3, 0.14);
    this.box(this.planks, at.x, groundY + 1.05, at.z, 2.1, 1.1, 0.1, yaw);
    // Pinned papers.
    for (let i = 0; i < 4; i++) {
      const off = -0.65 + i * 0.43;
      const p = MeshBuilder.CreatePlane("village-part", { width: 0.34, height: 0.42 }, this.scene);
      p.rotation.y = yaw;
      p.position.set(at.x + sx * off - Math.sin(yaw) * 0.06, groundY + 1.55 - (i % 2) * 0.5, at.z + sz * off - Math.cos(yaw) * 0.06);
      p.bakeCurrentTransformIntoVertices();
      this.add(this.sail, p);
    }
    this.solid(at.x, at.z, 2.2, 0.4, groundY, 2.3, yaw);
  }

  // ---------- Edges and gardens ----------

  /**
   * Splifford's newer houses each in its own garden, as a garden village's are: a low fence round the plot, open at a gate before the
   * door with a trodden path up to it, flowers along the fence inside, a shrub at the front corners, a vegetable bed and a small fruit
   * tree behind. (Fenced only where the plot's clear of the streets and the neighbours: otherwise just the flowers and the tree.)
   */
  private buildHouseGardens() {
    const houses = SPLIFFORD.buildings.filter((b) => b.id.startsWith("splifford-house-"));
    const blooms = ["bloomRed", "bloomPink", "bloomYellow"] as const;
    const rnd = (i: number, k: number) => {
      const v = Math.sin(i * 12.9898 + k * 78.233 + 2.3) * 43758.5453;
      return v - Math.floor(v);
    };
    const laneRoom = (x: number, z: number) => {
      let best = Infinity;
      for (const l of SPLIFFORD_LANES) {
        const a = inSplifford(l.from[0], l.from[1]);
        const b = inSplifford(l.to[0], l.to[1]);
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
        best = Math.min(best, Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t)) - l.width / 2);
      }
      return best;
    };
    houses.forEach((b, i) => {
      const yaw = b.facingYaw ?? 0;
      const rx = Math.cos(yaw);
      const rz = -Math.sin(yaw);
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      const at = (lx: number, lz: number) => ({ x: b.position.x + rx * lx + fx * lz, z: b.position.z + rz * lx + fz * lz });
      const W = b.width / 2 + 2.4;
      const F = b.depth / 2 + SPLIFFORD_FRONT_GARDEN - 0.5;
      const B = b.depth / 2 + 4.5;
      const plot = { position: at(0, (F - B) / 2), width: W * 2, depth: F + B, facingYaw: yaw };
      const others = houses.filter((o) => o !== b);
      const corners = [at(-W, F), at(W, F), at(-W, -B), at(W, -B)];
      const fenced = !others.some((o) => footprintsMeet(plot, o, 0.6)) && corners.every((c) => laneRoom(c.x, c.z) > 0.6 && !isWater(c.x, c.z, 2) && distanceToRoad(c.x, c.z) > ROAD_HALF_WIDTH + 2);
      const across = b.model ? (BUILDING_MODEL_SIZE[b.model].doorAcross ?? 0) : 0;
      const door = Math.max(-W + 1.6, Math.min(W - 1.6, -across));
      if (fenced) {
        // The fence: back, sides, and the front either side of the gate.
        this.fence(at(-W, -B), at(W, -B));
        this.fence(at(-W, -B), at(-W, F));
        this.fence(at(W, -B), at(W, F));
        this.fence(at(-W, F), at(door - 1.1, F));
        this.fence(at(door + 1.1, F), at(W, F));
        // The path from the gate to the door.
        this.lane(at(door, F + 0.4), at(door, b.depth / 2 + 0.2), 1.3, this.dirt, 0.05);
      }
      // Flowers along the inside of the front fence, either side of the path: each garden its own colour or two.
      const colour = (k: number) => blooms[Math.floor(rnd(i, 3 + (k % 2)) * blooms.length) % blooms.length];
      for (let lx = -W + 0.7; lx <= W - 0.7; lx += 0.75) {
        if (Math.abs(lx - door) < 1.2) continue;
        const p = at(lx + (rnd(i, lx * 7) - 0.5) * 0.2, F - 0.6);
        plantTree({ x: p.x, z: p.z, y: SPLIFFORD_HEIGHT, height: 0.45 + rnd(i, lx * 3) * 0.2, kind: colour(Math.round(lx * 2)), yaw: rnd(i, lx) * 6.28 });
      }
      // …and along the house's front, under its windows.
      for (let lx = -b.width / 2 + 0.6; lx <= b.width / 2 - 0.6; lx += 0.9) {
        if (Math.abs(lx - door) < 1.1 || rnd(i, lx * 5 + 1) < 0.3) continue;
        const p = at(lx, b.depth / 2 + 0.55);
        plantTree({ x: p.x, z: p.z, y: SPLIFFORD_HEIGHT, height: 0.4 + rnd(i, lx * 9) * 0.2, kind: colour(i + 1), yaw: rnd(i, lx + 3) * 6.28 });
      }
      // A shrub at each front corner.
      for (const s of [-1, 1]) {
        const p = at(s * (W - 0.8), F - 0.9);
        plantTree({ x: p.x, z: p.z, y: SPLIFFORD_HEIGHT, height: 0.9 + rnd(i, s + 7) * 0.4, kind: rnd(i, s + 8) < 0.5 ? "shrubA" : "shrubB" });
      }
      // Behind: a vegetable bed, and a small fruit tree in a back corner.
      const bed = at((rnd(i, 9) - 0.5) * W * 0.6, -b.depth / 2 - 2.4);
      this.box(this.dirt, bed.x, SPLIFFORD_HEIGHT, bed.z, Math.min(5, W * 1.2), 0.07, 2.6, yaw);
      const kinds = ["acresB", "acresC", "plantAcres"] as const;
      const veg = kinds[Math.floor(rnd(i, 10) * kinds.length) % kinds.length];
      for (let row = 0; row < 2; row++)
        for (let k = 0; k < 4; k++) {
          const p = at((rnd(i, 9) - 0.5) * W * 0.6 - 1.6 + k * 1.05, -b.depth / 2 - 1.8 - row * 1.1);
          plantTree({ x: p.x, z: p.z, y: SPLIFFORD_HEIGHT + 0.05, height: 0.5 + rnd(i * 3 + row, k) * 0.25, kind: veg, yaw: rnd(row, k + i) * 6.28 });
        }
      const tree = at((rnd(i, 11) < 0.5 ? -1 : 1) * (W - 1.6), -B + 1.6);
      if (!others.some((o) => footprintsMeet({ position: tree, width: 2.4, depth: 2.4 }, o, 0.3))) plantTree({ x: tree.x, z: tree.z, y: SPLIFFORD_HEIGHT, height: 4.2 + rnd(i, 12) * 1.4, kind: "broadleafSmall" });
    });
  }

  /**
   * A stretch of hedge: not a box but a run of leafy clumps — lumpy, overlapping, two greens (the grain gives them their leafiness),
   * a little higher here and lower there, as a clipped old hedge is.
   */
  private hedgeRow(from: Point, to: Point) {
    const length = Math.hypot(to.x - from.x, to.z - from.z);
    const clumps = Math.max(2, Math.round(length / 1.4));
    for (let k = 0; k < clumps; k++) {
      const t = (k + 0.5) / clumps;
      const seed = Math.sin((from.x + k * 13.1) * 12.9898 + (from.z - k * 7.7) * 78.233) * 43758.5453;
      const r = seed - Math.floor(seed);
      const x = from.x + (to.x - from.x) * t + (r - 0.5) * 0.35;
      const z = from.z + (to.z - from.z) * t + (((r * 7.3) % 1) - 0.5) * 0.35;
      const h = 1.15 + r * 0.45;
      const blob = MeshBuilder.CreateIcoSphere("village-part", { radius: 1, subdivisions: 1 }, this.scene);
      blob.scaling.set(0.8 + r * 0.25, h * 0.62, 0.95 + ((r * 3.1) % 1) * 0.3);
      blob.rotation.y = r * Math.PI * 2;
      blob.position.set(x, SPLIFFORD_HEIGHT + h * 0.55, z);
      blob.bakeCurrentTransformIntoVertices();
      this.add(k % 3 === 1 ? this.hedgeLight : this.hedge, blob);
    }
    this.solid((from.x + to.x) / 2, (from.z + to.z) / 2, 1.2, length, SPLIFFORD_HEIGHT, 1.3, Math.atan2(to.x - from.x, to.z - from.z));
  }

  /**
   * A hedge right round the village, just inside the edge of its level
   * ground and outside every house — open where the road leaves for
   * Kushtar, where a gap lets you out north to the meadow, and wherever the
   * river and the harbour are the edge instead.
   */
  private buildHedges() {
    const R = SPLIFFORD_HEDGE_RADIUS;
    const steps = Math.round((Math.PI * 2 * R) / 5);
    for (let i = 0; i < steps; i++) {
      const a0 = (i / steps) * Math.PI * 2;
      const a1 = ((i + 1) / steps) * Math.PI * 2;
      const from = inSplifford(Math.sin(a0) * R, Math.cos(a0) * R);
      const to = inSplifford(Math.sin(a1) * R, Math.cos(a1) * R);
      const mid = { x: (from.x + to.x) / 2, z: (from.z + to.z) / 2 };
      const north = Math.min(a0, Math.PI * 2 - a0) * R; // metres round the ring from due north
      if (north < 3.5) continue; // the gap out to the meadow
      if (isWater(mid.x, mid.z, 5) || distanceToRoad(mid.x, mid.z) < ROAD_HALF_WIDTH + 3) continue;
      this.hedgeRow(from, to);
    }
  }

  private buildGarden() {
    // Kenny's family plot behind the Mousse house: rows of Haze plants inside a low fence.
    const minE = 8;
    const maxE = 26;
    const minN = 28;
    const maxN = 38;
    for (let e = minE + 1.5; e <= maxE - 1.2; e += 1.6) {
      for (let n = minN + 1.4; n <= maxN - 1.2; n += 2.2) {
        const p = inSplifford(e, n);
        const h = 0.7 + seed(p.x, p.z) * 0.5;
        const plant = MeshBuilder.CreateCylinder("village-part", { diameterTop: 0, diameterBottom: 0.75, height: h, tessellation: 5 }, this.scene);
        plant.position.set(p.x, SPLIFFORD_HEIGHT + h / 2 + 0.05, p.z);
        plant.rotation.y = seed(p.z, p.x) * Math.PI;
        plant.bakeCurrentTransformIntoVertices();
        this.add(this.leaf, plant);
      }
    }
    this.lane(inSplifford((minE + maxE) / 2, minN - 0.6), inSplifford((minE + maxE) / 2, maxN + 0.6), maxE - minE, this.dirt, 0.045);
    this.fence(inSplifford(minE, minN), inSplifford(maxE, minN), 3.5);
    this.fence(inSplifford(minE, maxN), inSplifford(maxE, maxN));
    this.fence(inSplifford(minE, minN), inSplifford(minE, maxN));
    this.fence(inSplifford(maxE, minN), inSplifford(maxE, maxN));
  }

  /** A low post-and-rail fence from `from` to `to` (with an optional gap of `gap` metres in the middle). */
  private fence(from: Point, to: Point, gap = 0) {
    const length = Math.hypot(to.x - from.x, to.z - from.z);
    const dirX = (to.x - from.x) / length;
    const dirZ = (to.z - from.z) / length;
    const yaw = Math.atan2(dirX, dirZ);
    const y = SPLIFFORD_HEIGHT;
    const half = length / 2;
    const segments: [number, number][] =
      gap > 0
        ? [
            [0, half - gap / 2],
            [half + gap / 2, length],
          ]
        : [[0, length]];
    for (const [a, b] of segments) {
      for (let s = a; s <= b + 0.01; s += 2) this.box(this.darkWood, from.x + dirX * s, y, from.z + dirZ * s, 0.12, 0.9, 0.12);
      const mid = (a + b) / 2;
      for (const h of [0.35, 0.7]) this.box(this.planks, from.x + dirX * mid, y + h, from.z + dirZ * mid, 0.06, 0.08, b - a, yaw);
      this.solid(from.x + dirX * mid, from.z + dirZ * mid, 0.3, b - a, y, 0.9, yaw);
    }
  }

  private buildFlowerBeds() {
    // In front of the Cordozar house and Mary Jane's cottage — a splash of colour, Pokémon-town style.
    const beds: [number, number][] = [
      [-19.5, 16.5],
      [-8.5, 16.5],
      [-14, -17.5],
      [-6, -17.5],
      [11, 16.8],
      [21, 16.8],
    ];
    beds.forEach(([e, n], b) => {
      const c = inSplifford(e, n);
      this.box(this.darkWood, c.x, SPLIFFORD_HEIGHT, c.z, 3, 0.18, 1);
      for (let i = 0; i < 9; i++) {
        const fx = c.x - 1.25 + i * 0.31;
        const fz = c.z + (i % 2 ? 0.2 : -0.2);
        const stem = MeshBuilder.CreateCylinder("village-part", { diameter: 0.05, height: 0.32, tessellation: 4 }, this.scene);
        stem.position.set(fx, SPLIFFORD_HEIGHT + 0.3, fz);
        stem.bakeCurrentTransformIntoVertices();
        this.add(this.leaf, stem);
        const bloom = MeshBuilder.CreateSphere("village-part", { diameter: 0.17, segments: 3 }, this.scene);
        bloom.scaling.y = 0.6;
        bloom.position.set(fx, SPLIFFORD_HEIGHT + 0.48, fz);
        bloom.bakeCurrentTransformIntoVertices();
        this.add(this.flowerColors[(i + b) % this.flowerColors.length], bloom);
      }
    });
  }

  private buildLanterns() {
    for (const [e, n] of [
      [-22, 6.6],
      [-4, 6.6],
      [10, 1.4],
      [26, 6.6],
      [38, 1.4],
      [-27, -12],
    ] as const) {
      const p = inSplifford(e, n);
      const base = SPLIFFORD_HEIGHT; // (the quay's lamp too: the quay's gone)
      // A post with a brace, the light hung in a four-barred cage under a little pointed cap.
      this.cylinder(this.darkWood, p.x, base, p.z, 0.14, 2.3, 6);
      this.box(this.stone, p.x, base - 0.02, p.z, 0.36, 0.22, 0.36);
      this.box(this.darkWood, p.x, base + 2.0, p.z, 0.34, 0.05, 0.34);
      this.cylinder(this.lanternGlow, p.x, base + 2.04, p.z, 0.17, 0.34, 8);
      for (const [dx, dz] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ])
        this.box(this.darkWood, p.x + dx * 0.15, base + 2.02, p.z + dz * 0.15, 0.03, 0.42, 0.03);
      this.cylinder(this.darkWood, p.x, base + 2.44, p.z, 0.5, 0.24, 4, 0);
      this.solid(p.x, p.z, 0.3, 0.3, base, 2.6);
    }
  }

  private signpost(at: Point, yaw: number, title: string, subtitle: string | null, texWidth = 512) {
    const groundY = sampleTerrainHeight(at.x, at.z);
    const postHeight = 2.3;
    const boardHeight = 0.85;
    this.cylinder(this.darkWood, at.x, groundY, at.z, 0.14, postHeight, 6);
    const material = new LitMaterial(`signpost-${title}-mat`, this.scene);
    material.diffuseTexture = createSignTexture(this.scene, title, subtitle, texWidth, texWidth / 2);
    material.specularColor = Color3.Black();
    // The board sits on the tip of the post. Two back-to-back planes, so the text reads the right way round from both sides.
    for (const side of [0, Math.PI]) {
      const board = MeshBuilder.CreatePlane(`signpost-${title}`, { width: 1.7, height: boardHeight }, this.scene);
      board.material = material;
      board.rotation.y = yaw + side;
      board.position.set(at.x, groundY + postHeight + boardHeight / 2, at.z);
      board.isPickable = false;
      board.freezeWorldMatrix();
      this.shadows?.addShadowCaster(board);
    }
  }

  private buildSigns() {
    // (Its old signs — "River Town", the harbour's way, the river road from the capital's gate — went when it moved over the river.)
    this.signpost(inSplifford(42, 8.5), -Math.PI / 2, "Splifford", "Kushtar → by Hempford Bridge");
  }

  // ---------- Beyond the village ----------

  /**
   * The roads (Splifford's, and the other towns'): cobbled — old round
   * stones in the places' streets, a highway's setts between them — with a
   * patch of bare earth worn through every so often, no two alike, so it's
   * an old road and not a ribbon. Laid on the ground. Every vertex sits on the
   * terrain mesh as it's actually drawn (sampleDrawnTerrainHeight), not on the
   * smooth height function the mesh only approximates between its points —
   * that difference is what left the road floating over hill crests. Five
   * points across its width follow the slope sideways too, and the width
   * wanders a little, so it reads as a worn track rather than a ribbon.
   */
  private buildRoad() {
    // Pulled toward the camera in the depth test, so the roads lie on the ground without flickering into it.
    // In the places' own streets: old round cobbles (the villages' — see TownBuilder's villageCobble).
    const roadMat = createPbrTextureSetMaterial(this.scene, {
      name: "cobblestone_floor_04",
      diffuseFile: "cobblestone_floor_04_diff_1k.jpg",
      normalFile: "cobblestone_floor_04_nor_gl_1k.png",
      roughnessFile: "cobblestone_floor_04_rough_1k.jpg",
      uScale: 1,
      vScale: 1,
    });
    roadMat.name = "road-village-cobbles";
    roadMat.albedoColor = new Color3(0.62, 0.59, 0.55);
    roadMat.zOffset = -7; // (over the sand track where the two overlap at a place's edge)
    this.tiled.set(roadMat, 2.6);
    this.roadMat = roadMat;
    // The bare patches lie on the stones: pulled a touch further forward still.
    const patchMat = this.dirt.clone("road-dirt") as PBRMaterial;
    patchMat.zOffset = -9;
    patchMat.albedoColor = new Color3(2.6, 2.15, 1.55); // dry pale earth (thin as it lies over the stones, a dark one read as a shadow)
    this.tiled.set(patchMat, 4);
    this.noShadow.add(patchMat);
    // Both fade out at their edges (each vertex carries how solid it is): the road's stones thin out into the grass, the earth into the stones.
    this.fading.set(roadMat, 1);
    this.fading.set(patchMat, 2);
    // Between the towns and villages the roads are cobbled highways (cobblestone_floor_01); in a place's own streets (a town, a
    // hamlet, the capital, Splifford) the village cobbles above. Each road is laid in runs, one material each, a point of overlap where
    // they meet.
    const sandMat = createPbrTextureSetMaterial(this.scene, {
      name: "cobblestone_floor_01",
      diffuseFile: "cobblestone_floor_01_diff_1k.jpg",
      normalFile: "cobblestone_floor_01_nor_gl_1k.png",
      roughnessFile: "cobblestone_floor_01_rough_1k.jpg",
      uScale: 1,
      vScale: 1,
    });
    sandMat.name = "road-highway-cobbles";
    sandMat.albedoColor = new Color3(0.46, 0.44, 0.41); // (the photo's pale setts, toned down: they glared in the sun)
    sandMat.zOffset = -6;
    this.tiled.set(sandMat, 6); // (big setts: twice the size they were)
    this.fading.set(sandMat, 1);
    this.sandMat = sandMat;
    ROAD_LINES.forEach((line, i) => {
      let start = 0;
      for (let k = 1; k <= line.length; k++) {
        const ends = k === line.length || inPlace(line[k]) !== inPlace(line[start]);
        if (!ends) continue;
        // Where a place's street and the highway meet, they overlap a few metres: the highway runs on under the street's cobbles, and
        // those thin out over it (their alpha ramped along the overlap) — a worn joining, not a square edge between the two.
        const pebbled = inPlace(line[start]);
        const from = Math.max(0, start - ROAD_JOIN);
        const to = Math.min(line.length, k + ROAD_JOIN);
        const run = line.slice(from, to);
        if (run.length >= 2) this.buildRoadLine(run, `road-${i}-${start}`, pebbled ? roadMat : sandMat, pebbled ? [start > 0 ? start - from : 0, k < line.length ? to - k : 0] : [0, 0]);
        // Where the two meet, the road's worn to bare earth across its width: stone, earth, stone — not one paving cut into the next.
        if (k < line.length) this.buildJoinPatch(line, k, i, patchMat);
        start = k;
      }
      this.buildRoadPatches(line, i, patchMat);
      this.buildRoadEnds(line, i, roadMat, sandMat);
    });
    // The lanes of Splifford and the hamlets: cobbled like their roads (they were bare earth strips that stopped dead).
    this.buildLanes(roadMat);
    // (A poor village's streets are mud: its lane's stones begin only on the way out of it, fading in over the mud.)
    const laneSites = HAMLET_SITES.filter((h) => !h.onRoad);
    HAMLET_LANES.forEach((line, i) => {
      const h = laneSites[i];
      const out = h && villageMuddy(h) ? line.filter((p) => Math.hypot(p.x - h.center.x, p.z - h.center.z) > h.flatRadius - 4) : line;
      if (out.length >= 2) this.buildRoadLine(out, `hamlet-lane-${i}`, roadMat, out === line ? [2, 0] : [Math.min(8, out.length - 1), 0], HAMLET_LANE_HALF_WIDTH);
    });
  }

  /**
   * Bare earth worn through the pebbles here and there along a road: ragged
   * blobs, longer along the road than across, each a different size and
   * shape, some at an edge and some in the middle, at uneven gaps.
   */
  private buildRoadPatches(line: Point[], roadIndex: number, material: Material) {
    const r = (i: number, k: number) => seed(line[i].x * 0.37 + k * 5.11 + roadIndex, line[i].z * 0.53 - k * 3.7);
    let i = 4 + Math.floor(r(0, 1) * 6);
    while (i < line.length - 4) {
      const p = line[i];
      const next = line[i + 1];
      const len = Math.hypot(next.x - p.x, next.z - p.z) || 1;
      const dir = { x: (next.x - p.x) / len, z: (next.z - p.z) / len };
      const side = { x: dir.z, z: -dir.x };
      // Under snow the road is a trodden snow path — no earth showing; and the sand tracks between places are bare already.
      if (climateWeight(p.x, p.z, "snow") < 0.35 && !townAt(p.x, p.z, 4) && inPlace(p)) {
        const along = 2.2 + r(i, 2) * r(i, 6) * 7;
        const across = 1.1 + r(i, 3) * 2;
        // Anywhere across the road — some lap over its edge into the grass.
        const off = (r(i, 4) - 0.5) * 2 * ROAD_HALF_WIDTH * 0.9;
        const cx = p.x + side.x * off;
        const cz = p.z + side.z * off;
        const points = 9;
        const positions: number[] = [cx, sampleDrawnTerrainHeight(cx, cz) + 0.12, cz];
        for (let k = 0; k < points; k++) {
          const a = (k / points) * Math.PI * 2;
          const ragged = 0.62 + r(i, 10 + k) * 0.6;
          const x = cx + dir.x * Math.cos(a) * along * ragged + side.x * Math.sin(a) * across * ragged;
          const z = cz + dir.z * Math.cos(a) * along * ragged + side.z * Math.sin(a) * across * ragged;
          positions.push(x, sampleDrawnTerrainHeight(x, z) + 0.12, z);
        }
        const indices: number[] = [];
        for (let k = 1; k <= points; k++) indices.push(0, k, k === points ? 1 : k + 1);
        // Earth showing through the stones: thickest in the middle (never wholly covering them), gone by the rim.
        const colors = [1, 1, 1, 0.55 + r(i, 7) * 0.3];
        for (let k = 0; k < points; k++) colors.push(1, 1, 1, 0);
        let normals: number[] = [];
        VertexData.ComputeNormals(positions, indices, normals);
        if (normals[1] < 0) {
          for (let t = 0; t < indices.length; t += 3) [indices[t + 1], indices[t + 2]] = [indices[t + 2], indices[t + 1]];
          normals = [];
          VertexData.ComputeNormals(positions, indices, normals);
        }
        const data = new VertexData();
        data.positions = positions;
        data.indices = indices;
        data.normals = normals;
        data.colors = colors;
        const patch = new Mesh(`road-patch-${roadIndex}-${i}`, this.scene);
        data.applyToMesh(patch);
        this.add(material, patch);
      }
      // On to the next: anywhere from ~3 to ~18 m further (the road's points are 3 m apart).
      i += 1 + Math.floor(r(i, 5) * 6);
    }
  }

  /** Bare earth worn across the road where a highway meets a place's street (line[at]): long, soft-edged, over both pavings. */
  private buildJoinPatch(line: Point[], at: number, roadIndex: number, material: Material) {
    const p = line[at];
    if (climateWeight(p.x, p.z, "snow") >= 0.35) return; // (under snow it's all a trodden path)
    const a = line[Math.max(0, at - 1)];
    const b = line[Math.min(line.length - 1, at + 1)];
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const dir = { x: (b.x - a.x) / len, z: (b.z - a.z) / len };
    const side = { x: dir.z, z: -dir.x };
    const r = (k: number) => seed(p.x * 0.31 + k * 4.7 + roadIndex, p.z * 0.47 - k * 2.9);
    const along = 7 + r(1) * 3;
    const across = ROAD_HALF_WIDTH + 1.2;
    const points = 14;
    const positions: number[] = [p.x, sampleDrawnTerrainHeight(p.x, p.z) + 0.13, p.z];
    for (let k = 0; k < points; k++) {
      const ang = (k / points) * Math.PI * 2;
      const ragged = 0.8 + r(10 + k) * 0.35;
      const x = p.x + dir.x * Math.cos(ang) * along * ragged + side.x * Math.sin(ang) * across * ragged;
      const z = p.z + dir.z * Math.cos(ang) * along * ragged + side.z * Math.sin(ang) * across * ragged;
      positions.push(x, sampleDrawnTerrainHeight(x, z) + 0.13, z);
    }
    const indices: number[] = [];
    for (let k = 1; k <= points; k++) indices.push(0, k, k === points ? 1 : k + 1);
    // (Earth most at the meeting itself, thinning to nothing at its rim — into the stones either side.)
    const colors = [1, 1, 1, 0.85];
    for (let k = 0; k < points; k++) colors.push(1, 1, 1, 0);
    let normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);
    if (normals[1] < 0) {
      for (let t = 0; t < indices.length; t += 3) [indices[t + 1], indices[t + 2]] = [indices[t + 2], indices[t + 1]];
      normals = [];
      VertexData.ComputeNormals(positions, indices, normals);
    }
    const data = new VertexData();
    data.positions = positions;
    data.indices = indices;
    data.normals = normals;
    data.colors = colors;
    const patch = new Mesh(`road-join-${roadIndex}-${at}`, this.scene);
    data.applyToMesh(patch);
    this.add(material, patch);
  }

  /**
   * The short cuts (content/world/trails): narrow sand footpaths trodden through the grass from one road to another — the road's own
   * ragged-edged strip, but a metre or two wide, pale sand, thinning into the road at either end.
   */
  private buildTrails() {
    const sand = this.dirt.clone("trail-sand") as PBRMaterial;
    sand.albedoColor = new Color3(2.25, 1.95, 1.45);
    sand.zOffset = -5;
    this.tiled.set(sand, 3);
    this.fading.set(sand, 1);
    this.noShadow.add(sand);
    // (Not over a road: a footpath stops at its verge, either side, rather than running its dirt across the stones.)
    trailLines().forEach((line, i) => {
      let run: typeof line = [];
      let n = 0;
      const lay = () => {
        if (run.length >= 2) this.buildRoadLine(run, `trail-${i}-${n++}`, sand, [5, 5], TRAIL_HALF_WIDTH, 0.03);
        run = [];
      };
      for (const p of line) {
        if (distanceToRoad(p.x, p.z) < ROAD_HALF_WIDTH + 1.6) lay();
        else run.push(p);
      }
      lay();
    });
  }

  private buildRoadLine(line: Point[], name: string, roadMat: Material, fade: [number, number] = [0, 0], halfWidth = ROAD_HALF_WIDTH, lift = ROAD_PAVING_LIFT) {
    const groundAt = sampleDrawnTerrainHeight;
    // Its ends rounded off, not cut square: a few more rows past each (where it isn't already thinning out), narrowing and fading away.
    const capRows = [
      [0.42, 0.92, 0.85],
      [0.75, 0.66, 0.4],
      [1, 0.28, 0],
    ];
    const capped = (at: Point, from: Point) => {
      const d = Math.hypot(at.x - from.x, at.z - from.z) || 1;
      return capRows.map(([out]) => ({ x: at.x + ((at.x - from.x) / d) * out * halfWidth, z: at.z + ((at.z - from.z) / d) * out * halfWidth }));
    };
    const capAt = fade[0] > 0 ? 0 : capRows.length;
    const capEnd = fade[1] > 0 ? 0 : capRows.length;
    // (Every metre and a half at least: each point set on the ground where it is, the stones follow the land's every rise and dip.)
    const body: Point[] = [line[0]];
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1];
      const b = line[i];
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 1.5));
      for (let k = 1; k <= n; k++) body.push({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n });
    }
    // (Fades given in the line's own points: counted again in the finer ones.)
    const finer = body.length / line.length;
    fade = [fade[0] * finer, fade[1] * finer];
    line = [...(capAt ? capped(body[0], body[1]).reverse() : []), ...body, ...(capEnd ? capped(body[body.length - 1], body[body.length - 2]) : [])];
    /** How far into a cap row `i` is (its row, or null in the road proper). */
    const capRow = (i: number) => (i < capAt ? capRows[capAt - 1 - i] : i >= line.length - capEnd ? capRows[i - (line.length - capEnd)] : null);
    // Across the road: its two ragged edges (where the stones have thinned to nothing), the stones' own edge a little inside each, and the middle.
    const across = [-1, -0.7, -0.35, 0, 0.35, 0.7, 1];
    const cols = across.length;
    const positions: number[] = [];
    const indices: number[] = [];
    const colors: number[] = [];
    // The edges wander: slow bends in the road's width, quicker bites out of each side on its own.
    const wander = (i: number, k: number) => Math.sin(i * 0.23 + k * 1.7) * 0.5 + Math.sin(i * 0.71 + k * 4.1) * 0.3 + (seed(i * 1.31 + k * 7.7, line[0].x + k) - 0.5) * 0.9;
    line.forEach((p, i) => {
      const prev = line[Math.max(0, i - 1)];
      const next = line[Math.min(line.length - 1, i + 1)];
      const dx = next.x - prev.x;
      const dz = next.z - prev.z;
      const len = Math.hypot(dx, dz) || 1;
      const nx = -dz / len;
      const nz = dx / len;
      // Narrower and wider in places, and the two edges not quite parallel.
      const cap = capRow(i);
      const half = halfWidth * (0.82 + 0.28 * (0.5 + 0.5 * Math.sin(i * 0.17 + 0.6))) * (cap ? cap[1] : 1);
      const fringe = halfWidth / ROAD_HALF_WIDTH; // (a narrow way's ragged edge as narrow)
      for (const a of across) {
        const outer = Math.abs(a) === 1;
        const inner = Math.abs(a) === 0.7;
        // The solid stones end a little unevenly; the fringe beyond them reaches out a different way again.
        const w = a * half + Math.sign(a) * fringe * (cap ? cap[1] : 1) * (outer ? 0.75 + wander(i, a) * 0.55 : inner ? wander(i, a * 3) * 0.35 : 0);
        const x = p.x + nx * w;
        const z = p.z + nz * w;
        // (Over the highest of the ground round it — along the road and across — so the land's mesh, its triangles far bigger than
        // the road's, never bulges up through the stones between two of its points.)
        // (On the land's own surface right there — its points close enough that the ground can't bulge up between them; the depth
        // offset on the stones keeps what little does from showing through. Lifted to the highest of it only on a lot of uneven ground,
        // the road hung in the air over every dip.)
        const ground = groundAt(x, z);
        positions.push(x, ground + lift, z);
        // (Thinning out over a join with the sand track at either end — see buildRoad.)
        const ramp = cap ? cap[2] : Math.min(fade[0] > 0 ? Math.min(1, i / fade[0]) : 1, fade[1] > 0 ? Math.min(1, (line.length - 1 - i) / fade[1]) : 1);
        colors.push(1, 1, 1, outer ? 0 : ramp * ramp * (3 - 2 * ramp));
      }
      if (i > 0) {
        const a0 = (i - 1) * cols;
        const b0 = i * cols;
        for (let c = 0; c < cols - 1; c++) indices.push(a0 + c, b0 + c, a0 + c + 1, a0 + c + 1, b0 + c, b0 + c + 1);
      }
    });
    // Its rise and fall evened out along it (each point only ever raised: never into the ground), so it runs smooth, not in little steps.
    const rows = positions.length / 3 / cols;
    const raw = positions.filter((_, k) => k % 3 === 1);
    for (let i = 0; i < rows; i++)
      for (let c = 0; c < cols; c++) {
        let sum = 0;
        let n = 0;
        // (Over ~12 m and up to 14 cm: the walk-through found short dips and humps the road rode over step by step — 6 m and 3 cm
        // evened out almost nothing. Its stones' edges fade to nothing, so a little lift over a dip never shows as a gap.)
        for (let j = Math.max(0, i - 4); j <= Math.min(rows - 1, i + 4); j++, n++) sum += raw[j * cols + c];
        positions[(i * cols + c) * 3 + 1] = Math.max(raw[i * cols + c], Math.min(raw[i * cols + c] + 0.14, sum / n));
      }
    // (Over a ridge or a crest of the land's mesh between two of its points, raised that much — the grass never up through the stones.)
    liftOverCreases(positions, rows, cols, groundAt, lift);
    // Wound so the faces point up.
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
    const road = new Mesh(name, this.scene);
    data.applyToMesh(road);
    this.add(roadMat, road);
  }

  // ---------- Way signs ----------

  /**
   * Arrow-shaped way signs on the roads between the towns: a post wherever
   * roads meet outside a town (a fork, a country road branching off), with
   * an arrow along each road out of it naming where that road leads — and
   * one halfway along every road, pointing to both its ends. Every arrow
   * points the way its road actually goes from there. All the boards, posts
   * and names in the country merge into three draws.
   */
  private buildWaySigns() {
    const names = ["Kushtar", "Splifford", "Blazington", "Ganjagrad", "Dankonia"];
    const textMat = new LitMaterial("way-sign-names", this.scene);
    textMat.diffuseTexture = createWaySignAtlas(this.scene, names, 512, 92); // cells the boards' shape (5.6:1)
    textMat.specularColor = Color3.Black();
    textMat.emissiveColor = new Color3(0.12, 0.1, 0.08); // readable in the shade, and at night (faintly — not glowing)
    this.noShadow.add(textMat);

    type Post = { at: Point; arrows: { name: string; dir: Point }[] };
    const posts: Post[] = [];
    const unit = (from: Point, to: Point): Point => {
      const len = Math.hypot(to.x - from.x, to.z - from.z) || 1;
      return { x: (to.x - from.x) / len, z: (to.z - from.z) / len };
    };
    const postAt = (at: Point): Post => {
      const near = posts.find((p) => Math.hypot(p.at.x - at.x, p.at.z - at.z) < 25);
      if (near) return near;
      const post = { at, arrows: [] };
      posts.push(post);
      return post;
    };
    const arrow = (post: Post, name: string, dir: Point) => {
      if (!post.arrows.some((a) => a.name === name)) post.arrows.push({ name, dir });
    };
    const inSettlement = (p: Point) => Math.hypot(p.x, p.z) < 240 || Math.hypot(p.x - SPLIFFORD_CENTER.x, p.z - SPLIFFORD_CENTER.z) < 90 || townAt(p.x, p.z, 12) !== null;
    // Where roads meet: each road's ends that lie out in the country, plus every road passing through there.
    for (const road of NAMED_ROADS) {
      const L = road.line;
      for (const [end, far] of [
        [0, road.names[1]],
        [L.length - 1, road.names[0]],
      ] as const) {
        const at = L[end];
        if (inSettlement(at)) continue;
        const post = postAt(at);
        arrow(post, far, unit(at, L[end === 0 ? Math.min(L.length - 1, 8) : Math.max(0, end - 8)]));
        for (const other of NAMED_ROADS) {
          if (other === road) continue;
          const O = other.line;
          let best = -1;
          let bestD = 12;
          O.forEach((p, i) => {
            const d = Math.hypot(p.x - at.x, p.z - at.z);
            if (d < bestD) {
              bestD = d;
              best = i;
            }
          });
          if (best < 0) continue;
          if (best > 2) arrow(post, other.names[0], unit(O[best], O[Math.max(0, best - 8)]));
          if (best < O.length - 3) arrow(post, other.names[1], unit(O[best], O[Math.min(O.length - 1, best + 8)]));
        }
      }
      // Halfway along: both ways.
      const mid = Math.floor(L.length / 2);
      const post = postAt(L[mid]);
      arrow(post, road.names[0], unit(L[mid], L[mid - 8]));
      arrow(post, road.names[1], unit(L[mid], L[mid + 8]));
    }

    const BOARD = 4.2;
    const BOARD_H = 0.82;
    const THICK = 0.12;
    const STEP = 1.02;
    for (const post of posts) {
      // Off the road: of the spots round the meeting point, the one furthest from any road (the boards reach out over the verge, not the track).
      let at = post.at;
      let best = -1;
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        for (const r of [8, 11, 14]) {
          const p = { x: post.at.x + Math.sin(a) * r, z: post.at.z + Math.cos(a) * r };
          const clear = Math.min(distanceToRoad(p.x, p.z), 30) - r * 0.08; // a little closer is better, when equally clear
          if (clear > best && !isWater(p.x, p.z, 3)) {
            best = clear;
            at = p;
          }
        }
      }
      const y = sampleDrawnTerrainHeight(at.x, at.z) - 0.1;
      const top = 2.4 + post.arrows.length * STEP;
      this.cylinder(this.darkWood, at.x, y, at.z, 0.36, top + 0.6, 8);
      this.box(this.darkWood, at.x, y + top + 0.6, at.z, 0.56, 0.16, 0.56);
      this.cylinder(this.stone, at.x, y - 0.1, at.z, 1.3, 0.45, 8, 1.0); // a stone footing
      post.arrows.forEach((a, k) => {
        const h = y + top - k * STEP;
        const yaw = Math.atan2(-a.dir.z, a.dir.x); // local +X along the arrow
        const along = (d: number) => ({ x: at.x + a.dir.x * d, z: at.z + a.dir.z * d });
        const c = along(0.16 + BOARD / 2);
        this.box(this.planks, c.x, h - BOARD_H / 2, c.z, BOARD, BOARD_H, THICK, yaw);
        // The arrow's point: a flat triangle off the end of the board.
        const r = 0.62;
        const tip = MeshBuilder.CreateCylinder("village-part", { diameter: r * 2, height: THICK, tessellation: 3 }, this.scene);
        const tp = along(0.16 + BOARD + r / 2);
        tip.rotation.set(Math.PI / 2, yaw, 0);
        tip.position.set(tp.x, h, tp.z);
        tip.bakeCurrentTransformIntoVertices();
        this.add(this.planks, tip);
        // The name, on both faces (each reads left to right from its own side).
        const cell = names.indexOf(a.name);
        const tc = along(0.16 + BOARD / 2 + 0.05);
        for (const side of [-1, 1]) {
          const plane = MeshBuilder.CreatePlane("village-part", { width: BOARD - 0.3, height: BOARD_H - 0.12 }, this.scene);
          const uv = plane.getVerticesData(VertexBuffer.UVKind)!;
          for (let i = 1; i < uv.length; i += 2) uv[i] = 1 - (cell + 1) / names.length + uv[i] / names.length;
          plane.setVerticesData(VertexBuffer.UVKind, uv);
          // Facing out of this side of the board.
          const off = (THICK / 2 + 0.006) * side;
          plane.position.set(tc.x + Math.sin(yaw) * off, h, tc.z + Math.cos(yaw) * off);
          plane.rotation.y = yaw + (side === 1 ? Math.PI : 0);
          plane.bakeCurrentTransformIntoVertices();
          this.add(textMat, plane);
        }
      });
    }
  }

  // ---------- Along the road ----------

  /**
   * A few forgotten places along the road to Kushtar, to give the way some
   * life: a farmstead that fell in, a broken-down cart, a wayside shrine
   * with a candle burning, a few old graves, and a cold camp someone left
   * in a hurry. All static, merged with the rest of the village by
   * material — next to nothing per frame.
   */
  private buildLostPlaces() {
    const g = (x: number, z: number) => sampleTerrainHeight(x, z);
    // A farmstead fallen in: broken walls of different heights, a doorway gap, a collapsed beam, scattered stone.
    {
      const c = { x: -356, z: 36 };
      const y = g(c.x, c.z) - 0.3;
      this.box(this.stone, c.x - 3, y, c.z, 0.5, 2.6, 6, 0.08);
      this.box(this.stone, c.x + 3, y, c.z - 0.4, 0.5, 1.3, 5.2, 0.08);
      this.box(this.stone, c.x - 1.6, y, c.z - 3, 3, 1.9, 0.5, 0.08);
      this.box(this.stone, c.x + 2.2, y, c.z - 3, 1.4, 0.9, 0.5, 0.08);
      this.box(this.stone, c.x + 0.4, y, c.z + 3, 6, 0.7, 0.5, 0.08);
      this.box(this.darkWood, c.x, y + 0.6, c.z, 0.3, 0.3, 6.6, 0.4, 0.35);
      for (let i = 0; i < 7; i++) this.box(this.stone, c.x - 4 + i * 1.4, g(c.x - 4 + i * 1.4, c.z + 4.2 + (i % 3)) - 0.15, c.z + 4.2 + (i % 3), 0.5, 0.35, 0.45, i * 0.7);
      this.solid(c.x - 3, c.z, 0.5, 6, y, 2.6, 0.08);
      this.solid(c.x - 1.6, c.z - 3, 3, 0.5, y, 1.9, 0.08);
    }
    // A cart off the road, one wheel off, tipped on its axle.
    {
      const c = { x: -296, z: 31 };
      const y = g(c.x, c.z);
      this.box(this.planks, c.x, y + 0.35, c.z, 1.6, 0.25, 3, 0.5, 0.12);
      this.box(this.planks, c.x - 0.8, y + 0.6, c.z, 0.08, 0.5, 3, 0.5);
      this.box(this.planks, c.x + 0.8, y + 0.45, c.z, 0.08, 0.45, 3, 0.5);
      const wheel = MeshBuilder.CreateCylinder("village-part", { diameter: 1.1, height: 0.12, tessellation: 12 }, this.scene);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(c.x - 0.95, y + 0.55, c.z - 0.4);
      wheel.bakeCurrentTransformIntoVertices();
      this.add(this.darkWood, wheel);
      const fallen = MeshBuilder.CreateCylinder("village-part", { diameter: 1.1, height: 0.12, tessellation: 12 }, this.scene);
      fallen.position.set(c.x + 1.9, y + 0.07, c.z + 0.9);
      fallen.bakeCurrentTransformIntoVertices();
      this.add(this.darkWood, fallen);
      this.box(this.darkWood, c.x + 0.3, y + 0.15, c.z - 2.2, 0.55, 0.55, 0.55, 0.3); // a dropped crate
      this.solid(c.x, c.z, 1.8, 3.2, y, 1, 0.5);
    }
    // A wayside shrine: a stone pillar under a little roof, a candle burning in its niche.
    {
      const c = { x: -270, z: 46 };
      const y = g(c.x, c.z);
      this.box(this.stone, c.x, y - 0.2, c.z, 0.9, 0.4, 0.9);
      this.box(this.stone, c.x, y + 0.2, c.z, 0.55, 1.6, 0.55);
      this.cylinder(this.darkWood, c.x, y + 1.8, c.z, 1.15, 0.55, 4, 0); // a little four-sided roof
      this.cylinder(this.lanternGlow, c.x, y + 1.25, c.z - 0.29, 0.08, 0.16, 6);
      this.box(this.flowerColors[0], c.x - 0.3, y + 0.0, c.z - 0.55, 0.14, 0.14, 0.14);
      this.box(this.flowerColors[1], c.x + 0.25, y + 0.0, c.z - 0.6, 0.14, 0.14, 0.14);
      this.solid(c.x, c.z, 0.9, 0.9, y, 2);
    }
    // Old graves under a lone tree's shadow: leaning headstones, a fallen one, a broken fence.
    {
      const c = { x: -336, z: 70 };
      for (let i = 0; i < 4; i++) {
        const x = c.x + i * 1.6;
        const z = c.z + (i % 2) * 0.6;
        this.box(this.stone, x, g(x, z) - 0.1, z, 0.6, 0.85 + (i % 3) * 0.15, 0.16, 0.1 * (i - 1.5), (i - 1.5) * 0.07);
        this.box(this.dirt, x, g(x, z) - 0.05, z - 0.9, 0.7, 0.12, 1.5);
      }
      this.box(this.stone, c.x + 7, g(c.x + 7, c.z) + 0.05, c.z + 0.3, 0.6, 0.16, 0.85, 0.3); // the fallen one
      for (let i = 0; i < 5; i++) {
        if (i === 2) continue; // broken
        this.box(this.darkWood, c.x - 1.4 + i * 2.2, g(c.x - 1.4 + i * 2.2, c.z - 2.4), c.z - 2.4, 0.1, 0.8, 0.1);
      }
      this.box(this.darkWood, c.x - 1.4, g(c.x, c.z - 2.4) + 0.6, c.z - 2.4, 4.4, 0.08, 0.06);
    }
    // A cold camp: a sagging tent, a ring of stones round dead ashes, a log to sit on.
    {
      const c = { x: -240, z: 27 };
      const y = g(c.x, c.z);
      // A tent of plain canvas, its poles and pegs.
      const canvas = this.flat("village-tent-canvas", new Color3(0.62, 0.55, 0.4));
      this.add(canvas, tentMesh(this.scene, c.x - 2.4, y + 0.02, c.z + 1.4, 0.4, 2.7, 1.85, 3.3));
      for (const z of [1.67, -1.67]) {
        this.cylinder(this.darkWood, c.x - 2.4 + Math.sin(0.4) * z, y, c.z + 1.4 + Math.cos(0.4) * z, 0.07, 1.9, 5);
        this.box(this.darkWood, c.x - 2.4 + Math.sin(0.4) * z * 1.6, y, c.z + 1.4 + Math.cos(0.4) * z * 1.6, 0.06, 0.18, 0.06);
      }
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        this.box(this.stone, c.x + Math.sin(a) * 0.7, y - 0.05, c.z + Math.cos(a) * 0.7, 0.3, 0.2, 0.25, a);
      }
      this.cylinder(this.darkWood, c.x, y - 0.05, c.z, 0.9, 0.08, 10); // the ashes
      const log = MeshBuilder.CreateCylinder("village-part", { diameter: 0.4, height: 2, tessellation: 8 }, this.scene);
      log.rotation.z = Math.PI / 2;
      log.rotation.y = -0.5;
      log.position.set(c.x + 1.2, y + 0.2, c.z - 1.3);
      log.bakeCurrentTransformIntoVertices();
      this.add(this.darkWood, log);
      this.solid(c.x - 2.4, c.z + 1.4, 3, 2.4, y, 1.8, 0.4);
    }
  }

  /** The old watchtower on its rise north of the road — and the cage beside it (Chapter Four). */
  private buildWatchtower() {
    const t = WATCHTOWER;
    const y = sampleTerrainHeight(t.x, t.z) - 0.4;
    this.cylinder(this.stone, t.x, y, t.z, 6.4, 12, 16, 5.8);
    // Crenellations round the top.
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      this.box(this.stone, t.x + Math.sin(a) * 2.9, y + 12, t.z + Math.cos(a) * 2.9, 0.9, 0.9, 0.6, a);
    }
    this.box(this.planks, t.x, y + 11.7, t.z, 5.6, 0.25, 5.6);
    // A doorway (dark) facing the road.
    this.box(this.darkWood, t.x, y, t.z - 3.05, 1.4, 2.4, 0.2);
    this.solid(t.x, t.z, 6.2, 6.2, y, 12);

    // The cage: a wooden frame with bars, south-east of the tower.
    const c = { x: t.x + 7, z: t.z - 5 };
    const cy = sampleTerrainHeight(c.x, c.z);
    this.box(this.darkWood, c.x, cy, c.z, 3.2, 0.2, 3.2);
    this.box(this.darkWood, c.x, cy + 2.6, c.z, 3.2, 0.2, 3.2);
    for (let i = 0; i <= 6; i++) {
      const s = -1.5 + i * 0.5;
      for (const [x, z] of [
        [c.x + s, c.z - 1.5],
        [c.x + s, c.z + 1.5],
        [c.x - 1.5, c.z + s],
        [c.x + 1.5, c.z + s],
      ])
        this.cylinder(this.darkWood, x, cy + 0.2, z, 0.1, 2.4, 5);
    }
    this.solid(c.x, c.z, 3.2, 3.2, cy, 2.8);
    // A campfire ring of stones out front.
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const f = { x: t.x + 1 + Math.sin(a) * 0.8, z: t.z - 9 + Math.cos(a) * 0.8 };
      this.box(this.stone, f.x, sampleTerrainHeight(f.x, f.z), f.z, 0.4, 0.3, 0.4, a);
    }
  }

  /** Merges every part into one mesh per material. */
  private flush() {
    let i = 0;
    for (const [material, meshes] of this.parts) {
      // Merging needs every piece to carry the same vertex attributes: positions, normals and UVs, nothing else.
      const fades = this.fading.has(material);
      for (const m of meshes) {
        for (const kind of m.getVerticesDataKinds()) {
          if (kind !== VertexBuffer.PositionKind && kind !== VertexBuffer.NormalKind && kind !== VertexBuffer.UVKind && !(fades && kind === VertexBuffer.ColorKind)) m.removeVerticesData(kind);
        }
        if (!m.isVerticesDataPresent(VertexBuffer.UVKind)) m.setVerticesData(VertexBuffer.UVKind, new Float32Array(m.getTotalVertices() * 2));
      }
      const merged = meshes.length === 1 ? meshes[0] : Mesh.MergeMeshes(meshes, true, true, undefined, false, false);
      if (!merged) continue;
      merged.name = `village-${i++}`;
      merged.material = material;
      if (fades) {
        heightBlendEdge(material);
        merged.hasVertexAlpha = true;
        merged.alphaIndex = this.fading.get(material)!; // the road first, the earth over it — and both before anything else see-through
      }
      const tile = this.tiled.get(material);
      if (tile) applyWorldScaledUV(merged, tile);
      // Where a road runs through the snow (Ganjagrad's climate), it's a trodden snow path.
      if (material === this.roadMat || material === this.sandMat) {
        const pos = merged.getVerticesData(VertexBuffer.PositionKind)!;
        const snow = new Float32Array(pos.length / 3);
        for (let v = 0; v < snow.length; v++) {
          // (The same reckoning as the ground's — see TerrainBuilder — so no road runs grey through green land; and only so much: its stones still show under the trodden snow.)
          const { climate, weight } = climateAt(pos[v * 3], pos[v * 3 + 2]);
          snow[v] = climate === "snow" ? smoothstep(0.05, 0.55, weight) * 0.68 : 0;
        }
        addSnowCover(merged, material as PBRMaterial, snow, SNOW_PATH);
      }
      merged.isPickable = false;
      merged.receiveShadows = true;
      merged.freezeWorldMatrix();
      if (material !== this.lanternGlow && material !== this.dirt && material !== this.pebbles && material !== this.roadMat && material !== this.sandMat && !this.noShadow.has(material))
        this.shadows?.addShadowCaster(merged);
    }
    this.parts.clear();
  }
}

/** Whether a road's point is in a place's own streets (a town, a hamlet, the capital, Splifford) — pebbled there, sand between. */
/** How many road points (3 m apart) a pebbled street and a sand track overlap where they meet. */
const ROAD_JOIN = 8; // (points — ~24 m: a long, soft change from the highway's setts to a place's cobbles)

function inPlace(p: Point): boolean {
  return (
    townAt(p.x, p.z, 12) !== null ||
    hamletAt(p.x, p.z, 10) !== null ||
    Math.hypot(p.x, p.z) < CITY_RADIUS + 10 ||
    Math.hypot(p.x - SPLIFFORD_CENTER.x, p.z - SPLIFFORD_CENTER.z) < SPLIFFORD_FLAT_RADIUS + 15
  );
}
