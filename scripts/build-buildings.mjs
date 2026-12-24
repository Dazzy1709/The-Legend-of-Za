// scripts/build-buildings.mjs
// Turns the downloaded building models (assets-src/models/buildings/*.glb — the villages' church and mansion) into small, game-ready
// ones (public/assets/models/buildings/*.glb), as build-trees does the trees:
//
//  - every node's transform baked in, and the parts joined by material — a mesh per material;
//  - stood on its base at the origin, Y up, centred, at its own size in metres (the game turns and places it — see TownBuilder);
//  - thinned with the mesh simplifier (to BUDGET triangles at most), and a much sparser "-far" copy for further off;
//  - only the colour maps kept (and normal maps, smaller), shrunk and stored as KTX2 so they stay compressed on the GPU;
//  - positions, normals and UVs quantized.
//
// Run: npm run buildings

import { readdirSync, mkdirSync, statSync } from "node:fs";
import { join, basename } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRTextureBasisu } from "@gltf-transform/extensions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { dedup, flatten, join as joinPrims, metalRough, prune, quantize, simplifyPrimitive, weld, getBounds, transformMesh } from "@gltf-transform/functions";
import { MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import { encodeToKTX2 } from "ktx2-encoder";

const SRC = "assets-src/models/buildings";
const OUT = "public/assets/models/buildings";
/** The most triangles the full copy keeps, and the share of those the far copy keeps. */
const BUDGET = 12000;
/** A small thing needs far less, and there are dozens of them. */
const BUDGET_OF = { "well.glb": 3200, "craftHouse.glb": 5000, "house3.glb": 5000, "houseRow.glb": 5000, "villageTower1.glb": 4500, "villageTower2.glb": 4500, "villageTower3.glb": 4500, "highHouse.glb": 5000, "cottage.glb": 5000, "cottageTall.glb": 5000, "smallHouse.glb": 4500, "stoneCottage.glb": 5500, "headshop.glb": 18000, "farmhouse.glb": 9000 };
const FAR_SHARE = 0.18;
const COLOUR_SIZE = 512;
/** A model whose walls are one big picture needs more of it (its plaster and stone came out a blur). */
const COLOUR_SIZE_OF = { "highHouse.glb": 1024, "craftHouse.glb": 1024, "house3.glb": 1024, "houseRow.glb": 1024, "coffeeshop.glb": 1024, "villageTower1.glb": 1024, "villageTower2.glb": 1024, "villageTower3.glb": 1024, "cottage.glb": 1024, "cottageTall.glb": 1024, "smallHouse.glb": 1024, "stoneCottage.glb": 1024, "tower.glb": 1024, "headshop.glb": 1024, "farmhouse.glb": 1024 };
const NORMAL_SIZE = 256;
/** Parts a model brings that the game doesn't want (the headshop's baked ground plate), by material name. */
const DROP_OF = { "headshop.glb": /^GroundMat/ };

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
// Lossless transport compression (no filters, no extra quantization) — the game's glTF loader decodes it.
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
const packLossless = (doc) => doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });

const decode = async (buffer) => {
  const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data };
};

async function toKtx2(texture, size, kind) {
  const png = await sharp(Buffer.from(texture.getImage())).resize(size, size, { fit: "inside", withoutEnlargement: true }).png().toBuffer();
  const common = { imageDecoder: decode, generateMipmap: true, isYFlip: false, isKTX2File: true };
  const options =
    kind === "normal"
      ? { ...common, isUASTC: true, isNormalMap: true, isInputSRGB: false, isPerceptual: false, isSetKTX2SRGBTransferFunc: false, needSupercompression: true, enableRDO: true, rdoQualityLevel: 2 }
      : { ...common, isUASTC: false, isInputSRGB: true, isPerceptual: true, isSetKTX2SRGBTransferFunc: true, qualityLevel: 200, compressionLevel: 2 };
  const ktx = await encodeToKTX2(new Uint8Array(png), options);
  texture.setImage(new Uint8Array(ktx)).setMimeType("image/ktx2");
}

const triangles = (mesh) => mesh.listPrimitives().reduce((a, p) => a + (p.getIndices()?.getCount() ?? p.getAttribute("POSITION").getCount()) / 3, 0);

async function build(file) {
  const doc = await io.read(join(SRC, file));
  const root = doc.getRoot();
  await doc.transform(metalRough(), flatten());
  if (DROP_OF[file]) for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) if (DROP_OF[file].test(p.getMaterial()?.getName() ?? "")) p.dispose();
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
  await doc.transform(dedup(), weld(), joinPrims({ keepNamed: false }));
  // Stand it on its base, centred (its size kept).
  const bounds = getBounds(scene);
  const cx = (bounds.max[0] + bounds.min[0]) / 2;
  const cz = (bounds.max[2] + bounds.min[2]) / 2;
  const toBase = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -cx, -bounds.min[1], -cz, 1];
  for (const mesh of root.listMeshes()) transformMesh(mesh, toBase);
  // Materials: plain, opaque (or cut out), only the colour and normal maps.
  for (const mat of root.listMaterials()) {
    for (const ext of ["KHR_materials_specular", "KHR_materials_ior", "KHR_materials_transmission", "KHR_materials_volume", "KHR_materials_clearcoat", "KHR_materials_sheen"])
      mat.setExtension(ext, null);
    mat.setMetallicRoughnessTexture(null).setOcclusionTexture(null).setEmissiveTexture(null);
    mat.setMetallicFactor(0).setRoughnessFactor(0.9);
    if (mat.getAlphaMode() === "BLEND") mat.setAlphaMode("MASK").setAlphaCutoff(0.4);
  }
  // Thinned to the budget, and a far copy.
  await MeshoptSimplifier.ready;
  const total = root.listMeshes().reduce((a, m) => a + triangles(m), 0);
  const ratio = Math.min(1, (BUDGET_OF[file] ?? BUDGET) / total);
  const meshes = root.listMeshes();
  for (const mesh of meshes) {
    const far = doc.createMesh(`${mesh.getName() || "part"}-far`);
    for (const original of mesh.listPrimitives()) {
      const prim = original.clone();
      for (const semantic of prim.listSemantics()) prim.setAttribute(semantic, prim.getAttribute(semantic).clone());
      if (prim.getIndices()) prim.setIndices(prim.getIndices().clone());
      far.addPrimitive(prim);
      simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio: ratio * FAR_SHARE, error: file === "highHouse.glb" ? 0.6 : file === "headshop.glb" ? 0.03 : 0.12, lockBorder: false });
    }
    scene.addChild(doc.createNode(far.getName()).setMesh(far));
    if (ratio < 1) for (const prim of mesh.listPrimitives()) simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio, error: 0.012, lockBorder: false });
  }
  await doc.transform(prune({ keepAttributes: true }), weld());
  for (const mesh of root.listMeshes())
    for (const prim of mesh.listPrimitives()) for (const sem of prim.listSemantics()) if (sem === "TANGENT" || /^TEXCOORD_[1-9]/.test(sem) || /^COLOR_/.test(sem)) prim.setAttribute(sem, null);
  doc.createExtension(KHRTextureBasisu).setRequired(true);
  const done = new Set();
  for (const mat of root.listMaterials()) {
    const base = mat.getBaseColorTexture();
    if (base && !done.has(base)) {
      done.add(base);
      await toKtx2(base, COLOUR_SIZE_OF[file] ?? COLOUR_SIZE, "color");
    }
    const normal = mat.getNormalTexture();
    if (normal && !done.has(normal)) {
      done.add(normal);
      await toKtx2(normal, NORMAL_SIZE, "normal");
    }
  }
  for (const tex of root.listTextures()) if (tex.getMimeType() !== "image/ktx2") tex.dispose();
  // (Positions left as they are: quantized, each part would carry its own scale and offset on its node — and the game places the parts as
  // instances, by their own transforms.)
  await doc.transform(prune(), quantize({ pattern: /^(NORMAL|TEXCOORD_0)$/, quantizeNormal: 10, quantizeTexcoord: 12 }));
  mkdirSync(OUT, { recursive: true });
  packLossless(doc);
  await io.write(join(OUT, basename(file)), doc);
  const b = getBounds(scene);
  const near = root.listMeshes().filter((m) => !m.getName().endsWith("-far"));
  const farMeshes = root.listMeshes().filter((m) => m.getName().endsWith("-far"));
  console.log(
    `${file}: ${(statSync(join(SRC, file)).size / 1024).toFixed(0)} KB -> ${(statSync(join(OUT, basename(file))).size / 1024).toFixed(0)} KB; ` +
      `${near.length} meshes, tris ${near.reduce((a, m) => a + triangles(m), 0)} (far ${farMeshes.reduce((a, m) => a + triangles(m), 0)}); ` +
      `size ${(b.max[0] - b.min[0]).toFixed(1)} x ${(b.max[1] - b.min[1]).toFixed(1)} x ${(b.max[2] - b.min[2]).toFixed(1)} m`,
  );
}

const only = process.argv.slice(2);
for (const file of readdirSync(SRC).filter((f) => f.endsWith(".glb") && (!only.length || only.includes(f)))) await build(file);
