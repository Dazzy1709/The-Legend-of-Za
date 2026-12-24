// src/babylon/world/WellModels.ts
// Every well in the land is the one medieval wooden well (public/assets/models/buildings/well.glb — scripts/build-buildings.mjs). The builders note where theirs stand as they
// lay out their places (and put up what's solid of it themselves); once they're done they're all put up here, as instances of the one model, with a sparser copy further off.

import { Quaternion, SceneLoader, Vector3, Mesh, type Scene, type ShadowGenerator } from "@babylonjs/core";
import { QUALITY } from "../core/Quality";
import { BUILDINGS_FOLDER } from "../../content/assetPaths";

/** × the model's own size: as tall as the old wells were. */
const WELL_SCALE = 1.25;
/** Its footprint at that size (m): across and along. */
export const WELL_WIDTH = 2.8;
export const WELL_DEPTH = 1.6;
/** How far off it's drawn in full, then in its sparser copy; past that, not at all. */
const NEAR = QUALITY.name === "high" ? 70 : 35;
const FAR = QUALITY.name === "high" ? 320 : 180;

const spots: { x: number; y: number; z: number; yaw: number }[] = [];

/** A well to stand here (`y`: the ground there). */
export function plantWell(x: number, y: number, z: number, yaw: number) {
  spots.push({ x, y, z, yaw });
}

/** All the wells noted so far put up (the list's then clear for the next game's). */
export function buildWells(scene: Scene, shadows?: ShadowGenerator) {
  const here = spots.splice(0);
  void SceneLoader.ImportMeshAsync("", BUILDINGS_FOLDER, "well.glb", scene).then((r) => {
    const meshes = r.meshes.filter((m): m is Mesh => m instanceof Mesh && m.getTotalVertices() > 0);
    for (const m of meshes) {
      m.setParent(null);
      m.isPickable = false;
      m.position.set(0, -10000, 0); // (out of sight, not switched off: its instances would go with it)
    }
    r.meshes.filter((m) => !(m instanceof Mesh) || m.getTotalVertices() === 0).forEach((m) => m.dispose());
    const near = meshes.filter((m) => !m.name.endsWith("-far"));
    for (const part of near) {
      const far = meshes.find((f) => f.name === `${part.name}-far`);
      if (far) part.addLODLevel(NEAR, far);
      part.addLODLevel(FAR, null);
      if (QUALITY.name === "high") shadows?.addShadowCaster(part);
      here.forEach((s, i) => {
        const inst = part.createInstance(`well-${i}-${part.name}`);
        inst.position.set(s.x, s.y - 0.03, s.z);
        inst.scaling.copyFrom(part.scaling).scaleInPlace(WELL_SCALE);
        inst.rotationQuaternion = Quaternion.RotationAxis(Vector3.Up(), s.yaw).multiply(part.rotationQuaternion ?? Quaternion.Identity());
        inst.isPickable = false;
        inst.freezeWorldMatrix();
      });
    }
  });
}
