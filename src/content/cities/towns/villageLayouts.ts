// src/content/cities/towns/villageLayouts.ts
// How each village is laid out. Four plans (the user's pictures, and the rings the villages had first):
//  - rings:      houses in rings round a square (laid out in ./index, its lanes in TownBuilder);
//  - crossroads: straight streets crossing, blocks of houses along them, the church in a block by the crossing;
//  - street:     one long street forking in two, tight rows of houses along it, the church in the fork, fields behind the rows;
//  - organic:    a broad square, lanes winding out of it with the odd one joining the next, houses dotted along them, garden plots between.
// A region of the country leans to one plan, so neighbours tend to be alike; most villages are drawn from a number of their own, and some
// borrow a neighbour's number, so they come out near copies. Pure and fixed: the same every game.

import { BUILDING_MODEL_SIZE } from "../../../types";
import { HAMLET_SITES, ROAD_HALF_WIDTH, climateWeight, distanceToRoad, inBattleArea, inLostRuins, isSettled, isWater, townAt, type HamletSite, type Point } from "../../world/geography";
import type { BuildingModel } from "../../../types";
import { giantShape } from "../../world/giant";
import { RIVER_HALF_WIDTH, RIVER_LINE, nearestOnLine } from "../../world/geography";
const hypot = Math.hypot;

/** What sets each village apart: its plan, what it's closed in by, what it has plenty of, and the house it's known for. */
export interface VillageFeel {
  kind: VillageKind;
  wall: "stone" | "trees" | "none";
  fields: number;
  trees: number;
  flowers: number;
  barrels: number;
  house: BuildingModel;
  /** Its outer streets rise and fall with the land rather than lying levelled. */
  uneven?: boolean;
}
export const VILLAGE_FEEL: Record<string, VillageFeel> = {
  hashbury: { kind: "crossroads", wall: "none", fields: 0.6, trees: 1, flowers: 0.8, barrels: 1.8, house: "mansion" }, // a market town in all but name
  "trichome-glen": { kind: "street", wall: "none", fields: 1, trees: 4, flowers: 1.7, barrels: 0.6, house: "cottage" }, // all gardens
  stickyvale: { kind: "organic", wall: "none", fields: 1.6, trees: 2, flowers: 1, barrels: 1, house: "cottageTall" , uneven: true }, // farmers round a broad green
  kiefton: { kind: "rings", wall: "stone", fields: 0.5, trees: 1, flowers: 0.7, barrels: 1.2, house: "stoneCottage" }, // stone behind stone
  bluntwood: { kind: "crossroads", wall: "none", fields: 0.4, trees: 7, flowers: 0.6, barrels: 0.8, house: "cottageTall" , uneven: true }, // deep in the leaves
  budbrook: { kind: "street", wall: "none", fields: 1.4, trees: 2, flowers: 1.3, barrels: 1, house: "cottage" },
  "nugget-nook": { kind: "organic", wall: "none", fields: 2, trees: 1, flowers: 0.7, barrels: 1.6, house: "smallHouse" }, // small village, big harvest
  "indica-dell": { kind: "crossroads", wall: "none", fields: 1, trees: 3, flowers: 1.1, barrels: 0.5, house: "cottage" , uneven: true }, // sleepy
  kushmere: { kind: "street", wall: "none", fields: 0.6, trees: 3, flowers: 1.4, barrels: 0.7, house: "smallHouse" , uneven: true }, // the quiet water
  spliffwick: { kind: "organic", wall: "stone", fields: 0.8, trees: 1, flowers: 0.5, barrels: 2, house: "smallHouse" }, // rolled by hand, and walled in
  hempford: { kind: "street", wall: "none", fields: 1, trees: 2, flowers: 0.8, barrels: 1.2, house: "cottage" },
  twinbridge: { kind: "river", wall: "none", fields: 0.6, trees: 2, flowers: 1.3, barrels: 1.6, house: "house3" }, // both banks of the river, a stone bridge between
  "high-haven": { kind: "rings", wall: "none", fields: 0, trees: 1, flowers: 0.5, barrels: 0.6, house: "smallHouse" },
};
const PLAIN_FEEL: VillageFeel = { kind: "rings", wall: "none", fields: 1, trees: 1, flowers: 1, barrels: 1, house: "cottage" };
export const villageFeel = (h: HamletSite): VillageFeel => VILLAGE_FEEL[h.id] ?? PLAIN_FEEL;

/** How well off a village is, 1..0: the nearest the capital the richest, the furthest out the poorest (by its place in that order, so they spread evenly). */
const WEALTH_ORDER = [...HAMLET_SITES].sort((a, b) => Math.hypot(a.center.x, a.center.z) - Math.hypot(b.center.x, b.center.z));
export function villageWealth(h: HamletSite): number {
  return WEALTH_ORDER.length > 1 ? 1 - WEALTH_ORDER.indexOf(h) / (WEALTH_ORDER.length - 1) : 1;
}
/** The poorer half's streets are mud, not stone (under snow, trodden snow all the same; a village on the road has the road for its street). */
export function villageMuddy(h: HamletSite): boolean {
  return villageWealth(h) < 0.5 && !h.onRoad && climateWeight(h.center.x, h.center.z, "snow") <= 0.5;
}
/** How many rings of houses a ringed village has: fewer the poorer. */
export function villageRings(h: HamletSite): number {
  const most = h.rings ?? (h.large ? 2 : 1);
  const w = villageWealth(h);
  return Math.min(most, w < 0.7 ? 2 : 3);
}

export type VillageKind = "rings" | "crossroads" | "street" | "organic" | "river";

export interface VillageLane {
  line: Point[];
  width: number;
  /** Already there (the village's lane in from the road): houses keep off it, but it isn't laid again. */
  laid?: boolean;
  /** It runs on out of the village to a road, from this point of its line on: a way in, on the map and with a sign. */
  leavesAt?: number;
}
export interface VillagePlot {
  x: number;
  z: number;
  yaw: number;
  width: number;
  depth: number;
  crop: "wheat" | "green" | "weed";
}
export interface VillageSlot {
  x: number;
  z: number;
  yaw: number;
}
export interface VillagePlan {
  kind: VillageKind;
  squareRadius: number;
  lanes: VillageLane[];
  slots: VillageSlot[];
  church: VillageSlot | null;
  gardens: VillagePlot[];
  fields: VillagePlot[];
  trees: Point[];
}

/** What a footprint needs for the overlap test. */
export interface Footprint {
  position: Point;
  width: number;
  depth: number;
  facingYaw?: number;
}

/** Whether two footprints (turned as they stand) come within `margin` m of each other. */
export function footprintsMeet(a: Footprint, b: Footprint, margin: number): boolean {
  const axes = (p: Footprint) => {
    const y = p.facingYaw ?? 0;
    return [
      { x: Math.cos(y), z: -Math.sin(y), half: p.width / 2 },
      { x: Math.sin(y), z: Math.cos(y), half: p.depth / 2 },
    ];
  };
  const dx = b.position.x - a.position.x;
  const dz = b.position.z - a.position.z;
  // (Apart along any of their sides' lines, they're apart.)
  return [...axes(a), ...axes(b)].every((axis) => {
    const reach = (p: Footprint) => axes(p).reduce((n, s) => n + Math.abs(s.x * axis.x + s.z * axis.z) * s.half, 0);
    return Math.abs(dx * axis.x + dz * axis.z) < reach(a) + reach(b) + margin;
  });
}

/** Room kept for a house along a lane: a mansion's, whichever it turns out to be. */
const HOUSE_ROOM = 10.4;
/** The most houses a village's plan holds, the poorest and the richest (about what three rings hold). */
const FEWEST_MOST_HOUSES = 15;
const MOST_HOUSES = 50;
/** Clear ground kept between two houses' plots: room for a fence round either. */
const HOUSE_MARGIN = 2.2;
/** …a rich village's closer together, the nearest the capital built up most. */
const marginOf = (h: HamletSite) => HOUSE_MARGIN - 1.2 * villageWealth(h);
const crowded = (h: HamletSite) => 1 + 0.25 * villageWealth(h) ** 2;

function randomFrom(seed: number): () => number {
  let a = Math.floor(seed * 2147483646) + 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hash = (x: number, z: number, k: number) => {
  const v = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453;
  return v - Math.floor(v);
};

/** A line's points about 3 m apart. */
function resample(line: Point[]): Point[] {
  const out: Point[] = [line[0]];
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.z - a.z) / 3));
    for (let k = 1; k <= n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n });
  }
  return out;
}

function curve(a: Point, c: Point, b: Point, n = 14): Point[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    return { x: (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * c.x + t * t * b.x, z: (1 - t) * (1 - t) * a.z + 2 * (1 - t) * t * c.z + t * t * b.z };
  });
}

/** Everything drawn on one village's ground as its plan grows: keeps houses, plots and lanes off each other. */
class Plot {
  plan: VillagePlan;
  private taken: Footprint[] = [];
  constructor(
    private h: HamletSite,
    kind: VillageKind,
    squareRadius: number,
    private rand: () => number,
  ) {
    this.plan = { kind, squareRadius, lanes: [], slots: [], church: null, gardens: [], fields: [], trees: [] };
  }

  get site(): HamletSite {
    return this.h;
  }

  /** World (x, z) of a point written in the village's own frame: +z down its lane toward the road, +x to one side. */
  at(lx: number, lz: number): Point {
    const b = this.h.roadBearing;
    // (Its plans were drawn for a smaller village: stretched to what it has now.)
    const grown = this.h.onRoad || this.h.river ? 1 : 1.2;
    lx *= grown;
    lz *= grown;
    return { x: this.h.center.x + Math.sin(b) * lz + Math.cos(b) * lx, z: this.h.center.z + Math.cos(b) * lz - Math.sin(b) * lx };
  }

  /** Its lane in from the road, houses kept off it. */
  entry(from: number) {
    this.lane(
      [
        [0, from],
        [0, this.h.flatRadius + 8],
      ].map(([x, z]) => ({ x, z })),
      4,
      true,
    );
  }

  /** A lane, its points written in the village's frame. */
  lane(local: Point[], width: number, laid = false) {
    this.plan.lanes.push({ line: resample(local.map((p) => this.at(p.x, p.z))), width, laid });
  }

  private clearOfLanes(f: Footprint, room: number): boolean {
    const y = f.facingYaw ?? 0;
    const ax = { x: Math.cos(y), z: -Math.sin(y) };
    const az = { x: Math.sin(y), z: Math.cos(y) };
    for (const u of [-1, -0.5, 0, 0.5, 1]) {
      for (const v of [-1, -0.5, 0, 0.5, 1]) {
        const x = f.position.x + (ax.x * u * f.width) / 2 + (az.x * v * f.depth) / 2;
        const z = f.position.z + (ax.z * u * f.width) / 2 + (az.z * v * f.depth) / 2;
        if (laneRoomAt(this.plan, x, z) < room) return false;
        if (Math.hypot(x - this.h.center.x, z - this.h.center.z) < this.plan.squareRadius + 1 + room) return false;
      }
    }
    return true;
  }

  /** Whether a footprint may stand here: on the level, clear of what's already laid out. */
  fits(f: Footprint, laneRoom = 0.7, margin = marginOf(this.h)): boolean {
    // (Never in the water: the river village's houses keep to their banks.)
    // (A river village: nothing down the river's bank — every house up on the level ground past it.)
    if (this.h.river && isWater(f.position.x, f.position.z, Math.hypot(f.width, f.depth) / 2 + 15)) return false;
    if (Math.hypot(f.position.x - this.h.center.x, f.position.z - this.h.center.z) + Math.hypot(f.width, f.depth) / 2 > this.h.flatRadius + 3) return false;
    return this.clearOfLanes(f, laneRoom) && this.taken.every((t) => !footprintsMeet(f, t, margin));
  }

  take(f: Footprint) {
    this.taken.push(f);
  }

  church(x: number, z: number, faceX: number, faceZ: number) {
    const s = BUILDING_MODEL_SIZE.church;
    const p = this.at(x, z);
    const to = this.at(faceX, faceZ);
    const yaw = Math.atan2(to.x - p.x, to.z - p.z);
    this.plan.church = { x: p.x, z: p.z, yaw };
    this.take({ position: p, width: s.width, depth: s.depth, facingYaw: yaw });
  }

  /** Houses along a line of the plan, either side of it, each turned to it. */
  housesAlong(lane: VillageLane, spacing: number, yawJitter = 0.05, backJitter = 0.6) {
    for (const side of [-1, 1]) {
      let next = spacing * (0.3 + this.rand() * 0.5);
      let walked = 0;
      for (let i = 1; i < lane.line.length - 1; i++) {
        walked += Math.hypot(lane.line[i].x - lane.line[i - 1].x, lane.line[i].z - lane.line[i - 1].z);
        if (walked < next) continue;
        if (this.plan.slots.length >= Math.round(FEWEST_MOST_HOUSES + (MOST_HOUSES - FEWEST_MOST_HOUSES) * villageWealth(this.h))) return;
        const a = lane.line[i - 1];
        const b = lane.line[i + 1];
        const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        const nx = (-(b.z - a.z) / len) * side;
        const nz = ((b.x - a.x) / len) * side;
        const off = lane.width / 2 + 0.6 + HOUSE_ROOM / 2 + this.rand() * backJitter * 0.6;
        const p = { x: lane.line[i].x + nx * off, z: lane.line[i].z + nz * off };
        const yaw = Math.atan2(-nx, -nz) + (this.rand() - 0.5) * 2 * yawJitter;
        const f: Footprint = { position: p, width: HOUSE_ROOM, depth: HOUSE_ROOM, facingYaw: yaw };
        // (Now shoulder to shoulder, now a garden's width apart: no two gaps alike.)
        if (this.fits(f, 0.7, 0.2 + this.rand() * this.rand() * 1.8)) {
          this.plan.slots.push({ x: p.x, z: p.z, yaw });
          this.take(f);
          next = walked + spacing * (0.6 + this.rand() * this.rand() * 0.6);
        } else next = walked + 2;
      }
    }
  }

  /** A patch of ground somewhere free, between `near` and `far` m out, turned to `yawOf`. */
  free(width: number, depth: number, near: number, far: number, yawOf?: (p: Point) => number): VillagePlot | null {
    for (let k = 0; k < 60; k++) {
      const a = this.rand() * Math.PI * 2;
      const r = near + this.rand() * (far - near);
      const p = { x: this.h.center.x + Math.sin(a) * r, z: this.h.center.z + Math.cos(a) * r };
      const yaw = yawOf ? yawOf(p) : Math.atan2(this.h.center.x - p.x, this.h.center.z - p.z);
      const f: Footprint = { position: p, width, depth, facingYaw: yaw };
      if (!this.fits(f, 1, 1.2)) continue;
      this.take(f);
      return { x: p.x, z: p.z, yaw, width, depth, crop: "wheat" };
    }
    return null;
  }

  /** Gardens, fields and trees in the room that's left. */
  dress(gardens: number, fields: number, trees: number) {
    const feel = villageFeel(this.h);
    fields = Math.round(fields * feel.fields * (1 - 0.55 * villageWealth(this.h)));
    trees = Math.round(trees * feel.trees);
    for (let i = 0; i < gardens; i++) {
      const g = this.free(7.4, 5.6, this.plan.squareRadius + 4, 40);
      if (g) this.plan.gardens.push({ ...g, crop: "weed" });
    }
    for (let i = 0; i < fields; i++) {
      const g = this.free(11 + this.rand() * 8, 9 + this.rand() * 6, 26, this.h.flatRadius);
      if (g) this.plan.fields.push({ ...g, crop: this.rand() < 0.55 ? "wheat" : "green" });
    }
    for (let i = 0; i < trees; i++) {
      const g = this.free(3, 3, this.plan.squareRadius + 5, this.h.flatRadius);
      if (g) this.plan.trees.push({ x: g.x, z: g.z });
    }
  }
}

/** The room between (x, z) and the nearest lane's edge (m). */
export function laneRoomAt(plan: VillagePlan, x: number, z: number): number {
  let best = Infinity;
  for (const lane of plan.lanes) {
    for (let i = 0; i < lane.line.length - 1; i++) {
      const a = lane.line[i];
      const b = lane.line[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t)) - lane.width / 2);
    }
  }
  return best;
}

/** Straight streets crossing, blocks of houses along them, the church in a block by the crossing. */
function crossroads(p: Plot, rand: () => number) {
  const mirror = rand() < 0.5 ? -1 : 1;
  const skew = (rand() - 0.5) * 0.22;
  const north = 17 + rand() * 6;
  const south = 17 + rand() * 9;
  const tilt = (rand() - 0.5) * 0.24;
  const third = mirror * (24 + rand() * 7);
  p.entry(9);
  p.lane(
    [
      { x: 0, z: 10 },
      { x: skew * -58, z: -58 },
    ],
    3.6,
  );
  const across = (z: number, t: number) => [
    { x: -60, z: z - 60 * t },
    { x: 60, z: z + 60 * t },
  ];
  p.lane(across(north, tilt), 3.2);
  p.lane(across(-south, tilt + (rand() - 0.5) * 0.1), 3.2);
  p.lane(
    [
      { x: third, z: north + third * tilt },
      { x: third + skew * 50, z: -56 },
    ],
    2.8,
  );
  // (In the block on the far side from the third street, its door on the main street.)
  const churchZ = (north - south) / 2;
  p.church(-mirror * 13.6, churchZ, 0, churchZ);
  const lanes = p.plan.lanes;
  for (const l of lanes) p.housesAlong(l, 11 / crowded(p.site), 0.06, 1.6);
  p.dress(1, 3, 2);
}

/** Both banks of the river: a quay street along each, a back street behind, a lane or two between, the bridge across in the middle (see TownBuilder). */
function riverside(p: Plot) {
  const h = p.site;
  const { point: c, across: n } = h.river!;
  // (Along the river as it bends — not a ruled line, which ran down into the water where the river turned.)
  const i0 = nearestOnLine(RIVER_LINE, c.x, c.z).index;
  const line = (side: number, off: number, from: number, to: number) => {
    const pts: Point[] = [];
    let walked = 0;
    const collect = (dir: 1 | -1, limit: number) => {
      const out: Point[] = [];
      walked = 0;
      for (let i = i0; i > 0 && i < RIVER_LINE.length - 1; i += dir) {
        const prev = RIVER_LINE[i - 1];
        const next = RIVER_LINE[i + 1];
        if (i !== i0) walked += hypot(RIVER_LINE[i].x - RIVER_LINE[i - dir].x, RIVER_LINE[i].z - RIVER_LINE[i - dir].z);
        if (walked > limit) break;
        const len = hypot(next.x - prev.x, next.z - prev.z) || 1;
        let nx = -(next.z - prev.z) / len;
        let nz = (next.x - prev.x) / len;
        if (nx * n.x + nz * n.z < 0) {
          nx = -nx;
          nz = -nz;
        }
        out.push({ x: RIVER_LINE[i].x + nx * side * off, z: RIVER_LINE[i].z + nz * side * off });
      }
      return out;
    };
    const back = collect(-1, -from).reverse();
    const ahead = collect(1, to);
    pts.push(...back, ...ahead.slice(1));
    return resample(pts.filter((q) => !isWater(q.x, q.z, 10)));
  };
  // The quay on each bank, up on the level ground past the bank's slope; a back street behind it; two lanes between.
  const quay = RIVER_HALF_WIDTH + 17;
  for (const side of [1, -1]) {
    const front = line(side, quay, -62, 62);
    const backStreet = line(side, quay + 22, -42, 42);
    if (front.length > 2) p.plan.lanes.push({ line: front, width: 3.4 });
    if (backStreet.length > 2) p.plan.lanes.push({ line: backStreet, width: 2.8 });
    for (const end of [0.18, 0.82]) {
      const a = front[Math.floor(end * (front.length - 1))];
      const b = backStreet.length ? backStreet.reduce((best, q) => (hypot(q.x - a.x, q.z - a.z) < hypot(best.x - a.x, best.z - a.z) ? q : best)) : null;
      if (a && b) p.plan.lanes.push({ line: resample([a, b]), width: 2.6 });
    }
  }
  // (The bridge: houses keep off it, but it isn't laid as a lane — it's its own stone, over the water.)
  p.plan.lanes.push({ line: resample([{ x: c.x - n.x * (quay + 2), z: c.z - n.z * (quay + 2) }, { x: c.x + n.x * (quay + 2), z: c.z + n.z * (quay + 2) }]), width: 5, laid: true });
  p.entry(9);
  for (const l of p.plan.lanes) if (!l.laid) p.housesAlong(l, 10.5, 0.04, 0.6);
  p.dress(1, 2, 3);
}

/** One long street, forking in two; rows of houses close along it; the church in the fork; fields behind the rows. */
function street(p: Plot, rand: () => number) {
  const bend = (rand() - 0.5) * 10;
  const fork = -2 - rand() * 8;
  const left = { x: -36 - rand() * 12, z: -46 - rand() * 8 };
  const right = { x: 38 + rand() * 10, z: -40 - rand() * 12 };
  const mid = { x: bend, z: fork };
  p.entry(9);
  p.lane(curve({ x: 0, z: 10 }, { x: bend * 0.2, z: (10 + fork) / 2 }, mid, 6), 4);
  p.lane(curve(mid, { x: bend - 14, z: fork - 22 }, left), 3.4);
  p.lane(curve(mid, { x: bend + 14, z: fork - 20 }, right), 3.4);
  p.church(bend, fork - 27, bend, fork);
  for (const l of p.plan.lanes) p.housesAlong(l, 10.8 / crowded(p.site), 0.05, 1.4);
  p.dress(1, 6, 1);
}

/** A broad square, lanes winding out of it, one or another joined to the next; houses dotted along them, plots between. */
function organic(p: Plot, rand: () => number) {
  const R = p.plan.squareRadius;
  p.entry(R);
  p.church(0, -(R + BUILDING_MODEL_SIZE.church.depth / 2 + 2), 0, 0);
  const spokes = 4 + Math.floor(rand() * 2);
  // Round from the way in, leaving it and the church their room.
  const angles: number[] = [];
  for (let i = 0; i < spokes; i++) {
    const side = i % 2 ? 1 : -1;
    angles.push(side * (0.9 + 0.75 * Math.floor(i / 2) + (rand() - 0.5) * 0.3));
  }
  const spoke = (a: number) => {
    const phase = rand() * 6;
    const sway = 0.14 + rand() * 0.16;
    const out: Point[] = [];
    for (let d = R - 0.5; d <= 60; d += 3) {
      const w = a + Math.sin(d * 0.085 + phase) * sway * Math.min(1, (d - R) / 10);
      out.push({ x: Math.sin(w) * d, z: Math.cos(w) * d });
    }
    return out;
  };
  angles.forEach((a) => p.lane(spoke(a), 2.8));
  // The odd lane across from one to the next, winding too.
  const sorted = [...angles].sort((a, b) => a - b);
  for (let i = 0; i + 1 < sorted.length; i++) {
    if (rand() > 0.55) continue;
    const r = 32 + rand() * 12;
    const out: Point[] = [];
    const n = 12;
    for (let k = 0; k <= n; k++) {
      const a = sorted[i] + ((sorted[i + 1] - sorted[i]) * k) / n;
      const d = r + Math.sin((k / n) * Math.PI * 2 + i) * 3;
      out.push({ x: Math.sin(a) * d, z: Math.cos(a) * d });
    }
    p.lane(out, 2.4);
  }
  for (const l of p.plan.lanes) p.housesAlong(l, 11.5 / crowded(p.site), 0.32, 3);
  p.dress(2, 5, 3);
}

/**
 * No street left running out into a field and stopping: each is drawn only as far as its last house, and one that then still leads out of the village goes on,
 * straight ahead (or a little to one side), to the road or lane it comes to.
 */
function joinUpLanes(h: HamletSite, plan: VillagePlan) {
  if (h.onRoad) return;
  const near = (a: Point, b: Point, d: number) => Math.hypot(a.x - b.x, a.z - b.z) < d;
  const endsOnStreet = (lane: VillageLane, end: Point) => plan.lanes.some((o) => o !== lane && o.line.some((q) => near(q, end, 4)));
  for (const lane of plan.lanes) {
    if (lane.laid) continue;
    let last = -1;
    lane.line.forEach((p, i) => {
      if (plan.slots.some((s) => near(s, p, 15)) || (plan.church && near(plan.church, p, 18))) last = i;
    });
    if (!endsOnStreet(lane, lane.line[lane.line.length - 1])) lane.line = lane.line.slice(0, Math.min(lane.line.length, last + 3));
  }
  plan.lanes = plan.lanes.filter((l) => l.laid || l.line.length >= 2);
  // Nothing built or laid out in its way, on this village's ground or beyond (no shed, no yard, no other village, no ruin, no water).
  const memo = new Map<number, boolean>();
  const blocked = (p: Point): boolean => {
    const key = Math.round(p.x) * 8192 + Math.round(p.z);
    let v = memo.get(key);
    if (v === undefined) {
      v =
        isWater(p.x, p.z, 3) ||
        townAt(p.x, p.z, 14) !== null ||
        inBattleArea(p.x, p.z, 10) ||
        inLostRuins(p.x, p.z, 20) ||
        giantShape(p.x, p.z) > 0 ||
        [...plan.slots, ...(plan.church ? [plan.church] : [])].some((s) => near(s, p, 8.5)) ||
        [...plan.gardens, ...plan.fields].some((g) => Math.hypot(g.x - p.x, g.z - p.z) < Math.hypot(g.width, g.depth) / 2 + 1.5) ||
        (Math.hypot(p.x - h.center.x, p.z - h.center.z) > h.clearRadius && isSettled(p.x, p.z));
      memo.set(key, v);
    }
    return v;
  };
  const arrived = (p: Point) => distanceToRoad(p.x, p.z) < ROAD_HALF_WIDTH + 0.5 && Math.hypot(p.x - h.center.x, p.z - h.center.z) > h.flatRadius && !near(p, h.roadPoint, 50);
  /** The shortest clear way from `from` to a road, round whatever's in it, smoothed: null if there's none near. */
  const route = (from: Point): Point[] | null => {
    const STEP = 6;
    const span = 50; // (cells either way)
    const id = (i: number, j: number) => (i + span) * (span * 2 + 1) + (j + span);
    const cost = new Map<number, number>([[id(0, 0), 0]]);
    const back = new Map<number, number>();
    const open: { i: number; j: number; c: number }[] = [{ i: 0, j: 0, c: 0 }];
    for (let visits = 0; open.length && visits < 5000; visits++) {
      let best = 0;
      for (let k = 1; k < open.length; k++) if (open[k].c < open[best].c) best = k;
      const { i, j, c } = open[best];
      open[best] = open[open.length - 1];
      open.pop();
      if (c > (cost.get(id(i, j)) ?? Infinity)) continue;
      const p = { x: from.x + i * STEP, z: from.z + j * STEP };
      if (arrived(p)) {
        const cells: Point[] = [];
        for (let k: number | undefined = id(i, j); k !== undefined; k = back.get(k)) {
          const ci = Math.floor(k / (span * 2 + 1)) - span;
          const cj = (k % (span * 2 + 1)) - span;
          cells.unshift({ x: from.x + ci * STEP, z: from.z + cj * STEP });
        }
        let line = cells;
        for (let round = 0; round < 3; round++) {
          const soft: Point[] = [line[0]];
          for (let q = 0; q + 1 < line.length; q++) {
            soft.push(
              { x: line[q].x * 0.75 + line[q + 1].x * 0.25, z: line[q].z * 0.75 + line[q + 1].z * 0.25 },
              { x: line[q].x * 0.25 + line[q + 1].x * 0.75, z: line[q].z * 0.25 + line[q + 1].z * 0.75 },
            );
          }
          soft.push(line[line.length - 1]);
          line = soft;
        }
        return resample(line.filter((_, q) => q % 3 === 0 || q === line.length - 1));
      }
      for (const [di, dj] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1],
      ]) {
        const ni = i + di;
        const nj = j + dj;
        if (Math.abs(ni) > span || Math.abs(nj) > span) continue;
        if (blocked({ x: from.x + ni * STEP, z: from.z + nj * STEP })) continue;
        const nc = c + Math.hypot(di, dj);
        if (nc < (cost.get(id(ni, nj)) ?? Infinity)) {
          cost.set(id(ni, nj), nc);
          back.set(id(ni, nj), id(i, j));
          open.push({ i: ni, j: nj, c: nc });
        }
      }
    }
    return null;
  };
  // Its streets that lead out run on to the country's roads, those furthest round from its way in first; the most, three.
  const off = (p: Point) => {
    const a = Math.atan2(p.x - h.center.x, p.z - h.center.z) - h.roadBearing;
    return Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
  };
  const tip = (l: VillageLane) => l.line[l.line.length - 1];
  const ends = plan.lanes
    .filter((l) => !l.laid && Math.hypot(tip(l).x - h.center.x, tip(l).z - h.center.z) > h.flatRadius * 0.45 && !endsOnStreet(l, tip(l)))
    .sort((a, b) => off(tip(b)) - off(tip(a)));
  let joined = 0;
  for (const lane of ends) {
    if (joined >= 3) break;
    const end = tip(lane);
    if (off(end) < 0.7) continue;
    const way = route(end);
    if (!way) continue;
    lane.leavesAt = lane.line.length - 1;
    lane.line = [...lane.line, ...way.slice(1)];
    joined++;
  }
  // None that could: a street of its own right through, from the square out the far side.
  if (!joined) {
    for (const turn of [0.9, -0.9, 0.45, -0.45, 1.5, -1.5]) {
      const a = h.roadBearing + Math.PI + turn;
      const sq = plan.squareRadius - 0.5;
      const from = { x: h.center.x + Math.sin(a) * sq, z: h.center.z + Math.cos(a) * sq };
      const out = { x: h.center.x + Math.sin(a) * (h.flatRadius - 4), z: h.center.z + Math.cos(a) * (h.flatRadius - 4) };
      const straight = resample([from, out]);
      if (straight.some(blocked)) continue;
      const way = route(out);
      if (!way) continue;
      plan.lanes.push({ line: [...straight, ...way.slice(1)], width: 3.2, leavesAt: straight.length - 1 });
      break;
    }
  }
}

/** The village's own number: nobody else's plan. */
const seedOf = (h: HamletSite) => hash(h.center.x, h.center.z, 3);

const PLANS = new Map<string, VillagePlan>();

/** A village's plan (its streets and plots; a ringed village's are worked out with its houses instead). */
export function villagePlan(h: HamletSite): VillagePlan {
  let plan = PLANS.get(h.id);
  if (plan) return plan;
  const { kind } = villageFeel(h);
  const rand = randomFrom(seedOf(h));
  const plot = new Plot(h, kind, kind === "organic" ? 13 : kind === "rings" ? 10 : kind === "river" ? 6 : 7, rand);
  if (kind === "crossroads") crossroads(plot, rand);
  else if (kind === "street") street(plot, rand);
  else if (kind === "organic") organic(plot, rand);
  else if (kind === "river") riverside(plot);
  plan = plot.plan;
  joinUpLanes(h, plan);
  PLANS.set(h.id, plan);
  return plan;
}

/** The roads villages have sent out to the country's: for the maps. */
export function villageRoads(): Point[][] {
  return HAMLET_SITES.flatMap((h) =>
    villagePlan(h)
      .lanes.filter((l) => l.leavesAt !== undefined)
      .map((l) => l.line),
  );
}
