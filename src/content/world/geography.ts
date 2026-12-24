// src/content/world/geography.ts
// Where things are in Eladoria outside the capital's walls: the river town
// of Splifford, the river that wraps round it (it comes down from the
// northern mountains — "where the river is born"), its little harbour, the
// dirt road to Kushtar's west gate, and the old watchtower on that road.
//
// Everything is in world coordinates (x east, z north). The terrain
// (babylon/world/TerrainBuilder) flattens the village and carves the river
// from these; the village, water and road are built from them too
// (babylon/world/VillageBuilder, RiverBuilder), so moving the town is a
// change here only.

import { PLACE_MOVES, SPLIFFORD_RESITE, shiftOf, spread, spreadRadius, type MapPoint } from "../../../shared/mapShrink";
import { COAST_MAX, COAST_MIN, coastAt, outsideEladoria } from "./coast";
import { GIANT_BRIDGE, GIANT_MOVED, HIGH_HAVEN, RIVER_SPRING, SHRINE, giantShape, giantSnow, giantWayAt } from "./giant";
import { LAGOON, LAKE_MOVED, inLagoonWater, lagoonWaterDistance } from "./lagoon";
import { MAINLAND_PLAZA, MAIN_BRIDGE, inHashenza } from "./hashenza";
import { hypot } from "./hypot";
import { TRAIL_HALF_WIDTH, addTrailLines, distanceToTrail, trailLines } from "./trails";

export interface Point {
  x: number;
  z: number;
}

/** The middle of Splifford — its little square: down the river south-west of the capital, ~565 m from Kushtar. */
export const SPLIFFORD_CENTER: Point = SPLIFFORD_RESITE.to;
/** Where Splifford stood till it moved over the river: the river's bends and Hempford's bridge are still laid out round it. */
const OLD_SPLIFFORD: Point = SPLIFFORD_RESITE.from;
/** A point given from Splifford's old square (east, north) — the river's bends that went round it. */
const byOldSplifford = (east: number, north: number): Point => ({ x: OLD_SPLIFFORD.x + east, z: OLD_SPLIFFORD.z + north });

// ---------- The brook and the ponds (filled in further down, once the towns are placed: declared here, so nothing reads them before they exist) ----------

/** A small stream's half width (m), and how deep its bed lies under its banks. */
export const BROOK_HALF_WIDTH = 1.6;
export const BROOK_DEPTH = 0.95;
/** The brook from Hashenza's water east across the south of the land to the sea (its centreline, about 4 m a point). */
export let BROOK_LINE: Point[] = [];
/** Little ponds out in the country: middle and radius. */
export let PONDS: { x: number; z: number; r: number }[] = [];
let brookCells = new Map<number, number[]>();
const BROOK_CELL = 40;
/** How far (x, z) is from the brook's middle (Infinity if not near it at all). */
export function distanceToBrook(x: number, z: number): number {
  const list = brookCells.get(Math.floor(x / BROOK_CELL) * 4096 + Math.floor(z / BROOK_CELL));
  if (!list) return Infinity;
  let best = Infinity;
  for (const i of list) {
    const a = BROOK_LINE[i];
    const b = BROOK_LINE[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, hypot(x - (a.x + dx * t), z - (a.z + dz * t)));
  }
  return best;
}
/** The nearest point of the brook to (x, z): how far, and the segment it's on (null if not near it at all). */
export function nearestOnBrook(x: number, z: number): { dist: number; index: number; t: number } | null {
  const list = brookCells.get(Math.floor(x / BROOK_CELL) * 4096 + Math.floor(z / BROOK_CELL));
  if (!list) return null;
  let best = Infinity;
  let index = -1;
  let along = 0;
  for (const i of list) {
    const a = BROOK_LINE[i];
    const b = BROOK_LINE[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    const d = hypot(x - (a.x + dx * t), z - (a.z + dz * t));
    if (d < best) {
      best = d;
      index = i;
      along = t;
    }
  }
  return index < 0 ? null : { dist: best, index, t: along };
}
/** Sets the brook's line, and the cells distanceToBrook looks it up by (each segment listed out to BROOK_REACH round it). */
const BROOK_REACH = 64;
function setBrookLine(out: Point[]) {
  BROOK_LINE = out;
  const cells = new Map<number, number[]>();
  for (let i = 0; i + 1 < out.length; i++) {
    const a = out[i];
    for (let cx = Math.floor((a.x - BROOK_REACH) / BROOK_CELL); cx <= Math.floor((a.x + BROOK_REACH) / BROOK_CELL); cx++)
      for (let cz = Math.floor((a.z - BROOK_REACH) / BROOK_CELL); cz <= Math.floor((a.z + BROOK_REACH) / BROOK_CELL); cz++) {
        const key = cx * 4096 + cz;
        const list = cells.get(key);
        if (list) list.push(i);
        else cells.set(key, [i]);
      }
  }
  brookCells = cells;
}
/** The pond at (x, z) and how far in from its edge, if any. */
export function pondAt(x: number, z: number, margin = 0): { x: number; z: number; r: number } | null {
  for (const p of PONDS) if (hypot(x - p.x, z - p.z) < p.r + margin) return p;
  return null;
}

/**
 * Eladoria is an island: its coast (content/world/coast) lies about 1.27 km out from the capital's middle, reaching out round the
 * giant and the places near it, the land shelving down into the sea there (TerrainBuilder); the sea (RiverBuilder's) runs on to the
 * horizon.
 */
export { COAST_MAX, COAST_MIN, COAST_RADIUS, coastAt } from "./coast";

// The land was drawn in closer (shared/mapShrink): the points below are written where things first lay, and moved as they're read —
// the open country's pulled in toward the capital (spread), and what belongs to a place moves with it.
const SPLIFFORD_MOVED = shiftOf(PLACE_MOVES.splifford);
/** A point by Splifford, as written, where it is now. */
const bySplifford = (x: number, z: number): Point => ({ x: x + SPLIFFORD_MOVED.x, z: z + SPLIFFORD_MOVED.z });
/** A point by the giant, as written, where it is now. */
const byGiant = (x: number, z: number): Point => ({ x: x + GIANT_MOVED.x, z: z + GIANT_MOVED.z });
/** A point of the river's way from Splifford down to the lake, as written: moved part with the one, part with the other. */
function towardLake(x: number, z: number): Point {
  const t = Math.min(1, Math.max(0, (PLACE_MOVES.splifford.from.z - z) / (PLACE_MOVES.splifford.from.z - PLACE_MOVES.lake.from.z)));
  return { x: x + SPLIFFORD_MOVED.x + (LAKE_MOVED.x - SPLIFFORD_MOVED.x) * t, z: z + SPLIFFORD_MOVED.z + (LAKE_MOVED.z - SPLIFFORD_MOVED.z) * t };
}
/** The open country, as written, where it is now. */
const pulled = (x: number, z: number): Point => spread(x, z);

/** A spot in Splifford, given relative to its square (east, north). */
export function inSplifford(east: number, north: number): Point {
  return { x: SPLIFFORD_CENTER.x + east, z: SPLIFFORD_CENTER.z + north };
}

/** The village ground is flat out to here... */
export const SPLIFFORD_FLAT_RADIUS = 84;
/** ...and blends back into the wilds by here. */
export const SPLIFFORD_BLEND_RADIUS = 138;
/** Nothing wild (trees, enemies roaming in) within this of the square. */
export const SPLIFFORD_CLEAR_RADIUS = 128;

/**
 * The one great river, through the whole of the kingdom, coast to coast: in from the sea on the north shore, past the foot of the
 * Sleeping Giant (under its stone bridge) and on south to Splifford, down its west side, bending east along its south side, then away
 * south-west into the Long Lake, and out by Hashenza's lagoon and its channel to the sea again.
 * Smoothly interpolated between these points.
 */
export const RIVER_PATH: Point[] = [
  // Its mouth on the north shore, out past the coast…
  { x: -628, z: 1640 },
  { x: -590, z: 1480 },
  // …down past the springs in the hills by the giant's head…
  RIVER_SPRING,
  byGiant(-600, 1290),
  byGiant(-580, 1150),
  byGiant(-545, 860),
  // …under the giant's bridge (GIANT_BRIDGE spans it here)…
  byGiant(-514, 590),
  pulled(-510, 370),
  // …and on south through the meadows to Splifford.
  pulled(-528, 170),
  pulled(-556, -40),
  pulled(-580, -220),
  byOldSplifford(-66, 140),
  byOldSplifford(-63, 40),
  byOldSplifford(-60, -18),
  byOldSplifford(-48, -50),
  byOldSplifford(-14, -64),
  byOldSplifford(36, -68),
  byOldSplifford(78, -92),
  // …then south-west, away through the meadows into the Long Lake (content/world/lagoon).
  towardLake(-430, -665),
  towardLake(-458, -785),
  towardLake(-515, -885),
  towardLake(-575, -965),
  towardLake(-610, -1030),
];
/** Half the river's width (water), and the sloping bank beyond it. */
export const RIVER_HALF_WIDTH = 15;
export const RIVER_BANK_WIDTH = 11;
/** How deep the bed sits below the water at the middle. */
export const RIVER_DEPTH = 2.4;
/** Water is drawn this far from the village — the whole river, from the mountains down. */
export const RIVER_DRAW_RADIUS = 2600;

/** Splifford's harbour: a round basin opening off the river on the village's west edge. */
export const HARBOR_CENTER: Point = inSplifford(-44, -8);
/** (0: Splifford has no harbour since it moved off the river — see HARBOR_CENTER's uses.) */
export const HARBOR_RADIUS = 0;

/**
 * Splifford's wooden decks you can walk on, over the harbour's water: the
 * quay along its east rim, the long pier, and a short jetty. (Their height
 * is the village's, plus a step — see TerrainBuilder.sampleGroundHeight.)
 */
export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}
function rectIn(eastMin: number, eastMax: number, northMin: number, northMax: number): Rect {
  return { minX: SPLIFFORD_CENTER.x + eastMin, maxX: SPLIFFORD_CENTER.x + eastMax, minZ: SPLIFFORD_CENTER.z + northMin, maxZ: SPLIFFORD_CENTER.z + northMax };
}
export const DECKS: Rect[] = []; // (the quay, pier and jetty went with the harbour)
void rectIn;
/** How far the decks stand above the village ground. */
export const DECK_HEIGHT = 0.35;

export function onDeck(x: number, z: number): boolean {
  return DECKS.some((d) => x >= d.minX && x <= d.maxX && z >= d.minZ && z <= d.maxZ);
}

/** The dirt road from Splifford's east edge to Kushtar's west gate. */
// Winding the long way round: down off the village, past the ambush spot (Chapter Two) below the watchtower, a bend north round the
// hillside and down to the west gate.
export const KUSHTAR_ROAD: Point[] = [
  // From the east end of Hempford's bridge (Splifford's road comes to its west end, over the river)…
  bySplifford(-543, -300),
  bySplifford(-528, -300.5),
  bySplifford(-505, -296),
  // …north-east up the river's side, well clear of it…
  pulled(-398, -225),
  pulled(-386, -120),
  pulled(-374, -30),
  pulled(-362, 30),
  // …to the stretch below the watchtower, where Chapter Two's ambush waits, and on to the west gate.
  { x: -350, z: 62 },
  { x: -327, z: 49 },
  { x: -303, z: 41 },
  // (Round onto the bridge's line well before the moat — it ran along beside the bridge before, and met the water off its end.)
  { x: -305, z: 22 },
  { x: -298, z: 6 },
  { x: -286, z: 0 },
  { x: -262, z: 0 },
  { x: -249, z: 0 },
];
export const ROAD_HALF_WIDTH = 2.8;

/** The old watchtower on a rise north of the road, halfway to Kushtar — clear of the country road north (it once stood right on it). */
export const WATCHTOWER: Point = { x: -292, z: 92 };

// ---------- Shapes, shared by the terrain, builders and spawners ----------

/** Catmull-Rom points along a path, about `spacing` metres apart. */
export function samplePath(path: Point[], spacing: number): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < path.length - 1; i++) {
    const p0 = path[Math.max(0, i - 1)];
    const p1 = path[i];
    const p2 = path[i + 1];
    const p3 = path[Math.min(path.length - 1, i + 2)];
    const steps = Math.max(1, Math.ceil(hypot(p2.x - p1.x, p2.z - p1.z) / spacing));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: f(p0.x, p1.x, p2.x, p3.x), z: f(p0.z, p1.z, p2.z, p3.z) });
    }
  }
  out.push(path[path.length - 1]);
  return out;
}

/**
 * The river's centreline, finely sampled (the terrain measures distances to it). Laid out as the path says, then given a river's own wander: long slow bends either way,
 * and none where something's built across or beside it (its bridges, Splifford and its harbour).
 */
export const RIVER_LINE: Point[] = (() => {
  const line = samplePath(RIVER_PATH, 4);
  const fixed = [GIANT_BRIDGE.west, GIANT_BRIDGE.east, bySplifford(-584, -298)].map((p) => ({ ...p, r: 95 }));
  fixed.push({ ...OLD_SPLIFFORD, r: 210 });
  let along = 0;
  return line.map((p, i) => {
    if (i) along += hypot(p.x - line[i - 1].x, p.z - line[i - 1].z);
    const prev = line[Math.max(0, i - 1)];
    const next = line[Math.min(line.length - 1, i + 1)];
    const len = hypot(next.x - prev.x, next.z - prev.z) || 1;
    let free = 1;
    for (const f of fixed) {
      const d = hypot(p.x - f.x, p.z - f.z);
      const k = Math.max(0, Math.min(1, (d - f.r) / 110));
      free = Math.min(free, k * k * (3 - 2 * k));
    }
    const wander = (15 * Math.sin(along * 0.0105 + 0.6) + 9 * Math.sin(along * 0.0262 + 2.1) + 4 * Math.sin(along * 0.061 + 4.4)) * free;
    return { x: p.x + (-(next.z - prev.z) / len) * wander, z: p.z + ((next.x - prev.x) / len) * wander };
  });
})();

// ---------- The other towns of Eladoria ----------

/** Where a town sits, how much ground it levels and keeps clear, and which way its main street runs out to the road. */
export interface TownSite {
  id: "blazeberg" | "dankonia" | "ganjagrad" | "blazington";
  center: Point;
  /** Flat ground out to here, blending back into the land by blendRadius. */
  flatRadius: number;
  blendRadius: number;
  /** No wild trees or roaming enemies within this. */
  clearRadius: number;
  /** Bearing (radians, 0 = north, clockwise) from the centre along the main street — where the road comes in. */
  mainBearing: number;
  /** A lake in the town (east/north of the centre, radius). */
  lake?: { east: number; north: number; radius: number };
}

/**
 * The Battle Area: a small ruined walled city (about a quarter of Kushtar — packed tight with enemies), out in the open country west of the river — between High Haven, Hashenza
 * and Splifford. Nobody lives there; it's full of enemies of every wild kind, all a level or two above the player (EnemyManager's
 * trySpawnBattle). Its middle, its wall, the level ground round it and how far it keeps the wilds off.
 */
export const BATTLE_AREA = { center: PLACE_MOVES.battle.to as Point, wallRadius: 72, flatRadius: 96, blendRadius: 165, clearRadius: 125 }; // (was 120 across: 40% smaller)

/**
 * Its one gate (on the east, toward Splifford and the capital) — always shut: the way in is the Survival Challenge, started there.
 * Where the player stands outside it, where a challenge puts him inside, and the little hut by the gate inside where one is ended.
 */
export const BATTLE_GATE = gateOf(BATTLE_AREA, Math.PI / 2);

/** An arena's gate, on `bearing` from its middle: outside it, inside it, and the little hut by it inside (and its door). */
function gateOf(area: { center: Point; wallRadius: number }, bearing: number) {
  const { center: c, wallRadius: r } = area;
  const at = (d: number, side = 0): Point => ({ x: c.x + Math.sin(bearing) * d + Math.cos(bearing) * side, z: c.z + Math.cos(bearing) * d - Math.sin(bearing) * side });
  return { bearing, outside: at(r + 7), inside: at(r - 16), hut: at(r - 13, 15), hutDoor: at(r - 13, 11.2) };
}

/** The Survival Challenge's arena: the Battle Area, with its gate, where a challenge is begun and ended. */
export interface ArenaSite {
  id: "battle";
  name: string;
  center: Point;
  wallRadius: number;
  gate: ReturnType<typeof gateOf>;
}
export const ARENAS: ArenaSite[] = [{ id: "battle", name: "the Battle Area", center: BATTLE_AREA.center, wallRadius: BATTLE_AREA.wallRadius, gate: BATTLE_GATE }];
export const BATTLE_ARENA = ARENAS[0];

/**
 * The Wyvern's Rest: the open country in the island's south-east where the Obsidian Wyvern sleeps (see combat/DragonBoss) — the
 * widest empty stretch on the island. `radius`: the fight's ring; the land's level out to `flatRadius` and nothing wild grows, stands
 * or roams inside `clearRadius`, so there's nothing for a beast 31 m long to walk through.
 */
export const WYVERN_REST = { center: { x: 676, z: -500 } as Point, radius: 80, flatRadius: 88, blendRadius: 125, clearRadius: 94 };

/** Whether (x, z) is on the wyvern's ground (`margin` further out). */
export function inWyvernRest(x: number, z: number, margin = 0): boolean {
  return hypot(x - WYVERN_REST.center.x, z - WYVERN_REST.center.z) < WYVERN_REST.radius + margin;
}

/** Whether (x, z) is inside the Battle Area's wall (`margin` further out). */
export function inBattleArea(x: number, z: number, margin = 0): boolean {
  return ARENAS.some((a) => hypot(x - a.center.x, z - a.center.z) < a.wallRadius + margin);
}

/**
 * The Lost Haze Ruins: a basin of sand in the south-west, between Hashenza's lagoon and the mountains — the ruins of a forgotten
 * people, half buried, and in the cliff on its west side the great cave they're said to have built them for. Magic is thick in the
 * air there (mages' shields and staffs fill far faster — see MAGIC_SURGE), and only mages haunt it. On no map. Its middle, its
 * level ground (a little smaller than a town's), how far it blends back into the land, and how far it keeps the wilds off.
 */
export const LOST_RUINS = { center: PLACE_MOVES.ruins.to as Point, flatRadius: 142, blendRadius: 215, clearRadius: 180 };

/**
 * The cave under the ruins' west side: a great hall of rock below the ground (its floor `depth` under the basin's), reached by a
 * road sloping down into the ground from the east (RUINS_ROAD) through a wide arch. Over it, the sand, closed off by a ring of
 * broken wall. Its middle, its radius and height inside, its floor's depth, and its mouth (bearing from the middle, half its width,
 * its height).
 */
export const RUINS_CAVE = {
  x: LOST_RUINS.center.x - 70,
  z: LOST_RUINS.center.z + 4,
  // (Bigger since 2026-11-27 — was 46 across, 18 high, its mouth 6.2 / 11; grown toward the east, its back wall where it was (120 m out):
  // further west, the basin's rising edge came in through it.)
  radius: 52,
  height: 22,
  depth: 20,
  mouthBearing: Math.PI / 2,
  mouthHalf: 8,
  mouthHeight: 13,
};

/** The ruins' layout above ground: the avenue's line (z) and its gateway (x) in the east, the temple (north) and the ring of wall (south). */
export const RUINS_LAYOUT = {
  wayZ: LOST_RUINS.center.z + 3,
  gateX: LOST_RUINS.center.x + 116,
  temple: { x: LOST_RUINS.center.x + 18, z: LOST_RUINS.center.z + 60, w: 30, d: 22 },
  ring: { x: LOST_RUINS.center.x + 26, z: LOST_RUINS.center.z - 62, r: 13 },
};

/** The road down: from the cave's mouth (east, at its floor) out and up to the ground, this long and this wide (half). */
export const RUINS_ROAD = { from: { x: RUINS_CAVE.x + RUINS_CAVE.radius, z: RUINS_CAVE.z } as Point, length: 64, halfWidth: 7 };

/** Where (x, z) is along the road down (0 at the cave's mouth, `length` at the top) and off its middle — or null, well away from it. */
export function ruinsRoadAt(x: number, z: number): { along: number; off: number } | null {
  const along = x - RUINS_ROAD.from.x;
  const off = z - RUINS_ROAD.from.z;
  if (along < -4 || along > RUINS_ROAD.length + 10 || Math.abs(off) > RUINS_ROAD.halfWidth + 10) return null;
  return { along, off };
}

/** A clearing in the woods south of Ganjagrad, outside its walls (Chapter Four: where Aubrey Gramm waits for Clipper). */
export const GANJAGRAD_CLEARING = { x: PLACE_MOVES.ganjagrad.to.x, z: PLACE_MOVES.ganjagrad.to.z - 255, radius: 34 };

/** The crystal skull at the back of the cave, on its pillar: where it stands, and where he stands to touch it (before it, toward the mouth). */
export const RUINS_SKULL = { x: RUINS_CAVE.x - RUINS_CAVE.radius + 14, z: RUINS_CAVE.z, touch: { x: RUINS_CAVE.x - RUINS_CAVE.radius + 18.5, z: RUINS_CAVE.z } };

/** How much faster magic comes back in the ruins (×): a mage's shield, the player's staff. */
export const MAGIC_SURGE = 6;

/** Whether (x, z) is in the Lost Haze Ruins (on its level ground; `margin` further out). */
export function inLostRuins(x: number, z: number, margin = 0): boolean {
  return hypot(x - LOST_RUINS.center.x, z - LOST_RUINS.center.z) < LOST_RUINS.flatRadius + margin;
}

/** Whether (x, z) is inside the ruins' cave (`margin` further out). */
export function inRuinsCave(x: number, z: number, margin = 0): boolean {
  return hypot(x - RUINS_CAVE.x, z - RUINS_CAVE.z) < RUINS_CAVE.radius + margin;
}

/** The ceiling of the Haze Cave's hall over (x, z) for feet at `y` — or null where there's none: outside it, above its roof, or on the open road down. */
export function ruinsHallCeiling(x: number, z: number, floor: number, top: number, y: number): number | null {
  if (y >= top) return null;
  const d = hypot(x - RUINS_CAVE.x, z - RUINS_CAVE.z);
  if (d >= RUINS_CAVE.radius) return null;
  const mouth = Math.abs(z - RUINS_CAVE.z) < RUINS_ROAD.halfWidth && x > RUINS_CAVE.x;
  if (mouth && x > RUINS_CAVE.x + RUINS_CAVE.radius - 1) return null;
  const dome = floor + RUINS_CAVE.height * Math.sqrt(Math.max(0, 1 - (d / RUINS_CAVE.radius) ** 2));
  return mouth ? Math.max(dome, floor + 7) : dome;
}

/** Direction of a bearing: x east, z north. */
export function bearingDir(bearing: number): Point {
  return { x: Math.sin(bearing), z: Math.cos(bearing) };
}

/** The bearing from `from` toward `to`. */
const facing = (from: MapPoint, to: MapPoint) => Math.atan2(to.x - from.x, to.z - from.z);

// About 1 km out from the capital and 0.9-1.2 km from each other: a minute or so on the Budmobile. Each faces its road in.
const { blazington, blazeberg, ganjagrad, dankonia } = PLACE_MOVES;
/**
 * Blazeberg is gone (2026-11-26, the user: a smaller map for performance — its Blaze Fest moved to Blazington). Where it stood is kept
 * only to lay the villages out by (their names belong to their old places along the roads, which the story knows them by): no town,
 * no roads there now.
 */
const GHOST_BLAZEBERG: TownSite = { id: "blazeberg", center: blazeberg.to, flatRadius: 160, blendRadius: 310, clearRadius: 212, mainBearing: facing(blazeberg.to, { x: 40, z: 315 }) };
export const TOWN_SITES: TownSite[] = [
  // North, west of the great road and east of the river: the zen spa town.
  { id: "blazington", center: blazington.to, flatRadius: 160, blendRadius: 230, clearRadius: 212, mainBearing: facing(blazington.to, { x: 0, z: 315 }) },
  // East, at the foot of the mountains: the town of inventors.
  { id: "ganjagrad", center: ganjagrad.to, flatRadius: 160, blendRadius: 230, clearRadius: 212, mainBearing: facing(ganjagrad.to, { x: 249, z: 0 }) },
  // South: the lake town of parks and healing.
  { id: "dankonia", center: dankonia.to, flatRadius: 160, blendRadius: 230, clearRadius: 212, mainBearing: facing(dankonia.to, { x: 0, z: -249 }), lake: { east: 0, north: 0, radius: 32 } },
];

// ---------- Each town's climate ----------

/**
 * Every town has its own weather, holding over its land and fading out
 * into the countryside on the way there (the capital and Splifford keep
 * the plain changing weather):
 *
 *   snow     Ganjagrad, up against the eastern mountains: snow on the
 *            ground, roofs and trees, snowfall instead of rain, cold air.
 *   dry      Blazeberg: hot and dry — golden grass, a warm haze, a high
 *            bright sun, rain rare.
 *   humid    Dankonia: lush and damp — deep green, soft mist, often
 *            drizzling.
 *   autumn   Blazington: cool autumn — red and gold leaves, misty air.
 */
export type Climate = "snow" | "dry" | "humid" | "autumn";

export const TOWN_CLIMATES: Record<TownSite["id"], Climate> = {
  ganjagrad: "snow",
  blazeberg: "dry",
  dankonia: "humid",
  blazington: "dry", // (Blazeberg's hot, dry, golden weather — the Blaze Fest's town now; was autumn)
};

/** A town's climate holds fully to this far from its centre, and is gone by CLIMATE_FADE. */
const CLIMATE_FULL = 230;
const CLIMATE_FADE = 430;
/** Ganjagrad's snow reaches further (the user, 2026-11-27: the snowy area bigger) — full to here, gone by SNOW_FADE. */
const SNOW_FULL = 330;
const SNOW_FADE = 580;
/** The snow town's snow, for what's drawn by the shader (see HouseWear). */
export const SNOW_REACH = { full: SNOW_FULL, fade: SNOW_FADE };

function climateNoise(x: number, z: number): number {
  return Math.sin(x * 0.011 + Math.sin(z * 0.007) * 2.1) * 0.5 + Math.sin(z * 0.013 - x * 0.004 + 1.7) * 0.5;
}

/** Which climate holds at (x, z), and how strongly (0..1) — the edge wanders a little, like real weather fronts. */
export function climateAt(x: number, z: number): { climate: Climate | null; weight: number } {
  // Up the Sleeping Giant it's winter: a dusting at High Haven, deep snow from the cave mouth to the shrine.
  const giant = giantSnow(x, z);
  if (giant > 0) return { climate: "snow", weight: giant };
  for (const t of TOWN_SITES) {
    const d = hypot(x - t.center.x, z - t.center.z);
    const snow = TOWN_CLIMATES[t.id] === "snow";
    const full = snow ? SNOW_FULL : CLIMATE_FULL;
    const fade = snow ? SNOW_FADE : CLIMATE_FADE;
    if (d > fade + 80) continue;
    const edge = d + climateNoise(x, z) * 70;
    const u = Math.min(1, Math.max(0, (edge - full) / (fade - full)));
    // (No snow about the Wyvern's Rest: its fire has melted it, well out past the ring — a strip of it lay cut off there, blank white.)
    const thaw = snow ? Math.min(1, Math.max(0, (hypot(x - WYVERN_REST.center.x, z - WYVERN_REST.center.z) - 190) / 150)) : 1;
    return { climate: TOWN_CLIMATES[t.id], weight: (1 - u * u * (3 - 2 * u)) * thaw * thaw * (3 - 2 * thaw) };
  }
  return { climate: null, weight: 0 };
}

/** How much of `climate` holds at (x, z), 0..1. */
export function climateWeight(x: number, z: number, climate: Climate): number {
  const c = climateAt(x, z);
  return c.climate === climate ? c.weight : 0;
}

/** No countryside places this close to the capital (its walls and the fields round them). */
const CAPITAL_CLEAR_RADIUS = 330;

export function townSite(id: TownSite["id"]): TownSite {
  return TOWN_SITES.find((t) => t.id === id)!;
}

/** A spot in a town, relative to its centre (east, north). */
export function inTown(site: TownSite, east: number, north: number): Point {
  return { x: site.center.x + east, z: site.center.z + north };
}

/** Where a town's main street meets the land beyond it — the end of its road. */
function townEntry(id: TownSite["id"]): Point {
  const t = townSite(id);
  const d = bearingDir(t.mainBearing);
  return { x: t.center.x + d.x * t.flatRadius, z: t.center.z + d.z * t.flatRadius };
}

/**
 * A road between two points that winds like a real one: control points
 * every ~180 m, pushed sideways by a couple of overlapping waves (none at
 * the ends, so it leaves the gate and enters the town straight).
 */
function windingRoad(from: Point, to: Point, sway: number, phase: number): Point[] {
  const len = hypot(to.x - from.x, to.z - from.z);
  const n = Math.max(2, Math.round(len / 180));
  const dir = { x: (to.x - from.x) / len, z: (to.z - from.z) / len };
  const out: Point[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const taper = Math.sin(t * Math.PI);
    const off = (Math.sin(t * Math.PI * 2.2 + phase) * 0.7 + Math.sin(t * Math.PI * 5.1 + phase * 1.7) * 0.3) * sway * taper;
    out.push({ x: from.x + dir.x * len * t - dir.z * off, z: from.z + dir.z * len * t + dir.x * off });
  }
  return out;
}

/** Where the north road forks for Blazington (north-west) and Blazeberg (north-east). */
const NORTH_FORK: Point = { x: 0, z: 315 };

/** The roads to the other towns, out of Kushtar's north (forking), east and south gates. */
const TOWN_ROADS: Point[][] = [
  [{ x: 0, z: 249 }, { x: 0, z: 280 }, ...windingRoad(NORTH_FORK, townEntry("blazington"), 70, 0.4)],
  [{ x: 249, z: 0 }, ...windingRoad({ x: 285, z: 0 }, townEntry("ganjagrad"), 75, 1.2)],
  [{ x: 0, z: -249 }, ...windingRoad({ x: 0, z: -285 }, townEntry("dankonia"), 70, 3.0)],
];

/** A point on a town's road, `out` metres beyond its gate — where the country roads to its neighbours branch off. */
function townJunction(id: TownSite["id"], out = 55): Point {
  const t = townSite(id);
  const d = bearingDir(t.mainBearing);
  return { x: t.center.x + d.x * (t.flatRadius + out), z: t.center.z + d.z * (t.flatRadius + out) };
}

/**
 * Country roads between the smaller towns, round the capital — so you can
 * go town to town without passing through Kushtar: Splifford north to
 * Blazington (staying east of the river), on to Blazeberg, down to
 * Ganjagrad and round to Dankonia. (Dankonia–Splifford would have to ford
 * the river south of Splifford, so that way still runs through Kushtar.)
 */
const LINK_PATHS: { names: [string, string]; path: Point[] }[] = [
  { names: ["Splifford", "Blazington"], path: windingRoad({ x: -327, z: 49 }, townJunction("blazington"), 75, 5.3) },
  { names: ["Ganjagrad", "Dankonia"], path: windingRoad(townJunction("ganjagrad"), townJunction("dankonia"), 95, 4.2) },
];

/**
 * The road to Hashenza: off the Kushtar–Dankonia road a little before Dankonia, west to the Long Lake's east shore, and the last
 * stretch straight on into the little plaza before the great bridge's gate (content/world/hashenza).
 */
const HASHENZA_PATH: Point[] = (() => {
  const dankonia = samplePath(TOWN_ROADS[2], 6);
  const want = pulled(100, -1100);
  const from = dankonia.reduce((best, p) => (hypot(p.x - want.x, p.z - want.z) < hypot(best.x - want.x, best.z - want.z) ? p : best));
  const { a, b } = MAIN_BRIDGE;
  const len = hypot(b.x - a.x, b.z - a.z);
  const dir = { x: (b.x - a.x) / len, z: (b.z - a.z) / len };
  const approach = { x: MAINLAND_PLAZA.x - dir.x * (MAINLAND_PLAZA.radius + 30), z: MAINLAND_PLAZA.z - dir.z * (MAINLAND_PLAZA.radius + 30) };
  return [...windingRoad(from, approach, 45, 2.4), { x: MAINLAND_PLAZA.x, z: MAINLAND_PLAZA.z }];
})();

// ---------- Hempford, over the river from Splifford ----------

/**
 * Hempford: a small village out west, over the river from Splifford — on the Battle Area's side of it, but nearer Splifford. Its road
 * leaves Splifford by the gap in the hedge on the north, runs down to an old stone bridge over the river north-west of the village, and
 * on west across the meadows to it.
 */
export const HEMPFORD_CENTER: Point = PLACE_MOVES.hempford.to;
/** The bridge: its west end (Hempford's side) and east end (Splifford's), and half its deck's width. */
export const HEMPFORD_BRIDGE = { west: bySplifford(-624, -297), east: bySplifford(-544, -300), halfWidth: 4.2 };

/** Along Hempford's bridge (0 at the west end, 1 at the east) and how far off its line — or null off it. */
/** The river village's bridge, bank to bank (see HamletSite.river): null if there's no river village. */
export function riverVillageBridge(): { west: Point; east: Point; halfWidth: number } | null {
  const h = HAMLET_SITES.find((s) => s.river);
  if (!h?.river) return null;
  const { point: p, across: a } = h.river;
  const reach = RIVER_HALF_WIDTH + 15; // (bank to bank: each end on the level ground past the river's bank, not down its slope)
  return { west: { x: p.x - a.x * reach, z: p.z - a.z * reach }, east: { x: p.x + a.x * reach, z: p.z + a.z * reach }, halfWidth: 3.4 };
}
export function onRiverVillageBridge(x: number, z: number): { t: number; off: number } | null {
  const bridge = riverVillageBridge();
  if (!bridge) return null;
  const { west: a, east: b, halfWidth } = bridge;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const t = ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz);
  if (t <= 0 || t >= 1) return null;
  const off = hypot(x - (a.x + dx * t), z - (a.z + dz * t));
  return off <= halfWidth ? { t, off } : null;
}
export function onHempfordBridge(x: number, z: number): { t: number; off: number } | null {
  const { west: a, east: b, halfWidth } = HEMPFORD_BRIDGE;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const t = ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz);
  if (t <= 0 || t >= 1) return null;
  const off = hypot(x - (a.x + dx * t), z - (a.z + dz * t));
  return off <= halfWidth ? { t, off } : null;
}
/** Where Hempford's lane meets its road (its east side, toward the bridge). */
const HEMPFORD_ROAD_POINT: Point = { x: HEMPFORD_CENTER.x + 66, z: HEMPFORD_CENTER.z };
/** The road in two halves, either side of the bridge (the deck is the bridge's own; no road is laid over the water). */
/** Splifford's road: out of its east gate and north over the meadows, to meet Hempford's road a little west of the bridge (Splifford's on the Hempford side of the river now). */
const HEMPFORD_EAST_PATH: Point[] = [inSplifford(38, 4), inSplifford(70, 2), inSplifford(98, 14), ...windingRoad(inSplifford(108, 40), { x: -553, z: -232 }, 12, 1.4), { x: -551, z: -214 }, bySplifford(-650, -296)];
const HEMPFORD_WEST_PATH: Point[] = [bySplifford(-626, -297), bySplifford(-650, -296), ...windingRoad(bySplifford(-672, -294), HEMPFORD_ROAD_POINT, 22, 1.7)];

/**
 * Every road's actual line: the smooth path, meandering a little from side to side (none at either end, where it meets a town or a
 * gate). The first is Splifford's, then the towns', then the country roads between them, then the road to Hashenza, and last the two
 * halves of the road to Hempford.
 */
export const ROAD_LINES: Point[][] = joinRoads(
  [KUSHTAR_ROAD, ...TOWN_ROADS, ...LINK_PATHS.map((l) => l.path), HASHENZA_PATH, HEMPFORD_EAST_PATH, HEMPFORD_WEST_PATH].map((path) => meander(samplePath(path, 3), 1.6)),
);

/**
 * The country roads end at a point worked out from the town's gate, not from the road they join — so they could stop just short of it, or
 * run a few metres on past it into the grass. Each is cut at the place it first comes to the town's own road, and ends on it.
 */
function joinRoads(lines: Point[][]): Point[][] {
  const firstLink = 1 + TOWN_ROADS.length;
  const lastLink = firstLink + LINK_PATHS.length - 1;
  const towns = lines.slice(1, firstLink);
  /** The nearest point on a town's road to `p`, and how far. */
  const nearest = (p: Point) => {
    let best = { p: towns[0][0], d: Infinity };
    for (const line of towns) {
      for (const q of line) {
        const d = hypot(q.x - p.x, q.z - p.z);
        if (d < best.d) best = { p: q, d };
      }
    }
    return best;
  };
  const end = (line: Point[]) => {
    // Back from its end, no more than 45 m: where it's nearest a town's road.
    let at = line.length - 1;
    let on = nearest(line[at]);
    for (let i = line.length - 2; i >= Math.max(0, line.length - 16); i--) {
      const n = nearest(line[i]);
      if (n.d < on.d) {
        on = n;
        at = i;
      }
    }
    // (Only a meeting: the road's own town road, near by. A road that ends well away from one stays as it is.)
    if (on.d > 30) return line;
    return [...line.slice(0, at + 1), { x: on.p.x, z: on.p.z }];
  };
  return lines.map((line, i) => {
    if (i < firstLink || i > lastLink) return line;
    const tail = end(line);
    // Its first point likewise (the last country road starts where the one before ended: only its far end needs it).
    return i === lastLink ? tail : line;
  });
}
/** Where the road to Hashenza is in ROAD_LINES — the older roads before it are the ones the hamlets and the countryside's places line. */
const HASHENZA_INDEX = 1 + TOWN_ROADS.length + LINK_PATHS.length;
const HASHENZA_ROAD = ROAD_LINES[HASHENZA_INDEX];
/** The roads the hamlets and the roadside places are laid out along (not Splifford's own, Hashenza's or Hempford's). */
const COUNTRY_ROADS = ROAD_LINES.slice(1, HASHENZA_INDEX);
/** The country roads between the towns: the two places each joins (from its first point to its last), and its line. */
export const LINK_ROADS: { names: [string, string]; line: Point[] }[] = LINK_PATHS.map((l, i) => ({ names: l.names, line: ROAD_LINES[1 + TOWN_ROADS.length + i] }));

/** Every road, named by the places at its ends (its first point, then its last) — for the way signs, and the travellers walking them. */
/** Splifford's road, then Hempford's (from the bridge out west) — where the one meets the other. */
const SPLIFFORD_ROAD = ROAD_LINES[HASHENZA_INDEX + 1];
const HEMPFORD_ROAD = ROAD_LINES[HASHENZA_INDEX + 2];
const SPLIFFORD_JOIN = HEMPFORD_ROAD.reduce((best, p, i) => (hypot(p.x - SPLIFFORD_ROAD[SPLIFFORD_ROAD.length - 1].x, p.z - SPLIFFORD_ROAD[SPLIFFORD_ROAD.length - 1].z) < hypot(HEMPFORD_ROAD[best].x - SPLIFFORD_ROAD[SPLIFFORD_ROAD.length - 1].x, HEMPFORD_ROAD[best].z - SPLIFFORD_ROAD[SPLIFFORD_ROAD.length - 1].z) ? i : best), 0);
/** The whole way from Splifford to the capital's west gate: its road, Hempford's back to the bridge, over it and on (the road gangs' road). */
export const SPLIFFORD_TO_KUSHTAR: Point[] = [...SPLIFFORD_ROAD, ...HEMPFORD_ROAD.slice(0, SPLIFFORD_JOIN).reverse(), ...ROAD_LINES[0]];

export const NAMED_ROADS: { names: [string, string]; line: Point[] }[] = [
  { names: ["Splifford", "Kushtar"], line: SPLIFFORD_TO_KUSHTAR },
  { names: ["Kushtar", "Blazington"], line: ROAD_LINES[1] },
  { names: ["Kushtar", "Ganjagrad"], line: ROAD_LINES[2] },
  { names: ["Kushtar", "Dankonia"], line: ROAD_LINES[3] },
  ...LINK_ROADS,
  { names: ["Kushtar", "Hashenza"], line: HASHENZA_ROAD },
  { names: ["Splifford", "Hempford"], line: [...SPLIFFORD_ROAD, ...HEMPFORD_ROAD.slice(SPLIFFORD_JOIN + 1)] },
];
/** The road from Splifford to Kushtar's west gate. */
export const ROAD_LINE: Point[] = ROAD_LINES[0];

function meander(line: Point[], amplitude: number): Point[] {
  return line.map((p, i) => {
    const prev = line[Math.max(0, i - 1)];
    const next = line[Math.min(line.length - 1, i + 1)];
    const len = hypot(next.x - prev.x, next.z - prev.z) || 1;
    const t = i / (line.length - 1);
    const taper = Math.min(1, t * 8, (1 - t) * 8);
    const off = (Math.sin(i * 0.21) * 0.6 + Math.sin(i * 0.083 + 1.3) * 0.4) * amplitude * taper;
    return { x: p.x + (-(next.z - prev.z) / len) * off, z: p.z + ((next.x - prev.x) / len) * off };
  });
}

/** Distance from (x, z) to a polyline, and which segment (with its 0..1 position) is nearest. */
export function nearestOnLine(line: Point[], x: number, z: number): { dist: number; index: number; t: number } {
  let best = { dist: Infinity, index: 0, t: 0 };
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i];
    const b = line[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / len2));
    const d = hypot(x - (a.x + dx * t), z - (a.z + dz * t));
    if (d < best.dist) best = { dist: d, index: i, t };
  }
  return best;
}

/**
 * A long line's segments bucketed into a grid, so "how far is the nearest
 * bit of it" only looks at the segments round the point — the terrain,
 * grass and forests ask that hundreds of thousands of times while the
 * world is built. Exact out to LINE_INDEX_CELL; anything further is just
 * "far" (null), which is all those callers need.
 */
const LINE_INDEX_CELL = 50;
/** A grid cell as one number (cells span ±1000 each way — far more than the world). */
const cellKey = (cx: number, cz: number) => (cx + 1000) * 4096 + (cz + 1000);

class LineIndex {
  /** Every segment's ends (ax, az, bx, bz), four numbers each, of all its lines one after another. */
  private segs: Float64Array;
  /** Each segment's index in its own line. */
  private local: Int32Array;
  private cells = new Map<number, Int32Array>();

  /** One line, or several measured as one (the nearest of any of them — their indices each counted within its own line). */
  constructor(
    lines: Point[] | Point[][],
    private cell = LINE_INDEX_CELL,
  ) {
    const all: Point[][] = lines.length > 0 && Array.isArray(lines[0]) ? (lines as Point[][]) : [lines as Point[]];
    const count = all.reduce((n, line) => n + Math.max(0, line.length - 1), 0);
    this.segs = new Float64Array(count * 4);
    this.local = new Int32Array(count);
    const lists = new Map<number, number[]>();
    let s = 0;
    for (const line of all) {
      for (let i = 0; i < line.length - 1; i++, s++) {
        const a = line[i];
        const b = line[i + 1];
        this.segs.set([a.x, a.z, b.x, b.z], s * 4);
        this.local[s] = i;
        for (let cx = Math.floor(Math.min(a.x, b.x) / cell); cx <= Math.floor(Math.max(a.x, b.x) / cell); cx++) {
          for (let cz = Math.floor(Math.min(a.z, b.z) / cell); cz <= Math.floor(Math.max(a.z, b.z) / cell); cz++) {
            const key = cellKey(cx, cz);
            const list = lists.get(key);
            if (list) list.push(s);
            else lists.set(key, [s]);
          }
        }
      }
    }
    for (const [key, list] of lists) this.cells.set(key, Int32Array.from(list));
  }

  // (The nearest found by the last search — kept here rather than a new object for every segment looked at: the terrain, grass and
  // forests ask hundreds of thousands of times, while walking about too, as new ground comes into reach.)
  private bestD2 = Infinity;
  private bestSeg = -1;
  private bestT = 0;

  private search(x: number, z: number) {
    const cx = Math.floor(x / this.cell);
    const cz = Math.floor(z / this.cell);
    const segs = this.segs;
    let bestD2 = Infinity;
    let bestSeg = -1;
    let bestT = 0;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = this.cells.get(cellKey(cx + dx, cz + dz));
        if (!list) continue;
        for (let k = 0; k < list.length; k++) {
          const s = list[k];
          const o = s * 4;
          const ax = segs[o];
          const az = segs[o + 1];
          const sx = segs[o + 2] - ax;
          const sz = segs[o + 3] - az;
          const len2 = sx * sx + sz * sz || 1;
          let t = ((x - ax) * sx + (z - az) * sz) / len2;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const ex = x - (ax + sx * t);
          const ez = z - (az + sz * t);
          const d2 = ex * ex + ez * ez;
          // (Strictly nearer only, and in the order they were laid down: the same segment found as when each was measured in turn.)
          if (d2 < bestD2) {
            bestD2 = d2;
            bestSeg = s;
            bestT = t;
          }
        }
      }
    }
    this.bestD2 = bestD2;
    this.bestSeg = bestSeg;
    this.bestT = bestT;
  }

  /** The nearest point of the line, if it's within a cell's width. */
  nearest(x: number, z: number): { dist: number; index: number; t: number } | null {
    this.search(x, z);
    if (this.bestSeg < 0) return null;
    const dist = Math.sqrt(this.bestD2);
    return dist <= this.cell ? { dist, index: this.local[this.bestSeg], t: this.bestT } : null;
  }

  /** Just how far the line is (Infinity past a cell's width) — nothing made. */
  distance(x: number, z: number): number {
    this.search(x, z);
    if (this.bestSeg < 0) return Infinity;
    const dist = Math.sqrt(this.bestD2);
    return dist <= this.cell ? dist : Infinity;
  }
}

/** (The river's reach is further than the roads': the land's finer ground along it goes out this far — TerrainBuilder's shores.) */
const RIVER_INDEX = new LineIndex(RIVER_LINE, 90);

/** The coast as a line (every few metres), for measuring how far anywhere is from it. */
export const COAST_LINE: Point[] = (() => {
  const line: Point[] = [];
  const steps = 1800;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const r = coastAt(Math.sin(a), Math.cos(a));
    line.push({ x: Math.sin(a) * r, z: Math.cos(a) * r });
  }
  return line;
})();
const COAST_INDEX = new LineIndex(COAST_LINE, 170);

/** How far (x, z) truly is from the shore (inland: negative) — measured to the line itself, so it's as true on the flank of a headland as on the open coast. ±999: a long way off. */
export function distanceToCoast(x: number, z: number): number {
  const r = hypot(x, z);
  if (r < COAST_MIN - 170) return -999;
  if (r > COAST_MAX + 170) return 999;
  const inland = r < coastAt(x, z);
  const near = COAST_INDEX.nearest(x, z);
  return near ? (inland ? -near.dist : near.dist) : inland ? -999 : 999;
}
/** All the roads in one look-up, for how far the nearest is (the same answer as asking each road's own and taking the least). */
const ROADS_INDEX = new LineIndex(ROAD_LINES);

/** Side of the cells of ROAD_CELLS. */
const ROAD_CELL = 8;
/** Every 8 m cell any road passes within a few metres of — a quick "is there a road here at all" before measuring to each. */
const ROAD_CELLS: Set<number> = (() => {
  const cells = new Set<number>();
  const reach = ROAD_HALF_WIDTH + 2;
  for (const line of ROAD_LINES) {
    for (const p of line) {
      for (let cx = Math.floor((p.x - reach) / ROAD_CELL); cx <= Math.floor((p.x + reach) / ROAD_CELL); cx++) {
        for (let cz = Math.floor((p.z - reach) / ROAD_CELL); cz <= Math.floor((p.z + reach) / ROAD_CELL); cz++) cells.add(cellKey(cx, cz));
      }
    }
  }
  return cells;
})();

/** Whether a road passes within a couple of metres of (x, z) — cheap (one look-up), for checks made every frame. */
export function nearRoad(x: number, z: number): boolean {
  return ROAD_CELLS.has(cellKey(Math.floor(x / ROAD_CELL), Math.floor(z / ROAD_CELL)));
}

/** The nearest point of the river (segment and position along it), if it's within 90 m. */
export function nearestOnRiver(x: number, z: number): { dist: number; index: number; t: number } | null {
  return RIVER_INDEX.nearest(x, z);
}

/** Distance from (x, z) to the river's centreline (Infinity when more than 90 m away). */
export function distanceToRiver(x: number, z: number): number {
  return RIVER_INDEX.distance(x, z);
}

/** Distance from (x, z) to the nearest road (Infinity when more than 50 m away). */
export function distanceToRoad(x: number, z: number): number {
  return ROADS_INDEX.distance(x, z);
}

// ---------- Kushtar's moat ----------

/** The capital's moat: a ring of water round the wall, from here… */
export const MOAT_INNER = 251;
/** …to here (the wall stands at ~244, the capital's plateau ends at 285). */
export const MOAT_OUTER = 275;
/** The water's level, and how deep the moat is at its middle. */
export const MOAT_LEVEL = -0.7;
export const MOAT_DEPTH = 2.6;
/** A stone bridge crosses it before each of the four gates (north, east, south, west): this wide (half), its deck this high. */
export const MOAT_BRIDGE_HALF_WIDTH = 8;
export const MOAT_BRIDGE_TOP = 0.75;

/** In the moat (within `margin` of its banks). */
export function inMoat(x: number, z: number, margin = 0): boolean {
  const r = hypot(x, z);
  return r > MOAT_INNER - margin && r < MOAT_OUTER + margin;
}

/** On one of the moat's bridges (the deck runs a little past both banks). */
export function onMoatBridge(x: number, z: number): boolean {
  const r = hypot(x, z);
  if (r < MOAT_INNER - 5 || r > MOAT_OUTER + 5) return false;
  return Math.abs(x) < MOAT_BRIDGE_HALF_WIDTH || Math.abs(z) < MOAT_BRIDGE_HALF_WIDTH;
}

/** The town (if any) whose ground (x, z) lies within `margin` of its flat edge. */
export function townAt(x: number, z: number, margin = 0): TownSite | null {
  return TOWN_SITES.find((t) => hypot(x - t.center.x, z - t.center.z) < t.flatRadius + margin) ?? null;
}

/** A town lake at (x, z), within `margin` of its shore. */
function inTownLake(x: number, z: number, margin: number): boolean {
  return TOWN_SITES.some((t) => t.lake && hypot(x - (t.center.x + t.lake.east), z - (t.center.z + t.lake.north)) < t.lake.radius + margin);
}

/** True where there's water (river, harbour, moat, a town's lake, the Long Lake and the lagoon past it) — nothing gets planted or spawned there. */
export function isWater(x: number, z: number, margin = 0): boolean {
  if (pondAt(x, z, margin - 1)) return true;
  if (distanceToBrook(x, z) < BROOK_HALF_WIDTH + margin && distanceToRoad(x, z) > ROAD_HALF_WIDTH + 3) return true;
  if (HARBOR_RADIUS > 0 && hypot(x - HARBOR_CENTER.x, z - HARBOR_CENTER.z) < HARBOR_RADIUS + margin) return true;
  if (inLagoonWater(x, z, margin)) return true;
  if (inTownLake(x, z, margin)) return true;
  if (inMoat(x, z, margin)) return true;
  return distanceToRiver(x, z) < RIVER_HALF_WIDTH + margin;
}

// ---------- The way to the Sleeping Giant ----------

/** The cart track from the Splifford–Blazington road down to the giant's bridge (from the bridge's east end to the road). */
export const GIANT_TRACK: Point[] = (() => {
  const road = LINK_ROADS[0].line;
  const near = nearestOnLine(road, GIANT_BRIDGE.east.x, GIANT_BRIDGE.east.z);
  const a = road[near.index];
  const b = road[Math.min(road.length - 1, near.index + 1)];
  return [GIANT_BRIDGE.east, { x: a.x + (b.x - a.x) * near.t, z: a.z + (b.z - a.z) * near.t }];
})();

// ---------- The hamlets between the towns ----------

/** A little village like Splifford, out in the country beside a road between the bigger towns. */
export interface HamletSite {
  id: string;
  name: string;
  /** Under its name on its sign. */
  tagline: string;
  center: Point;
  /** Level ground out to here, blending back into the land by blendRadius. */
  flatRadius: number;
  blendRadius: number;
  /** No wild trees or roaming enemies within this. */
  clearRadius: number;
  /** Where its lane meets the road. */
  roadPoint: Point;
  /** Bearing from the centre toward that point (its houses leave that way open). */
  roadBearing: number;
  /** Its ground's height, where that isn't simply the land's at its middle (High Haven, on the giant's trail). */
  height?: number;
  /** It stands on its road (the trail is its street): no lane of its own. */
  onRoad?: boolean;
  /** A bigger place: a second ring of houses behind the first. */
  large?: boolean;
  /** How many rings of houses round its square (default: 2 if large, else 1). */
  rings?: number;
  /** It stands on both banks of the river, a bridge between: where the bridge crosses (on the river's line) and the way across, toward this side. */
  river?: { point: Point; across: Point };
}

const HAMLET_NAMES: [string, string][] = [
  ["Budbrook", "Where the brook runs green"],
  ["Haze Hollow", "Rest your feet, clear your head"],
  ["Kief Crossing", "Every road meets here"],
  ["Resin Ridge", "Sticky fingers, honest hearts"],
  ["Trichome Glen", "Frosty fields since the old days"],
  ["Sativa Springs", "Up with the sun"],
  ["Indica Dell", "Slow down, stay a while"],
  ["Terpene Tor", "Smell the hills"],
  ["Nugget Nook", "Small village, big harvest"],
  ["Spliffwick", "Rolled by hand"],
  ["Bluntwood", "Deep in the leaves"],
  ["Kushmere", "By the quiet water"],
  // The ring round the capital.
  ["Hashbury", "The capital's kitchen garden"],
  ["Dankmoor", "Mist on the meadows"],
  ["Reefer Rise", "Climb up, look out"],
  ["Toke Hollow", "Puff of smoke, hearth of home"],
  ["Kiefton", "Fine as dust, good as gold"],
  ["Stickyvale", "Where the buds hang heavy"],
  ["Skunkworth", "You'll smell us first"],
  ["Doobie Down", "Easy does it"],
  ["Ganjaford", "Cross at the old ford"],
  ["Cannabury", "Market every morning"],
];

// The brook: out of Hashenza's water on its east side, east across the south of the land between the capital and Dankonia, winding, to the sea in the east.
(() => {
  let start = { x: LAGOON.x, z: LAGOON.z };
  for (let d = 0; d < 900; d += 6) {
    const p = { x: LAGOON.x + d * 0.94, z: LAGOON.z + d * 0.34 };
    if (!inLagoonWater(p.x, p.z, 4)) {
      start = p;
      break;
    }
  }
  const dank = TOWN_SITES.find((t) => t.id === "dankonia")!;
  const via: Point[] = [start, { x: start.x + 160, z: start.z + 120 }, { x: dank.center.x - 420, z: dank.center.z + 300 }, { x: dank.center.x - 80, z: dank.center.z + dank.clearRadius + 120 }, { x: dank.center.x + 360, z: dank.center.z + 240 }, { x: dank.center.x + 700, z: dank.center.z + 360 }, { x: dank.center.x + 1050, z: dank.center.z + 520 }, { x: dank.center.x + 1500, z: dank.center.z + 640 }];
  const out: Point[] = [];
  let along = 0;
  for (let i = 0; i + 1 < via.length; i++) {
    const a = via[i];
    const b = via[i + 1];
    const n = Math.max(1, Math.round(hypot(b.x - a.x, b.z - a.z) / 4));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      // (A brook's wander: never a straight cut, two bends of different lengths on top of each other.)
      const len = hypot(b.x - a.x, b.z - a.z) || 1;
      along += len / n;
      const w = 14 * Math.sin(along * 0.012) + 6 * Math.sin(along * 0.037 + 1.3);
      const p = { x: a.x + (b.x - a.x) * t - ((b.z - a.z) / len) * w, z: a.z + (b.z - a.z) * t + ((b.x - a.x) / len) * w };
      if (out.length && outsideEladoria(p.x, p.z)) break;
      out.push(p);
    }
  }
  setBrookLine(out);
  // Ponds: out in open country, well clear of the roads, the places and the water there is.
  const ponds: { x: number; z: number; r: number }[] = [];
  for (let k = 0; k < 400 && ponds.length < 7; k++) {
    const a = (k * 2.399963) % (Math.PI * 2);
    const d = 520 + ((k * 37) % 620);
    const x = Math.sin(a) * d;
    const z = Math.cos(a) * d;
    const r = 18 + ((k * 13) % 15);
    if (hypot(x, z) > coastAt(x, z) - 120 || outsideEladoria(x, z)) continue;
    if (distanceToRoad(x, z) < r + 40 || distanceToRiver(x, z) < 200 || distanceToBrook(x, z) < r + 60) continue;
    if (inLagoonWater(x, z, 200) || giantShape(x, z) > 0 || TOWN_SITES.some((t) => hypot(x - t.center.x, z - t.center.z) < t.clearRadius + r + 60)) continue;
    if (hypot(x - SPLIFFORD_CENTER.x, z - SPLIFFORD_CENTER.z) < SPLIFFORD_CLEAR_RADIUS + 80 || ponds.some((p) => hypot(p.x - x, p.z - z) < 320)) continue;
    ponds.push({ x, z, r });
  }
  PONDS = ponds;
})();

// (Bluntwood and Indica Dell, the two smallest, gone since 2026-11-26 — a smaller map for performance.)
const KEPT_VILLAGES = new Set(["hashbury", "trichome-glen", "stickyvale", "kiefton", "budbrook", "nugget-nook", "kushmere", "spliffwick", "hempford", "high-haven"]);

/**
 * The roads the villages are laid out along — the roads as they were, Blazeberg's among them (see GHOST_BLAZEBERG): each village's
 * name is its slot's along these, so the story finds them as it knows them; where they then stand is drawn in toward the capital
 * (see HAMLET_SITES).
 */
const LAYOUT_ROADS: Point[][] = (() => {
  const g = GHOST_BLAZEBERG;
  const d = bearingDir(g.mainBearing);
  const entry = { x: g.center.x + d.x * g.flatRadius, z: g.center.z + d.z * g.flatRadius };
  const junction = { x: g.center.x + d.x * (g.flatRadius + 55), z: g.center.z + d.z * (g.flatRadius + 55) };
  // (The roads still there as they're drawn — ROAD_LINES, joined at their ends, exactly as the villages were first laid out along — and
  // Blazeberg's three as they were made.)
  return [
    ROAD_LINES[1],
    windingRoad(NORTH_FORK, entry, 80, 2.1),
    ROAD_LINES[2],
    ROAD_LINES[3],
    ROAD_LINES[1 + TOWN_ROADS.length],
    windingRoad(townJunction("blazington"), junction, 90, 0.9),
    windingRoad(junction, townJunction("ganjagrad"), 85, 2.6),
    ROAD_LINES[2 + TOWN_ROADS.length],
  ];
})();

const HAMLET_FLAT = 62; // three rings of houses round the square

/**
 * Where the hamlets are: beside the roads between the bigger places —
 * half-way along each road out of the capital, a third and two thirds of
 * the way along each country road — 60 m off to one side (or the other,
 * if that side won't do), on its own lane down to the road. Never too
 * near a town, the capital, Splifford, the river, the mountains or
 * another hamlet. Fixed, so they're the same every game.
 */
export const HAMLET_SITES: HamletSite[] = (() => {
  const out: HamletSite[] = [];
  const fits = (x: number, z: number) => {
    const d = hypot(x, z);
    if (d < 400 || d > spreadRadius(1530)) return false;
    if (hypot(x - SPLIFFORD_CENTER.x, z - SPLIFFORD_CENTER.z) < SPLIFFORD_CLEAR_RADIUS + 140) return false;
    if (TOWN_SITES.some((t) => hypot(x - t.center.x, z - t.center.z) < t.clearRadius + 120)) return false;
    if (out.some((h) => hypot(h.center.x - x, h.center.z - z) < 160)) return false;
    // Well clear of the river and the lake (their banks aren't levelled with them), and no road through the middle.
    if (inLagoonWater(x, z, 160)) return false;
    for (let a = 0; a < 8; a++) if (distanceToRiver(x + Math.sin(a) * 80, z + Math.cos(a) * 80) !== Infinity) return false;
    return distanceToRoad(x, z) > HAMLET_FLAT + 12;
  };
  const roads = LAYOUT_ROADS;
  /** Villages along Blazeberg's old roads that found no room there (see below): added after the ring, so they never crowd it. */
  const ghosts: HamletSite[] = [];
  // (Each place by a road has its own name, whether or not the ones before it found room — the story knows them by name and place.)
  let roadSlot = 0;
  roads.forEach((line, ri) => {
    const lengths = [0];
    for (let i = 1; i < line.length; i++) lengths.push(lengths[i - 1] + hypot(line[i].x - line[i - 1].x, line[i].z - line[i - 1].z));
    const total = lengths[lengths.length - 1];
    const at = (share: number) => {
      const want = share * total;
      const i = Math.max(
        1,
        lengths.findIndex((l) => l >= want),
      );
      return { a: line[i - 1], b: line[i] };
    };
    // Roads out of the capital (the first four): one half-way; the country roads between the towns: two.
    const shares = ri < 4 ? [0.72] : [0.38, 0.75]; // (the capital's roads' a little further out than half-way: the ring round the capital has its own)
    for (const share of shares) {
      const slot = roadSlot++;
      let placed = false;
      let ghostFirst: { x: number; z: number; b: Point } | null = null;
      for (const nudge of [0, 0.06, -0.06, 0.12, -0.12, 0.18, -0.18]) {
        for (const side of [out.length % 2 ? 1 : -1, out.length % 2 ? -1 : 1]) {
          if (placed) break;
          const { a, b } = at(Math.min(0.9, Math.max(0.1, share + nudge)));
          const len = hypot(b.x - a.x, b.z - a.z) || 1;
          const x = b.x + (-(b.z - a.z) / len) * 84 * side;
          const z = b.z + ((b.x - a.x) / len) * 84 * side;
          // (Along one of Blazeberg's old roads: laid out as before where it fits; where nothing does, at its first spot all the same —
          // kept aside, so it can't crowd the ring out — and moved in toward the capital below.)
          const ghost = ri === 1 || ri === 5 || ri === 6 || KEPT_VILLAGES.has(HAMLET_NAMES[slot % HAMLET_NAMES.length][0].toLowerCase().replace(/[^a-z]+/g, "-")); // (or a village the story knows, wherever it found no room)
          if (ghost && !ghostFirst) ghostFirst = { x, z, b };
          if (!fits(x, z)) continue;
          const [name, tagline] = HAMLET_NAMES[slot % HAMLET_NAMES.length];
          out.push({
            id: name.toLowerCase().replace(/[^a-z]+/g, "-"),
            name,
            tagline,
            center: { x, z },
            flatRadius: HAMLET_FLAT,
            blendRadius: 112,
            clearRadius: 98,
            large: true,
            rings: 3,
            roadPoint: { x: b.x, z: b.z },
            roadBearing: Math.atan2(b.x - x, b.z - z),
          });
          placed = true;
        }
        if (placed) break;
      }
      if (!placed && ghostFirst) {
        const { x, z, b } = ghostFirst;
        const [name, tagline] = HAMLET_NAMES[slot % HAMLET_NAMES.length];
        ghosts.push({ id: name.toLowerCase().replace(/[^a-z]+/g, "-"), name, tagline, center: { x, z }, flatRadius: HAMLET_FLAT, blendRadius: 112, clearRadius: 98, large: true, rings: 3, roadPoint: { x: b.x, z: b.z }, roadBearing: Math.atan2(b.x - x, b.z - z) });
      }
    }
  });
  // A ring of them round the capital, out past its plateau between the roads — the farms and villages that feed it — each with
  // a lane to the nearest road.
  const ringFits = (x: number, z: number) => {
    const d = hypot(x, z);
    if (d < spreadRadius(470) || d > spreadRadius(820)) return false;
    if (hypot(x - SPLIFFORD_CENTER.x, z - SPLIFFORD_CENTER.z) < SPLIFFORD_CLEAR_RADIUS + 120) return false;
    if (TOWN_SITES.some((t) => hypot(x - t.center.x, z - t.center.z) < t.clearRadius + 120)) return false;
    if (out.some((h) => hypot(h.center.x - x, h.center.z - z) < 170)) return false;
    if (giantShape(x, z) > 0) return false;
    if (inLagoonWater(x, z, 160)) return false;
    for (let a = 0; a < 8; a++) if (distanceToRiver(x + Math.sin(a) * 90, z + Math.cos(a) * 90) !== Infinity) return false;
    return distanceToRoad(x, z) > HAMLET_FLAT + 14;
  };
  // (Their names by where they stand in the ring, as for those by the roads: those first laid out keep theirs — Hashbury north.)
  const RING_NAMES: Record<number, number> = { 0: 12, 2: 13, 3: 14, 4: 15, 6: 16, 8: 17 };
  let spareName = 18;
  for (let i = 0; i < 16; i++) {
    const bearing = (i / 16) * Math.PI * 2 + 0.2;
    // (A kept village's ring slot that finds no room is laid out at its first spot all the same — moved to a clear one below.)
    const ringName = RING_NAMES[i] !== undefined ? HAMLET_NAMES[RING_NAMES[i] % HAMLET_NAMES.length] : null;
    const ringId = ringName ? ringName[0].toLowerCase().replace(/[^a-z]+/g, "-") : null;
    if (ringName && ringId && KEPT_VILLAGES.has(ringId)) {
      const d = spreadRadius(560);
      const x = Math.sin(bearing) * d;
      const z = Math.cos(bearing) * d;
      if (![560, 640, 720, 500].map(spreadRadius).some((dd) => ringFits(Math.sin(bearing) * dd, Math.cos(bearing) * dd))) {
        ghosts.push({ id: ringId, name: ringName[0], tagline: ringName[1], center: { x, z }, flatRadius: HAMLET_FLAT, blendRadius: 112, clearRadius: 98, roadPoint: { x, z }, roadBearing: 0, large: true, rings: 3 });
        continue;
      }
    }
    for (const d of [560, 640, 720, 500].map(spreadRadius)) {
      const x = Math.sin(bearing) * d;
      const z = Math.cos(bearing) * d;
      if (!ringFits(x, z)) continue;
      let road = { x, z };
      let best = Infinity;
      for (const line of [...ROAD_LINES, ...LAYOUT_ROADS]) { // (the old roads too: a ring village's slot is where it was laid out — see LAYOUT_ROADS)
        const near = nearestOnLine(line, x, z);
        if (near.dist >= best) continue;
        best = near.dist;
        const a = line[near.index];
        const b = line[Math.min(line.length - 1, near.index + 1)];
        road = { x: a.x + (b.x - a.x) * near.t, z: a.z + (b.z - a.z) * near.t };
      }
      if (best > 260) continue; // too far from any road for a lane
      const [name, tagline] = HAMLET_NAMES[(RING_NAMES[i] ?? spareName++) % HAMLET_NAMES.length];
      out.push({
        id: name.toLowerCase().replace(/[^a-z]+/g, "-"),
        name,
        tagline,
        center: { x, z },
        flatRadius: HAMLET_FLAT,
        blendRadius: 112,
        clearRadius: 98,
        roadPoint: road,
        roadBearing: Math.atan2(road.x - x, road.z - z),
        large: true,
        rings: 3,
      });
      break;
    }
    // (A kept village's slot that fit only too far from a road: laid out at its first spot all the same, moved below like the others.)
    if (ringName && ringId && KEPT_VILLAGES.has(ringId) && !out.some((h) => h.id === ringId)) {
      const d = spreadRadius(560);
      const x = Math.sin(bearing) * d;
      const z = Math.cos(bearing) * d;
      ghosts.push({ id: ringId, name: ringName[0], tagline: ringName[1], center: { x, z }, flatRadius: HAMLET_FLAT, blendRadius: 112, clearRadius: 98, roadPoint: { x, z }, roadBearing: 0, large: true, rings: 3 });
    }
  }
  out.push(...ghosts); // (those laid out without room — moved to clear spots with the rest below)
  // Hempford, over the river from Splifford, at the end of its own road (see HEMPFORD_CENTER).
  out.push({
    id: "hempford",
    name: "Hempford",
    tagline: "Over the old bridge",
    center: HEMPFORD_CENTER,
    flatRadius: HAMLET_FLAT,
    blendRadius: 112,
    clearRadius: 98,
    roadPoint: HEMPFORD_ROAD_POINT,
    roadBearing: Math.atan2(HEMPFORD_ROAD_POINT.x - HEMPFORD_CENTER.x, HEMPFORD_ROAD_POINT.z - HEMPFORD_CENTER.z),
    large: true,
    rings: 2,
  });
  // And one that isn't by a road at all: High Haven, on the giant's knees, half-way up the trail to the Holy Za (content/world/giant).
  out.push({
    id: "high-haven",
    name: "High Haven",
    tagline: "Halfway to the sky",
    center: { x: HIGH_HAVEN.x, z: HIGH_HAVEN.z },
    // A broad shelf: the village stands back from its edge, the drop beyond it.
    flatRadius: 64,
    blendRadius: 104,
    clearRadius: 96,
    // The trail comes in from the north and, round the hairpin, leaves north again: that side stays open.
    roadPoint: { x: HIGH_HAVEN.x, z: HIGH_HAVEN.z + 36 },
    roadBearing: 0,
    height: HIGH_HAVEN.h,
    onRoad: true,
    large: true,
  });
  // Fewer than the land has room for, each with a feel of its own (see villageLayouts' VILLAGE_FEEL). (Picked after laying them all out: those kept stay exactly where the story knows them.)
  // (A little bigger than they were laid out for, the ones with room round them.)
  // (A little bigger than they were laid out for, the ones with room round them; and spread out over the kingdom, further from the capital where the land
  // lets them — each still by a road, a new lane down to its nearest one.)
  const kept = out.filter((h) => KEPT_VILLAGES.has(h.id)).map((h) => (h.onRoad ? h : { ...h, flatRadius: h.flatRadius + 12, blendRadius: h.blendRadius + 12, clearRadius: h.clearRadius + 12 }));
  const placedSoFar: HamletSite[] = [];
  /** A clear spot for `h` near where it was laid out (see below), kept off `others` — or null. */
  const findSpot = (h: HamletSite, others: HamletSite[], plateauGap = 60, riverRing = 100): HamletSite | null => {
    // (Drawn in toward the capital since 2026-11-26 — a smaller map: as close as the land lets them, never into its own fields.
    // They were pushed out, ×1.1–1.5.)
    // (And, for one laid out too near the capital to move in, out at the first distances past its fields.)
    const r0 = hypot(h.center.x, h.center.z) || 1;
    for (const f of [0.55, 0.6, 0.66, 0.72, 0.78, 0.84, 0.9, 0.96, 1.02, ...[440, 470, 500, 540, 580, 620, 660, 700, 740].map((r) => r / r0)]) for (const turn of [0, 0.12, -0.12, 0.24, -0.24, 0.36, -0.36, 0.5, -0.5, 0.65, -0.65, 0.8, -0.8, 1, -1, ...(f > 1.02 ? [1.3, -1.3, 1.6, -1.6, 2, -2, 2.5, -2.5, Math.PI] : [])]) {
      const x = (h.center.x * Math.cos(turn) + h.center.z * Math.sin(turn)) * f;
      const z = (-h.center.x * Math.sin(turn) + h.center.z * Math.cos(turn)) * f;
      const ok =
        hypot(x, z) > 285 + h.clearRadius + plateauGap && // (out past the capital's plateau — TerrainBuilder's CITY_RADIUS)
        hypot(x, z) < coastAt(x, z) - h.flatRadius - 90 &&
        !outsideEladoria(x, z) &&
        !inLagoonWater(x, z, 160) &&
        giantShape(x, z) <= 0 &&
        [0, 1, 2, 3, 4, 5, 6, 7].every((a) => distanceToRiver(x + Math.sin(a) * riverRing, z + Math.cos(a) * riverRing) === Infinity) && // (the river no nearer than riverRing + 90)
        distanceToBrook(x, z) > h.flatRadius + 50 &&
        PONDS.every((p) => hypot(p.x - x, p.z - z) > p.r + h.flatRadius + 40) &&
        distanceToRoad(x, z) > h.flatRadius + 14 &&
        TOWN_SITES.every((t) => hypot(x - t.center.x, z - t.center.z) > t.clearRadius + h.clearRadius + 40) &&
        hypot(x - SPLIFFORD_CENTER.x, z - SPLIFFORD_CENTER.z) > SPLIFFORD_CLEAR_RADIUS + h.clearRadius + 60 &&
        hypot(x - BATTLE_AREA.center.x, z - BATTLE_AREA.center.z) > BATTLE_AREA.clearRadius + h.clearRadius + 40 &&
        hypot(x - LOST_RUINS.center.x, z - LOST_RUINS.center.z) > LOST_RUINS.clearRadius + h.clearRadius + 40 &&
        others.every((o) => hypot(o.center.x - x, o.center.z - z) > o.clearRadius + h.clearRadius + 45); // (their houses ~100 m apart at least)
      if (!ok) continue;
      let road = { x, z };
      let near = Infinity;
      for (const line of ROAD_LINES) {
        const n = nearestOnLine(line, x, z);
        if (n.dist >= near) continue;
        near = n.dist;
        const a = line[n.index];
        const b = line[Math.min(line.length - 1, n.index + 1)];
        road = { x: a.x + (b.x - a.x) * n.t, z: a.z + (b.z - a.z) * n.t };
      }
      if (near > 450) continue; // (450, was 300: with Blazeberg's roads gone the north-east has fewer to reach — a longer lane)
      return { ...h, center: { x, z }, roadPoint: road, roadBearing: Math.atan2(road.x - x, road.z - z) };
    }
    return null;
  };
  const movable = (h: HamletSite) => !h.onRoad && h.id !== "hempford";
  for (const h of kept) {
    // (Kept off the others' new spots once they've moved, and where those not moved yet were laid out.)
    const others = [...kept.filter((o) => o !== h && !placedSoFar.some((p) => p.id === o.id)), ...placedSoFar];
    placedSoFar.push((movable(h) && findSpot(h, others)) || h);
  }
  // (Any left where it was laid out inside the capital's fields — it found no room among where the others first stood — tried again
  // among where they all ended up.)
  for (let k = 0; k < placedSoFar.length; k++) {
    const h = placedSoFar[k];
    if (!movable(h) || hypot(h.center.x, h.center.z) > 285 + h.clearRadius + 60) continue;
    // (Allowed a little nearer the capital here: its edge where the capital's fields end — HOME_RADIUS — still clear of the moat.)
    // (And the river let a little nearer: 150 m from its middle, the village's ground still blends back into the land before its bank.)
    const spot = findSpot(h, placedSoFar.filter((_, i) => i !== k), 30, 60);
    if (spot) placedSoFar[k] = spot;
  }
  // (Every village off a road gets a real lane to its nearest one — one laid out without room, and not moved, had none: a lane of no length.)
  for (let k = 0; k < placedSoFar.length; k++) {
    const h = placedSoFar[k];
    if (h.onRoad || h.id === "hempford") continue;
    if (hypot(h.roadPoint.x - h.center.x, h.roadPoint.z - h.center.z) > HAMLET_FLAT + 10) continue;
    let road = h.roadPoint;
    let near = Infinity;
    for (const line of ROAD_LINES) {
      const n = nearestOnLine(line, h.center.x, h.center.z);
      if (n.dist >= near) continue;
      near = n.dist;
      const a = line[n.index];
      const b = line[Math.min(line.length - 1, n.index + 1)];
      road = { x: a.x + (b.x - a.x) * n.t, z: a.z + (b.z - a.z) * n.t };
    }
    placedSoFar[k] = { ...h, roadPoint: road, roadBearing: Math.atan2(road.x - h.center.x, road.z - h.center.z) };
  }
  // And one on the river itself, half on each bank, a stone bridge between them: where the river runs clear of the roads, the bridges and the other places.
  const twin = (() => {
    for (let i = 20; i < RIVER_LINE.length - 20; i += 6) {
      const p = RIVER_LINE[i];
      if (p.z < -160 || p.z > 340) continue;
      if (distanceToRoad(p.x, p.z) < 120 || hypot(p.x - GIANT_BRIDGE.west.x, p.z - GIANT_BRIDGE.west.z) < 260 || hypot(p.x - SPLIFFORD_CENTER.x, p.z - SPLIFFORD_CENTER.z) < SPLIFFORD_CLEAR_RADIUS + 260) continue;
      if (placedSoFar.some((o) => hypot(o.center.x - p.x, o.center.z - p.z) < o.clearRadius + 170) || TOWN_SITES.some((t) => hypot(t.center.x - p.x, t.center.z - p.z) < t.clearRadius + 160)) continue;
      const a = RIVER_LINE[i - 4];
      const b = RIVER_LINE[i + 4];
      const len = hypot(b.x - a.x, b.z - a.z) || 1;
      // (Across the river toward the east, where the capital and its roads are.)
      let across = { x: (b.z - a.z) / len, z: -(b.x - a.x) / len };
      if (across.x < 0) across = { x: -across.x, z: -across.z };
      const center = { x: p.x + across.x * (RIVER_HALF_WIDTH + 24), z: p.z + across.z * (RIVER_HALF_WIDTH + 24) }; // (its square up on the level ground past the bank, at the bridge's foot)
      let road = center;
      let near = Infinity;
      for (const line of ROAD_LINES) {
        const n = nearestOnLine(line, center.x, center.z);
        if (n.dist >= near) continue;
        near = n.dist;
        const q = line[n.index];
        const r2 = line[Math.min(line.length - 1, n.index + 1)];
        road = { x: q.x + (r2.x - q.x) * n.t, z: q.z + (r2.z - q.z) * n.t };
      }
      if (near > 320 || (road.x - p.x) * across.x + (road.z - p.z) * across.z < 40) continue;
      return { id: "twinbridge", name: "Twinbridge", tagline: "Two banks, one bridge", center, flatRadius: 115, blendRadius: 165, clearRadius: 150, roadPoint: road, roadBearing: Math.atan2(road.x - center.x, road.z - center.z), rings: 2, river: { point: p, across } } as HamletSite;
    }
    return null;
  })();
  if (twin) placedSoFar.push(twin);
  return placedSoFar;
})();

// The brook goes round the places, never through them: once they're all placed, wherever it ran into one it's bent out round its edge
// (a little way off, so it runs alongside, under the hedges), smoothed so the bend's a brook's bend, and laid out again every ~4 m.
(() => {
  const keepOut: { x: number; z: number; r: number }[] = [
    ...HAMLET_SITES.map((h) => ({ ...h.center, r: h.flatRadius + 26 })),
    ...TOWN_SITES.map((t) => ({ ...t.center, r: t.flatRadius + 34 })),
    { ...SPLIFFORD_CENTER, r: SPLIFFORD_FLAT_RADIUS + 34 },
  ];
  const pushOut = (line: Point[]) =>
    line.map((p) => {
      let q = p;
      for (const c of keepOut) {
        const d = hypot(q.x - c.x, q.z - c.z);
        if (d < c.r) q = { x: c.x + ((q.x - c.x) / (d || 1)) * c.r, z: c.z + ((q.z - c.z) / (d || 1)) * c.r };
      }
      return q;
    });
  let line = pushOut(BROOK_LINE);
  for (let pass = 0; pass < 6; pass++) {
    line = line.map((p, i) => (i === 0 || i === line.length - 1 ? p : { x: (line[i - 1].x + p.x * 2 + line[i + 1].x) / 4, z: (line[i - 1].z + p.z * 2 + line[i + 1].z) / 4 }));
    line = pushOut(line);
  }
  line = samplePath(line, 4);
  // It rises at a spring well back from the lake (by the lake, and down by the sea, the shores' own ground lies — too coarse inland
  // to carve a brook into), a small pool at each end: it wells up out of the one and runs away into the other.
  const half = Math.floor(line.length / 2);
  let from = 0;
  for (let i = 0; i < half; i++) if (lagoonWaterDistance(line[i].x, line[i].z) < 190) from = i + 1;
  let to = line.length;
  for (let i = line.length - 1; i >= half; i--) if (distanceToCoast(line[i].x, line[i].z) > -235) to = i;
  line = line.slice(from, to);
  if (line.length > 20) {
    PONDS.push({ x: line[0].x, z: line[0].z, r: 7 }, { x: line[line.length - 1].x, z: line[line.length - 1].z, r: 9 });
    setBrookLine(line);
  } else setBrookLine([]);
})();

/** The hamlet (if any) whose ground (x, z) lies within `margin` of its level edge. */
export function hamletAt(x: number, z: number, margin = 0): HamletSite | null {
  return HAMLET_SITES.find((h) => hypot(x - h.center.x, z - h.center.z) < h.flatRadius + margin) ?? null;
}

// ---------- Places in the countryside ----------

export type OutskirtKind =
  "shack" | "stones" | "camp" | "picnic" | "farm" | "well" | "ruin" | "lookout" | "orchard" | "hammock" | "brokenHouse" | "fieldWall" | "brokenHut" | "wreckage" | "woodHut" | "plot" | "yard";

/** A little place out in the country — something to come across between the towns. */
export interface OutskirtSpot {
  x: number;
  z: number;
  /** The way it faces (toward the road, for the roadside ones). */
  yaw: number;
  kind: OutskirtKind;
}

const OUTSKIRT_KINDS: OutskirtKind[] = ["shack", "stones", "camp", "picnic", "farm", "well", "ruin", "lookout", "orchard", "hammock"];
/** Ground each spot keeps clear of trees (and other spots). */
export const OUTSKIRT_RADIUS = 14;

function spotSeed(x: number, z: number, k = 0): number {
  const s = Math.sin(x * 41.31 + z * 17.77 + k * 9.13) * 31718.71;
  return s - Math.floor(s);
}

/**
 * Where the countryside's places are: along every road to the towns (one
 * every ~230 m, alternating sides, 18-30 m off it, facing it) and scattered
 * over the open country — never in a town, on the water, by the capital or
 * on top of each other. Fixed, so they're the same every game.
 */
/**
 * A footpath between Hempford and Twinbridge, up the river's west bank (the user, 2026-11-27): from Hempford's edge to the foot of
 * Twinbridge's bridge on that bank, bending as a walked way does, kept up off the river's bank. Laid down before the lost places and
 * the lone houses, so none of them stands on it.
 */
export const HEMPFORD_TWINBRIDGE_PATH: Point[] = (() => {
  const twin = riverVillageBridge();
  const hempford = HAMLET_SITES.find((h) => h.id === "hempford");
  if (!twin || !hempford) return [];
  // (Its end a little back from the bridge's west foot, on the quay; its start on Hempford's rim, toward it.)
  const ax = twin.east.x - twin.west.x;
  const az = twin.east.z - twin.west.z;
  const al = hypot(ax, az) || 1;
  const end = { x: twin.west.x - (ax / al) * 8, z: twin.west.z - (az / al) * 8 };
  const dx0 = end.x - hempford.center.x;
  const dz0 = end.z - hempford.center.z;
  const d0 = hypot(dx0, dz0) || 1;
  const start = { x: hempford.center.x + (dx0 / d0) * (hempford.flatRadius + 2), z: hempford.center.z + (dz0 / d0) * (hempford.flatRadius + 2) };
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  const d = hypot(dx, dz) || 1;
  const nx = -dz / d;
  const nz = dx / d;
  const n = Math.max(4, Math.round(d / 3));
  const raw: Point[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const wob = Math.sin(t * Math.PI) * (Math.sin(t * 7.3 + 1.1) * 5 + Math.sin(t * 19 + 0.4) * 1.2);
    let x = start.x + dx * t + nx * wob;
    let z = start.z + dz * t + nz * wob;
    // (Never down the river's bank: pushed out away from it, back onto the level ground.)
    for (let k = 0; k < 12 && distanceToRiver(x, z) < RIVER_HALF_WIDTH + RIVER_BANK_WIDTH + 3 && i < n - 2; k++) {
      const near = nearestOnRiver(x, z);
      if (!near) break;
      const a = RIVER_LINE[near.index];
      const b = RIVER_LINE[Math.min(RIVER_LINE.length - 1, near.index + 1)];
      const px = a.x + (b.x - a.x) * near.t;
      const pz = a.z + (b.z - a.z) * near.t;
      const l = hypot(x - px, z - pz) || 1;
      x += ((x - px) / l) * 2;
      z += ((z - pz) / l) * 2;
    }
    raw.push({ x, z });
  }
  const line = samplePath(raw, 3);
  addTrailLines([line]);
  return line;
})();

/** How far (x, z) is from the nearest village's lane (each straight from its square's rim to its road — see HAMLET_LANES, laid out below). */
function distanceToAnyLane(x: number, z: number): number {
  let best = Infinity;
  for (const h of HAMLET_SITES) {
    if (h.onRoad) continue;
    const len = hypot(h.roadPoint.x - h.center.x, h.roadPoint.z - h.center.z) || 1;
    const a = { x: h.center.x + ((h.roadPoint.x - h.center.x) / len) * 9.5, z: h.center.z + ((h.roadPoint.z - h.center.z) / len) * 9.5 };
    const b = h.roadPoint;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, hypot(x - (a.x + dx * t), z - (a.z + dz * t)));
  }
  return best;
}
/** Whether any point of these lines (every ~3 m) comes within `r` of (x, z). */
const linesNear = (lines: Point[][], x: number, z: number, r: number) => lines.some((line) => line.some((p) => Math.abs(p.x - x) < r && Math.abs(p.z - z) < r && hypot(p.x - x, p.z - z) < r));

export const OUTSKIRT_SPOTS: OutskirtSpot[] = (() => {
  const out: OutskirtSpot[] = [];
  const clear = (x: number, z: number) =>
    hypot(x, z) > CAPITAL_CLEAR_RADIUS &&
    hypot(x - SPLIFFORD_CENTER.x, z - SPLIFFORD_CENTER.z) > SPLIFFORD_CLEAR_RADIUS + 40 &&
    TOWN_SITES.every((t) => hypot(x - t.center.x, z - t.center.z) > t.clearRadius + 30) &&
    HAMLET_SITES.every((h) => hypot(x - h.center.x, z - h.center.z) > h.clearRadius + 25) &&
    hypot(x - LOST_RUINS.center.x, z - LOST_RUINS.center.z) > LOST_RUINS.clearRadius + 30 &&
    distanceToRiver(x, z) === Infinity &&
    !inLagoonWater(x, z, 60) &&
    !outsideEladoria(x, z) &&
    // (Never across a village's lane or a footpath: since the villages were drawn in, a shed stood across one, a hut on Stickyvale's lane.)
    distanceToAnyLane(x, z) > OUTSKIRT_RADIUS + 6 &&
    // (Nor up the Sleeping Giant: huts, a well and yards stood on his slopes, tens of metres up — 2026-11-27.)
    giantShape(x, z) <= 0 &&
    !linesNear(trailLines(), x, z, OUTSKIRT_RADIUS + 5) &&
    out.every((o) => hypot(o.x - x, o.z - z) > 120);
  let n = 0;
  // Along the roads (Splifford's has its own lost places).
  COUNTRY_ROADS.forEach((line, li) => {
    let walked = 0;
    let next = 140;
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1];
      const b = line[i];
      walked += hypot(b.x - a.x, b.z - a.z);
      if (walked < next) continue;
      next += 190;
      const len = hypot(b.x - a.x, b.z - a.z) || 1;
      const side = n % 2 ? 1 : -1;
      const off = 18 + spotSeed(b.x, b.z) * 12;
      const x = b.x + (-(b.z - a.z) / len) * off * side;
      const z = b.z + ((b.x - a.x) / len) * off * side;
      if (!clear(x, z) || distanceToRoad(x, z) < 12) continue;
      out.push({ x, z, yaw: Math.atan2(b.x - x, b.z - z), kind: OUTSKIRT_KINDS[(n + li * 3) % OUTSKIRT_KINDS.length] });
      n++;
    }
  });
  // Out in the open country.
  for (let gx = -1240; gx <= 1240; gx += 310) {
    for (let gz = -1240; gz <= 1240; gz += 310) {
      const x = gx + (spotSeed(gx, gz, 1) - 0.5) * 200;
      const z = gz + (spotSeed(gx, gz, 2) - 0.5) * 200;
      if (hypot(x, z) > coastAt(x, z) - 140 || spotSeed(gx, gz, 3) > 0.7) continue;
      if (!clear(x, z) || distanceToRoad(x, z) < 40) continue;
      out.push({ x, z, yaw: spotSeed(gx, gz, 4) * Math.PI * 2, kind: OUTSKIRT_KINDS[Math.floor(spotSeed(gx, gz, 5) * OUTSKIRT_KINDS.length)] });
    }
  }
  // And all over the open country, the land's old life: farmsteads fallen to ruin, their wells, the dry-stone walls of fields long
  // gone back to grass — so the flat land between the towns has something to come across. (Kinds of their own, after the rest: the
  // haze caches, placed by the older places, stay where they were.)
  for (let gx = -1800; gx <= 1800; gx += 200) {
    for (let gz = -1800; gz <= 1800; gz += 200) {
      const x = gx + 100 + (spotSeed(gx, gz, 11) - 0.5) * 150;
      const z = gz + 100 + (spotSeed(gx, gz, 12) - 0.5) * 150;
      if (hypot(x, z) > coastAt(x, z) - 110 || spotSeed(gx, gz, 13) > 0.75) continue;
      if (!clear(x, z) || distanceToRoad(x, z) < 30) continue;
      const pick = spotSeed(gx, gz, 14);
      out.push({
        x,
        z,
        yaw: spotSeed(gx, gz, 15) * Math.PI * 2,
        kind: pick < 0.32 ? "brokenHouse" : pick < 0.54 ? "brokenHut" : pick < 0.68 ? "wreckage" : pick < 0.84 ? "well" : "fieldWall",
      });
    }
  }
  // And ten small wooden huts still lived in, spread round the kingdom's outskirts — one in each tenth of the compass, somewhere
  // between the capital's country and the coast (the first clear spot found going out along its bearing).
  for (let i = 0; i < 10; i++) {
    const bearing = ((i + 0.2 + spotSeed(i, 7, 21) * 0.6) / 10) * Math.PI * 2;
    for (let r = spreadRadius(520 + spotSeed(i, 7, 22) * 420); r < spreadRadius(1550); r += 25) {
      const x = Math.sin(bearing) * r;
      const z = Math.cos(bearing) * r;
      if (hypot(x, z) > coastAt(x, z) - 130 || !clear(x, z) || distanceToRoad(x, z) < 22) continue;
      if (out.some((o) => hypot(o.x - x, o.z - z) < 45)) continue;
      out.push({ x, z, yaw: spotSeed(i, 7, 23) * Math.PI * 2, kind: "woodHut" });
      break;
    }
  }
  // And round every town and village, just past its edge, what a real one has there: kitchen plots and winter yards, their backs to it.
  // (Last of all, and not on the map: the rest stay exactly where they were.)
  const lived = (cx: number, cz: number, from: number, count: number, seedBase: number) => {
    for (let i = 0; i < count; i++) {
      const a = ((i + spotSeed(seedBase, i, 31) * 0.7) / count) * Math.PI * 2;
      const r = from + spotSeed(seedBase, i, 32) * 22;
      const x = cx + Math.sin(a) * r;
      const z = cz + Math.cos(a) * r;
      if (distanceToRoad(x, z) < 17 || distanceToRiver(x, z) !== Infinity || inLagoonWater(x, z, 40) || outsideEladoria(x, z)) continue;
      if (distanceToAnyLane(x, z) < 15 || linesNear(trailLines(), x, z, 13)) continue; // (nor over a village's lane or a footpath)
      if (giantShape(x, z) > 0) continue; // (nor up the giant's side — High Haven's plots hung off his slope)
      if (hypot(x - LOST_RUINS.center.x, z - LOST_RUINS.center.z) < LOST_RUINS.clearRadius + 20) continue;
      if (out.some((o) => hypot(o.x - x, o.z - z) < 26)) continue;
      out.push({ x, z, yaw: Math.atan2(cx - x, cz - z) + Math.PI, kind: i % 2 ? "yard" : "plot" });
    }
  };
  TOWN_SITES.forEach((t, n) => lived(t.center.x, t.center.z, t.flatRadius + 20, 6, 100 + n));
  HAMLET_SITES.forEach((h, n) => lived(h.center.x, h.center.z, h.flatRadius + 24, 2, 200 + n));
  return out;
})();

/** True where the wilds should stay clear: the villages and towns, the water and its banks, the road, the watchtower's rise. */
export function isSettled(x: number, z: number): boolean {
  if (hypot(x - SPLIFFORD_CENTER.x, z - SPLIFFORD_CENTER.z) < SPLIFFORD_CLEAR_RADIUS) return true;
  if (TOWN_SITES.some((t) => hypot(x - t.center.x, z - t.center.z) < t.clearRadius)) return true;
  if (hypot(x - BATTLE_AREA.center.x, z - BATTLE_AREA.center.z) < BATTLE_AREA.clearRadius) return true;
  if (hypot(x - LOST_RUINS.center.x, z - LOST_RUINS.center.z) < LOST_RUINS.clearRadius) return true;
  if (hypot(x - WYVERN_REST.center.x, z - WYVERN_REST.center.z) < WYVERN_REST.clearRadius) return true;
  if (hypot(x - GANJAGRAD_CLEARING.x, z - GANJAGRAD_CLEARING.z) < GANJAGRAD_CLEARING.radius) return true;
  if (HAMLET_SITES.some((h) => hypot(x - h.center.x, z - h.center.z) < h.clearRadius)) return true;
  if (OUTSKIRT_SPOTS.some((o) => Math.abs(o.x - x) < OUTSKIRT_RADIUS && Math.abs(o.z - z) < OUTSKIRT_RADIUS)) return true;
  if (ruralHomeAt(x, z, RURAL_YARD)) return true;
  if (hypot(x - WATCHTOWER.x, z - WATCHTOWER.z) < 22) return true;
  if (distanceToRoad(x, z) < ROAD_HALF_WIDTH + 5) return true;
  if (distanceToTrail(x, z) < TRAIL_HALF_WIDTH + 2.5) return true; // (and the short cuts' footpaths)
  // The way up the giant, the shrine's ground and the bridge's ends.
  const way = giantWayAt(x, z);
  if (way && way.d < 9.5) return true;
  if (nearestOnLine([GIANT_BRIDGE.west, ...GIANT_TRACK], x, z).dist < 8) return true;
  if (nearestOnLine([HEMPFORD_BRIDGE.west, HEMPFORD_BRIDGE.east], x, z).dist < 9) return true;
  if (hypot(x - SHRINE.x, z - SHRINE.z) < SHRINE.radius + 10) return true;
  if (outsideEladoria(x, z)) return true;
  // Hashenza from its gate on (nothing wild grows or roams there), and the plaza before the gate.
  if (inHashenza(x, z) || hypot(x - MAINLAND_PLAZA.x, z - MAINLAND_PLAZA.z) < MAINLAND_PLAZA.radius + 8) return true;
  return isWater(x, z, RIVER_BANK_WIDTH * 0.6);
}

// ---------- The hamlets' lanes ----------

/** Half a hamlet's lane's width (m). */
export const HAMLET_LANE_HALF_WIDTH = 2;
/** Where a hamlet's lane starts, from its middle (on the rim of its square). */
const HAMLET_LANE_FROM = 9.5;

/** Each hamlet's lane down to its road, as a line of points ~3 m apart (none where the road runs through the hamlet itself). */
export const HAMLET_LANES: Point[][] = HAMLET_SITES.filter((h) => !h.onRoad).map((h) => {
  const length = hypot(h.roadPoint.x - h.center.x, h.roadPoint.z - h.center.z);
  const n = Math.max(1, Math.round((length - HAMLET_LANE_FROM) / 3));
  return Array.from({ length: n + 1 }, (_, i) => {
    const d = HAMLET_LANE_FROM + ((length - HAMLET_LANE_FROM) * i) / n;
    return { x: h.center.x + ((h.roadPoint.x - h.center.x) * d) / length, z: h.center.z + ((h.roadPoint.z - h.center.z) * d) / length };
  });
});

/** How far (x, z) is from the nearest hamlet's lane (Infinity when none's near). */
export function distanceToHamletLane(x: number, z: number): number {
  let best = Infinity;
  for (const line of HAMLET_LANES) {
    const a = line[0];
    const b = line[line.length - 1];
    if (x < Math.min(a.x, b.x) - 12 || x > Math.max(a.x, b.x) + 12 || z < Math.min(a.z, b.z) - 12 || z > Math.max(a.z, b.z) + 12) continue;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, hypot(x - (a.x + dx * t), z - (a.z + dz * t)));
  }
  return best;
}

// ---------- Living out in the country ----------

/** A lone house out in the country, somebody's own: a little way off a road, its footpath winding down to it. */
export interface RuralHome {
  x: number;
  z: number;
  yaw: number;
  /** A shed beside it. */
  shed: boolean;
  /** What's about the yard (0..1, by its own number). */
  pick: number;
  /** Its way down to the road. */
  path: Point[];
}

/** How far round a lone house its yard's kept clear of the wilds (m). */
export const RURAL_YARD = 19;
const RURAL_COUNT = 22;
const RURAL_APART = 62;

export const RURAL_HOMES: RuralHome[] = (() => {
  const out: RuralHome[] = [];
  const trails = trailLines();
  const open = (x: number, z: number) =>
    hypot(x, z) > CAPITAL_CLEAR_RADIUS + 30 &&
    hypot(x - SPLIFFORD_CENTER.x, z - SPLIFFORD_CENTER.z) > SPLIFFORD_CLEAR_RADIUS + 30 &&
    TOWN_SITES.every((t) => hypot(x - t.center.x, z - t.center.z) > t.clearRadius + 30) &&
    HAMLET_SITES.every((h) => hypot(x - h.center.x, z - h.center.z) > h.clearRadius + 28) &&
    OUTSKIRT_SPOTS.every((o) => hypot(o.x - x, o.z - z) > OUTSKIRT_RADIUS + 18) &&
    hypot(x - LOST_RUINS.center.x, z - LOST_RUINS.center.z) > LOST_RUINS.clearRadius + 30 &&
    hypot(x - BATTLE_AREA.center.x, z - BATTLE_AREA.center.z) > BATTLE_AREA.clearRadius + 25 &&
    hypot(x - WATCHTOWER.x, z - WATCHTOWER.z) > 50 &&
    giantShape(x, z) <= 0 &&
    distanceToRiver(x, z) === Infinity &&
    !isWater(x, z, 22) &&
    !inLagoonWater(x, z, 70) &&
    !outsideEladoria(x, z) &&
    hypot(x, z) < coastAt(x, z) - 70 &&
    distanceToRoad(x, z) > RURAL_YARD + 6 &&
    // (Off every footpath — every point of it, not one in four, and the other houses' own ways down — and every village's lane: houses
    // stood across them since the villages were drawn in.)
    !linesNear(trails, x, z, RURAL_YARD + 4) &&
    !linesNear(out.map((o) => o.path), x, z, RURAL_YARD + 3) &&
    distanceToAnyLane(x, z) > RURAL_YARD + 5 &&
    out.every((o) => hypot(o.x - x, o.z - z) > RURAL_APART);
  // Tried along every road in turn, a stride at a time at no even spacing, off to either side, near or far: some just back from the road, some well out in the fields.
  for (let tries = 0; tries < 900 && out.length < RURAL_COUNT; tries++) {
    const line = ROAD_LINES[tries % ROAD_LINES.length];
    const i = Math.floor(spotSeed(tries, line.length, 41) * (line.length - 2)) + 1;
    const a = line[i];
    const b = line[i + 1] ?? line[i];
    const len = hypot(b.x - a.x, b.z - a.z) || 1;
    const side = spotSeed(tries, i, 42) < 0.5 ? -1 : 1;
    const far = spotSeed(tries, i, 43);
    const off = 34 + far * far * 110;
    const x = a.x + (-(b.z - a.z) / len) * side * off;
    const z = a.z + ((b.x - a.x) / len) * side * off;
    if (!open(x, z)) continue;
    // Its front more or less to the road, not squared up to it.
    const yaw = Math.atan2(a.x - x, a.z - z) + (spotSeed(tries, i, 44) - 0.5) * 1.1;
    // Its way down: from its door, bending as a path walked into the grass does, onto the road.
    const door = { x: x + Math.sin(yaw) * 6.5, z: z + Math.cos(yaw) * 6.5 };
    const dx = a.x - door.x;
    const dz = a.z - door.z;
    const d = hypot(dx, dz) || 1;
    const n = Math.max(4, Math.round(d / 3));
    const bow = (spotSeed(tries, i, 45) - 0.5) * d * 0.35;
    const raw: Point[] = [];
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const swing = Math.sin(t * Math.PI) * (bow + Math.sin(t * 8 + x) * 1.6);
      raw.push({ x: door.x + dx * t + (-dz / d) * swing, z: door.z + dz * t + (dx / d) * swing });
    }
    if (raw.some((p) => isWater(p.x, p.z, 4))) continue;
    // (Its way down not through another's yard, nor a lost place.)
    if (raw.some((p) => out.some((o) => hypot(o.x - p.x, o.z - p.z) < RURAL_YARD + 2) || OUTSKIRT_SPOTS.some((o) => hypot(o.x - p.x, o.z - p.z) < OUTSKIRT_RADIUS + 3))) continue;
    out.push({ x, z, yaw, shed: spotSeed(tries, i, 46) < 0.3, pick: spotSeed(tries, i, 47), path: samplePath(raw, 3) });
  }
  addTrailLines(out.map((h) => h.path));
  return out;
})();

/** The lone house whose yard (x, z) is in, `margin` round it, or null. */
export function ruralHomeAt(x: number, z: number, margin: number): RuralHome | null {
  for (const h of RURAL_HOMES) if (Math.abs(h.x - x) < margin && Math.abs(h.z - z) < margin) return h;
  return null;
}
