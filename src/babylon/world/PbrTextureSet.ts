// src/babylon/world/PbrTextureSet.ts
//
// Loads a real, downloaded PBR texture set (the diffuse/normal/roughness
// trio) into a proper Babylon PBRMaterial — for materials where a real
// photographed texture is available, as an alternative to the fully
// procedural canvas textures in TextureFactory.ts.
//
// The maps are named by their source files, but what loads is the
// GPU-compressed .ktx2 made from each (see textureSetFile and
// scripts/compress-textures.mjs — run `npm run textures` after adding or
// changing a set). Source layout, as downloaded e.g. from Poly Haven:
//   assets-src/textures/<name>/textures/<name>_diff_<res>.jpg
//   public/textures/<name>/textures/<name>_nor_gl_<res>.png   (or .exr)
//   public/textures/<name>/textures/<name>_rough_<res>.jpg    (or .png/.exr)
//   public/textures/<name>/<name>_<res>.mtlx                 (not used —
//     see note below)
//
// The .mtlx (MaterialX) file that normally ships alongside these texture
// sets is deliberately NOT parsed here. It's an XML node-graph description
// of the exact same standard_surface shader a PBRMaterial already
// expresses natively — checked the actual file contents rather than
// assuming, and it's just referencing the same diff/rough/normal/disp
// images by name. Writing an XML MaterialX interpreter to reproduce a
// result Babylon's own PBRMaterial already produces directly would add a
// real chunk of complexity for zero visual benefit.
//
// Also worth knowing: any `.exr` source files should be converted to
// `.png` before use here. Verified this isn't optional — Babylon's EXR
// decoder does support several compression modes (PIZ/ZIP/RLE/PXR24) but
// silently produces a 0×0 empty result (no error thrown) for DWAA
// compression, which is Poly Haven's own default for their EXR exports.
// Decoded the same files successfully with OpenCV outside the browser and
// re-exported as PNG, which is what actually ships in the texture folders
// this loader expects.

import { PBRMaterial, Scene, Texture } from "@babylonjs/core";
import { textureSetFile } from "../../content/assetPaths";

export interface PbrTextureSetOptions {
  /** Folder name under public/assets/textures/, e.g. "asphalt" for assets/textures/asphalt/textures/*. */
  name: string;
  /** Filename of the diffuse/albedo map, relative to the set's textures/ folder. */
  diffuseFile: string;
  /** Filename of the OpenGL-convention (Y+) normal map. Must be a browser-loadable format — see the note above about .exr. Omit for sets that don't ship one. */
  normalFile?: string;
  /** Filename of the roughness map (grayscale, or any RGB image where R=G=B is fine — only the green channel is read). Omit for sets that don't ship one; the surface is then fully rough. */
  roughnessFile?: string;
  /** How many times the texture repeats across the surface's UV space — tune per-mesh, since a road strip and a wide park square need very different tiling density. */
  uScale?: number;
  vScale?: number;
}

/** Builds a real PBRMaterial from a downloaded diffuse/normal/roughness texture trio. */
/** Where a material's colour map goes when it's (re)loaded, if not into its own slot (see TriplanarAlbedo). */
export const albedoTargets = new WeakMap<PBRMaterial, (tex: Texture | null) => void>();

export function createPbrTextureSetMaterial(scene: Scene, opts: PbrTextureSetOptions): PBRMaterial {
  const uScale = opts.uScale ?? 8;
  const vScale = opts.vScale ?? 8;
  const mat = new PBRMaterial(`pbr-${opts.name}`, scene);

  /**
   * One map into its slot. A map that fails to load (on a phone, the first run's KTX2 transcoder not ready yet, or memory tight) is
   * tried again a moment later, twice; failing that, the slot's emptied — the surface plain but drawn. (A material waiting on a map
   * that never arrives isn't drawn at all: the ground went see-through.)
   */
  const load = (file: string, assign: (tex: Texture | null) => void, tries = 0, level = 1) => {
    // (A retry goes into its slot only once it's in: meanwhile the surface is drawn plain — a slot waiting on a map isn't drawn at all.)
    const retry = tries > 0;
    const tex: Texture = new Texture(textureSetFile(opts.name, file), scene, undefined, undefined, undefined, retry ? () => assign(tex) : undefined, () => {
      const was = tex.level; // (a normal map's strength, set by whoever made the material)
      if (!retry) assign(null); // (the surface drawn plain while it's tried again)
      setTimeout(
        () => {
          tex.dispose();
          if (tries < TEXTURE_RETRIES) load(file, assign, tries + 1, was);
        },
        RETRY_DELAYS_MS[Math.min(tries, RETRY_DELAYS_MS.length - 1)],
      );
    });
    tex.level = level;
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;
    tex.uScale = uScale;
    tex.vScale = vScale;
    // Ground and walls are mostly seen at a slant: higher anisotropic filtering keeps them sharp into the distance (cheap with compressed textures).
    tex.anisotropicFilteringLevel = 8;
    if (!retry) assign(tex);
  };

  // (Through albedoTargets: a material whose colour map's been taken over — laid on from three sides — gets the retried one there.)
  load(opts.diffuseFile, (t) => {
    const to = albedoTargets.get(mat);
    if (to) to(t);
    else mat.albedoTexture = t;
  });
  if (opts.normalFile) load(opts.normalFile, (t) => (mat.bumpTexture = t));

  // A dedicated (not glTF-style packed ORM) roughness texture: route it
  // through the metallic/roughness texture slot, reading roughness from
  // its green channel specifically — verified this is the correct,
  // intended API for exactly this case (not a metalness/ORM texture) by
  // checking PBRMaterial's own source rather than assuming: metalness
  // stays a plain scalar (reading from the texture's blue channel
  // defaults to off, confirmed directly), so this can't accidentally make
  // a non-metal surface like asphalt or grass reflective.
  if (opts.roughnessFile) {
    load(opts.roughnessFile, (t) => (mat.metallicTexture = t));
    mat.useRoughnessFromMetallicTextureGreen = true;
  }
  mat.metallic = 0;
  mat.roughness = 1; // neutral multiplier — use the texture's own values as-is, don't scale them down

  return mat;
}

/**
 * How many more times a map that failed to load is tried, and how long after each failure. Generous: on a phone's very first start
 * (nothing cached, the texture decoder itself still arriving) the ground's maps failed — and after two quick tries they were given
 * up on for good, the land outside the city drawn without its texture all game. Now they're tried for about a minute and a half.
 */
const TEXTURE_RETRIES = 9;
const RETRY_DELAYS_MS = [1200, 2400, 4000, 6000, 8000, 10_000, 15_000, 20_000, 25_000];
