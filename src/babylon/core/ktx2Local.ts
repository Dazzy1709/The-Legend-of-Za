// src/babylon/core/ktx2Local.ts
// The KTX2 texture decoder and its transcoders, shipped with the game (public/ktx2, babylonjs-ktx2decoder 9.37.2 to match the engine)
// instead of fetched from cdn.babylonjs.com at every start — on phones and tablets that fetch could fail or come late, and every
// compressed texture fell back to a plain surface. Imported once, before any texture loads.

import { KhronosTextureContainer2 } from "@babylonjs/core";

const at = (file: string) => new URL(`${import.meta.env.BASE_URL}ktx2/${file}`, window.location.href).href;

KhronosTextureContainer2.URLConfig = {
  jsDecoderModule: at("babylon.ktx2Decoder.js"),
  wasmUASTCToASTC: at("uastc_astc.wasm"),
  wasmUASTCToBC7: at("uastc_bc7.wasm"),
  wasmUASTCToRGBA_UNORM: at("uastc_rgba8_unorm_v2.wasm"),
  wasmUASTCToRGBA_SRGB: at("uastc_rgba8_srgb_v2.wasm"),
  wasmUASTCToR8_UNORM: at("uastc_r8_unorm.wasm"),
  wasmUASTCToRG8_UNORM: at("uastc_rg8_unorm.wasm"),
  jsMSCTranscoder: at("msc_basis_transcoder.js"),
  wasmMSCTranscoder: at("msc_basis_transcoder.wasm"),
  wasmZSTDDecoder: at("zstddec.wasm"),
};
