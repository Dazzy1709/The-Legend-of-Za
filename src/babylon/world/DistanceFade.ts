// src/babylon/world/DistanceFade.ts
// Things drawn only near the player (the wilds' little plants, flowers and shrubs — see WildsBuilder) fade out toward the edge of where they're
// drawn, dissolving pixel by pixel (a screen-door dither, as modern games fade their foliage), so a chunk of them switched on at the edge comes in
// already invisible and fades up as he nears it — never snapping into view (2026-11-29, the user: things should fade in, not snap).

import { MaterialPluginBase, type Material, type UniformBuffer } from "@babylonjs/core";

/** Shared by every faded material: where the player is (x, z), and the distances (m) it starts to fade from and is gone by. */
export const distanceFade = { x: 0, z: 0, from: 50, to: 64 };

class DistanceFadePlugin extends MaterialPluginBase {
  constructor(material: Material) {
    super(material, "DistanceFade", 180, { DISTANCE_FADE: false });
    this.doNotSerialize = true; // (a material cloned later goes without: Babylon would look the class up by name, and find nothing)
    this._enable(true);
  }
  private on = true;
  off() {
    this.on = false;
    this._enable(false);
    this.markAllDefinesAsDirty();
  }
  prepareDefines(defines: Record<string, unknown>) {
    defines.DISTANCE_FADE = this.on;
  }
  getClassName() {
    return "DistanceFadePlugin";
  }
  getUniforms() {
    return {
      ubo: [{ name: "distanceFade", size: 4, type: "vec4" }],
      fragment: `uniform vec4 distanceFade;`,
    };
  }
  bindForSubMesh(uniformBuffer: UniformBuffer) {
    uniformBuffer.updateFloat4("distanceFade", distanceFade.x, distanceFade.z, distanceFade.from, distanceFade.to);
  }
  getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType !== "fragment") return null;
    return {
      CUSTOM_FRAGMENT_MAIN_BEGIN: `
        #ifdef DISTANCE_FADE
        {
          float keep = 1.0 - smoothstep(distanceFade.z, distanceFade.w, distance(vPositionW.xz, distanceFade.xy));
          if (keep < 0.999) {
            float n = fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453);
            if (n >= keep) discard;
          }
        }
        #endif
      `,
    };
  }
}

const faded = new WeakMap<Material, DistanceFadePlugin>();
/** Materials also drawn on things that aren't faded (a pebble's stone is the big rocks' too): never faded. */
const shared = new WeakSet<Material>();
/** Gives `material` the fade (once) — unless something drawn far off shares it (see keepWhole). */
export function fadeWithDistance(material: Material | null) {
  if (!material || faded.has(material) || shared.has(material)) return;
  faded.set(material, new DistanceFadePlugin(material));
}
/** `material` is drawn on things seen far off as well: no fade on it (taken off again, if it had it). */
export function keepWhole(material: Material | null) {
  if (!material) return;
  shared.add(material);
  faded.get(material)?.off();
  faded.delete(material);
}
