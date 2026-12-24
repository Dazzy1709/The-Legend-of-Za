// scripts/prepare-rigs.mjs
// Readies the user's non-Mixamo characters for build-characters — each comes out with the one skeleton the animation library plays on:
//
//  - plug.glb (Sketchfab, five skins of its own bones: joint_Pelvis_01…) and ogBobbyJohnson.glb (Unreal's mannequin: pelvis, spine_01…):
//    their bones named as Mixamo's, the helpers (twists, IK, the jaw, the brows) folded into the bone they hang off;
//  - lamousse.glb (no skeleton at all): one made for it, at the body's measured joints, each vertex weighted to the bones nearest it
//    (arms and legs only on their own side; what's slung on the back — the sword — stays with the back);
//  - every one stood in Mixamo's T-pose. They come in A-poses, and the clips carry each bone's turn from its rest: left in A-pose, every
//    arm would hang 45° lower than its clip means (through the body).
//
// What's written has the bones as plain offsets under Mixamo's own armature (see MIXAMO_ARMATURE), so normalizeRig leaves them be.
// Run: node scripts/prepare-rigs.mjs <folder with the downloads> <out folder>
//      then: npm run characters -- <out>/plug.glb plug <out>/ogBobbyJohnson.glb ogbobbyjohnson <out>/lamousse.glb lamousse

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { MathUtils, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { prune } from "@gltf-transform/functions";
import { MeshoptDecoder } from "meshoptimizer";

const [from, out] = process.argv.slice(2);
if (!from || !out) {
  console.error("usage: node scripts/prepare-rigs.mjs <downloads folder> <out folder>");
  process.exit(1);
}
mkdirSync(out, { recursive: true });
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });

/** Each one: its height (m), and — a model taller than its body (the spear on his back) — where the body's top is, in the model's units. */
const MODELS = {
  plug: { height: 1.82, names: plugName },
  ogBobbyJohnson: { height: 1.86, bodyTop: 2.06, names: unrealName },
  lamousse: { height: 1.8 },
};

const SIDE = { LT: "Left", RT: "Right", l: "Left", r: "Right" };
const mixamo = (name) => `mixamorig:${name}`;

/** plug.glb's bones → Mixamo's (its fingers' first bone, in the palm, stays with the hand). */
function plugName(raw) {
  const name = raw
    .replace(/^joint_/, "")
    .replace(/_\d+$/, "")
    .replace(/_01$/, "");
  const fixed = { Pelvis: "Hips", TorsoA: "Spine", TorsoB: "Spine1", TorsoC: "Spine2", NeckA: "Neck", Head: "Head" }[name];
  if (fixed) return mixamo(fixed);
  const limb = /^(Clavicle|Shoulder|Elbow|Hand|Hip|Knee|Foot|Toe)(LT|RT)$/.exec(name);
  if (limb) return mixamo(SIDE[limb[2]] + { Clavicle: "Shoulder", Shoulder: "Arm", Elbow: "ForeArm", Hand: "Hand", Hip: "UpLeg", Knee: "Leg", Foot: "Foot", Toe: "ToeBase" }[limb[1]]);
  const digit = /^(Thumb|Index|Finger|Ring|Pinky)([A-D])(LT|RT)$/.exec(name);
  if (!digit) return null;
  const [, part, letter, side] = digit;
  const n = part === "Thumb" ? "ABC".indexOf(letter) + 1 : "BCD".indexOf(letter) + 1;
  return n > 0 ? mixamo(`${SIDE[side]}Hand${part === "Finger" ? "Middle" : part}${n}`) : null;
}

/** Unreal's mannequin → Mixamo's. */
function unrealName(raw) {
  const name = raw.replace(/_\d+$/, "");
  const fixed = { pelvis: "Hips", spine_01: "Spine", spine_02: "Spine1", spine_03: "Spine2", neck_01: "Neck", head: "Head" }[name];
  if (fixed) return mixamo(fixed);
  const limb = /^(clavicle|upperarm|lowerarm|hand|thigh|calf|foot|ball)_([lr])$/.exec(name);
  if (limb) return mixamo(SIDE[limb[2]] + { clavicle: "Shoulder", upperarm: "Arm", lowerarm: "ForeArm", hand: "Hand", thigh: "UpLeg", calf: "Leg", foot: "Foot", ball: "ToeBase" }[limb[1]]);
  const digit = /^(thumb|index|middle|ring|pinky)_0(\d)_([lr])$/.exec(name);
  if (!digit) return null;
  return mixamo(`${SIDE[digit[3]]}Hand${digit[1][0].toUpperCase()}${digit[1].slice(1)}${digit[2]}`);
}

// ---- 4×4 matrices (column-major, as glTF's) ----
const mul = (a, b) => {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
};
const point = (m, v) => [0, 1, 2].map((r) => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r]);
const direction = (m, v) => [0, 1, 2].map((r) => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2]);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const norm = (a) => {
  const l = Math.hypot(...a) || 1;
  return a.map((v) => v / l);
};

/** Mixamo's own armature: its bones in centimetres, the whole turned up from Z-up (X +90°) and scaled to metres (as build-characters'). */
const MIXAMO_ARMATURE = MathUtils.compose([0, 0, 0], [Math.SQRT1_2, 0, 0, Math.SQRT1_2], [0.01, 0.01, 0.01], new Array(16).fill(0));

function invert(m) {
  // Gauss-Jordan on a row-major copy.
  const a = [0, 1, 2, 3].map((r) => [0, 1, 2, 3].map((c) => m[c * 4 + r]).concat([0, 1, 2, 3].map((c) => (c === r ? 1 : 0))));
  for (let c = 0; c < 4; c++) {
    let p = c;
    for (let r = c + 1; r < 4; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    [a[c], a[p]] = [a[p], a[c]];
    const d = a[c][c];
    for (let k = 0; k < 8; k++) a[c][k] /= d;
    for (let r = 0; r < 4; r++) if (r !== c) for (let k = 0, f = a[r][c]; k < 8; k++) a[r][k] -= f * a[c][k];
  }
  const out = new Array(16);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) out[c * 4 + r] = a[r][c + 4];
  return out;
}

/** How a real Mixamo rig (the seller's, in its T-pose) has each bone turned in the world. */
const MIXAMO_TURNS = await (async () => {
  const turns = new Map();
  const reference = await io.read("public/assets/characters/seller/seller.glb");
  for (const joint of reference.getRoot().listSkins()[0].listJoints()) {
    const r = [0, 0, 0, 1];
    MathUtils.decompose(joint.getWorldMatrix(), [0, 0, 0], r, [1, 1, 1]);
    turns.set(joint.getName(), r);
  }
  return turns;
})();

/**
 * The model reduced to plain data, in the world: for each primitive where its vertices are as posed now, their normals and their bones
 * (as indices into `bones`, each with its world place) — ready to be moved and written back on a skeleton of plain offsets.
 */
function bakeSkinned(root, nameOf) {
  const bones = new Map(); // final name → { name, at, parent (name) }
  const finalOf = new Map(); // a node → its bone's final name
  const top = (node) => {
    // The nearest of itself and what it hangs off that's a bone we keep.
    for (let n = node; n; n = n.getParentNode()) {
      const name = nameOf(n.getName());
      if (name) return name;
    }
    return "mixamorig:Hips";
  };
  for (const skin of root.listSkins())
    for (const joint of skin.listJoints()) {
      const name = nameOf(joint.getName());
      finalOf.set(joint, top(joint));
      if (!name || bones.has(name)) continue;
      const w = joint.getWorldMatrix();
      // (The hips hang off nothing: what's above them — a root, a "Char" — goes.)
      const parent = joint.getParentNode() && name !== "mixamorig:Hips" ? top(joint.getParentNode()) : null;
      bones.set(name, { name, at: [w[12], w[13], w[14]], parent });
    }
  const prims = [];
  for (const node of root.listNodes()) {
    const skin = node.getSkin();
    const mesh = node.getMesh();
    if (!skin || !mesh) continue;
    const joints = skin.listJoints();
    const worlds = joints.map((j) => j.getWorldMatrix());
    const ibm = skin.getInverseBindMatrices();
    const skinning = joints.map((_, k) => mul(worlds[k], ibm.getElement(k, [])));
    for (const prim of mesh.listPrimitives()) {
      const P = prim.getAttribute("POSITION");
      const N = prim.getAttribute("NORMAL");
      const sets = prim.listSemantics().filter((s) => s.startsWith("JOINTS_"));
      const data = { prim, positions: [], normals: [], influences: [] };
      for (let i = 0; i < P.getCount(); i++) {
        const v = P.getElement(i, []);
        const n = N ? N.getElement(i, []) : [0, 1, 0];
        const weights = new Map();
        const posed = [0, 0, 0];
        const turned = [0, 0, 0];
        for (const semantic of sets) {
          const J = prim.getAttribute(semantic).getElement(i, []);
          const W = prim.getAttribute(semantic.replace("JOINTS", "WEIGHTS")).getElement(i, []);
          J.forEach((j, k) => {
            if (W[k] <= 0) return;
            const p = point(skinning[j], v);
            const d = direction(skinning[j], n);
            for (let c = 0; c < 3; c++) {
              posed[c] += p[c] * W[k];
              turned[c] += d[c] * W[k];
            }
            const bone = finalOf.get(joints[j]);
            weights.set(bone, (weights.get(bone) ?? 0) + W[k]);
          });
        }
        data.positions.push(posed);
        data.normals.push(norm(turned));
        data.influences.push(weights);
      }
      prims.push(data);
    }
  }
  return { bones, prims };
}

/** A model with no skeleton: its parts in the world as they stand. */
function bakeStatic(root) {
  const prims = [];
  for (const node of root.listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const w = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const P = prim.getAttribute("POSITION");
      const N = prim.getAttribute("NORMAL");
      const data = { prim, positions: [], normals: [], influences: [] };
      for (let i = 0; i < P.getCount(); i++) {
        data.positions.push(point(w, P.getElement(i, [])));
        data.normals.push(norm(direction(w, N ? N.getElement(i, []) : [0, 1, 0])));
        data.influences.push(new Map());
      }
      prims.push(data);
    }
  }
  return prims;
}

/** A skeleton for a body with none (standing upright, facing +Z, in an A-pose): its joints as shares of its height, the limbs' for the left (+X). */
const BODY = {
  "mixamorig:Hips": [null, 0, 0.535],
  "mixamorig:Spine": ["mixamorig:Hips", 0, 0.585],
  "mixamorig:Spine1": ["mixamorig:Spine", 0, 0.64],
  "mixamorig:Spine2": ["mixamorig:Spine1", 0, 0.7],
  "mixamorig:Neck": ["mixamorig:Spine2", 0, 0.815],
  "mixamorig:Head": ["mixamorig:Neck", 0, 0.855],
};
const LEFT = {
  Shoulder: ["mixamorig:Spine2", 0.04, 0.79],
  Arm: ["Shoulder", 0.107, 0.785],
  ForeArm: ["Arm", 0.185, 0.672],
  Hand: ["ForeArm", 0.27, 0.56],
  UpLeg: ["mixamorig:Hips", 0.055, 0.515],
  Leg: ["UpLeg", 0.062, 0.25],
  Foot: ["Leg", 0.068, 0.065],
  ToeBase: ["Foot", 0.07, 0.015],
};

const ARMPIT = { x: 0.112, y: 0.72, slope: 0.25 };

/** The bones of a body with none, placed from its vertices (each joint drawn to the middle of the flesh round it), and each vertex weighted. */
function rigBody(prims, top) {
  const bones = new Map();
  const add = (name, parent, x, y) => bones.set(name, { name, parent, at: [x, y * top, 0] });
  for (const [name, [parent, x, y]] of Object.entries(BODY)) add(name, parent, x * top, y);
  for (const [side, sign] of [
    ["Left", 1],
    ["Right", -1],
  ])
    for (const [part, [parent, x, y]] of Object.entries(LEFT)) add(mixamo(side + part), parent.startsWith("mixamorig:") ? parent : mixamo(side + parent), sign * x * top, y);

  // What's slung on it (a sword on its back): a part standing out long and thin past the body, kept with the back.
  const carried = carriedParts(prims, top);
  const body = prims.flatMap((p, k) => p.positions.filter((_, i) => !carried[k][i]));
  // Each joint to the middle of what's round it (front to back everywhere; side to side on the limbs).
  for (let pass = 0; pass < 2; pass++) {
    for (const bone of bones.values()) {
      const near = body.filter((v) => Math.abs(v[1] - bone.at[1]) < 0.035 * top && Math.abs(v[0] - bone.at[0]) < 0.09 * top);
      if (near.length < 6) continue;
      bone.at[2] = near.reduce((n, v) => n + v[2], 0) / near.length;
      if (/Hand$|ForeArm$/.test(bone.name)) bone.at[0] = near.reduce((n, v) => n + v[0], 0) / near.length;
    }
  }
  const toes = (side) => bones.get(mixamo(`${side}ToeBase`));
  for (const side of ["Left", "Right"]) toes(side).at[2] = bones.get(mixamo(`${side}Foot`)).at[2] + 0.06 * top;

  // The bones as lines to weigh by (each from its joint to its child's — a hand, its fingers' length on; the head, up to its top).
  const lines = [];
  const childOf = (name) => [...bones.values()].find((b) => b.parent === name && !/Shoulder|UpLeg/.test(b.name));
  for (const bone of bones.values()) {
    const child = childOf(bone.name);
    let end = child?.at;
    if (/Hand$/.test(bone.name)) end = [bone.at[0] + Math.sign(bone.at[0]) * 0.05 * top, bone.at[1] - 0.075 * top, bone.at[2]];
    if (/Head$/.test(bone.name)) end = [bone.at[0], top, bone.at[2]];
    if (/ToeBase$/.test(bone.name)) end = [bone.at[0], bone.at[1], bone.at[2] + 0.05 * top];
    if (!end) continue;
    lines.push({ name: bone.name, a: bone.at, b: end, side: /Left/.test(bone.name) ? 1 : /Right/.test(bone.name) ? -1 : 0, arm: /Arm|Hand/.test(bone.name), leg: /Leg|Foot|Toe/.test(bone.name) });
  }
  // Where the arm leaves the body, in its A-pose: past a line from the armpit, running out as the arm does — so the ribs and the belt
  // beside the arm stay with the body, and a raised arm doesn't drag them up with it.
  const onArm = (v) => Math.abs(v[0]) > (v[1] > ARMPIT.y * top ? ARMPIT.x * 0.8 : ARMPIT.x + (ARMPIT.y - v[1] / top) * ARMPIT.slope) * top;
  prims.forEach((p, k) => {
    p.positions.forEach((v, i) => {
      const weights = new Map();
      if (carried[k][i]) {
        weights.set("mixamorig:Spine2", 1);
      } else {
        const scored = [];
        const arm = onArm(v);
        for (const line of lines) {
          // Limbs only on their own side; an arm only out on the arm (and the arm only with itself and the shoulder), a leg only below the hips.
          if (line.side && Math.sign(v[0]) !== line.side && Math.abs(v[0]) > 0.012 * top) continue;
          if (line.arm !== arm && !(arm && /Shoulder/.test(line.name))) continue;
          if (line.leg && v[1] > bones.get("mixamorig:Hips").at[1]) continue;
          const d = Math.max(0.012 * top, distanceToLine(v, line.a, line.b));
          scored.push([line.name, 1 / d ** 4]);
        }
        scored.sort((a, b) => b[1] - a[1]);
        const best = scored.slice(0, 4);
        const sum = best.reduce((n, [, s]) => n + s, 0);
        for (const [name, s] of best) if (s / sum > 0.02) weights.set(name, s / sum);
      }
      p.influences[i] = weights;
    });
  });
  return bones;
}

function distanceToLine(v, a, b) {
  const ab = sub(b, a);
  const t = Math.max(0, Math.min(1, ((v[0] - a[0]) * ab[0] + (v[1] - a[1]) * ab[1] + (v[2] - a[2]) * ab[2]) / Math.max(1e-9, ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2])));
  return Math.hypot(v[0] - a[0] - ab[0] * t, v[1] - a[1] - ab[1] * t, v[2] - a[2] - ab[2] * t);
}

/**
 * Which vertices belong to something slung on the body: a connected piece (seams welded) as long as a sword and behind it — and whatever
 * pieces lie wholly along that same line (its hilt, its tip).
 */
function carriedParts(prims, top) {
  const key = (v) => v.map((c) => Math.round(c * 1e4)).join(",");
  const pieces = [];
  const groups = prims.map((p) => {
    const parent = p.positions.map((_, i) => i);
    const find = (i) => {
      while (parent[i] !== i) i = parent[i] = parent[parent[i]];
      return i;
    };
    const seen = new Map();
    p.positions.forEach((v, i) => {
      const k = key(v);
      if (seen.has(k)) parent[find(i)] = find(seen.get(k));
      else seen.set(k, i);
    });
    const index = p.prim.getIndices();
    for (let t = 0; t < index.getCount(); t += 3) {
      const a = index.getScalar(t);
      parent[find(index.getScalar(t + 1))] = find(a);
      parent[find(index.getScalar(t + 2))] = find(a);
    }
    const byRoot = new Map();
    p.positions.forEach((v, i) => {
      const r = find(i);
      let piece = byRoot.get(r);
      if (!piece) {
        piece = { vertices: [], low: v, high: v, z0: v[2], z1: v[2], carried: false };
        byRoot.set(r, piece);
        pieces.push(piece);
      }
      piece.vertices.push(v);
      if (v[1] < piece.low[1]) piece.low = v;
      if (v[1] > piece.high[1]) piece.high = v;
      piece.z0 = Math.min(piece.z0, v[2]);
      piece.z1 = Math.max(piece.z1, v[2]);
    });
    return p.positions.map((_, i) => byRoot.get(find(i)));
  });
  const long = pieces.filter((x) => x.high[1] - x.low[1] > 0.32 * top && x.z1 - x.z0 < 0.12 * top && x.z1 < 0.02 * top);
  for (const piece of pieces) {
    piece.carried =
      long.includes(piece) ||
      long.some((l) => piece.vertices.every((v) => distanceToLine(v, l.low, [l.high[0] + (l.high[0] - l.low[0]) * 0.3, l.high[1] + (l.high[1] - l.low[1]) * 0.3, l.high[2]]) < 0.13 * top));
  }
  return groups.map((g) => g.map((piece) => piece.carried));
}

/** Rotation (as a 3×3 in a 4×4) taking unit `a` onto unit `b`. */
function rotationBetween(a, b) {
  const c = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const v = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const k = 1 / (1 + c);
  return [
    v[0] * v[0] * k + c,
    v[1] * v[0] * k + v[2],
    v[2] * v[0] * k - v[1],
    0,
    v[0] * v[1] * k - v[2],
    v[1] * v[1] * k + c,
    v[2] * v[1] * k + v[0],
    0,
    v[0] * v[2] * k + v[1],
    v[1] * v[2] * k - v[0],
    v[2] * v[2] * k + c,
    0,
    0,
    0,
    0,
    1,
  ];
}

/** The arms brought up level (Mixamo's T-pose): each of its bones turned, in the world, to run straight out to its side — the flesh with it. */
function toTPose(bones, prims) {
  const childrenOf = (name) => [...bones.values()].filter((b) => b.parent === name);
  // Each bone's move from its rest to the T-pose.
  const moves = new Map([...bones.keys()].map((n) => [n, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]]));
  const under = (name, f) => {
    f(name);
    for (const c of childrenOf(name)) under(c.name, f);
  };
  for (const [side, sign] of [
    ["Left", 1],
    ["Right", -1],
  ]) {
    for (const [bone, next] of [
      ["Arm", "ForeArm"],
      ["ForeArm", "Hand"],
      ["Hand", "HandMiddle1"],
    ]) {
      const b = bones.get(mixamo(side + bone));
      const c = bones.get(mixamo(side + next));
      if (!b || !c) continue;
      const here = point(moves.get(b.name), b.at);
      const there = point(moves.get(c.name), c.at);
      const turn = rotationBetween(norm(sub(there, here)), [sign, 0, 0]);
      const about = mul(
        mul(MathUtils.compose(here, [0, 0, 0, 1], [1, 1, 1], new Array(16).fill(0)), turn),
        MathUtils.compose([-here[0], -here[1], -here[2]], [0, 0, 0, 1], [1, 1, 1], new Array(16).fill(0)),
      );
      under(b.name, (n) => moves.set(n, mul(about, moves.get(n))));
    }
  }
  for (const p of prims) {
    p.positions = p.positions.map((v, i) => {
      const moved = [0, 0, 0];
      const weights = p.influences[i];
      const total = [...weights.values()].reduce((n, w) => n + w, 0) || 1;
      for (const [bone, w] of weights) {
        const q = point(moves.get(bone), v);
        for (let c = 0; c < 3; c++) moved[c] += (q[c] * w) / total;
      }
      return moved;
    });
    p.normals = p.normals.map((n, i) => {
      const turned = [0, 0, 0];
      for (const [bone, w] of p.influences[i]) {
        const d = direction(moves.get(bone), n);
        for (let c = 0; c < 3; c++) turned[c] += d[c] * w;
      }
      return norm(turned);
    });
  }
  for (const b of bones.values()) b.at = point(moves.get(b.name), b.at);
}

/** Written back: every part on the one skeleton, its bones plain offsets in centimetres under Mixamo's armature, at `height` on the origin. */
function writeBack(doc, bones, prims, height, bodyTop) {
  const root = doc.getRoot();
  let y0 = 1e9;
  let y1 = -1e9;
  for (const p of prims)
    for (const v of p.positions) {
      y0 = Math.min(y0, v[1]);
      y1 = Math.max(y1, v[1]);
    }
  const scale = height / ((bodyTop ?? y1) - y0);
  const hips = bones.get("mixamorig:Hips").at;
  const place = (v) => [(v[0] - hips[0]) * scale, (v[1] - y0) * scale, (v[2] - hips[2]) * scale];
  for (const b of bones.values()) b.placed = place(b.at);

  // Everything but the meshes' data goes: a clean scene with the armature, the bones and the parts.
  const scene = root.listScenes()[0];
  for (const node of [...root.listNodes()]) node.dispose();
  const armature = doc.createNode("Armature").setMatrix(MIXAMO_ARMATURE);
  scene.addChild(armature);
  // Each bone turned as Mixamo's is (a real Mixamo rig's own, its bones' Y along them): the clips carry offsets as well as turns, and on
  // bones of another make the retargeting stretched the arms out metres long.
  const worlds = new Map();
  for (const b of bones.values()) worlds.set(b.name, MathUtils.compose(b.placed, MIXAMO_TURNS.get(b.name) ?? [Math.SQRT1_2, 0, 0, Math.SQRT1_2], [0.01, 0.01, 0.01], new Array(16).fill(0)));
  const nodes = new Map();
  for (const b of bones.values()) nodes.set(b.name, doc.createNode(b.name));
  for (const b of bones.values()) {
    const node = nodes.get(b.name);
    const parent = b.parent ? bones.get(b.parent) : null;
    node.setMatrix(mul(invert(parent ? worlds.get(parent.name) : MIXAMO_ARMATURE), worlds.get(b.name)));
    (parent ? nodes.get(parent.name) : armature).addChild(node);
  }
  const names = [...bones.keys()];
  const number = new Map(names.map((n, i) => [n, i]));
  const buffer = root.listBuffers()[0];
  const ibm = doc.createAccessor("ibm").setType("MAT4").setBuffer(buffer);
  const inverse = new Float32Array(names.length * 16);
  names.forEach((n, i) => inverse.set(invert(worlds.get(n)), i * 16));
  ibm.setArray(inverse);
  const skin = doc.createSkin("skin").setInverseBindMatrices(ibm);
  for (const n of names) skin.addJoint(nodes.get(n));

  const meshes = new Map();
  for (const p of prims) {
    const count = p.positions.length;
    const P = new Float32Array(count * 3);
    const N = new Float32Array(count * 3);
    const J = new Uint16Array(count * 4);
    const W = new Float32Array(count * 4);
    p.positions.forEach((v, i) => P.set(place(v), i * 3));
    p.normals.forEach((v, i) => N.set(v, i * 3));
    p.influences.forEach((weights, i) => {
      const top4 = [...weights].sort((a, b) => b[1] - a[1]).slice(0, 4);
      const total = top4.reduce((n, [, w]) => n + w, 0) || 1;
      if (!top4.length) top4.push(["mixamorig:Hips", 1]);
      top4.forEach(([bone, w], k) => {
        J[i * 4 + k] = number.get(bone);
        W[i * 4 + k] = w / total;
      });
    });
    const prim = p.prim;
    for (const s of prim.listSemantics()) if (/^(JOINTS|WEIGHTS)_/.test(s) || s === "TANGENT") prim.setAttribute(s, null);
    prim.setAttribute("POSITION", doc.createAccessor().setType("VEC3").setBuffer(buffer).setArray(P));
    prim.setAttribute("NORMAL", doc.createAccessor().setType("VEC3").setBuffer(buffer).setArray(N));
    prim.setAttribute("JOINTS_0", doc.createAccessor().setType("VEC4").setBuffer(buffer).setArray(J));
    prim.setAttribute("WEIGHTS_0", doc.createAccessor().setType("VEC4").setBuffer(buffer).setArray(W));
    const mesh = root.listMeshes().find((m) => m.listPrimitives().includes(prim));
    if (!meshes.has(mesh)) {
      const node = doc
        .createNode(mesh.getName() || "part")
        .setMesh(mesh)
        .setSkin(skin);
      scene.addChild(node);
      meshes.set(mesh, node);
    }
  }
  return { bones: names.length, scale };
}

for (const [file, model] of Object.entries(MODELS)) {
  const doc = await io.read(join(from, `${file}.glb`));
  const root = doc.getRoot();
  for (const anim of root.listAnimations()) anim.dispose();
  let bones;
  let prims;
  if (model.names) ({ bones, prims } = bakeSkinned(root, model.names));
  else {
    prims = bakeStatic(root);
    // (Stood on its feet at the origin, its middle on the Y axis, in round numbers — for the joints' shares of its height.)
    let y0 = 1e9;
    let y1 = -1e9;
    for (const p of prims)
      for (const v of p.positions) {
        y0 = Math.min(y0, v[1]);
        y1 = Math.max(y1, v[1]);
      }
    const k = 1 / (y1 - y0);
    for (const p of prims) p.positions = p.positions.map((v) => [v[0] * k, (v[1] - y0) * k, v[2] * k]);
    bones = rigBody(prims, 1);
  }
  toTPose(bones, prims);
  const done = writeBack(doc, bones, prims, model.height, model.bodyTop);
  await doc.transform(prune({ keepAttributes: true }));
  await io.write(join(out, `${file}.glb`), doc);
  console.log(`${file}: ${done.bones} bones, ×${done.scale.toFixed(4)}, ${prims.length} parts`);
}
