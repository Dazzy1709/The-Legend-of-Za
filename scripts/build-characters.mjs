// scripts/build-characters.mjs
// Turns a downloaded Mixamo character (.glb) into the small, game-ready
// one the game loads (public/assets/characters/<id>/<id>.glb):
//
//  - its bones named the way the shared animation library expects
//    ("mixamorig:Hips", not "mixamorigHips");
//  - one skeleton for the whole body: Mixamo exports often give each body
//    part its own copy of the same skeleton, and the game poses (and pays
//    for) every skeleton separately;
//  - its own built-in clip dropped (the game plays the shared library);
//  - a body heavier than MAX_VERTICES simplified down to it;
//  - textures at most TEXTURE_SIZE (the player's own, always close to the
//    camera, PLAYER_TEXTURE_SIZE), stored as KTX2 (KHR_texture_basisu) so
//    they stay compressed on the GPU — colour as ETC1S (half a byte a
//    pixel), normal maps as UASTC (ETC1S ruins them);
//  - no emissive (Mixamo's exports carry a flat glow none of the other
//    characters have); a colour map with real holes in its alpha cut out
//    (MASK) rather than blended;
//  - geometry meshopt-compressed (EXT_meshopt_compression).
//
// Run: npm run characters -- <source.glb> <id> [<source.glb> <id> ...]
// (the originals are large downloads and stay out of the repository).

import { mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { MathUtils, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, KHRTextureBasisu } from "@gltf-transform/extensions";
import { dedup, meshopt, metalRough, prune, simplify, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import { encodeToKTX2 } from "ktx2-encoder";

const OUT = "public/assets/characters";
const TEXTURE_SIZE = 512;
const PLAYER_TEXTURE_SIZE = 1024;
const PLAYER = "ninja";
const MAX_VERTICES = 36000;
/** A Mixamo bone's name (with or without its "mixamorig:"). */
const MIXAMO_BONE = /^(mixamorig:)?(Hips|Spine\d?|Neck|Head|HeadTop_End|(Left|Right)(Eye|Shoulder|Arm|ForeArm|Hand|UpLeg|Leg|Foot|ToeBase|Toe_End|Hand(Thumb|Index|Middle|Ring|Pinky)\d))$/;

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });

const decode = async (buffer) => {
  const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data };
};

/** A texture shrunk to `size` and encoded as KTX2 (glTF's own UV convention: not flipped). */
async function toKtx2(texture, kind, size) {
  const png = await sharp(Buffer.from(texture.getImage())).resize(size, size, { fit: "inside", withoutEnlargement: true }).png().toBuffer();
  const common = { imageDecoder: decode, generateMipmap: true, isYFlip: false, isKTX2File: true };
  const options =
    kind === "normal"
      ? { ...common, isUASTC: true, isNormalMap: true, isInputSRGB: false, isPerceptual: false, isSetKTX2SRGBTransferFunc: false, needSupercompression: true, enableRDO: true, rdoQualityLevel: 2 }
      : { ...common, isUASTC: false, isInputSRGB: true, isPerceptual: true, isSetKTX2SRGBTransferFunc: true, qualityLevel: 255, compressionLevel: 3 };
  const ktx = await encodeToKTX2(new Uint8Array(png), options);
  texture.setImage(new Uint8Array(ktx)).setMimeType("image/ktx2");
}

/** Whether an image's alpha actually cuts anything out. */
async function hasHoles(texture) {
  const stats = await sharp(Buffer.from(texture.getImage())).stats();
  const alpha = stats.channels[3];
  return !!alpha && alpha.min < 128;
}

/** Every mesh onto the skeleton with the most bones, where the others' bones are the same bones (by name, same bind pose). */
function oneSkeleton(root) {
  const skins = root.listSkins();
  if (skins.length < 2) return;
  // The one whose bones hang in the scene (the others' copies may hang nowhere — animated, they'd move nothing), the biggest of those.
  const inScene = new Set();
  for (const scene of root.listScenes()) scene.traverse((n) => inScene.add(n));
  // (Some exports even nest the copies inside one another, each under the top one's hips: the top one is the real one.)
  const candidates = skins.filter((s) => inScene.has(s.listJoints()[0]) && !/^mixamorig/.test(s.listJoints()[0].getParentNode()?.getName() ?? ""));
  const main = (candidates.length ? candidates : skins).reduce((a, b) => (b.listJoints().length > a.listJoints().length ? b : a));
  const mainIndex = new Map(main.listJoints().map((j, i) => [j.getName(), i]));
  const mainIbm = main.getInverseBindMatrices();
  for (const skin of skins) {
    if (skin === main) continue;
    const joints = skin.listJoints();
    const map = joints.map((j) => mainIndex.get(j.getName()));
    if (map.some((i) => i === undefined)) {
      console.warn(`  skin "${skin.getName()}" has bones the main one hasn't — left as it is`);
      continue;
    }
    const ibm = skin.getInverseBindMatrices();
    const sameBind = joints.every((_, k) => {
      const a = ibm.getElement(k, []);
      const b = mainIbm.getElement(map[k], []);
      return a.every((v, n) => Math.abs(v - b[n]) < 1e-3);
    });
    // Bound in another pose (an eye bound apart from the body): each vertex is moved to where the main skeleton's bind pose
    // expects it, by the bone that carries most of its weight.
    const rebind = sameBind ? null : joints.map((_, k) => multiply(invert(mainIbm.getElement(map[k], [])), ibm.getElement(k, [])));
    for (const node of root.listNodes()) {
      if (node.getSkin() !== skin) continue;
      for (const prim of node.getMesh()?.listPrimitives() ?? []) {
        if (rebind) moveToBind(prim, rebind);
        for (const semantic of prim.listSemantics().filter((s) => s.startsWith("JOINTS_"))) {
          const joined = prim.getAttribute(semantic).clone();
          const el = [];
          for (let v = 0; v < joined.getCount(); v++)
            joined.setElement(
              v,
              joined.getElement(v, el).map((j) => map[j]),
            );
          prim.setAttribute(semantic, joined);
        }
      }
      node.setSkin(main);
    }
    skin.dispose();
  }
}

/** 4x4 matrices, column-major as glTF stores them. */
function multiply(a, b) {
  const out = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) out[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return out;
}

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

/** Moves a primitive's vertices (and turns its normals) by the matrix of the bone weighing most on each. */
function moveToBind(prim, perJoint) {
  const pos = prim.getAttribute("POSITION").clone();
  const nor = prim.getAttribute("NORMAL")?.clone();
  const joints = prim.getAttribute("JOINTS_0");
  const weights = prim.getAttribute("WEIGHTS_0");
  const j = [];
  const w = [];
  const v = [];
  for (let i = 0; i < pos.getCount(); i++) {
    joints.getElement(i, j);
    weights.getElement(i, w);
    const m = perJoint[j[w.indexOf(Math.max(...w))]];
    pos.getElement(i, v);
    pos.setElement(
      i,
      [0, 1, 2].map((r) => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r]),
    );
    if (nor) {
      nor.getElement(i, v);
      const n = [0, 1, 2].map((r) => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2]);
      const len = Math.hypot(...n) || 1;
      nor.setElement(
        i,
        n.map((x) => x / len),
      );
    }
  }
  prim.setAttribute("POSITION", pos);
  if (nor) prim.setAttribute("NORMAL", nor);
}

/**
 * The bones no skeleton uses any more (the copies the other parts were bound to). Left in, the model holds two or three
 * "mixamorig:Hips" — and an animation can land on a copy that moves nothing, leaving the body in its T-pose.
 */
function dropStrayBones(root) {
  const used = new Set(root.listSkins().flatMap((s) => s.listJoints()));
  // Some exports hang a further, unskinned copy in the scene and leave the skinned bones hanging nowhere: the skeleton's root
  // goes where that copy's was (under the model's root, with its scale), so the bones are in the scene and the copy can go.
  const inScene = new Set();
  for (const scene of root.listScenes()) scene.traverse((n) => inScene.add(n));
  for (const joint of used) {
    if (inScene.has(joint) || joint.getParentNode()) continue;
    const twin = [...inScene].find((n) => n.getName() === joint.getName() && !used.has(n));
    const parent = twin?.getParentNode();
    if (!twin || !parent) continue;
    parent.removeChild(twin);
    parent.addChild(joint);
  }
  for (const node of root.listNodes()) if (/^mixamorig/.test(node.getName()) && !used.has(node) && !node.getMesh()) node.dispose();
  // Every bone still hangs off the skeleton (or the model's root) — never off a copy that's gone.
  for (const joint of used) {
    const parent = joint.getParentNode();
    if (parent && /^mixamorig/.test(parent.getName()) && !used.has(parent)) throw new Error(`bone "${joint.getName()}" hangs off a dropped copy`);
  }
}

// ---- 4×4 matrices (column-major, as glTF's) ----
const mul = (a, b) => {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
};
function inv(m) {
  const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = m;
  const b00 = a00 * a11 - a01 * a10,
    b01 = a00 * a12 - a02 * a10,
    b02 = a00 * a13 - a03 * a10,
    b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11,
    b05 = a02 * a13 - a03 * a12,
    b06 = a20 * a31 - a21 * a30,
    b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30,
    b09 = a21 * a32 - a22 * a31,
    b10 = a21 * a33 - a23 * a31,
    b11 = a22 * a33 - a23 * a32;
  const d = 1 / (b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06);
  return [
    (a11 * b11 - a12 * b10 + a13 * b09) * d,
    (a02 * b10 - a01 * b11 - a03 * b09) * d,
    (a31 * b05 - a32 * b04 + a33 * b03) * d,
    (a22 * b04 - a21 * b05 - a23 * b03) * d,
    (a12 * b08 - a10 * b11 - a13 * b07) * d,
    (a00 * b11 - a02 * b08 + a03 * b07) * d,
    (a32 * b02 - a30 * b05 - a33 * b01) * d,
    (a20 * b05 - a22 * b02 + a23 * b01) * d,
    (a10 * b10 - a11 * b08 + a13 * b06) * d,
    (a01 * b08 - a00 * b10 - a03 * b06) * d,
    (a30 * b04 - a31 * b02 + a33 * b00) * d,
    (a21 * b02 - a20 * b04 - a23 * b00) * d,
    (a11 * b07 - a10 * b09 - a12 * b06) * d,
    (a00 * b09 - a01 * b07 + a02 * b06) * d,
    (a31 * b01 - a30 * b03 - a32 * b00) * d,
    (a20 * b03 - a21 * b01 + a22 * b00) * d,
  ];
}
const decompose = (m) => {
  const t = [0, 0, 0],
    r = [0, 0, 0, 1],
    s = [1, 1, 1];
  MathUtils.decompose(m, t, r, s);
  return { t, r, s };
};
const compose = (t, r, s) => MathUtils.compose(t, r, s, new Array(16).fill(0));

/** Mixamo's own armature: its bones in centimetres, the whole turned up from Z-up (X +90°) and scaled to metres (as the ninja's). */
const MIXAMO_ARMATURE = compose([0, 0, 0], [Math.SQRT1_2, 0, 0, Math.SQRT1_2], [0.01, 0.01, 0.01]);

/**
 * Some downloads (Sketchfab's re-exports of Mixamo rigs) hang the skeleton under containers of their own — turned another way, in
 * metres or not scaled at all — and the shared clips, which set each bone's own turn, then lay the body on its side (or float it
 * a hundred metres up). Puts it back the way Mixamo makes it: the body upright, facing +Z, its feet at the origin, about TARGET_HEIGHT
 * tall; every bone a plain child of Mixamo's own armature, in centimetres. The bind (each bone's inverse bind matrix) follows, so the
 * skin's unchanged. Left alone when it's already Mixamo's.
 */
const TARGET_HEIGHT = 1.8;
function normalizeRig(doc) {
  const root = doc.getRoot();
  const skin = root.listSkins()[0];
  if (!skin) return;
  const joints = skin.listJoints();
  const hips = joints.find((j) => j.getName() === "mixamorig:Hips");
  if (!hips) return;
  const parent = hips.getParentNode();
  const pw = parent ? parent.getWorldMatrix() : MathUtils.identity(new Array(16));
  const p = decompose(pw);
  const standard = Math.abs(p.s[0] - 0.01) < 0.002 && Math.abs(p.r[0] - Math.SQRT1_2) < 0.02 && Math.abs(p.r[3] - Math.SQRT1_2) < 0.02;
  if (standard) return;
  const world = new Map(joints.map((j) => [j, j.getWorldMatrix()]));
  // Turned so the hips face as Mixamo's do (upright, +Z), then sized and stood on the origin.
  const h = decompose(world.get(hips));
  const turn = compose([0, 0, 0], [-h.r[0], -h.r[1], -h.r[2], h.r[3]], [1, 1, 1]);
  const turned = new Map([...world].map(([j, m]) => [j, mul(turn, m)]));
  const ys = [...turned.values()].map((m) => m[13]);
  // (The top of the head — or, a rig without that bone, its head's own joint, a little lower down: the share of the height it stands at.)
  const headTop = joints.find((j) => j.getName() === "mixamorig:HeadTop_End");
  const head = headTop ?? joints.find((j) => j.getName() === "mixamorig:Head");
  const top = head ? turned.get(head)[13] : Math.max(...ys);
  const share = headTop ? 0.96 : head ? 0.88 : 0.96;
  const feet = Math.min(...ys);
  const size = (TARGET_HEIGHT * share) / Math.max(1e-6, top - feet);
  const hp = turned.get(hips);
  const g = mul(compose([-hp[12] * size, -feet * size, -hp[14] * size], [0, 0, 0, 1], [size, size, size]), turn);
  // Each bone's new place: where it was (moved by g), its scale Mixamo's (the armature's hundredth, nothing of its own).
  const placed = new Map(
    joints.map((j) => {
      const d = decompose(mul(g, world.get(j)));
      return [j, compose(d.t, d.r, [0.01, 0.01, 0.01])];
    }),
  );
  // The bind follows: each bone's inverse bind such that the skin lands where it did (moved by g).
  const ibm = skin.getInverseBindMatrices();
  const el = [];
  joints.forEach((j, i) => {
    ibm.getElement(i, el);
    ibm.setElement(i, mul(inv(placed.get(j)), mul(g, mul(world.get(j), el))));
  });
  // Mixamo's armature under the scene, every bone that hung off something else under it.
  const scene = root.listScenes()[0];
  const armature = doc.createNode("Armature");
  armature.setMatrix(MIXAMO_ARMATURE);
  scene.addChild(armature);
  const jointSet = new Set(joints);
  for (const j of joints) {
    const up = j.getParentNode();
    if (up && jointSet.has(up)) j.setMatrix(mul(inv(placed.get(up)), placed.get(j)));
    else {
      up ? up.removeChild(j) : scene.removeChild(j);
      armature.addChild(j);
      j.setMatrix(mul(inv(MIXAMO_ARMATURE), placed.get(j)));
    }
  }
  // The skinned meshes straight under the scene (their own transforms count for nothing with a skin); the old containers gone.
  for (const node of root.listNodes()) {
    if (!node.getSkin()) continue;
    node.getParentNode()?.removeChild(node);
    scene.addChild(node);
    node.setMatrix(MathUtils.identity(new Array(16)));
  }
  for (const node of root.listNodes()) if (node !== armature && !jointSet.has(node) && !node.getMesh() && node.listChildren().length === 0) node.dispose();
  console.log(`  rig normalized (was turned ${p.r.map((v) => v.toFixed(2))}, scale ${p.s[0].toFixed(3)}; ×${size.toFixed(4)})`);
}

async function build(src, id) {
  const doc = await io.read(src);
  const root = doc.getRoot();
  const before = statSync(src).size;
  for (const anim of root.listAnimations()) anim.dispose();
  for (const node of root.listNodes()) node.setName(node.getName().replace(/^mixamorig(?!:)/, "mixamorig:"));
  // Sketchfab's re-exports: each bone's name numbered ("mixamorig:Hips_01"), sometimes without its "mixamorig:" too ("Hips_66").
  for (const skin of root.listSkins())
    for (const joint of skin.listJoints()) {
      const name = joint.getName().replace(/_\d+$/, "");
      if (MIXAMO_BONE.test(name)) joint.setName(name.startsWith("mixamorig:") ? name : `mixamorig:${name}`);
    }
  oneSkeleton(root);
  dropStrayBones(root);
  if (!process.env.NO_NORMALIZE) normalizeRig(doc);
  // (Specular-glossiness materials — some Sketchfab exports — as the usual metal-rough: the colour map where the game looks for it.)
  if (root.listExtensionsUsed().some((e) => e.extensionName === "KHR_materials_pbrSpecularGlossiness")) await doc.transform(metalRough());
  for (const mat of root.listMaterials()) {
    mat.setEmissiveFactor([0, 0, 0]).setEmissiveTexture(null);
    const base = mat.getBaseColorTexture();
    if (base && (await hasHoles(base))) mat.setAlphaMode("MASK").setAlphaCutoff(0.5);
    // (Blended for no reason — nothing cut out of it: drawn solid. Blended, a face could sort behind the head it's on and vanish.)
    else if (mat.getAlphaMode() === "BLEND") mat.setAlphaMode("OPAQUE");
  }
  await doc.transform(dedup(), weld(), prune());
  const vertices = () => root.listMeshes().reduce((n, m) => n + m.listPrimitives().reduce((k, p) => k + p.getAttribute("POSITION").getCount(), 0), 0);
  if (vertices() > MAX_VERTICES) {
    const was = vertices();
    await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: MAX_VERTICES / was, error: 0.002, lockBorder: true }));
    console.log(`  simplified ${was} -> ${vertices()} vertices`);
  }
  doc.createExtension(KHRTextureBasisu).setRequired(true);
  for (const texture of root.listTextures()) {
    const normal = root.listMaterials().some((m) => m.getNormalTexture() === texture);
    await toKtx2(texture, normal ? "normal" : "color", id === PLAYER ? PLAYER_TEXTURE_SIZE : TEXTURE_SIZE);
  }
  await doc.transform(
    prune(),
    meshopt({ encoder: MeshoptEncoder, level: "medium", quantizationVolume: "scene" }) /* one volume for every part: per-part volumes would give each part its own copy of the skeleton again */,
  );
  const dir = join(OUT, id);
  mkdirSync(dir, { recursive: true });
  const out = join(dir, `${id}.glb`);
  await io.write(out, doc);
  console.log(
    `${id}: ${(before / 1048576).toFixed(1)} MB -> ${(statSync(out).size / 1048576).toFixed(2)} MB, ${vertices()} vertices, ${root.listSkins().length} skeleton(s), ${root.listTextures().length} textures`,
  );
}

const args = process.argv.slice(2);
if (args.length === 0 || args.length % 2) {
  console.error("Usage: npm run characters -- <source.glb> <id> [<source.glb> <id> ...]");
  process.exit(1);
}
for (let i = 0; i < args.length; i += 2) await build(args[i], args[i + 1]);
