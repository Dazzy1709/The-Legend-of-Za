// src/babylon/combat/EnemyMoveFx.ts
// What the newer foe moves look like (and, for the slash, what it strikes):
//  - a Stoner's rankyaku: a crescent of cut air, kicked off its foot, flying straight on and widening the further it goes;
//  - a mogger's snap: eight blue bolts at once, in a cone before its hands, there and gone;
//  - a mogger's warp: a swirl of light where it left and where it came out.
// All of it light added over the world, in small pools built the first time they're wanted.

import { Color3, Mesh, type Scene, StandardMaterial, Vector3, VertexData } from "@babylonjs/core";

const SLASH_POOL = 6;
/** The slash: how fast (m/s), how far it flies (m), and its half-width as it leaves and where it's flown its whole way (m). */
const SLASH_SPEED = 25;
const SLASH_RANGE = 32;
const SLASH_SIZE_START = 0.7;
const SLASH_SIZE_END = 10;

const CONE_POOL = 4;
const BOLTS = 8;
const BOLT_POINTS = 8;
const BOLT_SECONDS = 0.26;
/** Struck afresh this often while it lasts (a crackle, not a still picture). */
const BOLT_FLICKER = 0.07;

const SWIRL_POOL = 6;
const SWIRL_SECONDS = 0.6;

interface Slash {
  mesh: Mesh;
  live: boolean;
  dir: Vector3;
  flown: number;
  damage: number;
  owner: unknown;
  /** Who it's already cut (it flies on through them). */
  struck: Set<unknown>;
  /** Stopped in time this long yet (s). */
  frozen: number;
  /** Sent back the way it came (his lightning cage): it's the foes it cuts now, not him. */
  reflected: boolean;
}

interface Cone {
  mesh: Mesh;
  life: number;
  nextStrike: number;
  from: Vector3;
  yaw: number;
  range: number;
  half: number;
  positions: Float32Array;
}

interface Swirl {
  mesh: Mesh;
  life: number;
}

export interface MoveHit {
  owner: unknown;
  damage: number;
  target: number;
}

/** Light added over the world, its colours (and how strong: alpha) per vertex. */
function addedLight(scene: Scene, name: string): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = Color3.Black();
  m.specularColor = Color3.Black();
  m.emissiveColor = Color3.White();
  m.disableLighting = true;
  m.backFaceCulling = false;
  m.disableDepthWrite = true;
  m.alphaMode = 1;
  return m;
}

/** A bare strip mesh from rows of two points (positions, colours with alpha). */
function pushStrip(positions: number[], colors: number[], indices: number[], rows: { a: number[]; b: number[]; ca: number[]; cb: number[] }[]) {
  const base = positions.length / 3;
  rows.forEach((r, i) => {
    positions.push(...r.a, ...r.b);
    colors.push(...r.ca, ...r.cb);
    if (i < rows.length - 1) {
      const v = base + i * 2;
      indices.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    }
  });
}

export class EnemyMoveFx {
  private slashes: Slash[] = [];
  private cones: Cone[] = [];
  private swirls: Swirl[] = [];
  private hits: MoveHit[] = [];
  private material: StandardMaterial | null = null;

  constructor(private scene: Scene) {}

  private light(): StandardMaterial {
    return (this.material ??= addedLight(this.scene, "enemy-move-light"));
  }

  // ---------- The rankyaku ----------

  /**
   * The crescent, a unit wide, flying toward +Z: three blades of light, its tips swept back. Each is a band facing ahead (seen from before and behind) and
   * a band trailing back from it (seen from the side and above), bright down the middle, nothing at its edges.
   */
  private slashMesh(): Mesh {
    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const steps = 18;
    const blade = (radius: number, thick: number, depth: number, lag: number, strength: number) => {
      const face: { a: number[]; b: number[]; ca: number[]; cb: number[] }[][] = [[], []];
      const back: { a: number[]; b: number[]; ca: number[]; cb: number[] }[] = [];
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const th = (u - 0.5) * 2.5;
        const taper = Math.sin(Math.PI * u) ** 0.8;
        const x = Math.sin(th) * radius;
        const z = (Math.cos(th) - 1) * radius * 0.8 - lag;
        const t = thick * taper;
        const a = strength * taper;
        const core = [0.72 * a, 0.9 * a, a, a];
        const edge = [0.1 * a, 0.35 * a, a, 0];
        // (Its edge bows with the cut.)
        face[0].push({ a: [x, t, z], b: [x, 0, z + 0.02], ca: edge, cb: core });
        face[1].push({ a: [x, 0, z + 0.02], b: [x, -t, z], ca: core, cb: edge });
        back.push({ a: [x, 0, z], b: [x * 0.92, 0, z - depth * taper], ca: core, cb: [0.08 * a, 0.3 * a, a, 0] });
      }
      pushStrip(positions, colors, indices, face[0]);
      pushStrip(positions, colors, indices, face[1]);
      pushStrip(positions, colors, indices, back);
    };
    blade(1, 0.15, 0.75, 0, 1);
    blade(0.86, 0.05, 0.42, 0.26, 0.7);
    blade(1.14, 0.04, 0.38, 0.22, 0.5);
    blade(0.72, 0.03, 0.3, 0.48, 0.4);
    const data = new VertexData();
    data.positions = positions;
    data.colors = colors;
    data.indices = indices;
    const mesh = new Mesh("rankyaku", this.scene);
    data.applyToMesh(mesh);
    mesh.material = this.light();
    mesh.hasVertexAlpha = true;
    mesh.isPickable = false;
    mesh.setEnabled(false);
    return mesh;
  }

  /** Kicked off from `from`, flying straight at `to`. */
  slash(from: Vector3, to: Vector3, damage: number, owner: unknown) {
    let s = this.slashes.find((k) => !k.live);
    if (!s && this.slashes.length < SLASH_POOL) {
      s = { mesh: this.slashMesh(), live: false, dir: new Vector3(), flown: 0, damage: 0, owner: null, struck: new Set(), frozen: 0, reflected: false };
      this.slashes.push(s);
    }
    if (!s) return;
    to.subtractToRef(from, s.dir);
    s.dir.normalize();
    s.live = true;
    s.flown = 0;
    s.damage = damage;
    s.owner = owner;
    s.struck.clear();
    s.frozen = 0;
    s.reflected = false;
    s.mesh.position.copyFrom(from);
    // (Its line along its flight, cut on the slant — a spinning kick's, tipped one way or the other.)
    const yaw = Math.atan2(s.dir.x, s.dir.z);
    const pitch = -Math.asin(Math.max(-1, Math.min(1, s.dir.y)));
    const slant = (0.35 + Math.random() * 0.4) * (Math.random() < 0.5 ? -1 : 1);
    s.mesh.rotation.set(pitch, yaw, slant);
    s.mesh.scaling.setAll(SLASH_SIZE_START);
    s.mesh.visibility = 1;
    s.mesh.setEnabled(true);
  }

  // ---------- The snap ----------

  private coneMesh(): Cone {
    // Each bolt two bands crossed along its line (seen from any side), a row of four points at each point of its line.
    const perBolt = BOLT_POINTS * 4;
    const positions = new Float32Array(BOLTS * perBolt * 3);
    const colors: number[] = [];
    const indices: number[] = [];
    for (let b = 0; b < BOLTS; b++) {
      for (let p = 0; p < BOLT_POINTS; p++) {
        const a = 1 - (p / (BOLT_POINTS - 1)) * 0.35;
        for (let k = 0; k < 4; k++) colors.push(0.5 * a, 0.78 * a, a, a);
        if (p < BOLT_POINTS - 1) {
          const v = b * perBolt + p * 4;
          indices.push(v, v + 1, v + 4, v + 1, v + 5, v + 4, v + 2, v + 3, v + 6, v + 3, v + 7, v + 6);
        }
      }
    }
    const data = new VertexData();
    data.positions = positions;
    data.colors = colors;
    data.indices = indices;
    const mesh = new Mesh("mogger-snap", this.scene);
    data.applyToMesh(mesh, true);
    mesh.material = this.light();
    mesh.hasVertexAlpha = true;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.setEnabled(false);
    return { mesh, life: 0, nextStrike: 0, from: new Vector3(), yaw: 0, range: 0, half: 0, positions };
  }

  /** Eight bolts, all at once, in a cone `half` either side of `yaw`, out to `range`. */
  bolts(from: Vector3, yaw: number, range: number, half: number) {
    let c = this.cones.find((k) => k.life <= 0);
    if (!c && this.cones.length < CONE_POOL) {
      c = this.coneMesh();
      this.cones.push(c);
    }
    if (!c) return;
    c.life = BOLT_SECONDS;
    c.nextStrike = 0;
    c.from.copyFrom(from);
    c.yaw = yaw;
    c.range = range;
    c.half = half;
    c.mesh.visibility = 1;
    c.mesh.setEnabled(true);
    this.strike(c);
  }

  /** Each bolt its own jagged line, spread evenly over the cone. */
  private strike(c: Cone) {
    let v = 0;
    const out = c.positions;
    for (let b = 0; b < BOLTS; b++) {
      const yaw = c.yaw + ((b - (BOLTS - 1) / 2) / ((BOLTS - 1) / 2)) * c.half + (Math.random() - 0.5) * 0.08;
      const rise = (Math.random() - 0.45) * 0.22;
      const dir = new Vector3(Math.sin(yaw) * Math.cos(rise), Math.sin(rise), Math.cos(yaw) * Math.cos(rise));
      const side = new Vector3(dir.z, 0, -dir.x);
      const length = c.range * (0.82 + Math.random() * 0.18);
      for (let p = 0; p < BOLT_POINTS; p++) {
        const u = p / (BOLT_POINTS - 1);
        // (Jagged in the middle, still at its hand and at its tip's line.)
        const jag = p === 0 ? 0 : (0.24 + 0.2 * Math.sin(u * Math.PI)) * (Math.random() - 0.5) * 2;
        const lift = p === 0 ? 0 : (Math.random() - 0.5) * 0.5 * Math.sin(u * Math.PI);
        const x = c.from.x + dir.x * length * u + side.x * jag;
        const y = c.from.y + dir.y * length * u + lift;
        const z = c.from.z + dir.z * length * u + side.z * jag;
        const w = 0.075 * (1 - u * 0.65);
        const points = [
          [x + side.x * w, y, z + side.z * w],
          [x - side.x * w, y, z - side.z * w],
          [x, y + w, z],
          [x, y - w, z],
        ];
        for (const q of points) {
          out[v++] = q[0];
          out[v++] = q[1];
          out[v++] = q[2];
        }
      }
    }
    c.mesh.updateVerticesData("position", out);
  }

  // ---------- The warp ----------

  /** Three arms of light spiralling up and in, and a coil of them on the ground. */
  private swirlMesh(): Mesh {
    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const steps = 22;
    for (let arm = 0; arm < 3; arm++) {
      const a0 = (arm / 3) * Math.PI * 2;
      for (const flat of [false, true]) {
        const rows: { a: number[]; b: number[]; ca: number[]; cb: number[] }[] = [];
        for (let i = 0; i <= steps; i++) {
          const u = i / steps;
          const angle = a0 + u * Math.PI * 2.6;
          const r = flat ? 1.25 * (1 - u * 0.86) : 0.95 * (1 - u * 0.72);
          const y = flat ? 0.08 : 0.1 + u * 2.3;
          const w = (flat ? 0.17 : 0.12) * Math.sin(Math.PI * Math.min(1, u * 1.05)) + 0.012;
          const fade = Math.sin(Math.PI * Math.min(1, u + 0.04)) * (flat ? 0.85 : 1);
          const c = [(0.45 + u * 0.35) * fade, (0.55 + u * 0.3) * fade, fade, fade];
          const e = [0.2 * fade, 0.25 * fade, 0.8 * fade, 0];
          const sx = Math.sin(angle);
          const cz = Math.cos(angle);
          rows.push(flat ? { a: [sx * (r - w), y, cz * (r - w)], b: [sx * (r + w), y, cz * (r + w)], ca: e, cb: c } : { a: [sx * r, y - w, cz * r], b: [sx * r, y + w, cz * r], ca: c, cb: e });
        }
        pushStrip(positions, colors, indices, rows);
      }
    }
    const data = new VertexData();
    data.positions = positions;
    data.colors = colors;
    data.indices = indices;
    const mesh = new Mesh("mogger-warp", this.scene);
    data.applyToMesh(mesh);
    mesh.material = this.light();
    mesh.hasVertexAlpha = true;
    mesh.isPickable = false;
    mesh.setEnabled(false);
    return mesh;
  }

  /** A swirl at someone's feet, `at`. */
  swirl(at: Vector3) {
    let s = this.swirls.find((k) => k.life <= 0);
    if (!s && this.swirls.length < SWIRL_POOL) {
      s = { mesh: this.swirlMesh(), life: 0 };
      this.swirls.push(s);
    }
    if (!s) return;
    s.life = SWIRL_SECONDS;
    s.mesh.position.copyFrom(at);
    s.mesh.rotation.y = Math.random() * 6;
    s.mesh.setEnabled(true);
  }

  // ---------- Each frame ----------

  /** The slashes fly (what they cut is returned), the bolts crackle out, the swirls spin away. `players`: their middles. */
  update(dt: number, players: Vector3[]): MoveHit[] {
    this.hits.length = 0;
    for (const s of this.slashes) {
      if (!s.live) continue;
      if (s.frozen > 0) {
        s.frozen -= dt;
        continue;
      }
      const step = SLASH_SPEED * dt;
      s.flown += step;
      const k = s.flown / SLASH_RANGE;
      if (k >= 1) {
        s.live = false;
        s.mesh.setEnabled(false);
        continue;
      }
      s.mesh.position.addInPlaceFromFloats(s.dir.x * step, s.dir.y * step, s.dir.z * step);
      // Growing the whole way, the further the bigger — small off the foot, a great arc of cut air by the end, gone only in its last stretch.
      const size = SLASH_SIZE_START + (SLASH_SIZE_END - SLASH_SIZE_START) * Math.pow(k, 1.15);
      s.mesh.scaling.setAll(size);
      s.mesh.visibility = Math.min(1, (1 - k) * 6);
      if (s.damage <= 0) continue;
      if (s.reflected) {
        const was = s.mesh.position.subtract(s.dir.scale(step));
        this.reflectHit?.(was, s.mesh.position, size * 0.82, s.damage, s.struck);
        continue;
      }
      players.forEach((player, target) => {
        if (s.struck.has(target)) return;
        const dx = player.x - s.mesh.position.x;
        const dy = player.y - s.mesh.position.y;
        const dz = player.z - s.mesh.position.z;
        const along = dx * s.dir.x + dz * s.dir.z;
        // (Its leading edge passing him this frame, within its width and a bit over its height.)
        if (along > 0.7 + step || along < -1.1) return;
        const across = Math.hypot(dx - along * s.dir.x, dz - along * s.dir.z);
        if (across > size * 0.82 || Math.abs(dy) > 1.1 + size * 0.28) return;
        s.struck.add(target);
        this.hits.push({ owner: s.owner, damage: s.damage, target });
      });
    }
    for (const c of this.cones) {
      if (c.life <= 0) continue;
      c.life -= dt;
      c.nextStrike -= dt;
      if (c.life <= 0) {
        c.mesh.setEnabled(false);
        continue;
      }
      if (c.nextStrike <= 0) {
        c.nextStrike = BOLT_FLICKER;
        this.strike(c);
      }
      c.mesh.visibility = Math.min(1, (c.life / BOLT_SECONDS) * 1.8);
    }
    for (const s of this.swirls) {
      if (s.life <= 0) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.mesh.setEnabled(false);
        continue;
      }
      const t = 1 - s.life / SWIRL_SECONDS;
      s.mesh.rotation.y += dt * (13 - t * 5);
      const wide = t < 0.4 ? 0.35 + (t / 0.4) * 0.85 : 1.2 - ((t - 0.4) / 0.6) * 1;
      s.mesh.scaling.set(wide, 0.6 + t * 0.55, wide);
      s.mesh.visibility = Math.sin(Math.PI * Math.min(1, t * 1.02)) ** 0.7;
    }
    return this.hits;
  }

  /** What a slash sent back does to the foes it passes (EnemyFx's). */
  reflectHit: ((from: Vector3, to: Vector3, reach: number, damage: number, skip?: Set<unknown>) => boolean) | null = null;

  /** Slashes within `radius` of `at`: stopped in the air for `seconds`. */
  freeze(at: Vector3, radius: number, seconds: number) {
    for (const s of this.slashes) if (s.live && Math.hypot(s.mesh.position.x - at.x, s.mesh.position.z - at.z) <= radius) s.frozen = seconds;
  }

  /** Slashes within `radius` of `at`, coming at him: turned, back along the way they came. True if any did. */
  deflect(at: Vector3, radius: number, each?: (at: Vector3) => void): boolean {
    let any = false;
    for (const s of this.slashes) {
      if (!s.live || s.reflected) continue;
      const p = s.mesh.position;
      if (Math.hypot(p.x - at.x, p.z - at.z) > radius + s.mesh.scaling.x * 0.2) continue;
      s.reflected = true;
      s.dir.scaleInPlace(-1);
      s.struck.clear();
      s.mesh.rotation.y += Math.PI;
      s.mesh.rotation.x = -s.mesh.rotation.x;
      each?.(p);
      any = true;
    }
    return any;
  }

  clear() {
    for (const s of this.slashes) {
      s.live = false;
      s.mesh.setEnabled(false);
    }
    for (const c of this.cones) {
      c.life = 0;
      c.mesh.setEnabled(false);
    }
    for (const s of this.swirls) {
      s.life = 0;
      s.mesh.setEnabled(false);
    }
  }

  dispose() {
    for (const s of this.slashes) s.mesh.dispose();
    for (const c of this.cones) c.mesh.dispose();
    for (const s of this.swirls) s.mesh.dispose();
    this.material?.dispose();
  }
}
