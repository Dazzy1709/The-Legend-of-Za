// src/babylon/world/HashenzaBuilder.ts
// Hashenza, the lagoon city past the Long Lake (its plan is
// content/world/hashenza): islands with canals for streets, each with a
// paved walk round its edge and tall narrow houses — stucco in faded
// ochre, terracotta, rose and cream, or bare old brick — straight up from
// the walk, under red tiled roofs and funnel chimneys. A Grand Canal winds
// through under a great arched bridge, little humpbacked bridges join the
// islands, thin iron railings line the walks, a piazza by the lagoon has
// its bell tower, a five-domed basilica stands behind it and the doge's
// arcaded palace across the canal's mouth. The great bridge from the
// mainland climbs in a high arch over the Long Lake between two tall
// pylons, hung from fans of steel cables, from a gate on a
// little plaza on the shore. Gondolas, mooring posts, tall ships in the
// lagoon and the channel, and a lighthouse at its mouth.
//
// Its stone, brick, tiles and paving are the capital's own texture sets
// (the same textures in memory, only tinted), and every piece is written
// straight into one batch per material — no throwaway meshes (see fastBox
// for why that matters on a phone). The houses have no colliders: the
// plan says where they stand (hashenzaSolid).

import { LitMaterial } from "./LitMaterial";
import { Color3, CreateBoxVertexData, Mesh, Scene, VertexData, type Material, type PBRMaterial } from "@babylonjs/core";
import { LAGOON, SEA_CHANNEL } from "../../content/world/lagoon";
import {
  HASHENZA_SHOPS,
  BASILICA,
  BLOCK_U,
  BLOCK_W,
  CAMPANILE,
  CANAL,
  CITY_BRIDGES,
  CITY_RADIUS,
  CITY_YAW,
  HOUSES,
  HOUSE_U,
  HOUSE_W,
  ISLANDS,
  LOGGIA,
  MAINLAND_END,
  MAINLAND_PLAZA,
  MAIN_BRIDGE,
  PALAZZO,
  PAVING_HEIGHT,
  PIAZZA,
  QUAY_HEIGHT,
  RAILING_INSET,
  LANDING_SQUARE,
  onLandingSquare,
  bridgeDeck,
  grandCanal,
  planToWorld,
  type CityBridge,
  type Island,
} from "../../content/world/hashenza";
import { LAKE_LEVEL, causewayDeck, sampleDrawnTerrainHeight, sampleTerrainHeight } from "./TerrainBuilder";
import { createPbrTextureSetMaterial } from "./PbrTextureSet";
import { applyWorldScaledUV } from "./UvUtils";
import { createGateSignTexture, createShopSignTexture } from "./TextureFactory";

/** Out to here it's drawn — from the lake's shores and the hills round it, not from the far side of the realm. */
const DRAW_DISTANCE = 1800;
/** The water's surface (as RiverBuilder draws it), the top of the islands' stone edges, and their paving. */
const WATER_Y = LAKE_LEVEL - 0.22;
const QUAY_Y = LAKE_LEVEL + QUAY_HEIGHT;
const PAVE_Y = LAKE_LEVEL + PAVING_HEIGHT;

class Batch {
  positions: number[] = [];
  normals: number[] = [];
  uvs: number[] = [];
  indices: number[] = [];
  /** World metres per texture repeat, for the textured ones (their UVs are worked out from the world at the end). */
  constructor(
    readonly material: Material,
    readonly tile = 0,
  ) {}
}

let unitBox: { positions: number[]; normals: number[]; uvs: number[]; indices: number[] } | null = null;

function rand(x: number, z: number, k: number): number {
  const v = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453;
  return v - Math.floor(v);
}

type Part = "stone" | "quay" | "paving" | "roof" | "brick" | "lead" | "dark" | "sail" | "wood" | "rock" | "glass" | "lit" | "shutter" | "loggia" | "pool";

export class HashenzaBuilder {
  private batches: Batch[] = [];
  private lamp: LitMaterial;
  private litWindows: LitMaterial;
  private sign: LitMaterial | null = null;
  private m: Record<Part, Batch>;
  /** The houses' walls: stucco in four colours, and bare brick. */
  private walls: Batch[];
  private lampBatch: Batch;
  /** The great bridge's cables: pale steel. */
  private cables: Batch;
  private readonly yaw = CITY_YAW;

  constructor(private scene: Scene) {
    const add = (b: Batch) => {
      this.batches.push(b);
      return b;
    };
    const flat = (name: string, color: [number, number, number]) => {
      const mat = new LitMaterial(`hashenza-${name}`, scene);
      mat.diffuseColor = new Color3(...color);
      mat.specularColor = Color3.Black();
      mat.backFaceCulling = false; // its pieces are written by hand, whichever way they wind
      return add(new Batch(mat));
    };
    // The capital's texture sets (already loaded for its buildings), tinted.
    const pbr = (name: string, set: string, diffuse: string, normal: string | undefined, tile: number, tint: [number, number, number], roughness?: string) => {
      const mat = createPbrTextureSetMaterial(scene, { name: set, diffuseFile: diffuse, normalFile: normal, roughnessFile: roughness, uScale: 1, vScale: 1 });
      mat.name = `hashenza-${name}`;
      (mat as PBRMaterial).albedoColor = new Color3(...tint);
      mat.backFaceCulling = false;
      return add(new Batch(mat, tile));
    };
    const stucco = (name: string, tint: [number, number, number]) => pbr(name, "stone_tile_wall", "stone_tile_wall_diff_1k.jpg", "stone_tile_wall_nor_gl_1k.png", 3, tint);
    this.m = {
      stone: stucco("stone", [1.5, 1.47, 1.4]),
      quay: pbr("quay", "stone_wall_05", "stone_wall_05_diff_1k.jpg", "stone_wall_05_nor_gl_1k.png", 2.5, [1.05, 1.02, 0.95]),
      paving: pbr("paving", "medieval_blocks_03", "medieval_blocks_03_diff_1k.jpg", "medieval_blocks_03_nor_gl_1k.png", 3, [1.2, 1.12, 1.0]),
      roof: pbr("roof", "roof_tiles_14", "roof_tiles_14_diff_1k.jpg", undefined, 2.2, [1.15, 0.85, 0.75], "roof_tiles_14_rough_1k.jpg"),
      brick: pbr("brick", "mossy_brick", "mossy_brick_diff_1k.jpg", "mossy_brick_nor_gl_1k.png", 2.5, [1.15, 1.0, 0.92]),
      wood: pbr("wood", "weathered_planks", "weathered_planks_diff_1k.jpg", "weathered_planks_nor_gl_1k.png", 2, [0.9, 0.85, 0.8]),
      lead: flat("lead", [0.42, 0.58, 0.52]),
      dark: flat("dark", [0.07, 0.07, 0.08]),
      sail: flat("sail", [0.93, 0.89, 0.8]),
      rock: flat("rock", [0.42, 0.4, 0.37]),
      glass: flat("glass", [0.1, 0.12, 0.14]),
      lit: flat("lit", [0.16, 0.15, 0.12]),
      shutter: flat("shutter", [0.22, 0.38, 0.27]),
      // The back wall of an arcade, in its own shade (black read as a hole straight through the building).
      loggia: stucco("loggia", [0.78, 0.62, 0.56]),
      // A fountain's water: the lagoon's green-blue, with a little shine.
      pool: (() => {
        const b = flat("pool", [0.16, 0.32, 0.36]);
        (b.material as LitMaterial).specularColor = new Color3(0.45, 0.5, 0.5);
        return b;
      })(),
    };
    this.litWindows = this.m.lit.material as LitMaterial;
    this.walls = [stucco("ochre", [1.45, 1.05, 0.6]), stucco("terracotta", [1.35, 0.72, 0.52]), stucco("rose", [1.42, 0.95, 0.88]), stucco("cream", [1.5, 1.4, 1.15]), this.m.brick];
    this.lamp = new LitMaterial("hashenza-lamp", scene);
    this.lamp.diffuseColor = new Color3(1, 0.9, 0.6);
    this.lamp.emissiveColor = new Color3(0.3, 0.25, 0.15);
    this.lamp.specularColor = Color3.Black();
    this.lamp.backFaceCulling = false;
    this.lampBatch = add(new Batch(this.lamp));
    this.cables = flat("cable", [0.78, 0.8, 0.82]);

    this.buildCity();
    this.buildShops();
    this.buildLandingSquare();
    this.buildCauseway();
    this.buildLighthouse(this.lampBatch);
    this.buildShips();
    this.flush();
  }

  /** Windows and lamps lit after dark (0 by day … 1 at night), like the other towns'. */
  setNightIntensity(night: number) {
    const c = Math.max(0, Math.min(1, night));
    this.litWindows.emissiveColor.set(c * 0.95, c * 0.78, c * 0.45);
    this.lamp.emissiveColor.set(0.3 + c * 0.7, 0.25 + c * 0.65, 0.15 + c * 0.4);
    this.sign?.emissiveColor.set(0.15 + c * 0.25, 0.13 + c * 0.2, 0.1 + c * 0.12);
  }

  // ---------- The city ----------

  /** The shops (content/world/hashenza's HASHENZA_SHOPS): over each one's door a lit sign and a striped canvas awning. */
  private buildShops() {
    const awning = new Batch(this.flatMat("hashenza-awning", [0.55, 0.14, 0.12]));
    const awningPale = new Batch(this.flatMat("hashenza-awning-pale", [0.92, 0.86, 0.72]));
    this.batches.push(awning, awningPale);
    for (const shop of HASHENZA_SHOPS) {
      const signMat = new LitMaterial(`hashenza-shop-sign-${shop.kind}`, this.scene);
      const tex = createShopSignTexture(this.scene, shop.title, 512, 224);
      signMat.diffuseTexture = tex;
      signMat.emissiveTexture = tex;
      signMat.emissiveColor = new Color3(0.22, 0.22, 0.22);
      signMat.specularColor = Color3.Black();
      const signBatch = new Batch(signMat);
      this.batches.push(signBatch);
      const signW = Math.min(shop.house.width - 0.6, 4.4);
      // Just proud of the facade, above the ground-floor string course.
      this.quad(signBatch, shop.front.x + shop.out.x * 0.08, PAVE_Y + 3.85, shop.front.z + shop.out.z * 0.08, signW, signW * (224 / 512), shop.yaw, true);
      // The awning: canvas strips sloping out over the door, alternately red and pale.
      const strips = 7;
      const across = Math.min(shop.house.width - 0.4, 5);
      for (let k = 0; k < strips; k++) {
        const along = -across / 2 + (k + 0.5) * (across / strips);
        const sideX = Math.cos(shop.yaw) * along;
        const sideZ = -Math.sin(shop.yaw) * along;
        const x = shop.front.x + shop.out.x * 0.75 + sideX;
        const z = shop.front.z + shop.out.z * 0.75 + sideZ;
        this.box(k % 2 ? awningPale : awning, x, PAVE_Y + 2.95, z, across / strips, 0.06, 1.5, shop.yaw, -0.3);
      }
    }
  }

  /** A plain flat-coloured material (no texture). */
  private flatMat(name: string, c: [number, number, number]): LitMaterial {
    const m = new LitMaterial(name, this.scene);
    m.diffuseColor = new Color3(...c);
    m.specularColor = new Color3(0.05, 0.05, 0.05);
    m.backFaceCulling = false;
    return m;
  }

  private at(u: number, w: number): { x: number; z: number } {
    return planToWorld(u, w);
  }

  private buildCity() {
    for (const s of ISLANDS) {
      this.island(s.u, s.w);
      this.railing(s);
      if (s.kind === "piazza") this.buildPiazza(s.u, s.w);
      else if (s.kind === "palazzo") this.buildPalazzo(s.u, s.w);
      else if (s.kind === "basilica") this.buildBasilica(s.u, s.w);
      else this.buildHouses(s);
      // A gondola or two in the canal beside it.
      if (rand(s.u, s.w, 5) < 0.4) {
        const u = s.u + (rand(s.u, s.w, 6) - 0.5) * (BLOCK_U - 12);
        const p = this.at(u, s.w + BLOCK_W / 2 + CANAL * 0.32);
        this.gondola(p.x, p.z, this.yaw + (rand(s.u, s.w, 7) - 0.5) * 0.2);
      }
    }
    for (const b of CITY_BRIDGES) if (b.kind !== "main") this.bridge(b);
    // Gondolas on the Grand Canal itself, and a few moored off the piazza.
    for (let k = 0; k < 7; k++) {
      const u = -110 + k * 36 + rand(k, 1, 8) * 10;
      const p = this.at(u, grandCanal(u) + (rand(k, 2, 9) - 0.5) * 10);
      this.gondola(p.x, p.z, this.yaw + Math.cos(u / 52 + 0.4) * 0.55 + (k % 2 ? Math.PI : 0));
    }
    for (let k = 0; k < 5; k++) {
      const p = this.at(PIAZZA.u + BLOCK_U / 2 + 5, PIAZZA.w - 10 + k * 5);
      this.gondola(p.x, p.z, this.yaw + Math.PI / 2);
      this.post(this.at(PIAZZA.u + BLOCK_U / 2 + 2.5, PIAZZA.w - 12.5 + k * 5), 4.5);
    }
    // Mooring posts across the lagoon, in threes, marking the ways in.
    for (let k = 0; k < 36; k++) {
      const a = (k / 36) * Math.PI * 2;
      const r = CITY_RADIUS + 14 + rand(k, 3, 10) * 22;
      if (onLandingSquare(Math.cos(a) * r, Math.sin(a) * r, 3)) continue; // (none through the arrival square)
      const c = this.at(Math.cos(a) * r, Math.sin(a) * r);
      for (let n = 0; n < 3; n++) this.post({ x: c.x + Math.sin(n * 2.1) * 0.5, z: c.z + Math.cos(n * 2.1) * 0.5 }, 5 + n * 0.4, 0.12 * (n - 1));
    }
  }

  /** An island: its stone edge from the lagoon floor up a little above the water, paved across the top. */
  private island(u: number, w: number) {
    const c = this.at(u, w);
    const bottom = WATER_Y - 3;
    this.box(this.m.quay, c.x, bottom, c.z, BLOCK_W, QUAY_Y - bottom, BLOCK_U, this.yaw);
    this.box(this.m.paving, c.x, QUAY_Y - 0.05, c.z, BLOCK_W - 0.4, PAVE_Y - QUAY_Y + 0.05, BLOCK_U - 0.4, this.yaw);
    // A kerb of pale stone along the water's edge.
    for (const s of [-1, 1]) {
      const a = this.at(u, w + s * (BLOCK_W / 2 - 0.2));
      this.box(this.m.stone, a.x, PAVE_Y - 0.02, a.z, 0.45, 0.14, BLOCK_U, this.yaw);
      const b = this.at(u + s * (BLOCK_U / 2 - 0.2), w);
      this.box(this.m.stone, b.x, PAVE_Y - 0.02, b.z, BLOCK_W, 0.14, 0.45, this.yaw);
    }
  }

  /** Tall narrow houses filling an island inside its walk (content/world/hashenza's HOUSES), back to back in two rows, each facing out over the walk and the canal. */
  private buildHouses(s: Island) {
    for (const h of HOUSES.get(s) ?? []) {
      const c = this.at(h.u, h.w);
      const wall = this.walls[h.wall];
      // Its front (local +Z) out over the walk on this side.
      const yaw = this.yaw + (h.side > 0 ? Math.PI / 2 : -Math.PI / 2);
      this.box(wall, c.x, PAVE_Y, c.z, h.width - 0.12, h.tall, h.depth - 0.1, yaw);
      // A string course between the ground floor and the rest, a stone cornice, a low tiled roof.
      this.box(this.m.stone, c.x, PAVE_Y + 3.6, c.z, h.width, 0.22, h.depth + 0.06, yaw);
      this.box(this.m.stone, c.x, PAVE_Y + h.tall, c.z, h.width + 0.2, 0.35, h.depth + 0.2, yaw);
      this.prism(this.m.roof, c.x, PAVE_Y + h.tall + 0.35, c.z, h.width + 0.5, h.depth + 0.5, h.roofH, yaw);
      // Its front: a door on the walk, a row of windows on every floor above (shuttered on some houses), now and then a balcony.
      const front = this.at(h.u, s.w + h.side * (HOUSE_W / 2 + 0.03));
      this.facade(front.x, front.z, yaw, h.width, h.tall, h.seed, true);
      // The houses at each end of the row look along the island too.
      for (const [isEnd, e] of [
        [h.first, -1],
        [h.last, 1],
      ] as [boolean, number][]) {
        if (!isEnd) continue;
        const p = this.at(h.u + e * (h.width / 2 + 0.03), h.w);
        this.facade(p.x, p.z, this.yaw + (e > 0 ? 0 : Math.PI), h.depth, h.tall, rand(h.u, h.w, 15 + e), false);
      }
      // Venetian chimneys: a tall flue opening into a funnel.
      if (h.chimney) {
        const ch = this.at(h.chimney.u, h.chimney.w);
        const top = PAVE_Y + h.tall + 0.6;
        this.cylinder(this.m.brick, ch.x, top, ch.z, 0.55, 0.55, 2.2, 6);
        this.cylinder(this.m.brick, ch.x, top + 2.2, ch.z, 0.55, 1.3, 1.1, 6);
      }
    }
  }

  /** A thin iron railing round an island's edge — posts, a top rail and a middle rail — open wherever a bridge comes down (or the arrival square joins it). */
  private railing(s: Island) {
    const hu = BLOCK_U / 2 - RAILING_INSET;
    const hw = BLOCK_W / 2 - RAILING_INSET;
    this.railingRound(
      [
        [s.u - hu, s.w - hw, s.u + hu, s.w - hw],
        [s.u + hu, s.w - hw, s.u + hu, s.w + hw],
        [s.u + hu, s.w + hw, s.u - hu, s.w + hw],
        [s.u - hu, s.w + hw, s.u - hu, s.w - hw],
      ],
      (u, w) => s === LANDING_SQUARE.island && onLandingSquare(u, w, 0.6),
    );
  }

  /** Railing along each edge (plan coordinates, from → to), in runs between the bridges' feet and anywhere `open` says. */
  private railingRound(edges: [number, number, number, number][], open: (u: number, w: number) => boolean = () => false) {
    const atFoot = (p: { x: number; z: number }) => CITY_BRIDGES.some((b) => [b.a, b.b].some((e) => Math.hypot(p.x - e.x, p.z - e.z) < b.width / 2 + 1.6));
    for (const [u0, w0, u1, w1] of edges) {
      const len = Math.hypot(u1 - u0, w1 - w0);
      const steps = Math.ceil(len / 0.6);
      const along = (t: number) => ({ u: u0 + ((u1 - u0) * t) / len, w: w0 + ((w1 - w0) * t) / len });
      // Runs of railing between the gaps.
      let runStart: number | null = null;
      const close = (end: number) => {
        if (runStart === null) return;
        const t0 = runStart;
        runStart = null;
        if (end - t0 < 0.5) return;
        const ea = along(t0);
        const eb = along(end);
        const pa = this.at(ea.u, ea.w);
        const pb = this.at(eb.u, eb.w);
        const mid = { x: (pa.x + pb.x) / 2, z: (pa.z + pb.z) / 2 };
        const yaw = Math.atan2(pb.x - pa.x, pb.z - pa.z);
        const run = end - t0;
        this.box(this.m.dark, mid.x, PAVE_Y + 1.0, mid.z, 0.07, 0.07, run, yaw);
        this.box(this.m.dark, mid.x, PAVE_Y + 0.5, mid.z, 0.04, 0.04, run, yaw);
        const posts = Math.max(1, Math.round(run / 2.4));
        for (let k = 0; k <= posts; k++) {
          const p = { x: pa.x + ((pb.x - pa.x) * k) / posts, z: pa.z + ((pb.z - pa.z) * k) / posts };
          this.box(this.m.dark, p.x, PAVE_Y, p.z, 0.07, 1.05, 0.07, yaw);
        }
      };
      for (let k = 0; k <= steps; k++) {
        const t = (k / steps) * len;
        const e = along(t);
        if (atFoot(this.at(e.u, e.w)) || open(e.u, e.w)) close(t);
        else if (runStart === null) runStart = t;
      }
      close(len);
    }
  }

  /**
   * The arrival square where the great bridge comes down: a broad paved platform before the doge's palace, railed along the water,
   * with a fountain in its middle, lamp posts and benches round it and two tall flagpoles either side of the bridge's foot.
   */
  private buildLandingSquare() {
    const q = LANDING_SQUARE;
    const um = (q.u0 + q.u1) / 2;
    const wm = (q.w0 + q.w1) / 2;
    const lenU = q.u1 - q.u0;
    const lenW = q.w1 - q.w0;
    const c = this.at(um, wm);
    const bottom = WATER_Y - 3;
    this.box(this.m.quay, c.x, bottom, c.z, lenW, QUAY_Y - bottom, lenU + 0.6, this.yaw);
    this.box(this.m.paving, c.x, QUAY_Y - 0.05, c.z, lenW - 0.4, PAVE_Y - QUAY_Y + 0.05, lenU + 0.4, this.yaw);
    const i = RAILING_INSET;
    this.railingRound([
      [q.u0, q.w0 + i, q.u1 - i, q.w0 + i],
      [q.u1 - i, q.w0 + i, q.u1 - i, q.w1 - i],
      [q.u1 - i, q.w1 - i, q.u0, q.w1 - i],
    ]);
    // The fountain: a round stone basin, water in it, and a column with a smaller bowl spilling over.
    this.cylinder(this.m.stone, c.x, PAVE_Y, c.z, 9, 9, 0.8, 24);
    this.cylinder(this.m.pool, c.x, PAVE_Y + 0.6, c.z, 8.2, 8.2, 0.22, 24);
    this.cylinder(this.m.stone, c.x, PAVE_Y, c.z, 1, 0.8, 3.4, 10);
    this.cylinder(this.m.stone, c.x, PAVE_Y + 3.2, c.z, 1.2, 3.2, 0.6, 16);
    this.cylinder(this.m.lead, c.x, PAVE_Y + 3.8, c.z, 0.5, 0.2, 1.4, 8);
    // Lamp posts round the edge, and benches facing the fountain.
    // (Along its railing, out of everyone's way.)
    for (const [du, dw] of [
      [lenU / 2 - 0.9, -lenW / 2 + 0.9],
      [lenU / 2 - 0.9, lenW / 2 - 0.9],
      [0, -lenW / 2 + 0.9],
      [0, lenW / 2 - 0.9],
    ])
      this.lampPost(this.at(um + du, wm + dw), PAVE_Y);
    for (const [du, dw, turn] of [
      [0, -10, 0],
      [0, 10, Math.PI],
      [-9, 0, Math.PI / 2],
      [9, 0, -Math.PI / 2],
    ]) {
      const p = this.at(um + du, wm + dw);
      this.box(this.m.stone, p.x, PAVE_Y, p.z, 3, 0.5, 0.8, this.yaw + turn);
    }
    // Flagpoles either side of where the bridge comes down, each flying a long pennant.
    for (const s of [-1, 1]) {
      const p = this.at(q.u1 - 4, wm + s * 9);
      this.cylinder(this.m.stone, p.x, PAVE_Y, p.z, 1.2, 1.2, 0.8, 10);
      this.cylinder(this.m.dark, p.x, PAVE_Y + 0.8, p.z, 0.28, 0.14, 16, 8);
      const f = this.at(q.u1 - 4, wm + s * 9 + 1.6);
      this.box(this.walls[1], f.x, PAVE_Y + 13.4, f.z, 3, 2, 0.05, this.yaw);
    }
  }

  /**
   * A house front's openings, on a wall whose middle at walk level is (x, z), facing `yaw`: a door (if `door`) and a row of windows
   * on every floor above — each a dark pane (a few lit at night) with a pale stone sill, shutters on some houses — and sometimes a balcony.
   */
  private facade(x: number, z: number, yaw: number, width: number, tall: number, seed: number, door: boolean) {
    const right = { x: Math.cos(yaw), z: -Math.sin(yaw) };
    const out = { x: Math.sin(yaw), z: Math.cos(yaw) };
    const cols = Math.max(1, Math.floor((width - 0.8) / 2.3));
    const floors = Math.max(1, Math.floor((tall - 4.2) / 3.1));
    const shutters = seed < 0.45;
    if (door) this.quad(this.m.dark, x + out.x * 0.01, PAVE_Y, z + out.z * 0.01, 1.3, 2.4, yaw);
    for (let f = 0; f < floors; f++) {
      const y = PAVE_Y + 4.4 + f * 3.1;
      for (let k = 0; k < cols; k++) {
        const along = (k - (cols - 1) / 2) * (width / cols);
        const wx = x + right.x * along + out.x * 0.02;
        const wz = z + right.z * along + out.z * 0.02;
        const lit = rand(wx, y, 21) < 0.32;
        this.quad(lit ? this.m.lit : this.m.glass, wx, y, wz, 0.95, 1.65, yaw);
        this.quad(this.m.stone, wx + out.x * 0.01, y - 0.16, wz + out.z * 0.01, 1.2, 0.16, yaw);
        if (shutters) for (const s of [-1, 1]) this.quad(this.m.shutter, wx + right.x * s * 0.72 + out.x * 0.01, y, wz + right.z * s * 0.72 + out.z * 0.01, 0.46, 1.65, yaw);
      }
      if (f === 0 && door && seed > 0.6) this.box(this.m.stone, x + out.x * 0.55, y - 0.3, z + out.z * 0.55, Math.min(width * 0.6, 3.6), 0.18, 1.1, yaw);
    }
  }

  /** The piazza: open paving with the bell tower at its corner by the water, its loggia, and two columns on the water's edge. */
  private buildPiazza(u: number, w: number) {
    const t = this.at(CAMPANILE.u, CAMPANILE.w);
    const shaft = 44;
    const base = PAVE_Y;
    this.box(this.m.stone, t.x, base, t.z, CAMPANILE.half * 2, 1.2, CAMPANILE.half * 2, this.yaw);
    this.box(this.m.brick, t.x, base + 1.2, t.z, 8.6, shaft, 8.6, this.yaw);
    for (let k = 1; k < 5; k++) this.box(this.m.stone, t.x, base + 1.2 + (shaft * k) / 5, t.z, 8.9, 0.3, 8.9, this.yaw);
    const bell = base + 1.2 + shaft;
    this.box(this.m.stone, t.x, bell, t.z, 9.2, 0.6, 9.2, this.yaw);
    for (const du of [-3.9, 3.9]) {
      for (const dw of [-3.9, 3.9]) {
        const p = this.at(CAMPANILE.u + du, CAMPANILE.w + dw);
        this.box(this.m.stone, p.x, bell + 0.6, p.z, 1.2, 6, 1.2, this.yaw);
      }
    }
    this.box(this.m.dark, t.x, bell + 0.6, t.z, 6.6, 5.6, 6.6, this.yaw);
    this.box(this.m.stone, t.x, bell + 6.6, t.z, 9.4, 0.8, 9.4, this.yaw);
    this.box(this.m.brick, t.x, bell + 7.4, t.z, 7.6, 4.5, 7.6, this.yaw);
    this.pyramid(this.m.lead, t.x, bell + 11.9, t.z, 7.8, 12, this.yaw);
    this.cylinder(this.m.sail, t.x, bell + 23.9, t.z, 0.35, 0.1, 2.6, 6);
    const l = this.at(LOGGIA.u, LOGGIA.w);
    this.box(this.m.stone, l.x, base, l.z, LOGGIA.halfW * 2, 5, LOGGIA.halfU * 2, this.yaw);
    this.prism(this.m.roof, l.x, base + 5, l.z, LOGGIA.halfU * 2 + 0.4, LOGGIA.halfW * 2 + 0.4, 1.2, this.yaw + Math.PI / 2);
    for (const dw of [-5, 5]) {
      const p = this.at(u + BLOCK_U / 2 - 1.5, w + dw);
      this.cylinder(this.m.stone, p.x, base, p.z, 1.1, 1.1, 13, 10);
      this.box(this.m.stone, p.x, base + 13, p.z, 1.6, 0.8, 1.6, this.yaw);
      this.box(this.m.lead, p.x, base + 13.8, p.z, 0.9, 1.6, 1.6, this.yaw);
    }
    // (No lamp posts out on the walk — they stood in people's way; the square's lanterns are the loggia's and the columns'.)
  }

  /** The basilica: a broad stone front of arches toward the piazza under little gables, and five domes in a cross, each with its lantern. */
  private buildBasilica(u: number, w: number) {
    const c = this.at(u, w);
    const h = BASILICA.height;
    const lenW = HOUSE_W;
    const lenU = HOUSE_U;
    this.box(this.m.stone, c.x, PAVE_Y, c.z, lenW, h, lenU, this.yaw);
    for (let k = 0; k < 5; k++) {
      const p = this.at(u + lenU / 2 + 0.05, w - lenW / 2 + 2 + k * ((lenW - 4) / 4));
      this.quad(this.m.dark, p.x, PAVE_Y, p.z, 2.6, 6.5, this.yaw);
      this.prism(this.m.stone, p.x, PAVE_Y + h, p.z, 3.6, 1.2, 2.4, this.yaw + Math.PI / 2);
      this.cylinder(this.m.sail, p.x, PAVE_Y + h + 2.4, p.z, 0.3, 0.1, 1.6, 5);
    }
    for (const [du, dw, r] of BASILICA.domes) {
      const p = this.at(u + du, w + dw);
      this.cylinder(this.m.stone, p.x, PAVE_Y + h, p.z, r * 2 + 0.6, r * 2 + 0.6, 2.2, 16);
      this.dome(this.m.lead, p.x, PAVE_Y + h + 2.2, p.z, r);
      this.cylinder(this.m.lead, p.x, PAVE_Y + h + 2.2 + r - 0.2, p.z, 1.2, 1.2, 1.6, 8);
      this.dome(this.m.lead, p.x, PAVE_Y + h + 3.6 + r - 0.2, p.z, 0.7);
      this.cylinder(this.m.sail, p.x, PAVE_Y + h + 4.2 + r - 0.2, p.z, 0.18, 0.05, 1.8, 5);
    }
  }

  /** The doge's palace: two storeys of arcades along the water, a great rose-and-white wall above, crenellated along the top. */
  private buildPalazzo(u: number, w: number) {
    const c = this.at(u, w);
    const lenW = HOUSE_W;
    const lenU = HOUSE_U;
    const arcade = PALAZZO.arcade;
    const wallH = PALAZZO.wall;
    this.box(this.m.loggia, c.x, PAVE_Y, c.z, lenW - 2.4, arcade, lenU - 2.4, this.yaw);
    for (let k = 0; k <= 8; k++) {
      const t = k / 8;
      for (const [cu, cw] of [
        [u + lenU / 2 - 0.5, w - lenW / 2 + 0.5 + t * (lenW - 1)],
        [u - lenU / 2 + 0.5 + t * (lenU - 1), w - lenW / 2 + 0.5],
      ]) {
        const p = this.at(cu, cw);
        this.cylinder(this.m.stone, p.x, PAVE_Y, p.z, 0.8, 0.8, arcade / 2 - 0.4, 8);
        this.cylinder(this.m.stone, p.x, PAVE_Y + arcade / 2, p.z, 0.55, 0.55, arcade / 2 - 0.4, 8);
      }
    }
    this.box(this.m.stone, c.x, PAVE_Y + arcade / 2 - 0.4, c.z, lenW, 0.5, lenU, this.yaw);
    this.box(this.m.stone, c.x, PAVE_Y + arcade - 0.4, c.z, lenW, 0.5, lenU, this.yaw);
    this.box(this.walls[2], c.x, PAVE_Y + arcade, c.z, lenW, wallH, lenU, this.yaw);
    // Its tall pointed windows, toward the lagoon and the piazza.
    for (let k = 0; k < 5; k++) {
      const p1 = this.at(u + lenU / 2 + 0.03, w - lenW / 2 + 2.5 + k * ((lenW - 5) / 4));
      this.quad(k % 2 ? this.m.lit : this.m.glass, p1.x, PAVE_Y + arcade + 2.5, p1.z, 1.4, 3.6, this.yaw);
      const p2 = this.at(u - lenU / 2 + 2.5 + k * ((lenU - 5) / 4), w - lenW / 2 - 0.03);
      this.quad(k % 2 ? this.m.glass : this.m.lit, p2.x, PAVE_Y + arcade + 2.5, p2.z, 1.4, 3.6, this.yaw - Math.PI / 2);
    }
    this.box(this.m.stone, c.x, PAVE_Y + arcade + wallH, c.z, lenW + 0.3, 0.5, lenU + 0.3, this.yaw);
    for (let k = 0; k < 12; k++) {
      const p1 = this.at(u + lenU / 2, w - lenW / 2 + 0.8 + (k * (lenW - 1.6)) / 11);
      const p2 = this.at(u - lenU / 2 + 0.8 + (k * (lenU - 1.6)) / 11, w - lenW / 2);
      for (const p of [p1, p2]) this.box(this.m.stone, p.x, PAVE_Y + arcade + wallH + 0.5, p.z, 0.8, 1.2, 0.8, this.yaw);
    }
    this.prism(this.m.roof, c.x, PAVE_Y + arcade + wallH + 0.5, c.z, lenU - 2, lenW - 2, PALAZZO.roof, this.yaw + Math.PI / 2);
  }

  /** A stone bridge between two islands, humped over the canal — the great one over the Grand Canal with shops along its crown. */
  private bridge(bridge: CityBridge) {
    const { a, b, width } = bridge;
    const great = bridge.kind === "great";
    const span = Math.hypot(b.x - a.x, b.z - a.z);
    const yaw = Math.atan2(b.x - a.x, b.z - a.z);
    const n = great ? 14 : 7;
    this.deck(a, b, width, n, (t) => LAKE_LEVEL + bridgeDeck(bridge, t), great ? 1.1 : 0.85);
    if (great) {
      const m = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
      for (const s of [-1, 1]) {
        for (let k = -2; k <= 2; k++) {
          if (k === 0) continue;
          const t = 0.5 + k * 0.08;
          const y = LAKE_LEVEL + bridgeDeck(bridge, t);
          const px = a.x + (b.x - a.x) * t + Math.cos(yaw) * s * 3.2;
          const pz = a.z + (b.z - a.z) * t - Math.sin(yaw) * s * 3.2;
          this.box(this.m.stone, px, y, pz, 2.2, 3.4, span * 0.075, yaw);
          this.prism(this.m.roof, px, y + 3.4, pz, 2.5, span * 0.08, 1, yaw + Math.PI / 2);
        }
      }
      // A tall arch over the crown (its sides only — the way through stays open).
      const top = LAKE_LEVEL + bridgeDeck(bridge, 0.5);
      for (const s of [-1, 1]) this.box(this.m.stone, m.x + Math.cos(yaw) * s * (width / 2 - 0.4), top, m.z - Math.sin(yaw) * s * (width / 2 - 0.4), 0.8, 5, 2.4, yaw);
      this.box(this.m.stone, m.x, top + 4.2, m.z, width, 0.8, 2.4, yaw);
      this.prism(this.m.roof, m.x, top + 5, m.z, width + 0.6, 3, 2.2, yaw);
    }
  }

  /** A deck from `a` to `b` following `height(t)`, in `n` tipped slabs with a parapet either side. */
  private deck(a: { x: number; z: number }, b: { x: number; z: number }, width: number, n: number, height: (t: number) => number, parapet: number) {
    const span = Math.hypot(b.x - a.x, b.z - a.z);
    const yaw = Math.atan2(b.x - a.x, b.z - a.z);
    for (let k = 0; k < n; k++) {
      const t0 = k / n;
      const t1 = (k + 1) / n;
      const y0 = height(t0);
      const y1 = height(t1);
      const tm = (t0 + t1) / 2;
      const x = a.x + (b.x - a.x) * tm;
      const z = a.z + (b.z - a.z) * tm;
      const len = Math.hypot(span / n, y1 - y0) + 0.15;
      const tilt = -Math.atan2(y1 - y0, span / n);
      const yMid = (y0 + y1) / 2;
      this.box(this.m.paving, x, yMid - 0.7, z, width, 0.7, len, yaw, tilt);
      for (const s of [-1, 1]) {
        const px = x + Math.cos(yaw) * s * (width / 2 - 0.15);
        const pz = z - Math.sin(yaw) * s * (width / 2 - 0.15);
        this.box(this.m.stone, px, yMid, pz, 0.3, parapet, len, yaw, tilt);
      }
    }
  }

  /**
   * The great bridge from the mainland, after Hamburg's Köhlbrand bridge: a long deck that climbs like a rainbow high over the Long
   * Lake and comes down onto the city's walk, hung from two tall H-shaped pylons by fans of steel cables, on
   * slender piers where it climbs and falls, lamps along both rails — and on the shore a little paved plaza before its gate.
   */
  private buildCauseway() {
    const { a, b, width } = MAIN_BRIDGE;
    const span = Math.hypot(b.x - a.x, b.z - a.z);
    const yaw = Math.atan2(b.x - a.x, b.z - a.z);
    const dir = { x: (b.x - a.x) / span, z: (b.z - a.z) / span };
    const right = { x: Math.cos(yaw), z: -Math.sin(yaw) };
    const at = (t: number) => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    this.deck(a, b, width, Math.ceil(span / 5), causewayDeck, 1.1);
    const pylons = [0.3, 0.7];
    // The piers: pairs of slender columns with a cap beam under the deck, every ~16 m — except in the main span between the pylons.
    const piers = Math.floor(span / 16);
    for (let k = 1; k < piers; k++) {
      const t = k / piers;
      if (t > pylons[0] - 0.02 && t < pylons[1] + 0.02) continue;
      const p = at(t);
      const deck = causewayDeck(t);
      const foot = Math.max(sampleTerrainHeight(p.x, p.z) - 1, WATER_Y - 3);
      if (deck - 0.7 - foot < 1) continue;
      for (const s of [-1, 1]) this.box(this.m.stone, p.x + right.x * s * (width / 2 - 1.2), foot, p.z + right.z * s * (width / 2 - 1.2), 1.3, deck - 0.7 - foot, 1.3, yaw);
      this.box(this.m.stone, p.x, deck - 1.6, p.z, width - 0.6, 0.9, 1.6, yaw);
    }
    // The pylons: two tall legs either side of the deck, crossbeams under the deck and up top, and fans of cables down to the deck
    // ahead and behind.
    const legOut = width / 2 + 1.4;
    const fan = 8;
    for (const tp of pylons) {
      const p = at(tp);
      const deck = causewayDeck(tp);
      const foot = Math.max(sampleTerrainHeight(p.x, p.z) - 1, WATER_Y - 3);
      const top = deck + 52;
      for (const s of [-1, 1]) {
        const lx = p.x + right.x * s * legOut;
        const lz = p.z + right.z * s * legOut;
        this.box(this.m.stone, lx, foot, lz, 2.2, top - foot, 2.6, yaw);
        this.box(this.m.stone, lx, top, lz, 2.6, 1.2, 3, yaw);
        this.box(this.lampBatch, lx, top + 1.2, lz, 0.6, 0.6, 0.6, yaw);
        for (const d of [-1, 1]) {
          for (let k = 0; k < fan; k++) {
            const reach = 14 + k * 9.5;
            const tq = tp + (d * reach) / span;
            if (tq <= 0.02 || tq >= 0.98) continue;
            const q = at(tq);
            const qx = q.x + right.x * s * (width / 2 - 0.2);
            const qz = q.z + right.z * s * (width / 2 - 0.2);
            const qy = causewayDeck(tq) + 0.6;
            const py = top - 3 - k * 2.6;
            this.cable(this.cables, lx, py, lz, qx, qy, qz);
          }
        }
      }
      this.box(this.m.stone, p.x, deck - 2.2, p.z, legOut * 2 + 2.2, 1.4, 2.4, yaw);
      this.box(this.m.stone, p.x, top - 6, p.z, legOut * 2 + 2.2, 1.6, 2.2, yaw);
      this.box(this.m.stone, p.x, deck + 22, p.z, legOut * 2 + 2.2, 1.2, 2, yaw);
    }
    // Lamps along both rails, by turns.
    const lamps = Math.floor(span / 24);
    for (let k = 1; k < lamps; k++) {
      const t = k / lamps;
      const p = at(t);
      const s = k % 2 ? 1 : -1;
      this.lampPost({ x: p.x + right.x * s * (width / 2 - 0.2), z: p.z + right.z * s * (width / 2 - 0.2) }, causewayDeck(t) + 1);
    }

    // The plaza on the shore: paving laid over the ground, lamp posts round it and stone benches facing the gate.
    this.groundDisc(this.m.paving, MAINLAND_PLAZA.x, MAINLAND_PLAZA.z, MAINLAND_PLAZA.radius);
    for (let k = 0; k < 6; k++) {
      const ang = Math.atan2(-dir.x, -dir.z) + 0.6 + (k / 6) * (Math.PI * 2 - 1.2);
      const p = { x: MAINLAND_PLAZA.x + Math.sin(ang) * (MAINLAND_PLAZA.radius - 1), z: MAINLAND_PLAZA.z + Math.cos(ang) * (MAINLAND_PLAZA.radius - 1) };
      this.lampPost(p, sampleDrawnTerrainHeight(p.x, p.z));
      if (k % 2) {
        const bp = { x: MAINLAND_PLAZA.x + Math.sin(ang + 0.25) * (MAINLAND_PLAZA.radius - 2.5), z: MAINLAND_PLAZA.z + Math.cos(ang + 0.25) * (MAINLAND_PLAZA.radius - 2.5) };
        this.box(this.m.stone, bp.x, sampleDrawnTerrainHeight(bp.x, bp.z), bp.z, 2.4, 0.5, 0.7, Math.atan2(MAINLAND_PLAZA.x - bp.x, MAINLAND_PLAZA.z - bp.z) + Math.PI / 2);
      }
    }

    // The gate where the bridge leaves the plaza: a great, wide arch — two tall towers of pale stone on a dark plinth, each with a
    // lantern on its crown, an attic across them carrying the city's name, a pediment over it and a gilded finial at either end.
    const gy = sampleTerrainHeight(MAINLAND_END.x, MAINLAND_END.z);
    const gate = { x: a.x + dir.x * 2, z: a.z + dir.z * 2 };
    const tower = 4;
    const towerH = 21;
    const opening = width + 8;
    const archTop = gy + 16;
    for (const s of [-1, 1]) {
      const px = gate.x + right.x * s * (opening / 2 + tower / 2);
      const pz = gate.z + right.z * s * (opening / 2 + tower / 2);
      this.box(this.m.quay, px, gy - 1, pz, tower + 0.8, 2.6, tower + 0.8, yaw);
      this.box(this.m.stone, px, gy + 1.6, pz, tower, towerH - 1.6, tower, yaw);
      // Bands of stone up the towers, a tall niche on each face toward the road and the water, and a cornice.
      for (const y of [7, 14]) this.box(this.m.stone, px, gy + y, pz, tower + 0.3, 0.45, tower + 0.3, yaw);
      for (const f of [-1, 1]) this.quad(this.m.dark, px + dir.x * f * (tower / 2 + 0.02), gy + 2.5, pz + dir.z * f * (tower / 2 + 0.02), 1.5, 3.6, yaw + (f < 0 ? Math.PI : 0));
      this.box(this.m.stone, px, gy + towerH, pz, tower + 0.8, 0.7, tower + 0.8, yaw);
      this.box(this.lampBatch, px, gy + towerH + 0.7, pz, 1.3, 1.6, 1.3, yaw);
      this.pyramid(this.m.lead, px, gy + towerH + 2.3, pz, 2.2, 2.8, yaw);
      this.cylinder(this.m.sail, px, gy + towerH + 5.1, pz, 0.34, 0.07, 2, 6);
    }
    // The arch's lintel and the attic above it, a cornice, and a pediment over the middle.
    const across = opening + tower * 2;
    this.box(this.m.stone, gate.x, archTop, gate.z, across, 1.4, tower * 0.8, yaw);
    this.box(this.m.stone, gate.x, archTop + 1.4, gate.z, opening + 1, 3.2, tower * 0.7, yaw);
    this.box(this.m.stone, gate.x, archTop + 4.6, gate.z, opening + 1.8, 0.5, tower * 0.85, yaw);
    this.prism(this.m.stone, gate.x, archTop + 5.1, gate.z, opening * 0.7, tower * 0.7, 2.8, yaw);
    const sign = new LitMaterial("hashenza-sign", this.scene);
    sign.diffuseTexture = createGateSignTexture(this.scene, "Hashenza", "The City on the Water", 512, 128);
    sign.specularColor = Color3.Black();
    sign.backFaceCulling = false;
    this.sign = sign;
    const signBatch = new Batch(sign);
    this.batches.push(signBatch);
    // The name on the attic, on both faces (readable from the road, and from the bridge on the way back).
    for (const f of [-1, 1]) {
      const off = tower * 0.35 + 0.03;
      const signW = Math.min(opening - 1, 11);
      this.quad(signBatch, gate.x + dir.x * f * off, archTop + 1.6, gate.z + dir.z * f * off, signW, signW / 4, yaw + (f < 0 ? Math.PI : 0), true);
    }
  }

  /** A cable: a thin rod from one point to another. */
  private cable(b: Batch, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
    const horizontal = Math.hypot(x1 - x0, z1 - z0);
    const len = Math.hypot(horizontal, y1 - y0);
    const yaw = Math.atan2(x1 - x0, z1 - z0);
    const tilt = -Math.atan2(y1 - y0, horizontal);
    const thick = 0.14;
    this.box(b, (x0 + x1) / 2, (y0 + y1) / 2 - thick / 2, (z0 + z1) / 2, thick, thick, len, yaw, tilt);
  }

  /** A round of paving laid over the ground (following its rise and fall), at (x, z). */
  private groundDisc(b: Batch, x: number, z: number, radius: number) {
    const rings = 5;
    const sides = 28;
    const pos: number[] = [];
    const nrm: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    for (let r = 0; r <= rings; r++) {
      for (let i = 0; i <= sides; i++) {
        const a = (i / sides) * Math.PI * 2;
        const d = (r / rings) * radius;
        const px = x + Math.sin(a) * d;
        const pz = z + Math.cos(a) * d;
        pos.push(px, sampleDrawnTerrainHeight(px, pz) + 0.06, pz);
        nrm.push(0, 1, 0);
        uv.push(0, 0);
        if (r < rings && i < sides) {
          const v = r * (sides + 1) + i;
          idx.push(v, v + sides + 1, v + 1, v + 1, v + sides + 1, v + sides + 2);
        }
      }
    }
    this.put(b, pos, nrm, uv, idx, 0, 0, 0, 0);
  }

  /** A lamp post: an iron post and a glowing lantern. */
  private lampPost(p: { x: number; z: number }, y: number) {
    this.box(this.m.dark, p.x, y, p.z, 0.16, 3.2, 0.16, 0);
    this.box(this.lampBatch, p.x, y + 3.2, p.z, 0.42, 0.55, 0.42, 0);
    this.pyramid(this.m.dark, p.x, y + 3.75, p.z, 0.6, 0.35, 0);
  }

  /** A gondola: long, black, its ends curling up — and its gondolier's oar. */
  private gondola(x: number, z: number, yaw: number) {
    this.box(this.m.dark, x, WATER_Y - 0.15, z, 1.4, 0.55, 9, yaw);
    const fwd = { x: Math.sin(yaw), z: Math.cos(yaw) };
    for (const s of [-1, 1]) this.box(this.m.dark, x + fwd.x * s * 4.8, WATER_Y + 0.1, z + fwd.z * s * 4.8, 0.35, 0.3, 1.8, yaw, s * 0.6);
    this.box(this.m.wood, x - fwd.x * 3.4, WATER_Y + 0.4, z - fwd.z * 3.4, 0.08, 2.4, 0.08, yaw, 0.35);
  }

  /** A mooring post standing in the water. */
  private post(p: { x: number; z: number }, height: number, lean = 0) {
    this.box(this.m.wood, p.x, WATER_Y - 2, p.z, 0.32, height + 2, 0.32, 0, lean);
  }

  // ---------- The way to the sea ----------

  /** The lighthouse on its rock where the channel leaves the lagoon. */
  private buildLighthouse(lamp: Batch) {
    // Where the channel leaves the lagoon — off to one side of it, on a rock in the water.
    const a = SEA_CHANNEL[0];
    const b = SEA_CHANNEL[1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    let t = 0;
    while (t < 1 && Math.hypot(a.x + (b.x - a.x) * t - LAGOON.x, a.z + (b.z - a.z) * t - LAGOON.z) < LAGOON.radius - 12) t += 0.02;
    const side = { x: (b.z - a.z) / len, z: -(b.x - a.x) / len };
    const p = { x: a.x + (b.x - a.x) * t + side.x * 34, z: a.z + (b.z - a.z) * t + side.z * 34 };
    this.cylinder(this.m.rock, p.x, WATER_Y - 4, p.z, 22, 14, 7, 9);
    const base = WATER_Y + 3;
    const h = 26;
    for (let k = 0; k < 4; k++) {
      const y0 = base + (k * h) / 4;
      const d0 = 7 - (k * 2.2) / 4;
      const d1 = 7 - ((k + 1) * 2.2) / 4;
      this.cylinder(k % 2 ? this.m.brick : this.m.stone, p.x, y0, p.z, d0, d1, h / 4, 14);
    }
    this.cylinder(this.m.stone, p.x, base + h, p.z, 6.4, 6.4, 0.6, 14);
    this.cylinder(lamp, p.x, base + h + 0.6, p.z, 3.6, 3.6, 3, 10);
    this.cylinder(this.m.lead, p.x, base + h + 3.6, p.z, 4.4, 0.2, 2.6, 10);
  }

  /** Tall ships: two at anchor in the lagoon off the city, and one coming up the channel from the mountains. */
  private buildShips() {
    const dir = (i: number) => {
      const a = SEA_CHANNEL[i];
      const b = SEA_CHANNEL[i + 1];
      return Math.atan2(b.x - a.x, b.z - a.z);
    };
    const anchorage = this.at(-CITY_RADIUS - 30, -60);
    this.ship(anchorage.x, anchorage.z, this.yaw + 1.1, 1);
    const mid = { x: (SEA_CHANNEL[1].x + SEA_CHANNEL[2].x) / 2, z: (SEA_CHANNEL[1].z + SEA_CHANNEL[2].z) / 2 };
    this.ship(mid.x + 15, mid.z, dir(1) + Math.PI, 1.15);
    const moored = this.at(-CITY_RADIUS - 25, 75);
    this.ship(moored.x, moored.z, this.yaw - 0.7, 1.2);
  }

  private ship(x: number, z: number, yaw: number, s: number) {
    const fwd = { x: Math.sin(yaw), z: Math.cos(yaw) };
    const L = 26 * s;
    const W = 6.5 * s;
    // The hull, its bow drawn in to a point, a raised stern castle.
    this.box(this.m.wood, x, WATER_Y - 1.4 * s, z, W, 3.6 * s, L * 0.75, yaw);
    this.box(this.m.wood, x + fwd.x * L * 0.36, WATER_Y - 1.4 * s, z + fwd.z * L * 0.36, W * 0.71, 3.6 * s, W * 0.71, yaw + Math.PI / 4);
    this.box(this.m.wood, x - fwd.x * L * 0.3, WATER_Y + 2.2 * s, z - fwd.z * L * 0.3, W * 0.9, 2.2 * s, L * 0.18, yaw);
    this.box(this.m.dark, x, WATER_Y + 1.6 * s, z, W + 0.1, 0.4 * s, L * 0.74, yaw);
    // Three masts, each with two square sails, full of wind.
    for (const [m, h] of [
      [0.28, 20],
      [0, 24],
      [-0.24, 18],
    ]) {
      const mx = x + fwd.x * L * m;
      const mz = z + fwd.z * L * m;
      this.cylinder(this.m.wood, mx, WATER_Y + 2, mz, 0.5 * s, 0.3 * s, h * s, 6);
      for (const [y, w, sh] of [
        [0.3, 1, 0.33],
        [0.64, 0.75, 0.26],
      ]) {
        this.box(this.m.sail, mx + fwd.x * 0.4, WATER_Y + 2 + h * s * y, mz + fwd.z * 0.4, W * 1.6 * w, h * s * sh, 0.15, yaw, -0.08);
        this.box(this.m.wood, mx, WATER_Y + 2 + h * s * (y + sh), mz, W * 1.7 * w, 0.25, 0.25, yaw);
      }
      this.box(this.m.brick, mx, WATER_Y + 2 + h * s, mz, 0.08, 1.2, 2, yaw);
    }
  }

  // ---------- Pieces, written straight into their batch ----------

  /** A flat upright panel `w` wide and `h` tall, its bottom middle at (x, y, z), facing `yaw` (UVs across the whole of it when `whole`). */
  private quad(b: Batch, x: number, y: number, z: number, w: number, h: number, yaw: number, whole = false) {
    const hw = w / 2;
    const pos = [-hw, 0, 0, hw, 0, 0, -hw, h, 0, hw, h, 0];
    const nrm = [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1];
    // (The sign reads left to right from in front: its texture's u runs the other way along local X.)
    const uv = whole ? [1, 0, 0, 0, 1, 1, 0, 1] : [0, 0, 1, 0, 0, 1, 1, 1];
    this.put(b, pos, nrm, uv, [0, 2, 1, 1, 2, 3], x, y, z, yaw);
  }

  /** Appends vertices (local, already sized) turned by `yaw` and tipped `tilt` about local X, at (x, y, z). */
  private put(b: Batch, pos: number[], nrm: number[], uv: number[], idx: number[], x: number, y: number, z: number, yaw: number, tilt = 0) {
    const base = b.positions.length / 3;
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const ct = Math.cos(tilt);
    const st = Math.sin(tilt);
    const turn = (vx: number, vy: number, vz: number, out: number[], ox: number, oy: number, oz: number) => {
      // Tilt about X, then yaw about Y (Babylon's rotation order for (tilt, yaw, 0)).
      const ty = vy * ct - vz * st;
      const tz = vy * st + vz * ct;
      out.push(ox + vx * cy + tz * sy, oy + ty, oz - vx * sy + tz * cy);
    };
    for (let i = 0; i < pos.length; i += 3) {
      turn(pos[i], pos[i + 1], pos[i + 2], b.positions, x, y, z);
      turn(nrm[i], nrm[i + 1], nrm[i + 2], b.normals, 0, 0, 0);
    }
    for (const v of uv) b.uvs.push(v);
    for (const i of idx) b.indices.push(base + i);
  }

  /** A box with its bottom at y (or, tipped, its middle at y + h/2). */
  private box(b: Batch, x: number, y: number, z: number, w: number, h: number, d: number, yaw: number, tilt = 0) {
    if (!unitBox) {
      const data = CreateBoxVertexData({ size: 1 });
      unitBox = { positions: Array.from(data.positions!), normals: Array.from(data.normals!), uvs: Array.from(data.uvs!), indices: Array.from(data.indices!) };
    }
    const pos = unitBox.positions.map((v, i) => v * (i % 3 === 0 ? w : i % 3 === 1 ? h : d));
    this.put(b, pos, unitBox.normals, unitBox.uvs, unitBox.indices, x, y + h / 2, z, yaw, tilt);
  }

  /** A gable roof: ridge along local X (`w` long), `d` deep, `h` high, its eaves at y. */
  private prism(b: Batch, x: number, y: number, z: number, w: number, d: number, h: number, yaw: number) {
    const hw = w / 2;
    const hd = d / 2;
    const pos: number[] = [];
    const nrm: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const face = (p: number[][], n: number[]) => {
      const v = pos.length / 3;
      for (const q of p) pos.push(q[0], q[1], q[2]);
      for (let i = 0; i < p.length; i++) nrm.push(n[0], n[1], n[2]);
      if (p.length === 4) {
        uv.push(0, 0, 1, 0, 0, 1, 1, 1);
        idx.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
      } else {
        uv.push(0, 0, 1, 0, 0.5, 1);
        idx.push(v, v + 1, v + 2);
      }
    };
    const slope = Math.hypot(hd, h);
    face(
      [
        [-hw, 0, -hd],
        [hw, 0, -hd],
        [-hw, h, 0],
        [hw, h, 0],
      ],
      [0, hd / slope, -h / slope],
    );
    face(
      [
        [-hw, 0, hd],
        [hw, 0, hd],
        [-hw, h, 0],
        [hw, h, 0],
      ],
      [0, hd / slope, h / slope],
    );
    face(
      [
        [-hw, 0, -hd],
        [-hw, 0, hd],
        [-hw, h, 0],
      ],
      [-1, 0, 0],
    );
    face(
      [
        [hw, 0, -hd],
        [hw, 0, hd],
        [hw, h, 0],
      ],
      [1, 0, 0],
    );
    this.put(b, pos, nrm, uv, idx, x, y, z, yaw);
  }

  /** A four-sided pyramid, its base `w` square at y. */
  private pyramid(b: Batch, x: number, y: number, z: number, w: number, h: number, yaw: number) {
    const s = w / 2;
    const pos: number[] = [];
    const nrm: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const corners = [
      [-s, -s],
      [s, -s],
      [s, s],
      [-s, s],
    ];
    for (let i = 0; i < 4; i++) {
      const [ax, az] = corners[i];
      const [bx, bz] = corners[(i + 1) % 4];
      // Outward across the face's foot, tipped up by the slope.
      const dx = (ax + bx) / 2 / s;
      const dz = (az + bz) / 2 / s;
      const len = Math.hypot(h, s);
      const v = pos.length / 3;
      pos.push(ax, 0, az, bx, 0, bz, 0, h, 0);
      for (let k = 0; k < 3; k++) nrm.push((dx * h) / len, s / len, (dz * h) / len);
      uv.push(0, 0, 1, 0, 0.5, 1);
      idx.push(v, v + 1, v + 2);
    }
    this.put(b, pos, nrm, uv, idx, x, y, z, yaw);
  }

  /** An upright cylinder (or cone, or funnel), its bottom at y. */
  private cylinder(b: Batch, x: number, y: number, z: number, dBottom: number, dTop: number, h: number, sides: number) {
    const pos: number[] = [];
    const nrm: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const rb = dBottom / 2;
    const rt = dTop / 2;
    const slope = (rb - rt) / h;
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      const sx = Math.sin(a);
      const sz = Math.cos(a);
      const nl = Math.hypot(1, slope);
      pos.push(sx * rb, 0, sz * rb, sx * rt, h, sz * rt);
      nrm.push(sx / nl, slope / nl, sz / nl, sx / nl, slope / nl, sz / nl);
      uv.push(i / sides, 0, i / sides, 1);
      if (i < sides) {
        const v = i * 2;
        idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
      }
    }
    if (rt > 0.05) {
      const c = pos.length / 3;
      pos.push(0, h, 0);
      nrm.push(0, 1, 0);
      uv.push(0.5, 0.5);
      for (let i = 0; i <= sides; i++) {
        const a = (i / sides) * Math.PI * 2;
        pos.push(Math.sin(a) * rt, h, Math.cos(a) * rt);
        nrm.push(0, 1, 0);
        uv.push(0.5 + Math.sin(a) / 2, 0.5 + Math.cos(a) / 2);
        if (i < sides) idx.push(c, c + 1 + i, c + 2 + i);
      }
    }
    this.put(b, pos, nrm, uv, idx, x, y, z, 0);
  }

  /** A hemisphere of radius r, its rim at y. */
  private dome(b: Batch, x: number, y: number, z: number, r: number) {
    const rings = 5;
    const sides = 14;
    const pos: number[] = [];
    const nrm: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    for (let k = 0; k <= rings; k++) {
      const phi = (k / rings) * (Math.PI / 2);
      for (let i = 0; i <= sides; i++) {
        const a = (i / sides) * Math.PI * 2;
        const nx = Math.sin(a) * Math.cos(phi);
        const ny = Math.sin(phi);
        const nz = Math.cos(a) * Math.cos(phi);
        pos.push(nx * r, ny * r, nz * r);
        nrm.push(nx, ny, nz);
        uv.push(i / sides, k / rings);
        if (k < rings && i < sides) {
          const v = k * (sides + 1) + i;
          idx.push(v, v + sides + 1, v + 1, v + 1, v + sides + 1, v + sides + 2);
        }
      }
    }
    this.put(b, pos, nrm, uv, idx, x, y, z, 0);
  }

  /** One mesh per material: drawn out to DRAW_DISTANCE, never picked, no shadows; the textured ones tiled at their real-world size. */
  private flush() {
    for (const b of this.batches) {
      if (!b.indices.length) continue;
      const data = new VertexData();
      data.positions = b.positions;
      data.normals = b.normals;
      data.uvs = b.uvs;
      data.indices = b.indices;
      const mesh = new Mesh(`hashenza-${b.material.name}`, this.scene);
      data.applyToMesh(mesh);
      if (b.tile) applyWorldScaledUV(mesh, b.tile);
      mesh.material = b.material;
      mesh.isPickable = false;
      mesh.freezeWorldMatrix();
      mesh.addLODLevel(DRAW_DISTANCE, null);
      // (Its CPU copy dropped in GameEngine.releaseGeometryCopies.)
      mesh.metadata = { ...(mesh.metadata ?? {}), dropCopy: true };
    }
    this.batches = [];
  }
}
