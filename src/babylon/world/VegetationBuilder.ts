// src/babylon/world/VegetationBuilder.ts
// The trees of the capital's parks and round Splifford. They're planted
// with the same tree models as the wilds (see treeSpots): the leafy ones,
// in a mix of the two and of sizes; WildsBuilder draws them.

import type { Scene } from "@babylonjs/core";
import { sampleDrawnTerrainHeight } from "./TerrainBuilder";
import { plantTree } from "./treeSpots";

interface TreeSpot {
  x: number;
  z: number;
  scale: number;
}

function seedFor(x: number, z: number): number {
  const s = Math.sin(x * 53.219 + z * 19.373) * 7841.729;
  return s - Math.floor(s);
}

export class VegetationBuilder {
  constructor(_scene: Scene, spots: TreeSpot[]) {
    for (const spot of spots) {
      const r = seedFor(spot.x + 3.7, spot.z - 8.2);
      plantTree({ x: spot.x, z: spot.z, y: sampleDrawnTerrainHeight(spot.x, spot.z), height: (r < 0.5 ? 6.5 : 5) * spot.scale, kind: r < 0.5 ? "broadleaf" : "broadleafSmall" });
    }
  }

  /** Deterministic sparse scatter within a radial band — same seeding pattern as CityBuilder's grids. */
  static generateBandSpots(innerRadius: number, outerRadius: number, step: number): TreeSpot[] {
    const spots: TreeSpot[] = [];
    for (let gx = -outerRadius; gx <= outerRadius; gx += step) {
      for (let gz = -outerRadius; gz <= outerRadius; gz += step) {
        const dist = Math.hypot(gx, gz);
        if (dist < innerRadius || dist > outerRadius) continue;
        const seed = seedFor(gx, gz);
        if (seed > 0.35) continue; // sparse
        if (gz < -50 && Math.abs(gx) < 22) continue; // keep the lake clear

        spots.push({
          x: gx + (seed - 0.5) * step * 0.6,
          z: gz + (seed - 0.5) * step * 0.6,
          scale: 0.8 + seed * 0.6,
        });
      }
    }
    return spots;
  }
}
