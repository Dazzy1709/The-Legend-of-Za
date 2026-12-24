// scripts/normals-from-height.mjs
// A normal map (OpenGL convention: green up — the "_nor_gl_" files the game reads) worked out from a texture set's height map
// ("_disp_"), for sets whose own normal map came only as an .exr nothing here can read (DWAA-compressed — Blender can, though: the
// real maps, converted with it, replaced these for rough_wood, beam_wall_01, rock_face_03, cobblestone_floor_01/04 and grass_ground): the slope of the height
// across and down each pixel (a Sobel filter, wrapped at the edges so it still tiles), scaled so its steepest 2% of slopes tilt to
// about `strength` (rise over run — 0.8 is a good relief).
//
// Run: node scripts/normals-from-height.mjs <disp.png> <out_nor_gl.png> [strength=0.8] [size]

import sharp from "sharp";

const [src, out, strengthArg, sizeArg] = process.argv.slice(2);
if (!src || !out) {
  console.error("usage: node scripts/normals-from-height.mjs <disp.png> <out_nor_gl.png> [strength] [size]");
  process.exit(1);
}
const strength = Number(strengthArg ?? 0.8);
let image = sharp(src).greyscale();
if (sizeArg) image = image.resize(Number(sizeArg), Number(sizeArg));
const { data, info } = await image.raw({ depth: "ushort" }).toBuffer({ resolveWithObject: true });
const w = info.width;
const h = info.height;
const channels = info.channels;
const max = data.BYTES_PER_ELEMENT === 2 || data.length === w * h * channels * 2 ? 65535 : 255;
const heights = new Float32Array(w * h);
const view = data.length === w * h * channels * 2 ? new Uint16Array(data.buffer, data.byteOffset, w * h * channels) : data;
for (let i = 0; i < w * h; i++) heights[i] = view[i * channels] / max;
const at = (x, y) => heights[((y + h) % h) * w + ((x + w) % w)];
const gx = new Float32Array(w * h);
const gy = new Float32Array(w * h);
for (let y = 0; y < h; y++) {
  for (let x = 0; x < w; x++) {
    const i = y * w + x;
    gx[i] = at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
    gy[i] = at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
  }
}
// (The scale: the 98th percentile of the slopes brought to `strength`.)
const mags = Array.from({ length: w * h }, (_, i) => Math.hypot(gx[i], gy[i])).sort((a, b) => a - b);
const scale = strength / (mags[Math.floor(mags.length * 0.98)] || 1);
const outBuf = Buffer.alloc(w * h * 3);
for (let i = 0; i < w * h; i++) {
  // Image rows run down; OpenGL normal maps have green pointing up the image.
  let nx = -gx[i] * scale;
  let ny = gy[i] * scale;
  let nz = 1;
  const len = Math.hypot(nx, ny, nz);
  nx /= len;
  ny /= len;
  nz /= len;
  outBuf[i * 3] = Math.round((nx * 0.5 + 0.5) * 255);
  outBuf[i * 3 + 1] = Math.round((ny * 0.5 + 0.5) * 255);
  outBuf[i * 3 + 2] = Math.round((nz * 0.5 + 0.5) * 255);
}
await sharp(outBuf, { raw: { width: w, height: h, channels: 3 } })
  .png()
  .toFile(out);
console.log(`${out}: ${w}x${h}, strength ${strength} (scale ${scale.toFixed(1)})`);
