// src/babylon/world/WildsBuilder.ts
// The wilds outside the city walls: pine forests in clusters across the
// land, ghost gums, little low-poly trees and the odd flowering tree out
// in the open, grey boulders, mossy stones and bushes, and small wild weed
// plants on the ground (thickest in the woods) — thinning out up the
// foothills and gone above the tree line.
//
// The trees are real models (public/assets/models/trees, made small by
// scripts/build-trees.mjs) — dressed in snow round Ganjagrad and in autumn
// colours round Blazington — each a little different in size and shape.
// The parks' and towns' trees are planted with them too (see treeSpots).
//
// Built for a big world without a big cost:
//  - Every kind is drawn many times with thin instances. The map is split
//    into square chunks, and only the chunks in range and in view are put
//    into the instance lists.
//  - One look per tree, so trees never change shape as you move about:
//    the model (with half its leaf cards on a computer, a quarter on a
//    phone — see Quality.treeDetail) out to the near distance, casting
//    shadows close by; far off, in the haze, a very sparse copy of the same
//    tree on a computer (on a phone, nothing: trees appear as you come
//    near), swapped a whole chunk at a time; past the haze, nothing.
//  - Per kind there are just three meshes (near + shadow, detailed,
//    simple) whose instance lists are refilled when the chunks they cover
//    change — not a mesh per kind per chunk: a thousand-odd Babylon
//    meshes cost ~90 MB of memory on their own.
//  - Trees' trunks and stones are solid via a small pool of invisible
//    colliders that follow the player, not thousands of collision meshes —
//    each only as wide and as high as the thing itself (leaves are walked and
//    flown through, a stone's jumped over), and given to the people walking
//    about as round footprints (core/ColliderIndex.setRoundSolids).

import { distanceFade, fadeWithDistance, keepWhole } from "./DistanceFade";
import { addWindSway } from "./WindSway";
import {
  type AssetContainer,
  BoundingInfo,
  Camera,
  Color3,
  Frustum,
  Matrix,
  Plane,
  Material,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Quaternion,
  Scene,
  SceneLoader,
  ShadowGenerator,
  StandardMaterial,
  Vector3,
  VertexBuffer,
  VertexData,
} from "@babylonjs/core";
import { CITY_RADIUS, MAP_RADIUS, MOUNTAIN_BASE, ROAD_PAVING_LIFT, coastAt, fbm, groundLayersAt, sampleDrawnTerrainHeight, smoothstep, furAt, meadowField } from "./TerrainBuilder";
import {
  HAMLET_SITES,
  distanceToRoad,
  ROAD_HALF_WIDTH,
  ROAD_LINES,
  SPLIFFORD_CENTER,
  SPLIFFORD_FLAT_RADIUS,
  climateAt,
  hamletAt,
  isSettled,
  isWater,
  townAt,
  townSite,
  COAST_LINE,
  RIVER_HALF_WIDTH,
  RIVER_BANK_WIDTH,
  RIVER_LINE,
  distanceToRiver,
} from "../../content/world/geography";

/** In the river or down its bank (the bank's slope runs RIVER_BANK_WIDTH past the water): no trees, plants or barrels there — they stood in the
 * water beside Twinbridge's bridge, and down the banks all along it (2026-11-27). The bank's boulders are laid on their own (placeStones). */
const onRiverBank = (x: number, z: number) => distanceToRiver(x, z) < RIVER_HALF_WIDTH + RIVER_BANK_WIDTH + 1;
import { distanceToTrail, trailLines } from "../../content/world/trails";
import { TREES_FOLDER } from "../../content/assetPaths";
import { createPbrTextureSetMaterial } from "./PbrTextureSet";
import { LoadingTracker } from "../core/LoadingTracker";
import { addFrost } from "./SnowCover";
import { QUALITY } from "../core/Quality";
import { PLANTED_TREES, type PlantedTreeKind } from "./treeSpots";
import { HAMLET_BUILDINGS, HAMLET_SHOPS, HAMLET_WERKSTAETTEN, VILLAGE_GARDENS } from "../../content/cities/towns";
import { inKushtarHouse, KUSHTAR_HOUSES, kushtarQuarter, kushtarStreetRoom, plazaDepth } from "../../content/cities/kushtar/plan";
import { footprintsMeet, laneRoomAt, villageFeel, villagePlan, villageWealth } from "../../content/cities/towns/villageLayouts";
import { BUILDING_MODEL_SIZE } from "../../types";
import { setRoundSolids, type RoundSolid } from "../core/ColliderIndex";
import { giantShape, giantWayAt } from "../../content/world/giant";

type KindId = PlantedTreeKind | "treeTall" | "treeOlive" | "treeBroad" | "gumOld" | "lowOld" | "plantTinyA" | "plantTinyB" | "plantTinyC" | "leafPile" | "shrubC" | "shrubD" | "bloomPinkB" | "bloomRedB" | "bloomYellowB" | "leafPileB" | "leafPileC" | "plantTinyE" | "plantTinyF" | "pincushion" | "pincushionPink" | "pincushionBlue" | "fescue" | "agaric" | "hillTower" | "spruce" | "snowSpruce" | "rock" | "mossRock" | "blossom" | "bush" | "weed" | "stone" | "snowStone" | "pebble";

/** How a tree model is dressed: as it comes, with snow on its branches, or in autumn colours. */
type Look = "plain" | "frost" | "autumn" | "deep" | "fresh" | "olive" | "pink" | "blue";

interface Kind {
  id: KindId;
  /**
   * The parts drawn near (casting shadows), in the middle distance, and far
   * off. The model trees' near and middle parts are the same model, which
   * arrives with loadModels — until then the far shape stands in.
   */
  near: Mesh[];
  mid: Mesh[];
  far: Mesh[];
  /** Metres tall at scale 1 (the trees' shapes are all made 1 m tall; rocks and scrub are made to size, 1). */
  height: number;
  /** What's solid of it, as measured off its model (none: walk-through). */
  solid?: SolidShape;
  castsShadow: boolean;
  /** Drawn in the far tier at all (a knee-high bush at 300 m is a pixel — not worth its vertices). */
  farVisible: boolean;
  /** Drawn only round the player (the chunks that cast shadows) — the little plants on the ground. */
  nearOnly?: boolean;
  /** Breadth relative to the model's own (a slimmer tree than it was modelled). */
  slim?: number;
  /** The tree model it's drawn with, and how it's dressed. */
  model?: { file: string; look: Look };
}

/**
 * What's solid of a kind: its trunks (a model can have several, not always in its middle) or its body — where each stands and how
 * wide, as shares of the thing's breadth — and how high that goes, as a share of its height.
 */
interface SolidShape {
  parts: [x: number, z: number, radius: number][];
  top: number;
  standable?: boolean;
}

// Measured off the models (their bark, near the ground, in the same mirrored X as they're drawn with).
const PINE_TRUNK: SolidShape = { parts: [[0, 0, 0.04]], top: 0.42 };
/** The pack tree: its trunk's foot, as measured by build-props (share of its height, about the same of its model's breadth). */
const PACK_TRUNK: SolidShape = { parts: [[0, 0, 0.038]], top: 0.3 };
const BARREL_BODY: SolidShape = { parts: [[0, 0, 0.38]], top: 1 };
const GUM_TRUNK: SolidShape = { parts: [[-0.069, -0.011, 0.058]], top: 0.3 };
const LOWPOLY_TRUNKS: SolidShape = {
  parts: [
    [0.27, -0.007, 0.024],
    [-0.311, -0.01, 0.024],
  ],
  top: 0.3,
};
const BLOSSOM_TRUNKS: SolidShape = {
  parts: [
    [-0.931, -0.027, 0.03],
    [-0.188, -0.027, 0.024],
    [0.678, -0.029, 0.024],
  ],
  top: 0.35,
};
const ROCK_BODY: SolidShape = { parts: [[0, 0, 0.8]], top: 0.98, standable: true };
const BOULDER_BODY: SolidShape = { parts: [[0, 0, 0.85]], top: 0.62, standable: true };
/** A stone that stands less than this over the ground (m) is walked over: no collider. */
const STEP_OVER = 0.4;

interface Placement {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Size, relative to the kind's own (see Kind.height). */
  scale: number;
  /** Breadth relative to height — no two trees quite the same shape. */
  width: number;
  kind: KindId;
}

/** The tree models (public/assets/models/trees, made by scripts/build-trees.mjs) and the kinds drawn with them. */
// The forests: the pine (and, a size up, the same pine as the tall "spruce" of the old woods). Out in the open: the ghost gum, the
// small low-poly tree and, now and then, the flowering trumpet-vine tree. On the ground: bushes everywhere, and little wild weed
// plants — thickest under the trees in the woods, drawn only round the player.
// (The pine as modelled is as broad as it's tall: drawn tall and slim, its crown above the player's head.)
const TREE_KINDS: { id: KindId; file: string; look: Look; height: number; solid?: SolidShape; castsShadow?: boolean; farVisible?: boolean; nearOnly?: boolean; slim?: number }[] = [
  { id: "pine", file: "pine.glb", look: "plain", height: 16, solid: PINE_TRUNK, slim: 0.55 },
  { id: "spruce", file: "pine.glb", look: "plain", height: 19, solid: PINE_TRUNK, slim: 0.5 },
  // Every tree but the forests' pines: the user's pack tree, in five shapes and greens (its file has the one tree: how each is drawn makes the difference).
  { id: "broadleaf", file: "packTree.glb", look: "plain", height: 11, solid: PACK_TRUNK, slim: 0.85 },
  { id: "broadleafSmall", file: "packTree.glb", look: "fresh", height: 7.5, solid: PACK_TRUNK, slim: 0.9 },
  { id: "treeTall", file: "packTree.glb", look: "deep", height: 15, solid: PACK_TRUNK, slim: 0.68 },
  { id: "treeOlive", file: "packTree.glb", look: "olive", height: 9.5, solid: PACK_TRUNK, slim: 0.82 },
  { id: "treeBroad", file: "packTree.glb", look: "plain", height: 12.5, solid: PACK_TRUNK, slim: 1 },
  // (…and the old ones, about one tree in fifty.)
  { id: "gumOld", file: "gum.glb", look: "plain", height: 10, solid: GUM_TRUNK },
  { id: "lowOld", file: "lowpoly.glb", look: "plain", height: 6.5, solid: LOWPOLY_TRUNKS },
  { id: "blossom", file: "blossom.glb", look: "plain", height: 4.5, solid: BLOSSOM_TRUNKS },
  { id: "snowPine", file: "pine.glb", look: "frost", height: 16, solid: PINE_TRUNK, slim: 0.55 },
  { id: "snowSpruce", file: "pine.glb", look: "frost", height: 19, solid: PINE_TRUNK, slim: 0.5 },
  { id: "autumnBroadleaf", file: "packTree.glb", look: "autumn", height: 11, solid: PACK_TRUNK, slim: 0.85 },
  { id: "autumnBroadleafSmall", file: "packTree.glb", look: "autumn", height: 7.5, solid: PACK_TRUNK, slim: 0.9 },
  { id: "bush", file: "bush.glb", look: "plain", height: 1.3, castsShadow: false, farVisible: false },
  { id: "weed", file: "weed.glb", look: "plain", height: 0.55, castsShadow: false, farVisible: false, nearOnly: true },
  // The villages' flowers, little plants and barrels (scripts/build-props.mjs).
  { id: "pincushion", file: "pincushion.glb", look: "plain", height: 0.72, castsShadow: false, farVisible: false, nearOnly: true },
  // The user's small plants and herbs: the land's flowers now, in the villages' beds and over the country (the old flowers mostly gone).
  { id: "bloomRed", file: "bloomRed.glb", look: "plain", height: 0.75, castsShadow: false, farVisible: false, nearOnly: true },
  { id: "bloomPink", file: "bloomPink.glb", look: "plain", height: 0.75, castsShadow: false, farVisible: false, nearOnly: true },
  { id: "bloomYellow", file: "bloomYellow.glb", look: "plain", height: 0.7, castsShadow: false, farVisible: false, nearOnly: true },
  { id: "plantTinyA", file: "plantTinyA.glb", look: "plain", height: 0.3, castsShadow: false, farVisible: false, nearOnly: true },
  { id: "plantTinyB", file: "plantTinyB.glb", look: "plain", height: 0.1, castsShadow: false, farVisible: false, nearOnly: true },
  { id: "plantTinyC", file: "plantTinyC.glb", look: "plain", height: 0.42, castsShadow: false, farVisible: false, nearOnly: true },
  { id: "plantAcres", file: "plantAcres.glb", look: "plain", height: 0.62, castsShadow: false, farVisible: false, nearOnly: true },
  { id: "leafPile", file: "leafPile.glb", look: "plain", height: 0.13, castsShadow: false, farVisible: false, nearOnly: true },
  // (The rest of the pack: leafy shrubs, more blooms and ground cover.)
  { id: "shrubA", file: "shrubA.glb", look: "plain", height: 1.45, castsShadow: false, farVisible: false, nearOnly: true },
  { id: "shrubB", file: "shrubB.glb", look: "plain", height: 1.15, castsShadow: false, farVisible: false, nearOnly: true },
  { id: "shrubC", file: "shrubC.glb", look: "plain", height: 1.35, castsShadow: false, farVisible: false, nearOnly: true },
  { id: "shrubD", file: "shrubD.glb", look: "plain", height: 0.9, castsShadow: false, farVisible: false, nearOnly: true },
  { id: "bloomPinkB", file: "bloomPinkB.glb", look: "plain", height: 0.8, castsShadow: false, farVisible: false, nearOnly: true },
  { id: "bloomRedB", file: "bloomRedB.glb", look: "plain", height: 0.8, castsShadow: false, farVisible: false, nearOnly: true },
  { id: "bloomYellowB", file: "bloomYellowB.glb", look: "plain", height: 0.78, castsShadow: false, farVisible: false, nearOnly: true },
  { id: "acresB", file: "acresB.glb", look: "plain", height: 0.72, castsShadow: false, farVisible: false, nearOnly: true },
  { id: "acresC", file: "acresC.glb", look: "plain", height: 0.88, castsShadow: false, farVisible: false, nearOnly: true },
  { id: "leafPileB", file: "leafPileB.glb", look: "plain", height: 0.26, castsShadow: false, farVisible: false, nearOnly: true },
  { id: "leafPileC", file: "leafPileC.glb", look: "plain", height: 0.34, castsShadow: false, farVisible: false, nearOnly: true },
  { id: "plantTinyD", file: "plantTinyD.glb", look: "plain", height: 0.36, castsShadow: false, farVisible: false, nearOnly: true },
  { id: "plantTinyE", file: "plantTinyE.glb", look: "plain", height: 0.5, castsShadow: false, farVisible: false, nearOnly: true },
  { id: "plantTinyF", file: "plantTinyF.glb", look: "plain", height: 0.12, castsShadow: false, farVisible: false, nearOnly: true },
  { id: "pincushionPink", file: "pincushion.glb", look: "pink", height: 0.68, castsShadow: false, farVisible: false, nearOnly: true },
  { id: "pincushionBlue", file: "pincushion.glb", look: "blue", height: 0.62, castsShadow: false, farVisible: false, nearOnly: true },
  { id: "hayBale", file: "hayBale.glb", look: "plain", height: 1, solid: { parts: [[-0.42, 0, 0.42], [0.42, 0, 0.42]], top: 1 }, farVisible: false },
  { id: "tentA", file: "tentA.glb", look: "plain", height: 2.9, solid: { parts: [[-0.5, 0, 0.45], [0.5, 0, 0.45]], top: 0.8 }, farVisible: false },
  { id: "tentB", file: "tentB.glb", look: "plain", height: 3.5, solid: { parts: [[-0.42, 0, 0.32], [0.42, 0, 0.32]], top: 0.7 }, farVisible: false },
  { id: "fescue", file: "fescue.glb", look: "plain", height: 0.32, castsShadow: false, farVisible: false, nearOnly: true },
  { id: "agaric", file: "agaric.glb", look: "plain", height: 0.22, castsShadow: false, farVisible: false, nearOnly: true },
  // A watch tower on a knoll here and there out in the hills (the villages' tower model).
  { id: "hillTower", file: "hillTower.glb", look: "plain", height: 12.8, solid: { parts: [[0, 0, 0.42]], top: 1 }, farVisible: true },
  { id: "barrel", file: "barrel.glb", look: "plain", height: 0.98, solid: BARREL_BODY, farVisible: false, nearOnly: true },
  // The user's rock (Rock.fbx, made small by build-trees as rock3d.glb), in the rocks' own stone: by the roads and paths, and more of
  // them on the sandy, dry and high ground.
  { id: "stone", file: "rock3d.glb", look: "plain", height: 1, solid: ROCK_BODY, farVisible: false },
  // …and the same rock with snow lying on it, round the snow town.
  { id: "snowStone", file: "rock3d.glb", look: "plain", height: 1, solid: ROCK_BODY, farVisible: false },
];

/** How a chunk is drawn right now. */
const enum Tier {
  Off = 0,
  /** Simple shapes. */
  Far = 1,
  /** Detailed shapes. */
  Mid = 2,
  /** Detailed and casting shadows. */
  Near = 3,
}

interface Chunk {
  cx: number;
  cz: number;
  /** Per kind: this chunk's instance matrices. */
  instances: { kind: Kind; matrices: Float32Array }[];
  solids: RoundSolid[];
  bounds: BoundingInfo;
  tier: Tier;
}

const TIER_NAMES = ["off", "far", "mid", "near"];

/** One kind's meshes for one tier (a tree has its bark and its leaves), sharing one instance buffer — sized for what that tier draws at once, grown when it needs more (not for every tree on the map: that's tens of megabytes). */
interface TierMesh {
  meshes: Mesh[];
  buffer: Float32Array;
}

/** A tier's instance buffer starts with room for this many. */
const INITIAL_INSTANCES = 256;

const CHUNK_SIZE = 140;
/** At full detail: within this distance a chunk is drawn detailed, out to the far distance simple, and beyond that not at all (it's lost in the haze). Lower detail levels draw less far (see setDrawDistances). */
const NEAR_DISTANCE = 140;
const FAR_DISTANCE = 620; // past this the exponential-squared haze has all but swallowed them
/** Chunks this close cast shadows. */
const SHADOW_DISTANCE = 70; // the shadow map covers ~45 m round the player; a tall tree a little further off can still throw a shadow into it
/** Placement grid spacing, and the tree line. */
const GRID_STEP = 6.5;
const TREE_LINE = 115;
const ROCK_LINE = 200;
/** Colliders kept around the player. */
const COLLIDER_POOL = 48;
const COLLIDER_RANGE = 26;
const REFRESH_SECONDS = 0.3;
/** How far outside the camera's view a chunk still counts as in view. */
const VIEW_MARGIN = 30;

/**
 * A size from a spot's seed (fixed by where it stands — the same every time): from `min` to `max`, most of them toward the small end
 * and now and then a big one (`skew` > 1 — the higher, the rarer the big).
 */
/** The small things on the ground (thinned out on a phone). */
const GROUND_CLUTTER = new Set<KindId>(["weed", "pebble", "stone", "snowStone", "mossRock", "pincushion", "pincushionPink", "pincushionBlue", "fescue", "agaric", "bloomRed", "bloomPink", "bloomYellow", "plantTinyA", "plantTinyB", "plantTinyC", "plantAcres", "leafPile", "shrubA", "shrubB", "shrubC", "shrubD", "bloomPinkB", "bloomRedB", "bloomYellowB", "acresB", "acresC", "leafPileB", "leafPileC", "plantTinyD", "plantTinyE", "plantTinyF"]);

/** A planted leafy tree's look, as the open country's. */
function plantedLook(kind: PlantedTreeKind, x: number, z: number): KindId {
  return kind === "broadleaf" || kind === "broadleafSmall" ? openTree(seed(x, z, 31), seed(x, z, 32)) : kind;
}

/** What grows, and so sways in the wind (see WindSway). */
/**
 * The older little plants put by for the user's pack (Nov 6: "forget most flowers and plants from before"): each old kind's place taken
 * by one of the pack's, picked by `r` (0..1) — weeds by low leafy plants and small shrubs, the old bush by the pack's shrubs, the fescue
 * by its tiny plants, the pincushion flowers by its blooms.
 */
function packKind(kind: KindId, r: number): KindId {
  const pick = (list: KindId[]) => list[Math.min(list.length - 1, Math.floor(r * list.length))];
  if (kind === "weed") return pick(["acresB", "acresC", "shrubD", "plantTinyE", "acresB"]);
  if (kind === "bush") return pick(["shrubA", "shrubB", "shrubC"]);
  if (kind === "fescue") return pick(["plantTinyD", "plantTinyE", "acresB", "plantTinyA"]);
  if (kind === "pincushion" || kind === "pincushionPink" || kind === "pincushionBlue") return pick(["bloomRedB", "bloomPinkB", "bloomYellowB", "bloomPink"]);
  return kind;
}

const WINDY = new Set(["packTree.glb", "pine.glb", "gum.glb", "lowpoly.glb", "blossom.glb", "bush.glb", "weed.glb", "pincushion.glb", "fescue.glb", "bloomRed.glb", "bloomPink.glb", "bloomYellow.glb", "plantTinyA.glb", "plantTinyC.glb", "plantAcres.glb", "shrubA.glb", "shrubB.glb", "shrubC.glb", "shrubD.glb", "bloomPinkB.glb", "bloomRedB.glb", "bloomYellowB.glb", "acresB.glb", "acresC.glb", "plantTinyD.glb", "plantTinyE.glb"]);

/** A tree of the open country: one of the pack tree's looks, or about one in fifty an old one. */
function openTree(pick: number, old: number): KindId {
  if (old < 0.02) return pick < 0.5 ? "gumOld" : "lowOld";
  return (["broadleaf", "broadleafSmall", "treeTall", "treeOlive", "treeBroad"] as const)[Math.floor(pick * 5) % 5];
}

function varied(s: number, min: number, max: number, skew = 1.5): number {
  return min + (max - min) * Math.pow(s, skew);
}

function seed(x: number, z: number, k = 0): number {
  const s = Math.sin(x * 91.17 + z * 47.63 + k * 13.7) * 24634.6345;
  return s - Math.floor(s);
}

/** Bakes a solid colour into a mesh's vertices. */
function paint(mesh: Mesh, color: Color3, jitter = 0) {
  const count = mesh.getTotalVertices();
  const colors: number[] = [];
  for (let i = 0; i < count; i++) {
    const j = 1 + (seed(i, count) - 0.5) * jitter;
    colors.push(color.r * j, color.g * j, color.b * j, 1);
  }
  mesh.setVerticesData(VertexBuffer.ColorKind, colors);
}

function merge(name: string, parts: Mesh[], scene: Scene): Mesh {
  const merged = Mesh.MergeMeshes(parts, true, true)!;
  merged.name = name;
  merged.isPickable = false;
  merged.setEnabled(false); // the base shapes themselves are never drawn — chunk copies are
  void scene;
  return merged;
}

function cone(scene: Scene, name: string, height: number, radius: number, y: number, sides: number, color: Color3): Mesh {
  const c = MeshBuilder.CreateCylinder(name, { height, diameterTop: 0, diameterBottom: radius * 2, tessellation: sides }, scene);
  c.position.y = y + height / 2;
  c.bakeCurrentTransformIntoVertices();
  paint(c, color, 0.18);
  return c;
}

function trunk(scene: Scene, name: string, height: number, radius: number, sides: number, color: Color3): Mesh {
  const t = MeshBuilder.CreateCylinder(name, { height, diameterTop: radius * 1.3, diameterBottom: radius * 2, tessellation: sides }, scene);
  t.position.y = height / 2;
  t.bakeCurrentTransformIntoVertices();
  paint(t, color, 0.1);
  return t;
}

/** A lumpy boulder: an icosphere pushed in and out a little, flattened. */
function boulder(scene: Scene, name: string, subdivisions: number, color: Color3): Mesh {
  const r = MeshBuilder.CreateIcoSphere(name, { radius: 1, subdivisions, flat: true }, scene);
  const pos = r.getVerticesData(VertexBuffer.PositionKind)!;
  for (let i = 0; i < pos.length; i += 3) {
    const k = 0.78 + seed(Math.round(pos[i] * 10), Math.round(pos[i + 2] * 10), Math.round(pos[i + 1] * 10)) * 0.4;
    pos[i] *= k;
    pos[i + 1] *= k * 0.62;
    pos[i + 2] *= k;
  }
  r.updateVerticesData(VertexBuffer.PositionKind, pos);
  const normals: number[] = [];
  VertexData.ComputeNormals(pos, r.getIndices(), normals);
  r.updateVerticesData(VertexBuffer.NormalKind, normals);
  paint(r, color, 0.25);
  return r;
}

/**
 * A mossy stone: a low boulder, its top grown over with moss and its flanks bare grey stone — the rocks' own photographed stone
 * under it (see the rocks' material), the moss painted over it in the faces' colours, thicker the flatter the face.
 */
function mossyStone(scene: Scene, name: string, subdivisions: number): Mesh {
  const r = boulder(scene, name, subdivisions, new Color3(0.96, 0.95, 0.93));
  r.scaling.set(0.9, 0.75, 0.9);
  r.position.y = 0.12; // sitting a little proud of the ground, as the lumps did
  r.bakeCurrentTransformIntoVertices();
  const normals = r.getVerticesData(VertexBuffer.NormalKind)!;
  const colors = r.getVerticesData(VertexBuffer.ColorKind)!;
  for (let v = 0; v < normals.length / 3; v++) {
    const up = normals[v * 3 + 1];
    const patch = seed(v >> 2, Math.round(normals[v * 3] * 9), Math.round(normals[v * 3 + 2] * 9));
    const moss = Math.min(1, Math.max(0, (up - 0.25) / 0.45)) * (0.75 + patch * 0.25);
    const k = 0.9 + patch * 0.15;
    colors[v * 4] = (0.96 + (MOSS.r - 0.96) * moss) * k;
    colors[v * 4 + 1] = (0.95 + (MOSS.g - 0.95) * moss) * k;
    colors[v * 4 + 2] = (0.93 + (MOSS.b - 0.93) * moss) * k;
  }
  r.setVerticesData(VertexBuffer.ColorKind, colors);
  return r;
}

/** Moss, as a tint over the stone's photo (which the rocks' material lifts about twice over). */
const MOSS = new Color3(0.27, 0.36, 0.15);

const PINE_GREEN = new Color3(0.16, 0.27, 0.17);
const SPRUCE_GREEN = new Color3(0.12, 0.22, 0.16);
const BROADLEAF = new Color3(0.21, 0.29, 0.13); // (the sickly leaves' far shade — see SICK_LEAVES; was 0.27, 0.4, 0.16)
const BARK = new Color3(0.3, 0.22, 0.16);
/** The land's corruption in the trees (2026-11-29): every leaf a darker, drier olive than the model's fresh green. */
const SICK_LEAVES = new Color3(0.62, 0.5, 0.5); // (less green than red and blue: darker and drained toward olive-grey)
const AUTUMN_LEAF = new Color3(0.78, 0.36, 0.12);
const AUTUMN_GOLD = new Color3(0.85, 0.6, 0.16);
const BLOSSOM = new Color3(0.55, 0.42, 0.22);
const SNOW_WHITE = new Color3(0.86, 0.89, 0.94);

/** Snow on a painted part: more of it the higher up the part, a dusting even at the bottom. */
function frost(mesh: Mesh, bottom = 0.3, top = 0.85): Mesh {
  const pos = mesh.getVerticesData(VertexBuffer.PositionKind)!;
  const col = mesh.getVerticesData(VertexBuffer.ColorKind)!;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 1; i < pos.length; i += 3) {
    minY = Math.min(minY, pos[i]);
    maxY = Math.max(maxY, pos[i]);
  }
  for (let v = 0; v < pos.length / 3; v++) {
    const t = bottom + (top - bottom) * ((pos[v * 3 + 1] - minY) / (maxY - minY || 1));
    col[v * 4] += (SNOW_WHITE.r - col[v * 4]) * t;
    col[v * 4 + 1] += (SNOW_WHITE.g - col[v * 4 + 1]) * t;
    col[v * 4 + 2] += (SNOW_WHITE.b - col[v * 4 + 2]) * t;
  }
  mesh.setVerticesData(VertexBuffer.ColorKind, col);
  return mesh;
}

/** How thickly the wilds are wooded at (x, z), 0..1: big clustered stands, thinning up the foothills (the map draws its woods from this too). */
export function forestDensity(x: number, z: number): number {
  const dist = Math.hypot(x, z);
  // Schleswig-Holstein country: mostly open fields, and only here and there a forest — but a big one when it is (broad, low-frequency
  // noise, a high threshold). Round the capital the land's farmed open for a good way out.
  const stands = smoothstep(0.47, 0.52, fbm(x * 0.0026 + 5, z * 0.0026 - 2, 3));
  // (And copses of pine scattered over the open country between them: a few dozen trees each, here and there.)
  const copses = smoothstep(0.62, 0.67, fbm(x * 0.011 + 23, z * 0.011 - 61, 3));
  const farmland = smoothstep(CITY_RADIUS + 170, CITY_RADIUS + 420, dist); // (a little way out: round the capital itself it lies open)
  // Thick as a wall, with clearings opening up inside it: a dense wood you come out of into a glade.
  const glade = smoothstep(0.56, 0.62, fbm(x * 0.017 + 41, z * 0.017 - 9, 2));
  return Math.max(stands, copses) * (1 - glade) * farmland * (1 - smoothstep(MOUNTAIN_BASE - 80, MOUNTAIN_BASE + 120, dist));
}

/**
 * The few parts of the country with many different trees standing about, 0..1: all round Dankonia, and a handful of broad stretches elsewhere. Everywhere else the open land's
 * nearly bare of trees (the woods are the pines), and round the capital hardly any.
 */
function treeGrove(x: number, z: number): number {
  const d = townSite("dankonia").center;
  const round = 1 - smoothstep(240, 480, Math.hypot(x - d.x, z - d.z));
  const elsewhere = smoothstep(0.66, 0.72, fbm(x * 0.0032 - 41, z * 0.0032 + 77, 2));
  return Math.max(round, elsewhere) * smoothstep(CITY_RADIUS + 320, CITY_RADIUS + 620, Math.hypot(x, z));
}

/** No two of the open country's trees nearer than this (m): each stands on its own. */
const LONE_TREE_APART = 44;

/** The fields' size (m) between hedgerows, and how wide a hedgerow (a "Knick") is. */
const FIELD_SIZE = 115;
const HEDGE_HALF = 2.4;

/**
 * Whether (x, z) lies on a hedgerow — the banks of bushes and trees round every field (as Schleswig-Holstein's Knicks): a grid of field
 * edges, bent by noise so the fields are uneven and no line runs dead straight.
 */
function onHedgerow(x: number, z: number): boolean {
  const wx = x + (fbm(x * 0.004 + 31, z * 0.004 - 17, 2) - 0.5) * 70;
  const wz = z + (fbm(x * 0.004 - 9, z * 0.004 + 43, 2) - 0.5) * 70;
  const fx = Math.abs(((((wx / FIELD_SIZE) % 1) + 1) % 1) - 0.5) * FIELD_SIZE;
  const fz = Math.abs(((((wz / (FIELD_SIZE * 0.8)) % 1) + 1) % 1) - 0.5) * FIELD_SIZE * 0.8;
  // (Its edges at the half-field mark: there the distance from the middle is greatest.)
  return FIELD_SIZE / 2 - fx < HEDGE_HALF || (FIELD_SIZE * 0.8) / 2 - fz < HEDGE_HALF;
}

export class WildsBuilder {
  private kinds = new Map<KindId, Kind>();
  private chunks: Chunk[] = [];
  /** Per kind: [far, mid, near] meshes. */
  private tierMeshes = new Map<KindId, TierMesh[]>();
  private colliders: Mesh[] = [];
  private refreshTimer = 0;
  private frustum: Plane[] = [];
  private nearDistance = NEAR_DISTANCE;
  private farDistance = FAR_DISTANCE;

  /** Detailed and overall draw distance, as shares of the full ones (see GameEngine's detail levels). */
  /** Every chunk's detail worked out afresh and the instance lists rebuilt (after a cutscene: the camera's been far off, maybe long). */
  refreshAll() {
    for (const chunk of this.chunks) chunk.tier = -1 as Tier;
  }

  setDrawDistances(nearShare: number, farShare: number) {
    this.nearDistance = NEAR_DISTANCE * nearShare;
    this.farDistance = FAR_DISTANCE * farShare;
  }

  constructor(
    private scene: Scene,
    private shadows?: ShadowGenerator,
  ) {
    const mat = new StandardMaterial("wilds-mat", scene);
    mat.specularColor = Color3.Black();
    mat.diffuseColor = Color3.White();
    mat.freeze();
    this.buildKinds(scene, mat);
    // The forests and the open country, and the trees planted by hand in the parks and towns (see treeSpots).
    // (Only what it has a kind for, and stands somewhere: one bad spot shouldn't stop the whole world loading.)
    const planted: Placement[] = PLANTED_TREES.filter((t) => Number.isFinite(t.x) && Number.isFinite(t.z) && this.kinds.get(plantedLook(t.kind, t.x, t.z))).map((t, i) => ({
      x: t.x,
      y: t.y,
      z: t.z,
      yaw: t.yaw ?? seed(t.x, t.z, 11) * Math.PI * 2,
      scale: t.height / this.kinds.get(plantedLook(t.kind, t.x, t.z))!.height,
      width: t.yaw !== undefined ? 1 : 0.85 + seed(t.x, t.z, i) * 0.3,
      kind: plantedLook(t.kind, t.x, t.z),
    }));
    // (Whatever put it there — the scatter, a village's dressing, a hand-planted tree — nothing stands in the river or down its bank but its
    // boulders and stones: an old gum, barrels and plants stood in the water by Twinbridge's bridge.)
    const STONY = new Set<string>(["rock", "mossRock", "stone", "snowStone", "pebble"]);
    this.buildChunks([...this.place(), ...planted].filter((p) => STONY.has(p.kind) || !onRiverBank(p.x, p.z)));
    setRoundSolids(this.chunks.flatMap((c) => c.solids));
    for (const kind of this.kinds.values()) this.buildTierMeshes(scene, kind);
    // The crash-safe profile keeps the simple shapes: the models are the first thing to go when memory is tight.
    if (QUALITY.treeModels) void this.loadModels(scene);

    for (let i = 0; i < COLLIDER_POOL; i++) {
      const c = MeshBuilder.CreateCylinder(`wilds-collider-${i}`, { height: 1, diameter: 1, tessellation: 12 }, scene);
      c.isVisible = false;
      c.isPickable = false;
      c.checkCollisions = true;
      c.setEnabled(false);
      this.colliders.push(c);
    }
  }

  /**
   * Every kind's shapes. The trees are drawn with real models (see
   * loadModels) close by and in the middle distance; far off, where they're
   * a few pixels in the haze, with a simple cone or lump in their colours.
   * Rocks and scrub are built here, detailed and simple.
   */
  private buildKinds(scene: Scene, mat: StandardMaterial) {
    // A far shape, made 1 m tall like the tree models.
    const unit = (name: string, parts: Mesh[]): Mesh => {
      const m = merge(name, parts, scene);
      const top = m.getBoundingInfo().boundingBox.maximum.y;
      m.scaling.setAll(1 / top);
      m.bakeCurrentTransformIntoVertices();
      m.material = mat;
      return m;
    };
    const pineFar = (name: string, green: Color3, snowy: boolean) => {
      const c = cone(scene, `${name}-c`, 8.4, 2.5, 1.0, 5, green);
      return unit(name, [trunk(scene, `${name}-t`, 2.2, 0.28, 4, BARK), snowy ? frost(c, 0.35, 0.95) : c]);
    };
    const spruceFar = (name: string, snowy: boolean) => {
      const c = cone(scene, `${name}-c`, 10.2, 2.4, 0.9, 5, SPRUCE_GREEN);
      return unit(name, [trunk(scene, `${name}-t`, 2, 0.24, 4, BARK), snowy ? frost(c, 0.35, 0.95) : c]);
    };
    const leafyFar = (name: string, leaf: Color3) => {
      const s = MeshBuilder.CreatePolyhedron(`${name}-c`, { type: 1, size: 2.4 }, scene);
      s.position.y = 4.6;
      s.scaling.y = 1.1;
      s.bakeCurrentTransformIntoVertices();
      s.convertToFlatShadedMesh();
      paint(s, leaf, 0.3);
      return unit(name, [trunk(scene, `${name}-t`, 3.6, 0.22, 4, BARK), s]);
    };
    const far: Record<string, () => Mesh> = {
      pine: () => pineFar("pine-far", PINE_GREEN, false),
      spruce: () => spruceFar("spruce-far", false),
      treeTall: () => leafyFar("treeTall-far", BROADLEAF.scale(0.85)),
      treeOlive: () => leafyFar("treeOlive-far", BROADLEAF),
      treeBroad: () => leafyFar("treeBroad-far", BROADLEAF),
      gumOld: () => leafyFar("gumOld-far", BROADLEAF),
      lowOld: () => leafyFar("lowOld-far", BROADLEAF.scale(1.1)),
      pincushion: () => unit("pincushion-far", [mossyStone(scene, "pincushion-far-s", 1)]),
      bloomRed: () => unit("bloomRed-far", [mossyStone(scene, "bloomRed-far-s", 1)]),
      bloomPink: () => unit("bloomPink-far", [mossyStone(scene, "bloomPink-far-s", 1)]),
      bloomYellow: () => unit("bloomYellow-far", [mossyStone(scene, "bloomYellow-far-s", 1)]),
      plantTinyA: () => unit("plantTinyA-far", [mossyStone(scene, "plantTinyA-far-s", 1)]),
      plantTinyB: () => unit("plantTinyB-far", [mossyStone(scene, "plantTinyB-far-s", 1)]),
      plantTinyC: () => unit("plantTinyC-far", [mossyStone(scene, "plantTinyC-far-s", 1)]),
      plantAcres: () => unit("plantAcres-far", [mossyStone(scene, "plantAcres-far-s", 1)]),
      leafPile: () => unit("leafPile-far", [mossyStone(scene, "leafPile-far-s", 1)]),
      shrubA: () => unit("shrubA-far", [mossyStone(scene, "shrubA-far-s", 1)]),
      shrubB: () => unit("shrubB-far", [mossyStone(scene, "shrubB-far-s", 1)]),
      shrubC: () => unit("shrubC-far", [mossyStone(scene, "shrubC-far-s", 1)]),
      shrubD: () => unit("shrubD-far", [mossyStone(scene, "shrubD-far-s", 1)]),
      bloomPinkB: () => unit("bloomPinkB-far", [mossyStone(scene, "bloomPinkB-far-s", 1)]),
      bloomRedB: () => unit("bloomRedB-far", [mossyStone(scene, "bloomRedB-far-s", 1)]),
      bloomYellowB: () => unit("bloomYellowB-far", [mossyStone(scene, "bloomYellowB-far-s", 1)]),
      acresB: () => unit("acresB-far", [mossyStone(scene, "acresB-far-s", 1)]),
      acresC: () => unit("acresC-far", [mossyStone(scene, "acresC-far-s", 1)]),
      leafPileB: () => unit("leafPileB-far", [mossyStone(scene, "leafPileB-far-s", 1)]),
      leafPileC: () => unit("leafPileC-far", [mossyStone(scene, "leafPileC-far-s", 1)]),
      plantTinyD: () => unit("plantTinyD-far", [mossyStone(scene, "plantTinyD-far-s", 1)]),
      plantTinyE: () => unit("plantTinyE-far", [mossyStone(scene, "plantTinyE-far-s", 1)]),
      plantTinyF: () => unit("plantTinyF-far", [mossyStone(scene, "plantTinyF-far-s", 1)]),
      pincushionPink: () => unit("pincushionPink-far", [mossyStone(scene, "pincushionPink-far-s", 1)]),
      pincushionBlue: () => unit("pincushionBlue-far", [mossyStone(scene, "pincushionBlue-far-s", 1)]),
      hayBale: () => unit("hayBale-far", [mossyStone(scene, "hayBale-far-s", 1)]),
      tentA: () => unit("tentA-far", [mossyStone(scene, "tentA-far-s", 1)]),
      tentB: () => unit("tentB-far", [mossyStone(scene, "tentB-far-s", 1)]),
      fescue: () => unit("fescue-far", [mossyStone(scene, "fescue-far-s", 1)]),
      agaric: () => unit("agaric-far", [mossyStone(scene, "agaric-far-s", 1)]),
      hillTower: () => unit("hillTower-far", [boulder(scene, "hillTower-far-s", 1, new Color3(0.7, 0.68, 0.64))]),
      barrel: () => unit("barrel-far", [mossyStone(scene, "barrel-far-s", 1)]),
      broadleaf: () => leafyFar("broadleaf-far", BROADLEAF),
      broadleafSmall: () => leafyFar("broadleafSmall-far", BROADLEAF.scale(1.1)),
      snowPine: () => pineFar("snowPine-far", PINE_GREEN, true),
      snowSpruce: () => spruceFar("snowSpruce-far", true),
      autumnBroadleaf: () => leafyFar("autumnBroadleaf-far", AUTUMN_LEAF),
      autumnBroadleafSmall: () => leafyFar("autumnBroadleafSmall-far", AUTUMN_GOLD),
      blossom: () => leafyFar("blossom-far", BLOSSOM),
      bush: () => unit("bush-far", [mossyStone(scene, "bush-far-s", 1)]),
      weed: () => unit("weed-far", [mossyStone(scene, "weed-far-s", 1)]),
      stone: () => unit("stone-far", [boulder(scene, "stone-far-s", 1, new Color3(0.96, 0.95, 0.93))]),
      snowStone: () => unit("snowStone-far", [boulder(scene, "snowStone-far-s", 1, new Color3(0.96, 0.95, 0.93))]),
    };
    for (const t of TREE_KINDS) {
      const f = far[t.id]();
      // Far off a tree is its own sparse copy (a computer) or not drawn at all (a phone: trees appear as you come near) — never the stand-in
      // shape. (Only the crash-safe profile, which has no tree models, draws the stand-ins.)
      const farVisible = (t.farVisible ?? true) && (!QUALITY.treeModels || QUALITY.treeFarModels);
      this.kinds.set(t.id, {
        id: t.id,
        near: [f],
        mid: [f],
        far: [f],
        height: t.height,
        solid: t.solid,
        castsShadow: t.castsShadow ?? true,
        farVisible,
        nearOnly: t.nearOnly,
        slim: t.slim,
        model: { file: t.file, look: t.look },
      });
    }
    const make = (id: KindId, hiParts: Mesh[], loParts: Mesh[], solid: SolidShape | undefined, castsShadow: boolean, farVisible = true, material: Material = mat) => {
      const hi = merge(`wilds-${id}-hi`, hiParts, scene);
      const lo = merge(`wilds-${id}-lo`, loParts, scene);
      hi.material = material;
      lo.material = material;
      this.kinds.set(id, { id, near: [hi], mid: [hi], far: [lo], height: 1, solid, castsShadow, farVisible });
    };
    // The rocks: real stone (a photographed rock face wrapped round each boulder, shaded by its painted greys).
    const stone = createPbrTextureSetMaterial(scene, { name: "rock_wall_09", diffuseFile: "rock_wall_09_diff_1k.jpg", normalFile: "rock_wall_09_nor_gl_1k.png", uScale: 2, vScale: 1.5 });
    stone.name = "wilds-stone";
    stone.albedoColor = new Color3(2.0, 1.9, 1.8); // the photo is a dark brown rock face: lifted to a weathered grey
    // (Not frozen: a tier first drawn before the photo had loaded would keep the shader without it for good — far-off rocks were flat pale blobs.)
    // Painted near-white (just the faces' shading), so the texture shows as it is.
    const pale = new Color3(0.96, 0.95, 0.93);
    make("rock", [boulder(scene, "r-h", 2, pale)], [boulder(scene, "r-l", 1, pale)], BOULDER_BODY, true, true, stone);
    // The low green lumps about the meadows: mossy stones, in the same stone as the rocks.
    make("mossRock", [mossyStone(scene, "u-h", 2)], [mossyStone(scene, "u-l", 1)], BOULDER_BODY, false, false, stone);
    // The pebbles on the country roads and paths: tiny stones, a handful of faces each, drawn only round the player.
    make("pebble", [boulder(scene, "p-h", 1, pale)], [boulder(scene, "p-l", 1, pale)], undefined, false, false, stone);
    this.kinds.get("pebble")!.nearOnly = true;
    this.stoneMaterial = stone;
    this.kinds.get("stone")!.far.forEach((m) => (m.material = stone));
    // The snowy stones: the same stone, snow lying on every face that looks up.
    const snowyStone = stone.clone("wilds-snowy-stone");
    addFrost(snowyStone);
    this.snowStoneMaterial = snowyStone;
    this.kinds.get("snowStone")!.far.forEach((m) => (m.material = snowyStone));
  }

  /**
   * The tree models: loaded once each (the loading screen waits for them),
   * every part baked into plain world-free geometry (bark, leaves, and
   * their simplified "-lod1" copies), dressed per kind (snow, autumn), and
   * swapped in for the stand-in shapes near and in the middle distance.
   */
  private async loadModels(scene: Scene) {
    const files = [...new Set(TREE_KINDS.map((t) => t.file))];
    const models = new Map<string, { full: Mesh[]; lod1: Mesh[]; lod2: Mesh[]; lod3: Mesh[] }>();
    await Promise.all(
      files.map(async (file) => {
        // Each on its own: one that won't load (a phone short of memory, a dropped download) leaves its kinds as their stand-in
        // shapes — it used to take every other kind's models down with it, and the wilds kept no real trees at all.
        let container: AssetContainer;
        try {
          const load = () => LoadingTracker.for(scene).track((onProgress) => SceneLoader.LoadAssetContainerAsync(TREES_FOLDER, file, scene, onProgress));
          const again = (wait: number) => () => new Promise((r) => setTimeout(r, wait)).then(load);
          container = await load().catch(again(1500)).catch(again(5000)); // (a phone's dropped download: tried twice more)
        } catch (err) {
          console.warn(`Tree model "${file}" failed to load — left out:`, err);
          return;
        }
        const parts = { full: [] as Mesh[], lod1: [] as Mesh[], lod2: [] as Mesh[], lod3: [] as Mesh[] };
        for (const m of container.meshes) {
          if (!(m instanceof Mesh) || m.getTotalVertices() === 0) continue;
          m.computeWorldMatrix(true);
          const world = m.getWorldMatrix();
          const data = VertexData.ExtractFromMesh(m, true, true);
          data.transform(world);
          // glTF is right-handed: baking the loader's mirror in turns the triangles inside out — turn them back.
          if (world.determinant() < 0 && data.indices) {
            const idx = data.indices;
            for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
          }
          const mesh = new Mesh(`tree-${file}-${m.name}`, scene);
          data.applyToMesh(mesh);
          mesh.material = m.material;
          mesh.setEnabled(false);
          mesh.isPickable = false;
          // (Copied from once every model's in — the world's end-of-loading sweep must leave its data be: on a slow load it came first, and
          // whole kinds of tree were built from nothing, unseen for the session. 2026-12-22.)
          mesh.metadata = { keepCopy: true };
          (/-lod1$/.test(m.name) ? parts.lod1 : /-lod2$/.test(m.name) ? parts.lod2 : /-lod3$/.test(m.name) ? parts.lod3 : parts.full).push(mesh);
        }
        for (const material of container.materials) {
          scene.addMaterial(material);
          const pbr = material as PBRMaterial;
          if (material.name === "leaves") {
            pbr.twoSidedLighting = true;
            pbr.environmentIntensity = 0.5; // leaves shouldn't shine
            pbr.albedoColor = SICK_LEAVES.clone();
          }
          // The market tents' canvas: a worn, unbleached cloth, not a white that glares out of the haze (2026-11-29).
          if (file.startsWith("tent")) {
            pbr.albedoColor = new Color3(0.36, 0.32, 0.26); // (the canvas's texture is near white: this brings it to linen, its poles a darker wood)
            pbr.environmentIntensity = 0.7;
          }
        }
        for (const texture of container.textures) scene.addTexture(texture);
        for (const m of container.meshes) m.dispose(false, false);
        for (const n of container.transformNodes) n.dispose(false, false);
        models.set(file, parts);
      }),
    );
    const dressed = new Map<string, Material>();
    const dress = (material: Material | null, look: Look): Material | null => {
      // (The flowers' colours are in their heads, which aren't leaves.)
      if (!material || look === "plain" || (material.name !== "leaves" && look !== "pink" && look !== "blue")) return material;
      const key = `${material.uniqueId}-${look}`;
      let out = dressed.get(key);
      if (!out) {
        const clone = (material as PBRMaterial).clone(`${material.name}-${look}`);
        if (look === "frost") addFrost(clone);
        else if (look === "autumn") clone.albedoColor = new Color3(2.1, 0.95, 0.35); // greens turned red-gold
        else if (look === "pink") clone.albedoColor = material.name === "leaves" ? Color3.White() : new Color3(1.1, 0.45, 1);
        else if (look === "blue") clone.albedoColor = material.name === "leaves" ? Color3.White() : new Color3(0.42, 0.6, 1.5);
        else clone.albedoColor = look === "deep" ? new Color3(0.72, 0.85, 0.72) : look === "fresh" ? new Color3(1.25, 1.2, 0.72) : new Color3(1.15, 1, 0.62);
        if (material.name === "leaves" && look !== "frost") clone.albedoColor = clone.albedoColor.multiply(SICK_LEAVES);
        dressed.set(key, clone);
        out = clone;
      }
      return out;
    };
    for (const t of TREE_KINDS) {
      const model = models.get(t.file);
      const kind = this.kinds.get(t.id);
      if (!kind) continue;
      if (!model) {
        // (Left out rather than drawn as a cone or a lump: nothing looks better than a block.)
        kind.near = kind.mid = kind.far = [];
        this.buildTierMeshes(scene, kind);
        continue;
      }
      // The files hold only the lighter copies (scripts/build-trees.mjs drops the full model) — the profile's, else whichever there is.
      const wanted = QUALITY.treeDetail === "lod1" ? model.lod1 : model.lod2;
      const parts = [wanted, model.lod1, model.lod2, model.full].find((list) => list.length > 0);
      if (!parts) continue;
      const withLook = (list: Mesh[]) =>
        list.map((base) => {
          const m = new Mesh(`${base.name}-${t.look}`, scene);
          VertexData.ExtractFromMesh(base).applyToMesh(m);
          // (The rock came without its textures: the rocks' stone — snowy for the snow town's.)
          m.material = t.id === "stone" ? this.stoneMaterial : t.id === "snowStone" ? this.snowStoneMaterial : dress(base.material, t.look);
          // (A light wind in everything that grows.)
          if (WINDY.has(t.file)) addWindSway(m.material);
          m.setEnabled(false);
          return m;
        });
      // One copy for near and middle distance alike, so a tree keeps its shape as you move.
      kind.near = withLook(parts);
      kind.mid = kind.near;
      // Far off, the same tree, very sparse (its cards a subset of the near copy's) — rather than a cone that isn't the tree at all.
      const farStandIn = kind.far;
      if (QUALITY.treeFarModels && model.lod3.length) kind.far = withLook(model.lod3);
      this.buildTierMeshes(scene, kind);
      kind.near.forEach((m) => m.dispose(false, false)); // copied into the tier meshes
      if (kind.far !== farStandIn) kind.far.forEach((m) => m.dispose(false, false));
    }
    for (const m of models.values()) [...m.full, ...m.lod1, ...m.lod2, ...m.lod3].forEach((mesh) => mesh.dispose(false, false));
    this.refill();
  }

  /** The rocks' stone (the stone kind's model wears it — see loadModels). */
  private stoneMaterial: Material | null = null;
  private snowStoneMaterial: Material | null = null;

  /**
   * Old field walls (2026-12-22): the open country was bare from one village to the next. Runs of tumbled dry stone along its fields' edges,
   * as such land has — broken by gaps, sunk and spilled at their ends, a few turning a corner — and a great standing stone here and there. No
   * trees, nothing in the woods, and nothing across a road or a path.
   */
  private placeFieldWalls(out: Placement[]) {
    const CELL = 96;
    const share = QUALITY.name === "high" ? 0.62 : 0.36;
    const clear = (x: number, z: number) => !isSettled(x, z) && !isWater(x, z, 4) && !onRiverBank(x, z) && distanceToRoad(x, z) > ROAD_HALF_WIDTH + 4 && distanceToTrail(x, z) > 3 && forestDensity(x, z) < 0.2;
    for (let gx = -MAP_RADIUS; gx <= MAP_RADIUS; gx += CELL) {
      for (let gz = -MAP_RADIUS; gz <= MAP_RADIUS; gz += CELL) {
        if (seed(gx, gz, 300) > share) continue;
        let x = gx + (seed(gx, gz, 301) - 0.5) * CELL * 0.7;
        let z = gz + (seed(gx, gz, 302) - 0.5) * CELL * 0.7;
        const dist = Math.hypot(x, z);
        if (dist < CITY_RADIUS + 45 || dist > coastAt(x, z) - 45 || giantShape(x, z) > 6 || hamletAt(x, z, 14) || townAt(x, z, 14)) continue;
        const snowy = climateAt(x, z).climate === "snow";
        const kind: KindId = snowy ? "snowStone" : "stone";
        // The fields lie one way over a stretch of country (their walls square to each other).
        let yaw = Math.sin(x * 0.0031 + z * 0.0017) * 0.9 + (seed(gx, gz, 303) < 0.5 ? 0 : Math.PI / 2);
        if (seed(gx, gz, 304) < 0.16) {
          if (!clear(x, z)) continue;
          const tall = 1.7 + seed(gx, gz, 305) * 1.3;
          out.push({ x, y: sampleDrawnTerrainHeight(x, z) - 0.2, z, yaw, scale: tall, width: 0.5, kind });
          for (let k = 0; k < 3; k++) {
            const a = seed(gx, k, 306) * 6.28;
            const px = x + Math.sin(a) * (1.6 + k * 0.5);
            const pz = z + Math.cos(a) * (1.6 + k * 0.5);
            out.push({ x: px, y: sampleDrawnTerrainHeight(px, pz) - 0.08, z: pz, yaw: a, scale: 0.3 + seed(gz, k, 307) * 0.3, width: 1.2, kind });
          }
          continue;
        }
        const n = 18 + Math.floor(seed(gx, gz, 308) * 26);
        const corner = seed(gx, gz, 309) < 0.45 ? Math.floor(n * (0.35 + seed(gx, gz, 310) * 0.35)) : -1;
        for (let k = 0; k < n; k++) {
          if (k === corner) yaw += Math.PI / 2;
          yaw += (seed(gx + k, gz, 311) - 0.5) * 0.05;
          x += Math.sin(yaw) * 0.82;
          z += Math.cos(yaw) * 0.82;
          // (Whole in its middle, falling away toward its ends; gaps where it's come down.)
          const whole = Math.min(1, Math.min(k + 1, n - k) / 5) * smoothstep(0.2, 0.42, 0.5 + 0.5 * Math.sin(k * 0.55 + seed(gx, gz, 312) * 6));
          if (seed(gx + k, gz, 313) > 0.25 + whole || !clear(x, z)) continue;
          const spill = (1 - whole) * (seed(gx, gz + k, 314) - 0.5) * 1.6;
          const px = x + Math.cos(yaw) * spill;
          const pz = z - Math.sin(yaw) * spill;
          const size = 0.36 + whole * 0.28 + seed(gx + k, gz, 315) * 0.14; // (low enough to be stepped or hopped over: they're no barrier)
          out.push({ x: px, y: sampleDrawnTerrainHeight(px, pz) - 0.1 * size, z: pz, yaw: yaw + Math.PI / 2 + (seed(gx, gz + k, 316) - 0.5) * 0.5 + (k % 2 ? Math.PI : 0), scale: size, width: 0.72 + seed(gx + k, gz, 317) * 0.3, kind });
        }
      }
    }
  }

  /**
   * Stones along the ways: beside the roads between the places and the paths (now and then one, of all sizes up to knee-high), and
   * on them, tiny pebbles strewn over the setts and the sand. And over the rough ground — sandy, dry, rocky or high — stones more
   * thickly. Fixed by where they lie (seeded), like everything in the wilds.
   */
  private placeStones(out: Placement[]) {
    const inPlace = (x: number, z: number) =>
      townAt(x, z, 10) !== null || hamletAt(x, z, 8) !== null || Math.hypot(x, z) < CITY_RADIUS + 15 || Math.hypot(x - SPLIFFORD_CENTER.x, z - SPLIFFORD_CENTER.z) < SPLIFFORD_FLAT_RADIUS + 12;
    const along = (lines: { x: number; z: number }[][], half: number, onWay: number, beside: number, lift: number, besideFrom: number, besideMax: number) => {
      lines.forEach((line, li) => {
        for (let i = 1; i < line.length - 1; i++) {
          const p = line[i];
          if (inPlace(p.x, p.z) || isWater(p.x, p.z, 2)) continue;
          const dx = line[i + 1].x - line[i - 1].x;
          const dz = line[i + 1].z - line[i - 1].z;
          const len = Math.hypot(dx, dz) || 1;
          const nx = -dz / len;
          const nz = dx / len;
          // Pebbles on the way itself.
          for (let k = 0; k < 2; k++) {
            if (seed(li * 31 + i, k, 40) >= onWay) continue;
            const off = (seed(li * 31 + i, k, 41) - 0.5) * 2 * half * 0.85;
            const x = p.x + nx * off + (seed(li * 31 + i, k, 42) - 0.5) * 2.5;
            const z = p.z + nz * off + (seed(li * 31 + i, k, 43) - 0.5) * 2.5;
            out.push({
              x,
              y: sampleDrawnTerrainHeight(x, z) + lift - 0.01,
              z,
              yaw: seed(li, i + k, 44) * 6.28,
              scale: 0.035 + seed(li * 31 + i, k, 45) * 0.06,
              width: 0.8 + seed(li, i + k, 46) * 0.5,
              kind: "pebble",
            });
          }
          // Now and then a stone beside it.
          if (seed(li * 17 + i, 3, 47) < beside) {
            const side = seed(li * 17 + i, 3, 48) < 0.5 ? -1 : 1;
            const off = side * (half + besideFrom + seed(li * 17 + i, 3, 49) * 4.5);
            const x = p.x + nx * off;
            const z = p.z + nz * off;
            if (isSettled(x, z) && Math.abs(off) < half + 1) continue;
            const scale = varied(seed(li * 17 + i, 3, 50), 0.18, besideMax, 2);
            const snowy = climateAt(x, z).climate === "snow";
            out.push({ x, y: sampleDrawnTerrainHeight(x, z) - 0.12 * scale, z, yaw: seed(li, i, 51) * 6.28, scale, width: 0.85 + seed(li, i, 52) * 0.5, kind: snowy ? "snowStone" : "stone" });
          }
        }
      });
    };
    // The river's banks: one side boulders, heaped along it and standing in the shallows, the other a strand of small stones, turning about as it goes — and the sea's, boulders fallen at the
    // foot of its cliffs.
    RIVER_LINE.forEach((p, i) => {
      if (i % 2 || inPlace(p.x, p.z)) return;
      const prev = RIVER_LINE[Math.max(0, i - 2)];
      const next = RIVER_LINE[Math.min(RIVER_LINE.length - 1, i + 2)];
      const len = Math.hypot(next.x - prev.x, next.z - prev.z) || 1;
      const nx = -(next.z - prev.z) / len;
      const nz = (next.x - prev.x) / len;
      for (const side of [-1, 1]) {
        const rocky = 0.5 + 0.5 * Math.sin(i * 0.011 + 1.2) * side > 0.45;
        for (let k = 0; k < (rocky ? 2 : 3); k++) {
          if (seed(i, k * side, 70) > (rocky ? 0.52 : 0.7)) continue;
          const big = rocky && k === 0;
          const off = RIVER_HALF_WIDTH + (big ? -2.5 : 0) + seed(i, k * side, 71) * (big ? 6.5 : 7) + (seed(i, k * side, 72) - 0.5) * 2;
          const x = p.x + nx * off * side + (seed(i, k * side, 73) - 0.5) * 3;
          const z = p.z + nz * off * side + (seed(i, k * side, 74) - 0.5) * 3;
          // (On the strand too, every so often a stone big enough to be seen from the far bank.)
          const cobble = !rocky && seed(i, k * side, 83) < 0.3;
          const scale = big ? varied(seed(i, k * side, 75), 0.45, 1.7, 2) : rocky || cobble ? varied(seed(i, k * side, 75), 0.2, 0.6, 2) : 0.04 + seed(i, k * side, 75) * 0.08;
          const kind = big || rocky || cobble ? "stone" : "pebble";
          out.push({ x, y: sampleDrawnTerrainHeight(x, z) - (kind === "stone" ? 0.14 * scale : 0.01), z, yaw: seed(i, k, 76) * 6.28, scale, width: 0.85 + seed(i, k, 77) * 0.5, kind });
        }
      }
    });
    COAST_LINE.forEach((p, i) => {
      if (i % 2 || seed(i, 1, 78) > 0.42) return;
      const r = Math.hypot(p.x, p.z) || 1;
      const off = 1 + seed(i, 2, 79) * 11;
      const x = p.x + (p.x / r) * off;
      const z = p.z + (p.z / r) * off;
      if (sampleDrawnTerrainHeight(x - (p.x / r) * 16, z - (p.z / r) * 16) < 1) return; // (a cove's strand: none)
      const scale = varied(seed(i, 3, 80), 0.5, 2.4, 2);
      const snowy = climateAt(x, z).climate === "snow";
      out.push({ x, y: sampleDrawnTerrainHeight(x, z) - 0.1 * scale, z, yaw: seed(i, 4, 81) * 6.28, scale, width: 0.85 + seed(i, 5, 82) * 0.6, kind: snowy ? "snowStone" : "stone" });
    });
    along(ROAD_LINES, ROAD_HALF_WIDTH, 0.35, 0.03, ROAD_PAVING_LIFT, 1.6, 1.1);
    along(trailLines(), 0.8, 0.2, 0.035, 0.03, 0.9, 0.7);
    // The rough ground: stones more thickly where it's sandy, dry, rocky or high.
    const STEP = 11;
    for (let gx = -MAP_RADIUS; gx <= MAP_RADIUS; gx += STEP) {
      for (let gz = -MAP_RADIUS; gz <= MAP_RADIUS; gz += STEP) {
        const r = seed(gx, gz, 60);
        if (r > 0.16) continue; // (the most there'll be anywhere — decided before the dearer looks)
        const x = gx + (seed(gx, gz, 61) - 0.5) * STEP;
        const z = gz + (seed(gx, gz, 62) - 0.5) * STEP;
        const dist = Math.hypot(x, z);
        if (dist < CITY_RADIUS + 40 || dist > coastAt(x, z) - 20) continue;
        const h = sampleDrawnTerrainHeight(x, z);
        const [mud, rocky, sand] = groundLayersAt(x, z, h);
        const { climate, weight } = climateAt(x, z);
        // (Round the snow town: stones thick under the snow — most of what stands up out of it.)
        const snow = climate === "snow" ? weight : 0;
        const rough = Math.max(rocky, sand * 0.8, mud * 0.35, climate === "dry" ? weight * 0.7 : 0, smoothstep(4, 14, h) * 0.8, snow);
        if (r > 0.005 + rough * 0.09) continue;
        if (isSettled(x, z)) continue;
        const scale = varied(seed(gx, gz, 63), 0.2, 1.6, 2.2);
        out.push({ x, y: h - 0.15 * scale, z, yaw: seed(gx, gz, 64) * 6.28, scale, width: 0.8 + seed(gx, gz, 65) * 0.5, kind: snow > 0.15 ? "snowStone" : "stone" });
      }
    }
    // And round the snow town, thicker still: snowy stones all over its country, small and middling, now and then a big one.
    const g = townSite("ganjagrad").center;
    const SNOW_STEP = 6;
    for (let gx = g.x - 720; gx <= g.x + 720; gx += SNOW_STEP) {
      for (let gz = g.z - 720; gz <= g.z + 720; gz += SNOW_STEP) {
        const r = seed(gx, gz, 70);
        if (r > 0.2) continue;
        const x = gx + (seed(gx, gz, 71) - 0.5) * SNOW_STEP;
        const z = gz + (seed(gx, gz, 72) - 0.5) * SNOW_STEP;
        const { climate, weight } = climateAt(x, z);
        if (climate !== "snow" || r > weight * 0.12) continue;
        if (Math.hypot(x, z) > coastAt(x, z) - 20 || isSettled(x, z)) continue;
        const scale = varied(seed(gx, gz, 73), 0.25, 1.6, 1.8);
        out.push({ x, y: sampleDrawnTerrainHeight(x, z) - 0.15 * scale, z, yaw: seed(gx, gz, 74) * 6.28, scale, width: 0.8 + seed(gx, gz, 75) * 0.5, kind: "snowStone" });
      }
    }
  }

  /**
   * What makes a village look lived in: flowers along the front of six houses in ten and the side of seven in ten, in loose clumps; barrels about the walls and the square; little
   * green plants in the cracks by its streets (more in a poor village); and a thin sprinkle of both out on its edge.
   */
  /** The capital's houses as a village's: flowers by their doors, a shrub at a back corner, low green plants along their walls. */
  private placeKushtarLife(out: Placement[]) {
    const s = (a: number, b: number, k: number) => seed(a * 7.13 + 3.1, b * 3.71 - 1.7, k);
    const free = (x: number, z: number) => kushtarStreetRoom(x, z) > 0.15 && plazaDepth(x, z) < -0.5 && !inKushtarHouse(x, z, 0.35);
    const add = (kind: KindId, x: number, z: number, scale: number, a: number, b: number) => {
      if (free(x, z)) out.push({ x, y: sampleDrawnTerrainHeight(x, z) - 0.01, z, yaw: s(a, b, 80) * 6.28, scale, width: 0.9 + s(a, b, 81) * 0.25, kind });
    };
    const plants: KindId[] = ["acresB", "acresC", "plantAcres", "plantTinyD", "plantTinyE", "plantTinyA"];
    const shrubs: KindId[] = ["shrubA", "shrubB", "shrubC", "shrubD"];
    const phone = QUALITY.name !== "high";
    KUSHTAR_HOUSES.forEach((b, i) => {
      if (phone && i % 2) return;
      const yaw = b.facingYaw ?? 0;
      const rx = Math.cos(yaw);
      const rz = -Math.sin(yaw);
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      const at = (lx: number, lz: number) => ({ x: b.position.x + rx * lx + fx * lz, z: b.position.z + rz * lx + fz * lz });
      const rich = kushtarQuarter(b.position.x, b.position.z) === "noble" ? 1 : 0.6;
      if (s(i, 1, 60) < 0.45 * rich) {
        const pick = s(i, 0, 63);
        const flower: KindId = pick < 0.3 ? "bloomRed" : pick < 0.6 ? "bloomPink" : pick < 0.82 ? "bloomYellow" : "plantAcres";
        const side = s(i, 2, 61) < 0.5 ? -1 : 1;
        for (let q = 0; q < 3; q++) {
          const p = at(side * (b.width / 2 - 0.8 - q * 0.5), b.depth / 2 + 0.5);
          add(flower, p.x, p.z, 0.75 + s(i, q, 66) * 0.5, i, 10 + q);
        }
      }
      for (const corner of [-1, 1]) {
        if (s(i, 90 + corner, 91) > 0.45 * rich + 0.15) continue;
        const p = at(corner * (b.width / 2 + 0.9), -b.depth / 2 - 0.9);
        add(shrubs[Math.floor(s(i, 92 + corner, 91) * shrubs.length) % shrubs.length], p.x, p.z, 0.7 + s(i, 93 + corner, 91) * 0.5, i, 94 + corner);
      }
      const along = 2 + Math.round(rich * 2);
      for (let k = 0; k < along; k++) {
        const side = s(i, 100 + k, 95) < 0.5 ? -1 : 1;
        const p = at(side * (b.width / 2 + 0.5), (s(i, 110 + k, 95) - 0.5) * b.depth);
        add(plants[Math.floor(s(i, 120 + k, 95) * plants.length) % plants.length], p.x, p.z, 0.8 + s(i, 130 + k, 95) * 0.5, i, 140 + k);
      }
    });
  }

  private placeVillageLife(out: Placement[]) {
    for (const h of HAMLET_SITES) {
      if (climateAt(h.center.x, h.center.z).climate === "snow") continue;
      const plan = villagePlan(h);
      const wealth = villageWealth(h);
      const feel = villageFeel(h);
      const s = (a: number, b: number, k: number) => seed(h.center.x + a * 7.13, h.center.z + b * 3.71, k);
      // (Never in a building: not this house's, nor a neighbour's, a shop's or a tower's.)
      const built = [...HAMLET_BUILDINGS, ...HAMLET_SHOPS.buildings, ...HAMLET_WERKSTAETTEN.buildings].filter((b) => Math.hypot(b.position.x - h.center.x, b.position.z - h.center.z) < h.flatRadius + 60);
      const free = (x: number, z: number) =>
        (plan.kind === "rings" || laneRoomAt(plan, x, z) > 0.15) &&
        Math.hypot(x - h.center.x, z - h.center.z) > plan.squareRadius + 0.8 &&
        !onRiverBank(x, z) &&
        distanceToTrail(x, z) > 1.8 && // (nor on a footpath coming in)
        !built.some((b) => footprintsMeet({ position: { x, z }, width: 0.8, depth: 0.8 }, b, 0.15));
      const add = (kind: KindId, x: number, z: number, scale: number, a: number, b: number) => {
        if (free(x, z)) out.push({ x, y: sampleDrawnTerrainHeight(x, z) - 0.01, z, yaw: s(a, b, 80) * 6.28, scale, width: 0.9 + s(a, b, 81) * 0.25, kind });
      };
      const houses = HAMLET_BUILDINGS.filter((b) => b.id.startsWith(`${h.id}-house-`) && !b.id.includes("-house-tower"));
      houses.forEach((b, i) => {
        const yaw = b.facingYaw ?? 0;
        const rx = Math.cos(yaw);
        const rz = -Math.sin(yaw);
        const fx = Math.sin(yaw);
        const fz = Math.cos(yaw);
        /** A clump at (across, along) in the house's own frame. */
        const clump = (cx: number, cy: number, n: number, k: number) => {
          // (Each house its favourite flower; toadstools only now and then, in a damp corner.)
          const pick = s(i, 0, 63);
          const flower: KindId = s(i, k, 62) < 0.08 ? "agaric" : pick < 0.3 ? "bloomRed" : pick < 0.6 ? "bloomPink" : pick < 0.82 ? "bloomYellow" : "plantAcres";
          for (let q = 0; q < n; q++) {
            const lx = cx + (s(i, k + q, 64) - 0.5) * 1.5;
            const lz = cy + (s(i, k + q, 65) - 0.5) * 0.8;
            add(flower, b.position.x + rx * lx + fx * lz, b.position.z + rz * lx + fz * lz, 0.75 + s(i, k + q, 66) * 0.6, i, k + q);
          }
        };
        const across = b.model ? (BUILDING_MODEL_SIZE[b.model].doorAcross ?? 0) : 0;
        if (s(i, 1, 60) < 0.6 * feel.flowers) {
          const door = -across;
          const w = b.width / 2;
          if (door - 1.5 > -w) clump((door - 1.5 - w) / 2, b.depth / 2 + 0.6, 3 + Math.floor(s(i, 2, 67) * 3), 10);
          if (door + 1.5 < w) clump((door + 1.5 + w) / 2, b.depth / 2 + 0.6, 3 + Math.floor(s(i, 3, 67) * 3), 20);
        }
        if (s(i, 4, 60) < 0.7 * feel.flowers) {
          const side = s(i, 5, 61) < 0.5 ? -1 : 1;
          clump(side * (b.width / 2 + 0.6), (s(i, 6, 61) - 0.5) * b.depth * 0.7, 3 + Math.floor(s(i, 7, 67) * 3), 30);
        }
        // A barrel or a couple against a wall of one house in three (the side or back corner, out of the way of the door).
        if (b.model !== "church" && s(i, 8, 68) < 0.55 * feel.barrels) {
          const side = s(i, 9, 68) < 0.5 ? -1 : 1;
          const lx = side * (b.width / 2 + 0.55);
          const lz = -b.depth * 0.25 + s(i, 10, 68) * b.depth * 0.5;
          const count = 1 + Math.floor(s(i, 11, 68) * 2.4);
          for (let q = 0; q < count; q++) add("barrel", b.position.x + rx * (lx + side * q * 0.25) + fx * (lz + q * 0.85), b.position.z + rz * (lx + side * q * 0.25) + fz * (lz + q * 0.85), 0.85 + s(i, q, 69) * 0.3, i, 40 + q);
        }
      });
      // Green about every house: a shrub at a back corner, low leafy plants along its walls (more round a well-off village's houses).
      houses.forEach((b, i) => {
        const yaw = b.facingYaw ?? 0;
        const rx = Math.cos(yaw);
        const rz = -Math.sin(yaw);
        const fx = Math.sin(yaw);
        const fz = Math.cos(yaw);
        const at = (lx: number, lz: number) => ({ x: b.position.x + rx * lx + fx * lz, z: b.position.z + rz * lx + fz * lz });
        const plants: KindId[] = ["acresB", "acresC", "plantAcres", "plantTinyD", "plantTinyE", "plantTinyA"];
        const shrubs: KindId[] = ["shrubA", "shrubB", "shrubC", "shrubD"];
        for (const corner of [-1, 1]) {
          if (s(i, 90 + corner, 91) > 0.6 + wealth * 0.35) continue;
          const p = at(corner * (b.width / 2 + 0.9), -b.depth / 2 - 0.9);
          add(shrubs[Math.floor(s(i, 92 + corner, 91) * shrubs.length) % shrubs.length], p.x, p.z, 0.7 + s(i, 93 + corner, 91) * 0.5, i, 94 + corner);
        }
        const along = 3 + Math.round(wealth * 5);
        for (let k = 0; k < along; k++) {
          const side = s(i, 100 + k, 95) < 0.5 ? -1 : 1;
          const p = at(side * (b.width / 2 + 0.5), (s(i, 110 + k, 95) - 0.5) * b.depth);
          add(plants[Math.floor(s(i, 120 + k, 95) * plants.length) % plants.length], p.x, p.z, 0.8 + s(i, 130 + k, 95) * 0.5, i, 140 + k);
        }
      });
      // And between the houses: patches of the same, here and there (the richer the village, the greener).
      const between = Math.round((30 + wealth * 40) * (QUALITY.name === "high" ? 1 : 0.6));
      for (let k = 0; k < between; k++) {
        const a = s(k, 150, 96) * 6.28;
        const d = plan.squareRadius + 3 + Math.sqrt(s(k, 151, 96)) * (h.flatRadius - plan.squareRadius - 4);
        const x0 = h.center.x + Math.sin(a) * d;
        const z0 = h.center.z + Math.cos(a) * d;
        const kinds: KindId[] = ["acresB", "acresC", "plantAcres", "plantTinyD", "plantTinyE", "bloomRedB", "bloomPinkB", "bloomYellowB", "shrubD"];
        const kind = kinds[Math.floor(s(k, 152, 96) * kinds.length) % kinds.length];
        const n = kind.startsWith("shrub") ? 1 : 3 + Math.floor(s(k, 153, 96) * 4);
        for (let q = 0; q < n; q++) add(kind, x0 + (s(k, 160 + q, 97) - 0.5) * 2.4, z0 + (s(k, 170 + q, 97) - 0.5) * 2.4, 0.75 + s(k, 180 + q, 97) * 0.5, k, 190 + q);
      }
      // The gardens of the houses with room for one: rows of flowers, each row mostly one colour.
      for (const g of VILLAGE_GARDENS.filter((q) => q.village === h.id)) {
        if (built.some((b) => footprintsMeet({ position: { x: g.x, z: g.z }, width: g.width, depth: g.depth }, b, 0.2))) continue;
        const rx = Math.cos(g.yaw);
        const rz = -Math.sin(g.yaw);
        const fx = Math.sin(g.yaw);
        const fz = Math.cos(g.yaw);
        const rows = Math.max(2, Math.floor(g.depth / 1.25));
        const per = Math.max(2, Math.floor(g.width / 1.1));
        for (let a = 0; a < rows; a++) {
          const pick = s(g.x, a, 82);
          const kind: KindId = pick < 0.34 ? "bloomPink" : pick < 0.64 ? "bloomRed" : pick < 0.88 ? "bloomYellow" : "plantAcres";
          for (let b = 0; b < per; b++) {
            const lx = (b + 0.5) / per - 0.5 + (s(g.x, a * 13 + b, 83) - 0.5) * 0.12;
            const lz = (a + 0.5) / rows - 0.5 + (s(g.z, a * 17 + b, 84) - 0.5) * 0.12;
            const x = g.x + rx * lx * g.width + fx * lz * g.depth;
            const z = g.z + rz * lx * g.width + fz * lz * g.depth;
            out.push({ x, y: sampleDrawnTerrainHeight(x, z) + 0.02, z, yaw: s(a, b, 85) * 6.28, scale: 0.8 + s(a, b, 86) * 0.45, width: 1, kind });
          }
        }
      }
      // Barrels by the square.
      for (let k = 0; k < 2 + wealth * 2; k++) {
        const a = s(k, 1, 70) * 6.28;
        const d = plan.squareRadius + 1.6 + s(k, 2, 70) * 1.2;
        add("barrel", h.center.x + Math.sin(a) * d, h.center.z + Math.cos(a) * d, 0.9 + s(k, 3, 70) * 0.25, 200 + k, 0);
      }
      // Little plants in the cracks along the streets: thicker the poorer.
      let walk = 0;
      for (const lane of plan.lanes) {
        for (let i = 1; i < lane.line.length; i += 2) {
          walk++;
          if (s(walk, 5, 71) > 0.5 - wealth * 0.22) continue;
          const a = lane.line[i - 1];
          const p = lane.line[i];
          const len = Math.hypot(p.x - a.x, p.z - a.z) || 1;
          const off = (s(walk, 6, 71) < 0.5 ? -1 : 1) * (lane.width / 2 + 0.2 + s(walk, 7, 71) * 0.7);
          const x = p.x - ((p.z - a.z) / len) * off;
          const z = p.z + ((p.x - a.x) / len) * off;
          if (Math.hypot(x - h.center.x, z - h.center.z) < h.flatRadius + 6) out.push({ x, y: sampleDrawnTerrainHeight(x, z) - 0.01, z, yaw: s(walk, 8, 71) * 6.28, scale: 0.55 + s(walk, 9, 71) * 0.5, width: 1, kind: packKind("fescue", s(walk, 10, 71)) });
        }
      }
      // And out on its edge: mostly green plants, a few flowers, in small clumps.
      for (let k = 0; k < 16; k++) {
        const a = s(k, 11, 72) * 6.28;
        const d = h.flatRadius + 2 + s(k, 12, 72) * 34;
        const x0 = h.center.x + Math.sin(a) * d;
        const z0 = h.center.z + Math.cos(a) * d;
        if (isWater(x0, z0, 2) || onRiverBank(x0, z0) || distanceToRoad(x0, z0) < ROAD_HALF_WIDTH + 1.5) continue;
        const kind: KindId = packKind(s(k, 13, 72) < 0.8 ? "fescue" : s(k, 14, 72) < 0.8 ? "pincushion" : "agaric", s(k, 16, 72));
        const n = 2 + Math.floor(s(k, 15, 72) * 3);
        for (let q = 0; q < n; q++) {
          const x = x0 + (s(k, q + 20, 73) - 0.5) * 3;
          const z = z0 + (s(k, q + 40, 73) - 0.5) * 3;
          if (plan.kind === "rings" || laneRoomAt(plan, x, z) > 0.3) out.push({ x, y: sampleDrawnTerrainHeight(x, z) - 0.01, z, yaw: s(k, q, 74) * 6.28, scale: 0.7 + s(k, q, 75) * 0.6, width: 1, kind });
        }
      }
    }
  }

  /** The trees of the open country: one by one along the roads, a little back from the verge, at no even spacing — the fields themselves left open. */
  private placeRoadTrees(out: Placement[], taken: { x: number; z: number }[]) {
    ROAD_LINES.forEach((line, li) => {
      let i = 6 + Math.floor(seed(li, 0, 90) * 30);
      while (i < line.length - 1) {
        const a = line[i];
        const b = line[i + 1];
        const s = (k: number) => seed(i + li * 1000, k, 92);
        const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        const side = s(1) < 0.5 ? -1 : 1;
        const off = ROAD_HALF_WIDTH + 6 + s(2) * s(2) * 12;
        const x = a.x + (-(b.z - a.z) / len) * side * off;
        const z = a.z + ((b.x - a.x) / len) * side * off;
        const here = i;
        // (The road's points are 3 m apart: anywhere from about 70 m to 250 m on to the next: the woods are where the trees are now.)
        i += 24 + Math.floor(s(3) * 60);
        const dist = Math.hypot(x, z);
        if (dist < CITY_RADIUS + 300 && seed(here, li, 93) > 0.2) continue; // (few toward the capital)
        if (dist > coastAt(x, z) - 30 || isSettled(x, z) || isWater(x, z, 5) || onRiverBank(x, z) || taken.some((o) => Math.hypot(o.x - x, o.z - z) < LONE_TREE_APART)) continue;
        const y = sampleDrawnTerrainHeight(x, z);
        if (y >= TREE_LINE || giantShape(x, z) > 6) continue; // (the Giant is bare stone)
        const { climate, weight } = climateAt(x, z);
        const inClimate = seed(here, li, 94) < weight;
        const pick = seed(here, li, 95);
        // (Mostly the older trees; the user's new tree only now and then: it's the dearest to draw.)
        let kind: KindId = openTree(pick, seed(here, li, 94));
        if (inClimate && climate === "snow") kind = "snowPine";
        else if (inClimate && climate === "autumn") kind = pick < 0.5 ? "autumnBroadleaf" : "autumnBroadleafSmall";
        taken.push({ x, z });
        out.push({
          x,
          y,
          z,
          yaw: seed(here, li, 96) * Math.PI * 2,
          scale: varied(seed(here, li, 97), 0.6, 1.4, 1.3),
          width: 0.85 + seed(here, li, 98) * 0.3,
          kind,
        });
      }
    });
  }

  /** Where everything goes: forests in clusters, scattered trees, rocks and scrub on the open tundra. */
  private place(): Placement[] {
    const out: Placement[] = [];
    const loneSpots: { x: number; z: number }[] = [];
    const inner = CITY_RADIUS + 18;
    const outer = MAP_RADIUS - 90;
    for (let gx = -outer; gx <= outer; gx += GRID_STEP) {
      for (let gz = -outer; gz <= outer; gz += GRID_STEP) {
        const s1 = seed(gx, gz);
        const s2 = seed(gx, gz, 1);
        const x = gx + (s1 - 0.5) * GRID_STEP * 0.9;
        const z = gz + (s2 - 0.5) * GRID_STEP * 0.9;
        const dist = Math.hypot(x, z);
        if (dist < inner || dist > outer) continue;
        if (dist > coastAt(x, z) - 50) continue; // (the beach and the sea: nothing grows there)
        if (isWater(x, z, 1.5) || onRiverBank(x, z)) continue; // (nor in the brook or a pond, nor down the river's bank)
        // The land's vegetation (the user's plant pack): patches of it all over the green — a bed of one bloom, a shrub with low plants
        // round its foot, a spread of ground cover — thickest out in the open green fields; leaf litter and low leafy plants under the woods.
        {
          const green = furAt(x, z);
          const woods = forestDensity(x, z) > 0.3;
          // (Where the grass blades grow thick — see GrassBlades.growth — they're green enough: only a little low ground cover there. Most
          // of the plants go where the blades don't: the bare and the short-grassed ground.)
          const blades = Math.max(smoothstep(0.18, 0.55, green), 0.85 * smoothstep(0.56, 0.7, meadowField(x, z)));
          const lush = blades > 0.45;
          const chance = woods ? 0.06 : (lush ? 0.03 : 0.045 + 0.12 * (1 - blades)) * (QUALITY.name === "high" ? 1 : 0.6);
          if (seed(gx, gz, 150) < chance) {
            const pick = seed(gx, gz, 151);
            const cx = x + (seed(gx, gz, 152) - 0.5) * 4;
            const cz = z + (seed(gx, gz, 153) - 0.5) * 4;
            const patch: { kind: KindId; n: number; spread: number; size: number }[] = [];
            const any = (list: KindId[], r: number) => list[Math.min(list.length - 1, Math.floor(r * list.length))];
            if (woods) {
              patch.push({ kind: any(["leafPile", "leafPileB", "leafPileC", "plantTinyE", "acresC", "shrubD"], pick), n: 1 + Math.floor(seed(gx, gz, 156) * 3), spread: 1.6, size: 1 });
            } else if (lush) {
              patch.push({ kind: any(["plantTinyA", "plantTinyD", "plantTinyE", "plantTinyF", "bloomPink", "bloomYellowB"], pick), n: 2 + Math.floor(seed(gx, gz, 156) * 3), spread: 1.4, size: 0.85 });
            } else if (pick < 0.38) {
              // A bed of flowers, one colour mostly.
              const bloom = any(["bloomRed", "bloomRedB", "bloomPink", "bloomPinkB", "bloomYellow", "bloomYellowB"], seed(gx, gz, 157));
              patch.push({ kind: bloom, n: Math.round((7 + Math.floor(seed(gx, gz, 156) * 7)) * 1.055), spread: 1.6, size: 1 }); // (5 % more since 2026-11-29)
              patch.push({ kind: any(["plantAcres", "acresB", "plantTinyD"], seed(gx, gz, 158)), n: 2, spread: 2.2, size: 1 });
            } else if (pick < 0.62) {
              // A shrub or two, low plants about their feet.
              patch.push({ kind: any(["shrubA", "shrubB", "shrubC", "shrubD"], seed(gx, gz, 157)), n: 1 + Math.floor(seed(gx, gz, 156) * 2), spread: 1.8, size: 1 });
              patch.push({ kind: any(["acresB", "acresC", "plantTinyE", "plantTinyD"], seed(gx, gz, 158)), n: 3 + Math.floor(seed(gx, gz, 159) * 3), spread: 2.4, size: 1 });
            } else {
              // Ground cover: a spread of the little plants.
              patch.push({ kind: any(["plantTinyA", "plantTinyC", "plantTinyD", "plantTinyE", "plantAcres", "acresB", "acresC", "plantTinyF"], seed(gx, gz, 157)), n: 4 + Math.floor(seed(gx, gz, 156) * 5), spread: 2, size: 1 });
            }
            let q = 0;
            for (const part of patch) {
              for (let k = 0; k < part.n; k++, q++) {
                const a = seed(gx, gz, 160 + q) * 6.28;
                const d = q === 0 ? 0 : 0.3 + seed(gx, gz, 170 + q) * part.spread;
                const px = cx + Math.sin(a) * d;
                const pz = cz + Math.cos(a) * d;
                if (!isSettled(px, pz) && distanceToRoad(px, pz) > ROAD_HALF_WIDTH + 1.5 && !isWater(px, pz, 1) && !onRiverBank(px, pz))
                  out.push({ x: px, y: sampleDrawnTerrainHeight(px, pz) - 0.02, z: pz, yaw: seed(gx, gz, 154 + q * 3) * 6.28, scale: (0.7 + seed(gx, gz, 155 + q * 5) * 0.4) * part.size, width: 1, kind: part.kind });
              }
            }
          }
        }
        const s3 = seed(gx, gz, 2);
        const r = seed(gx, gz, 5);
        // Forest mask: big clustered stands, densest in the middle band of
        // the wilds and thinning up the foothills.
        const forest = forestDensity(x, z);
        const nearCity = smoothstep(inner, inner + 60, dist); // a clear apron around the walls
        let inForest = s3 < forest * nearCity;
        // (The woods stand back from the villages: they lie in open fields, not ringed by trees.)
        if (inForest) {
          for (const h of HAMLET_SITES) {
            const off = Math.hypot(x - h.center.x, z - h.center.z) - h.clearRadius;
            if (off < 75 && seed(gx, gz, 28) > smoothstep(5, 75, off)) inForest = false;
          }
        }
        // Out in the fields hardly a tree (they stand along the roads — see placeRoadTrees), a few more, well apart, in the mixed country; hardly any round the capital.
        const grove = treeGrove(x, z);
        const loneTrees = (0.00015 + grove * 0.008) * nearCity * smoothstep(CITY_RADIUS + 250, CITY_RADIUS + 600, dist);
        // The Sleeping Giant is strewn with stone: boulders big and small all over him, thicker in bands (and none on the way up).
        const onGiant = giantShape(x, z);
        if (onGiant > 10) {
          const strewn = 0.1 + 0.16 * smoothstep(0.4, 0.7, fbm(x * 0.02 + 9, z * 0.02 - 4, 2));
          const big = seed(gx, gz, 13);
          const size = 0.9 + big * big * 4.6; // mostly knee- to chest-high, now and then one the size of a hut
          const way = giantWayAt(x, z);
          // (Clear of the way up by its own girth, and off the shrine's ground and the village's.)
          if (seed(gx, gz, 12) < strewn && !isSettled(x, z) && !(way && way.d < 7.5 + size * 1.5) && !hamletAt(x, z, 8)) {
            out.push({ x, y: sampleDrawnTerrainHeight(x, z) - 0.25 * size, z, yaw: s3 * Math.PI * 2, scale: size, width: 0.8 + seed(gx, gz, 14) * 0.5, kind: "rock" });
            continue;
          }
        }
        // The little things on the ground: a weed plant under most trees in the woods (and now and then out in the open), bushes
        // about the meadows and along the woods' edges — each set somewhere else in the cell than its tree.
        const cover = seed(gx, gz, 15);
        // (Not on the crash-safe profile, which has no models: there they'd only be lumps.)
        const groundWeed = QUALITY.treeModels && (inForest ? cover < 0.85 : cover < 0.06 * nearCity);
        const groundBush = QUALITY.treeModels && (inForest ? cover > 0.94 : cover > 1 - 0.018 * nearCity); // (a few more out in the open: the flat land wants things on it)
        // Most cells hold nothing — decided by the cheap noise first; only then the (dearer) settled and height checks.
        // (A hedgerow round the fields — see below.)
        const hedge = false && onHedgerow(x, z); // (no hedgerows: they read as a long green wall)
        if (!inForest && !hedge && r >= loneTrees && r <= 0.955 && !groundWeed && !groundBush) continue;
        if (isSettled(x, z)) continue; // towns, roads, the river and the places along the way stay clear
        const y = sampleDrawnTerrainHeight(x, z); // on the ground as drawn (see sampleGroundHeight)
        const yaw = s3 * Math.PI * 2;
        // The climate here: a tree turns snowy or autumnal where it holds (dithered at its edge); the dry land has thinner woods.
        const { climate, weight } = climateAt(x, z);
        const inClimate = seed(gx, gz, 6) < weight;
        const climateKind = (kind: KindId): KindId | null => {
          if (!inClimate) return kind;
          if (climate === "snow") return kind === "pine" ? "snowPine" : kind === "spruce" ? "snowSpruce" : kind === "mossRock" ? null : kind === "rock" ? kind : "snowPine";
          if (climate === "autumn") {
            if (kind === "broadleaf" || kind === "treeTall" || kind === "treeBroad" || kind === "gumOld") return "autumnBroadleaf";
            if (kind === "broadleafSmall" || kind === "treeOlive" || kind === "lowOld") return "autumnBroadleafSmall";
            if (kind === "pine" && seed(gx, gz, 7) < 0.45) return seed(gx, gz, 8) < 0.5 ? "autumnBroadleaf" : "autumnBroadleafSmall";
          }
          if (climate === "dry" && kind !== "rock" && kind !== "mossRock" && inForest && seed(gx, gz, 7) < 0.55) return null;
          return kind;
        };
        // No two trees the same size (and a little broader or slimmer).
        const width = 0.85 + seed(gx, gz, 9) * 0.3;
        if ((groundWeed || groundBush) && y < TREE_LINE && !(inClimate && climate === "snow")) {
          const cx = gx + (seed(gx, gz, 16) - 0.5) * GRID_STEP * 0.9;
          const cz = gz + (seed(gx, gz, 17) - 0.5) * GRID_STEP * 0.9;
          const cy = sampleDrawnTerrainHeight(cx, cz);
          if (groundWeed) {
            out.push({ x: cx, y: cy - 0.03, z: cz, yaw: seed(gx, gz, 18) * Math.PI * 2, scale: 0.6 + seed(gx, gz, 19) * 0.55, width: 0.9 + seed(gx, gz, 20) * 0.3, kind: packKind("weed", seed(gx, gz, 27)) });
            // In the woods often a second, a little way off — they grow in patches.
            if (inForest && seed(gx, gz, 21) < 0.55) {
              const wx = cx + (seed(gx, gz, 22) - 0.5) * 2.4;
              const wz = cz + (seed(gx, gz, 23) - 0.5) * 2.4;
              out.push({ x: wx, y: sampleDrawnTerrainHeight(wx, wz) - 0.03, z: wz, yaw: seed(gx, gz, 24) * Math.PI * 2, scale: 0.5 + seed(gx, gz, 25) * 0.5, width: 0.9, kind: packKind("weed", seed(gx, gz, 29)) });
            }
          } else if (groundBush)
            out.push({ x: cx, y: cy - 0.05, z: cz, yaw: seed(gx, gz, 18) * Math.PI * 2, scale: varied(seed(gx, gz, 19), 0.45, 1.85, 1.8), width: 0.9 + seed(gx, gz, 20) * 0.35, kind: packKind("bush", seed(gx, gz, 31)) });
        }
        if (inForest && y < TREE_LINE) {
          // The woods: mostly the two pines (the lightest to draw), with stretches where the pack tree stands among them.
          const leafy = fbm(x * 0.006 - 17, z * 0.006 + 29, 2) > 0.52 && seed(gx, gz, 33) < 0.45;
          const kind = climateKind(leafy ? openTree(seed(gx, gz, 34), 1) : seed(gx, gz, 3) < 0.55 ? "pine" : "spruce");
          if (kind) out.push({ x, y, z, yaw, scale: varied(seed(gx, gz, 4), 0.5, 1.65, 1.3), width, kind });
          continue;
        }
        // A hedgerow round the fields: bushes close together, a tree now and then standing up out of it.
        if (hedge && y < TREE_LINE) {
          const h = seed(gx, gz, 26);
          const hk = climateKind(h < 0.35 ? "bush" : "weed");
          if (hk) out.push({ x, y: y - 0.04, z, yaw, scale: hk === "bush" ? varied(s1, 0.6, 1.5, 1.3) : hk === "weed" ? 0.7 + s1 * 0.5 : varied(s1, 0.55, 1.5, 1.3), width, kind: packKind(hk, seed(gx, gz, 32)) });
          continue;
        }
        // Open ground: the odd lone tree or birch, rocks, scrub.
        let kind: KindId | null = null;
        let py = y;
        let scale = 1;
        if (y < TREE_LINE && r < loneTrees) {
          // Out in the open: most of them the user's tree. In a grove all sorts stand together: it, the ghost gum, the little low-poly tree, the flowering one, a pine or two.
          const pick = seed(gx, gz, 29);
          if (grove > 0.3 && pick > 0.9) kind = pick < 0.95 ? "pine" : "spruce";
          else kind = pick > 0.985 ? "blossom" : openTree(pick / 0.985, seed(gx, gz, 30));
          // (Each on its own, never a clump: none within a good way of another.)
          if (loneSpots.some((o) => Math.hypot(o.x - x, o.z - z) < LONE_TREE_APART)) kind = null;
          else loneSpots.push({ x, z });
          scale = varied(s1, 0.6, 1.45, 1.3); // (some saplings, some old giants)
        } else if (y < ROCK_LINE && r > 0.992) {
          kind = "rock";
          py = y - 0.3;
          scale = 0.6 + s1 * 1.6;
        } else if (y < TREE_LINE && r > 0.975 && r <= 0.992) {
          kind = "mossRock";
          scale = 0.6 + s1 * 0.7;
        }
        if (kind) kind = climateKind(kind);
        if (kind) out.push({ x, y: py, z, yaw, scale, width, kind });
      }
    }
    this.placeRoadTrees(out, loneSpots);
    // Watch towers on the knolls: a rise standing well over the land round it, away from the roads and places.
    const towers: { x: number; z: number }[] = [];
    for (let gx = -1300; gx <= 1300; gx += 55) {
      for (let gz = -1300; gz <= 1300; gz += 55) {
        const x = gx + (seed(gx, gz, 120) - 0.5) * 40;
        const z = gz + (seed(gx, gz, 121) - 0.5) * 40;
        if (Math.hypot(x, z) < CITY_RADIUS + 200 || Math.hypot(x, z) > coastAt(x, z) - 90 || isSettled(x, z) || isWater(x, z, 30) || distanceToRoad(x, z) < 40) continue;
        const h = sampleDrawnTerrainHeight(x, z);
        let top = true;
        for (let a = 0; a < 8 && top; a++) top = sampleDrawnTerrainHeight(x + Math.sin(a * 0.785) * 45, z + Math.cos(a * 0.785) * 45) < h - 2;
        if (!top || towers.some((t) => Math.hypot(t.x - x, t.z - z) < 260) || seed(gx, gz, 122) > 0.7) continue;
        towers.push({ x, z });
        out.push({ x, y: h - 0.4, z, yaw: seed(gx, gz, 123) * 6.28, scale: 1, width: 1, kind: "hillTower" });
      }
    }
    // (Nothing standing on a village's street where it now runs on out over the land to the road.)
    const kept = out.filter((p) => {
      for (const h of HAMLET_SITES) {
        if (Math.hypot(p.x - h.center.x, p.z - h.center.z) > h.flatRadius + 210) continue;
        if (villagePlan(h).kind !== "rings" && laneRoomAt(villagePlan(h), p.x, p.z) < 2) return false;
      }
      return true;
    });
    out.length = 0;
    out.push(...kept);
    this.placeVillageLife(out);
    this.placeKushtarLife(out);
    this.placeStones(out);
    // (A phone keeps only a share of the small things on the ground — see QUALITY.groundClutter.)
    const all = QUALITY.groundClutter >= 1 ? out : out.filter((p) => !GROUND_CLUTTER.has(p.kind) || seed(p.x, p.z, 91) < QUALITY.groundClutter);
    this.placeFieldWalls(all); // (after that: a wall with most of its stones left out is no wall)
    return all;
  }

  /** Splits the placements into chunks, each with its instance matrices per kind. */
  private buildChunks(placements: Placement[]) {
    const byChunk = new Map<string, Placement[]>();
    for (const p of placements) {
      const key = `${Math.floor(p.x / CHUNK_SIZE)},${Math.floor(p.z / CHUNK_SIZE)}`;
      const list = byChunk.get(key);
      if (list) list.push(p);
      else byChunk.set(key, [p]);
    }
    const matrix = new Matrix();
    const q = new Quaternion();
    const scale = new Vector3();
    const pos = new Vector3();
    for (const [key, list] of byChunk) {
      const [ix, iz] = key.split(",").map(Number);
      let minY = Infinity;
      let maxY = -Infinity;
      for (const p of list) {
        minY = Math.min(minY, p.y);
        maxY = Math.max(maxY, p.y + this.kinds.get(p.kind)!.height * p.scale);
      }
      const chunk: Chunk = {
        cx: (ix + 0.5) * CHUNK_SIZE,
        cz: (iz + 0.5) * CHUNK_SIZE,
        instances: [],
        solids: [],
        bounds: new BoundingInfo(new Vector3(ix * CHUNK_SIZE, minY, iz * CHUNK_SIZE), new Vector3((ix + 1) * CHUNK_SIZE, maxY, (iz + 1) * CHUNK_SIZE)),
        tier: Tier.Off,
      };
      for (const kind of this.kinds.values()) {
        const ofKind = list.filter((p) => p.kind === kind.id);
        if (ofKind.length === 0) continue;
        const matrices = new Float32Array(ofKind.length * 16);
        ofKind.forEach((p, i) => {
          Quaternion.FromEulerAnglesToRef(0, p.yaw, 0, q);
          const h = kind.height * p.scale;
          const across = h * p.width * (kind.slim ?? 1);
          scale.set(across, h, across);
          pos.set(p.x, p.y, p.z);
          Matrix.ComposeToRef(scale, q, pos, matrix);
          matrix.copyToArray(matrices, i * 16);
          if (kind.solid) this.addSolids(chunk, kind.solid, p, h, across);
        });
        chunk.instances.push({ kind, matrices });
      }
      this.chunks.push(chunk);
    }
  }

  /** A thing's solid parts, where they stand: each turned with it, as wide and as high as its model has them. */
  private addSolids(chunk: Chunk, solid: SolidShape, p: Placement, h: number, across: number) {
    const top = p.y + h * solid.top;
    const ground = sampleDrawnTerrainHeight(p.x, p.z);
    if (solid.standable && top - ground < STEP_OVER) return;
    const c = Math.cos(p.yaw);
    const n = Math.sin(p.yaw);
    for (const [lx, lz, r] of solid.parts) {
      const x = lx * across;
      const z = lz * across;
      chunk.solids.push({ x: p.x + x * c + z * n, z: p.z - x * n + z * c, r: r * across, bottom: ground - 1, top, standable: !!solid.standable });
    }
  }

  /** Per kind, the far/mid/near meshes — each its own copy of the (tiny) geometry, since thin-instance buffers live on the geometry. */
  private buildTierMeshes(scene: Scene, kind: Kind) {
    // Replacing a kind's meshes (its tree model has arrived): the old ones go.
    for (const old of this.tierMeshes.get(kind.id) ?? []) old.meshes.forEach((m) => m.dispose(false, false));
    const make = (bases: Mesh[], tier: number): TierMesh => {
      const buffer = new Float32Array(INITIAL_INSTANCES * 16);
      const meshes = bases.map((base, i) => {
        const mesh = new Mesh(`wilds-${kind.id}-${TIER_NAMES[tier]}-${i}`, scene);
        VertexData.ExtractFromMesh(base).applyToMesh(mesh);
        mesh.material = base.material;
        // (Faded in toward the edge of the near ground, not switched on a chunk at a time — the little plants only, never what's seen far off.)
        if (kind.nearOnly) fadeWithDistance(mesh.material);
        else keepWhole(mesh.material);
        mesh.isPickable = false;
        mesh.doNotSyncBoundingInfo = true;
        // Culled chunk by chunk in update(), so Babylon needn't check (or work out bounds for) the instance list itself.
        mesh.alwaysSelectAsActiveMesh = true;
        mesh.freezeWorldMatrix();
        mesh.thinInstanceSetBuffer("matrix", buffer, 16, false);
        mesh.thinInstanceCount = 0;
        mesh.setEnabled(false);
        if (tier === Tier.Near && kind.castsShadow) this.shadows?.addShadowCaster(mesh, false);
        return mesh;
      });
      return { meshes, buffer };
    };
    this.tierMeshes.set(kind.id, [make(kind.far, Tier.Far), make(kind.mid, Tier.Mid), make(kind.near, Tier.Near)]);
  }

  /** Chunk detail, shadows and the nearby colliders — call every frame (refills the instance lists only when what's in view changes). */
  update(dt: number, playerPos: Vector3, cameraPos: Vector3) {
    // (Where the little plants fade: within the ground that's always drawn near him — see tierFor.)
    distanceFade.x = playerPos.x;
    distanceFade.z = playerPos.z;
    distanceFade.to = Math.min(SHADOW_DISTANCE, this.nearDistance - 8) - 3;
    distanceFade.from = distanceFade.to - 16;
    const camera: Camera | null = this.scene.activeCamera;
    if (camera) {
      if (this.frustum.length) Frustum.GetPlanesToRef(camera.getTransformationMatrix(), this.frustum);
      else this.frustum = Frustum.GetPlanes(camera.getTransformationMatrix());
    }
    let changed = false;
    for (const chunk of this.chunks) {
      const tier = this.tierFor(chunk, playerPos, cameraPos);
      if (tier !== chunk.tier) {
        chunk.tier = tier;
        changed = true;
      }
    }
    if (changed) this.refill();

    this.refreshTimer -= dt;
    if (this.refreshTimer > 0) return;
    this.refreshTimer = REFRESH_SECONDS;
    this.placeColliders(playerPos);
  }

  private tierFor(chunk: Chunk, playerPos: Vector3, cameraPos: Vector3): Tier {
    const d = Math.hypot(chunk.cx - cameraPos.x, chunk.cz - cameraPos.z) - CHUNK_SIZE * 0.7;
    if (d >= this.farDistance) return Tier.Off;
    const shadowed = d < this.nearDistance && Math.hypot(chunk.cx - playerPos.x, chunk.cz - playerPos.z) - CHUNK_SIZE * 0.7 < SHADOW_DISTANCE;
    // Shadow-casting chunks stay in even out of view (their shadows can fall into it); the rest only when the camera can see them.
    if (shadowed) return Tier.Near;
    if (this.frustum.length && !this.inView(chunk)) return Tier.Off;
    return d < this.nearDistance ? Tier.Mid : Tier.Far;
  }

  /** In the camera's view, with a margin so nothing pops in at the edge of the screen while turning. */
  private inView(chunk: Chunk): boolean {
    const sphere = chunk.bounds.boundingSphere;
    const radius = sphere.radiusWorld + VIEW_MARGIN;
    for (const plane of this.frustum) if (plane.dotCoordinate(sphere.centerWorld) < -radius) return false;
    return true;
  }

  /** Rebuilds every kind's far/mid/near instance lists from the chunks' current tiers (only when a chunk's tier changes). */
  private refill() {
    for (const [kindId, tiers] of this.tierMeshes) {
      const counts = [0, 0, 0];
      const grown = [false, false, false];
      for (const chunk of this.chunks) {
        if (chunk.tier === Tier.Off) continue;
        const inst = chunk.instances.find((i) => i.kind.id === kindId);
        if (!inst || (chunk.tier === Tier.Far && !inst.kind.farVisible) || (inst.kind.nearOnly && chunk.tier !== Tier.Near)) continue;
        const slot = chunk.tier - 1;
        const t = tiers[slot];
        const need = counts[slot] + inst.matrices.length;
        // Room for it (the buffer doubles when it's full).
        if (need > t.buffer.length) {
          const bigger = new Float32Array(Math.max(need, t.buffer.length * 2));
          bigger.set(t.buffer.subarray(0, counts[slot]));
          t.buffer = bigger;
          grown[slot] = true;
        }
        t.buffer.set(inst.matrices, counts[slot]);
        counts[slot] = need;
      }
      tiers.forEach(({ meshes, buffer }, i) => {
        const n = counts[i] / 16;
        for (const mesh of meshes) {
          if (grown[i]) mesh.thinInstanceSetBuffer("matrix", buffer, 16, false);
          mesh.setEnabled(n > 0);
          if (n === 0) continue;
          mesh.thinInstanceCount = n;
          if (!grown[i]) mesh.thinInstanceBufferUpdated("matrix");
        }
      });
    }
  }

  /** Moves the collider pool onto the trees and rocks nearest the player. */
  private placeColliders(playerPos: Vector3) {
    const near: { p: RoundSolid; d: number }[] = [];
    for (const chunk of this.chunks) {
      if (Math.abs(chunk.cx - playerPos.x) > CHUNK_SIZE / 2 + COLLIDER_RANGE || Math.abs(chunk.cz - playerPos.z) > CHUNK_SIZE / 2 + COLLIDER_RANGE) continue;
      for (const p of chunk.solids) {
        const d = Math.hypot(p.x - playerPos.x, p.z - playerPos.z);
        if (d < COLLIDER_RANGE) near.push({ p, d });
      }
    }
    near.sort((a, b) => a.d - b.d);
    this.colliders.forEach((c, i) => {
      const n = near[i];
      if (!n) {
        c.setEnabled(false);
        return;
      }
      c.setEnabled(true);
      c.position.set(n.p.x, (n.p.top + n.p.bottom) / 2, n.p.z);
      c.scaling.set(n.p.r * 2, n.p.top - n.p.bottom, n.p.r * 2);
    });
  }
}
