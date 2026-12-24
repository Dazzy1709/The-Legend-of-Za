// src/content/cities/kushtar/streets.ts
// The capital's street plan — the grid of streets, the two main avenues through the plaza, their sidewalks and the ring road inside
// the wall — as plain numbers, so both the builder (CityBuilder draws them) and the ground under people's feet (TerrainBuilder's
// sampleGroundHeight) know it: the streets lie a little above the ground and their sidewalks a curb higher, and whoever walks on
// them stands on them, not in them.

export const CELL_SIZE = 25; // spacing between street grid lines — bigger blocks, more breathing room
export const STREET_HALF_WIDTH = 3; // ordinary street
export const MAIN_AVENUE_HALF_WIDTH = 6.5; // the two cobblestone streets running through the plaza (x=0, z=0) — widened from 3.4 for a proper grand-boulevard feel
export const SIDEWALK_WIDTH = 5;
/** The row houses' lots behind the main avenues' sidewalks: this deep, paved like the sidewalk wherever a house doesn't cover it. */
export const AVENUE_FRONTAGE_LOT_DEPTH = 7;
export const MINOR_SIDEWALK_WIDTH = 1.2; // very tiny sidewalk given to every ordinary (non-avenue) street — a curb strip, not a full boulevard sidewalk
export const CITY_SPAN = 240; // the capital's size — the wall, ring road and every district scale from this (was 205: the city grew by a ring of new blocks)
export const GRID_HALF = Math.ceil(CITY_SPAN / CELL_SIZE);

export const WALL_RADIUS = CITY_SPAN + 4;
export const WALL_DEPTH = 2.6;
/**
 * The ring road running round the inside of the wall, from the wall
 * inward: a small gap, a sidewalk, the road, another sidewalk. Every
 * street of the grid ends on the road's centerline.
 */
export const RING_WALL_GAP = 1.2;
export const RING_SIDEWALK_WIDTH = 2.5;
export const RING_ROAD_WIDTH = 7;
export const RING_ROAD_RADIUS = WALL_RADIUS - WALL_DEPTH / 2 - RING_WALL_GAP - RING_SIDEWALK_WIDTH - RING_ROAD_WIDTH / 2;
/** Inner edge of the ring's inner sidewalk. */
export const RING_INNER_EDGE = RING_ROAD_RADIUS - RING_ROAD_WIDTH / 2 - RING_SIDEWALK_WIDTH;

/** How far above the ground the streets' surface lies, and the sidewalks' (a curb above the street). */
export const ROAD_LIFT = 0.07;
export const SIDEWALK_LIFT = 0.17;

/** Half-length of a straight grid street at `offset` from the center line, so it ends exactly on the ring road's centerline (0 if it misses the ring). */
export function streetHalfLength(offset: number): number {
  return Math.sqrt(Math.max(0, RING_ROAD_RADIUS * RING_ROAD_RADIUS - offset * offset));
}

/**
 * How far above the ground what's underfoot at (x, z) in the capital lies, beyond what's laid on it as the villages' lanes are (see
 * pavedGround's pavedLift): nothing now — the grid of kerbed streets and sidewalks is gone; the capital's streets are lanes (plan.ts).
 */
export function cityPavingLift(_x: number, _z: number): number {
  return 0;
}
