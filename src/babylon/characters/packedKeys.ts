// src/babylon/characters/packedKeys.ts
// A clip's keyframes packed small (2026-12-22). Babylon keeps each key as an object holding another object (a quaternion's four numbers cost
// ~150 bytes); every look holds every clip it plays, so on a phone they were tens of megabytes. Here a clip's keys are plain numbers in one
// array — a turn in 8 bytes, a place in 12 — read by the same rules Babylon reads its own by, and drawn the same to a ten-thousandth.

import { Animation, type AnimationGroup, Quaternion, Vector3 } from "@babylonjs/core";

interface PlayState {
  key: number;
  repeatCount: number;
  loopMode?: number;
  highLimitValue?: unknown;
}
interface Inner {
  _keys: { frame: number; value: unknown }[];
  _interpolate(frame: number, state: PlayState, searchClosestKeyOnly?: boolean): unknown;
}

const from = new Quaternion();
const to = new Quaternion();

/** Which key `frame` comes after, looked for from where it was last (as Babylon does): −1 before the first. */
function keyAt(frames: Float32Array, frame: number, from: number) {
  let k = Math.min(from, frames.length - 1);
  while (k >= 0 && frame < frames[k]) k--;
  while (k + 1 < frames.length && frame >= frames[k + 1]) k++;
  return k;
}

/** Each packed clip's keys as Babylon has them, made anew when asked for. */
const unpack = new WeakMap<Animation, () => { frame: number; value: unknown }[]>();

/** Runs `fn` with a packed clip's keys all there to be read (to copy it onto another skeleton), then has them packed again. */
export function withKeys<T>(group: AnimationGroup, fn: () => T): T {
  const packed: { inner: Inner; ends: Inner["_keys"] }[] = [];
  for (const { animation } of group.targetedAnimations) {
    const keys = unpack.get(animation);
    if (!keys) continue;
    const inner = animation as unknown as Inner;
    packed.push({ inner, ends: inner._keys });
    inner._keys = keys();
  }
  try {
    return fn();
  } finally {
    for (const { inner, ends } of packed) inner._keys = ends;
  }
}

/** Packs a finished clip (nothing changes its keys after this: only its first and last are left to be read — but see withKeys). */
export function packKeys(group: AnimationGroup) {
  let shared: Float32Array | null = null; // (a clip's bones are nearly all keyed at the same frames: one list between them)
  for (const { animation } of group.targetedAnimations) {
    const inner = animation as unknown as Inner;
    const keys = inner._keys;
    const turn = animation.dataType === Animation.ANIMATIONTYPE_QUATERNION;
    if (keys.length < 3 || (!turn && animation.dataType !== Animation.ANIMATIONTYPE_VECTOR3) || animation.getEasingFunction()) continue;
    if (keys.some((k) => { const e = k as { inTangent?: unknown; outTangent?: unknown; interpolation?: unknown }; return e.inTangent !== undefined || e.outTangent !== undefined || e.interpolation; })) continue;
    const mode = animation.loopMode;
    if (mode === Animation.ANIMATIONLOOPMODE_RELATIVE || mode === Animation.ANIMATIONLOOPMODE_RELATIVE_FROM_CURRENT) continue;
    // (Babylon puts a key at frame 0 before a clip that starts later — done here, as it can't be once they're packed.)
    const all = keys[0].frame !== 0 ? [{ frame: 0, value: keys[0].value }, ...keys] : keys;
    const n = all.length;
    let frames: Float32Array;
    if (shared && shared.length === n && all.every((k, i) => Math.abs(k.frame - shared![i]) < 1e-3)) frames = shared;
    else shared = frames = Float32Array.from(all, (k) => k.frame);
    const first = all[0];
    const last = all[n - 1];
    if (turn) {
      const v = new Int16Array(n * 4);
      all.forEach((k, i) => {
        const q = k.value as Quaternion;
        const s = 32767 / Math.max(1e-6, Math.hypot(q.x, q.y, q.z, q.w));
        v[i * 4] = Math.round(q.x * s);
        v[i * 4 + 1] = Math.round(q.y * s);
        v[i * 4 + 2] = Math.round(q.z * s);
        v[i * 4 + 3] = Math.round(q.w * s);
      });
      const read = (i: number, out: Quaternion) => out.set(v[i * 4] / 32767, v[i * 4 + 1] / 32767, v[i * 4 + 2] / 32767, v[i * 4 + 3] / 32767);
      unpack.set(animation, () => Array.from(frames, (frame, i) => ({ frame, value: read(i, new Quaternion()) })));
      inner._interpolate = (frame, state) => {
        if (state.loopMode === Animation.ANIMATIONLOOPMODE_CONSTANT && state.repeatCount > 0) return (state.highLimitValue as Quaternion).clone();
        const k = (state.key = keyAt(frames, frame, state.key));
        if (k < 0) return read(0, new Quaternion());
        if (k + 1 >= n) return read(n - 1, new Quaternion());
        return Quaternion.Slerp(read(k, from), read(k + 1, to), (frame - frames[k]) / (frames[k + 1] - frames[k]));
      };
    } else {
      const v = new Float32Array(n * 3);
      all.forEach((k, i) => (k.value as Vector3).toArray(v, i * 3));
      unpack.set(animation, () => Array.from(frames, (frame, i) => ({ frame, value: Vector3.FromArray(v, i * 3) })));
      inner._interpolate = (frame, state) => {
        if (state.loopMode === Animation.ANIMATIONLOOPMODE_CONSTANT && state.repeatCount > 0) return (state.highLimitValue as Vector3).clone();
        const k = (state.key = keyAt(frames, frame, state.key));
        if (k < 0 || k + 1 >= n) return Vector3.FromArray(v, (k < 0 ? 0 : n - 1) * 3);
        const t = (frame - frames[k]) / (frames[k + 1] - frames[k]);
        const a = k * 3;
        return new Vector3(v[a] + (v[a + 3] - v[a]) * t, v[a + 1] + (v[a + 4] - v[a + 1]) * t, v[a + 2] + (v[a + 5] - v[a + 2]) * t);
      };
    }
    inner._keys = [
      { frame: first.frame, value: (first.value as Vector3).clone() },
      { frame: last.frame, value: (last.value as Vector3).clone() },
    ];
  }
}
