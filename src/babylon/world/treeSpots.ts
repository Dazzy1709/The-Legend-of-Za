// src/babylon/world/treeSpots.ts
// Trees planted by hand rather than by the wilds' own scatter — the parks
// of Kushtar and Splifford (VegetationBuilder), the towns' squares, gardens
// and orchards (TownBuilder). Those builders list them here; WildsBuilder,
// built after them, plants them with the same tree models, detail levels,
// shadows and colliders as the forests.

/** Which tree: a leafy one (the two "regular" models), or in autumn colours. */
export type PlantedTreeKind = "hayBale" | "tentA" | "tentB" | "broadleaf" | "broadleafSmall" | "autumnBroadleaf" | "autumnBroadleafSmall" | "pine" | "snowPine" | "acresB" | "acresC" | "plantAcres" | "plantTinyD" | "barrel" | "bloomRed" | "bloomPink" | "bloomYellow" | "shrubA" | "shrubB";

export interface PlantedTree {
  x: number;
  z: number;
  /** Ground height (the builder knows it). */
  y: number;
  /** Metres tall. */
  height: number;
  kind: PlantedTreeKind;
  /** Which way it's turned, where that matters (a market stall to its square, a bale). */
  yaw?: number;
}

export const PLANTED_TREES: PlantedTree[] = [];

export function plantTree(tree: PlantedTree) {
  PLANTED_TREES.push(tree);
}
