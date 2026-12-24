// scripts/build-props.mjs
// The small things strewn about the land and the villages (assets-src/models/props), for the wilds' own instancing (WildsBuilder's TREE_KINDS):
// each stood on its base at the origin, 1 m tall, one mesh a material named "leaves" or "bark" as the trees' are. Downloads this size come with
// tens of thousands of triangles and 2K maps, and there are hundreds of each about: whole blades and petals are dropped (those left a little bigger,
// so the plant stays as full), the rest simplified, and the maps made small.
//
// The tree pack's file has one tree and no textures: its leaf cards get a cut-out of leaves and its trunk a bark, both drawn here.
//
// Run: node scripts/build-props.mjs

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRTextureBasisu } from "@gltf-transform/extensions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { dedup, flatten, getBounds, join as joinPrims, metalRough, prune, quantize, simplifyPrimitive, transformMesh, weld } from "@gltf-transform/functions";
import { MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import { encodeToKTX2 } from "ktx2-encoder";

const SRC = "assets-src/models/props";
const OUT = "public/assets/models/trees";
const PROPS = [
  { out: "pincushion.glb", src: "orange_pincushion_flower.glb", budget: 620, size: 256 },
  { out: "fescue.glb", src: "green_flowering_blue_fescue_grass.glb", budget: 900, size: 256, grow: 2.2 },
  { out: "agaric.glb", src: "low_poly_fly_agaric.glb", budget: 420, size: 128 },
  { out: "tentA.glb", src: "shopTent1.glb", budget: 1100, size: 512, solid: true },
  { out: "tentB.glb", src: "shopTent2.glb", budget: 1700, size: 512, grow: 1 },
  { out: "hayBale.glb", src: "hay.glb", budget: 420, size: 256, solid: true },
  { out: "hillTower.glb", src: "villageTower3.glb", budget: 4500, size: 512, solid: true },
  // The user's small plants and herbs (they replace most of the old flowers).
  { out: "plantTinyA.glb", src: "Tiny_Plant_02_Static.glb", budget: 4000, size: 256 },
  { out: "plantTinyB.glb", src: "Tiny_Plant_04_Static.glb", budget: 4000, size: 256 },
  { out: "plantTinyC.glb", src: "Tiny_Plant_05_New_Static.glb", budget: 4000, size: 256 },
  { out: "plantAcres.glb", src: "Small_Plant_13_Acres.glb", budget: 4000, size: 256 },
  { out: "bloomRed.glb", src: "Small_Plant_12_Red_A_Static.glb", budget: 4000, size: 256 },
  { out: "bloomPink.glb", src: "Small_Plant_12_Pink_B_Static.glb", budget: 4000, size: 256 },
  { out: "bloomYellow.glb", src: "Small_Plant_12_Yellow_A_Static.glb", budget: 4000, size: 256 },
  { out: "leafPile.glb", src: "Small_Plant_07_Leaf_Pile.glb", budget: 4000, size: 256 },
  // (The rest of the pack, Nov 6: leafy shrubs, more blooms and ground cover — the land's vegetation now.)
  { out: "shrubA.glb", src: "Small_Plant_05_Static.glb", budget: 4000, size: 256 },
  { out: "shrubB.glb", src: "Small_Plant_08_Static.glb", budget: 4000, size: 256 },
  { out: "shrubC.glb", src: "Small_Plant_10_Static.glb", budget: 4000, size: 256 },
  { out: "shrubD.glb", src: "Small_Plant_11_Static.glb", budget: 4000, size: 256 },
  { out: "bloomPinkB.glb", src: "Small_Plant_12_Pink_A_Static.glb", budget: 4000, size: 256 },
  { out: "bloomRedB.glb", src: "Small_Plant_12_Red_B_Static.glb", budget: 4000, size: 256 },
  { out: "bloomYellowB.glb", src: "Small_Plant_12_Yellow_B_Static.glb", budget: 4000, size: 256 },
  { out: "acresB.glb", src: "Small_Plant_10_Acres.glb", budget: 4000, size: 256 },
  { out: "acresC.glb", src: "Small_Plant_11_Acres.glb", budget: 4000, size: 256 },
  { out: "leafPileB.glb", src: "Small_Plant_04_Leaf_Pile.glb", budget: 4000, size: 256 },
  { out: "leafPileC.glb", src: "Small_Plant_05_Leaf_Pile.glb", budget: 4000, size: 256 },
  { out: "plantTinyD.glb", src: "Tiny_Plant_02_New_Static.glb", budget: 4000, size: 256 },
  { out: "plantTinyE.glb", src: "Tiny_Plant_03_Static.glb", budget: 4000, size: 256 },
  { out: "plantTinyF.glb", src: "Tiny_Plant_04_New_Static.glb", budget: 4000, size: 256 },
  { out: "barrel.glb", src: "wooden_barrel.glb", budget: 600, size: 256, solid: true },
  { out: "packTree.glb", src: "realistic_low_poly_trees_pack_19m_fbx.glb", tree: true },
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
const triangles = (prim) => (prim.getIndices()?.getCount() ?? prim.getAttribute("POSITION").getCount()) / 3;

/** Groups of triangles joined by shared corners: a blade, a petal, a card. */
function pieces(prim) {
  const ind = prim.getIndices();
  const pos = prim.getAttribute("POSITION");
  const parent = Int32Array.from({ length: pos.getCount() }, (_, i) => i);
  const find = (x) => {
    while (parent[x] !== x) x = parent[x] = parent[parent[x]];
    return x;
  };
  for (let i = 0; i < ind.getCount(); i += 3) {
    const a = find(ind.getScalar(i));
    parent[find(ind.getScalar(i + 1))] = a;
    parent[find(ind.getScalar(i + 2))] = a;
  }
  const out = new Map();
  for (let i = 0; i < ind.getCount(); i += 3) {
    const k = find(ind.getScalar(i));
    if (!out.has(k)) out.set(k, []);
    out.get(k).push(ind.getScalar(i), ind.getScalar(i + 1), ind.getScalar(i + 2));
  }
  return [...out.values()];
}

let seedValue = 12345;
const rand = () => {
  seedValue = (seedValue * 1664525 + 1013904223) >>> 0;
  return seedValue / 4294967296;
};

/** Keeps about `share` of a primitive's pieces, each kept one grown about its own middle to make up for those gone. */
function thinPieces(prim, share, grow) {
  const pos = prim.getAttribute("POSITION");
  const kept = pieces(prim).filter(() => rand() < share);
  if (!kept.length) return;
  const v = [0, 0, 0];
  const seen = new Set();
  for (const tri of kept) {
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (const i of tri) {
      pos.getElement(i, v);
      for (let k = 0; k < 3; k++) ((lo[k] = Math.min(lo[k], v[k])), (hi[k] = Math.max(hi[k], v[k])));
    }
    const c = lo.map((a, k) => (a + hi[k]) / 2);
    for (const i of new Set(tri)) {
      if (seen.has(i)) continue;
      seen.add(i);
      pos.getElement(i, v);
      pos.setElement(
        i,
        v.map((a, k) => c[k] + (a - c[k]) * grow),
      );
    }
  }
  prim.getIndices().setArray(new Uint32Array(kept.flat()));
}

/** The leaf cut-out: sprays of pointed leaves on nothing, each a shade of its own. */
async function leafTexture() {
  const size = 512;
  let leaves = "";
  for (let i = 0; i < 230; i++) {
    const x = 40 + rand() * (size - 80);
    const y = 40 + rand() * (size - 80);
    const a = rand() * 360;
    const l = 26 + rand() * 30;
    const w = l * 0.36;
    const g = 96 + Math.floor(rand() * 80);
    const fill = `rgb(${Math.floor(g * 0.55 + rand() * 24)},${g},${Math.floor(g * 0.26)})`;
    leaves += `<path transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${a.toFixed(0)})" d="M0 ${-l} Q${w} ${-l * 0.2} 0 ${l} Q${-w} ${-l * 0.2} 0 ${-l}Z" fill="${fill}"/>`;
  }
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">${leaves}</svg>`))
    .png()
    .toBuffer();
}
/** Bark: dark furrows running up it over a grey-brown. */
async function barkTexture() {
  const size = 128;
  const px = Buffer.alloc(size * size * 3);
  const waves = Array.from({ length: 7 }, () => ({ f: 1 + Math.floor(rand() * 9), p: rand() * 6.28, b: rand() * 3, a: 0.4 + rand() }));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      let n = 0;
      for (const w of waves) n += Math.sin(u * w.f * 2 + w.p + Math.sin(v * 2) * w.b) * w.a;
      const t = Math.max(0, Math.min(1, 0.5 + n * 0.16 + (rand() - 0.5) * 0.14));
      const o = (y * size + x) * 3;
      px[o] = 42 + t * 70;
      px[o + 1] = 32 + t * 54;
      px[o + 2] = 24 + t * 38;
    }
  }
  return sharp(px, { raw: { width: size, height: size, channels: 3 } })
    .png()
    .toBuffer();
}

await MeshoptSimplifier.ready;

async function build(p) {
  const doc = await io.read(join(SRC, p.src));
  const root = doc.getRoot();
  await doc.transform(metalRough(), flatten());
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
  // (The tree's two plain materials would come out as one here, and its trunk and leaves with them.)
  if (!p.tree) await doc.transform(dedup(), joinPrims({ keepNamed: false }));
  const b = getBounds(scene);
  const s = 1 / (b.max[1] - b.min[1]);
  const base = [s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, (-(b.max[0] + b.min[0]) / 2) * s, -b.min[1] * s, (-(b.max[2] + b.min[2]) / 2) * s, 1];
  for (const mesh of root.listMeshes()) transformMesh(mesh, base);

  if (p.tree) {
    const [barkPrim, leafPrim] = root
      .listMeshes()
      .flatMap((m) => m.listPrimitives())
      .sort((x, y) => pieces(x).length - pieces(y).length);
    const barkMesh = doc.createMesh("bark").addPrimitive(barkPrim);
    const leafMesh = doc.createMesh("leaves").addPrimitive(leafPrim);
    for (const m of root.listMeshes()) if (m !== barkMesh && m !== leafMesh) m.dispose();
    for (const n of root.listNodes()) n.dispose();
    scene.addChild(doc.createNode("bark").setMesh(barkMesh));
    scene.addChild(doc.createNode("leaves").setMesh(leafMesh));
    // (Each card comes twice, back to back: once does, drawn double-sided.)
    const cards = pieces(leafPrim);
    leafPrim.getIndices().setArray(new Uint32Array(cards.filter((_, i) => i % 2 === 0).flat()));
    const leaf = doc
      .createTexture("leaves")
      .setImage(new Uint8Array(await leafTexture()))
      .setMimeType("image/png");
    const bark = doc
      .createTexture("bark")
      .setImage(new Uint8Array(await barkTexture()))
      .setMimeType("image/png");
    leafPrim
      .getMaterial()
      .setName("leaves")
      .setBaseColorTexture(leaf)
      .setBaseColorFactor([1, 1, 1, 1])
      .setAlphaMode("MASK")
      .setAlphaCutoff(0.45)
      .setDoubleSided(true)
      .setMetallicFactor(0)
      .setRoughnessFactor(0.9);
    barkPrim.getMaterial().setName("bark").setBaseColorTexture(bark).setBaseColorFactor([1, 1, 1, 1]).setMetallicFactor(0).setRoughnessFactor(0.95);
    // (Its trunk and boughs are most of its triangles, and it stands all over the land.)
    simplifyPrimitive(barkPrim, { simplifier: MeshoptSimplifier, ratio: 0.45, error: 0.05, lockBorder: false });
    // The far copy: every third card a little bigger, the trunk and its boughs as sparse as they'll go.
    const addFar = (mesh, thin) => {
      const far = doc.createMesh(`${mesh.getName()}-lod3`);
      const prim = mesh.listPrimitives()[0].clone();
      for (const sem of prim.listSemantics()) prim.setAttribute(sem, prim.getAttribute(sem).clone());
      prim.setIndices(prim.getIndices().clone());
      far.addPrimitive(prim);
      thin(prim);
      scene.addChild(doc.createNode(far.getName()).setMesh(far));
    };
    addFar(leafMesh, (prim) => thinPieces(prim, 0.34, 1.5));
    addFar(barkMesh, (prim) => simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio: 0.45, error: 0.1, lockBorder: false }));
    // (How wide the trunk is at the foot, for its solid: shares of the tree's height.)
    const pos = barkPrim.getAttribute("POSITION");
    const v = [0, 0, 0];
    let r = 0;
    for (let i = 0; i < pos.getCount(); i++) {
      pos.getElement(i, v);
      if (v[1] < 0.05) r = Math.max(r, Math.hypot(v[0], v[2]));
    }
    console.log(
      "trunk radius / height at the foot:",
      r.toFixed(3),
      "uv of a card:",
      (() => {
        const uv = leafPrim.getAttribute("TEXCOORD_0");
        const o = [];
        for (let i = 0; i < 4; i++)
          o.push(
            uv
              .getElement(i, [0, 0])
              .map((a) => +a.toFixed(2))
              .join("/"),
          );
        return o.join(" ");
      })(),
    );
  } else {
    const total = root.listMeshes().reduce((a, m) => a + m.listPrimitives().reduce((c, q) => c + triangles(q), 0), 0);
    for (const mesh of root.listMeshes()) {
      for (const prim of mesh.listPrimitives()) {
        const share = Math.min(1, p.budget / total);
        const count = pieces(prim).length;
        if (share < 1 && !p.solid && count > 12) {
          // Down to twice the budget by whole pieces, then simplified the rest of the way.
          const dropShare = Math.min(1, share * 2);
          thinPieces(prim, dropShare, p.grow ?? Math.min(1.5, Math.sqrt(1 / dropShare)));
          simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio: 0.5, error: 0.04, lockBorder: false });
        } else if (share < 1) simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio: share, error: 0.05, lockBorder: false });
      }
      mesh.setName(mesh.listPrimitives()[0].getMaterial()?.getAlphaMode() === "MASK" ? "leaves" : "bark");
    }
    for (const mat of root.listMaterials()) {
      const cut = mat.getAlphaMode() !== "OPAQUE";
      mat.setName(cut ? "leaves" : "bark");
      if (cut) mat.setAlphaMode("MASK").setAlphaCutoff(0.4).setDoubleSided(true);
      mat.setMetallicFactor(0).setRoughnessFactor(0.9);
    }
  }
  for (const mat of root.listMaterials()) {
    for (const ext of [
      "KHR_materials_specular",
      "KHR_materials_ior",
      "KHR_materials_transmission",
      "KHR_materials_volume",
      "KHR_materials_clearcoat",
      "KHR_materials_sheen",
      "KHR_materials_pbrSpecularGlossiness",
    ])
      mat.setExtension(ext, null);
    mat.setMetallicRoughnessTexture(null).setOcclusionTexture(null).setEmissiveTexture(null).setNormalTexture(null);
  }
  await doc.transform(prune({ keepAttributes: true }), weld());
  for (const mesh of root.listMeshes())
    for (const prim of mesh.listPrimitives()) for (const sem of prim.listSemantics()) if (sem === "TANGENT" || /^TEXCOORD_[1-9]/.test(sem) || /^COLOR_/.test(sem)) prim.setAttribute(sem, null);
  doc.createExtension(KHRTextureBasisu).setRequired(true);
  for (const tex of root.listTextures()) await toKtx2(tex, p.size ?? 512);
  await doc.transform(prune(), quantize({ pattern: /^(NORMAL|TEXCOORD_0)$/, quantizeNormal: 10, quantizeTexcoord: 12 }));
  mkdirSync(OUT, { recursive: true });
  packLossless(doc);
  await io.write(join(OUT, p.out), doc);
  const fin = getBounds(scene);
  console.log(
    `${p.out}: tris ${root
      .listMeshes()
      .map((m) => m.getName() + " " + m.listPrimitives().reduce((a, q) => a + triangles(q), 0))
      .join(", ")}; ${(fin.max[0] - fin.min[0]).toFixed(2)} x ${(fin.max[1] - fin.min[1]).toFixed(2)} x ${(fin.max[2] - fin.min[2]).toFixed(2)}`,
  );
}

const only = process.argv.slice(2);
for (const p of PROPS) if (!only.length || only.includes(p.out)) await build(p);
