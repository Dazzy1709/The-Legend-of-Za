// src/babylon/world/GroundLayers.ts
// The wilds' ground, painted from four photographed grounds in one pass: grass (grass_ground) everywhere under three others blended
// in over it by how much of each lies at each vertex of the land (a per-vertex weight, worked out by TerrainBuilder) — brown mud
// (round the capital, along the roads, in the dry country and in patches), rocky ground (up on the rises) and a strip of beach sand
// where the land meets the water. Every change from one to the next is a smooth fade, never an edge — and the mud round the capital
// is the city ground's own texture at its own size, so the plateau runs on into the country with no seam. All laid on from straight
// above (the land is gentle; its steep faces get their own rock — see TerrainBuilder.buildSteepRock). A layer weighing nothing at a
// pixel isn't sampled there: most of the land costs one or two lookups.

import { MaterialDefines, MaterialPluginBase, Texture, type AbstractMesh, type PBRMaterial, type Scene, type UniformBuffer } from "@babylonjs/core";
import { textureSetFile } from "../../content/assetPaths";
import { QUALITY } from "../core/Quality";
import { albedoTargets } from "./PbrTextureSet";

/** The vertex attribute carrying each vertex's weights: mud, rocky ground, beach (and one spare). */
export const GROUND_LAYERS_ATTRIBUTE = "groundLayers";

/** Metres one repeat of each covers: grass, mud (the capital's ground — see TerrainBuilder's TERRAIN_TEXTURE_TILE_SIZE), rock, sand. */
const TILES = [6, 9, 8, 6] as const;
/** The two other grasses' repeats (m): the patchy turf, and the medium grass the fields change to in broad sweeps. */
const GRASS_TILES = [11, 8] as const;

function load(scene: Scene, set: string, file: string): Texture {
  const tex = new Texture(textureSetFile(set, file), scene);
  tex.wrapU = tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.anisotropicFilteringLevel = 8;
  return tex;
}

class GroundLayersPlugin extends MaterialPluginBase {
  private textures: Texture[];

  constructor(material: PBRMaterial, scene: Scene) {
    super(material, "GroundLayers", 150, { GROUND_LAYERS: false, GROUND_LAYERS_GAMMA: false, GROUND_UNTILED: false });
    this.textures = [
      load(scene, "grass_ground", "grass_ground_diff_1k.jpg"),
      load(scene, "brown_mud_03", "brown_mud_03_diff_1k.jpg"),
      load(scene, "rocky_terrain_02", "rocky_terrain_02_diff_1k.jpg"),
      load(scene, "aerial_beach_01", "aerial_beach_01_diff_1k.jpg"),
      load(scene, "grass_patchy", "grass_patchy_diff_1k.jpg"),
    ];
    this._enable(true);
  }

  prepareDefines(defines: MaterialDefines) {
    defines.GROUND_LAYERS = true;
    defines.GROUND_UNTILED = QUALITY.name === "high"; // (a lookup or two more a pixel: a computer only)
    defines.GROUND_LAYERS_GAMMA = this.textures[0].gammaSpace;
  }

  /** Ready once its maps are in — or have given up loading (drawn without them then, rather than the ground never drawn at all). */
  isReadyForSubMesh(): boolean {
    return this.textures.every((t) => t.isReady() || t.loadingError);
  }

  getClassName() {
    return "GroundLayersPlugin";
  }

  getAttributes(attributes: string[], _scene: Scene, mesh: AbstractMesh) {
    if (mesh.isVerticesDataPresent(GROUND_LAYERS_ATTRIBUTE)) attributes.push(GROUND_LAYERS_ATTRIBUTE);
  }

  getSamplers(samplers: string[]) {
    samplers.push("groundGrass", "groundMud", "groundRock", "groundSand", "groundPatchy");
  }

  getUniforms() {
    return { ubo: [{ name: "groundTiles", size: 4, type: "vec4" }], fragment: `uniform vec4 groundTiles;` };
  }

  bindForSubMesh(uniformBuffer: UniformBuffer) {
    uniformBuffer.updateFloat4("groundTiles", 1 / TILES[0], 1 / TILES[1], 1 / TILES[2], 1 / TILES[3]);
    uniformBuffer.setTexture("groundGrass", this.textures[0]);
    uniformBuffer.setTexture("groundMud", this.textures[1]);
    uniformBuffer.setTexture("groundRock", this.textures[2]);
    uniformBuffer.setTexture("groundSand", this.textures[3]);
    uniformBuffer.setTexture("groundPatchy", this.textures[4]);
  }

  getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType === "vertex") {
      return {
        CUSTOM_VERTEX_DEFINITIONS: `attribute vec4 ${GROUND_LAYERS_ATTRIBUTE}; varying vec4 vGroundLayers;`,
        CUSTOM_VERTEX_MAIN_END: `vGroundLayers = ${GROUND_LAYERS_ATTRIBUTE};`,
      };
    }
    if (shaderType !== "fragment") return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `varying vec4 vGroundLayers; uniform sampler2D groundGrass; uniform sampler2D groundMud; uniform sampler2D groundRock; uniform sampler2D groundSand; uniform sampler2D groundPatchy;
        float gHash(vec2 q) { return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5453); }
        float gNoise(vec2 q) { vec2 i = floor(q); vec2 f = fract(q); f = f * f * (3.0 - 2.0 * f); return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), f.x), mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0, 1.0)), f.x), f.y); }
        // A repeating texture laid so it never repeats (2026-12-22): shifted by a different amount from one patch of land to the next, the
        // patches run into each other where their pictures agree. Most pixels take one lookup, those between two patches two.
        vec3 gFree(sampler2D s, vec2 uv, vec2 q) {
          #ifdef GROUND_UNTILED
            float k = gNoise(q * 0.13) * 9.0;
            float i = floor(k);
            float f = k - i;
            vec2 dx = dFdx(uv);
            vec2 dy = dFdy(uv);
            vec3 a = textureGrad(s, uv + sin(vec2(3.0, 7.0) * i) * 5.0, dx, dy).rgb;
            if (f < 0.25) return a;
            vec3 b = textureGrad(s, uv + sin(vec2(3.0, 7.0) * (i + 1.0)) * 5.0, dx, dy).rgb;
            return mix(a, b, smoothstep(0.3, 0.95, f + 0.25 * dot(b - a, vec3(1.0)) * (1.0 - f)));
          #else
            return texture2D(s, uv).rgb;
          #endif
        }
        float gLum(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }
        // A texel's height: how much lighter it is than its texture round it (a far-off mip) — a stone against its mortar.
        float gHeight(vec3 texel, vec3 around) { return clamp((gLum(texel) - gLum(around)) * 2.8 + 0.5, 0.0, 1.0); }
        // A height blend (2026-11-29): the layer over the ground where it stands higher than what's there, broken up by a slow noise — not an even fade.
        float gBlend(float w, float hBase, float hLayer, vec2 q) { return smoothstep(0.36, 0.64, w + (hLayer - hBase) * 0.55 + (gNoise(q * 0.6) - 0.5) * 0.22); }`,
      // (No albedo texture of the material's own: surfaceAlbedo is its colour times the vertex tint here — the ground multiplies in.)
      CUSTOM_FRAGMENT_UPDATE_ALBEDO: `
        #ifdef GROUND_LAYERS
        {
          vec2 p = vPositionW.xz;
          vec4 w = clamp(vGroundLayers, 0.0, 1.0);
          // (Its grass greener and fuller than the photograph's: the same deep field as the blades growing on it, seen from afar.)
          vec3 base = gFree(groundGrass, p * groundTiles.x, p);
          vec3 ground = base * vec3(0.5, 0.72, 0.33); // (a touch earthier than it was — 2026-11-16, grittier grass)
          // Other grasses in broad sweeps, so no two fields are alike (each sampled only where it shows).
          float sweep = smoothstep(0.1, 0.55, sin(p.x * 0.013 + sin(p.y * 0.019) * 1.7) * cos(p.y * 0.011 - sin(p.x * 0.008) * 1.4));
          // (The same grass ground at another size and shade: no picture of loose blades, which lay on the land like flattened grass.)
          if (sweep > 0.004) ground = mix(ground, texture2D(groundGrass, p * groundTiles.x * 0.41 + vec2(0.31, 0.17)).rgb * vec3(0.56, 0.7, 0.28), sweep * 0.7);
          if (w.w > 0.004) ground = mix(ground, gFree(groundPatchy, p * ${(1 / GRASS_TILES[0]).toFixed(4)}, p) * vec3(0.9, 0.95, 0.72), w.w * 0.9);
          // Grit (2026-11-16): the grass never one even carpet — lighter and darker, drier and greener in small patches and smaller ones,
          // and bare earth showing through here and there in little ragged spots.
          float g1 = gNoise(p * 0.33);
          float g2 = gNoise(p * 1.4 + vec2(13.1, 7.7));
          ground *= 0.8 + 0.26 * g1 + 0.16 * g2;
          ground = mix(ground, vec3(dot(ground, vec3(0.33))) * vec3(1.08, 1.0, 0.8), smoothstep(0.55, 0.9, g1) * 0.35);
          // Corruption (2026-11-29, the user: "the land should look a bit corrupted"): the whole land a little sick, and in broad blotches
          // the grass withered to a dry olive-grey, with dark violet veins creeping through the worst of it.
          float cBig = gNoise(p * 0.018 + vec2(41.0, 9.0)) * 0.65 + gNoise(p * 0.061 + vec2(3.3, 27.1)) * 0.35;
          float rot = 0.34 + 0.56 * smoothstep(0.4, 0.72, cBig);
          vec3 withered = vec3(dot(ground, vec3(0.3, 0.5, 0.2))) * vec3(1.0, 0.9, 0.7) * 0.8;
          ground = mix(ground, withered, rot * 0.85);
          float veinLine = abs(gNoise(p * 0.19 + vec2(7.0, 2.0) + g2 * 0.6) - 0.5);
          float vein = (1.0 - smoothstep(0.0, 0.035, veinLine)) * smoothstep(0.5, 0.78, cBig);
          ground = mix(ground, ground * vec3(0.32, 0.24, 0.36), vein * 0.8);
          float bare = smoothstep(0.7, 0.86, g1 * 0.55 + g2 * 0.45) * (1.0 - w.y) * (1.0 - w.z);
          if (bare > 0.004) ground = mix(ground, texture2D(groundMud, p * groundTiles.y).rgb * 0.9, bare * 0.6);
          // The layers laid over it by height (see gBlend): the grass's tufts standing out of the mud at its edge, the mud lying in the grass's
          // hollows; the rock's ridges pushing up through the turf; the sand drifted into the low places between.
          if (w.x + w.y + w.z > 0.004) {
            float hB = gHeight(base, texture2D(groundGrass, p * groundTiles.x, 5.0).rgb);
            if (w.x > 0.004) {
              float k = gBlend(w.x, hB, 0.5, p);
              ground = mix(ground, gFree(groundMud, p * groundTiles.y, p), k);
              hB = mix(hB, 0.5, k);
            }
            if (w.y > 0.004) {
              vec2 ru = p * groundTiles.z;
              vec3 rock = gFree(groundRock, ru, p);
              float hR = gHeight(rock, texture2D(groundRock, ru, 5.0).rgb);
              float k = gBlend(w.y, hB, hR, p + 7.0);
              ground = mix(ground, rock, k);
              hB = mix(hB, hR, k);
            }
            if (w.z > 0.004) ground = mix(ground, gFree(groundSand, p * groundTiles.w, p), gBlend(w.z, hB, 0.45, p + 13.0));
          }
          #ifdef GROUND_LAYERS_GAMMA
            ground = toLinearSpace(ground);
          #endif
          surfaceAlbedo *= ground;
        }
        #endif
      `,
    };
  }
}

/** Paints `material`'s ground from the four layers (see the file's top); meshes drawn with it carry GROUND_LAYERS_ATTRIBUTE. */
export function setGroundLayers(mesh: AbstractMesh & { setVerticesData(kind: string, data: number[], updatable: boolean, stride: number): void }, at: (x: number, z: number, h: number) => number[]) {
  const positions = mesh.getVerticesData("position");
  if (!positions) return;
  const layers: number[] = [];
  for (let i = 0; i < positions.length; i += 3) layers.push(...at(positions[i], positions[i + 2], positions[i + 1]));
  mesh.setVerticesData(GROUND_LAYERS_ATTRIBUTE, layers, false, 4);
}

export function applyGroundLayers(material: PBRMaterial, scene: Scene) {
  material.albedoTexture = null;
  albedoTargets.set(material, () => {}); // (a retried colour map isn't put back on it: the layers have their own)
  new GroundLayersPlugin(material, scene);
}
