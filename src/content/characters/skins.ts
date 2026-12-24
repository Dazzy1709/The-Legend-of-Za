// src/content/characters/skins.ts
// Every character model (skin) in the game. To add one: put its rigged
// .glb in public/assets/characters/<id>/ and add an entry below — it
// plays every clip in the shared animation library automatically.

import { characterFolder } from "../assetPaths";

/**
 * Every "skin" (base mesh + skeleton) a SkeletalCharacter can be built
 * from — the model file/folder, plus its own import scale, since a
 * different model asset isn't guaranteed to be modeled at the same
 * real-world scale the ninja rig happens to be. Add a new skin here by
 * giving it a folder under public/assets/characters/ (see content/assetPaths.ts) with the
 * model file inside it (matching modelFile) — nothing else about this
 * file needs to change, since every skin still shares the exact same
 * animation clip library (content/animations/humanoidAnimations.ts):
 * animations are retargeted onto *whichever* skeleton a given character
 * instance has, they aren't tied to one specific model, so adding a
 * skin never means adding new animation files too, as long as its
 * skeleton uses the same Mixamo-style "mixamorig:" bone naming the
 * animation clips themselves were baked against.
 */
export interface CharacterSkinDef {
  baseUrl: string;
  modelFile: string;
  /** Matches NINJA_IMPORT_SCALE's own role — brings this skin's own modeled scale in line with the rest of this world's props/terrain. Not guaranteed to be the same number as another skin's own scale, since that depends entirely on how each model was originally authored. */
  importScale: number;
  /** The root/hip and ground-reference (a planted foot) bone names this skin's own skeleton actually uses — animation retargeting needs an exact string match against real node names, and not every model uses the same naming convention for what's otherwise the same Mixamo rig (e.g. watcher.glb used underscores — "mixamorig_Hips" — instead of the colon style below). Defaults (ROOT_BONE_NAME/GROUND_BONE_NAME) assume "mixamorig:Hips"; override per-skin for any model that T-poses instead of animating — that specific symptom means retargeting couldn't find a bone by this name at all. Left undefined (using the default) for the five new skins below since I haven't seen their own actual bone names — if any of them T-pose, this is the fix, the same one watcher.glb needed. */
  rootBoneName?: string;
  groundBoneName?: string;
  /**
   * How big it's drawn (× as made) — what its root's scale settles to (SkeletalCharacter.baseScale). importScale doesn't last: the
   * landing squash eases the root back to baseScale (1) the moment the character's about, so a skin that must stand bigger than its
   * model (the mutants) says so here.
   */
  drawScale?: number;
}

export const CHARACTER_SKINS = {
  ninja: { baseUrl: characterFolder("ninja"), modelFile: "ninja.glb", importScale: 0.9 },
  seller: { baseUrl: characterFolder("seller"), modelFile: "seller.glb", importScale: 0.9 },
  wizard: { baseUrl: characterFolder("wizard"), modelFile: "wizard.glb", importScale: 0.7 },
  warriorFemale: { baseUrl: characterFolder("warriorFemale"), modelFile: "warriorFemale.glb", importScale: 1.1 },
  // The crowd's man and woman and Mary Jane: the user's models, their rigs put right by build-characters (normalizeRig) at 1.8 m.
  men: { baseUrl: characterFolder("men"), modelFile: "men.glb", importScale: 1 },
  women: { baseUrl: characterFolder("women"), modelFile: "women.glb", importScale: 1, drawScale: 0.95 },
  // Zombie skin removed — replaced with Adam, James, and Leonard per
  // request, so no enemy archetype references "zombie" as a skin
  // anymore (see CombatConfig.ts). The zombie.glb path was also never
  // actually uploaded, so nothing here was pointing at a real file
  // regardless.
  leonard: { baseUrl: characterFolder("leonard"), modelFile: "leonard.glb", importScale: 0.9 },
  // Both files now actually arrived and are fixed the same way every
  // other Mixamo-derived model here needed (mixamorigN: -> mixamorig:).
  // importScale is a real, reasoned starting point rather than a blind
  // guess this time — I measured each model's own overall bounding box
  // across every mesh part (not just the first one; Adam has 7 separate
  // mesh parts, so its first accessor alone wasn't the whole body) and
  // both come out to roughly 1.8 native units tall, already close to
  // ordinary meter-scale rather than something like Watcher's original
  // centimeter-scale problem — so 1.0 (no real correction) is the
  // sensible starting value, not a placeholder guess needing a big
  // fix. Still worth checking next to the other characters in-scene.
  james: { baseUrl: characterFolder("james"), modelFile: "james.glb", importScale: 1.0 },
  adam: { baseUrl: characterFolder("adam"), modelFile: "adam.glb", importScale: 1.0 },
  // warriorMale.glb's own bone names already use the correct colon
  // convention natively — no patching needed. Scale is a real, verified
  // measurement this time (read directly from the vertex buffer, not
  // relying on accessor min/max metadata, which was unreliable for
  // watcher.glb): 1.833 native units tall, right in line with adam/
  // james/leonard's own ~1.8, so 1.0 (no correction) is confirmed
  // correct rather than an unverified guess.
  warriorMale: { baseUrl: characterFolder("warriorMale"), modelFile: "warriorMale.glb", importScale: 1.0 },
  // The wilds' five kinds of enemy and Aubrey Gramm (built from the downloads by scripts/build-characters.mjs). Scaled to about the
  // others' height from their measured size (they come in at 1.85-2.1 m); the kushers kept a little bigger, as the heavies.
  kushers: { baseUrl: characterFolder("kushers"), modelFile: "kushers.glb", importScale: 0.95 },
  hazers: { baseUrl: characterFolder("hazers"), modelFile: "hazers.glb", importScale: 0.88 },
  couchers: { baseUrl: characterFolder("couchers"), modelFile: "couchers.glb", importScale: 0.86 },
  moggers: { baseUrl: characterFolder("moggers"), modelFile: "moggers.glb", importScale: 0.86 }, // (the new model stands 2.19 m)
  // The mutants: giants — about 10 m, five times the player — from their measured 1.83, 2.10 and 2.0 m.
  mutant1: { baseUrl: characterFolder("mutant1"), modelFile: "mutant1.glb", importScale: 1, drawScale: 5.5 },
  mutant2: { baseUrl: characterFolder("mutant2"), modelFile: "mutant2.glb", importScale: 1, drawScale: 4.8 },
  mutant3: { baseUrl: characterFolder("mutant3"), modelFile: "mutant3.glb", importScale: 1, drawScale: 5.05 },
  aubreygramm: { baseUrl: characterFolder("aubreygramm"), modelFile: "aubreygramm.glb", importScale: 0.9 },
  // Tim Kush wears what was Aubrey's look; Mary Jane her own (the user's models).
  timkush: { baseUrl: characterFolder("timkush"), modelFile: "timkush.glb", importScale: 0.9 },
  // The flashbacks' own (the user's models, rigs put right by normalizeRig): the Fire King, his oldest friend, Cone's wife — and the
  // crowd's peasant girl (most of its women).
  jrzaza: { baseUrl: characterFolder("jrzaza"), modelFile: "jrzaza.glb", importScale: 1, drawScale: 1.03 },
  benjaminhaze: { baseUrl: characterFolder("benjaminhaze"), modelFile: "benjaminhaze.glb", importScale: 1 },
  chantal: { baseUrl: characterFolder("chantal"), modelFile: "chantal.glb", importScale: 1, drawScale: 0.95 },
  peasantgirl: { baseUrl: characterFolder("peasantgirl"), modelFile: "peasantgirl.glb", importScale: 1, drawScale: 0.94 },
  maryjane: { baseUrl: characterFolder("maryjane"), modelFile: "maryjane.glb", importScale: 1, drawScale: 0.93 },
  // The King's own: his royal guards (the heralds, the soldiers) and the Holy Royal Knights — the user's models, built by
  // scripts/build-characters.mjs, scaled to about 1.85 m from their measured 2.12 m and 1.73 m.
  royalknight: { baseUrl: characterFolder("royalknight"), modelFile: "royalknight.glb", importScale: 0.87 },
  // The Holy Royal Knights are giants of men — about 3 m tall (its model stands ~1.73 m) — in a fight and in every scene alike.
  holyroyalknight: { baseUrl: characterFolder("holyroyalknight"), modelFile: "holyroyalknight.glb", importScale: 1.07, drawScale: 1.74 },
  // Snoop Cordozar's own look (the user's Brute), and the two new kinds of enemy: the Stoners (blue demons taken over by Za magic)
  // and the King's archers (his secret assassins) — built by scripts/build-characters.mjs, rigs normalised to 1.8 m.
  brute: { baseUrl: characterFolder("brute"), modelFile: "brute.glb", importScale: 1, drawScale: 1.04 },
  stoners: { baseUrl: characterFolder("stoners"), modelFile: "stoners.glb", importScale: 1, drawScale: 1.02 },
  archer: { baseUrl: characterFolder("archer"), modelFile: "archer.glb", importScale: 1 },
  // The townsfolk dressed from the user's Quaternius packs (scripts/build-outfits.mjs, then build-characters with NO_NORMALIZE: they
  // stand upright at ~1.75 m already) — peasants, rangers, and two in mixed clothes.
  villagerMan: { baseUrl: characterFolder("villagerMan"), modelFile: "villagerMan.glb", importScale: 1, drawScale: 1.03 },
  villagerWoman: { baseUrl: characterFolder("villagerWoman"), modelFile: "villagerWoman.glb", importScale: 1, drawScale: 1.02 },
  rangerMan: { baseUrl: characterFolder("rangerMan"), modelFile: "rangerMan.glb", importScale: 1, drawScale: 1.03 },
  rangerWoman: { baseUrl: characterFolder("rangerWoman"), modelFile: "rangerWoman.glb", importScale: 1, drawScale: 1.02 },
  farmhand: { baseUrl: characterFolder("farmhand"), modelFile: "farmhand.glb", importScale: 1, drawScale: 1.03 },
  traveller: { baseUrl: characterFolder("traveller"), modelFile: "traveller.glb", importScale: 1, drawScale: 1.02 },
  // The dealers (content/cities/dealers): the long-coated plug. His, Sir Bobby's and La Mousse's models are the user's, readied by
  // scripts/prepare-rigs.mjs (their bones made Mixamo's, stood in a T-pose; La Mousse came with no skeleton, so he's been given one).
  dealer: { baseUrl: characterFolder("plug"), modelFile: "plug.glb", importScale: 1 },
  ogbobbyjohnson: { baseUrl: characterFolder("ogbobbyjohnson"), modelFile: "ogbobbyjohnson.glb", importScale: 1 },
  lamousse: { baseUrl: characterFolder("lamousse"), modelFile: "lamousse.glb", importScale: 1 },
} satisfies Record<string, CharacterSkinDef>;

export type CharacterSkinId = keyof typeof CHARACTER_SKINS;
