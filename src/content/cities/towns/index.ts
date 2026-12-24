// src/content/cities/towns/index.ts
// Eladoria's other towns — each well bigger than Splifford, smaller than the
// capital, walled, each with its own climate (geography's TOWN_CLIMATES),
// and each recognisable at a glance (see the story concept):
//
//   Blazeberg   the culture town of the Blaze Fest — a festival square with
//               a stage and seating, bunting, stalls, a bell tower; warm
//               terracotta houses with red tiled roofs.
//   Dankonia    parks, lakes, wellness and natural medicine — a lake in the
//               middle with piers, a park, herb gardens, greenhouses and a
//               bathhouse; white plaster houses, green-grey roofs.
//   Ganjagrad   inventors and universities, the snow town under the
//               eastern mountains — a domed university with a clock tower,
//               an observatory, windmills and a giant cog monument; blue-grey
//               stone houses with snow on their roofs.
//   Blazington  zen spas and gardens — a raked-gravel garden, a pagoda, a
//               koi pond with stepping stones and stone lanterns, hot-spring
//               pools; dark timber houses with dark roofs.
//
// Where each town sits, how far its ground is levelled and its road all
// come from content/world/geography (TOWN_SITES). Here: how each is laid
// out. The houses are generated along its streets (see layoutHouses) and
// built by CityBuilder in the town's style; the ground, streets and
// landmarks by babylon/world/TownBuilder.

import { BUILDING_MODEL_SIZE, type BuildingModel, type BuildingPlacement, type NPCPlacement, type TownStyle } from "../../../types";
import { footprintsMeet, laneRoomAt, villageFeel, villagePlan, villageRings, villageWealth } from "./villageLayouts";
import { HAMLET_SITES, ROAD_HALF_WIDTH, RURAL_HOMES, distanceToRoad, isWater, type HamletSite, type TownSite, townSite, HEMPFORD_TWINBRIDGE_PATH } from "../../world/geography";

type Archetype = NonNullable<BuildingPlacement["archetype"]>;

/** A landmark's place: bearing from the town centre (radians, 0 = north, clockwise), distance, and the ground it keeps free of houses. */
export interface LandmarkSpot {
  bearing: number;
  distance: number;
  radius: number;
}

export interface TownDesign {
  site: TownSite;
  name: string;
  /** Under the name on the town's sign. */
  tagline: string;
  style: TownStyle;
  /** The open middle (square, garden, lake and promenade) — no houses inside it. */
  plazaRadius: number;
  /** Bearings of the streets out from the middle; the first is the main street, toward the road. */
  streets: number[];
  streetWidth: number;
  /** Ring streets round the middle at these distances, with houses along them too. */
  rings: number[];
  /**
   * Side streets (bearings): from the first ring street out to the wall, between the main streets — more streets, more houses
   * (worked out from the rest: see withLanes).
   */
  lanes: number[];
  /** Houses line the streets from here to there (distance from the centre). */
  houseSpan: [number, number];
  /** The house models it's built of (one named twice comes twice as often). */
  houses: BuildingModel[];
  colors: string[];
  landmarks: Record<string, LandmarkSpot>;
}

/** `n` streets evenly round, starting from the main one. */
/** The towns' squares, landmarks and their pieces are drawn this much bigger than their measures in TownBuilder. */
export const TOWN_SCALE = 1.3;

function spokes(main: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => main + (i * Math.PI * 2) / n);
}

const blazington = townSite("blazington");
const ganjagrad = townSite("ganjagrad");
const dankonia = townSite("dankonia");

export const TOWN_DESIGNS: TownDesign[] = (<Omit<TownDesign, "lanes">[]>[
  // Blazington — the Blaze Fest's town since 2026-11-26 (Blazeberg's festival, its look and its weather moved here when Blazeberg was taken
  // off the map): its festival square, theatre and bell tower, warm sandstone streets, terracotta houses.
  {
    site: blazington,
    name: "Blazington",
    tagline: "Home of the Blaze Fest",
    style: "blazeberg",
    plazaRadius: 39,
    streets: spokes(blazington.mainBearing, 5),
    streetWidth: 5.5,
    rings: [96, 126, 150],
    houseSpan: [50, 152],
    houses: ["cottageTall", "cottage", "mansion", "cottageTall", "stoneCottage"],
    colors: ["#c4683f", "#d98b4a", "#b5523b"],
    landmarks: {
      bellTower: { bearing: blazington.mainBearing + Math.PI + Math.PI / 5, distance: 61, radius: 9 },
      theatre: { bearing: blazington.mainBearing + Math.PI - Math.PI / 5, distance: 71, radius: 18 },
    },
  },
  {
    site: ganjagrad,
    name: "Ganjagrad",
    tagline: "City of Inventors",
    style: "ganjagrad",
    plazaRadius: 26,
    streets: spokes(ganjagrad.mainBearing, 4),
    streetWidth: 6,
    rings: [106, 146],
    houseSpan: [38, 152],
    houses: ["stoneCottage", "houseRow", "stoneCottage", "highHouse", "house3"],
    colors: ["#9aa3ab", "#8a929b"],
    landmarks: {
      university: { bearing: ganjagrad.mainBearing + Math.PI + Math.PI / 4, distance: 68, radius: 28 },
      observatory: { bearing: ganjagrad.mainBearing + Math.PI / 4, distance: 72, radius: 13 },
      windmillA: { bearing: ganjagrad.mainBearing + (3 * Math.PI) / 4, distance: 120, radius: 9 },
      windmillB: { bearing: ganjagrad.mainBearing - (3 * Math.PI) / 4, distance: 120, radius: 9 },
    },
  },
  {
    site: dankonia,
    name: "Dankonia",
    tagline: "Lakes, Parks & Healing",
    style: "dankonia",
    plazaRadius: 43,
    streets: spokes(dankonia.mainBearing, 6),
    streetWidth: 5,
    rings: [98, 126, 150],
    houseSpan: [54, 152],
    houses: ["house3", "cottage", "mansion", "smallHouse", "cottageTall", "house3"],
    colors: ["#f2efe6", "#e6eadf"],
    landmarks: {
      bathhouse: { bearing: dankonia.mainBearing + Math.PI / 6, distance: 70, radius: 18 },
      greenhouses: { bearing: dankonia.mainBearing + Math.PI / 2 + Math.PI / 6, distance: 70, radius: 17 },
      herbGarden: { bearing: dankonia.mainBearing - Math.PI / 6, distance: 68, radius: 16 },
      park: { bearing: dankonia.mainBearing + Math.PI + Math.PI / 6, distance: 73, radius: 20 },
    },
  },
]).map(withLanes);

/** Where a landmark stands (world coordinates). */
export function landmarkAt(design: Pick<TownDesign, "site">, spot: LandmarkSpot): { x: number; z: number } {
  return { x: design.site.center.x + Math.sin(spot.bearing) * spot.distance, z: design.site.center.z + Math.cos(spot.bearing) * spot.distance };
}

// ---------- The towns' streets, as the capital's are ----------

/** One of a town's streets: its line, how wide; the main streets out from the middle are `main`. */
export interface TownStreet {
  id: string;
  pts: { x: number; z: number }[];
  width: number;
  main?: boolean;
}

const tbez = (a: { x: number; z: number }, c: { x: number; z: number }, b: { x: number; z: number }, t: number) => ({
  x: (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * c.x + t * t * b.x,
  z: (1 - t) * (1 - t) * a.z + 2 * (1 - t) * t * c.z + t * t * b.z,
});

/** A way from `a` to `b` (bowed toward `c`), wandering a little side to side as an old street does — its ends where they're put. */
function townWay(a: { x: number; z: number }, c: { x: number; z: number }, b: { x: number; z: number }, wander: number, seed: number, step = 3) {
  const n = Math.max(2, Math.ceil((Math.hypot(c.x - a.x, c.z - a.z) + Math.hypot(b.x - c.x, b.z - c.z)) / step));
  const pts: { x: number; z: number }[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = tbez(a, c, b, t);
    const q = tbez(a, c, b, Math.min(1, t + 0.01));
    const p0 = tbez(a, c, b, Math.max(0, t - 0.01));
    const len = Math.hypot(q.x - p0.x, q.z - p0.z) || 1;
    const off = wander * Math.sin(Math.PI * t) * (Math.sin(t * 7.1 + seed) * 0.65 + Math.sin(t * 15.3 + seed * 2.3) * 0.35);
    pts.push({ x: p.x - ((q.z - p0.z) / len) * off, z: p.z + ((q.x - p0.x) / len) * off });
  }
  return pts;
}

const TOWN_STREETS = new Map<TownDesign, TownStreet[]>();

/**
 * A town's streets, laid out as the capital's (content/cities/kushtar/plan): its main streets winding out from the square to the wall
 * (the first to the gate and the road), its ring streets wavy and broken where a landmark stands, side streets out from the first ring,
 * and short crooked alleys off the rings — the town's own stone and its own houses along them.
 */
export function townStreets(d: TownDesign): TownStreet[] {
  const known = TOWN_STREETS.get(d);
  if (known) return known;
  const c = d.site.center;
  const at = (b: number, r: number) => ({ x: c.x + Math.sin(b) * r, z: c.z + Math.cos(b) * r });
  const h = (i: number, k: number) => seed(c.x + i * 3.3, c.z - k * 7.1);
  const out: TownStreet[] = [];
  const blocked = (p: { x: number; z: number }, width: number) => {
    const r = Math.hypot(p.x - c.x, p.z - c.z);
    if (r < d.plazaRadius + 2 || r > d.site.flatRadius - 4) return true;
    return Object.values(d.landmarks).some((l) => {
      const q = landmarkAt(d, l);
      return Math.hypot(q.x - p.x, q.z - p.z) < l.radius * TOWN_SCALE + width / 2 + 2;
    });
  };
  /** A street, cut where it would run over a landmark or out of the town. */
  const add = (id: string, pts: { x: number; z: number }[], width: number) => {
    let run: { x: number; z: number }[] = [];
    let n = 0;
    const flush = () => {
      if (run.length > 2) out.push({ id: `${id}-${n++}`, pts: run, width });
      run = [];
    };
    for (const p of pts) {
      if (blocked(p, width)) flush();
      else run.push(p);
    }
    flush();
  };
  d.streets.forEach((b, i) => {
    const from = at(b, d.plazaRadius - 1);
    const to = at(b, i === 0 ? d.site.flatRadius + 4 : d.site.flatRadius - 6);
    // (Round a landmark standing in its way: out to its side and back.)
    const dir = { x: Math.sin(b), z: Math.cos(b) };
    let pts = townWay(from, { x: (from.x + to.x) / 2, z: (from.z + to.z) / 2 }, to, 2.6, i * 1.9 + c.x);
    for (const l of Object.values(d.landmarks)) {
      const q = landmarkAt(d, l);
      const rx = q.x - c.x;
      const rz = q.z - c.z;
      const along = rx * dir.x + rz * dir.z;
      const across = rx * dir.z - rz * dir.x;
      const need = l.radius * TOWN_SCALE + d.streetWidth / 2 + 3;
      if (along < d.plazaRadius || Math.abs(across) > need) continue;
      const side = across >= 0 ? -1 : 1;
      // (A curve's middle comes half way to its control point: the control twice as far out as the way should pass.)
      const foot = at(b, along);
      const lateral = 2 * (need + Math.abs(across) * (across * side < 0 ? 1 : -1)) + 2;
      const wp = { x: foot.x + dir.z * side * lateral, z: foot.z - dir.x * side * lateral };
      const a1 = at(b, Math.max(d.plazaRadius, along - need * 1.3));
      const a2 = at(b, along + need * 1.3);
      pts = [...townWay(from, { x: (from.x + a1.x) / 2, z: (from.z + a1.z) / 2 }, a1, 1.5, i), ...townWay(a1, wp, a2, 0, i).slice(1), ...townWay(a2, { x: (a2.x + to.x) / 2, z: (a2.z + to.z) / 2 }, to, 1.5, i).slice(1)];
      break;
    }
    out.push({ id: `${d.site.id}-main-${i}`, main: true, width: d.streetWidth, pts });
  });
  d.rings.forEach((ring, ri) => {
    const n = Math.ceil((Math.PI * 2 * ring) / 3);
    const pts: { x: number; z: number }[] = [];
    for (let k = 0; k <= n; k++) {
      const a = (k / n) * Math.PI * 2;
      pts.push(at(a, ring + 3.2 * Math.sin(a * 3 + ri + c.x) + 1.8 * Math.sin(a * 7 + ri * 2)));
    }
    add(`${d.site.id}-ring-${ri}`, pts, d.streetWidth - 0.6);
  });
  d.lanes.forEach((b, i) => {
    const from = at(b, d.rings[0]);
    const to = at(b, d.site.flatRadius - 6);
    add(`${d.site.id}-lane-${i}`, townWay(from, { x: (from.x + to.x) / 2, z: (from.z + to.z) / 2 }, to, 3, i * 2.3 + c.z), d.streetWidth - 1);
  });
  for (let i = 0; i < 22; i++) {
    const ri = 1 + (i % Math.max(1, d.rings.length - 1));
    const ring = d.rings[Math.min(ri, d.rings.length - 1)];
    const a = h(i, 1) * Math.PI * 2;
    const r = ring + 3.2 * Math.sin(a * 3 + ri + c.x) + 1.8 * Math.sin(a * 7 + ri * 2);
    const dir = h(i, 2) < 0.5 ? -1 : 1;
    const len = 12 + h(i, 3) * 12;
    const from = at(a, r);
    const to = at(a + (h(i, 4) - 0.5) * 0.1, r + dir * len);
    add(`${d.site.id}-alley-${i}`, townWay(from, { x: (from.x + to.x) / 2 + (h(i, 5) - 0.5) * 6, z: (from.z + to.z) / 2 + (h(i, 6) - 0.5) * 6 }, to, 1.2, i, 2.5), 3);
  }
  TOWN_STREETS.set(d, out);
  return out;
}

/** The room between (x, z) and the nearest of a town's streets' edge (negative on one). */
export function townStreetRoom(d: TownDesign, x: number, z: number): number {
  let best = 99;
  for (const s of townStreets(d)) {
    for (let i = 1; i < s.pts.length; i++) {
      const a = s.pts[i - 1];
      const b = s.pts[i];
      if (Math.abs(a.x - x) > 30 || Math.abs(a.z - z) > 30) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t)) - s.width / 2);
    }
  }
  return best;
}

/** Points over a footprint (edges and inside), every `step` m. */
function footPoints(f: { position: { x: number; z: number }; width: number; depth: number; facingYaw?: number }, step: number) {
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

/** Walks along a street: the point `t` m along it, and which way it runs there. */
function alongStreet(s: TownStreet) {
  const acc = [0];
  for (let i = 1; i < s.pts.length; i++) acc.push(acc[i - 1] + Math.hypot(s.pts[i].x - s.pts[i - 1].x, s.pts[i].z - s.pts[i - 1].z));
  return {
    length: acc[acc.length - 1],
    at(t: number) {
      let i = 1;
      while (i < acc.length - 1 && acc[i] < t) i++;
      const a = s.pts[i - 1];
      const b = s.pts[i];
      const f = (t - acc[i - 1]) / (acc[i] - acc[i - 1] || 1);
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, ux: (b.x - a.x) / len, uz: (b.z - a.z) / len };
    },
  };
}

/**
 * A town's side streets: one between each two of its main streets, from the first ring street out — moved a little either way
 * where it would run through a landmark (or past the windmills), left out where it can't be.
 */
function withLanes(d: Omit<TownDesign, "lanes">): TownDesign {
  const lanes: number[] = [];
  const from = d.rings[0];
  const end = d.site.flatRadius - 6;
  const clear = (b: number) =>
    Object.values(d.landmarks).every((l) => {
      const p = landmarkAt(d, l);
      const rx = p.x - d.site.center.x;
      const rz = p.z - d.site.center.z;
      const along = Math.max(from, Math.min(end, rx * Math.sin(b) + rz * Math.cos(b)));
      const off = Math.hypot(rx - Math.sin(b) * along, rz - Math.cos(b) * along);
      return off > l.radius * TOWN_SCALE + d.streetWidth / 2 + 4;
    }) && d.streets.every((s) => Math.abs(Math.atan2(Math.sin(b - s), Math.cos(b - s))) * from > d.streetWidth + 14);
  const sorted = [...d.streets].sort((a, b) => a - b);
  sorted.forEach((s, i) => {
    const next = i + 1 < sorted.length ? sorted[i + 1] : sorted[0] + Math.PI * 2;
    const mid = (s + next) / 2;
    const b = [0, 0.14, -0.14, 0.26, -0.26].map((k) => mid + k).find(clear);
    if (b !== undefined) lanes.push(b);
  });
  return { ...d, lanes };
}

/**
 * Every town's shops, scattered about it rather than in one row: the Headshop first thing down the main street, easy to find from the gate;
 * the others each down a street of their own, near the square or out toward the wall. Built by CityBuilder like the capital's (by their id's
 * prefix); each has its shopkeeper at the door, and GameScreen opens the shop for any of them.
 */
export function townShops(design: TownDesign): { buildings: BuildingPlacement[]; npcs: NPCPlacement[] } {
  const known = SHOPS_OF_TOWN.get(design);
  if (known) return known;
  const { site } = design;
  const n = design.streets.length;
  const along = design.plazaRadius + 14;
  const taken: { x: number; z: number; r: number }[] = Object.values(design.landmarks).map((l) => ({ ...landmarkAt(design, l), r: l.radius * TOWN_SCALE }));
  /**
   * A shop's lot: wanted on this street (an index into the town's spokes), this far along it, on this side — or, if a landmark, a ring street
   * or another shop has that ground, the nearest stretch of the street (either side) that's clear. `front`: its centre to its door's step.
   */
  const lot = (street: number, at: number, side: number, width: number, depth: number, front: number) => {
    // (Along the main street as it winds — content/cities/kushtar's way — not a straight line out.)
    const main = townStreets(design).find((st) => st.id === `${site.id}-main-${street % n}`)!;
    const walk = alongStreet(main);
    const radius = Math.hypot(width, depth) / 2 + 1.5;
    const off = design.streetWidth / 2 + 1.6 + depth / 2 + Math.max(0, front - depth / 2 - 1.6);
    for (let tries = 0; tries < 40; tries++) {
      const shift = (tries % 2 ? 1 : -1) * Math.ceil(tries / 2) * 7;
      for (const s of [side, -side]) {
        const t = at - (design.plazaRadius - 1) + shift;
        if (t < 2 || t > walk.length - 4) continue;
        const p = walk.at(t);
        const nx = p.uz * s;
        const nz = -p.ux * s;
        const x = p.x + nx * off;
        const z = p.z + nz * off;
        const facingYaw = Math.atan2(-nx, -nz);
        const fromCentre = Math.hypot(x - site.center.x, z - site.center.z);
        if (fromCentre - radius < design.plazaRadius - 4 || fromCentre + radius > site.flatRadius - 4) continue;
        if (taken.some((q) => Math.hypot(q.x - x, q.z - z) < q.r + radius)) continue;
        if (footPoints({ position: { x, z }, width, depth, facingYaw }, 1.5).some((q) => townStreetRoom(design, q.x, q.z) < 0.8)) continue;
        taken.push({ x, z, r: radius });
        return { position: { x, z }, facingYaw, door: { x: x - nx * front, z: z - nz * front } };
      }
    }
    throw new Error(`no lot for a shop in ${design.name}`);
  };

  /** One of the town's shops, built by CityBuilder by its id's prefix, its keeper at the door: scattered over the town, each down a street of its own where it can be. */
  const shop = (
    kind: "weapons-store" | "customer-support" | "feats-hall" | "coffee-shop" | "werkstatt" | "waffenschmied",
    where: { street: number; at: number; side: number },
    b: { width: number; depth: number; height: number; colorHex: string; archetype: Archetype; front: number; model?: BuildingModel },
    npc: { name: string; title: string; colorHex: string; skin: NPCPlacement["skin"] },
  ): { building: BuildingPlacement; npc: NPCPlacement } => {
    const spot = lot(where.street, where.at, where.side, b.width, b.depth, b.front);
    return {
      building: {
        id: `${kind}-${site.id}`,
        position: spot.position,
        width: b.width,
        depth: b.depth,
        height: b.height,
        colorHex: b.colorHex,
        archetype: b.archetype,
        facingYaw: spot.facingYaw,
        style: design.style,
        ...(b.model ? { model: b.model } : {}),
      },
      // (A headshop's keeper in it, behind its counter, facing out; the others at their doors.)
      npc:
        kind === "weapons-store"
          ? { id: `${kind}-${site.id}`, name: npc.name, title: npc.title, dialogueTreeId: `${kind}-unused`, position: { x: spot.position.x + Math.sin(spot.facingYaw) * (b.depth / 2 - 1.1), z: spot.position.z + Math.cos(spot.facingYaw) * (b.depth / 2 - 1.1) }, yaw: spot.facingYaw, colorHex: npc.colorHex, skin: npc.skin }
          : { id: `${kind}-${site.id}`, name: npc.name, title: npc.title, dialogueTreeId: `${kind}-unused`, position: spot.door, colorHex: npc.colorHex, skin: npc.skin },
    };
  };
  const all = [
    // (The Headshop stays first thing down the main street, easy to find from the gate.)
    shop(
      "weapons-store",
      { street: 0, at: along, side: -1 },
      { width: BUILDING_MODEL_SIZE.headshop.width, depth: BUILDING_MODEL_SIZE.headshop.depth, height: BUILDING_MODEL_SIZE.headshop.height, colorHex: "#57534e", archetype: "shop", front: 6.6, model: "headshop" },
      { name: `${design.name} Headshop`, title: "Arms & Armour", colorHex: "#b91c1c", skin: "warriorMale" },
    ),
    shop(
      "customer-support",
      { street: 1, at: along + 12, side: 1 },
      { width: 11, depth: 9.5, height: 7.5, colorHex: "#e3d3b5", archetype: "shop", front: 6.35 },
      { name: `${design.name} Customer Support`, title: "We Buy Weapons & Buds", colorHex: "#0f766e", skin: "seller" },
    ),
    shop(
      "feats-hall",
      { street: n - 1, at: along + 10, side: 1 },
      { width: 16, depth: 13, height: 11, colorHex: "#eee8dc", archetype: "royal", front: 12.3 },
      { name: "Keeper of the Hall", title: "Challenges & Rewards", colorHex: "#a855f7", skin: "wizard" },
    ),
    shop(
      "coffee-shop",
      { street: 0, at: along + 46, side: 1 },
      { width: BUILDING_MODEL_SIZE.coffeeshop.width, depth: BUILDING_MODEL_SIZE.coffeeshop.depth, height: BUILDING_MODEL_SIZE.coffeeshop.height, colorHex: "#6b4423", archetype: "shop", front: 6.1, model: "coffeeshop" },
      { name: `${design.name} Coffeeshop`, title: "Rest & Recover", colorHex: "#b45309", skin: "seller" },
    ),
    shop(
      "werkstatt",
      { street: 1, at: along + 52, side: -1 },
      { width: 14, depth: 10, height: 7, colorHex: "#5b4636", archetype: "shop", front: 7.6 },
      { name: `${design.name} Werkstatt`, title: "Budmobile Upgrades", colorHex: "#64748b", skin: "warriorMale" },
    ),
    shop(
      "waffenschmied",
      { street: n > 3 ? 2 : n - 1, at: along + 50, side: -1 },
      { width: 9, depth: 9, height: 6, colorHex: "#57534e", archetype: "shop", front: 6.6 },
      { name: `${design.name} Waffenschmied`, title: "Weapon Upgrades", colorHex: "#ea580c", skin: "adam" },
    ),
  ];
  const out = { buildings: all.map((b) => b.building), npcs: all.map((b) => b.npc) };
  SHOPS_OF_TOWN.set(design, out);
  return out;
}

/** Each town's shops, once they've been laid out. */
const SHOPS_OF_TOWN = new Map<TownDesign, { buildings: BuildingPlacement[]; npcs: NPCPlacement[] }>();

function seed(x: number, z: number): number {
  const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * The town's houses: along both sides of every street, facing it, from
 * the edge of the middle out toward the edge of town — with gaps here and
 * there, never on a landmark's ground or on top of each other. Seeded, so
 * a town is the same every time.
 */
function layoutHouses(design: TownDesign): BuildingPlacement[] {
  const { site } = design;
  const out: BuildingPlacement[] = [];
  const landmarks = Object.values(design.landmarks).map((l) => ({ ...landmarkAt(design, l), r: l.radius * TOWN_SCALE + 1.5 }));
  const shops = townShops(design).buildings;
  let n = 0;
  /** A house by a street at (x, z) on it, the street running (ux, uz), on side `s`; `k` seeds it. Returns how much street it took (0: none). */
  const tryHouse = (px: number, pz: number, ux: number, uz: number, streetWidth: number, s: number, k: number): number => {
    const r = (i: number) => seed(site.center.x + k * 0.37 + i * 11.3, site.center.z - k * 0.53 + i * 5.7);
    // (Every house one of the models, each town its own kinds — the plain boxes of before looked like toys beside them, 2026-12-22. Its
    // colours and its wear are the town's own too: see HouseWear.)
    const model = design.houses[Math.floor(r(7) * design.houses.length)];
    const { width, depth, height } = BUILDING_MODEL_SIZE[model];
    const nx = uz * s;
    const nz = -ux * s;
    const offset = streetWidth / 2 + 1.2 + r(8) * 1.2 + depth / 2;
    const x = px + ux * (width / 2) + nx * offset;
    const z = pz + uz * (width / 2) + nz * offset;
    const facingYaw = Math.atan2(-nx, -nz) + (r(9) - 0.5) * 0.06;
    const foot = { position: { x, z }, width, depth, facingYaw };
    const pts = footPoints(foot, 1.6);
    // Never on a street, a landmark's ground, the square, a shop or another house; inside the wall.
    for (const q of pts) {
      const fromCentre = Math.hypot(q.x - site.center.x, q.z - site.center.z);
      if (fromCentre < design.plazaRadius + 1 || fromCentre > site.flatRadius - 2) return 0;
      if (landmarks.some((l) => Math.hypot(l.x - q.x, l.z - q.z) < l.r)) return 0;
    }
    if (shops.some((b) => footprintsMeet(foot, b, 1.5))) return 0;
    if (out.some((b) => Math.abs(b.position.x - x) < 16 && Math.abs(b.position.z - z) < 16 && footprintsMeet(foot, b, 0.5))) return 0;
    if (pts.some((q) => townStreetRoom(design, q.x, q.z) < 0.4)) return 0;
    out.push({
      id: `${site.id}-house-${n++}`,
      position: { x, z },
      width,
      depth,
      height,
      colorHex: design.colors[Math.floor(r(4) * design.colors.length)],
      model,
      // The front (local +Z) faces the street.
      facingYaw,
      style: design.style,
    });
    return width;
  };
  // The market towns' squares: houses right round them, facing in.
  if (design.style === "blazeberg" || design.style === "blazington") {
    const steps = Math.floor((2 * Math.PI * design.plazaRadius) / 9.5);
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      // (The square's edge as a street, its houses on the outside.)
      tryHouse(site.center.x + Math.sin(a) * design.plazaRadius, site.center.z + Math.cos(a) * design.plazaRadius, Math.cos(a), -Math.sin(a), 0, -1, 70000 + i * 17);
    }
  }
  // Along every street, both sides, shoulder to shoulder with a gap now and then: the main streets first, then the rings, the side streets, the alleys.
  townStreets(design).forEach((st, si) => {
    const walk = alongStreet(st);
    for (const s of [-1, 1]) {
      let t = 2;
      let k = 0;
      while (t < walk.length - 3) {
        const p = walk.at(t);
        const key = si * 10000 + k++ * 7 + (s > 0 ? 1 : 0);
        if (seed(site.center.x + key * 0.11, site.center.z + key * 0.07) < 0.06) {
          t += 6;
          continue;
        }
        const took = tryHouse(p.x, p.z, p.ux, p.uz, st.width, s, key);
        t += took ? took + 0.8 + seed(key, 3) * 1.6 : 1.5;
      }
    }
  });
  return out;
}

/** Every house (and shop) in the other towns, for the world's building list. */
export const TOWN_BUILDINGS: BuildingPlacement[] = TOWN_DESIGNS.flatMap((d) => [...layoutHouses(d), ...townShops(d).buildings]);
/** The towns' shopkeepers. */
export const TOWN_NPCS: NPCPlacement[] = TOWN_DESIGNS.flatMap((d) => townShops(d).npcs);

// ---------- The hamlets ----------

/** The hamlets' houses stand round their square in rings at about these distances — far enough apart for a lane between each ring and the next. */
export const HAMLET_RINGS = [21, 34, 48];
/** Each hamlet's square (the well in its middle) reaches this far. */
export const HAMLET_SQUARE_RADIUS = 10;

const HAMLET_COLORS = ["#b8a27c", "#c9b48a", "#9a8a72", "#d6c3a5", "#a38b6a", "#8c7a5c"];
const HAMLET_ARCHETYPES: Archetype[] = ["village", "village", "village", "hut", "village", "barn", "workshop", "village"];

/**
 * A hamlet's houses — cottages like Splifford's, a hut, a barn or a
 * workshop — in loose rings round its square (one, two or three: see
 * HamletSite.rings), all facing it, leaving the way down to the road open. Seeded by where it is, so the same each game.
 */
/** The hamlets' houses: rough wood under thatch, worn planks under grey, or beam walls under tiles — each hamlet one of them. */
const HAMLET_STYLES = ["roughWood", "wornPlanks", "beamWall"] as const;
/** How many of a village's cottages and huts are mansions. */
const MANSION_SHARE = 0; // (who lives where: see dressVillage)

/** Which villages have a high house (80 % of them) and a great barn (50 %): each village ranked by a number of its own, the same every game. */
function villageShare(salt: number, share: number): Set<string> {
  const ranked = [...HAMLET_SITES].sort((a, b) => seed(a.center.x + salt, a.center.z) - seed(b.center.x + salt, b.center.z));
  return new Set(ranked.slice(0, Math.round(ranked.length * share)).map((h) => h.id));
}
const WITH_HIGH_HOUSE = villageShare(310, 0.8);
const WITH_BARN = villageShare(620, 0.5);

/**
 * The village's high house and great barn, each in the place of a house of the village (its own spot in the ring, facing the square, as they all do). The high house takes the
 * place of a mansion by the square, being narrower; the barn, far bigger than any, goes out in the last ring and is set back as far as it needs to clear the rest, clearing
 * away the odd cottage that's still in its way (never the church or the high house).
 */
function withHighHouseAndBarn(h: HamletSite, houses: BuildingPlacement[]): BuildingPlacement[] {
  let out = houses;
  const plan = villagePlan(h);
  const corners = (b: BuildingPlacement) => {
    const y = b.facingYaw ?? 0;
    return [-1, 0, 1].flatMap((u) =>
      [-1, 0, 1].map((v) => ({
        x: b.position.x + (Math.cos(y) * u * b.width) / 2 + (Math.sin(y) * v * b.depth) / 2,
        z: b.position.z - (Math.sin(y) * u * b.width) / 2 + (Math.cos(y) * v * b.depth) / 2,
      })),
    );
  };
  const put = (slot: BuildingPlacement, model: "cottageTall" | "barn", position: { x: number; z: number }): BuildingPlacement => {
    const s = BUILDING_MODEL_SIZE[model];
    return { ...slot, id: `${h.id}-house-${model}`, model, position, width: s.width, depth: s.depth, height: s.height, archetype: undefined };
  };
  const fromMiddle = (b: BuildingPlacement) => Math.hypot(b.position.x - h.center.x, b.position.z - h.center.z);
  const free = (b: BuildingPlacement) => !b.id.endsWith("church") && !b.id.includes("-stray") && !b.id.includes("-house-cottageTall");
  if (WITH_HIGH_HOUSE.has(h.id)) {
    const slot = [...out].filter(free).sort((a, b) => fromMiddle(a) - fromMiddle(b) + (a.model === "mansion" ? 0 : 6) - (b.model === "mansion" ? 0 : 6))[0];
    if (slot) out = out.map((b) => (b === slot ? put(slot, "cottageTall", slot.position) : b));
  }
  if (WITH_BARN.has(h.id)) {
    const s = BUILDING_MODEL_SIZE.barn;
    // The way the houses cost it least: every spot in the village, set back so its front stands where the house's did; the fewest in the way, the nearest in.
    let best: { slot: BuildingPlacement; barn: BuildingPlacement; inWay: BuildingPlacement[] } | null = null;
    for (const slot of out.filter(free)) {
      // (Set back from where the house's front was, so its own stands in the line.)
      const yaw = slot.facingYaw ?? 0;
      const back = (s.depth - slot.depth) / 2;
      const position = { x: slot.position.x - Math.sin(yaw) * back, z: slot.position.z - Math.cos(yaw) * back };
      if (Math.hypot(position.x - h.center.x, position.z - h.center.z) + s.depth / 2 > h.flatRadius + 2) continue; // (on the level)
      const barn = put(slot, "barn", position);
      // (Nor on the weed gardens behind the square — see TownBuilder — nor the plots and lanes of its plan.)
      const onGarden = [Math.PI - 0.55, Math.PI, Math.PI + 0.55].some((ga) => {
        if (plan.kind !== "rings") return false;
        const a = h.roadBearing + ga;
        return footprintsMeet(barn, { ...slot, position: { x: h.center.x + Math.sin(a) * 15.5, z: h.center.z + Math.cos(a) * 15.5 }, width: 9, depth: 9 }, 0.5);
      });
      if (onGarden) continue;
      if ([...plan.gardens, ...plan.fields].some((g) => footprintsMeet(barn, { position: { x: g.x, z: g.z }, width: g.width, depth: g.depth, facingYaw: g.yaw }, 0.5))) continue;
      if (plan.kind !== "rings" && corners(barn).some((c) => laneRoomAt(plan, c.x, c.z) < 0.5)) continue;
      const inWay = out.filter((b) => b !== slot && footprintsMeet(barn, b, 1.5));
      if (inWay.some((b) => !free(b))) continue;
      if (!best || inWay.length < best.inWay.length) best = { slot, barn, inWay };
    }
    if (best) {
      const { slot, barn, inWay } = best;
      out = out.filter((b) => !inWay.includes(b)).map((b) => (b === slot ? barn : b));
    }
  }
  return out;
}

/** A house for a village's plan: its look drawn as the rings' are, on the spot the plan has for it. */
function planHouse(h: HamletSite, slot: { x: number; z: number; yaw: number }, i: number, r: (i: number) => number): BuildingPlacement {
  const archetype = HAMLET_ARCHETYPES[Math.floor(r(i + 20) * HAMLET_ARCHETYPES.length)];
  const big = archetype === "barn" || archetype === "workshop";
  return {
    id: `${h.id}-house-${i}`,
    position: { x: slot.x, z: slot.z },
    width: big ? 9 + r(i + 30) * 2 : archetype === "hut" ? 5.5 : 6.5 + r(i + 30) * 2,
    depth: big ? 8 + r(i + 40) * 2 : archetype === "hut" ? 5.5 : 6 + r(i + 40) * 1.5,
    height: big ? 5.5 + r(i + 60) : archetype === "hut" ? 3.6 : 4 + r(i + 60) * 1.2,
    colorHex: HAMLET_COLORS[Math.floor(r(i + 70) * HAMLET_COLORS.length)],
    archetype,
    style: HAMLET_STYLES[Math.floor(r(99) * HAMLET_STYLES.length)],
    facingYaw: slot.yaw,
  };
}

/**
 * Who lives in a village's houses. Nearly all are the house models: the richer (the nearer the capital) the more big ones, the poorer the more small ones. The poorer half
 * still has some of the old hand-built houses (about one in ten: one in twenty over the land); the rich none, nor any small house. Nearly every village has its two cottages,
 * every one near the capital its stone cottage, and nine in ten their watch tower. A house the bigger model won't fit keeps its plot empty rather than standing in another.
 */
/**
 * Each village's two kinds of house, nine in ten of its homes: a pair of its own (the land's villages each a different pair, as far as
 * the pairs go round), from the kinds that suit how well off it is — the poor the small ones, the rich the tall and the stone.
 */
/** Villages built as finely as another (the user, 2026-11-27: Twinbridge with Hashbury's houses) — its two kinds of house, and its mansions. */
const PREMIUM_AS: Record<string, string> = { twinbridge: "hashbury" };
const VILLAGE_MAIN_HOUSES: Map<string, [BuildingModel, BuildingModel]> = (() => {
  const tiers: [number, BuildingModel[]][] = [
    [0, ["smallHouse", "cottage", "house3", "houseRow"]],
    [0.4, ["cottage", "house3", "stoneCottage", "houseRow", "cottageTall"]],
    [0.7, ["cottageTall", "stoneCottage", "highHouse", "house3", "houseRow"]],
  ];
  const used = new Set<string>();
  const out = new Map<string, [BuildingModel, BuildingModel]>();
  const sites = [...HAMLET_SITES].sort((a, b) => villageWealth(b) - villageWealth(a));
  for (const h of sites) {
    const w = villageWealth(h);
    const kinds = [...tiers].reverse().find(([from]) => w >= from)![1];
    const pairs: [BuildingModel, BuildingModel][] = [];
    for (let i = 0; i < kinds.length; i++) for (let j = i + 1; j < kinds.length; j++) pairs.push([kinds[i], kinds[j]]);
    const roll = seed(h.center.x * 0.37, h.center.z * 0.53);
    const order = pairs.map((p, i) => ({ p, taken: used.has(p.join()) ? 1 : 0, mix: (i * 7 + Math.floor(roll * 97)) % pairs.length }));
    order.sort((a, b) => a.taken - b.taken || a.mix - b.mix);
    const pick = order[0].p;
    used.add(pick.join());
    out.set(h.id, pick);
  }
  // (The villages built as fine as another — see PREMIUM_AS — take its houses.)
  for (const [id, like] of Object.entries(PREMIUM_AS)) {
    const pair = out.get(like);
    if (pair && out.has(id)) out.set(id, pair);
  }
  return out;
})();

function dressVillage(h: HamletSite, houses: BuildingPlacement[], r: (i: number) => number): BuildingPlacement[] {
  const wealth = villageWealth(h);
  const fixed = (b: BuildingPlacement) => b.model === "church" || b.model === "barn" || b.id.endsWith("-house-cottageTall");
  const feel = villageFeel(h);
  const open = houses.filter((b) => !fixed(b)).sort((a, b) => r(a.position.x * 0.13) - r(b.position.x * 0.13));
  void feel;
  const chosen = new Map<BuildingPlacement, BuildingModel | null>();
  // Nine in ten its own two kinds of house (see VILLAGE_MAIN_HOUSES: no two villages the same pair, as far as there are pairs); the tenth
  // something else — a big house in a well-off village, an old hand-built one or a small cottage in a poor one.
  const [mainA, mainB] = VILLAGE_MAIN_HOUSES.get(h.id) ?? ["cottage", "house3"];
  // (A village built as finely as another has its mansions here too — its own plan has none of the cottages they're made from.)
  const premium = PREMIUM_AS[h.id] !== undefined;
  open.forEach((b, k) => {
    if (premium && r(490 + k) < 0.22) chosen.set(b, "mansion");
    else if (r(480 + k) < 0.1) {
      const pick = r(440 + k);
      chosen.set(b, wealth >= 0.5 ? (pick < 0.7 ? "mansion" : "cottageTall") : pick < 0.5 ? "cottage" : "smallHouse");
    } else chosen.set(b, r(410 + k) < 0.55 ? mainA : mainB);
  });
  const out: BuildingPlacement[] = houses.filter(fixed);
  for (const b of open) {
    const model = chosen.get(b) ?? null;
    let house: BuildingPlacement = b;
    if (model) {
      const size = BUILDING_MODEL_SIZE[model];
      house = { ...b, model, width: size.width, depth: size.depth, height: size.height, archetype: undefined };
    } else if (b.model) continue;
    if (out.some((o) => footprintsMeet(house, o, 0.6))) continue;
    // (Never on a road: one of Hashbury's stood across the way out to the country.)
    if (distanceToRoad(house.position.x, house.position.z) < Math.hypot(house.width, house.depth) / 2 + ROAD_HALF_WIDTH + 1) continue;
    // (Nor on the footpath from Hempford that comes in to Twinbridge's bridge.)
    if (HEMPFORD_TWINBRIDGE_PATH.some((p) => Math.hypot(p.x - house.position.x, p.z - house.position.z) < Math.hypot(house.width, house.depth) / 2 + 2)) continue;
    if (laneRoomAt(villagePlan(h), house.position.x, house.position.z) < Math.min(house.width, house.depth) / 2) continue;
    out.push(house);
  }
  // Its three towers, each one of the land's three (villageTower1-3): the first where a church would have stood (a plan keeps that spot), the others out
  // toward the village's edge, round it from each other.
  const plan = villagePlan(h);
  for (let t = 0; t < 3; t++) {
    const model = (["villageTower1", "villageTower2", "villageTower3"] as const)[Math.floor(r(470 + t * 7) * 3) % 3];
    const size = BUILDING_MODEL_SIZE[model];
    const make = (position: { x: number; z: number }): BuildingPlacement => ({ id: `${h.id}-house-tower${t ? String(t + 1) : ""}`, position, width: size.width, depth: size.depth, height: size.height, colorHex: "#78716c", model, facingYaw: Math.atan2(h.center.x - position.x, h.center.z - position.z) });
    const ok = (tw: BuildingPlacement) =>
      !isWater(tw.position.x, tw.position.z, Math.hypot(size.width, size.depth) / 2 + (h.river ? 15 : 4)) && // (never in the water, nor down a river's bank)
      distanceToRoad(tw.position.x, tw.position.z) > Math.hypot(size.width, size.depth) / 2 + ROAD_HALF_WIDTH + 1.5 &&
      !out.some((o) => footprintsMeet(tw, o, 2.5)) &&
      laneRoomAt(plan, tw.position.x, tw.position.z) >= Math.hypot(size.width, size.depth) / 2 + 1 &&
      ![...plan.gardens, ...plan.fields].some((g) => footprintsMeet(tw, { position: { x: g.x, z: g.z }, width: g.width, depth: g.depth, facingYaw: g.yaw }, 1));
    let tower: BuildingPlacement | null = null;
    if (t === 0 && plan.church && h.id !== CHURCH_VILLAGE && ok(make(plan.church))) tower = make(plan.church);
    search: for (const dist of tower ? [] : [h.flatRadius - 10, h.flatRadius - 18, h.flatRadius - 4, h.flatRadius - 26]) {
      for (let k = 0; k < 28; k++) {
        const a = h.roadBearing + 0.7 + t * 2.1 + r(461 + t) * 1.0 + (k / 28) * Math.PI * 2;
        const tw = make({ x: h.center.x + Math.sin(a) * dist, z: h.center.z + Math.cos(a) * dist });
        if (!ok(tw)) continue;
        tower = tw;
        break search;
      }
    }
    if (tower) out.push(tower);
  }
  return out;
}

function layoutHamlet(h: HamletSite): BuildingPlacement[] {
  const r = (i: number) => seed(h.center.x + i * 3.7, h.center.z - i * 5.3);
  const plan = villagePlan(h);
  if (plan.kind !== "rings")
    return dressVillage(
      h,
      withHighHouseAndBarn(
        h,
        withChurchAndMansions(
          h,
          plan.slots.map((slot, i) => planHouse(h, slot, i, r)),
          HAMLET_RINGS[2],
          r,
          plan.church,
        ),
      ),
      r,
    );
  const ringCount = villageRings(h);
  // Each ring further out has more houses, set in the gaps between the ones in front of it.
  const rings = [
    { dist: HAMLET_RINGS[0], count: 8 + Math.round(villageWealth(h) * 2), jitter: 4 },
    { dist: HAMLET_RINGS[1], count: 11 + Math.round(villageWealth(h) * 4), jitter: 4 },
    { dist: HAMLET_RINGS[2], count: 14 + Math.round(villageWealth(h) * 6), jitter: 5 },
  ].slice(0, ringCount);
  const gap = 0.55; // radians either side of the lane, kept open
  const out: BuildingPlacement[] = [];
  let i = 0;
  rings.forEach((ring) => {
    for (let k = 0; k < ring.count; k++, i++) {
      const slot = (k + 0.5) / ring.count;
      const a = h.roadBearing + gap + (Math.PI * 2 - gap * 2) * slot + (r(i + 10) - 0.5) * 0.32;
      const archetype = HAMLET_ARCHETYPES[Math.floor(r(i + 20) * HAMLET_ARCHETYPES.length)];
      const big = archetype === "barn" || archetype === "workshop";
      const width = big ? 9 + r(i + 30) * 2 : archetype === "hut" ? 5.5 : 6.5 + r(i + 30) * 2;
      const depth = big ? 8 + r(i + 40) * 2 : archetype === "hut" ? 5.5 : 6 + r(i + 40) * 1.5;
      const dist = ring.dist + (r(i + 50) - 0.5) * ring.jitter;
      const x = h.center.x + Math.sin(a) * dist;
      const z = h.center.z + Math.cos(a) * dist;
      out.push({
        id: `${h.id}-house-${i}`,
        position: { x, z },
        width,
        depth,
        height: big ? 5.5 + r(i + 60) : archetype === "hut" ? 3.6 : 4 + r(i + 60) * 1.2,
        colorHex: HAMLET_COLORS[Math.floor(r(i + 70) * HAMLET_COLORS.length)],
        archetype,
        style: HAMLET_STYLES[Math.floor(r(99) * HAMLET_STYLES.length)], // (the whole hamlet the one look — r(99) is the hamlet's own)
        facingYaw: Math.atan2(h.center.x - x, h.center.z - z), // its front (local +Z) toward the square
      });
    }
  });
  // (Not across the street it sends out through the rings.)
  const clearOfStreets = out.filter((b) => laneRoomAt(plan, b.position.x, b.position.z) > Math.hypot(b.width, b.depth) / 2 + 0.5);
  return dressVillage(h, withHighHouseAndBarn(h, withChurchAndMansions(h, clearOfStreets, rings[rings.length - 1].dist, r)), r);
}

/**
 * A village's church and its big houses: the church at the far end of the village, on its line (straight across the square from where
 * its lane comes in), its door toward the square — the houses it would stand on cleared away; most of the cottages and huts made
 * mansions, each standing where the cottage stood, on the village's level ground, its door to the lane or square in front of it (the
 * barns and workshops left among them); and one or two others moved out past the village's edge, on their own in its outskirts.
 */
/** The one village with a church (the richest, nearest the capital), and how much bigger than its model it's built. */
const CHURCH_VILLAGE = [...HAMLET_SITES].filter((h) => !h.onRoad && !h.river).sort((a, b) => villageWealth(b) - villageWealth(a))[0]?.id;
const CHURCH_SCALE = 1.2;

function withChurchAndMansions(h: HamletSite, houses: BuildingPlacement[], outer: number, r: (i: number) => number, spot: { x: number; z: number; yaw: number } | null = null): BuildingPlacement[] {
  const church = BUILDING_MODEL_SIZE.church;
  const back = h.roadBearing + Math.PI;
  const dist = Math.max(HAMLET_SQUARE_RADIUS + church.depth / 2 + 3, outer - 2);
  const cx = spot ? spot.x : h.center.x + Math.sin(back) * dist;
  const cz = spot ? spot.z : h.center.z + Math.cos(back) * dist;
  const churchYaw = spot ? spot.yaw : Math.atan2(h.center.x - cx, h.center.z - cz);
  // (Clear of it by a few metres every way.)
  const reach = Math.hypot(church.width, church.depth) / 2 + 4;
  // (Only one village has its church now — see CHURCH_VILLAGE — a size bigger than it was, its way in wide.)
  const hasChurch = h.id === CHURCH_VILLAGE;
  const kept = spot || !hasChurch ? houses : houses.filter((b) => Math.hypot(b.position.x - cx, b.position.z - cz) > reach + Math.max(b.width, b.depth) / 2); // (a plan's kept its houses off it already)
  const picked = kept.filter((b, k) => (b.archetype === "village" || b.archetype === "hut") && r(210 + k) < MANSION_SHARE);
  const m = BUILDING_MODEL_SIZE.mansion;
  const out = kept.map((b) => (picked.includes(b) ? { ...b, id: b.id.replace("-house-", "-house-mansion-"), model: "mansion" as const, width: m.width, depth: m.depth, height: m.height } : b));
  // One or two of the others out in the outskirts, on their own.
  const strays = r(230) < 0.35 ? 1 : 0; // (few: its outskirts lie open)
  for (let k = 0, moved = 0; k < 40 && moved < strays; k++) {
    const i = Math.floor(r(240 + k) * out.length);
    const b = out[i];
    if (b.model || b.id.includes("-stray")) continue;
    const a = Math.atan2(b.position.x - h.center.x, b.position.z - h.center.z) + (r(250 + k) - 0.5) * 0.5;
    const d = h.flatRadius + 3 + r(260 + k) * 7; // (just past the last houses, still on the level: further out, on the slope, they stood half in the air)
    const x = h.center.x + Math.sin(a) * d;
    const z = h.center.z + Math.cos(a) * d;
    // (Clear of the village's plan and of anyone else out there.)
    const moved_ = { ...b, position: { x, z }, facingYaw: Math.atan2(h.center.x - x, h.center.z - z) };
    const plan = villagePlan(h);
    if (out.some((o) => o !== b && footprintsMeet(moved_, o, 1.5))) continue;
    if (plan.kind !== "rings" && laneRoomAt(plan, x, z) < Math.hypot(b.width, b.depth) / 2 + 0.5) continue;
    out[i] = { ...b, id: `${b.id}-stray`, position: { x, z }, facingYaw: Math.atan2(h.center.x - x, h.center.z - z) };
    moved++;
  }
  if (hasChurch) out.push({ id: `${h.id}-house-church`, position: { x: cx, z: cz }, width: church.width * CHURCH_SCALE, depth: church.depth * CHURCH_SCALE, height: church.height * CHURCH_SCALE, colorHex: "#a8a29e", model: "church", modelScale: CHURCH_SCALE, facingYaw: churchYaw });
  return out;
}

/** Every hamlet's houses, for the world's building list. */
export const HAMLET_BUILDINGS: BuildingPlacement[] = HAMLET_SITES.flatMap(layoutHamlet);

/** The three villages with the most houses: each has a little market on its square. */
export const BIGGEST_VILLAGES = new Set(
  [...HAMLET_SITES]
    .sort((a, b) => HAMLET_BUILDINGS.filter((q) => q.id.startsWith(`${b.id}-house-`)).length - HAMLET_BUILDINGS.filter((q) => q.id.startsWith(`${a.id}-house-`)).length)
    .slice(0, 3)
    .map((h) => h.id),
);

/** The bigger houses with room beside or behind them keep a flower garden: a bed that fits, clear of its neighbours, the streets and the plots. Not every one: about three in four. */
export interface VillageGarden {
  village: string;
  house: string;
  x: number;
  z: number;
  yaw: number;
  width: number;
  depth: number;
}
export const VILLAGE_GARDENS: VillageGarden[] = HAMLET_SITES.flatMap((h) => {
  const plan = villagePlan(h);
  const houses = HAMLET_BUILDINGS.filter((b) => b.id.startsWith(`${h.id}-house-`));
  const beds: VillageGarden[] = [];
  const near = [...plan.gardens, ...plan.fields].map((g) => ({ position: { x: g.x, z: g.z }, width: g.width, depth: g.depth, facingYaw: g.yaw }));
  houses.forEach((b, i) => {
    if (!b.model || b.model === "church" || b.id.includes("-house-tower") || b.model === "barn") return;
    // (Most houses now — the small ones too: the user, 2026-11-27, wanted more of them with a garden and its fence. Was three in four.)
    if (seed(b.position.x * 0.7, b.position.z * 1.3 + i) > 0.95) return;
    const yaw = b.facingYaw ?? 0;
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    // (Beside it or behind it: not out front, where the door's path goes.)
    for (const [lx, lz, width, depth] of [
      [b.width / 2 + 2.6, 0, 4.2, Math.min(7, b.depth)],
      [-b.width / 2 - 2.6, 0, 4.2, Math.min(7, b.depth)],
      [0, -b.depth / 2 - 2.6, Math.min(8, b.width), 4.2],
      // (Where none of those fit, a smaller bed close in beside or behind it.)
      [b.width / 2 + 1.9, -b.depth * 0.15, 2.8, Math.min(4.5, b.depth)],
      [-b.width / 2 - 1.9, -b.depth * 0.15, 2.8, Math.min(4.5, b.depth)],
      [0, -b.depth / 2 - 1.9, Math.min(5, b.width), 2.8],
    ] as const) {
      const bed = { position: { x: b.position.x + rx * lx + fx * lz, z: b.position.z + rz * lx + fz * lz }, width, depth, facingYaw: yaw };
      if ([...houses.filter((o) => o !== b), ...near, ...beds.map((g) => ({ position: { x: g.x, z: g.z }, width: g.width, depth: g.depth, facingYaw: g.yaw }))].some((o) => footprintsMeet(bed, o, 0.4))) continue;
      if (laneRoomAt(plan, bed.position.x, bed.position.z) < Math.hypot(width, depth) / 2 + 0.2) continue;
      if (Math.hypot(bed.position.x - h.center.x, bed.position.z - h.center.z) > h.flatRadius) continue;
      beds.push({ village: h.id, house: b.id, x: bed.position.x, z: bed.position.z, yaw, width, depth });
      break;
    }
  });
  return beds;
});

/**
 * A place for a village's shop near its middle, on its streets: the house nearest the square that the shop would fit in place of, cleared away for it (and its
 * garden). Its door then faces the street the house's did. Null if none fits.
 */
function takeHouseSpot(h: HamletSite, width: number, depth: number, others: BuildingPlacement[]): { x: number; z: number; yaw: number } | null {
  const plan = villagePlan(h);
  const houses = HAMLET_BUILDINGS.filter((b) => b.id.startsWith(`${h.id}-house-`) && b.model !== "church" && b.model !== "barn" && !b.id.includes("-house-tower") && !b.id.includes("-stray")).sort(
    (a, b) => Math.hypot(a.position.x - h.center.x, a.position.z - h.center.z) - Math.hypot(b.position.x - h.center.x, b.position.z - h.center.z),
  );
  for (const b of houses) {
    const f = { position: b.position, width, depth, facingYaw: b.facingYaw };
    if ([...HAMLET_BUILDINGS, ...others].some((o) => o !== b && footprintsMeet(f, o, 0.5))) continue;
    if (laneRoomAt(plan, b.position.x, b.position.z) < Math.min(width, depth) / 2) continue;
    HAMLET_BUILDINGS.splice(HAMLET_BUILDINGS.indexOf(b), 1);
    for (let i = VILLAGE_GARDENS.length - 1; i >= 0; i--) if (VILLAGE_GARDENS[i].house === b.id) VILLAGE_GARDENS.splice(i, 1);
    return { x: b.position.x, z: b.position.z, yaw: b.facingYaw ?? 0 };
  }
  return null;
}

/**
 * Five Werkstätten out in the country (besides the capital's and the towns'), each at a hamlet — chosen to be as far from one another
 * as they can from one another and from the Werkstätten already in the capital and the towns (each next the hamlet furthest from
 * all of those), so wherever the player is in Eladoria one isn't far, to call the Budmobile from. Each stands just inside the hamlet beside its lane down to the
 * road (in the gap the houses leave for it), its door toward the square.
 */
export const HAMLET_WERKSTAETTEN: { buildings: BuildingPlacement[]; npcs: NPCPlacement[] } = (() => {
  const chosen: HamletSite[] = [];
  const pool = [...HAMLET_SITES];
  // (The capital's Werkstatt and the towns'.)
  const taken: { x: number; z: number }[] = [
    { x: -87.5, z: -114 },
    ...TOWN_DESIGNS.flatMap((d) =>
      townShops(d)
        .buildings.filter((b) => b.id.startsWith("werkstatt-"))
        .map((b) => b.position),
    ),
  ];
  while (chosen.length < 5 && pool.length) {
    let best = 0;
    let bestScore = -1;
    pool.forEach((h, i) => {
      const score = Math.min(...taken.map((c) => Math.hypot(c.x - h.center.x, c.z - h.center.z)));
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    });
    const h = pool.splice(best, 1)[0];
    chosen.push(h);
    taken.push(h.center);
  }
  const buildings: BuildingPlacement[] = [];
  const npcs: NPCPlacement[] = [];
  for (const h of chosen) {
    const depth = 10;
    // (By its lane if there's room, else wherever round the village there is: a plan's streets go all ways.)
    const plan = villagePlan(h);
    const houses = HAMLET_BUILDINGS.filter((b) => b.id.startsWith(`${h.id}-house-`));
    let x = 0;
    let z = 0;
    let toCentre = 0;
    // (In place of a house near its square, on its streets, if one will do; else wherever there's room round it.)
    const took = takeHouseSpot(h, 14, depth, buildings);
    if (took) {
      x = took.x;
      z = took.z;
      toCentre = took.yaw;
    } else search: for (const dist of [HAMLET_RINGS[1] + 4, HAMLET_RINGS[0] + 10, HAMLET_RINGS[1] + 12, h.flatRadius - 8]) {
      for (let k = 0; k < 24; k++) {
        const a = h.roadBearing + 0.32 + (k / 24) * Math.PI * 2;
        x = h.center.x + Math.sin(a) * dist;
        z = h.center.z + Math.cos(a) * dist;
        toCentre = Math.atan2(h.center.x - x, h.center.z - z);
        const f = { position: { x, z }, width: 14, depth, facingYaw: toCentre };
        if (plan.kind === "rings" && k === 0 && dist === HAMLET_RINGS[1] + 4) break search; // (the rings leave it this gap)
        if (houses.some((b) => footprintsMeet(f, b, 1.5))) continue;
        if ([...plan.gardens, ...plan.fields].some((g) => footprintsMeet(f, { position: { x: g.x, z: g.z }, width: g.width, depth: g.depth, facingYaw: g.yaw }, 1))) continue;
        if (laneRoomAt(plan, x, z) < Math.hypot(14, depth) / 2 + 0.5) continue;
        break search;
      }
    }
    const door = { x: x + Math.sin(toCentre) * (depth / 2 + 2.6), z: z + Math.cos(toCentre) * (depth / 2 + 2.6) };
    buildings.push({ id: `werkstatt-${h.id}`, position: { x, z }, width: 14, depth, height: 7, colorHex: "#5b4636", archetype: "shop", facingYaw: toCentre });
    npcs.push({ id: `werkstatt-${h.id}`, name: `${h.name} Werkstatt`, title: "Budmobile Upgrades", dialogueTreeId: "werkstatt-unused", position: door, colorHex: "#64748b", skin: "warriorMale" });
  }
  return { buildings, npcs };
})();

/**
 * The country's own shops, out of the towns: 2 Headshops, 4 Coffeeshops, 3 Waffenschmiede and 3 Customer Supports, each in a village of its own, spread over
 * the map so one's never far (each picked as far as can be from others of its kind, then from any). Every other one stands out on its
 * village's edge, on the open ground past the houses — a lone house in the country; the rest among the houses. Each turned to the
 * village's square, at whichever spot round it has room, its door toward the square.
 */
export const HAMLET_SHOPS: { buildings: BuildingPlacement[]; npcs: NPCPlacement[] } = (() => {
  type Kind = "weapons-store" | "coffee-shop" | "waffenschmied" | "customer-support";
  // (Most villages now have a Headshop and a Coffeeshop of their own, each in among the houses, on the village's lanes.)
  const order: Kind[] = [
    "coffee-shop",
    "weapons-store",
    "waffenschmied",
    "coffee-shop",
    "weapons-store",
    "customer-support",
    "coffee-shop",
    "weapons-store",
    "waffenschmied",
    "coffee-shop",
    "weapons-store",
    "customer-support",
    "coffee-shop",
    "weapons-store",
    "waffenschmied",
    "coffee-shop",
    "weapons-store",
    "customer-support",
    "coffee-shop",
    "weapons-store",
  ];
  const size: Record<Kind, { width: number; depth: number; height: number; colorHex: string; doorOut: number; name: string; title: string; npcColor: string; skin: NPCPlacement["skin"] }> = {
    "weapons-store": { width: BUILDING_MODEL_SIZE.headshop.width, depth: BUILDING_MODEL_SIZE.headshop.depth, height: BUILDING_MODEL_SIZE.headshop.height, colorHex: "#7f1d1d", doorOut: 1.8, name: "Headshop", title: "Arms & Armour", npcColor: "#b91c1c", skin: "warriorMale" },
    "coffee-shop": { width: BUILDING_MODEL_SIZE.coffeeshop.width, depth: BUILDING_MODEL_SIZE.coffeeshop.depth, height: BUILDING_MODEL_SIZE.coffeeshop.height, colorHex: "#6b4423", doorOut: 1.6, name: "Coffeeshop", title: "Rest & Recover", npcColor: "#b45309", skin: "seller" },
    waffenschmied: { width: 9, depth: 9, height: 6, colorHex: "#57534e", doorOut: 2.1, name: "Waffenschmied", title: "Weapon Upgrades", npcColor: "#ea580c", skin: "adam" },
    "customer-support": { width: 10, depth: 9, height: 7, colorHex: "#e3d3b5", doorOut: 1.6, name: "Customer Support", title: "We Buy Weapons & Buds", npcColor: "#0f766e", skin: "seller" },
  };
  const others = [...HAMLET_BUILDINGS, ...HAMLET_WERKSTAETTEN.buildings];
  const clear = (x: number, z: number, reach: number) =>
    others.every((b) => {
      const dx = x - b.position.x;
      const dz = z - b.position.z;
      return Math.hypot(dx, dz) > reach + Math.hypot(b.width, b.depth) / 2;
    });
  const pool = [...HAMLET_SITES];
  const offPlan = (h: HamletSite, x: number, z: number, reach: number) => {
    const plan = villagePlan(h);
    return laneRoomAt(plan, x, z) > reach && [...plan.gardens, ...plan.fields].every((g) => Math.hypot(g.x - x, g.z - z) > reach + Math.hypot(g.width, g.depth) / 2);
  };
  const placed: { kind: Kind; at: { x: number; z: number } }[] = [];
  const buildings: BuildingPlacement[] = [];
  const npcs: NPCPlacement[] = [];
  order.forEach((kind, n) => {
    // (More shops than villages, now: a village can have a second.)
    if (!pool.length) pool.push(...HAMLET_SITES);
    let best = -1;
    let bestScore = -Infinity;
    pool.forEach((h, i) => {
      const same = placed.filter((p) => p.kind === kind).map((p) => Math.hypot(p.at.x - h.center.x, p.at.z - h.center.z));
      const any = placed.map((p) => Math.hypot(p.at.x - h.center.x, p.at.z - h.center.z));
      const score = Math.min(1e5, ...same) + 0.5 * Math.min(1e5, ...any);
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    });
    if (best < 0) return;
    const h = pool.splice(best, 1)[0];
    const s = size[kind];
    const rural = false; // (in among the houses, on its lanes — never out on its own)
    void n;
    const reach = Math.hypot(s.width, s.depth) / 2 + 1.5;
    // Round its village from the far side of the road, and out from the houses' rings to its edge (or from its edge in).
    const radii = rural ? [h.flatRadius - 7, h.flatRadius - 11, HAMLET_RINGS[1] + 6] : [HAMLET_RINGS[1] + 4, HAMLET_RINGS[0] + 6, h.flatRadius - 9];
    const took = takeHouseSpot(h, s.width, s.depth, others);
    let spot: { x: number; z: number } | null = took ? { x: took.x, z: took.z } : null;
    for (const r of took ? [] : radii) {
      for (let k = 0; k < 16 && !spot; k++) {
        const a = h.roadBearing + 0.6 + (k / 16) * Math.PI * 2;
        const x = h.center.x + Math.sin(a) * r;
        const z = h.center.z + Math.cos(a) * r;
        if (clear(x, z, reach) && offPlan(h, x, z, reach)) spot = { x, z };
      }
      if (spot) break;
    }
    if (!spot) return;
    const yaw = took ? took.yaw : Math.atan2(h.center.x - spot.x, h.center.z - spot.z);
    // (A headshop's keeper stands in it, behind its counter, just inside its front; the others' doors are out front.)
    const out = kind === "weapons-store" ? s.depth / 2 - 1.1 : s.depth / 2 + s.doorOut;
    const door = { x: spot.x + Math.sin(yaw) * out, z: spot.z + Math.cos(yaw) * out };
    const id = `${kind}-${h.id}`;
    buildings.push({ id, position: spot, width: s.width, depth: s.depth, height: s.height, colorHex: s.colorHex, archetype: "shop", facingYaw: yaw, ...(kind === "coffee-shop" ? { model: "coffeeshop" as const } : kind === "weapons-store" ? { model: "headshop" as const } : {}) });
    npcs.push({ id, name: `${h.name} ${s.name}`, title: s.title, dialogueTreeId: `${kind}-unused`, position: door, colorHex: s.npcColor, skin: s.skin, ...(kind === "weapons-store" ? { yaw } : {}) });
    others.push(buildings[buildings.length - 1]);
    placed.push({ kind, at: spot });
  });
  return { buildings, npcs };
})();

/** The lone houses out in the country, and the odd shed beside them (see RURAL_HOMES): each its own look. */
export const RURAL_BUILDINGS: BuildingPlacement[] = RURAL_HOMES.flatMap((home, i) => {
  const r = (k: number) => seed(home.x + k * 2.3, home.z - k * 4.1);
  const pick = r(1);
  const style = HAMLET_STYLES[Math.floor(r(2) * HAMLET_STYLES.length)];
  const model = pick < 0.26 ? ("mansion" as const) : pick < 0.56 ? ("highHouse" as const) : pick < 0.78 ? ("smallHouse" as const) : ("cottage" as const);
  const size = model ? BUILDING_MODEL_SIZE[model] : null;
  const archetype = pick > 0.86 ? ("hut" as const) : ("village" as const);
  const main: BuildingPlacement = {
    id: `rural-${i}`,
    position: { x: home.x, z: home.z },
    width: size ? size.width : archetype === "hut" ? 5.5 : 6.5 + r(3) * 2,
    depth: size ? size.depth : archetype === "hut" ? 5.5 : 6 + r(4) * 1.5,
    height: size ? size.height : archetype === "hut" ? 3.6 : 4 + r(5) * 1.2,
    colorHex: HAMLET_COLORS[Math.floor(r(6) * HAMLET_COLORS.length)],
    style,
    facingYaw: home.yaw,
    ...(model ? { model } : { archetype }),
  };
  if (!home.shed) return [main];
  const side = r(7) < 0.5 ? -1 : 1;
  const off = main.width / 2 + 6.5;
  const shed: BuildingPlacement = {
    id: `rural-${i}-shed`,
    position: { x: home.x + Math.cos(home.yaw) * side * off, z: home.z - Math.sin(home.yaw) * side * off },
    width: 5.5,
    depth: 5.5,
    height: 3.6,
    colorHex: main.colorHex,
    archetype: "hut",
    style,
    facingYaw: home.yaw,
  };
  return [main, shed];
});

/** A town street's sidewalks (both sides of every street and ring street): this wide, and a curb this high over the street. */
export const TOWN_SIDEWALK_WIDTH = 1.3;
export const TOWN_SIDEWALK_LIFT = 0.17;
/** How far over the town's level ground its streets lie. */
export const TOWN_STREET_LIFT = 0.035;

/**
 * How far over a town's level ground what's underfoot at (x, z) lies, beyond what's laid on it as a village's lanes are (see
 * pavedGround's pavedLift, which the towns' winding streets are now): nothing — no kerbed sidewalks any more.
 */
export function townPavingLift(_x: number, _z: number): number {
  return 0;
}
