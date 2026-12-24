// scripts/compress-textures.mjs
// Turns the PBR texture sets' JPG/PNG maps (assets-src/textures/<set>/textures/*)
// into GPU-compressed KTX2 files (public/assets/textures/<set>/textures/*.ktx2).
//
// Why: a 1024px JPG becomes 5.3 MB of graphics memory once decoded; the same
// map as KTX2 stays compressed on the GPU (ASTC/ETC2/BC on the device) —
// a quarter to an eighth of that, which is what keeps phones from running
// out of memory. Colour and normal maps use UASTC (near-lossless); the
// subtle roughness and alpha masks use the smaller ETC1S.
//
// Run: npm run textures  (needs the dev dependencies ktx2-encoder and sharp)

import { readdirSync, mkdirSync, writeFileSync, statSync, existsSync } from "node:fs";
import { join, extname, basename } from "node:path";
import sharp from "sharp";
import { encodeToKTX2 } from "ktx2-encoder";

const SRC = "assets-src/textures";
const OUT = "public/assets/textures";
/** Maps nothing in the game asks for, moved out of public (they'd only be downloaded for nothing): never made again. */
const UNUSED = "assets-src/unused-public/assets/textures";

const decode = async (buffer) => {
  const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data };
};

/**
 * Roofs, seen from the street below and mostly from afar: at half size (512px — the files keep their "_1k" names, which the
 * game asks for). A quarter of the download and of the graphics memory, and no difference at the distance they're seen from.
 */
const HALF_SIZE_SETS = /roof/;
const HALF_SIZE = 512;

/**
 * Soft, low-detail sets (snow) and the ground and wood sets laid over the world in 2026-10 (grass, rock, beach, cobbles, the village
 * houses' woods): colour as the much smaller ETC1S, normals with stronger RDO — a fraction of the download, and the difference
 * doesn't show on them.
 */
const SOFT_SETS = /^(snow_|grass_strip|grass_patchy|flowers|grass_ground|rocky_terrain_03|aerial_beach_01|rock_face_03|rough_wood|worn_planks|beam_wall_01|cobblestone_floor_0[14]|rock_tile_floor)/;

function optionsFor(file) {
  // Flipped while encoding, so the KTX2 lands on the GPU the same way up the JPG/PNG did (Babylon flips those as they load).
  const common = { imageDecoder: decode, generateMipmap: true, isYFlip: true, isKTX2File: true, isSetKTX2SRGBTransferFunc: false };
  const soft = SOFT_SETS.test(file);
  if (/_nor_gl_/.test(file))
    return { ...common, isUASTC: true, isNormalMap: true, isInputSRGB: false, isPerceptual: false, needSupercompression: true, enableRDO: true, rdoQualityLevel: soft ? 3 : 1 };
  if (soft) return { ...common, isUASTC: false, isInputSRGB: true, isPerceptual: true, isSetKTX2SRGBTransferFunc: true, qualityLevel: 200, compressionLevel: 2 };
  if (/_(rough|alpha|arm|ao)_/.test(file)) return { ...common, isUASTC: false, isInputSRGB: false, isPerceptual: false, qualityLevel: 160, compressionLevel: 2 };
  // Colour maps are marked sRGB, which is how Babylon knows to treat them like the JPGs (it reads the file's own transfer function).
  return { ...common, isUASTC: true, isInputSRGB: true, isPerceptual: true, isSetKTX2SRGBTransferFunc: true, needSupercompression: true, enableRDO: true, rdoQualityLevel: 1 };
}

let before = 0,
  after = 0;
for (const set of readdirSync(SRC)) {
  const dir = join(SRC, set, "textures");
  if (!existsSync(dir)) continue;
  for (const file of readdirSync(dir)) {
    if (![".jpg", ".jpeg", ".png"].includes(extname(file).toLowerCase())) continue;
    // (Height and spec maps: nothing in the game reads them — nor what's been set aside as unused, see assets-src/unused-public.)
    if (/_(disp|height|spec)_/.test(file)) continue;
    const src = join(dir, file);
    const outDir = join(OUT, set, "textures");
    const out = join(outDir, basename(file, extname(file)) + ".ktx2");
    if (existsSync(join(UNUSED, set, "textures", basename(out)))) continue;
    if (existsSync(out) && statSync(out).mtimeMs > statSync(src).mtimeMs) continue; // up to date
    mkdirSync(outDir, { recursive: true });
    const { readFileSync } = await import("node:fs");
    const image = HALF_SIZE_SETS.test(set) ? await sharp(readFileSync(src)).resize(HALF_SIZE, HALF_SIZE, { fit: "inside", withoutEnlargement: true }).png().toBuffer() : readFileSync(src);
    const ktx = await encodeToKTX2(new Uint8Array(image), optionsFor(file));
    writeFileSync(out, ktx);
    before += statSync(src).size;
    after += ktx.byteLength;
    console.log(`${join(set, file)} -> ${(ktx.byteLength / 1024).toFixed(0)} KB`);
  }
}
if (before) console.log(`\n${(before / 1048576).toFixed(1)} MB of JPG/PNG -> ${(after / 1048576).toFixed(1)} MB of KTX2`);
else console.log("All textures up to date.");
