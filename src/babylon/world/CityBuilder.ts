// src/babylon/world/CityBuilder.ts
// Builds the plaza, a full street+sidewalk grid, a city wall with four
// gates, building blocks (each themed by which of Kushtar's four Bezirke —
// Districts.ts — it falls in, with occasional park squares breaking up the
// grid), lamp posts, and a ring of outskirts homesteads — layered on top of
// hand-placed "landmark" buildings (palace, notable market stalls) passed
// in from content/cities/kushtar/placements.ts.
//
// City shape: the Adelsviertel is a RING that fully surrounds the plaza
// (any bearing, out to ADEL_RING_OUTER_RADIUS — see Districts.ts), with
// the palace itself just inside that ring. The other three Bezirke fill
// the area beyond the ring, split into three wedges by bearing. Four main
// avenues (the two streets through x=0 and z=0, each spanning the full
// city) run straight from each of the four wall gates through the
// Adelsviertel to the plaza — those get the "grand boulevard" treatment:
// sidewalks, lamps, and dense, regular "Berlin row house" frontage
// buildings standing shoulder to shoulder right up against them,
// regardless of which of the four Bezirke the land technically belongs
// to. Every other street is a plain, sidewalk-less lane.
//
// Building placement follows the same divide: the Adelsviertel ring and
// the avenue-frontage band both use the regular, symmetric grid-cell
// layout (one building centered per cell). The three outer Bezirke,
// everywhere else, use an organic scatter instead — a cluster of 1-3
// smaller, irregularly placed and rotated buildings per cell, closer to
// a small village huddled around its own lanes than a city block.
//
// Building archetypes: six types (royal, church, village, shop, hut,
// workshop — see Districts.ts's BuildingArchetype), each with a
// genuinely different shape/roof, not just a recolored box. Every
// district leans on 1-2 of these as "what it represents" but always
// keeps a smaller share of the others too (Districts.ts's
// archetypeWeights), so no Bezirk is visually monotonous.
//
// Building walls/roofs use real, photographed PBR texture sets now, one
// pair per district (buildDistrictBuildingMaterials) rather than the
// procedural, color-tinted window-grid facades this project started
// with — createFacadePair still exists and is still used, but only for
// the palace landmark's own bespoke facade. Lamp posts use their own
// separate emissive-glow mechanism. GameEngine calls setNightIntensity()
// each frame from the day/night cycle, so lamps and the palace's own
// windows glow in sync with dusk/dawn; regular district-textured
// buildings don't have a lit-window layer to brighten.
//
// Texture tiling: any mesh using a real photographed PBR texture set
// (via PbrTextureSet.createPbrTextureSetMaterial) should NOT rely on
// MeshBuilder's default UVs or a material-level uScale/vScale — those
// always span a fixed 0->1 across whatever mesh they're applied to,
// which stretches badly once meshes of very different physical sizes
// share one material (a 14-unit street block vs. a 160-unit avenue, a
// short wall segment vs. a long one, etc). Instead, every such mesh gets
// applyWorldScaledUV(mesh, tileSizeInWorldUnits) called on it once its
// final position/rotation/vertex-displacement is set, so the texture
// tiles at a fixed real-world size everywhere it's used. This is the
// pattern to follow for any *new* mesh added to the city that uses a
// photographed texture set — see UvUtils.ts for details.

import { wearHouses } from "./HouseWear";
import { LitMaterial } from "./LitMaterial";
import {
  Color3,
  Color4,
  CreateHemisphere,
  ParticleSystem,
  Material,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Quaternion,
  Scene,
  SceneLoader,
  ShadowGenerator,
  StandardMaterial,
  TransformNode,
  Vector3,
  VertexData,
  DynamicTexture,
} from "@babylonjs/core";
import { BUILDINGS_FOLDER } from "../../content/assetPaths";
import { BUILDING_MODEL_SIZE, type BuildingModel, type BuildingPlacement, type TownStyle, type WorldPosition } from "../../types";
import { DISTRICTS, type BuildingArchetype, nearestDistrict } from "./Districts";
import { createPbrTextureSetMaterial } from "./PbrTextureSet";
import { CITY_RADIUS, sampleGroundHeight, sampleTerrainHeight, sampleDrawnTerrainHeight } from "./TerrainBuilder";
import { createCafeEmblemTexture, createGateSignTexture, createShopSignTexture, createSignTexture } from "./TextureFactory";
import { MOAT_BRIDGE_HALF_WIDTH, MOAT_BRIDGE_TOP, MOAT_DEPTH, MOAT_INNER, MOAT_LEVEL, MOAT_OUTER } from "../../content/world/geography";
import { applyWorldScaledUV } from "./UvUtils";
import {
  CELL_SIZE,
  CITY_SPAN,
  RING_ROAD_RADIUS,
  RING_ROAD_WIDTH,
  RING_SIDEWALK_WIDTH,
  WALL_DEPTH,
  WALL_RADIUS,
  streetHalfLength,
} from "../../content/cities/kushtar/streets";
export { CELL_SIZE, CITY_SPAN, RING_ROAD_RADIUS, RING_ROAD_WIDTH, RING_SIDEWALK_WIDTH, WALL_RADIUS, streetHalfLength };
import { createBox } from "./fastBox";
import { ADEL, ADEL_GATES, ADEL_TOWERS, ADEL_WALL, CASTLE, inKushtarHouse, KUSHTAR_HOUSES, KUSHTAR_STREETS, kushtarQuarter, kushtarStreetRoom, PLAZA_DISCS, plazaDepth } from "../../content/cities/kushtar/plan";
import { QUALITY } from "../core/Quality";

// Real-world size, in world units, one repeat of each photographed
// texture represents, used by applyWorldScaledUV so tiling density stays
// consistent regardless of a given mesh's own physical size (a single
// grid-cell street segment vs. a 160-unit avenue, the plaza disc, a wall
// segment, etc). Tunable per-material: smaller = the texture's own detail
// (cracks, grain, pebbles) reads bigger and coarser; larger = finer and
// more repeats, but can start looking busy/noisy up close.
const PAVEMENT_TEXTURE_TILE_SIZE = 5; // ganges pebbles — plaza, main avenues, most streets
const WALL_TEXTURE_TILE_SIZE = 2.5; // city wall
const BUILDING_TEXTURE_TILE_SIZE = 2.5; // building walls — see applyWorldScaledUV calls in composeBuilding

export const PLAZA_CLEARANCE = 20; // no procedural buildings closer than this to center

const WALL_SEGMENTS = 52;
const GATE_HALF_ANGLE = Math.PI / 24; // gap left open at each of the 4 cardinal gates
const WALL_HEIGHT = 42; // a towering fortification (was 9.5, then 24, then 29)
const GATE_TOWER_HEIGHT = 52;
/** The capital's buildings stand this much taller than their layout says — it towers over the other towns. */
const KUSHTAR_HEIGHT_SCALE = 1.3;
const GATE_TOWER_RADIUS = 4.2;
/** The gatehouse opening: as wide as the avenue and both its sidewalks, and tall enough for anything on the road. */
const GATE_OPENING_HALF_WIDTH = 12;
const GATE_OPENING_HEIGHT = 14;
/** How far the open gate doors are swung (from closed), folded back against the wall. */
const GATE_DOOR_OPEN_ANGLE = (165 * Math.PI) / 180;
/** Battlements: the stone blocks along the wall top, and their spacing. */
const MERLON_HEIGHT = 1.8;
const MERLON_SPACING = 3;

const OUTSKIRTS_INNER = CITY_RADIUS + 6;
const OUTSKIRTS_OUTER = 145;
const OUTSKIRTS_STEP = 27; // (was 17: fewer houses, so the outskirts feel wide)

/** Share of house windows with a light behind them at night, and that light's colour. */
const LIT_WINDOW_SHARE = 0.4;
const LIT_WINDOW = new Color3(1, 0.74, 0.38);

/** Construction details (sills, beams, trim, crates…) aren't drawn beyond this — at that distance they're a pixel or two. */
const DETAIL_DRAW_DISTANCE = 120;

function hashString(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
  return h;
}

function seedFor(x: number, z: number): number {
  const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

export interface CityLayout {
  buildings: BuildingPlacement[];
  parks: WorldPosition[];
  /** One full-lot ground patch per eligible non-park cell — covers the whole cell, not just around individual buildings, so there's no gap for the raw (always grass-toned) terrain to show through between/around buildings in a cluster. */
  groundPatches: { x: number; z: number; districtId: string }[];
}

export function generateCityLayout(): CityLayout {
  return { buildings: KUSHTAR_HOUSES, parks: [], groundPatches: [] };
}

/**
 * Dense, regular "Berlin row house" frontage along all four arms of the
 * two main avenues — buildings standing close together (AVENUE_FRONTAGE_SPACING
 * apart) right at the edge of the sidewalk, symmetric on both sides,
 * regardless of which of the four Bezirke the underlying land belongs to.
 * Skips the plaza/Adelsviertel-ring core (PLAZA_CLEARANCE) since the
 * Adelsviertel's own grid-cell buildings already front the avenue there.
 */
export function buildAvenueFrontage(): BuildingPlacement[] {
  return []; // (the capital's main streets are lined like the rest now — see content/cities/kushtar/plan)
}

export function generateOutskirtsHomesteads(): BuildingPlacement[] {
  const buildings: BuildingPlacement[] = [];
  let id = 0;
  for (let gx = -OUTSKIRTS_OUTER; gx <= OUTSKIRTS_OUTER; gx += OUTSKIRTS_STEP) {
    for (let gz = -OUTSKIRTS_OUTER; gz <= OUTSKIRTS_OUTER; gz += OUTSKIRTS_STEP) {
      const dist = Math.hypot(gx, gz);
      if (dist < OUTSKIRTS_INNER || dist > OUTSKIRTS_OUTER) continue;
      const seed = seedFor(gx * 1.7, gz * 1.7);
      if (seed > 0.45) continue; // sparse — most cells stay empty countryside
      if (gz < -80 && Math.abs(gx) < 32) continue; // keep the lake clear

      buildings.push({
        id: `homestead-${id++}`,
        position: { x: gx + (seed - 0.5) * 7, z: gz + (seed - 0.5) * 7 },
        width: 4 + seed * 1.5,
        depth: 4 + seed * 1.2,
        height: 2.8,
        colorHex: "#6b7a4e",
        archetype: "hut",
      });
    }
  }
  return buildings;
}

const ADEL_LUXURY_CHANCE = 0.075; // 5-10% of Adelsviertel buildings get the luxury (Stone Tile Wall/Roof Slates 03) material treatment instead of the standard one — a material-level roll, not a separate archetype

/** Per-district wall/roof PBR materials, built once in buildDistrictBuildingMaterials() and looked up per-building in buildOne(). Optional slots are only populated for the districts that actually need them (shopWall only for Handelsviertel, specialWall/specialRoof only for Handwerksviertel's workshops, luxuryWall/luxuryRoof only for Adelsviertel, trimMaterial only where roof trim is requested). */
export interface DistrictBuildingMaterials {
  houseWall: Material;
  houseRoof: Material;
  shopWall?: Material;
  specialWall?: Material;
  specialRoof?: Material;
  luxuryWall?: Material;
  luxuryRoof?: Material;
  trimMaterial?: Material;
}


export class CityBuilder {
  private hutWallMaterial: PBRMaterial;
  private thatchRoofMaterial: PBRMaterial;
  private nightGlowMaterials: LitMaterial[] = [];
  /** Glass with a warm light behind it — some windows of every street get it (see windowMaterialFor), lit by setNightIntensity. */
  private litWindowMaterial!: LitMaterial;
  /** The palace's dark window glass. */
  private detailWoodMaterial!: LitMaterial;
  private detailStoneMaterial!: LitMaterial;
  private planterMaterial!: LitMaterial;
  private detailMaterials = new Set<Material>();
  private detailMeshes: Mesh[] = [];

  /** How far the small construction details are drawn, as a share of the full distance (see GameEngine's detail levels). */
  setDetailRange(share: number) {
    for (const m of this.detailMeshes) {
      m.removeLODLevel(null);
      m.addLODLevel(DETAIL_DRAW_DISTANCE * share, null);
    }
  }
  /** The four gatehouses' doors, and their iron (bands, portcullis). */
  private gateWoodMaterial!: Material;
  private ironMaterial!: LitMaterial;
  private roofMaterial: PBRMaterial;
  private pavementMaterial: PBRMaterial;
  private wallMaterial: PBRMaterial;
  private benchMaterial: LitMaterial;
  private lampPoleMaterial: LitMaterial;
  private foundationMaterial: LitMaterial;
  private doorMaterial: LitMaterial;
  private shutterMaterial: LitMaterial;
  private glassMaterial: PBRMaterial;
  private windowFrameMaterial: LitMaterial;
  private knobMaterial: PBRMaterial;
  private parkPositions: WorldPosition[] = [];
  private groundPatchPositions: { x: number; z: number; districtId: string }[] = [];
  /** Per-district wall/roof (and, where relevant, shop/workshop/luxury-specific) PBR materials — see buildDistrictBuildingMaterials(). Keyed by DistrictDef.id ("noble"/"trade"/"craft"/"farm"). */
  private districtMaterials = new Map<string, DistrictBuildingMaterials>();

  constructor(
    private scene: Scene,
    landmarks: BuildingPlacement[],
    private shadows?: ShadowGenerator,
  ) {
    this.roofMaterial = createPbrTextureSetMaterial(scene, {
      name: "cobblestone",
      diffuseFile: "cobblestone_embedded_asphalt_diff_1k.jpg",
      normalFile: "cobblestone_embedded_asphalt_nor_gl_1k.png",
      roughnessFile: "cobblestone_embedded_asphalt_rough_1k.png",
      uScale: 1,
      vScale: 1,
    });

    // Road/sidewalk materials are left at the default white diffuseColor on
    // purpose: their meshes carry per-vertex district-blended colors (see
    // buildStreetStrip). This applies to PBRMaterial exactly the same way
    // it did to the old LitMaterial — verified PBRMaterial has its
    // own real VERTEXCOLOR shader path (not something LitMaterial-
    // specific) before making this swap, so district tinting still works.
    //
    // uScale/vScale are left at 1 across every photographed-texture
    // material below on purpose — actual tiling density comes from
    // per-mesh applyWorldScaledUV calls (see the tile-size constants up
    // top), since a single material-level scale can't tile correctly
    // across meshes that range from one grid cell up to the full city
    // span, or across the plaza disc / wall segments.
    // Dressed stone blocks, cooled from their brown to a dark fortress grey.
    this.wallMaterial = createPbrTextureSetMaterial(scene, {
      name: "stone_wall_05",
      diffuseFile: "stone_wall_05_diff_1k.jpg",
      normalFile: "stone_wall_05_nor_gl_1k.png",
      roughnessFile: "stone_wall_05_rough_1k.png",
      uScale: 1,
      vScale: 1,
    });
    (this.wallMaterial as PBRMaterial).albedoColor = new Color3(0.5, 0.55, 0.66);
    this.gateWoodMaterial = createPbrTextureSetMaterial(scene, {
      name: "dark_wooden_planks",
      diffuseFile: "dark_wooden_planks_diff_1k.jpg",
      normalFile: "dark_wooden_planks_nor_gl_1k.png",
      roughnessFile: "dark_wooden_planks_rough_1k.png",
      uScale: 1,
      vScale: 1,
    });
    this.ironMaterial = new LitMaterial("gateIronMat", scene);
    this.ironMaterial.diffuseColor = new Color3(0.13, 0.13, 0.14);
    this.ironMaterial.specularColor = new Color3(0.35, 0.35, 0.35);
    this.pavementMaterial = createPbrTextureSetMaterial(scene, {
      name: "concrete_rock_path",
      diffuseFile: "concrete_rock_path_diff_1k.jpg",
      normalFile: "concrete_rock_path_nor_gl_1k.png",
      roughnessFile: "concrete_rock_path_rough_1k.png",
      uScale: 1,
      vScale: 1,
    });


    // The uniform "floor" material every regular (non-avenue-frontage)
    // building's ground patch now uses, across all four districts —
    // previously this was parkMaterial (green) for Adelsviertel/
    // Bauernviertel and sidewalkMaterial for the other two; per request
    // it's now one consistent brown-mud ground everywhere a building
    // sits, avenue-frontage row-houses excepted (those lost their floor
    // entirely — see buildStreetStrip's fill-strip removal below).

    // "Mossy brick" — a new texture set the huts need supplied at
    // public/textures/mossy_brick/textures/, matching this project's
    // established per-texture-set folder convention (same pattern as
    // grass_medium_01 and every district's own wall materials). Roof
    // reuses roof_tiles_14 (already loaded for Handelsviertel's own
    // roofs, so this is a real, already-present texture, not a new
    // requirement) rather than the old procedural thatch texture.
    this.hutWallMaterial = createPbrTextureSetMaterial(scene, {
      name: "mossy_brick",
      diffuseFile: "mossy_brick_diff_1k.jpg",
      normalFile: "mossy_brick_nor_gl_1k.png",
      roughnessFile: "mossy_brick_rough_1k.png",
      uScale: 2.5,
      vScale: 2.5,
    });
    this.thatchRoofMaterial = createPbrTextureSetMaterial(scene, {
      name: "roof_tiles_14",
      diffuseFile: "roof_tiles_14_diff_1k.jpg",
      roughnessFile: "roof_tiles_14_rough_1k.jpg",
      uScale: 2,
      vScale: 2,
    });

    // Stone-grey — foundations, chimneys, finials, steps. A flat color
    // rather than a texture: these are small, incidental parts across a
    // huge number of buildings, and a whole extra material/texture per
    // building for a 0.45-unit chimney isn't worth the load.
    this.foundationMaterial = new LitMaterial("foundationMat", scene);
    this.foundationMaterial.diffuseColor = new Color3(0.42, 0.4, 0.38);
    this.foundationMaterial.specularColor = Color3.Black();

    // Construction details (see addConstructionDetails) — their own materials, so they batch apart from the walls and roofs and can be
    // left out beyond the distance they'd show at (DETAIL_DRAW_DISTANCE).
    this.detailWoodMaterial = new LitMaterial("detailWoodMat", scene);
    this.detailWoodMaterial.diffuseColor = new Color3(0.2, 0.13, 0.08); // weathered dark timber
    this.detailWoodMaterial.specularColor = Color3.Black();
    this.detailStoneMaterial = new LitMaterial("detailStoneMat", scene);
    this.detailStoneMaterial.diffuseColor = new Color3(0.56, 0.54, 0.5); // dressed light stone: sills, quoins, string courses
    this.detailStoneMaterial.specularColor = Color3.Black();
    this.planterMaterial = new LitMaterial("planterMat", scene);
    this.planterMaterial.diffuseColor = new Color3(0.22, 0.36, 0.15);
    this.planterMaterial.specularColor = Color3.Black();
    this.detailMaterials = new Set<Material>([this.detailWoodMaterial, this.detailStoneMaterial, this.planterMaterial]);

    this.doorMaterial = new LitMaterial("doorMat", scene);
    this.doorMaterial.diffuseColor = new Color3(0.24, 0.15, 0.09); // dark plank wood
    this.doorMaterial.specularColor = Color3.Black();

    this.litWindowMaterial = new LitMaterial("litWindowMat", scene);
    this.litWindowMaterial.diffuseColor = new Color3(0.2, 0.19, 0.16); // dark glass by day
    this.litWindowMaterial.specularColor = new Color3(0.55, 0.6, 0.65); // (glass: a sharp glint)
    this.litWindowMaterial.specularPower = 96;

    // Window glass: dark, a little blue, smooth — the sky and the street glinting in it (the scene's environment), lit at night in some
    // (litWindowMaterial). Opaque: it's what's behind a pane at a few metres — the dark of a room — and a see-through pane costs a sort.
    this.glassMaterial = new PBRMaterial("windowGlassMat", scene);
    this.glassMaterial.albedoColor = new Color3(0.06, 0.09, 0.12);
    this.glassMaterial.metallic = 0.15;
    this.glassMaterial.roughness = 0.06;
    this.glassMaterial.environmentIntensity = 1.4;
    this.windowFrameMaterial = new LitMaterial("windowFrameMat", scene);
    this.windowFrameMaterial.diffuseColor = new Color3(0.82, 0.78, 0.68); // a painted frame, pale against the glass
    this.windowFrameMaterial.specularColor = Color3.Black();
    this.knobMaterial = new PBRMaterial("doorKnobMat", scene);
    this.knobMaterial.albedoColor = new Color3(0.78, 0.6, 0.28); // brass
    this.knobMaterial.metallic = 0.9;
    this.knobMaterial.roughness = 0.35;

    this.shutterMaterial = new LitMaterial("shutterMat", scene);
    this.shutterMaterial.diffuseColor = new Color3(0.28, 0.34, 0.22); // muted rustic green
    this.shutterMaterial.specularColor = Color3.Black();

    this.benchMaterial = new LitMaterial("benchMat", scene);
    this.benchMaterial.diffuseColor = new Color3(0.38, 0.26, 0.16);
    this.benchMaterial.specularColor = Color3.Black();

    this.lampPoleMaterial = new LitMaterial("lampPoleMat", scene);
    this.lampPoleMaterial.diffuseColor = new Color3(0.15, 0.15, 0.17);
    this.lampPoleMaterial.specularColor = Color3.Black();

    this.buildDistrictBuildingMaterials();

    // (The capital's plan — content/cities/kushtar/plan: its winding streets, the houses along them, the castle in its plaza. Its
    // streets and ground are TownBuilder's, laid as the villages' are.)
    const layout = generateCityLayout();
    const buildingsToCome = [...landmarks, ...layout.buildings, ...generateOutskirtsHomesteads()];
    this.buildCityWall();
    this.buildGatehouses();
    this.buildAdelWall();
    this.buildStreetLamps();
    this.buildDistrictSigns();
    this.buildCityGateSign();
    this.buildMoatBridges();
    this.parkPositions = layout.parks;
    this.groundPatchPositions = layout.groundPatches;
    const all = buildingsToCome;
    // Patch by patch (the batching cells), each merged as soon as it's built: the pieces of every house at once — tens of thousands
    // of little meshes, each with its own GPU buffers, alive together until the end — were what ran a phone out of memory here.
    const byCell = new Map<string, BuildingPlacement[]>();
    for (const b of all) {
      const key = CityBuilder.batchCell(b.position.x, b.position.z);
      const list = byCell.get(key);
      if (list) list.push(b);
      else byCell.set(key, [b]);
    }
    this.cellsToBuild = [...byCell.values()];
  }

  /** The buildings still to be put up, patch by patch (see buildMore). */
  private cellsToBuild: BuildingPlacement[][] = [];

  /**
   * Puts up the next few patches of buildings; false once they're all up.
   * Called until then by GameEngine, which lets the browser breathe in
   * between — so what each patch threw away is given back before the next.
   */
  buildMore(cells: number): boolean {
    for (let i = 0; i < cells && this.cellsToBuild.length; i++) {
      this.cellsToBuild.pop()!.forEach((b) => this.buildOne(b));
      this.flushBatches();
    }
    if (this.cellsToBuild.length) return true;
    return false;
  }

  /** Park square centers, so GameEngine can plant a tree in each via VegetationBuilder. */
  getParkPositions(): WorldPosition[] {
    return this.parkPositions;
  }

  /** Every building lot's own ground-patch center and which district it's in — "the pavement of almost all buildings," used to scatter grass there without needing to reimplement district-boundary geometry a second time (this reuses the exact same per-cell district lookup buildGroundPatch itself was built from). */
  getGroundPatchPositions(): { x: number; z: number; districtId: string }[] {
    return this.groundPatchPositions;
  }

  /** Exposes a district's own real material objects — e.g. so a bespoke building outside the procedural pipeline (the healing shop) can use the exact same wall/roof materials regular buildings in that district use, rather than an approximation that risks picking the wrong texture file or a mismatched UV scale, both of which actually happened the first time. */
  getDistrictMaterials(districtId: string): DistrictBuildingMaterials | undefined {
    return this.districtMaterials.get(districtId);
  }

  /**
   * Builds every district's real, photographed PBR wall/roof materials —
   * the actual "Merkmale" (signature look) each Bezirk was specced with.
   * Texture set names here are slugs (lowercase, underscored) derived
   * directly from the names given — e.g. "Gray Roof 01" ->
   * "gray_roof_01" — matching PbrTextureSet.ts's expected folder layout
   * (public/textures/<name>/textures/<name>_diff_1k.jpg etc). Drop
   * matching files in under those folder names and every material below
   * picks them up with no further code changes.
   *
   * uScale/vScale are left at PbrTextureSet's own default (8) throughout
   * — unlike the street/road materials elsewhere in this file, which
   * each need a hand-tuned tile size to look right across wildly
   * different mesh sizes (a single grid-cell street vs. a 160-unit
   * avenue), individual building walls/roofs are all roughly
   * comparable, human-scale sizes, so one shared default reads
   * reasonably across all of them without needing that same per-mesh
   * tuning.
   */
  private buildDistrictBuildingMaterials() {
    const scene = this.scene;

    // Adelsviertel — standard Stone Wall 05 / slate roofs, plus a
    // luxury Stone Tile Wall / Roof Slates 03 pair for the ~5-10% of
    // buildings ADEL_LUXURY_CHANCE rolls onto in buildOne().
    // Every house in the capital roofed in stone — slates (roof_slates_03) — each quarter's a shade of its own: the nobles' cool and blue,
    // the traders' warm, the craftsmen's dark, the farmers' gone a little green with moss.
    const slates = (tint: [number, number, number]) => {
      const m = createPbrTextureSetMaterial(scene, {
        name: "roof_slates_03",
        diffuseFile: "roof_slates_03_diff_1k.jpg",
        normalFile: "roof_slates_03_nor_gl_1k.png",
        roughnessFile: "roof_slates_03_rough_1k.png",
        uScale: 1,
        vScale: 1,
      });
      m.albedoColor = new Color3(...tint);
      return m;
    };
    this.districtMaterials.set("noble", {
      houseWall: createPbrTextureSetMaterial(scene, {
        name: "stone_wall_05",
        diffuseFile: "stone_wall_05_diff_1k.jpg",
        normalFile: "stone_wall_05_nor_gl_1k.png",
        roughnessFile: "stone_wall_05_rough_1k.png",
        uScale: 1,
        vScale: 1,
      }),
      houseRoof: slates([0.82, 0.88, 1]),
      luxuryWall: createPbrTextureSetMaterial(scene, {
        name: "stone_tile_wall",
        diffuseFile: "stone_tile_wall_diff_1k.jpg",
        normalFile: "stone_tile_wall_nor_gl_1k.png",
        roughnessFile: "stone_tile_wall_rough_1k.png",
        uScale: 1,
        vScale: 1,
      }),
      luxuryRoof: createPbrTextureSetMaterial(scene, {
        name: "roof_slates_03",
        diffuseFile: "roof_slates_03_diff_1k.jpg",
        normalFile: "roof_slates_03_nor_gl_1k.png",
        roughnessFile: "roof_slates_03_rough_1k.png",
        uScale: 1,
        vScale: 1,
      }),
    });

    // Handelsviertel — Weathered Planks walls (houses and, since no
    // distinct shop-wall texture was specified, shops too), warm
    // slate roofs, and a Dark Wooden Planks trim material for the
    // bargeboard/ridge/eaves detailing every building here gets (see
    // buildRoofTrim).
    const tradeWall = createPbrTextureSetMaterial(scene, {
      name: "dark_brick_wall",
      diffuseFile: "dark_brick_wall_diff_1k.jpg",
      normalFile: "dark_brick_wall_nor_gl_1k.png",
      roughnessFile: "dark_brick_wall_rough_1k.png",
      uScale: 1,
      vScale: 1,
    });
    this.districtMaterials.set("trade", {
      houseWall: tradeWall,
      shopWall: tradeWall, // no separate shop-wall texture was given — shops share the house wall material
      houseRoof: slates([1.08, 0.88, 0.78]),
      trimMaterial: createPbrTextureSetMaterial(scene, {
        name: "dark_wooden_planks",
        diffuseFile: "dark_wooden_planks_diff_1k.jpg",
        normalFile: "dark_wooden_planks_nor_gl_1k.png",
        roughnessFile: "dark_wooden_planks_rough_1k.png",
        uScale: 1,
        vScale: 1,
      }),
    });

    // Handwerksviertel — Planks Brown 10 walls / slate roofs
    // for regular houses, Brown Planks 09 walls / darker slate
    // roofs specifically for workshops ("Werkstatt"), which is what
    // specialWall/specialRoof below hold.
    this.districtMaterials.set("craft", {
      houseWall: createPbrTextureSetMaterial(scene, {
        name: "rock_wall_09",
        diffuseFile: "rock_wall_09_diff_1k.jpg",
        normalFile: "rock_wall_09_nor_gl_1k.png",
        roughnessFile: "rock_wall_09_rough_1k.png",
        uScale: 2,
        vScale: 2,
      }),
      houseRoof: slates([0.72, 0.72, 0.76]),
      specialWall: createPbrTextureSetMaterial(scene, {
        name: "wood_trunk_wall",
        diffuseFile: "wood_trunk_wall_diff_1k.jpg",
        normalFile: "wood_trunk_wall_nor_gl_1k.png",
        roughnessFile: "wood_trunk_wall_rough_1k.png",
        uScale: 1,
        vScale: 1,
      }),
      specialRoof: slates([0.62, 0.6, 0.62]),
    });

    // Bauernviertel — Wood Trunk Wall walls, mossy slate roofs, for
    // both regular houses and barns alike (no separate barn texture was
    // specified).
    this.districtMaterials.set("farm", {
      houseWall: createPbrTextureSetMaterial(scene, {
        name: "mossy_brick",
        diffuseFile: "mossy_brick_diff_1k.jpg",
        normalFile: "mossy_brick_nor_gl_1k.png",
        roughnessFile: "mossy_brick_rough_1k.png",
        uScale: 1,
        vScale: 1,
      }),
      houseRoof: slates([0.88, 0.96, 0.8]),
    });
  }

  /** 0 = daytime (windows/lamps dark), 1 = full night (glowing) — called every frame from the day/night cycle. */
  setNightIntensity(intensity: number) {
    const c = Math.max(0, Math.min(1, intensity));
    this.nightGlowMaterials.forEach((m) => m.emissiveColor.set(c, c, c));
    // Lamplight behind the glass: warm, and not quite every bit as bright as a street lamp.
    this.litWindowMaterial.emissiveColor.set(LIT_WINDOW.r * c, LIT_WINDOW.g * c, LIT_WINDOW.b * c);
  }

  /** A ringed stone wall with four gates (N/E/S/W), following the terrain height under each segment. Gate angles (0/90/180/270) line up exactly with the two main avenues, so all four avenue arms run straight from a gate to the plaza. */
  private buildCityWall() {
    const merlons: Mesh[] = [];
    for (let i = 0; i < WALL_SEGMENTS; i++) {
      const angle = (i / WALL_SEGMENTS) * Math.PI * 2;
      const nearestGate = Math.round(angle / (Math.PI / 2)) * (Math.PI / 2);
      const gateDelta = Math.abs(((angle - nearestGate + Math.PI) % (Math.PI * 2)) - Math.PI);
      if (gateDelta < GATE_HALF_ANGLE) continue; // leave the gate gap open

      const segLength = ((2 * Math.PI * WALL_RADIUS) / WALL_SEGMENTS) * 1.08;
      const x = Math.sin(angle) * WALL_RADIUS;
      const z = Math.cos(angle) * WALL_RADIUS;
      const groundY = sampleTerrainHeight(x, z);

      const seg = createBox(`wall-${i}`, { width: segLength, depth: WALL_DEPTH, height: WALL_HEIGHT }, this.scene);
      // Sunk 2 below the ground so slopes never show a gap under it.
      seg.position = new Vector3(x, groundY + WALL_HEIGHT / 2 - 2, z);
      seg.rotation.y = angle;
      seg.checkCollisions = true;
      seg.material = this.wallMaterial;
      seg.receiveShadows = true;
      applyWorldScaledUV(seg, WALL_TEXTURE_TILE_SIZE);
      this.shadows?.addShadowCaster(seg);

      // Battlements along the outer edge of the walkway on top.
      const top = groundY - 2 + WALL_HEIGHT;
      const tangent = new Vector3(Math.cos(angle), 0, -Math.sin(angle));
      const outward = new Vector3(Math.sin(angle), 0, Math.cos(angle));
      for (let along = -segLength / 2 + MERLON_SPACING / 2; along < segLength / 2; along += MERLON_SPACING) {
        const at = new Vector3(x, top + MERLON_HEIGHT / 2, z).add(tangent.scale(along)).add(outward.scale(WALL_DEPTH / 2 - 0.4));
        merlons.push(this.merlon(`wall-merlon-${i}-${along.toFixed(1)}`, at, angle));
      }
    }
    // Either side of each gate, the wall from the gate tower to the first whole section: the sections next to the gap are left out
    // with it (they'd cross the opening), which left a strip a few metres wide open between tower and wall — a piece cut to fit closes it.
    const step = (Math.PI * 2) / WALL_SEGMENTS;
    const sectionHalf = (((2 * Math.PI * WALL_RADIUS) / WALL_SEGMENTS) * 1.08) / 2 / WALL_RADIUS; // a section's half-span, as an angle
    const firstKept = Math.ceil(GATE_HALF_ANGLE / step + 1e-6) * step; // the first section the gap leaves standing
    const from = GATE_HALF_ANGLE - 0.01; // inside the tower
    const to = firstKept - sectionHalf + 0.012; // a little into that section
    const fillers: Mesh[] = [];
    for (let gate = 0; gate < 4; gate++) {
      for (const side of [-1, 1]) {
        const mid = gate * (Math.PI / 2) + side * ((from + to) / 2);
        const length = 2 * WALL_RADIUS * Math.sin((to - from) / 2) + 0.4;
        const x = Math.sin(mid) * WALL_RADIUS;
        const z = Math.cos(mid) * WALL_RADIUS;
        const groundY = Math.min(sampleTerrainHeight(x, z), sampleTerrainHeight(Math.sin(mid - side * 0.02) * WALL_RADIUS, Math.cos(mid - side * 0.02) * WALL_RADIUS));
        const seg = createBox(`wall-gate-fill-${gate}-${side}`, { width: length, depth: WALL_DEPTH, height: WALL_HEIGHT }, this.scene);
        seg.position = new Vector3(x, groundY + WALL_HEIGHT / 2 - 2, z);
        seg.rotation.y = mid;
        seg.computeWorldMatrix(true);
        applyWorldScaledUV(seg, WALL_TEXTURE_TILE_SIZE);
        fillers.push(seg);
        const top = groundY - 2 + WALL_HEIGHT;
        const tangent = new Vector3(Math.cos(mid), 0, -Math.sin(mid));
        const outward = new Vector3(Math.sin(mid), 0, Math.cos(mid));
        for (let along = -length / 2 + MERLON_SPACING / 2; along < length / 2; along += MERLON_SPACING) {
          merlons.push(
            this.merlon(`wall-gate-merlon-${gate}-${side}-${along.toFixed(1)}`, new Vector3(x, top + MERLON_HEIGHT / 2, z).add(tangent.scale(along)).add(outward.scale(WALL_DEPTH / 2 - 0.4)), mid),
          );
        }
      }
    }
    this.mergeInto("wall-gate-fillers", fillers, this.wallMaterial, true);
    this.mergeInto("wall-battlements", merlons, this.wallMaterial, true);
    // A round tower either side of each gate.
    for (let gate = 0; gate < 4; gate++) {
      for (const side of [-1, 1]) {
        const angle = gate * (Math.PI / 2) + side * (GATE_HALF_ANGLE + 0.012);
        const x = Math.sin(angle) * WALL_RADIUS;
        const z = Math.cos(angle) * WALL_RADIUS;
        const tower = MeshBuilder.CreateCylinder(`gate-tower-${gate}-${side}`, { diameter: GATE_TOWER_RADIUS * 2, height: GATE_TOWER_HEIGHT, tessellation: 16 }, this.scene);
        tower.position = new Vector3(x, sampleTerrainHeight(x, z) + GATE_TOWER_HEIGHT / 2 - 2, z);
        tower.checkCollisions = true;
        tower.material = this.wallMaterial;
        tower.receiveShadows = true;
        applyWorldScaledUV(tower, WALL_TEXTURE_TILE_SIZE);
        this.shadows?.addShadowCaster(tower);
      }
    }
  }

  /**
   * The wall round the noble quarter (content/cities/kushtar/plan's ADEL): the castle's pale stone, battlements along its walk, a
   * gatehouse on each of the four main streets — a square tower either side of an open arch — and a tall round tower on each side
   * between the gates, its pointed roof over the houses round it.
   */
  private buildAdelWall() {
    const stone = this.castleStoneMaterial();
    const roof = this.districtMaterials.get("noble")?.luxuryRoof ?? this.thatchRoofMaterial;
    const walls: Mesh[] = [];
    const merlons: Mesh[] = [];
    const H = ADEL.wallHeight;
    const D = ADEL.wallDepth;
    const pt = (b: number, r: number) => ({ x: ADEL.x + Math.sin(b) * r, z: ADEL.z + Math.cos(b) * r });
    for (const [a0, a1] of ADEL_WALL) {
      const n = Math.max(1, Math.ceil(((a1 - a0) * ADEL.r) / 7));
      for (let i = 0; i < n; i++) {
        const b0 = a0 + ((a1 - a0) * i) / n;
        const b1 = a0 + ((a1 - a0) * (i + 1)) / n;
        const p0 = pt(b0, ADEL.r);
        const p1 = pt(b1, ADEL.r);
        const mid = { x: (p0.x + p1.x) / 2, z: (p0.z + p1.z) / 2 };
        const len = Math.hypot(p1.x - p0.x, p1.z - p0.z) + 0.25;
        const y = Math.min(sampleTerrainHeight(p0.x, p0.z), sampleTerrainHeight(p1.x, p1.z));
        const yaw = Math.atan2(p1.x - p0.x, p1.z - p0.z) + Math.PI / 2;
        const seg = createBox(`adel-wall-${b0.toFixed(3)}`, { width: len, height: H + 2, depth: D }, this.scene);
        seg.position.set(mid.x, y + H / 2 - 1, mid.z);
        seg.rotation.y = yaw;
        seg.computeWorldMatrix(true);
        applyWorldScaledUV(seg, WALL_TEXTURE_TILE_SIZE);
        walls.push(seg);
        const plinth = createBox(`adel-wall-plinth-${b0.toFixed(3)}`, { width: len, height: 1.6, depth: D + 0.8 }, this.scene);
        plinth.position.set(mid.x, y + 0.3, mid.z);
        plinth.rotation.y = yaw;
        plinth.computeWorldMatrix(true);
        applyWorldScaledUV(plinth, WALL_TEXTURE_TILE_SIZE);
        walls.push(plinth);
        // Merlons on both edges of the walk.
        for (const side of [-1, 1]) {
          for (let t = 0.5; t < len / 2.2; t++) {
            const f = (t * 2.2) / len - 0.5;
            const at = new Vector3(mid.x + (p1.x - p0.x) * f + Math.sin(yaw) * side * (D / 2 - 0.35), y + H + 0.6, mid.z + (p1.z - p0.z) * f + Math.cos(yaw) * side * (D / 2 - 0.35));
            merlons.push(this.merlon(`adel-merlon-${b0.toFixed(3)}-${side}-${t}`, at, yaw));
          }
        }
      }
    }
    // The gatehouses: a square tower either side of the opening, a stone arch between them over the street.
    for (const g of ADEL_GATES) {
      const y = sampleTerrainHeight(g.x, g.z);
      const tangent = g.bearing + Math.PI / 2;
      const GH = H + 5;
      for (const side of [-1, 1]) {
        const off = ADEL.gateHalf + 2.2;
        const x = g.x + Math.sin(tangent) * side * off;
        const z = g.z + Math.cos(tangent) * side * off;
        const tower = createBox(`adel-gate-tower-${g.bearing.toFixed(2)}-${side}`, { width: 4.6, height: GH + 2, depth: 6.4 }, this.scene);
        tower.position.set(x, y + GH / 2 - 1, z);
        tower.rotation.y = g.bearing + Math.PI / 2;
        tower.computeWorldMatrix(true);
        applyWorldScaledUV(tower, WALL_TEXTURE_TILE_SIZE);
        walls.push(tower);
        for (const [u, v] of [
          [-1.6, -2.8],
          [1.6, -2.8],
          [-1.6, 2.8],
          [1.6, 2.8],
          [0, -2.8],
          [0, 2.8],
        ]) {
          const c = Math.cos(g.bearing + Math.PI / 2);
          const s = Math.sin(g.bearing + Math.PI / 2);
          merlons.push(this.merlon(`adel-gate-merlon-${g.bearing.toFixed(2)}-${side}-${u}-${v}`, new Vector3(x + u * c + v * s, y + GH + 0.6, z - u * s + v * c), g.bearing));
        }
      }
      // The arch over the street.
      const lintel = createBox(`adel-gate-arch-${g.bearing.toFixed(2)}`, { width: ADEL.gateHalf * 2 + 0.4, height: 3.2, depth: 4 }, this.scene);
      lintel.position.set(g.x, y + 7.5 + 1.6, g.z);
      lintel.rotation.y = g.bearing; // (along the wall, tower to tower — not across it)
      lintel.computeWorldMatrix(true);
      applyWorldScaledUV(lintel, WALL_TEXTURE_TILE_SIZE);
      walls.push(lintel);
      for (let k = -2; k <= 2; k++) {
        const c = Math.cos(g.bearing);
        const s = Math.sin(g.bearing);
        merlons.push(this.merlon(`adel-gate-arch-merlon-${g.bearing.toFixed(2)}-${k}`, new Vector3(g.x + k * 2.4 * c, y + 11.7, g.z - k * 2.4 * s), g.bearing));
      }
    }
    this.mergeInto("adel-wall", walls, stone, true);
    this.mergeInto("adel-wall-battlements", merlons, stone, true);
    // The four towers, one on each side between the gates: round, tall, a ring of battlements and a pointed roof.
    const towers: Mesh[] = [];
    const roofs: Mesh[] = [];
    const TH = H + 12;
    for (const t of ADEL_TOWERS) {
      const y = sampleTerrainHeight(t.x, t.z);
      const r = ADEL.towerRadius;
      const body = MeshBuilder.CreateCylinder(`adel-tower-${t.bearing.toFixed(2)}`, { diameter: r * 2, height: TH + 2, tessellation: 20 }, this.scene);
      body.position.set(t.x, y + TH / 2 - 1, t.z);
      towers.push(body);
      const corbel = MeshBuilder.CreateCylinder(`adel-tower-corbel-${t.bearing.toFixed(2)}`, { diameter: r * 2 + 1.4, height: 1.2, tessellation: 20 }, this.scene);
      corbel.position.set(t.x, y + TH, t.z);
      towers.push(corbel);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        towers.push(this.merlon(`adel-tower-merlon-${t.bearing.toFixed(2)}-${i}`, new Vector3(t.x + Math.sin(a) * (r + 0.35), y + TH + 1.4, t.z + Math.cos(a) * (r + 0.35)), a));
      }
      for (let k = 0; k < 3; k++) {
        const slit = createBox(`adel-tower-slit-${t.bearing.toFixed(2)}-${k}`, { width: 0.4, height: 1.8, depth: 0.4 }, this.scene);
        const a = t.bearing + (k - 1) * 0.6;
        slit.position.set(t.x + Math.sin(a) * (r - 0.12), y + 6 + k * 5, t.z + Math.cos(a) * (r - 0.12));
        slit.rotation.y = a;
        slit.material = this.ironMaterial;
        slit.freezeWorldMatrix();
      }
      const cone = MeshBuilder.CreateCylinder(`adel-tower-roof-${t.bearing.toFixed(2)}`, { diameterTop: 0, diameterBottom: r * 2 + 1.2, height: 9, tessellation: 20 }, this.scene);
      cone.position.set(t.x, y + TH + 5.6, t.z);
      roofs.push(cone);
    }
    for (const m of towers) applyWorldScaledUV(m, WALL_TEXTURE_TILE_SIZE);
    this.mergeInto("adel-towers", towers, stone, true);
    this.mergeInto("adel-tower-roofs", roofs, roof, false);
  }

  /** The castle's pale dressed stone (the noble quarter's wall shares it). */
  private castleStoneMaterial(): Material {
    return (this.castleStone ??= (() => {
      const m = createPbrTextureSetMaterial(this.scene, { name: "stone_wall_05", diffuseFile: "stone_wall_05_diff_1k.jpg", normalFile: "stone_wall_05_nor_gl_1k.png", roughnessFile: "stone_wall_05_rough_1k.png", uScale: 1, vScale: 1 });
      (m as PBRMaterial).albedoColor = new Color3(1.05, 1.0, 0.9);
      return m;
    })());
  }

  /** One stone block of the battlements, `at` its centre, turned to the wall at `angle`. */
  private merlon(name: string, at: Vector3, angle: number): Mesh {
    const m = createBox(name, { width: 1.5, height: MERLON_HEIGHT, depth: 0.8 }, this.scene);
    m.position = at;
    m.rotation.y = angle;
    applyWorldScaledUV(m, WALL_TEXTURE_TILE_SIZE);
    return m;
  }

  /** Merges static parts into one mesh (one draw) with `material`. */
  private mergeInto(name: string, parts: Mesh[], material: Material, solid: boolean): Mesh | null {
    if (parts.length === 0) return null;
    for (const p of parts) {
      p.computeWorldMatrix(true);
      p.setParent(null);
      p.bakeCurrentTransformIntoVertices();
    }
    const merged = parts.length === 1 ? parts[0] : Mesh.MergeMeshes(parts, true, true, undefined, false, false);
    if (!merged) return null;
    merged.name = name;
    merged.material = material;
    merged.checkCollisions = solid;
    merged.receiveShadows = true;
    merged.freezeWorldMatrix();
    this.shadows?.addShadowCaster(merged);
    return merged;
  }

  /**
   * A gatehouse in each of the four gaps in the wall: stone walls from the
   * towers in to an arched opening as wide as the avenue and its
   * sidewalks, a lintel above it with battlements, a raised iron
   * portcullis showing its spikes under the arch, and two heavy
   * iron-banded doors standing open against the inside of the wall.
   */
  private buildGatehouses() {
    const halfGap = Math.sin(GATE_HALF_ANGLE) * WALL_RADIUS; // the gap's half-width, tower to tower
    const w = GATE_OPENING_HALF_WIDTH;
    const h = GATE_OPENING_HEIGHT;
    const depth = WALL_DEPTH + 0.8;
    for (let gate = 0; gate < 4; gate++) {
      const angle = gate * (Math.PI / 2);
      const x = Math.sin(angle) * WALL_RADIUS;
      const z = Math.cos(angle) * WALL_RADIUS;
      const groundY = sampleTerrainHeight(x, z);
      // Local frame: +x along the wall, +z outward, y up from the ground at the gate.
      const frame = new TransformNode(`gatehouse-${gate}`, this.scene);
      frame.position.set(x, groundY, z);
      frame.rotation.y = angle;
      const stone: Mesh[] = [];
      const wood: Mesh[] = [];
      const iron: Mesh[] = [];
      const box = (list: Mesh[], name: string, width: number, height: number, d: number, px: number, py: number, pz: number, parent: TransformNode = frame) => {
        const b = createBox(`gate-${gate}-${name}`, { width, height, depth: d }, this.scene);
        b.parent = parent;
        b.position.set(px, py, pz);
        list.push(b);
        return b;
      };
      const wallTop = WALL_HEIGHT - 2;
      // The walls either side of the opening, reaching into the towers.
      const fillWidth = halfGap + 1.5 - w;
      for (const side of [-1, 1]) box(stone, `fill-${side}`, fillWidth, WALL_HEIGHT, depth, side * (w + fillWidth / 2), wallTop - WALL_HEIGHT / 2, 0);
      // The lintel over the opening, and a darker beam along its underside.
      box(stone, "lintel", w * 2 + 0.4, wallTop - h, depth, 0, h + (wallTop - h) / 2, 0);
      box(wood, "beam", w * 2, 0.7, depth + 0.3, 0, h + 0.35, 0);
      // Battlements along the gatehouse top, front and back.
      for (let along = -halfGap + MERLON_SPACING / 2; along < halfGap; along += MERLON_SPACING) {
        for (const face of [-1, 1]) box(stone, `merlon-${along.toFixed(1)}-${face}`, 1.5, MERLON_HEIGHT, 0.8, along, wallTop + MERLON_HEIGHT / 2, face * (depth / 2 - 0.4));
      }
      // The portcullis, raised: its lower bars and spikes hang just below the lintel.
      for (let bx = -w + 0.6; bx <= w - 0.6; bx += 1.1) box(iron, `bar-${bx.toFixed(1)}`, 0.16, 1.9, 0.16, bx, h - 0.95 + 0.7, depth / 2 - 0.5);
      box(iron, "crossbar", w * 2 - 0.6, 0.18, 0.2, 0, h - 0.2, depth / 2 - 0.5);
      // Two doors, swung open against the inside face of the wall.
      for (const side of [-1, 1]) {
        const hinge = new TransformNode(`gate-${gate}-hinge-${side}`, this.scene);
        hinge.parent = frame;
        hinge.position.set(side * w, 0, -depth / 2 - 0.3);
        hinge.rotation.y = side * -GATE_DOOR_OPEN_ANGLE; // closed, each leaf reaches to the centre; open, it folds back along the wall
        const leafW = w;
        const leafH = h - 0.3;
        box(wood, `door-${side}`, leafW, leafH, 0.45, -side * (leafW / 2), leafH / 2, 0, hinge);
        for (const y of [0.18, 0.5, 0.82]) box(iron, `band-${side}-${y}`, leafW - 0.2, 0.28, 0.55, -side * (leafW / 2), leafH * y, 0, hinge);
        // Big iron studs where the halves meet.
        box(iron, `ring-${side}`, 0.5, 0.5, 0.6, -side * (leafW - 1.2), leafH * 0.45, 0, hinge);
      }
      for (const p of [...stone, ...wood, ...iron]) p.computeWorldMatrix(true);
      stone.forEach((p) => applyWorldScaledUV(p, WALL_TEXTURE_TILE_SIZE));
      this.mergeInto(`gatehouse-${gate}-stone`, stone, this.wallMaterial, true);
      this.mergeInto(`gatehouse-${gate}-wood`, wood, this.gateWoodMaterial, false);
      this.mergeInto(`gatehouse-${gate}-iron`, iron, this.ironMaterial, false);
      frame.getChildren().forEach((c) => c.dispose());
      frame.dispose();
    }
  }

  private buildLamp(x: number, z: number, id: string) {
    const groundY = sampleTerrainHeight(x, z);
    const pole = MeshBuilder.CreateCylinder(`lamp-pole-${id}`, { height: 3.2, diameter: 0.12 }, this.scene);
    pole.position = new Vector3(x, groundY + 1.6, z);
    pole.material = this.lampPoleMaterial;
    this.shadows?.addShadowCaster(pole);

    // 12 segments, not the default 32 (2,400 vertices for a 40 cm bulb) — the same round look at any distance you can see it from.
    const head = MeshBuilder.CreateSphere(`lamp-head-${id}`, { diameter: 0.4, segments: 12 }, this.scene);
    head.position = new Vector3(x, groundY + 3.3, z);
    head.material = this.lampHeadMaterial(); // shared: every lamp glows the same, so they merge into one draw (see GameEngine.mergeStaticMeshes)
  }

  private lampHeadMat: LitMaterial | null = null;

  private lampHeadMaterial(): LitMaterial {
    if (this.lampHeadMat) return this.lampHeadMat;
    const headMat = new LitMaterial("lampHeadMat", this.scene);
    headMat.diffuseColor = new Color3(0.95, 0.88, 0.7);
    headMat.emissiveColor = Color3.Black(); // brightened at night by setNightIntensity()
    headMat.specularColor = Color3.Black();
    this.nightGlowMaterials.push(headMat);
    this.lampHeadMat = headMat;
    return headMat;
  }

  /**
   * A wooden post + signboard, the shared structure behind both the
   * district entry signs (Ortsschilder) and the city gate sign
   * (Stadtschild) — see buildDistrictSigns/buildCityGateSign below.
   * `bearingRad` orients the board to face along that bearing (the same
   * sin/cos convention every other radial placement in this file uses,
   * e.g. buildCityWall's own wall-segment rotation) — readable by
   * someone walking along that line. backFaceCulling is left off on the
   * board's material on purpose: which way a plane's front face ends up
   * actually pointing (toward incoming or outgoing travelers) isn't
   * something I can verify without seeing it rendered, so this
   * guarantees the sign reads correctly from both directions of travel
   * regardless of which way that turned out — the same safety-valve
   * approach SkyBuilder's own cloud plane already uses for the same
   * reason.
   */
  private buildSignpost(x: number, z: number, bearingRad: number, title: string, subtitle: string | null, scale = 1) {
    const groundY = sampleTerrainHeight(x, z);
    const postHeight = 2.4 * scale;

    const post = MeshBuilder.CreateCylinder(`signpost-${title}-${x.toFixed(0)}-${z.toFixed(0)}`, { height: postHeight, diameter: 0.14 * scale }, this.scene);
    post.position = new Vector3(x, groundY + postHeight / 2, z);
    post.material = this.foundationMaterial; // reuses the same stone-grey used for chimneys/foundations elsewhere
    this.shadows?.addShadowCaster(post);

    // The board sits above the post's own top, like a sign mounted on a
    // pole, rather than partway down it — its bottom edge starts just
    // above the post's top and it extends upward from there.
    const boardWidth = 2.2 * scale;
    const boardHeight = 1.1 * scale;
    const boardY = groundY + postHeight + boardHeight / 2; // right on the post's tip

    const boardMat = new LitMaterial(`signboardMat-${title}-${x.toFixed(0)}-${z.toFixed(0)}`, this.scene);
    boardMat.diffuseTexture = createSignTexture(this.scene, title, subtitle);
    boardMat.specularColor = Color3.Black();
    // Normal culling, on two separate back-to-back planes rather than one
    // plane with culling disabled — a single plane's back face shows its
    // texture mirrored ("spiegelverkehrt"); two planes each show their
    // own correctly-oriented front.
    boardMat.backFaceCulling = true;

    const front = MeshBuilder.CreatePlane(`signboard-front-${title}-${x.toFixed(0)}-${z.toFixed(0)}`, { width: boardWidth, height: boardHeight }, this.scene);
    front.position = new Vector3(x, boardY, z);
    front.rotation.y = bearingRad;
    front.material = boardMat;
    this.shadows?.addShadowCaster(front);

    const back = MeshBuilder.CreatePlane(`signboard-back-${title}-${x.toFixed(0)}-${z.toFixed(0)}`, { width: boardWidth, height: boardHeight }, this.scene);
    back.position = new Vector3(x, boardY, z);
    back.rotation.y = bearingRad + Math.PI;
    back.material = boardMat;
    this.shadows?.addShadowCaster(back);
  }

  /**
   * Ortsschilder — one per outer Bezirk, placed where each of the four
   * main avenue arms crosses out of the Adelsviertel ring (just past
   * ADEL_RING_OUTER_RADIUS), offset a couple of units to the side of the
   * avenue's own centerline so the post doesn't stand in the middle of
   * the road. Each sign's district name comes from nearestDistrict() at
   * that exact point rather than being hand-assigned per bearing — the
   * north arm (bearing 0) sits almost exactly equidistant between
   * Handelsviertel (60°) and Bauernviertel (300°), a near-tie
   * nearestDistrict() already resolves deterministically (strict `<`
   * favors whichever district is checked first — Handelsviertel, given
   * OUTER_DISTRICTS' own order in Districts.ts), so this doesn't need
   * its own special-case for that.
   */
  private buildDistrictSigns() {
    // Where each main street, coming in from its gate, reaches the noble quarter round the castle: the quarter it's leaving named there.
    for (const street of KUSHTAR_STREETS.filter((st) => st.main)) {
      const pts = street.pts;
      const k = pts.findIndex((p) => kushtarQuarter(p.x, p.z) === "noble");
      if (k < 2) continue;
      const p = pts[k - 1];
      const q = pts[k - 2];
      const bearing = Math.atan2(p.x - q.x, p.z - q.z);
      const district = DISTRICTS.find((d) => d.id === kushtarQuarter(q.x, q.z)) ?? nearestDistrict(q.x, q.z);
      const off = street.width / 2 + 1.4;
      const x = p.x + Math.cos(bearing) * off;
      const z = p.z - Math.sin(bearing) * off;
      if (inKushtarHouse(x, z, 0.6)) continue;
      this.buildSignpost(x, z, bearing, district.name, "Bezirk von Kushtar", 1.3);
    }
  }

  /** Lamps along the main streets, either side by turns, and round the plaza's edge. */
  private buildStreetLamps() {
    let id = 0;
    for (const street of KUSHTAR_STREETS.filter((st) => st.main || st.id.startsWith("spoke-"))) {
      let along = 0;
      let side = 1;
      const spacing = street.main ? 19 : 30;
      for (let i = 1; i < street.pts.length; i++) {
        const a = street.pts[i - 1];
        const b = street.pts[i];
        const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        along += len;
        if (along < spacing) continue;
        along = 0;
        side = -side;
        const off = street.width / 2 + 0.7;
        const x = b.x - ((b.z - a.z) / len) * off * side;
        const z = b.z + ((b.x - a.x) / len) * off * side;
        if (plazaDepth(x, z) > -2 || inKushtarHouse(x, z, 0.5) || kushtarStreetRoom(x, z) < 0.3 || Math.hypot(x, z) > RING_ROAD_RADIUS - 6) continue;
        this.buildLamp(x, z, `street-${id++}`);
      }
    }
    // (Round the plaza, just inside its edge — none before the castle's gate, where the knighting is held.)
    for (let a = 0; a < Math.PI * 2; a += 0.05) {
      for (const d of PLAZA_DISCS) {
        const x = d.x + Math.sin(a) * (d.r - 1.5);
        const z = d.z + Math.cos(a) * (d.r - 1.5);
        if (plazaDepth(x, z) > 2.5 || plazaDepth(x, z) < 0.5) continue;
        if (Math.abs(x - CASTLE.x) < 26 && z < CASTLE.z - CASTLE.halfZ && z > -36) continue;
        if (kushtarStreetRoom(x, z) < 0.5 || inKushtarHouse(x, z, 0.5)) continue;
        if ((Math.round(a / 0.05) * 7 + Math.round(d.r)) % 9 !== 0) continue;
        this.buildLamp(x, z, `plaza-${id++}`);
      }
    }
  }

  /**
   * Stadtschild — a single, larger sign just outside the city wall at
   * the north gate (bearing 0), the same gate the ceremonial avenue
   * toward the palace runs through. "Just one" per the request (not one
   * per gate), so the north gate specifically, as the most prominent of
   * the four.
   */
  private buildCityGateSign() {
    const material = new LitMaterial("kushtar-gate-sign", this.scene);
    material.diffuseTexture = createGateSignTexture(this.scene, "Kushtar", "Heimat der Königsfamilie Za");
    material.specularColor = Color3.Black();
    material.emissiveColor = new Color3(0.14, 0.12, 0.09); // still readable at night
    const face = (WALL_DEPTH + 0.8) / 2;
    const wood: Mesh[] = [];
    for (let gate = 0; gate < 4; gate++) {
      const angle = gate * (Math.PI / 2);
      const out = { x: Math.sin(angle), z: Math.cos(angle) };
      const groundY = sampleTerrainHeight(out.x * WALL_RADIUS, out.z * WALL_RADIUS);
      // A great board on the gatehouse over the opening, facing the road — and a smaller one inside, facing the avenue.
      for (const [side, width] of [
        [1, GATE_OPENING_HALF_WIDTH * 2 - 1],
        [-1, GATE_OPENING_HALF_WIDTH * 1.2],
      ] as const) {
        const height = width / 4;
        const r = WALL_RADIUS + side * (face + 0.3);
        const cy = groundY + GATE_OPENING_HEIGHT + 1.4 + height / 2;
        const backing = createBox(`kushtar-sign-${gate}-${side}`, { width: width + 0.8, height: height + 0.8, depth: 0.5 }, this.scene);
        backing.position.set(out.x * r, cy, out.z * r);
        backing.rotation.y = angle;
        wood.push(backing);
        const plane = MeshBuilder.CreatePlane(`kushtar-sign-face-${gate}-${side}`, { width, height }, this.scene);
        const pr = r + side * 0.27;
        plane.position.set(out.x * pr, cy, out.z * pr);
        plane.rotation.y = angle + (side === 1 ? Math.PI : 0);
        plane.material = material;
        plane.isPickable = false;
        plane.freezeWorldMatrix();
      }
    }
    this.mergeInto("kushtar-gate-signs", wood, this.gateWoodMaterial, false);
  }

  /**
   * The bridges over the moat (content/world/geography) before each of the
   * four gates: a stone deck on two piers standing in the water, a
   * parapet along each side, paved on top like the avenue it carries.
   */
  private buildMoatBridges() {
    const stone: Mesh[] = [];
    const paving: Mesh[] = [];
    const parapets: Mesh[] = [];
    const from = MOAT_INNER - 5;
    const to = MOAT_OUTER + 5;
    const len = to - from;
    const mid = (from + to) / 2;
    const w = MOAT_BRIDGE_HALF_WIDTH * 2;
    for (let gate = 0; gate < 4; gate++) {
      const angle = gate * (Math.PI / 2);
      const out = { x: Math.sin(angle), z: Math.cos(angle) };
      const at = (r: number, y: number) => new Vector3(out.x * r, y, out.z * r);
      const box = (list: Mesh[], name: string, width: number, height: number, depth: number, p: Vector3, along = 0) => {
        const b = createBox(`bridge-${gate}-${name}`, { width, height, depth }, this.scene);
        b.position = p.add(new Vector3(Math.cos(angle), 0, -Math.sin(angle)).scale(along));
        b.rotation.y = angle;
        b.computeWorldMatrix(true);
        list.push(b);
        return b;
      };
      box(stone, "deck", w, 1.1, len, at(mid, MOAT_BRIDGE_TOP - 0.6));
      box(paving, "paving", w - 1.6, 0.06, len, at(mid, MOAT_BRIDGE_TOP + 0.01));
      for (const side of [-1, 1]) {
        box(parapets, `parapet-${side}`, 0.7, 1.2, len, at(mid, MOAT_BRIDGE_TOP + 0.6), side * (MOAT_BRIDGE_HALF_WIDTH - 0.35));
        for (const r of [from + 1, to - 1]) box(stone, `post-${side}-${r}`, 1.1, 1.8, 1.1, at(r, MOAT_BRIDGE_TOP + 0.9), side * (MOAT_BRIDGE_HALF_WIDTH - 0.35));
      }
      // Two piers down into the water, a cutwater on each.
      for (const r of [MOAT_INNER + 7, MOAT_OUTER - 7]) box(stone, `pier-${r}`, w - 2, MOAT_DEPTH + 2, 2.6, at(r, MOAT_LEVEL - MOAT_DEPTH - 0.5 + (MOAT_DEPTH + 2) / 2 - 1));
    }
    stone.forEach((p) => applyWorldScaledUV(p, WALL_TEXTURE_TILE_SIZE));
    parapets.forEach((p) => applyWorldScaledUV(p, WALL_TEXTURE_TILE_SIZE));
    paving.forEach((p) => applyWorldScaledUV(p, PAVEMENT_TEXTURE_TILE_SIZE));
    this.mergeInto("moat-bridges", stone, this.wallMaterial, false);
    this.mergeInto("moat-bridge-parapets", parapets, this.wallMaterial, true);
    this.mergeInto("moat-bridge-paving", paving, this.pavementMaterial, false);
  }

  /**
   * The two triangular "gable end" wall sections that close off a pitched
   * roof at each end of the ridge — without these, the two roof slopes
   * meet at the ridge line but leave the triangular wedge underneath them
   * completely open, which is exactly the "you can see into the roof from
   * the side" gap that was reported. Built from raw vertex data (a single
   * 3-vertex triangle, not a primitive) since Babylon doesn't have a bare
   * triangle builder. Uses the WALL material, not the roof material — a
   * gable end is architecturally a triangular extension of the wall, not
   * part of the roof canopy — and spans the wall's actual width (not the
   * roof's overhang-extended width, which sticks out past the wall on
   * purpose).
   */
  private gableEndCapParts(width: number, depth: number, peakHeight: number, baseHeight: number, material: Material, namePrefix: string): Mesh[] {
    const halfWidth = width / 2;
    const makeTriangle = (z: number, name: string) => {
      const mesh = new Mesh(name, this.scene);
      const positions = [-halfWidth, baseHeight, 0, halfWidth, baseHeight, 0, 0, baseHeight + peakHeight, 0];
      const indices = [0, 1, 2];
      const normals: number[] = [];
      VertexData.ComputeNormals(positions, indices, normals);
      // A simple triangular UV mapping — this mesh is never merged with
      // anything unless every other part also has UVs (MergeMeshes
      // requires an identical attribute set across all source meshes,
      // confirmed directly from the actual runtime error this was
      // missing caused), and every box/cylinder part gets UVs
      // automatically from MeshBuilder, so this needs them too even
      // though nothing here currently varies the texture by UV position.
      const uvs = [0, 0, 1, 0, 0.5, 1];
      const vertexData = new VertexData();
      vertexData.positions = positions;
      vertexData.indices = indices;
      vertexData.normals = normals;
      vertexData.uvs = uvs;
      vertexData.applyToMesh(mesh);
      mesh.position.z = z;
      mesh.material = material;
      return mesh;
    };
    return [makeTriangle(depth / 2, `${namePrefix}-gableFront`), makeTriangle(-depth / 2, `${namePrefix}-gableBack`)];
  }

  /**
   * A pitched gable roof — two angled slabs meeting at a ridge line
   * running along the building's depth — instead of a cone/pyramid.
   * This is the classic peaked-cottage silhouette (Skyrim-style village
   * houses, workshops, shallow-pitched shops all use this), built from
   * two simple rotated boxes rather than a single roof primitive, which
   * is what actually makes it read as a real roof with eaves and a ridge
   * instead of a tent shape. `overhang` extends the roof slightly past
   * the walls on every side, the way an actual roof overhangs its walls.
   * `wallMaterial` is used for the gable end caps this now also builds —
   * see gableEndCapParts.
   */
  private gableRoofParts(width: number, depth: number, peakHeight: number, overhang: number, baseHeight: number, material: Material, wallMaterial: Material, namePrefix: string): Mesh[] {
    const halfWidth = width / 2 + overhang;
    const slopeLength = Math.sqrt(halfWidth * halfWidth + peakHeight * peakHeight);
    const angle = Math.atan2(peakHeight, halfWidth);
    const thickness = 0.12;
    const roofDepth = depth + overhang * 2;

    const left = createBox(`${namePrefix}-roofL`, { width: slopeLength, height: thickness, depth: roofDepth }, this.scene);
    left.rotation.z = angle;
    left.position.x = -halfWidth / 2;
    left.position.y = baseHeight + peakHeight / 2;
    left.material = material;

    const right = createBox(`${namePrefix}-roofR`, { width: slopeLength, height: thickness, depth: roofDepth }, this.scene);
    right.rotation.z = -angle;
    right.position.x = halfWidth / 2;
    right.position.y = baseHeight + peakHeight / 2;
    right.material = material;

    return [left, right, ...this.gableEndCapParts(width, depth, peakHeight, baseHeight, wallMaterial, namePrefix)];
  }

  /** A short stone foundation slab, slightly wider than the walls it sits under — the "raised on a stone base" look real timber/plaster buildings have. */
  private foundationPart(width: number, depth: number, height: number, namePrefix: string): Mesh {
    const f = createBox(`${namePrefix}-foundation`, { width: width + 0.3, depth: depth + 0.3, height }, this.scene);
    f.position.y = height / 2;
    f.material = this.foundationMaterial;
    return f;
  }

  /** A plank door set into the wall face, plus one low step in front of it. */
  private doorParts(_wallWidth: number, wallDepth: number, doorHeight: number, namePrefix: string): Mesh[] {
    const doorWidth = 0.9;
    const door = createBox(`${namePrefix}-door`, { width: doorWidth, height: doorHeight, depth: 0.08 }, this.scene);
    door.position.set(0, doorHeight / 2, wallDepth / 2 + 0.02);
    door.material = this.doorMaterial;

    const step = createBox(`${namePrefix}-step`, { width: doorWidth + 0.4, height: 0.15, depth: 0.5 }, this.scene);
    step.position.set(0, 0.075, wallDepth / 2 + 0.25);
    step.material = this.foundationMaterial;

    // A timber frame round it: two posts and a lintel standing proud of the wall.
    const frame: Mesh[] = [];
    for (const side of [-1, 1]) {
      const post = createBox(`${namePrefix}-doorpost-${side}`, { width: 0.14, height: doorHeight + 0.1, depth: 0.16 }, this.scene);
      post.position.set(side * (doorWidth / 2 + 0.07), (doorHeight + 0.1) / 2, wallDepth / 2 + 0.06);
      post.material = this.detailWoodMaterial;
      frame.push(post);
    }
    const lintel = createBox(`${namePrefix}-doorlintel`, { width: doorWidth + 0.46, height: 0.16, depth: 0.2 }, this.scene);
    lintel.position.set(0, doorHeight + 0.13, wallDepth / 2 + 0.07);
    lintel.material = this.detailWoodMaterial;
    frame.push(lintel);

    return [door, step, ...frame];
  }

  /** A small stone chimney rising from the roof, offset toward one corner rather than dead-center — that off-center placement is most of what reads as "a real chimney" rather than a decorative spike. */
  private chimneyPart(width: number, depth: number, wallHeight: number, roofPeak: number, namePrefix: string): Mesh {
    const chimney = createBox(`${namePrefix}-chimney`, { width: 0.45, depth: 0.45, height: roofPeak + 1.1 }, this.scene);
    chimney.position.set(width * 0.28, wallHeight + (roofPeak + 1.1) / 2 - 0.3, depth * 0.22);
    chimney.material = this.foundationMaterial;
    return chimney;
  }

  private townMaterialSets = new Map<TownStyle, { wall: Material; roof: Material }>();

  /**
   * Each of the other towns' own house look — the textures the city
   * already has, tinted (PBR albedo multiplies in linear light, so the
   * factors are roughly the wanted colour ratio to the power 2.2):
   * Blazeberg terracotta brick under red tiles, Dankonia white plaster
   * under green-grey slate, Ganjagrad cool grey stone under blue slate,
   * Blazington dark timber under dark roofs. Made when first needed.
   */
  private townMaterials(style: TownStyle): { wall: Material; roof: Material } {
    const existing = this.townMaterialSets.get(style);
    if (existing) return existing;
    const set = (name: string, diff: string, nor: string | undefined, rough: string | undefined, tint: [number, number, number]) => {
      const m = createPbrTextureSetMaterial(this.scene, { name, diffuseFile: diff, normalFile: nor, roughnessFile: rough, uScale: 1, vScale: 1 });
      (m as PBRMaterial).albedoColor = new Color3(...tint);
      return m;
    };
    const looks: Record<TownStyle, () => { wall: Material; roof: Material }> = {
      blazeberg: () => ({
        wall: set("dark_brick_wall", "dark_brick_wall_diff_1k.jpg", "dark_brick_wall_nor_gl_1k.png", "dark_brick_wall_rough_1k.png", [1.9, 1.0, 0.85]), // (was 4.5/2.2/1.8: the mortar went over white and glowed orange)
        roof: set("roof_tiles_14", "roof_tiles_14_diff_1k.jpg", undefined, "roof_tiles_14_rough_1k.jpg", [2.4, 0.95, 0.85]), // (was 3.4/0.8/0.7: a red that stood out of the haze)
      }),
      dankonia: () => ({
        wall: set("stone_tile_wall", "stone_tile_wall_diff_1k.jpg", "stone_tile_wall_nor_gl_1k.png", "stone_tile_wall_rough_1k.png", [1.6, 1.6, 1.52]), // (was 1.93/1.93/1.84: white plaster brighter than real)
        roof: set("roof_slates_03", "roof_slates_03_diff_1k.jpg", "roof_slates_03_nor_gl_1k.png", "roof_slates_03_rough_1k.png", [0.7, 1.23, 0.89]),
      }),
      ganjagrad: () => ({
        wall: set("medieval_blocks_03", "medieval_blocks_03_diff_1k.jpg", "medieval_blocks_03_nor_gl_1k.png", "medieval_blocks_03_rough_1k.png", [1.18, 1.63, 2.77]),
        roof: set("roof_slates_03", "roof_slates_03_diff_1k.jpg", "roof_slates_03_nor_gl_1k.png", "roof_slates_03_rough_1k.png", [2.5, 2.65, 2.95]), // slates under snow (the snow town)
      }),
      // The hamlets' three looks (see content/cities/towns HAMLET_STYLES).
      roughWood: () => ({
        wall: set("rough_wood", "rough_wood_diff_1k.jpg", "rough_wood_nor_gl_1k.png", "rough_wood_rough_1k.jpg", [1.05, 1, 0.95]),
        roof: set("reed_roof_04", "reed_roof_04_diff_1k.jpg", "reed_roof_04_nor_gl_1k.png", "reed_roof_04_rough_1k.jpg", [1, 0.95, 0.85]),
      }),
      wornPlanks: () => ({
        wall: set("worn_planks", "worn_planks_diff_1k.jpg", "worn_planks_nor_gl_1k.png", undefined, [1, 0.97, 0.92]),
        roof: set("grey_roof_01", "grey_roof_01_diff_1k.jpg", "grey_roof_01_nor_gl_1k.png", "grey_roof_01_rough_1k.jpg", [0.5, 0.52, 0.6]),
      }),
      beamWall: () => ({
        wall: set("beam_wall_01", "beam_wall_01_diff_1k.jpg", "beam_wall_01_nor_gl_1k.png", "beam_wall_01_rough_1k.jpg", [1, 0.98, 0.94]),
        roof: set("roof_tiles_14", "roof_tiles_14_diff_1k.jpg", undefined, "roof_tiles_14_rough_1k.jpg", [2.6, 0.9, 0.75]),
      }),
      blazington: () => ({
        wall: set("planks_brown_10", "planks_brown_10_diff_1k.jpg", "planks_brown_10_nor_gl_1k.png", "planks_brown_10_rough_1k.jpg", [0.35, 0.25, 0.24]),
        roof: set("grey_roof_01", "grey_roof_01_diff_1k.jpg", "grey_roof_01_nor_gl_1k.png", "grey_roof_01_rough_1k.jpg", [0.32, 0.35, 0.47]),
      }),
    };
    const made = looks[style]();
    this.townMaterialSets.set(style, made);
    return made;
  }

  /**
   * A building's parts dressed before they're merged: every window (a pane of glassMaterial or litWindowMaterial) given a painted
   * frame round it and a cross of glazing bars over it — a real window, not a board — and every door a brass knob on both faces.
   * Each read off the part as it stands (its size and which way it faces); the new bits go in with it.
   */
  private dressed(parts: Mesh[]): Mesh[] {
    // (Not on a phone: six more pieces to every window of every house was more geometry than an iPhone 11 had memory for — its panes
    // stay glass, its doors keep their knobs.)
    const frames = QUALITY.name === "high";
    const extra: Mesh[] = [];
    for (const part of parts) {
      const mat = part.material;
      const isWindow = mat === this.glassMaterial || mat === this.litWindowMaterial;
      const isDoor = !isWindow && /door/i.test(part.name) && !/loft|step|frame|knob/i.test(part.name);
      if (!isWindow && !isDoor) continue;
      const e = part.getBoundingInfo().boundingBox.extendSize;
      // (Facing along its thin side: across X or Z of its own box.)
      const alongX = e.z <= e.x;
      const halfW = alongX ? e.x : e.z;
      const halfH = e.y;
      const thin = alongX ? e.z : e.x;
      if (halfW < 0.15 || halfH < 0.15) continue;
      part.computeWorldMatrix(true);
      const m = part.getWorldMatrix();
      const at = (u: number, v: number, w: number, h: number, depth: number, name: string, material: Material) => {
        const b = createBox(`${part.name}-${name}`, { width: alongX ? w : depth, height: h, depth: alongX ? depth : w }, this.scene);
        b.position = Vector3.TransformCoordinates(alongX ? new Vector3(u, v, 0) : new Vector3(0, v, u), m);
        b.rotationQuaternion = part.rotationQuaternion?.clone() ?? null;
        if (!b.rotationQuaternion) b.rotation.copyFrom(part.rotation);
        b.material = material;
        extra.push(b);
      };
      if (isWindow) {
        if (!frames) continue;
        const f = Math.min(0.09, halfW * 0.16); // the frame's width
        const depth = thin * 2 + 0.06; // (standing proud of the glass on both faces)
        at(0, halfH - f / 2, halfW * 2 + f, f, depth, "frame-top", this.windowFrameMaterial);
        at(0, -halfH + f / 2, halfW * 2 + f, f, depth + 0.04, "frame-sill", this.windowFrameMaterial);
        at(halfW - f / 2, 0, f, halfH * 2, depth, "frame-r", this.windowFrameMaterial);
        at(-halfW + f / 2, 0, f, halfH * 2, depth, "frame-l", this.windowFrameMaterial);
        at(0, 0, f * 0.55, halfH * 2, depth - 0.02, "bar-v", this.windowFrameMaterial);
        at(0, 0, halfW * 2, f * 0.55, depth - 0.02, "bar-h", this.windowFrameMaterial);
      } else {
        // The knob: at a hand's height, toward the door's edge — through the door, showing on both faces.
        const k = Math.min(0.1, halfW * 0.14);
        at(halfW * 0.72, -halfH + Math.min(1.05, halfH * 1.05), k, k, thin * 2 + 0.14, "knob", this.knobMaterial);
        at(halfW * 0.72, -halfH + Math.min(1.05, halfH * 1.05), k * 1.8, k * 2.6, thin * 2 + 0.03, "knob-plate", this.knobMaterial);
      }
    }
    return extra.length ? [...parts, ...extra] : parts;
  }

  /** Whether this window has a light on at night: about two in five, the same ones every time. */
  private windowMaterialFor(name: string, unlit: Material): Material {
    const h = hashString(name);
    return seedFor(h * 0.013, h * 0.007) < LIT_WINDOW_SHARE ? this.litWindowMaterial : unlit;
  }

  /** A pair of window shutters flanking a wall-mounted panel — the recognizable "small cottage window" silhouette even without an actual glazed opening cut into the wall. */
  private shutterParts(wallWidth: number, wallDepth: number, sillHeight: number, namePrefix: string, side: 1 | -1, scale = 1): Mesh[] {
    const x = side * wallWidth * 0.3;
    const size = 0.55 * scale;
    const panel = createBox(`${namePrefix}-windowpanel-${side}`, { width: size, height: size, depth: 0.05 }, this.scene);
    panel.position.set(x, sillHeight, wallDepth / 2 + 0.03);
    panel.material = this.windowMaterialFor(panel.name, this.glassMaterial);
    const sill = createBox(`${namePrefix}-windowsill-${side}`, { width: size + 0.22, height: 0.08, depth: 0.16 }, this.scene);
    sill.position.set(x, sillHeight - size / 2 - 0.04, wallDepth / 2 + 0.08);
    sill.material = this.detailStoneMaterial;
    return [panel, sill];
  }

  /**
   * The apartment-style window grid main-avenue row-houses get, on top
   * of whatever their own archetype (shop/village) already builds —
   * multiple small window panels across the front face, in rows (read
   * as floors) and columns, skipping the ground-floor center position
   * where the door (and, for shops, the sign above it) already sits;
   * plus two vertical columns of stacked windows on each side face.
   * Reuses shutterMaterial (the same small-window-panel look
   * shutterParts already uses elsewhere) rather than a new material —
   * these read as the same kind of window, just many more of them.
   */
  /**
   * A small wood-textured window panel on each of a building's four
   * flat sides (front/back/left/right) — "every building [should] have
   * windows on every side," not just the front the way shutterParts and
   * the shop's own display window already did. Skipped for "hut"
   * (round, no flat side faces to put a window on) and for avenue row-
   * houses (buildApartmentWindows already covers front + both sides
   * far more extensively than a single panel per face would add).
   */
  /**
   * Side and back windows only — for buildings with their own front. The
   * front window is thrown away, not just left out: left out, it was never
   * merged into the building and stayed floating at the world origin
   * (the two stray panels hanging over the plaza).
   */
  private windowsExceptFront(width: number, depth: number, height: number, foundationH: number, namePrefix: string): Mesh[] {
    const all = this.buildWindowsAllSides(width, depth, height, foundationH, namePrefix);
    const front = all.filter((m) => m.name.endsWith("-front"));
    front.forEach((m) => m.dispose());
    return all.filter((m) => !front.includes(m));
  }

  private buildWindowsAllSides(width: number, depth: number, height: number, foundationH: number, namePrefix: string): Mesh[] {
    // A whole lot bigger than before (cap 0.6 -> 1.3, proportion
    // 0.18x -> 0.35x of width/depth) — per request, for every "single"
    // (non-avenue) house in the district. The front/back offset also
    // had to move out (0.22x -> 0.3x of width) to match — checked
    // numerically against the smallest building footprint this
    // archetype set actually produces (~4.2 units): at the old 0.22x
    // offset, a window this much bigger would have overlapped the
    // centered door (0.9 wide) outright, not just gotten close to it.
    const winSize = Math.min(1.3, width * 0.35, depth * 0.35);
    const y = foundationH + height * 0.55;
    const parts: Mesh[] = [];

    const front = createBox(`${namePrefix}-win-all-front`, { width: winSize, height: winSize, depth: 0.05 }, this.scene);
    front.position.set(width * 0.3, y, depth / 2 + 0.03);
    front.material = this.windowMaterialFor(front.name, this.glassMaterial);
    parts.push(front);

    const back = createBox(`${namePrefix}-win-all-back`, { width: winSize, height: winSize, depth: 0.05 }, this.scene);
    back.position.set(-width * 0.3, y, -depth / 2 - 0.03);
    back.material = this.windowMaterialFor(back.name, this.glassMaterial);
    parts.push(back);

    const left = createBox(`${namePrefix}-win-all-left`, { width: 0.05, height: winSize, depth: winSize }, this.scene);
    left.position.set(-width / 2 - 0.03, y, 0);
    left.material = this.windowMaterialFor(left.name, this.glassMaterial);
    parts.push(left);

    const right = createBox(`${namePrefix}-win-all-right`, { width: 0.05, height: winSize, depth: winSize }, this.scene);
    right.position.set(width / 2 + 0.03, y, 0);
    right.material = this.windowMaterialFor(right.name, this.glassMaterial);
    parts.push(right);

    // A stone sill under each window.
    const sills: [string, number, number, number, boolean][] = [
      ["front", width * 0.3, depth / 2 + 0.08, 0, false],
      ["back", -width * 0.3, -depth / 2 - 0.08, 0, false],
      ["left", -width / 2 - 0.08, 0, 0, true],
      ["right", width / 2 + 0.08, 0, 0, true],
    ];
    for (const [face, sx, sz, , sideways] of sills) {
      const sill = createBox(
        `${namePrefix}-sill-${face === "front" ? "x-front" : face}`,
        sideways ? { width: 0.16, height: 0.08, depth: winSize + 0.22 } : { width: winSize + 0.22, height: 0.08, depth: 0.16 },
        this.scene,
      );
      sill.position.set(sx, y - winSize / 2 - 0.04, sz);
      sill.material = this.detailStoneMaterial;
      parts.push(sill);
    }

    return parts;
  }

  private buildApartmentWindows(width: number, depth: number, height: number, foundationH: number, namePrefix: string): Mesh[] {
    const parts: Mesh[] = [];
    const winW = 0.5;
    const winH = 0.62;

    // Front face — multiple rows (floors) x columns, skipping the
    // ground-floor center column where the door/sign already is.
    const frontCols = Math.max(3, Math.round(width / 1.6));
    const frontRows = Math.max(2, Math.round(height / 2.4));
    const centerCol = Math.floor(frontCols / 2);
    for (let row = 0; row < frontRows; row++) {
      const y = foundationH + height * (0.26 + row * (0.62 / Math.max(1, frontRows - 1)));
      for (let col = 0; col < frontCols; col++) {
        if (row === 0 && col === centerCol) continue; // ground floor, center — where the door/sign is
        const x = -width / 2 + (width / (frontCols + 1)) * (col + 1);
        const win = createBox(`${namePrefix}-win-f-${row}-${col}`, { width: winW, height: winH, depth: 0.05 }, this.scene);
        win.position.set(x, y, depth / 2 + 0.03);
        win.material = this.windowMaterialFor(win.name, this.glassMaterial);
        parts.push(win);
      }
    }

    // Side faces — two vertical columns (front-ish and back-ish along
    // the building's depth) of stacked windows, one per floor.
    const sideFloors = Math.max(2, Math.round(height / 2.4));
    [-1, 1].forEach((side) => {
      [0.28, 0.72].forEach((depthFrac, colIdx) => {
        const z = -depth / 2 + depth * depthFrac;
        for (let floor = 0; floor < sideFloors; floor++) {
          const y = foundationH + height * (0.24 + floor * (0.64 / Math.max(1, sideFloors - 1)));
          const win = createBox(`${namePrefix}-win-s-${side}-${colIdx}-${floor}`, { width: 0.05, height: winH, depth: winW }, this.scene);
          win.position.set((side * width) / 2 + side * 0.03, y, z);
          win.material = this.windowMaterialFor(win.name, this.glassMaterial);
          parts.push(win);
        }
      });
    });

    return parts;
  }

  /**
   * Composes one of the six fixed house structures from real parts —
   * foundation, walls, a pitched or spired roof, chimney, door, window
   * shutters — rather than a single parametrically-stretched box+cone.
   * Every part here is built in LOCAL space (building footprint centered
   * on the origin, ground at y=0); buildOne merges the result into one
   * mesh and positions that at the building's actual world location.
   *
   * Every wall/roof box gets applyWorldScaledUV called on it right after
   * creation, at BUILDING_TEXTURE_TILE_SIZE — previously nothing here
   * called this at all, so every box face fell back to MeshBuilder's own
   * default per-face UVs, which are NOT consistently oriented across a
   * single box's six faces (front/back get one orientation, left/right
   * another) — that inconsistency is exactly what read as "one side of
   * the house has the texture sideways and the other side has it
   * frontways." Calling this explicitly, with the same fixed tile size,
   * on every wall/roof box forces a single consistent orientation
   * convention across every face of every building.
   */
  private composeBuilding(archetype: BuildingArchetype, width: number, depth: number, height: number, facadeMat: Material, namePrefix: string, roofMat: Material): Mesh[] {
    const parts: Mesh[] = [];

    switch (archetype) {
      case "royal": {
        const foundationH = 0.5;
        parts.push(this.foundationPart(width, depth, foundationH, namePrefix));
        const wallH = height;
        const wall = createBox(`${namePrefix}-wall`, { width, depth, height: wallH }, this.scene);
        wall.position.y = foundationH + wallH / 2;
        wall.material = facadeMat;
        applyWorldScaledUV(wall, BUILDING_TEXTURE_TILE_SIZE);
        parts.push(wall);
        // A slightly recessed upper story for a tiered, grander silhouette.
        const upperW = width * 0.7;
        const upperD = depth * 0.7;
        const upperH = height * 0.4;
        const upper = createBox(`${namePrefix}-upper`, { width: upperW, depth: upperD, height: upperH }, this.scene);
        upper.position.y = foundationH + wallH + upperH / 2;
        upper.material = facadeMat;
        applyWorldScaledUV(upper, BUILDING_TEXTURE_TILE_SIZE);
        parts.push(upper);
        const roof = MeshBuilder.CreateCylinder(`${namePrefix}-roof`, { diameterTop: 0, diameterBottom: Math.max(upperW, upperD) * 1.25, height: height * 0.55, tessellation: 6 }, this.scene);
        roof.position.y = foundationH + wallH + upperH + (height * 0.55) / 2;
        roof.rotation.y = Math.PI / 4;
        roof.material = roofMat;
        parts.push(roof);
        const finial = MeshBuilder.CreateCylinder(`${namePrefix}-finial`, { diameter: 0.18, height: 0.9, tessellation: 6 }, this.scene);
        finial.position.y = foundationH + wallH + upperH + height * 0.55 + 0.45;
        finial.material = this.foundationMaterial;
        parts.push(finial);
        parts.push(...this.doorParts(width, depth, foundationH + Math.min(2.1, wallH * 0.5), namePrefix));
        parts.push(...this.shutterParts(width, depth, foundationH + wallH * 0.65, namePrefix, 1, 1.7)); // Adelsviertel (royal-exclusive archetype) — bigger windows per request
        parts.push(...this.shutterParts(width, depth, foundationH + wallH * 0.65, namePrefix, -1, 1.7));
        break;
      }

      case "church": {
        const foundationH = 0.4;
        parts.push(this.foundationPart(width, depth, foundationH, namePrefix));
        const wall = createBox(`${namePrefix}-wall`, { width, depth, height }, this.scene);
        wall.position.y = foundationH + height / 2;
        wall.material = facadeMat;
        applyWorldScaledUV(wall, BUILDING_TEXTURE_TILE_SIZE);
        parts.push(wall);
        const spireHeight = height * 0.9;
        const spire = MeshBuilder.CreateCylinder(`${namePrefix}-spire`, { diameterTop: 0, diameterBottom: Math.max(width, depth) * 1.05, height: spireHeight, tessellation: 4 }, this.scene);
        spire.position.y = foundationH + height + spireHeight / 2;
        spire.rotation.y = Math.PI / 4;
        spire.material = roofMat;
        parts.push(spire);
        const cross = createBox(`${namePrefix}-crossV`, { width: 0.1, height: 0.6, depth: 0.1 }, this.scene);
        cross.position.y = foundationH + height + spireHeight + 0.3;
        cross.material = this.foundationMaterial;
        parts.push(cross);
        const crossBar = createBox(`${namePrefix}-crossH`, { width: 0.35, height: 0.1, depth: 0.1 }, this.scene);
        crossBar.position.y = foundationH + height + spireHeight + 0.42;
        crossBar.material = this.foundationMaterial;
        parts.push(crossBar);
        // A small entry porch — a shallow box overhang above the door.
        const porch = createBox(`${namePrefix}-porch`, { width: 1.4, height: 0.15, depth: 0.8 }, this.scene);
        porch.position.set(0, foundationH + height * 0.55, depth / 2 + 0.4);
        porch.material = roofMat;
        parts.push(porch);
        parts.push(...this.doorParts(width, depth, foundationH + 2.3, namePrefix));
        break;
      }

      case "shop": {
        const foundationH = 0.3;
        parts.push(this.foundationPart(width, depth, foundationH, namePrefix));
        const wall = createBox(`${namePrefix}-wall`, { width, depth, height }, this.scene);
        wall.position.y = foundationH + height / 2;
        wall.material = facadeMat;
        applyWorldScaledUV(wall, BUILDING_TEXTURE_TILE_SIZE);
        parts.push(wall);
        parts.push(...this.gableRoofParts(width, depth, height * 0.32, 0.4, foundationH + height, roofMat, facadeMat, namePrefix));
        // A storefront awning — a flat overhang jutting out above the door, distinct from the main roof.
        const awning = createBox(`${namePrefix}-awning`, { width: width * 0.8, height: 0.1, depth: 0.9 }, this.scene);
        awning.position.set(0, foundationH + height * 0.62, depth / 2 + 0.45);
        awning.material = this.shutterMaterial;
        parts.push(awning);
        // A wide display-window panel instead of small shutters — shop,
        // not a cottage. Enlarged (0.55/0.4 -> 0.68/0.5 of width/height)
        // per request — shop is Handelsviertel's own effectively-
        // exclusive archetype now, so this is that district's "bigger
        // windows" request.
        const display = createBox(`${namePrefix}-display`, { width: width * 0.68, height: height * 0.5, depth: 0.06 }, this.scene);
        display.position.set(0, foundationH + height * 0.35, depth / 2 + 0.03);
        display.material = this.doorMaterial;
        parts.push(display);
        parts.push(...this.doorParts(width, depth, foundationH + Math.min(2.0, height * 0.55), namePrefix));
        break;
      }

      case "hut": {
        const diameter = (width + depth) / 2;
        const wall = MeshBuilder.CreateCylinder(`${namePrefix}-wall`, { diameter, height, tessellation: 12 }, this.scene);
        wall.position.y = height / 2;
        wall.material = this.hutWallMaterial;
        parts.push(wall);
        const roofHeight = height * 0.85;
        const roof = MeshBuilder.CreateCylinder(`${namePrefix}-roof`, { diameterTop: 0, diameterBottom: diameter * 1.2, height: roofHeight, tessellation: 10 }, this.scene);
        roof.position.y = height + roofHeight / 2;
        roof.material = this.thatchRoofMaterial;
        parts.push(roof);
        const chimney = MeshBuilder.CreateCylinder(`${namePrefix}-chimney`, { diameter: 0.3, height: roofHeight * 0.6 + 0.6 }, this.scene);
        chimney.position.set(diameter * 0.15, height + roofHeight * 0.55, diameter * 0.15);
        chimney.material = this.foundationMaterial;
        parts.push(chimney);
        const door = createBox(`${namePrefix}-door`, { width: 0.7, height: Math.min(1.7, height * 0.75), depth: 0.06 }, this.scene);
        door.position.set(0, Math.min(1.7, height * 0.75) / 2, diameter / 2);
        door.material = this.doorMaterial;
        parts.push(door);
        break;
      }

      case "workshop": {
        const foundationH = 0.3;
        parts.push(this.foundationPart(width, depth, foundationH, namePrefix));
        const wall = createBox(`${namePrefix}-wall`, { width, depth, height }, this.scene);
        wall.position.y = foundationH + height / 2;
        wall.material = facadeMat;
        applyWorldScaledUV(wall, BUILDING_TEXTURE_TILE_SIZE);
        parts.push(wall);
        parts.push(...this.gableRoofParts(width, depth, height * 0.16, 0.5, foundationH + height, roofMat, facadeMat, namePrefix)); // very shallow pitch — near-flat industrial roof
        // A lean-to shed abutting one side — the cluttered, added-onto look a working building accumulates.
        const shedW = width * 0.35;
        const shedD = depth * 0.55;
        const shedH = height * 0.55;
        const shed = createBox(`${namePrefix}-shed`, { width: shedW, depth: shedD, height: shedH }, this.scene);
        shed.position.set(width / 2 + shedW / 2 - 0.2, foundationH + shedH / 2, -depth / 2 + shedD / 2);
        shed.material = facadeMat;
        applyWorldScaledUV(shed, BUILDING_TEXTURE_TILE_SIZE);
        parts.push(shed);
        // A roof vent — workshops smoke/steam.
        const vent = MeshBuilder.CreateCylinder(`${namePrefix}-vent`, { diameter: 0.35, height: 0.8 }, this.scene);
        vent.position.set(-width * 0.25, foundationH + height + 0.4, 0);
        vent.material = this.foundationMaterial;
        parts.push(vent);
        const wideDoor = createBox(`${namePrefix}-door`, { width: 1.4, height: Math.min(2.2, height * 0.7), depth: 0.08 }, this.scene);
        wideDoor.position.set(0, Math.min(2.2, height * 0.7) / 2 + foundationH, depth / 2 + 0.02);
        wideDoor.material = this.doorMaterial;
        parts.push(wideDoor);
        break;
      }

      case "barn": {
        // A large, plain gable structure — taller peak than "village"
        // (a real barn roof, not a cottage roof) and no chimney/
        // shutters, just a wide main door and a hayloft opening above
        // it. Reuses the same foundation/gable/door helpers as the
        // other archetypes rather than introducing new geometry
        // primitives, since the actual distinctiveness here is meant
        // to come from scale (barns are placed noticeably bigger, see
        // FARM_SIZE_SCALE / pickArchetype's own size bump for "barn" in
        // generateCityLayout) and the district's own wall/roof
        // materials, not a fundamentally different silhouette.
        const foundationH = 0.35;
        parts.push(this.foundationPart(width, depth, foundationH, namePrefix));
        const wall = createBox(`${namePrefix}-wall`, { width, depth, height }, this.scene);
        wall.position.y = foundationH + height / 2;
        wall.material = facadeMat;
        applyWorldScaledUV(wall, BUILDING_TEXTURE_TILE_SIZE);
        parts.push(wall);
        parts.push(...this.gableRoofParts(width, depth, height * 0.62, 0.45, foundationH + height, roofMat, facadeMat, namePrefix));
        parts.push(...this.barnDetails(width, depth, height, foundationH, namePrefix));
        break;
      }

      case "village":
      default: {
        const foundationH = 0.35;
        parts.push(this.foundationPart(width, depth, foundationH, namePrefix));
        const wall = createBox(`${namePrefix}-wall`, { width, depth, height }, this.scene);
        wall.position.y = foundationH + height / 2;
        wall.material = facadeMat;
        applyWorldScaledUV(wall, BUILDING_TEXTURE_TILE_SIZE);
        parts.push(wall);
        parts.push(...this.gableRoofParts(width, depth, height * 0.55, 0.35, foundationH + height, roofMat, facadeMat, namePrefix));
        parts.push(this.chimneyPart(width, depth, foundationH + height, height * 0.55, namePrefix));
        parts.push(...this.doorParts(width, depth, foundationH + Math.min(2.0, height * 0.6), namePrefix));
        parts.push(...this.shutterParts(width, depth, foundationH + height * 0.6, namePrefix, 1));
        break;
      }
    }

    return parts;
  }

  /**
   * A barn's front and sides, so it isn't a box with a hole in it: a stone footing, a big pair of braced doors under a lintel, a hayloft door
   * over them with its hoist beam, boards battened down every wall (not on a phone), and on the sides and back small shuttered openings.
   */
  private barnDetails(width: number, depth: number, height: number, foundationH: number, namePrefix: string): Mesh[] {
    const parts: Mesh[] = [];
    const box = (name: string, w: number, h: number, d: number, x: number, y: number, z: number, material: Material, rotZ = 0) => {
      const mesh = createBox(`${namePrefix}-${name}`, { width: w, height: h, depth: d }, this.scene);
      mesh.position.set(x, y, z);
      mesh.rotation.z = rotZ;
      mesh.material = material;
      parts.push(mesh);
    };
    const wood = this.doorMaterial;
    const dark = this.shutterMaterial;
    const front = depth / 2;
    // The stone footing, right round.
    const footing = this.foundationMaterial;
    const footH = Math.min(0.9, height * 0.16);
    box("footing-f", width + 0.14, footH, 0.12, 0, foundationH + footH / 2, front + 0.02, footing);
    box("footing-b", width + 0.14, footH, 0.12, 0, foundationH + footH / 2, -front - 0.02, footing);
    box("footing-l", 0.12, footH, depth + 0.14, -width / 2 - 0.02, foundationH + footH / 2, 0, footing);
    box("footing-r", 0.12, footH, depth + 0.14, width / 2 + 0.02, foundationH + footH / 2, 0, footing);
    // The doors: two leaves, each framed and braced corner to corner.
    const doorW = width * 0.42;
    const doorH = Math.min(3.1, height * 0.62);
    const y = foundationH + doorH / 2;
    box("barn-door-frame", doorW + 0.5, doorH + 0.28, 0.12, 0, foundationH + (doorH + 0.28) / 2, front + 0.05, dark);
    for (const k of [-1, 1]) {
      const cx = (k * doorW) / 4;
      const leafW = doorW / 2 - 0.05;
      box(`barn-door-${k}`, leafW, doorH, 0.1, cx, y, front + 0.11, wood);
      for (const v of [-0.46, 0, 0.46]) box(`barn-door-rail-${k}-${v}`, leafW, 0.13, 0.05, cx, y + v * doorH, front + 0.18, dark);
      for (const s of [-1, 1]) box(`barn-door-stile-${k}-${s}`, 0.13, doorH, 0.05, cx + (s * leafW) / 2 - s * 0.065, y, front + 0.18, dark);
      box(`barn-door-brace-${k}`, 0.12, Math.hypot(leafW, doorH / 2) * 0.96, 0.04, cx, y - doorH * 0.23, front + 0.17, dark, k * Math.atan2(leafW, doorH / 2));
      box(`barn-door-brace-up-${k}`, 0.12, Math.hypot(leafW, doorH / 2) * 0.96, 0.04, cx, y + doorH * 0.23, front + 0.17, dark, -k * Math.atan2(leafW, doorH / 2));
    }
    // The hayloft door and the beam that hoists up to it.
    const loftY = foundationH + height * 0.9;
    box("loft-frame", width * 0.26, height * 0.3, 0.1, 0, loftY, front + 0.05, dark);
    box("loft", width * 0.2, height * 0.24, 0.08, 0, loftY, front + 0.09, wood);
    box("loft-rail", width * 0.2, 0.1, 0.05, 0, loftY, front + 0.15, dark);
    box("hoist", 0.2, 0.2, 1.5, 0, foundationH + height * 1.09, front + 0.7, dark);
    box("hoist-rope", 0.03, 1.1, 0.03, 0, foundationH + height * 1.09 - 0.6, front + 1.3, dark);
    // Shuttered openings: at the middle of the back and of each side, a dark square behind a pair of boards standing open.
    const opening = (name: string, x: number, z: number, alongX: boolean, out: number) => {
      const oy = foundationH + height * 0.62;
      const w = 1.1;
      const h = 1.05;
      if (alongX) {
        box(`${name}-frame`, w + 0.24, h + 0.24, 0.08, x, oy, z, dark);
        box(`${name}-hole`, w, h, 0.09, x, oy, z + out * 0.01, this.glassMaterial);
        for (const s of [-1, 1]) box(`${name}-shutter-${s}`, w / 2, h, 0.05, x + s * (w * 0.75 + 0.12), oy, z + out * 0.05, wood);
      } else {
        box(`${name}-frame`, 0.08, h + 0.24, w + 0.24, x, oy, z, dark);
        box(`${name}-hole`, 0.09, h, w, x + out * 0.01, oy, z, this.glassMaterial);
        for (const s of [-1, 1]) box(`${name}-shutter-${s}`, 0.05, h, w / 2, x + out * 0.05, oy, z + s * (w * 0.75 + 0.12), wood);
      }
    };
    opening("back-window", 0, -front - 0.04, true, -1);
    for (const s of [-1, 1]) opening(`side-window-${s}`, s * (width / 2 + 0.04), 0, false, s);
    if (QUALITY.name === "high") {
      // The boards' battens, every metre and a half.
      const top = foundationH + height;
      const bottom = foundationH + footH;
      const h = top - bottom;
      for (let x = -width / 2 + 0.75; x < width / 2 - 0.4; x += 1.5) {
        if (Math.abs(x) < doorW / 2 + 0.3) continue;
        box(`batten-f-${x}`, 0.07, h, 0.05, x, bottom + h / 2, front + 0.03, dark);
        box(`batten-b-${x}`, 0.07, h, 0.05, x, bottom + h / 2, -front - 0.03, dark);
      }
    }
    return parts;
  }

  /**
   * The royal castle, in the middle of the plaza: a square curtain wall with battlements, a round tower at each corner under a pointed
   * slate roof, a gatehouse of two square towers over a barred gate toward the south (where the palace's porch was — the story's scenes
   * before it play out where they always did), and inside, over the walls, the great hall's long roof and the keep: a tall square
   * tower with turrets at its corners and the royal banners flying. Not to be gone into: its gate stays shut.
   */
  private buildCastle(b: BuildingPlacement) {
    const groundY = sampleTerrainHeight(CASTLE.x, CASTLE.z);
    const hx = CASTLE.halfX;
    const hz = CASTLE.halfZ;
    const tr = CASTLE.towerRadius;
    const luxury = this.districtMaterials.get("noble");
    // (Its own stone: the city wall's dressed blocks, but the warm pale grey of a royal castle, not the wall's dark fortress grey.)
    const stone = this.castleStoneMaterial();
    const pale = luxury?.luxuryWall ?? this.wallMaterial;
    const roof = luxury?.luxuryRoof ?? this.thatchRoofMaterial;
    const wood = this.gateWoodMaterial;
    const parts: Mesh[] = [];
    const box = (name: string, w: number, h: number, d: number, x: number, y: number, z: number, material: Material, yaw = 0) => {
      const m = createBox(`castle-${name}`, { width: w, height: h, depth: d }, this.scene);
      m.position.set(x, y, z);
      m.rotation.y = yaw;
      m.material = material;
      if (material !== this.litWindowMaterial && material !== this.ironMaterial) applyWorldScaledUV(m, WALL_TEXTURE_TILE_SIZE);
      parts.push(m);
      return m;
    };
    const cylinder = (name: string, diameter: number, h: number, x: number, y: number, z: number, material: Material, tessellation = 16, diameterTop = diameter) => {
      const m = MeshBuilder.CreateCylinder(`castle-${name}`, { diameterTop, diameterBottom: diameter, height: h, tessellation }, this.scene);
      m.position.set(x, y, z);
      m.material = material;
      parts.push(m);
      return m;
    };
    /** A row of merlons along a wall's top, from (x0, z0) to (x1, z1), at height y, set `inset` toward the outside (sideways). */
    const merlons = (name: string, x0: number, z0: number, x1: number, z1: number, y: number, material: Material) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const yaw = Math.atan2(x1 - x0, z1 - z0);
      const n = Math.max(1, Math.floor(len / 2.2));
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        box(`${name}-${i}`, 0.9, 1.3, 1.2, x0 + (x1 - x0) * t, y + 0.65, z0 + (z1 - z0) * t, material, yaw);
      }
    };
    const WALL_H = 13;
    const WALL_T = 2.4;
    const footing = 2; // (let into the ground: no gap under it anywhere)
    // The curtain walls (the front's in two, either side of the gatehouse).
    const gateHalf = 6.5;
    box("wall-back", hx * 2, WALL_H + footing, WALL_T, 0, (WALL_H - footing) / 2, hz, stone);
    box("wall-west", WALL_T, WALL_H + footing, hz * 2, -hx, (WALL_H - footing) / 2, 0, stone);
    box("wall-east", WALL_T, WALL_H + footing, hz * 2, hx, (WALL_H - footing) / 2, 0, stone);
    for (const s of [-1, 1]) box(`wall-front-${s}`, hx - gateHalf, WALL_H + footing, WALL_T, (s * (hx + gateHalf)) / 2, (WALL_H - footing) / 2, -hz, stone);
    // A batter at the walls' foot, and a string course under the battlements.
    box("plinth-back", hx * 2 + 0.6, 1.6, WALL_T + 0.8, 0, 0.3, hz, stone);
    box("plinth-west", WALL_T + 0.8, 1.6, hz * 2, -hx, 0.3, 0, stone);
    box("plinth-east", WALL_T + 0.8, 1.6, hz * 2, hx, 0.3, 0, stone);
    for (const s of [-1, 1]) box(`plinth-front-${s}`, hx - gateHalf, 1.6, WALL_T + 0.8, (s * (hx + gateHalf)) / 2, 0.3, -hz, stone);
    box("course-back", hx * 2, 0.45, WALL_T + 0.5, 0, WALL_H - 0.2, hz, pale);
    box("course-west", WALL_T + 0.5, 0.45, hz * 2, -hx, WALL_H - 0.2, 0, pale);
    box("course-east", WALL_T + 0.5, 0.45, hz * 2, hx, WALL_H - 0.2, 0, pale);
    for (const s of [-1, 1]) box(`course-front-${s}`, hx - gateHalf, 0.45, WALL_T + 0.5, (s * (hx + gateHalf)) / 2, WALL_H - 0.2, -hz, pale);
    // Battlements, along the outer edge of each wall's walk.
    const out = WALL_T / 2 - 0.45;
    merlons("merlon-back", -hx + tr, hz + out, hx - tr, hz + out, WALL_H, stone);
    merlons("merlon-west", -hx - out, -hz + tr, -hx - out, hz - tr, WALL_H, stone);
    merlons("merlon-east", hx + out, -hz + tr, hx + out, hz - tr, WALL_H, stone);
    for (const s of [-1, 1]) merlons(`merlon-front-${s}`, s * (gateHalf + 3.2), -hz - out, s * (hx - tr), -hz - out, WALL_H, stone);
    // Arrow slits along the walls.
    for (let i = -2; i <= 2; i++) {
      box(`slit-back-${i}`, 0.35, 1.8, WALL_T + 0.1, i * 6, 7, hz, this.ironMaterial);
      if (i !== 0) for (const s of [-1, 1]) box(`slit-side-${i}-${s}`, WALL_T + 0.1, 1.8, 0.35, s * hx, 7, i * 6.5, this.ironMaterial);
    }
    // The corner towers: round, taller than the walls, a ring of battlements and a pointed roof.
    const TOWER_H = 20;
    for (const [sx, sz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      const x = sx * hx;
      const z = sz * hz;
      cylinder(`tower-${sx}-${sz}`, tr * 2, TOWER_H + footing, x, (TOWER_H - footing) / 2, z, stone, 20);
      cylinder(`tower-batter-${sx}-${sz}`, tr * 2 + 1.2, 2.4, x, 0.2, z, stone, 20, tr * 2);
      cylinder(`tower-corbel-${sx}-${sz}`, tr * 2 + 1.4, 1, x, TOWER_H + 0.2, z, pale, 20, tr * 2 + 1.4);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        box(`tower-merlon-${sx}-${sz}-${i}`, 1, 1.3, 0.8, x + Math.sin(a) * (tr + 0.35), TOWER_H + 1.35, z + Math.cos(a) * (tr + 0.35), stone, a);
      }
      cylinder(`tower-roof-${sx}-${sz}`, tr * 2 + 0.6, 8, x, TOWER_H + 5.5, z, roof, 20, 0);
      cylinder(`tower-spire-${sx}-${sz}`, 0.16, 2.4, x, TOWER_H + 10.6, z, this.ironMaterial, 6, 0.04);
      for (let k = 0; k < 3; k++) {
        const a = Math.atan2(sx, sz) + (k - 1) * 0.7;
        box(`tower-slit-${sx}-${sz}-${k}`, 0.35, 1.6, 0.4, x + Math.sin(a) * (tr - 0.1), 9 + k * 3.5, z + Math.cos(a) * (tr - 0.1), k === 2 ? this.windowMaterialFor(`castle-t${sx}${sz}${k}`, this.litWindowMaterial) : this.ironMaterial, a);
      }
    }
    // The gatehouse: two square towers either side of the gate, standing out from the wall, joined over the arch.
    const GH = 17;
    const ghFront = -hz - 3;
    for (const s of [-1, 1]) {
      const x = s * (gateHalf + 2.4);
      box(`gate-tower-${s}`, 5.6, GH + footing, 7, x, (GH - footing) / 2, -hz - 0.4, stone);
      box(`gate-tower-course-${s}`, 6.2, 0.6, 7.6, x, GH - 0.1, -hz - 0.4, pale);
      merlons(`gate-tower-merlon-f-${s}`, x - 2.6, ghFront - 0.5, x + 2.6, ghFront - 0.5, GH, stone);
      merlons(`gate-tower-merlon-l-${s}`, x - 2.9, ghFront, x - 2.9, -hz + 2.8, GH, stone);
      merlons(`gate-tower-merlon-r-${s}`, x + 2.9, ghFront, x + 2.9, -hz + 2.8, GH, stone);
      box(`gate-window-${s}`, 1, 1.8, 0.3, x, 11.5, ghFront - 0.55, this.windowMaterialFor(`castle-gw${s}`, this.litWindowMaterial));
      box(`gate-slit-${s}`, 0.35, 1.8, 0.3, x, 6, ghFront - 0.55, this.ironMaterial);
    }
    // Over the arch, and the gate itself: heavy doors, shut, a portcullis' spikes showing under the arch.
    const archH = 7;
    box("gate-over", gateHalf * 2 - 0.2, GH - archH, 6, 0, archH + (GH - archH) / 2, -hz - 0.6, stone);
    box("gate-arch-ring", gateHalf * 2 - 0.2, 0.7, 0.6, 0, archH + 0.2, ghFront + 0.1, pale);
    merlons("gate-over-merlon", -gateHalf + 0.6, ghFront - 0.4, gateHalf - 0.6, ghFront - 0.4, GH, stone);
    for (const s of [-1, 1]) box(`gate-door-${s}`, gateHalf - 0.3, archH - 0.2, 0.4, (s * (gateHalf - 0.3)) / 2, (archH - 0.2) / 2, -hz + 0.4, wood);
    for (let i = -3; i <= 3; i++) box(`gate-band-${i}`, gateHalf * 2 - 0.8, 0.14, 0.5, 0, 1 + (i + 3) * 0.9, -hz + 0.15, this.ironMaterial);
    for (let i = -5; i <= 5; i++) box(`portcullis-${i}`, 0.14, 1.6, 0.14, i * 1.1, archH - 0.9, ghFront + 1.2, this.ironMaterial);
    // Steps up to the gate.
    for (let k = 0; k < 3; k++) box(`gate-step-${k}`, gateHalf * 2 + 2 - k * 0.6, 0.18 + k * 0.18, 1.2, 0, (0.18 + k * 0.18) / 2 - 0.05, ghFront - 2.6 + k * 0.9, pale);
    // The keep: a tall square tower behind the gate, turrets at its corners.
    const KEEP = { x: -2, z: 3, w: 15, d: 15, h: 31 };
    box("keep", KEEP.w, KEEP.h + footing, KEEP.d, KEEP.x, (KEEP.h - footing) / 2, KEEP.z, stone);
    box("keep-course-1", KEEP.w + 0.5, 0.5, KEEP.d + 0.5, KEEP.x, 14, KEEP.z, pale);
    box("keep-course-2", KEEP.w + 0.8, 0.7, KEEP.d + 0.8, KEEP.x, KEEP.h, KEEP.z, pale);
    merlons("keep-m-f", KEEP.x - KEEP.w / 2 + 1, KEEP.z - KEEP.d / 2 - 0.1, KEEP.x + KEEP.w / 2 - 1, KEEP.z - KEEP.d / 2 - 0.1, KEEP.h + 0.3, stone);
    merlons("keep-m-b", KEEP.x - KEEP.w / 2 + 1, KEEP.z + KEEP.d / 2 + 0.1, KEEP.x + KEEP.w / 2 - 1, KEEP.z + KEEP.d / 2 + 0.1, KEEP.h + 0.3, stone);
    merlons("keep-m-l", KEEP.x - KEEP.w / 2 - 0.1, KEEP.z - KEEP.d / 2 + 1, KEEP.x - KEEP.w / 2 - 0.1, KEEP.z + KEEP.d / 2 - 1, KEEP.h + 0.3, stone);
    merlons("keep-m-r", KEEP.x + KEEP.w / 2 + 0.1, KEEP.z - KEEP.d / 2 + 1, KEEP.x + KEEP.w / 2 + 0.1, KEEP.z + KEEP.d / 2 - 1, KEEP.h + 0.3, stone);
    // Its windows: tall and narrow, in pairs, on every face, lit at night in some.
    for (let floor = 0; floor < 3; floor++) {
      const y = 16.5 + floor * 4.6;
      for (const u of [-3.2, 3.2]) {
        for (const [fx, fz, yaw] of [
          [0, -1, 0],
          [0, 1, 0],
          [-1, 0, Math.PI / 2],
          [1, 0, Math.PI / 2],
        ] as const) {
          const x = KEEP.x + fx * (KEEP.w / 2 + 0.05) + (fz !== 0 ? u : 0);
          const z = KEEP.z + fz * (KEEP.d / 2 + 0.05) + (fx !== 0 ? u : 0);
          box(`keep-window-${floor}-${u}-${fx}-${fz}`, 1.1, 2.4, 0.25, x, y, z, this.windowMaterialFor(`castle-k${floor}${u}${fx}${fz}`, this.glassMaterial), yaw);
          box(`keep-window-arch-${floor}-${u}-${fx}-${fz}`, 1.6, 0.3, 0.35, x, y + 1.35, z, pale, yaw);
        }
      }
    }
    for (const [sx, sz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      const x = KEEP.x + sx * (KEEP.w / 2);
      const z = KEEP.z + sz * (KEEP.d / 2);
      cylinder(`keep-turret-${sx}-${sz}`, 3.4, 6, x, KEEP.h + 1.5, z, stone, 14);
      cylinder(`keep-turret-corbel-${sx}-${sz}`, 3.4, 1.4, x, KEEP.h - 2.2, z, pale, 14, 3.4);
      cylinder(`keep-turret-roof-${sx}-${sz}`, 4, 6, x, KEEP.h + 7.5, z, roof, 14, 0);
    }
    // A slender watch turret rising off the keep's roof, its banner the highest thing in the land.
    cylinder("keep-lantern", 4.4, 7, KEEP.x, KEEP.h + 3.5, KEEP.z, stone, 16);
    cylinder("keep-lantern-roof", 5.2, 7.5, KEEP.x, KEEP.h + 10.75, KEEP.z, roof, 16, 0);
    // The great hall along the back wall: stone walls, tall windows, its long pitched roof showing over the curtain wall.
    const HALL = { x: 4, z: 12.5, w: 26, d: 9, h: 15 };
    box("hall", HALL.w, HALL.h + footing, HALL.d, HALL.x, (HALL.h - footing) / 2, HALL.z, pale);
    const pitch = 0.62;
    const slant = HALL.d / 2 / Math.cos(pitch) + 0.6;
    for (const s of [-1, 1]) {
      const r = box(`hall-roof-${s}`, HALL.w + 1, 0.45, slant, HALL.x, HALL.h + (Math.tan(pitch) * HALL.d) / 4 + 0.2, HALL.z + (s * HALL.d) / 4, roof);
      r.rotation.x = s * pitch;
    }
    // (Its gable ends closed: a triangle each end.)
    for (const s of [-1, 1]) {
      const gable = MeshBuilder.CreateCylinder(`castle-hall-gable-${s}`, { diameter: (HALL.d / Math.sqrt(3)) * 2, height: 0.5, tessellation: 3 }, this.scene);
      gable.rotation.set(Math.PI / 2, 0, Math.PI / 2);
      gable.rotation.y = 0;
      gable.scaling.set(1, 1, (Math.tan(pitch) * HALL.d) / 2 / ((HALL.d / Math.sqrt(3)) * 1.5));
      gable.position.set(HALL.x + (s * HALL.w) / 2, HALL.h, HALL.z);
      gable.material = pale;
      parts.push(gable);
    }
    for (let i = 0; i < 6; i++) box(`hall-window-${i}`, 1.2, 3.4, 0.25, HALL.x - HALL.w / 2 + 3 + i * 4, 10, HALL.z - HALL.d / 2 - 0.05, this.windowMaterialFor(`castle-h${i}`, this.glassMaterial));
    // Chapel tower at the hall's east end, its bell-roof a spire.
    box("chapel", 6, 22 + footing, 6, HALL.x + HALL.w / 2 - 2, 10, HALL.z, pale);
    cylinder("chapel-spire", 7.4, 10, HALL.x + HALL.w / 2 - 2, 26, HALL.z, roof, 4);
    parts[parts.length - 1].rotation.y = Math.PI / 4;
    // The banners: on the keep's watch turret, and over the gate.
    const banner = (this.castleBanner ??= (() => {
      const m = new LitMaterial("castle-banner", this.scene);
      m.diffuseColor = new Color3(0.42, 0.16, 0.55); // the Za family's purple
      m.emissiveColor = new Color3(0.06, 0.02, 0.08);
      m.specularColor = Color3.Black();
      m.backFaceCulling = false;
      return m;
    })());
    for (const [x, y, z, size] of [
      [KEEP.x, KEEP.h + 14.5, KEEP.z, 1.6],
      [-hx, TOWER_H + 11.8, -hz, 1],
      [hx, TOWER_H + 11.8, -hz, 1],
      [-hx, TOWER_H + 11.8, hz, 1],
      [hx, TOWER_H + 11.8, hz, 1],
    ] as const) {
      cylinder(`banner-pole-${x}-${z}`, 0.14, 4.5 * size, x, y + 2.25 * size - 2.4, z, this.ironMaterial, 6);
      box(`banner-${x}-${z}`, 2.6 * size, 1.5 * size, 0.05, x + 1.35 * size, y + 1.2 * size, z, banner);
    }
    // Hanging banners either side of the gate.
    for (const s of [-1, 1]) {
      box(`gate-banner-${s}`, 2, 6, 0.08, s * (gateHalf + 2.4), 8.5, ghFront - 0.6, banner);
      box(`gate-banner-rod-${s}`, 2.4, 0.12, 0.12, s * (gateHalf + 2.4), 11.55, ghFront - 0.6, this.ironMaterial);
    }

    const merged = Mesh.MergeMeshes(this.dressed(parts), true, true, undefined, false, true);
    if (merged) {
      merged.name = "building-palace-gate";
      merged.position = new Vector3(CASTLE.x, groundY, CASTLE.z);
      merged.checkCollisions = true;
      merged.receiveShadows = true;
      merged.freezeWorldMatrix();
      this.shadows?.addShadowCaster(merged);
    }
    void b;
  }
  private castleBanner: LitMaterial | null = null;
  private castleStone: Material | null = null;

  /**
   * The Rathaus (town hall) — the second of Kushtar's three signature buildings (palace, Rathaus, ancient library), in the
   * Adelsviertel's luxury stone. Built up as a real civic hall rather than a block (2026-11-11): a stone plinth and front steps; an
   * arcaded loggia along the ground floor with a balustraded gallery over it; two upper storeys of framed windows (sills, lintels,
   * keystones) round all four sides; string courses, a deep cornice and quoined corners; a steep slate roof with dormers, chimneys and
   * a ridge cresting, closed at each end by a stepped gable; and the clock tower rising off the entrance (+Z) face — portal, banners,
   * clock faces on three sides, an open belfry with its bell, corner pinnacles, an eight-sided spire, a gilded ball and a flag.
   */
  private buildRathaus(b: BuildingPlacement) {
    const groundY = sampleTerrainHeight(b.position.x, b.position.z);
    const W = b.width;
    const D = b.depth;
    const H = b.height;
    const F = 0.5;
    const luxury = this.districtMaterials.get("noble");
    const wallMat = luxury?.luxuryWall ?? this.roofMaterial;
    const roofMat = luxury?.luxuryRoof ?? this.roofMaterial;
    if (wallMat instanceof StandardMaterial || wallMat instanceof PBRMaterial) wallMat.backFaceCulling = false;
    const smooth = (name: string, color: [number, number, number], roughness: number, metallic = 0) => {
      const m = new PBRMaterial(`rathaus-${name}`, this.scene);
      m.albedoColor = new Color3(...color);
      m.roughness = roughness;
      m.metallic = metallic;
      m.backFaceCulling = false;
      return m;
    };
    const trim = smooth("trim", [0.7, 0.65, 0.55], 0.6);
    const gold = smooth("gold", [0.85, 0.66, 0.25], 0.35, 0.85);
    const banner = smooth("banner", [0.42, 0.06, 0.07], 0.8);
    const dark = smooth("dark", [0.05, 0.045, 0.04], 0.9);
    const clockFace = smooth("clockface", [0.9, 0.86, 0.75], 0.5);

    const parts: Mesh[] = [];
    const box = (name: string, w: number, h: number, d: number, x: number, y: number, z: number, material: Material, uv = false) => {
      const m = createBox(`rathaus-${name}`, { width: w, height: h, depth: d }, this.scene);
      m.position.set(x, y, z);
      m.material = material;
      if (uv) applyWorldScaledUV(m, BUILDING_TEXTURE_TILE_SIZE);
      parts.push(m);
      return m;
    };
    const cyl = (name: string, diameter: number, h: number, x: number, y: number, z: number, material: Material, tessellation = 12, diameterTop = diameter) => {
      const m = MeshBuilder.CreateCylinder(`rathaus-${name}`, { diameterTop, diameterBottom: diameter, height: h, tessellation }, this.scene);
      m.position.set(x, y, z);
      m.material = material;
      parts.push(m);
      return m;
    };

    // ---- The plinth, the body, its bands and corners ----
    parts.push(this.foundationPart(W, D, F, "rathaus"));
    box("plinth-band", W + 0.5, 0.35, D + 0.5, 0, F - 0.05, 0, trim);
    box("wall", W, H, D, 0, F + H / 2, 0, wallMat, true);
    const floor1 = F + 4.4;
    const floor2 = F + 7.8;
    box("course-1", W + 0.3, 0.28, D + 0.3, 0, floor1, 0, trim);
    box("course-2", W + 0.24, 0.2, D + 0.24, 0, floor2, 0, trim);
    box("cornice", W + 0.9, 0.45, D + 0.9, 0, F + H + 0.05, 0, trim);
    box("cornice-under", W + 0.5, 0.22, D + 0.5, 0, F + H - 0.28, 0, trim);
    // Quoins: alternating long and short dressed blocks up every corner.
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        for (let i = 0, y = F + 0.2; y < F + H - 0.5; i++, y += 0.62) {
          const long = i % 2 === 0;
          box(`quoin-${sx}-${sz}-${i}`, long ? 0.95 : 0.55, 0.5, long ? 0.55 : 0.95, sx * (W / 2 - (long ? 0.4 : 0.2)), y + 0.25, sz * (D / 2 - (long ? 0.2 : 0.4)), trim);
        }

    // ---- The clock tower's footprint (it rises off the front face, through the roof) ----
    const TW = Math.min(W, D) * 0.37;
    const towerZ = D / 2 + 0.2;
    const towerFront = towerZ + TW / 2;

    // ---- Windows, all round: glass (framed by `dressed` on computers), a sill, a lintel and a keystone ----
    const windowAt = (name: string, x: number, y: number, z: number, w: number, h: number, alongX: boolean, out: number) => {
      const t = 0.12;
      const px = alongX ? x : x + out * 0.02;
      const pz = alongX ? z + out * 0.02 : z;
      box(`${name}-glass`, alongX ? w : t, h, alongX ? t : w, px, y, pz, this.glassMaterial);
      const sx = alongX ? w + 0.5 : 0.36;
      const sz = alongX ? 0.36 : w + 0.5;
      box(`${name}-sill`, sx, 0.16, sz, alongX ? x : x + out * 0.12, y - h / 2 - 0.1, alongX ? z + out * 0.12 : z, trim);
      box(`${name}-lintel`, sx, 0.26, sz, alongX ? x : x + out * 0.1, y + h / 2 + 0.15, alongX ? z + out * 0.1 : z, trim);
      box(`${name}-key`, alongX ? 0.32 : 0.3, 0.42, alongX ? 0.3 : 0.32, alongX ? x : x + out * 0.16, y + h / 2 + 0.24, alongX ? z + out * 0.16 : z, trim);
    };
    const frontXs = [3.9, 5.95, 8.0].filter((x) => x < W / 2 - 1).flatMap((x) => [-x, x]);
    const backXs = [-8, -5.6, -3.2, -1, 1, 3.2, 5.6, 8].filter((x) => Math.abs(x) < W / 2 - 1);
    const sideZs = [-D / 2 + 2.6, 0, D / 2 - 2.6];
    for (const [floor, y, w, h] of [
      [1, F + 6.05, 1.25, 2.3],
      [2, F + 9.35, 1.1, 1.75],
    ] as const) {
      for (const x of frontXs) windowAt(`win-f${floor}-${x}`, x, y, D / 2, w, h, true, 1);
      for (const x of backXs) windowAt(`win-b${floor}-${x}`, x, y, -D / 2, w, h, true, -1);
      for (const s of [-1, 1]) for (const z of sideZs) windowAt(`win-s${floor}-${s}-${z}`, s * (W / 2), y, z, w, h, false, s);
    }
    // The ground floor: tall windows behind the arcade, round the back and the sides.
    for (const x of frontXs) windowAt(`win-g-${x}`, x, F + 2.1, D / 2, 1.3, 2.4, true, 1);
    for (const x of backXs) windowAt(`win-gb-${x}`, x, F + 2.1, -D / 2, 1.2, 2, true, -1);
    for (const s of [-1, 1]) for (const z of sideZs) windowAt(`win-gs-${s}-${z}`, s * (W / 2), F + 2.1, z, 1.2, 2, false, s);

    // ---- The arcade (a loggia of piers along the front, either side of the tower) and the gallery over it ----
    const arcadeZ = D / 2 + 1.25;
    const arcadeDepth = 2.5;
    const arcadeTop = floor1 - 0.15;
    for (const s of [-1, 1]) {
      const from = TW / 2 + 0.2;
      const to = W / 2;
      const span = to - from;
      const bays = Math.max(2, Math.round(span / 2.4));
      for (let i = 0; i <= bays; i++) {
        const x = s * (from + (span * i) / bays);
        box(`pier-${s}-${i}`, 0.75, arcadeTop - F, 0.75, x - s * (i === bays ? 0.38 : 0), F + (arcadeTop - F) / 2, arcadeZ + 0.85, trim);
        box(`pier-base-${s}-${i}`, 0.95, 0.35, 0.95, x - s * (i === bays ? 0.38 : 0), F + 0.17, arcadeZ + 0.85, trim);
        box(`pier-cap-${s}-${i}`, 0.95, 0.25, 0.95, x - s * (i === bays ? 0.38 : 0), arcadeTop - 0.7, arcadeZ + 0.85, trim);
        // Corbels under the fascia, either side of the pier: a rounded-arch look without the arch's polygons.
        if (i < bays) {
          const mid = s * (from + (span * (i + 0.5)) / bays);
          box(`arch-${s}-${i}`, span / bays - 0.75, 0.5, 0.4, mid, arcadeTop - 0.3, arcadeZ + 0.95, trim);
          box(`arch-key-${s}-${i}`, 0.34, 0.62, 0.48, mid, arcadeTop - 0.45, arcadeZ + 1.0, trim);
        }
      }
      const cx = s * (from + span / 2);
      box(`arcade-floor-${s}`, span, F + 0.1, arcadeDepth, cx, (F + 0.1) / 2, arcadeZ, trim);
      box(`arcade-ceiling-${s}`, span, 0.4, arcadeDepth + 0.3, cx, arcadeTop + 0.2, arcadeZ, wallMat, true);
      box(`gallery-fascia-${s}`, span + 0.1, 0.35, 0.25, cx, arcadeTop + 0.5, arcadeZ + arcadeDepth / 2 + 0.05, trim);
      // The gallery's balustrade.
      box(`gallery-rail-${s}`, span, 0.14, 0.3, cx, arcadeTop + 1.35, arcadeZ + arcadeDepth / 2 - 0.1, trim);
      box(`gallery-plinth-${s}`, span, 0.14, 0.3, cx, arcadeTop + 0.47, arcadeZ + arcadeDepth / 2 - 0.1, trim);
      for (let x = from + 0.3; x < to - 0.1; x += 0.42) cyl(`baluster-${s}-${x.toFixed(2)}`, 0.16, 0.75, s * x, arcadeTop + 0.92, arcadeZ + arcadeDepth / 2 - 0.1, trim, 6, 0.11);
      for (const zz of [arcadeZ - 0.1]) box(`gallery-end-${s}`, 0.3, 0.95, arcadeDepth - 0.1, s * (to - 0.15), arcadeTop + 0.9, zz, trim);
    }

    // ---- The roof: two steep slate slopes, ridge along the width, a stepped gable at each end ----
    const peak = 6.4;
    const ov = 0.45;
    const halfD = D / 2 + ov;
    const roofBase = F + H + 0.25;
    const slope = Math.hypot(halfD, peak);
    const angle = Math.atan2(peak, halfD);
    const roofW = W - 0.6;
    for (const s of [-1, 1]) {
      const slab = box(`roof-${s}`, roofW, 0.18, slope, 0, roofBase + peak / 2, (s * halfD) / 2, roofMat);
      slab.rotation.x = s * angle;
    }
    box("roof-fill", roofW - 0.1, peak * 0.5, D * 0.5, 0, roofBase + peak * 0.25, 0, dark); // (inside, so no sky shows through the slopes' joint)
    box("ridge", roofW + 0.1, 0.22, 0.32, 0, roofBase + peak + 0.05, 0, trim);
    for (let x = -roofW / 2 + 1; x <= roofW / 2 - 1; x += 1.4) cyl(`cresting-${x.toFixed(1)}`, 0.14, 0.55, x, roofBase + peak + 0.4, 0, gold, 4, 0.02);
    const steps = 6;
    for (const s of [-1, 1]) {
      const gx = s * (W / 2 - 0.15);
      for (let i = 0; i < steps; i++) {
        const y0 = roofBase - 0.25 + (i * (peak + 0.6)) / steps;
        const h = (peak + 0.6) / steps;
        const half = halfD * (1 - i / steps) + 0.1;
        box(`gable-${s}-${i}`, 0.7, h, half * 2, gx, y0 + h / 2, 0, wallMat, true);
        box(`gable-coping-${s}-${i}`, 0.95, 0.16, 0.5, gx, y0 + h + 0.08, half - 0.15, trim);
        box(`gable-coping-b-${s}-${i}`, 0.95, 0.16, 0.5, gx, y0 + h + 0.08, -half + 0.15, trim);
        if (i % 2 === 0) for (const zs of [-1, 1]) cyl(`gable-finial-${s}-${i}-${zs}`, 0.3, 0.7, gx, y0 + h + 0.5, zs * (half - 0.15), trim, 4, 0.04);
      }
      box(`gable-top-${s}`, 0.95, 0.9, 0.9, gx, roofBase + peak + 0.75, 0, trim);
      cyl(`gable-spike-${s}`, 0.5, 1.4, gx, roofBase + peak + 1.9, 0, roofMat, 4, 0);
      // A small round window up in each gable.
      const ow = cyl(`gable-oculus-${s}`, 1.2, 0.12, gx + s * 0.36, roofBase + peak * 0.35, 0, this.glassMaterial, 16);
      ow.rotation.z = Math.PI / 2;
      const ring = MeshBuilder.CreateTorus(`rathaus-oculus-ring-${s}`, { diameter: 1.25, thickness: 0.16, tessellation: 16 }, this.scene);
      ring.position.set(gx + s * 0.4, roofBase + peak * 0.35, 0);
      ring.rotation.z = Math.PI / 2;
      ring.material = trim;
      parts.push(ring);
    }
    // Dormers on both slopes (not where the tower goes up through the front one), each its own little gabled roof.
    const roofYAt = (z: number) => roofBase + peak * (1 - Math.abs(z) / halfD);
    for (const zs of [-1, 1]) {
      for (const x of [-7, -3.8, 3.8, 7].filter((v) => Math.abs(v) < W / 2 - 2)) {
        if (zs > 0 && Math.abs(x) < TW / 2 + 1) continue;
        const dz = zs * halfD * 0.5;
        const dy = roofYAt(dz);
        box(`dormer-${zs}-${x}`, 1.5, 2.2, 2, x, dy, dz, wallMat, true);
        box(`dormer-glass-${zs}-${x}`, 0.9, 0.9, 0.1, x, dy + 0.35, dz + zs * 1.02, this.glassMaterial);
        box(`dormer-sill-${zs}-${x}`, 1.2, 0.12, 0.3, x, dy - 0.15, dz + zs * 1.1, trim);
        for (const part of this.gableRoofParts(1.5, 2, 0.75, 0.12, dy + 1.1, roofMat, wallMat, `rathaus-dormer-roof-${zs}-${x}`)) {
          part.position.x += x;
          part.position.z += dz;
          parts.push(part);
        }
      }
    }
    // Two chimneys on the back slope.
    for (const x of [-W / 2 + 3.2, W / 2 - 3.2]) {
      const cz = -halfD * 0.35;
      box(`chimney-${x}`, 0.9, 2.6, 0.9, x, roofYAt(cz) + 0.9, cz, wallMat, true);
      box(`chimney-cap-${x}`, 1.15, 0.22, 1.15, x, roofYAt(cz) + 2.25, cz, trim);
    }

    // ---- The clock tower ----
    const shaftTop = roofBase + peak + 3.2;
    box("tower", TW, shaftTop, TW, 0, shaftTop / 2, towerZ, wallMat, true);
    box("tower-plinth", TW + 0.5, 0.9, TW + 0.5, 0, 0.45, towerZ, trim);
    for (const y of [floor1, F + H + 0.05, roofBase + peak - 0.4]) box(`tower-course-${y.toFixed(1)}`, TW + 0.35, 0.3, TW + 0.35, 0, y, towerZ, trim);
    // Its quoins.
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        for (let i = 0, y = 1; y < shaftTop - 0.6; i++, y += 0.7) {
          const long = i % 2 === 0;
          box(`tower-quoin-${sx}-${sz}-${i}`, long ? 0.8 : 0.5, 0.55, long ? 0.5 : 0.8, sx * (TW / 2 - (long ? 0.3 : 0.15)), y + 0.28, towerZ + sz * (TW / 2 - (long ? 0.15 : 0.3)), trim);
        }
    // The portal: a deep doorway, its frame, a hood over it and steps up to it.
    const doorW = 2.3;
    const doorH = 3.6;
    box("portal-door", doorW, doorH, 0.12, 0, F + doorH / 2, towerFront + 0.02, this.doorMaterial);
    for (const s of [-1, 1]) {
      box(`portal-jamb-${s}`, 0.5, doorH + 0.3, 0.45, s * (doorW / 2 + 0.25), F + (doorH + 0.3) / 2, towerFront + 0.15, trim);
      cyl(`portal-column-${s}`, 0.38, doorH, s * (doorW / 2 + 0.75), F + doorH / 2, towerFront + 0.3, trim, 10);
      cyl(`portal-lamp-${s}`, 0.32, 0.55, s * (doorW / 2 + 0.75), F + doorH + 0.75, towerFront + 0.42, gold, 6, 0.42);
    }
    box("portal-lintel", doorW + 2.3, 0.45, 0.65, 0, F + doorH + 0.25, towerFront + 0.25, trim);
    box("portal-hood", doorW + 2.7, 0.22, 1.1, 0, F + doorH + 0.58, towerFront + 0.45, roofMat);
    box("portal-key", 0.55, 0.7, 0.5, 0, F + doorH + 0.05, towerFront + 0.2, trim);
    for (let i = 0; i < 3; i++) {
      const h = (F * (3 - i)) / 3;
      const d = 0.4 * (i + 1);
      box(`portal-step-${i}`, doorW + 2.6 + i * 0.5, h, d, 0, h / 2, towerFront + d / 2, trim);
    }
    // Banners down its front, either side of a tall window over the door.
    windowAt("tower-win", 0, floor1 + 2.2, towerFront, 1.1, 2.4, true, 1);
    for (const s of [-1, 1]) {
      box(`banner-${s}`, 0.85, 3.4, 0.06, s * (TW / 2 - 0.85), floor1 + 1.95, towerFront + 0.06, banner);
      box(`banner-rod-${s}`, 1.1, 0.08, 0.1, s * (TW / 2 - 0.85), floor1 + 3.7, towerFront + 0.1, gold);
      box(`banner-hem-${s}`, 0.85, 0.12, 0.08, s * (TW / 2 - 0.85), floor1 + 0.3, towerFront + 0.07, gold);
    }
    // Narrow windows up the shaft's sides.
    for (const s of [-1, 1]) windowAt(`tower-side-win-${s}`, s * (TW / 2), F + H - 1.2, towerZ + TW * 0.25, 0.7, 1.6, false, s);
    windowAt("tower-win-2", 0, F + H + 1.4, towerFront, 0.8, 1.6, true, 1);
    // The clock, on three faces: a dial, its ring, twelve hour marks and two hands.
    const clockY = shaftTop - 2.1;
    const R = TW * 0.28;
    const faces: [number, number, number][] = [
      [0, towerFront, 0],
      [-TW / 2, towerZ, -Math.PI / 2],
      [TW / 2, towerZ, Math.PI / 2],
    ];
    for (const [fx, fz, yaw] of faces) {
      const n = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
      const at = (d: number) => new Vector3(fx + n.x * d, clockY, fz + n.z * d);
      const dial = cyl(`clock-${yaw}`, R * 2, 0.12, 0, 0, 0, clockFace, 24);
      dial.position.copyFrom(at(0.06));
      dial.rotation.set(Math.PI / 2, yaw, 0);
      const ring = MeshBuilder.CreateTorus(`rathaus-clock-ring-${yaw}`, { diameter: R * 2.05, thickness: 0.2, tessellation: 24 }, this.scene);
      ring.position.copyFrom(at(0.12));
      ring.rotation.set(Math.PI / 2, yaw, 0);
      ring.material = gold;
      parts.push(ring);
      const surround = box(`clock-surround-${yaw}`, R * 2.6, R * 2.6, 0.2, 0, 0, 0, trim);
      surround.position.copyFrom(at(0.0));
      surround.rotation.y = yaw;
      const right = new Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
      for (let h = 0; h < 12; h++) {
        const a = (h / 12) * Math.PI * 2;
        const mk = box(`clock-mark-${yaw}-${h}`, 0.08, h % 3 === 0 ? 0.3 : 0.18, 0.06, 0, 0, 0, dark);
        mk.position.copyFrom(at(0.15).add(right.scale(Math.sin(a) * R * 0.82)).add(new Vector3(0, Math.cos(a) * R * 0.82, 0)));
        mk.rotation.set(0, yaw, -a);
      }
      // (Ten past ten — the clockmaker's hour.)
      for (const [len, a, w] of [
        [R * 0.55, -Math.PI / 3, 0.12],
        [R * 0.8, Math.PI / 3.6, 0.08],
      ] as const) {
        const hand = box(`clock-hand-${yaw}-${len.toFixed(2)}`, w, len, 0.05, 0, 0, 0, dark);
        hand.position.copyFrom(at(0.18).add(right.scale(Math.sin(a) * len * 0.5)).add(new Vector3(0, Math.cos(a) * len * 0.5, 0)));
        hand.rotation.set(0, yaw, -a);
      }
    }
    // The belfry: an open stage on corner piers, the bell hung inside, a balustrade round its floor.
    const belfryH = 3.6;
    const belfryY = shaftTop;
    box("belfry-floor", TW + 0.6, 0.35, TW + 0.6, 0, belfryY + 0.17, towerZ, trim);
    box("belfry-core", TW * 0.45, belfryH, TW * 0.45, 0, belfryY + belfryH / 2, towerZ, dark);
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        box(`belfry-pier-${sx}-${sz}`, 0.85, belfryH, 0.85, sx * (TW / 2 - 0.42), belfryY + belfryH / 2, towerZ + sz * (TW / 2 - 0.42), wallMat, true);
        // The pinnacles at its corners.
        box(`pinnacle-base-${sx}-${sz}`, 0.7, 0.6, 0.7, sx * (TW / 2 + 0.05), belfryY + belfryH + 0.85, towerZ + sz * (TW / 2 + 0.05), trim);
        cyl(`pinnacle-${sx}-${sz}`, 0.65, 2, sx * (TW / 2 + 0.05), belfryY + belfryH + 2.15, towerZ + sz * (TW / 2 + 0.05), roofMat, 4, 0);
        cyl(`pinnacle-ball-${sx}-${sz}`, 0.2, 0.2, sx * (TW / 2 + 0.05), belfryY + belfryH + 3.2, towerZ + sz * (TW / 2 + 0.05), gold, 6);
      }
    for (const [ax, az, w, d] of [
      [0, TW / 2 - 0.05, TW - 1.6, 0.3],
      [0, -TW / 2 + 0.05, TW - 1.6, 0.3],
      [TW / 2 - 0.05, 0, 0.3, TW - 1.6],
      [-TW / 2 + 0.05, 0, 0.3, TW - 1.6],
    ] as const) {
      box(`belfry-rail-${ax}-${az}`, w, 0.14, d, ax, belfryY + 1.1, towerZ + az, trim);
      box(`belfry-arch-${ax}-${az}`, w, 0.55, d, ax, belfryY + belfryH - 0.3, towerZ + az, trim);
    }
    cyl("bell", 1.3, 1.2, 0, belfryY + belfryH - 1.35, towerZ + TW * 0.23, gold, 12, 0.6);
    box("belfry-cornice", TW + 0.9, 0.5, TW + 0.9, 0, belfryY + belfryH + 0.25, towerZ, trim);
    // The spire: eight-sided, slate, with a gilded ball, a cross-staff and a flag.
    const spireH = 8.5;
    const spire = cyl("spire", TW * 1.05, spireH, 0, belfryY + belfryH + 0.5 + spireH / 2, towerZ, roofMat, 8, 0);
    spire.rotation.y = Math.PI / 8;
    const spireTop = belfryY + belfryH + 0.5 + spireH;
    cyl("spire-collar", TW * 0.5, 0.35, 0, belfryY + belfryH + 0.5 + spireH * 0.55, towerZ, trim, 8, TW * 0.46);
    cyl("spire-ball", 0.55, 0.55, 0, spireTop + 0.15, towerZ, gold, 10);
    cyl("spire-staff", 0.08, 2.4, 0, spireTop + 1.3, towerZ, gold, 6);
    box("flag", 1.5, 0.85, 0.04, 0.78, spireTop + 2, towerZ, banner);

    const merged = Mesh.MergeMeshes(this.dressed(parts), true, true, undefined, false, true);
    if (merged) {
      merged.name = "building-rathaus-hall";
      merged.position = new Vector3(b.position.x, groundY, b.position.z);
      merged.checkCollisions = true;
      merged.receiveShadows = true;
      this.shadows?.addShadowCaster(merged);
    }
  }

  /**
   * The Ancient Library — after the palace the biggest building in
   * Eladoria, in the Adelsviertel's luxury stone (the Rathaus's pair). A
   * long reading hall with a lower wing down each side, a cornice round
   * the top, a deep colonnade before its doors (+Z, toward the plaza) and
   * a reading-hall dome on a drum ringed with columns.
   *
   * Not in the photographed stone the rest of the city is built of (its grain fought the light on so large and plain a front): smooth
   * dressed marble, ivory trim, a dome of green copper and dark glass — plain colours, no textures, rounder columns and dome.
   */
  private buildLibrary(b: BuildingPlacement) {
    const groundY = sampleTerrainHeight(b.position.x, b.position.z);
    const width = b.width;
    const depth = b.depth;
    const height = b.height;
    const foundationH = 0.5;
    const smooth = (name: string, color: [number, number, number], roughness: number, metallic = 0) => {
      const m = new PBRMaterial(`library-${name}`, this.scene);
      m.albedoColor = new Color3(...color);
      m.roughness = roughness;
      m.metallic = metallic;
      m.backFaceCulling = false;
      return m;
    };
    // (Fresher since 2026-11-11: its stone washed brighter, whiter trim, a livelier verdigris dome, the reading rooms warm-lit behind
    // their glass — and round it gardens, fountains, ivy, banners and lamps: see the end of this.)
    const wallMat = this.royalStoneMaterial().clone("library-stone");
    wallMat.albedoColor = new Color3(1.7, 1.6, 1.36);
    const stone = smooth("ivory", [0.88, 0.84, 0.75], 0.5);
    const roofMat = smooth("copper", [0.36, 0.66, 0.56], 0.4, 0.35);
    const glass = smooth("glass", [0.06, 0.06, 0.07], 0.12, 0.2);
    glass.emissiveColor = new Color3(0.2, 0.12, 0.04);

    const parts: Mesh[] = [];
    const box = (name: string, w: number, h: number, d: number, x: number, y: number, z: number, material: Material) => {
      const m = createBox(`library-${name}`, { width: w, height: h, depth: d }, this.scene);
      m.position.set(x, y, z);
      m.material = material;
      applyWorldScaledUV(m, BUILDING_TEXTURE_TILE_SIZE);
      parts.push(m);
      return m;
    };
    const cylinder = (name: string, diameter: number, h: number, x: number, y: number, z: number, material: Material, tessellation = 20, diameterTop = diameter) => {
      const m = MeshBuilder.CreateCylinder(`library-${name}`, { diameterTop, diameterBottom: diameter, height: h, tessellation }, this.scene);
      m.position.set(x, y, z);
      m.material = material;
      parts.push(m);
      return m;
    };

    parts.push(this.foundationPart(width, depth, foundationH, "library"));
    // The central hall, and a lower wing down each side.
    const hallW = width * 0.62;
    const wingW = (width - hallW) / 2;
    const wingH = height * 0.62;
    box("hall", hallW, height, depth, 0, foundationH + height / 2, 0, wallMat);
    box("hall-cornice", hallW + 1.2, 0.8, depth + 1.2, 0, foundationH + height + 0.4, 0, stone);
    for (const s of [-1, 1]) {
      const x = s * (hallW / 2 + wingW / 2);
      box(`wing-${s}`, wingW, wingH, depth - 2, x, foundationH + wingH / 2, -1, wallMat);
      box(`wing-cornice-${s}`, wingW + 0.8, 0.6, depth - 1.2, x + s * 0.4, foundationH + wingH + 0.3, -1, stone);
      // Tall arched-looking window bays down the wing's front: dark recesses framed in stone.
      for (let i = 0; i < 3; i++) {
        const wx = x + (i - 1) * (wingW / 3.2);
        box(`wing-window-${s}-${i}`, 1.4, wingH * 0.55, 0.3, wx, foundationH + wingH * 0.45, depth / 2 - 0.95, glass);
        box(`wing-window-frame-${s}-${i}`, 2, 0.35, 0.5, wx, foundationH + wingH * 0.75, depth / 2 - 0.9, stone);
      }
    }
    // Pilasters up the hall's corners.
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(`pilaster-${sx}-${sz}`, 1.4, height, 1.4, sx * (hallW / 2), foundationH + height / 2, sz * (depth / 2), stone);
    // The doors.
    box("door", 3.4, 6, 0.3, 0, foundationH + 3, depth / 2 + 0.05, this.doorMaterial);
    box("door-lintel", 4.6, 0.8, 0.6, 0, foundationH + 6.4, depth / 2 + 0.1, stone);

    // The colonnade before the doors: a floor, columns the hall's height, and a flat roof.
    const porchDepth = 3.2;
    const porchZ = depth / 2 + porchDepth / 2;
    const columnHeight = height * 0.78;
    box("porch-floor", hallW, foundationH, porchDepth, 0, foundationH / 2, porchZ, stone);
    const columnCount = Math.max(4, Math.round(hallW / 3));
    for (let i = 0; i < columnCount; i++) {
      const cx = -hallW / 2 + 1 + ((hallW - 2) / (columnCount - 1)) * i;
      cylinder(`column-${i}`, 0.9, columnHeight, cx, foundationH + columnHeight / 2, depth / 2 + porchDepth - 0.6, stone, 20);
      box(`column-capital-${i}`, 1.3, 0.4, 1.3, cx, foundationH + columnHeight - 0.2, depth / 2 + porchDepth - 0.6, stone);
    }
    box("porch-roof", hallW + 0.6, 0.6, porchDepth + 0.6, 0, foundationH + columnHeight + 0.3, porchZ, stone);
    box("porch-attic", hallW + 0.6, 1.4, 0.6, 0, foundationH + columnHeight + 1.3, depth / 2 + porchDepth, stone);

    // The reading-hall dome on its drum.
    const roofY = foundationH + height + 0.8;
    const domeDiameter = Math.min(hallW, depth) * 0.7;
    const drumH = 4.5;
    cylinder("drum", domeDiameter, drumH, 0, roofY + drumH / 2, 0, stone, 40);
    const ring = 14;
    for (let i = 0; i < ring; i++) {
      const a = (i / ring) * Math.PI * 2;
      const r = domeDiameter / 2 + 0.45;
      cylinder(`drum-column-${i}`, 0.5, drumH - 0.5, Math.sin(a) * r, roofY + (drumH - 0.5) / 2, Math.cos(a) * r, stone, 14);
    }
    cylinder("drum-cornice", domeDiameter + 2, 0.5, 0, roofY + drumH, 0, stone, 40);
    const dome = CreateHemisphere("library-dome", { diameter: domeDiameter, segments: 32 }, this.scene);
    dome.position.set(0, roofY + drumH + 0.25, 0);
    dome.material = roofMat;
    parts.push(dome);
    const lanternY = roofY + drumH + 0.25 + domeDiameter / 2 - 0.3;
    cylinder("lantern", 1.8, 2.2, 0, lanternY + 1.1, 0, stone, 10);
    cylinder("lantern-cap", 2.3, 1.6, 0, lanternY + 3, 0, roofMat, 10, 0);

    // ---- Alive: gilt, gardens, fountains, ivy, banners and lamps ----
    const gold = smooth("gold", [0.88, 0.7, 0.3], 0.32, 0.9);
    const leaf = smooth("leaf", [0.15, 0.36, 0.11], 0.85);
    const leafLight = smooth("leaf-light", [0.27, 0.5, 0.16], 0.85);
    const ivy = smooth("ivy", [0.11, 0.29, 0.09], 0.9);
    const bark = smooth("bark", [0.27, 0.18, 0.11], 0.9);
    const soil = smooth("soil", [0.19, 0.13, 0.08], 1);
    const water = smooth("water", [0.16, 0.38, 0.46], 0.06, 0.15);
    const banner = smooth("banner", [0.08, 0.34, 0.27], 0.8);
    const lamp = smooth("lamp", [1, 0.85, 0.55], 1);
    lamp.emissiveColor = new Color3(1, 0.75, 0.38);
    const blooms = [smooth("bloom-red", [0.78, 0.12, 0.14], 0.7), smooth("bloom-gold", [0.96, 0.76, 0.18], 0.7), smooth("bloom-violet", [0.52, 0.26, 0.74], 0.7), smooth("bloom-white", [0.95, 0.93, 0.88], 0.7)];
    const sphere = (name: string, d: number, x: number, y: number, z: number, material: Material, segments = 4) => {
      const m = MeshBuilder.CreateSphere(`library-${name}`, { diameter: d, segments }, this.scene);
      m.position.set(x, y, z);
      m.material = material;
      parts.push(m);
      return m;
    };
    const jitter = (i: number) => Math.sin(i * 12.9898) * 0.5 + 0.5;
    // Gilt: a band round the drum, the lantern's ball and finial, the column capitals' collars.
    cylinder("drum-gilt", domeDiameter + 2.15, 0.2, 0, roofY + drumH + 0.32, 0, gold, 40);
    sphere("lantern-ball", 0.9, 0, lanternY + 4.05, 0, gold, 8);
    cylinder("lantern-finial", 0.12, 1.6, 0, lanternY + 5.2, 0, gold, 6, 0.02);
    for (let i = 0; i < columnCount; i++) {
      const cx = -hallW / 2 + 1 + ((hallW - 2) / (columnCount - 1)) * i;
      cylinder(`column-collar-${i}`, 1.05, 0.16, cx, foundationH + columnHeight - 0.5, depth / 2 + porchDepth - 0.6, gold, 16);
    }
    // Banners down the hall's front, over the porch roof.
    for (const s of [-1, 1]) {
      const bx = s * (hallW / 2 - 1.7);
      box(`banner-${s}`, 1.3, 4.6, 0.06, bx, foundationH + height - 2.7, depth / 2 + 0.06, banner);
      box(`banner-rod-${s}`, 1.6, 0.1, 0.12, bx, foundationH + height - 0.35, depth / 2 + 0.1, gold);
      box(`banner-hem-${s}`, 1.3, 0.14, 0.08, bx, foundationH + height - 4.95, depth / 2 + 0.08, gold);
      sphere(`banner-emblem-${s}`, 0.6, bx, foundationH + height - 2.4, depth / 2 + 0.12, gold, 6).scaling.z = 0.25;
    }
    // Before each wing: a planter of clipped hedge and flowers, a fountain, two young trees, a bench and lamp posts.
    for (const s of [-1, 1]) {
      const wingFront = depth / 2 - 2;
      const xc = s * (hallW / 2 + wingW / 2);
      box(`planter-${s}`, wingW - 0.6, 0.65, 1.8, xc, 0.32, wingFront + 1.0, stone);
      box(`planter-soil-${s}`, wingW - 0.9, 0.08, 1.5, xc, 0.66, wingFront + 1.0, soil);
      box(`hedge-${s}`, wingW - 1.2, 0.75, 0.8, xc, 1.05, wingFront + 0.75, leaf);
      for (let i = 0; i < 16; i++) {
        const fx = xc - (wingW - 1.4) / 2 + ((wingW - 1.4) * i) / 15;
        sphere(`bloom-${s}-${i}`, 0.26 + jitter(i + s * 7) * 0.14, fx, 0.82 + jitter(i * 3 + s) * 0.12, wingFront + 1.45 + (jitter(i * 5) - 0.5) * 0.2, blooms[(i + (s > 0 ? 1 : 0)) % blooms.length], 3);
      }
      // The fountain: a round basin, water, a pedestal and its bowl.
      const fx = xc + s * 0.7;
      const fz = wingFront + 4.6;
      cylinder(`fountain-basin-${s}`, 3, 0.55, fx, 0.27, fz, stone, 24);
      cylinder(`fountain-water-${s}`, 2.7, 0.06, fx, 0.52, fz, water, 24);
      cylinder(`fountain-lip-${s}`, 3.1, 0.1, fx, 0.58, fz, stone, 24);
      cylinder(`fountain-pedestal-${s}`, 0.45, 1.3, fx, 1.1, fz, stone, 12, 0.3);
      cylinder(`fountain-bowl-${s}`, 1.3, 0.3, fx, 1.85, fz, stone, 16, 0.4);
      cylinder(`fountain-bowl-water-${s}`, 1.15, 0.04, fx, 2.0, fz, water, 16);
      sphere(`fountain-finial-${s}`, 0.3, fx, 2.2, fz, gold, 8);
      this.libraryFountainSpray(new Vector3(b.position.x + fx, groundY + 2.25, b.position.z + fz));
      // Two young trees and a bench by the fountain.
      for (const [tx, tz, k] of [
        [s * (hallW / 2 + 0.9), wingFront + 4.4, 0],
        [s * (width / 2 - 0.6), wingFront + 3.2, 1],
      ] as const) {
        cylinder(`tree-trunk-${s}-${k}`, 0.32, 2.6, tx, 1.3, tz, bark, 8, 0.22);
        cylinder(`tree-bed-${s}-${k}`, 1.3, 0.3, tx, 0.15, tz, stone, 12);
        for (let j = 0; j < 4; j++) {
          const a = j * 2.1 + k;
          sphere(`tree-crown-${s}-${k}-${j}`, 1.6 - j * 0.15, tx + Math.sin(a) * 0.45, 3.1 + j * 0.35, tz + Math.cos(a) * 0.45, j % 2 ? leafLight : leaf, 5);
        }
      }
      box(`bench-seat-${s}`, 0.6, 0.1, 1.9, s * (width / 2 - 0.5), 0.5, wingFront + 5.6, bark);
      box(`bench-back-${s}`, 0.1, 0.5, 1.9, s * (width / 2 - 0.25), 0.8, wingFront + 5.6, bark);
      for (const dz of [-0.75, 0.75]) box(`bench-leg-${s}-${dz}`, 0.5, 0.45, 0.12, s * (width / 2 - 0.5), 0.22, wingFront + 5.6 + dz, stone);
      // Lamp posts at the porch steps.
      const lx = s * (hallW / 2 - 0.4);
      const lz = depth / 2 + porchDepth + 0.5;
      cylinder(`lamp-post-${s}`, 0.16, 3.2, lx, 1.6, lz, gold, 8, 0.1);
      box(`lamp-${s}`, 0.42, 0.55, 0.42, lx, 3.45, lz, lamp);
      cylinder(`lamp-cap-${s}`, 0.65, 0.35, lx, 3.9, lz, gold, 4, 0);
    }
    // Ivy climbing the wings' outer corners and the hall's front corners.
    const ivyAt = (name: string, x: number, z: number, up: number, out: number, faceX: boolean) => {
      for (let i = 0; i < 9; i++) {
        const h = 0.8 + jitter(i + x) * 1.1;
        const y = 0.4 + (up * i) / 9 + h / 2;
        if (y > up) break;
        const w = 0.6 + jitter(i * 7 + z) * 1.2 * (1 - i / 12);
        const dx = (jitter(i * 3 + x * 2) - 0.5) * 0.8;
        if (faceX) box(`ivy-${name}-${i}`, 0.12, h, w, x + out * 0.05, y, z + dx, ivy);
        else box(`ivy-${name}-${i}`, w, h, 0.12, x + dx, y, z + out * 0.05, ivy);
      }
    };
    for (const s of [-1, 1]) {
      ivyAt(`wing-${s}`, s * (width / 2 - 0.6), depth / 2 - 2, wingH * 0.85, 1, false);
      ivyAt(`side-${s}`, s * (width / 2), depth / 2 - 3.5, wingH * 0.75, s, true);
      ivyAt(`side-back-${s}`, s * (width / 2), -depth / 2 + 3, wingH * 0.6, s, true);
    }

    const merged = Mesh.MergeMeshes(this.dressed(parts), true, true, undefined, false, true);
    if (merged) {
      merged.name = "building-ancient-library";
      merged.position = new Vector3(b.position.x, groundY, b.position.z);
      merged.checkCollisions = true;
      merged.receiveShadows = true;
      this.shadows?.addShadowCaster(merged);
    }
  }

  /** A soft round spark, shared by the buildings' little particle effects (fountain spray, brazier flames, the Hall's motes). */
  private sparkTex: DynamicTexture | null = null;
  private sparkTexture(): DynamicTexture {
    if (this.sparkTex) return this.sparkTex;
    const t = new DynamicTexture("building-spark", { width: 64, height: 64 }, this.scene, false);
    const ctx = t.getContext();
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.4, "rgba(255,255,255,0.55)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    t.hasAlpha = true;
    t.update();
    this.sparkTex = t;
    return t;
  }

  /** Whether the buildings' little particle effects run at all (not on the lightest phone settings). */
  private static effectsOn(): boolean {
    return QUALITY.name === "high" || QUALITY.name === "low";
  }

  /** The library fountains' spray: water thrown up from the bowl, falling back into the basin. */
  private libraryFountainSpray(at: Vector3) {
    if (!CityBuilder.effectsOn()) return;
    const ps = new ParticleSystem("library-fountain", 90, this.scene);
    ps.particleTexture = this.sparkTexture();
    ps.emitter = at;
    ps.minEmitBox = new Vector3(-0.05, 0, -0.05);
    ps.maxEmitBox = new Vector3(0.05, 0, 0.05);
    ps.color1 = new Color4(0.85, 0.95, 1, 0.75);
    ps.color2 = new Color4(0.7, 0.85, 0.95, 0.6);
    ps.colorDead = new Color4(0.7, 0.85, 0.95, 0);
    ps.minSize = 0.08;
    ps.maxSize = 0.18;
    ps.minLifeTime = 0.7;
    ps.maxLifeTime = 1;
    ps.direction1 = new Vector3(-0.7, 3.4, -0.7);
    ps.direction2 = new Vector3(0.7, 4, 0.7);
    ps.minEmitPower = 0.8;
    ps.maxEmitPower = 1.1;
    ps.gravity = new Vector3(0, -9, 0);
    ps.emitRate = QUALITY.name === "high" ? 70 : 35;
    ps.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    ps.start();
  }

  /**
   * Bargeboard (the raking trim boards along each gable end's sloped
   * edges), ridge (the beam along the peak, where the two slopes meet),
   * and eaves (trim along each slope's lower, overhanging edge) — the
   * decorative roof-edge detailing every Handelsviertel building gets.
   * Reuses the same halfWidth/slopeLength/angle geometry gableRoofParts
   * itself computes, so this trim aligns with the actual roof slabs
   * it's decorating rather than being independently guessed at.
   *
   * Sized to sit flush against the roof surface rather than protrude
   * above/beyond it — the depth padding (was +0.3 on ridge/eaves,
   * +0.05 on the bargeboard's own Z offset) was pushing the trim
   * visibly past the roof's own gable-end caps, which read as the trim
   * "standing out on top" of the roof rather than tracing its edges.
   */
  private buildRoofTrimParts(width: number, depth: number, peakHeight: number, overhang: number, baseHeight: number, trimMat: Material, namePrefix: string): Mesh[] {
    const halfWidth = width / 2 + overhang;
    const slopeLength = Math.sqrt(halfWidth * halfWidth + peakHeight * peakHeight);
    const angle = Math.atan2(peakHeight, halfWidth);
    const roofDepth = depth + overhang * 2;
    const parts: Mesh[] = [];

    // Ridge — sits just barely proud of the peak (0.03 above, was
    // implicitly ~0.06 via a thicker 0.12 box) rather than ballooning
    // above the roof surface.
    const ridge = createBox(`${namePrefix}-ridge`, { width: 0.16, height: 0.06, depth: roofDepth + 0.05 }, this.scene);
    ridge.position.set(0, baseHeight + peakHeight + 0.02, 0);
    ridge.material = trimMat;
    parts.push(ridge);

    // Eaves — a thin strip along each slope's lower (overhang) edge,
    // flush with the roof's own overhang depth (+0.05 margin, was +0.3).
    [-1, 1].forEach((side) => {
      const eave = createBox(`${namePrefix}-eave-${side}`, { width: 0.2, height: 0.05, depth: roofDepth + 0.05 }, this.scene);
      eave.position.set(side * halfWidth, baseHeight + 0.02, 0);
      eave.material = trimMat;
      parts.push(eave);
    });

    // Bargeboard — a raking trim board following each slope's own
    // length/angle, at both gable ends (front and back), sitting right
    // against the gable-end cap (+0.02 margin, was +0.05) rather than
    // floating visibly past it.
    [-1, 1].forEach((zSide) => {
      [-1, 1].forEach((xSide) => {
        const barge = createBox(`${namePrefix}-barge-${zSide}-${xSide}`, { width: slopeLength, height: 0.06, depth: 0.08 }, this.scene);
        // Matches gableRoofParts' own left/right rotation sign exactly
        // (+angle for negative X, -angle for positive X).
        barge.rotation.z = xSide > 0 ? -angle : angle;
        barge.position.set((xSide * halfWidth) / 2, baseHeight + peakHeight / 2, zSide * (roofDepth / 2 + 0.02));
        barge.material = trimMat;
        parts.push(barge);
      });
    });

    return parts;
  }

  private shopSignMaterials = new Map<string, LitMaterial>();
  private static readonly SHOP_NAMES = ["Kush Emporium", "Green Leaf Trading", "Haze & Co.", "The Budshop", "Kushtar Market Goods", "Greenhouse Wares"];
  /** Pixel size of every shop sign texture — also its aspect ratio in the world. */
  private static readonly SHOP_SIGN_PX = { width: 512, height: 224 };

  /**
   * One shared, self-lit material per sign text — a dark storefront board
   * with bright white lettering that reads clearly by day, at night and
   * from a distance (the glow layer picks up its emissive texture). Cached
   * per name, so however many shops there are, there's one material and
   * texture per distinct name.
   */
  private getShopSignMaterial(name: string): LitMaterial {
    let mat = this.shopSignMaterials.get(name);
    if (!mat) {
      const texture = createShopSignTexture(this.scene, name, CityBuilder.SHOP_SIGN_PX.width, CityBuilder.SHOP_SIGN_PX.height);
      mat = new LitMaterial(`shopSignMat-${name}`, this.scene);
      mat.diffuseTexture = texture;
      mat.emissiveTexture = texture;
      mat.emissiveColor = new Color3(0.22, 0.22, 0.22); // (lit a little from within, readable in the shade — not a lamp)
      mat.specularColor = Color3.Black();
      this.shopSignMaterials.set(name, mat);
    }
    return mat;
  }

  /**
   * A big, lit signboard mounted flat on a building's front face (local
   * +Z, where the door is), centered above the door at height `y`. The
   * plane is turned to face +Z (CreatePlane's own front faces -Z), so the
   * lettering reads correctly from the street.
   */
  private buildFacadeSign(name: string, wallWidth: number, wallDepth: number, y: number, namePrefix: string, maxWidth = 4.5): Mesh {
    const width = Math.min(wallWidth * 0.85, maxWidth);
    const height = width * (CityBuilder.SHOP_SIGN_PX.height / CityBuilder.SHOP_SIGN_PX.width);
    const sign = MeshBuilder.CreatePlane(`${namePrefix}-sign`, { width, height }, this.scene);
    sign.position.set(0, y + height / 2, wallDepth / 2 + 0.06);
    sign.rotation.y = Math.PI;
    sign.material = this.getShopSignMaterial(name);
    return sign;
  }

  private buildShopSign(width: number, depth: number, height: number, namePrefix: string, seed: number): Mesh {
    const name = CityBuilder.SHOP_NAMES[Math.floor(seed * CityBuilder.SHOP_NAMES.length) % CityBuilder.SHOP_NAMES.length];
    // Just above the storefront awning (composeBuilding's shop case puts it at 62% of the wall height).
    return this.buildFacadeSign(name, width, depth, 0.3 + height * 0.62 + 0.25, namePrefix);
  }

  private coffeeMaterials: { wood: PBRMaterial; cream: LitMaterial; stripe: LitMaterial; glow: LitMaterial; dark: LitMaterial; brass: LitMaterial } | null = null;

  private cafeEmblem: LitMaterial | null = null;

  /** The Coffeeshop's hanging emblem (see createCafeEmblemTexture): lit a little, so it reads by night too. */
  private cafeEmblemMaterial(): LitMaterial {
    if (!this.cafeEmblem) {
      const texture = createCafeEmblemTexture(this.scene);
      const m = new LitMaterial("coffeeshop-emblem", this.scene);
      m.diffuseTexture = texture;
      m.emissiveTexture = texture;
      m.emissiveColor = new Color3(0.2, 0.2, 0.2);
      m.specularColor = Color3.Black();
      m.backFaceCulling = false;
      this.cafeEmblem = m;
    }
    return this.cafeEmblem;
  }

  /** The Coffeeshops' materials, shared by all of them: warm dark planks (a texture already loaded for the trade quarter's trim), cream trim, a red awning stripe, lit windows. */
  private coffeeshopMaterials() {
    if (!this.coffeeMaterials) {
      const wood = createPbrTextureSetMaterial(this.scene, {
        name: "dark_wooden_planks",
        diffuseFile: "dark_wooden_planks_diff_1k.jpg",
        normalFile: "dark_wooden_planks_nor_gl_1k.png",
        roughnessFile: "dark_wooden_planks_rough_1k.png",
        uScale: 1,
        vScale: 1,
      });
      wood.albedoColor = new Color3(1.6, 1.15, 0.8);
      wood.backFaceCulling = false;
      const plain = (name: string, c: [number, number, number], emissive?: [number, number, number]) => {
        const m = new LitMaterial(`coffeeshop-${name}`, this.scene);
        m.diffuseColor = new Color3(...c);
        m.specularColor = new Color3(0.06, 0.06, 0.06);
        if (emissive) m.emissiveColor = new Color3(...emissive);
        return m;
      };
      this.coffeeMaterials = {
        wood,
        cream: plain("cream", [0.92, 0.86, 0.72]),
        stripe: plain("stripe", [0.62, 0.12, 0.1]),
        glow: plain("glow", [0.2, 0.13, 0.07], [0.62, 0.4, 0.17]),
        dark: plain("dark", [0.16, 0.1, 0.07]),
        brass: plain("brass", [0.85, 0.62, 0.25], [0.12, 0.08, 0.02]),
      };
    }
    return this.coffeeMaterials;
  }

  /**
   * A Coffeeshop — the city's place to rest, where a cup puts Clipper back to full health and breath: a snug timber café with a flat roof
   * behind a cream parapet, a red-and-cream striped awning over two big warm-lit windows and the door, a "COFFEESHOP" sign, a brass cup
   * on a bracket over the door, and a little table with two stools out front either side. Door on local +Z, turned by facingYaw; the
   * barista stands just outside (the "coffee-shop" NPC).
   */
  private buildCoffeeshop(b: BuildingPlacement) {
    const groundY = sampleTerrainHeight(b.position.x, b.position.z);
    const { width, depth, height } = b;
    const foundationH = 0.35;
    const m = this.coffeeshopMaterials();
    const parts: Mesh[] = [];
    const box = (name: string, w: number, h: number, d: number, x: number, y: number, z: number, material: Material, uv = false) => {
      const mesh = createBox(`${b.id}-${name}`, { width: w, height: h, depth: d }, this.scene);
      mesh.position.set(x, y, z);
      mesh.material = material;
      if (uv) applyWorldScaledUV(mesh, BUILDING_TEXTURE_TILE_SIZE);
      parts.push(mesh);
      return mesh;
    };
    const cylinder = (name: string, diameter: number, h: number, x: number, y: number, z: number, material: Material, diameterTop = diameter) => {
      const mesh = MeshBuilder.CreateCylinder(`${b.id}-${name}`, { diameterTop, diameterBottom: diameter, height: h, tessellation: 12 }, this.scene);
      mesh.position.set(x, y, z);
      mesh.material = material;
      parts.push(mesh);
      return mesh;
    };
    const front = depth / 2;

    parts.push(this.foundationPart(width, depth, foundationH, b.id));
    box("wall", width, height, depth, 0, foundationH + height / 2, 0, m.wood, true);
    // Cream corner posts and a cornice, and the parapet round the flat roof.
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(`post-${sx}-${sz}`, 0.4, height, 0.4, (sx * width) / 2, foundationH + height / 2, (sz * depth) / 2, m.cream);
    box("cornice", width + 0.5, 0.35, depth + 0.5, 0, foundationH + height + 0.17, 0, m.cream);
    box("roof", width - 0.2, 0.2, depth - 0.2, 0, foundationH + height + 0.3, 0, m.dark);
    box("parapet-front", width + 0.3, 0.6, 0.25, 0, foundationH + height + 0.6, front + 0.05, m.cream);

    // The storefront: the door between two big lit windows, each framed and split by a mullion.
    const doorW = 1.8;
    const doorH = 2.7;
    box("door", doorW, doorH, 0.1, 0, foundationH + doorH / 2, front + 0.04, m.dark);
    box("door-glass", doorW * 0.6, doorH * 0.45, 0.06, 0, foundationH + doorH * 0.66, front + 0.1, m.glow);
    box("door-frame", doorW + 0.3, 0.2, 0.16, 0, foundationH + doorH + 0.1, front + 0.06, m.cream);
    const winW = (width - doorW - 2.4) / 2;
    for (const s of [-1, 1]) {
      const x = s * (doorW / 2 + 0.6 + winW / 2);
      box(`window-${s}`, winW, 2.0, 0.08, x, foundationH + 1.7, front + 0.04, m.glow);
      box(`window-frame-top-${s}`, winW + 0.25, 0.18, 0.16, x, foundationH + 2.75, front + 0.07, m.cream);
      box(`window-sill-${s}`, winW + 0.35, 0.14, 0.3, x, foundationH + 0.66, front + 0.12, m.cream);
      box(`window-mullion-${s}`, 0.1, 2.0, 0.12, x, foundationH + 1.7, front + 0.09, m.cream);
    }
    // The striped awning, sloping out over the storefront.
    const stripes = 9;
    const awningW = width - 0.4;
    for (let i = 0; i < stripes; i++) {
      const stripe = box(`awning-${i}`, awningW / stripes, 0.06, 1.6, -awningW / 2 + (i + 0.5) * (awningW / stripes), foundationH + doorH + 0.7, front + 0.8, i % 2 ? m.cream : m.stripe);
      stripe.rotation.x = -0.32;
    }
    box("awning-valance", awningW, 0.25, 0.04, 0, foundationH + doorH + 0.28, front + 1.56, m.stripe);
    // The sign over the awning — fitted between the awning and the cornice (no wider than that height allows, so none of it's lost
    // behind the cornice or stands up over the roof).
    const signBottom = foundationH + doorH + 1.2;
    const signHeight = foundationH + height - 0.12 - signBottom;
    parts.push(this.buildFacadeSign("COFFEESHOP", width, depth, signBottom, b.id, signHeight * (CityBuilder.SHOP_SIGN_PX.width / CityBuilder.SHOP_SIGN_PX.height)));
    // And a big lit billboard up on the roof, on two dark posts, so it's seen from down the street.
    const roofY = foundationH + height + 0.4;
    const boardWidth = width * 0.95;
    const boardHeight = boardWidth * (CityBuilder.SHOP_SIGN_PX.height / CityBuilder.SHOP_SIGN_PX.width);
    const boardBottom = roofY + 1.3;
    const billboard = MeshBuilder.CreatePlane(`${b.id}-billboard`, { width: boardWidth, height: boardHeight }, this.scene);
    billboard.position.set(0, boardBottom + boardHeight / 2, front - 1.2 + 0.08);
    billboard.rotation.y = Math.PI;
    billboard.material = this.getShopSignMaterial("COFFEESHOP");
    parts.push(billboard);
    box("billboard-back", boardWidth + 0.3, boardHeight + 0.3, 0.14, 0, boardBottom + boardHeight / 2, front - 1.2, m.dark);
    box("billboard-trim", boardWidth + 0.4, 0.12, 0.2, 0, boardBottom + boardHeight + 0.2, front - 1.2, m.brass);
    for (const side of [-1, 1]) box(`billboard-leg-${side}`, 0.25, boardBottom - roofY + 0.3, 0.25, side * boardWidth * 0.38, roofY + (boardBottom - roofY) / 2, front - 1.3, m.dark);
    // Its emblem: a round sign hung out over the street from the corner, on a wrought bracket — a steaming cup, seen from up and down
    // the street (side-on to the front, as a café's hanging sign is).
    const emblemX = width / 2 - 0.45;
    const emblemY = signBottom + signHeight / 2 - 0.1;
    const emblemZ = front + 0.95;
    box("emblem-arm", 0.07, 0.07, 1.25, emblemX, emblemY + 0.68, front + 0.62, m.dark);
    box("emblem-brace", 0.05, 0.05, 0.9, emblemX, emblemY + 0.38, front + 0.4, m.dark).rotation.x = 0.62;
    for (const s of [-1, 1]) box(`emblem-chain-${s}`, 0.03, 0.2, 0.03, emblemX, emblemY + 0.6, emblemZ + s * 0.32, m.brass);
    const emblem = MeshBuilder.CreateDisc(`${b.id}-emblem`, { radius: 0.5, tessellation: 32, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
    emblem.position.set(emblemX, emblemY, emblemZ);
    emblem.rotation.y = Math.PI / 2;
    emblem.material = this.cafeEmblemMaterial();
    parts.push(emblem);
    // A café table and two stools out front, either side of the door (clear of the barista's spot).
    for (const s of [-1, 1]) {
      const x = s * (width / 2 - 1.3);
      const z = front + 2.2;
      cylinder(`table-top-${s}`, 0.9, 0.06, x, 0.78, z, m.cream);
      cylinder(`table-leg-${s}`, 0.1, 0.76, x, 0.38, z, m.dark);
      for (const t of [-1, 1]) {
        cylinder(`stool-${s}-${t}`, 0.42, 0.06, x + t * 0.75, 0.48, z, m.stripe);
        cylinder(`stool-leg-${s}-${t}`, 0.08, 0.46, x + t * 0.75, 0.23, z, m.dark);
      }
    }
    parts.push(...this.windowsExceptFront(width, depth, height, foundationH, b.id));

    const merged = Mesh.MergeMeshes(this.dressed(parts), true, true, undefined, false, true);
    if (!merged) return;
    merged.name = `building-${b.id}`;
    merged.position = new Vector3(b.position.x, groundY, b.position.z);
    if (b.facingYaw) merged.rotation.y = b.facingYaw;
    merged.checkCollisions = true;
    merged.receiveShadows = true;
    this.shadows?.addShadowCaster(merged);
  }

  private werkstattMaterials: {
    brick: PBRMaterial;
    steel: LitMaterial;
    dark: LitMaterial;
    slat: LitMaterial;
    red: LitMaterial;
    blue: LitMaterial;
    brass: LitMaterial;
    rubber: LitMaterial;
    wood: Material;
  } | null = null;

  /** The Werkstätten's materials, shared: dark brick (a texture the trade quarter already loads), steel, rubber, painted barrels. */
  private werkstattMaterialSet() {
    if (!this.werkstattMaterials) {
      const brick = createPbrTextureSetMaterial(this.scene, {
        name: "dark_brick_wall",
        diffuseFile: "dark_brick_wall_diff_1k.jpg",
        normalFile: "dark_brick_wall_nor_gl_1k.png",
        roughnessFile: "dark_brick_wall_rough_1k.png",
        uScale: 1,
        vScale: 1,
      });
      brick.albedoColor = new Color3(1.5, 1.2, 1.05);
      brick.backFaceCulling = false;
      const plain = (name: string, c: [number, number, number], spec = 0.1, emissive?: [number, number, number]) => {
        const m = new LitMaterial(`werkstatt-${name}`, this.scene);
        m.diffuseColor = new Color3(...c);
        m.specularColor = new Color3(spec, spec, spec);
        if (emissive) m.emissiveColor = new Color3(...emissive);
        return m;
      };
      this.werkstattMaterials = {
        brick,
        steel: plain("steel", [0.42, 0.44, 0.47], 0.5),
        dark: plain("dark", [0.07, 0.07, 0.08], 0.05),
        slat: plain("slat", [0.55, 0.58, 0.55], 0.35),
        red: plain("red", [0.62, 0.13, 0.1], 0.25),
        blue: plain("blue", [0.14, 0.3, 0.55], 0.25),
        brass: plain("brass", [0.85, 0.62, 0.25], 0.6, [0.1, 0.07, 0.02]),
        rubber: plain("rubber", [0.06, 0.06, 0.06], 0.05),
        wood: this.districtMaterials.get("trade")?.trimMaterial ?? this.doorMaterial,
      };
    }
    return this.werkstattMaterials;
  }

  /**
   * A Werkstatt — where the Budmobile is upgraded, and called for: a brick workshop with a wide garage door rolled half up on a dark
   * bay, a steel lintel and a hoist beam over it, a big brass cog on the front, a "WERKSTATT" sign over the door and a lit board on the
   * roof, a chimney, and the trade's clutter out front — oil barrels, a stack of tyres, a workbench with an anvil. Door on local +Z,
   * turned by facingYaw; the mechanic stands just outside (the "werkstatt" NPC).
   */
  private buildWerkstatt(b: BuildingPlacement) {
    const groundY = sampleTerrainHeight(b.position.x, b.position.z);
    const { width, depth, height } = b;
    const foundationH = 0.3;
    const m = this.werkstattMaterialSet();
    const parts: Mesh[] = [];
    const box = (name: string, w: number, h: number, d: number, x: number, y: number, z: number, material: Material, uv = false) => {
      const mesh = createBox(`${b.id}-${name}`, { width: w, height: h, depth: d }, this.scene);
      mesh.position.set(x, y, z);
      mesh.material = material;
      if (uv) applyWorldScaledUV(mesh, BUILDING_TEXTURE_TILE_SIZE);
      parts.push(mesh);
      return mesh;
    };
    const cylinder = (name: string, diameter: number, h: number, x: number, y: number, z: number, material: Material, tessellation = 14) => {
      const mesh = MeshBuilder.CreateCylinder(`${b.id}-${name}`, { diameter, height: h, tessellation }, this.scene);
      mesh.position.set(x, y, z);
      mesh.material = material;
      parts.push(mesh);
      return mesh;
    };
    const front = depth / 2;
    const top = foundationH + height;

    parts.push(this.foundationPart(width, depth, foundationH, b.id));
    // The walls: the front in three pieces round the wide door (so the bay behind it is open), the rest one box.
    const doorW = width * 0.5;
    const doorH = height * 0.62;
    const sideW = (width - doorW) / 2;
    box("back", width, height, depth - 0.6, 0, foundationH + height / 2, -0.3, m.brick, true);
    for (const s of [-1, 1]) box(`front-${s}`, sideW, height, 0.6, s * (doorW / 2 + sideW / 2), foundationH + height / 2, front - 0.3, m.brick, true);
    box("front-top", doorW, height - doorH, 0.6, 0, foundationH + doorH + (height - doorH) / 2, front - 0.3, m.brick, true);
    // The bay inside, dark; the roll-up door half up, in slats, and the steel frame round the opening.
    box("bay", doorW, doorH, 0.1, 0, foundationH + doorH / 2, front - 1.4, m.dark);
    const rolled = doorH * 0.45; // how far down it hangs
    for (let i = 0; i < 6; i++) box(`slat-${i}`, doorW - 0.1, rolled / 6 - 0.03, 0.08, 0, foundationH + doorH - (i + 0.5) * (rolled / 6), front - 0.55, m.slat);
    box("door-roll", doorW + 0.2, 0.45, 0.45, 0, foundationH + doorH + 0.22, front - 0.4, m.steel);
    box("lintel", doorW + 0.8, 0.35, 0.25, 0, foundationH + doorH + 0.55, front + 0.05, m.steel);
    for (const s of [-1, 1]) box(`jamb-${s}`, 0.3, doorH, 0.25, s * (doorW / 2 + 0.15), foundationH + doorH / 2, front + 0.05, m.steel);
    // A hoist beam out over the door, a chain and hook hanging from it.
    box("hoist", 0.25, 0.25, 2.2, doorW / 2 - 0.8, top - 0.6, front + 1.0, m.steel);
    box("chain", 0.05, 1.6, 0.05, doorW / 2 - 0.8, top - 1.45, front + 1.9, m.dark);
    box("hook", 0.22, 0.12, 0.08, doorW / 2 - 0.8, top - 2.25, front + 1.9, m.steel);
    // Flat roof, a low parapet, a chimney with a tin cap.
    box("roof", width + 0.3, 0.25, depth + 0.3, 0, top + 0.12, 0, m.dark);
    box("parapet", width + 0.4, 0.5, 0.3, 0, top + 0.5, front + 0.1, m.brick, true);
    box("chimney", 0.9, 2.6, 0.9, -width / 2 + 1.2, top + 1.3, -depth / 2 + 1.4, m.brick, true);
    box("chimney-cap", 1.2, 0.12, 1.2, -width / 2 + 1.2, top + 2.7, -depth / 2 + 1.4, m.steel);
    // The big brass cog on the front, beside the door.
    const cogX = -(doorW / 2 + sideW / 2);
    const cogY = foundationH + height * 0.62;
    const cog = cylinder("cog", 1.5, 0.16, cogX, cogY, front + 0.08, m.brass, 20);
    cog.rotation.x = Math.PI / 2;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const tooth = box(`cog-tooth-${i}`, 0.3, 0.3, 0.16, cogX + Math.sin(a) * 0.82, cogY + Math.cos(a) * 0.82, front + 0.08, m.brass);
      tooth.rotation.z = -a;
    }
    const hub = cylinder("cog-hub", 0.45, 0.24, cogX, cogY, front + 0.12, m.steel);
    hub.rotation.x = Math.PI / 2;
    // The sign over the door, and a lit board up on the roof.
    parts.push(this.buildFacadeSign("WERKSTATT", width, depth, foundationH + doorH + 0.8, b.id, doorW * 1.05));
    const boardWidth = width * 0.8;
    const boardHeight = boardWidth * (CityBuilder.SHOP_SIGN_PX.height / CityBuilder.SHOP_SIGN_PX.width);
    const boardBottom = top + 1.1;
    const billboard = MeshBuilder.CreatePlane(`${b.id}-billboard`, { width: boardWidth, height: boardHeight }, this.scene);
    billboard.position.set(0, boardBottom + boardHeight / 2, front - 1.3 + 0.08);
    billboard.rotation.y = Math.PI;
    billboard.material = this.getShopSignMaterial("WERKSTATT");
    parts.push(billboard);
    box("billboard-back", boardWidth + 0.3, boardHeight + 0.3, 0.14, 0, boardBottom + boardHeight / 2, front - 1.3, m.steel);
    for (const s of [-1, 1]) box(`billboard-leg-${s}`, 0.22, boardBottom - top + 0.3, 0.22, s * boardWidth * 0.38, top + (boardBottom - top) / 2, front - 1.4, m.steel);
    // Out front: oil barrels, a stack of tyres, a workbench with an anvil on it.
    const yardZ = front + 1.6;
    const barrels: [number, number, Material][] = [
      [width / 2 - 0.6, yardZ, m.red],
      [width / 2 - 1.4, yardZ + 0.3, m.blue],
      [width / 2 - 0.8, yardZ + 1.0, m.red],
    ];
    for (const [i, [x, z, mat]] of barrels.entries()) {
      cylinder(`barrel-${i}`, 0.62, 0.9, x, 0.45, z, mat);
      cylinder(`barrel-rim-${i}`, 0.66, 0.06, x, 0.86, z, m.steel);
    }
    for (let i = 0; i < 4; i++) {
      const tyre = MeshBuilder.CreateTorus(`${b.id}-tyre-${i}`, { diameter: 0.75, thickness: 0.24, tessellation: 16 }, this.scene);
      tyre.position.set(-width / 2 + 0.8, 0.13 + i * 0.22, yardZ + 0.4);
      tyre.material = m.rubber;
      parts.push(tyre);
    }
    const benchX = -doorW / 2 - 1.0;
    box("bench-top", 1.8, 0.1, 0.7, benchX, 0.9, yardZ - 0.3, m.wood);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(`bench-leg-${sx}-${sz}`, 0.08, 0.85, 0.08, benchX + sx * 0.8, 0.43, yardZ - 0.3 + sz * 0.28, m.wood);
    box("anvil-base", 0.3, 0.2, 0.25, benchX + 0.3, 1.05, yardZ - 0.3, m.dark);
    box("anvil-top", 0.6, 0.14, 0.24, benchX + 0.3, 1.22, yardZ - 0.3, m.dark);
    parts.push(...this.windowsExceptFront(width, depth, height, foundationH, b.id));

    const merged = Mesh.MergeMeshes(this.dressed(parts), true, true, undefined, false, true);
    if (!merged) return;
    merged.name = `building-${b.id}`;
    merged.position = new Vector3(b.position.x, groundY, b.position.z);
    if (b.facingYaw) merged.rotation.y = b.facingYaw;
    merged.checkCollisions = true;
    merged.receiveShadows = true;
    this.shadows?.addShadowCaster(merged);
  }

  private royalStone: PBRMaterial | null = null;
  private budshopStone: PBRMaterial | null = null;

  /**
   * The royal buildings' stone (the Stoners Hall, the library): the luxury quarter's dressed stone tiles, warmed to a pale ivory-gold.
   * Shared, and the same texture the luxury houses already load, so it costs no more memory.
   */
  private royalStoneMaterial(): PBRMaterial {
    if (!this.royalStone) {
      const m = createPbrTextureSetMaterial(this.scene, {
        name: "stone_tile_wall",
        diffuseFile: "stone_tile_wall_diff_1k.jpg",
        normalFile: "stone_tile_wall_nor_gl_1k.png",
        roughnessFile: "stone_tile_wall_rough_1k.png",
        uScale: 1,
        vScale: 1,
      });
      m.albedoColor = new Color3(1.45, 1.28, 0.98);
      m.backFaceCulling = false;
      this.royalStone = m;
    }
    return this.royalStone;
  }

  /** The Budshop's walls: the city wall's rough fieldstone, washed a warm herbal cream (a texture already loaded for the wall). */
  private budshopStoneMaterial(): PBRMaterial {
    if (!this.budshopStone) {
      const m = createPbrTextureSetMaterial(this.scene, {
        name: "stone_wall_05",
        diffuseFile: "stone_wall_05_diff_1k.jpg",
        normalFile: "stone_wall_05_nor_gl_1k.png",
        roughnessFile: "stone_wall_05_rough_1k.png",
        uScale: 1,
        vScale: 1,
      });
      m.albedoColor = new Color3(2.1, 2.0, 1.5);
      m.backFaceCulling = false;
      this.budshopStone = m;
    }
    return this.budshopStone;
  }

  /**
   * The healing shop ("gas shop") where the player buys items — a bespoke
   * landmark rather than a procedural shop: bigger than any ordinary shop,
   * smooth plastered walls, a steep pyramid roof that stands out on the
   * skyline, and the same lit facade sign every shop has, just larger.
   * Built in local space with its door on +Z, then turned by facingYaw so
   * the door faces the street (see its BUILDINGS entry); the player's
   * interaction point is NPC_PLACEMENTS' "healing-shop" position, just in
   * front of that door.
   */
  private buildHealingShop(b: BuildingPlacement) {
    const groundY = sampleTerrainHeight(b.position.x, b.position.z);
    const { width, depth, height } = b;
    const foundationH = 0.35;
    const tradeMaterials = this.districtMaterials.get("trade");

    // Warm cream fieldstone rather than the district's dark brick.
    const plaster = this.budshopStoneMaterial();

    const parts: Mesh[] = [];
    parts.push(this.foundationPart(width, depth, foundationH, b.id));
    const wall = createBox(`${b.id}-wall`, { width, depth, height }, this.scene);
    wall.position.y = foundationH + height / 2;
    wall.material = plaster;
    applyWorldScaledUV(wall, BUILDING_TEXTURE_TILE_SIZE);
    parts.push(wall);

    const roofHeight = height * 0.65;
    const roof = MeshBuilder.CreateCylinder(`${b.id}-roof`, { diameterTop: 0, diameterBottom: Math.max(width, depth) * 1.4, height: roofHeight, tessellation: 4 }, this.scene);
    roof.rotation.y = Math.PI / 4; // faces flush over the walls rather than diagonally across them
    roof.position.y = foundationH + height + roofHeight / 2;
    roof.material = tradeMaterials?.houseRoof ?? this.roofMaterial;
    parts.push(roof);

    // Wide double door, a storefront window either side, an awning over the entrance.
    const doorWidth = 2.2;
    const doorHeight = 2.8;
    const door = createBox(`${b.id}-door`, { width: doorWidth, height: doorHeight, depth: 0.1 }, this.scene);
    door.position.set(0, foundationH + doorHeight / 2, depth / 2 + 0.03);
    door.material = tradeMaterials?.trimMaterial ?? this.doorMaterial;
    parts.push(door);
    [-1, 1].forEach((side) => {
      const win = createBox(`${b.id}-window-${side}`, { width: width * 0.24, height: height * 0.32, depth: 0.08 }, this.scene);
      win.position.set(side * width * 0.3, foundationH + height * 0.38, depth / 2 + 0.03);
      win.material = this.windowMaterialFor(win.name, this.glassMaterial);
      parts.push(win);
    });
    const awning = createBox(`${b.id}-awning`, { width: width * 0.9, height: 0.12, depth: 1.4 }, this.scene);
    awning.position.set(0, foundationH + doorHeight + 0.5, depth / 2 + 0.7);
    awning.material = this.shutterMaterial;
    parts.push(awning);
    parts.push(...this.windowsExceptFront(width, depth, height, foundationH, b.id)); // the front has its own storefront

    // The big lit sign, above the awning.
    parts.push(this.buildFacadeSign("BUDSHOP", width, depth, foundationH + doorHeight + 0.85, b.id, width * 0.85));

    const merged = Mesh.MergeMeshes(this.dressed(parts), true, true, undefined, false, true);
    if (!merged) return;
    merged.name = `building-${b.id}`;
    merged.position = new Vector3(b.position.x, groundY, b.position.z);
    if (b.facingYaw) merged.rotation.y = b.facingYaw;
    merged.checkCollisions = true;
    merged.receiveShadows = true;
    this.shadows?.addShadowCaster(merged);
  }

  /**
   * The Headshop, where the gun is bought: a squat, fortified
   * dark-stone armoury with a battlemented flat roof, a heavy iron-bound
   * door between two braziers, and a huge lit "HEADSHOP" billboard
   * on posts above the roof, so it's spotted from far down the street.
   * Door on local +Z, turned by facingYaw; the interaction spot is
   * NPC_PLACEMENTS' "weapons-store" entry, just outside.
   */
  private buildWeaponsStore(b: BuildingPlacement) {
    const groundY = sampleTerrainHeight(b.position.x, b.position.z);
    const { width, depth, height } = b;
    const foundationH = 0.4;
    const ironMat = new LitMaterial(`${b.id}-iron`, this.scene);
    ironMat.diffuseColor = new Color3(0.16, 0.15, 0.15);
    ironMat.specularColor = new Color3(0.25, 0.25, 0.25);
    const fireMat = new LitMaterial(`${b.id}-fire`, this.scene);
    fireMat.diffuseColor = new Color3(1, 0.55, 0.15);
    fireMat.emissiveColor = new Color3(1, 0.45, 0.1);
    fireMat.disableLighting = true;

    const parts: Mesh[] = [];
    parts.push(this.foundationPart(width, depth, foundationH, b.id));
    const wall = createBox(`${b.id}-wall`, { width, depth, height }, this.scene);
    wall.position.y = foundationH + height / 2;
    wall.material = this.wallMaterial; // the city wall's stone: it reads as an armoury
    applyWorldScaledUV(wall, WALL_TEXTURE_TILE_SIZE);
    parts.push(wall);
    // Battlements round the flat roof.
    const roofY = foundationH + height;
    const merlon = 0.9;
    for (const [len, axis] of [
      [width, "x"],
      [depth, "z"],
    ] as const) {
      const count = Math.floor(len / (merlon * 2));
      for (let i = 0; i < count; i++) {
        const along = -len / 2 + merlon / 2 + i * merlon * 2 + (len - (count * 2 - 1) * merlon) / 2 - merlon / 2;
        for (const side of [-1, 1]) {
          const m = createBox(`${b.id}-merlon-${axis}-${i}-${side}`, { width: merlon, height: 0.9, depth: merlon }, this.scene);
          if (axis === "x") m.position.set(along, roofY + 0.45, side * (depth / 2 - merlon / 2));
          else m.position.set(side * (width / 2 - merlon / 2), roofY + 0.45, along);
          m.material = this.wallMaterial;
          parts.push(m);
        }
      }
    }

    // Heavy door, iron bands, braziers either side.
    const doorWidth = 2.4;
    const doorHeight = 3.1;
    const door = createBox(`${b.id}-door`, { width: doorWidth, height: doorHeight, depth: 0.14 }, this.scene);
    door.position.set(0, foundationH + doorHeight / 2, depth / 2 + 0.04);
    door.material = this.doorMaterial;
    parts.push(door);
    for (const y of [0.25, 0.75]) {
      const band = createBox(`${b.id}-band-${y}`, { width: doorWidth + 0.1, height: 0.16, depth: 0.18 }, this.scene);
      band.position.set(0, foundationH + doorHeight * y, depth / 2 + 0.06);
      band.material = ironMat;
      parts.push(band);
    }
    [-1, 1].forEach((side) => {
      const post = MeshBuilder.CreateCylinder(`${b.id}-brazier-post-${side}`, { diameter: 0.18, height: 1.3 }, this.scene);
      post.position.set(side * (doorWidth / 2 + 1.1), 0.65, depth / 2 + 0.9);
      post.material = ironMat;
      parts.push(post);
      const bowl = MeshBuilder.CreateCylinder(`${b.id}-brazier-bowl-${side}`, { diameterTop: 0.7, diameterBottom: 0.35, height: 0.35 }, this.scene);
      bowl.position.set(side * (doorWidth / 2 + 1.1), 1.45, depth / 2 + 0.9);
      bowl.material = ironMat;
      parts.push(bowl);
      const fire = MeshBuilder.CreateSphere(`${b.id}-brazier-fire-${side}`, { diameter: 0.55, segments: 6 }, this.scene);
      fire.scaling.y = 1.3;
      fire.position.set(side * (doorWidth / 2 + 1.1), 1.75, depth / 2 + 0.9);
      fire.material = fireMat;
      parts.push(fire);
      // Barred windows.
      const win = createBox(`${b.id}-window-${side}`, { width: width * 0.16, height: height * 0.22, depth: 0.08 }, this.scene);
      win.position.set(side * width * 0.32, foundationH + height * 0.45, depth / 2 + 0.03);
      win.material = this.windowMaterialFor(win.name, this.glassMaterial);
      parts.push(win);
      for (let i = -1; i <= 1; i++) {
        const bar = createBox(`${b.id}-bar-${side}-${i}`, { width: 0.08, height: height * 0.22, depth: 0.12 }, this.scene);
        bar.position.set(side * width * 0.32 + i * width * 0.045, foundationH + height * 0.45, depth / 2 + 0.07);
        bar.material = ironMat;
        parts.push(bar);
      }
    });

    // The facade sign over the door, and the big billboard on the roof.
    parts.push(this.buildFacadeSign("HEADSHOP", width, depth, foundationH + doorHeight + 0.4, b.id, width * 0.55));
    const boardWidth = width * 1.05;
    const boardHeight = boardWidth * (CityBuilder.SHOP_SIGN_PX.height / CityBuilder.SHOP_SIGN_PX.width);
    const boardBottom = roofY + 2.2;
    const billboard = MeshBuilder.CreatePlane(`${b.id}-billboard`, { width: boardWidth, height: boardHeight }, this.scene);
    billboard.position.set(0, boardBottom + boardHeight / 2, depth * 0.2 + 0.08);
    billboard.rotation.y = Math.PI;
    billboard.material = this.getShopSignMaterial("HEADSHOP");
    parts.push(billboard);
    const backing = createBox(`${b.id}-billboard-back`, { width: boardWidth + 0.3, height: boardHeight + 0.3, depth: 0.14 }, this.scene);
    backing.position.set(0, boardBottom + boardHeight / 2, depth * 0.2);
    backing.material = ironMat;
    parts.push(backing);
    [-1, 1].forEach((side) => {
      const leg = createBox(`${b.id}-billboard-leg-${side}`, { width: 0.3, height: boardBottom - roofY + 0.3, depth: 0.3 }, this.scene);
      leg.position.set(side * boardWidth * 0.38, roofY + (boardBottom - roofY) / 2, depth * 0.2 - 0.1);
      leg.material = ironMat;
      parts.push(leg);
    });

    const merged = Mesh.MergeMeshes(this.dressed(parts), true, true, undefined, false, true);
    if (!merged) return;
    merged.name = `building-${b.id}`;
    merged.position = new Vector3(b.position.x, groundY, b.position.z);
    if (b.facingYaw) merged.rotation.y = b.facingYaw;
    merged.checkCollisions = true;
    merged.receiveShadows = true;
    this.shadows?.addShadowCaster(merged);
  }

  /**
   * The Waffenschmied, where weapons are levelled up: a stone forge under a steep slate roof, a tall chimney at one gable glowing at
   * its mouth, an open hearth by the door with its coals alight, an anvil on a tree stump before it, a rack of blades on the wall,
   * and the lit "WAFFENSCHMIED" sign over the door and on the roof — the Headshop's sister, a few doors down. Door on local +Z,
   * turned by facingYaw; the smith stands just outside (the "waffenschmied" NPC). One merged mesh, like the other shops.
   */
  private buildSmithy(b: BuildingPlacement) {
    const groundY = sampleTerrainHeight(b.position.x, b.position.z);
    const { width, depth, height } = b;
    const foundationH = 0.35;
    const ironMat = this.ironMaterial;
    const fireMat = new LitMaterial(`${b.id}-fire`, this.scene);
    fireMat.diffuseColor = new Color3(1, 0.55, 0.15);
    fireMat.emissiveColor = new Color3(1, 0.42, 0.08);
    fireMat.disableLighting = true;
    const parts: Mesh[] = [];
    const box = (name: string, w: number, h: number, d: number, x: number, y: number, z: number, material: Material, rx = 0, rz = 0) => {
      const mesh = createBox(`${b.id}-${name}`, { width: w, height: h, depth: d }, this.scene);
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, 0, rz);
      mesh.material = material;
      if (material === this.wallMaterial || material === this.roofMaterial) applyWorldScaledUV(mesh, WALL_TEXTURE_TILE_SIZE);
      parts.push(mesh);
      return mesh;
    };
    parts.push(this.foundationPart(width, depth, foundationH, b.id));
    box("wall", width, height, depth, 0, foundationH + height / 2, 0, this.wallMaterial);
    // Corner stones a little proud of the walls, and a plinth course round the foot.
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) box(`quoin-${sx}-${sz}`, 0.7, height, 0.7, sx * (width / 2 - 0.25), foundationH + height / 2, sz * (depth / 2 - 0.25), this.detailStoneMaterial);
    box("plinth", width + 0.24, 0.45, depth + 0.24, 0, foundationH + 0.22, 0, this.detailStoneMaterial);
    // A steep slate roof, ridge along the width, eaves out past the walls, and a ridge cap.
    const roofTop = foundationH + height;
    const pitch = 0.75;
    const slope = (depth / 2 + 0.6) / Math.cos(pitch);
    for (const side of [-1, 1]) {
      box(`roof-${side}`, width + 1, 0.24, slope, 0, roofTop + (Math.sin(pitch) * slope) / 2, (side * (Math.cos(pitch) * slope)) / 2 - side * 0.3, this.roofMaterial, side * pitch, 0);
    }
    const ridgeY = roofTop + Math.sin(pitch) * slope - 0.25;
    box("ridge", width + 1.1, 0.3, 0.4, 0, ridgeY + 0.1, 0, ironMat);
    // Gable ends filled in with the wall stone (two stacked blocks narrowing up).
    for (const sx of [-1, 1]) {
      box(`gable-a-${sx}`, 0.3, (ridgeY - roofTop) * 0.55, depth * 0.62, sx * (width / 2 - 0.15), roofTop + (ridgeY - roofTop) * 0.27, 0, this.wallMaterial);
      box(`gable-b-${sx}`, 0.3, (ridgeY - roofTop) * 0.45, depth * 0.28, sx * (width / 2 - 0.15), roofTop + (ridgeY - roofTop) * 0.77, 0, this.wallMaterial);
    }
    // The chimney at the left gable, its mouth glowing.
    const cx = -width / 2 + 1.1;
    box("chimney", 1.5, ridgeY + 2.2 - foundationH, 1.5, cx, foundationH + (ridgeY + 2.2 - foundationH) / 2, -depth * 0.15, this.detailStoneMaterial);
    box("chimney-cap", 1.9, 0.3, 1.9, cx, ridgeY + 2.35, -depth * 0.15, this.detailStoneMaterial);
    box("chimney-glow", 1.0, 0.12, 1.0, cx, ridgeY + 2.52, -depth * 0.15, fireMat);
    // The door, iron-banded, and a timber lintel over it.
    const doorW = 2.2;
    const doorH = 2.9;
    box("door", doorW, doorH, 0.14, width * 0.12, foundationH + doorH / 2, depth / 2 + 0.04, this.doorMaterial);
    for (const y of [0.22, 0.72]) box(`band-${y}`, doorW + 0.1, 0.14, 0.18, width * 0.12, foundationH + doorH * y, depth / 2 + 0.06, ironMat);
    box("lintel", doorW + 0.8, 0.35, 0.4, width * 0.12, foundationH + doorH + 0.2, depth / 2 + 0.12, this.detailWoodMaterial);
    // The open hearth beside the door: a stone box, its coals alight, a hood over it on two posts.
    const hx = -width * 0.24;
    const hz = depth / 2 + 1.0;
    box("hearth", 2.0, 0.95, 1.4, hx, 0.47, hz, this.detailStoneMaterial);
    box("coals", 1.5, 0.12, 0.95, hx, 0.98, hz, fireMat);
    box("hood", 2.4, 0.25, 1.8, hx, 2.7, hz - 0.1, ironMat, 0.12);
    for (const sx of [-1, 1]) box(`hood-post-${sx}`, 0.14, 1.8, 0.14, hx + sx * 1.05, 1.8, hz + 0.65, ironMat);
    // The anvil on its stump, out front.
    const ax = width * 0.12 + 2.3;
    const az = depth / 2 + 1.5;
    const stump = MeshBuilder.CreateCylinder(`${b.id}-stump`, { diameter: 0.8, height: 0.62, tessellation: 10 }, this.scene);
    stump.position.set(ax, 0.31, az);
    stump.material = this.detailWoodMaterial;
    parts.push(stump);
    box("anvil-foot", 0.42, 0.18, 0.32, ax, 0.71, az, ironMat);
    box("anvil-waist", 0.24, 0.18, 0.2, ax, 0.88, az, ironMat);
    box("anvil-face", 0.7, 0.17, 0.3, ax, 1.05, az, ironMat);
    const horn = MeshBuilder.CreateCylinder(`${b.id}-anvil-horn`, { diameterTop: 0, diameterBottom: 0.22, height: 0.36, tessellation: 8 }, this.scene);
    horn.rotation.z = -Math.PI / 2;
    horn.position.set(ax + 0.52, 1.05, az);
    horn.material = ironMat;
    parts.push(horn);
    // A rack of blades on the wall right of the door.
    const rx = width * 0.38;
    box("rack", 1.8, 0.12, 0.16, rx, foundationH + 2.3, depth / 2 + 0.1, this.detailWoodMaterial);
    box("rack-low", 1.8, 0.12, 0.16, rx, foundationH + 0.9, depth / 2 + 0.1, this.detailWoodMaterial);
    for (let k = 0; k < 4; k++) {
      const x = rx - 0.65 + k * 0.43;
      box(`blade-${k}`, 0.09, 1.5, 0.04, x, foundationH + 1.75, depth / 2 + 0.22, ironMat);
      box(`guard-${k}`, 0.32, 0.06, 0.08, x, foundationH + 1.0, depth / 2 + 0.22, this.detailWoodMaterial);
    }
    // A small barred window left of the door.
    box("window", 1.2, 1.0, 0.08, -width * 0.12, foundationH + height * 0.5, depth / 2 + 0.03, this.glassMaterial);
    for (let i = -1; i <= 1; i++) box(`bar-${i}`, 0.07, 1.0, 0.12, -width * 0.12 + i * 0.32, foundationH + height * 0.5, depth / 2 + 0.07, ironMat);
    // The signs: over the door, and the big lit board on posts up on the roof.
    parts.push(this.buildFacadeSign("WAFFENSCHMIED", width, depth, foundationH + doorH + 0.75, b.id, width * 0.7));
    const boardWidth = width * 1.05;
    const boardHeight = boardWidth * (CityBuilder.SHOP_SIGN_PX.height / CityBuilder.SHOP_SIGN_PX.width);
    const boardBottom = ridgeY + 0.6;
    const billboard = MeshBuilder.CreatePlane(`${b.id}-billboard`, { width: boardWidth, height: boardHeight }, this.scene);
    billboard.position.set(0.4, boardBottom + boardHeight / 2, 0.24);
    billboard.rotation.y = Math.PI;
    billboard.material = this.getShopSignMaterial("WAFFENSCHMIED");
    parts.push(billboard);
    box("billboard-back", boardWidth + 0.3, boardHeight + 0.3, 0.14, 0.4, boardBottom + boardHeight / 2, 0.16, ironMat);
    for (const side of [-1, 1]) box(`billboard-leg-${side}`, 0.26, boardBottom - roofTop + 0.4, 0.26, 0.4 + side * boardWidth * 0.36, roofTop + (boardBottom - roofTop) / 2, 0.05, ironMat);

    const merged = Mesh.MergeMeshes(this.dressed(parts), true, true, undefined, false, true);
    if (!merged) return;
    merged.name = `building-${b.id}`;
    merged.position = new Vector3(b.position.x, groundY, b.position.z);
    if (b.facingYaw) merged.rotation.y = b.facingYaw;
    merged.checkCollisions = true;
    merged.receiveShadows = true;
    this.shadows?.addShadowCaster(merged);
  }

  /**
   * Customer Support, where weapons and buds are sold: a tidy counting-house — a stone ground floor under a plastered, timbered upper one
   * and a hipped slate roof, a green striped awning over a double door, a big brass coin hung from a bracket, a scale in the window and
   * the lit "CUSTOMER SUPPORT" sign over the awning and on the roof. Door on local +Z, turned by facingYaw. One merged mesh.
   */
  private buildCustomerSupport(b: BuildingPlacement) {
    const groundY = sampleTerrainHeight(b.position.x, b.position.z);
    const { width, depth, height } = b;
    const foundationH = 0.35;
    const plain = (name: string, c: [number, number, number], emissive = 0) => {
      const m = new LitMaterial(`${b.id}-${name}`, this.scene);
      m.diffuseColor = new Color3(c[0], c[1], c[2]);
      m.specularColor = new Color3(0.06, 0.06, 0.06);
      if (emissive) m.emissiveColor = new Color3(c[0] * emissive, c[1] * emissive, c[2] * emissive);
      return m;
    };
    const plaster = plain("plaster", [0.95, 0.9, 0.78]);
    plaster.backFaceCulling = false; // (the gable ends, either way they're wound)
    const timber = plain("timber", [0.2, 0.13, 0.08]);
    const stone = plain("stone", [0.47, 0.45, 0.42]);
    const green = plain("awning", [0.06, 0.37, 0.33]);
    const pale = plain("awning-pale", [0.9, 0.86, 0.74]);
    const brass = plain("brass", [0.85, 0.65, 0.22], 0.25);
    const parts: Mesh[] = [];
    const box = (name: string, w: number, h: number, d: number, x: number, y: number, z: number, material: Material, rx = 0, rz = 0) => {
      const mesh = createBox(`${b.id}-${name}`, { width: w, height: h, depth: d }, this.scene);
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, 0, rz);
      mesh.material = material;
      if (material === this.wallMaterial || material === this.roofMaterial) applyWorldScaledUV(mesh, WALL_TEXTURE_TILE_SIZE);
      parts.push(mesh);
      return mesh;
    };
    const lower = height * 0.46;
    const upper = height - lower;
    const front = depth / 2;
    parts.push(this.foundationPart(width, depth, foundationH, b.id));
    box("ground-floor", width, lower, depth, 0, foundationH + lower / 2, 0, this.wallMaterial);
    box("string-course", width + 0.3, 0.18, depth + 0.3, 0, foundationH + lower + 0.04, 0, stone);
    box("upper-floor", width + 0.24, upper, depth + 0.24, 0, foundationH + lower + upper / 2 + 0.1, 0, plaster);
    // The upper floor's timbers: posts at the corners and between the windows, a beam along the top, braces either side of the middle.
    const upperY = foundationH + lower + upper / 2 + 0.1;
    const skin = front + 0.14;
    for (const k of [-0.5, -0.17, 0.17, 0.5]) box(`post-${k}`, 0.2, upper, 0.1, k * (width + 0.2), upperY, skin, timber);
    box("beam-top", width + 0.34, 0.2, 0.12, 0, foundationH + lower + upper, skin, timber);
    box("beam-mid", width + 0.34, 0.16, 0.12, 0, foundationH + lower + 0.2, skin, timber);
    for (const k of [-1, 1]) box(`brace-${k}`, 0.14, upper * 0.95, 0.08, k * width * 0.335, upperY, skin, timber, 0, k * 0.5);
    for (const sx of [-1, 1]) {
      for (const k of [-0.28, 0.28]) box(`side-post-${sx}-${k}`, 0.1, upper, 0.2, sx * (width / 2 + 0.14), upperY, k * depth * 2 * 0.5, timber);
    }
    // Windows above, framed.
    for (const k of [-0.33, 0.33]) {
      box(`up-window-${k}`, 1.1, 1.25, 0.08, k * width, upperY + 0.05, skin + 0.02, this.glassMaterial);
      box(`up-sill-${k}`, 1.35, 0.1, 0.2, k * width, upperY - 0.62, skin + 0.06, stone);
      box(`up-lintel-${k}`, 1.35, 0.12, 0.14, k * width, upperY + 0.72, skin + 0.04, timber);
    }
    // The double door in a stone surround, a step before it.
    const doorH = lower * 0.82;
    const doorW = 2.1;
    box("door-surround", doorW + 0.56, doorH + 0.3, 0.14, 0, foundationH + (doorH + 0.3) / 2, front + 0.05, stone);
    for (const k of [-1, 1]) {
      box(`door-${k}`, doorW / 2 - 0.05, doorH, 0.12, (k * doorW) / 4, foundationH + doorH / 2, front + 0.1, timber);
      box(`door-handle-${k}`, 0.07, 0.3, 0.07, k * 0.16, foundationH + doorH * 0.5, front + 0.18, brass);
    }
    box("door-step", doorW + 1, 0.16, 0.8, 0, 0.1, front + 0.42, stone);
    // A shop window either side, and in the one a pair of brass scales.
    for (const k of [-1, 1]) {
      const wx = k * width * 0.32;
      box(`window-${k}`, width * 0.22, lower * 0.5, 0.08, wx, foundationH + lower * 0.5, front + 0.03, this.glassMaterial);
      box(`window-sill-${k}`, width * 0.22 + 0.3, 0.12, 0.26, wx, foundationH + lower * 0.24, front + 0.08, stone);
      box(`window-head-${k}`, width * 0.22 + 0.3, 0.14, 0.14, wx, foundationH + lower * 0.76, front + 0.05, stone);
    }
    const scaleX = width * 0.32;
    const scaleY = foundationH + lower * 0.5;
    box("scale-post", 0.05, 0.7, 0.05, scaleX, scaleY - 0.04, front + 0.12, brass);
    box("scale-beam", 0.8, 0.04, 0.05, scaleX, scaleY + 0.3, front + 0.12, brass);
    for (const k of [-1, 1]) box(`scale-pan-${k}`, 0.28, 0.03, 0.14, scaleX + k * 0.38, scaleY + 0.02, front + 0.12, brass);
    // The striped awning over the door and windows.
    const stripes = 9;
    for (let i = 0; i < stripes; i++) {
      const w = (width * 0.9) / stripes;
      box(`awning-${i}`, w + 0.02, 0.05, 1.5, -width * 0.45 + w * (i + 0.5), foundationH + lower - 0.32, front + 0.62, i % 2 ? pale : green, 0.42);
    }
    // The roof: slate rising in steps to its ridge, a chimney through it.
    const roofTop = foundationH + height + 0.1;
    parts.push(...this.gableRoofParts(width + 0.5, depth + 0.5, height * 0.34, 0.45, roofTop, this.roofMaterial, plaster, b.id));
    box("chimney", 0.9, 2.4, 0.9, -width * 0.32, roofTop + 1.2, -depth * 0.16, stone);
    box("chimney-cap", 1.1, 0.16, 1.1, -width * 0.32, roofTop + 2.45, -depth * 0.16, timber);
    // The coin hung out over the street on its bracket, seen from along the road.
    box("bracket", 0.08, 0.08, 1.3, width * 0.5 - 0.3, foundationH + lower + 0.75, front + 0.75, timber);
    const coin = MeshBuilder.CreateCylinder(`${b.id}-coin`, { diameter: 0.85, height: 0.08, tessellation: 18 }, this.scene);
    coin.rotation.z = Math.PI / 2;
    coin.position.set(width * 0.5 - 0.3, foundationH + lower + 0.26, front + 1.2);
    coin.material = brass;
    parts.push(coin);
    // The signs: over the door, and the big lit board up on the roof.
    parts.push(this.buildFacadeSign("CUSTOMER SUPPORT", width, depth + 0.4, upperY - 0.5, b.id, width * 0.3));
    const boardWidth = width * 0.86;
    const boardHeight = boardWidth * (CityBuilder.SHOP_SIGN_PX.height / CityBuilder.SHOP_SIGN_PX.width);
    const boardBottom = roofTop + height * 0.34 + 0.4;
    const billboard = MeshBuilder.CreatePlane(`${b.id}-billboard`, { width: boardWidth, height: boardHeight }, this.scene);
    billboard.position.set(0, boardBottom + boardHeight / 2, 0.24);
    billboard.rotation.y = Math.PI;
    billboard.material = this.getShopSignMaterial("CUSTOMER SUPPORT");
    parts.push(billboard);
    box("billboard-back", boardWidth + 0.3, boardHeight + 0.3, 0.14, 0, boardBottom + boardHeight / 2, 0.16, timber);
    for (const side of [-1, 1]) box(`billboard-leg-${side}`, 0.2, 1.6, 0.2, side * boardWidth * 0.36, boardBottom - 0.4, 0.05, timber);

    const merged = Mesh.MergeMeshes(this.dressed(parts), true, true, undefined, false, true);
    if (!merged) return;
    merged.name = `building-${b.id}`;
    merged.position = new Vector3(b.position.x, groundY, b.position.z);
    if (b.facingYaw) merged.rotation.y = b.facingYaw;
    merged.checkCollisions = true;
    merged.receiveShadows = true;
    this.shadows?.addShadowCaster(merged);
  }

  /** The Stoners Halls' materials — all PBR, made once and shared by every town's Hall. */
  private hallMats: { marble: PBRMaterial; stone: PBRMaterial; gold: PBRMaterial; royal: PBRMaterial; roof: PBRMaterial; glow: PBRMaterial; ember: PBRMaterial; stained: PBRMaterial[] } | null = null;
  private hallMaterials() {
    if (this.hallMats) return this.hallMats;
    const pbr = (name: string, color: [number, number, number], roughness: number, metallic = 0, emissive?: [number, number, number]) => {
      const m = new PBRMaterial(`stoners-hall-${name}`, this.scene);
      m.albedoColor = new Color3(...color);
      m.roughness = roughness;
      m.metallic = metallic;
      if (emissive) m.emissiveColor = new Color3(...emissive);
      m.backFaceCulling = false;
      return m;
    };
    this.hallMats = {
      marble: pbr("marble", [0.55, 0.52, 0.46], 0.6),
      stone: pbr("stone", [0.42, 0.4, 0.36], 0.8),
      gold: pbr("gold", [0.62, 0.45, 0.17], 0.42, 1, [0.03, 0.02, 0.003]),
      royal: pbr("royal", [0.34, 0.1, 0.52], 0.6),
      roof: pbr("roof", [0.4, 0.38, 0.34], 0.75),
      glow: pbr("glow", [1, 0.9, 0.6], 1, 0, [1, 0.82, 0.45]),
      ember: pbr("ember", [1, 0.5, 0.15], 1, 0, [1, 0.42, 0.08]),
      stained: [
        pbr("glass-gold", [0.2, 0.14, 0.04], 0.4, 0, [0.13, 0.08, 0.02]),
        pbr("glass-violet", [0.08, 0.04, 0.13], 0.4, 0, [0.05, 0.02, 0.08]),
        pbr("glass-rose", [0.17, 0.04, 0.06], 0.4, 0, [0.1, 0.025, 0.035]),
      ],
    };
    // (Weathered as the houses are: a new white temple stood out of the old towns like a toy.)
    for (const part of [this.hallMats.marble, this.hallMats.stone, this.hallMats.roof]) wearHouses(part);
    return this.hallMats;
  }

  /**
   * The Stoners Hall, where challenges are claimed — a holy place: a great white-marble temple on a four-step plinth (all PBR,
   * 2026-11-11 — bigger and holier than the little temple it was). Six columns with gilded capitals carry the pediment over a deep
   * porch, a golden sun in its gable and the Hall's crown on its apex; stained-glass windows glow down its sides and a rose window
   * over the great purple-and-gold doors; a gilded cupola rises off the roof under a floating golden halo. Braziers burn before the
   * steps and golden motes drift up round the porch. Door on local +Z, turned by facingYaw; its keeper stands just outside.
   */
  private buildFeatsHall(b: BuildingPlacement) {
    const groundY = sampleTerrainHeight(b.position.x, b.position.z);
    const { width, depth, height } = b;
    const m = this.hallMaterials();
    const parts: Mesh[] = [];
    const box = (name: string, w: number, h: number, d: number, x: number, y: number, z: number, material: Material, uv = false) => {
      const mesh = createBox(`${b.id}-${name}`, { width: w, height: h, depth: d }, this.scene);
      mesh.position.set(x, y, z);
      mesh.material = material;
      if (uv) applyWorldScaledUV(mesh, BUILDING_TEXTURE_TILE_SIZE);
      parts.push(mesh);
      return mesh;
    };
    const cyl = (name: string, d: number, h: number, x: number, y: number, z: number, material: Material, tessellation = 12, top = d) => {
      const mesh = MeshBuilder.CreateCylinder(`${b.id}-${name}`, { diameterTop: top, diameterBottom: d, height: h, tessellation }, this.scene);
      mesh.position.set(x, y, z);
      mesh.material = material;
      parts.push(mesh);
      return mesh;
    };

    // ---- The plinth: four steps, the porch's floor in front of the walls ----
    const porch = 4;
    const plinthH = 1;
    const steps = 4;
    for (let i = 0; i < steps; i++) {
      const inset = i * 0.5;
      box(`plinth-${i}`, width + 2.2 - inset * 2, plinthH / steps, depth + porch + 2.2 - inset * 2, 0, (plinthH / steps) * (i + 0.5), porch / 2, i === steps - 1 ? m.marble : m.stone);
    }

    // ---- The cella: dressed stone, marble pilasters, a gilded band and a deep cornice ----
    box("wall", width, height, depth, 0, plinthH + height / 2, 0, this.royalStoneMaterial(), true);
    box("base-moulding", width + 0.4, 0.45, depth + 0.4, 0, plinthH + 0.22, 0, m.marble);
    box("gilt-band", width + 0.3, 0.3, depth + 0.3, 0, plinthH + height - 0.45, 0, m.gold);
    box("cornice", width + 0.8, 0.5, depth + 0.8, 0, plinthH + height + 0.2, 0, m.marble);
    const bays = 4;
    for (const s of [-1, 1]) {
      for (let i = 0; i <= bays; i++) {
        const z = -depth / 2 + 0.35 + ((depth - 0.7) * i) / bays;
        box(`pilaster-${s}-${i}`, 0.5, height - 0.6, 0.75, s * (width / 2 + 0.12), plinthH + (height - 0.6) / 2, z, m.marble);
        box(`pilaster-cap-${s}-${i}`, 0.65, 0.3, 0.95, s * (width / 2 + 0.15), plinthH + height - 0.75, z, m.gold);
      }
      // Stained glass between them: tall lights, gilded heads.
      for (let i = 0; i < bays; i++) {
        const z = -depth / 2 + 0.35 + ((depth - 0.7) * (i + 0.5)) / bays;
        const wh = height * 0.5;
        const wy = plinthH + height * 0.45;
        box(`stained-${s}-${i}`, 0.14, wh, 1.2, s * (width / 2 + 0.02), wy, z, m.stained[i % m.stained.length]);
        box(`stained-head-${s}-${i}`, 0.3, 0.3, 1.6, s * (width / 2 + 0.1), wy + wh / 2 + 0.15, z, m.gold);
        box(`stained-sill-${s}-${i}`, 0.35, 0.18, 1.6, s * (width / 2 + 0.12), wy - wh / 2 - 0.1, z, m.marble);
        box(`stained-bar-${s}-${i}`, 0.18, 0.08, 1.2, s * (width / 2 + 0.06), wy + wh * 0.15, z, m.gold);
        const rose = cyl(`stained-rose-${s}-${i}`, 0.75, 0.14, s * (width / 2 + 0.03), wy + wh / 2 + 0.75, z, m.stained[(i + 1) % m.stained.length], 12);
        rose.rotation.z = Math.PI / 2;
      }
    }

    // ---- The porch: six columns, gilded capitals, an entablature with a gold frieze ----
    const roofBase = plinthH + height;
    const colH = height - 0.7;
    const colZ = depth / 2 + porch - 0.6;
    box("entablature", width + 0.6, 0.7, porch + 0.4, 0, roofBase - 0.35, depth / 2 + porch / 2, m.marble);
    box("frieze", width + 0.65, 0.24, 0.1, 0, roofBase - 0.4, depth / 2 + porch + 0.21, m.gold);
    for (let i = 0; i < 6; i++) {
      const x = -width / 2 + 0.9 + ((width - 1.8) * i) / 5;
      cyl(`column-${i}`, 0.9, colH, x, plinthH + colH / 2, colZ, m.marble, 16, 0.78);
      box(`column-base-${i}`, 1.15, 0.35, 1.15, x, plinthH + 0.17, colZ, m.marble);
      cyl(`column-capital-${i}`, 1.0, 0.35, x, plinthH + colH - 0.42, colZ, m.gold, 16, 1.2);
      box(`column-abacus-${i}`, 1.25, 0.16, 1.25, x, plinthH + colH - 0.17, colZ, m.marble);
    }
    // The pediment, its gable a golden sun, the crown on the apex, gilt acroteria at its corners.
    const peak = width * 0.22;
    const pediment = this.gableRoofParts(width + 0.4, depth + porch, peak, 0.45, roofBase, m.roof, m.marble, `${b.id}-pediment`);
    for (const p of pediment) p.position.z += porch / 2;
    parts.push(...pediment);
    const gableZ = depth / 2 + porch + 0.08;
    const sunY = roofBase + peak * 0.38;
    const sun = cyl("sun", 1.5, 0.12, 0, sunY, gableZ, m.gold, 24);
    sun.rotation.x = Math.PI / 2;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const len = i % 2 ? 0.55 : 0.85;
      const ray = box(`sun-ray-${i}`, 0.12, len, 0.06, Math.sin(a) * (0.75 + len / 2), sunY + Math.cos(a) * (0.75 + len / 2), gableZ, m.gold);
      ray.rotation.z = -a;
    }
    for (const s of [-1, 1]) cyl(`acroterion-${s}`, 0.5, 0.9, s * (width / 2 + 0.3), roofBase + 0.45, gableZ - 0.2, m.gold, 4, 0);
    const crownY = roofBase + peak + 0.15;
    const crownZ = depth / 2 + porch * 0.85;
    cyl("crown", 1.5, 0.45, 0, crownY + 0.22, crownZ, m.gold, 16);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      cyl(`crown-spike-${i}`, 0.3, 0.55, Math.sin(a) * 0.62, crownY + 0.7, crownZ + Math.cos(a) * 0.62, m.gold, 4, 0);
    }
    const jewel = MeshBuilder.CreatePolyhedron(`${b.id}-crown-jewel`, { type: 1, size: 0.25 }, this.scene);
    jewel.position.set(0, crownY + 0.75, crownZ);
    jewel.material = m.royal;
    parts.push(jewel);

    // ---- The cupola: a drum of glowing lights, a gilded dome, a lantern and spire — and the halo floating over it ----
    const cz = -depth * 0.18;
    const drumY = roofBase + peak - 0.6;
    const drumD = Math.min(width, depth) * 0.34;
    cyl("drum", drumD, 2.4, 0, drumY + 1.2, cz, m.marble, 24);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const light = box(`drum-light-${i}`, 0.5, 1.3, 0.1, Math.sin(a) * (drumD / 2 + 0.01), drumY + 1.3, cz + Math.cos(a) * (drumD / 2 + 0.01), m.stained[0]);
      light.rotation.y = a;
      const pier = box(`drum-pier-${i}`, 0.35, 2.4, 0.35, Math.sin(a + Math.PI / 8) * (drumD / 2 + 0.1), drumY + 1.2, cz + Math.cos(a + Math.PI / 8) * (drumD / 2 + 0.1), m.marble);
      pier.rotation.y = a;
    }
    cyl("drum-cornice", drumD + 0.6, 0.3, 0, drumY + 2.5, cz, m.gold, 24);
    const dome = CreateHemisphere(`${b.id}-dome`, { diameter: drumD + 0.2, segments: 24 }, this.scene);
    dome.position.set(0, drumY + 2.6, cz);
    dome.material = m.gold;
    parts.push(dome);
    const domeTop = drumY + 2.6 + (drumD + 0.2) / 2;
    cyl("lantern", 0.8, 0.9, 0, domeTop + 0.4, cz, m.marble, 8);
    cyl("spire", 0.7, 1.8, 0, domeTop + 1.75, cz, m.gold, 8, 0);
    const halo = MeshBuilder.CreateTorus(`${b.id}-halo`, { diameter: drumD * 0.8, thickness: 0.16, tessellation: 32 }, this.scene);
    halo.position.set(0, domeTop + 3.3, cz);
    halo.material = m.glow;
    parts.push(halo);

    // ---- The doors, the rose window over them, sconces and banners ----
    const doorW = 2.8;
    const doorH = 4.4;
    const front = depth / 2;
    box("door-frame", doorW + 0.6, doorH + 0.4, 0.12, 0, plinthH + (doorH + 0.4) / 2, front + 0.03, m.gold);
    box("door", doorW, doorH, 0.14, 0, plinthH + doorH / 2, front + 0.07, m.royal);
    for (let r = 0; r < 4; r++) for (const c of [-1, 1]) box(`door-stud-${r}-${c}`, 0.16, 0.16, 0.06, c * doorW * 0.25, plinthH + 0.8 + r * 1.0, front + 0.16, m.gold);
    box("door-seam", 0.06, doorH, 0.05, 0, plinthH + doorH / 2, front + 0.15, m.gold);
    const roseY = plinthH + height - 1.95; // (over the sign above the doors)
    const rose = cyl("rose", 2.4, 0.12, 0, roseY, front + 0.04, m.stained[1], 24);
    rose.rotation.x = Math.PI / 2;
    const roseRing = MeshBuilder.CreateTorus(`${b.id}-rose-ring`, { diameter: 2.5, thickness: 0.22, tessellation: 24 }, this.scene);
    roseRing.position.set(0, roseY, front + 0.12);
    roseRing.rotation.x = Math.PI / 2;
    roseRing.material = m.gold;
    parts.push(roseRing);
    for (let i = 0; i < 8; i++) {
      const spoke = box(`rose-spoke-${i}`, 0.07, 2.3, 0.05, 0, roseY, front + 0.12, m.gold);
      spoke.rotation.z = (i / 8) * Math.PI;
    }
    cyl("rose-heart", 0.5, 0.1, 0, roseY, front + 0.14, m.stained[0], 12).rotation.x = Math.PI / 2;
    for (const side of [-1, 1]) {
      box(`sconce-${side}`, 0.32, 0.5, 0.32, side * (doorW / 2 + 0.75), plinthH + doorH * 0.7, front + 0.22, m.glow);
      box(`sconce-cap-${side}`, 0.45, 0.12, 0.45, side * (doorW / 2 + 0.75), plinthH + doorH * 0.7 + 0.31, front + 0.22, m.gold);
      const bx = side * width * 0.33;
      const bannerH = height * 0.62;
      box(`banner-${side}`, 1.3, bannerH, 0.06, bx, plinthH + height - 0.9 - bannerH / 2, front + 0.05, m.royal);
      box(`banner-rod-${side}`, 1.6, 0.1, 0.12, bx, plinthH + height - 0.9, front + 0.09, m.gold);
      box(`banner-hem-${side}`, 1.3, 0.14, 0.08, bx, plinthH + height - 0.9 - bannerH, front + 0.08, m.gold);
      const emblem = MeshBuilder.CreatePolyhedron(`${b.id}-banner-emblem-${side}`, { type: 1, size: 0.32 }, this.scene);
      emblem.scaling.z = 0.3;
      emblem.position.set(bx, plinthH + height - 0.9 - bannerH * 0.35, front + 0.1);
      emblem.material = m.gold;
      parts.push(emblem);
    }

    // ---- Braziers before the steps ----
    const brazierZ = porch / 2 + (depth + porch + 2.2) / 2 + 0.9;
    const braziers: Vector3[] = [];
    for (const side of [-1, 1]) {
      const x = side * (width / 2 - 0.6);
      box(`brazier-plinth-${side}`, 1.0, 0.5, 1.0, x, 0.25, brazierZ, m.marble);
      cyl(`brazier-stem-${side}`, 0.3, 1.1, x, 1.05, brazierZ, m.gold, 8, 0.2);
      cyl(`brazier-bowl-${side}`, 0.6, 0.45, x, 1.8, brazierZ, m.gold, 12, 1.1);
      cyl(`brazier-coals-${side}`, 0.95, 0.1, x, 2.0, brazierZ, m.ember, 12);
      braziers.push(new Vector3(x, 2.05, brazierZ));
    }

    // The sign over the doors.
    parts.push(this.buildFacadeSign("STONERS HALL", width, depth, plinthH + doorH + 0.4, b.id, width * 0.3)); // (narrower: the round window clear above it)

    const merged = Mesh.MergeMeshes(this.dressed(parts), true, true, undefined, false, true);
    if (!merged) return;
    merged.name = `building-${b.id}`;
    merged.position = new Vector3(b.position.x, groundY, b.position.z);
    if (b.facingYaw) merged.rotation.y = b.facingYaw;
    merged.checkCollisions = true;
    merged.receiveShadows = true;
    this.shadows?.addShadowCaster(merged);

    // Fire in the braziers, and golden motes drifting up round the porch.
    if (!CityBuilder.effectsOn()) return;
    const yaw = b.facingYaw ?? 0;
    const world = (v: Vector3) => new Vector3(b.position.x + v.x * Math.cos(yaw) + v.z * Math.sin(yaw), groundY + v.y, b.position.z - v.x * Math.sin(yaw) + v.z * Math.cos(yaw));
    for (const at of braziers) {
      const fire = new ParticleSystem(`${b.id}-brazier`, 50, this.scene);
      fire.particleTexture = this.sparkTexture();
      fire.emitter = world(at);
      fire.minEmitBox = new Vector3(-0.25, 0, -0.25);
      fire.maxEmitBox = new Vector3(0.25, 0, 0.25);
      fire.color1 = new Color4(1, 0.75, 0.3, 0.9);
      fire.color2 = new Color4(1, 0.45, 0.1, 0.8);
      fire.colorDead = new Color4(0.6, 0.15, 0.02, 0);
      fire.minSize = 0.35;
      fire.maxSize = 0.7;
      fire.addSizeGradient(0, 1);
      fire.addSizeGradient(1, 0.2);
      fire.minLifeTime = 0.4;
      fire.maxLifeTime = 0.8;
      fire.direction1 = new Vector3(-0.15, 1, -0.15);
      fire.direction2 = new Vector3(0.15, 1.4, 0.15);
      fire.minEmitPower = 1;
      fire.maxEmitPower = 1.6;
      fire.gravity = new Vector3(0, 0.6, 0);
      fire.emitRate = 40;
      fire.blendMode = ParticleSystem.BLENDMODE_ADD;
      fire.start();
    }
    const motes = new ParticleSystem(`${b.id}-motes`, 60, this.scene);
    motes.particleTexture = this.sparkTexture();
    motes.emitter = world(new Vector3(0, plinthH + 0.3, depth / 2 + porch / 2));
    motes.minEmitBox = new Vector3(-width / 2, 0, -porch);
    motes.maxEmitBox = new Vector3(width / 2, 0, porch);
    motes.color1 = new Color4(1, 0.88, 0.5, 0.85);
    motes.color2 = new Color4(1, 0.95, 0.75, 0.6);
    motes.colorDead = new Color4(1, 0.85, 0.4, 0);
    motes.minSize = 0.06;
    motes.maxSize = 0.14;
    motes.minLifeTime = 3;
    motes.maxLifeTime = 5.5;
    motes.direction1 = new Vector3(-0.15, 0.5, -0.15);
    motes.direction2 = new Vector3(0.15, 0.9, 0.15);
    motes.minEmitPower = 0.5;
    motes.maxEmitPower = 0.9;
    motes.gravity = Vector3.Zero();
    motes.emitRate = 10;
    motes.blendMode = ParticleSystem.BLENDMODE_ADD;
    motes.start();
  }

  /**
   * The player's safe house — a cosy plastered cottage with a gable roof,
   * a green front door, a lantern either side and a lit "CORDOZAR" sign (the family's house in Splifford),
   * so it reads as the player's own place from down the street. Built in
   * local space with the door on +Z, then turned by facingYaw; the
   * interaction spot is the city's SafeHousePlacement.door, just outside.
   */
  private buildSafeHouse(b: BuildingPlacement) {
    const groundY = sampleTerrainHeight(b.position.x, b.position.z);
    const { width, depth, height } = b;
    const foundationH = 0.35;
    const noble = this.districtMaterials.get("noble");

    const plaster = new LitMaterial(`${b.id}-plaster`, this.scene);
    plaster.diffuseColor = Color3.FromHexString(b.colorHex);
    plaster.specularColor = new Color3(0.06, 0.06, 0.06);
    plaster.backFaceCulling = false; // the gable end caps share it
    const doorMat = new LitMaterial(`${b.id}-door-mat`, this.scene);
    doorMat.diffuseColor = new Color3(0.13, 0.36, 0.22);
    doorMat.specularColor = new Color3(0.1, 0.1, 0.1);
    const lanternMat = new LitMaterial(`${b.id}-lantern-mat`, this.scene);
    lanternMat.diffuseColor = new Color3(1, 0.85, 0.5);
    lanternMat.emissiveColor = new Color3(1, 0.78, 0.4);
    lanternMat.disableLighting = true;

    const parts: Mesh[] = [];
    parts.push(this.foundationPart(width, depth, foundationH, b.id));
    const wall = createBox(`${b.id}-wall`, { width, depth, height }, this.scene);
    wall.position.y = foundationH + height / 2;
    wall.material = plaster;
    parts.push(wall);
    const roofPeak = height * 0.55;
    parts.push(...this.gableRoofParts(width, depth, roofPeak, 0.45, foundationH + height, noble?.houseRoof ?? this.roofMaterial, plaster, b.id));
    parts.push(this.chimneyPart(width, depth, foundationH + height, roofPeak, b.id));

    const doorWidth = 1.5;
    const doorHeight = 2.4;
    const door = createBox(`${b.id}-door`, { width: doorWidth, height: doorHeight, depth: 0.1 }, this.scene);
    door.position.set(0, foundationH + doorHeight / 2, depth / 2 + 0.03);
    door.material = doorMat;
    parts.push(door);
    const step = createBox(`${b.id}-step`, { width: doorWidth + 0.8, height: foundationH, depth: 0.7 }, this.scene);
    step.position.set(0, foundationH / 2, depth / 2 + 0.35);
    step.material = this.foundationMaterial;
    parts.push(step);
    const porch = createBox(`${b.id}-porch`, { width: doorWidth + 1.4, height: 0.12, depth: 1.1 }, this.scene);
    porch.position.set(0, foundationH + doorHeight + 0.35, depth / 2 + 0.55);
    porch.material = this.shutterMaterial;
    parts.push(porch);
    [-1, 1].forEach((side) => {
      const lantern = createBox(`${b.id}-lantern-${side}`, { width: 0.22, height: 0.32, depth: 0.22 }, this.scene);
      lantern.position.set(side * (doorWidth / 2 + 0.45), foundationH + doorHeight * 0.75, depth / 2 + 0.14);
      lantern.material = lanternMat;
      parts.push(lantern);
      parts.push(...this.shutterParts(width, depth, foundationH + height * 0.45, `${b.id}-front`, side as 1 | -1, 2.2));
    });
    parts.push(...this.windowsExceptFront(width, depth, height, foundationH, b.id)); // the front has its own shuttered windows

    parts.push(this.buildFacadeSign("CORDOZAR", width, depth, foundationH + doorHeight + 0.6, b.id, width * 0.6));

    const merged = Mesh.MergeMeshes(this.dressed(parts), true, true, undefined, false, true);
    if (!merged) return;
    merged.name = `building-${b.id}`;
    merged.position = new Vector3(b.position.x, groundY, b.position.z);
    if (b.facingYaw) merged.rotation.y = b.facingYaw;
    merged.checkCollisions = true;
    merged.receiveShadows = true;
    this.shadows?.addShadowCaster(merged);
  }

  /** Each building model (the villages' church and mansions), loaded the first time one's put up: its parts, near and far. */
  private buildingModels = new Map<BuildingModel, Promise<Mesh[]>>();
  /** How far off a building model is drawn in full, then in its sparser copy (m); past that, not at all. */
  private static readonly MODEL_NEAR = QUALITY.modelNear; // (a village is mostly mansions: on a phone only the nearest few in full)
  private static readonly MODEL_FAR = QUALITY.modelFar;

  private loadBuildingModel(model: BuildingModel): Promise<Mesh[]> {
    let loading = this.buildingModels.get(model);
    if (!loading) {
      loading = SceneLoader.ImportMeshAsync("", BUILDINGS_FOLDER, `${model}.glb`, this.scene).then((r) => {
        const meshes = r.meshes.filter((m): m is Mesh => m instanceof Mesh && m.getTotalVertices() > 0);
        for (const m of meshes) {
          m.setParent(null);
          m.isPickable = false;
          // (The sources themselves kept far under the world — switched off, their instances would go with them. Their turn and
          // mirroring, glTF's to Babylon's, kept: each instance takes it on — see buildModelBuilding.)
          m.position.set(0, -10000, 0);
        }
        r.meshes.filter((m) => !(m instanceof Mesh) || m.getTotalVertices() === 0).forEach((m) => m.dispose());
        for (const m of meshes) wearHouses(m.material);
        const near = meshes.filter((m) => !m.name.endsWith("-far"));
        // Each part's sparser copy further off, then nothing.
        for (const m of near) {
          const far = meshes.find((f) => f.name === `${m.name}-far`);
          if (far) m.addLODLevel(CityBuilder.MODEL_NEAR, far);
          m.addLODLevel(CityBuilder.MODEL_FAR, null);
        }
        return near;
      });
      this.buildingModels.set(model, loading);
    }
    return loading;
  }

  /**
   * A building made from a model (BuildingPlacement.model): solid at once — a plain box its size, unseen, in the world's colliders —
   * and seen once its model's in (an instance of each of its parts, on the ground, turned to face as it should).
   */
  private buildModelBuilding(b: BuildingPlacement, model: BuildingModel) {
    const span = CityBuilder.groundSpan(b);
    const groundY = span.y;
    this.footing(b, span.y, span.low);
    // (Its way in toward the way it faces: a model with its door on its −Z side turned round.)
    const size = BUILDING_MODEL_SIZE[model];
    const yaw = (b.facingYaw ?? 0) + (size.doorAtBack ? Math.PI : 0) + (size.doorTurn ?? 0);
    // (A mansion's only put up on level ground: on a rise, its plot's left bare rather than the house half in the hill.)
    if (model !== "church" && model !== "farmhouse" && !b.id.startsWith("rural-") && !b.id.startsWith("avenue-row-") && !b.id.includes("-house-")) {
      const corners = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => sampleTerrainHeight(b.position.x + (sx * b.width) / 2, b.position.z + (sz * b.depth) / 2)));
      if (Math.max(...corners) - Math.min(...corners) > 0.45) return;
    }
    const facing = b.facingYaw ?? 0;
    // (A headshop's open forge and its yard under the roof are no way in either: the whole of it is solid, its keeper out front.)
    const body = model === "headshop" ? { along: 0, width: b.width, depth: b.depth } : size.solid && !b.modelScale ? size.solid : { along: 0, width: b.width * 0.92, depth: b.depth * (b.modelScale ? 0.7 : 0.92) };
    const solid = createBox(`building-${b.id}-solid`, { width: body.width, height: b.height * 0.7, depth: body.depth }, this.scene);
    solid.position.set(b.position.x + Math.sin(facing) * body.along, groundY + b.height * 0.35, b.position.z + Math.cos(facing) * body.along);
    solid.rotation.y = facing; // (width and depth are as it faces, however its model's turned to get its door to the front)
    solid.isVisible = false;
    solid.isPickable = false;
    solid.checkCollisions = true;
    solid.freezeWorldMatrix();
    if (model === "coffeeshop") this.shopSign(b, groundY, "Coffeeshop");
    if (model === "farmhouse") this.shopSign(b, groundY, "Werkstatt");
    if (model === "headshop") this.shopSign(b, groundY, "Headshop");
    if (model === "headshop") this.headshopCounter(b, groundY);
    void this.loadBuildingModel(model).then((parts) => {
      for (const part of parts) {
        const inst = part.createInstance(`building-${b.id}-${part.name}`);
        inst.position.set(b.position.x, groundY - 0.05 - (size.sink ?? 0) * (b.modelScale ?? 1), b.position.z);
        inst.scaling.copyFrom(part.scaling).scaleInPlace((size.scale ?? 1) * (b.modelScale ?? 1));
        // (Its own turn — glTF's half-turn about Y — and its facing, both about Y, so either order.)
        inst.rotationQuaternion = Quaternion.RotationAxis(Vector3.Up(), yaw).multiply(part.rotationQuaternion ?? Quaternion.Identity());
        inst.isPickable = false;
        inst.freezeWorldMatrix();
      }
      if (this.shadows) for (const part of parts) if (!this.shadows.getShadowMap()?.renderList?.includes(part)) this.shadows.addShadowCaster(part);
    });
  }

  /** A shop's wooden sign out front: a post beside its door, a painted board hung off the post's top by one end (the post at its end, not through it). */
  private shopSign(b: BuildingPlacement, groundY: number, text: string) {
    const yaw = b.facingYaw ?? 0;
    const lx = b.width / 2 - 0.4;
    const lz = b.depth / 2 + 1.3;
    const at = (u: number, v: number) => ({ x: b.position.x + Math.cos(yaw) * u + Math.sin(yaw) * v, z: b.position.z - Math.sin(yaw) * u + Math.cos(yaw) * v });
    const postAt = at(lx, lz);
    const postY = Math.max(groundY - 0.6, sampleGroundHeight(postAt.x, postAt.z)); // (on the ground where it stands — the street's paving in a town)
    const wood = (this.shopSignWood ??= (() => {
      const m = new LitMaterial("shop-sign-wood", this.scene);
      m.diffuseColor = new Color3(0.32, 0.21, 0.12);
      m.specularColor = Color3.Black();
      return m;
    })());
    let face = this.shopSignFaces.get(text);
    if (!face) {
      const tex = new DynamicTexture(`shop-sign-text-${text}`, { width: 512, height: 160 }, this.scene, true);
      const ctx = tex.getContext() as CanvasRenderingContext2D;
      ctx.fillStyle = "#5a3a1e";
      ctx.fillRect(0, 0, 512, 160);
      ctx.strokeStyle = "#2c1a0c";
      ctx.lineWidth = 10;
      ctx.strokeRect(5, 5, 502, 150);
      ctx.fillStyle = "#f2d38a";
      ctx.font = "bold 74px Georgia, serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, 256, 84);
      tex.update();
      face = new LitMaterial(`shop-sign-face-${text}`, this.scene);
      face.diffuseTexture = tex;
      face.emissiveColor = new Color3(0.1, 0.08, 0.06);
      face.specularColor = Color3.Black();
      this.shopSignFaces.set(text, face);
    }
    const post = MeshBuilder.CreateBox(`shop-sign-post-${b.id}`, { width: 0.16, height: 2.6, depth: 0.16 }, this.scene);
    post.position.set(postAt.x, postY + 1.3, postAt.z);
    post.material = wood;
    // (An arm out from the post's top, the board hanging from it: out away from the house's middle, so it's never in front of the door.)
    const arm = MeshBuilder.CreateBox(`shop-sign-arm-${b.id}`, { width: 1.95, height: 0.1, depth: 0.1 }, this.scene);
    const armAt = at(lx + 0.95, lz);
    arm.position.set(armAt.x, postY + 2.5, armAt.z);
    arm.rotation.y = yaw;
    arm.material = wood;
    const boardAt = at(lx + 1.0, lz);
    // A plain wooden board, and its painted face on each side as a plane of its own — each read the right way round from its side
    // (one box with the picture on every face showed it mirrored from behind).
    const board = MeshBuilder.CreateBox(`shop-sign-board-${b.id}`, { width: 1.7, height: 0.55, depth: 0.06 }, this.scene);
    board.position.set(boardAt.x, postY + 2.1, boardAt.z);
    board.rotation.y = yaw;
    board.material = wood;
    const faces = [0, Math.PI].map((turn, k) => {
      const plane = MeshBuilder.CreatePlane(`shop-sign-face-${b.id}-${k}`, { width: 1.66, height: 0.51 }, this.scene);
      const out = k === 0 ? 0.035 : -0.035;
      plane.position.set(boardAt.x + Math.sin(yaw) * out, postY + 2.1, boardAt.z + Math.cos(yaw) * out);
      plane.rotation.y = yaw + Math.PI + turn; // (a plane faces −Z: turned so its picture faces out from its side)
      plane.material = face!;
      return plane;
    });
    for (const m of [post, arm, board, ...faces]) {
      m.isPickable = false;
      m.freezeWorldMatrix();
    }
  }
  private shopSignWood: LitMaterial | null = null;

  /** A headshop's counter across its open front, its keeper behind it (see NPCManager's standsInside). */
  private headshopCounter(b: BuildingPlacement, groundY: number) {
    const yaw = b.facingYaw ?? 0;
    const lz = b.depth / 2 - 0.4;
    const x = b.position.x + Math.sin(yaw) * lz;
    const z = b.position.z + Math.cos(yaw) * lz;
    const wood = (this.shopSignWood ??= (() => {
      const m = new LitMaterial("shop-sign-wood", this.scene);
      m.diffuseColor = new Color3(0.32, 0.21, 0.12);
      m.specularColor = Color3.Black();
      return m;
    })());
    const body = MeshBuilder.CreateBox(`headshop-counter-${b.id}`, { width: 3.4, height: 1.0, depth: 0.6 }, this.scene);
    body.position.set(x, groundY + 0.5, z);
    body.rotation.y = yaw;
    body.material = wood;
    const top = MeshBuilder.CreateBox(`headshop-counter-top-${b.id}`, { width: 3.6, height: 0.08, depth: 0.75 }, this.scene);
    top.position.set(x, groundY + 1.04, z);
    top.rotation.y = yaw;
    top.material = wood;
    for (const m of [body, top]) {
      m.isPickable = false;
      m.freezeWorldMatrix();
    }
  }
  private shopSignFaces = new Map<string, LitMaterial>();

  /**
   * What a building stands on: the village's level ground, or — a house on a slope (a hillside village's, a lone one out on the land) —
   * just under its highest corner, so none of it is sunk into the hill, a stone footing under it down to the ground on the low side
   * (see footing). On ground near enough level, its lowest corner, as ever.
   */
  private static groundSpan(b: BuildingPlacement): { y: number; low: number } {
    // (A village's houses too: some villages lie on the slope.)
    if (!b.id.startsWith("rural-") && !b.id.includes("-house-")) {
      const y = sampleTerrainHeight(b.position.x, b.position.z);
      return { y, low: y };
    }
    const yaw = b.facingYaw ?? 0;
    const heights = [-1, 0, 1].flatMap((u) =>
      [-1, 0, 1].map((v) => sampleDrawnTerrainHeight(b.position.x + (Math.cos(yaw) * u * b.width) / 2 + (Math.sin(yaw) * v * b.depth) / 2, b.position.z - (Math.sin(yaw) * u * b.width) / 2 + (Math.cos(yaw) * v * b.depth) / 2)),
    );
    const low = Math.min(...heights);
    const high = Math.max(...heights);
    return high - low < 0.25 ? { y: low, low } : { y: high - 0.1, low };
  }

  /** A house's footing on a slope: dressed stone under it, from below the ground on its low side up to its floor. */
  private footing(b: BuildingPlacement, y: number, low: number) {
    if (y - low < 0.15) return;
    const h = y - low + 0.6;
    const m = createBox(`footing-${b.id}`, { width: b.width * 0.97, height: h, depth: b.depth * 0.97 }, this.scene);
    m.position.set(b.position.x, y + 0.05 - h / 2, b.position.z);
    m.rotation.y = b.facingYaw ?? 0;
    m.computeWorldMatrix(true);
    m.bakeCurrentTransformIntoVertices();
    applyWorldScaledUV(m, WALL_TEXTURE_TILE_SIZE);
    m.material = this.wallMaterial;
    const key = `${CityBuilder.batchCell(b.position.x, b.position.z)}|${this.wallMaterial.uniqueId}`;
    const list = this.batches.get(key);
    if (list) list.push(m);
    else this.batches.set(key, [m]);
  }

  private buildOne(b: BuildingPlacement) {
    if (b.model) {
      this.buildModelBuilding(b, b.model);
      return;
    }
    if (b.id === "palace-gate") {
      this.buildCastle(b);
      return;
    }
    if (b.id === "rathaus-hall") {
      this.buildRathaus(b);
      return;
    }
    if (b.id === "healing-shop" || b.id.startsWith("healing-shop-")) {
      this.buildHealingShop(b);
      return;
    }
    if (b.id === "weapons-store" || b.id.startsWith("weapons-store-")) {
      this.buildWeaponsStore(b);
      return;
    }
    if (b.id === "feats-hall" || b.id.startsWith("feats-hall-")) {
      this.buildFeatsHall(b);
      return;
    }
    if (b.id === "coffee-shop" || b.id.startsWith("coffee-shop-")) {
      this.buildCoffeeshop(b);
      return;
    }
    if (b.id === "werkstatt" || b.id.startsWith("werkstatt-")) {
      // (Every Werkstatt the farmhouse model now, its sign out front — see buildModelBuilding.)
      void this.buildWerkstatt;
      this.buildModelBuilding({ ...b, model: "farmhouse", width: BUILDING_MODEL_SIZE.farmhouse.width, depth: BUILDING_MODEL_SIZE.farmhouse.depth, height: BUILDING_MODEL_SIZE.farmhouse.height }, "farmhouse");
      return;
    }
    if (b.id === "waffenschmied" || b.id.startsWith("waffenschmied-")) {
      this.buildSmithy(b);
      return;
    }
    if (b.id === "customer-support" || b.id.startsWith("customer-support-")) {
      this.buildCustomerSupport(b);
      return;
    }
    if (b.id === "safe-house") {
      this.buildSafeHouse(b);
      return;
    }
    if (b.id === "ancient-library") {
      this.buildLibrary(b);
      return;
    }

    const span = CityBuilder.groundSpan(b);
    const groundY = span.y;
    this.footing(b, span.y, span.low);
    const isAvenueRow = b.id.startsWith("avenue-row-");
    // Avenue row-houses always use Adelsviertel's own standard materials
    // (Stone Wall 05/Gray Roof 01) regardless of which Bezirk they
    // geographically fall in — the avenue passes through all three outer
    // districts, and this keeps the boulevard's own look consistent
    // along its whole length rather than shifting material with whatever
    // district it happens to be crossing at that point.
    const district = isAvenueRow ? DISTRICTS[0] : nearestDistrict(b.position.x, b.position.z);
    const archetype = b.archetype ?? "village";
    const rawSeed = seedFor(b.position.x, b.position.z);
    const materials = this.districtMaterials.get(district.id);

    // Picks this building's own wall/roof pair from its district's
    // material set — the luxury roll (Adelsviertel's ~5-10% Stone Tile
    // Wall/Roof Slates 03 buildings) takes priority over the regular
    // per-archetype picks, then shop/workshop-specific materials, then
    // the district's own standard house wall/roof as the fallback for
    // everything else (village, hut, barn, church, royal-outside-
    // Adelsviertel, and Adelsviertel's own non-luxury majority).
    let facadeMat: Material;
    let roofMat: Material;
    const town = b.style ? this.townMaterials(b.style) : null;
    if (town) {
      facadeMat = town.wall;
      roofMat = town.roof;
    } else if (materials) {
      const isLuxury = district.id === "noble" && rawSeed < ADEL_LUXURY_CHANCE && materials.luxuryWall && materials.luxuryRoof;
      if (isLuxury) {
        facadeMat = materials.luxuryWall!;
        roofMat = materials.luxuryRoof!;
      } else if (archetype === "shop" && materials.shopWall) {
        facadeMat = materials.shopWall;
        roofMat = materials.houseRoof;
      } else if (archetype === "workshop" && materials.specialWall && materials.specialRoof) {
        facadeMat = materials.specialWall;
        roofMat = materials.specialRoof;
      } else {
        facadeMat = materials.houseWall;
        roofMat = materials.houseRoof;
      }
    } else {
      // Shouldn't happen once every district has a material set (all
      // four now do) — kept as a robust fallback rather than letting a
      // future district addition crash building generation outright.
      facadeMat = this.roofMaterial;
      roofMat = this.roofMaterial;
    }

    // Gable-roofed archetypes (village/shop/workshop/barn) reuse this
    // same wall material for their triangular gable-end caps too (see
    // gableEndCapParts) — a flat single-sided triangle whose front
    // face's normal ends up pointing inward on one of the two ends.
    // Disabling culling costs nothing visually on the box-shaped wall
    // parts (a closed box's inside is never seen either way) and is
    // what actually makes both gable ends visible from outside instead
    // of just one. Both LitMaterial and PBRMaterial (everything
    // districtMaterials produces) support this the same way.
    if (facadeMat instanceof StandardMaterial || facadeMat instanceof PBRMaterial) {
      facadeMat.backFaceCulling = false;
    }

    const parts = this.composeBuilding(archetype, b.width, b.depth, b.height, facadeMat, b.id, roofMat);

    // Handelsviertel: every building gets bargeboard/ridge/eaves trim
    // (only shop/village archetypes ever occur here, per this
    // district's archetypeWeights, so the peak/overhang/foundation
    // numbers below only need to cover those two — matched exactly to
    // what composeBuilding's own shop/village cases use internally, or
    // this trim wouldn't align with the actual roof slabs).
    if (district.id === "trade" && materials?.trimMaterial) {
      const isShop = archetype === "shop";
      const roofPeak = isShop ? b.height * 0.32 : b.height * 0.55;
      const overhang = isShop ? 0.4 : 0.35;
      const foundationH = isShop ? 0.3 : 0.35;
      parts.push(...this.buildRoofTrimParts(b.width, b.depth, roofPeak, overhang, foundationH + b.height, materials.trimMaterial, b.id));
    }
    // Every shop gets a signboard above its entrance, "pretty big" per request.
    if (archetype === "shop") {
      parts.push(this.buildShopSign(b.width, b.depth, b.height, b.id, rawSeed));
    }
    // Main-avenue row-houses additionally get the apartment-style window
    // grid — "so it looks like an apartment."
    if (isAvenueRow) {
      const foundationH = archetype === "shop" ? 0.3 : 0.35;
      parts.push(...this.buildApartmentWindows(b.width, b.depth, b.height, foundationH, b.id));
    } else if (archetype !== "hut") {
      // Every other building gets a wood-textured window on each of its
      // four flat sides (at least 2 total, well above the "at least 2"
      // ask) — "make every building have windows on every side," shops
      // included. Hut is skipped (round, no flat side faces); avenue
      // row-houses are handled above instead, kept exactly as they were
      // per request (their own, more extensive window treatment already
      // covers every side).
      const foundationH = archetype === "shop" || archetype === "workshop" ? 0.3 : archetype === "barn" ? 0.35 : archetype === "church" ? 0.4 : archetype === "royal" ? 0.5 : 0.35;
      // (A barn has its own openings: see barnDetails.)
      if (archetype !== "barn") parts.push(...this.buildWindowsAllSides(b.width, b.depth, b.height, foundationH, b.id));
    }

    // (Not on a phone: the posts, beams, trims and lean-tos on every one of hundreds of houses were the most of what put the load's
    // memory over what an iPhone allows — and on its small screen they're barely seen.)
    if (archetype !== "hut" && QUALITY.name === "high") {
      const foundationH = archetype === "shop" || archetype === "workshop" ? 0.3 : archetype === "barn" ? 0.35 : archetype === "church" ? 0.4 : archetype === "royal" ? 0.5 : 0.35;
      parts.push(...this.addConstructionDetails(archetype, b, foundationH, facadeMat, roofMat, district.id !== "trade"));
    }

    // The capital's houses stand taller — built at their layout height and stretched as they're placed (more storeys' worth of windows would mean far more pieces to build, and memory to build them in).
    this.batchBuilding(b, parts, groundY, !b.style && Math.hypot(b.position.x, b.position.z) < WALL_RADIUS ? KUSHTAR_HEIGHT_SCALE : 1);
  }

  /**
   * What makes a box read as a built house: corner posts (timber) or
   * quoins (stone) breaking the hard corners, a wall plate under the
   * eaves and a floor beam on taller houses — all standing a little proud
   * of the wall — bargeboards, ridge and eaves on gable roofs, now and
   * then a lean-to annex on one side, a flower box under the front window
   * or a crate or barrel by the door. Seeded per building, so a street
   * keeps the same houses every time. The small pieces are detail
   * materials: batched apart, no shadows, and not drawn from far away.
   */
  private addConstructionDetails(archetype: BuildingArchetype, b: BuildingPlacement, foundationH: number, facadeMat: Material, roofMat: Material, roofTrim: boolean): Mesh[] {
    const parts: Mesh[] = [];
    const id = b.id;
    const hash = hashString(id);
    const r = (k: number) => seedFor(hash * 0.0137 + k * 3.1, hash * 0.0071 - k * 1.7);
    const W = b.width;
    const D = b.depth;
    const H = b.height;
    const top = foundationH + H;
    const box = (name: string, w: number, h: number, d: number, x: number, y: number, z: number, material: Material) => {
      const m = createBox(`${id}-${name}`, { width: w, height: h, depth: d }, this.scene);
      m.position.set(x, y, z);
      m.material = material;
      parts.push(m);
      return m;
    };
    const stone = archetype === "royal" || archetype === "church";
    // Corners.
    const post = stone ? 0.44 : 0.26;
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) box(`corner-${sx}${sz}`, post, H, post, (sx * W) / 2, foundationH + H / 2, (sz * D) / 2, stone ? this.detailStoneMaterial : this.detailWoodMaterial);
    // Wall plate under the eaves; a floor beam (jettied a touch further out) on two-storey houses.
    box("wallplate", W + 0.18, 0.2, D + 0.18, 0, top - 0.1, 0, stone ? this.detailStoneMaterial : this.detailWoodMaterial);
    if (!stone && H > 3.6) box("floorbeam", W + 0.24, 0.22, D + 0.24, 0, foundationH + H * 0.48, 0, this.detailWoodMaterial);
    // Roof trim on gable roofs (Handelsviertel already has its own).
    const gable: Partial<Record<BuildingArchetype, [number, number]>> = { village: [0.55, 0.35], shop: [0.32, 0.4], workshop: [0.16, 0.5], barn: [0.62, 0.45] };
    const g = gable[archetype];
    if (g && roofTrim) parts.push(...this.buildRoofTrimParts(W, D, H * g[0], g[1], top, this.detailWoodMaterial, id));
    // Now and then a lean-to annex against one side — houses that grew over the years.
    if (g && r(1) < 0.4 && !id.startsWith("avenue-row-")) {
      const side = r(2) < 0.5 ? -1 : 1;
      const aw = 1.3 + r(3) * 0.7;
      const ad = D * (0.4 + r(4) * 0.2);
      const ah = H * (0.45 + r(5) * 0.2) + foundationH;
      const az = (r(6) - 0.5) * (D - ad) * 0.8;
      const annex = box("annex", aw, ah, ad, side * (W / 2 + aw / 2 - 0.15), ah / 2, az, facadeMat);
      applyWorldScaledUV(annex, BUILDING_TEXTURE_TILE_SIZE);
      const pitch = 0.32;
      const roof = box("annexroof", aw + 0.5, 0.12, ad + 0.4, side * (W / 2 + aw / 2), ah + 0.18, az, roofMat);
      roof.rotation.z = side * -pitch;
      applyWorldScaledUV(roof, BUILDING_TEXTURE_TILE_SIZE);
    }
    // A flower box under the front window of some cottages.
    if (archetype === "village" && r(7) < 0.45) {
      const y = foundationH + H * 0.6 - 0.34;
      box("planter", 0.8, 0.18, 0.24, W * 0.3, y - 0.08, D / 2 + 0.16, this.detailWoodMaterial);
      box("planter-green", 0.74, 0.16, 0.2, W * 0.3, y + 0.07, D / 2 + 0.16, this.planterMaterial);
    }
    // A crate or a barrel by the door.
    if (r(8) < 0.3) {
      const x = (r(9) < 0.5 ? -1 : 1) * 1.05;
      if (r(10) < 0.5) {
        box("crate", 0.55, 0.55, 0.55, x, 0.275, D / 2 + 0.45, this.detailWoodMaterial).rotation.y = r(11) * 0.6;
      } else {
        const barrel = MeshBuilder.CreateCylinder(`${id}-barrel`, { diameter: 0.55, height: 0.75, tessellation: 8 }, this.scene);
        barrel.position.set(x, 0.375, D / 2 + 0.45);
        barrel.material = this.detailWoodMaterial;
        parts.push(barrel);
      }
    }
    return parts;
  }

  // ---------- Batching ----------
  //
  // A regular building is ~6 parts in ~6 materials. Drawn one by one,
  // hundreds of them meant thousands of draw calls (times three: the
  // view, the shadow map and the glow pass). Instead every part is
  // placed in the world and dropped into a batch of the same material in
  // the same patch of the city; at the end each batch is merged into one
  // mesh — one draw call per material per patch, however many houses.
  // Each building keeps an invisible box for walking into and for
  // line-of-sight checks, which is also far cheaper to collide with than
  // the merged geometry.

  private static readonly BATCH_CELL = 70;
  private batches = new Map<string, Mesh[]>();
  /** Merged batches so far (they're named by it). */
  private batchCount = 0;

  /** The batching cell a building at (x, z) belongs to. */
  private static batchCell(x: number, z: number): string {
    return `${Math.floor(x / CityBuilder.BATCH_CELL)},${Math.floor(z / CityBuilder.BATCH_CELL)}`;
  }

  private batchBuilding(b: BuildingPlacement, parts: Mesh[], groundY: number, heightScale = 1) {
    const placement = new TransformNode(`place-${b.id}`, this.scene);
    placement.position.set(b.position.x, groundY, b.position.z);
    placement.scaling.y = heightScale;
    // Turned a degree or two off the street grid (not the avenue frontages) — streets that were built, not stamped.
    const yaw = (b.facingYaw ?? 0) + (b.id.startsWith("avenue-row-") ? 0 : (seedFor(hashString(b.id) * 0.019, 7.7) - 0.5) * 0.06);
    placement.rotation.y = yaw;
    placement.computeWorldMatrix(true);
    const cell = CityBuilder.batchCell(b.position.x, b.position.z);
    for (const part of parts) {
      part.parent = placement;
      part.computeWorldMatrix(true);
      part.setParent(null);
      part.bakeCurrentTransformIntoVertices();
      const key = `${cell}|${part.material?.uniqueId ?? "none"}`;
      const list = this.batches.get(key);
      if (list) list.push(part);
      else this.batches.set(key, [part]);
    }
    placement.dispose();

    // The walk-into / line-of-sight box (named building-* — see CrowdManager's sight checks).
    const h = b.height * heightScale + 1.2;
    const box = createBox(`building-${b.id}`, { width: b.width, depth: b.depth, height: h }, this.scene);
    box.position.set(b.position.x, groundY + h / 2, b.position.z);
    box.rotation.y = yaw;
    box.isVisible = false;
    box.checkCollisions = true;
    box.freezeWorldMatrix();
  }

  /** Merges each batch into one mesh. Call once, after every building is built. */
  private flushBatches() {
    for (const parts of this.batches.values()) {
      const merged = parts.length === 1 ? parts[0] : Mesh.MergeMeshes(parts, true, true, undefined, false, false);
      if (!merged) continue;
      merged.isPickable = false;
      merged.checkCollisions = false;
      merged.receiveShadows = true;
      if (merged.material && this.detailMaterials.has(merged.material)) {
        // Small construction details: not merged further (GameEngine merges "city-batch-*"), no shadows, and only drawn near enough to see.
        merged.name = `city-detail-${this.batchCount++}`;
        merged.addLODLevel(DETAIL_DRAW_DISTANCE, null);
        this.detailMeshes.push(merged);
        continue;
      }
      merged.name = `city-batch-${this.batchCount++}`;
      this.shadows?.addShadowCaster(merged);
    }
    this.batches.clear();
  }
}
