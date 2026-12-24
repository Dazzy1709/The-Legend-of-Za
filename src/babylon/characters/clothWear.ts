// src/babylon/characters/clothWear.ts
// The townsfolk's clothes made cloth (2026-12-22). The packs' peasants, rangers and farmhands are painted in flat, bright, toy-like
// colours, and stood out beside the photographed houses and the other characters. Their bright cloth is brought to the dyes such people
// had (each look in several), with a weave, wear and dirt over it, and no plastic sheen. Skin, hair and leather keep their own colour.

import { type AssetContainer, Color3, MaterialPluginBase, type Material, PBRMaterial, type UniformBuffer } from "@babylonjs/core";
import type { CharacterSkinId } from "../../content/characters/skins";

const PAINTED = new Set<CharacterSkinId>(["villagerMan", "villagerWoman", "rangerMan", "rangerWoman", "farmhand", "traveller"]);
/** Undyed wool, woad, walnut, weld-over-woad green, faded madder. */
const DYES = [new Color3(0.58, 0.51, 0.41), new Color3(0.33, 0.36, 0.4), new Color3(0.41, 0.32, 0.24), new Color3(0.36, 0.37, 0.27), new Color3(0.46, 0.3, 0.25)];

class ClothWearPlugin extends MaterialPluginBase {
  constructor(
    material: PBRMaterial,
    private dye: Color3,
  ) {
    super(material, "ClothWear", 170, { CLOTH_WEAR: false });
    this.doNotSerialize = true;
    this._enable(true);
  }
  prepareDefines(defines: Record<string, unknown>) {
    defines.CLOTH_WEAR = true;
  }
  getClassName() {
    return "ClothWearPlugin";
  }
  getUniforms() {
    return { ubo: [{ name: "clothDye", size: 3, type: "vec3" }], fragment: `uniform vec3 clothDye;` };
  }
  bindForSubMesh(ubo: UniformBuffer) {
    ubo.updateColor3("clothDye", this.dye);
  }
  getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType === "vertex") return { CUSTOM_VERTEX_DEFINITIONS: `varying vec2 vCloth;`, CUSTOM_VERTEX_MAIN_END: `vCloth = uv;` };
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `varying vec2 vCloth;
        float cwHash(vec2 q) { return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5453); }
        float cwNoise(vec2 q) { vec2 i = floor(q); vec2 f = fract(q); f = f * f * (3.0 - 2.0 * f); return mix(mix(cwHash(i), cwHash(i + vec2(1.0, 0.0)), f.x), mix(cwHash(i + vec2(0.0, 1.0)), cwHash(i + vec2(1.0, 1.0)), f.x), f.y); }`,
      CUSTOM_FRAGMENT_UPDATE_ALBEDO: `
        {
          vec3 c = surfaceAlbedo;
          float hi = max(c.r, max(c.g, c.b));
          float lo = min(c.r, min(c.g, c.b));
          float sat = (hi - lo) / max(hi, 0.001);
          float light = dot(c, vec3(0.3, 0.59, 0.11));
          // (Skin, hair, leather and wood lie between red and yellow, green a good part of the way up from blue to red: left alone.)
          float mid = (c.g - c.b) / max(c.r - c.b, 0.001);
          float own = step(c.b, c.g) * step(c.g, c.r) * smoothstep(0.1, 0.24, mid) * (1.0 - smoothstep(0.86, 1.0, mid));
          float cloth = smoothstep(0.12, 0.35, sat) * (1.0 - own);
          c = mix(c, clothDye * clothDye * (0.25 + 2.4 * light), cloth * 0.94);
          c = mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, 0.76) * 0.9;
          float blot = cwNoise(vCloth * 23.0) * 0.6 + cwNoise(vCloth * 71.0) * 0.4;
          vec2 thread = vCloth * 900.0;
          float weave = (sin(thread.x) * sin(thread.y)) * (1.0 - smoothstep(0.4, 1.6, max(fwidth(thread.x), fwidth(thread.y))));
          c *= mix(1.0, 0.7 + 0.5 * blot + 0.1 * weave, mix(0.45, 1.0, max(cloth, 1.0 - smoothstep(0.2, 0.5, sat))));
          surfaceAlbedo = c;
        }`,
    };
  }
}

const dyed = new WeakMap<AssetContainer, Material[][]>();

/** Readies a look's materials as it loads: each in every dye (they share its textures). Any look not of the painted packs is left as it is. */
export function wearCloth(skin: CharacterSkinId, container: AssetContainer) {
  if (!PAINTED.has(skin)) return;
  const sets = container.materials.filter((m): m is PBRMaterial => m instanceof PBRMaterial);
  for (const m of sets) {
    // (Hair's its own: only the yellow-green straw of the farmhand's turned to brown.)
    if (/Hair/.test(m.name) && m.albedoColor.g > 0.9 && m.albedoColor.b < 0.6) m.albedoColor = new Color3(0.34, 0.2, 0.1);
    m.metallic = m.metallicTexture ? m.metallic : 0;
    m.specularIntensity = 0.45;
    m.environmentIntensity = 0.7;
  }
  // (Copied before any's given the wear: a copy doesn't take it along.)
  const all = sets.map((m) => [m, ...DYES.slice(1).map((_, i) => m.clone(`${m.name}-dye${i + 1}`)!)]);
  for (const set of all) if (!/Hair|Eyes/.test(set[0].name)) set.forEach((m, i) => new ClothWearPlugin(m, DYES[i]));
  dyed.set(container, all);
}

/** One person's dye, on their meshes. */
export function dyeCloth(container: AssetContainer, meshes: { material: Material | null }[]) {
  const all = dyed.get(container);
  if (!all) return;
  const pick = Math.floor(Math.random() * DYES.length);
  for (const mesh of meshes) {
    const set = all.find((s) => s.includes(mesh.material!));
    if (set) mesh.material = set[pick];
  }
}
