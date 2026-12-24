// Lossless repack: adds EXT_meshopt_compression (no filters, no extra quantization) to GLBs that lack it.
// Geometry bytes are stored exactly; only the transport is smaller. Usage: node scripts/meshopt-pack.mjs [--dry] files...
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression } from "@gltf-transform/extensions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { readFileSync, statSync, writeFileSync } from "node:fs";
const dry = process.argv.includes("--dry");
const files = process.argv.slice(2).filter((a) => a !== "--dry");
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
let before = 0, after = 0;
for (const f of files) {
  const doc = await io.read(f);
  if (doc.getRoot().listExtensionsUsed().some((e) => e.extensionName === "EXT_meshopt_compression")) continue;
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  const out = await io.writeBinary(doc);
  const old = statSync(f).size;
  if (out.byteLength >= old * 0.97) continue;
  before += old; after += out.byteLength;
  console.log(`${(old / 1024) | 0}k -> ${(out.byteLength / 1024) | 0}k  ${f}`);
  if (!dry) writeFileSync(f, out);
}
console.log(`total ${(before / 1048576).toFixed(2)} MB -> ${(after / 1048576).toFixed(2)} MB`);
