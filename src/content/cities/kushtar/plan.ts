// src/content/cities/kushtar/plan.ts
// The capital laid out like an old town grown up round its castle, not a grid: the castle in the middle of its plaza (where the palace
// was — the story's scenes before its gate are where they were), the noble quarter round it behind a wall of its own with a gate on
// each of the four main streets and a tower on each side, lanes along the wall inside and out, lanes out from the noble quarter to the
// city wall between the main streets, rings of lanes round the city and one along the inside of its wall, alleys off them, a small market
// square in each quarter, and the houses along every street, shoulder to shoulder, each facing its street — the same houses as the
// villages', each quarter its own two (and the main streets all the one big stone house), many of them with a garden behind.
// Plain numbers, so the builders (CityBuilder's houses and walls, TownBuilder's lanes and ground), the minimap and the crowds share it.

import { BUILDING_MODEL_SIZE, type BuildingModel, type BuildingPlacement, type NPCPlacement } from "../../../types";
import { footprintsMeet } from "../towns/villageLayouts";
import { BUILDINGS } from "./placements";
import { RING_ROAD_RADIUS, WALL_RADIUS } from "./streets";

export interface KushtarStreet {
  id: string;
  pts: { x: number; z: number }[];
  width: number;
  /** The four ways in from the gates. */
  main?: boolean;
  /** Houses along its sides: both, only the side toward `centre` ("inner"), only the side away from it ("outer"), or none. */
  houses?: "both" | "inner" | "outer" | "none";
  centre?: { x: number; z: number };
  /** Trodden earth, not stone — as a poor village's lanes are. */
  mud?: boolean;
}

/** The castle, in the middle of its plaza: its walls' square (half-sizes), its gatehouse's front toward the south (where the palace's porch was). */
export const CASTLE = { x: 32.5, z: 40, halfX: 17, halfZ: 19, towerRadius: 4.4 };

/** The noble quarter (the Adelsviertel), round the castle and its plaza, behind its own wall: its middle, the wall's radius, its make. */
export const ADEL = { x: 12, z: 12, r: 98, wallDepth: 2.6, wallHeight: 12, towerRadius: 5.2, gateHalf: 6.2 };
const fromAdel = (x: number, z: number) => Math.hypot(x - ADEL.x, z - ADEL.z);

/** The plaza: open paved ground round the castle, the square before its gate, and the old plaza west of it — three rounds that run into one. */
export const PLAZA_DISCS = [
  { x: CASTLE.x, z: CASTLE.z, r: 35 },
  { x: 32.5, z: -9.5, r: 25 },
  { x: 0, z: 1, r: 19 },
];

type Quarter = "noble" | "trade" | "craft" | "farm";

/** A quarter's own small market square: its middle, its size, whose it is. */
export interface SmallSquare {
  x: number;
  z: number;
  r: number;
  quarter: Quarter;
}

const hash = (i: number, k = 0) => {
  const v = Math.sin(i * 12.9898 + k * 78.233 + 4.17) * 43758.5453;
  return v - Math.floor(v);
};

/** How far into the castle's plaza (x, z) lies (positive inside, m) — its edge a little uneven. */
export function castlePlazaDepth(x: number, z: number): number {
  let best = -Infinity;
  for (const d of PLAZA_DISCS) {
    const a = Math.atan2(x - d.x, z - d.z);
    const r = d.r * (1 + 0.05 * Math.sin(a * 3 + d.x) + 0.035 * Math.sin(a * 7 + d.z));
    best = Math.max(best, r - Math.hypot(x - d.x, z - d.z));
  }
  return best;
}

/** How far into any of the capital's open squares (x, z) lies — the castle's plaza or a quarter's market square (positive inside, m). */
export function plazaDepth(x: number, z: number): number {
  let best = castlePlazaDepth(x, z);
  for (const s of SMALL_SQUARES) best = Math.max(best, s.r - Math.hypot(x - s.x, z - s.z));
  return best;
}

/** Which of the city's four quarters (x, z) is in: the noble one inside its wall, then the trade quarter north-east, the crafts south, the farmers west. */
export function kushtarQuarter(x: number, z: number): Quarter {
  if (fromAdel(x, z) < ADEL.r) return "noble";
  const b = ((Math.atan2(x, z) * 180) / Math.PI + 360) % 360;
  if (b < 120) return "trade";
  if (b < 240) return "craft";
  return "farm";
}

// ---------- Streets ----------

const bezier = (a: { x: number; z: number }, c: { x: number; z: number }, b: { x: number; z: number }, t: number) => ({
  x: (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * c.x + t * t * b.x,
  z: (1 - t) * (1 - t) * a.z + 2 * (1 - t) * t * c.z + t * t * b.z,
});

/** A way from `a` to `b` bowed toward `c`, wandering a little side to side (`wander` m) as an old street does, every `step` m. */
function way(a: { x: number; z: number }, c: { x: number; z: number }, b: { x: number; z: number }, wander: number, seed: number, step = 3) {
  const approx = Math.hypot(c.x - a.x, c.z - a.z) + Math.hypot(b.x - c.x, b.z - c.z);
  const n = Math.max(2, Math.ceil(approx / step));
  const pts: { x: number; z: number }[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = bezier(a, c, b, t);
    const q = bezier(a, c, b, Math.min(1, t + 0.01));
    const p0 = bezier(a, c, b, Math.max(0, t - 0.01));
    const len = Math.hypot(q.x - p0.x, q.z - p0.z) || 1;
    const off = wander * Math.sin(Math.PI * t) * (Math.sin(t * 7.1 + seed) * 0.65 + Math.sin(t * 15.3 + seed * 2.3) * 0.35);
    pts.push({ x: p.x - ((q.z - p0.z) / len) * off, z: p.z + ((q.x - p0.x) / len) * off });
  }
  return pts;
}

const polar = (bearing: number, r: number, c = { x: 0, z: 0 }) => ({ x: c.x + Math.sin(bearing) * r, z: c.z + Math.cos(bearing) * r });
const deg = (d: number) => (d * Math.PI) / 180;
const bearingOf = (x: number, z: number, c = { x: 0, z: 0 }) => (Math.atan2(x - c.x, z - c.z) + Math.PI * 2) % (Math.PI * 2);
const angleGap = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/** A ring of lane round `centre`, wavy, left out over the arcs `gaps` ([from, to] bearings, radians). */
function ring(id: string, base: number, waves: [number, number, number][], width: number, gaps: [number, number][] = [], houses: KushtarStreet["houses"] = "both", centre = { x: 0, z: 0 }): KushtarStreet[] {
  const out: KushtarStreet[] = [];
  const n = Math.ceil((Math.PI * 2 * base) / 3.2);
  let run: { x: number; z: number }[] = [];
  const inGap = (a: number) => gaps.some(([f, t]) => a >= f && a <= t);
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    if (inGap(a)) {
      if (run.length > 1) out.push({ id: `${id}-${out.length}`, pts: run, width, houses, centre });
      run = [];
      continue;
    }
    run.push(polar(a, ringRadius(base, waves, a), centre));
  }
  if (run.length > 1) out.push({ id: `${id}-${out.length}`, pts: run, width, houses, centre });
  return out;
}
const ringRadius = (base: number, waves: [number, number, number][], a: number) => base + waves.reduce((s, [amp, f, ph]) => s + amp * Math.sin(a * f + ph), 0);

const GATE_IN = WALL_RADIUS + 2; // (out through the gate's opening, to the bridge over the moat)
const MAIN_WIDTH = 6.6;
const LANE_WIDTH = 4.2;
const ALLEY_WIDTH = 3;
/** The lanes round the noble quarter's wall: inside it and outside. */
const ADEL_IN = ADEL.r - 8;
const ADEL_OUT = ADEL.r + 8;
/** The rings round the city (about its centre), and their waves. */
const RING_MID: [number, [number, number, number][]] = [
  152,
  [
    [5, 4, 0.7],
    [3, 9, 2.2],
  ],
];
const RING_OUTER: [number, [number, number, number][]] = [
  184,
  [
    [7, 2, 2],
    [4, 5, 1],
  ],
];
const RING_FAR: [number, [number, number, number][]] = [
  212,
  [
    [4, 3, 0.2],
    [3, 8, 1.4],
  ],
];

/** The landmarks' footprints (the castle's with its towers and gatehouse). */
const LANDMARK_FEET: { position: { x: number; z: number }; width: number; depth: number; facingYaw?: number }[] = [
  ...BUILDINGS.filter((b) => b.id !== "palace-gate").map((b) => ({ position: b.position, width: b.width, depth: b.depth, facingYaw: b.facingYaw })),
  { position: { x: CASTLE.x, z: CASTLE.z - 1 }, width: CASTLE.halfX * 2 + CASTLE.towerRadius * 2 + 2, depth: CASTLE.halfZ * 2 + CASTLE.towerRadius * 2 + 4 },
];

/** Whether a way along `pts`, `width` across, keeps clear of every landmark (by `margin`). */
function clearOfLandmarks(pts: { x: number; z: number }[], width: number, margin: number) {
  return pts.every((p) => !LANDMARK_FEET.some((l) => footprintsMeet({ position: p, width: width + margin * 2, depth: width + margin * 2 }, l, 0)));
}

/** Where the main streets go through the noble quarter's wall: the gates. */
export const ADEL_GATES: { bearing: number; x: number; z: number; along: number }[] = [];

function buildStreets(): KushtarStreet[] {
  const streets: KushtarStreet[] = [];
  // The ways in from the four gates, each to the plaza — none straight, none like another.
  streets.push({ id: "main-north", main: true, width: MAIN_WIDTH, pts: way({ x: 0, z: GATE_IN }, { x: -4, z: 130 }, { x: 22, z: 74 }, 6, 1.1) });
  streets.push({ id: "main-east", main: true, width: MAIN_WIDTH, pts: way({ x: GATE_IN, z: 0 }, { x: 140, z: -16 }, { x: 58, z: 12 }, 7, 2.7) });
  streets.push({ id: "main-south", main: true, width: MAIN_WIDTH, pts: way({ x: 0, z: -GATE_IN }, { x: 12, z: -120 }, { x: 2, z: -16 }, 5, 4.2) });
  streets.push({ id: "main-west", main: true, width: MAIN_WIDTH, pts: way({ x: -GATE_IN, z: 0 }, { x: -130, z: 16 }, { x: -17, z: 3 }, 6, 5.9) });
  // Where each crosses the noble quarter's wall: a gate.
  for (const s of streets) {
    for (let i = 1; i < s.pts.length; i++) {
      const a = s.pts[i - 1];
      const b = s.pts[i];
      const da = fromAdel(a.x, a.z) - ADEL.r;
      const db = fromAdel(b.x, b.z) - ADEL.r;
      if (da * db > 0) continue;
      const t = da / (da - db);
      const x = a.x + (b.x - a.x) * t;
      const z = a.z + (b.z - a.z) * t;
      ADEL_GATES.push({ x, z, bearing: bearingOf(x, z, ADEL), along: Math.atan2(b.x - a.x, b.z - a.z) });
      break;
    }
  }
  const gateNear = (b: number, room: number) => ADEL_GATES.some((g) => angleGap(g.bearing, b) * ADEL.r < room);
  // The lanes along the noble quarter's wall, inside (houses toward the middle) and out (houses away from it).
  streets.push(...ring("adel-in", ADEL_IN, [[1.5, 5, 0.3]], LANE_WIDTH, [], "inner", ADEL));
  streets.push(...ring("adel-out", ADEL_OUT, [[1.5, 6, 1.1]], LANE_WIDTH, [], "outer", ADEL));
  // Inside the wall: a lane out from the plaza's edge to the lane along the wall, in each stretch between two gates (clear of the landmarks).
  const gates = ADEL_GATES.map((g) => g.bearing).sort((a, b) => a - b);
  gates.forEach((g, i) => {
    const next = i + 1 < gates.length ? gates[i + 1] : gates[0] + Math.PI * 2;
    const span = next - g;
    const count = span > deg(110) ? 2 : 1;
    for (let k = 0; k < count; k++) {
      const mid = g + (span * (k + 1)) / (count + 1);
      for (const shift of [0, 6, -6, 12, -12, 18, -18, 24, -24]) {
        const b = mid + deg(shift);
        let r0 = 20;
        while (r0 < ADEL_IN - 20 && castlePlazaDepth(polar(b, r0, ADEL).x, polar(b, r0, ADEL).z) > -1) r0 += 1;
        if (r0 >= ADEL_IN - 20) continue;
        const start = polar(b, r0, ADEL);
        const end = polar(b, ADEL_IN, ADEL);
        const pts = way(start, { x: (start.x + end.x) / 2, z: (start.z + end.z) / 2 }, end, 2.5, b * 3, 3);
        if (!clearOfLandmarks(pts, LANE_WIDTH, 2)) continue;
        streets.push({ id: `adel-spoke-${i}-${k}`, width: LANE_WIDTH, pts });
        break;
      }
    }
  });
  // Outside it: lanes from the lane round the wall out to the lane along the city wall, between the main streets.
  [38, 78, 118, 158, 188, 212, 258, 298, 342].forEach((b, i) => {
    const bearing = deg(b);
    if (gateNear(bearing, 20)) return;
    const start = polar(bearing, ADEL_OUT, ADEL);
    const end = polar(bearingOf(start.x, start.z) + (hash(i, 7) - 0.5) * 0.1, RING_ROAD_RADIUS);
    const mid = { x: (start.x + end.x) / 2, z: (start.z + end.z) / 2 };
    const len = Math.hypot(end.x - start.x, end.z - start.z) || 1;
    const bow = (hash(i, 8) - 0.5) * 26;
    const c = { x: mid.x - ((end.z - start.z) / len) * bow, z: mid.z + ((end.x - start.x) / len) * bow };
    const pts = way(start, c, end, 4, i * 1.7);
    streets.push({ id: `spoke-${i}`, width: LANE_WIDTH, pts });
  });
  // The rings round the city: broken here and there, and the lane along the inside of the city wall.
  streets.push(
    ...ring("ring-mid", RING_MID[0], RING_MID[1], LANE_WIDTH),
  );
  streets.push(
    ...ring("ring-outer", RING_OUTER[0], RING_OUTER[1], LANE_WIDTH),
  );
  streets.push(
    ...ring("ring-far", RING_FAR[0], RING_FAR[1], LANE_WIDTH - 0.6, [
      [0.4, 0.8],
      [1.6, 2.0],
      [2.9, 3.3],
      [4.2, 4.6],
      [5.6, 5.95],
    ]),
  );
  // (The farmers' stretch of the outermost ring: earth too.)
  for (const st of streets) if (st.id.startsWith("ring-far") && kushtarQuarter(st.pts[Math.floor(st.pts.length / 2)].x, st.pts[Math.floor(st.pts.length / 2)].z) === "farm") st.mud = true;
  streets.push(...ring("ring-wall", RING_ROAD_RADIUS, [], 5, [], "inner"));
  // Alleys off the rings: short, in or out, a little crooked — the old town's back ways.
  const rings = [RING_MID, RING_OUTER, RING_FAR];
  for (let i = 0; i < 120; i++) {
    const [base, waves] = rings[i % 3];
    const a = hash(i, 1) * Math.PI * 2;
    const r = ringRadius(base, waves, a);
    const dir = hash(i, 2) < 0.5 ? -1 : 1;
    const length = 14 + hash(i, 3) * 14;
    const start = polar(a, r);
    const end = polar(a + (hash(i, 4) - 0.5) * 0.12, r + dir * length);
    if (fromAdel(end.x, end.z) < ADEL_OUT + 6 || fromAdel(start.x, start.z) < ADEL_OUT + 6) continue;
    const c = { x: (start.x + end.x) / 2 + (hash(i, 5) - 0.5) * 4, z: (start.z + end.z) / 2 + (hash(i, 6) - 0.5) * 4 };
    // (Out in the crafts' and farmers' quarters, most of the back ways are trodden earth — a poor village's lanes.)
    const q = kushtarQuarter(start.x, start.z);
    const mud = (q === "farm" && hash(i, 9) < 0.8) || (q === "craft" && hash(i, 9) < 0.45);
    streets.push({ id: `alley-${i}`, width: ALLEY_WIDTH, pts: way(start, c, end, 0.5, i, 2.5), mud });
  }
  return streets;
}

/** The nearest point on any of `streets` to (x, z), and how far. */
function nearestOn(streets: KushtarStreet[], x: number, z: number) {
  let best: { x: number; z: number; d: number; street: KushtarStreet; i: number } | null = null;
  for (const s of streets) {
    for (let i = 0; i < s.pts.length - 1; i++) {
      const a = s.pts[i];
      const b = s.pts[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
      const px = a.x + dx * t;
      const pz = a.z + dz * t;
      const d = Math.hypot(x - px, z - pz);
      if (!best || d < best.d) best = { x: px, z: pz, d, street: s, i };
    }
  }
  return best;
}

/**
 * The streets with every stretch that would run through a landmark (or, for the lanes round the noble quarter's middle, over the
 * castle's plaza) left out: a lane ends short of a building, it never runs under one. The main streets are kept whole.
 */
function trimmed(streets: KushtarStreet[]): KushtarStreet[] {
  const out: KushtarStreet[] = [];
  for (const s of streets) {
    if (s.main) {
      out.push(s);
      continue;
    }
    const hit = (p: { x: number; z: number }) => LANDMARK_FEET.find((l) => footprintsMeet({ position: p, width: s.width + 3, depth: s.width + 3 }, l, 0));
    let run: { x: number; z: number }[] = [];
    let n = 0;
    const flush = () => {
      if (run.length > 2) out.push({ ...s, id: n++ ? `${s.id}~${n}` : s.id, pts: run });
      run = [];
    };
    // Where it runs into a landmark: round it, a curve out past its side and back onto the line beyond — or, if no way round is
    // clear, it stops short.
    let blockedBy: (typeof LANDMARK_FEET)[number] | null = null;
    for (const p of s.pts) {
      const l = hit(p);
      if (l) {
        blockedBy ??= l;
        continue;
      }
      if (blockedBy && run.length) {
        const a = run[run.length - 1];
        const c = blockedBy.position;
        const mid = { x: (a.x + p.x) / 2, z: (a.z + p.z) / 2 };
        let ax = mid.x - c.x;
        let az = mid.z - c.z;
        let al = Math.hypot(ax, az);
        if (al < 0.5) {
          ax = -(p.z - a.z);
          az = p.x - a.x;
          al = Math.hypot(ax, az) || 1;
        }
        const need = Math.hypot(blockedBy.width, blockedBy.depth) / 2 + s.width / 2 + 3;
        const ctrl = { x: c.x + (ax / al) * need * 2, z: c.z + (az / al) * need * 2 };
        const round = way(a, ctrl, p, 0, 0, 2.5);
        if (round.every((q) => !hit(q) && castlePlazaDepth(q.x, q.z) < 0 && !nearAdelWallBand(q.x, q.z, s.centre === ADEL))) run.push(...round.slice(1, -1));
        else flush();
      } else if (blockedBy) flush();
      blockedBy = null;
      run.push(p);
    }
    flush();
  }
  return out;
}

/** Whether (x, z) is on the noble quarter's wall line (a lane on either side of it never crosses it — `alongIt` lanes are its own). */
function nearAdelWallBand(x: number, z: number, alongIt: boolean) {
  return !alongIt && Math.abs(fromAdel(x, z) - ADEL.r) < ADEL.wallDepth / 2 + 3;
}

/**
 * Every lane's loose end joined to the nearest other street, so none stops in the middle of nowhere: an alley runs on to the next lane,
 * a broken ring out to the lane along the wall. An end with no street near enough to join (or no clear way to it) goes, with its lane.
 */
function joined(streets: KushtarStreet[]): KushtarStreet[] {
  const out: KushtarStreet[] = [];
  /** The nearest point of another street to the end `p` (`dir`: the way the lane runs out there; `other`: its other end). */
  const nearestOther = (self: KushtarStreet, p: { x: number; z: number }, dir?: { x: number; z: number }, other?: { x: number; z: number }) => {
    let best: { x: number; z: number; d: number } | null = null;
    for (const o of streets) {
      if (o === self || o.id.split("~")[0] === self.id.split("~")[0]) continue;
      // (Not back onto the street its other end leaves from: on to the next one.)
      if (other && o.pts.some((q) => Math.hypot(q.x - other.x, q.z - other.z) < o.width / 2 + self.width / 2 + 1.5)) continue;
      for (const q of o.pts) {
        const d = Math.hypot(q.x - p.x, q.z - p.z);
        // (Ahead of it, not off to the side or behind: no hooks.)
        if (dir && d > 1 && ((q.x - p.x) * dir.x + (q.z - p.z) * dir.z) / d < 0.55) continue;
        if (!best || d < best.d) best = { x: q.x, z: q.z, d };
      }
    }
    return best;
  };
  for (const s of streets) {
    if (s.main) {
      out.push(s);
      continue;
    }
    let pts = s.pts;
    let ok = true;
    // (A ring that closes on itself has no loose ends.)
    const closed = Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].z - pts[pts.length - 1].z) < 1;
    for (const end of closed ? [] : [0, 1]) {
      const p = end ? pts[pts.length - 1] : pts[0];
      const q = end ? pts[pts.length - 2] : pts[1];
      const touching = nearestOther(s, p);
      if (touching && touching.d < s.width / 2 + 1.5) continue; // (on another street already)
      // (Onward the way it was going, bending to meet the next street ahead.)
      const len = Math.hypot(p.x - q.x, p.z - q.z) || 1;
      const dir = { x: (p.x - q.x) / len, z: (p.z - q.z) / len };
      const near = nearestOther(s, p, dir, end ? pts[0] : pts[pts.length - 1]);
      const ahead = { x: p.x + dir.x * Math.min(6, (near?.d ?? 12) / 2), z: p.z + dir.z * Math.min(6, (near?.d ?? 12) / 2) };
      if (!near || near.d > 32) {
        ok = !s.id.startsWith("alley");
        continue;
      }
      const link = way(p, ahead, near, 0, 0, 2.5);
      const clear = link.every((r) => !LANDMARK_FEET.some((l) => footprintsMeet({ position: r, width: s.width + 2, depth: s.width + 2 }, l, 0)) && castlePlazaDepth(r.x, r.z) < 0 && !nearAdelWallBand(r.x, r.z, s.centre === ADEL));
      if (!clear) {
        ok = !s.id.startsWith("alley");
        continue;
      }
      pts = end ? [...pts, ...link.slice(1)] : [...link.reverse(), ...pts.slice(1)];
    }
    if (ok) out.push({ ...s, pts });
  }
  return out;
}

const BASE_STREETS = joined(trimmed(buildStreets()));

/** The wall round the noble quarter: its stretches between the gates (bearings from its middle), and its four towers, one on each side between two gates. */
export const ADEL_WALL: [number, number][] = (() => {
  const gates = ADEL_GATES.map((g) => g.bearing).sort((a, b) => a - b);
  const half = (ADEL.gateHalf + 2.2) / ADEL.r; // (the gatehouse's towers stand either side of the opening)
  return gates.map((g, i) => {
    const next = i + 1 < gates.length ? gates[i + 1] : gates[0] + Math.PI * 2;
    return [g + half, next - half] as [number, number];
  });
})();
export const ADEL_TOWERS: { x: number; z: number; bearing: number }[] = ADEL_WALL.map(([a, b]) => {
  // (Half way between the gates — or as near it as stands clear of the landmarks.)
  for (const shift of [0, 0.06, -0.06, 0.12, -0.12, 0.18, -0.18]) {
    const bearing = (a + b) / 2 + shift;
    const p = polar(bearing, ADEL.r, ADEL);
    if (!LANDMARK_FEET.some((l) => footprintsMeet({ position: p, width: ADEL.towerRadius * 2 + 3, depth: ADEL.towerRadius * 2 + 3 }, l, 0))) return { ...p, bearing };
  }
  const bearing = (a + b) / 2;
  return { ...polar(bearing, ADEL.r, ADEL), bearing };
});

// ---------- The quarters' squares ----------

/** Where two streets cross (the first crossing of `a` and `b`, if any). */
function crossing(a: KushtarStreet, b: KushtarStreet) {
  for (let i = 1; i < a.pts.length; i++) {
    for (let j = 1; j < b.pts.length; j++) {
      const p = a.pts[i - 1];
      const p2 = a.pts[i];
      const q = b.pts[j - 1];
      const q2 = b.pts[j];
      const d = (p2.x - p.x) * (q2.z - q.z) - (p2.z - p.z) * (q2.x - q.x);
      if (Math.abs(d) < 1e-9) continue;
      const t = ((q.x - p.x) * (q2.z - q.z) - (q.z - p.z) * (q2.x - q.x)) / d;
      const u = ((q.x - p.x) * (p2.z - p.z) - (q.z - p.z) * (p2.x - p.x)) / d;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return { x: p.x + (p2.x - p.x) * t, z: p.z + (p2.z - p.z) * t };
    }
  }
  return null;
}

/** A small market square in each quarter: where a lane out from the middle crosses the ring round the city (the noble quarter's: on one of its lanes, half way out). */
export const SMALL_SQUARES: SmallSquare[] = (() => {
  const out: SmallSquare[] = [];
  const spokes = BASE_STREETS.filter((s) => s.id.startsWith("spoke-"));
  const mids = BASE_STREETS.filter((s) => s.id.startsWith("ring-mid"));
  for (const quarter of ["trade", "craft", "farm"] as const) {
    let spot: { x: number; z: number } | null = null;
    for (const s of spokes) {
      for (const m of mids) {
        const c = crossing(s, m);
        if (c && kushtarQuarter(c.x, c.z) === quarter && !spot && !LANDMARK_FEET.some((l) => footprintsMeet({ position: c, width: 30, depth: 30 }, l, 0))) spot = c;
      }
    }
    // (Else anywhere along the ring in that quarter with room.)
    if (!spot)
      for (const m of mids)
        for (const p of m.pts)
          if (!spot && kushtarQuarter(p.x, p.z) === quarter && !LANDMARK_FEET.some((l) => footprintsMeet({ position: p, width: 34, depth: 34 }, l, 0)) && !out.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 80)) spot = p;
    if (spot) out.push({ ...spot, r: 13, quarter });
  }
  // The noble quarter's: by a lane in it, half way to the wall, where there's room.
  for (const s of BASE_STREETS.filter((st) => st.id.startsWith("adel-spoke-"))) {
    const p = s.pts[Math.floor(s.pts.length * 0.55)];
    if (!LANDMARK_FEET.some((l) => footprintsMeet({ position: p, width: 26, depth: 26 }, l, 0)) && castlePlazaDepth(p.x, p.z) < -14) {
      out.push({ ...p, r: 11, quarter: "noble" });
      break;
    }
  }
  return out;
})();

// ---------- The new shops ----------

/** The capital's second Coffeeshop, Headshop, Werkstatt and Waffenschmied: each on a quarter's market square, facing into it. */
export const KUSHTAR_EXTRA_SHOPS: { buildings: BuildingPlacement[]; npcs: NPCPlacement[] } = (() => {
  const buildings: BuildingPlacement[] = [];
  const npcs: NPCPlacement[] = [];
  const kinds = [
    { kind: "coffee-shop", quarter: "trade", width: BUILDING_MODEL_SIZE.coffeeshop.width, depth: BUILDING_MODEL_SIZE.coffeeshop.depth, height: BUILDING_MODEL_SIZE.coffeeshop.height, front: 6.1, model: "coffeeshop", colorHex: "#6b4423", npc: { name: "Kushtar Coffeeshop", title: "Rest & Recover", colorHex: "#b45309", skin: "seller" } },
    { kind: "weapons-store", quarter: "craft", width: BUILDING_MODEL_SIZE.headshop.width, depth: BUILDING_MODEL_SIZE.headshop.depth, height: BUILDING_MODEL_SIZE.headshop.height, front: 6.6, model: "headshop", colorHex: "#57534e", npc: { name: "Kushtar Headshop", title: "Arms & Armour", colorHex: "#b91c1c", skin: "warriorMale" } },
    { kind: "werkstatt", quarter: "farm", width: 14, depth: 10, height: 7, front: 7.6, colorHex: "#5b4636", npc: { name: "Kushtar Werkstatt", title: "Budmobile Upgrades", colorHex: "#64748b", skin: "warriorMale" } },
    { kind: "waffenschmied", quarter: "trade", width: 9, depth: 9, height: 6, front: 6.6, colorHex: "#57534e", npc: { name: "Kushtar Waffenschmied", title: "Weapon Upgrades", colorHex: "#ea580c", skin: "adam" } },
  ] as const;
  for (const k of kinds) {
    const sq = SMALL_SQUARES.find((s) => s.quarter === k.quarter) ?? SMALL_SQUARES[0];
    if (!sq) continue;
    // Round the square's edge, facing in — wherever no street comes in and nothing else stands.
    for (let a = hash(buildings.length, 41) * Math.PI * 2, tries = 0; tries < 36; tries++, a += Math.PI / 18) {
      const off = sq.r + k.depth / 2 + 1.2;
      const x = sq.x + Math.sin(a) * off;
      const z = sq.z + Math.cos(a) * off;
      const facingYaw = Math.atan2(sq.x - x, sq.z - z);
      const foot = { position: { x, z }, width: k.width, depth: k.depth, facingYaw };
      const pts = footprintPoints(foot, 1.5);
      if (pts.some((p) => streetRoomIn(BASE_STREETS, p.x, p.z) < 1)) continue;
      if (LANDMARK_FEET.some((l) => footprintsMeet(foot, l, 2)) || buildings.some((b) => footprintsMeet(foot, b, 2))) continue;
      if (pts.some((p) => Math.abs(fromAdel(p.x, p.z) - ADEL.r) < ADEL.wallDepth + 2)) continue;
      const id = `${k.kind}-kushtar-2`;
      buildings.push({ id, position: { x, z }, width: k.width, depth: k.depth, height: k.height, colorHex: k.colorHex, archetype: "shop", facingYaw, ...("model" in k ? { model: k.model as BuildingModel } : {}) });
      const inside = k.kind === "weapons-store";
      const reach = inside ? k.depth / 2 - 1.1 : k.front;
      npcs.push({ id, name: k.npc.name, title: k.npc.title, dialogueTreeId: `${k.kind}-unused`, position: { x: x + Math.sin(facingYaw) * reach, z: z + Math.cos(facingYaw) * reach }, ...(inside ? { yaw: facingYaw } : {}), colorHex: k.npc.colorHex, skin: k.npc.skin });
      break;
    }
  }
  return { buildings, npcs };
})();

/** Points over a footprint, every `step` m (edges and inside). */
function footprintPoints(f: { position: { x: number; z: number }; width: number; depth: number; facingYaw?: number }, step: number) {
  const yaw = f.facingYaw ?? 0;
  const out: { x: number; z: number }[] = [];
  const nu = Math.max(1, Math.ceil(f.width / step));
  const nv = Math.max(1, Math.ceil(f.depth / step));
  for (let i = 0; i <= nu; i++)
    for (let j = 0; j <= nv; j++) {
      const lx = (i / nu - 0.5) * f.width;
      const lz = (j / nv - 0.5) * f.depth;
      out.push({ x: f.position.x + Math.cos(yaw) * lx + Math.sin(yaw) * lz, z: f.position.z - Math.sin(yaw) * lx + Math.cos(yaw) * lz });
    }
  return out;
}

function streetRoomIn(streets: KushtarStreet[], x: number, z: number) {
  const n = nearestOn(streets, x, z);
  return n ? n.d - n.street.width / 2 : 99;
}

/** Every street of the capital: the plan's, and a way to the door of every landmark and new shop off the nearest of them. */
export const KUSHTAR_STREETS: KushtarStreet[] = (() => {
  const streets = [...BASE_STREETS];
  for (const b of [...BUILDINGS, ...KUSHTAR_EXTRA_SHOPS.buildings]) {
    if (b.id === "palace-gate" || b.id.startsWith("market-stall")) continue;
    const yaw = b.facingYaw ?? 0;
    const door = { x: b.position.x + Math.sin(yaw) * (b.depth / 2 + 2), z: b.position.z + Math.cos(yaw) * (b.depth / 2 + 2) };
    if (plazaDepth(door.x, door.z) > 0) continue; // (on a square already)
    // (The nearest street in front of it that a way can reach clear of every building — never one behind, or the way would run through it.)
    const candidates: { x: number; z: number; d: number; street: KushtarStreet }[] = [];
    for (const st of BASE_STREETS)
      for (const p of st.pts) {
        if ((p.x - b.position.x) * Math.sin(yaw) + (p.z - b.position.z) * Math.cos(yaw) < b.depth / 2 + 1) continue;
        candidates.push({ x: p.x, z: p.z, d: Math.hypot(p.x - door.x, p.z - door.z), street: st });
      }
    candidates.sort((a, c) => a.d - c.d);
    const near = candidates
      .slice(0, 40)
      .find((c) => c.d >= c.street.width / 2 + 1 && c.d < 70 && (fromAdel(door.x, door.z) - ADEL.r) * (fromAdel(c.x, c.z) - ADEL.r) > 0 && clearOfLandmarks(way(door, { x: (door.x + c.x) / 2, z: (door.z + c.z) / 2 }, c, 0, 3, 2), 3.4, 0.2));
    if (!near) continue;
    const mid = { x: (door.x + near.x) / 2, z: (door.z + near.z) / 2 };
    streets.push({ id: `door-${b.id}`, width: 3.4, houses: "none", pts: way(door, mid, near, 0.6, 3, 2.5) });
  }
  return streets;
})();

// A grid of the streets' segments, for asking quickly what's near.
const GRID = 16;
const segGrid = new Map<number, { ax: number; az: number; bx: number; bz: number; half: number; street: KushtarStreet; i: number }[]>();
const gkey = (cx: number, cz: number) => cx * 4099 + cz;
for (const s of KUSHTAR_STREETS) {
  for (let i = 0; i < s.pts.length - 1; i++) {
    const a = s.pts[i];
    const b = s.pts[i + 1];
    const seg = { ax: a.x, az: a.z, bx: b.x, bz: b.z, half: s.width / 2, street: s, i };
    const minX = Math.floor((Math.min(a.x, b.x) - 8) / GRID);
    const maxX = Math.floor((Math.max(a.x, b.x) + 8) / GRID);
    const minZ = Math.floor((Math.min(a.z, b.z) - 8) / GRID);
    const maxZ = Math.floor((Math.max(a.z, b.z) + 8) / GRID);
    for (let cx = minX; cx <= maxX; cx++)
      for (let cz = minZ; cz <= maxZ; cz++) {
        const k = gkey(cx, cz);
        const list = segGrid.get(k);
        if (list) list.push(seg);
        else segGrid.set(k, [seg]);
      }
  }
}

/** The room between (x, z) and the nearest street's edge in the capital (negative on one; large where none's within a few metres). */
export function kushtarStreetRoom(x: number, z: number, except?: KushtarStreet): number {
  const list = segGrid.get(gkey(Math.floor(x / GRID), Math.floor(z / GRID)));
  if (!list) return 99;
  let best = 99;
  for (const s of list) {
    if (s.street === except) continue;
    const dx = s.bx - s.ax;
    const dz = s.bz - s.az;
    const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - (s.ax + dx * t), z - (s.az + dz * t)) - s.half);
  }
  return best;
}

/** The nearest point on the capital's streets to (x, z) — its street, and which of its points it's by (for walking on along it). */
export function nearestKushtarStreet(x: number, z: number): { x: number; z: number; street: KushtarStreet; i: number } | null {
  for (let reach = 0; reach < 6; reach++) {
    const cx = Math.floor(x / GRID);
    const cz = Math.floor(z / GRID);
    let best: { x: number; z: number; d: number; street: KushtarStreet; i: number } | null = null;
    for (let dx = -reach; dx <= reach; dx++)
      for (let dz = -reach; dz <= reach; dz++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== reach) continue;
        for (const s of segGrid.get(gkey(cx + dx, cz + dz)) ?? []) {
          const ex = s.bx - s.ax;
          const ez = s.bz - s.az;
          const t = Math.max(0, Math.min(1, ((x - s.ax) * ex + (z - s.az) * ez) / (ex * ex + ez * ez || 1)));
          const px = s.ax + ex * t;
          const pz = s.az + ez * t;
          const d = Math.hypot(x - px, z - pz);
          if (!best || d < best.d) best = { x: px, z: pz, d, street: s.street, i: s.i };
        }
      }
    if (best) return best;
  }
  return null;
}

/** Whether (x, z) is on or by the noble quarter's wall, its towers and gatehouses (`room` m more). */
export function onAdelWall(x: number, z: number, room = 0): boolean {
  const d = fromAdel(x, z);
  if (Math.abs(d - ADEL.r) < ADEL.wallDepth / 2 + room) {
    const b = bearingOf(x, z, ADEL);
    const inWall = ADEL_WALL.some(([a0, a1]) => {
      const t = (((b - a0) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      return t <= a1 - a0;
    });
    if (inWall) return true;
  }
  if (ADEL_TOWERS.some((t) => Math.hypot(t.x - x, t.z - z) < ADEL.towerRadius + room)) return true;
  // (The gatehouses: a tower either side of each opening.)
  return ADEL_GATES.some((g) => Math.hypot(g.x - x, g.z - z) < ADEL.gateHalf + 4.6 + room && Math.abs(d - ADEL.r) < 4 + room);
}

// ---------- Houses ----------

/** Spots the story uses in the capital (its scenes, its missions): no house is put on any of them. */
const STORY_SPOTS: [number, number][] = [
  [-10, 38], [-14, -16], [-14, 42], [-2, -2], [-2, -6], [-20, -4], [-21, 38], [-22, 40], [-24, -52], [-24, 10], [-26, -12], [-28, 14],
  [-29, -38.5], [-3, -1], [-30, -33], [-32, -36], [-34, -33], [-35.5, -38.5], [-37.5, -82.4], [-37.5, 29.4], [-4, -227], [-6, -9], [-72, -100],
  [-8, -24], [-87.5, -106.4], [0, -215], [0, -230], [0, -4], [0, -8], [0, 5], [112.5, 81.6], [12, -104], [13.5, -117], [14, -16], [14, -120.5],
  [14, -121.5], [14, 56], [19, -109.5], [20, -4], [23, -114.5], [24, -130], [25, -16], [26.5, -24], [27.5, 10.5], [28, -17], [28.5, -25.5],
  [3, -1.5], [30.5, -15], [30.5, -7], [31.5, -17], [32, -22.5], [34.5, -15], [35, -17], [35.5, -19], [4, -227], [4, -113], [40.5, 3],
  [42, -14], [45.5, -12], [47.5, -12], [47.5, -9], [48.5, -14], [52, 6], [53.2, 7.4], [62.5, -81.4], [62.5, -85.3], [74, 29], [74, 32.6], [8, -109],
];

/** Rounds kept clear besides: Chapter Five's cottage and the ground the scene there plays out on, Jürgen's house's door. */
const CLEAR_ROUNDS: [number, number, number][] = [
  [13, -114, 15],
  [-24, -52, 5],
];

/** Each quarter's two houses (nine in ten of its own), and the odd other one; the main streets are lined with the big stone house. */
const QUARTER_CORE: Record<Quarter, [BuildingModel, BuildingModel]> = {
  noble: ["highHouse", "mansion"],
  trade: ["houseRow", "cottageTall"],
  craft: ["house3", "smallHouse"],
  farm: ["cottage", "barn"],
};
const ODD_HOUSES: BuildingModel[] = ["cottage", "house3", "cottageTall", "smallHouse", "houseRow"];
const MAIN_STREET_HOUSE: BuildingModel = "stoneCottage";

const COLOURS = ["#d9c7a3", "#c9b48a", "#b8a27c", "#a89474", "#cdbf9c", "#9a8a72"];

function pickModel(q: Quarter, r: number, r2: number, main: boolean): BuildingModel {
  if (main) return MAIN_STREET_HOUSE;
  const [a, b] = QUARTER_CORE[q];
  if (r < 0.9) return r2 < 0.5 ? a : b;
  const others = ODD_HOUSES.filter((m) => m !== a && m !== b);
  return others[Math.floor(r2 * others.length) % others.length];
}

const LANDMARKS = [...LANDMARK_FEET, ...KUSHTAR_EXTRA_SHOPS.buildings];

/** A house's garden behind it: a fenced plot, flowers or vegetables in rows, now and then a fruit tree. */
export interface KushtarGarden {
  x: number;
  z: number;
  yaw: number;
  width: number;
  depth: number;
  quarter: Quarter;
  /** Flowers (in a well-off quarter, mostly) or vegetables. */
  flowers: boolean;
}

function buildHouses(): { houses: BuildingPlacement[]; gardens: KushtarGarden[] } {
  const out: BuildingPlacement[] = [];
  const gardens: KushtarGarden[] = [];
  let k = 0;
  const r = (i: number) => hash(i, 9.7);
  // (Houses go up along the main streets first, then the lanes, then the alleys: the bigger ways get their frontage whole.)
  const order = [...KUSHTAR_STREETS].filter((s) => s.houses !== "none").sort((a, b) => b.width - a.width);
  // A grid of what's already up, for finding neighbours quickly.
  const cell = 20;
  const placed = new Map<number, { position: { x: number; z: number }; width: number; depth: number; facingYaw?: number }[]>();
  const put = (f: { position: { x: number; z: number }; width: number; depth: number; facingYaw?: number }) => {
    const key = gkey(Math.floor(f.position.x / cell), Math.floor(f.position.z / cell));
    const list = placed.get(key);
    if (list) list.push(f);
    else placed.set(key, [f]);
  };
  const near = (x: number, z: number) => {
    const res: { position: { x: number; z: number }; width: number; depth: number; facingYaw?: number }[] = [];
    const cx = Math.floor(x / cell);
    const cz = Math.floor(z / cell);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) res.push(...(placed.get(gkey(cx + dx, cz + dz)) ?? []));
    return res;
  };
  /** Whether a footprint stands clear: of every street, square, landmark, wall, story spot and anything already up. */
  const clear = (foot: { position: { x: number; z: number }; width: number; depth: number; facingYaw?: number }, gap: number) => {
    const { x, z } = foot.position;
    const halfDiag = Math.hypot(foot.width, foot.depth) / 2;
    const pts = footprintPoints(foot, 1.6);
    return (
      pts.every((c) => Math.hypot(c.x, c.z) < RING_ROAD_RADIUS - 4 && plazaDepth(c.x, c.z) < -1.5 && kushtarStreetRoom(c.x, c.z) > 0.4 && !onAdelWall(c.x, c.z, 1.6)) &&
      !LANDMARKS.some((l) => footprintsMeet(foot, l, 2.2)) &&
      !STORY_SPOTS.some(([sx, sz]) => Math.hypot(sx - x, sz - z) < halfDiag + 2) &&
      !CLEAR_ROUNDS.some(([cx, cz, cr]) => Math.hypot(cx - x, cz - z) < halfDiag + cr) &&
      !near(x, z).some((o) => footprintsMeet(foot, o, gap))
    );
  };
  for (const s of order) {
    // Arc length along the street, point by point.
    const acc = [0];
    for (let i = 1; i < s.pts.length; i++) acc.push(acc[i - 1] + Math.hypot(s.pts[i].x - s.pts[i - 1].x, s.pts[i].z - s.pts[i - 1].z));
    const total = acc[acc.length - 1];
    const at = (t: number) => {
      let i = 1;
      while (i < acc.length - 1 && acc[i] < t) i++;
      const a = s.pts[i - 1];
      const b = s.pts[i];
      const f = (t - acc[i - 1]) / (acc[i] - acc[i - 1] || 1);
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, ux: (b.x - a.x) / len, uz: (b.z - a.z) / len };
    };
    const sides = s.houses === "inner" || s.houses === "outer" ? [0] : [-1, 1];
    for (const side0 of sides) {
      let t = 3 + r(k++) * 5;
      while (t < total - 3) {
        k++;
        const p0 = at(t);
        // (Along a wall: the side toward the middle of the ring, or away from it.)
        const c = s.centre ?? { x: 0, z: 0 };
        const towardCentre = (p0.x - c.x) * -p0.uz + (p0.z - c.z) * p0.ux > 0 ? -1 : 1;
        const side = side0 === 0 ? (s.houses === "outer" ? -towardCentre : towardCentre) : side0;
        const quarter = kushtarQuarter(p0.x, p0.z);
        // (Nothing but the royal buildings in the noble quarter: no houses behind its wall.)
        if (quarter === "noble") {
          t += 3;
          continue;
        }
        const model = pickModel(quarter, r(k + 400), r(k + 410), !!s.main);
        const size = BUILDING_MODEL_SIZE[model];
        const w = size.width;
        const d = size.depth;
        // (A yard between, now and then — more of them out in the farmers' quarter.)
        // (Fewer houses since 2026-11-26 — performance: yards between them much more often. Was 0.01 / 0.05 / 0.025, then 0.08 / 0.35 / 0.22 (425 houses); now 338.)
        const gapChance = s.main ? 0.18 : quarter === "farm" ? 0.5 : 0.38;
        if (r(k + 50) < gapChance) {
          t += 5 + r(k + 60) * 6;
          continue;
        }
        const mid = at(t + w / 2);
        const setback = s.main ? 0.9 + r(k + 70) * 0.6 : 0.9 + r(k + 70) * 1.6;
        const off = s.width / 2 + setback + d / 2;
        const nx = -mid.uz * side;
        const nz = mid.ux * side;
        const x = mid.x + nx * off;
        const z = mid.z + nz * off;
        // Its front (local +Z) toward the street.
        const facingYaw = Math.atan2(-nx, -nz) + (r(k + 80) - 0.5) * 0.06;
        const foot = { position: { x, z }, width: w, depth: d, facingYaw };
        if (clear(foot, 0.45)) {
          const b: BuildingPlacement = { id: `kushtar-house-${out.length}`, position: { x, z }, width: w, depth: d, height: size.height, colorHex: COLOURS[Math.floor(r(k + 600) * COLOURS.length)], model, facingYaw };
          out.push(b);
          put(foot);
          // A garden behind it, where there's room: fenced, flowers or vegetables (more of them out in the quieter quarters).
          const gardenChance = s.main ? 0.08 : quarter === "farm" ? 0.4 : 0.22;
          if (model !== "barn" && r(k + 700) < gardenChance) {
            const gd = 4.5 + r(k + 710) * 3;
            const gw = Math.min(w + 1, 9);
            const gx = x + nx * (d / 2 + gd / 2 + 0.7);
            const gz = z + nz * (d / 2 + gd / 2 + 0.7);
            const plot = { position: { x: gx, z: gz }, width: gw, depth: gd, facingYaw };
            if (clear(plot, 0.6)) {
              gardens.push({ x: gx, z: gz, yaw: facingYaw, width: gw, depth: gd, quarter, flowers: quarter === "trade" ? r(k + 720) < 0.75 : r(k + 720) < 0.3 });
              put(plot);
            }
          }
          t += w + (s.main ? 0.35 + r(k + 90) * 0.7 : 0.5 + r(k + 90) * 1.2);
        } else t += 1.2;
      }
    }
  }
  return { houses: out, gardens };
}

const BUILT = buildHouses();
export const KUSHTAR_HOUSES: BuildingPlacement[] = BUILT.houses;
export const KUSHTAR_GARDENS: KushtarGarden[] = BUILT.gardens;

// (The houses by grid too: whether a point stands in one.)
const houseGrid = new Map<number, BuildingPlacement[]>();
for (const b of KUSHTAR_HOUSES) {
  const reach = Math.hypot(b.width, b.depth) / 2;
  for (let cx = Math.floor((b.position.x - reach) / GRID); cx <= Math.floor((b.position.x + reach) / GRID); cx++)
    for (let cz = Math.floor((b.position.z - reach) / GRID); cz <= Math.floor((b.position.z + reach) / GRID); cz++) {
      const key = gkey(cx, cz);
      const list = houseGrid.get(key);
      if (list) list.push(b);
      else houseGrid.set(key, [b]);
    }
}

/** Whether something `r` m round at (x, z) would stand in one of the capital's houses (or on the noble quarter's wall). */
export function inKushtarHouse(x: number, z: number, r = 0.4): boolean {
  if (onAdelWall(x, z, r)) return true;
  const list = houseGrid.get(gkey(Math.floor(x / GRID), Math.floor(z / GRID)));
  return !!list?.some((b) => footprintsMeet({ position: { x, z }, width: r * 2, depth: r * 2 }, b, 0));
}

/** The houses near (x, z) (within a grid cell or so). */
export function kushtarHousesNear(x: number, z: number): BuildingPlacement[] {
  return houseGrid.get(gkey(Math.floor(x / GRID), Math.floor(z / GRID))) ?? [];
}

/** Whether (x, z) is in one of the houses' gardens. */
export function inKushtarGarden(x: number, z: number, r = 0): boolean {
  return KUSHTAR_GARDENS.some((g) => Math.abs(g.x - x) < 12 && Math.abs(g.z - z) < 12 && footprintsMeet({ position: { x, z }, width: r * 2 + 0.01, depth: r * 2 + 0.01 }, { position: { x: g.x, z: g.z }, width: g.width, depth: g.depth, facingYaw: g.yaw }, 0));
}
