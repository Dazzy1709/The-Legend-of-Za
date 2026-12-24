// src/content/world/hashenza.ts
// The plan of Hashenza, the lagoon city (content/world/lagoon): its islands
// and every building on them, the canals between them, the bridges that
// join them, and the great bridge that joins the city to the mainland —
// from a little plaza on the Long Lake's east shore, through the city's
// gate, high over the lake and down onto the island nearest that shore.
//
// Every island has a broad paved walk (a fondamenta) round its edge, behind
// a thin railing, and its houses stand in the middle. People walk the walks
// and cross the bridges — the ground there is the city's (see
// TerrainBuilder.sampleGroundHeight) — and can stand on the roofs too, if
// they fly up there; the buildings are solid (hashenzaSolid). Past the gate
// everything is Hashenza's: nothing wild grows or roams there (inHashenza).
// Heights here are above the lake's water level (TerrainBuilder.LAKE_LEVEL),
// which this file doesn't know.
//
// Shapes only — HashenzaBuilder builds it.

import { hypot } from "./hypot";
import { LAGOON, LAKE_MOVED } from "./lagoon";

interface Pt {
  x: number;
  z: number;
}

/** The houses on an island stand in a block this long (toward the lake, u) and this wide (w): two rows back to back. */
export const HOUSE_U = 25;
export const HOUSE_W = 19;
/** The paved walk round each island's edge, between the water and the houses. */
export const WALK = 14;
/** An island: the houses and their walk all round. The canals between islands are this wide. */
export const BLOCK_U = HOUSE_U + WALK * 2;
export const BLOCK_W = HOUSE_W + WALK * 2;
export const CANAL = 10;
/** The city reaches this far from the lagoon's middle. */
export const CITY_RADIUS = 200;
/** The islands' stone edges stand this far above the water level; their paving a little more. */
export const QUAY_HEIGHT = 0.88;
export const PAVING_HEIGHT = QUAY_HEIGHT + 0.07;
/** How thick a bridge's parapet is (it stands at the deck's very edge). */
export const PARAPET = 0.35;
/** The railing along the islands' edges: how far in from the edge it stands. */
export const RAILING_INSET = 0.25;

/** The city's own axes: `u` toward the lake (north-east), `w` to its right. */
const TO_LAKE = Math.atan2(0.66, 0.75);
export const UX = Math.sin(TO_LAKE);
export const UZ = Math.cos(TO_LAKE);
/** The yaw of something whose local +Z points along `u`. */
export const CITY_YAW = TO_LAKE;

/** A point of the plan in the world. */
export function planToWorld(u: number, w: number): Pt {
  return { x: LAGOON.x + UX * u + UZ * w, z: LAGOON.z + UZ * u - UX * w };
}

/** A world point in the plan. */
export function worldToPlan(x: number, z: number): { u: number; w: number } {
  const dx = x - LAGOON.x;
  const dz = z - LAGOON.z;
  return { u: dx * UX + dz * UZ, w: dx * UZ - dz * UX };
}

/** Where the Grand Canal runs at `u` (its middle, in `w`). */
export function grandCanal(u: number): number {
  return 30 * Math.sin(u / 52 + 0.4);
}

export type IslandKind = "houses" | "piazza" | "basilica" | "palazzo";

export interface Island {
  i: number;
  j: number;
  u: number;
  w: number;
  /** West (-1) or east (+1) of the Grand Canal. */
  side: number;
  kind: IslandKind;
  /** Taller houses on the islands toward the lake. */
  grand: boolean;
}

const PITCH_U = BLOCK_U + CANAL;
const PITCH_W = BLOCK_W + CANAL;

export function rand(x: number, z: number, k: number): number {
  const v = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453;
  return v - Math.floor(v);
}

/** Every island of the plan. */
export const ISLANDS: Island[] = (() => {
  const out: Island[] = [];
  for (let i = -4; i <= 4; i++) {
    for (let j = -5; j <= 5; j++) {
      const u = i * PITCH_U;
      const w = j * PITCH_W + 8;
      if (hypot(u, w) > CITY_RADIUS) continue;
      const off = w - grandCanal(u);
      if (Math.abs(off) < BLOCK_W / 2 + 9) continue; // the Grand Canal
      out.push({ i, j, u, w, side: Math.sign(off), kind: "houses", grand: i >= 2 });
    }
  }
  // The piazza and the basilica behind it on the lake front west of the Grand Canal's mouth; the doge's palace east of it.
  const front = (side: number) => out.filter((s) => s.side === side).sort((a, b) => b.u - a.u || Math.abs(a.w - grandCanal(a.u)) - Math.abs(b.w - grandCanal(b.u)))[0];
  const piazza = front(-1);
  piazza.kind = "piazza";
  front(1).kind = "palazzo";
  const basilica = out.find((s) => s.i === piazza.i - 1 && s.j === piazza.j);
  if (basilica) basilica.kind = "basilica";
  return out;
})();

/** The islands by grid cell (i * 100 + j). */
const ISLAND_GRID = new Map(ISLANDS.map((s) => [s.i * 100 + s.j, s]));

export const PIAZZA: Island = ISLANDS.find((s) => s.kind === "piazza")!;

// ---------- The buildings ----------

/** A house: its middle (plan), its width along the row (u) and depth (w), how tall its walls stand, its roof, and which way it faces. */
export interface House {
  u: number;
  w: number;
  width: number;
  depth: number;
  /** Which side of the island it faces (and its front looks out over the walk there): -1 or +1 in w. */
  side: number;
  tall: number;
  /** The gable roof's height over the cornice (its ridge runs along the row). */
  roofH: number;
  /** Which wall it has (HashenzaBuilder's walls, 0..4) and a seed for its windows. */
  wall: number;
  seed: number;
  /** At the ends of its row, it looks along the island too. */
  first: boolean;
  last: boolean;
  /** A Venetian chimney on its roof (plan), if it has one. */
  chimney: { u: number; w: number } | null;
}

/** The cornice runs round the top of each house's walls this far up. */
const CORNICE = 0.35;

/** Every house of an island: two rows, back to back, filling its block. */
export const HOUSES: Map<Island, House[]> = new Map(
  ISLANDS.filter((s) => s.kind === "houses").map((s) => {
    const out: House[] = [];
    const depth = HOUSE_W / 2;
    for (const side of [-1, 1]) {
      let u = s.u - HOUSE_U / 2;
      let first = true;
      while (u < s.u + HOUSE_U / 2 - 0.5) {
        const width = Math.min(s.u + HOUSE_U / 2 - u, 5.5 + rand(u, s.w + side, 11) * 4);
        const um = u + width / 2;
        const wm = s.w + side * (depth / 2);
        out.push({
          u: um,
          w: wm,
          width,
          depth,
          side,
          tall: (s.grand ? 13 : 9.5) + rand(um, wm, 12) * (s.grand ? 7 : 5.5),
          roofH: 1.4 + width * 0.08,
          wall: Math.floor(rand(um, wm, 13) * 5),
          seed: rand(um, wm, 14),
          first,
          last: u + width >= s.u + HOUSE_U / 2 - 0.5,
          chimney: rand(um, wm, 16) < 0.55 ? { u: um + (rand(um, wm, 17) - 0.5) * width * 0.5, w: s.w + side * depth * 0.35 } : null,
        });
        u += width;
        first = false;
      }
    }
    return [s, out];
  }),
);

/** Where on the piazza the bell tower stands, and its loggia (plan coordinates, and half-sizes). */
export const CAMPANILE = { u: PIAZZA.u + HOUSE_U / 2 - 4, w: PIAZZA.w - HOUSE_W / 2 + 4, half: 4.8, top: 73 };
export const LOGGIA = { u: CAMPANILE.u, w: CAMPANILE.w + 10, halfU: 4.5, halfW: 2.5, top: 6.2 };
/** The basilica: its walls' height, and its five domes (offsets in the plan, radius). */
export const BASILICA = {
  height: 14,
  domes: [
    [0, 0, 5.4],
    [7, 0, 4],
    [-7, 0, 4],
    [0, 5.5, 3.6],
    [0, -5.5, 3.6],
  ] as [number, number, number][],
};
/** The doge's palace: its arcades' height, the wall above them, its roof. */
export const PALAZZO = { arcade: 9, wall: 11, roof: 2.6 };

// ---------- The bridges ----------

export interface CityBridge {
  a: Pt;
  b: Pt;
  width: number;
  /** How high its crown stands over its ends. */
  rise: number;
  kind: "small" | "great" | "main";
}

/** Where the great bridge sets out from: the Long Lake's east shore, across the lake from the city. */
const MAINLAND_SIDE: Pt = { x: -345 + LAKE_MOVED.x, z: -1180 + LAKE_MOVED.z }; // (moved with the lake — see lagoon)

/**
 * The arrival square: a broad open paved platform in front of the island nearest the mainland (joined to it along that island's edge),
 * where the great bridge comes down — room to stand and look about before going on into the city. Its extent in the plan.
 */
export const LANDING_SQUARE = (() => {
  const m = worldToPlan(MAINLAND_SIDE.x, MAINLAND_SIDE.z);
  const len = hypot(m.u, m.w);
  const du = m.u / len;
  const dw = m.w / len;
  const s = ISLANDS.reduce((best, k) => (k.u * du + k.w * dw > best.u * du + best.w * dw ? k : best));
  const depth = 44;
  return { island: s, u0: s.u + BLOCK_U / 2, u1: s.u + BLOCK_U / 2 + depth, w0: s.w - BLOCK_W / 2, w1: s.w + BLOCK_W / 2 + 12 };
})();

/** Whether plan (u, w) is on the arrival square (`margin` further out). */
export function onLandingSquare(u: number, w: number, margin = 0): boolean {
  const q = LANDING_SQUARE;
  return u >= q.u0 - margin && u <= q.u1 + margin && w >= q.w0 - margin && w <= q.w1 + margin;
}

/** Where the great bridge comes down in the city: the middle of the arrival square's front edge. */
export const CITY_LANDING: Pt = planToWorld(LANDING_SQUARE.u1 - 1, (LANDING_SQUARE.w0 + LANDING_SQUARE.w1) / 2);

/** The great bridge's heading, from the mainland toward the city (a unit vector). */
const MAIN_DIR = (() => {
  const len = hypot(CITY_LANDING.x - MAINLAND_SIDE.x, CITY_LANDING.z - MAINLAND_SIDE.z);
  return { x: (CITY_LANDING.x - MAINLAND_SIDE.x) / len, z: (CITY_LANDING.z - MAINLAND_SIDE.z) / len };
})();

/** Where the great bridge leaves the mainland: its gate stands here. */
export const MAINLAND_END: Pt = MAINLAND_SIDE;

/** The plaza on the shore before the gate, where the road arrives: its middle and radius. */
export const MAINLAND_PLAZA = { x: MAINLAND_END.x - MAIN_DIR.x * 15, z: MAINLAND_END.z - MAIN_DIR.z * 15, radius: 14 };

/** The bridges between the islands: across every canal between neighbours, three over the Grand Canal (the great one in the middle), and the great bridge from the mainland. */
export const CITY_BRIDGES: CityBridge[] = (() => {
  const out: CityBridge[] = [];
  const at = (i: number, j: number) => ISLANDS.find((s) => s.i === i && s.j === j);
  const joined = new Map<Island, Island[]>();
  const link = (s: Island, t: Island) => {
    joined.set(s, [...(joined.get(s) ?? []), t]);
    joined.set(t, [...(joined.get(t) ?? []), s]);
  };
  // (None comes down where the great bridge does.)
  const clearOfLanding = (p: Pt) => hypot(p.x - CITY_LANDING.x, p.z - CITY_LANDING.z) > 10;
  const add = (bridge: CityBridge, s: Island, t: Island) => {
    if (!clearOfLanding(bridge.a) || !clearOfLanding(bridge.b)) return;
    out.push(bridge);
    link(s, t);
  };
  // Between neighbours on the same side of the Grand Canal: across a canal in w (j to j+1), or in u (i to i+1).
  const bridgeW = (s: Island, t: Island) => {
    const u = s.u + (rand(s.u, s.w, 2) - 0.5) * (BLOCK_U - 16);
    add({ a: planToWorld(u, s.w + BLOCK_W / 2 - 1), b: planToWorld(u, t.w - BLOCK_W / 2 + 1), width: 6, rise: 2.4, kind: "small" }, s, t);
  };
  const bridgeU = (s: Island, t: Island) => {
    const w = s.w + (rand(s.u, s.w, 4) - 0.5) * (BLOCK_W - 16);
    add({ a: planToWorld(s.u + BLOCK_U / 2 - 1, w), b: planToWorld(t.u - BLOCK_U / 2 + 1, w), width: 6, rise: 2.4, kind: "small" }, s, t);
  };
  for (const s of ISLANDS) {
    const across = at(s.i, s.j + 1);
    if (across && across.side === s.side) bridgeW(s, across);
    const along = at(s.i + 1, s.j);
    if (along && along.side === s.side) bridgeU(s, along);
  }
  // Over the Grand Canal: the great bridge in the middle of the city, plainer ones up and down it, and one across its mouth from the
  // piazza to the doge's palace.
  const overCanal = (i: number, kind: "great" | "small") => {
    const row = ISLANDS.filter((s) => s.i === i);
    const west = row.filter((s) => s.side < 0).sort((a, b) => b.w - a.w)[0];
    const east = row.filter((s) => s.side > 0).sort((a, b) => a.w - b.w)[0];
    if (!west || !east) return;
    add({ a: planToWorld(west.u, west.w + BLOCK_W / 2 - 1), b: planToWorld(east.u, east.w - BLOCK_W / 2 + 1), width: kind === "great" ? 12 : 7, rise: kind === "great" ? 6 : 3.4, kind }, west, east);
  };
  overCanal(0, "great");
  overCanal(-2, "small");
  if (PIAZZA.i !== 2) overCanal(2, "small");
  overCanal(PIAZZA.i, "small");
  // Then until every island can be walked to from the piazza: join each one cut off to a neighbour that can be.
  for (let pass = 0; pass < 12; pass++) {
    const reached = new Set<Island>([PIAZZA]);
    const queue = [PIAZZA];
    while (queue.length) {
      for (const t of joined.get(queue.shift()!) ?? []) {
        if (reached.has(t)) continue;
        reached.add(t);
        queue.push(t);
      }
    }
    const cutOff = ISLANDS.filter((s) => !reached.has(s));
    if (!cutOff.length) break;
    for (const s of cutOff) {
      const options: [Island | undefined, (a: Island, b: Island) => void, boolean][] = [
        [at(s.i, s.j + 1), bridgeW, false],
        [at(s.i, s.j - 1), bridgeW, true],
        [at(s.i + 1, s.j), bridgeU, false],
        [at(s.i - 1, s.j), bridgeU, true],
      ];
      const way = options.find(([t]) => t && t.side === s.side && reached.has(t));
      if (way) {
        const [t, make, reversed] = way;
        if (reversed) make(t!, s);
        else make(s, t!);
        break;
      }
    }
  }
  // The great bridge from the mainland: high over the strait, like a rainbow.
  out.push({ a: MAINLAND_END, b: CITY_LANDING, width: 12, rise: 24, kind: "main" });
  return out;
})();

export const MAIN_BRIDGE: CityBridge = CITY_BRIDGES[CITY_BRIDGES.length - 1];

/**
 * Where people walk in the city (see GameEngine's Hashenza crowds): across a bridge from the walk on one side to the walk on the
 * other, sampled every half metre — a route to follow back and forth.
 */
export function bridgeWalk(bridge: CityBridge, overhang = 1.5): Pt[] {
  const { a, b } = bridge;
  const len = hypot(b.x - a.x, b.z - a.z);
  const dx = (b.x - a.x) / len;
  const dz = (b.z - a.z) / len;
  const total = len + overhang * 2;
  const out: Pt[] = [];
  for (let d = 0; d <= total; d += 0.5) out.push({ x: a.x + dx * (d - overhang), z: a.z + dz * (d - overhang) });
  return out;
}

/** Spots on the islands' walks, in front of the houses (a step out from their doors), where people stand about. */
export const DOORSTEPS: Pt[] = ISLANDS.filter((s) => s.kind === "houses").flatMap((s, i) => {
  const side = i % 2 ? 1 : -1;
  const u = s.u + (rand(s.u, s.w, 31) - 0.5) * (HOUSE_U - 6);
  return [planToWorld(u, s.w + side * (HOUSE_W / 2 + 1.6))];
});

// ---------- Where things are ----------

/** A quick reject: nothing of the city or its great bridge lies outside this box. */
const BOUNDS = (() => {
  const xs = [LAGOON.x - LAGOON.radius, LAGOON.x + LAGOON.radius, MAINLAND_END.x, CITY_LANDING.x];
  const zs = [LAGOON.z - LAGOON.radius, LAGOON.z + LAGOON.radius, MAINLAND_END.z, CITY_LANDING.z];
  return { minX: Math.min(...xs) - 40, maxX: Math.max(...xs) + 40, minZ: Math.min(...zs) - 40, maxZ: Math.max(...zs) + 40 };
})();

/** Whether (x, z) is anywhere near the city or its great bridge (a cheap first check). */
export function nearHashenza(x: number, z: number): boolean {
  return x >= BOUNDS.minX && x <= BOUNDS.maxX && z >= BOUNDS.minZ && z <= BOUNDS.maxZ;
}

/** How far along the great bridge (0..1, its gate to the city) (x, z) lies, and how far off its middle line. */
function alongMain(x: number, z: number): { t: number; off: number } {
  const { a, b } = MAIN_BRIDGE;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const t = ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz);
  const c = Math.max(0, Math.min(1, t));
  return { t, off: hypot(x - (a.x + dx * c), z - (a.z + dz * c)) };
}

/**
 * Hashenza's own ground, from its gate on: the city on its lagoon and the great bridge out to it (and a margin either side of it).
 * Nothing wild grows, roams or is let loose there.
 */
export function inHashenza(x: number, z: number): boolean {
  if (!nearHashenza(x, z)) return false;
  if (hypot(x - LAGOON.x, z - LAGOON.z) < LAGOON.radius + 25) return true;
  const m = alongMain(x, z);
  return m.t >= 0 && m.t <= 1.02 && m.off < MAIN_BRIDGE.width / 2 + 12;
}

/** The bridge (if any) under (x, z): which, and how far along it (0..1). */
export function cityBridgeAt(x: number, z: number): { bridge: CityBridge; t: number; off: number } | null {
  if (!nearHashenza(x, z)) return null;
  for (const bridge of CITY_BRIDGES) {
    const { a, b } = bridge;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len2 = dx * dx + dz * dz;
    const t = ((x - a.x) * dx + (z - a.z) * dz) / len2;
    if (t < -0.01 || t > 1.01) continue;
    const off = hypot(x - (a.x + dx * t), z - (a.z + dz * t));
    if (off <= bridge.width / 2) return { bridge, t: Math.max(0, Math.min(1, t)), off };
  }
  return null;
}

/** A small or great bridge's deck over the water at `t` of the way across (the great bridge from the mainland's, which starts on the land, is TerrainBuilder's). */
export function bridgeDeck(bridge: CityBridge, t: number): number {
  return QUAY_HEIGHT + Math.sin(Math.PI * t) * bridge.rise;
}

/** The island (if any) under (x, z). */
export function islandAt(x: number, z: number): Island | null {
  if (!nearHashenza(x, z)) return null;
  const { u, w } = worldToPlan(x, z);
  const s = ISLAND_GRID.get(Math.round(u / PITCH_U) * 100 + Math.round((w - 8) / PITCH_W));
  if (!s || Math.abs(u - s.u) > BLOCK_U / 2 || Math.abs(w - s.w) > BLOCK_W / 2) return null;
  return s;
}

/** Whether (x, z) is at a bridge's foot (where the railing along the island's edge leaves a gap). */
function atBridgeFoot(x: number, z: number): boolean {
  for (const b of CITY_BRIDGES) for (const e of [b.a, b.b]) if (hypot(x - e.x, z - e.z) < b.width / 2 + 1.6) return true;
  return false;
}

/** Inside a building of the city (or within `gap` of its walls). */
function inBuilding(s: Island, u: number, w: number, gap: number): boolean {
  if (s.kind === "piazza") {
    if (Math.abs(u - CAMPANILE.u) < CAMPANILE.half + gap && Math.abs(w - CAMPANILE.w) < CAMPANILE.half + gap) return true;
    return Math.abs(u - LOGGIA.u) < LOGGIA.halfU + gap && Math.abs(w - LOGGIA.w) < LOGGIA.halfW + gap;
  }
  // Everywhere else the buildings fill the island inside its walk.
  return Math.abs(u - s.u) < HOUSE_U / 2 + gap && Math.abs(w - s.w) < HOUSE_W / 2 + gap;
}

/**
 * True inside a building of the city, or within `gap` of its walls — and, with a gap, at the railing along an island's edge (except
 * where a bridge comes down): people go round them, keeping that far off.
 */
export function hashenzaSolid(x: number, z: number, gap = 0): boolean {
  if (!nearHashenza(x, z)) return false;
  // A bridge's parapets: along both its sides, from one end to the other (not where it meets the walk at either end).
  if (gap > 0) {
    const on = cityBridgeAt(x, z);
    if (on && on.off > on.bridge.width / 2 - PARAPET - gap) {
      const len = hypot(on.bridge.b.x - on.bridge.a.x, on.bridge.b.z - on.bridge.a.z);
      if (on.t * len > 1.5 && (1 - on.t) * len > 1.5) return true;
    }
  }
  const { u, w } = worldToPlan(x, z);
  const s = islandAt(x, z);
  if (!s) {
    // The arrival square: its fountain, and its railing (along every side but the one it shares with its island).
    if (!onLandingSquare(u, w)) return false;
    const q = LANDING_SQUARE;
    if (hypot(u - (q.u0 + q.u1) / 2, w - (q.w0 + q.w1) / 2) < 4.5 + gap) return true;
    if (gap <= 0) return false;
    const edge = Math.min(q.u1 - u, w - q.w0, q.w1 - w);
    return edge < RAILING_INSET + gap && !atBridgeFoot(x, z);
  }
  if (inBuilding(s, u, w, gap)) return true;
  if (gap <= 0) return false;
  const edge = Math.min(BLOCK_U / 2 - Math.abs(u - s.u), BLOCK_W / 2 - Math.abs(w - s.w));
  // (No railing where the island meets the arrival square.)
  if (s === LANDING_SQUARE.island && onLandingSquare(u, w, 1)) return false;
  return edge < RAILING_INSET + gap && !atBridgeFoot(x, z);
}

/** The roof surface of a house at plan (u, w), above the water: up its gable to the ridge. */
function houseRoof(h: House, w: number): number {
  const eaves = PAVING_HEIGHT + h.tall + CORNICE;
  return eaves + h.roofH * Math.max(0, 1 - Math.abs(w - h.w) / (h.depth / 2 + 0.25));
}

/**
 * The top of the city's buildings at (x, z), above the water — where someone standing (or the Budmobile hovering) on them is: a
 * house's roof, the basilica's roof or one of its domes, the palace's roof, the bell tower's top. Null where there's no building.
 * With a `gap`, the highest point of any building within that distance (what has to be flown over to get there).
 */
export function hashenzaRoof(x: number, z: number, gap = 0): number | null {
  const s = islandAt(x, z);
  if (!s) return null;
  const { u, w } = worldToPlan(x, z);
  if (!inBuilding(s, u, w, gap)) return null;
  if (s.kind === "piazza") {
    const tower = Math.abs(u - CAMPANILE.u) < CAMPANILE.half + gap && Math.abs(w - CAMPANILE.w) < CAMPANILE.half + gap;
    return PAVING_HEIGHT + (tower ? CAMPANILE.top : LOGGIA.top);
  }
  if (s.kind === "basilica") {
    let top = PAVING_HEIGHT + BASILICA.height;
    for (const [du, dw, r] of BASILICA.domes) {
      const d = hypot(u - (s.u + du), w - (s.w + dw)) - gap;
      if (d < r + 0.3) top = Math.max(top, PAVING_HEIGHT + BASILICA.height + 2.2 + Math.sqrt(Math.max(0, r * r - Math.max(0, d) * Math.max(0, d))) + (d < 0.8 ? 3 : 0));
    }
    return top;
  }
  if (s.kind === "palazzo") {
    const eaves = PAVING_HEIGHT + PALAZZO.arcade + PALAZZO.wall + 0.5;
    const half = HOUSE_W / 2 - 1;
    return eaves + PALAZZO.roof * Math.max(0, 1 - Math.max(0, Math.abs(w - s.w) - gap) / half);
  }
  let top: number | null = null;
  for (const h of HOUSES.get(s) ?? []) {
    if (Math.abs(u - h.u) > h.width / 2 + gap || Math.abs(w - h.w) > h.depth / 2 + gap) continue;
    const here = gap > 0 ? PAVING_HEIGHT + h.tall + CORNICE + h.roofH : houseRoof(h, w);
    top = top === null ? here : Math.max(top, here);
  }
  return top ?? PAVING_HEIGHT + 15;
}

/** The city's own ground under (x, z), above the water level — a roof, an island's paving or a bridge's deck — or null (water, or not the city). The great bridge's deck isn't here (see TerrainBuilder). */
export function hashenzaGround(x: number, z: number): number | null {
  const on = cityBridgeAt(x, z);
  if (on && on.bridge.kind !== "main") return bridgeDeck(on.bridge, on.t);
  if (!islandAt(x, z)) {
    if (!nearHashenza(x, z)) return null;
    const { u, w } = worldToPlan(x, z);
    return onLandingSquare(u, w) ? PAVING_HEIGHT : null;
  }
  return hashenzaRoof(x, z) ?? PAVING_HEIGHT;
}

// ---------- The shops ----------

/**
 * Hashenza's Headshop, Coffeeshop, Waffenschmied and Customer Support: four houses near the arrival square (the nearest ones, a few doors apart), each a shop
 * on its ground floor — a sign and an awning over its door on the walk (HashenzaBuilder), its keeper at the door. Where the door is,
 * which way it faces out, and the house.
 */
export const HASHENZA_SHOPS: { kind: "weapons-store" | "coffee-shop" | "waffenschmied" | "customer-support"; title: string; door: Pt; out: Pt; front: Pt; house: House; yaw: number }[] = (() => {
  const all: { house: House; island: Island; door: Pt }[] = [];
  for (const [island, houses] of HOUSES) {
    for (const house of houses) {
      if (house.width < 6) continue; // room for a shop front
      all.push({ house, island, door: planToWorld(house.u, island.w + house.side * (HOUSE_W / 2 + 1.6)) });
    }
  }
  // (Scattered over the city: the first by the arrival square, each of the others as far as can be from those before it — no further than a walk across.)
  all.sort((a, b) => hypot(a.door.x - CITY_LANDING.x, a.door.z - CITY_LANDING.z) - hypot(b.door.x - CITY_LANDING.x, b.door.z - CITY_LANDING.z));
  const picked: typeof all = [all[0]];
  const inReach = all.filter((c) => hypot(c.door.x - CITY_LANDING.x, c.door.z - CITY_LANDING.z) < 175);
  while (picked.length < 4) {
    const gap = (c: (typeof all)[number]) => Math.min(...picked.map((p) => hypot(p.door.x - c.door.x, p.door.z - c.door.z)));
    picked.push(inReach.reduce((best, c) => (gap(c) > gap(best) ? c : best)));
  }
  const kinds = [
    ["weapons-store", "HEADSHOP"],
    ["coffee-shop", "COFFEESHOP"],
    ["waffenschmied", "WAFFENSCHMIED"],
    ["customer-support", "CUSTOMER SUPPORT"],
  ] as const;
  return picked.map((c, i) => ({
    kind: kinds[i][0],
    title: kinds[i][1],
    door: c.door,
    out: { x: UZ * c.house.side, z: -UX * c.house.side },
    front: planToWorld(c.house.u, c.island.w + c.house.side * (HOUSE_W / 2 + 0.03)),
    house: c.house,
    yaw: CITY_YAW + (c.house.side > 0 ? Math.PI / 2 : -Math.PI / 2),
  }));
})();

/** Hashenza's two dealers (content/cities/dealers): at the doors of the two houses furthest from the arrival square — its back corners. */
export const HASHENZA_DEALER_SPOTS: { at: Pt; yaw: number }[] = (() => {
  const doors: { door: Pt; side: number }[] = [];
  for (const [island, houses] of HOUSES) for (const house of houses) doors.push({ door: planToWorld(house.u, island.w + house.side * (HOUSE_W / 2 + 1.6)), side: house.side });
  doors.sort((a, b) => hypot(b.door.x - CITY_LANDING.x, b.door.z - CITY_LANDING.z) - hypot(a.door.x - CITY_LANDING.x, a.door.z - CITY_LANDING.z));
  const out: { at: Pt; yaw: number }[] = [];
  for (const d of doors) {
    if (out.length === 2) break;
    if (out.some((o) => hypot(o.at.x - d.door.x, o.at.z - d.door.z) < 60)) continue;
    out.push({ at: d.door, yaw: CITY_YAW + (d.side > 0 ? Math.PI / 2 : -Math.PI / 2) });
  }
  return out;
})();
