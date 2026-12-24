// src/babylon/world/TriplanarAlbedo.ts
// A PBR material's colour texture laid on from three sides (triplanar): sampled along each world axis, blended by which way the surface
// faces — so on a mountain wall or a ridge running any way the texture keeps its size, instead of smearing down (or across) the slope
// as a texture laid on through the mesh's own UVs does on steep ground. For the steep rock of the mountains; the material's own
// albedoTexture is taken over (and cleared); its normal map stays, eased away on steep faces.

import { MaterialDefines, MaterialPluginBase, type BaseTexture, type PBRMaterial, type UniformBuffer } from "@babylonjs/core";
import { albedoTargets } from "./PbrTextureSet";

class TriplanarAlbedoPlugin extends MaterialPluginBase {
  constructor(
    material: PBRMaterial,
    private texture: BaseTexture | null,
    /** Metres one repeat of the texture covers. */
    private tile: number,
  ) {
    super(material, "TriplanarAlbedo", 150, { TRIPLANAR_ALBEDO: false, TRIPLANAR_GAMMA: false });
    this._enable(true);
  }

  /**
   * Its colour map swapped (a map that failed to load, tried again — see PbrTextureSet), or gone (null: plain colour). It used to
   * hold on to the failed one, never ready — and a material that's never ready isn't drawn: the ground went see-through.
   */
  setTexture(texture: BaseTexture | null) {
    this.texture = texture;
    this.markAllDefinesAsDirty();
  }

  prepareDefines(defines: MaterialDefines) {
    defines.TRIPLANAR_ALBEDO = !!this.texture;
    defines.TRIPLANAR_GAMMA = !!this.texture?.gammaSpace;
  }

  isReadyForSubMesh(): boolean {
    return !this.texture || this.texture.isReady();
  }

  getClassName() {
    return "TriplanarAlbedoPlugin";
  }

  getSamplers(samplers: string[]) {
    samplers.push("triplanarSampler");
  }

  getUniforms() {
    return { ubo: [{ name: "triplanarTile", size: 1, type: "float" }], fragment: `uniform float triplanarTile;` };
  }

  bindForSubMesh(uniformBuffer: UniformBuffer) {
    uniformBuffer.updateFloat("triplanarTile", this.tile);
    if (this.texture) uniformBuffer.setTexture("triplanarSampler", this.texture);
  }

  getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType !== "fragment") return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `uniform sampler2D triplanarSampler;`,
      // (No albedo texture of its own: surfaceAlbedo is its colour times the vertex colour here — the texture multiplies in.)
      CUSTOM_FRAGMENT_UPDATE_ALBEDO: `
        #ifdef TRIPLANAR_ALBEDO
        {
          vec3 face = abs(normalize(vNormalW));
          face = face * face * face * face;
          face /= (face.x + face.y + face.z);
          vec3 p = vPositionW / triplanarTile;
          // (Level ground — most of the screen — takes the one look from above; only a slope pays for the other two.)
          vec3 tri = texture2D(triplanarSampler, p.xz).rgb;
          if (face.y < 0.985) {
            tri *= face.y;
            if (face.x > 0.02) tri += texture2D(triplanarSampler, p.zy).rgb * face.x;
            if (face.z > 0.02) tri += texture2D(triplanarSampler, p.xy).rgb * face.z;
          }
          #ifdef TRIPLANAR_GAMMA
            tri = toLinearSpace(tri);
          #endif
          surfaceAlbedo *= tri;
        }
        #endif
      `,
      // (Where the surface's normal is worked out by now.) The normal map still runs on the mesh's UVs, which stretch on a steep face:
      // there its bumps are eased away — a steep face lit by its true shape, its lighting not streaking down the slope.
      CUSTOM_FRAGMENT_UPDATE_ALPHA: `
        #ifdef BUMP
        {
          float steep = smoothstep(0.93, 0.72, abs(normalize(vNormalW).y));
          if (steep > 0.0) normalW = normalize(mix(normalW, normalize(vNormalW), steep));
        }
        #endif
      `,
    };
  }
}

/** Lays `material`'s colour texture on from three sides at `tile` metres a repeat (taking it over from the material's own slot). */
export function applyTriplanarAlbedo(material: PBRMaterial, tile: number) {
  const texture = material.albedoTexture;
  if (!texture) return;
  material.albedoTexture = null;
  const plugin = new TriplanarAlbedoPlugin(material, texture, tile);
  albedoTargets.set(material, (t) => plugin.setTexture(t));
}
