// src/babylon/world/GrassBlades.ts
// The grass: real blades, each a thin curved strip standing up out of the land, dark at the root and paler at the tip, gathered in loose tufts and stirred a little by the wind
// (after the Grassworks demo the user showed). Seen from low down, as the player sees it, nothing else holds up. Drawn by the patch of land round the player, in three levels
// of detail: full curved blades close to, fewer and plainer further off, and out at the edge single slivers, thinning away blade by blade so there's no line where they stop.
// A patch's blades come in a fixed order, so a further level is simply the first few of the same blades. Computers only: a phone keeps the grass cards.

import { BoundingInfo, Color3, MaterialPluginBase, Mesh, PBRMaterial, type Scene, type UniformBuffer, Vector3, VertexData } from "@babylonjs/core";
import {
  HAMLET_LANE_HALF_WIDTH,
  ROAD_HALF_WIDTH,
  SPLIFFORD_CENTER,
  climateAt,
  TOWN_SITES,
  distanceToHamletLane,
  distanceToRoad,
  hamletAt,
  inBattleArea,
  inLostRuins,
  isWater,
  townAt,
} from "../../content/world/geography";
import { MAINLAND_PLAZA, inHashenza } from "../../content/world/hashenza";
import { giantWayAt } from "../../content/world/giant";
import { distanceToTrail } from "../../content/world/trails";
import { villagePlan } from "../../content/cities/towns/villageLayouts";
import type { BuildingPlacement } from "../../types";
import { LAKE_LEVEL, coastAt, fbm, furAt, groundLayersAt, meadowField, meadowHue, sampleDrawnTerrainHeight, sampleTerrainHeight, smoothstep } from "./TerrainBuilder";
import { inVillagePlot, nearBridge } from "./GrassBuilder";
import { pavedRoom } from "./pavedGround";
import { inKushtarHouse, kushtarQuarter, plazaDepth } from "../../content/cities/kushtar/plan";
import { WALL_RADIUS } from "../../content/cities/kushtar/streets";

/** A patch's land being worked out, row by row. */
interface Survey {
  cx: number;
  cz: number;
  near: BuildingPlacement[];
  ground: Float32Array;
  row: number;
  any: boolean;
}

const INSTANCE = "grassInst";
const SIDE = "grassSide";
/** A patch's side (m), and how far apart the points are where its ground and growth are worked out. */
const PATCH = 16;
const STEP = 4 / 3;
/** How far round the player it grows (m). */
const REACH = 64;
/** How far past its reach (m) a patch's land is worked out ahead of time, so a patch coming into reach only has its blades to plant (2026-11-29: the grass was showing up just in front of the player). */
const PRELOAD = 28;
/** Tufts to the square metre close to, and how far (m) that holds before it starts to thin. Tufts with open ground between them (the user's picture), each a bunch of the engine's curved blades: far fewer blades, and far fewer pixels, than a carpet. */
const DENSITY = 1.68; // (1.4 till 2026-11-29: the user, 20 % more blades)
const THIN_FROM = 8;
/** The levels of detail: out to `to` m from the player, this many tufts a square metre at most, of this many blades with this many segments each. */
const LEVELS = [
  { to: 17, density: DENSITY, blades: 11, segments: 2 },
  { to: 36, density: 1.08, blades: 7, segments: 1 },
  { to: Infinity, density: 0.36, blades: 3, segments: 1 },
];
/** Short lone blades in among the tufts, close to only: the fine grain of the engine's grass over the ground (to the square metre). */
const FLOOR_DENSITY = 9.6;
/** How far (m) the player goes before the patches round him are looked at again: little enough that a patch has its closer blades before he reaches them. */
const RECHECK = 2;
/** The blades' height against what it was (2026-11-29, the user: all a bit smaller). */
const BLADE_HEIGHT = 0.82;

class GrassBladePlugin extends MaterialPluginBase {
  fadeFrom = REACH * 0.5;
  fadeTo = REACH * 0.98;
  /** Blades to the square metre close to, at the setting in use: fewer shown of the same blades, with nothing to build again. */
  density = DENSITY;
  /** Where the player is: what the grass reckons its distance from (not the eye, which swings round as the camera turns). */
  centreX = 0;
  centreZ = 0;
  constructor(material: PBRMaterial) {
    super(material, "GrassBlade", 170, { GRASS_BLADE: false });
    this._enable(true);
  }
  prepareDefines(defines: Record<string, unknown>) {
    defines.GRASS_BLADE = true;
  }
  getClassName() {
    return "GrassBladePlugin";
  }
  getAttributes(attributes: string[]) {
    attributes.push(INSTANCE, SIDE);
  }
  getUniforms() {
    return {
      ubo: [
        { name: "grassBlade", size: 4, type: "vec4" },
        { name: "grassCentre", size: 2, type: "vec2" },
      ],
      vertex: `uniform vec4 grassBlade; uniform vec2 grassCentre;`,
    };
  }
  bindForSubMesh(uniformBuffer: UniformBuffer) {
    uniformBuffer.updateFloat4("grassBlade", performance.now() * 0.001, this.density, this.fadeFrom, this.fadeTo);
    uniformBuffer.updateFloat2("grassCentre", this.centreX, this.centreZ);
  }
  getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType === "vertex") {
      return {
        CUSTOM_VERTEX_DEFINITIONS: `attribute vec4 ${INSTANCE}; attribute float ${SIDE}; varying vec4 vGrassLook; varying float vGrassFar;`,
        CUSTOM_VERTEX_UPDATE_WORLDPOS: `
          {
            vec3 root = finalWorld[3].xyz;
            float up = positionUpdated.y;
            float seen = distance(root.xz, grassCentre);
            // Fewer the further off: each blade has its place in the patch's order, and shows only while the field's thick enough to reach it.
            // (Thinned enough by where each patch changes its level that the same blades show either side of the change: a sudden step in how many, most of them the short dark ones, read as a patch flashing dark as he ran.)
            float wanted = grassBlade.y / (1.0 + pow(max(0.0, seen - ${THIN_FROM}.0) / 9.0, 2.0)) + 0.12;
            wanted *= 1.0 - smoothstep(grassBlade.z, grassBlade.w, seen);
            if (${INSTANCE}.a > wanted) {
              worldPos.xyz = root;
            } else {
              // A slow swell of wind crossing the field, and a small flutter on it — only close to: further off it would only be a shimmer.
              float t = grassBlade.x;
              float still = 1.0 - smoothstep(12.0, 30.0, seen);
              float swell = sin(root.x * 0.16 + root.z * 0.09 + t * 0.85) * 0.5 + 0.5;
              swell *= sin(root.x * 0.05 - root.z * 0.11 + t * 0.37) * 0.5 + 0.5;
              float flutter = sin(root.x * 2.3 + t * 2.1) * sin(root.z * 1.9 + t * 1.7);
              float bend = up * up * still;
              worldPos.x += (0.04 + swell * 0.11 + flutter * 0.025) * bend;
              worldPos.z += (0.02 + swell * 0.055 - flutter * 0.025) * bend;
              // Wider further off, so a blade never goes thinner than a pixel or two (thinner, they flicker).
              worldPos.xyz += finalWorld[0].xyz * ${SIDE} * max(0.0, seen * 0.055 - 0.3);
            }
            vGrassLook = vec4(${INSTANCE}.rgb, up);
            vGrassFar = seen;
          }
        `,
      };
    }
    if (shaderType !== "fragment") return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `varying vec4 vGrassLook; varying float vGrassFar;`,
      // (A blade this thin, multisampled, can read its values from outside itself; a pixel gone invalid would be spread by the bloom into a dark block for a frame.)
      CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: `
        if (!(finalColor.r >= 0.0 && finalColor.g >= 0.0 && finalColor.b >= 0.0 && finalColor.a >= 0.0)) discard;
      `,
      CUSTOM_FRAGMENT_UPDATE_ALBEDO: `
        {
          float up = vGrassLook.a;
          // (Darker since 2026-11-29 — the corrupted land: a drier, deeper green.)
          vec3 c = mix(vec3(0.009, 0.02, 0.006), vec3(0.068, 0.098, 0.034), smoothstep(0.0, 0.7, up));
          c = mix(c, vec3(0.15, 0.158, 0.075), smoothstep(0.66, 1.0, up) * 0.5);
          c *= vGrassLook.rgb;
          // Further off, closer to one even shade: less to flicker as the view moves, and nearer the ground's own green where they run out.
          c = mix(c, vec3(0.045, 0.085, 0.022), smoothstep(24.0, 80.0, vGrassFar) * 0.7);
          surfaceAlbedo = c;
        }
      `,
    };
  }
}

/** A bunch of blades in a unit round and a unit tall, each its own height, leaning out from the middle and narrowing to a point; and how far along its width each corner lies. */
function tuftShape(blades: number, segments: number): { data: VertexData; side: number[] } {
  const rand = randomFrom(blades * 7919 + segments);
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const side: number[] = [];
  const WIDTH = 0.085;
  for (let b = 0; b < blades; b++) {
    const a = ((b + rand() * 0.8) / blades) * Math.PI * 2;
    const from = Math.sqrt(rand()) * (blades === 1 ? 0 : 0.42);
    const lean = blades === 1 ? 0.4 : 0.35 + rand() * 0.55;
    const tall = blades === 1 ? 1 : 0.62 + rand() * 0.38;
    const dx = Math.sin(a);
    const dz = Math.cos(a);
    const base = positions.length / 3;
    const half = (blades === 1 ? 0.5 : WIDTH) * (0.8 + rand() * 0.4);
    for (let i = 0; i < segments; i++) {
      const t = i / segments;
      const w = half * (1 - t * t);
      const out = from + lean * t * t;
      positions.push(dx * out - dz * w, t * tall, dz * out + dx * w, dx * out + dz * w, t * tall, dz * out - dx * w);
      normals.push(dx * 0.3, 1, dz * 0.3, dx * 0.3, 1, dz * 0.3);
      side.push(-w, w);
    }
    positions.push(dx * (from + lean), tall, dz * (from + lean));
    normals.push(dx * 0.3, 1, dz * 0.3);
    side.push(0);
    for (let i = 0; i < segments - 1; i++) {
      const q = base + i * 2;
      indices.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
    }
    const last = base + (segments - 1) * 2;
    indices.push(last, last + 1, last + 2);
  }
  const data = new VertexData();
  data.positions = positions;
  data.normals = normals;
  data.indices = indices;
  return { data, side };
}

/** The same numbers every time for a patch: a blade's a blade, whichever level it's drawn at. */
function randomFrom(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Patch {
  /** Its tufts, and close to its fine blades. */
  meshes: Mesh[];
  level: number;
  /** The land and the growth over it, worked out once: height, growth and colour at each point. */
  ground: Float32Array | null;
  bare: boolean;
}

const GANJAGRAD = TOWN_SITES.find((t) => t.id === "ganjagrad")!.center;
const BLAZINGTON = TOWN_SITES.find((t) => t.id === "blazington")!.center;
/** How much the grass at (x, z) takes on its country's look, each 0..1: the capital's lush green, Ganjagrad's frost, Blazington's broad leaves. */
function grassRegion(x: number, z: number): { lush: number; frost: number; leafy: number } {
  return {
    // (Not in the capital's farmers' quarter: its grass drier, with ginger seed-heads through it, as the country's.)
    lush: (1 - smoothstep(380, 780, Math.hypot(x, z))) * (Math.hypot(x, z) < 250 && kushtarQuarter(x, z) === "farm" ? 0.2 : 1),
    frost: 1 - smoothstep(170, 480, Math.hypot(x - GANJAGRAD.x, z - GANJAGRAD.z)),
    leafy: 1 - smoothstep(170, 480, Math.hypot(x - BLAZINGTON.x, z - BLAZINGTON.z)),
  };
}

export class GrassBlades {
  private material: PBRMaterial;
  private plugin: GrassBladePlugin;
  private shapes: { data: VertexData; side: number[] }[];
  private floorShape: { data: VertexData; side: number[] };
  private patches = new Map<string, Patch>();
  private wanted: { key: string; x: number; z: number; d: number; level: number }[] = [];
  /** Patches whose land is part worked out (see surveyRow). */
  private surveys = new Map<string, Survey>();
  private lastCell = "";
  private reach = REACH;
  private fullReach = REACH;
  private off = false;

  constructor(
    private scene: Scene,
    private buildings: BuildingPlacement[],
    /** Told of each new patch at once (see plant). */
    private onPlanted: (mesh: Mesh) => void = () => {},
  ) {
    const m = new PBRMaterial("grass-blades", scene);
    m.metallic = 0;
    m.roughness = 0.75;
    m.albedoColor = Color3.White();
    m.backFaceCulling = false;
    m.specularIntensity = 0.2;
    this.material = m;
    this.plugin = new GrassBladePlugin(m);
    this.shapes = LEVELS.map((l) => tuftShape(l.blades, l.segments));
    this.floorShape = tuftShape(1, 1);
  }

  /** Share of its full reach (see GameEngine's detail levels). */
  setRange(share: number) {
    // (The player's "no grass": none at all.)
    this.off = share <= 0;
    if (this.off) {
      for (const p of this.patches.values()) for (const m of p.meshes) m.dispose();
      this.patches.clear();
      this.surveys.clear();
      this.wanted.length = 0;
    }
    this.reach = this.fullReach * Math.max(0.4, Math.min(1, share));
    this.plugin.fadeFrom = this.reach * 0.5;
    this.plugin.fadeTo = this.reach * 0.98;
    // (The lower settings thin the field as well as drawing it less far: most of what grass costs is the pixels of the blades close to.)
    this.plugin.density = DENSITY * Math.min(1, 0.45 + 0.55 * Math.max(0, share));
    this.lastCell = "";
  }

  /** How much grows at (x, z), 0..1: nothing on what's paved or built, under water, sand, rock or snow. */
  private growth(x: number, z: number, near: BuildingPlacement[]): number {
    // (Only in the land's green stretches and woods: see furAt.)
    // (And all over the big open fields: they're grass country, the user's "way more grass".)
    const fromCentre = Math.hypot(x, z);
    // (In the capital too, as in a village: in its yards and along its walls, wherever it isn't paved, built on or worn to mud.)
    const inCity = fromCentre < WALL_RADIUS - 5;
    const fur = inCity ? 0.62 : Math.max(smoothstep(0.18, 0.55, furAt(x, z)), 0.85 * smoothstep(0.56, 0.7, meadowField(x, z)));
    if (fur <= 0) return 0;
    if (isWater(x, z, 0.4)) return 0;
    if (inCity) {
      if (plazaDepth(x, z) > -1.2 || inKushtarHouse(x, z, 0.5)) return 0;
    } else if (fromCentre < 255 || fromCentre > coastAt(x, z) - 1) return 0;
    if (Math.hypot(x - SPLIFFORD_CENTER.x, z - SPLIFFORD_CENTER.z) < 44) return 0;
    if (townAt(x, z, -6) || inBattleArea(x, z, 2) || inLostRuins(x, z, 45) || inHashenza(x, z)) return 0;
    if (Math.hypot(x - MAINLAND_PLAZA.x, z - MAINLAND_PLAZA.z) < MAINLAND_PLAZA.radius + 2 || nearBridge(x, z)) return 0;
    const way = giantWayAt(x, z);
    if (way && way.d < 6.5) return 0;
    const h = sampleTerrainHeight(x, z);
    if (h < LAKE_LEVEL + 0.08) return 0;
    // (Each edge a long fade — the blades getting fewer and lower — not a line.)
    let g = smoothstep(ROAD_HALF_WIDTH + 1.6, ROAD_HALF_WIDTH + 6.5, distanceToRoad(x, z)); // (the blades lean: kept well off the stones' faded edge)
    if (inCity) g *= (0.45 + 0.55 * smoothstep(-1.2, -6, plazaDepth(x, z))) * (inKushtarHouse(x, z, 2.2) ? 0.5 : 1) * (kushtarQuarter(x, z) === "farm" ? 0.55 : 1); // (the farmers' quarter's grass sparser)
    else g *= smoothstep(255, 290, fromCentre) * smoothstep(1, 9, coastAt(x, z) - fromCentre) * smoothstep(44, 70, Math.hypot(x - SPLIFFORD_CENTER.x, z - SPLIFFORD_CENTER.z));
    g *= townAt(x, z, 8) ? (townAt(x, z, 1) ? 0.45 : 0.8) : 1; // (0.3 / 0.65 till 2026-11-29)
    g *= smoothstep(LAKE_LEVEL + 0.08, LAKE_LEVEL + 0.6, h);
    if (g <= 0) return 0;
    g *= smoothstep(1.3, 2.7, distanceToTrail(x, z)); // (wide of a footpath: its points are further apart than the path is wide, and a narrow clearing came out as a row of flat mats)
    g *= smoothstep(HAMLET_LANE_HALF_WIDTH + 1, HAMLET_LANE_HALF_WIDTH + 4.5, distanceToHamletLane(x, z));
    g *= smoothstep(0.8, 3.5, pavedRoom(x, z));
    if (g <= 0) return 0;
    const village = hamletAt(x, z, 8);
    if (village) {
      if (inVillagePlot(x, z)) return 0;
      const d = Math.hypot(x - village.center.x, z - village.center.z);
      // (A lived-in village's ground is worn: its grass sparse.)
      g *= 0.78 + 0.22 * smoothstep(village.flatRadius - 4, village.flatRadius + 8, d); // (more of it between the houses — 0.55 till 2026-11-29)
      g *= smoothstep(villagePlan(village).squareRadius + 0.3, villagePlan(village).squareRadius + 4, d);
    }
    for (const b of near) {
      const y = b.facingYaw ?? 0;
      const dx = x - b.position.x;
      const dz = z - b.position.z;
      const lx = Math.abs(dx * Math.cos(y) - dz * Math.sin(y)) - b.width / 2;
      const lz = Math.abs(dx * Math.sin(y) + dz * Math.cos(y)) - b.depth / 2;
      const off = Math.max(lx, lz);
      if (off < 0.3) return 0;
      if (off < 3) g *= smoothstep(0.3, 3, off);
    }
    const [mud, rock, sand] = groundLayersAt(x, z, h);
    g *= 1 - smoothstep(0.4, 0.75, mud);
    g *= 1 - smoothstep(0.3, 0.6, rock);
    g *= 1 - smoothstep(0.2, 0.5, sand);
    const { climate, weight } = climateAt(x, z);
    if (climate === "snow") g *= 1 - smoothstep(0.05, 0.4, weight);
    const slope = Math.abs(sampleTerrainHeight(x + 1, z) - h) + Math.abs(sampleTerrainHeight(x, z + 1) - h);
    g *= 1 - smoothstep(0.55, 1.1, slope);
    // The field's own slow rise and fall.
    return fur * g * (0.42 + 0.5 * fbm(x * 0.07 + 9, z * 0.07 - 4, 2) + 0.55 * fbm(x * 0.34 - 11, z * 0.34 + 6, 2));
  }
  /** The land under a patch and what grows on it. */
  // (Worked out a row at a time, so one patch never holds up a frame: a whole patch's land at once took 20–90 ms — the stutter as he walked.)
  private beginSurvey(cx: number, cz: number): Survey {
    const n = Math.round(PATCH / STEP);
    const x0 = cx * PATCH;
    const z0 = cz * PATCH;
    const near = this.buildings.filter((b) => Math.abs(b.position.x - x0 - PATCH / 2) < PATCH / 2 + 26 && Math.abs(b.position.z - z0 - PATCH / 2) < PATCH / 2 + 26);
    return { cx, cz, near, ground: new Float32Array((n + 1) * (n + 1) * 5), row: 0, any: false };
  }

  /** One more row of a patch's land; true once it's all done. */
  private surveyRow(s: Survey): boolean {
    const n = Math.round(PATCH / STEP);
    const x0 = s.cx * PATCH;
    const z0 = s.cz * PATCH;
    const j = s.row;
    for (let i = 0; i <= n; i++) {
      const x = x0 + i * STEP;
      const z = z0 + j * STEP;
      const g = Math.min(1, this.growth(x, z, s.near));
      if (g > 0.03) s.any = true;
      const hue = meadowHue(x, z);
      const gold = smoothstep(0.5, 0.72, hue);
      const deep = smoothstep(0.5, 0.34, hue);
      const own = 0.72 + 0.56 * fbm(x * 0.09 - 3, z * 0.09 + 8, 3);
      const o = ((n + 1) * j + i) * 5;
      s.ground[o] = sampleDrawnTerrainHeight(x, z);
      s.ground[o + 1] = g;
      s.ground[o + 2] = (1 + gold * 0.2 - deep * 0.14) * own;
      s.ground[o + 3] = (1 - gold * 0.06 + deep * 0.05) * own;
      s.ground[o + 4] = (1 - gold * 0.24 - deep * 0.05) * own;
    }
    s.row++;
    return s.row > n;
  }

  /** Lays out one mesh's worth: `count` things, each placed by `each` (false: nothing there), as thin instances of `shape`. */
  private patchMesh(name: string, shape: { data: VertexData; side: number[] }, matrices: Float32Array, looks: Float32Array, placed: number, box: BoundingInfo, shadows: boolean): Mesh {
    // (A mesh of its own, not a clone: the blades' own data goes on a mesh's geometry, and clones share theirs — each patch overwrote the rest and none could draw.)
    const mesh = new Mesh(name, this.scene);
    shape.data.applyToMesh(mesh);
    mesh.setVerticesData(SIDE, shape.side, false, 1);
    mesh.material = this.material;
    mesh.doNotSyncBoundingInfo = true;
    mesh.thinInstanceSetBuffer("matrix", matrices.subarray(0, placed * 16), 16, true);
    mesh.thinInstanceSetBuffer(INSTANCE, looks.subarray(0, placed * 4), 4, true);
    mesh.setBoundingInfo(box);
    mesh.isPickable = false;
    mesh.receiveShadows = shadows;
    mesh.freezeWorldMatrix();
    // (Babylon tells of a new mesh a moment late, and the old patch goes this same frame: untold, the patch stood empty for one frame, showing the dark ground beneath as a black flash.)
    this.onPlanted(mesh);
    return mesh;
  }

  /** A patch's grass at a level of detail: its tufts, in the same order at every level (a further level is the first few of them), and close to the fine blades among them. */
  private plant(cx: number, cz: number, ground: Float32Array, level: number): Mesh[] {
    const n = Math.round(PATCH / STEP);
    const row = n + 1;
    const x0 = cx * PATCH;
    const z0 = cz * PATCH;
    const at = (lx: number, lz: number, q: number) => {
      const gx = lx / STEP;
      const gz = lz / STEP;
      const i = Math.min(n - 1, Math.floor(gx));
      const j = Math.min(n - 1, Math.floor(gz));
      const fx = gx - i;
      const fz = gz - j;
      const a0 = ground[(row * j + i) * 5 + q];
      const a1 = ground[(row * j + i + 1) * 5 + q];
      const b0 = ground[(row * (j + 1) + i) * 5 + q];
      const b1 = ground[(row * (j + 1) + i + 1) * 5 + q];
      return (a0 * (1 - fx) + a1 * fx) * (1 - fz) + (b0 * (1 - fx) + b1 * fx) * fz;
    };
    const density = LEVELS[level].density;
    const count = Math.round(density * PATCH * PATCH);
    const matrices = new Float32Array(count * 16);
    const looks = new Float32Array(count * 4);
    const rand = randomFrom(cx * 73856093 + cz * 19349663);
    let placed = 0;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let k = 0; k < count; k++) {
      const lx = rand() * PATCH;
      const lz = rand() * PATCH;
      const r1 = rand();
      const r2 = rand();
      const r3 = rand();
      const r4 = rand();
      const g = at(lx, lz, 1);
      if (r1 > g * 1.25) continue;
      const y = at(lx, lz, 0) - 0.01;
      const wx = x0 + lx;
      const wz = z0 + lz;
      // Green mostly; ginger seed-heads in drifts across the field, standing taller; here and there a pale young one.
      // (By the land round it: lush green round the capital, frosted white toward Ganjagrad, broad and leafy toward Blazington.)
      const { lush, frost, leafy } = grassRegion(wx, wz);
      const drift = Math.sin(wx * 0.11 + Math.sin(wz * 0.07) * 2) * Math.sin(wz * 0.09 - Math.sin(wx * 0.05) * 2);
      const ginger = r2 < (0.1 + Math.max(0, drift) * 0.5) * (1 - 0.85 * lush) * (1 - 0.6 * leafy);
      const pale = !ginger && r2 > 0.86 - 0.3 * frost;
      const height = (ginger ? 0.5 + r3 * 0.34 : pale ? 0.26 + r3 * 0.16 : 0.32 + r3 * 0.3) * (0.6 + 0.4 * g) * (1 - 0.32 * leafy) * BLADE_HEIGHT;
      const round = height * (0.55 + r4 * 0.3) * (1 + 1.3 * leafy);
      const yaw = r4 * 37.7;
      const sin = Math.sin(yaw);
      const cos = Math.cos(yaw);
      const o = placed * 16;
      matrices[o] = cos * round;
      matrices[o + 2] = -sin * round;
      matrices[o + 5] = height;
      matrices[o + 8] = sin * round;
      matrices[o + 10] = cos * round;
      matrices[o + 12] = wx;
      matrices[o + 13] = y;
      matrices[o + 14] = wz;
      matrices[o + 15] = 1;
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y + height);
      const q = placed * 4;
      const shade = 0.8 + r3 * 0.45;
      if (ginger) looks.set([1.95 * shade, 1.1 * shade, 0.66 * shade], q); // (dry straw, not bright orange)
      else if (pale) looks.set([(1.5 + 0.7 * frost) * shade, (1.3 + 0.9 * frost) * shade, (0.75 + 1.5 * frost) * shade], q);
      else {
        let r = at(lx, lz, 2) * shade;
        let gr = at(lx, lz, 3) * shade;
        let b = at(lx, lz, 4) * shade;
        // Greener: less red and blue, a touch more green. Frosted: toward a cold white. Leafy: a deeper, broad-leaf green.
        r *= 1 - 0.3 * lush - 0.2 * leafy;
        gr *= 1 + 0.18 * lush + 0.06 * leafy;
        b *= 1 - 0.25 * lush;
        const w = 0.6 * frost;
        looks.set([r + (2.1 * shade - r) * w, gr + (2.2 * shade - gr) * w, b + (2.4 * shade - b) * w], q);
      }
      // Its place in the order, as tufts to the square metre: what the shader thins by.
      looks[q + 3] = ((k + 0.5) / count) * density;
      placed++;
    }
    if (!placed) return [];
    const box = new BoundingInfo(new Vector3(x0 - 1, minY, z0 - 1), new Vector3(x0 + PATCH + 1, maxY + 0.5, z0 + PATCH + 1));
    const out = [this.patchMesh(`grass-patch-${cx}-${cz}`, this.shapes[level], matrices, looks, placed, box, level < 2)];
    if (level === 0) {
      const floorCount = Math.round(FLOOR_DENSITY * PATCH * PATCH);
      const fm = new Float32Array(floorCount * 16);
      const fl = new Float32Array(floorCount * 4);
      let fp = 0;
      for (let k = 0; k < floorCount; k++) {
        const lx = rand() * PATCH;
        const lz = rand() * PATCH;
        const r1 = rand();
        const r2 = rand();
        const r3 = rand();
        if (r1 > at(lx, lz, 1) * 1.25) continue;
        const height = (0.08 + r2 * 0.12) * BLADE_HEIGHT;
        const width = 0.016 + r3 * 0.012;
        const yaw = r3 * 41;
        const sin = Math.sin(yaw);
        const cos = Math.cos(yaw);
        const o = fp * 16;
        fm[o] = cos * width;
        fm[o + 2] = -sin * width;
        fm[o + 5] = height;
        fm[o + 8] = sin * height * 0.8;
        fm[o + 10] = cos * height * 0.8;
        fm[o + 12] = x0 + lx;
        fm[o + 13] = at(lx, lz, 0) - 0.01;
        fm[o + 14] = z0 + lz;
        fm[o + 15] = 1;
        const shade = 0.6 + r2 * 0.5;
        const q = fp * 4;
        fl.set([at(lx, lz, 2) * shade, at(lx, lz, 3) * shade, at(lx, lz, 4) * shade, ((k + 0.5) / floorCount) * DENSITY], q);
        fp++;
      }
      if (fp) out.push(this.patchMesh(`grass-patch-${cx}-${cz}-floor`, this.floorShape, fm, fl, fp, box, true));
    }
    return out;
  }

  private levelAt(d: number): number {
    return LEVELS.findIndex((l) => d <= l.to);
  }

  /** Each frame: for up to `budgetMs`, the patches in reach made or remade for how near they now are (the nearest first), and those left behind freed. */
  update(player: Vector3, budgetMs = 3) {
    if (this.off) return;
    this.plugin.centreX = player.x;
    this.plugin.centreZ = player.z;
    const pcx = Math.floor(player.x / PATCH);
    const pcz = Math.floor(player.z / PATCH);
    const cell = `${Math.floor(player.x / RECHECK)},${Math.floor(player.z / RECHECK)}`;
    if (cell !== this.lastCell) {
      this.lastCell = cell;
      const span = Math.ceil((this.reach + PRELOAD) / PATCH) + 1;
      this.wanted.length = 0;
      const keep = new Set<string>();
      for (let dz = -span; dz <= span; dz++) {
        for (let dx = -span; dx <= span; dx++) {
          // (How near its nearest corner comes: a patch the player's in or at the edge of is close, however far off its middle.)
          const x = (pcx + dx + 0.5) * PATCH;
          const z = (pcz + dz + 0.5) * PATCH;
          const d = Math.max(0, Math.hypot(x - player.x, z - player.z) - PATCH * 0.6);
          if (d > this.reach + PRELOAD) continue;
          const key = `${pcx + dx},${pcz + dz}`;
          keep.add(key);
          // (Beyond its reach: only its land worked out, ready — level -1, nothing planted.)
          const level = d > this.reach ? -1 : this.levelAt(d);
          const have = this.patches.get(key);
          if (!have || (!have.bare && have.level !== level)) this.wanted.push({ key, x: pcx + dx, z: pcz + dz, d, level });
        }
      }
      this.wanted.sort((a, b) => b.d - a.d);
      for (const [key, p] of this.patches) {
        if (keep.has(key)) continue;
        for (const m of p.meshes) m.dispose();
        this.patches.delete(key);
      }
      for (const key of this.surveys.keys()) if (!keep.has(key)) this.surveys.delete(key);
    }
    const started = performance.now();
    while (this.wanted.length && performance.now() - started < budgetMs) {
      const w = this.wanted[this.wanted.length - 1];
      let p = this.patches.get(w.key);
      if (!p) {
        let s = this.surveys.get(w.key);
        if (!s) this.surveys.set(w.key, (s = this.beginSurvey(w.x, w.z)));
        let done = false;
        while (!(done = this.surveyRow(s)) && performance.now() - started < budgetMs);
        if (!done) break; // (the rest of its rows next frame)
        this.surveys.delete(w.key);
        p = { meshes: [], level: -1, ground: s.any ? s.ground : null, bare: !s.any };
        this.patches.set(w.key, p);
        // (Its blades next frame, if this one's time's gone: the land and the planting together were what overran.)
        if (!p.bare && performance.now() - started >= budgetMs) break;
      }
      this.wanted.pop();
      if (w.level < 0) {
        // (Gone out past its reach: its blades freed, its land kept for when he comes back.)
        for (const m of p.meshes) m.dispose();
        p.meshes = [];
        p.level = -1;
        continue;
      }
      if (p.bare || !p.ground) continue;
      const next = this.plant(w.x, w.z, p.ground, w.level);
      for (const m of p.meshes) m.dispose();
      p.meshes = next;
      p.level = w.level;
    }
  }

  dispose() {
    for (const p of this.patches.values()) for (const m of p.meshes) m.dispose();
    this.patches.clear();
    this.material.dispose();
  }
}
