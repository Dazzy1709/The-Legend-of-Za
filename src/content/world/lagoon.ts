// src/content/world/lagoon.ts
// Where the great river ends: the Long Lake, south of Splifford and west
// of Dankonia, and beyond it — across the water, in a bowl of the
// mountains, which stand well back from it — the lagoon city of Hashenza,
// built on islands with canals for streets, and the channel that winds
// from it away into the mountains, the way its ships come and go.
//
// The city is reached over its causeway (content/world/hashenza). Past
// the sea nobody goes (see coast's outsideEladoria).
//
// Shapes only (geography and TerrainBuilder carve and fill these; the
// city itself is HashenzaBuilder's).

import { PLACE_MOVES, shiftOf } from "../../../shared/mapShrink";
import { hypot } from "./hypot";

interface Pt {
  x: number;
  z: number;
}

/** How far the lake, the lagoon and its channel were moved, all together, when the land was drawn in closer (shared/mapShrink). */
export const LAKE_MOVED = shiftOf(PLACE_MOVES.lake);
const at = (x: number, z: number): Pt => ({ x: x + LAKE_MOVED.x, z: z + LAKE_MOVED.z });

/** The Long Lake: its middle and its mean radius (the shore wanders a little either side of it). */
export const LAKE = { ...at(-640, -1120), radius: 255 };
/** Hashenza's lagoon, south-west across the lake (they meet in a wide strait): its middle and radius. */
export const LAGOON = { ...at(-905, -1420), radius: 240 };
/** The channel, from the lagoon away south-west into the mountains (it ends among them, short of the edge of the land). */
export const SEA_CHANNEL: Pt[] = [at(-960, -1500), at(-1040, -1630), at(-1100, -1730)];
/** The channel's half-width where it leaves the lagoon, and where it ends in the mountains. */
export const CHANNEL_HALF_START = 55;
export const CHANNEL_HALF_END = 38;
/** How far the banks slope up from the water's edge to the land. */
export const LAGOON_BANK = 30;
/** How deep the water gets, well out from the shore. */
export const LAGOON_DEPTH = 6;

/** The lagoon's basin: the land round it lies low out to here, the mountains rising beyond (from its middle). */
export const LAGOON_BASIN_INNER = LAGOON.radius + 170;
export const LAGOON_BASIN_OUTER = LAGOON.radius + 470;

/** The lake's shore radius toward `angle` (from its middle): a round lake with a wandering shore. */
export function lakeShore(angle: number): number {
  return LAKE.radius * (1 + 0.07 * Math.sin(angle * 3 + 0.7) + 0.05 * Math.sin(angle * 5 + 2.1));
}

export function lagoonShore(angle: number): number {
  return LAGOON.radius * (1 + 0.05 * Math.sin(angle * 4 + 1.3) + 0.04 * Math.sin(angle * 7 + 0.4));
}

/** How far (x, z) is from the channel's middle line, and how far along it (0..1). */
function channelAt(x: number, z: number): { d: number; t: number } {
  let best = { d: Infinity, t: 0 };
  let walked = 0;
  let total = 0;
  for (let i = 0; i < SEA_CHANNEL.length - 1; i++) total += hypot(SEA_CHANNEL[i + 1].x - SEA_CHANNEL[i].x, SEA_CHANNEL[i + 1].z - SEA_CHANNEL[i].z);
  for (let i = 0; i < SEA_CHANNEL.length - 1; i++) {
    const a = SEA_CHANNEL[i];
    const b = SEA_CHANNEL[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = hypot(dx, dz);
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (len * len)));
    const d = hypot(x - (a.x + dx * t), z - (a.z + dz * t));
    if (d < best.d) best = { d, t: (walked + t * len) / total };
    walked += len;
  }
  return best;
}

/** A quick reject: nothing of the lake, lagoon or channel lies outside this box. */
export const LAGOON_BOUNDS = { minX: -1800 + LAKE_MOVED.x, maxX: -330 + LAKE_MOVED.x, minZ: -2700 + LAKE_MOVED.z, maxZ: -800 + LAKE_MOVED.z };

/**
 * How far (x, z) is from the water of the lake, the lagoon and the channel:
 * negative inside it (how far in from the shore), positive outside.
 */
export function lagoonWaterDistance(x: number, z: number): number {
  if (x < LAGOON_BOUNDS.minX || x > LAGOON_BOUNDS.maxX || z < LAGOON_BOUNDS.minZ || z > LAGOON_BOUNDS.maxZ) return Infinity;
  const lake = hypot(x - LAKE.x, z - LAKE.z) - lakeShore(Math.atan2(x - LAKE.x, z - LAKE.z));
  const lagoon = hypot(x - LAGOON.x, z - LAGOON.z) - lagoonShore(Math.atan2(x - LAGOON.x, z - LAGOON.z));
  const c = channelAt(x, z);
  const channel = c.d - (CHANNEL_HALF_START + (CHANNEL_HALF_END - CHANNEL_HALF_START) * c.t);
  return Math.min(lake, lagoon, channel);
}

/** How far (x, z) is from the Long Lake's own shore: negative inside it. */
export function lakeShoreDistance(x: number, z: number): number {
  return hypot(x - LAKE.x, z - LAKE.z) - lakeShore(Math.atan2(x - LAKE.x, z - LAKE.z));
}

/** True on the water of the lake, the lagoon or the channel (or within `margin` of it). */
export function inLagoonWater(x: number, z: number, margin = 0): boolean {
  return lagoonWaterDistance(x, z) < margin;
}

/** Hashenza, the city on the lagoon. */
export const HASHENZA = { name: "Hashenza", center: { x: LAGOON.x, z: LAGOON.z } };
