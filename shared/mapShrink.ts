// shared/mapShrink.ts
// Eladoria drawn in closer: the land was ~1.9 km from the capital to the coast, most of it empty country between the places. Now
// everything past the capital's own fields is pulled in toward it (to ~0.6 of its distance out there), so the island is about two
// thirds the size — less land to draw, and the places nearer each other.
//
// Each place keeps its shape and is moved whole (its new middle below); the open country between them — the roads' and the river's
// bends, the scattered spots — is pulled in by `spread`. Shared, so an older save's positions can be moved the same way (shared/save).
// No imports here — this file must stay usable from any runtime.

export interface MapPoint {
  x: number;
  z: number;
}

/** Out to here from the capital's middle nothing moves (the city, its moat, its fields, the watchtower and the west road's start). */
export const HOME_RADIUS = 360;
/** Past it, distances out are this much of what they were. (0.6 until save v6 — drawn in once more, everything a little closer.) */
export const MAP_SHRINK = 0.5;
/** What it was before (save v5 and older), for moving those saves' positions and the places set by hand at it. */
export const OLD_MAP_SHRINK = 0.6;

/** How far out a place that was `r` from the capital's middle is now. */
export function spreadRadius(r: number): number {
  return r <= HOME_RADIUS ? r : HOME_RADIUS + (r - HOME_RADIUS) * MAP_SHRINK;
}

/** Where a point of the open country (as it was laid out) is now: pulled in toward the capital along its bearing. */
export function spread(x: number, z: number): MapPoint {
  const r = Math.hypot(x, z);
  if (r <= HOME_RADIUS) return { x, z };
  const f = spreadRadius(r) / r;
  return { x: x * f, z: z * f };
}

/** A place moved whole: its middle as it was laid out (`from`), where it is now (`to`), and how far round it moves with it (`radius`, for old saves). */
export interface PlaceMove {
  from: MapPoint;
  to: MapPoint;
  radius: number;
}

const pulled = (x: number, z: number, radius: number): PlaceMove => ({ from: { x, z }, to: spread(x, z), radius });
const placed = (from: MapPoint, to: MapPoint, radius: number): PlaceMove => ({ from, to, radius });

/** A point of the land as it was at the old shrink (OLD_MAP_SHRINK), drawn in to the present one along its bearing. */
export function redrawn(x: number, z: number): MapPoint {
  const r = Math.hypot(x, z);
  if (r <= HOME_RADIUS) return { x, z };
  const f = (HOME_RADIUS + ((r - HOME_RADIUS) * MAP_SHRINK) / OLD_MAP_SHRINK) / r;
  return { x: x * f, z: z * f };
}

/** Where each place went. Most simply pulled in; a few set by hand where pulling would crowd them into their neighbours. */
export const PLACE_MOVES = {
  splifford: pulled(-520, -470, 210), // (its harbour, decks, Hempford's bridge and the river's bends round it with it)
  /** The Sleeping Giant — moved by where its bridge over the river went (all of him, his trail, caves and High Haven). */
  giant: pulled(-512, 473, 0),
  /** The Long Lake, Hashenza's lagoon and channel, and the great bridge's landing — moved by where the lake went. */
  lake: pulled(-640, -1120, 0),
  blazington: pulled(-250, 1350, 260),
  blazeberg: pulled(1050, 1050, 260),
  ganjagrad: pulled(1450, -150, 260),
  dankonia: pulled(150, -1400, 260),
  /** Hempford: kept off its bridge (a pulled-in Hempford would sit on the river), the Battle Area out of its way. */
  hempford: placed({ x: -835, z: -282 }, redrawn(-690, -200), 130),
  battle: placed({ x: -1200, z: -220 }, redrawn(-900, -90), 180),
  /** The Lost Haze Ruins: north of where pulling put them, clear of the lake and the lagoon. */
  ruins: placed({ x: -1290, z: -1050 }, redrawn(-1060, -640), 240), // (further west, out toward the coast — 2026-11-27; was redrawn(-960, -600))
};

/**
 * Splifford moved again (save v5): over the river, south-west, between Hempford, the Lost Haze Ruins and the Long Lake — so the walk
 * to the capital is a journey, by Hempford's bridge. Only the village moved: the river, Hempford's bridge and its roads stayed.
 */
export const SPLIFFORD_RESITE: PlaceMove = placed(PLACE_MOVES.splifford.to, redrawn(-660, -460), 150);

/** The Snow Dome stays where it stood from Ganjagrad (its gate faces the town). */
export const SNOW_DOME_MOVE: PlaceMove = placed({ x: 1530, z: 230 }, { x: PLACE_MOVES.ganjagrad.to.x + 80, z: PLACE_MOVES.ganjagrad.to.z + 380 }, 160);

/** How far a place moved. */
export function shiftOf(move: PlaceMove): MapPoint {
  return { x: move.to.x - move.from.x, z: move.to.z - move.from.z };
}

/** The giant's region as laid out (a box round him, his trail and his bridge) and the lake's (round the lake, lagoon and channel). */
const GIANT_BOX = { minX: -1400, maxX: -470, minZ: 100, maxZ: 1750 };
const LAKE_AREA = { x: -800, z: -1300, radius: 700 };

/**
 * Where a point of the old, larger land is now (for positions in older saves): moved with the place it's in, else pulled in with
 * the open country.
 */
export function relocate(x: number, z: number): MapPoint {
  const moves: PlaceMove[] = [...Object.values(PLACE_MOVES), SNOW_DOME_MOVE];
  for (const m of moves) {
    if (m.radius > 0 && Math.hypot(x - m.from.x, z - m.from.z) < m.radius) return { x: x + m.to.x - m.from.x, z: z + m.to.z - m.from.z };
  }
  const by = (m: PlaceMove): MapPoint => ({ x: x + m.to.x - m.from.x, z: z + m.to.z - m.from.z });
  if (x > GIANT_BOX.minX && x < GIANT_BOX.maxX && z > GIANT_BOX.minZ && z < GIANT_BOX.maxZ) return by(PLACE_MOVES.giant);
  if (Math.hypot(x - LAKE_AREA.x, z - LAKE_AREA.z) < LAKE_AREA.radius) return by(PLACE_MOVES.lake);
  return spread(x, z);
}
