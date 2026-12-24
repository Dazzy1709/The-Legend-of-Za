// src/babylon/world/TownBuilder.ts
// Everything in Eladoria's other towns that isn't a house (the houses are
// CityBuilder's, in each town's own style): the square or garden in the
// middle, the streets and ring streets, the wall with the town's name on a
// great board over its gate, lanterns, trees — and each town's landmarks, what makes it recognisable
// from the road (content/cities/towns):
//
//   Blazeberg   the Blaze Fest square: a stage with its banner, benches,
//               bunting between poles, striped stalls; an open-air theatre;
//               a tall bell tower.
//   Dankonia    a lake in the middle with a promenade and piers; a park; a
//               columned bathhouse with its pool; greenhouses; herb beds.
//   Ganjagrad   a giant turning cog on the square; the domed university
//               with its clock tower; an observatory with a telescope;
//               windmills turning on the edge of town.
//   Blazington  a raked-gravel zen garden with rocks; a five-tier pagoda;
//               steaming hot-spring pools; a koi pond with stepping stones
//               and stone lanterns; a gate over the main street; bamboo.
//
// Built for the frame rate like the rest of the world: everything static is
// merged per material per town (a couple of dozen draws a town), small
// things cast no shadows, and a town far away isn't drawn at all — it's in
// the haze by then. The only moving parts (the cog, the windmill sails) are
// one mesh each, turned with a single rotation write a frame.

import { heightBlendEdge } from "./HeightBlendEdge";
import { LitMaterial } from "./LitMaterial";
import { tentMesh } from "./tentMesh";
import { Color3, Material, Mesh, MeshBuilder, PBRMaterial, Scene, ShadowGenerator, StandardMaterial, Texture, VertexBuffer, VertexData } from "@babylonjs/core";
import {
  BIGGEST_VILLAGES,
  HAMLET_BUILDINGS,
  VILLAGE_GARDENS,
  HAMLET_RINGS,
  HAMLET_SQUARE_RADIUS,
  landmarkAt,
  TOWN_DESIGNS,
  TOWN_SCALE,
  TOWN_BUILDINGS,
  townStreetRoom,
  townStreets,
  type LandmarkSpot,
  type TownDesign,
  HAMLET_SHOPS,
  HAMLET_WERKSTAETTEN,
} from "../../content/cities/towns";
import { createPbrTextureSetMaterial } from "./PbrTextureSet";
import { hamletHeight, sampleDrawnTerrainHeight, townHeight } from "./TerrainBuilder";
import {
  HAMLET_SITES,
  RURAL_HOMES,
  OUTSKIRT_SPOTS,
  ROAD_HALF_WIDTH,
  TOWN_CLIMATES,
  climateWeight,
  distanceToRoad,
  isWater,
  type HamletSite,
  type OutskirtKind,
  type OutskirtSpot,
} from "../../content/world/geography";
import { createGateSignTexture, createSignTexture, createWaterTexture } from "./TextureFactory";
import { applyWorldScaledUV } from "./UvUtils";
import { SNOW_PATH } from "./SnowCover";
import { plantTree } from "./treeSpots";
import { createBox } from "./fastBox";
import { BUILDING_MODEL_SIZE, type BuildingPlacement } from "../../types";
import { markPatch, markPaved } from "./pavedGround";
import { liftOverCreases } from "./creaseLift";
import { distanceToTrail } from "../../content/world/trails";
import { WELL_DEPTH, WELL_WIDTH, plantWell } from "./WellModels";
import { CASTLE, inKushtarGarden, inKushtarHouse, KUSHTAR_EXTRA_SHOPS, KUSHTAR_GARDENS, KUSHTAR_HOUSES, KUSHTAR_STREETS, SMALL_SQUARES, kushtarQuarter, kushtarStreetRoom, PLAZA_DISCS, plazaDepth } from "../../content/cities/kushtar/plan";
import { BUILDINGS as KUSHTAR_BUILDINGS } from "../../content/cities/kushtar/placements";
import { RING_ROAD_RADIUS } from "../../content/cities/kushtar/streets";
import { footprintsMeet, laneRoomAt, villageFeel, villageMuddy, villagePlan, villageRings, villageWealth, type VillagePlot } from "../../content/cities/towns/villageLayouts";
import { QUALITY } from "../core/Quality";

/** Countryside places are merged per patch this many metres across, and not drawn beyond OUTSKIRT_DRAW_DISTANCE. */
const OUTSKIRT_PATCH = 500;
const OUTSKIRT_DRAW_DISTANCE = 420;

/** Town walls: just outside the houses, high (the capital's is 24 m), with round towers and a gate this tall — its name on a great board over it. */
const TOWN_WALL_OFFSET = 4;
const TOWN_WALL_HEIGHT = 15;
const TOWN_WALL_DEPTH = 2.2;
const TOWN_TOWER_RADIUS = 3.2;
const TOWN_GATE_HEIGHT = 9;

/** Past this, a town isn't drawn (its houses go too, see GameEngine.mergeStaticMeshes) — it's all but lost in the haze. */
const TOWN_DRAW_DISTANCE = 560;

/**
 * A local frame: an origin on the ground, the way its +Z faces (yaw,
 * Babylon's convention: +Z → (sin, cos)), and a scale — every measure
 * given in it (positions and sizes) is drawn that much bigger.
 */
class Frame {
  constructor(
    readonly x: number,
    readonly z: number,
    readonly y: number,
    readonly yaw: number,
    readonly s = 1,
  ) {}
  /** A local (x right, z forward) point in world space. */
  pt(lx: number, lz: number): { x: number; z: number } {
    const c = Math.cos(this.yaw);
    const s = Math.sin(this.yaw);
    lx *= this.s;
    lz *= this.s;
    return { x: this.x + lx * c + lz * s, z: this.z - lx * s + lz * c };
  }
  /** World height of a local height above the frame's ground. */
  h(ly: number): number {
    return this.y + ly * this.s;
  }
}

export class TownBuilder {
  private parts = new Map<Material, Mesh[]>();
  private tiled = new Map<Material, number>();
  private noShadow = new Set<Material>();
  private glow: { material: LitMaterial; color: Color3 }[] = [];
  private spinners: { mesh: Mesh; speed: number }[] = [];
  private colliderCount = 0;
  /** Each town's wall stone. */
  /** Each town's own street surface (see the constructor). */
  private streetStone!: Record<string, Material>;
  private wallStone!: Record<TownDesign["site"]["id"], Material>;
  private townId = "";

  private m: Record<
    | "dirt"
    | "cobble"
    | "villageCobble"
    | "cityCobble"
    | "cityBrick"
    | "plazaMud"
    | "bogMud"
    | "roughWood"
    | "asphalt"
    | "paving"
    | "gravel"
    | "rake"
    | "stone"
    | "lightStone"
    | "darkWood"
    | "planks"
    | "bamboo"
    | "roofRed"
    | "roofDark"
    | "slate"
    | "copper"
    | "bronze"
    | "iron"
    | "plaster"
    | "glass"
    | "windowGlass"
    | "frostPaving"
    | "windowFrame"
    | "water"
    | "spring"
    | "leaf"
    | "maple"
    | "herb"
    | "herb2"
    | "cloth1"
    | "cloth2"
    | "cloth3"
    | "cloth4"
    | "gold"
    | "lamp"
    | "clockFace"
    | "hay"
    | "tentCanvas"
    | "crop"
    | "rope"
    | "snow"
    | "snowPath",
    Material
  >;

  constructor(
    private scene: Scene,
    private shadows?: ShadowGenerator,
  ) {
    const pbr = (name: string, diffuseFile: string, normalFile: string | undefined, tile: number, tint?: [number, number, number], ground = false) => {
      const mat = createPbrTextureSetMaterial(scene, { name, diffuseFile, normalFile, uScale: 1, vScale: 1 });
      if (tint) (mat as PBRMaterial).albedoColor = new Color3(...tint);
      // Ground layers lie flat on flat ground — pulled forward in the depth test so they never flicker into it.
      if (ground) mat.zOffset = -2;
      this.tiled.set(mat, tile);
      if (ground) this.noShadow.add(mat);
      return mat;
    };
    const flat = (name: string, color: [number, number, number], opts: { shadow?: boolean; emissive?: [number, number, number]; alpha?: number } = {}) => {
      const mat = new LitMaterial(`town-${name}`, scene);
      mat.diffuseColor = new Color3(...color);
      mat.specularColor = Color3.Black();
      if (opts.emissive) mat.emissiveColor = new Color3(...opts.emissive);
      if (opts.alpha !== undefined) {
        mat.alpha = opts.alpha;
        mat.backFaceCulling = false;
      }
      if (opts.shadow === false) this.noShadow.add(mat);
      return mat;
    };
    const water = new StandardMaterial("town-water", scene);
    water.diffuseTexture = createWaterTexture(scene);
    (water.diffuseTexture as Texture).uScale = 6;
    (water.diffuseTexture as Texture).vScale = 6;
    water.specularColor = new Color3(0.2, 0.2, 0.2);
    water.alpha = 0.88;
    water.zOffset = -3;
    this.noShadow.add(water);
    // Its own material on the same water texture (a clone would copy the drawn texture as a blank one that never becomes ready — and never draws).
    const spring = new StandardMaterial("town-spring", scene);
    spring.diffuseTexture = water.diffuseTexture;
    spring.specularColor = water.specularColor.clone();
    spring.alpha = water.alpha;
    spring.zOffset = water.zOffset;
    spring.diffuseColor = new Color3(0.55, 0.95, 0.92);
    spring.emissiveColor = new Color3(0.08, 0.16, 0.15);
    this.noShadow.add(spring);
    this.m = {
      dirt: pbr("brown_mud_03", "brown_mud_03_diff_1k.jpg", "brown_mud_03_nor_gl_1k.png", 4, [1.9, 1.65, 1.25], true),
      cobble: pbr("medieval_blocks_03", "medieval_blocks_03_diff_1k.jpg", "medieval_blocks_03_nor_gl_1k.png", 3, [1.15, 1.05, 0.95], true),
      // The hamlets' lanes and squares: old round cobbles.
      // The outskirts' wrecked huts (and the hamlets' rough-wood houses' boards).
      roughWood: pbr("rough_wood", "rough_wood_diff_1k.jpg", "rough_wood_nor_gl_1k.png", 2),
      // The mud trodden over a village square's stones (its own: a clone of the dirt's never got its picture).
      plazaMud: pbr("brown_mud_03", "brown_mud_03_diff_1k.jpg", "brown_mud_03_nor_gl_1k.png", 4, [1.55, 1.35, 1.05], true),
      villageCobble: pbr("cobblestone_floor_04", "cobblestone_floor_04_diff_1k.jpg", "cobblestone_floor_04_nor_gl_1k.png", 2.6, [0.46, 0.44, 0.41], true),
      // The capital's streets and plaza: the same old cobbles, kept cleaner — a little lighter, swept.
      // The capital's streets: big old granite setts in courses (rock_tile_floor) — a metre of texture holds ~1.3 stones.
      cityBrick: pbr("rock_tile_floor", "rock_tile_floor_diff_1k.jpg", "rock_tile_floor_nor_gl_1k.png", 3.6, [0.46, 0.44, 0.41], true),
      cityCobble: pbr("cobblestone_floor_04", "cobblestone_floor_04_diff_1k.jpg", "cobblestone_floor_04_nor_gl_1k.png", 2.6, [0.44, 0.42, 0.39], true),
      // The poor villages' streets: bog, its hollows lying wet.
      bogMud: (() => {
        const mat = createPbrTextureSetMaterial(scene, { name: "bog", diffuseFile: "bog_diff_1k.jpg", normalFile: "bog_nor_gl_1k.png", roughnessFile: "bog_rough_1k.jpg", uScale: 1, vScale: 1 });
        (mat as PBRMaterial).albedoColor = new Color3(1.5, 1.4, 1.18);
        mat.zOffset = -2;
        this.tiled.set(mat, 7);
        this.noShadow.add(mat);
        return mat;
      })(),
      // A city street (as the capital's): stone set in asphalt.
      asphalt: pbr("cobblestone", "cobblestone_embedded_asphalt_diff_1k.jpg", "cobblestone_embedded_asphalt_nor_gl_1k.png", 4, [0.95, 0.93, 0.9], true),
      paving: pbr("stone_tile_wall", "stone_tile_wall_diff_1k.jpg", "stone_tile_wall_nor_gl_1k.png", 3, [1.1, 1.1, 1.08], true),
      // The snow town's sidewalks: cold blue-grey flags, swept — set off from its trodden-snow streets.
      frostPaving: pbr("stone_tile_wall", "stone_tile_wall_diff_1k.jpg", "stone_tile_wall_nor_gl_1k.png", 3, [0.78, 0.88, 1.08], true),
      gravel: pbr("pebbles", "ganges_river_pebbles_diff_512.jpg", "ganges_river_pebbles_nor_gl_512.png", 2, [2.2, 2.15, 2.0], true),
      rake: flat("rake", [0.48, 0.46, 0.42], { shadow: false }),
      stone: pbr("stone_wall_05", "stone_wall_05_diff_1k.jpg", "stone_wall_05_nor_gl_1k.png", 2.5),
      lightStone: pbr("stone_tile_wall", "stone_tile_wall_diff_1k.jpg", "stone_tile_wall_nor_gl_1k.png", 3, [1.5, 1.48, 1.42]),
      darkWood: pbr("dark_wooden_planks", "dark_wooden_planks_diff_1k.jpg", "dark_wooden_planks_nor_gl_1k.png", 2),
      planks: pbr("weathered_planks", "weathered_planks_diff_1k.jpg", "weathered_planks_nor_gl_1k.png", 2),
      bamboo: pbr("bamboo_wall_02", "bamboo_wall_02_diff_1k.jpg", "bamboo_wall_02_nor_gl_1k.png", 2),
      roofRed: flat("roofRed", [0.55, 0.16, 0.12]),
      roofDark: flat("roofDark", [0.16, 0.15, 0.17]),
      slate: flat("slate", [0.26, 0.31, 0.4]),
      copper: flat("copper", [0.33, 0.55, 0.47]),
      bronze: (() => {
        const b = flat("bronze", [0.55, 0.38, 0.17]);
        (b as LitMaterial).specularColor = new Color3(0.45, 0.35, 0.2);
        return b;
      })(),
      iron: flat("iron", [0.15, 0.15, 0.17]),
      plaster: flat("plaster", [0.9, 0.88, 0.82]),
      glass: flat("glass", [0.62, 0.82, 0.86], { alpha: 0.32, shadow: false }),
      windowGlass: (() => {
        // A pane: dark, a little blue, smooth — the sky glinting in it (opaque: the dark of the room behind).
        const g = new PBRMaterial("town-windowGlass", scene);
        g.albedoColor = new Color3(0.06, 0.09, 0.12);
        g.metallic = 0.15;
        g.roughness = 0.06;
        g.environmentIntensity = 1.4;
        return g;
      })(),
      windowFrame: flat("windowFrame", [0.82, 0.78, 0.68]),
      water,
      spring,
      leaf: flat("leaf", [0.24, 0.42, 0.18]),
      maple: flat("maple", [0.68, 0.18, 0.1]),
      herb: flat("herb", [0.3, 0.5, 0.22], { shadow: false }),
      herb2: flat("herb2", [0.45, 0.38, 0.62], { shadow: false }),
      cloth1: flat("cloth1", [0.42, 0.13, 0.1]),
      cloth2: flat("cloth2", [0.56, 0.4, 0.15]),
      cloth3: flat("cloth3", [0.17, 0.27, 0.19]),
      cloth4: flat("cloth4", [0.62, 0.58, 0.49]),
      crop: flat("crop", [0.2, 0.33, 0.13]),
      tentCanvas: flat("tent-canvas", [0.62, 0.55, 0.4]),
      rope: flat("rope", [0.58, 0.5, 0.36]),
      gold: flat("gold", [0.85, 0.66, 0.25]),
      lamp: flat("lamp", [1, 0.85, 0.55], { shadow: false }),
      clockFace: flat("clockFace", [0.95, 0.93, 0.85], { shadow: false }),
      hay: flat("hay", [0.82, 0.68, 0.32]),
      snow: flat("snow", [0.9, 0.92, 0.96]),
      // Ganjagrad's streets and square: trodden snow (see SnowCover's SNOW_PATH).
      snowPath: pbr("snow_floor", "snow_floor_diff_512.jpg", "snow_floor_nor_gl_256.png", SNOW_PATH.tile, [SNOW_PATH.tint.r, SNOW_PATH.tint.g, SNOW_PATH.tint.b], true),
    };
    // Each town's own streets: Blazeberg's festival lanes in warm sandstone setts, Dankonia's lakeside ones in clean pale flags,
    // Blazington's quiet spa paths in dark slate cobble — and (above) Ganjagrad's in trodden snow.
    // (Laid close over a ground whose own triangles don't follow them: drawn over it, or its corners poke through the stones in steps.)
    (this.m.villageCobble as PBRMaterial).zOffset = -4;
    (this.m.cityCobble as PBRMaterial).zOffset = -4;
    (this.m.cityBrick as PBRMaterial).zOffset = -4;
    (this.m.bogMud as PBRMaterial).zOffset = -4;
    (this.m.snowPath as PBRMaterial).zOffset = -4;
    this.streetStone = {
      blazeberg: pbr("medieval_blocks_03", "medieval_blocks_03_diff_1k.jpg", "medieval_blocks_03_nor_gl_1k.png", 3, [1.75, 1.35, 0.95], true),
      dankonia: pbr("stone_tile_wall", "stone_tile_wall_diff_1k.jpg", "stone_tile_wall_nor_gl_1k.png", 3.4, [1.5, 1.48, 1.42], true),
      blazington: pbr("cobblestone", "cobblestone_embedded_asphalt_diff_1k.jpg", "cobblestone_embedded_asphalt_nor_gl_1k.png", 4, [0.62, 0.66, 0.68], true),
      ganjagrad: this.m.snowPath,
    };
    this.wallStone = {
      blazeberg: pbr("stone_wall_05", "stone_wall_05_diff_1k.jpg", "stone_wall_05_nor_gl_1k.png", 2.5, [1.7, 1.25, 0.85]), // warm sandstone
      dankonia: pbr("stone_tile_wall", "stone_tile_wall_diff_1k.jpg", "stone_tile_wall_nor_gl_1k.png", 3, [1.55, 1.53, 1.48]), // white stone
      ganjagrad: pbr("stone_wall_05", "stone_wall_05_diff_1k.jpg", "stone_wall_05_nor_gl_1k.png", 2.5, [0.8, 0.9, 1.1]), // cool grey
      blazington: pbr("stone_wall_05", "stone_wall_05_diff_1k.jpg", "stone_wall_05_nor_gl_1k.png", 2.5, [0.55, 0.55, 0.62]), // dark stone
    };
    this.glow.push({ material: this.m.lamp as LitMaterial, color: new Color3(1, 0.75, 0.4) }, { material: this.m.clockFace as LitMaterial, color: new Color3(0.6, 0.55, 0.4) });

    for (const design of TOWN_DESIGNS) {
      this.townId = design.site.id;
      const y = townHeight(design.site.id);
      this.buildStreets(design, y);
      this.buildWall(design, y);
      this.buildLanterns(design, y);
      this.buildStreetProps(design, y);
      switch (design.style) { // (by its look, not its place: the Blaze Fest is Blazington's now)
        case "blazeberg":
          this.buildBlazeberg(design, y);
          break;
        case "dankonia":
          this.buildDankonia(design, y);
          break;
        case "ganjagrad":
          this.buildGanjagrad(design, y);
          break;
        case "blazington":
          this.buildBlazington(design, y);
          break;
      }
      this.flush(`town-${design.site.id}`, TOWN_DRAW_DISTANCE);
      this.flushLaneFringes(`town-${design.site.id}`, TOWN_DRAW_DISTANCE);
    }
    this.buildOutskirts();
    this.buildKushtar();
    for (const h of HAMLET_SITES) this.buildHamlet(h);
    this.buildRuralHomes();
  }

  /** Turns the cogs and windmill sails — call every frame. */
  update(dt: number) {
    for (const s of this.spinners) s.mesh.rotation.z += s.speed * dt;
  }

  /** 0 = day, 1 = night: lanterns and the clock faces glow. */
  setNightIntensity(intensity: number) {
    const c = Math.max(0, Math.min(1, intensity));
    for (const g of this.glow) g.material.emissiveColor.set(g.color.r * c, g.color.g * c, g.color.b * c);
  }

  // ---------- Pieces ----------

  private add(material: Material, mesh: Mesh) {
    const list = this.parts.get(material);
    if (list) list.push(mesh);
    else this.parts.set(material, [mesh]);
  }

  /** A box in a frame: local (lx, lz), bottom at ly above the frame's ground, turned `yaw` more, tipped `tilt` about its local X. */
  private box(f: Frame, material: Material, lx: number, ly: number, lz: number, w: number, h: number, d: number, yaw = 0, tilt = 0, roll = 0): Mesh {
    const m = createBox("town-part", { width: w * f.s, height: h * f.s, depth: d * f.s }, this.scene);
    const p = f.pt(lx, lz);
    m.position.set(p.x, f.h(ly + h / 2), p.z);
    m.rotation.set(tilt, f.yaw + yaw, roll);
    m.bakeCurrentTransformIntoVertices();
    this.add(material, m);
    return m;
  }

  private cylinder(f: Frame, material: Material, lx: number, ly: number, lz: number, diameter: number, height: number, tessellation = 12, diameterTop?: number, tilt = 0, yaw = 0): Mesh {
    const m = MeshBuilder.CreateCylinder("town-part", { diameter: diameter * f.s, diameterTop: (diameterTop ?? diameter) * f.s, height: height * f.s, tessellation }, this.scene);
    const p = f.pt(lx, lz);
    m.position.set(p.x, f.h(ly + height / 2), p.z);
    m.rotation.set(tilt, f.yaw + yaw, 0);
    m.bakeCurrentTransformIntoVertices();
    this.add(material, m);
    return m;
  }

  /** A small ball (a door's knob). */
  private sphere(f: Frame, material: Material, lx: number, ly: number, lz: number, diameter: number) {
    const m = MeshBuilder.CreateSphere("town-part", { diameter: diameter * f.s, segments: 6 }, this.scene);
    const p = f.pt(lx, lz);
    m.position.set(p.x, f.h(ly), p.z);
    m.bakeCurrentTransformIntoVertices();
    this.add(material, m);
  }

  /** A glazed window in a wall facing `yaw` (0: local +Z): its pane, a painted frame round it and a cross of glazing bars. */
  private window(f: Frame, lx: number, ly: number, lz: number, w: number, h: number, yaw: number) {
    const along = (u: number) => [lx + Math.cos(yaw) * u, lz - Math.sin(yaw) * u] as const;
    this.box(f, this.m.windowGlass, lx, ly, lz, w, h, 0.05, yaw);
    const t = 0.07;
    this.box(f, this.m.windowFrame, lx, ly + h - t / 2, lz, w + t, t, 0.1, yaw);
    this.box(f, this.m.windowFrame, lx, ly - t / 2, lz, w + t, t, 0.14, yaw);
    for (const side of [-1, 1]) {
      const [x, z] = along((side * w) / 2);
      this.box(f, this.m.windowFrame, x, ly, z, t, h, 0.1, yaw);
    }
    this.box(f, this.m.windowFrame, lx, ly, lz, t * 0.55, h, 0.09, yaw);
    this.box(f, this.m.windowFrame, lx, ly + h / 2 - t * 0.27, lz, w, t * 0.55, 0.09, yaw);
  }

  /** A flat disc lying on the ground. */
  private disc(f: Frame, material: Material, lx: number, lz: number, radius: number, lift: number, tessellation = 40) {
    const m = MeshBuilder.CreateDisc("town-part", { radius: radius * f.s, tessellation }, this.scene);
    const p = f.pt(lx, lz);
    m.rotation.x = Math.PI / 2;
    m.position.set(p.x, f.y + lift, p.z);
    m.bakeCurrentTransformIntoVertices();
    this.add(material, m);
  }

  /** A flat ring band (inner to outer radius) round a point, lying on the ground. */
  private ring(f: Frame, material: Material, inner: number, outer: number, lift: number, segments = 72) {
    const positions: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      for (const r of [inner * f.s, outer * f.s]) positions.push(f.x + Math.sin(a) * r, f.y + lift, f.z + Math.cos(a) * r);
      if (i < segments) {
        const v = i * 2;
        indices.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
      }
    }
    const normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);
    const data = new VertexData();
    data.positions = positions;
    data.indices = indices;
    data.normals = normals;
    const mesh = new Mesh("town-part", this.scene);
    data.applyToMesh(mesh);
    this.add(material, mesh);
  }

  /** An invisible box people bump into (named like the city's, so crowds route round it too). */
  private solid(f: Frame, lx: number, lz: number, w: number, d: number, h: number, yaw = 0) {
    const b = createBox(`building-town-${this.townId}-${this.colliderCount++}`, { width: w * f.s, height: h * f.s, depth: d * f.s }, this.scene);
    const p = f.pt(lx, lz);
    b.position.set(p.x, f.h(h / 2), p.z);
    b.rotation.y = f.yaw + yaw;
    b.isVisible = false;
    b.checkCollisions = true;
    b.freezeWorldMatrix();
  }

  /** A tree, planted with the wilds' tree models (see treeSpots): a maple turns out in autumn colours, the rest leafy — or, in the snow town, a snowy pine. */
  private tree(f: Frame, lx: number, lz: number, scale: number, crown: Material, close = false) {
    const p = f.pt(lx, lz);
    const r = Math.abs(Math.sin(p.x * 12.9898 + p.z * 78.233) * 43758.5453) % 1;
    const autumn = crown === this.m.maple;
    const snowy = TOWN_CLIMATES[this.townId as keyof typeof TOWN_CLIMATES] === "snow";
    const small = r < 0.54;
    const kind = snowy ? "snowPine" : autumn ? (small ? "autumnBroadleafSmall" : "autumnBroadleaf") : small ? "broadleafSmall" : "broadleaf";
    plantTree({ x: p.x, z: p.z, y: f.y, height: (snowy ? 7.5 : close ? 5.6 : 7) * scale * f.s * (0.85 + r * 0.3), kind });
  }

  /** A lantern post (it glows at night). */
  private lantern(f: Frame, lx: number, lz: number, height = 3) {
    // A stone foot, an iron post with a collar, and at its top a little four-barred cage round the light under a pointed cap.
    this.cylinder(f, this.m.stone, lx, -0.05, lz, 0.42, 0.3, 8, 0.28);
    this.cylinder(f, this.m.iron, lx, 0, lz, 0.1, height, 6, 0.07);
    this.cylinder(f, this.m.iron, lx, height * 0.62, lz, 0.15, 0.07, 6);
    this.box(f, this.m.iron, lx, height - 0.02, lz, 0.34, 0.05, 0.34);
    this.cylinder(f, this.m.lamp, lx, height + 0.03, lz, 0.18, 0.34, 8, 0.2);
    for (const [dx, dz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ])
      this.box(f, this.m.iron, lx + dx * 0.15, height, lz + dz * 0.15, 0.03, 0.42, 0.03);
    this.cylinder(f, this.m.iron, lx, height + 0.42, lz, 0.5, 0.24, 4, 0.04, 0, Math.PI / 4);
    this.cylinder(f, this.m.iron, lx, height + 0.64, lz, 0.05, 0.1, 6);
  }

  /** A proper tent: canvas over a ridge, its poles and guy ropes pegged out, a blanket inside. */
  private campTent(f: Frame, lx: number, lz: number, yaw: number) {
    const cos = Math.cos(f.yaw);
    const sin = Math.sin(f.yaw);
    const wx = f.x + (lx * cos + lz * sin) * f.s;
    const wz = f.z + (-lx * sin + lz * cos) * f.s;
    this.add(this.m.tentCanvas, tentMesh(this.scene, wx, f.y + 0.02, wz, f.yaw + yaw, 2.7, 1.85, 3.3));
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const at = (x: number, z: number): [number, number] => [lx + x * cy + z * sy, lz - x * sy + z * cy];
    for (const z of [1.65, -1.65]) {
      const [px, pz] = at(0, z * 1.01);
      this.cylinder(f, this.m.darkWood, px, 0, pz, 0.07, 1.9, 5);
      // The guy rope, from the ridge's end out to a peg.
      const [mx, mz] = at(0, z * 1.32);
      this.box(f, this.m.rope, mx, 0.88, mz, 0.025, 2.05, 0.025, yaw, z > 0 ? -0.56 : 0.56);
      const [gx, gz] = at(0, z * 1.62);
      this.box(f, this.m.darkWood, gx, 0, gz, 0.06, 0.18, 0.06);
    }
    const [bx, bz] = at(-0.5, -0.6);
    this.box(f, this.m.cloth1, bx, 0.03, bz, 0.9, 0.05, 1.8, yaw);
  }

  /** The frame of a landmark: on its spot, facing the town centre. */
  private landmarkFrame(design: TownDesign, spot: LandmarkSpot, y: number): Frame {
    const p = landmarkAt(design, spot);
    return new Frame(p.x, p.z, y, Math.atan2(design.site.center.x - p.x, design.site.center.z - p.z), TOWN_SCALE);
  }

  // ---------- Every town ----------

  /** The town's streets (content/cities/towns' townStreets): winding lanes in the town's own stone (trodden snow where it snows), laid as the capital's are. */
  private buildStreets(design: TownDesign, y: number) {
    void y;
    const snowy = TOWN_CLIMATES[design.site.id] === "snow";
    const material = snowy ? this.m.snowPath : ((this.streetStone as Record<string, Material>)[design.style] ?? this.streetStone[design.site.id] ?? this.m.asphalt);
    townStreets(design).forEach((st, i) => {
      for (let a = 0; a < st.pts.length - 1; a += 20) this.lane(st.pts.slice(a, Math.min(st.pts.length, a + 21)), st.width, i * 97 + a + design.site.center.x, material);
    });
  }

  /**
   * The town wall: a ring of stone just outside the houses — high, though
   * not the capital's height — with battlements, round towers, and a
   * gatehouse where the main street meets the road (the gate stands open).
   */
  private buildWall(design: TownDesign, y: number) {
    const { site } = design;
    const R = site.flatRadius + TOWN_WALL_OFFSET;
    const stone = (this.wallStone as Record<string, Material>)[design.style] ?? this.wallStone[site.id];
    const towerRoof = design.style === "blazeberg" ? this.m.roofRed : design.style === "blazington" ? this.m.roofDark : null;
    const snowy = TOWN_CLIMATES[site.id] === "snow";
    const gateHalf = design.streetWidth / 2 + 3;
    const gapHalfAngle = (gateHalf + TOWN_TOWER_RADIUS) / R;
    const base = y - 2; // sunk a little, so no slope shows a gap under it
    const top = base + TOWN_WALL_HEIGHT;
    const centre = new Frame(site.center.x, site.center.z, base, 0);
    // From one gate tower right round to the other, in equal segments (so none pokes into the gateway).
    const arc = Math.PI * 2 - gapHalfAngle * 2;
    const segments = Math.ceil((arc * R) / 12);
    const step = arc / segments;
    const segLength = step * R * 1.06;
    for (let i = 0; i < segments; i++) {
      const a = site.mainBearing + gapHalfAngle + (i + 0.5) * step;
      const p = centre.pt(Math.sin(a) * R, Math.cos(a) * R);
      const f = new Frame(p.x, p.z, base, a);
      this.box(f, stone, 0, 0, 0, segLength, TOWN_WALL_HEIGHT, TOWN_WALL_DEPTH);
      for (let m = -segLength / 2 + 1; m < segLength / 2; m += 2.6) this.box(f, stone, m, TOWN_WALL_HEIGHT, TOWN_WALL_DEPTH / 2 - 0.35, 1.3, 1.4, 0.7);
      this.solid(f, 0, 0, segLength, TOWN_WALL_DEPTH, TOWN_WALL_HEIGHT);
      if (snowy) this.box(f, this.m.snow, 0, TOWN_WALL_HEIGHT, -0.25, segLength, 0.22, TOWN_WALL_DEPTH - 0.7);
    }
    // Round towers round the ring, and one either side of the gate.
    const tower = (a: number) => {
      const p = centre.pt(Math.sin(a) * R, Math.cos(a) * R);
      const f = new Frame(p.x, p.z, base, a);
      this.cylinder(f, stone, 0, 0, 0, TOWN_TOWER_RADIUS * 2, TOWN_WALL_HEIGHT + 4, 14);
      if (towerRoof) this.cylinder(f, towerRoof, 0, TOWN_WALL_HEIGHT + 4, 0, TOWN_TOWER_RADIUS * 2 + 1.2, 4.5, 14, 0);
      else
        for (let k = 0; k < 8; k++)
          this.box(f, stone, Math.sin((k / 8) * Math.PI * 2) * (TOWN_TOWER_RADIUS - 0.4), TOWN_WALL_HEIGHT + 4, Math.cos((k / 8) * Math.PI * 2) * (TOWN_TOWER_RADIUS - 0.4), 1, 1.3, 1);
      if (snowy) this.cylinder(f, this.m.snow, 0, TOWN_WALL_HEIGHT + 4, 0, TOWN_TOWER_RADIUS * 2 - 2.6, 0.25, 14);
      this.solid(f, 0, 0, TOWN_TOWER_RADIUS * 1.6, TOWN_TOWER_RADIUS * 1.6, TOWN_WALL_HEIGHT + 4);
    };
    for (let k = 1; k < 9; k++) tower(site.mainBearing + (k / 9) * Math.PI * 2);
    for (const side of [-1, 1]) tower(site.mainBearing + side * gapHalfAngle);
    // The gatehouse: a lintel over the opening, and the doors standing open inside it.
    const g = centre.pt(Math.sin(site.mainBearing) * R, Math.cos(site.mainBearing) * R);
    const gf = new Frame(g.x, g.z, base, site.mainBearing);
    const opening = 2 + TOWN_GATE_HEIGHT; // above the sunk base
    this.box(gf, stone, 0, opening, 0, gateHalf * 2 + 1, top - base - opening, TOWN_WALL_DEPTH + 0.6);
    this.box(gf, this.m.darkWood, 0, opening - 0.6, 0, gateHalf * 2, 0.6, TOWN_WALL_DEPTH + 0.9);
    for (const side of [-1, 1]) {
      this.box(gf, this.m.darkWood, side * (gateHalf - 0.3), 2, -TOWN_WALL_DEPTH / 2 - 1.4, 0.35, TOWN_GATE_HEIGHT - 0.4, gateHalf - 0.4, 0, 0, 0);
      for (const h of [0.2, 0.55, 0.85]) this.box(gf, this.m.iron, side * (gateHalf - 0.1), 2 + (TOWN_GATE_HEIGHT - 0.4) * h, -TOWN_WALL_DEPTH / 2 - 1.4, 0.1, 0.25, gateHalf - 0.6);
    }
    this.buildGateSign(design, gf, opening, gateHalf);
  }

  /**
   * The town's name on a great board over its gate, facing the road (and a
   * smaller one inside, facing the street): dark oak in a frame, gilt
   * letters, a little roof over it, a lamp at either end that's lit at night.
   */
  private buildGateSign(design: TownDesign, gf: Frame, opening: number, gateHalf: number) {
    const material = new LitMaterial(`town-gate-sign-${design.site.id}`, this.scene);
    material.diffuseTexture = createGateSignTexture(this.scene, design.name, design.tagline);
    material.specularColor = Color3.Black();
    this.noShadow.add(material);
    this.glow.push({ material, color: new Color3(0.12, 0.1, 0.08) });
    const face = (TOWN_WALL_DEPTH + 0.6) / 2; // the gatehouse's outer face
    const board = (width: number, height: number, bottom: number, out: 1 | -1) => {
      const lz = out * (face + 0.25);
      this.box(gf, this.m.darkWood, 0, bottom - 0.3, lz, width + 0.6, height + 0.6, 0.5);
      const plane = MeshBuilder.CreatePlane("town-part", { width, height }, this.scene);
      const p = gf.pt(0, out * (face + 0.52));
      plane.position.set(p.x, gf.y + bottom + height / 2, p.z);
      plane.rotation.y = gf.yaw + (out === 1 ? Math.PI : 0);
      plane.bakeCurrentTransformIntoVertices();
      this.add(material, plane);
    };
    const width = gateHalf * 2 + 7;
    const height = width / 4;
    const bottom = opening + 0.5;
    board(width, height, bottom, 1);
    board(width * 0.6, (width * 0.6) / 4, opening + 0.4, -1);
    // Its little roof, and the lamps at its ends.
    this.box(gf, this.m.roofDark, 0, bottom + height + 0.3, face + 0.6, width + 1.6, 0.25, 1.6, 0, 0.35);
    for (const side of [-1, 1]) {
      this.box(gf, this.m.iron, side * (width / 2 + 0.9), bottom + height * 0.55, face + 0.5, 0.15, 0.15, 1.1);
      this.box(gf, this.m.lamp, side * (width / 2 + 0.9), bottom + height * 0.55 - 0.7, face + 1.0, 0.5, 0.6, 0.5);
      this.box(gf, this.m.iron, side * (width / 2 + 0.9), bottom + height * 0.55 - 0.1, face + 1.0, 0.7, 0.1, 0.7);
    }
  }

  /**
   * The streets' life: along every street's kerb, every few metres, something — a lantern, barrels, a stack of crates, a planter of
   * flowers, a bench, a hay bale, a handcart — or nothing (the same every game: seeded by where it stands). Walked through, not round
   * (they'd only trip people up on a narrow sidewalk). Under snow in the snow town.
   */
  private buildStreetProps(design: TownDesign, y: number) {
    const snowy = TOWN_CLIMATES[design.site.id] === "snow";
    void y;
    const rand = (a: number, b: number, i: number) => {
      const v = Math.sin(a * 12.9898 + b * 78.233 + i * 37.719) * 43758.5453;
      return v - Math.floor(v);
    };
    const place = (f: Frame, lx: number, lz: number, k1: number, k2: number) => {
      const pick = rand(k1, k2, 1);
      if (pick < 0.4) return;
      if (QUALITY.name !== "high" && pick >= 0.5 && rand(k1, k2, 7) < 0.6) return; // (on a phone, fewer of the benches, barrels and crates — the lanterns all kept)
      const turn = rand(k1, k2, 2) * Math.PI * 2;
      const at = new Frame(f.pt(lx, lz).x, f.pt(lx, lz).z, f.y, f.yaw + (pick < 0.62 ? 0 : turn));
      const cap = (lx2: number, ly: number, lz2: number, w: number, d: number) => {
        if (snowy) this.box(at, this.m.snowPath, lx2, ly, lz2, w, 0.06, d);
      };
      if (pick < 0.5) this.lantern(at, 0, 0, 2.8);
      else if (pick < 0.62) {
        // A bench along the kerb, its back to the street.
        this.box(at, this.m.planks, 0, 0.45, 0, 0.5, 0.08, 1.8);
        this.box(at, this.m.planks, -0.22, 0.55, 0, 0.08, 0.5, 1.8, 0, 0, -0.12);
        for (const z of [-0.75, 0.75]) this.box(at, this.m.darkWood, 0, 0, z, 0.45, 0.45, 0.1);
        cap(0, 0.53, 0, 0.5, 1.8);
      } else if (pick < 0.72) {
        // Barrels, one to three.
        const n = 1 + Math.floor(rand(k1, k2, 3) * 3);
        for (let i = 0; i < n; i++) {
          this.cylinder(at, this.m.darkWood, (i % 2) * 0.62 - 0.3, 0, Math.floor(i / 2) * 0.62 - 0.3 + i * 0.1, 0.62, 0.9, 10, 0.55);
          cap((i % 2) * 0.62 - 0.3, 0.9, Math.floor(i / 2) * 0.62 - 0.3 + i * 0.1, 0.45, 0.45);
        }
      } else if (pick < 0.81) {
        // Crates, stacked.
        this.box(at, this.m.planks, 0, 0, 0, 0.8, 0.7, 0.8);
        this.box(at, this.m.planks, 0.1, 0, 0.85, 0.75, 0.65, 0.75, 0.3);
        if (rand(k1, k2, 4) < 0.6) this.box(at, this.m.planks, 0.05, 0.7, 0.3, 0.7, 0.6, 0.7, 0.5);
        cap(0, 0.7, 0, 0.8, 0.8);
      } else if (pick < 0.9) {
        // A stone planter of flowers (of evergreens, under snow).
        this.box(at, this.m.lightStone, 0, 0, 0, 0.7, 0.5, 1.6);
        for (let i = 0; i < 5; i++) {
          const z = -0.6 + i * 0.3;
          this.cylinder(at, this.m.herb, 0, 0.45, z, 0.32, 0.4, 6, 0.1);
          if (!snowy) this.box(at, [this.m.cloth1, this.m.cloth2, this.m.cloth3][i % 3], 0, 0.82, z, 0.16, 0.08, 0.16);
        }
        cap(0, 0.5, 0, 0.7, 1.6);
      } else if (pick < 0.95 && !snowy) {
        // A hay bale or two.
        this.hayBale(at, 0, 0);
      } else {
        // A handcart, its shafts down.
        this.box(at, this.m.planks, 0, 0.45, 0, 1, 0.35, 1.5);
        for (const s of [-1, 1]) this.cylinder(at, this.m.darkWood, s * 0.58, 0.05, -0.2, 0.75, 0.08, 10, undefined, 0, Math.PI / 2);
        this.box(at, this.m.darkWood, 0, 0.1, 1.2, 0.6, 0.06, 1.1, 0, -0.35);
        cap(0, 0.8, 0, 1, 1.5);
      }
    };
    // Along every street, both sides, every few metres — clear of the other streets, the houses and the landmarks' ground.
    const houses = TOWN_BUILDINGS.filter((h) => Math.hypot(h.position.x - design.site.center.x, h.position.z - design.site.center.z) < design.site.flatRadius + 10);
    townStreets(design).forEach((st, si) => {
      if (st.width < 3.5) return; // (not down the alleys)
      for (let i = 2; i < st.pts.length - 2; i += 2) {
        const p = st.pts[i];
        const q = st.pts[i + 1];
        const len = Math.hypot(q.x - p.x, q.z - p.z) || 1;
        const yaw = Math.atan2(q.x - p.x, q.z - p.z);
        for (const side of [-1, 1]) {
          const off = st.width / 2 + 0.5;
          const x = p.x + ((q.z - p.z) / len) * off * side;
          const z = p.z - ((q.x - p.x) / len) * off * side;
          if (townStreetRoom(design, x, z) < 0.3 || Math.hypot(x - design.site.center.x, z - design.site.center.z) < design.plazaRadius + 4) continue;
          if (houses.some((h) => Math.abs(h.position.x - x) < 14 && Math.abs(h.position.z - z) < 14 && footprintsMeet({ position: { x, z }, width: 1.8, depth: 1.8 }, h, 0.2))) continue;
          place(new Frame(x, z, sampleDrawnTerrainHeight(x, z), yaw), 0, 0, si * 31 + side, i);
        }
      }
    });
  }

  /** Lanterns round the middle, between the street mouths. */
  private buildLanterns(design: TownDesign, y: number) {
    const c = new Frame(design.site.center.x, design.site.center.z, y, 0);
    const r = design.plazaRadius + 2;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + 0.13;
      if (design.streets.some((b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) < 0.25)) continue;
      this.lantern(c, Math.sin(a) * r, Math.cos(a) * r);
    }
  }

  // ---------- Blazeberg: the Blaze Fest ----------

  private buildBlazeberg(design: TownDesign, y: number) {
    const main = design.site.mainBearing;
    const c = new Frame(design.site.center.x, design.site.center.z, y, main, TOWN_SCALE); // +Z down the main street
    this.disc(c, this.m.cobble, 0, 0, design.plazaRadius / TOWN_SCALE, 0.04, 64);
    // The stage, across the square from the main street, facing it.
    this.box(c, this.m.planks, 0, 0, -20, 13, 1.2, 7);
    this.box(c, this.m.darkWood, 0, 1.2, -23.2, 13, 6, 0.5);
    for (const x of [-6, 6]) this.cylinder(c, this.m.darkWood, x, 1.2, -17, 0.35, 5.2, 8);
    this.box(c, this.m.cloth1, 0, 6.6, -20, 14, 0.18, 7.6, 0, -0.12);
    this.box(c, this.m.cloth2, 0, 1.25, -16.45, 13, 0.6, 0.06); // a valance along the stage front
    const banner = new LitMaterial("town-blazefest-banner", this.scene);
    banner.diffuseTexture = createSignTexture(this.scene, "BLAZE FEST", "Blazington · every summer", 512, 256);
    banner.specularColor = Color3.Black();
    const bp = c.pt(0, -22.9);
    const plane = MeshBuilder.CreatePlane("town-part", { width: 9 * TOWN_SCALE, height: 3 * TOWN_SCALE }, this.scene);
    plane.position.set(bp.x, c.h(5), bp.z);
    plane.rotation.y = main + Math.PI;
    plane.bakeCurrentTransformIntoVertices();
    this.add(banner, plane);
    this.solid(c, 0, -21, 13, 8, 6);
    // Benches facing the stage.
    for (let row = 0; row < 3; row++) for (const x of [-5, 0, 5]) {
        // (Benches with legs, a rail between them and a board in two planks — they were solid blocks.)
        const z = -9 + row * 3.4;
        for (const o of [-0.13, 0.13]) this.box(c, this.m.planks, x, 0.36, z + o, 3.4, 0.05, 0.23);
        this.box(c, this.m.darkWood, x, 0.16, z, 2.7, 0.06, 0.05);
        for (const s of [-1.35, 1.35]) {
          this.box(c, this.m.darkWood, x + s, 0, z, 0.09, 0.36, 0.36);
          this.box(c, this.m.darkWood, x + s, 0, z, 0.13, 0.05, 0.48);
        }
      }
    const cloths = [this.m.cloth1, this.m.cloth2, this.m.cloth3, this.m.cloth4];
    // The market: stalls in loose rings round the square, the benches and the stage left clear.
    this.market(c.x, c.z, y, 24, 36, 34, design.streets, (a) => Math.abs(Math.atan2(Math.sin(a - main - Math.PI), Math.cos(a - main - Math.PI))) < 0.7);
    // Bunting: poles round the square, strings of little flags between them.
    const poles: { x: number; z: number }[] = [];
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const pt = c.pt(Math.sin(a) * 28.5, Math.cos(a) * 28.5);
      const r = 28.5 * TOWN_SCALE;
      if (design.streets.some((b) => Math.hypot(pt.x - (c.x + Math.sin(b) * r), pt.z - (c.z + Math.cos(b) * r)) < design.streetWidth / 2 + 1.5)) continue;
      poles.push(pt);
      const pf = new Frame(pt.x, pt.z, y, 0, TOWN_SCALE);
      this.cylinder(pf, this.m.darkWood, 0, 0, 0, 0.16, 6.2, 6);
    }
    poles.forEach((p, i) => {
      const q = poles[(i + 1) % poles.length];
      const len = Math.hypot(q.x - p.x, q.z - p.z) / TOWN_SCALE;
      if (len > 20) return;
      const yaw = Math.atan2(q.x - p.x, q.z - p.z);
      const mid = new Frame((p.x + q.x) / 2, (p.z + q.z) / 2, y, yaw, TOWN_SCALE);
      this.box(mid, this.m.iron, 0, 5.9, 0, 0.04, 0.04, len);
      const n = Math.floor(len / 1.3);
      for (let k = 1; k < n; k++) {
        const t = k / n - 0.5;
        const sag = 0.6 * (1 - 4 * t * t);
        this.box(mid, cloths[(i + k) % 4], 0, 5.35 - sag, t * len, 0.02, 0.44, 0.3);
      }
    });
    // The open-air theatre: stepped stone seats in a half ring round a little round stage.
    const t = this.landmarkFrame(design, design.landmarks.theatre, y);
    this.disc(t, this.m.lightStone, 0, 3, 3.5, 0.35, 32);
    this.cylinder(t, this.m.lightStone, 0, 0, 3, 7, 0.35, 32);
    for (let tier = 0; tier < 4; tier++) {
      const r = 7 + tier * 1.6;
      for (let k = 0; k <= 8; k++) {
        const a = -Math.PI / 2 + (k / 8) * Math.PI;
        this.box(t, this.m.lightStone, Math.sin(a) * r, 0, 3 - Math.cos(a) * r, 2.9, 0.45 + tier * 0.45, 1.5, a);
      }
    }
    // The bell tower: tall stone, an open belfry with its bell, a red pyramid roof.
    const bt = this.landmarkFrame(design, design.landmarks.bellTower, y);
    this.box(bt, this.m.stone, 0, -0.5, 0, 5, 19.5, 5);
    for (const x of [-2.2, 2.2]) for (const z of [-2.2, 2.2]) this.box(bt, this.m.stone, x, 19, z, 0.7, 4, 0.7);
    this.box(bt, this.m.stone, 0, 23, 0, 5.4, 0.6, 5.4);
    this.cylinder(bt, this.m.roofRed, 0, 23.6, 0, 7.4, 5.5, 4, 0); // a four-sided spire
    this.cylinder(bt, this.m.bronze, 0, 19.6, 0, 2, 2, 12, 1.2);
    this.box(bt, this.m.darkWood, 0, 0, 2.55, 1.4, 2.6, 0.2); // the door
    this.sphere(bt, this.m.bronze, 0.48, 1.15, 2.68, 0.11); // its knob
    this.solid(bt, 0, 0, 5, 5, 20);
  }

  // ---------- Dankonia: lakes, parks and healing ----------

  private buildDankonia(design: TownDesign, y: number) {
    const main = design.site.mainBearing;
    const lake = design.site.lake!;
    const c = new Frame(design.site.center.x + lake.east, design.site.center.z + lake.north, y, main, TOWN_SCALE);
    const L = lake.radius / TOWN_SCALE;
    const plaza = design.plazaRadius / TOWN_SCALE;
    this.disc(c, this.m.water, 0, 0, L, 0.08, 64);
    this.ring(c, this.m.stone, L - 0.2, L + 0.9, 0.12, 72);
    this.ring(c, this.m.paving, L + 0.9, plaza, 0.04, 72);
    // A market on the promenade, where the lake leaves it room, else out by its edge.
    const stalls = Math.max(lake.radius + 4, design.plazaRadius - 7);
    this.market(c.x, c.z, y, stalls, stalls, 9, design.streets, (a) => [Math.PI / 2, Math.PI + Math.PI / 6, -Math.PI / 2].some((pier) => Math.abs(Math.atan2(Math.sin(a - main - pier), Math.cos(a - main - pier))) < 0.25));
    // Piers out over the water.
    for (const a of [Math.PI / 2, Math.PI + Math.PI / 6, -Math.PI / 2]) {
      const p = new Frame(c.x, c.z, y, main + a, TOWN_SCALE);
      this.box(p, this.m.planks, 0, 0.3, L - 5, 2.4, 0.18, 11);
      for (const z of [L - 9.5, L - 5, L - 1]) for (const x of [-1.1, 1.1]) this.cylinder(p, this.m.darkWood, x, -0.6, z, 0.2, 1.1, 6);
    }
    // Trees along the promenade, between the street mouths.
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + 0.26;
      if (design.streets.some((b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) < 0.3)) continue;
      const cf = new Frame(c.x, c.z, y, 0, TOWN_SCALE);
      this.tree(cf, Math.sin(a) * (plaza - 2.5), Math.cos(a) * (plaza - 2.5), 0.9 + (i % 3) * 0.15, this.m.leaf);
    }
    // The park: trees round a little fountain, benches.
    const park = this.landmarkFrame(design, design.landmarks.park, y);
    this.cylinder(park, this.m.lightStone, 0, 0, 0, 4.2, 0.6, 24);
    this.disc(park, this.m.water, 0, 0, 1.8, 0.62, 24);
    this.cylinder(park, this.m.lightStone, 0, 0.6, 0, 0.5, 1.6, 10);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      this.tree(park, Math.sin(a) * (8 + (i % 2) * 3), Math.cos(a) * (8 + (i % 2) * 3), 1 + (i % 3) * 0.2, this.m.leaf);
    }
    for (const a of [0.7, 2.8, 4.9]) this.box(park, this.m.planks, Math.sin(a) * 4.6, 0, Math.cos(a) * 4.6, 2, 0.45, 0.6, a);
    // The bathhouse: a columned hall on a stone platform round a warm pool.
    const bath = this.landmarkFrame(design, design.landmarks.bathhouse, y);
    this.box(bath, this.m.lightStone, 0, 0, 0, 20, 1, 14);
    for (let i = 0; i < 6; i++) for (const z of [-6, 6]) this.cylinder(bath, this.m.plaster, -8.5 + i * 3.4, 1, z, 0.75, 5.2, 12);
    this.box(bath, this.m.lightStone, 0, 6.2, 0, 21, 0.7, 15);
    this.box(bath, this.m.copper, 0, 6.9, 0, 18, 0.5, 12);
    this.box(bath, this.m.spring, 0, 0.82, 0, 11, 0.25, 6);
    this.box(bath, this.m.lightStone, 0, 0, 7.6, 6, 0.5, 1.2); // the step up
    this.solid(bath, 0, 0, 20, 14, 7);
    // Greenhouses: glass on iron frames, plants inside.
    const gh = this.landmarkFrame(design, design.landmarks.greenhouses, y);
    for (const x of [-6, 0, 6]) {
      this.box(gh, this.m.glass, x, 0.3, 0, 4.6, 2.6, 8);
      for (const side of [-1, 1]) this.box(gh, this.m.glass, x + side * 1.2, 2.9, 0, 2.6, 0.06, 8, 0, 0, side * -0.55);
      for (const sx of [-2.3, 2.3]) for (const sz of [-4, 0, 4]) this.box(gh, this.m.iron, x + sx, 0, sz, 0.1, 3, 0.1);
      this.box(gh, this.m.iron, x, 3.45, 0, 0.12, 0.12, 8);
      this.box(gh, this.m.stone, x, 0, 0, 4.8, 0.3, 8.2);
      for (const z of [-2.5, 0, 2.5]) this.box(gh, this.m.herb, x, 0.3, z, 3.4, 0.6, 1.2);
      this.solid(gh, x, 0, 4.8, 8.2, 3.4);
    }
    // Herb beds: raised wooden frames, rows of herbs in two greens and lavender.
    const herbs = this.landmarkFrame(design, design.landmarks.herbGarden, y);
    for (let i = 0; i < 4; i++) {
      const x = -5.4 + i * 3.6;
      this.box(herbs, this.m.planks, x, 0, 0, 2.4, 0.45, 8);
      for (let r = 0; r < 5; r++) this.box(herbs, r % 2 ? this.m.herb2 : this.m.herb, x, 0.45, -3.2 + r * 1.6, 1.8, 0.4, 0.7);
    }
    for (const x of [-8, 8]) this.box(herbs, this.m.darkWood, x, 0, 0, 0.08, 0.9, 10);
  }

  // ---------- Ganjagrad: inventors and universities ----------

  private buildGanjagrad(design: TownDesign, y: number) {
    const main = design.site.mainBearing;
    const c = new Frame(design.site.center.x, design.site.center.z, y, main, TOWN_SCALE);
    this.disc(c, this.m.snowPath, 0, 0, design.plazaRadius / TOWN_SCALE, 0.04, 56);
    this.market(c.x, c.z, y, 16, 26, 12, design.streets);
    // The giant cog on its plinth, slowly turning — facing down the main street.
    this.cylinder(c, this.m.stone, 0, 0, 0, 7.5, 1.4, 24);
    this.box(c, this.m.stone, 0, 1.4, 0, 1.6, 1.8, 2.2);
    const cog = this.buildCog(4.2);
    const cp = c.pt(0, 0);
    cog.scaling.setAll(TOWN_SCALE);
    cog.position.set(cp.x, c.h(1.4 + 1.8 + 4.2), cp.z);
    cog.rotation.y = main;
    this.spinners.push({ mesh: cog, speed: 0.18 });
    this.solid(c, 0, 0, 6.5, 6.5, 8);
    // The university: a long hall with a columned front, a copper dome on a drum, and its clock tower.
    const u = this.landmarkFrame(design, design.landmarks.university, y);
    this.box(u, this.m.lightStone, 0, 0, 0, 24, 1, 14);
    this.box(u, this.m.lightStone, 0, 1, -1, 22, 9, 11);
    this.box(u, this.m.snow, 0, 10, -1, 22.6, 0.6, 11.6);
    for (let i = 0; i < 7; i++) this.cylinder(u, this.m.plaster, -9 + i * 3, 1, 5.6, 0.8, 8.4, 12);
    this.box(u, this.m.lightStone, 0, 9.4, 5.6, 21, 1, 1.6);
    this.cylinder(u, this.m.lightStone, 0, 10.6, -1, 8, 2.4, 24);
    const dome = MeshBuilder.CreateSphere("town-part", { diameter: 8.6 * TOWN_SCALE, segments: 12, slice: 0.5 }, this.scene);
    const dp = u.pt(0, -1);
    dome.position.set(dp.x, u.h(13), dp.z);
    dome.bakeCurrentTransformIntoVertices();
    this.add(this.m.copper, dome);
    this.cylinder(u, this.m.gold, 0, 17.2, -1, 0.25, 1.6, 6);
    for (let i = 0; i < 5; i++) this.box(u, this.m.lightStone, 0, 0, 7.2 + i * 0.5, 9 - i * 0.6, 1 - i * 0.2, 0.5); // the steps
    this.solid(u, 0, -1, 22, 11, 10);
    // The clock tower beside it.
    this.box(u, this.m.lightStone, -15, 0, 0, 5, 21, 5);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const face = MeshBuilder.CreateDisc("town-part", { radius: 1.6 * TOWN_SCALE, tessellation: 24 }, this.scene);
      const fp = u.pt(-15 + Math.sin(a) * 2.53, Math.cos(a) * 2.53);
      face.position.set(fp.x, u.h(17), fp.z);
      face.rotation.y = u.yaw + a + Math.PI;
      face.bakeCurrentTransformIntoVertices();
      this.add(this.m.clockFace, face);
      this.box(u, this.m.iron, -15 + Math.sin(a) * 2.6, 17, Math.cos(a) * 2.6, 0.12, 1.2, 0.05, a); // the hands
      this.box(u, this.m.iron, -15 + Math.sin(a) * 2.6, 17.55, Math.cos(a) * 2.6, 0.9, 0.12, 0.05, a);
    }
    this.cylinder(u, this.m.snow, -15, 21, 0, 7.4, 5, 4, 0);
    this.solid(u, -15, 0, 5, 5, 21);
    // The observatory: a round tower, a metal dome, a telescope peering out.
    const o = this.landmarkFrame(design, design.landmarks.observatory, y);
    this.cylinder(o, this.m.stone, 0, 0, 0, 7, 9, 20);
    const odome = MeshBuilder.CreateSphere("town-part", { diameter: 7.6 * TOWN_SCALE, segments: 12, slice: 0.5 }, this.scene);
    const op = o.pt(0, 0);
    odome.position.set(op.x, o.h(9), op.z);
    odome.bakeCurrentTransformIntoVertices();
    this.add(this.m.iron, odome);
    this.cylinder(o, this.m.bronze, 0, 10.5, -1.2, 0.8, 5, 12, 0.55, -0.7);
    this.box(o, this.m.darkWood, 0, 0, 3.55, 1.4, 2.4, 0.2);
    this.solid(o, 0, 0, 7, 7, 9);
    // Windmills on the edge of town, sails turning.
    for (const key of ["windmillA", "windmillB"]) {
      const w = this.landmarkFrame(design, design.landmarks[key], y);
      this.cylinder(w, this.m.plaster, 0, 0, 0, 5, 10, 8, 3.2);
      this.cylinder(w, this.m.snow, 0, 10, 0, 4, 2.6, 8, 0);
      this.box(w, this.m.darkWood, 0, 0, 2.4, 1.2, 2.2, 0.2);
      const sails = this.buildSails();
      const sp = w.pt(0, 2.1);
      sails.scaling.setAll(TOWN_SCALE);
      sails.position.set(sp.x, w.h(9.4), sp.z);
      sails.rotation.y = w.yaw;
      this.spinners.push({ mesh: sails, speed: key === "windmillA" ? 0.6 : 0.45 });
      this.solid(w, 0, 0, 4.6, 4.6, 10);
    }
  }

  /** A cog wheel (standing upright in its local XY plane), one mesh, turned about its own axle. */
  private buildCog(radius: number): Mesh {
    const pieces: Mesh[] = [];
    const rim = MeshBuilder.CreateTorus("cog", { diameter: radius * 2, thickness: radius * 0.28, tessellation: 32 }, this.scene);
    rim.rotation.x = Math.PI / 2;
    rim.bakeCurrentTransformIntoVertices();
    pieces.push(rim);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const tooth = createBox("cog", { width: radius * 0.24, height: radius * 0.3, depth: radius * 0.24 }, this.scene);
      tooth.position.set(Math.sin(a) * radius * 1.12, Math.cos(a) * radius * 1.12, 0);
      tooth.rotation.z = -a;
      tooth.bakeCurrentTransformIntoVertices();
      pieces.push(tooth);
    }
    for (let i = 0; i < 4; i++) {
      const spoke = createBox("cog", { width: radius * 0.16, height: radius * 2, depth: radius * 0.14 }, this.scene);
      spoke.rotation.z = (i * Math.PI) / 4;
      spoke.bakeCurrentTransformIntoVertices();
      pieces.push(spoke);
    }
    const hub = MeshBuilder.CreateCylinder("cog", { diameter: radius * 0.5, height: radius * 0.4, tessellation: 16 }, this.scene);
    hub.rotation.x = Math.PI / 2;
    hub.bakeCurrentTransformIntoVertices();
    pieces.push(hub);
    return this.spinner(pieces, this.m.bronze, "town-cog");
  }

  /** Four windmill sails on a hub, one mesh. */
  private buildSails(): Mesh {
    const pieces: Mesh[] = [];
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const blade = createBox("sail", { width: 1.1, height: 7, depth: 0.08 }, this.scene);
      blade.position.set(Math.sin(a) * 3.8, Math.cos(a) * 3.8, 0);
      blade.rotation.z = -a;
      blade.bakeCurrentTransformIntoVertices();
      pieces.push(blade);
    }
    const hub = MeshBuilder.CreateCylinder("sail", { diameter: 0.7, height: 0.6, tessellation: 10 }, this.scene);
    hub.rotation.x = Math.PI / 2;
    hub.bakeCurrentTransformIntoVertices();
    pieces.push(hub);
    return this.spinner(pieces, this.m.planks, "town-sails");
  }

  private spinner(pieces: Mesh[], material: Material, name: string): Mesh {
    for (const p of pieces) this.keepPosNormalUv(p);
    const merged = Mesh.MergeMeshes(pieces, true, true, undefined, false, false)!;
    merged.name = name;
    merged.material = material;
    merged.isPickable = false;
    merged.receiveShadows = true;
    merged.addLODLevel(TOWN_DRAW_DISTANCE, null);
    this.shadows?.addShadowCaster(merged);
    return merged;
  }

  // ---------- Blazington: zen spas and gardens ----------

  private buildBlazington(design: TownDesign, y: number) {
    const main = design.site.mainBearing;
    const c = new Frame(design.site.center.x, design.site.center.z, y, main, TOWN_SCALE);
    const plaza = design.plazaRadius / TOWN_SCALE;
    // The zen garden: raked gravel in rings round three mossy rocks.
    this.disc(c, this.m.cobble, 0, 0, plaza, 0.035, 64);
    this.disc(c, this.m.gravel, 0, 0, 15, 0.045, 56);
    this.market(c.x, c.z, y, 22, 33, 30, design.streets);
    for (const r of [4.5, 7.5, 10.5, 13.5]) this.ring(c, this.m.rake, r - 0.06, r + 0.06, 0.06, 72);
    for (const [x, z, s] of [
      [-2.5, 1.5, 1.6],
      [3, -2, 1.1],
      [0.5, 4, 0.8],
    ]) {
      const rock = MeshBuilder.CreateIcoSphere("town-part", { radius: s * TOWN_SCALE, subdivisions: 1, flat: true }, this.scene);
      const p = c.pt(x, z);
      rock.scaling.y = 0.6;
      rock.position.set(p.x, c.h(s * 0.3), p.z);
      rock.bakeCurrentTransformIntoVertices();
      this.add(this.m.stone, rock);
    }
    this.ring(c, this.m.stone, 14.6, 15.4, 0.08, 72); // the garden's kerb
    this.ring(c, this.m.stone, plaza - 0.6, plaza + 0.2, 0.08, 72); // the square's
    // The gate over the main street, where the road comes in.
    const gp = c.pt(0, (design.site.flatRadius - 22) / TOWN_SCALE);
    const gate = new Frame(gp.x, gp.z, y, main, TOWN_SCALE);
    for (const x of [-3.2, 3.2]) this.cylinder(gate, this.m.cloth1, x, 0, 0, 0.6, 6.4, 12);
    this.box(gate, this.m.roofDark, 0, 6.2, 0, 9.4, 0.5, 0.9);
    this.box(gate, this.m.cloth1, 0, 5.2, 0, 7.6, 0.35, 0.5);
    // Bamboo screens along the main street near the garden.
    for (const side of [-1, 1]) this.box(c, this.m.bamboo, side * (design.streetWidth / TOWN_SCALE / 2 + 0.6), 0, plaza + 8, 0.2, 1.9, 9);
    // The pagoda: five tiers, each roof wider than its storey, a spire on top.
    const pg = this.landmarkFrame(design, design.landmarks.pagoda, y);
    this.box(pg, this.m.stone, 0, 0, 0, 10, 0.8, 10);
    let h = 0.8;
    for (let tier = 0; tier < 5; tier++) {
      const s = 7 - tier * 1.15;
      const th = tier === 0 ? 3 : 2.2;
      this.box(pg, this.m.plaster, 0, h, 0, s, th, s);
      for (const x of [-s / 2, s / 2]) for (const z of [-s / 2, s / 2]) this.box(pg, this.m.darkWood, x, h, z, 0.3, th, 0.3);
      h += th;
      this.box(pg, this.m.roofDark, 0, h, 0, s + 2.6, 0.35, s + 2.6);
      // Upturned eave tips at the corners.
      for (const x of [-1, 1]) for (const z of [-1, 1]) this.box(pg, this.m.roofDark, (x * (s + 2.6)) / 2, h + 0.15, (z * (s + 2.6)) / 2, 0.5, 0.25, 0.5, Math.PI / 4, x * z * 0.3);
      h += 0.35;
    }
    this.cylinder(pg, this.m.gold, 0, h, 0, 0.3, 3.2, 8, 0.08);
    this.box(pg, this.m.darkWood, 0, 0.8, 3.52, 1.3, 2.3, 0.1);
    this.solid(pg, 0, 0, 7.4, 7.4, h);
    // The hot springs: steaming stone pools among rocks, a little bath house.
    const hs = this.landmarkFrame(design, design.landmarks.hotSprings, y);
    for (const [x, z, d] of [
      [-4, 1, 6.5],
      [3.5, -2, 5],
      [2, 5, 4],
    ]) {
      this.cylinder(hs, this.m.stone, x, 0, z, d + 1, 0.55, 20);
      this.disc(hs, this.m.spring, x, z, d / 2, 0.58, 24);
      this.disc(hs, this.m.glass, x, z, d / 2 - 0.2, 1.1, 16); // a faint haze of steam over the water
    }
    for (const [x, z, s] of [
      [-7.5, -3, 1],
      [7, 3, 0.8],
      [-1, -6, 0.9],
    ]) {
      const rock = MeshBuilder.CreateIcoSphere("town-part", { radius: s * TOWN_SCALE, subdivisions: 1, flat: true }, this.scene);
      const p = hs.pt(x, z);
      rock.scaling.y = 0.7;
      rock.position.set(p.x, hs.h(s * 0.35), p.z);
      rock.bakeCurrentTransformIntoVertices();
      this.add(this.m.stone, rock);
    }
    this.box(hs, this.m.darkWood, -7, 0, 7, 4, 2.6, 3);
    this.box(hs, this.m.roofDark, -7, 2.6, 7, 5, 0.3, 4, 0, 0.12);
    this.solid(hs, -7, 7, 4, 3, 2.6);
    // The koi pond: stepping stones across it, stone lanterns round it, maples.
    const kp = this.landmarkFrame(design, design.landmarks.koiPond, y);
    this.disc(kp, this.m.water, 0, 0, 9, 0.08, 40);
    this.ring(kp, this.m.stone, 8.8, 9.8, 0.14, 48);
    for (let i = 0; i < 6; i++) this.cylinder(kp, this.m.stone, -7.5 + i * 3, 0, Math.sin(i * 1.3) * 1.2, 1.1, 0.24, 10);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const lx = Math.sin(a) * 11;
      const lz = Math.cos(a) * 11;
      this.box(kp, this.m.stone, lx, 0, lz, 0.9, 0.3, 0.9);
      this.box(kp, this.m.stone, lx, 0.3, lz, 0.35, 1.1, 0.35);
      this.box(kp, this.m.lamp, lx, 1.4, lz, 0.55, 0.45, 0.55);
      this.box(kp, this.m.stone, lx, 1.85, lz, 1.1, 0.25, 1.1);
      this.tree(kp, Math.sin(a + 0.4) * 13.5, Math.cos(a + 0.4) * 13.5, 0.9 + i * 0.08, this.m.maple);
    }
    // Maples round the zen garden too.
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.5;
      if (design.streets.some((b) => Math.abs(Math.atan2(Math.sin(a + main - b), Math.cos(a + main - b))) < 0.35)) continue;
      this.tree(c, Math.sin(a) * (plaza + 4), Math.cos(a) * (plaza + 4), 0.85, this.m.maple);
    }
  }

  // ---------- Out in the countryside ----------

  /** The places between the towns (content/world/geography OUTSKIRT_SPOTS), merged per patch of country. */
  private buildOutskirts() {
    const patches = new Map<string, OutskirtSpot[]>();
    // (On a phone only every other one of the old ruins, wrecks and wells — the lived-in huts all kept: less to hold, nothing missed.)
    const phone = QUALITY.name !== "high";
    const ruins = new Set<OutskirtSpot["kind"]>(["brokenHouse", "brokenHut", "wreckage", "well", "fieldWall", "ruin", "stones", "plot", "yard"]);
    for (const [i, spot] of OUTSKIRT_SPOTS.entries()) {
      if (phone && ruins.has(spot.kind) && i % 2) continue;
      const key = `${Math.floor(spot.x / OUTSKIRT_PATCH)},${Math.floor(spot.z / OUTSKIRT_PATCH)}`;
      const list = patches.get(key);
      if (list) list.push(spot);
      else patches.set(key, [spot]);
    }
    for (const [key, spots] of patches) {
      for (const spot of spots) {
        this.townId = `outskirts-${key}`;
        // On sloping ground: stand it at the lowest of a few points round it, so nothing floats.
        let y = Infinity;
        for (const [dx, dz] of [
          [0, 0],
          [4, 0],
          [-4, 0],
          [0, 4],
          [0, -4],
        ])
          y = Math.min(y, sampleDrawnTerrainHeight(spot.x + dx, spot.z + dz));
        // (A plot wants level ground: on a bank it'd hang over it. Not laid out there.)
        if ((spot.kind === "plot" || spot.kind === "yard") && sampleDrawnTerrainHeight(spot.x, spot.z) - y > 0.45) continue;
        const f = new Frame(spot.x, spot.z, y - 0.1, spot.yaw);
        this.outskirtBuilders[spot.kind](f, spot);
      }
      this.flush(`outskirts-${key}`, OUTSKIRT_DRAW_DISTANCE);
    }
  }

  /**
   * The little streets between a hamlet's houses: a lane round the village
   * between each ring of houses and the next (and one behind the last),
   * a few lanes out from the square through the gaps to them, and a
   * trodden path from every door to the nearest lane or the square — each
   * laid only where it doesn't run under a house, a garden or a tree.
   */
  /** A village's ground isn't lawn: worn patches over it, soft-edged — packed earth and gravel in a rich one, earth and mud in a poor one. */
  private villageGround(h: HamletSite) {
    if (climateWeight(h.center.x, h.center.z, "snow") > 0.5) return;
    const plan = villagePlan(h);
    const rnd = (i: number, k: number) => {
      const v = Math.sin((h.center.x + i * 5.3) * 12.9898 + (h.center.z - k * 3.1) * 78.233) * 43758.5453;
      return v - Math.floor(v);
    };
    const wealth = villageWealth(h);
    const count = QUALITY.name === "high" ? 34 : 16;
    for (let i = 0; i < count; i++) {
      const a = rnd(i, 1) * Math.PI * 2;
      const d = plan.squareRadius + Math.sqrt(rnd(i, 2)) * (h.flatRadius - plan.squareRadius + 2);
      const x = h.center.x + Math.sin(a) * d;
      const z = h.center.z + Math.cos(a) * d;
      const radius = 3 + rnd(i, 3) * 6;
      if (isWater(x, z, radius + 2)) continue; // (never a patch of ground laid over a river's water)
      const pick = rnd(i, 4);
      const material = pick < 0.6 ? this.m.dirt : wealth >= 0.5 ? this.m.villageCobble : this.m.bogMud;
      markPatch(x, z, radius * 0.6, 0.045);
      const fringe = this.laneFringe(material);
      const base = fringe.positions.length / 3;
      const put = (px: number, pz: number, alpha: number) => {
        fringe.positions.push(px, sampleDrawnTerrainHeight(px, pz) + 0.05, pz);
        fringe.colors.push(1, 1, 1, alpha);
        fringe.uvs.push(px / fringe.tile, pz / fringe.tile);
      };
      put(x, z, 0.88);
      const around = 12;
      for (let k = 0; k < around; k++) {
        const t = (k / around) * Math.PI * 2;
        const r2 = radius * (0.7 + rnd(i, 10 + k) * 0.5);
        put(x + Math.sin(t) * r2 * 0.55, z + Math.cos(t) * r2 * 0.55, 0.8);
        put(x + Math.sin(t) * r2, z + Math.cos(t) * r2, 0);
      }
      for (let k = 0; k < around; k++) {
        const n = (k + 1) % around;
        const i0 = base + 1 + k * 2;
        const o0 = i0 + 1;
        const i1 = base + 1 + n * 2;
        const o1 = i1 + 1;
        fringe.indices.push(base, i0, i1, base, i1, i0, i0, o0, o1, i0, o1, i1, i0, o1, o0, i0, i1, o1);
      }
    }
  }

  /** A village's name on a sign by the way in at (x, z), read from whoever's coming in along `bearing` (outward from the village). */
  private villageSign(material: Material, x: number, z: number, bearing: number) {
    const sy = sampleDrawnTerrainHeight(x, z);
    const sf = new Frame(x, z, sy, bearing);
    for (const lx of [-1.6, 1.6]) this.box(sf, this.m.darkWood, lx, 0, 0, 0.18, 2.9, 0.18);
    this.box(sf, this.m.darkWood, 0, 1.55, 0, 3.6, 1.05, 0.12);
    const plane = MeshBuilder.CreatePlane("town-part", { width: 3.4, height: 0.85 }, this.scene);
    const pp = sf.pt(0, 0.075);
    plane.position.set(pp.x, sy + 2.075, pp.z);
    plane.rotation.y = bearing + Math.PI; // facing outward, toward whoever's coming
    plane.bakeCurrentTransformIntoVertices();
    this.add(material, plane);
    // (And the same on its back, read the right way round from that side too.)
    const back = MeshBuilder.CreatePlane("town-part", { width: 3.4, height: 0.85 }, this.scene);
    const bp = sf.pt(0, -0.075);
    back.position.set(bp.x, sy + 2.075, bp.z);
    back.rotation.y = bearing;
    back.bakeCurrentTransformIntoVertices();
    this.add(material, back);
    this.box(sf, this.m.roofDark, 0, 2.6, 0, 3.9, 0.12, 0.6);
  }

  /** The village being laid has mud for streets. */
  private muddy = false;

  /** A bale of hay (the user's model, drawn with the wilds' instancing: see treeSpots). */
  private hayBale(f: Frame, lx: number, lz: number, size = 1) {
    const p = f.pt(lx, lz);
    plantTree({ x: p.x, z: p.z, y: sampleDrawnTerrainHeight(p.x, p.z) - 0.02, height: 1.05 * size, kind: "hayBale", yaw: Math.abs(Math.sin(p.x * 3.7 + p.z * 5.1)) * 6.28 });
  }

  /** A market stall (the user's tents), turned to face `yaw`. */
  private tent(x: number, z: number, y: number, yaw: number, which: number) {
    plantTree({ x, z, y, height: which ? 3.5 : 2.9, kind: which ? "tentB" : "tentA", yaw });
  }

  private marketTaken: { x: number; z: number }[] = [];
  /** A market: stalls shoulder to shoulder in two loose rings `from` and `to` m from a middle with an aisle between them, facing each other across it (a few left out, as gaps), clear of the streets' mouths (`streets`, bearings) and anything else `avoid`s. */
  private market(cx: number, cz: number, y: number, from: number, to: number, count: number, streets: number[], avoid: (a: number, r: number) => boolean = () => false) {
    let placed = 0;
    for (const [row, r] of [from, to].map((v, k) => [k, v] as const)) {
      if (row === 1 && to === from) break;
      const step = 6.4 / r;
      for (let a = row * 0.4; a < Math.PI * 2 - step / 2 + row * 0.4 && placed < count; a += step) {
        const k = Math.round(a * 37);
        const wob = Math.sin(k * 12.9898) * 43758.5453;
        const v = wob - Math.floor(wob);
        if (v < 0.12) continue; // (a gap)
        const rr = r + (v - 0.5) * 1.6;
        if (streets.some((b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) * rr < 6.5)) continue;
        if (avoid(a, rr)) continue;
        const x = cx + Math.sin(a) * rr;
        const z = cz + Math.cos(a) * rr;
        if (this.marketTaken.some((q) => Math.hypot(q.x - x, q.z - z) < 5.6)) continue;
        this.marketTaken.push({ x, z });
        // (The inner ring faces out, the outer in: the aisle between is the market.)
        const facing = Math.atan2(cx - x, cz - z) + (row === 0 ? Math.PI : 0) + (v - 0.5) * 0.25;
        this.tent(x, z, y, facing, v > 0.68 ? 1 : 0);
        placed++;
      }
    }
  }

  /** The small things of a lived-in village: woodpiles against a house wall, a handcart left by the way, a washing line between two posts. */
  private villageLife(h: HamletSite) {
    const plan = villagePlan(h);
    const houses = HAMLET_BUILDINGS.filter((b) => b.id.startsWith(`${h.id}-house-`) && b.model !== "church" && !b.id.includes("-house-tower"));
    const rnd = (i: number, k: number) => {
      const v = Math.sin((h.center.x + i * 3.3) * 12.9898 + (h.center.z - k * 7.1) * 78.233) * 43758.5453;
      return v - Math.floor(v);
    };
    const clear = (x: number, z: number, r: number) =>
      laneRoomAt(plan, x, z) > r &&
      !houses.some((o) => footprintsMeet({ position: { x, z }, width: r * 2, depth: r * 2 }, o, 0.2)) &&
      !this.builtOn(x, z, r) &&
      !VILLAGE_GARDENS.some((g) => Math.hypot(g.x - x, g.z - z) < Math.hypot(g.width, g.depth) / 2 + r);
    houses.forEach((b, i) => {
      const pick = rnd(i, 1);
      const yaw = b.facingYaw ?? 0;
      const side = rnd(i, 2) < 0.5 ? -1 : 1;
      const lx = side * (b.width / 2 + 0.9);
      const lz = (rnd(i, 3) - 0.5) * b.depth * 0.5;
      const x = b.position.x + Math.cos(yaw) * lx + Math.sin(yaw) * lz;
      const z = b.position.z - Math.sin(yaw) * lx + Math.cos(yaw) * lz;
      const f = new Frame(x, z, sampleDrawnTerrainHeight(x, z), yaw);
      if (pick < 0.25 && clear(x, z, 0.9)) {
        // Firewood: split logs stacked along the wall under a little lean-to of boards.
        for (let row = 0; row < 3; row++) for (let k = 0; k < 5 - row; k++) this.cylinder(f, this.m.darkWood, 0, 0.18 + row * 0.3, -0.75 + k * 0.32 + row * 0.16, 0.14, 1.1, 6, undefined, 0, Math.PI / 2);
        this.box(f, this.m.planks, 0.1, 1.15, 0, 0.9, 0.06, 2, 0, 0, 0.25);
      } else if (pick < 0.47 && clear(x, z, 1.4)) {
        // A handcart, its shafts down.
        this.box(f, this.m.planks, 0, 0.55, 0, 1.2, 0.5, 1.8);
        for (const s of [-1, 1]) this.cylinder(f, this.m.darkWood, s * 0.68, 0.45, 0.1, 0.9, 0.08, 10, undefined, 0, Math.PI / 2);
        for (const s of [-0.4, 0.4]) this.box(f, this.m.darkWood, s, 0.2, 1.4, 0.07, 0.07, 1.4, 0, 0.4);
      } else if (pick < 0.57 && clear(x, z, 1.8)) {
        // A washing line, a few things pegged out on it.
        for (const s of [-1.6, 1.6]) this.box(f, this.m.darkWood, 0, 0, s, 0.09, 1.9, 0.09);
        this.box(f, this.m.iron, 0, 1.82, 0, 0.02, 0.02, 3.2);
        const cloths = [this.m.cloth1, this.m.cloth2, this.m.cloth3, this.m.plaster];
        for (let k = 0; k < 4; k++) this.box(f, cloths[(i + k) % cloths.length], 0, 1.25, -1.1 + k * 0.7, 0.03, 0.55, 0.45);
      }
    });
  }

  /** More of a working village's things about its square and lanes: handcarts left by the way, barrels stood in twos and threes. */
  private villageCarts(h: HamletSite) {
    const plan = villagePlan(h);
    const wealth = villageWealth(h);
    const rnd = (i: number, k: number) => {
      const v = Math.sin((h.center.x - i * 4.7) * 12.9898 + (h.center.z + k * 2.9) * 78.233) * 43758.5453;
      return v - Math.floor(v);
    };
    const clear = (x: number, z: number, r: number) => laneRoomAt(plan, x, z) > r && !this.builtOn(x, z, r) && Math.hypot(x - h.center.x, z - h.center.z) > plan.squareRadius - 1;
    let carts = 0;
    let barrels = 0;
    const wantCarts = 3 + Math.round(wealth * 2);
    const wantBarrels = 5 + Math.round(wealth * 4);
    for (let i = 0; i < 80 && (carts < wantCarts || barrels < wantBarrels); i++) {
      // By a lane's side, or round the square's edge.
      const lane = plan.lanes[Math.floor(rnd(i, 1) * plan.lanes.length) % Math.max(1, plan.lanes.length)];
      let x: number;
      let z: number;
      let yaw: number;
      if (lane && lane.line.length > 2 && rnd(i, 2) < 0.7) {
        const k = 1 + Math.floor(rnd(i, 3) * (lane.line.length - 2));
        const a = lane.line[k - 1];
        const b = lane.line[k];
        const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        const side = rnd(i, 4) < 0.5 ? -1 : 1;
        const off = lane.width / 2 + 1.3;
        x = b.x - ((b.z - a.z) / len) * off * side;
        z = b.z + ((b.x - a.x) / len) * off * side;
        yaw = Math.atan2(b.x - a.x, b.z - a.z);
      } else {
        const a = rnd(i, 5) * Math.PI * 2;
        const d = plan.squareRadius + 1.5;
        x = h.center.x + Math.sin(a) * d;
        z = h.center.z + Math.cos(a) * d;
        yaw = a + Math.PI / 2;
      }
      if (Math.hypot(x - h.center.x, z - h.center.z) > h.flatRadius - 3) continue;
      const cart = carts < wantCarts && (barrels >= wantBarrels || rnd(i, 6) < 0.45);
      if (!clear(x, z, cart ? 1.6 : 0.9)) continue;
      if (cart) {
        const f = new Frame(x, z, sampleDrawnTerrainHeight(x, z), yaw + (rnd(i, 7) - 0.5) * 0.4);
        // A handcart, its shafts down, a sack or a bale in it now and then.
        this.box(f, this.m.planks, 0, 0.55, 0, 1.2, 0.5, 1.8);
        for (const s of [-1, 1]) this.cylinder(f, this.m.darkWood, s * 0.68, 0.45, 0.1, 0.9, 0.08, 10, undefined, 0, Math.PI / 2);
        for (const s of [-0.4, 0.4]) this.box(f, this.m.darkWood, s, 0.2, 1.4, 0.07, 0.07, 1.4, 0, 0.4);
        if (rnd(i, 8) < 0.5) this.box(f, this.m.cloth2, 0, 1.05, -0.2, 0.9, 0.35, 0.8);
        this.solid(f, 0, 0, 1.3, 2.4, 1.2);
        carts++;
      } else {
        const n = 2 + Math.floor(rnd(i, 9) * 2);
        for (let q = 0; q < n; q++) {
          const bx = x + Math.cos(yaw) * (q - (n - 1) / 2) * 0.75;
          const bz = z - Math.sin(yaw) * (q - (n - 1) / 2) * 0.75;
          plantTree({ x: bx, z: bz, y: sampleDrawnTerrainHeight(bx, bz), height: 0.9 + rnd(i + q, 10) * 0.15, kind: "barrel", yaw: rnd(i + q, 11) * 6.28 });
        }
        barrels++;
      }
    }
  }

  /** The houses' flower gardens: dug earth, a little wattle fence round three sides. */
  private villageGardens(h: HamletSite, y: number) {
    for (const g of VILLAGE_GARDENS.filter((q) => q.village === h.id)) {
      if (this.villageSolids.some((b) => footprintsMeet({ position: { x: g.x, z: g.z }, width: g.width, depth: g.depth }, b, 0.2))) continue;
      const f = new Frame(g.x, g.z, Math.min(y, sampleDrawnTerrainHeight(g.x, g.z)), g.yaw);
      this.box(f, this.m.dirt, 0, 0, 0, g.width, 0.06, g.depth);
      const w = g.width / 2 + 0.15;
      const d = g.depth / 2 + 0.15;
      for (const [x0, z0, x1, z1] of [
        [-w, -d, w, -d],
        [-w, -d, -w, d],
        [w, -d, w, d],
      ]) {
        const len = Math.hypot(x1 - x0, z1 - z0);
        const turn = Math.atan2(x1 - x0, z1 - z0);
        this.box(f, this.m.darkWood, (x0 + x1) / 2, 0.42, (z0 + z1) / 2, 0.05, 0.07, len, turn);
        this.box(f, this.m.darkWood, (x0 + x1) / 2, 0.22, (z0 + z1) / 2, 0.05, 0.07, len, turn);
        const n = Math.max(1, Math.round(len / 1.6));
        for (let k = 0; k <= n; k++) this.box(f, this.m.darkWood, x0 + ((x1 - x0) * k) / n, 0, z0 + ((z1 - z0) * k) / n, 0.08, 0.56, 0.08);
      }
    }
  }

  /** A low rail fence round a house or two, open at its door: only where it stands clear of its neighbours and the streets. */
  private houseFences(h: HamletSite, y: number) {
    const houses = HAMLET_BUILDINGS.filter((b) => b.id.startsWith(`${h.id}-house-`));
    const plan = villagePlan(h);
    const ROOM = 1.7;
    const GATE = 1.5;
    houses.forEach((b, i) => {
      if (b.model === "church" || b.id.includes("-house-tower") || b.model === "barn") return;
      if (VILLAGE_GARDENS.some((g) => g.house === b.id)) return; // (its garden's its own fence: see villageGardens)
      if (((Math.sin(b.position.x * 3.17 + b.position.z * 5.31 + i) * 43758.5453) % 1 + 1) % 1 > 0.6) return; // (0.32 till 2026-11-27: more of them fenced)
      const width = b.width + ROOM * 2;
      const depth = b.depth + ROOM * 2;
      const plot = { position: b.position, width, depth, facingYaw: b.facingYaw };
      if (houses.some((o) => o !== b && footprintsMeet(plot, o, 0.5))) return;
      const yaw = b.facingYaw ?? 0;
      const corners = [-1, 1].flatMap((u) => [-1, 1].map((v) => ({ x: b.position.x + (Math.cos(yaw) * u * width) / 2 + (Math.sin(yaw) * v * depth) / 2, z: b.position.z - (Math.sin(yaw) * u * width) / 2 + (Math.cos(yaw) * v * depth) / 2 })));
      if (plan.kind !== "rings" && corners.some((c) => laneRoomAt(plan, c.x, c.z) < 0.3)) return;
      if (corners.some((c) => Math.hypot(c.x - h.center.x, c.z - h.center.z) > h.flatRadius + 2)) return;
      const f = new Frame(b.position.x, b.position.z, Math.min(y, ...corners.map((c) => sampleDrawnTerrainHeight(c.x, c.z))), yaw);
      const w = width / 2;
      const d = depth / 2;
      const across = b.model ? (BUILDING_MODEL_SIZE[b.model].doorAcross ?? 0) : 0;
      // (Along its front the gate's left open in front of the door.)
      const gate = Math.max(-w + 1, Math.min(w - 1, -across));
      for (const [x0, z0, x1, z1] of [
        [-w, -d, w, -d],
        [-w, -d, -w, d],
        [w, -d, w, d],
        [-w, d, gate - GATE, d],
        [gate + GATE, d, w, d],
      ]) {
        const len = Math.hypot(x1 - x0, z1 - z0);
        if (len < 0.6) continue;
        const turn = Math.atan2(x1 - x0, z1 - z0);
        this.box(f, this.m.darkWood, (x0 + x1) / 2, 0.68, (z0 + z1) / 2, 0.07, 0.09, len, turn);
        this.box(f, this.m.darkWood, (x0 + x1) / 2, 0.34, (z0 + z1) / 2, 0.07, 0.09, len, turn);
        const posts = Math.max(1, Math.round(len / (QUALITY.name === "high" ? 2 : 4)));
        for (let k = 0; k <= posts; k++) this.box(f, this.m.darkWood, x0 + ((x1 - x0) * k) / posts, 0, z0 + ((z1 - z0) * k) / posts, 0.11, 0.92, 0.11);
        this.solid(f, (x0 + x1) / 2, (z0 + z1) / 2, 0.22, len, 1.1, turn);
      }
    });
  }

  private hamletLanes(h: HamletSite, obstacles: { x: number; z: number; r: number }[]) {
    const prefix = `${h.id}-house-`;
    // (The village's shops and its Werkstatt too: on its streets, each with its path to its door.)
    const houses = [...HAMLET_BUILDINGS.filter((b) => b.id.startsWith(prefix)), ...[...HAMLET_SHOPS.buildings, ...HAMLET_WERKSTAETTEN.buildings].filter((b) => b.id.endsWith(`-${h.id}`))];
    const ringCount = villageRings(h);
    const R = HAMLET_SQUARE_RADIUS;
    const { x: cx, z: cz } = h.center;
    // Clear of every house by `margin` (its footprint turned with it), and of the other things in the way.
    const clear = (x: number, z: number, margin: number, except?: (typeof houses)[number]) => {
      for (const b of houses) {
        if (b === except) continue;
        const yaw = b.facingYaw ?? 0;
        const dx = x - b.position.x;
        const dz = z - b.position.z;
        const lx = dx * Math.cos(yaw) - dz * Math.sin(yaw);
        const lz = dx * Math.sin(yaw) + dz * Math.cos(yaw);
        if (Math.abs(lx) < b.width / 2 + margin && Math.abs(lz) < b.depth / 2 + margin) return false;
      }
      for (const o of obstacles) if (Math.hypot(x - o.x, z - o.z) < o.r + margin) return false;
      return true;
    };
    const plan = villagePlan(h);
    const at = (a: number, d: number) => ({ x: cx + Math.sin(a) * d, z: cz + Math.cos(a) * d });
    // Lays a line of points as lane, in runs between the stretches that aren't clear.
    const lay = (pts: { x: number; z: number }[], width: number, seedBase: number, except?: (typeof houses)[number]) => {
      let run: { x: number; z: number }[] = [];
      const end = () => {
        if (run.length > 1) this.lane(run, width, seedBase);
        run = [];
      };
      for (const p of pts) {
        if (clear(p.x, p.z, width / 2 + 0.3, except)) run.push(p);
        else end();
      }
      end();
    };

    // A plan of its own: its streets as they're drawn, and a path from each door to the nearest of them.
    if (plan.kind !== "rings") {
      plan.lanes.forEach((lane, li) => {
        // (Where it leaves the village it's the country's cobbles, not the village's mud.)
        if (lane.leavesAt !== undefined) {
          lay(lane.line.slice(0, lane.leavesAt + 1), lane.width, 300 + li);
          const wasMuddy = this.muddy;
          this.muddy = false;
          lay(lane.line.slice(lane.leavesAt), lane.width, 340 + li);
          this.muddy = wasMuddy;
        } else if (!lane.laid) lay(lane.line, lane.width, 300 + li);
        // (A muddy village's way in: its mud runs out under the road's stones, which fade in over it — see VillageBuilder.)
        else if (this.muddy) lay(lane.line, 3.4, 300 + li);
      });
      houses.forEach((b, i) => {
        if (b.id.includes("-house-tower")) return;
        const yaw = b.facingYaw ?? 0;
        const fwd = { x: Math.sin(yaw), z: Math.cos(yaw) };
        const across = b.model ? (BUILDING_MODEL_SIZE[b.model].doorAcross ?? 0) : 0;
        const door = { x: b.position.x + fwd.x * (b.depth / 2 + 0.2) - fwd.z * across, z: b.position.z + fwd.z * (b.depth / 2 + 0.2) + fwd.x * across };
        let near = door;
        let best = Infinity;
        for (const lane of plan.lanes) {
          for (const p of lane.line) {
            const d = Math.hypot(p.x - door.x, p.z - door.z);
            if (d < best) {
              best = d;
              near = p;
            }
          }
        }
        // (Or the square, if that's nearer.)
        const toSquare = Math.hypot(door.x - cx, door.z - cz) - plan.squareRadius;
        if (toSquare < best) {
          near = { x: cx + ((door.x - cx) * plan.squareRadius) / (toSquare + plan.squareRadius), z: cz + ((door.z - cz) * plan.squareRadius) / (toSquare + plan.squareRadius) };
          best = toSquare;
        }
        if (best < 0.8) return;
        // (Straight out of the door a little way first, then round to the street.)
        const out = Math.min(best * 0.4, 2.5);
        const start = { x: door.x + fwd.x * out, z: door.z + fwd.z * out };
        const n = Math.max(2, Math.round(Math.hypot(near.x - start.x, near.z - start.z) / 1.5));
        const pts = [door, ...Array.from({ length: n + 1 }, (_, k) => ({ x: start.x + ((near.x - start.x) * k) / n, z: start.z + ((near.z - start.z) * k) / n }))];
        lay(pts, b.model === "church" ? 3.6 : 1.5, 900 + i, b);
      });
      return;
    }

    // Its street through to the country's roads.
    plan.lanes.forEach((lane, li) => {
      if (lane.leavesAt === undefined) return;
      lay(lane.line.slice(0, lane.leavesAt + 1), lane.width, 300 + li);
      const wasMuddy = this.muddy;
      this.muddy = false;
      lay(lane.line.slice(lane.leavesAt), lane.width, 340 + li);
      this.muddy = wasMuddy;
    });
    // The ring lanes: halfway between each ring of houses and the next, and one behind the last.
    // Halfway between each ring and the next; behind the last, as far out as the ring before it was.
    const laneRadii = HAMLET_RINGS.slice(0, ringCount).map((d, i) => (i + 1 < ringCount ? (d + HAMLET_RINGS[i + 1]) / 2 : d + 8.5));
    laneRadii.forEach((lr, li) => {
      const n = Math.ceil((Math.PI * 2 * lr) / 2);
      const pts: { x: number; z: number }[] = [];
      for (let i = 0; i <= n; i++) pts.push(at((i / n) * Math.PI * 2, lr));
      lay(pts, 2.6, li * 101);
    });

    // Lanes out from the square (and from each ring lane to the next) through the gaps between the houses.
    const inner = [R + 0.3, ...laneRadii];
    for (let li = 0; li < laneRadii.length; li++) {
      const from = inner[li];
      const to = laneRadii[li];
      const picked: number[] = [];
      for (let k = 0; k < 48 && picked.length < 3; k++) {
        const a = h.roadBearing + 0.9 + ((k * 0.618034) % 1) * (Math.PI * 2 - 1.8);
        if (picked.some((p) => Math.abs(Math.atan2(Math.sin(a - p), Math.cos(a - p))) < 1.4)) continue;
        let ok = true;
        for (let d = from + 1; d < to - 1 && ok; d += 1) {
          const p = at(a, d);
          ok = clear(p.x, p.z, 1.6);
        }
        if (!ok) continue;
        picked.push(a);
        const pts: { x: number; z: number }[] = [];
        for (let d = from; d <= to; d += 2) pts.push(at(a, d));
        pts.push(at(a, to));
        lay(pts, 2.2, 500 + li * 31 + k);
      }
    }

    if (this.muddy) {
      const pts: { x: number; z: number }[] = [];
      for (let d = R; d <= h.flatRadius + 22; d += 3) pts.push(at(h.roadBearing, d));
      lay(pts, 3.4, 480);
    }
    // A trodden path from each door (every house faces the square) in to the lane or square in front of it.
    houses.forEach((b, i) => {
      if (b.id.includes("-house-tower")) return;
      const yaw = b.facingYaw ?? 0;
      const fwd = { x: Math.sin(yaw), z: Math.cos(yaw) };
      // (Right at its door, which needn't be the middle of its front.)
      const across = b.model ? (BUILDING_MODEL_SIZE[b.model].doorAcross ?? 0) : 0;
      const door = { x: b.position.x + fwd.x * (b.depth / 2 + 0.2) - fwd.z * across, z: b.position.z + fwd.z * (b.depth / 2 + 0.2) + fwd.x * across };
      const fromCentre = Math.hypot(door.x - cx, door.z - cz);
      const target = Math.max(R + 0.3, ...inner.filter((r) => r < fromCentre - 1));
      const len = fromCentre - target;
      if (len < 0.8) return;
      const pts: { x: number; z: number }[] = [];
      for (let d = 0; d <= len; d += 1.5) pts.push({ x: door.x + fwd.x * d, z: door.z + fwd.z * d });
      pts.push({ x: door.x + fwd.x * len, z: door.z + fwd.z * len });
      lay(pts, b.model === "church" ? 3.6 : 1.5, 900 + i, b);
    });
  }

  /** A strip of trodden earth along a line of points, over the ground, its edges a little ragged. */
  private lane(line: { x: number; z: number }[], width: number, seedBase: number, stone?: Material, mud?: Material) {
    // (A point every metre and a half at least: on the ground all along, not only at the line's own points.)
    const pts: { x: number; z: number }[] = [line[0]];
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1];
      const b = line[i];
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 1.5));
      for (let k = 1; k <= n; k++) pts.push({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n });
    }
    const positions: number[] = [];
    const indices: number[] = [];
    // (Mud lies a touch lower than the ground it's worn into: down toward the middle, its sides sloped to the light.)
    const muddy = !stone && this.muddy && width >= 2;
    markPaved(pts, width, muddy ? 0.05 : 0.075); // (people's feet on it, not in it)
    const lean: number[] = [];
    // (Its edges wander smoothly — the points are close now: a fresh random step at each made them ragged.)
    const wobble = (i: number, k: number) => (Math.sin((seedBase + i) * 0.41 + k * 2.3) * 0.6 + Math.sin((seedBase + i) * 1.13 + k * 5.1) * 0.4) * 0.5;
    pts.forEach((p, i) => {
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(pts.length - 1, i + 1)];
      const len = Math.hypot(next.x - prev.x, next.z - prev.z) || 1;
      const nx = -(next.z - prev.z) / len;
      const nz = (next.x - prev.x) / len;
      for (const side of [-1, 0, 1]) {
        const w = side === 0 ? wobble(i, 3) * 0.2 : side * (width / 2 + wobble(i, side) * 0.35);
        const x = p.x + nx * w;
        const z = p.z + nz * w;
        positions.push(x, sampleDrawnTerrainHeight(x, z) + (muddy && side === 0 ? 0.035 : 0.08), z);
        lean.push(-side * nx * 0.3, -side * nz * 0.3);
      }
      if (i > 0) {
        const a = (i - 1) * 3;
        const b = i * 3;
        // Both windings, so it shows whichever way the line runs.
        for (let c = 0; c < 2; c++) indices.push(a + c, b + c + 1, b + c, a + c, a + c + 1, b + c + 1, a + c, b + c, b + c + 1, a + c, b + c + 1, a + c + 1);
      }
    });
    // (Over a ridge of the land's mesh between two of its points, raised — the grass never up through the stones.)
    liftOverCreases(positions, pts.length, 3, sampleDrawnTerrainHeight, muddy ? 0.035 : 0.08);
    // Lying on the ground: every normal straight up.
    const normals = positions.map((_, i) => (i % 3 === 1 ? 1 : muddy ? lean[Math.floor(i / 3) * 2 + (i % 3 ? 1 : 0)] : 0));
    const data = new VertexData();
    data.positions = positions;
    data.indices = indices;
    data.normals = normals;
    const mesh = new Mesh("town-part", this.scene);
    data.applyToMesh(mesh);
    // A hamlet's lanes are cobbled stone (a trodden snow path where it snows).
    const p = pts[0];
    const material = stone ?? (climateWeight(p.x, p.z, "snow") > 0.5 ? this.m.snowPath : this.muddy ? (mud ?? this.m.bogMud) : this.m.villageCobble);
    this.add(material, mesh);
    // Either side, the stones running out into the grass: a band of them fading away over LANE_FADE (see flushLaneFringes).
    const fringe = this.laneFringe(material);
    // (At each end a soft round of the stones over the cut, so a lane never stops at a square edge.)
    for (const q of [pts[0], pts[pts.length - 1]]) {
      const base = fringe.positions.length / 3;
      const put = (x: number, z: number, alpha: number) => {
        fringe.positions.push(x, sampleDrawnTerrainHeight(x, z) + 0.075, z);
        fringe.colors.push(1, 1, 1, alpha);
        fringe.uvs.push(x / fringe.tile, z / fringe.tile);
      };
      put(q.x, q.z, 0.95);
      const around = 14;
      for (let k = 0; k < around; k++) {
        const a = (k / around) * Math.PI * 2;
        put(q.x + Math.cos(a) * (width / 2 + 0.12), q.z + Math.sin(a) * (width / 2 + 0.12), 0.95);
        const out = width / 2 + TownBuilder.LANE_FADE * (0.75 + (wobble(k, 9) + 0.5) * 0.5);
        put(q.x + Math.cos(a) * out, q.z + Math.sin(a) * out, 0);
      }
      for (let k = 0; k < around; k++) {
        const n = (k + 1) % around;
        const i0 = base + 1 + k * 2;
        const i1 = base + 1 + n * 2;
        fringe.indices.push(base, i0, i1, base, i1, i0, i0, i0 + 1, i1 + 1, i0, i1 + 1, i1, i0, i1 + 1, i0 + 1, i0, i1, i1 + 1);
      }
    }
    for (const side of [-1, 1]) {
      const base = fringe.positions.length / 3;
      pts.forEach((q, i) => {
        const prev = pts[Math.max(0, i - 1)];
        const next = pts[Math.min(pts.length - 1, i + 1)];
        const len = Math.hypot(next.x - prev.x, next.z - prev.z) || 1;
        const nx = -(next.z - prev.z) / len;
        const nz = (next.x - prev.x) / len;
        const inner = side * (width / 2 + wobble(i, side) * 0.35 - 0.15);
        const outer = side * (width / 2 + TownBuilder.LANE_FADE * (0.75 + (wobble(i, side + 5) + 0.5) * 0.5));
        for (const [w, alpha] of [
          [inner, 0.95],
          [outer, 0],
        ] as const) {
          const x = q.x + nx * w;
          const z = q.z + nz * w;
          fringe.positions.push(x, sampleDrawnTerrainHeight(x, z) + 0.07, z);
          fringe.colors.push(1, 1, 1, alpha);
          fringe.uvs.push(x / fringe.tile, z / fringe.tile);
        }
        if (i > 0) {
          const a = base + (i - 1) * 2;
          const b = base + i * 2;
          fringe.indices.push(a, b, b + 1, a, b + 1, a + 1, a, b + 1, b, a, a + 1, b + 1);
        }
      });
    }
  }

  /** How far (m) a hamlet lane's stones run out into the grass beside it, fading. */
  private static readonly LANE_FADE = 1.4;
  /** The fading bands beside the lanes being laid, by their lane's material (its tile size with it). */
  private laneFringes = new Map<Material, { positions: number[]; colors: number[]; uvs: number[]; indices: number[]; tile: number }>();

  private laneFringe(material: Material) {
    let f = this.laneFringes.get(material);
    if (!f) {
      f = { positions: [], colors: [], uvs: [], indices: [], tile: this.tiled.get(material) ?? 2.6 };
      this.laneFringes.set(material, f);
    }
    return f;
  }

  /** The lanes' fading bands, one mesh for each lane material (drawn in its see-through copy — see fadeOf). */
  private flushLaneFringes(name: string, drawDistance: number) {
    for (const [material, f] of this.laneFringes) {
      if (!f.indices.length) continue;
      const mesh = new Mesh(`${name}-fringe`, this.scene);
      const data = new VertexData();
      data.positions = f.positions;
      data.indices = f.indices;
      data.colors = f.colors;
      data.uvs = f.uvs;
      data.normals = f.positions.map((_, i) => (i % 3 === 1 ? 1 : 0));
      data.applyToMesh(mesh);
      mesh.hasVertexAlpha = true;
      mesh.material = this.fadeOf(material);
      heightBlendEdge(mesh.material);
      mesh.isPickable = false;
      mesh.receiveShadows = true;
      mesh.freezeWorldMatrix();
      mesh.addLODLevel(drawDistance, null);
      // (Its CPU copy dropped in GameEngine.releaseGeometryCopies.)
      mesh.metadata = { ...(mesh.metadata ?? {}), dropCopy: true };
    }
    this.laneFringes.clear();
  }

  /** A lane's material, see-through by its vertices' alpha — for the bands fading out beside it. */
  private fades = new Map<Material, Material>();
  private fadeOf(material: Material): Material {
    let fade = this.fades.get(material);
    if (!fade) {
      fade = material.clone(`${material.name}-fade`) ?? material;
      if (fade instanceof PBRMaterial) fade.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
      fade.alpha = 1;
      fade.zOffset = material === this.plazaMudMat || material === this.m.bogMud ? -6 : -1.5; // (over the ground, under the lane — the square's mud over its stones)
      this.fades.set(material, fade);
    }
    return fade;
  }

  // ---------- The capital ----------

  /**
   * Kushtar's streets and ground, laid as a village's are (its houses are the city's — see content/cities/kushtar/plan): clean cobbled
   * lanes winding between the houses with a little dirt trodden onto them, the plaza round the castle paved in the same stones and
   * muddied at its edges, worn earth and mud in the yards, trees and vegetable beds behind the houses, woodpiles, handcarts and barrels
   * by the walls, and market stalls round the castle. Built patch by patch, each patch its own meshes — so what's out of sight isn't drawn.
   */
  private buildKushtar() {
    this.townId = "kushtar";
    this.muddy = false;
    this.marketTaken = [];
    const SECTOR = 120;
    const jobs = new Map<string, (() => void)[]>();
    const at = (x: number, z: number, job: () => void) => {
      const k = `${Math.floor(x / SECTOR)},${Math.floor(z / SECTOR)}`;
      const list = jobs.get(k);
      if (list) list.push(job);
      else jobs.set(k, [job]);
    };
    const rnd = (i: number, k: number) => {
      const v = Math.sin(i * 12.9898 + k * 78.233 + 9.1) * 43758.5453;
      return v - Math.floor(v);
    };
    const high = QUALITY.name === "high";
    const stone = this.m.cityCobble;
    const landmarks = [...KUSHTAR_BUILDINGS.filter((b) => b.id !== "palace-gate"), ...KUSHTAR_EXTRA_SHOPS.buildings];
    const clear = (x: number, z: number, r: number) =>
      kushtarStreetRoom(x, z) > r && !inKushtarHouse(x, z, r) && plazaDepth(x, z) < -r - 0.5 && Math.hypot(x, z) < RING_ROAD_RADIUS - 6 && !landmarks.some((b) => footprintsMeet({ position: { x, z }, width: r * 2, depth: r * 2 }, b, 1));

    // The mud lanes' own mud: under the stone streets in the depth order (where they meet, the stone shows), its fringe too.
    const kushtarMud = (() => {
      const mat = createPbrTextureSetMaterial(this.scene, { name: "bog", diffuseFile: "bog_diff_1k.jpg", normalFile: "bog_nor_gl_1k.png", roughnessFile: "bog_rough_1k.jpg", uScale: 1, vScale: 1 });
      (mat as PBRMaterial).albedoColor = new Color3(1.5, 1.4, 1.18);
      mat.zOffset = -1;
      this.tiled.set(mat, 7);
      this.noShadow.add(mat);
      return mat;
    })();
    const stoneStreets = KUSHTAR_STREETS.filter((st) => !st.mud);
    /** The room between (x, z) and the nearest stone street's edge. */
    const stoneRoom = (x: number, z: number) => {
      let best = 99;
      for (const st of stoneStreets)
        for (let i = 1; i < st.pts.length; i++) {
          const a = st.pts[i - 1];
          const b = st.pts[i];
          if (Math.abs(a.x - x) > 20 || Math.abs(a.z - z) > 20) continue;
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
          best = Math.min(best, Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t)) - st.width / 2);
        }
      return best;
    };
    // The streets, in stretches of some 60 m.
    KUSHTAR_STREETS.forEach((st, si) => {
      const per = 20;
      for (let a = 0; a < st.pts.length - 1; a += per) {
        const piece = st.pts.slice(a, Math.min(st.pts.length, a + per + 1));
        const mid = piece[Math.floor(piece.length / 2)];
        // (A mud lane as a poor village's: its own make — see lane's muddy.)
        if (st.mud) {
          // (The mud lane stops at the stone street's edge, and the stone's drawn over it where they meet: no mud spilt onto the street.)
          const kept = piece.filter((q) => stoneRoom(q.x, q.z) > st.width / 2 + 0.6);
          if (kept.length > 1)
            at(mid.x, mid.z, () => {
              this.muddy = true;
              this.lane(kept, st.width, si * 131 + a, undefined, kushtarMud);
              this.muddy = false;
            });
        }
        else at(mid.x, mid.z, () => this.lane(piece, st.width, si * 131 + a, this.m.cityBrick));
      }
      // A little dirt trodden onto them here and there, at their edges.
      let along = 0;
      for (let i = 1; i < st.pts.length; i++) {
        const p = st.pts[i];
        const q = st.pts[i - 1];
        along += Math.hypot(p.x - q.x, p.z - q.z);
        if (along < (st.main ? 60 : 40) || st.mud) continue;
        along = rnd(si, i) * 6;
        const len = Math.hypot(p.x - q.x, p.z - q.z) || 1;
        const side = rnd(si + i, 3) < 0.5 ? -1 : 1;
        const off = side * (st.width / 2 - 0.4 + rnd(si, i + 7) * 1.2);
        const x = p.x - ((p.z - q.z) / len) * off;
        const z = p.z + ((p.x - q.x) / len) * off;
        if (plazaDepth(x, z) > -1) continue;
        void x;
        void z; // (no mud on the capital's streets: they're kept swept)
      }
    });

    // The plaza: the same stones, on a grid over its shape, fading out at its uneven edge.
    {
      const CELL = 2;
      const minX = Math.min(...PLAZA_DISCS.map((d) => d.x - d.r * 1.1)) - 2;
      const maxX = Math.max(...PLAZA_DISCS.map((d) => d.x + d.r * 1.1)) + 2;
      const minZ = Math.min(...PLAZA_DISCS.map((d) => d.z - d.r * 1.1)) - 2;
      const maxZ = Math.max(...PLAZA_DISCS.map((d) => d.z + d.r * 1.1)) + 2;
      for (const d of PLAZA_DISCS) markPatch(d.x, d.z, d.r * 0.96, 0.075);
      for (let sx = Math.floor(minX / SECTOR) * SECTOR; sx < maxX; sx += SECTOR)
        for (let sz = Math.floor(minZ / SECTOR) * SECTOR; sz < maxZ; sz += SECTOR) {
          at(sx + 1, sz + 1, () => {
            const positions: number[] = [];
            const indices: number[] = [];
            const fringe = this.laneFringe(stone);
            const x0 = Math.max(minX, sx);
            const x1 = Math.min(maxX, sx + SECTOR);
            const z0 = Math.max(minZ, sz);
            const z1 = Math.min(maxZ, sz + SECTOR);
            const yAt = (x: number, z: number) => sampleDrawnTerrainHeight(x, z) + 0.075;
            for (let x = Math.floor(x0 / CELL) * CELL; x < x1; x += CELL)
              for (let z = Math.floor(z0 / CELL) * CELL; z < z1; z += CELL) {
                const corners = [
                  [x, z],
                  [x + CELL, z],
                  [x + CELL, z + CELL],
                  [x, z + CELL],
                ];
                const depth = corners.map(([cx, cz]) => plazaDepth(cx, cz));
                if (Math.max(...depth) < -1.6) continue;
                if (Math.min(...depth) > 0.7) {
                  const base = positions.length / 3;
                  for (const [cx, cz] of corners) positions.push(cx, yAt(cx, cz), cz);
                  indices.push(base, base + 2, base + 1, base, base + 3, base + 2, base, base + 1, base + 2, base, base + 2, base + 3); // (both windings, as a lane's)
                } else {
                  const base = fringe.positions.length / 3;
                  corners.forEach(([cx, cz], i) => {
                    fringe.positions.push(cx, yAt(cx, cz) - 0.004, cz);
                    fringe.colors.push(1, 1, 1, Math.max(0, Math.min(0.95, (depth[i] + 1.6) / 2.3)));
                    fringe.uvs.push(cx / fringe.tile, cz / fringe.tile);
                  });
                  fringe.indices.push(base, base + 2, base + 1, base, base + 3, base + 2, base, base + 1, base + 2, base, base + 2, base + 3);
                }
              }
            if (!indices.length) return;
            const mesh = new Mesh("town-part", this.scene);
            const data = new VertexData();
            data.positions = positions;
            data.indices = indices;
            data.normals = positions.map((_, i) => (i % 3 === 1 ? 1 : 0));
            data.applyToMesh(mesh);
            this.add(stone, mesh);
          });
        }
      // Mud trodden over it, most toward its edges.
      for (let i = 0; i < 14; i++) {
        const d = PLAZA_DISCS[i % PLAZA_DISCS.length];
        const a = rnd(i, 21) * Math.PI * 2;
        const r = d.r * (0.45 + Math.sqrt(rnd(i, 22)) * 0.55);
        const x = d.x + Math.sin(a) * r;
        const z = d.z + Math.cos(a) * r;
        if (plazaDepth(x, z) < 0.5) continue;
        this.plazaMudMat = this.m.plazaMud;
        void x; // (nor on its plaza)
      }
    }

    // The houses' yards: worn earth and mud behind and beside them, a tree, a vegetable bed, the woodpile, a cart, the barrels.
    KUSHTAR_HOUSES.forEach((b, i) => {
      const yaw = b.facingYaw ?? 0;
      const q = kushtarQuarter(b.position.x, b.position.z);
      const back = (lx: number, lz: number) => ({ x: b.position.x + Math.cos(yaw) * lx - Math.sin(yaw) * lz, z: b.position.z - Math.sin(yaw) * lx - Math.cos(yaw) * lz });
      // Earth and mud in the yard behind it (the poorer the quarter, the more).
      const muddy = q === "farm" ? 0.35 : q === "craft" ? 0.22 : q === "trade" ? 0.12 : 0;
      if (rnd(i, 1) < muddy) {
        const p = back((rnd(i, 2) - 0.5) * b.width, b.depth / 2 + 2 + rnd(i, 3) * 3);
        const material = q === "farm" && rnd(i, 4) < 0.45 ? this.m.bogMud : this.m.dirt;
        const radius = 1.8 + rnd(i, 5) * 2;
        // (Its whole round clear of the streets and the squares — the mud stays in the yard.)
        if (kushtarStreetRoom(p.x, p.z) > radius * 1.25 + 0.8 && plazaDepth(p.x, p.z) < -radius - 2 && !inKushtarGarden(p.x, p.z, 1)) at(p.x, p.z, () => this.groundBlob(material, p.x, p.z, radius, 0.45, 900 + i, 0.05));
      }
      // A tree in the yard.
      const treeChance = q === "farm" ? 0.3 : q === "noble" ? 0.22 : 0.16;
      if (rnd(i, 6) < treeChance) {
        const p = back((rnd(i, 7) - 0.5) * b.width * 0.8, b.depth / 2 + 4 + rnd(i, 8) * 2.5);
        if (clear(p.x, p.z, 2.4) && !inKushtarGarden(p.x, p.z, 2)) at(p.x, p.z, () => this.tree(new Frame(p.x, p.z, sampleDrawnTerrainHeight(p.x, p.z), 0), 0, 0, 0.75 + rnd(i, 9) * 0.4, this.m.leaf));
      }
      // By its side wall: a woodpile, a handcart or a few barrels.
      const pick = rnd(i, 12);
      if (pick < 0.42) {
        const side = rnd(i, 13) < 0.5 ? -1 : 1;
        const lx = side * (b.width / 2 + 0.9);
        const lz = (rnd(i, 14) - 0.5) * b.depth * 0.5;
        const x = b.position.x + Math.cos(yaw) * lx + Math.sin(yaw) * lz;
        const z = b.position.z - Math.sin(yaw) * lx + Math.cos(yaw) * lz;
        if (!clear(x, z, 0.9)) return;
        at(x, z, () => {
          const f = new Frame(x, z, sampleDrawnTerrainHeight(x, z), yaw);
          if (pick < 0.14) {
            for (let row = 0; row < 3; row++) for (let k = 0; k < 5 - row; k++) this.cylinder(f, this.m.darkWood, 0, 0.18 + row * 0.3, -0.75 + k * 0.32 + row * 0.16, 0.14, 1.1, 6, undefined, 0, Math.PI / 2);
            this.box(f, this.m.planks, 0.1, 1.15, 0, 0.9, 0.06, 2, 0, 0, 0.25);
          } else if (pick < 0.26) {
            this.box(f, this.m.planks, 0, 0.55, 0, 1.2, 0.5, 1.8);
            for (const s of [-1, 1]) this.cylinder(f, this.m.darkWood, s * 0.68, 0.45, 0.1, 0.9, 0.08, 10, undefined, 0, Math.PI / 2);
            for (const s of [-0.4, 0.4]) this.box(f, this.m.darkWood, s, 0.2, 1.4, 0.07, 0.07, 1.4, 0, 0.4);
            if (rnd(i, 15) < 0.5) this.box(f, this.m.cloth2, 0, 1.05, -0.2, 0.9, 0.35, 0.8);
            this.solid(f, 0, 0, 1.3, 2.4, 1.2);
          } else {
            const n = 2 + Math.floor(rnd(i, 16) * 2);
            for (let k = 0; k < n; k++) {
              const bp = f.pt(0, (k - (n - 1) / 2) * 0.75);
              plantTree({ x: bp.x, z: bp.z, y: sampleDrawnTerrainHeight(bp.x, bp.z), height: 0.9 + rnd(i + k, 17) * 0.15, kind: "barrel", yaw: rnd(i + k, 18) * 6.28 });
            }
          }
        });
      }
    });

    // The houses' gardens: a low fence round each, a gate toward the house, flowers or vegetables in rows, now and then a fruit tree.
    const blooms = ["bloomRed", "bloomPink", "bloomYellow"] as const;
    const crops = ["acresB", "acresC", "plantAcres", "plantTinyD"] as const;
    KUSHTAR_GARDENS.forEach((g, i) => {
      at(g.x, g.z, () => {
        const f = new Frame(g.x, g.z, sampleDrawnTerrainHeight(g.x, g.z), g.yaw);
        const w = g.width / 2;
        const d = g.depth / 2;
        if (!g.flowers) {
          this.box(f, this.m.dirt, 0, 0, 0, g.width - 0.8, 0.07, g.depth - 0.8);
          markPatch(g.x, g.z, Math.min(w, d) - 0.4, 0.07);
        }
        // The rows: across the plot, every metre or so.
        const every = high ? 1 : 2;
        const rows = Math.max(2, Math.floor((g.depth - 1.4) / 1.05));
        const per = Math.max(2, Math.floor((g.width - 1.4) / 0.9));
        const kind = (row: number) => (g.flowers ? blooms[Math.floor(rnd(i * 7 + row, 51) * blooms.length) % blooms.length] : crops[Math.floor(rnd(i, 52) * crops.length) % crops.length]);
        for (let row = 0; row < rows; row++)
          for (let k = 0; k < per; k += every) {
            const lp = f.pt(-w + 0.7 + ((k + 0.5) * (g.width - 1.4)) / per, -d + 0.7 + ((row + 0.5) * (g.depth - 1.4)) / rows);
            plantTree({ x: lp.x, z: lp.z, y: f.y + (g.flowers ? 0 : 0.05), height: (g.flowers ? 0.42 : 0.55) + rnd(i * 13 + row, k) * 0.2, kind: kind(row), yaw: rnd(row, k + i) * 6.28 });
          }
        // A fruit tree in a back corner of one in three.
        if (rnd(i, 53) < 0.33) {
          const tp = f.pt((rnd(i, 54) < 0.5 ? -1 : 1) * (w - 1), -d + 1);
          plantTree({ x: tp.x, z: tp.z, y: f.y, height: 3.8 + rnd(i, 55) * 1.4, kind: "broadleafSmall" });
        }
        // The fence: low posts and two rails, open at a gate toward the house.
        for (const [x0, z0, x1, z1] of [
          [-w, -d, w, -d],
          [-w, -d, -w, d],
          [w, -d, w, d],
          [-w, d, -0.7, d],
          [0.7, d, w, d],
        ]) {
          const len = Math.hypot(x1 - x0, z1 - z0);
          if (len < 0.4) continue;
          const turn = Math.atan2(x1 - x0, z1 - z0);
          this.box(f, this.m.darkWood, (x0 + x1) / 2, 0.62, (z0 + z1) / 2, 0.06, 0.08, len, turn);
          this.box(f, this.m.darkWood, (x0 + x1) / 2, 0.3, (z0 + z1) / 2, 0.06, 0.08, len, turn);
          const n = Math.max(1, Math.round(len / (high ? 1.5 : 3)));
          for (let k = 0; k <= n; k++) this.box(f, this.m.darkWood, x0 + ((x1 - x0) * k) / n, 0, z0 + ((z1 - z0) * k) / n, 0.1, 0.85, 0.1);
          this.solid(f, (x0 + x1) / 2, (z0 + z1) / 2, 0.2, len, 1, turn);
        }
      });
    });

    // Each quarter's market square: paved in the old cobbles, a well in the middle, stalls round it under awnings in the quarter's own
    // colours — the nobles' purple and gold, the traders' red and cream, the craftsmen's blue and grey, the farmers' green and straw.
    const awning = (name: string, c: [number, number, number]) => {
      const m = new LitMaterial(`kushtar-awning-${name}`, this.scene);
      m.diffuseColor = new Color3(...c);
      m.specularColor = Color3.Black();
      m.backFaceCulling = false;
      return m;
    };
    const COLOURS: Record<string, [Material, Material]> = {
      noble: [awning("purple", [0.42, 0.18, 0.55]), this.m.gold],
      trade: [this.m.cloth1, this.m.cloth4],
      craft: [awning("blue", [0.18, 0.32, 0.6]), awning("grey", [0.62, 0.64, 0.66])],
      farm: [this.m.cloth3, this.m.cloth2],
    };
    const goods = [this.m.crop, this.m.herb, this.m.cloth2, this.m.maple, this.m.hay, this.m.herb2];
    SMALL_SQUARES.forEach((sq, si) => {
      at(sq.x, sq.z, () => {
        const y = sampleDrawnTerrainHeight(sq.x, sq.z);
        const f = new Frame(sq.x, sq.z, y, 0);
        // (In the same big granite setts as the streets running into it.)
        this.disc(f, this.m.cityBrick, 0, 0, sq.r - 0.6, 0.078, 40);
        markPatch(sq.x, sq.z, sq.r - 0.6, 0.078);
        this.ring(f, this.m.cityBrick, sq.r - 0.7, sq.r + 0.2, 0.076, 48);
        this.outskirtBuilders.well(new Frame(sq.x, sq.z, y, si), { x: sq.x, z: sq.z, yaw: si, kind: "well" });
        const [a, b] = COLOURS[sq.quarter];
        const count = 7;
        for (let k = 0; k < count; k++) {
          const ang = (k / count) * Math.PI * 2 + si;
          const r = sq.r - 3.2;
          const x = sq.x + Math.sin(ang) * r;
          const z = sq.z + Math.cos(ang) * r;
          if (kushtarStreetRoom(x, z) < 2.2 || inKushtarHouse(x, z, 1.6)) continue; // (not where a street comes in)
          const st = new Frame(x, z, sampleDrawnTerrainHeight(x, z), ang + Math.PI);
          // Four posts, a counter at the front, a sloping awning in two colours, its edge scalloped by stripes, goods on the counter.
          for (const [px, pz] of [
            [-1.2, 0.9],
            [1.2, 0.9],
            [-1.2, -0.9],
            [1.2, -0.9],
          ])
            this.box(st, this.m.darkWood, px, 0, pz, 0.1, pz > 0 ? 2.2 : 2.6, 0.1);
          this.box(st, this.m.planks, 0, 0, 0.75, 2.4, 0.95, 0.5);
          for (let q = 0; q < 6; q++) this.box(st, q % 2 ? b : a, -1.25 + q * 0.5 + 0.25, 2.35, 0, 0.5, 0.05, 2.3, 0, -0.17);
          for (let q = 0; q < 6; q++) this.box(st, q % 2 ? a : b, -1.25 + q * 0.5 + 0.25, 1.98, 1.18, 0.5, 0.3, 0.04);
          for (let q = 0; q < 4; q++) this.box(st, goods[(k + q + si) % goods.length], -0.8 + q * 0.53, 0.95, 0.72, 0.38, 0.22, 0.32);
          this.solid(st, 0, 0, 2.6, 2.1, 2.3);
        }
      });
    });

    // The noble quarter: no houses, only its royal buildings — its lanes lined with trees instead, flowers in beds between them.
    KUSHTAR_STREETS.filter((st) => st.id.startsWith("adel-")).forEach((st, si) => {
      let along = 0;
      for (let i = 1; i < st.pts.length; i++) {
        const p = st.pts[i];
        const q = st.pts[i - 1];
        const len = Math.hypot(p.x - q.x, p.z - q.z) || 1;
        along += len;
        if (along < 13) continue;
        along = 0;
        for (const side of [-1, 1]) {
          const off = side * (st.width / 2 + 3.2);
          const x = p.x - ((p.z - q.z) / len) * off;
          const z = p.z + ((p.x - q.x) / len) * off;
          if (kushtarQuarter(x, z) !== "noble" || !clear(x, z, 2.4)) continue;
          at(x, z, () => {
            const y = sampleDrawnTerrainHeight(x, z);
            this.tree(new Frame(x, z, y, 0), 0, 0, 0.8 + rnd(si * 37 + i, side + 3) * 0.3, this.m.leaf);
            // (A ring of flowers round its foot.)
            const kinds = ["bloomRed", "bloomPink", "bloomYellow"] as const;
            const kind = kinds[Math.floor(rnd(si + i, side + 9) * 3) % 3];
            for (let k = 0; k < 7; k++) {
              const a = (k / 7) * Math.PI * 2;
              plantTree({ x: x + Math.sin(a) * 1.3, z: z + Math.cos(a) * 1.3, y, height: 0.45, kind, yaw: a });
            }
          });
        }
      }
    });

    // Market stalls round the castle (not before its gate, nor in a street's way).
    const castleY = sampleDrawnTerrainHeight(CASTLE.x, CASTLE.z);
    at(CASTLE.x, CASTLE.z, () =>
      this.market(CASTLE.x, CASTLE.z, castleY, 31.5, 31.5, 9, [], (a, r) => {
        const x = CASTLE.x + Math.sin(a) * r;
        const z = CASTLE.z + Math.cos(a) * r;
        return Math.cos(a) < -0.45 || kushtarStreetRoom(x, z) < 3 || plazaDepth(x, z) < 2 || landmarks.some((b) => footprintsMeet({ position: { x, z }, width: 5, depth: 5 }, b, 1));
      }),
    );

    const draw = high ? 520 : 340;
    for (const [k, list] of jobs) {
      for (const job of list) job();
      this.flush(`kushtar-${k}`, draw);
      this.flushLaneFringes(`kushtar-${k}`, draw);
    }
  }

  /** A soft round patch of `material` laid on the ground at (x, z), `radius` m, its middle `alpha` see-through, fading out to its edge. */
  private groundBlob(material: Material, x: number, z: number, radius: number, alpha: number, seed: number, lift: number) {
    if (!QUALITY.groundPatches) return; // (not on a phone: each is a see-through patch it pays for in overdraw)
    const fringe = this.laneFringe(material);
    const rnd = (k: number) => {
      const v = Math.sin((seed + k) * 12.9898 + k * 4.1) * 43758.5453;
      return v - Math.floor(v);
    };
    markPatch(x, z, radius * 0.55, lift);
    const base = fringe.positions.length / 3;
    const put = (px: number, pz: number, a: number) => {
      fringe.positions.push(px, sampleDrawnTerrainHeight(px, pz) + lift, pz);
      fringe.colors.push(1, 1, 1, a);
      fringe.uvs.push(px / fringe.tile, pz / fringe.tile);
    };
    put(x, z, alpha);
    const around = 12;
    for (let k = 0; k < around; k++) {
      const t = (k / around) * Math.PI * 2;
      const r2 = radius * (0.7 + rnd(k) * 0.5);
      put(x + Math.sin(t) * r2 * 0.55, z + Math.cos(t) * r2 * 0.55, alpha * 0.9);
      put(x + Math.sin(t) * r2, z + Math.cos(t) * r2, 0);
    }
    for (let k = 0; k < around; k++) {
      const n = (k + 1) % around;
      const i0 = base + 1 + k * 2;
      const o0 = i0 + 1;
      const i1 = base + 1 + n * 2;
      const o1 = i1 + 1;
      fringe.indices.push(base, i0, i1, base, i1, i0, i0, o0, o1, i0, o1, i1, i0, o1, o0, i0, i1, o1);
    }
  }

  // ---------- The hamlets ----------

  /**
   * A hamlet between the towns (its houses are CityBuilder's — see
   * content/cities/towns HAMLET_BUILDINGS): a trodden-earth square with an
   * old well in the middle and lanterns round it, a fenced weed garden or
   * two, hay, a bench, trees between the houses, a dirt lane down to the
   * road and the hamlet's name on a sign where the lane leaves it.
   */
  /**
   * What closes a village in (by its own seed, the same every game): about a third of them a low wall of field stone right round —
   * coped, a pair of pillars either side of the way in — another third a ring of trees, two rows staggered, and the rest left open to
   * the fields. Always open where the lane goes out to the road; no stretch laid across a road or into water.
   */
  private hamletBounds(h: HamletSite, f: Frame, radius: number, pick: number) {
    void pick;
    const wall = villageFeel(h).wall;
    if (h.onRoad || wall === "none") return;
    const plan = villagePlan(h);
    // (Not across a street: where one runs out, the wall stands open to it, pillars either side.)
    const onStreet = (x: number, z: number) => plan.kind !== "rings" && laneRoomAt(plan, x, z) < 2.2;
    const gate = 0.22; // (half the gap where the lane leaves, radians)
    const clear = (x: number, z: number) => !isWater(x, z, 2) && distanceToRoad(x, z) > ROAD_HALF_WIDTH + 2.5;
    if (wall === "stone") {
      // (Was a low stone wall: now a stout wooden fence — a size up from the gardens' — round the village, a tall gatepost each side of each way through.)
      const len = 3;
      const gatepost = (px: number, pz: number, yaw: number) => {
        const k = new Frame(px, pz, sampleDrawnTerrainHeight(px, pz) - 0.2, yaw);
        this.box(k, this.m.darkWood, 0, 0, 0, 0.32, 2.4, 0.32);
        this.box(k, this.m.darkWood, 0, 2.4, 0, 0.44, 0.1, 0.44);
        this.solid(k, 0, 0, 0.4, 0.4, 2.5);
      };
      let open = false;
      const n = Math.ceil((Math.PI * 2 * radius) / len);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const off = Math.atan2(Math.sin(a), Math.cos(a));
        if (Math.abs(off) < gate) continue;
        const p = f.pt(Math.sin(a) * radius, Math.cos(a) * radius);
        if (!clear(p.x, p.z)) continue;
        if (onStreet(p.x, p.z)) {
          if (!open) gatepost(p.x, p.z, f.yaw + a);
          open = true;
          continue;
        }
        if (this.builtOn(p.x, p.z, len / 2 + 0.6)) continue; // (never through a building)
        if (open) gatepost(p.x, p.z, f.yaw + a);
        open = false;
        const k = new Frame(p.x, p.z, sampleDrawnTerrainHeight(p.x, p.z) - 0.15, f.yaw + a);
        const lean = Math.sin(i * 1.7 + h.center.x) * 0.03;
        // A post at the panel's start, and three split rails along it.
        this.box(k, this.m.darkWood, -len / 2, 0, 0, 0.18, 1.55, 0.18, 0, lean);
        for (const y of [0.42, 0.86, 1.28]) this.box(k, this.m.planks, 0, y, 0, len + 0.1, 0.11, 0.08);
        this.solid(k, 0, 0, len, 0.4, 1.6);
      }
      // The way in: a tall gatepost either side.
      for (const side of [-1, 1]) {
        const a = side * gate;
        const p = f.pt(Math.sin(a) * radius, Math.cos(a) * radius);
        gatepost(p.x, p.z, f.yaw + a);
      }
      return;
    }
    // The trees: two rows, the outer between the inner's gaps.
    for (const [row, d] of [
      [0, radius],
      [1, radius + 5.5],
    ] as const) {
      const step = 7.5;
      const n = Math.ceil((Math.PI * 2 * d) / step);
      for (let i = 0; i < n; i++) {
        const a = ((i + row * 0.5) / n) * Math.PI * 2 + (Math.sin(i * 3.1 + h.center.z) * 0.5 * step) / d;
        if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < gate + 0.05) continue;
        const p = f.pt(Math.sin(a) * d, Math.cos(a) * d);
        if (!clear(p.x, p.z) || onStreet(p.x, p.z)) continue;
        this.tree(new Frame(p.x, p.z, sampleDrawnTerrainHeight(p.x, p.z), 0), 0, 0, 0.95 + ((Math.sin(i * 7.7 + d) + 1) / 2) * 0.45, this.m.leaf);
      }
    }
  }

  /** A field: tilled ground, its crop in rows along it, a low fence down its two long sides. `y`: its ground. */
  private villageField(plot: VillagePlot, y: number) {
    const snowy = climateWeight(plot.x, plot.z, "snow") > 0.5;
    const g = new Frame(plot.x, plot.z, y, plot.yaw);
    this.box(g, snowy ? this.m.snowPath : this.m.dirt, 0, 0, 0, plot.width, 0.07, plot.depth);
    // What grows on it — the real thing, not blocks: a hay field mown, its bales lying in rows on the stubble; a green field's leafy
    // crop in rows (the user's plant pack); a snowed-under one just its frozen furrows.
    const rnd = (i: number) => {
      const v = Math.sin((plot.x + i * 3.1) * 12.9898 + (plot.z - i * 1.7) * 78.233) * 43758.5453;
      return v - Math.floor(v);
    };
    if (snowy) {
      const step = QUALITY.name === "high" ? 1.25 : 1.9;
      for (let x = -plot.width / 2 + 0.7; x < plot.width / 2 - 0.4; x += step) this.box(g, this.m.darkWood, x, 0.05, 0, step * 0.46, 0.18, plot.depth - 1.1);
    } else if (plot.crop === "wheat") {
      let i = 0;
      for (let x = -plot.width / 2 + 1.4; x < plot.width / 2 - 1; x += 2.8)
        for (let z = -plot.depth / 2 + 1.5; z < plot.depth / 2 - 1; z += 3.4, i++) {
          if (rnd(i) < 0.25) continue; // (some already carted off)
          this.hayBale(g, x + (rnd(i + 50) - 0.5) * 0.8, z + (rnd(i + 90) - 0.5) * 0.8, 0.8 + rnd(i + 130) * 0.25);
        }
    } else {
      const kinds = ["acresB", "acresC", "plantAcres", "plantTinyD"] as const;
      const kind = kinds[Math.floor(rnd(7) * kinds.length) % kinds.length];
      const step = QUALITY.name === "high" ? 1.15 : 1.7;
      let i = 0;
      for (let x = -plot.width / 2 + 0.7; x < plot.width / 2 - 0.4; x += step)
        for (let z = -plot.depth / 2 + 0.7; z < plot.depth / 2 - 0.5; z += 0.9 + rnd(i) * 0.3, i++) {
          const p = g.pt(x + (rnd(i + 20) - 0.5) * 0.2, z);
          plantTree({ x: p.x, z: p.z, y: sampleDrawnTerrainHeight(p.x, p.z) + 0.03, height: 0.55 + rnd(i + 40) * 0.25, kind, yaw: rnd(i + 60) * 6.28 });
        }
    }
    for (const side of [-1, 1]) {
      this.box(g, this.m.darkWood, (side * plot.width) / 2, 0.55, 0, 0.08, 0.1, plot.depth);
      for (let t = -plot.depth / 2; t <= plot.depth / 2 + 0.01; t += QUALITY.name === "high" ? 2.4 : 4.8) this.box(g, this.m.darkWood, (side * plot.width) / 2, 0, t, 0.12, 0.8, 0.12);
    }
  }

  /** The lone houses' yards (their houses are CityBuilder's, their ways down the trails'): a fence behind and to the sides, a tree or two, what people keep about them. Gathered by the piece of country they're in. */
  private buildRuralHomes() {
    const CELL = 420;
    const cells = new Map<string, typeof RURAL_HOMES>();
    for (const home of RURAL_HOMES) {
      const key = `${Math.floor(home.x / CELL)},${Math.floor(home.z / CELL)}`;
      cells.set(key, [...(cells.get(key) ?? []), home]);
    }
    for (const [key, homes] of cells) {
      this.townId = `rural-${key}`;
      for (const home of homes) this.ruralYard(home);
      this.flush(`rural-${key}`, TOWN_DRAW_DISTANCE + CELL / 2);
    }
  }

  private ruralYard(home: (typeof RURAL_HOMES)[number]) {
    const r = (i: number) => {
      const v = Math.sin(home.x * 12.9898 + home.z * 78.233 + i * 37.719) * 43758.5453;
      return v - Math.floor(v);
    };
    const yawF = home.yaw;
    /** A spot in the yard: `lx` to its side, `lz` toward its front. */
    const spot = (lx: number, lz: number) => ({ x: home.x + Math.cos(yawF) * lx + Math.sin(yawF) * lz, z: home.z - Math.sin(yawF) * lx + Math.cos(yawF) * lz });
    const on = (lx: number, lz: number, yaw = yawF) => {
      const p = spot(lx, lz);
      return new Frame(p.x, p.z, sampleDrawnTerrainHeight(p.x, p.z), yaw);
    };
    // The fence: behind the house and down its sides, open at the front (the door, the path), a gap here and there; each length on the ground where it stands.
    const W = 11 + r(1) * 3;
    const D = 9.5 + r(2) * 2.5;
    const length = QUALITY.name === "high" ? 2.6 : 3.9;
    const run = (x0: number, z0: number, x1: number, z1: number, seedBase: number) => {
      const L = Math.hypot(x1 - x0, z1 - z0);
      const n = Math.max(1, Math.round(L / length));
      const yaw = yawF + Math.atan2(x1 - x0, z1 - z0);
      for (let i = 0; i < n; i++) {
        if (r(seedBase + i) < 0.12) continue; // (a length fallen)
        const t = (i + 0.5) / n;
        const k = on(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, yaw);
        this.box(k, this.m.darkWood, 0, 0.62, 0, 0.07, 0.09, L / n);
        this.box(k, this.m.darkWood, 0, 0.3, 0, 0.07, 0.09, L / n);
        this.box(k, this.m.darkWood, 0, 0, -L / n / 2, 0.12, 0.85, 0.12);
      }
    };
    run(-W, -D, W, -D, 10);
    run(-W, -D, -W, D * 0.5, 40);
    run(W, -D, W, D * 0.5, 70);
    // A tree or two, a little way from the house.
    const trees = 1 + Math.floor(r(3) * 2);
    for (let i = 0; i < trees; i++) {
      const side = (i % 2 ? 1 : -1) * (W + 2 + r(10 + i) * 5);
      const t = spot(side, -D * 0.5 + r(20 + i) * D);
      this.tree(new Frame(t.x, t.z, sampleDrawnTerrainHeight(t.x, t.z), 0), 0, 0, 0.85 + r(30 + i) * 0.4, this.m.leaf);
    }
    // What's about the place.
    if (home.pick < 0.5) {
      // A patch of crops behind.
      const p = spot((r(4) - 0.5) * 6, -D - 8);
      // (Not across a footpath or a road.)
      if (distanceToTrail(p.x, p.z) > 12 && distanceToRoad(p.x, p.z) > 14) this.villageField({ x: p.x, z: p.z, yaw: yawF, width: 9 + r(5) * 6, depth: 7 + r(6) * 4, crop: r(7) < 0.5 ? "wheat" : "green" }, sampleDrawnTerrainHeight(p.x, p.z));
    }
    const k = on(-W * 0.72, 4 + r(8) * 2, yawF + r(9) * 3);
    if (home.pick > 0.72) {
      this.outskirtBuilders.well(k, { x: k.x, z: k.z, yaw: k.yaw, kind: "well" });
    } else if (home.pick > 0.36) {
      this.hayBale(k, 0, 0);
      this.hayBale(k, 2.3, 0.4, 0.9);
    } else {
      this.box(k, this.m.planks, 0, 0, 0, 0.9, 0.8, 0.9);
      this.box(k, this.m.planks, 0.95, 0, 0.1, 0.8, 0.7, 0.8, 0.3);
      this.cylinder(k, this.m.darkWood, -0.9, 0, 0.4, 0.7, 1, 10, 0.62);
    }
  }

  /** Everything built in the village being laid out (houses, towers, church, its shops and Werkstatt): nothing else is put down in any of them. */
  private villageSolids: BuildingPlacement[] = [];
  /** Whether a thing `r` m round at (x, z) would stand in one of the village's buildings. */
  private builtOn(x: number, z: number, r: number): boolean {
    return this.villageSolids.some((b) => footprintsMeet({ position: { x, z }, width: r * 2, depth: r * 2 }, b, 0.3));
  }

  /** The square's stones, mud trodden over them: a few soft patches in a well-off village, the poorer the more and the wider, till the stones only show between. */
  private plazaMud(h: HamletSite, R: number, y: number, buried = false) {
    const poor = buried ? 1.6 : 1 - villageWealth(h);
    const rnd = (i: number, k: number) => {
      const v = Math.sin((h.center.x + i * 5.1) * 12.9898 + (h.center.z - k * 3.3) * 78.233) * 43758.5453;
      return v - Math.floor(v);
    };
    this.plazaMudMat = this.m.plazaMud;
    const material = buried ? this.m.bogMud : this.m.plazaMud;
    const fringe = this.laneFringe(material);
    const count = Math.round(4 + poor * 11);
    for (let i = 0; i < count; i++) {
      const a = rnd(i, 1) * Math.PI * 2;
      const d = Math.sqrt(rnd(i, 2)) * (R - 1.2);
      const x = h.center.x + Math.sin(a) * d;
      const z = h.center.z + Math.cos(a) * d;
      const radius = 1.4 + rnd(i, 3) * 2 + poor * 1.3; // (the stones always showing between)
      markPatch(x, z, radius * 0.6, 0.07);
      const base = fringe.positions.length / 3;
      const put = (px: number, pz: number, alpha: number) => {
        fringe.positions.push(px, Math.max(y + 0.06, sampleDrawnTerrainHeight(px, pz) + 0.07), pz); // (on the square's stones, which lie at the village's level)
        fringe.colors.push(1, 1, 1, alpha);
        fringe.uvs.push(px / fringe.tile, pz / fringe.tile);
      };
      put(x, z, Math.min(0.92, 0.5 + poor * 0.28));
      const around = 12;
      for (let k = 0; k < around; k++) {
        const t = (k / around) * Math.PI * 2;
        const r2 = Math.min(radius * (0.65 + rnd(i, 10 + k) * 0.6), R - d - 0.3 + radius * 0.3);
        put(x + Math.sin(t) * r2, z + Math.cos(t) * r2, 0);
      }
      for (let k = 0; k < around; k++) fringe.indices.push(base, base + 1 + k, base + 1 + ((k + 1) % around), base, base + 1 + ((k + 1) % around), base + 1 + k);
    }
  }
  private plazaMudMat: Material | null = null;

  private buildHamlet(h: HamletSite) {
    this.townId = `hamlet-${h.id}`;
    this.villageSolids = [...HAMLET_BUILDINGS, ...HAMLET_SHOPS.buildings, ...HAMLET_WERKSTAETTEN.buildings].filter((b) => Math.hypot(b.position.x - h.center.x, b.position.z - h.center.z) < h.flatRadius + 60);
    const y = hamletHeight(h.id);
    // Local +Z points down the lane, toward the road.
    const f = new Frame(h.center.x, h.center.z, y, h.roadBearing);
    const r = (i: number) => {
      const v = Math.sin(h.center.x * 12.9898 + h.center.z * 78.233 + i * 37.719) * 43758.5453;
      return v - Math.floor(v);
    };
    const plan = villagePlan(h);
    const R = plan.squareRadius;
    this.muddy = villageMuddy(h);
    // (Its square paved — in a muddy village too: its stones all but buried in the mud, showing through here and there.)
    const snowySquare = climateWeight(h.center.x, h.center.z, "snow") > 0.5;
    this.disc(f, snowySquare ? this.m.snowPath : this.m.villageCobble, 0, 0, R, 0.04, 36);
    markPatch(h.center.x, h.center.z, R, 0.04);
    if (!this.muddy) this.ring(f, this.m.dirt, R - 0.4, R + 0.6, 0.05, 48);
    if (!snowySquare) this.plazaMud(h, R, y, this.muddy);
    // (A village on both banks: its square's at the bridge's foot — the well stands off to the side of the way onto it, not in it.)
    const wellAt = h.river ? { x: f.x - h.river.across.z * (R * 0.6), z: f.z + h.river.across.x * (R * 0.6) } : { x: f.x, z: f.z };
    this.outskirtBuilders.well(new Frame(wellAt.x, wellAt.z, y, f.yaw), { x: wellAt.x, z: wellAt.z, yaw: f.yaw, kind: "well" });
    for (const a of [0.85, -0.85, 2.3, -2.3]) this.lantern(f, Math.sin(a) * (R + 1.2), Math.cos(a) * (R + 1.2));
    // A bench under the lanterns, facing the well.
    const bench = new Frame(f.pt(Math.sin(1.6) * (R - 1.5), Math.cos(1.6) * (R - 1.5)).x, f.pt(Math.sin(1.6) * (R - 1.5), Math.cos(1.6) * (R - 1.5)).z, y, f.yaw + 1.6 + Math.PI);
    this.box(bench, this.m.planks, 0, 0.45, 0, 2.2, 0.1, 0.55);
    for (const x of [-0.9, 0.9]) this.box(bench, this.m.darkWood, x, 0, 0, 0.12, 0.45, 0.45);
    this.box(bench, this.m.planks, 0, 0.55, -0.3, 2.2, 0.5, 0.08, 0, -0.15);

    // The weed gardens: fenced rows of plants behind the square, opposite the lane.
    // (A plan of its own has found them room of their own, and its fields too.)
    const gardens = plan.kind !== "rings" ? plan.gardens.map((g) => ({ x: g.x, z: g.z })) : (r(1) < 0.5 ? [Math.PI - 0.55, Math.PI + 0.55] : [Math.PI]).map((ga) => f.pt(Math.sin(ga) * 15.5, Math.cos(ga) * 15.5));
    // What the village's paths must go round besides the houses (gardens, clutter, trees): centres and radii.
    const obstacles: { x: number; z: number; r: number }[] = [];
    for (const plot of plan.fields) {
      obstacles.push({ x: plot.x, z: plot.z, r: Math.min(plot.width, plot.depth) / 2 });
      this.villageField(plot, sampleDrawnTerrainHeight(plot.x, plot.z));
    }
    for (const t of plan.trees) {
      if (this.builtOn(t.x, t.z, 1.6)) continue;
      obstacles.push({ ...t, r: 1.6 });
      this.tree(new Frame(t.x, t.z, y, 0), 0, 0, 0.8 + ((Math.sin(t.x * 3.1) + 1) / 2) * 0.45, this.m.leaf);
    }
    const nearHouse = (x: number, z: number, room: number) =>
      HAMLET_BUILDINGS.some((b) => b.id.startsWith(`${h.id}-house-`) && Math.hypot(b.position.x - x, b.position.z - z) < room + Math.hypot(b.width, b.depth) / 2);
    for (const gp of gardens) {
      if (this.builtOn(gp.x, gp.z, 3.6)) continue;
      obstacles.push({ ...gp, r: 4.4 });
      const g = new Frame(gp.x, gp.z, y, Math.atan2(h.center.x - gp.x, h.center.z - gp.z));
      this.box(g, this.m.dirt, 0, 0, 0, 6.4, 0.08, 4.4);
      // (On a phone every other plant of every other row, a little bigger: a quarter of the pieces, the bed still full.)
      const every = QUALITY.name === "high" ? 1 : 2;
      for (let row = 0; row < 4; row += every) {
        for (let k = 0; k < 6; k += every) {
          const lx = -2.6 + k * 1.04;
          const lz = -1.5 + row * 1;
          const tall = (0.7 + r(row * 10 + k) * 0.6) * (every > 1 ? 1.25 : 1);
          this.cylinder(g, this.m.darkWood, lx, 0.05, lz, 0.05, tall * 0.6, 4);
          this.cylinder(g, row % 2 ? this.m.herb : this.m.leaf, lx, tall * 0.35, lz, 0.55 * (every > 1 ? 1.4 : 1), tall * 0.75, 6, 0.08);
        }
      }
      // A low fence round it, open at the front.
      for (const [x0, z0, x1, z1] of [
        [-3.4, -2.4, 3.4, -2.4],
        [-3.4, -2.4, -3.4, 2.4],
        [3.4, -2.4, 3.4, 2.4],
      ]) {
        const len = Math.hypot(x1 - x0, z1 - z0);
        const yaw = Math.atan2(x1 - x0, z1 - z0);
        this.box(g, this.m.darkWood, (x0 + x1) / 2, 0.55, (z0 + z1) / 2, 0.08, 0.1, len, yaw);
        this.box(g, this.m.darkWood, (x0 + x1) / 2, 0.25, (z0 + z1) / 2, 0.08, 0.1, len, yaw);
        for (let t = 0; t <= len; t += QUALITY.name === "high" ? 1.7 : 3.4) {
          const k = t / len;
          this.box(g, this.m.darkWood, x0 + (x1 - x0) * k, 0, z0 + (z1 - z0) * k, 0.12, 0.8, 0.12);
        }
      }
    }
    // Hay, crates and a barrel about the place.
    for (let i = 0; i < 3; i++) {
      const a = 1.2 + i * 1.6 + r(i + 5) * 0.4;
      const d = R + 3 + r(i + 8) * 3;
      const p = f.pt(Math.sin(a) * d, Math.cos(a) * d);
      const k = new Frame(p.x, p.z, y, r(i + 9) * Math.PI);
      if ((plan.kind !== "rings" && (nearHouse(p.x, p.z, 1.5) || laneRoomAt(plan, p.x, p.z) < 1.5)) || this.builtOn(p.x, p.z, 2.6)) continue;
      obstacles.push({ ...p, r: 2.2 });
      if (i === 0) {
        // On their sides: a lying cylinder's middle is half its length above `ly` — set so they rest on the ground.
        this.hayBale(k, 0, 0);
        this.hayBale(k, 2.3, 0.3, 0.9);
      } else if (i === 1) {
        this.box(k, this.m.planks, 0, 0, 0, 0.9, 0.8, 0.9);
        this.box(k, this.m.planks, 0.95, 0, 0.1, 0.8, 0.7, 0.8, 0.3);
        this.box(k, this.m.planks, 0.4, 0.8, 0.05, 0.75, 0.65, 0.75, 0.6);
      } else {
        this.cylinder(k, this.m.darkWood, 0, 0, 0, 0.7, 1, 10, 0.62);
      }
    }
    // Trees between the houses and round the edge.
    for (let i = 0; i < 2; i++) {
      const a = 0.9 + ((Math.PI * 2 - 1.8) * (i + r(i + 30))) / 2;
      const d = (villageRings(h) >= 3 ? 68 : h.large ? 51 : 36) + r(i + 40) * 6; // out beyond the last ring of houses and its lane
      // Rooted in the ground where each stands (the level ground may have ended by then).
      const tp = f.pt(Math.sin(a) * d, Math.cos(a) * d);
      if (this.builtOn(tp.x, tp.z, 2)) continue;
      obstacles.push({ ...tp, r: 1.6 });
      this.tree(new Frame(tp.x, tp.z, sampleDrawnTerrainHeight(tp.x, tp.z), 0), 0, 0, 0.9 + r(i + 50) * 0.35, this.m.leaf);
    }

    this.hamletLanes(h, obstacles);
    this.houseFences(h, y);
    this.villageGardens(h, y);
    this.villageGround(h);
    this.villageLife(h);
    this.villageCarts(h);
    // (Its bridge is Hempford's kind of old stone — see GiantBuilder.)
    // The three biggest: stalls round the square.
    if (BIGGEST_VILLAGES.has(h.id))
      this.market(h.center.x, h.center.z, y, R + 3.5, R + 9.5, 6, [h.roadBearing], (a, d) => laneRoomAt(plan, h.center.x + Math.sin(a) * d, h.center.z + Math.cos(a) * d) < 2.8 || nearHouse(h.center.x + Math.sin(a) * d, h.center.z + Math.cos(a) * d, 3) || this.builtOn(h.center.x + Math.sin(a) * d, h.center.z + Math.cos(a) * d, 3));
    this.muddy = false;
    // (Its fence well outside every one of its buildings — it ran through Spliffwick's outer houses.)
    const outermost = Math.max(0, ...this.villageSolids.filter((b) => Math.hypot(b.position.x - h.center.x, b.position.z - h.center.z) < h.flatRadius + 20).map((b) => Math.hypot(b.position.x - h.center.x, b.position.z - h.center.z) + Math.hypot(b.width, b.depth) / 2));
    this.hamletBounds(h, f, Math.max((villageRings(h) >= 3 ? 68 : h.large ? 51 : 36) + 9, outermost + 4), r(77));

    // (Its lane down to the road: cobbled, laid with the roads — see VillageBuilder.buildRoad.)
    const toRoad = Math.hypot(h.roadPoint.x - h.center.x, h.roadPoint.z - h.center.z);

    // Its name on a sign by the lane, where it leaves the hamlet — read from the road.
    const material = new LitMaterial(`hamlet-sign-${h.id}`, this.scene);
    material.diffuseTexture = createGateSignTexture(this.scene, h.name, h.tagline, 512, 128);
    material.specularColor = Color3.Black();
    this.noShadow.add(material);
    this.glow.push({ material, color: new Color3(0.12, 0.1, 0.08) });
    // At its way in from the road…
    // (Out at the village's edge, just before its first house — the way into it — not among the houses.)
    const lastHouse = Math.max(R + 6, ...this.villageSolids.filter((b) => Math.hypot(b.position.x - h.center.x, b.position.z - h.center.z) < h.flatRadius + 20).map((b) => Math.hypot(b.position.x - h.center.x, b.position.z - h.center.z) + Math.hypot(b.width, b.depth) / 2));
    const signAt = Math.max(R + 6, Math.min(toRoad - 3, lastHouse + 3));
    const sp = f.pt(3.4, signAt);
    this.villageSign(material, sp.x, sp.z, h.roadBearing);
    // …and its other: the street it sends out to another road, or else straight across the village from the first.
    const second = plan.lanes.find((l) => l.leavesAt !== undefined);
    let bearing = h.roadBearing + Math.PI;
    let edge = { x: h.center.x + Math.sin(bearing) * (h.flatRadius + 5), z: h.center.z + Math.cos(bearing) * (h.flatRadius + 5) };
    if (second) {
      // (Where the street's gone past the last house.)
      let at = second.line.findIndex((q, i) => i >= second.leavesAt! - 6 && Math.hypot(q.x - h.center.x, q.z - h.center.z) > lastHouse + 3);
      if (at < 1) at = Math.min(second.line.length - 1, second.leavesAt! + 2);
      const p = second.line[at];
      const q = second.line[at - 1];
      bearing = Math.atan2(p.x - q.x, p.z - q.z);
      edge = p;
    } else edge = { x: h.center.x + Math.sin(bearing) * (lastHouse + 3), z: h.center.z + Math.cos(bearing) * (lastHouse + 3) };
    const off = (second ? second.width / 2 : 0) + 2.4;
    this.villageSign(material, edge.x + Math.cos(bearing) * off, edge.z - Math.sin(bearing) * off, bearing);

    this.flush(`hamlet-${h.id}`, TOWN_DRAW_DISTANCE);
    this.flushLaneFringes(`hamlet-${h.id}`, TOWN_DRAW_DISTANCE);
  }

  private outskirtBuilders: Record<OutskirtKind, (f: Frame, spot: OutskirtSpot) => void> = {
    // A worn-out wooden house: grey planks, a sagging roof, a board missing, the door hanging off.
    shack: (f) => {
      this.box(f, this.m.planks, 0, 0, 0, 4.6, 2.8, 4, 0, 0, 0.02);
      this.box(f, this.m.darkWood, -1.2, 1.2, 2.02, 1, 0.5, 0.05); // the missing board — dark behind
      this.box(f, this.m.planks, 1.1, 2.75, 0, 2.7, 0.14, 4.8, 0, 0, -0.5);
      this.box(f, this.m.planks, -1.2, 2.55, 0, 2.7, 0.14, 4.8, 0, 0, 0.62); // sagging
      this.box(f, this.m.darkWood, 0.6, 0, 2.25, 0.9, 1.9, 0.08, 0.7); // the door, hanging open
      this.box(f, this.m.planks, 0, 0, 2.8, 4.4, 0.12, 1.4); // the porch
      this.cylinder(f, this.m.darkWood, -1.9, 0, 2.6, 0.6, 0.85, 8);
      this.cylinder(f, this.m.darkWood, 2, -0.1, 3.2, 0.5, 0.7, 8, 0.5, 1.5); // a barrel on its side
      this.solid(f, 0, 0, 4.6, 4, 2.8);
    },
    // Standing stones in a ring, some leaning, one fallen.
    stones: (f) => {
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        const h = 2 + ((i * 37) % 10) / 10;
        if (i === 4) {
          this.box(f, this.m.stone, Math.sin(a) * 6, 0, Math.cos(a) * 6, 0.8, 0.55, h, a); // fallen
          continue;
        }
        this.box(f, this.m.stone, Math.sin(a) * 6, 0, Math.cos(a) * 6, 0.9, h, 0.55, a, ((i % 3) - 1) * 0.08);
        this.solid(f, Math.sin(a) * 6, Math.cos(a) * 6, 0.9, 0.6, h, a);
      }
      this.box(f, this.m.stone, 0, 0, 0, 2.2, 0.5, 1.4);
    },
    // A camp: a tent, a ring of stones round the ashes, logs to sit on, a lantern.
    camp: (f) => {
      this.campTent(f, -3, 2, 0.5);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        this.box(f, this.m.stone, Math.sin(a) * 0.8, 0, Math.cos(a) * 0.8, 0.32, 0.22, 0.26, a);
      }
      this.disc(f, this.m.iron, 0, 0, 0.6, 0.12, 12);
      for (const [x, z, yaw] of [
        [2, 0.4, 0.2],
        [-0.3, -2.2, 1.5],
      ])
        this.cylinder(f, this.m.darkWood, x, -0.79, z, 0.42, 2, 8, undefined, Math.PI / 2, yaw);
      this.box(f, this.m.planks, 2.2, 0, -2, 0.6, 0.6, 0.6, 0.4);
      this.lantern(f, -1.4, -0.8, 1.6);
      this.solid(f, -3, 2, 3, 3.4, 2);
    },
    // Out behind a town or village: a kitchen plot, its rows of greens in dug earth inside a rail fence, a scarecrow, a barrow and a compost heap.
    plot: (f, spot) => {
      const rand = (i: number) => {
        const v = Math.sin(spot.x * 12.9898 + spot.z * 78.233 + i * 37.719) * 43758.5453;
        return v - Math.floor(v);
      };
      const W = 7 + rand(1) * 3;
      const D = 5 + rand(2) * 2.5;
      this.box(f, this.m.dirt, 0, -0.02, 0, W * 2, 0.16, D * 2);
      for (let r = -D + 0.7; r < D - 0.4; r += 1.25) {
        this.box(f, this.m.dirt, 0, 0.06, r, W * 2 - 1, 0.16, 0.62);
        // (Each plant one of the pack's leafy ones, a little off the row's line — not a block.)
        for (let c = -W + 0.8; c < W - 0.6; c += QUALITY.name === "high" ? 1.05 : 1.6) {
          if (rand(r * 7 + c) < 0.12) continue;
          const p = f.pt(c, r + (rand(c + r) - 0.5) * 0.14);
          plantTree({ x: p.x, z: p.z, y: sampleDrawnTerrainHeight(p.x, p.z) + 0.1, height: 0.45 + rand(r * 3 + c) * 0.3, kind: rand(r + c * 5) < 0.5 ? "acresB" : "plantAcres", yaw: rand(c * 3 + r) * 6.28 });
        }
      }
      const posts = (ax: number, az: number, bx: number, bz: number, n: number) => {
        for (let i = 0; i <= n; i++) this.cylinder(f, this.m.darkWood, ax + ((bx - ax) * i) / n, 0, az + ((bz - az) * i) / n, 0.1, 1.05, 5);
        const len = Math.hypot(bx - ax, bz - az);
        const yaw = Math.atan2(bx - ax, bz - az);
        for (const h of [0.45, 0.85]) this.box(f, this.m.roughWood, (ax + bx) / 2, h, (az + bz) / 2, 0.05, 0.07, len, yaw);
      };
      posts(-W, -D, W, -D, 6);
      posts(-W, D, -1.2, D, 3);
      posts(1.2, D, W, D, 3);
      posts(-W, -D, -W, D, 4);
      posts(W, -D, W, D, 4);
      // The scarecrow.
      this.cylinder(f, this.m.darkWood, W * 0.3, 0, 0, 0.08, 2, 5);
      this.box(f, this.m.darkWood, W * 0.3, 1.42, 0, 1.3, 0.06, 0.06);
      this.box(f, this.m.cloth1, W * 0.3, 0.85, 0, 0.5, 0.65, 0.2);
      this.box(f, this.m.hay, W * 0.3, 1.55, 0, 0.26, 0.26, 0.26);
      // The barrow by the gate and the heap outside the fence.
      this.box(f, this.m.roughWood, 2, 0.3, D + 1.4, 0.7, 0.35, 1.1, 0.4);
      this.cylinder(f, this.m.dirt, -W - 1.6, -0.05, 1, 2, 0.8, 9, 0.7);
      this.solid(f, 0, -D, W * 2, 0.2, 1);
      this.solid(f, -W, 0, 0.2, D * 2, 1);
      this.solid(f, W, 0, 0.2, D * 2, 1);
    },
    // Out behind a town or village: a yard for the winter — stacked firewood under a lean-to roof, haystacks on their poles, a cart and a chopping block.
    yard: (f, spot) => {
      const rand = (i: number) => {
        const v = Math.sin(spot.x * 7.77 + spot.z * 31.13 + i * 17.3) * 43758.5453;
        return v - Math.floor(v);
      };
      // The lean-to, over its rows of logs.
      for (const [x, z, h] of [
        [-3, -1.2, 2.4],
        [3, -1.2, 2.4],
        [-3, 0.9, 1.9],
        [3, 0.9, 1.9],
      ])
        this.box(f, this.m.darkWood, x, 0, z, 0.14, h, 0.14);
      this.box(f, this.m.roughWood, 0, 2.15, -0.15, 6.8, 0.1, 2.9, 0, 0.24);
      for (let row = 0; row < 4; row++) {
        for (let i = 0; i < 13 - (row % 2); i++) this.cylinder(f, this.m.roughWood, -2.6 + i * 0.44 + (row % 2) * 0.22, 0.2 + row * 0.36, -0.2, 0.36, 1.5, 7, undefined, Math.PI / 2);
      }
      // Haystacks: a domed heap round a pole.
      for (const [x, z, s] of [
        [6, 2, 1],
        [8.6, -1, 0.85],
        [5.4, -3.2, 0.7],
      ]) {
        this.hayBale(f, x, z, s * 1.2);
        this.hayBale(f, x + 2.2 * s, z + 0.8 * s, s);
        this.cylinder(f, this.m.darkWood, x, 2.6 * s, z, 0.08, 0.9, 5);
        this.solid(f, x, z, 2.6 * s, 2.6 * s, 3);
      }
      // The cart, shafts down.
      const yaw = rand(1) * 2;
      this.box(f, this.m.roughWood, -5.6, 0.72, 3, 1.5, 0.5, 2.8, yaw);
      for (const s of [-1, 1]) this.cylinder(f, this.m.darkWood, -5.6 + Math.cos(yaw) * s * 0.85, 0, 3 - Math.sin(yaw) * s * 0.85, 1.25, 0.1, 12, undefined, Math.PI / 2, yaw + Math.PI / 2);
      this.box(f, this.m.darkWood, -5.6 + Math.sin(yaw) * 2.3, 0.28, 3 + Math.cos(yaw) * 2.3, 0.1, 0.1, 2.2, yaw, 0.28);
      // The chopping block, a few split logs round it.
      this.cylinder(f, this.m.darkWood, -1.5, 0, 3.1, 0.7, 0.5, 9);
      for (let i = 0; i < 4; i++) this.cylinder(f, this.m.roughWood, -1.5 + Math.sin(i * 1.7) * 1, 0.1, 3.1 + Math.cos(i * 1.7) * 1, 0.2, 0.6, 5, undefined, Math.PI / 2, i * 1.1);
      this.solid(f, 0, -0.2, 6.5, 2.4, 2.4);
      this.solid(f, -5.6, 3, 1.8, 3, 1.4, yaw);
    },
    // A picnic spot under a tree: a table, two benches, a blanket and a basket.
    picnic: (f) => {
      this.tree(f, -3, 2, 1.3, this.m.leaf);
      this.box(f, this.m.planks, 0, 0.75, 0, 2.2, 0.08, 0.9);
      for (const x of [-0.9, 0.9]) this.box(f, this.m.darkWood, x, 0, 0, 0.1, 0.75, 0.8);
      for (const z of [-0.85, 0.85]) this.box(f, this.m.planks, 0, 0.42, z, 2.2, 0.07, 0.3);
      this.box(f, this.m.cloth1, 2.4, 0, 2, 1.8, 0.03, 1.4, 0.3);
      this.box(f, this.m.hay, 2.6, 0.03, 1.8, 0.45, 0.32, 0.32, 0.3);
      this.solid(f, 0, 0, 2.2, 2.4, 0.8);
    },
    // A farm field: crop rows, a fence round it, haystacks, a little shed.
    farm: (f) => {
      // (Its crop rows the real plants — the pack's leafy ones — on dug earth, not green blocks.)
      for (let r = 0; r < 7; r++) {
        this.box(f, this.m.dirt, -1, -0.02, -6 + r * 2, 12, 0.12, 1);
        for (let c = -6.4; c < 4.5; c += QUALITY.name === "high" ? 0.95 : 1.5) {
          const p = f.pt(c, -6 + r * 2 + Math.sin(c * 7.1 + r) * 0.12);
          plantTree({ x: p.x, z: p.z, y: sampleDrawnTerrainHeight(p.x, p.z) + 0.02, height: 0.5 + Math.abs(Math.sin(c * 3.3 + r * 1.7)) * 0.25, kind: r % 2 ? "acresB" : "acresC", yaw: c * 2.1 + r });
        }
      }
      for (let i = 0; i <= 8; i++) {
        for (const z of [-7.5, 7.5]) this.cylinder(f, this.m.darkWood, -7 + i * 1.6, 0, z, 0.12, 1.1, 5);
      }
      for (const z of [-7.5, 7.5]) for (const y of [0.45, 0.9]) this.box(f, this.m.darkWood, -0.6, y, z, 12.8, 0.07, 0.07);
      for (const [x, z] of [
        [7.5, -3],
        [8.5, 0],
        [7.6, 3.2],
      ])
        this.hayBale(f, x, z, 1.1);
      this.box(f, this.m.planks, 9, 0, 6, 2.6, 2.2, 2.2);
      this.box(f, this.m.roofDark, 9, 2.2, 6, 3, 0.12, 2.8, 0, 0, 0.2);
      this.solid(f, 9, 6, 2.6, 2.2, 2.2);
    },
    // A well: the one wooden well's model (see WellModels), and what's solid of it.
    well: (f) => {
      const yaw = f.yaw;
      plantWell(f.x, f.y, f.z, yaw);
      this.solid(f, 0, 0, WELL_WIDTH, WELL_DEPTH, 2);
    },
    // A windmill that fell to ruin: a broken stone stump, its sail beam in the grass.
    ruin: (f) => {
      this.cylinder(f, this.m.stone, 0, 0, 0, 5, 5, 10, 4.2);
      this.box(f, this.m.stone, 1.2, 5, 0.8, 1.6, 1.2, 1.2);
      this.box(f, this.m.darkWood, 0, 0, 1.6, 1, 1.8, 0.2);
      this.box(f, this.m.darkWood, 5, 0, -2, 0.3, 0.3, 7, 0.8);
      for (let i = 0; i < 6; i++) this.box(f, this.m.stone, -4 + i * 1.4, 0, 3 + (i % 3), 0.5, 0.35, 0.45, i);
      this.solid(f, 0, 0, 4.6, 4.6, 5);
    },
    // A wooden lookout: four posts, a platform with a rail, a ladder.
    lookout: (f) => {
      for (const x of [-1.2, 1.2]) for (const z of [-1.2, 1.2]) this.box(f, this.m.darkWood, x, 0, z, 0.22, 6, 0.22);
      this.box(f, this.m.planks, 0, 5, 0, 3, 0.15, 3);
      for (const [x, z, w, d] of [
        [0, 1.45, 3, 0.08],
        [0, -1.45, 3, 0.08],
        [1.45, 0, 0.08, 3],
        [-1.45, 0, 0.08, 3],
      ])
        this.box(f, this.m.darkWood, x, 5.9, z, w, 0.08, d);
      for (const x of [-0.35, 0.35]) this.box(f, this.m.darkWood, x, 0, 1.75, 0.08, 5.1, 0.08, 0, -0.25);
      for (let i = 0; i < 9; i++) this.box(f, this.m.darkWood, 0, 0.5 + i * 0.55, 1.6 + i * 0.13, 0.8, 0.05, 0.08);
      this.solid(f, 0, 0, 3, 3, 6);
    },
    // An orchard: rows of small fruit trees, a ladder against one, crates.
    orchard: (f) => {
      for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) this.tree(f, -6 + c * 4, -4 + r * 4, 0.7, (r + c) % 2 ? this.m.leaf : this.m.maple, true);
      this.box(f, this.m.planks, 0, 0, 6, 0.55, 0.45, 0.55, 0.2);
      this.box(f, this.m.planks, 0.7, 0, 6.2, 0.55, 0.45, 0.55, 0.6);
      for (const x of [-0.3, 0.3]) this.box(f, this.m.darkWood, -6 + x, 0, -2.6, 0.07, 3, 0.07, 0, 0.3);
    },
    // A hammock slung between two trees, a crate beside it and a lantern.
    hammock: (f) => {
      this.tree(f, -2.6, 0, 1.2, this.m.leaf);
      this.tree(f, 2.6, 0, 1.15, this.m.leaf);
      this.box(f, this.m.cloth2, -1.2, 1.15, 0, 1.6, 0.05, 0.8, 0, 0, 0.32);
      this.box(f, this.m.cloth2, 0, 0.95, 0, 1.1, 0.05, 0.8);
      this.box(f, this.m.cloth2, 1.2, 1.15, 0, 1.6, 0.05, 0.8, 0, 0, -0.32);
      this.box(f, this.m.planks, 0.4, 0, 1.4, 0.6, 0.5, 0.5, 0.3);
      this.lantern(f, -1.4, 1.3, 1.8);
    },
    // A farmstead fallen to ruin: its stone walls broken off at all heights (the door's gap in front, a window's in each side), the
    // corners standing tallest, a piece of the gable and the chimney's stump; the roof long gone — rafters fallen in, a slab of it slid
    // down inside a wall — and its stones strewn about in the grass.
    brokenHouse: (f, spot) => {
      const rand = (i: number) => {
        const v = Math.sin(spot.x * 12.9898 + spot.z * 78.233 + i * 37.719) * 43758.5453;
        return v - Math.floor(v);
      };
      const W = 7 + rand(1) * 2; // across (local X)
      const D = 5.5 + rand(2) * 1.5; // deep (local Z — the door's side at +Z)
      const T = 0.5;
      const height = (k: number, i: number, end: boolean) => (end ? 2.3 + rand(k * 31 + i) * 1 : 0.3 + Math.pow(rand(k * 17 + i), 1.4) * 2.5);
      // A wall along X (at z) or along Z (at x), in stretches about a stride long, each broken off at its own height; `gaps` (shares of
      // its length): a door's left open, a window's down to its sill.
      const wall = (alongX: boolean, at: number, from: number, to: number, k: number, gaps: [number, number, "door" | "window"][]) => {
        const n = Math.max(2, Math.round((to - from) / 1.1));
        const step = (to - from) / n;
        for (let i = 0; i < n; i++) {
          const mid = from + (i + 0.5) * step;
          const share = (i + 0.5) / n;
          const gap = gaps.find(([a, b]) => share > a && share < b);
          let h = height(k, i, i === 0 || i === n - 1);
          if (gap?.[2] === "door") continue;
          if (gap) h = Math.min(h, 0.95);
          const [x, z] = alongX ? [mid, at] : [at, mid];
          const [w, d] = alongX ? [step + 0.04, T] : [T, step + 0.04];
          this.box(f, this.m.stone, x, -0.25, z, w, h + 0.25, d, 0, 0, (rand(k * 7 + i) - 0.5) * 0.04);
          // (A loose stone or two on the broken top.)
          if (h > 0.8 && rand(k * 13 + i) < 0.5) this.box(f, this.m.stone, x + (rand(i + k) - 0.5) * 0.3, h - 0.05, z, 0.42, 0.24, 0.36, rand(k + i * 3) * 2);
        }
      };
      wall(true, D / 2, -W / 2, W / 2, 1, [[0.4, 0.6, "door"]]);
      wall(true, -D / 2, -W / 2, W / 2, 2, [[0.3, 0.45, "window"]]);
      wall(false, -W / 2, -D / 2, D / 2, 3, [[0.4, 0.62, "window"]]);
      wall(false, W / 2, -D / 2, D / 2, 4, rand(5) < 0.5 ? [[0.35, 0.55, "window"]] : []);
      // What's left of the gable over the west wall, and the chimney's stump at a back corner.
      for (let k = 0; k < 3; k++) this.box(f, this.m.stone, -W / 2, 2.4 + k * 0.5, -D / 4 + k * 0.25, T, 0.55, D * (0.45 - k * 0.12));
      this.box(f, this.m.stone, W / 2 - 0.7, -0.2, -D / 2 + 0.7, 1, 3.4 + rand(6) * 0.8, 1);
      // The roof that fell in: rafters at a slant, a slab of it slid down inside the back wall.
      for (let i = 0; i < 2; i++) this.box(f, this.m.darkWood, -W / 4 + i * (W / 2.2), 0.1, (rand(7 + i) - 0.5) * D * 0.4, 0.2, 0.2, D * 0.95, 0.3 + rand(9 + i) * 0.5, 0.25 + i * 0.15);
      this.box(f, this.m.roofDark, rand(11) * 1.5 - 0.75, 0.2, -D / 2 + 1.1, W * 0.45, 0.1, 2.2, 0, 0.95);
      // The stones it shed, out in the grass.
      for (let i = 0; i < 12; i++) {
        const a = rand(20 + i) * Math.PI * 2;
        const r = Math.max(W, D) * (0.55 + rand(40 + i) * 0.5);
        const size = 0.3 + rand(60 + i) * 0.45;
        this.box(f, this.m.stone, Math.sin(a) * r, -0.12, Math.cos(a) * r * 0.8, size * 1.2, size * 0.7, size, rand(80 + i) * 3, (rand(90 + i) - 0.5) * 0.4);
      }
      // Its walls stop him (in at the door, and over the low bits as he would anyway — the footprints are each wall's).
      this.solid(f, -W / 2 + W * 0.2, D / 2, W * 0.4, T, 1.6);
      this.solid(f, W / 2 - W * 0.2, D / 2, W * 0.4, T, 1.6);
      this.solid(f, 0, -D / 2, W, T, 1.6);
      this.solid(f, -W / 2, 0, T, D, 1.6);
      this.solid(f, W / 2, 0, T, D, 1.6);
    },
    // A small wooden hut still lived in: rough-board walls on a low stone footing, a corner post at each corner, a steep roof of planks
    // with its ridge board, a plank door with its iron knob and strap hinges, a glazed window either side, a stovepipe, firewood
    // stacked under the eaves and a bench by the door.
    woodHut: (f, spot) => {
      const rand = (i: number) => {
        const v = Math.sin(spot.x * 12.9898 + spot.z * 78.233 + i * 37.719) * 43758.5453;
        return v - Math.floor(v);
      };
      const W = 4 + rand(1) * 0.8;
      const D = 3.4 + rand(2) * 0.6;
      const H = 2.3;
      const wood = this.m.roughWood;
      this.box(f, this.m.stone, 0, -0.3, 0, W + 0.3, 0.45, D + 0.3); // the footing
      this.box(f, wood, 0, 0.15, 0, W, H, D);
      for (const [x, z] of [
        [-W / 2, -D / 2],
        [W / 2, -D / 2],
        [-W / 2, D / 2],
        [W / 2, D / 2],
      ])
        this.box(f, this.m.darkWood, x, 0.1, z, 0.2, H + 0.1, 0.2);
      // The roof: two pitched halves of planks, overhanging, its ridge board along the top.
      const pitch = 0.62;
      const half = D / 2 + 0.45;
      const slope = half / Math.cos(pitch);
      for (const side of [-1, 1]) this.box(f, this.m.planks, 0, H + 0.15 + Math.tan(pitch) * half * 0.5 - 0.1, (side * half) / 2, W + 0.7, 0.1, slope, 0, side * pitch);
      this.box(f, this.m.darkWood, 0, H + 0.12 + Math.tan(pitch) * half, 0, W + 0.8, 0.14, 0.18);
      // The gables, boarded.
      for (const side of [-1, 1]) this.box(f, wood, (side * W) / 2, H + 0.15, 0, 0.08, Math.tan(pitch) * half * 0.85, D * 0.62);
      // The door (front, +z): planks with a frame, iron strap hinges and a knob.
      const front = D / 2 + 0.04;
      this.box(f, this.m.darkWood, -0.2, 0.15, front, 1.05, 1.95, 0.08);
      this.box(f, this.m.planks, -0.2, 0.2, front + 0.03, 0.85, 1.82, 0.06);
      for (const y of [0.55, 1.6]) this.box(f, this.m.iron, -0.35, y, front + 0.07, 0.6, 0.06, 0.02);
      this.sphere(f, this.m.iron, 0.1, 1.05, front + 0.1, 0.09);
      // Glazed windows either side of the door, and one at the back.
      for (const [x, z, yaw] of [
        [-W / 2 + 0.75, front, 0],
        [W / 2 - 0.75, front, 0],
        [0.6, -front, Math.PI],
      ] as const)
        this.window(f, x, 1.05, z, 0.7, 0.6, yaw);
      // The stovepipe, the firewood under the eaves, the bench by the door.
      this.cylinder(f, this.m.iron, W / 2 - 0.7, H + 0.9, -0.4, 0.22, 1.1, 8);
      for (let i = 0; i < 9; i++)
        this.cylinder(f, this.m.darkWood, W / 2 + 0.3, 0.1 + Math.floor(i / 3) * 0.2, -D / 2 + 0.5 + (i % 3) * 0.2 + rand(30 + i) * 0.04, 0.18, 1.2, 6, undefined, Math.PI / 2);
      this.box(f, this.m.planks, W / 2 - 0.8, 0.45, front + 0.6, 1.3, 0.08, 0.35);
      for (const x of [W / 2 - 1.35, W / 2 - 0.25]) this.box(f, this.m.darkWood, x, 0, front + 0.6, 0.08, 0.45, 0.3);
      this.solid(f, 0, 0, W + 0.3, D + 0.3, H + 1);
    },
    // A wooden hut fallen in: its plank walls leaning and broken off, one corner post still up, the roof slid down to the ground in two
    // pieces, boards strewn about, a door off its hinges in the grass.
    brokenHut: (f, spot) => {
      const rand = (i: number) => {
        const v = Math.sin(spot.x * 12.9898 + spot.z * 78.233 + i * 37.719) * 43758.5453;
        return v - Math.floor(v);
      };
      const W = 4.2 + rand(1) * 1.2;
      const D = 3.6 + rand(2) * 1;
      const wood = this.m.roughWood;
      // Its posts: three broken off low, one still standing at the back.
      this.box(f, this.m.darkWood, -W / 2, 0, -D / 2, 0.22, 2.4 + rand(3) * 0.4, 0.22, 0, 0, 0.06);
      for (const [x, z, k] of [
        [W / 2, -D / 2, 4],
        [-W / 2, D / 2, 5],
        [W / 2, D / 2, 6],
      ] as const)
        this.box(f, this.m.darkWood, x, 0, z, 0.22, 0.5 + rand(k) * 0.9, 0.22, rand(k + 9) * 0.4);
      // The back wall still mostly up (leaning), a side wall half down, the front gone but for a stub of boards.
      this.box(f, wood, 0, 0, -D / 2, W, 1.7 + rand(7) * 0.5, 0.12, 0, -0.12);
      this.box(f, wood, -W / 2, 0, 0, 0.12, 1 + rand(8) * 0.5, D * 0.7, 0, 0, 0.35);
      this.box(f, wood, W / 4, 0, D / 2, W * 0.45, 0.7, 0.12, 0, 0.18);
      // The roof slid down: two big pieces, one leaning against the back wall, one flat on the ground.
      this.box(f, wood, rand(11) - 0.5, 0.2, -D / 4, W * 0.9, 0.08, D * 0.6, 0.15, 0.85);
      this.box(f, wood, W * 0.45, 0.02, D * 0.7, W * 0.6, 0.08, D * 0.5, 0.6 + rand(12), 0.05);
      // Boards strewn about, and the door in the grass.
      for (let i = 0; i < 7; i++) {
        const a = rand(20 + i) * Math.PI * 2;
        const r = 2 + rand(30 + i) * 3.5;
        this.box(f, wood, Math.sin(a) * r, 0.02, Math.cos(a) * r, 0.25, 0.05, 1.4 + rand(40 + i) * 1.4, rand(50 + i) * 3, 0, (rand(60 + i) - 0.5) * 0.3);
      }
      this.box(f, this.m.darkWood, W * 0.7, 0.03, -D * 0.2, 0.9, 0.06, 1.9, 0.3);
      this.solid(f, 0, -D / 2, W, 0.3, 1.6);
      this.solid(f, -W / 2, 0, 0.3, D * 0.7, 1);
    },
    // Wreckage by the way: a cart on its side, a wheel off it, split barrels and crates, a run of fence pushed over.
    wreckage: (f, spot) => {
      const rand = (i: number) => {
        const v = Math.sin(spot.x * 12.9898 + spot.z * 78.233 + i * 37.719) * 43758.5453;
        return v - Math.floor(v);
      };
      const wood = this.m.roughWood;
      // The cart, tipped over: its bed on its side, an axle sticking out, one wheel still on, one in the grass.
      this.box(f, wood, 0, 0, 0, 1.6, 1.2, 3.2, 0, 0, 1.35);
      this.box(f, this.m.darkWood, -0.7, 0.55, 0, 0.12, 0.12, 2.2, 0, Math.PI / 2);
      this.cylinder(f, this.m.darkWood, -1.05, 0.55, 0.9, 1.3, 0.12, 12, undefined, 0, Math.PI / 2);
      this.cylinder(f, this.m.darkWood, 2.2, 0, 1.6, 1.3, 0.12, 12);
      this.box(f, this.m.darkWood, 0.3, 0.05, 2.6, 0.14, 0.14, 2.4, 0.4); // its shaft
      // Split barrels and broken crates.
      for (let i = 0; i < 4; i++) {
        const a = rand(10 + i) * Math.PI * 2;
        const r = 2.5 + rand(20 + i) * 2;
        if (i % 2) this.cylinder(f, wood, Math.sin(a) * r, 0, Math.cos(a) * r, 0.7, 0.55 + rand(30 + i) * 0.35, 9, 0.6, rand(40 + i) < 0.5 ? Math.PI / 2 : 0, a);
        else this.box(f, wood, Math.sin(a) * r, 0, Math.cos(a) * r, 0.7, 0.45 + rand(30 + i) * 0.3, 0.7, a, (rand(50 + i) - 0.5) * 0.5);
      }
      // A fence pushed over: posts at angles, its rails down.
      const fence = rand(60) * Math.PI * 2;
      for (let i = 0; i < 5; i++) {
        const fx = -4 + Math.cos(fence) * i * 1.6;
        const fz = 3 + Math.sin(fence) * i * 1.6;
        this.box(f, this.m.darkWood, fx, 0, fz, 0.14, 1.1, 0.14, 0, (rand(70 + i) - 0.5) * 0.9, (rand(80 + i) - 0.5) * 0.9);
      }
      this.box(f, wood, -4 + Math.cos(fence) * 3.2, 0.05, 3 + Math.sin(fence) * 3.2, 0.1, 0.1, 6.2, Math.PI / 2 - fence, 0, 0.1);
      this.solid(f, 0, 0, 1.6, 3.2, 1.2);
    },
    // An old field's dry-stone wall, the field gone back to grass: two courses of stones, broken through here and there, its fallen
    // stones beside it.
    fieldWall: (f, spot) => {
      const rand = (i: number) => {
        const v = Math.sin(spot.x * 12.9898 + spot.z * 78.233 + i * 37.719) * 43758.5453;
        return v - Math.floor(v);
      };
      const L = 14 + rand(1) * 14;
      const n = Math.round(L / 1.3);
      const step = L / n;
      let runStart = -1;
      const endRun = (i: number) => {
        if (runStart < 0) return;
        const from = -L / 2 + runStart * step;
        const to = -L / 2 + i * step;
        this.solid(f, (from + to) / 2, 0, to - from, 0.8, 0.9);
        runStart = -1;
      };
      for (let i = 0; i < n; i++) {
        const x = -L / 2 + (i + 0.5) * step;
        // (A gap where it's fallen through — its stones lie beside it.)
        if (rand(5 + i) < 0.16 && i > 0 && i < n - 1) {
          endRun(i);
          for (let k = 0; k < 3; k++) this.box(f, this.m.stone, x + (rand(i * 3 + k) - 0.5), -0.1, 0.9 + rand(i + k * 7) * 0.8, 0.5, 0.3, 0.4, rand(i * 5 + k) * 3);
          continue;
        }
        if (runStart < 0) runStart = i;
        const h = 0.7 + rand(40 + i) * 0.45;
        this.box(f, this.m.stone, x, -0.2, (rand(70 + i) - 0.5) * 0.1, step + 0.06, h * 0.55 + 0.2, 0.85, (rand(60 + i) - 0.5) * 0.06);
        this.box(f, this.m.stone, x + (rand(80 + i) - 0.5) * 0.2, h * 0.55, (rand(85 + i) - 0.5) * 0.12, step * 0.82, h * 0.42, 0.62, (rand(90 + i) - 0.5) * 0.2);
      }
      endRun(n);
    },
  };

  // ---------- Merging ----------

  /** Merging needs every piece to carry the same vertex attributes: positions, normals and UVs, nothing else. */
  private keepPosNormalUv(m: Mesh) {
    for (const kind of m.getVerticesDataKinds()) {
      if (kind !== VertexBuffer.PositionKind && kind !== VertexBuffer.NormalKind && kind !== VertexBuffer.UVKind) m.removeVerticesData(kind);
    }
    if (!m.isVerticesDataPresent(VertexBuffer.UVKind)) m.setVerticesData(VertexBuffer.UVKind, new Float32Array(m.getTotalVertices() * 2));
  }

  /** One mesh per material for what's been built since the last flush: not drawn beyond `drawDistance`, and only the bigger things cast shadows. */
  private flush(name: string, drawDistance: number) {
    let i = 0;
    for (const [material, meshes] of this.parts) {
      for (const m of meshes) this.keepPosNormalUv(m);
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
      if (!this.noShadow.has(material)) this.shadows?.addShadowCaster(merged);
      // Nothing raycasts against it: the CPU copy of its vertices (already on the GPU) only costs memory.
      // (Its CPU copy dropped in GameEngine.releaseGeometryCopies.)
      merged.metadata = { ...(merged.metadata ?? {}), dropCopy: true };
    }
    this.parts.clear();
  }
}
