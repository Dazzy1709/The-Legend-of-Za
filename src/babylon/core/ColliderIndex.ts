// src/babylon/core/ColliderIndex.ts
// Where the solid things are. Babylon's collisions and ray picks test
// every mesh in the scene — ~3000 here, ~1600 of them solid — which cost
// the player ~4.5 ms a frame just to walk, and a crowd's "is the way
// clear?" ray ~2.5 ms each. This keeps the world's solid meshes in a grid
// so a mover or a ray only looks at the ones near it.
//
// Built once the world is (GameEngine); static meshes go in the grid, and
// the few solid things that move (vehicles) are looked up again now and
// then and always included.

import { Ray, type AbstractMesh, type Scene, type Vector3 } from "@babylonjs/core";

const CELL = 40;
/** Something spanning more cells than this (the terrain, the city wall) is checked from everywhere instead. */
const MAX_CELLS = 64;
/** How often the moving solid things are looked up again (s). */
const DYNAMIC_REFRESH = 1;

const key = (i: number, j: number) => (i + 512) * 2048 + (j + 512);

class Index {
  private grid = new Map<number, AbstractMesh[]>();
  private always: AbstractMesh[] = [];
  private dynamic: AbstractMesh[] = [];
  private dynamicAt = -Infinity;
  private stamp = new WeakMap<AbstractMesh, number>();
  private query = 0;

  constructor(private scene: Scene) {
    for (const m of scene.meshes) {
      if (!m.checkCollisions || !m.isWorldMatrixFrozen) continue;
      const { minimumWorld: min, maximumWorld: max } = m.getBoundingInfo().boundingBox;
      const i0 = Math.floor(min.x / CELL);
      const i1 = Math.floor(max.x / CELL);
      const j0 = Math.floor(min.z / CELL);
      const j1 = Math.floor(max.z / CELL);
      if ((i1 - i0 + 1) * (j1 - j0 + 1) > MAX_CELLS) {
        this.always.push(m);
        continue;
      }
      for (let i = i0; i <= i1; i++) {
        for (let j = j0; j <= j1; j++) {
          const k = key(i, j);
          const list = this.grid.get(k);
          if (list) list.push(m);
          else this.grid.set(k, [m]);
        }
      }
    }
  }

  /** Solid things that move (or weren't frozen): found again every DYNAMIC_REFRESH seconds. */
  private dynamicMeshes(): AbstractMesh[] {
    const now = performance.now() / 1000;
    if (now - this.dynamicAt > DYNAMIC_REFRESH) {
      this.dynamicAt = now;
      this.dynamic = this.scene.meshes.filter((m) => m.checkCollisions && !m.isWorldMatrixFrozen);
    }
    return this.dynamic;
  }

  /** Every solid mesh whose box reaches into the square [x0, x1] × [z0, z1], each once. */
  inArea(x0: number, z0: number, x1: number, z1: number, out: AbstractMesh[] = []): AbstractMesh[] {
    const q = ++this.query;
    const push = (m: AbstractMesh) => {
      if (this.stamp.get(m) === q || m.isDisposed()) return;
      this.stamp.set(m, q);
      out.push(m);
    };
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) {
      for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
        const list = this.grid.get(key(i, j));
        if (list) for (const m of list) push(m);
      }
    }
    for (const m of this.always) push(m);
    for (const m of this.dynamicMeshes()) push(m);
    return out;
  }
}

let index: Index | null = null;

/** Builds the index from the world as it stands — once it's built and frozen. */
export function buildColliderIndex(scene: Scene) {
  index = new Index(scene);
  buildFootprints(scene);
}

/**
 * The solid meshes near a point, for Babylon's collisions (a mover's
 * `surroundingMeshes`). Null until the index is built — then Babylon
 * checks everything, as before.
 */
export function collidersNear(x: number, z: number, radius: number): AbstractMesh[] | null {
  return index ? index.inArea(x - radius, z - radius, x + radius, z + radius) : null;
}

/**
 * Whether a ray from `origin` along `direction` (normalised) for `length`
 * hits any solid mesh passing `filter` — looking only at the ones near the
 * ray. Falls back to the scene-wide pick before the index exists.
 */
export function rayBlocked(scene: Scene, origin: Vector3, direction: Vector3, length: number, filter: (m: AbstractMesh) => boolean): boolean {
  const ray = new Ray(origin, direction, length);
  if (!index) return !!scene.pickWithRay(ray, filter)?.hit;
  const ex = origin.x + direction.x * length;
  const ez = origin.z + direction.z * length;
  const near = index.inArea(Math.min(origin.x, ex) - 1, Math.min(origin.z, ez) - 1, Math.max(origin.x, ex) + 1, Math.max(origin.z, ez) + 1);
  for (const m of near) {
    if (!m.isEnabled() || !filter(m)) continue;
    // Past its box first (cheap); then, for a plain collider box, its triangles. A big detailed mesh (a landmark's whole merged
    // body) counts as blocking once its box is hit — testing its thousands of triangles cost more than anything else people did.
    if (!ray.intersectsBox(m.getBoundingInfo().boundingBox)) continue;
    if (m.getTotalIndices() > DETAILED_INDICES || ray.intersectsMesh(m, true).hit) return true;
  }
  return false;
}

/** Above this many indices a mesh is tested against by its box alone (see rayBlocked). */
const DETAILED_INDICES = 600;

/** How far along a ray (as rayBlocked) the nearest solid mesh passing `filter` is — null if nothing within `length`. */
export function rayHitDistance(scene: Scene, origin: Vector3, direction: Vector3, length: number, filter: (m: AbstractMesh) => boolean): number | null {
  const ray = new Ray(origin, direction, length);
  if (!index) {
    const hit = scene.pickWithRay(ray, filter);
    return hit?.hit ? hit.distance : null;
  }
  const ex = origin.x + direction.x * length;
  const ez = origin.z + direction.z * length;
  const near = index.inArea(Math.min(origin.x, ex) - 1, Math.min(origin.z, ez) - 1, Math.max(origin.x, ex) + 1, Math.max(origin.z, ez) + 1);
  let best: number | null = null;
  for (const m of near) {
    if (!m.isEnabled() || !filter(m)) continue;
    const hit = ray.intersectsMesh(m, false);
    if (hit.hit && (best === null || hit.distance < best)) best = hit.distance;
  }
  return best;
}

// ---------- Footprints: where people on foot can't stand ----------
//
// Enemies and townspeople don't run Babylon's collisions (hundreds of them would cost far too much): they step by setting their
// position. To keep them out of buildings they ask this — every solid, unmoving thing's own footprint on the ground (its turned box,
// not the square round it), in a grid, tested with a point and a radius. Built with the collider index.

/** A footprint: its middle, its two axes (unit, on the ground) and how far it reaches along each, and how high it stands. */
interface Footprint {
  cx: number;
  cz: number;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  ha: number;
  hb: number;
  top: number;
  bottom: number;
  /** Given outright (addFootprint: a ruin's wall, a pillar — its true shape), not guessed from a mesh's box. */
  given?: boolean;
}

/** Bigger than this (m, either way) and it isn't a footprint someone could walk into (the terrain, a whole merged wall or road). */
const FOOTPRINT_MAX = 70;
/** Lower than this (m) and it's something to step over (a kerb, a low step) rather than walk round. */
const FOOTPRINT_MIN_HEIGHT = 0.6;

const footprintGrid = new Map<number, Footprint[]>();

/**
 * The wilds' solid things (a tree's trunk, a stone), too many for a box each and all of them round: per grid cell, packed as x, z,
 * radius, bottom, top, and whether it can be stood on. Each is in every cell it reaches into (and a body's width past it).
 */
const ROUND_STRIDE = 6;
const ROUND_REACH = 1.2;
const roundGrid = new Map<number, number[]>();

export interface RoundSolid {
  x: number;
  z: number;
  r: number;
  bottom: number;
  top: number;
  /** Something to land and stand on (a stone), not a trunk going on up into its crown; "step": walked up onto, no jump needed. */
  standable: boolean | "step";
}

const builtRounds: RoundSolid[] = [];

/** A built round thing (a stair's round step), kept along with the wilds' (see setRoundSolids). Call before the wilds are made. */
export function addRoundSolid(solid: RoundSolid) {
  builtRounds.push(solid);
}

/** Sets the wilds' round solid things (see roundGrid). */
export function setRoundSolids(solids: RoundSolid[]) {
  roundGrid.clear();
  for (const o of [...builtRounds, ...solids]) {
    const reach = o.r + ROUND_REACH;
    for (let i = Math.floor((o.x - reach) / CELL); i <= Math.floor((o.x + reach) / CELL); i++) {
      for (let j = Math.floor((o.z - reach) / CELL); j <= Math.floor((o.z + reach) / CELL); j++) {
        const k = key(i, j);
        let list = roundGrid.get(k);
        if (!list) roundGrid.set(k, (list = []));
        list.push(o.x, o.z, o.r, o.bottom, o.top, o.standable === "step" ? 2 : o.standable ? 1 : 0);
      }
    }
  }
}

/** The round solid thing a body `radius` wide at (x, z), its feet at `y`, is inside: its index in `list`, or -1. */
function roundIndexAt(list: number[], x: number, z: number, radius: number, y?: number): number {
  for (let i = 0; i < list.length; i += ROUND_STRIDE) {
    if (y !== undefined && (y > list[i + 4] - 0.3 || y + 1.6 < list[i + 3])) continue;
    const reach = list[i + 2] + radius;
    const dx = x - list[i];
    const dz = z - list[i + 1];
    if (dx * dx + dz * dz < reach * reach) return i;
  }
  return -1;
}
/** Footprints given outright (see addFootprint) — for merged meshes whose own box would cover the streets between their parts. */
const givenFootprints: Footprint[] = [];

/**
 * A solid thing's footprint given outright: its middle, the yaw its sides run at, its half-sizes, and how high it stands (from its foot).
 * (A mesh marked `metadata.footprintsGiven` is then left out of the automatic ones.) Call before the collider index is built.
 */
export function addFootprint(cx: number, cz: number, yaw: number, halfWidth: number, halfDepth: number, bottom: number, top: number) {
  // The box's local X (across) and Z (deep), in the world.
  givenFootprints.push({ cx, cz, ax: Math.cos(yaw), az: -Math.sin(yaw), bx: Math.sin(yaw), bz: Math.cos(yaw), ha: halfWidth, hb: halfDepth, top, bottom, given: true });
}

function gridAdd(f: Footprint, lo: { x: number; z: number }, hi: { x: number; z: number }) {
  for (let i = Math.floor(lo.x / CELL); i <= Math.floor(hi.x / CELL); i++) {
    for (let j = Math.floor(lo.z / CELL); j <= Math.floor(hi.z / CELL); j++) {
      const k = key(i, j);
      const list = footprintGrid.get(k);
      if (list) list.push(f);
      else footprintGrid.set(k, [f]);
    }
  }
}

function buildFootprints(scene: Scene) {
  footprintGrid.clear();
  for (const f of givenFootprints) {
    const r = Math.hypot(f.ha, f.hb);
    gridAdd(f, { x: f.cx - r, z: f.cz - r }, { x: f.cx + r, z: f.cz + r });
  }
  for (const m of scene.meshes) {
    if (!m.checkCollisions || !m.isWorldMatrixFrozen || m.name.startsWith("terrain") || m.metadata?.footprintsGiven) continue;
    const box = m.getBoundingInfo().boundingBox;
    const w = m.getWorldMatrix();
    const min = box.minimum;
    const max = box.maximum;
    // The local box's ground axes, in the world: a building turned by its yaw keeps its own square footprint.
    const m0 = w.m;
    const sx = Math.hypot(m0[0], m0[2]);
    const sz = Math.hypot(m0[8], m0[10]);
    if (sx < 1e-6 || sz < 1e-6) continue;
    const ha = ((max.x - min.x) / 2) * sx;
    const hb = ((max.z - min.z) / 2) * sz;
    const { minimumWorld: lo, maximumWorld: hi } = box;
    if (hi.y - lo.y < FOOTPRINT_MIN_HEIGHT || ha * 2 > FOOTPRINT_MAX || hb * 2 > FOOTPRINT_MAX) continue;
    const c = box.centerWorld;
    const f: Footprint = { cx: c.x, cz: c.z, ax: m0[0] / sx, az: m0[2] / sx, bx: m0[8] / sz, bz: m0[10] / sz, ha, hb, top: hi.y, bottom: lo.y };
    gridAdd(f, lo, hi);
  }
}

/** How far below its top feet still count as on it: a landing a hair short is still on top, and anything this low is stepped up onto. */
const ON_TOP = 0.55;
/** The same for a stone of the wilds: it takes a jump to get up on one, not a step. */
const ON_STONE = 0.2;

function insideFootprint(f: Footprint, x: number, z: number, radius: number): boolean {
  const dx = x - f.cx;
  const dz = z - f.cz;
  return Math.abs(dx * f.ax + dz * f.az) < f.ha + radius && Math.abs(dx * f.bx + dz * f.bz) < f.hb + radius;
}

/**
 * For the player, who otherwise only knows the ground: the top of a given solid thing (a ruin's block, a pillar) under his feet at
 * `feetY` — what he lands and stands on, rather than sinking into it — or null.
 */
export function solidTopUnder(x: number, z: number, radius: number, feetY: number): number | null {
  const k = key(Math.floor(x / CELL), Math.floor(z / CELL));
  const rounds = roundGrid.get(k);
  let top: number | null = null;
  if (rounds) {
    for (let i = 0; i < rounds.length; i += ROUND_STRIDE) {
      if (!rounds[i + 5] || feetY < rounds[i + 4] - (rounds[i + 5] === 2 ? ON_TOP : ON_STONE)) continue;
      const reach = rounds[i + 2] + radius;
      const dx = x - rounds[i];
      const dz = z - rounds[i + 1];
      if (dx * dx + dz * dz < reach * reach && (top === null || rounds[i + 4] > top)) top = rounds[i + 4];
    }
  }
  const list = footprintGrid.get(k);
  if (!list) return top;
  for (const f of list) {
    if (!f.given || feetY < f.top - ON_TOP || !insideFootprint(f, x, z, radius)) continue;
    if (top === null || f.top > top) top = f.top;
  }
  return top;
}

/** For the player: whether a given solid thing stands in his way at (x, z) — his feet at `feetY` below its top (not on it), his head above its foot. */
export function solidBlocks(x: number, z: number, radius: number, feetY: number): boolean {
  const list = footprintGrid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
  if (!list) return false;
  for (const f of list) if (f.given && feetY < f.top - ON_TOP && feetY + 1.6 > f.bottom && insideFootprint(f, x, z, radius)) return true;
  return false;
}

/**
 * For the player: where he's put out of a trunk or stone he's walked into, straight out from its middle — so he slides round it — or
 * null if he's clear of them. (A low stone: Babylon's rounded collider rides up over its rim, and the ground then pulls him back into it.)
 */
export function roundPushOut(x: number, z: number, radius: number, feetY: number): { x: number; z: number } | null {
  const rounds = roundGrid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
  if (!rounds) return null;
  for (let i = 0; i < rounds.length; i += ROUND_STRIDE) {
    const onIt = rounds[i + 5] === 2 ? ON_TOP : ON_STONE;
    if (rounds[i + 5] === 2 || feetY >= rounds[i + 4] - onIt || feetY + 1.6 <= rounds[i + 3]) continue;
    const reach = rounds[i + 2] + radius;
    const dx = x - rounds[i];
    const dz = z - rounds[i + 1];
    const d2 = dx * dx + dz * dz;
    if (d2 >= reach * reach) continue;
    const d = Math.sqrt(d2) || 1;
    return { x: rounds[i] + (dx / d) * reach, z: rounds[i + 1] + (dz / d) * reach };
  }
  return null;
}

/** Whether a body `radius` wide standing at (x, z) — its feet at `y` — would be inside something solid. */
export function footBlocked(x: number, z: number, radius: number, y?: number): boolean {
  if (footprintGrid.size === 0) return false;
  const k = key(Math.floor(x / CELL), Math.floor(z / CELL));
  const rounds = roundGrid.get(k);
  if (rounds && roundIndexAt(rounds, x, z, radius, y) >= 0) return true;
  const list = footprintGrid.get(k);
  if (!list) return false;
  for (const f of list) {
    if (y !== undefined && (y > f.top - 0.3 || y + 1.6 < f.bottom)) continue; // stands on it, or passes under it
    const dx = x - f.cx;
    const dz = z - f.cz;
    if (Math.abs(dx * f.ax + dz * f.az) < f.ha + radius && Math.abs(dx * f.bx + dz * f.bz) < f.hb + radius) return true;
  }
  return false;
}

/** Where someone `radius` wide at (x, z) ends up put out of anything solid they're in: out by the nearest side of it (their spot, if they're in nothing). */
export function clearOfSolids(x: number, z: number, radius: number, y?: number): { x: number; z: number } {
  let px = x;
  let pz = z;
  for (let tries = 0; tries < 4; tries++) {
    const k = key(Math.floor(px / CELL), Math.floor(pz / CELL));
    // A trunk or stone: straight out from its middle.
    const rounds = roundGrid.get(k);
    const round = rounds ? roundIndexAt(rounds, px, pz, radius, y) : -1;
    if (rounds && round >= 0) {
      const dx = px - rounds[round];
      const dz = pz - rounds[round + 1];
      const d = Math.hypot(dx, dz) || 1;
      const out = rounds[round + 2] + radius + 0.05;
      px = rounds[round] + (dx / d) * out;
      pz = rounds[round + 1] + (dz / d) * out;
      continue;
    }
    const list = footprintGrid.get(k);
    const f = list?.find((c) => (y === undefined || (y <= c.top - 0.3 && y + 1.6 >= c.bottom)) && insideFootprint(c, px, pz, radius));
    if (!f) break;
    const dx = px - f.cx;
    const dz = pz - f.cz;
    const a = dx * f.ax + dz * f.az;
    const b = dx * f.bx + dz * f.bz;
    const toA = f.ha + radius + 0.05 - Math.abs(a);
    const toB = f.hb + radius + 0.05 - Math.abs(b);
    if (toA < toB) {
      const s = (a < 0 ? -1 : 1) * toA;
      px += f.ax * s;
      pz += f.az * s;
    } else {
      const s = (b < 0 ? -1 : 1) * toB;
      px += f.bx * s;
      pz += f.bz * s;
    }
  }
  return { x: px, z: pz };
}

/**
 * A step from (x, z) by (dx, dz) for someone `radius` wide, kept out of solid things: straight on if it's clear; if not, slid along
 * whatever's in the way (the step turned up to a right angle either side, whichever way is nearer the wanted one); null if there's no
 * way on at all. `y`: their feet's height (what they stand on, or pass under, doesn't stop them). Footprints that already hold them (they were put there) don't stop them getting out.
 */
export function steerStep(x: number, z: number, dx: number, dz: number, radius: number, y?: number): { x: number; z: number } | null {
  if (footprintGrid.size === 0 || !footBlocked(x + dx, z + dz, radius, y)) return { x: x + dx, z: z + dz };
  // Stuck inside already (put there, shoved there): out by the nearest side, not on through the walls.
  if (footBlocked(x, z, radius, y)) {
    const out = clearOfSolids(x, z, radius, y);
    const ox = out.x - x;
    const oz = out.z - z;
    const far = Math.hypot(ox, oz);
    const most = Math.max(0.08, Math.hypot(dx, dz) * 2);
    return far <= most ? out : { x: x + (ox / far) * most, z: z + (oz / far) * most };
  }
  for (const turn of [0.5, -0.5, 1, -1, 1.45, -1.45]) {
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const k = Math.max(0.5, c); // sliding along goes a little slower
    const sx = (dx * c - dz * s) * k;
    const sz = (dx * s + dz * c) * k;
    if (!footBlocked(x + sx, z + sz, radius, y)) return { x: x + sx, z: z + sz };
  }
  return null;
}

/**
 * Every footprint (a building's, a wall's, a ruin's block) whose middle is inside the area — each once. For the far, simple stand-ins
 * of parts of the world that aren't loaded (see world/WorldStreamer).
 */
export function footprintsInArea(minX: number, minZ: number, maxX: number, maxZ: number): { cx: number; cz: number; ax: number; az: number; ha: number; hb: number; bottom: number; top: number }[] {
  const out = new Set<Footprint>();
  for (let i = Math.floor(minX / CELL); i <= Math.floor(maxX / CELL); i++) {
    for (let j = Math.floor(minZ / CELL); j <= Math.floor(maxZ / CELL); j++) {
      for (const f of footprintGrid.get(key(i, j)) ?? []) if (f.cx >= minX && f.cx < maxX && f.cz >= minZ && f.cz < maxZ) out.add(f);
    }
  }
  return [...out].map((f) => ({ cx: f.cx, cz: f.cz, ax: f.ax, az: f.az, ha: f.ha, hb: f.hb, bottom: f.bottom, top: f.top }));
}
