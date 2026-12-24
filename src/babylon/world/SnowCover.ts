// src/babylon/world/SnowCover.ts
// Snow lying on a textured surface: a per-vertex "snow" value says how
// much snow lies there (0 none, 1 all), and where it does, the surface's
// own colour and bumps blend into a real snow texture set — so the edge of
// a snowfield fades in over the grass (or a dirt road into a trodden snow
// path) instead of switching at a seam. The snow is mapped by world
// position, so it tiles the same on any mesh whatever its own UVs.
//
// Used on the wilds' ground (fresh snow round Ganjagrad and on the
// mountain caps — see TerrainBuilder) and on the roads (packed snow where
// they run through the snow — see VillageBuilder).

import { Color3, Material, MaterialDefines, MaterialPluginBase, Texture, type Mesh, type PBRMaterial, type Scene, type UniformBuffer } from "@babylonjs/core";
import { textureSetFile } from "../../content/assetPaths";

/** The vertex attribute holding each vertex's snow (one float). */
export const SNOW_KIND = "snow";

/** A snow texture set and how it lies: metres per repeat, and a tint (linear multiplier). */
export interface SnowLook {
  set: string;
  diffuseFile: string;
  normalFile: string;
  tile: number;
  tint: Color3;
}

/** Fresh snow, for open ground. */
export const SNOW_GROUND: SnowLook = { set: "snow_01", diffuseFile: "snow_01_diff_512.jpg", normalFile: "snow_01_nor_gl_256.png", tile: 3.2, tint: new Color3(1.02, 1.04, 1.08) };
/** Packed, trodden snow, for roads and streets. */
export const SNOW_PATH: SnowLook = { set: "snow_floor", diffuseFile: "snow_floor_diff_512.jpg", normalFile: "snow_floor_nor_gl_256.png", tile: 2.4, tint: new Color3(1.9, 1.92, 2.0) };

// (Per scene: a new game makes a new scene, and the last one's textures — disposed with it — are never ready again, so the snowy
// wilds' ground, waiting on them, was never drawn.)
const loadedIn = new WeakMap<Scene, Map<string, { albedo: Texture; normal: Texture }>>();

/** A snow set's textures (loaded once a scene, shared). */
export function snowTextures(look: SnowLook, scene: Scene): { albedo: Texture; normal: Texture } {
  let loaded = loadedIn.get(scene);
  if (!loaded) loadedIn.set(scene, (loaded = new Map()));
  let t = loaded.get(look.set);
  if (!t) {
    const load = (file: string) => {
      const tex = new Texture(textureSetFile(look.set, file), scene);
      tex.wrapU = tex.wrapV = Texture.WRAP_ADDRESSMODE;
      tex.anisotropicFilteringLevel = 8;
      return tex;
    };
    t = { albedo: load(look.diffuseFile), normal: load(look.normalFile) };
    loaded.set(look.set, t);
  }
  return t;
}

class SnowCoverPlugin extends MaterialPluginBase {
  constructor(
    material: PBRMaterial,
    private look: SnowLook,
    private textures: { albedo: Texture; normal: Texture },
  ) {
    super(material, "SnowCover", 200, { SNOWCOVER: false, SNOW_GAMMA: false });
    this._enable(true);
  }

  prepareDefines(defines: MaterialDefines) {
    defines.SNOWCOVER = true;
    defines.SNOW_GAMMA = this.textures.albedo.gammaSpace;
  }

  isReadyForSubMesh(): boolean {
    return this.textures.albedo.isReady() && this.textures.normal.isReady();
  }

  getClassName() {
    return "SnowCoverPlugin";
  }

  getAttributes(attributes: string[]) {
    attributes.push(SNOW_KIND);
  }

  getSamplers(samplers: string[]) {
    samplers.push("snowAlbedoSampler", "snowNormalSampler");
  }

  getUniforms() {
    return {
      ubo: [
        { name: "snowTile", size: 1, type: "float" },
        { name: "snowTint", size: 3, type: "vec3" },
      ],
      fragment: `uniform float snowTile; uniform vec3 snowTint;`,
    };
  }

  bindForSubMesh(uniformBuffer: UniformBuffer) {
    uniformBuffer.updateFloat("snowTile", this.look.tile);
    uniformBuffer.updateColor3("snowTint", this.look.tint);
    uniformBuffer.setTexture("snowAlbedoSampler", this.textures.albedo);
    uniformBuffer.setTexture("snowNormalSampler", this.textures.normal);
  }

  getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType === "vertex") {
      return {
        CUSTOM_VERTEX_DEFINITIONS: `attribute float ${SNOW_KIND}; varying float vSnowCover;`,
        CUSTOM_VERTEX_MAIN_END: `vSnowCover = ${SNOW_KIND};`,
      };
    }
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `varying float vSnowCover; uniform sampler2D snowAlbedoSampler; uniform sampler2D snowNormalSampler;`,
      // After the surface's own colour (and bumps) are worked out, before any light: blend both into the snow's.
      CUSTOM_FRAGMENT_UPDATE_ALPHA: `
        float snowCover = smoothstep(0.05, 0.95, vSnowCover);
        if (snowCover > 0.0) {
          // Laid on from three sides, weighted by which way the ground faces (triplanar) — from straight above alone it smeared down
          // every steep mountainside.
          vec3 snowFace = abs(normalize(vNormalW));
          snowFace = snowFace * snowFace * snowFace * snowFace;
          snowFace /= (snowFace.x + snowFace.y + snowFace.z);
          vec2 snowUV = vPositionW.xz / snowTile;
          vec3 snowAlbedo = texture2D(snowAlbedoSampler, snowUV).rgb * snowFace.y;
          if (snowFace.x > 0.02) snowAlbedo += texture2D(snowAlbedoSampler, vPositionW.zy / snowTile).rgb * snowFace.x;
          if (snowFace.z > 0.02) snowAlbedo += texture2D(snowAlbedoSampler, vPositionW.xy / snowTile).rgb * snowFace.z;
          if (snowFace.x > snowFace.y && snowFace.x > snowFace.z) snowUV = vPositionW.zy / snowTile;
          else if (snowFace.z > snowFace.y) snowUV = vPositionW.xy / snowTile;
          #ifdef SNOW_GAMMA
            snowAlbedo = toLinearSpace(snowAlbedo);
          #endif
          surfaceAlbedo = mix(surfaceAlbedo, snowAlbedo * snowTint * 0.86, snowCover); // (a little under white: in the dim haze full white glared)
          #ifdef BUMP
            normalW = normalize(mix(normalW, perturbNormal(TBN, texture2D(snowNormalSampler, snowUV).xyz, 1.0), snowCover));
          #endif
        }
      `,
    };
  }
}

/** Lets `material` show `look`'s snow on `mesh`, as much at each vertex as `snow` says. */
export function addSnowCover(mesh: Mesh, material: PBRMaterial, snow: ArrayLike<number>, look: SnowLook) {
  mesh.setVerticesData(SNOW_KIND, Array.from(snow), false, 1);
  if (!material.pluginManager?.getPlugin("SnowCover")) new SnowCoverPlugin(material, look, snowTextures(look, mesh.getScene()));
}

/**
 * Snow lying on foliage: whatever faces up turns white (the tops of the
 * branches), the rest keeps its colour — for the conifers round Ganjagrad.
 */
class FrostPlugin extends MaterialPluginBase {
  constructor(material: Material) {
    super(material, "Frost", 200, { FROST: false });
    this._enable(true);
  }

  prepareDefines(defines: MaterialDefines) {
    defines.FROST = true;
  }

  getClassName() {
    return "FrostPlugin";
  }

  getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType !== "fragment") return null;
    return {
      CUSTOM_FRAGMENT_UPDATE_ALPHA: `
        float frost = smoothstep(-0.15, 0.55, abs(normalW.y)) * 0.85;
        surfaceAlbedo = mix(surfaceAlbedo, vec3(0.68, 0.72, 0.78), frost);
      `,
    };
  }
}

/** Snow on `material`'s upward faces (see FrostPlugin). */
export function addFrost(material: Material) {
  new FrostPlugin(material);
}
