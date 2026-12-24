// src/content/cities/kushtar/index.ts
// Kushtar, the walled capital.

import type { CityDefinition } from "../cityTypes";
import { BUILDINGS, NPC_PLACEMENTS, PLAZA_SPAWN } from "./placements";
import { KUSHTAR_EXTRA_SHOPS } from "./plan";

export const KUSHTAR: CityDefinition = {
  id: "kushtar",
  name: "Kushtar",
  spawnPoint: PLAZA_SPAWN,
  // (With its second Coffeeshop, Headshop, Werkstatt and Waffenschmied, on the quarters' market squares — see plan.)
  buildings: [...BUILDINGS, ...KUSHTAR_EXTRA_SHOPS.buildings],
  npcs: [...NPC_PLACEMENTS, ...KUSHTAR_EXTRA_SHOPS.npcs],
  safeHouses: [],
};
