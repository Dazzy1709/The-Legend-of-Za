// src/babylon/world/WindSway.ts
// A light wind through the land's trees, bushes and flowers: each sways a little about its foot, its top the most, slowly and never all
// together (the wind's swell crosses the land; each thing a moment after the next). A few multiplies in the vertex shader of the
// materials it's added to — no meshes touched, nothing per frame but one number.

import { MaterialPluginBase, RegisterClass, type Material, type UniformBuffer } from "@babylonjs/core";

class WindSwayPlugin extends MaterialPluginBase {
  constructor(material: Material) {
    super(material, "WindSway", 160, { WIND_SWAY: false });
    this._enable(true);
  }
  prepareDefines(defines: Record<string, unknown>) {
    defines.WIND_SWAY = true;
  }
  getClassName() {
    return "WindSwayPlugin";
  }
  getUniforms() {
    return { ubo: [{ name: "windTime", size: 1, type: "float" }], vertex: `uniform float windTime;` };
  }
  bindForSubMesh(uniformBuffer: UniformBuffer) {
    uniformBuffer.updateFloat("windTime", performance.now() * 0.001);
  }
  getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType !== "vertex") return null;
    return {
      CUSTOM_VERTEX_UPDATE_WORLDPOS: `
        #ifdef WIND_SWAY
        {
          // (Its models are a unit tall: how far up it a vertex is, and how tall it's drawn, from its own instance's turn and size.)
          vec3 root = finalWorld[3].xyz;
          float tall = length(finalWorld[1].xyz);
          float up = clamp(positionUpdated.y, 0.0, 1.2);
          float gust = sin(windTime * 1.05 + root.x * 0.045 + root.z * 0.03) * 0.6 + sin(windTime * 2.6 + root.x * 0.19 - root.z * 0.13) * 0.22;
          worldPos.x += gust * up * up * tall * 0.016;
          worldPos.z += gust * up * up * tall * 0.01;
        }
        #endif
      `,
    };
  }
}

// (A material cloned later — a tree's look, a tier's copy — rebuilds its plugins by their class name.)
RegisterClass("BABYLON.WindSwayPlugin", WindSwayPlugin);

const swaying = new WeakSet<Material>();

/** The wind in `material` (once). */
export function addWindSway(material: Material | null) {
  if (!material || swaying.has(material)) return;
  swaying.add(material);
  new WindSwayPlugin(material);
}
