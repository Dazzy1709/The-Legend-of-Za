// src/babylon/world/HeightBlendEdge.ts
// Where one ground lies over another and fades out (a lane's cobbles into the grass, rock over a slope's turf, the ruins' sand, a road's worn
// earth), the fade follows the top texture's own detail, as a height blend does: its high points — the stones, the rock's ridges — hold on
// longest and its low ones — the mortar, the cracks — give way first, broken up more by a slow noise across the land. Not a soft, even blur
// (2026-11-29, the user: the fades between textures where they overlap should look more realistic).

import { MaterialPluginBase, PBRMaterial, type Material } from "@babylonjs/core";

class HeightBlendEdgePlugin extends MaterialPluginBase {
  constructor(material: Material) {
    super(material, "HeightBlendEdge", 160, { HEIGHT_EDGE: false });
    this.doNotSerialize = true;
    this._enable(true);
  }
  prepareDefines(defines: Record<string, unknown>) {
    defines.HEIGHT_EDGE = true;
  }
  getClassName() {
    return "HeightBlendEdgePlugin";
  }
  getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType !== "fragment") return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
        float heHash(vec2 q) { return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5453); }
        float heNoise(vec2 q) { vec2 i = floor(q); vec2 f = fract(q); f = f * f * (3.0 - 2.0 * f); return mix(mix(heHash(i), heHash(i + vec2(1.0, 0.0)), f.x), mix(heHash(i + vec2(0.0, 1.0)), heHash(i + vec2(1.0, 1.0)), f.x), f.y); }`,
      CUSTOM_FRAGMENT_UPDATE_ALPHA: `
        #ifdef HEIGHT_EDGE
        if (alpha < 0.999) {
          float heH = 0.5;
          #ifdef ALBEDO
            // (Its height: how much lighter this texel is than the texture round it — a stone against its mortar.)
            vec3 heAvg = texture2D(albedoSampler, vAlbedoUV + uvOffset, 5.0).rgb;
            // (Read a little blurred — a stone's shape, not each speck on it: crisp texels made a sparkling fringe.)
            vec3 heAt = texture2D(albedoSampler, vAlbedoUV + uvOffset, 1.5).rgb;
            heH = clamp((dot(heAt, vec3(0.3, 0.59, 0.11)) - dot(heAvg, vec3(0.3, 0.59, 0.11))) * 2.6 + 0.5, 0.0, 1.0);
          #endif
          float heN = heNoise(vPositionW.xz * 0.45) * 0.65 + heNoise(vPositionW.xz * 1.7 + 11.3) * 0.35;
          float heT = alpha + (heH - 0.5) * 0.6 + (heN - 0.5) * 0.34;
          alpha = smoothstep(0.36, 0.64, heT);
          // (Its last stones dirtier, sunk in the earth at the edge.)
          surfaceAlbedo *= 0.8 + 0.2 * smoothstep(0.45, 0.85, heT);
        }
        #endif
      `,
    };
  }
}

const edged = new WeakSet<Material>();
/** Gives a see-through overlay's material (PBR, faded by its vertex alpha) the height-blended edge — once. */
export function heightBlendEdge(material: Material | null | undefined) {
  if (!material || !(material instanceof PBRMaterial) || edged.has(material)) return;
  edged.add(material);
  new HeightBlendEdgePlugin(material);
}
