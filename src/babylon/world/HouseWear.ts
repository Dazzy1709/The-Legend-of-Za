// src/babylon/world/HouseWear.ts
// No two houses alike (2026-12-22): the building models are drawn many times over, and each came out the very same house. Each one now
// takes, from where it stands, a shade and warmth of its own; damp and dirt climbing from the ground, rain streaks under the eaves, moss on
// what faces the sky — and in the snow town, snow on the roofs. Dankonia's are limewashed pale and mossy. All worked out in the shader
// from the house's own place: no texture, no material and no draw call more.

import { MaterialPluginBase, type Material, PBRMaterial, type UniformBuffer } from "@babylonjs/core";
import { SNOW_REACH, townSite } from "../../content/world/geography";

class HouseWearPlugin extends MaterialPluginBase {
  constructor(material: PBRMaterial) {
    super(material, "HouseWear", 170, { HOUSE_WEAR: false });
    this.doNotSerialize = true;
    this._enable(true);
  }
  prepareDefines(defines: Record<string, unknown>) {
    defines.HOUSE_WEAR = true;
  }
  getClassName() {
    return "HouseWearPlugin";
  }
  getUniforms() {
    return {
      ubo: [
        { name: "houseSnow", size: 4, type: "vec4" },
        { name: "houseLime", size: 4, type: "vec4" },
      ],
      vertex: `uniform vec4 houseSnow; uniform vec4 houseLime;`,
    };
  }
  bindForSubMesh(ubo: UniformBuffer) {
    const snow = townSite("ganjagrad").center;
    const lime = townSite("dankonia");
    ubo.updateFloat4("houseSnow", snow.x, snow.z, SNOW_REACH.full, SNOW_REACH.fade);
    ubo.updateFloat4("houseLime", lime.center.x, lime.center.z, lime.flatRadius, lime.flatRadius + 40);
  }
  getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType === "vertex")
      return {
        CUSTOM_VERTEX_DEFINITIONS: `varying vec4 vHouse; varying float vHouseUp;`,
        CUSTOM_VERTEX_MAIN_END: `
          {
            vec3 at = finalWorld[3].xyz;
            vec2 seed = fract(sin(vec2(dot(floor(at.xz * 4.0), vec2(12.9898, 78.233)), dot(floor(at.xz * 4.0), vec2(39.346, 11.135)))) * 43758.5453);
            vHouse = vec4(seed, 1.0 - smoothstep(houseSnow.z, houseSnow.w, distance(at.xz, houseSnow.xy)), 1.0 - smoothstep(houseLime.z, houseLime.w, distance(at.xz, houseLime.xy)));
            vHouseUp = worldPos.y - at.y;
          }`,
      };
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `varying vec4 vHouse; varying float vHouseUp;
        float hwHash(vec2 q) { return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5453); }
        float hwNoise(vec2 q) { vec2 i = floor(q); vec2 f = fract(q); f = f * f * (3.0 - 2.0 * f); return mix(mix(hwHash(i), hwHash(i + vec2(1.0, 0.0)), f.x), mix(hwHash(i + vec2(0.0, 1.0)), hwHash(i + vec2(1.0, 1.0)), f.x), f.y); }`,
      CUSTOM_FRAGMENT_UPDATE_ALBEDO: `
        {
          vec3 up = normalize(vNormalW);
          vec2 along = vec2(vPositionW.x + vPositionW.z, vPositionW.y);
          float light = dot(surfaceAlbedo, vec3(0.3, 0.59, 0.11));
          // Its own shade and warmth.
          surfaceAlbedo *= mix(vec3(0.74, 0.77, 0.82), vec3(1.16, 1.06, 0.93), vHouse.x) * (0.86 + 0.24 * vHouse.y);
          float wall = 1.0 - smoothstep(0.25, 0.6, abs(up.y));
          // (Dankonia's pale walls limewashed: only what's already light — the plaster and stone between the beams.)
          surfaceAlbedo = mix(surfaceAlbedo, vec3(0.62, 0.62, 0.54) * (0.7 + light), vHouse.w * wall * smoothstep(0.1, 0.35, light) * 0.65);
          // Damp from the ground, and streaks down from the eaves.
          float blot = hwNoise(along * 0.9 + vHouse.xy * 40.0);
          float damp = (1.0 - smoothstep(0.1, 1.1 + blot * 1.3, vHouseUp)) * 0.55;
          float streak = smoothstep(0.55, 0.9, hwNoise(vec2(along.x * 3.1, along.y * 0.22) + vHouse.yx * 20.0)) * 0.3 * wall;
          surfaceAlbedo *= 1.0 - max(damp, streak) * vec3(0.72, 0.68, 0.76);
          // Moss where rain lies, more on some houses than others.
          float moss = smoothstep(0.35, 0.75, up.y) * smoothstep(0.5 - vHouse.w * 0.12, 0.85, blot * 0.6 + hwNoise(vPositionW.xz * 3.3) * 0.25 + vHouse.y * 0.25);
          surfaceAlbedo = mix(surfaceAlbedo, vec3(0.05, 0.075, 0.03), moss * 0.7 * (1.0 - vHouse.z));
          // Snow on whatever faces the sky, thinner on the steep, ragged at its edge.
          float snow = vHouse.z * smoothstep(0.3, 0.55, up.y + (blot - 0.5) * 0.3);
          surfaceAlbedo = mix(surfaceAlbedo, vec3(0.62, 0.66, 0.72), snow * 0.94);
        }`,
    };
  }
}

const worn = new WeakSet<Material>();
/** Gives a building model's material the wear (once). */
export function wearHouses(material: Material | null) {
  if (!(material instanceof PBRMaterial) || worn.has(material)) return;
  worn.add(material);
  new HouseWearPlugin(material);
}
