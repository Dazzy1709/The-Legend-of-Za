// src/babylon/combat/fxKit.ts
// What the ice's and the fire's looks (IceFx, FireFx) are both made with: a painted texture, a light laid over the ground's shape, eaten
// away in ragged holes at its end, and one particle system fed handfuls of particles wherever they're asked for.

import { DynamicTexture, type Material, MaterialPluginBase, type Mesh, type ParticleSystem, type Scene, Vector3, VertexBuffer } from "@babylonjs/core";
import { QUALITY } from "../core/Quality";
import { sampleGroundHeight } from "../world/TerrainBuilder";

// ---------- The material: crumbling away ----------

/** Eats a thing away in ragged holes, their edges lit — a crystal by its instance colour's alpha, a frost web by its mesh's visibility. */
export class CrumblePlugin extends MaterialPluginBase {
  constructor(
    material: Material,
    private web: boolean,
  ) {
    super(material, "IceCrumble", 180, { ICE_CRUMBLE: false });
    this.doNotSerialize = true;
    this._enable(true);
  }
  prepareDefines(defines: Record<string, unknown>) {
    defines.ICE_CRUMBLE = true;
  }
  getClassName() {
    return "IceCrumblePlugin";
  }
  getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType !== "fragment") return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
        float iceHash(vec3 q) { q = fract(q * 0.3183 + vec3(0.11, 0.17, 0.13)); q *= 17.0; return fract(q.x * q.y * q.z * (q.x + q.y + q.z)); }
        float iceNoise(vec3 q) {
          vec3 i = floor(q); vec3 f = fract(q); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(iceHash(i), iceHash(i + vec3(1.0, 0.0, 0.0)), f.x), mix(iceHash(i + vec3(0.0, 1.0, 0.0)), iceHash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
            mix(mix(iceHash(i + vec3(0.0, 0.0, 1.0)), iceHash(i + vec3(1.0, 0.0, 1.0)), f.x), mix(iceHash(i + vec3(0.0, 1.0, 1.0)), iceHash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z);
        }`,
      CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: this.web
        ? `
          {
            float there = visibility * 1.3;
            float n = iceNoise(vPositionW * 1.7) * 0.65 + iceNoise(vPositionW * 5.3) * 0.35;
            color.a = color.a / max(visibility, 0.01) * smoothstep(n, n + 0.3, there) * min(1.0, visibility * 4.0);
          }`
        : `
          {
            #if defined(VERTEXCOLOR) || defined(INSTANCESCOLOR) && defined(INSTANCES)
            float left = vColor.a;
            if (left < 0.995) {
              float n = iceNoise(vPositionW * 4.5) * 0.7 + iceNoise(vPositionW * 13.0) * 0.3;
              float edge = left * 1.1 - n;
              if (edge < 0.0) discard;
              color.rgb += vec3(0.55, 0.75, 1.0) * (1.0 - smoothstep(0.0, 0.09, edge));
            }
            #endif
            color.a = 1.0;
          }`,
    };
  }
}

// ---------- On the ground ----------

/** Lays a flat grid (2 m across, updatable) over the ground round `at`, out to `radius`, `lift` m over it. */
export function drape(mesh: Mesh, at: Vector3, radius: number, lift: number) {
  const pos = mesh.getVerticesData(VertexBuffer.PositionKind)!;
  for (let i = 0; i < pos.length; i += 3) pos[i + 1] = sampleGroundHeight(at.x + pos[i] * radius, at.z + pos[i + 2] * radius, at.y) + lift;
  mesh.updateVerticesData(VertexBuffer.PositionKind, pos);
  mesh.position.set(at.x, 0, at.z);
  mesh.scaling.set(radius, 1, radius);
}

// ---------- Painted ----------

export function canvas(scene: Scene, name: string, w: number, h: number, paint: (ctx: CanvasRenderingContext2D) => void): DynamicTexture {
  const tex = new DynamicTexture(name, { width: w, height: h }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, w, h);
  paint(ctx);
  tex.update();
  tex.hasAlpha = true;
  return tex;
}

// ---------- Particles by the handful ----------

/** A handful of particles asked for: how many, where each is born, how fast they're thrown out — or just how (`aim`); how big (× the system's own size). */
interface Puff {
  left: number;
  place: (out: Vector3) => void;
  speed: number;
  size: number;
  aim?: (out: Vector3) => void;
}

export interface Queued {
  ps: ParticleSystem;
  queue: Puff[];
}

/** Asks for `count` more particles of `s` (fewer on a phone; never more waiting than it can hold). */
export function ask(s: Queued, count: number, place: (out: Vector3) => void, speed: number, size = 1, aim?: (out: Vector3) => void) {
  const left = Math.round(count * QUALITY.particleScale + Math.random() * 0.99);
  if (left > 0 && s.queue.length < 60) s.queue.push({ left, place, speed, size, aim });
}

/** Each frame: whatever's been asked for, born. */
export function feed(s: Queued) {
  if (!s.queue.length) return;
  s.ps.manualEmitCount = s.queue.reduce((n, q) => n + q.left, 0);
  if (!s.ps.isStarted()) s.ps.start();
}

/** A particle system fed from a queue: each particle born where the next asked for wants it, thrown out every way (`up`: how much more up than down). */
export function queued(ps: ParticleSystem, up: number): Queued {
  const s: Queued = { ps, queue: [] };
  let q: Puff | undefined;
  ps.emitter = Vector3.Zero();
  ps.emitRate = 0;
  ps.manualEmitCount = 0;
  ps.minEmitPower = ps.maxEmitPower = 1;
  ps.startPositionFunction = (_m, pos) => {
    q = s.queue[0];
    if (!q) return void pos.set(0, -999, 0);
    q.place(pos);
    if (--q.left <= 0) s.queue.shift();
  };
  ps.startDirectionFunction = (_m, dir) => {
    // (Its size is decided after its way: each puff its own, though they're all one system's.)
    const size = (q?.size ?? 1) * (0.8 + Math.random() * 0.4);
    ps.minScaleX = ps.maxScaleX = ps.minScaleY = ps.maxScaleY = size;
    if (q?.aim) return q.aim(dir);
    const a = Math.random() * Math.PI * 2;
    const v = (q?.speed ?? 0) * (0.3 + 0.7 * Math.random());
    dir.set(Math.cos(a) * v, v * (Math.random() * (1 + up) - 0.3 + up * 0.4), Math.sin(a) * v);
  };
  return s;
}
