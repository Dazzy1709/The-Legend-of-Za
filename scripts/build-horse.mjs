// scripts/build-horse.mjs
// The horse (assets-src/vehicles/horse/mainHorse_animated.glb, rigged and animated by the scripts in rig-source/) made game-ready:
//
//  - two more gaits generated with the same biomechanics the rig's own clips were made with (rig-source/anim.py, ported here): a trot,
//    between the walk and the gallop, and a long, flat-out gallop for the sprint — so at every speed the hooves keep up with the ground
//    (the game moves the horse at each clip's own ground speed, × how fast it plays);
//  - smooth normals (the source has none: drawn faceted);
//  - simplified to about MAX_VERTICES, the colour map at TEXTURE_SIZE as KTX2, not metallic, meshopt-compressed.
//
// Run: npm run horse     (writes public/assets/vehicles/horse/horse.glb)

import { mkdirSync, statSync } from "node:fs";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, KHRTextureBasisu } from "@gltf-transform/extensions";
import { dedup, meshopt, prune, simplify, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import { encodeToKTX2 } from "ktx2-encoder";

const SRC = "assets-src/vehicles/horse/mainHorse_animated.glb";
const OUT_DIR = "public/assets/vehicles/horse";
const OUT = `${OUT_DIR}/horse.glb`;
const MAX_VERTICES = 16000;
const TEXTURE_SIZE = 1024;
/** Keys a second in the generated gaits: 60 — at 30 a planted leg swung through so much between two keys, flat out, that the blend between them carried the hoof down through the ground. (The rig's own frame rate, 30, for its cycles' lengths.) */
const FPS = 60;
const RIG_FPS = 30;

// ---------------------------------------------------------------- the skeleton (rig-source/skeleton.py)
const G = -0.846;
const J = {};
const joint = (name, parent, pos, end) => (J[name] = { parent, pos, end });
joint("root", null, [0, G, 0], [0, G, 0]);
joint("hips", "root", [0.3, 0.18, 0], [0.84, 0.24, 0]);
joint("spine", "hips", [0.3, 0.18, 0], [-0.05, 0.17, 0]);
joint("chest", "spine", [-0.05, 0.17, 0], [-0.4, 0.14, 0]);
joint("neck1", "chest", [-0.3, 0.3, 0], [-0.49, 0.47, 0]);
joint("neck2", "neck1", [-0.49, 0.47, 0], [-0.65, 0.61, 0]);
joint("head", "neck2", [-0.65, 0.61, 0], [-0.98, 0.42, 0]);
joint("tail1", "hips", [0.8, 0.33, 0], [0.9, 0.15, 0]);
joint("tail2", "tail1", [0.9, 0.15, 0], [0.91, -0.1, 0]);
joint("tail3", "tail2", [0.91, -0.1, 0], [0.92, -0.35, 0]);
joint("tail4", "tail3", [0.92, -0.35, 0], [0.9, -0.62, 0]);
const FRONT = {
  FL: { z: 0.12, sh: [-0.2, 0.36], el: [-0.21, -0.14], kn: [-0.23, -0.46], fe: [-0.235, -0.73], toe: [-0.275, G] },
  FR: { z: -0.13, sh: [-0.2, 0.36], el: [-0.19, -0.14], kn: [-0.135, -0.48], fe: [-0.11, -0.73], toe: [-0.15, G] },
};
for (const [s, L] of Object.entries(FRONT)) {
  const P = (k) => [L[k][0], L[k][1], L.z];
  joint(`${s}_shoulder`, "chest", P("sh"), P("el"));
  joint(`${s}_forearm`, `${s}_shoulder`, P("el"), P("kn"));
  joint(`${s}_cannon`, `${s}_forearm`, P("kn"), P("fe"));
  joint(`${s}_hoof`, `${s}_cannon`, P("fe"), P("toe"));
}
const HIND = {
  BL: { z: 0.13, hip: [0.62, 0.18], st: [0.58, -0.02], ho: [0.775, -0.37], fe: [0.785, -0.73], toe: [0.745, G] },
  BR: { z: -0.13, hip: [0.6, 0.18], st: [0.5, -0.02], ho: [0.665, -0.38], fe: [0.665, -0.73], toe: [0.6, G] },
};
for (const [s, L] of Object.entries(HIND)) {
  const P = (k) => [L[k][0], L[k][1], L.z];
  joint(`${s}_thigh`, "hips", P("hip"), P("st"));
  joint(`${s}_gaskin`, `${s}_thigh`, P("st"), P("ho"));
  joint(`${s}_cannon`, `${s}_gaskin`, P("ho"), P("fe"));
  joint(`${s}_hoof`, `${s}_cannon`, P("fe"), P("toe"));
}
const NAMES = Object.keys(J);

// ---------------------------------------------------------------- 2D leg geometry (rig-source/anim.py)
const rad = (deg) => (deg * Math.PI) / 180;
const dvec = (a) => [Math.sin(a), -Math.cos(a)];
const ang = (v) => Math.atan2(v[0], -v[1]);
const rot2 = (v, t) => [Math.cos(t) * v[0] - Math.sin(t) * v[1], Math.sin(t) * v[0] + Math.cos(t) * v[1]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const mul = (a, k) => [a[0] * k, a[1] * k];
const norm = (a) => Math.hypot(a[0], a[1]);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const P2 = (n) => [J[n].pos[0], J[n].pos[1]];

class Leg {
  constructor(s) {
    this.s = s;
    this.front = s[0] === "F";
    this.names = this.front ? [`${s}_shoulder`, `${s}_forearm`, `${s}_cannon`, `${s}_hoof`] : [`${s}_thigh`, `${s}_gaskin`, `${s}_cannon`, `${s}_hoof`];
    const pts = [...this.names.map(P2), [J[this.names[3]].end[0], J[this.names[3]].end[1]]];
    this.L = [0, 1, 2, 3].map((i) => norm(sub(pts[i + 1], pts[i])));
    this.abind = [0, 1, 2, 3].map((i) => ang(sub(pts[i + 1], pts[i])));
    this.pivot0 = pts[0];
    this.parent = this.front ? "chest" : "hips";
    this.toe0 = pts[4];
    if (!this.front) {
      this.srel0 = this.abind[1] - this.abind[0];
      this.hrel0 = this.abind[2] - this.abind[1];
    }
  }
  solveFront(S, F, k) {
    const [l1, l2, l3] = this.L;
    const L2 = Math.sqrt(l2 * l2 + l3 * l3 + 2 * l2 * l3 * Math.cos(k));
    const dl = Math.atan2(l3 * Math.sin(k), l2 + l3 * Math.cos(k));
    const v = sub(F, S);
    const D = norm(v);
    const Dc = clamp(D, Math.abs(l1 - L2) + 1e-4, l1 + L2 - 1e-4);
    const al = Math.acos(clamp((l1 * l1 + Dc * Dc - L2 * L2) / (2 * l1 * Dc), -1, 1));
    const aSh = ang(v) + al;
    const E = add(S, mul(dvec(aSh), l1));
    const aV = D > Math.abs(l1 - L2) ? ang(sub(F, E)) : aSh;
    const aFa = aV - dl;
    return [[aSh, aFa, aFa + k], D - Dc];
  }
  hindVec(f) {
    const [l1, l2, l3] = this.L;
    const sr = this.srel0 + f;
    const hr = this.hrel0 - f;
    return add(add(mul(dvec(0), l1), mul(dvec(sr), l2)), mul(dvec(sr + hr), l3));
  }
  hindLen(f) {
    return norm(this.hindVec(f));
  }
  solveHind(H, F) {
    const v = sub(F, H);
    const D = norm(v);
    let lo = rad(-28);
    let hi = rad(115);
    const Dc = clamp(D, this.hindLen(hi), this.hindLen(lo));
    for (let i = 0; i < 40; i++) {
      const m = 0.5 * (lo + hi);
      if (this.hindLen(m) > Dc) lo = m;
      else hi = m;
    }
    const f = 0.5 * (lo + hi);
    const aTh = ang(v) - ang(this.hindVec(f));
    const aGa = aTh + this.srel0 + f;
    return [[aTh, aGa, aGa + this.hrel0 - f], D - Dc];
  }
  maxReach(k = 0) {
    if (this.front) {
      const [l1, l2, l3] = this.L;
      return l1 + Math.sqrt(l2 * l2 + l3 * l3 + 2 * l2 * l3 * Math.cos(k));
    }
    return this.hindLen(rad(-28));
  }
}
const LEGS = Object.fromEntries(["FL", "FR", "BL", "BR"].map((s) => [s, new Leg(s)]));
const NEUTRAL_X = { F: (LEGS.FL.toe0[0] + LEGS.FR.toe0[0]) / 2 - 0.02, B: (LEGS.BL.toe0[0] + LEGS.BR.toe0[0]) / 2 };
const PASTERN0 = { F: (LEGS.FL.abind[3] + LEGS.FR.abind[3]) / 2, B: (LEGS.BL.abind[3] + LEGS.BR.abind[3]) / 2 };

function bodyFrames(y, thH, thS, thC) {
  const root = [0, G + y];
  const hips = add(root, sub(P2("hips"), [0, G]));
  const aS = thH + thS;
  const chest = add(hips, rot2(sub(P2("chest"), P2("spine")), aS));
  return { hips: [hips, thH], chest: [chest, aS + thC] };
}
function pivotWorld(leg, frames) {
  const [o, a] = frames[leg.parent];
  return [add(o, rot2(sub(leg.pivot0, P2(leg.parent)), a)), a];
}
function legPose(leg, frames, toe, aPa, k) {
  const [piv, phi] = pivotWorld(leg, frames);
  const F = sub(toe, mul(dvec(aPa), leg.L[3]));
  const [a3, err] = leg.front ? leg.solveFront(piv, F, k) : leg.solveHind(piv, F);
  const a = [...a3, aPa];
  const loc = [a[0] - phi - leg.abind[0]];
  for (let i = 1; i < 4; i++) loc.push(a[i] - a[i - 1] - (leg.abind[i] - leg.abind[i - 1]));
  return [loc, err];
}
function reachOk(leg, frames, toe, aPa, k) {
  const [piv] = pivotWorld(leg, frames);
  const F = sub(toe, mul(dvec(aPa), leg.L[3]));
  return norm(sub(F, piv)) <= leg.maxReach(k) - 0.004;
}

// ---------------------------------------------------------------- quaternions (x, y, z, w)
const quatZ = (t) => [0, 0, Math.sin(t / 2), Math.cos(t / 2)];
const quatMul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const quatEuler = (z = 0, y = 0, x = 0) => quatMul(quatMul([0, Math.sin(y / 2), 0, Math.cos(y / 2)], quatZ(z)), [Math.sin(x / 2), 0, 0, Math.cos(x / 2)]);
const smooth = (u) => {
  const c = clamp(u, 0, 1);
  return c * c * (3 - 2 * c);
};
const wrap = (p) => ((p % 1) + 1) % 1;
function circBlur(a, r) {
  const k = [];
  for (let i = -3 * r; i <= 3 * r; i++) k.push(Math.exp(-0.5 * (i / r) ** 2));
  const sum = k.reduce((s, v) => s + v, 0);
  const pad = [...a.slice(-3 * r), ...a, ...a.slice(0, 3 * r)];
  return a.map((_, i) => k.reduce((s, kv, j) => s + (kv / sum) * pad[i + j], 0));
}
function tailWave(t, period, base, swingZ, swingY, baseLag) {
  const w = (2 * Math.PI) / period;
  const out = {};
  for (let i = 0; i < 4; i++) {
    const lag = i * baseLag * period;
    out[`tail${i + 1}`] = [base[i] + swingZ * [0.3, 0.6, 0.85, 1][i] * Math.sin(w * (t - lag)), swingY * [0.3, 0.6, 0.9, 1][i] * Math.sin(w * (t - lag) + 0.6)];
  }
  return out;
}

/** One gait cycle (rig-source/anim.py's gait): offsets/duty per leg are the phase of its touchdown and its share of the cycle on the ground. */
function gait(name, o) {
  const { period, stride, offsets, duty, liftH, kneeMax, fetlockFlex, breakover, body, tail, rootBase = 0, reachFwd = null, stanceDip, breakLift, fps = FPS } = o;
  const T = Math.round(period * fps);
  const times = Array.from({ length: T + 1 }, (_, i) => i / fps);
  // (The body's dips smoothed over the same time whatever the key rate: the rig's two frames either way at 30 a second.)
  const span = Math.round((2 * fps) / RIG_FPS);
  const N = T + 1;
  const v = stride / period;
  const th = Object.fromEntries(["hips", "spine", "chest", "neck1", "neck2", "head", "y"].map((k) => [k, times.map((t) => body[k](t / period))]));
  const roll = times.map((t) => (body.roll ? body.roll(t / period) : 0));
  const legTarget = (s, p) => {
    const fb = s[0];
    const ph = wrap(p - offsets[s]);
    const D = duty[s];
    const sweep = v * D * period;
    const xTd = NEUTRAL_X[fb] - sweep / 2 - (reachFwd ? reachFwd[fb] : 0);
    const xLo = xTd + sweep;
    const a0 = PASTERN0[fb];
    if (ph < D) {
      const u = ph / D;
      const bo = breakover > 0 ? smooth((u - (1 - breakover)) / breakover) : 0;
      return { stance: true, toe: [xTd + sweep * u, G], aPa: a0 - rad(stanceDip) * Math.sin(Math.PI * u) * (1 - bo) + rad(breakLift) * bo, k: 0 };
    }
    const s_ = (ph - D) / (1 - D);
    const aLo = a0 + rad(breakLift);
    const x = xLo + (xTd - xLo) * smooth(s_ ** 0.9);
    const h = liftH[fb] * Math.sin(Math.PI * clamp(s_, 0, 1) ** (fb === "F" ? 0.75 : 0.9));
    const flex = Math.sin(Math.PI * s_ ** 0.8);
    const aPa = (aLo * (1 - smooth(s_ / 0.3)) + (a0 + fetlockFlex[fb]) * smooth(s_ / 0.3)) * (1 - smooth((s_ - 0.55) / 0.45)) + (a0 - rad(10)) * smooth((s_ - 0.55) / 0.45);
    return { stance: false, toe: [x, G + h], aPa, k: fb === "F" ? kneeMax * flex : 0 };
  };
  const targets = times.map((t) => Object.fromEntries(Object.keys(LEGS).map((s) => [s, legTarget(s, t / period)])));
  // The body as high as it wants to be — or lower, where a planted hoof couldn't reach the ground from there.
  const ys = new Array(N).fill(0);
  for (let i = 0; i < N; i++) {
    const ok = (y) => {
      const fr = bodyFrames(y, th.hips[i], th.spine[i], th.chest[i]);
      return Object.entries(targets[i]).every(([s, tg]) => !tg.stance || reachOk(LEGS[s], fr, tg.toe, tg.aPa, tg.k));
    };
    let lo = -0.5;
    let hi = rootBase + th.y[i];
    if (ok(hi)) {
      ys[i] = hi;
      continue;
    }
    for (let k = 0; k < 30; k++) {
      const m = 0.5 * (lo + hi);
      if (ok(m)) lo = m;
      else hi = m;
    }
    ys[i] = lo;
  }
  const des = th.y.map((y) => rootBase + y);
  const deficit = des.map((d, i) => d - ys[i]);
  const dil = deficit.map((_, i) => Math.max(...Array.from({ length: 2 * span + 1 }, (_, k) => k - span).map((j) => deficit[(((i + j) % (N - 1)) + (N - 1)) % (N - 1)])));
  const sm = circBlur(dil.slice(0, -1), span);
  const y = des.map((d, i) => d - (i < N - 1 ? sm[i] : sm[0]));
  const rot = Object.fromEntries(NAMES.map((n) => [n, times.map(() => [0, 0, 0, 1])]));
  const trans = times.map(() => [0, 0, 0]);
  let maxErr = 0;
  times.forEach((t, i) => {
    const fr = bodyFrames(y[i], th.hips[i], th.spine[i], th.chest[i]);
    for (const [s, tg] of Object.entries(targets[i])) {
      const [loc, err] = legPose(LEGS[s], fr, tg.toe, tg.aPa, tg.k);
      if (tg.stance) maxErr = Math.max(maxErr, err);
      LEGS[s].names.forEach((n, j) => (rot[n][i] = quatZ(loc[j])));
    }
    trans[i][1] = y[i];
    rot.hips[i] = quatEuler(th.hips[i], 0, roll[i]);
    rot.spine[i] = quatZ(th.spine[i]);
    rot.chest[i] = quatZ(th.chest[i]);
    rot.neck1[i] = quatZ(th.neck1[i]);
    rot.neck2[i] = quatZ(th.neck2[i]);
    rot.head[i] = quatZ(th.head[i]);
    for (const [n, [z, yy]] of Object.entries(tail(t))) rot[n][i] = quatEuler(z, yy);
  });
  console.log(`${name}: ${period.toFixed(3)} s, ${v.toFixed(2)} units/s, stance reach error ${(maxErr * 100).toFixed(1)} cm, body dip ${Math.max(...deficit).toFixed(3)}, body rises and falls ${(Math.max(...y) - Math.min(...y)).toFixed(3)}`);
  return { name, times, rot, trans };
}

const sin = Math.sin;
const PI = Math.PI;
/**
 * The walk again (the rig's own: four beats, left hind, left fore, right hind, right fore) with a longer, freer step — it walks a little
 * quicker at the same easy pace — and a cycle a whole number of frames long, so it loops without a hitch (the rig's was 34 frames for a
 * 1.15 s cycle: a stumble every stride).
 */
const walk = () => {
  const period = 30 / RIG_FPS;
  return gait("walk", {
    period,
    stride: 1.42,
    offsets: { BL: 0, FL: 0.25, BR: 0.5, FR: 0.75 },
    duty: { FL: 0.62, FR: 0.62, BL: 0.64, BR: 0.64 },
    liftH: { F: 0.12, B: 0.13 },
    kneeMax: rad(62),
    fetlockFlex: { F: rad(48), B: rad(56) },
    breakover: 0.15,
    stanceDip: 3,
    breakLift: 38,
    // (Calm: a gentle nod and sway — 2026-11-29, the user: riding at a walk shook too much. Carried a little lower, so the long step
    // doesn't drop the body each time the legs are furthest apart.)
    rootBase: -0.045,
    body: {
      hips: (p) => rad(0.5) * sin(4 * PI * (p - 0.1)),
      spine: () => 0,
      chest: () => 0,
      neck1: (p) => rad(3) + rad(2.5) * sin(4 * PI * (p - 0.2)),
      neck2: (p) => rad(1) * sin(4 * PI * (p - 0.27)),
      head: (p) => -rad(1.3) * sin(4 * PI * (p - 0.2)),
      y: () => 0,
      roll: (p) => rad(0.7) * sin(2 * PI * (p - 0.1)),
    },
    tail: (t) => tailWave(t, period, [rad(1.5), 0, 0, 0], rad(1), rad(2.5), 0.1),
  });
};
/** The gallop (the rig's run, right lead) with more to its legs: a longer reach out in front and behind, knees and hocks lifted higher. */
const run = () => {
  const period = 15 / RIG_FPS;
  return gait("run", {
    period,
    stride: 3.7,
    offsets: { BL: 0, BR: 0.1, FL: 0.32, FR: 0.42 },
    // (The hind legs working as hard as the front: reaching far forward under the belly, the hock folded high in the swing.)
    duty: { BL: 0.24, BR: 0.24, FL: 0.25, FR: 0.28 },
    liftH: { F: 0.42, B: 0.44 },
    kneeMax: rad(115),
    fetlockFlex: { F: rad(66), B: rad(58) },
    breakover: 0.2,
    reachFwd: { F: 0.13, B: 0.21 },
    rootBase: -0.035,
    stanceDip: 5, // (the hoof kept flat on the ground through its stance: tipped further, its heel went into the ground)
    breakLift: 60,
    body: {
      hips: (p) => rad(5) * sin(2 * PI * (p - 0.3)),
      spine: (p) => rad(3.5) * sin(2 * PI * (p - 0.85)),
      chest: () => 0,
      neck1: (p) => rad(10) + rad(11) * sin(2 * PI * (p - 0.45)),
      neck2: (p) => rad(3) * sin(2 * PI * (p - 0.52)),
      head: (p) => -rad(6) - rad(5) * sin(2 * PI * (p - 0.45)),
      y: (p) => 0.055 * sin(2 * PI * (p - 0.61)),
      roll: (p) => rad(2) * sin(2 * PI * (p - 0.2)),
    },
    tail: (t) => tailWave(t, period, [rad(5), rad(1.5), rad(0.5), 0], rad(2.5), rad(1.5), 0.16),
  });
};
/** Two-beat diagonal trot: each fore with the opposite hind, a short float between. */
const trot = () => {
  const period = 21 / RIG_FPS;
  return gait("trot", {
    period,
    stride: 2.0,
    offsets: { FL: 0, BR: 0.02, FR: 0.5, BL: 0.52 },
    duty: { FL: 0.42, FR: 0.42, BL: 0.43, BR: 0.43 },
    liftH: { F: 0.17, B: 0.17 },
    kneeMax: rad(92),
    fetlockFlex: { F: rad(50), B: rad(56) },
    breakover: 0.15,
    stanceDip: 5, // (the hoof kept flat on the ground through its stance: tipped further, its heel went into the ground)
    breakLift: 38,
    body: {
      hips: (p) => rad(1.2) * sin(4 * PI * (p - 0.05)),
      spine: () => 0,
      chest: () => 0,
      neck1: (p) => rad(5) + rad(2) * sin(4 * PI * (p - 0.1)),
      neck2: (p) => rad(1) * sin(4 * PI * (p - 0.15)),
      head: (p) => -rad(1.5) * sin(4 * PI * (p - 0.1)),
      y: (p) => 0.025 * sin(4 * PI * (p - 0.15)),
      roll: (p) => rad(1) * sin(2 * PI * p),
    },
    tail: (t) => tailWave(t, period, [rad(3), rad(1), 0, 0], rad(2), rad(2), 0.12),
  });
};
/** Flat out: the transverse gallop of the rig's own run (right lead) with a longer reach, less time on the ground and the head stretched forward. */
const sprint = () => {
  const period = 14 / RIG_FPS;
  return gait("sprint", {
    period,
    stride: 4.8,
    offsets: { BL: 0, BR: 0.09, FL: 0.3, FR: 0.4 },
    duty: { BL: 0.2, BR: 0.2, FL: 0.22, FR: 0.25 },
    liftH: { F: 0.45, B: 0.46 },
    kneeMax: rad(118),
    fetlockFlex: { F: rad(68), B: rad(60) },
    breakover: 0.2,
    reachFwd: { F: 0.16, B: 0.25 },
    rootBase: -0.05,
    stanceDip: 5, // (the hoof kept flat on the ground through its stance: tipped further, its heel went into the ground)
    breakLift: 60,
    body: {
      hips: (p) => rad(5.5) * sin(2 * PI * (p - 0.3)),
      spine: (p) => rad(4) * sin(2 * PI * (p - 0.85)),
      chest: () => 0,
      neck1: (p) => rad(13) + rad(10) * sin(2 * PI * (p - 0.45)),
      neck2: (p) => rad(3) * sin(2 * PI * (p - 0.52)),
      head: (p) => -rad(7) - rad(5) * sin(2 * PI * (p - 0.45)),
      y: (p) => 0.06 * sin(2 * PI * (p - 0.61)),
      roll: (p) => rad(2) * sin(2 * PI * (p - 0.2)),
    },
    tail: (t) => tailWave(t, period, [rad(9), rad(2.5), rad(1), 0], rad(3), rad(1.5), 0.16),
  });
};

// ---------------------------------------------------------------- the build
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
const doc = await io.read(SRC);
const root = doc.getRoot();
const buffer = root.listBuffers()[0];
const nodeByName = new Map(root.listNodes().map((n) => [n.getName(), n]));
for (const n of NAMES) if (!nodeByName.has(n)) throw new Error(`no joint ${n} in ${SRC}`);

// (CHECK=1: the rig's own gallop made again here and set against the one in the file — the port's test.)
if (process.env.CHECK) {
  const period = 0.5;
  const run = gait("run", {
    fps: RIG_FPS, period, stride: 3.2, offsets: { BL: 0, BR: 0.1, FL: 0.32, FR: 0.42 }, duty: { BL: 0.24, BR: 0.24, FL: 0.26, FR: 0.3 }, liftH: { F: 0.36, B: 0.28 }, kneeMax: rad(105),
    fetlockFlex: { F: rad(62), B: rad(35) }, breakover: 0.2, reachFwd: { F: 0.08, B: 0.14 }, rootBase: -0.03, stanceDip: 14, breakLift: 60,
    body: { hips: (p) => rad(4.5) * sin(2 * PI * (p - 0.3)), spine: (p) => rad(3) * sin(2 * PI * (p - 0.85)), chest: () => 0, neck1: (p) => rad(9) + rad(10) * sin(2 * PI * (p - 0.45)),
      neck2: (p) => rad(3) * sin(2 * PI * (p - 0.52)), head: (p) => -rad(6) - rad(5) * sin(2 * PI * (p - 0.45)), y: (p) => 0.05 * sin(2 * PI * (p - 0.61)), roll: (p) => rad(2) * sin(2 * PI * (p - 0.2)) },
    tail: (t) => tailWave(t, period, [rad(5), rad(1.5), rad(0.5), 0], rad(2.5), rad(1.5), 0.16),
  });
  const ref = root.listAnimations().find((a) => a.getName() === "run");
  let worst = 0;
  for (const ch of ref.listChannels()) {
    const n = ch.getTargetNode().getName();
    const out = ch.getSampler().getOutput().getArray();
    const mine = ch.getTargetPath() === "rotation" ? run.rot[n].flat() : run.trans.map(([x, y, z]) => [x, G + y, z]).flat();
    for (let i = 0; i < out.length; i++) worst = Math.max(worst, Math.abs(Math.abs(out[i]) - Math.abs(mine[i])));
  }
  console.log("port check, worst difference against the file's gallop:", worst.toFixed(5));
  process.exit(0);
}

// (The rig's own walk and gallop make way for the ones above.)
for (const a of root.listAnimations()) if (a.getName() === "walk" || a.getName() === "run") a.dispose();
for (const clip of [walk(), run(), trot(), sprint()]) {
  const anim = doc.createAnimation(clip.name);
  const input = doc.createAccessor().setType("SCALAR").setArray(new Float32Array(clip.times)).setBuffer(buffer);
  const channel = (node, path, values, type) => {
    const sampler = doc.createAnimationSampler().setInput(input).setOutput(doc.createAccessor().setType(type).setArray(new Float32Array(values.flat())).setBuffer(buffer)).setInterpolation("LINEAR");
    anim.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(path).setSampler(sampler));
  };
  for (const n of NAMES) channel(nodeByName.get(n), "rotation", clip.rot[n], "VEC4");
  // (The root's rest place under the model, plus the body's rise and fall.)
  channel(nodeByName.get("root"), "translation", clip.trans.map(([x, y, z]) => [x, G + y, z]), "VEC3");
}

// Not metal: a coat. (The AI tail is an open shell of hair cards — both sides drawn.)
for (const mat of root.listMaterials()) mat.setMetallicFactor(0).setRoughnessFactor(0.82).setDoubleSided(true);

await doc.transform(dedup(), weld());
const vertices = () => root.listMeshes().reduce((n, m) => n + m.listPrimitives().reduce((k, p) => k + p.getAttribute("POSITION").getCount(), 0), 0);
const was = vertices();
if (was > MAX_VERTICES) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: MAX_VERTICES / was, error: 0.003, lockBorder: false }));
console.log(`vertices ${was} -> ${vertices()}`);

// Smooth normals, shared across the texture's seams (by position), so no seam shows as a crease.
for (const prim of root.listMeshes().flatMap((m) => m.listPrimitives())) {
  const pos = prim.getAttribute("POSITION").getArray();
  const idx = prim.getIndices()?.getArray();
  const n = pos.length / 3;
  const key = (i) => `${Math.round(pos[i * 3] * 2e4)},${Math.round(pos[i * 3 + 1] * 2e4)},${Math.round(pos[i * 3 + 2] * 2e4)}`;
  const groupOf = new Map();
  const group = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const k = key(i);
    if (!groupOf.has(k)) groupOf.set(k, groupOf.size);
    group[i] = groupOf.get(k);
  }
  const acc = new Float32Array(groupOf.size * 3);
  const tri = idx ?? Uint32Array.from({ length: n }, (_, i) => i);
  for (let t = 0; t < tri.length; t += 3) {
    const [a, b, c] = [tri[t], tri[t + 1], tri[t + 2]];
    const ux = pos[b * 3] - pos[a * 3], uy = pos[b * 3 + 1] - pos[a * 3 + 1], uz = pos[b * 3 + 2] - pos[a * 3 + 2];
    const vx = pos[c * 3] - pos[a * 3], vy = pos[c * 3 + 1] - pos[a * 3 + 1], vz = pos[c * 3 + 2] - pos[a * 3 + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; // (area-weighted)
    for (const v of [a, b, c]) {
      acc[group[v] * 3] += nx;
      acc[group[v] * 3 + 1] += ny;
      acc[group[v] * 3 + 2] += nz;
    }
  }
  const normals = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const g = group[i];
    const l = Math.hypot(acc[g * 3], acc[g * 3 + 1], acc[g * 3 + 2]) || 1;
    normals[i * 3] = acc[g * 3] / l;
    normals[i * 3 + 1] = acc[g * 3 + 1] / l;
    normals[i * 3 + 2] = acc[g * 3 + 2] / l;
  }
  prim.setAttribute("NORMAL", doc.createAccessor().setType("VEC3").setArray(normals).setBuffer(buffer));
}

const decode = async (buf) => {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data };
};
doc.createExtension(KHRTextureBasisu).setRequired(true);
for (const texture of root.listTextures()) {
  const png = await sharp(Buffer.from(texture.getImage())).resize(TEXTURE_SIZE, TEXTURE_SIZE, { fit: "inside" }).png().toBuffer();
  const ktx = await encodeToKTX2(new Uint8Array(png), { imageDecoder: decode, generateMipmap: true, isYFlip: false, isKTX2File: true, isUASTC: false, isInputSRGB: true, isPerceptual: true, isSetKTX2SRGBTransferFunc: true, qualityLevel: 255, compressionLevel: 3 });
  texture.setImage(new Uint8Array(ktx)).setMimeType("image/ktx2");
}
await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
mkdirSync(OUT_DIR, { recursive: true });
await io.write(OUT, doc);
console.log(`${OUT}: ${(statSync(OUT).size / 1048576).toFixed(2)} MB, clips ${root.listAnimations().map((a) => a.getName()).join(", ")}`);
