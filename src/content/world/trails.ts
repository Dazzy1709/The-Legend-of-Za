// src/content/world/trails.ts
// The short cuts: narrow sand trails trodden across the country between the roads — where two roads come near each other with open
// land between, a winding footpath from one to the other (a metre or two wide, bending as a path walked into the grass does). Worked
// out once from the roads, the first time they're asked for (geography's own tables are all in place by then).

import { BATTLE_AREA, LOST_RUINS, ROAD_LINES, SPLIFFORD_CENTER, SPLIFFORD_FLAT_RADIUS, coastAt, distanceToRoad, hamletAt, isWater, samplePath, townAt, type Point } from "./geography";
import { hypot } from "./hypot";

/** How wide a trail is either side of its middle (m). */
export const TRAIL_HALF_WIDTH = 0.85;
/** The gaps a trail is laid across: two roads at least this far apart (m) at their nearest… */
const MIN_GAP = 80;
/** …and no further than this. */
const MAX_GAP = 420;
/** The most trails between any one pair of roads, and how far apart along them two of those must be (m). */
const PER_PAIR = 3;
const PAIR_SPREAD = 350;
/** The capital's plateau (TerrainBuilder's CITY_RADIUS), kept off. */
const CAPITAL_CLEAR = 300;

const rand = (a: number, b: number, k: number) => {
  const v = Math.sin(a * 12.9898 + b * 78.233 + k * 37.719) * 43758.5453;
  return v - Math.floor(v);
};

/** Whether a trail may cross (x, z): open country — no water, town, hamlet, the capital, the arenas, nor the coast. */
function open(x: number, z: number): boolean {
  if (isWater(x, z, 4)) return false;
  if (hypot(x, z) < CAPITAL_CLEAR) return false;
  if (hypot(x, z) > coastAt(x, z) - 70) return false;
  if (townAt(x, z, 20) || hamletAt(x, z, 14)) return false;
  if (hypot(x - SPLIFFORD_CENTER.x, z - SPLIFFORD_CENTER.z) < SPLIFFORD_FLAT_RADIUS + 30) return false;
  if (hypot(x - BATTLE_AREA.center.x, z - BATTLE_AREA.center.z) < BATTLE_AREA.clearRadius + 10) return false;
  if (hypot(x - LOST_RUINS.center.x, z - LOST_RUINS.center.z) < LOST_RUINS.clearRadius + 10) return false;
  return true;
}

let lines: Point[][] | null = null;

/** Every trail's line (points ~3 m apart), from one road's middle to another's. */
export function trailLines(): Point[][] {
  if (lines) return lines;
  const out: Point[][] = [];
  const mids: Point[] = []; // (every trail's middle so far: no two laid along nearly the same way)
  // Each road looked at every ~30 m.
  const coarse = ROAD_LINES.map((line) => line.filter((_, i) => i % 10 === 0));
  for (let a = 0; a < coarse.length; a++) {
    for (let b = a + 1; b < coarse.length; b++) {
      // Every near pair of points between the two, nearest first.
      const pairs: { p: Point; q: Point; d: number }[] = [];
      for (const p of coarse[a]) {
        for (const q of coarse[b]) {
          const d = hypot(p.x - q.x, p.z - q.z);
          if (d >= MIN_GAP && d <= MAX_GAP) pairs.push({ p, q, d });
        }
      }
      pairs.sort((u, v) => u.d - v.d);
      const taken: Point[] = [];
      for (const { p, q, d } of pairs) {
        if (taken.length >= PER_PAIR) break;
        const mid = { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 };
        if (taken.some((t) => hypot(t.x - mid.x, t.z - mid.z) < PAIR_SPREAD)) continue;
        if (mids.some((t) => hypot(t.x - mid.x, t.z - mid.z) < 140)) continue;
        // (A real gap: the roads don't meet near here anyway — its middle well off every road.)
        if (distanceToRoad(mid.x, mid.z) < Math.min(60, d * 0.3)) continue;
        // Bending: through a point off to one side of the straight way, and wobbling a little either side of that.
        const nx = -(q.z - p.z) / d;
        const nz = (q.x - p.x) / d;
        const bend = (rand(mid.x, mid.z, 1) - 0.5) * d * 0.45;
        const via = { x: mid.x + nx * bend, z: mid.z + nz * bend };
        const n = Math.max(4, Math.round(d / 3));
        const raw: Point[] = [];
        for (let i = 0; i <= n; i++) {
          const t = i / n;
          // (A quadratic curve through `via`, and a slow wobble — nothing at the ends, where it leaves and joins a road.)
          const x = (1 - t) * (1 - t) * p.x + 2 * (1 - t) * t * via.x + t * t * q.x;
          const z = (1 - t) * (1 - t) * p.z + 2 * (1 - t) * t * via.z + t * t * q.z;
          const wob = Math.sin(t * Math.PI) * (Math.sin(t * 9 + mid.x) * 2.2 + Math.sin(t * 23 + mid.z) * 0.8);
          raw.push({ x: x + nx * wob, z: z + nz * wob });
        }
        // Over open country all the way (its ends lie on the roads themselves).
        if (!raw.every((r, i) => i < 3 || i > raw.length - 4 || open(r.x, r.z))) continue;
        taken.push(mid);
        mids.push(mid);
        out.push(samplePath(raw, 3));
      }
    }
  }
  lines = [...out, ...extraLines];
  return lines;
}

/** Footpaths made elsewhere (the lone houses' ways to the road), drawn and kept clear of as the trails are. */
const extraLines: Point[][] = [];
export function addTrailLines(more: Point[][]) {
  extraLines.push(...more);
  if (lines) lines = [...lines, ...more];
  cells = null;
}

/** Side of the cells of the trails' look-up. */
const CELL = 8;
let cells: Map<number, Point[][]> | null = null;

/** Distance from (x, z) to the nearest trail's middle (Infinity when none passes within a few metres). */
export function distanceToTrail(x: number, z: number): number {
  if (!cells) {
    cells = new Map();
    for (const line of trailLines()) {
      for (let i = 0; i < line.length - 1; i++) {
        const key = Math.floor(line[i].x / CELL) * 100003 + Math.floor(line[i].z / CELL);
        for (let dx = -1; dx <= 1; dx++) {
          for (let dz = -1; dz <= 1; dz++) {
            const k = key + dx * 100003 + dz;
            const list = cells.get(k) ?? [];
            list.push([line[i], line[i + 1]]);
            cells.set(k, list);
          }
        }
      }
    }
  }
  const segs = cells.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL));
  if (!segs) return Infinity;
  let best = Infinity;
  for (const [a, b] of segs) {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, hypot(x - (a.x + dx * t), z - (a.z + dz * t)));
  }
  return best;
}
