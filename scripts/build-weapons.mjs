// scripts/build-weapons.mjs
// Turns downloaded weapon models into the small, game-ready ones the player
// holds (public/assets/weapons/<id>.glb):
//
//  - every node's transform baked in, the parts joined by material;
//  - laid out the way the game holds a weapon (see babylon/combat/Weapons):
//    its length along +Y with the grip at the origin and the blade or head
//    above it, its breadth along X (an axe's bit, a sword's edges), its
//    thickness along Z — and sized to `length` metres;
//  - simplified to at most MAX_TRIS triangles;
//  - only the colour map kept (and a glow map, if it has one), shrunk to
//    TEXTURE_SIZE and stored as KTX2 (KHR_texture_basisu), so it stays
//    compressed on the GPU; the rest of the look as plain factors;
//  - positions, normals and UVs quantized (KHR_mesh_quantization).
//
// Run: npm run weapons -- <folder with the downloads>   (the originals stay outside the repo)
//      add --preview <folder> to also write a picture of each, front and side, to check the layout.

import { mkdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRTextureBasisu } from "@gltf-transform/extensions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { dedup, flatten, join as joinPrims, metalRough, prune, quantize, simplify, weld, transformMesh } from "@gltf-transform/functions";
import { MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import { encodeToKTX2 } from "ktx2-encoder";

const OUT = "public/assets/weapons";
const MAX_TRIS = 3000;
const TEXTURE_SIZE = 256;

/**
 * Each weapon: its file, its length in the hand (m), whether it comes out upside down (head at the bottom: `flip`), where along it the
 * hand closes (`grip`, a share of its length from the bottom end), whether its bit/blade faces the other way across (`mirror`), and
 * how metal and how rough it reads.
 */
const WEAPONS = [
  { id: "axe", src: "axe.glb", length: 0.85, flip: false, grip: 0.12, mirror: false, metallic: 0.3, roughness: 0.6 },
  { id: "gun", src: "gun.glb", length: 0.26, keepAxes: true, flip: false, grip: 0.3, gripAlong: 0.16, mirror: false, metallic: 0.6, roughness: 0.45 },
  { id: "broadsword", src: "sativaBroadSword.glb", length: 1.1, flip: true, grip: 0.12, mirror: false, metallic: 0.7, roughness: 0.35 },
  { id: "katana", src: "katanaSamura.glb", length: 1.05, flip: false, grip: 0.14, mirror: true, metallic: 0.75, roughness: 0.3 },
  { id: "beardedAxe", src: "finished_axe.glb", length: 0.85, flip: false, grip: 0.1, mirror: false, metallic: 0.4, roughness: 0.55 },
  { id: "frostblade", src: "blue_sword.glb", length: 1.1, flip: true, grip: 0.1, mirror: false, metallic: 0.6, roughness: 0.35, error: 0.05 },
  { id: "staff", src: "staff.glb", length: 1.6, flip: false, grip: 0.4, mirror: false, metallic: 0.1, roughness: 0.6 },
  { id: "sylvaxe", src: "free_axe_sylvaxe.glb", length: 0.9, flip: false, grip: 0.1, mirror: false, metallic: 0.4, roughness: 0.5 },
  { id: "volcanicAxe", src: "empire_axe_volcanic.glb", only: ["c_rift_fire_axe"], length: 1.15, flip: true, grip: 0.1, mirror: false, metallic: 0.5, roughness: 0.5 },
  { id: "violetShadow", src: "violetshadowsword_fbx.glb", length: 1.2, flip: true, grip: 0.12, mirror: false, metallic: 0.5, roughness: 0.45, skin: "VioletShadowSword/Textures/T_VioletShadowSword", textureSize: 512 },
  { id: "hashHammer", src: "hammer_stylized.glb", length: 1.05, flip: false, grip: 0.1, mirror: false, metallic: 0.5, roughness: 0.5 },
  { id: "fireGreatsword", src: "fire_greatsword.glb", length: 1.35, flip: false, grip: 0.1, mirror: false, metallic: 0.5, roughness: 0.45 },
  { id: "ironGreatsword", src: "iron_greatsword_-_handpainted.glb", length: 1.35, flip: false, grip: 0.1, mirror: false, metallic: 0.6, roughness: 0.4 },
  { id: "xBlade", src: "x-sw0rd-two.glb", length: 1.05, flip: false, grip: 0.1, mirror: false, metallic: 0.65, roughness: 0.35 },
  // The King's archers' own (enemy props, not the player's): their bow, their knife, and the arrow they loose (see combat/ArcherKit).
  { id: "archerBow", src: "archerBow.glb", length: 0.8, flip: false, grip: 0.5, mirror: false, metallic: 0.2, roughness: 0.6 },
  { id: "archerKnife", src: "archerKnife.glb", length: 0.34, flip: false, grip: 0.3, mirror: false, metallic: 0.6, roughness: 0.4 },
  { id: "archerArrow", src: "archerArrow.glb", length: 0.85, flip: false, grip: 0.0, mirror: false, metallic: 0.2, roughness: 0.6 },
  { id: "necroStaff", src: "necromancy_staff.glb", length: 1.65, flip: false, grip: 0.4, mirror: false, metallic: 0.2, roughness: 0.6 },
  { id: "holyStaff", src: "priestess_staff.glb", length: 1.65, flip: false, grip: 0.4, mirror: false, metallic: 0.6, roughness: 0.35 },
  { id: "frostStaff", src: "mage_staff.glb", length: 1.6, flip: false, grip: 0.4, mirror: false, metallic: 0.2, roughness: 0.5 },
  { id: "fireStaff", src: "magic_staff.glb", length: 1.6, flip: false, grip: 0.4, mirror: false, metallic: 0.3, roughness: 0.5 },
];

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
// Lossless transport compression (no filters, no extra quantization) — the game's glTF loader decodes it.
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
const packLossless = (doc) => doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });

const decode = async (buffer) => {
  const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data };
};

async function toKtx2(texture, size) {
  const png = await sharp(Buffer.from(texture.getImage())).resize(size, size, { fit: "inside", withoutEnlargement: true }).png().toBuffer();
  const ktx = await encodeToKTX2(new Uint8Array(png), {
    imageDecoder: decode,
    generateMipmap: true,
    isYFlip: false,
    isKTX2File: true,
    isUASTC: false,
    isInputSRGB: true,
    isPerceptual: true,
    isSetKTX2SRGBTransferFunc: true,
    qualityLevel: 200,
    compressionLevel: 2,
  });
  texture.setImage(new Uint8Array(ktx)).setMimeType("image/ktx2");
}

/** Every vertex position of every mesh. */
function allPositions(root) {
  const out = [];
  const p = [0, 0, 0];
  for (const mesh of root.listMeshes())
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute("POSITION");
      for (let i = 0; i < pos.getCount(); i++) out.push([...pos.getElement(i, p)]);
    }
  return out;
}

/** The eigenvectors of a symmetric 3×3 matrix (Jacobi), largest eigenvalue first. */
function eigen(m) {
  const a = m.map((r) => [...r]);
  const v = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  for (let sweep = 0; sweep < 50; sweep++) {
    for (const [p, q] of [
      [0, 1],
      [0, 2],
      [1, 2],
    ]) {
      if (Math.abs(a[p][q]) < 1e-12) continue;
      const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
      const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const c = 1 / Math.sqrt(t * t + 1);
      const s = t * c;
      for (let k = 0; k < 3; k++) {
        const akp = a[k][p];
        const akq = a[k][q];
        a[k][p] = c * akp - s * akq;
        a[k][q] = s * akp + c * akq;
      }
      for (let k = 0; k < 3; k++) {
        const apk = a[p][k];
        const aqk = a[q][k];
        a[p][k] = c * apk - s * aqk;
        a[q][k] = s * apk + c * aqk;
      }
      for (let k = 0; k < 3; k++) {
        const vkp = v[k][p];
        const vkq = v[k][q];
        v[k][p] = c * vkp - s * vkq;
        v[k][q] = s * vkp + c * vkq;
      }
    }
  }
  return [0, 1, 2].map((i) => ({ value: a[i][i], vector: [v[0][i], v[1][i], v[2][i]] })).sort((x, y) => y.value - x.value);
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Lays the weapon out (see the header): its axes found from the spread of its vertices, then flipped, mirrored, placed and sized as `w` says. */
function layOut(root, w) {
  const pts = allPositions(root);
  const mean = [0, 0, 0];
  for (const p of pts) for (let k = 0; k < 3; k++) mean[k] += p[k] / pts.length;
  const cov = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (const p of pts) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) cov[i][j] += ((p[i] - mean[i]) * (p[j] - mean[j])) / pts.length;
  // (A pistol keeps the file's own axes, its length — the barrel — along Z: `length` is then that, and the grip a point along Z too.)
  const [long, broad] = w.keepAxes
    ? [
        [0, 1, 0],
        [1, 0, 0],
      ]
    : eigen(cov).map((e) => e.vector);
  let y = long;
  let x = broad;
  if (w.flip) y = y.map((c) => -c);
  if (w.mirror) x = x.map((c) => -c);
  const z = cross(x, y);
  // Along the new axes: the extent, to place the grip and size it.
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of pts) {
    const d = dot(p, y);
    lo = Math.min(lo, d);
    hi = Math.max(hi, d);
  }
  let len = hi - lo;
  const gripAt = lo + len * w.grip;
  // The handle's middle at the grip: the centre of the vertices in a thin slice there.
  const slice = pts.filter((p) => Math.abs(dot(p, y) - gripAt) < len * 0.03);
  const cx = slice.reduce((s, p) => s + dot(p, x), 0) / Math.max(1, slice.length);
  let cz = slice.reduce((s, p) => s + dot(p, z), 0) / Math.max(1, slice.length);
  if (w.keepAxes) {
    let zlo = Infinity;
    let zhi = -Infinity;
    for (const p of pts) {
      zlo = Math.min(zlo, dot(p, z));
      zhi = Math.max(zhi, dot(p, z));
    }
    len = zhi - zlo;
    cz = zlo + len * w.gripAlong;
  }
  const s = w.length / len;
  // Column-major: rows of the rotation are the new axes.
  const m = [x[0] * s, y[0] * s, z[0] * s, 0, x[1] * s, y[1] * s, z[1] * s, 0, x[2] * s, y[2] * s, z[2] * s, 0, -cx * s, -gripAt * s, -cz * s, 1];
  for (const mesh of root.listMeshes()) transformMesh(mesh, m);
  return { len };
}

/** A quick picture of the laid-out weapon: front (X across, Y up) and side (Z across, Y up), the grip marked. */
function preview(root, w, file) {
  const H = 360;
  const W = 180;
  const img = new Uint8Array(W * 2 * H * 3).fill(40);
  const scale = w.keepAxes ? (W - 10) / w.length / 1.2 : (H - 20) / w.length;
  const yTop = w.keepAxes ? w.length * 0.9 : (1 - w.grip) * w.length;
  const toPx = (u, v, view) => [view * W + W / 2 + u * scale, 10 + (yTop - v) * scale];
  const p = [0, 0, 0];
  for (const view of [0, 1]) {
    for (const mesh of root.listMeshes())
      for (const prim of mesh.listPrimitives()) {
        const pos = prim.getAttribute("POSITION");
        const idx = prim.getIndices();
        const n = idx ? idx.getCount() : pos.getCount();
        for (let t = 0; t < n; t += 3) {
          const tri = [0, 1, 2].map((k) => {
            pos.getElement(idx ? idx.getScalar(t + k) : t + k, p);
            return toPx(view === 0 ? p[0] : p[2], p[1], view);
          });
          const [a, b, c] = tri;
          const minX = Math.max(view * W, Math.floor(Math.min(a[0], b[0], c[0])));
          const maxX = Math.min(view * W + W - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
          const minY = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
          const maxY = Math.min(H - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
          const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
          if (Math.abs(area) < 1e-6) continue;
          for (let py = minY; py <= maxY; py++)
            for (let px = minX; px <= maxX; px++) {
              const w0 = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / area;
              const w1 = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / area;
              if (w0 < 0 || w1 < 0 || w0 + w1 > 1) continue;
              const o = (py * W * 2 + px) * 3;
              img[o] = 200;
              img[o + 1] = 190;
              img[o + 2] = 170;
            }
        }
      }
    // The grip (origin): a red cross.
    const [gx, gy] = toPx(0, 0, view);
    for (let d = -8; d <= 8; d++) {
      for (const [qx, qy] of [
        [gx + d, gy],
        [gx, gy + d],
      ]) {
        const o = (Math.round(qy) * W * 2 + Math.round(qx)) * 3;
        if (o >= 0 && o < img.length) img.set([230, 40, 40], o);
      }
    }
  }
  return sharp(Buffer.from(img), { raw: { width: W * 2, height: H, channels: 3 } })
    .png()
    .toFile(file);
}

/** Normals for a welded primitive: each corner's the area-weighted average of its triangles' (smooth, so the vertices stay shared). */
function smoothNormals(doc, prim) {
  const pos = prim.getAttribute("POSITION");
  const idx = prim.getIndices();
  if (!idx) return;
  const n = new Float32Array(pos.getCount() * 3);
  const a = [0, 0, 0];
  const b = [0, 0, 0];
  const c = [0, 0, 0];
  for (let t = 0; t < idx.getCount(); t += 3) {
    const [i, j, k] = [idx.getScalar(t), idx.getScalar(t + 1), idx.getScalar(t + 2)];
    pos.getElement(i, a);
    pos.getElement(j, b);
    pos.getElement(k, c);
    const f = cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
    for (const v of [i, j, k]) for (let q = 0; q < 3; q++) n[v * 3 + q] += f[q];
  }
  for (let v = 0; v < pos.getCount(); v++) {
    const l = Math.hypot(n[v * 3], n[v * 3 + 1], n[v * 3 + 2]) || 1;
    for (let q = 0; q < 3; q++) n[v * 3 + q] /= l;
  }
  prim.setAttribute("NORMAL", doc.createAccessor().setType("VEC3").setArray(n).setBuffer(pos.getBuffer()));
}

async function build(srcDir, w, previewDir) {
  const doc = await io.read(join(srcDir, w.src));
  const root = doc.getRoot();
  await doc.transform(metalRough());
  await doc.transform(flatten());
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  for (const node of root.listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    transformMesh(mesh, node.getWorldMatrix());
    node.setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]).setScale([1, 1, 1]);
    if (node.getParentNode()) node.getParentNode().removeChild(node);
    scene.addChild(node);
  }
  for (const node of root.listNodes()) if (!node.getMesh() && node.listChildren().length === 0) node.dispose();
  // (`only`: the materials that are the weapon — some downloads come with other props in the same scene.)
  if (w.only) for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) if (!w.only.includes(prim.getMaterial()?.getName())) prim.dispose();
  for (const node of root.listNodes()) {
    if (node.getSkin()) node.setSkin(null); // a skinned part: its vertices as bound, no bones
    if (node.getMesh() && node.getMesh().listPrimitives().length === 0) node.dispose();
  }
  await doc.transform(prune(), dedup(), weld(), joinPrims({ keepNamed: false }));
  layOut(root, w);

  // The look: the colour map (and a glow map) kept; everything else as factors. No glass (transmission is costly): a crystal glows instead.
  for (const mat of root.listMaterials()) {
    const transmission = mat.getExtension("KHR_materials_transmission");
    if (transmission) {
      mat.setExtension("KHR_materials_transmission", null);
      const c = mat.getBaseColorFactor();
      mat.setEmissiveFactor([c[0] * 0.6, c[1] * 0.6, c[2] * 0.6]);
    }
    for (const ext of ["KHR_materials_volume", "KHR_materials_ior", "KHR_materials_specular", "KHR_materials_clearcoat", "KHR_materials_sheen"]) mat.setExtension(ext, null);
    mat.setNormalTexture(null).setOcclusionTexture(null).setMetallicRoughnessTexture(null);
    // (The download's own maps, where the GLB came with the wrong ones in it: its colour, and its glow.)
    if (w.skin) {
      const png = (suffix) => new Uint8Array(readFileSync(join(srcDir, `${w.skin}_${suffix}.png`)));
      mat.setBaseColorTexture(doc.createTexture("skin").setImage(png("D")).setMimeType("image/png")).setBaseColorFactor([1, 1, 1, 1]);
      mat.setEmissiveTexture(doc.createTexture("glow").setImage(png("E")).setMimeType("image/png")).setEmissiveFactor([1, 1, 1]);
    }
    mat.setMetallicFactor(w.metallic).setRoughnessFactor(w.roughness);
    if (mat.getAlphaMode() === "BLEND") mat.setAlphaMode("OPAQUE");
    mat.setDoubleSided(true);
  }
  await doc.transform(prune());

  await MeshoptSimplifier.ready;
  const tris = () => root.listMeshes().reduce((a, m) => a + m.listPrimitives().reduce((b, p) => b + (p.getIndices()?.getCount() ?? p.getAttribute("POSITION").getCount()) / 3, 0), 0);
  const before = tris();
  // Only what the game reads: no tangents (no normal maps), no second UV set.
  for (const mesh of root.listMeshes())
    for (const prim of mesh.listPrimitives()) for (const sem of prim.listSemantics()) if (sem === "TANGENT" || /^TEXCOORD_[1-9]/.test(sem)) prim.setAttribute(sem, null);
  if (before > MAX_TRIS) {
    // Hard-edged normals split every corner and leave the simplifier nothing it may collapse: dropped, welded, thinned, worked out again.
    for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) prim.setAttribute("NORMAL", null);
    await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: MAX_TRIS / before, error: w.error ?? 0.01, lockBorder: false }));
    for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) smoothNormals(doc, prim);
  }
  await doc.transform(prune(), weld());

  doc.createExtension(KHRTextureBasisu).setRequired(true);
  for (const mat of root.listMaterials()) {
    for (const tex of [mat.getBaseColorTexture(), mat.getEmissiveTexture()]) if (tex && tex.getMimeType() !== "image/ktx2") await toKtx2(tex, w.textureSize ?? TEXTURE_SIZE);
  }
  // Anything left that isn't a colour or glow map (another channel's texture an extension still held): gone.
  for (const tex of root.listTextures()) if (tex.getMimeType() !== "image/ktx2") tex.dispose();
  if (previewDir) await preview(root, w, join(previewDir, `${w.id}.png`));
  await doc.transform(prune(), quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 }));
  mkdirSync(OUT, { recursive: true });
  const out = join(OUT, `${w.id}.glb`);
  packLossless(doc);
  await io.write(out, doc);
  console.log(`${w.id}: ${(statSync(join(srcDir, w.src)).size / 1024).toFixed(0)} KB -> ${(statSync(out).size / 1024).toFixed(0)} KB, ${Math.round(before)} -> ${Math.round(tris())} tris`);
}

const args = process.argv.slice(2);
const pi = args.indexOf("--preview");
const previewDir = pi >= 0 ? args.splice(pi, 2)[1] : null;
if (previewDir) mkdirSync(previewDir, { recursive: true });
const only = args.slice(1);
for (const w of WEAPONS) if (only.length === 0 || only.includes(w.id)) await build(args[0], w, previewDir);
