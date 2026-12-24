// src/content/cities/index.ts
// Every place in the game. To add one: create content/cities/<id>/ with
// its placements and an index.ts exporting a CityDefinition, then add it
// to the world below.

import type { CityDefinition } from "./cityTypes";
import type { NPCPlacement } from "../../types";
import { KUSHTAR } from "./kushtar";
import { SPLIFFORD } from "./splifford";
import { HAMLET_BUILDINGS, HAMLET_SHOPS, HAMLET_WERKSTAETTEN, RURAL_BUILDINGS, TOWN_BUILDINGS, TOWN_NPCS } from "./towns";
import { HASHENZA_SHOPS } from "../world/hashenza";
import { STORY_NPCS } from "../story/storyNpcs";
import { DEALERS } from "./dealers";

/** All of Eladoria as one world — the capital, Splifford, the other towns and the hamlets between them (content/cities/towns) — starting in Splifford. */
/** Hashenza's shopkeepers, each at their shop's door (the shops themselves are houses of the city — see HASHENZA_SHOPS). */
const HASHENZA_NPCS: NPCPlacement[] = HASHENZA_SHOPS.map((shop) => {
  const looks = {
    "healing-shop": { name: "Hashenza Budshop", title: "Healing Leaves", colorHex: "#34d399", skin: "seller" },
    "weapons-store": { name: "Hashenza Headshop", title: "Arms & Armour", colorHex: "#b91c1c", skin: "warriorMale" },
    "coffee-shop": { name: "Hashenza Coffeeshop", title: "Rest & Recover", colorHex: "#b45309", skin: "seller" },
    waffenschmied: { name: "Hashenza Waffenschmied", title: "Weapon Upgrades", colorHex: "#ea580c", skin: "adam" },
    "customer-support": { name: "Hashenza Customer Support", title: "We Buy Weapons & Buds", colorHex: "#0f766e", skin: "seller" },
  } as const;
  return { id: `${shop.kind}-hashenza`, dialogueTreeId: `${shop.kind}-unused`, position: shop.door, ...looks[shop.kind] };
});

export const ELADORIA: CityDefinition = {
  id: "eladoria",
  name: "Eladoria",
  spawnPoint: SPLIFFORD.spawnPoint,
  buildings: [...KUSHTAR.buildings, ...SPLIFFORD.buildings, ...TOWN_BUILDINGS, ...HAMLET_BUILDINGS, ...HAMLET_SHOPS.buildings, ...HAMLET_WERKSTAETTEN.buildings, ...RURAL_BUILDINGS],
  npcs: [...KUSHTAR.npcs, ...SPLIFFORD.npcs, ...TOWN_NPCS, ...HAMLET_SHOPS.npcs, ...HAMLET_WERKSTAETTEN.npcs, ...HASHENZA_NPCS, ...STORY_NPCS, ...DEALERS],
  safeHouses: [...SPLIFFORD.safeHouses, ...KUSHTAR.safeHouses],
};

export const CITIES: Record<string, CityDefinition> = {
  [ELADORIA.id]: ELADORIA,
  [KUSHTAR.id]: KUSHTAR,
  [SPLIFFORD.id]: SPLIFFORD,
};

/** The world a new game starts in. */
export const STARTING_CITY_ID = ELADORIA.id;

export function getCity(id: string): CityDefinition {
  const city = CITIES[id];
  if (!city) throw new Error(`Unknown city "${id}"`);
  return city;
}
