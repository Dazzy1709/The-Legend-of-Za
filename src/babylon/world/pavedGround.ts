// src/babylon/world/pavedGround.ts
// The little paved ways that exist only as they're laid (a village's lanes and door paths): noted here as TownBuilder lays them, so grass can keep off them.

const CELL = 8;
const cells = new Map<number, { ax: number; az: number; bx: number; bz: number; half: number; lift: number }[]>();
/** The patches laid over the ground (a square's stones, a blob of mud): round, `lift` m over it — by cell, as the ways are. */
const patches = new Map<number, { x: number; z: number; r: number; lift: number }[]>();
const key = (cx: number, cz: number) => cx * 100003 + cz;

/** A paved way along `pts`, `width` across. */
export function markPaved(pts: { x: number; z: number }[], width: number, lift = 0.07) {
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const seg = { ax: a.x, az: a.z, bx: b.x, bz: b.z, half: width / 2, lift };
    // (Every cell along it, not just round its start: a long stretch's middle was missed, and grass grew over the way there.)
    const done = new Set<number>();
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / (CELL / 2)));
    for (let k = 0; k <= steps; k++) {
      const cx = Math.floor((a.x + ((b.x - a.x) * k) / steps) / CELL);
      const cz = Math.floor((a.z + ((b.z - a.z) * k) / steps) / CELL);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const kk = key(cx + dx, cz + dz);
          if (done.has(kk)) continue;
          done.add(kk);
          const list = cells.get(kk);
          if (list) list.push(seg);
          else cells.set(kk, [seg]);
        }
      }
    }
  }
}

/** The room between (x, z) and the nearest paved way's edge (Infinity when none's near). */
export function pavedRoom(x: number, z: number): number {
  const list = cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
  if (!list) return Infinity;
  let best = Infinity;
  for (const s of list) {
    const dx = s.bx - s.ax;
    const dz = s.bz - s.az;
    const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - (s.ax + dx * t), z - (s.az + dz * t)) - s.half);
  }
  return best;
}

/** A round patch laid `lift` m over the ground at (x, z), `r` m across its solid middle — people stand on it, not in it. */
export function markPatch(x: number, z: number, r: number, lift: number) {
  const p = { x, z, r, lift };
  for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++)
    for (let cz = Math.floor((z - r) / CELL); cz <= Math.floor((z + r) / CELL); cz++) {
      const k = key(cx, cz);
      const list = patches.get(k);
      if (list) list.push(p);
      else patches.set(k, [p]);
    }
}

/** How far over the drawn ground whatever's laid at (x, z) lies — a lane's stones, a patch of mud, a square — so feet stand on it (0: bare ground). */
export function pavedLift(x: number, z: number): number {
  const k = key(Math.floor(x / CELL), Math.floor(z / CELL));
  let lift = 0;
  const list = cells.get(k);
  if (list) {
    for (const s of list) {
      if (s.lift <= lift) continue;
      const dx = s.bx - s.ax;
      const dz = s.bz - s.az;
      const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(x - (s.ax + dx * t), z - (s.az + dz * t)) < s.half + 0.2) lift = s.lift;
    }
  }
  for (const p of patches.get(k) ?? []) if (p.lift > lift && Math.hypot(x - p.x, z - p.z) < p.r) lift = p.lift;
  return lift;
}
