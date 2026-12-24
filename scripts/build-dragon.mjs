// scripts/build-dragon.mjs
// The wyvern boss's files, made ready for the web: assets-src/models/dragon -> public/assets/models/dragon.
// Its shape, skeleton and animations go through untouched (packed without loss) — the hitboxes and the enemy script depend on them.
// Only its pictures change: as JPGs they'd take ~235 MB of graphics memory once unpacked, so they become KTX2, which stays compressed
// there. Phones get a copy with smaller ones (dragon.phone.glb).
//
// Run: npm run dragon

import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { NodeIO } from "@gltf-transform/core";
import { EXTMeshoptCompression, KHRTextureBasisu } from "@gltf-transform/extensions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";
import { encodeToKTX2 } from "ktx2-encoder";

const SRC = "assets-src/models/dragon/";
const OUT = "public/assets/models/dragon/";

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRTextureBasisu]).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
mkdirSync(OUT, { recursive: true });

const imageDecoder = async (buffer) => {
  const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data };
};

/** One picture at `share` of its size, as KTX2. (Normal maps in the finer format: in the coarse one the scales go blocky.) */
async function toKtx2(texture, share) {
  const [w, h] = texture.getSize();
  const normal = /_normal$/.test(texture.getName());
  const colour = /_(color|emissive)$/.test(texture.getName());
  const png = await sharp(Buffer.from(texture.getImage())).resize(w * share, h * share).png().toBuffer();
  const common = { imageDecoder, generateMipmap: true, isYFlip: false, isKTX2File: true, isInputSRGB: colour, isPerceptual: colour, isSetKTX2SRGBTransferFunc: colour };
  const options = normal ? { ...common, isUASTC: true, isNormalMap: true, needSupercompression: true, enableRDO: true, rdoQualityLevel: 2 } : { ...common, isUASTC: false, qualityLevel: 230, compressionLevel: 2 };
  texture.setImage(new Uint8Array(await encodeToKTX2(new Uint8Array(png), options))).setMimeType("image/ktx2");
}

async function pack(src, out, share) {
  const doc = await io.read(SRC + src);
  for (const t of doc.getRoot().listTextures()) await toKtx2(t, share(t.getName()));
  if (doc.getRoot().listTextures().length) doc.createExtension(KHRTextureBasisu).setRequired(true);
  // (QUANTIZE packs the numbers exactly as they are; FILTER would round them.)
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await io.write(OUT + out, doc);
  console.log(out, (statSync(OUT + out).size / 1e6).toFixed(1), "MB");
}

// (Its glow is a few soft patches: half size is plenty.)
await pack("dragon.glb", "dragon.glb", (n) => (/_emissive$/.test(n) ? 0.25 : /_orm$/.test(n) ? 0.5 : 1));
await pack("dragon.glb", "dragon.phone.glb", (n) => (/_emissive$/.test(n) ? 0.125 : /_orm$/.test(n) ? 0.25 : 0.5));
await pack("dragon_lods.glb", "dragon_lods.glb", () => 1);
writeFileSync(OUT + "dragon.clips.json", JSON.stringify(JSON.parse(readFileSync(SRC + "dragon.clips.json", "utf8"))));
