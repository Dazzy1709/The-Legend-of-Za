// scripts/build-trees.mjs
// Turns the downloaded tree models (assets-src/models/trees/*.glb) into the
// small, game-ready ones the wilds draw (public/assets/models/trees/*.glb):
//
//  - every node's transform baked in, and the parts joined by material — at
//    most two meshes a tree: its bark and its leaves;
//  - stood on its base at the origin, Y up, exactly 1 m tall (the game sizes
//    each tree itself, see WildsBuilder);
//  - leaves alpha-TESTED (MASK) rather than blended: no sorting, no overdraw
//    pile-up, and they cast proper shadows;
//  - simplified copies of each part for further off: "-lod1" (the middle
//    distance), the sparser "-lod2" (beyond it) and the very sparse "-lod3"
//    (far off in the haze);
//  - only the colour maps kept (and the bark's normal map), shrunk, and
//    stored as KTX2 (KHR_texture_basisu) so they stay compressed on the GPU;
//  - positions and normals quantized (KHR_mesh_quantization).
//
// Run: npm run trees  (needs the dev dependencies @gltf-transform/*, meshoptimizer, sharp, ktx2-encoder)

import { readdirSync, mkdirSync, statSync } from "node:fs";
import { join, basename } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRTextureBasisu } from "@gltf-transform/extensions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { dedup, flatten, join as joinPrims, metalRough, prune, quantize, simplifyPrimitive, weld, getBounds, transformMesh } from "@gltf-transform/functions";
import { MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import { encodeToKTX2 } from "ktx2-encoder";

const SRC = "assets-src/models/trees";
const OUT = "public/assets/models/trees";
/** Largest side of each texture, by what it is. */
const LEAF_SIZE = 512;
const BARK_SIZE = 256;
/** The middle-distance copy keeps about this share of the triangles. */
/** The simplified copies keep about these shares of the leaf cards (and of the bark's triangles). */
// Each copy's cards are a subset of the finer one's (every 2nd, every 4th), left where they are and only a little bigger — so as a tree
// changes copies with distance its crown just thins a little, rather than turning into a different tree.
const LODS = [
  { suffix: "-lod1", leaves: 0.5, bark: 0.5 },
  { suffix: "-lod2", leaves: 0.25, bark: 0.25 },
  // Far off, in the haze, instead of a stand-in cone: every 12th card (still among lod2's), grown to keep the crown's shape.
  { suffix: "-lod3", leaves: 1 / 12, bark: 0.25 },
];

/**
 * Per-file handling where a download isn't the usual bark-plus-leaf-cards tree:
 *  - `solid`: its leaves are real geometry, not cards — thinned for the far copies with the mesh simplifier instead (cards removed
 *    from a solid crown would leave holes);
 *  - `cross`: a single flat cut-out plant — doubled, the copy turned a quarter round, so it reads as a plant from every side;
 *  - `allLeaves`: every material is foliage (drawn double-sided, lit as leaves), `opaque` with no cut-out wanted.
 */
const CONFIG = {
  "lowpoly.glb": { solid: true },
  "weed.glb": { solid: true, cross: true, allLeaves: true, opaque: true },
};

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
// Lossless transport compression (no filters, no extra quantization) — the game's glTF loader decodes it.
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
const packLossless = (doc) => doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });

const decode = async (buffer) => {
  const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data };
};

/** A texture shrunk to `size` and encoded as KTX2 (glTF's own UV convention: not flipped). */
async function toKtx2(texture, size, kind) {
  const png = await sharp(Buffer.from(texture.getImage())).resize(size, size, { fit: "inside", withoutEnlargement: true }).png().toBuffer();
  const common = { imageDecoder: decode, generateMipmap: true, isYFlip: false, isKTX2File: true };
  const options =
    kind === "normal"
      ? { ...common, isUASTC: true, isNormalMap: true, isInputSRGB: false, isPerceptual: false, isSetKTX2SRGBTransferFunc: false, needSupercompression: true, enableRDO: true, rdoQualityLevel: 2 }
      : { ...common, isUASTC: false, isInputSRGB: true, isPerceptual: true, isSetKTX2SRGBTransferFunc: true, qualityLevel: 230, compressionLevel: 2 };
  const ktx = await encodeToKTX2(new Uint8Array(png), options);
  texture.setImage(new Uint8Array(ktx)).setMimeType("image/ktx2");
}

async function build(file) {
  const cfg = CONFIG[file] ?? {};
  const doc = await io.read(join(SRC, file));
  const root = doc.getRoot();
  // Spec-gloss materials (one of the downloads) to metal-rough, which everything reads.
  await doc.transform(metalRough());
  // Bake every node's transform into its mesh, under one root.
  await doc.transform(flatten());
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  for (const node of root.listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = node.getWorldMatrix();
    transformMesh(mesh, m);
    node.setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]).setScale([1, 1, 1]);
    if (node.getParentNode()) node.getParentNode().removeChild(node);
    scene.addChild(node);
  }
  for (const node of root.listNodes()) if (!node.getMesh() && node.listChildren().length === 0) node.dispose();
  await doc.transform(dedup(), weld(), joinPrims({ keepNamed: false }));
  // All the primitives of one material into one mesh, on one node.
  const byMaterial = new Map();
  for (const mesh of root.listMeshes())
    for (const prim of mesh.listPrimitives()) {
      const mat = prim.getMaterial();
      if (!byMaterial.has(mat)) byMaterial.set(mat, []);
      byMaterial.get(mat).push(prim);
    }
  // Stand it on its base, centred, 1 m tall.
  const bounds = getBounds(scene);
  const height = bounds.max[1] - bounds.min[1];
  const cx = (bounds.max[0] + bounds.min[0]) / 2;
  const cz = (bounds.max[2] + bounds.min[2]) / 2;
  const s = 1 / height;
  const normalize = [s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, -cx * s, -bounds.min[1] * s, -cz * s, 1];
  for (const mesh of root.listMeshes()) transformMesh(mesh, normalize);
  if (cfg.cross) {
    // The same plant again, turned a quarter round about its stem.
    const quarter = [0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1];
    for (const mesh of root.listMeshes()) {
      const copy = doc.createMesh(`${mesh.getName()}-cross`);
      for (const original of mesh.listPrimitives()) {
        const prim = original.clone();
        for (const semantic of prim.listSemantics()) prim.setAttribute(semantic, prim.getAttribute(semantic).clone());
        if (prim.getIndices()) prim.setIndices(prim.getIndices().clone());
        copy.addPrimitive(prim);
      }
      transformMesh(copy, quarter);
      for (const prim of copy.listPrimitives()) mesh.addPrimitive(prim);
      copy.dispose();
    }
    await doc.transform(joinPrims({ keepNamed: false }));
  }

  // Materials: leaves cut out (MASK), double-sided; only the colour maps (and the bark's normal map) kept.
  for (const mat of root.listMaterials()) {
    const leaves = cfg.allLeaves || mat.getAlphaMode() !== "OPAQUE" || /lea|branch|leav/i.test(mat.getName());
    mat.setName(leaves ? "leaves" : "bark");
    if (leaves) {
      if (cfg.opaque) mat.setAlphaMode("OPAQUE").setDoubleSided(true);
      else mat.setAlphaMode("MASK").setAlphaCutoff(0.45).setDoubleSided(true);
      mat.setNormalTexture(null);
    }
    for (const ext of ["KHR_materials_specular", "KHR_materials_ior", "KHR_materials_transmission", "KHR_materials_volume", "KHR_materials_clearcoat", "KHR_materials_sheen"])
      mat.setExtension(ext, null);
    mat.setMetallicRoughnessTexture(null).setOcclusionTexture(null).setEmissiveTexture(null);
    mat.setMetallicFactor(0).setRoughnessFactor(0.92);
    const bc = mat.getBaseColorFactor();
    mat.setBaseColorFactor([bc[0], bc[1], bc[2], 1]);
  }
  await doc.transform(prune());

  // Name the meshes after their material, and add the simplified copies.
  await MeshoptSimplifier.ready;
  const meshes = root.listMeshes();
  for (const mesh of meshes) {
    const mat = mesh.listPrimitives()[0]?.getMaterial();
    mesh.setName(mat?.getName() ?? "part");
    for (const node of root.listNodes()) if (node.getMesh() === mesh) node.setName(mesh.getName());
  }
  for (const mesh of meshes) {
    for (const level of LODS) {
      const lod = doc.createMesh(`${mesh.getName()}${level.suffix}`);
      // Its own primitives and vertex data (a cloned mesh would share them), so thinning it leaves the full one alone.
      for (const original of mesh.listPrimitives()) {
        const prim = original.clone();
        for (const semantic of prim.listSemantics()) prim.setAttribute(semantic, prim.getAttribute(semantic).clone());
        if (prim.getIndices()) prim.setIndices(prim.getIndices().clone());
        lod.addPrimitive(prim);
        if (mesh.getName() === "leaves" && !cfg.solid) thinCards(prim, level.leaves * (cfg.leafShare ?? 1));
        else if (mesh.getName() === "bark" && cfg.sloppyBark) {
          const share = cfg.sloppyBark[LODS.indexOf(level)];
          const idx = new Uint32Array(prim.getIndices().getArray());
          const target = Math.floor((idx.length * share) / 3) * 3;
          const [out] = MeshoptSimplifier.simplifySloppy(idx, Float32Array.from(prim.getAttribute("POSITION").getArray()), 3, null, target, 1);
          prim.getIndices().setArray(prim.getAttribute("POSITION").getCount() > 65535 ? out : new Uint16Array(out));
        } else if (cfg.solid && mesh.getName() === "leaves") simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio: Math.max(level.leaves, 0.2), error: 0.05 });
        else simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio: level.bark, error: 0.08 });
      }
      scene.addChild(doc.createNode(lod.getName()).setMesh(lod));
    }
  }
  // The game draws only the copies (one per tree, so trees never change shape as the player moves): the full model goes.
  for (const mesh of meshes) {
    for (const node of root.listNodes()) if (node.getMesh() === mesh) node.dispose();
    mesh.dispose();
  }
  // Drop the vertices the thinned copies no longer use.
  await doc.transform(prune({ keepAttributes: true }), weld());

  // Only what the game reads: no tangents, no second UV set.
  for (const mesh of root.listMeshes())
    for (const prim of mesh.listPrimitives()) for (const sem of prim.listSemantics()) if (sem === "TANGENT" || /^TEXCOORD_[1-9]/.test(sem)) prim.setAttribute(sem, null);
  // Textures to KTX2.
  doc.createExtension(KHRTextureBasisu).setRequired(true);
  for (const mat of root.listMaterials()) {
    const size = mat.getName() === "leaves" ? LEAF_SIZE : BARK_SIZE;
    const base = mat.getBaseColorTexture();
    if (base && base.getMimeType() !== "image/ktx2") await toKtx2(base, size, "color");
    const normal = mat.getNormalTexture();
    if (normal && normal.getMimeType() !== "image/ktx2") await toKtx2(normal, BARK_SIZE, "normal");
  }
  for (const tex of root.listTextures()) if (tex.getMimeType() !== "image/ktx2") tex.dispose();
  const b = getBounds(scene);
  console.log(`  bounds x ${b.min[0].toFixed(2)}..${b.max[0].toFixed(2)} y ${b.min[1].toFixed(2)}..${b.max[1].toFixed(2)} z ${b.min[2].toFixed(2)}..${b.max[2].toFixed(2)}`);
  await doc.transform(prune(), quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 }));

  const outName = basename(file);
  mkdirSync(OUT, { recursive: true });
  packLossless(doc);
  await io.write(join(OUT, outName), doc);
  const tris = (name) =>
    root
      .listMeshes()
      .filter((m) => m.getName() === name)
      .flatMap((m) => m.listPrimitives())
      .reduce((a, p) => a + (p.getIndices()?.getCount() ?? p.getAttribute("POSITION").getCount()) / 3, 0);
  console.log(
    `${outName}: ${(statSync(join(SRC, file)).size / 1024).toFixed(0)} KB -> ${(statSync(join(OUT, outName)).size / 1024).toFixed(0)} KB; height was ${height.toFixed(2)}; tris bark ${tris("bark-lod1")}/${tris("bark-lod2")}, leaves ${tris("leaves-lod1")}/${tris("leaves-lod2")}`,
  );
}

/**
 * Leaves are cards — separate little quads — which a mesh simplifier can't
 * merge. The far copy keeps only about `ratio` of them instead (every
 * n-th, so a sparser copy's cards are always among a fuller one's), each
 * grown a little so the crown keeps some of its fullness from a distance.
 */
function thinCards(prim, ratio) {
  const indices = prim.getIndices();
  const pos = prim.getAttribute("POSITION");
  if (!indices) return;
  const idx = Array.from(indices.getArray());
  // Cards: triangles joined by shared vertices (union-find over vertex ids).
  const parent = new Int32Array(pos.getCount()).map((_, i) => i);
  const find = (v) => (parent[v] === v ? v : (parent[v] = find(parent[v])));
  for (let t = 0; t < idx.length; t += 3) {
    const a = find(idx[t]);
    parent[find(idx[t + 1])] = a;
    parent[find(idx[t + 2])] = a;
  }
  const cards = new Map();
  for (let t = 0; t < idx.length; t += 3) {
    const c = find(idx[t]);
    if (!cards.has(c)) cards.set(c, []);
    cards.get(c).push(t);
  }
  const keepEvery = Math.max(1, Math.round(1 / ratio));
  const grow = 1 + (1 / Math.sqrt(ratio) - 1) * 0.35;
  const out = [];
  const p = [0, 0, 0];
  let n = 0;
  for (const tris of cards.values()) {
    const verts = new Set();
    for (const t of tris) for (let k = 0; k < 3; k++) verts.add(idx[t + k]);
    // A tall piece is no leaf card but the trunk or a bough (some trees have them in the leaves' mesh): always kept, never grown — or the crown floats.
    let lo = Infinity;
    let hi = -Infinity;
    for (const v of verts) {
      pos.getElement(v, p);
      lo = Math.min(lo, p[1]);
      hi = Math.max(hi, p[1]);
    }
    if (hi - lo > 0.3) {
      for (const t of tris) out.push(idx[t], idx[t + 1], idx[t + 2]);
      continue;
    }
    if (n++ % keepEvery !== 0) continue;
    const centre = [0, 0, 0];
    for (const v of verts) {
      pos.getElement(v, p);
      centre[0] += p[0] / verts.size;
      centre[1] += p[1] / verts.size;
      centre[2] += p[2] / verts.size;
    }
    for (const v of verts) {
      pos.getElement(v, p);
      pos.setElement(v, [centre[0] + (p[0] - centre[0]) * grow, centre[1] + (p[1] - centre[1]) * grow, centre[2] + (p[2] - centre[2]) * grow]);
    }
    for (const t of tris) out.push(idx[t], idx[t + 1], idx[t + 2]);
  }
  indices.setArray(pos.getCount() > 65535 ? new Uint32Array(out) : new Uint16Array(out));
}

const only = process.argv.slice(2);
for (const file of readdirSync(SRC).filter((f) => f.endsWith(".glb") && (!only.length || only.includes(f)))) await build(file);
