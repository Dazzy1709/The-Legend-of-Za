// src/content/cities/splifford/index.ts
// Splifford, the river town west of the capital — where the game starts.

import type { CityDefinition } from "../cityTypes";
import { BUILDINGS, NPC_PLACEMENTS, SAFE_HOUSES, SPLIFFORD_SPAWN } from "./placements";
export { HORSE_STALL } from "./placements";

export const SPLIFFORD: CityDefinition = {
  id: "splifford",
  name: "Splifford",
  spawnPoint: SPLIFFORD_SPAWN,
  buildings: BUILDINGS,
  npcs: NPC_PLACEMENTS,
  safeHouses: SAFE_HOUSES,
};
