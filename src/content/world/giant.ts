// src/content/world/giant.ts
// The Sleeping Giant: the mountain "like a man lying on his back" west of
// the river, where Benjamin Haze carried the Holy Za (see the story). Seen
// from the north road its skyline is a man's profile — feet, knees, belly,
// a broad chest, then chin, nose and brow against the western range.
//
// The way up is a journey: over a stone bridge across the river north of
// Splifford, out across the meadows to his feet, switchbacks up his flank
// to High Haven (a hamlet on a shelf), on up into the snow to a cave in his
// side — through the caves inside him — out near the top, and up the great
// stair to the shrine on his chest where the Holy Za sits.
//
// Shapes only (no terrain code here — geography and TerrainBuilder use
// these): the giant's body, the trail, the caves, the bridge and the shrine.

import { PLACE_MOVES, shiftOf } from "../../../shared/mapShrink";
import { hypot } from "./hypot";

/**
 * Everything below is written where the giant first lay; he's since been moved whole, nearer the capital (shared/mapShrink — the land
 * drawn in closer). Each point is moved by this as it's read in.
 */
export const GIANT_MOVED = shiftOf(PLACE_MOVES.giant);
const MOVED = GIANT_MOVED;
/** A point as written, where it is now. */
function at<T extends { x: number; z: number }>(p: T): T {
  return { ...p, x: p.x + MOVED.x, z: p.z + MOVED.z };
}

export interface GiantPoint {
  x: number;
  z: number;
}

/**
 * How much taller the giant stands than the heights below are written for
 * (they were worked out at 1×): every height on him — his body, the trail,
 * the caves, High Haven, the shrine — is lifted by it, so the way up stays
 * on his flank, only longer and steeper.
 */
const GIANT_LIFT = 0.5; // (lower again: the user asked for a smaller mountain and shrine) // (was 1.45, then 1.0: lower again — less mountain to draw; the trail, the caves, High Haven and the shrine all come down with him)
/** The land's height at his feet, where the lift starts (the trail's start, at the bridge). */
const LIFT_BASE = 10;
/** A height on the giant as worked out at 1×, lifted (see GIANT_LIFT). */
function lift(h: number): number {
  return LIFT_BASE + (h - LIFT_BASE) * GIANT_LIFT;
}

/** The body, feet (south) to crown (north): each point's height above the land and how far its slopes reach. */
export const GIANT_BODY: { x: number; z: number; h: number; w: number }[] = (
  [
    { x: -860, z: 330, h: 95, w: 210 }, // feet
    { x: -890, z: 490, h: 120, w: 245 }, // shins
    { x: -920, z: 600, h: 178, w: 245 }, // knees, drawn up
    { x: -950, z: 730, h: 140, w: 287 }, // thighs
    { x: -975, z: 835, h: 165, w: 329 }, // belly
    { x: -990, z: 970, h: 262, w: 350 }, // chest — the summit, where the shrine is
    { x: -985, z: 1100, h: 205, w: 224 }, // neck
    { x: -975, z: 1170, h: 228, w: 175 }, // chin
    { x: -985, z: 1240, h: 248, w: 133 }, // nose
    { x: -1000, z: 1310, h: 232, w: 196 }, // brow
    { x: -1020, z: 1390, h: 195, w: 231 }, // crown
  ] as const
).map((p) => at({ ...p, h: p.h * GIANT_LIFT }));

function seg(px: number, pz: number, a: GiantPoint, b: GiantPoint): { d: number; t: number } {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (pz - a.z) * dz) / len2));
  return { d: hypot(px - (a.x + dx * t), pz - (a.z + dz * t)), t };
}

/**
 * His western side — away from the trail and High Haven, which climb his east flank — falls away this much sooner than his east: a
 * narrower range. (Not round the caves in his chest: their passages run west under him and need his rock over them — see giantShape.)
 */
const WEST_REACH = 0.6;
const CAVE_GUARD = { minX: -1135 + MOVED.x, maxX: -765 + MOVED.x, minZ: 830 + MOVED.z, maxZ: 1145 + MOVED.z, margin: 60 };

/** Whether (x, z) is anywhere near the giant (a cheap first check). */
export const GIANT_BOUNDS = { minX: -1400 + MOVED.x, maxX: -560 + MOVED.x, minZ: 100 + MOVED.z, maxZ: 1650 + MOVED.z };

/**
 * The giant's own height at (x, z), added to the land: along his body each
 * part rises to its height and falls away in a rounded slope over its
 * reach. Smooth — the rock's roughness comes from the land under it.
 */
export function giantShape(x: number, z: number): number {
  if (x < GIANT_BOUNDS.minX || x > GIANT_BOUNDS.maxX || z < GIANT_BOUNDS.minZ || z > GIANT_BOUNDS.maxZ) return 0;
  let best = 0;
  for (let i = 0; i < GIANT_BODY.length - 1; i++) {
    const a = GIANT_BODY[i];
    const b = GIANT_BODY[i + 1];
    const { d, t } = seg(x, z, a, b);
    // The two ends' heights and reaches, eased between them.
    const e = t * t * (3 - 2 * t);
    const h = a.h + (b.h - a.h) * e;
    // (West of his spine — the left of the line feet to crown — his reach drawn in; eased back to full round the caves.)
    const west = (b.x - a.x) * (z - a.z) - (b.z - a.z) * (x - a.x) > 0;
    const out = Math.max(CAVE_GUARD.minX - x, x - CAVE_GUARD.maxX, CAVE_GUARD.minZ - z, z - CAVE_GUARD.maxZ, 0);
    const reach = west ? WEST_REACH + (1 - WEST_REACH) * (1 - Math.min(1, out / CAVE_GUARD.margin)) : 1;
    const w = (a.w + (b.w - a.w) * e) * reach;
    if (d >= w) continue;
    const u = d / w;
    // Rounded at the top, steepest at mid-slope, easing out at the foot.
    const fall = Math.pow(0.5 + 0.5 * Math.cos(Math.PI * u), 0.85);
    best = Math.max(best, h * fall);
  }
  return best;
}

/** Where the river is born: springs in the hills by his head (geography's RIVER_PATH starts here and runs down his east side). */
export const RIVER_SPRING = at({ x: -640, z: 1420 });

// ---------- The bridge ----------

/** The stone bridge over the river north of Splifford, where the way to the giant begins (west end, east end). */
export const GIANT_BRIDGE = { west: at({ x: -548, z: 476 }), east: at({ x: -476, z: 470 }), halfWidth: 5 };

/** Along the bridge (0 at the west end, 1 at the east) and how far off its line. */
export function onGiantBridge(x: number, z: number): { t: number; off: number } | null {
  const { d, t } = seg(x, z, GIANT_BRIDGE.west, GIANT_BRIDGE.east);
  return d <= GIANT_BRIDGE.halfWidth && t > 0 && t < 1 ? { t, off: d } : null;
}

// ---------- The trail ----------

/** A point of the way up: where it is and how high the path runs there (the ground is cut or banked to it). */
export interface TrailPoint {
  x: number;
  z: number;
  h: number;
}

// Worked out along the giant's flank at a steady one-in-seven (one-in-five once lifted — see GIANT_LIFT): from the
// bridge's west end over the meadows to his feet, a long leg north up his
// shins and thighs, back south across his knees to High Haven at the
// hairpin, and north again up his chest to the cave mouth.
// prettier-ignore
const TRAIL_POINTS: [number, number, number][] = [
  [-548, 476, 10], [-575, 488, 12.7], [-603, 503, 11.9], [-632, 517, 9.4], [-666.6, 536, 8], [-673.2, 542, 9.7],
  [-684.6, 554, 11.4], [-693.2, 566, 13], [-701, 578, 14.7], [-707.3, 590, 16.4], [-712.2, 602, 18.1], [-717.4, 614, 19.8],
  [-721.7, 626, 21.4], [-724.6, 638, 23.1], [-727, 650, 24.8], [-729.3, 662, 26.5], [-732.1, 674, 28.2], [-734.6, 686, 29.8],
  [-736.3, 698, 31.5], [-738.7, 710, 33.2], [-742.2, 722, 34.9], [-745.6, 734, 36.6], [-747.8, 746, 38.2], [-747.8, 758, 39.9],
  [-746.9, 770, 41.6], [-745.8, 782, 43.3], [-745.2, 794, 45], [-744.9, 806, 46.6], [-745.5, 818, 48.3], [-746.8, 830, 50],
  [-747.8, 842, 51.7], [-746.3, 854, 53.4], [-742.2, 866, 55], [-737.9, 878, 56.7], [-735.9, 890, 58.4], [-735.7, 902, 60.1],
  [-736.1, 914, 61.8], [-736.8, 923.6, 63.4], [-738.3, 923.6, 65.1], [-740.9, 914, 66.8], [-744, 902, 68.5], [-747.7, 890, 70.2],
  [-753.3, 878, 71.8], [-760.5, 866, 73.5], [-769.5, 854, 75.2], [-777.8, 842, 76.9], [-783.5, 830, 78.6], [-785.6, 818, 80.2],
  [-789, 806, 81.9], [-794.1, 794, 83.6], [-800.2, 782, 85.3], [-806.3, 770, 87], [-811.1, 758, 88.6], [-813.6, 746, 90.3],
  [-813.8, 734, 92], [-813.3, 722, 93.7], [-811.9, 710, 95.4], [-809.9, 698, 97], [-808.4, 686, 98.7], [-807.6, 674, 100.4],
  [-806.8, 662, 102.1], [-806.3, 650, 103.8], [-806.4, 638, 105.4], [-807.8, 626, 107.1], [-809.7, 614, 108.8], [-811.7, 602, 110.5],
  [-814.2, 590, 112.2], [-817.7, 578, 113.8], [-821.6, 566, 115.5], [-825.3, 554, 117.2], [-830.2, 542, 118.9], [-833.1, 537.2, 120.6],
  [-833.4, 542, 121.8], [-831.9, 554, 123.5], [-831.4, 566, 125.2], [-830.6, 578, 126.9], [-830.3, 590, 128.6], [-831.6, 602, 130.2],
  [-833.3, 614, 131.9], [-835.3, 626, 133.6], [-838.7, 638, 135.3], [-843.4, 650, 137], [-850, 662, 138.6], [-862.3, 674, 140.3],
  [-884.6, 686, 142], [-916.4, 698, 143.7], [-944.4, 710, 145.4], [-960, 722, 147], [-960, 734, 148.7], [-960, 746, 150.4],
  [-959.3, 758, 152.1], [-945.9, 770, 153.8], [-923.2, 782, 155.4], [-912.9, 794, 157.1], [-908.8, 806, 158.8], [-905.5, 818, 160.5],
  [-896.7, 830, 162.2], [-883.2, 842, 163.8], [-870.8, 854, 165.5], [-860.8, 866, 167.2], [-853.6, 878, 168.9], [-847.4, 890, 170.6],
  [-842.6, 902, 172.2], [-839, 914, 173.9], [-837.4, 923.6, 175.6], [-836.6, 928, 177],
];

/** The trail from the bridge up to the lower cave mouth. */
export const GIANT_TRAIL: TrailPoint[] = TRAIL_POINTS.map(([x, z, h]) => at({ x, z, h: lift(h) }));

// ---------- The caves ----------

/** A point along the caves: where the passage runs, its floor's height, its half-width and its height. */
export interface CaveNode {
  x: number;
  z: number;
  floor: number;
  w: number;
  h: number;
}

/**
 * The caves through the giant: in at a mouth in his side (above the
 * snowline), along a passage to a crystal hall, round and up to a second
 * hall, and out of a mouth near the top, below the shrine. The first and
 * last points lie outside, where the trail meets each mouth.
 */
export const CAVE: CaveNode[] = (
  [
    { x: -836.6, z: 928, floor: 177, w: 4.6, h: 5.2 },
    { x: -850, z: 927, floor: 177.5, w: 4.6, h: 5.2 }, // the lower mouth
    { x: -890, z: 925, floor: 181, w: 4.8, h: 5.4 },
    { x: -935, z: 910, floor: 186, w: 12, h: 10 }, // the crystal hall
    { x: -975, z: 925, floor: 192, w: 5, h: 5.8 },
    { x: -1010, z: 955, floor: 200, w: 4.8, h: 5.4 },
    { x: -1040, z: 990, floor: 208, w: 10, h: 9 }, // the upper hall
    { x: -1050, z: 1030, floor: 214, w: 4.8, h: 5.2 },
    { x: -1042, z: 1055, floor: 222, w: 4.6, h: 5.2 }, // the upper mouth
    { x: -1035, z: 1068, floor: 225, w: 4.6, h: 5.2 },
  ] as CaveNode[]
).map((c) => at({ ...c, floor: lift(c.floor) }));
/** The mouths: the cave is under the mountain between these two points of CAVE. */
export const CAVE_LOWER_MOUTH = 1;
export const CAVE_UPPER_MOUTH = CAVE.length - 2;

/** Where (x, z) is along the caves: the nearest stretch, how far along and off it, and the passage's measures there. */
export function caveAt(x: number, z: number): { index: number; t: number; d: number; floor: number; w: number; h: number } | null {
  if (x < -1075 + MOVED.x || x > -825 + MOVED.x || z < 890 + MOVED.z || z > 1085 + MOVED.z) return null;
  let best: { index: number; t: number; d: number } | null = null;
  for (let i = 0; i < CAVE.length - 1; i++) {
    const r = seg(x, z, CAVE[i], CAVE[i + 1]);
    if (!best || r.d < best.d) best = { index: i, t: r.t, d: r.d };
  }
  if (!best) return null;
  const a = CAVE[best.index];
  const b = CAVE[best.index + 1];
  const e = best.t * best.t * (3 - 2 * best.t); // the halls swell and narrow smoothly
  return { ...best, floor: a.floor + (b.floor - a.floor) * best.t, w: a.w + (b.w - a.w) * e, h: a.h + (b.h - a.h) * e };
}

/**
 * The cave floor under someone at (x, z) whose feet are at height y — or
 * null if they aren't in the caves (on the mountain above them, say: the
 * land's surface and the caves under it are told apart by height).
 */
export function caveFloorAt(x: number, z: number, y: number): number | null {
  const c = caveAt(x, z);
  if (!c || c.d > c.w - 0.35) return null;
  // Between the mouths only (outside them the trail's own ground is the floor).
  if (c.index < CAVE_LOWER_MOUTH || c.index >= CAVE_UPPER_MOUTH) return null;
  return y > c.floor - 3 && y < c.floor + c.h + 0.5 ? c.floor : null;
}

// ---------- The shrine ----------

/** The shrine on the giant's chest: its centre, its ground's height, and the level ground round it. */
export const SHRINE = at({ x: -990, z: 962, h: lift(271), radius: 30, blend: 24 });

/** The great stair: from the upper cave mouth up to the edge of the shrine's ground. */
export const GIANT_STAIRS: TrailPoint[] = (() => {
  const from = CAVE[CAVE.length - 1];
  const dx = from.x - SHRINE.x;
  const dz = from.z - SHRINE.z;
  const len = hypot(dx, dz);
  return [
    { x: from.x, z: from.z, h: from.floor },
    { x: SHRINE.x + (dx / len) * (SHRINE.radius - 2), z: SHRINE.z + (dz / len) * (SHRINE.radius - 2), h: SHRINE.h },
  ];
})();

/** Every stretch of the way the ground is shaped to: the trail to the lower mouth, and from the upper mouth up the stair. */
const WAY: TrailPoint[][] = [
  [...GIANT_TRAIL, ...CAVE.slice(0, CAVE_LOWER_MOUTH + 1).map((c) => ({ x: c.x, z: c.z, h: c.floor }))],
  [...CAVE.slice(CAVE_UPPER_MOUTH).map((c) => ({ x: c.x, z: c.z, h: c.floor })), GIANT_STAIRS[1]],
];

/** The way's two lines (lower trail, upper stair) — for drawing it on the maps. */
export const GIANT_WAY: GiantPoint[][] = WAY;

/** The nearest point of the way up to (x, z): how far off it is and the path's height there. Null far from the giant. */
export function giantWayAt(x: number, z: number): { d: number; h: number } | null {
  if (x < -1075 + MOVED.x || x > -530 + MOVED.x || z < 455 + MOVED.z || z > 1090 + MOVED.z) return null;
  let best: { d: number; h: number } | null = null;
  for (const line of WAY) {
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i];
      const b = line[i + 1];
      // A quick reject before the exact distance.
      if (Math.min(a.x, b.x) - x > 30 || x - Math.max(a.x, b.x) > 30 || Math.min(a.z, b.z) - z > 30 || z - Math.max(a.z, b.z) > 30) continue;
      const r = seg(x, z, a, b);
      if (!best || r.d < best.d) best = { d: r.d, h: a.h + (b.h - a.h) * r.t };
    }
  }
  return best;
}

// ---------- High Haven ----------

/** High Haven, the hamlet on the giant's shins: at the trail's hairpin — in from the north along one leg, out to the north along the next. */
export const HIGH_HAVEN = at({ x: -833, z: 537, h: lift(120.6) });

// ---------- Snow ----------

/** How snowy it is at (x, z) on the giant, 0..1: none at his feet, light at High Haven, deep from the cave mouth up. */
export function giantSnow(x: number, z: number): number {
  const g = giantShape(x, z);
  if (g <= 70 * GIANT_LIFT) return 0;
  const u = Math.min(1, (g - 70 * GIANT_LIFT) / (90 * GIANT_LIFT));
  return u * u * (3 - 2 * u);
}

// ---------- Who's on the way ----------

/** Where enemies wait along the way up (see GameEngine's mountain encounters): how many, and how much tougher than usual. */
/** The nearest point on the way up to (x, z), and which way the way runs there (a unit vector). */
export function giantWayPoint(x: number, z: number): { x: number; z: number; dx: number; dz: number } {
  let best = { d: Infinity, x, z, dx: 0, dz: 1 };
  for (const line of WAY) {
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i];
      const b = line[i + 1];
      const r = seg(x, z, a, b);
      if (r.d >= best.d) continue;
      const len = hypot(b.x - a.x, b.z - a.z) || 1;
      best = { d: r.d, x: a.x + (b.x - a.x) * r.t, z: a.z + (b.z - a.z) * r.t, dx: (b.x - a.x) / len, dz: (b.z - a.z) / len };
    }
  }
  return { x: best.x, z: best.z, dx: best.dx, dz: best.dz };
}

/**
 * The Gatekeeper: a mutant twice the size of any other in the wilds, on the giant's foot just off the trail where it starts to climb
 * (on the mountain's side of it) — the way up goes past him. He faces down the trail, toward the bridge. See GameEngine.updateGatekeeper.
 */
export const GATEKEEPER = { ...at({ x: -692, z: 559 }), toward: at({ x: -640, z: 512 }) };

/** Where bands wait on the way up — each stands on the path itself (see GameEngine.updateGiantEncounters), at the point of it nearest these. */
export const GIANT_ENCOUNTERS: { x: number; z: number; count: number; levelBonus: number }[] = (
  [
    { x: -640, z: 505, count: 2, levelBonus: 0 }, // the meadow before his feet
    { x: -742, z: 800, count: 2, levelBonus: 0 }, // the first leg
    { x: -770, z: 870, count: 3, levelBonus: 0 }, // above the first hairpin
    { x: -836, z: 640, count: 3, levelBonus: 1 }, // past High Haven
    { x: -880, z: 800, count: 3, levelBonus: 1 }, // the snowfields
    { x: -842, z: 905, count: 2, levelBonus: 1 }, // the cave mouth's guards
    { x: -1028, z: 1078, count: 3, levelBonus: 1 }, // the foot of the great stair
  ] as { x: number; z: number; count: number; levelBonus: number }[]
).map(at);
