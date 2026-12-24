// src/content/cities/splifford/placements.ts
// Splifford, the little river town where Clipper grew up with the
// Cordozars — laid out like a small Pokémon town: two family houses along
// the top (the Cordozars' and the Mousses'), a square with a well in the
// middle, the Harbour Hall and Mary Jane's cottage below, the docks on
// the harbour to the west, and the road east to Kushtar. The river wraps
// round the west and south (content/world/geography.ts); the props
// (paths, docks, boats, fences, gardens) are built by VillageBuilder.

import { BUILDING_MODEL_SIZE } from "../../../types";
import type { BuildingPlacement, NPCPlacement, WorldPosition } from "../../../types";
import type { SafeHousePlacement } from "../cityTypes";
import { distanceToRoad, inSplifford, isWater, SPLIFFORD_FLAT_RADIUS } from "../../world/geography";

/** How deep the garden before each of the newer houses is, from its street's edge to its front wall (m). */
export const SPLIFFORD_FRONT_GARDEN = 4.2;

/** Where a new game starts: in front of the Cordozars' door. */
export const SPLIFFORD_SPAWN: WorldPosition = inSplifford(-14, 12.5);

/** The Cordozar house — Clipper's home since he was a boy, and the player's safe house. Door faces the lane (south). */
const CORDOZAR_HOUSE: BuildingPlacement = {
  id: "safe-house",
  position: inSplifford(-14, 22),
  width: 9,
  depth: 8,
  height: 5,
  colorHex: "#d9c7a3",
  facingYaw: Math.PI,
};

export const SAFE_HOUSES: SafeHousePlacement[] = [
  {
    id: "safe-house",
    name: "the Cordozar House",
    building: CORDOZAR_HOUSE,
    door: inSplifford(-14, 15.4),
    property: { ...rectAround(inSplifford(-14, 22), 7, 7) },
    // The Budmobile waits by Kenny's shed, next door (see the "mousse-shed" building).
    parking: { ...inSplifford(25, 27), yaw: Math.PI },
  },
];

/** Where the horse waits (see babylon/vehicles/Horse): beside the Cordozar House, along the lane up to the meadow, facing the square. */
export const HORSE_STALL = { ...inSplifford(-3.8, 19.5), yaw: Math.PI };

function rectAround(c: WorldPosition, halfX: number, halfZ: number) {
  return { minX: c.x - halfX, maxX: c.x + halfX, minZ: c.z - halfZ, maxZ: c.z + halfZ };
}

/**
 * Splifford's dirt lanes, as (east, north) from/to pairs round the square,
 * and how wide each is — built by VillageBuilder, drawn on the minimap.
 */
export const SPLIFFORD_LANES: { from: [number, number]; to: [number, number]; width: number }[] = [
  // The main street, right across the village from the west edge to where the road out begins in the east.
  { from: [-72, 4], to: [40, 4], width: 3.6 },
  // Up to the two family houses; down to the Hall, Mary Jane's and the Kushes'.
  { from: [-14, 4], to: [-14, 15.6], width: 2.6 },
  { from: [16, 4], to: [16, 18], width: 2.6 },
  { from: [14, 4], to: [14, -12.5], width: 2.6 },
  { from: [-10, 4], to: [-10, -18.5], width: 2.6 },
  { from: [34, 4], to: [34, -6.5], width: 2.6 },
  // North out to the meadow, and round the Mousse house to Kenny's shed.
  { from: [0, 4], to: [0, 48], width: 2.6 },
  { from: [16, 18], to: [25, 25], width: 2.6 },
  // (Its streets, a grid as a town's: two cross streets north and south of the main one, two running north–south, and the way south.)
  { from: [-56, 38], to: [56, 38], width: 3 },
  { from: [-56, -32], to: [56, -32], width: 3 },
  { from: [-40, -58], to: [-40, 60], width: 3 },
  { from: [42, -58], to: [42, 60], width: 3 },
  { from: [0, -32], to: [0, -66], width: 2.8 },
  { from: [-14, 38], to: [-14, 66], width: 2.6 },
  { from: [20, 38], to: [20, 66], width: 2.6 },
];

/** Story spots in Splifford, for missions and cutscenes. */
export const SPLIFFORD_SPOTS = {
  square: inSplifford(0, 4),
  noticeBoard: inSplifford(5.5, 8),
  well: inSplifford(0, 4),
  cordozarDoor: inSplifford(-14, 15.4),
  mousseGarden: inSplifford(17, 33),
  mousseShed: inSplifford(25, 25),
  harborHall: inSplifford(14, -11.5),
  quay: inSplifford(-27.5, -6),
  pierEnd: inSplifford(-52, -6),
  jetty: inSplifford(-38, -18.5),
  maryJaneCottage: inSplifford(-10, -15),
  kushHouse: inSplifford(34, -2),
  eastExit: inSplifford(40, 4),
  northMeadow: inSplifford(0, 46),
} satisfies Record<string, WorldPosition>;

export const NPC_PLACEMENTS: NPCPlacement[] = [
  {
    id: "snoop",
    name: "Snoop Cordozar",
    title: "Like a Brother",
    dialogueTreeId: "snoop-home",
    position: inSplifford(-9, 13),
    colorHex: "#38bdf8",
    skin: "brute",
  },
  {
    id: "chronic-cordozar",
    name: "Chronic Cordozar",
    title: "Royal Guard",
    dialogueTreeId: "chronic-home",
    position: inSplifford(-19.5, 14),
    colorHex: "#64748b",
    skin: "warriorMale",
  },
  {
    id: "mama-cordozar",
    name: "Mama Cordozar",
    title: "The Cordozar House",
    dialogueTreeId: "mama-home",
    position: inSplifford(-22, 18),
    colorHex: "#f59e0b",
    skin: "women",
  },
  {
    id: "kenny-mousse",
    name: "Kenny Mousse",
    title: "Grower's Son",
    dialogueTreeId: "kenny-home",
    position: inSplifford(20, 31),
    colorHex: "#8a9a6a",
    skin: "seller",
  },
  {
    id: "papa-mousse",
    name: "Papa Mousse",
    title: "Haze Grower",
    dialogueTreeId: "papa-mousse-home",
    position: inSplifford(12, 31.5),
    colorHex: "#7c6a4a",
    skin: "men",
  },
  {
    id: "mary-jane",
    name: "Mary Jane",
    title: "Maid's Daughter",
    dialogueTreeId: "mary-jane-home",
    position: inSplifford(-46, -6),
    colorHex: "#fb7185",
    skin: "maryjane",
  },
  {
    id: "steven-jungleboy",
    name: "Steven Jungleboy",
    title: "Farmhand",
    dialogueTreeId: "steven-docks",
    position: inSplifford(-26, -16),
    colorHex: "#6a8a4a",
    skin: "men",
    accessory: "bandana",
  },
];

// Splifford's buildings. CityBuilder builds these like any landmark; the
// safe house gets its bespoke treatment by id.
export const BUILDINGS: BuildingPlacement[] = [
  CORDOZAR_HOUSE,
  { id: "mousse-house", position: inSplifford(16, 22), width: 8, depth: 7, height: 4.6, colorHex: "#b8a27c", archetype: "village", facingYaw: Math.PI },
  { id: "mousse-shed", position: inSplifford(31, 25), width: 5, depth: 6, height: 3.4, colorHex: "#7a5a3a", archetype: "barn", facingYaw: -Math.PI / 2 },
  { id: "harbor-hall", position: inSplifford(14, -18), width: 14, depth: 10, height: 6.5, colorHex: "#9a8a72", archetype: "workshop" },
  { id: "mary-jane-cottage", position: inSplifford(-10, -22), width: 6.5, depth: 6, height: 4, colorHex: "#c9b48a", archetype: "village" },
  { id: "kush-house", position: inSplifford(34, -10), width: 6, depth: 6, height: 3.8, colorHex: "#6b6252", archetype: "hut" },
  ...villageHouses(),
];

/**
 * The rest of the village: cottages, huts and barns round the old middle,
 * out to the edge of its level ground — each facing in toward the square,
 * none in the river or the harbour, on the road, on a lane, by a door the
 * story uses or on top of another house.
 */
function villageHouses(): BuildingPlacement[] {
  const story: [number, number, number][] = [
    [-14, 22, 9],
    [16, 22, 8],
    [31, 25, 7],
    [14, -18, 11],
    [-10, -22, 7],
    [34, -10, 7], // the six houses above
    [0, 4, 9],
    [0, 46, 11],
    [17, 33, 8],
    [25, 27, 6],
    [-46, -6, 6],
    [-26, -16, 6],
    [5.5, 8, 4],
    [20, 31, 4],
    [12, 31.5, 4],
    [-19.5, 14, 4],
    [-22, 18, 4],
  ];
  const r = (i: number) => {
    const v = Math.sin(i * 12.9898 + 4.1) * 43758.5453;
    return v - Math.floor(v);
  };
  const colors = ["#d9c7a3", "#c9b48a", "#b8a27c", "#a89474", "#cdbf9c", "#9a8a72"];
  const out: BuildingPlacement[] = [];
  const placed: [number, number, number][] = [];
  let k = 0;
  // Along its streets (the grid's, not the old lanes round the square), both sides, each house turned to face the street it's on.
  for (const lane of SPLIFFORD_LANES.filter((l) => l.width >= 2.8 || Math.hypot(l.to[0] - l.from[0], l.to[1] - l.from[1]) > 30)) {
    const [ae, an] = lane.from;
    const [be, bn] = lane.to;
    const len = Math.hypot(be - ae, bn - an);
    const ue = (be - ae) / len;
    const un = (bn - an) / len;
    for (const side of [-1, 1]) {
      // (Each in its own garden — a fenced yard before it and a plot behind: see VillageBuilder.buildHouseGardens — so they stand well apart.)
      for (let t = 8 + r(k) * 4; t < len - 6; t += 17 + r(k) * 4, k++) {
        // (Its houses are the medieval pack's, as the villages' are: the small one mostly, some cottages, the odd tall one.)
        const kindPick = r(k + 400);
        const model = kindPick < 0.5 ? ("smallHouse" as const) : kindPick < 0.82 ? ("cottage" as const) : kindPick < 0.94 ? ("cottageTall" as const) : null;
        const w = model ? BUILDING_MODEL_SIZE[model].width : 6 + r(k + 200) * 2.5;
        const d = model ? BUILDING_MODEL_SIZE[model].depth : 5.5 + r(k + 300) * 2;
        const size = Math.max(w, d) / 2;
        const off = lane.width / 2 + SPLIFFORD_FRONT_GARDEN + 0.8 + d / 2;
        const e = ae + ue * t - un * side * off;
        const n = an + un * t + ue * side * off;
        const dist = Math.hypot(e, n);
        if (dist + size > SPLIFFORD_FLAT_RADIUS - 6) continue; // inside the hedge round the village
        const p = inSplifford(e, n);
        if (isWater(p.x, p.z, 9)) continue;
        if (distanceToRoad(p.x, p.z) < size + 5) continue;
        // (Not across another street — at a corner — nor on the old lanes round the square.)
        if (SPLIFFORD_LANES.some((o) => {
          if (o === lane) return false;
          const dx = o.to[0] - o.from[0];
          const dn = o.to[1] - o.from[1];
          const tt = Math.max(0, Math.min(1, ((e - o.from[0]) * dx + (n - o.from[1]) * dn) / (dx * dx + dn * dn || 1)));
          return Math.hypot(e - (o.from[0] + dx * tt), n - (o.from[1] + dn * tt)) < o.width / 2 + size + 0.8;
        })) continue;
        if (story.some(([se, sn, sr]) => Math.hypot(e - se, n - sn) < sr + size)) continue;
        if (placed.some(([pe, pn, ps]) => Math.hypot(e - pe, n - pn) < ps + size + 5.5)) continue;
        placed.push([e, n, size]);
        const kind = r(k + 400);
        out.push({
          id: `splifford-house-${out.length}`,
          position: p,
          width: w,
          depth: d,
          height: model ? BUILDING_MODEL_SIZE[model].height : 3.6 + r(k + 500) * 1.6,
          colorHex: colors[Math.floor(r(k + 600) * colors.length)],
          ...(model ? { model } : { archetype: kind < 0.6 ? ("village" as const) : kind < 0.85 ? ("hut" as const) : ("barn" as const) }),
          // Its front (local +Z) toward the street.
          facingYaw: Math.atan2(un * side, -ue * side),
        });
      }
    }
  }
  return out;
}
