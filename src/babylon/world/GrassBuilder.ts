// src/babylon/world/GrassBuilder.ts
// Real 3D grass — small alpha-cutout "cross-quad" cards (two crossed
// planes, the standard cheap-foliage technique) scattered across the
// terrain using thin instances, not a flat ground texture. grass_medium_01
// is a card *atlas*: several distinct grass-tuft cutouts sharing one
// 1024x1024 sheet (with a separate alpha/opacity mask, since the diffuse
// is a JPG and can't carry its own alpha channel), rather than a tileable
// ground material — so this deliberately does not reuse
// PbrTextureSet.ts's createPbrTextureSetMaterial helper, which wraps/tiles
// its textures; each grass card instead samples one fixed sub-rectangle of
// the atlas, at CLAMP wrap, never tiled.

import { riverVillageBridge } from "../../content/world/geography";
import { BoundingInfo, Color3, MaterialPluginBase, Matrix, Mesh, PBRMaterial, Quaternion, Scene, Texture, Vector3, VertexData, type UniformBuffer } from "@babylonjs/core";
import {
  HAMLET_LANE_HALF_WIDTH,
  HEMPFORD_BRIDGE,
  SPLIFFORD_CENTER,
  climateAt,
  distanceToHamletLane,
  distanceToRoad,
  hamletAt,
  inBattleArea,
  inLostRuins,
  isWater,
  townAt,
} from "../../content/world/geography";
import { CITY_BRIDGES, MAINLAND_PLAZA, inHashenza } from "../../content/world/hashenza";
import { GIANT_BRIDGE } from "../../content/world/giant";
import { ruralHomeAt } from "../../content/world/geography";
import { laneRoomAt, villagePlan } from "../../content/cities/towns/villageLayouts";
import { LAKE_LEVEL, coastAt, fbm, groundLayersAt, meadowField, meadowHue, sampleDrawnTerrainHeight, sampleTerrainHeight, smoothstep, furAt } from "./TerrainBuilder";
import { distanceToTrail } from "../../content/world/trails";
import { textureSetFile } from "../../content/assetPaths";
import { QUALITY } from "../core/Quality";
import { forestDensity } from "./WildsBuilder";
import { ROAD_HALF_WIDTH } from "../../content/world/geography";
import { giantWayAt } from "../../content/world/giant";

function seedFor(x: number, z: number): number {
  const s = Math.sin(x * 91.345 + z * 47.853) * 5237.914;
  return s - Math.floor(s);
}

/**
 * One sub-rectangle of the atlas, in source-image pixels (top-left
 * origin, 1024x1024) — found by thresholding the alpha channel and
 * taking the five clean, non-overlapping tuft-clump blobs in the
 * atlas's lower third (the scattered individual blade/leaf shapes
 * filling the rest of the sheet aren't self-contained card cutouts the
 * same way). cardAspect is height/width of the crop, used so each
 * card's own plane isn't stretched off the crop's real proportions.
 */
interface AtlasVariant {
  px: [number, number, number, number]; // x0, y0, x1, y1
}

const ATLAS_SIZE = 1024;
const ATLAS_VARIANTS: AtlasVariant[] = [{ px: [199, 759, 559, 927] }, { px: [598, 774, 937, 885] }, { px: [244, 904, 513, 1024] }, { px: [590, 882, 809, 1024] }, { px: [25, 891, 207, 1024] }];

function pxToUv([x0, y0, x1, y1]: [number, number, number, number]) {
  // Babylon's Texture defaults to invertY=true (the standard WebGL
  // convention), so v=0 is the *bottom* of the source file and v=1 is
  // the top — hence 1 - y/size here, not y/size directly.
  return { u0: x0 / ATLAS_SIZE, u1: x1 / ATLAS_SIZE, v0: 1 - y1 / ATLAS_SIZE, v1: 1 - y0 / ATLAS_SIZE };
}

/**
 * Builds one "cross-quad" card mesh for a given atlas variant: two
 * vertical planes crossed at 90 degrees, both mapped to the same UV
 * crop. A single flat plane reads as a cardboard cutout from the side;
 * crossing two gives a grass tuft actual volume from every angle for
 * the cost of 8 vertices instead of 4 — the standard technique for
 * billboard/card foliage.
 */
function buildCardMesh(scene: Scene, variant: AtlasVariant, name: string): Mesh {
  const { px } = variant;
  const cropWidthPx = px[2] - px[0];
  const cropHeightPx = px[3] - px[1];
  const height = 0.6; // was 1 — shorter grass, per request ("maybe not as high")
  const width = height * (cropWidthPx / cropHeightPx);
  const { u0, u1, v0, v1 } = pxToUv(px);

  const hw = width / 2;
  // Two crossed planes, each centered on its own vertical axis with its
  // bottom edge at y=0 (so the card's own origin is at the grass tuft's
  // root, planted at the terrain surface) rather than centered at y=0.
  const positions = [
    // Plane A (along X)
    -hw,
    0,
    0,
    hw,
    0,
    0,
    hw,
    height,
    0,
    -hw,
    height,
    0,
    // Plane B (along Z, rotated 90°)
    0,
    0,
    -hw,
    0,
    0,
    hw,
    0,
    height,
    hw,
    0,
    height,
    -hw,
  ];
  const uvs = [u0, v0, u1, v0, u1, v1, u0, v1, u0, v0, u1, v0, u1, v1, u0, v1];
  // Both faces of both planes (double-sided winding baked into the
  // index buffer itself, rather than relying on backFaceCulling=false
  // on the material, which would also disable culling for every other
  // user of this shared material) — a grass card needs to read from
  // any side, not just the one its winding order happens to face.
  const indices = [0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 4, 6, 5, 4, 7, 6];
  // Straight up, not computed: both windings share these vertices, so
  // computed normals cancel out to ~zero and the grass lights pitch black.
  // Up-facing normals also light a tuft like the ground it stands on.
  const normals = positions.map((_, i) => (i % 3 === 1 ? 1 : 0));

  const mesh = new Mesh(name, scene);
  const vertexData = new VertexData();
  vertexData.positions = positions;
  vertexData.indices = indices;
  vertexData.normals = normals;
  vertexData.uvs = uvs;
  vertexData.applyToMesh(mesh);
  return mesh;
}

function createGrassMaterial(scene: Scene): PBRMaterial {
  const albedo = new Texture(textureSetFile("grass_medium_01", "grass_medium_01_diff_1k.jpg"), scene);
  const opacity = new Texture(textureSetFile("grass_medium_01", "grass_medium_01_alpha_1k.png"), scene);
  const roughness = new Texture(textureSetFile("grass_medium_01", "grass_medium_01_rough_1k.png"), scene);
  // CLAMP, not the WRAP_ADDRESSMODE + tiling every other PBR material in
  // this project uses (see PbrTextureSet.ts) — this is a fixed-crop
  // atlas sample per card, not a tiled surface; wrapping would bleed in
  // neighboring atlas cells at the crop's own edges.
  for (const tex of [albedo, opacity, roughness]) {
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  }

  const mat = new PBRMaterial("grassCardMat", scene);
  mat.albedoTexture = albedo;
  // A real photo-sourced grass diffuse can read duller/less saturated
  // than expected once it's actually lit in-scene (interacting with
  // ambient/sun balance and the PBR metallic-roughness model) rather
  // than viewed as a flat texture swatch — I can't render this myself to
  // confirm exactly why it reads "not green," so rather than guess at
  // the lighting interaction, this tints albedoColor toward a punchy
  // green directly, which guarantees the visible result regardless of
  // what's causing the texture alone to under-deliver on it.
  mat.albedoColor = new Color3(0.6, 0.76, 0.46); // (nearer the ground's own green: the tufts shone neon out of it — 2026-12-22)
  // The alpha file has no actual alpha channel — verified directly: it's
  // 16-bit grayscale (mode I;16), shape encoded as pixel *brightness*,
  // not real transparency. opacityTexture reads from a texture's alpha
  // channel by default; since this file doesn't have one, the browser
  // synthesizes alpha=255 (fully opaque) everywhere when decoding it,
  // which is exactly why this rendered as solid rectangular plates
  // instead of a grass cutout. getAlphaFromRGB tells the material to
  // read opacity from the texture's RGB/luminance value instead, which
  // is what this file actually encodes the shape in.
  opacity.getAlphaFromRGB = true;
  mat.opacityTexture = opacity;
  // No normal map: the cards use flat up-facing normals (see buildCardMesh).
  mat.metallicTexture = roughness; // same green-channel-roughness convention as PbrTextureSet.ts
  mat.useRoughnessFromMetallicTextureGreen = true;
  mat.metallic = 0;
  mat.backFaceCulling = false;
  // Alpha-test (a hard cutoff), not alpha-blend — blended transparent
  // cards need back-to-front sorting to look right and thousands of
  // instanced grass cards make that impractical; alpha-test has no
  // sorting requirement and is the standard technique for foliage cards.
  mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
  mat.alphaCutOff = 0.45;
  mat.ambientColor = new Color3(1, 1, 1);
  return mat;
}

/**
 * The meadows' own grass (the user's realistic_grass: its strip of blades, a 512×256 cut-out — grass_strip): a low clump of three
 * crossed cards (at 0°, 60° and 120°), each a different stretch of the strip — set close together, a carpet over a field of grass.
 */
function buildStripMesh(scene: Scene, variant: number, name: string): Mesh {
  const height = 1;
  const width = 2.6; // (as the strip's own blades stand: 2½ times as wide as high — see its texture)
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let k = 0; k < 3; k++) {
    const a = (k * Math.PI) / 3 + variant * 0.4;
    const dx = (Math.cos(a) * width) / 2;
    const dz = (Math.sin(a) * width) / 2;
    const u0 = ((variant * 3 + k) * 0.37) % 1; // (a different stretch of the strip on each card: it tiles across)
    const base = positions.length / 3;
    // (Its top leant out a little to one side, the cards fanned: seen from above — as the camera mostly sees it — a clump covers ground,
    // not a thin star.)
    const lx = Math.sin(a) * height * 0.35;
    const lz = -Math.cos(a) * height * 0.35;
    positions.push(-dx, 0, -dz, dx, 0, dz, dx + lx, height, dz + lz, -dx + lx, height, -dz + lz);
    uvs.push(u0, 0, u0 + 1, 0, u0 + 1, 0.89, u0, 0.89);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3, base, base + 2, base + 1, base, base + 3, base + 2);
  }
  const mesh = new Mesh(name, scene);
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.normals = positions.map((_, i) => (i % 3 === 1 ? 1 : 0)); // (straight up — see buildCardMesh)
  data.uvs = uvs;
  data.applyToMesh(mesh);
  return mesh;
}

function createStripMaterial(scene: Scene): PBRMaterial {
  const albedo = new Texture(textureSetFile("grass_strip", "grass_strip_diff_512.png"), scene);
  const opacity = new Texture(textureSetFile("grass_strip", "grass_strip_alpha_512.png"), scene);
  albedo.wrapU = opacity.wrapU = Texture.WRAP_ADDRESSMODE; // (across, the strip tiles)
  albedo.wrapV = opacity.wrapV = Texture.CLAMP_ADDRESSMODE;
  opacity.getAlphaFromRGB = true;
  const mat = new PBRMaterial("grassStripMat", scene);
  mat.albedoTexture = albedo;
  mat.opacityTexture = opacity;
  mat.albedoColor = new Color3(0.5, 0.62, 0.44); // (muted toward the ground's own green: a subtle carpet, not a lawn painted on)
  mat.metallic = 0;
  mat.roughness = 0.9;
  mat.backFaceCulling = false;
  mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
  mat.alphaCutOff = 0.5;
  mat.ambientColor = new Color3(1, 1, 1);
  return mat;
}

/**
 * A wild flower (the user's daffodil pack: its flower and its leaf, in one atlas — flowers): its head, a little nodding, on a stem a
 * hand and a half high, and its two leaves at the foot — about 16 triangles. Two meshes, the same placements: the head (tinted per
 * flower — white, yellow, pink, lilac, blue, red) and the green.
 */
function buildFlowerMeshes(scene: Scene): [Mesh, Mesh] {
  const make = (name: string, positions: number[], uvs: number[]) => {
    const indices: number[] = [];
    for (let q = 0; q < positions.length / 12; q++) {
      const b = q * 4;
      indices.push(b, b + 1, b + 2, b, b + 2, b + 3, b, b + 2, b + 1, b, b + 3, b + 2); // (both faces)
    }
    const mesh = new Mesh(name, scene);
    const data = new VertexData();
    data.positions = positions;
    data.indices = indices;
    data.normals = positions.map((_, i) => (i % 3 === 1 ? 1 : 0));
    data.uvs = uvs;
    data.applyToMesh(mesh);
    return mesh;
  };
  const h = 0.4; // the head's height
  const r = 0.15; // half its width
  const tilt = 0.35; // (nodding a little to one side)
  const dy = Math.sin(tilt) * r;
  const dz = Math.cos(tilt) * r;
  const head = make("flower-head", [-r, h - dy, -dz, r, h - dy, -dz, r, h + dy, dz, -r, h + dy, dz], [0, 0, 0.5, 0, 0.5, 1, 0, 1]);
  // The stem: two thin crossed strips of the leaf's green; the leaves: two of the leaf, leaning out either side from the foot.
  const s = 0.007;
  const stemUv = [0.745, 0.48, 0.755, 0.48, 0.755, 0.52, 0.745, 0.52];
  const leaf = (side: number) => {
    const out = 0.13 * side;
    return [0, 0, -0.03, out, 0.09, -0.03, out, 0.09, 0.03, 0, 0, 0.03];
  };
  const green = make(
    "flower-green",
    [-s, 0, 0, s, 0, 0, s, h, 0, -s, h, 0, 0, 0, -s, 0, 0, s, 0, h, s, 0, h, -s, ...leaf(1), ...leaf(-1)],
    [...stemUv, ...stemUv, 0.5, 0, 1, 0, 1, 1, 0.5, 1, 0.5, 0, 1, 0, 1, 1, 0.5, 1],
  );
  return [head, green];
}

function createFlowerMaterial(scene: Scene): PBRMaterial {
  const albedo = new Texture(textureSetFile("flowers", "flowers_diff_512.png"), scene);
  const opacity = new Texture(textureSetFile("flowers", "flowers_alpha_512.png"), scene);
  albedo.wrapU = albedo.wrapV = opacity.wrapU = opacity.wrapV = Texture.CLAMP_ADDRESSMODE;
  opacity.getAlphaFromRGB = true;
  const mat = new PBRMaterial("flowerMat", scene);
  mat.albedoTexture = albedo;
  mat.opacityTexture = opacity;
  mat.metallic = 0;
  mat.roughness = 0.85;
  mat.backFaceCulling = false;
  mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
  mat.alphaCutOff = 0.5;
  mat.ambientColor = new Color3(1, 1, 1);
  return mat;
}

/** The flowers' colours (each a tint over the white petals), soft rather than bright. */
const FLOWER_COLOURS: [number, number, number][] = [
  [1, 1, 1],
  [1, 0.92, 0.42],
  [1, 0.62, 0.78],
  [0.8, 0.66, 1],
  [0.62, 0.78, 1],
  [1, 0.48, 0.45],
  [1, 0.72, 0.42],
];

/**
 * Grass thinning out toward the edge of where it's drawn (from `from` to `to` metres off the eye), so its edge is never a line: each
 * tuft, whole and at its full size, is there or not — each going at its own distance in that span (a fixed random of its own spot), so
 * coming closer the tufts appear one by one rather than growing up out of the ground. On the GPU: the placed grass itself stays fixed.
 */
class GrassFadePlugin extends MaterialPluginBase {
  constructor(
    material: PBRMaterial,
    private from: number,
    private to: number,
  ) {
    super(material, "GrassFade", 160, { GRASS_FADE: false });
    this._enable(true);
  }
  setRange(from: number, to: number) {
    this.from = from;
    this.to = to;
  }
  prepareDefines(defines: Record<string, unknown>) {
    defines.GRASS_FADE = true;
  }
  getClassName() {
    return "GrassFadePlugin";
  }
  getUniforms() {
    return { ubo: [{ name: "grassFade", size: 2, type: "vec2" }], vertex: `uniform vec2 grassFade;` };
  }
  bindForSubMesh(uniformBuffer: UniformBuffer) {
    uniformBuffer.updateFloat2("grassFade", this.from, this.to);
  }
  getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType === "fragment")
      return {
        CUSTOM_FRAGMENT_DEFINITIONS: `varying float vGrassCut;`,
        CUSTOM_FRAGMENT_MAIN_BEGIN: `if (vGrassCut < 0.0) discard;`,
      };
    if (shaderType !== "vertex") return null;
    return {
      CUSTOM_VERTEX_DEFINITIONS: `varying float vGrassCut;`,
      CUSTOM_VERTEX_UPDATE_WORLDPOS: `
        #ifdef GRASS_FADE
        {
          vec3 rootW = finalWorld[3].xyz;
          float shown = 1.0 - smoothstep(grassFade.x, grassFade.y, distance(rootW.xz, vEyePosition.xz));
          float own = fract(sin(dot(rootW.xz, vec2(12.9898, 78.233))) * 43758.5453);
          vGrassCut = shown - own * 0.98 - 0.01;
          // (Gone: folded to a point, so nothing of it is even rasterised.)
          if (vGrassCut < 0.0) worldPos.xyz = rootW;
        }
        #else
        vGrassCut = 1.0;
        #endif
      `,
    };
  }
}

/** Grass is split into square chunks this many units across, so each chunk can be culled on its own. */
const GRASS_CHUNK_SIZE = 40;
/** Chunks whose center is farther than this from the player aren't drawn at all. */
const GRASS_DRAW_DISTANCE = 85 * QUALITY.grassRange;

interface GrassChunk {
  centerX: number;
  centerZ: number;
  meshes: Mesh[];
  visible: boolean;
}

/** Whether (x, z) lies on a lane of its village's plan, or in one of its fields or gardens. */
export function inVillagePlot(x: number, z: number): boolean {
  const h = hamletAt(x, z, 8);
  if (!h) return false;
  const plan = villagePlan(h);
  if (laneRoomAt(plan, x, z) < 1.2) return true;
  return [...plan.fields, ...plan.gardens].some((g) => Math.hypot(g.x - x, g.z - z) < Math.hypot(g.width, g.depth) / 2);
}

const TWIN_BRIDGE = riverVillageBridge();

/** Whether (x, z) lies on or by any bridge's deck where it comes over the land (nothing grows through stone). */
export function nearBridge(x: number, z: number): boolean {
  const spans = [
    { a: GIANT_BRIDGE.west, b: GIANT_BRIDGE.east, half: GIANT_BRIDGE.halfWidth },
    { a: HEMPFORD_BRIDGE.west, b: HEMPFORD_BRIDGE.east, half: HEMPFORD_BRIDGE.halfWidth },
    ...CITY_BRIDGES.map((c) => ({ a: c.a, b: c.b, half: c.width / 2 })),
    ...(TWIN_BRIDGE ? [{ a: TWIN_BRIDGE.west, b: TWIN_BRIDGE.east, half: TWIN_BRIDGE.halfWidth }] : []),
  ];
  for (const { a, b, half } of spans) {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const t = ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1);
    const k = Math.max(0, Math.min(1, t));
    if (Math.hypot(x - (a.x + dx * k), z - (a.z + dz * k)) < half + 2.5) return true;
  }
  return false;
}

export class GrassBuilder {
  private chunks: GrassChunk[] = [];
  private rangeShare = 1;

  /** Share of the full draw distance (see GameEngine's detail levels). */
  setRange(share: number) {
    this.rangeShare = share;
  }

  /**
   * Builds the grass in chunks: one set of the five tuft-card meshes per
   * GRASS_CHUNK_SIZE square, each thin-instanced with that square's tufts
   * and given real bounds — so off-screen chunks are frustum-culled and
   * distant ones switched off (see update), instead of drawing every tuft
   * in the city every frame (the old single batch had to be forced
   * always-visible, which cost several ms a frame).
   */
  constructor(scene: Scene, spots: { x: number; z: number }[]) {
    const material = createGrassMaterial(scene);
    const templates = ATLAS_VARIANTS.map((v, i) => {
      const mesh = buildCardMesh(scene, v, `grass-card-${i}`);
      mesh.material = material;
      mesh.isPickable = false; // grass shouldn't intercept the crowd's own building raycasts or anything else querying the scene
      mesh.setEnabled(false); // only its per-chunk copies are drawn
      return mesh;
    });

    // Group every tuft by chunk and by card variant. The variant is
    // seeded off the position (not Math.random), so the same spot always
    // gets the same card on reload; five different tuft silhouettes
    // scattered together reads as a real meadow.
    const byChunk = new Map<string, { cx: number; cz: number; matrices: Matrix[][] }>();
    for (const spot of spots) {
      const cx = Math.floor(spot.x / GRASS_CHUNK_SIZE);
      const cz = Math.floor(spot.z / GRASS_CHUNK_SIZE);
      const key = `${cx},${cz}`;
      let chunk = byChunk.get(key);
      if (!chunk) {
        chunk = { cx, cz, matrices: templates.map(() => []) };
        byChunk.set(key, chunk);
      }
      const variantIndex = Math.floor(seedFor(spot.x, spot.z) * templates.length) % templates.length;
      const groundY = sampleDrawnTerrainHeight(spot.x, spot.z);
      const rotSeed = seedFor(spot.x + 4.1, spot.z - 2.7);
      const scaleSeed = seedFor(spot.x - 6.3, spot.z + 8.9);
      const scale = (0.75 + scaleSeed * 0.6) * GRASS_SIZE;
      const rotationY = rotSeed * Math.PI * 2;
      chunk.matrices[variantIndex].push(Matrix.Compose(new Vector3(scale, scale, scale), Quaternion.RotationAxis(Vector3.Up(), rotationY), new Vector3(spot.x, groundY, spot.z)));
    }

    for (const [key, chunk] of byChunk) {
      const meshes: Mesh[] = [];
      chunk.matrices.forEach((matrices, i) => {
        if (matrices.length === 0) return;
        const mesh = templates[i].clone(`grass-${key}-${i}`);
        mesh.setEnabled(true);
        mesh.isPickable = false;
        const flat = new Float32Array(matrices.length * 16);
        matrices.forEach((m, j) => m.copyToArray(flat, j * 16));
        mesh.thinInstanceSetBuffer("matrix", flat, 16, true);
        mesh.thinInstanceRefreshBoundingInfo(); // bounds cover this chunk's tufts, so frustum culling works
        meshes.push(mesh);
      });
      this.chunks.push({
        centerX: (chunk.cx + 0.5) * GRASS_CHUNK_SIZE,
        centerZ: (chunk.cz + 0.5) * GRASS_CHUNK_SIZE,
        meshes,
        visible: true,
      });
    }
  }

  /** Call once per frame: switches off chunks far from the player. */
  update(playerPos: Vector3) {
    for (const chunk of this.chunks) {
      const visible = Math.hypot(chunk.centerX - playerPos.x, chunk.centerZ - playerPos.z) < GRASS_DRAW_DISTANCE * this.rangeShare;
      if (visible === chunk.visible) continue;
      chunk.visible = visible;
      chunk.meshes.forEach((m) => m.setEnabled(visible));
    }
  }

  /**
   * No wind sway yet, unlike VegetationBuilder's trees. That approach
   * (rotate each canopy mesh individually, once per frame) doesn't scale
   * to grass: with potentially tens of thousands of thin instances,
   * there's no per-instance mesh/transform to individually rotate the
   * cheap way trees do it — a real version would need a custom vertex
   * shader reading a shared time uniform, which is a genuinely separate
   * task from getting grass placed and rendering at all. Left as a
   * static field of grass for now rather than a half-implemented sway
   * that wouldn't actually move anything.
   */
  /**
   * Grass clustered around a given list of points (each building's own
   * ground-patch center) rather than grid-scanning an area — "grass only
   * be on the pavement of almost all buildings." keepChance close to but
   * under 1 is what makes this "almost all" rather than literally every
   * single one — some natural variation, not a rule ("except
   * Adelsviertel") applied with no exceptions of its own.
   */
  static generateGrassSpotsAroundPoints(points: { x: number; z: number }[], spotsPerPoint: number, jitterRadius: number, keepChance = 0.88): { x: number; z: number }[] {
    const spots: { x: number; z: number }[] = [];
    points.forEach((p) => {
      if (seedFor(p.x * 7.1, p.z * 6.3) > keepChance) return; // this building's own lawn stays bare
      for (let j = 0; j < spotsPerPoint; j++) {
        const angleSeed = seedFor(p.x * 3.1 + j * 7.7, p.z * 2.9 + j * 11.3);
        const distSeed = seedFor(p.x * 5.3 + j * 13.1, p.z * 4.1 + j * 9.7);
        const angle = angleSeed * Math.PI * 2;
        const dist = distSeed * jitterRadius;
        spots.push({ x: p.x + Math.sin(angle) * dist, z: p.z + Math.cos(angle) * dist });
      }
    });
    return spots;
  }
}
/**
 * How big a tuft is, against the tall grass it used to be: little blades
 * close to the ground now, growing thick together in patches.
 */
const GRASS_SIZE = 0.34;
/** How a meadow layer is laid out: how far apart its tufts sit, how far it's drawn, its tiles' size, and its tufts' size (across, up). */
export interface MeadowLook {
  spacing: number;
  radius: number;
  tile: number;
  size: [number, number];
  /** The meadows' carpet (grass_strip) rather than the tufts. */
  carpet?: boolean;
  /** How thick the tufts stand in a field (0-1) — less where the carpet covers it. */
  fieldShare?: number;
  /** Wild flowers rather than grass. */
  flowers?: boolean;
  /** How thick it grows, against the rule (0-1). */
  density?: number;
  /**
   * One of a near and a far layer of the same grass: the far draws only the share of its clumps whose own seed is under `share` —
   * the very same clumps, where they are, as big — and the near the rest. So what's seen from afar never changes coming closer: the
   * rest only grows in among it.
   */
  tier?: { share: number; far: boolean };
  /** From what share of its reach it shrinks away (default 0.7 — a far layer's own only at its very edge). */
  fadeFrom?: number;
}
/** Round the player: little blades, close together, thick in their patches. */
export const MEADOW_NEAR: MeadowLook = { spacing: 0.62, radius: 34 * QUALITY.grassRange, tile: 8, size: [GRASS_SIZE, GRASS_SIZE], fieldShare: 0.3, tier: { share: 0.3, far: false } };
/**
 * The fields' carpet: low, close-set clumps of the realistic grass over nearly all of a field (thinning and shrinking toward its ragged
 * edge, so a field runs out into the open ground and doesn't stop), round the player — a hand's height, subtle: the ground's own green
 * shows through it.
 */
/**
 * Wild flowers — a great many, in drifts: along the roads' and paths' verges, round the woods' edges and over the green fields,
 * each drift mostly one or two colours. Their sizes vary only a little.
 */
export const MEADOW_FLOWERS: MeadowLook = {
  spacing: 0.5,
  radius: (QUALITY.name === "high" ? 110 : 60) * QUALITY.grassRange,
  tile: 12,
  size: [1, 1],
  flowers: true,
  density: 0, // (gone since 2026-12-22, flat paper stars beside the modelled plants: the user's plant pack is the land's flowers now — see WildsBuilder)
  fadeFrom: 0.93,
};
export const MEADOW_CARPET: MeadowLook = { spacing: 0.8, radius: 34 * QUALITY.grassRange, tile: 8, size: [0.52, 0.19], carpet: true, tier: { share: 0.3, far: false } };
/**
 * The carpet further out: the very same clumps as the near carpet's (a third of them — see MeadowLook.tier), out to a hundred metres
 * and more on a computer, so a field reads as a field from afar and nothing about it changes coming closer. (A phone: a shorter way.)
 */
export const MEADOW_CARPET_FAR: MeadowLook = {
  ...MEADOW_CARPET,
  radius: (QUALITY.name === "high" ? 120 : 55) * QUALITY.grassRange,
  tile: 16,
  tier: { share: 0.3, far: true },
  fadeFrom: 0.92,
};
/**
 * Out to where the trees are drawn: the same patches (the same spots of
 * ground), as broad low clumps a few strides apart — so grass doesn't start
 * at arm's length but lies across the land as far as the woods do, at a
 * fraction of what that many little blades would cost.
 */
export const MEADOW_FAR: MeadowLook = { ...MEADOW_NEAR, radius: (QUALITY.name === "high" ? 150 : 70) * QUALITY.grassRange, tile: 16, tier: { share: 0.3, far: true }, fadeFrom: 0.92 };
/** The capital's greener country: its meadows widen from here (m from its middle) in toward the walls' edge. */
const CAPITAL_GREEN_TO = 600; // (was 760, before the land was drawn in closer)
const CAPITAL_GREEN_FROM = 330;
/** Tiles further than this are forgotten (and worked out again if the player comes back). */
const MEADOW_FORGET_RADIUS_SHARE = 1.6;
/** Milliseconds per frame spent working out new tiles — the rest waits for the next frame, so walking never stutters. */
const MEADOW_BUDGET_MS = 2;

/** One tile's tufts: per card variant, their instance matrices and colours (the field's shade of green, gold or deep green). */
type MeadowTile = { m: Float32Array; c: Float32Array }[];

/**
 * Grass across the wilds outside the walls. That's far too much ground to
 * place every tuft up front, so only the tufts around the player exist:
 * they sit on a fixed world grid (same spots every time — nothing shifts
 * as you walk). The ground is split into tiles; each tile's tufts are
 * worked out once — a few tiles per frame, within a small time budget —
 * and kept, so moving only swaps which tiles are drawn (a quick copy)
 * instead of recomputing thousands of tufts in one frame. It grows in the
 * woods and in a few ragged wild patches out in the open — none on steep
 * slopes, high ground or inside `innerRadius` (the city).
 */
export class MeadowGrass {
  private meshes: Mesh[];
  private tiles = new Map<string, MeadowTile>();
  /** Per variant: the instance buffers, matrices and colours (grown as needed). */
  private buffers: Float32Array[];
  private colours: Float32Array[];
  private shownKey = "";
  private lastShown = 0;
  /** The tile the player was on at the last check, and whether tiles were still being worked out — nothing to do otherwise. */
  private lastTile = "";
  private pending = false;
  private radius: number;
  private readonly fullRadius: number;
  private readonly spacing: number;
  private readonly tile: number;
  /** Tuft size: across and up (the far clumps are broad and low — a patch of small grass seen from afar, not giant blades). */
  private readonly size: [number, number];
  private readonly carpet: boolean;
  private readonly flowers: boolean;
  private readonly density: number;
  private readonly tier: { share: number; far: boolean } | null;
  private readonly fadeFrom: number;
  private readonly fieldShare: number;
  private fade: GrassFadePlugin;

  /** Share of the full meadow radius (see GameEngine's detail levels). */
  setRange(share: number) {
    const r = this.fullRadius * share;
    if (r === this.radius) return;
    this.radius = r;
    this.fade.setRange(r * this.fadeFrom, r * 0.97);
    this.lastTile = ""; // re-check which tiles are wanted
  }

  /** Not drawn at all: the real blades (GrassBlades) has taken its place. */
  private off = false;
  switchOff() {
    this.off = true;
  }

  /** Every tile around the player is worked out and shown (the loading screen waits for this). */
  isSettled(): boolean {
    if (this.off) return true;
    return this.shownKey === "none" || (this.lastTile !== "" && !this.pending); // "none": in the city, no meadow in reach
  }

  constructor(
    scene: Scene,
    private innerRadius: number,
    private maxHeight = 60,
    look: MeadowLook = MEADOW_NEAR,
  ) {
    this.fullRadius = this.radius = look.radius;
    this.spacing = look.spacing;
    this.tile = look.tile;
    this.size = look.size;
    this.carpet = !!look.carpet;
    this.flowers = !!look.flowers;
    this.density = look.density ?? 1;
    this.tier = look.tier ?? null;
    this.fadeFrom = look.fadeFrom ?? 0.7;
    this.fieldShare = look.fieldShare ?? 0.9;
    const material = this.flowers ? createFlowerMaterial(scene) : this.carpet ? createStripMaterial(scene) : createGrassMaterial(scene);
    this.fade = new GrassFadePlugin(material, this.radius * this.fadeFrom, this.radius * 0.97);
    const cards = this.flowers ? buildFlowerMeshes(scene) : this.carpet ? [0, 1, 2] : ATLAS_VARIANTS;
    this.meshes = cards.map((v, i) => {
      const mesh = v instanceof Mesh ? v : typeof v === "number" ? buildStripMesh(scene, v, `meadow-carpet-${i}`) : buildCardMesh(scene, v, `meadow-grass-${i}`);
      mesh.material = material;
      mesh.isPickable = false;
      mesh.alwaysSelectAsActiveMesh = true; // the instances always surround the player
      mesh.setEnabled(false);
      return mesh;
    });
    this.buffers = this.meshes.map(() => new Float32Array(0));
    this.colours = this.meshes.map(() => new Float32Array(0));
  }

  /** Call once per frame — `budgetMs`: how long it may spend working out new tiles this frame. */
  update(playerPos: Vector3, budgetMs = MEADOW_BUDGET_MS) {
    if (this.off) return;
    const px = playerPos.x;
    const pz = playerPos.z;
    // Deep inside the city there's no meadow in reach.
    if (Math.hypot(px, pz) + this.radius < this.innerRadius) {
      if (this.shownKey !== "none") {
        this.shownKey = "none";
        this.lastTile = "";
        this.meshes.forEach((mesh) => mesh.setEnabled(false));
      }
      return;
    }
    const playerTile = `${Math.floor(px / this.tile)},${Math.floor(pz / this.tile)}`;
    if (playerTile === this.lastTile && !this.pending) return;
    this.lastTile = playerTile;
    const wanted: string[] = [];
    const minI = Math.floor((px - this.radius) / this.tile);
    const maxI = Math.floor((px + this.radius) / this.tile);
    const minJ = Math.floor((pz - this.radius) / this.tile);
    const maxJ = Math.floor((pz + this.radius) / this.tile);
    const started = performance.now();
    let pending = false;
    // Nearest first: what's still to work out comes in from the edge of what's drawn, never right beside the player.
    const cells: { i: number; j: number; d: number }[] = [];
    for (let i = minI; i <= maxI; i++) {
      for (let j = minJ; j <= maxJ; j++) {
        const d = Math.hypot((i + 0.5) * this.tile - px, (j + 0.5) * this.tile - pz);
        if (d <= this.radius) cells.push({ i, j, d });
      }
    }
    cells.sort((a, b) => a.d - b.d);
    for (const { i, j } of cells) {
      const key = `${i},${j}`;
      if (!this.tiles.has(key)) {
        if (performance.now() - started > budgetMs) {
          pending = true;
          continue;
        }
        this.tiles.set(key, this.buildTile(i, j));
      }
      wanted.push(key);
    }
    const shownKey = [...wanted].sort().join("|"); // (the same set of tiles, however it was come to: no redraw)
    // (While tiles are still being worked out, the whole buffer's copied and sent again at most every 200 ms, not as each one's done.)
    const now = performance.now();
    if (shownKey !== this.shownKey && (!pending || now - this.lastShown > 200)) {
      this.lastShown = now;
      this.shownKey = shownKey;
      this.show(wanted, px, pz);
    }
    this.pending = pending;
    if (!pending) this.forgetFar(px, pz);
  }

  /** Draws exactly these tiles: their tufts copied into each variant's instance buffer. */
  private show(keys: string[], px: number, pz: number) {
    this.meshes.forEach((mesh, v) => {
      let total = 0;
      for (const key of keys) total += this.tiles.get(key)![v].m.length;
      if (total === 0) {
        mesh.setEnabled(false);
        return;
      }
      let buffer = this.buffers[v];
      let colours = this.colours[v];
      const grow = total > buffer.length;
      if (grow) {
        buffer = this.buffers[v] = new Float32Array(Math.ceil(total * 1.5));
        colours = this.colours[v] = new Float32Array(buffer.length / 4);
      }
      let at = 0;
      for (const key of keys) {
        const part = this.tiles.get(key)![v];
        buffer.set(part.m, at);
        colours.set(part.c, at / 4);
        at += part.m.length;
      }
      if (grow) {
        mesh.thinInstanceSetBuffer("matrix", buffer, 16, false);
        mesh.thinInstanceSetBuffer("color", colours, 4, false);
      }
      mesh.thinInstanceCount = total / 16;
      if (!grow) {
        mesh.thinInstanceBufferUpdated("matrix");
        mesh.thinInstanceBufferUpdated("color");
      }
      // Bounds around the tufts, not the card at the origin — the lights a
      // mesh gets are picked by where it is, and the origin is the plaza.
      mesh.setBoundingInfo(new BoundingInfo(new Vector3(px - this.radius, -50, pz - this.radius), new Vector3(px + this.radius, 150, pz + this.radius)));
      mesh.setEnabled(true);
    });
  }

  private forgetFar(px: number, pz: number) {
    for (const key of this.tiles.keys()) {
      const [i, j] = key.split(",").map(Number);
      if (Math.hypot((i + 0.5) * this.tile - px, (j + 0.5) * this.tile - pz) > this.radius * MEADOW_FORGET_RADIUS_SHARE) this.tiles.delete(key);
    }
  }

  /** Works out one tile's tufts. */
  private buildTile(ti: number, tj: number): MeadowTile {
    const matrices: number[][] = this.meshes.map(() => []);
    const colours: number[][] = this.meshes.map(() => []);
    const tmp = new Matrix();
    const scaleV = new Vector3();
    const posV = new Vector3();
    const minI = Math.ceil((ti * this.tile) / this.spacing);
    const maxI = Math.ceil(((ti + 1) * this.tile) / this.spacing) - 1;
    const minJ = Math.ceil((tj * this.tile) / this.spacing);
    const maxJ = Math.ceil(((tj + 1) * this.tile) / this.spacing) - 1;
    for (let i = minI; i <= maxI; i++) {
      for (let j = minJ; j <= maxJ; j++) {
        // Jittered well past its own cell (and the cells kept or dropped by noise below), so from above there's no grid to see.
        const x = (i + seedFor(i * 1.3, j * 7.9) * 2 - 0.5) * this.spacing;
        const z = (j + seedFor(i * 5.1, j * 2.3) * 2 - 0.5) * this.spacing;
        // (A phone keeps only a share of them — see QUALITY.groundClutter.)
        if (QUALITY.groundClutter < 1 && seedFor(x * 2.9 + 7.1, z * 4.3 - 1.7) > QUALITY.groundClutter) continue;
        // Near or far (see MeadowLook.tier): which of the two layers draws this clump — by its own seed, so always the same one.
        if (this.tier && seedFor(x * 5.7 + 1.3, z * 3.1 - 2.9) < this.tier.share !== this.tier.far) continue;
        const fromCentre = Math.hypot(x, z);
        if (fromCentre < this.innerRadius) continue;
        // (The flowers are all but gone — see MEADOW_FLOWERS.density — and their chance below is never more than density × 2.7: a clump that
        // couldn't make it whatever the land is like is let go before any of the land's asked. The same flowers, a fraction of the work.)
        if (this.flowers && seedFor(x * 3.7, z * 9.1) > this.density * 2.7) continue;
        // Grass grows in fields — broad stretches of it a hundred metres and more across, ragged-edged and thick inside, with open
        // ground between them (a stray tuft here and there) — and in the woods, in patches under the trees. (About as many tufts in
        // all as the scattered patches it was before: measured over the land.)
        const meadow = fbm(x * 0.025 + 13, z * 0.025 - 7, 3);
        const ragged = fbm(x * 0.35 - 21, z * 0.35 + 5, 2);
        const inWoods = forestDensity(x, z);
        const field = meadowField(x, z) + (ragged - 0.5) * 0.05;
        const nearCapital = smoothstep(CAPITAL_GREEN_TO, CAPITAL_GREEN_FROM, fromCentre);
        // How green the country is here — the thick grass is the woods' and the green country's (the deep-green end of the land's
        // patchwork, and round the capital), not everywhere: out on the plain and the golden fields, only a little.
        const green = Math.max(smoothstep(0.6, 0.45, meadowHue(x, z)), nearCapital, Math.min(1, inWoods * 3));
        // The carpet: nearly all of a field (and the capital's greener country), fading out over a broad band at its edge — thinner
        // and lower there — only in the green country.
        let edge = smoothstep(0.6, 0.68, field);
        if (nearCapital > 0) edge = Math.max(edge, nearCapital * smoothstep(0.47, 0.56, field));
        let keep: number;
        if (this.flowers) {
          // In drifts (a few metres across, here and there), thickest along the verges of the roads and paths, round the woods' edges
          // and over the green.
          const drift = smoothstep(0.53, 0.62, fbm(x * 0.09 - 3.7, z * 0.09 + 8.2, 2) + (ragged - 0.5) * 0.12);
          const road = distanceToRoad(x, z);
          const trail = distanceToTrail(x, z);
          const verge = Math.max(
            road < 30 ? smoothstep(ROAD_HALF_WIDTH + 1.2, ROAD_HALF_WIDTH + 3, road) * smoothstep(16, 6, road) : 0,
            trail < 12 ? smoothstep(1.2, 2.2, trail) * smoothstep(7, 3, trail) : 0,
          );
          const woodsEdge = inWoods > 0.04 && inWoods < 0.5 ? 1 - Math.abs(inWoods - 0.22) / 0.28 : 0;
          const where = Math.max(verge, woodsEdge * 0.85, edge * 0.6, 0.18);
          // (Thick in the tall grass, hardly any on the short bare ground.)
          keep = drift * where * this.density * (0.1 + 2.6 * smoothstep(0.3, 0.6, furAt(x, z)));
        } else if (this.carpet) keep = edge * 0.95 * green;
        else {
          // The tufts: through the fields (thinner where the carpet covers them), and out in the open in small, close patches — a few
          // dozen tufts together here and there, not one alone every few metres.
          keep = smoothstep(0.64, 0.665, field) * this.fieldShare * green;
          if (nearCapital > 0) keep = Math.max(keep, nearCapital * smoothstep(0.5, 0.56, field) * this.fieldShare * 0.95);
          const clump = fbm(x * 0.11 + 5.3, z * 0.11 - 9.1, 2) + (ragged - 0.5) * 0.08;
          keep = Math.max(keep, smoothstep(0.68, 0.71, clump) * 0.6 * Math.max(green, 0.3));
        }
        // (A phone's cards as a computer's blades: only in the green stretches.)
        if (!this.flowers) keep *= 0.1 + 0.9 * smoothstep(0.2, 0.55, furAt(x, z));
        if (inWoods > 0 && !this.carpet && !this.flowers) {
          const blotch = fbm(x * 0.085 + 31, z * 0.085 - 17, 3) + (ragged - 0.5) * 0.16;
          keep = Math.max(keep, inWoods * smoothstep(0.53, 0.59, blotch) * 0.92);
        }
        // Under snow, no grass; in the dry heat, less of it.
        const { climate, weight } = climateAt(x, z);
        if (climate === "snow") keep *= 1 - smoothstep(0.15, 0.45, weight);
        else if (climate === "dry") keep *= 1 - weight * 0.45;
        if (seedFor(x * 3.7, z * 9.1) > keep) continue;
        // (The places it never grows, asked only of the tufts the fields kept — most never get this far: the same tufts, less asked.)
        // Not in the water, nor over Splifford's lanes and square (its yards stay mown).
        // Nor over a town's streets and squares (the other towns keep their own gardens).
        if (
          isWater(x, z, 1) ||
          Math.hypot(x - SPLIFFORD_CENTER.x, z - SPLIFFORD_CENTER.z) < 50 ||
          // (Clear of the stones right out to their ragged edge, a blade's lean beyond it: nothing grows through a road.)
          distanceToRoad(x, z) < ROAD_HALF_WIDTH + 2.4 ||
          distanceToTrail(x, z) < 2 ||
          distanceToHamletLane(x, z) < HAMLET_LANE_HALF_WIDTH + 2 ||
          nearBridge(x, z) ||
          ruralHomeAt(x, z, 9) !== null ||
          inVillagePlot(x, z) ||
          inHashenza(x, z) ||
          Math.hypot(x - MAINLAND_PLAZA.x, z - MAINLAND_PLAZA.z) < MAINLAND_PLAZA.radius + 3 ||
          townAt(x, z, -10) ||
          hamletAt(x, z, -6) ||
          inBattleArea(x, z, 2) ||
          inLostRuins(x, z, 45)
        )
          continue;
        // Nor on the way up the Sleeping Giant.
        const way = giantWayAt(x, z);
        if (way && way.d < 6) continue;
        // Not on the beach, nor in the sea.
        if (fromCentre > coastAt(x, z) - 10) continue;
        const h = sampleTerrainHeight(x, z);
        if (h > this.maxHeight || h < LAKE_LEVEL + 0.15) continue;
        const slope = Math.abs(sampleTerrainHeight(x + 1, z) - h) + Math.abs(sampleTerrainHeight(x, z + 1) - h);
        if (slope > 0.9) continue;
        // Only on soil: not where the ground's mud, rock or sand.
        const [mud, rock, sand] = groundLayersAt(x, z, h);
        if (mud > 0.55 || rock > 0.45 || sand > 0.3) continue;
        // On the ground as it's drawn — the smooth height runs above the mesh's big triangles over a crest (grass floated there).
        const y = sampleDrawnTerrainHeight(x, z);
        if (this.flowers) {
          // Their sizes near enough one another (a tenth or so either way); each drift its colour (now and then another among it).
          const size = 0.88 + seedFor(x - 6.3, z + 8.9) * 0.24;
          scaleV.set(size, size, size);
          posV.set(x, y - 0.01, z);
          Matrix.ComposeToRef(scaleV, Quaternion.RotationAxis(Vector3.Up(), seedFor(x + 4.1, z - 2.7) * Math.PI * 2), posV, tmp);
          const pick = seedFor(Math.floor(x / 9) * 3.1, Math.floor(z / 9) * 7.3) * FLOWER_COLOURS.length;
          const colour = FLOWER_COLOURS[Math.floor(seedFor(x * 2.3, z * 1.9) < 0.18 ? seedFor(x, z * 3.3) * FLOWER_COLOURS.length : pick) % FLOWER_COLOURS.length];
          const lit = 0.9 + seedFor(x * 1.7, z * 2.9) * 0.2;
          for (let v = 0; v < 2; v++) {
            for (let k = 0; k < 16; k++) matrices[v].push(tmp.m[k]);
            if (v === 0) colours[0].push(colour[0] * lit, colour[1] * lit, colour[2] * lit, 1);
            else colours[1].push(0.78 * lit, 0.9 * lit, 0.72 * lit, 1);
          }
          continue;
        }
        const variant = Math.floor(seedFor(x, z) * this.meshes.length) % this.meshes.length;
        const scale = (0.8 + seedFor(x - 6.3, z + 8.9) * 0.6) * (0.85 + meadow * 0.4) * (this.carpet ? 0.45 + 0.55 * edge : 1);
        scaleV.set(scale * this.size[0], scale * this.size[1], scale * this.size[0]);
        posV.set(x, y - 0.02, z);
        Matrix.ComposeToRef(scaleV, Quaternion.RotationAxis(Vector3.Up(), seedFor(x + 4.1, z - 2.7) * Math.PI * 2), posV, tmp);
        const out = matrices[variant];
        for (let k = 0; k < 16; k++) out.push(tmp.m[k]);
        // Its field's shade: deep green, plain or golden (meadowHue — the ground under it is tinted to match), each tuft a little
        // lighter or darker than the next.
        const hue = meadowHue(x, z);
        const deep = smoothstep(0.5, 0.36, hue);
        const gold = smoothstep(0.52, 0.66, hue);
        const lit = 0.88 + seedFor(x * 1.7, z * 2.9) * 0.24;
        const g = this.carpet ? 0.45 : 1; // (the carpet only a hint of the field's gold — it's the green over the ground)
        colours[variant].push((1 - 0.22 * deep + 0.1 * gold * g) * lit, (1 - 0.02 * deep + 0.02 * gold * g) * lit, (1 - 0.22 * deep - 0.16 * gold * g) * lit, 1);
      }
    }
    return matrices.map((m, v) => ({ m: new Float32Array(m), c: new Float32Array(colours[v]) }));
  }
}
