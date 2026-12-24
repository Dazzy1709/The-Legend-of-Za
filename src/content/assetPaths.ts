// src/content/assetPaths.ts
// The one place that knows where asset files live under public/assets/.
// Code never writes "/assets/..." itself — it asks here, so moving or
// adding an asset folder is a change to this file only.
//
//   public/assets/
//     characters/<skin>/<skin>.glb   rigged character models (skins)
//     animations/humanoid/<pack>.glb Mixamo clips shared by every humanoid skin, bundled into packs (npm run animations)
//     weapons/*.glb                  weapon models
//     textures/<set>/textures/*      PBR texture sets (diffuse/normal/roughness)
//     props/                         trees, rocks, furniture and other world objects
//     vehicles/                      vehicle models
//     sounds/{music,sfx,ambience}/   audio files (see content/audio/sounds.ts)
//     environment/                   the lighting environment PBR materials reflect

export const ASSET_ROOT = "/assets";

declare const __ASSET_HASHES__: Record<string, string>;
/** A model's file name with its contents' hash on it (`core.glb?v=…`), so a changed one is never served from an old cache (see vite.config). */
export function versioned(folder: string, file: string): string {
  const v = typeof __ASSET_HASHES__ === "undefined" ? undefined : __ASSET_HASHES__[folder + file];
  return v ? `${file}?v=${v}` : file;
}

/** Folder of a character skin's model, e.g. characterFolder("adam") -> "/assets/characters/adam/". */
export function characterFolder(skin: string): string {
  return `${ASSET_ROOT}/characters/${skin}/`;
}

/** The shared humanoid animation library — every skin uses these clips (they're retargeted onto its skeleton). */
export const HUMANOID_ANIMATIONS_FOLDER = `${ASSET_ROOT}/animations/humanoid/`;

export const WEAPONS_FOLDER = `${ASSET_ROOT}/weapons/`;

export const PROPS_FOLDER = `${ASSET_ROOT}/props/`;

/** The building models (the villages' church and mansion — npm run buildings). */
export const BUILDINGS_FOLDER = `${ASSET_ROOT}/models/buildings/`;

/** The Haze Ruins' ghost (Chapter Five) — "Low Poly Ghost Character" by TheoClarke, CC-BY-4.0 (see CREDITS.md). */
export const GHOST_MODEL = { folder: `${ASSET_ROOT}/props/ghost/`, file: "hazeRuinsGhost.glb" };

/** The wyvern boss (scripts/build-dragon.mjs). */
export const DRAGON_FOLDER = `${ASSET_ROOT}/models/dragon/`;

/** The tree models the wilds, parks and towns are planted with (made by scripts/build-trees.mjs). */
export const TREES_FOLDER = `${ASSET_ROOT}/models/trees/`;
export const VEHICLES_FOLDER = `${ASSET_ROOT}/vehicles/`;

/** A PBR texture set's map folder, e.g. textureSetFolder("asphalt") -> "/assets/textures/asphalt/textures/". */
export function textureSetFolder(name: string): string {
  return `${ASSET_ROOT}/textures/${name}/textures/`;
}

/**
 * One map of a PBR texture set, by its source file name — e.g.
 * textureSetFile("asphalt", "asphalt_02_diff_512.jpg"). What ships is the
 * GPU-compressed .ktx2 made from that JPG/PNG (assets-src/textures, see
 * scripts/compress-textures.mjs): it stays compressed in graphics memory.
 */
export function textureSetFile(name: string, sourceFile: string): string {
  return textureSetFolder(name) + sourceFile.replace(/\.(jpe?g|png)$/i, ".ktx2");
}

/** The image-based lighting environment PBR materials reflect (Babylon's standard one, shipped with the game). */
export const ENVIRONMENT_TEXTURE_URL = `${ASSET_ROOT}/environment/environmentSpecular.env`;

/** An audio file, e.g. soundUrl("sfx/punch.mp3"). */
export function soundUrl(file: string): string {
  return `${ASSET_ROOT}/sounds/${file}`;
}
