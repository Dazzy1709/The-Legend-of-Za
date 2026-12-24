// src/content/world/coast.ts
// Eladoria's coast. Eladoria is an island. Since the land was drawn in closer (shared/mapShrink), the coast lies about 1.27 km from the capital,
// with a wandering shore of bays and headlands. Where a place reaches out further, the land reaches out round it:
//  - the Sleeping Giant on his long headland in the north-west, with the river's springs by his head;
//  - Hashenza's lagoon, which opens to the sea as it always did;
//  - the towns, the arenas and the Lost Haze Ruins.

import { PLACE_MOVES, SNOW_DOME_MOVE, spreadRadius } from "../../../shared/mapShrink";
import { GIANT_BODY, RIVER_SPRING } from "./giant";
import { hypot } from "./hypot";
import { LAGOON } from "./lagoon";

/** The coast's mean distance out (it was 1880 m before the land was drawn in). */
export const COAST_RADIUS = spreadRadius(1880) - 160; // (160 m in on 2026-11-27 — the user: smaller, the empty edge of the land given to the sea)

/** The places the land must reach round: each a middle and how far its land runs from it. */
const HEADLANDS: { x: number; z: number; r: number }[] = [
  ...GIANT_BODY.map((p) => ({ x: p.x, z: p.z, r: p.w * 0.75 })),
  { x: RIVER_SPRING.x, z: RIVER_SPRING.z, r: 90 },
  { x: LAGOON.x, z: LAGOON.z, r: LAGOON.radius + 30 },
  ...[PLACE_MOVES.blazington, PLACE_MOVES.ganjagrad, PLACE_MOVES.dankonia].map((m) => ({ ...m.to, r: 280 })),
  { ...PLACE_MOVES.ruins.to, r: 255 }, // (230 till 2026-11-27: the ruins out on the shore, the coast drawn in)
  { ...PLACE_MOVES.battle.to, r: 190 },
  { ...SNOW_DOME_MOVE.to, r: 160 },
];

/** The plain shore toward bearing `a`: round, its bays and headlands wandering in and out (scaled in with the rest of the land). */
function shoreAt(a: number): number {
  return COAST_RADIUS + (38 * Math.sin(a * 3 + 1.3) + 22 * Math.sin(a * 7 - 0.4) + 11 * Math.sin(a * 13 + 2.2) + 13 * Math.sin(a * 27 + 0.7) + 7 * Math.sin(a * 47 + 2.6)) * 0.6;
}

/** The coast toward bearing `a`, where the headlands push it out: past each place along that line, eased off toward its sides. */
function coastToward(a: number): number {
  const ux = Math.sin(a);
  const uz = Math.cos(a);
  let coast = shoreAt(a);
  for (const h of HEADLANDS) {
    const along = h.x * ux + h.z * uz;
    if (along <= 0) continue;
    const side = Math.abs(h.x * uz - h.z * ux);
    if (side >= h.r) continue;
    const reach = along + Math.sqrt(h.r * h.r - side * side) + 40;
    if (reach <= coast) continue;
    // (Eased in from the headland's sides, so its shores curve out rather than stepping.)
    const u = Math.min(1, (h.r - side) / (h.r * 0.45));
    coast += (reach - coast) * u * u * (3 - 2 * u);
  }
  return coast;
}

/** The coast by bearing, worked out once (it's asked for every point of the land). */
const STEPS = 2048;
const TABLE = new Float32Array(STEPS + 1);
for (let i = 0; i <= STEPS; i++) TABLE[i] = coastToward((i / STEPS) * Math.PI * 2 - Math.PI);
// (Evened out a few times along its length: every bend of the shore a long smooth curve, however sharply a headland pushed it out.)
for (let pass = 0; pass < 3; pass++) {
  const was = TABLE.slice();
  const reach = 9;
  for (let i = 0; i < STEPS; i++) {
    let sum = 0;
    for (let k = -reach; k <= reach; k++) sum += was[(i + k + STEPS) % STEPS];
    TABLE[i] = sum / (reach * 2 + 1);
  }
  TABLE[STEPS] = TABLE[0];
}

/** The coast's distance toward (x, z) from the capital's middle. */
export function coastAt(x: number, z: number): number {
  const f = ((Math.atan2(x, z) + Math.PI) / (Math.PI * 2)) * STEPS;
  const i = Math.min(STEPS - 1, Math.floor(f));
  const t = f - i;
  return TABLE[i] + (TABLE[i + 1] - TABLE[i]) * t;
}

/** The furthest the coast reaches anywhere (the giant's headland): the land's mesh, the sea and the maps reach past this. */
export const COAST_MAX = TABLE.reduce((m, r) => Math.max(m, r), 0);
/** The nearest it comes. */
export const COAST_MIN = TABLE.reduce((m, r) => Math.min(m, r), Infinity);

/** How far out to sea anyone may go — on foot or on the Budmobile — past the shore. */
const BORDER_MARGIN = 160;

/** Out past the border of Eladoria, well out to sea, where nobody goes. */
export function outsideEladoria(x: number, z: number): boolean {
  return hypot(x, z) > coastAt(x, z) + BORDER_MARGIN;
}
