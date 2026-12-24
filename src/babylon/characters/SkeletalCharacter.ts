// src/babylon/characters/SkeletalCharacter.ts
//
// A real skinned, bone-animated character — the ninja model you provided
// (Mixamo-rigged: 52 bones, "mixamorig:" naming) plus its matching
// animation clips, retargeted per-instance via Babylon's native
// AnimatorAvatar.retargetAnimationGroup().
//
// Architecture (verified headlessly before writing this — see the
// conversation this shipped in for the exact numbers):
//  - The 59MB base model loads exactly ONCE per page load, as an
//    AssetContainer (not added to the scene directly).
//  - Every character instance (player, each NPC, every crowd member) is
//    created via `container.instantiateModelsToScene()` — this was the
//    part that took real trial and error to get right. A naive
//    `mesh.clone()` does NOT independently clone the attached Skeleton
//    (confirmed directly: two "cloned" characters shared one skeleton and
//    always showed identical poses); even explicitly cloning the skeleton
//    and reassigning it still produced two characters moving in lockstep,
//    because glTF-imported bones are linked to specific TransformNodes and
//    a plain clone doesn't relink those bindings to the new hierarchy.
//    `instantiateModelsToScene` is Babylon's own purpose-built answer to
//    this exact problem and is the only approach that verified correctly:
//    independent Skeleton objects, independent animation, while still
//    sharing one copy of the underlying vertex/texture data.
//  - Each of the 13 animation clips (small files — tens to hundreds of KB
//    each) also loads once and is cached; retargeting that cached source
//    onto a given instance's own skeleton is what actually produces the
//    per-instance, independently-playable AnimationGroup.
//
// A quirk worth knowing about, not a bug: the source clips don't carry a
// position channel on the hip bone (Mixamo commonly exports walk/run
// cycles "in place"), so `fixRootPosition`/`fixGroundReference` log a
// notice and skip the translation-correction step — the rotation-driven
// leg motion itself still retargets correctly (verified: 8 distinct foot
// heights across a walk cycle, correctly alternating). This is actually
// the behavior a character *controller* wants — the animation supplies
// the visual leg motion, your own movement code supplies the actual
// translation, and the two don't fight each other.

import { packKeys, withKeys } from "./packedKeys";
import { dyeCloth, wearCloth } from "./clothWear";
import { isLoadingScreen } from "./characterBudget";
import {
  AbstractMesh,
  AnimationGroup,
  AnimationGroupMask,
  AnimationGroupMaskMode,
  AnimatorAvatar,
  AssetContainer,
  type BaseTexture,
  type Animation,
  type Light,
  Matrix,
  type Node,
  PBRMaterial,
  Quaternion,
  Scene,
  SceneLoader,
  Skeleton,
  TransformNode,
  Vector3,
} from "@babylonjs/core";
// Side-effect import — registers the glTF/.glb SceneLoader plugin. Without
// this, Babylon has no plugin capable of parsing .glb at all: it logs
// "Unable to find a plugin to load .glb files. Trying to use .babylon
// default plugin", silently attempts to parse the binary glTF data with
// the wrong (legacy .babylon JSON) parser, and produces an AssetContainer
// with zero root nodes — which is what was actually throwing "Cannot read
// properties of undefined (reading 'scaling')" a few lines into create()
// below, not a real scene-disposal race. Every one of this file's own
// headless tests explicitly imported this already, which is exactly why
// that testing never caught its absence from the real app's own source.
import { GLTFFileLoader, GLTFLoaderAnimationStartMode } from "@babylonjs/loaders/glTF";
import { LoadingTracker } from "../core/LoadingTracker";
import { QUALITY } from "../core/Quality";
import { distantAnimatables, distantSkeletons } from "../core/materialDirtyPatch";
import { sampleGroundHeight } from "../world/TerrainBuilder";
import { HUMANOID_ANIMATIONS_FOLDER, versioned } from "../../content/assetPaths";
import { ANIMATION_PACKS, animationPack, packedClipName, type AnimationPack, type HumanoidAnimation as NinjaAnimation } from "../../content/animations/humanoidAnimations";
import { CHARACTER_SKINS, type CharacterSkinDef, type CharacterSkinId } from "../../content/characters/skins";

// The glTF loader starts each file's first animation by default. For the
// animation-clip files that's actively harmful: retargetAnimationGroup
// reads the source skeleton's *current* pose as its rest pose, so once a
// source clip has been playing for a while, every character retargeted
// afterwards (enemies, which spawn over time, most of all) got values
// relative to a mid-animation pose — arms stuck near a T-pose even
// though the clip was "playing". Nothing here relies on auto-start (every
// clip is played explicitly via SkeletalCharacter.play), so it's off for
// every glTF load.
SceneLoader.OnPluginActivatedObservable.add((plugin) => {
  if (plugin instanceof GLTFFileLoader) plugin.animationStartMode = GLTFLoaderAnimationStartMode.NONE;
});

// The animation and skin lists live with the rest of the game content.
export type { HumanoidAnimation as NinjaAnimation } from "../../content/animations/humanoidAnimations";
export { CHARACTER_SKINS } from "../../content/characters/skins";
export type { CharacterSkinDef, CharacterSkinId } from "../../content/characters/skins";

const MODEL_BASE_URL = HUMANOID_ANIMATIONS_FOLDER; // the shared animation library's packs — see getAnimationSource, which always loads from here regardless of which skin is being animated

const ROOT_BONE_NAME = "mixamorig:Hips";
const GROUND_BONE_NAME = "mixamorig:LeftFoot";
/**
 * A clip's natural length in seconds. AnimationGroup.from/to are in
 * frames at the clip's own frame rate — Babylon's glTF loader uses 60fps
 * for every clip here — so read it from the clip rather than assuming
 * one. (This used to assume 30fps, which made every computed one-shot
 * length twice the real one: hit reactions, shots and spawns all held
 * for double their actual time before control returned.)
 */
function clipSeconds(group: AnimationGroup): number {
  const fps = group.targetedAnimations[0]?.animation.framePerSecond ?? 60;
  return (group.to - group.from) / fps;
}
/** The ninja model's own scale reads very large next to the rest of this world's props/terrain; brings it in line with the old rig's human-ish proportions. */
export const NINJA_IMPORT_SCALE = 0.9;

/**
 * Feet are kept on the ground (SkeletalCharacter.groundFeet) only this close to the camera (metres, along x plus along z). On a phone or
 * tablet nearer: it's a fair bit of work a character a frame (each leg's bones worked out again), and a foot's few centimetres past a
 * dozen strides off can't be seen on a small screen.
 */
const GROUNDING_DISTANCE = QUALITY.name === "high" ? 60 : 24;
/** How far above the ground a toe bone sits when the foot stands on it. */
const TOE_CLEARANCE = 0.05; // (the toe bone runs inside the shoe: its sole is a few cm lower)
/** Never more than this (a model standing on a ledge, a bad sample). */
const MAX_GROUND_SHIFT = 0.35;
/** A foot in the ground by less than this (m) is left be; and at most this share of its leg's length is a knee bent to lift it out. */
const LEG_IK_MIN = 0.01;
const LEG_IK_MAX_SHARE = 0.45;
/** A foot's clip lift (m, ×size) at which it counts as fully off the ground mid-step (see groundTheFeet). */
const STEP_LIFT = 0.1;
const smoothstep01 = (t: number) => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};
/** The most any one foot is lifted to its ground (m, ×size): on broken ground the knee folded right up. */
const MAX_FOOT_LIFT = 0.32;
/** A planted foot's tilt to the slope: at most this (rad), eased at this rate. */
const FOOT_PITCH_MAX = 0.42;
const FOOT_PITCH_RATE = 10;
/** The body's lean into a hill: radians per unit of slope, at most this, eased at this rate. */
const LEAN_PER_SLOPE = 0.32;
const LEAN_MAX = 0.2;
const LEAN_RATE = 4;
/** How quickly (per s) a leg's lift eases to what its ground wants. */
const LEG_LIFT_RATE = 14;
/** A grown man's leg, hip to ankle (m): the distances above are for legs this long, and scaled with longer (a mutant's) or shorter ones. */
const HUMAN_LEG = 0.9;
/** How quickly (a share a second) the model's own feet-to-ground mismatch is followed — slowly: a step's lift is no mismatch. */
const GROUND_BIAS_RATE = 2.5;
/** How far a foot stands out from the middle (m, a man's) — what the hips come down by on a slope, × its steepness; and over how far the steepness is measured. */
const STANCE_HALF = 0.3;
/** How quickly (a share a second) the hips follow the slope — gently: the ground's steepness changes in steps from one triangle to the next. */
const GROUND_SHIFT_RATE = 6;
const SLOPE_SAMPLE = 0.4;
/** The slope under a character is measured again once it's moved this far (m, along x plus along z). */
const SLOPE_RESAMPLE = 0.12;

/**
 * The characters keeping their feet on the ground, per scene — one pair of
 * observers per scene for all of them: before the clips run, each one's hips
 * go back to where its clip had them; after, each is measured and moved.
 */
const grounded = new WeakMap<Scene, Set<SkeletalCharacter>>();
function groundedCharacters(scene: Scene): Set<SkeletalCharacter> {
  let set = grounded.get(scene);
  if (!set) {
    const characters = new Set<SkeletalCharacter>();
    set = characters;
    grounded.set(scene, characters);
    let last = performance.now();
    scene.onBeforeAnimationsObservable.add(() => characters.forEach((c) => c.restoreHips()));
    scene.onAfterAnimationsObservable.add(() => {
      const now = performance.now();
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const camera = scene.activeCamera?.globalPosition ?? null;
      characters.forEach((c) => c.groundTheFeet(dt, camera));
    });
  }
  return set;
}

/**
 * Characters easing their upper body from one pose into another (an overlay begun or ended — see beginFade): one observer per scene,
 * after the clips have run, blends each from where it was toward what the clips now say.
 */
const fading = new WeakMap<Scene, Set<SkeletalCharacter>>();
function fadingCharacters(scene: Scene): Set<SkeletalCharacter> {
  let set = fading.get(scene);
  if (!set) {
    const characters = new Set<SkeletalCharacter>();
    set = characters;
    fading.set(scene, characters);
    let last = performance.now();
    scene.onAfterAnimationsObservable.add(() => {
      const now = performance.now();
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      characters.forEach((c) => c.applyFade(dt));
    });
  }
  return set;
}
/**
 * Characters coming into sight (spawned, or near again): faded in over APPEAR_SECONDS through their meshes' visibility rather than
 * popping up whole — one observer per scene.
 */
const appearing = new WeakMap<Scene, Map<SkeletalCharacter, number>>();
const APPEAR_SECONDS = 0.45;
function appearingCharacters(scene: Scene): Map<SkeletalCharacter, number> {
  let map = appearing.get(scene);
  if (!map) {
    const characters = new Map<SkeletalCharacter, number>();
    map = characters;
    appearing.set(scene, characters);
    let last = performance.now();
    scene.onBeforeRenderObservable.add(() => {
      const now = performance.now();
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (characters.size === 0) return;
      characters.forEach((t, c) => {
        const next = Math.min(1, t + dt / APPEAR_SECONDS);
        const shown = next * next * (3 - 2 * next);
        for (const m of c.root.getChildMeshes()) m.visibility = shown;
        if (next >= 1 || c.root.isDisposed()) characters.delete(c);
        else characters.set(c, next);
      });
    });
  }
  return map;
}

/** How long an upper-body overlay takes to come in or go (s): quick, but no pop. */
const OVERLAY_FADE_SECONDS = 0.22;

/** Longest a new character waits for its essential clips before showing up anyway (see create). */
const ESSENTIAL_WAIT_MS = 12000;
/** Behind a loading screen: how long a character's clips may go on being made back to back before a breath (ms). */
const BURST_SLICE_MS = 40;

/**
 * Cache keyed per-Scene (WeakMap, not a bare module-level promise) — this
 * matters more than it might look. A single shared static cache broke
 * badly under React StrictMode's dev-mode double-mount (mount -> cleanup
 * -> mount again): the first mount's scene starts the 59MB fetch, gets
 * disposed almost immediately by the cleanup, and then the *second*
 * mount's scene would get handed back that same cached promise — which
 * resolves to an AssetContainer bound to the first, now-disposed scene.
 * Every instantiateModelsToScene() call after that fails with exactly
 * "Scene has been disposed", and nothing ever renders. A WeakMap keyed by
 * the actual Scene instance means each scene gets its own independent
 * load, and a disposed scene's entry is simply never reused — while also
 * letting it be garbage-collected naturally once nothing references that
 * scene anymore, with no manual cleanup needed.
 */
class NinjaAssets {
  // Keyed per-Scene, then per-skin — a scene with both the ninja rig and
  // watcher in it (e.g. the default crowd mixing skins) needs each
  // skin's own base model cached independently, not sharing one slot.
  private static containerPromises = new WeakMap<Scene, Map<CharacterSkinId, Promise<AssetContainer>>>();
  private static packPromises = new WeakMap<Scene, Map<AnimationPack, Promise<Map<string, AnimationGroup>>>>();

  static getContainer(scene: Scene, skinId: CharacterSkinId): Promise<AssetContainer> {
    let sceneCache = this.containerPromises.get(scene);
    if (!sceneCache) {
      sceneCache = new Map();
      this.containerPromises.set(scene, sceneCache);
    }
    let promise = sceneCache.get(skinId);
    if (!promise) {
      const skin = CHARACTER_SKINS[skinId];
      promise = LoadingTracker.for(scene)
        .track((onProgress) => SceneLoader.LoadAssetContainerAsync(skin.baseUrl, versioned(skin.baseUrl, skin.modelFile), scene, onProgress, ".glb"))
        .then((container) => {
          if (!QUALITY.characterMetalMaps || !QUALITY.characterNormalMaps) dropDetailMaps(container);
          wearCloth(skinId, container);
          return container;
        });
      sceneCache.set(skinId, promise);
    }
    return promise;
  }

  /** One pack of the shared clips (see humanoidAnimations' animationPack): every clip in it, by name — one download for all of them. */
  static getAnimationPack(scene: Scene, pack: AnimationPack): Promise<Map<string, AnimationGroup>> {
    let sceneCache = this.packPromises.get(scene);
    if (!sceneCache) {
      sceneCache = new Map();
      this.packPromises.set(scene, sceneCache);
    }
    this.packUsed(scene).set(pack, performance.now());
    let promise = sceneCache.get(pack);
    if (!promise) {
      promise = LoadingTracker.for(scene)
        .track((onProgress) => SceneLoader.ImportMeshAsync("", MODEL_BASE_URL, versioned(MODEL_BASE_URL, `${pack}.glb`), scene, onProgress, ".glb"))
        .then((result) => {
          // Belt and braces alongside animationStartMode=NONE above: the
          // source skeleton must stay at rest for retargeting to be right.
          result.animationGroups.forEach((g) => g.stop());
          // (Its keyframes packed at once — see packedKeys: some 80 MB of them while the world loads, just when a phone has least to spare.)
          result.animationGroups.forEach(packKeys);
          this.packParts(scene).set(pack, result);
          this.watchIdlePacks(scene);
          return new Map(result.animationGroups.map((g) => [g.name, g]));
        });
      sceneCache.set(pack, promise);
    }
    return promise;
  }

  /**
   * A pack's own clips are only the source characters' clips are copied from (each keeps its own keyframes, shared by every copy of
   * its skin): once nothing's asked for one in a while, the pack is let go — its skeletons and keyframes, ~70 MB of the heap on a
   * phone with them all held (2026-11-29). Asked for again (a kind of character not seen yet), it's read again from the browser's
   * cache. (Each load's copying happens straight after its pack arrives, in the same task — never across a release.)
   */
  private static readonly PACK_IDLE_MS = 60000;
  private static packUsedAt = new WeakMap<Scene, Map<AnimationPack, number>>();
  private static packResults = new WeakMap<Scene, Map<AnimationPack, { meshes: AbstractMesh[]; transformNodes: TransformNode[]; skeletons: Skeleton[]; animationGroups: AnimationGroup[] }>>();
  private static packWatchers = new WeakSet<Scene>();
  private static packUsed(scene: Scene) {
    let m = this.packUsedAt.get(scene);
    if (!m) this.packUsedAt.set(scene, (m = new Map()));
    return m;
  }
  private static packParts(scene: Scene) {
    let m = this.packResults.get(scene);
    if (!m) this.packResults.set(scene, (m = new Map()));
    return m;
  }
  private static watchIdlePacks(scene: Scene) {
    if (this.packWatchers.has(scene)) return;
    this.packWatchers.add(scene);
    const timer = setInterval(() => {
      if (scene.isDisposed) return clearInterval(timer);
      this.releaseIdlePacks(scene, this.PACK_IDLE_MS);
    }, 10000);
  }
  /** Lets go of every pack nothing has asked for in `idleMs`. */
  static releaseIdlePacks(scene: Scene, idleMs: number) {
    const now = performance.now();
    const used = this.packUsed(scene);
    const parts = this.packParts(scene);
    const promises = this.packPromises.get(scene);
    for (const [pack, result] of [...parts]) {
      if (now - (used.get(pack) ?? 0) < idleMs) continue;
      parts.delete(pack);
      promises?.delete(pack);
      for (const g of result.animationGroups) g.dispose();
      for (const sk of result.skeletons) sk.dispose();
      for (const m of result.meshes) m.dispose(false, true);
      for (const n of result.transformNodes) if (!n.isDisposed()) n.dispose();
    }
  }

  static async getAnimationSource(scene: Scene, name: NinjaAnimation): Promise<AnimationGroup> {
    const clip = (await this.getAnimationPack(scene, animationPack(name))).get(packedClipName(name));
    if (!clip) throw new Error(`animation "${name}" isn't in its pack — rebuild them (npm run animations)`);
    return clip;
  }
}

/** Between one background download and the next (ms): nothing fetched in the background competes with play for long. */
const BACKGROUND_GAP_MS = 1500;

/**
 * Once the world has loaded: the clips not needed yet (the mutants', the mages', the guns', the Budmobile's) and every character
 * model fetched in the background, one at a time, so the first mutant or stranger to turn up is there at once instead of
 * downloading then. The clips are loaded for good (they're small); the models are only fetched into the browser's cache — kept
 * out of memory until somebody wearing one appears.
 */
export async function preloadCharactersInBackground(scene: Scene) {
  const pause = () => new Promise((r) => setTimeout(r, BACKGROUND_GAP_MS));
  for (const pack of ANIMATION_PACKS) {
    // (Not the scenes' bigger acting pack on a phone: only the scene that wants it loads it — its memory kept for the world.)
    if (pack === "acting" && QUALITY.name !== "high") continue;
    await pause();
    if (scene.isDisposed) return;
    // (Only fetched into the browser's cache, as the models are: read into memory when someone needs a clip from it — and let go again
    // when nobody has for a while; see NinjaAssets.releaseIdlePacks.)
    await fetch(MODEL_BASE_URL + versioned(MODEL_BASE_URL, `${pack}.glb`), { priority: "low" } as RequestInit)
      .then((r) => r.arrayBuffer())
      .catch(() => undefined);
  }
  for (const skin of Object.values(CHARACTER_SKINS)) {
    await pause();
    if (scene.isDisposed) return;
    await fetch(skin.baseUrl + versioned(skin.baseUrl, skin.modelFile), { priority: "low" })
      .then((r) => r.arrayBuffer())
      .catch(() => undefined);
  }
}

/**
 * Phones: frees a skin's metal/roughness maps (2048px each) and, at the
 * lowest quality, its normal maps too — see Quality.ts.
 */
function dropDetailMaps(container: AssetContainer) {
  const dropped = new Set<BaseTexture>();
  for (const material of container.materials) {
    if (!(material instanceof PBRMaterial)) continue;
    if (!QUALITY.characterMetalMaps && material.metallicTexture) {
      dropped.add(material.metallicTexture);
      // glTF's metallic factor (default 1) multiplies the map — without the map it would turn everything to dark metal.
      material.metallic = 0;
      material.metallicTexture = null;
    }
    if (!QUALITY.characterNormalMaps && material.bumpTexture) {
      dropped.add(material.bumpTexture);
      material.bumpTexture = null;
    }
  }
  for (const texture of dropped) {
    container.textures.splice(container.textures.indexOf(texture), 1);
    texture.dispose();
  }
}

/**
 * Freezes the root bone's own *position* channel to its first-frame
 * value — Mixamo bakes walk/run cycles "in place," so a residual
 * position channel would otherwise double up with this game's own
 * movement code, sliding the character further than intended every
 * step.
 *
 * Deliberately position-only, not rotation — an earlier version of this
 * also froze rotation/rotationQuaternion on the root bone, to stop a
 * clip's own baked hip rotation from visually fighting
 * PlayerController's setFacing() (first noticed on the gun's "stuck
 * facing the shot direction" bug). That turned out to be the wrong
 * layer to fix it at: freezing hip rotation for *every* clip also
 * strips the real, intended hip/torso rotation a melee swing's own
 * animation needs to read as a natural, full-range motion instead of a
 * stiff, truncated one — which is exactly what started happening once
 * this covered melee too. The facing problem is now solved directly and
 * independently instead, via PlayerController's own explicit
 * meleeLockedFacing/isStrafing checks overriding facingYaw itself, which
 * doesn't care what any clip does to the hip bone — so this doesn't need
 * to (and shouldn't) touch rotation at all anymore.
 */
/** Each bone's bind pose (position, rotation, scale), taken as a character is made (before anything plays) — see pruneStillTracks and withRestPose. */
const restPose = new WeakMap<TransformNode, { position: Vector3; rotation: Quaternion | null; scaling: Vector3 }>();

function rememberRestPose(root: TransformNode) {
  for (const node of [root, ...root.getDescendants(false)]) {
    if (node instanceof TransformNode && !restPose.has(node))
      restPose.set(node, { position: node.position.clone(), rotation: node.rotationQuaternion?.clone() ?? null, scaling: node.scaling.clone() });
  }
}

/**
 * Runs `fn` with the character's bones put back in their bind pose, then
 * puts them back where they were. Retargeting a clip reads the target's
 * bones as they stand *now* and takes that as the pose to build on — fine
 * for a character still hidden at rest, but a clip loaded later, while it
 * was already moving (the player's fighting and Budmobile clips load
 * behind the first few), came out bent: a curved back on the Budmobile, a
 * weapon held too upright.
 */
function withRestPose<T>(root: TransformNode, fn: () => T, playing: AnimationGroup[] = []): T {
  const nodes = root.getDescendants(false).filter((n): n is TransformNode => n instanceof TransformNode && restPose.has(n));
  const rootRest = restPose.get(root);
  const now = nodes.map((n) => ({ node: n, position: n.position.clone(), rotation: n.rotationQuaternion?.clone() ?? null, scaling: n.scaling.clone() }));
  // Where it stands and which way it faces count too: the same clip retargeted onto someone mid-stride, turned and on a slope came
  // out twisted and bent (on phones above all, where the fighting and Budmobile clips are still arriving once you're on the move).
  // So it's done with the model's root as it was made — at the origin, unturned — with whatever it's playing held still meanwhile.
  // (As it was made, not simply zeroed: a glTF model's root carries the turn from glTF's axes to the scene's, and without it every clip
  // came out mirrored — the arms raised over the head where they should hang. Its scale too: the same root carries glTF's mirroring
  // in it, which the landing squash (see update) eases away once the character's about, and without it the clips came out mirrored,
  // played the wrong way round.)
  const rootPosition = root.position.clone();
  const rootScaling = root.scaling.clone();
  const rootRotation = root.rotation.clone();
  const rootQuaternion = root.rotationQuaternion?.clone() ?? null;
  root.position.copyFrom(rootRest?.position ?? Vector3.ZeroReadOnly);
  if (rootRest) root.scaling.copyFrom(rootRest.scaling);
  root.rotation.setAll(0);
  if (root.rotationQuaternion) root.rotationQuaternion.copyFrom(rootRest?.rotation ?? Quaternion.Identity());
  const paused = playing.filter((g) => g.isPlaying);
  for (const g of paused) g.pause();
  for (const n of nodes) {
    const rest = restPose.get(n)!;
    n.position.copyFrom(rest.position);
    n.scaling.copyFrom(rest.scaling);
    if (rest.rotation && n.rotationQuaternion) n.rotationQuaternion.copyFrom(rest.rotation);
  }
  root.computeWorldMatrix(true);
  for (const n of nodes) n.computeWorldMatrix(true); // parents come before their children here
  try {
    return fn();
  } finally {
    root.position.copyFrom(rootPosition);
    root.scaling.copyFrom(rootScaling);
    root.rotation.copyFrom(rootRotation);
    if (rootQuaternion && root.rotationQuaternion) root.rotationQuaternion.copyFrom(rootQuaternion);
    root.computeWorldMatrix(true);
    for (const s of now) {
      s.node.position.copyFrom(s.position);
      s.node.scaling.copyFrom(s.scaling);
      if (s.rotation && s.node.rotationQuaternion) s.node.rotationQuaternion.copyFrom(s.rotation);
    }
    for (const n of nodes) n.computeWorldMatrix(true);
    for (const g of paused) g.play(g.loopAnimation);
  }
}

/**
 * Drops a clip's position and scale tracks that hold a bone still at its
 * bind pose the whole way through — the usual case for every bone but the
 * hips (the clips key position, rotation and scale on every bone). The
 * bone sits there anyway, so nothing changes on screen, but each dropped
 * track is one less value interpolated per bone per frame for every
 * character on screen: roughly two thirds of the animation work.
 */
/**
 * A phone's other people: every other keyframe of their clips dropped (15 a second instead of 30 — eased between, as they always are).
 * Each look holds every clip it plays retargeted onto its own skeleton, its own copy of the keyframes: halved, tens of megabytes an
 * iPhone hasn't got. Not the player's (seen close, all the time); never a clip's first or last key.
 */
function thinKeys(group: AnimationGroup) {
  for (const targeted of group.targetedAnimations) {
    const keys = targeted.animation.getKeys();
    if (keys.length < 6) continue;
    targeted.animation.setKeys(keys.filter((_, i) => i % 2 === 0 || i === keys.length - 1));
  }
}

function pruneStillTracks(group: AnimationGroup, rootBoneName: string, keepFingers: boolean) {
  const first = (keys: { value: unknown }[]) => (keys[0]?.value instanceof Vector3 ? keys[0].value : null);
  /** The same value all the way through. */
  const constant = (keys: { value: unknown }[], v: Vector3) =>
    keys.every((k) => k.value instanceof Vector3 && Math.abs(k.value.x - v.x) < 1e-4 && Math.abs(k.value.y - v.y) < 1e-4 && Math.abs(k.value.z - v.z) < 1e-4);
  for (const targeted of [...group.targetedAnimations]) {
    const { target, animation } = targeted;
    if (!(target instanceof TransformNode)) continue;
    // Fingers: thirty bones a character, each turning every frame — and at the distance townspeople and enemies are seen from, nobody
    // can tell. Theirs are left as the model has them. (The player's own hands, right in front of the camera, keep theirs.)
    if (!keepFingers && FINGER_BONE.test(target.name)) {
      group.removeTargetedAnimation(animation);
      continue;
    }
    const property = animation.targetProperty;
    if (property !== "position" && property !== "scaling") continue;
    if (target.name.includes(rootBoneName)) continue; // the hips' height is the clip's to set
    const rest = restPose.get(target);
    const keys = animation.getKeys();
    const value = first(keys);
    if (!rest || !value || !constant(keys, value)) continue;
    // Held still, at (or within a few percent of — a retargeted clip's idea of this skeleton's proportions) the bind pose: the bone is there already.
    const off = Vector3.Distance(value, rest[property]);
    if (off < 1e-4 + 0.04 * Math.max(rest[property].length(), 0.001)) group.removeTargetedAnimation(animation);
  }
}

const FINGER_BONE = /Hand(Thumb|Index|Middle|Ring|Pinky)/;

/**
 * Clips whose hips really go down and come back up (into a crouch, out of it): their travel across the ground is taken out as ever, but
 * not their height — frozen at its first value, a guard's crouch dropped the legs into the ground while the hips stayed up, and its
 * hips jumped back when the next clip began.
 */
const KEEPS_HIP_HEIGHT = new Set<string>([
  "flyingBackDeath",
  "swordBlockRaise",
  "swordBlockHold",
  "swordBlockLower",
  "mageFloat",
  "moveRollStanding",
  "moveRollSprinting",
  "moveStopWalking",
  "moveStopRunning",
  "moveChangeDirWalk",
  "moveChangeDirRun",
  "archerMartelo",
  "archerMmaKick",
  "stonerRankyaku",
  "archerJump",
  "defeatSit",
  "defeatIdle",
  "defeatFallBack",
  "defeatGetUp",
  "reactConeDeath",
  "reactBow",
  // (Up onto the horse and down off it: their rise and fall kept — the climb's 1.5 m up, the dismount's drop to the ground.)
  "horseMount",
  "horseDismount",
]);

/**
 * The player's footwork clips whose own travel (and, for the turns, their turn) is read off them before it's taken out — so the game
 * moves and turns him along it, and he ends where the clip has him land (see rootPath).
 */
const ROOT_MOTION = new Set<string>([
  "flyingBackDeath",
  "moveRollStanding",
  "moveRollSprinting",
  "moveTurnLeft",
  "moveTurnRight",
  "moveStopWalking",
  "moveStopRunning",
  "moveChangeDirWalk",
  "moveChangeDirRun",
  "moveFastRun",
  "moveStartWalking",
  "moveJog",
  "running",
  // (The archers' kicks step in and back: the foot they stand on stays planted, and they move with it.)
  "archerMartelo",
  "archerMmaKick",
  // (Climbing onto the horse and getting down: their travel read off and taken out — vehicles/Horse carries him along it.)
  "horseMount",
  "horseDismount",
]);
/** …and of those, the ones that turn him: their hips' turn taken out too — the game turns his whole body along it instead. */
const TURNS = new Set<string>(["moveTurnLeft", "moveTurnRight", "moveChangeDirWalk", "moveChangeDirRun"]);
/**
 * Clips whose hips drift round as they end (from these seconds, eased over STRAIGHTEN_EASE): that drift taken out, so he ends facing as he
 * began (the user, 2026-11-27: the sprint attack's end "always ends up a bit to the side" — its hips turned ~20° off over its last second).
 */
const STRAIGHTEN: Record<string, number> = { meleeRunJumpAttack: 1.95 }; // (eased round by 2.85 s: it's cut at 3.0 now)
const STRAIGHTEN_EASE = 0.9;

/** A clip's own travel and turn (see ROOT_MOTION), in the character's own space (+Z ahead, its units before its scale), by its seconds. */
export interface RootPath {
  times: number[];
  x: number[];
  z: number[];
  /** Turned (radians, as a facing yaw turns: + toward +X) since the clip began. */
  yaw: number[];
  seconds: number;
}

/** Where a RootPath has him `t` seconds in (held at its ends). */
export function rootPathAt(path: RootPath, t: number): { x: number; z: number; yaw: number } {
  const { times } = path;
  if (t <= times[0]) return { x: path.x[0], z: path.z[0], yaw: path.yaw[0] };
  const last = times.length - 1;
  if (t >= times[last]) return { x: path.x[last], z: path.z[last], yaw: path.yaw[last] };
  let i = 1;
  while (times[i] < t) i++;
  const k = (t - times[i - 1]) / (times[i] - times[i - 1] || 1);
  const mix = (a: number[]) => a[i - 1] + (a[i] - a[i - 1]) * k;
  return { x: mix(path.x), z: mix(path.z), yaw: mix(path.yaw) };
}

const AHEAD = new Vector3(0, 0, 1);
const UP = new Vector3(0, 1, 0);

/**
 * Reads a freshly retargeted clip's hips travel (and with `turn`, their turn about the up axis — then taken out of the clip's keys) into
 * the character's own space. Done before removeRootMotion takes the travel out.
 */
function extractRootPath(group: AnimationGroup, rootBoneName: string, root: TransformNode, turn: boolean, straightenFrom?: number): RootPath | null {
  let hips: TransformNode | null = null;
  let position: Animation | null = null;
  let rotation: Animation | null = null;
  for (const targeted of group.targetedAnimations) {
    const target = targeted.target;
    if (!(target instanceof TransformNode) || !target.name.includes(rootBoneName)) continue;
    hips = target;
    if (targeted.animation.targetProperty === "position") position = targeted.animation;
    else if (targeted.animation.targetProperty === "rotationQuaternion") rotation = targeted.animation;
  }
  if (!hips || !position) return null;
  const keys = position.getKeys();
  if (keys.length < 2) return null;
  // The hips' parent's space into the character's own (the armature's scale and turn in it).
  const parent = hips.parent as TransformNode | null;
  const toRoot = (parent ? parent.computeWorldMatrix(true) : Matrix.Identity()).multiply(Matrix.Invert(root.computeWorldMatrix(true)));
  const fps = position.framePerSecond || 30;
  const start = keys[0].value as Vector3;
  const times: number[] = [];
  const x: number[] = [];
  const z: number[] = [];
  for (const key of keys) {
    const d = Vector3.TransformNormal((key.value as Vector3).subtract(start), toRoot);
    times.push((key.frame - keys[0].frame) / fps);
    x.push(d.x);
    z.push(d.z);
  }
  const yaw = times.map(() => 0);
  const path: RootPath = { times, x, z, yaw, seconds: times[times.length - 1] };
  if (!turn || !rotation) return path;

  // The turn: which way the hips face, each key, seen from above in the character's space — against which way they faced at the start.
  const rotKeys = rotation.getKeys();
  const fromRoot = Matrix.Invert(toRoot);
  const aheadInParent = Vector3.TransformNormal(AHEAD, fromRoot).normalize();
  const upInParent = Vector3.TransformNormal(UP, fromRoot).normalize();
  // (Against the hips at rest, not the clip's first key: a download that starts turned — an about-turn begun at 46° — is set straight
  // too, else the body snapped round that far as it began.)
  const q0 = restPose.get(hips)?.rotation ?? (rotKeys[0].value as Quaternion);
  const aheadInHips = aheadInParent.rotateByQuaternionToRef(Quaternion.Inverse(q0), new Vector3());
  const facing = (q: Quaternion) => {
    const d = Vector3.TransformNormal(aheadInHips.rotateByQuaternionToRef(q, new Vector3()), toRoot);
    return Math.atan2(d.x, d.z);
  };
  const turnTimes: number[] = [];
  const turned: number[] = [];
  let was = facing(rotKeys[0].value as Quaternion);
  let unwrapped = was;
  for (const key of rotKeys) {
    const a = facing(key.value as Quaternion);
    let step = a - was;
    step = Math.atan2(Math.sin(step), Math.cos(step));
    unwrapped += step;
    was = a;
    turnTimes.push((key.frame - rotKeys[0].frame) / (rotation.framePerSecond || fps));
    turned.push(unwrapped);
  }
  for (let i = 0; i < times.length; i++) {
    let j = 0;
    while (j < turnTimes.length - 1 && turnTimes[j + 1] <= times[i]) j++;
    yaw[i] = turned[j] - turned[0]; // (his turn: from where it began)
  }
  // Taken out of the hips' keys (the body turns with his facing instead): which way round a turn about the up axis composes, tried at
  // the key turned furthest — whichever leaves it facing ahead.
  let far = 0;
  for (let i = 1; i < turned.length; i++) if (Math.abs(turned[i]) > Math.abs(turned[far])) far = i;
  const qFar = rotKeys[far].value as Quaternion;
  const undo = [
    (q: Quaternion, a: number) => Quaternion.RotationAxis(upInParent, a).multiply(q),
    (q: Quaternion, a: number) => Quaternion.RotationAxis(upInParent, -a).multiply(q),
    (q: Quaternion, a: number) => q.multiply(Quaternion.RotationAxis(upInParent, a)),
    (q: Quaternion, a: number) => q.multiply(Quaternion.RotationAxis(upInParent, -a)),
  ];
  const left = (f: (q: Quaternion, a: number) => Quaternion) => Math.abs(Math.atan2(Math.sin(facing(f(qFar, turned[far]))), Math.cos(facing(f(qFar, turned[far])))));
  const best = undo.reduce((a, b) => (left(b) < left(a) ? b : a));
  // (Straightening only: eased in from its seconds — the turns the clip makes before kept.)
  const amount = (i: number) => {
    if (straightenFrom === undefined) return turned[i];
    const t = Math.max(0, Math.min(1, (turnTimes[i] - straightenFrom) / STRAIGHTEN_EASE));
    return turned[i] * t * t * (3 - 2 * t); // (back to the hips at rest, as idle has them — not the clip's first key, itself turned)
  };
  rotation.setKeys(rotKeys.map((key, i) => ({ ...key, value: best(key.value as Quaternion, amount(i)) })));
  // (The facing measured afresh against the first key, after: a whole turn left in it — none of the four came right — counts as none.)
  if (left(best) > 0.3) path.yaw.fill(0);
  path.seconds = Math.max(path.seconds, turnTimes[turnTimes.length - 1]);
  return path;
}

function removeRootMotion(animationGroup: AnimationGroup, rootBoneName: string, keepHeight = false, root: TransformNode | null = null) {
  for (const targeted of animationGroup.targetedAnimations) {
    const target = targeted.target;
    const animation = targeted.animation;

    if (animation.targetProperty !== "position" || !(target instanceof TransformNode)) {
      continue;
    }

    if (!target.name.includes(rootBoneName)) {
      continue;
    }

    const keys = animation.getKeys();

    if (keys.length === 0) continue;

    if (root) {
      // A footwork clip (see ROOT_MOTION): held at the hips' place at rest along the ground — a download that starts off the spot (an
      // about-turn begun 2 m ahead) drew the body that far from him — and its height kept as it goes, up being the character's own up
      // in the hips' parent's space (a Mixamo armature lies turned, in centimetres: there it's the parent's Z — the roll kept its
      // travel ahead and froze its height, and rolled twice as far as he went, upright, never down over the floor).
      const parent = target.parent as TransformNode | null;
      const toRoot = (parent ? parent.computeWorldMatrix(true) : Matrix.Identity()).multiply(Matrix.Invert(root.computeWorldMatrix(true)));
      const up = Vector3.TransformNormal(UP, Matrix.Invert(toRoot)).normalize();
      const along = (v: Vector3) => up.scale(Vector3.Dot(v, up));
      const base = restPose.get(target)?.position ?? (keys[0].value as Vector3);
      const ground = base.subtract(along(base));
      const height0 = along(keys[0].value as Vector3);
      animation.setKeys(keys.map((key) => ({ ...key, value: ground.add(keepHeight ? along(key.value as Vector3) : height0) })));
      continue;
    }

    const firstValue = keys[0].value as Vector3;

    animation.setKeys(
      keys.map((key) => ({
        ...key,
        value: new Vector3(firstValue.x, keepHeight ? (key.value as Vector3).y : firstValue.y, firstValue.z),
      })),
    );
  }
}

/** Further than this and out of view, a character's animation pauses (see SkeletalCharacter.pauseWhenUnseen). */
const UNSEEN_DISTANCE = 20;
/** Further than this from the camera, a character's skeleton is posed on alternate frames. */
const HALF_RATE_DISTANCE = 18;
const FORWARD = new Vector3(0, 0, 1);
const LOOK = new Vector3();

/**
 * How long the player's clips cross-fade, by what's going out and coming in (s): into a swing or a punch — an answer to a press — only
 * a breath; out of one, back to standing or moving, a little longer; between standing, walking and running the gait's own easing.
 */
function crossFadeSeconds(from: NinjaAnimation | null, to: NinjaAnimation, loop: boolean): number {
  if (!from) return 0;
  // (The horse: onto it from a step; from crouched on its back round into the saddle; up out of the saddle into the climb down; and
  // softly from the landing back into standing.)
  if (to === "horseMount") return 0.3;
  if (to === "horseSit") return from === "horseMount" ? 0.5 : 0.3;
  if (to === "horseSitSword" || from === "horseSitSword") return 0.35;
  if (to === "horseDismount") return 0.42;
  if (from === "horseDismount") return 0.3;
  // (The player's own walk: in and out of it quickly — 2026-11-27, the user: the transitions faster.)
  if (to === "playerWalk" || from === "playerWalk") return 0.15;
  // (Into the sprint attack from its second stride, his run going on into it — a touch longer than a swing's, so the legs don't jump.)
  if (to === "meleeRunJumpAttack") return 0.14;
  // (Up into the guard at once, whatever he was doing — out of a run or a swing as from standing. Slower, the guard's quick clip was over
  // before the blend was, and he froze in the run's or the swing's last pose behind the orb.)
  if (to === "swordBlockRaise" || to === "mageShieldStart") return 0.06;
  // (The footwork: into a roll at once — it answers a press — and out of it, a stop or a turn softly into whatever comes next.)
  if (to === "moveRollStanding" || to === "moveRollSprinting") return 0.07;
  // (Into a jump at once — he's off the ground that moment, and a slow blend left him running on in the air — and down out of it softly.)
  const jump = (n: string) => n.startsWith("jumping") || n === "moveFrontFlip";
  if (jump(to)) return 0.06;
  if (jump(from)) return 0.18;
  if (to.startsWith("move") && !loop) return 0.2;
  if (from.startsWith("move")) return from.startsWith("moveRoll") ? 0.4 : 0.26; // (softly on into the walk or run: no snap between them)
  const strike = (n: string) => n.startsWith("melee") || n === "punching" || n === "hookPunch" || n === "mutantSwipe" || n === "mutantPunch" || n === "mageAttack";
  if (strike(to)) return 0.1;
  if (to === "fallingBackDeath" || to === "headHit") return 0.07;
  // (The archers' two kicks run straight on, one into the other, as one combination.)
  if (to === "archerMmaKick") return 0.17;
  if (strike(from)) return 0.28;
  // (Between the mage's way of standing and moving and a weapon's — the magic taken up or put away — a slower blend.)
  if (from.startsWith("mage") !== to.startsWith("mage")) return 0.34;
  // (Every other start and end eased in and out — soft, never a snap into a clip's first frame or out of its last.)
  return loop ? 0.32 : 0.22;
}

export class SkeletalCharacter {
  /** A light only characters get (set by GameEngine before any load) — so people stay readable in shade and at night. */
  static fillLight: Light | null = null;
  readonly root: TransformNode;
  private readonly scene: Scene;
  private readonly skeleton: Skeleton;
  private readonly mesh: AbstractMesh;
  private readonly avatar: AnimatorAvatar;
  private readonly rootBoneName: string;
  private readonly groundBoneName: string;
  private readonly animations = new Map<NinjaAnimation, AnimationGroup>();
  private readonly skinId: CharacterSkinId;
  /** What this instance's node names start with (instantiateModelsToScene's name prefix). */
  private readonly namePrefix: string;
  /** The player's own character: its fingers are animated (everyone else's are left still — see pruneStillTracks). */
  private get detailedHands(): boolean {
    return this.namePrefix === "player_";
  }
  /** Its clips blend into one another (as the player's always do) rather than cutting — the enemies', so they move smoothly. */
  crossFades = false;
  /** Where this character's clips are shared under: per skin, and apart for the player (whose clips keep their fingers). */
  private clipKey(name: NinjaAnimation): string {
    return `${this.skinId}${this.detailedHands ? "+hands" : ""}|${name}`;
  }
  /**
   * Retargeted clips shared by every instance of the same skin (same
   * skeleton, same scale): the first instance retargets a clip, and the
   * rest get a group pointing at their own bones but reusing its keyframes.
   * Retargeting copies every keyframe, so without this each crowd member
   * held its own copy of every clip — hundreds of MB, enough to crash
   * Safari on a phone.
   */
  private static sharedClips = new WeakMap<Scene, Map<string, { group: AnimationGroup; prefix: string }>>();
  /** The footwork clips' own travel and turn, read off them as they're retargeted (see ROOT_MOTION) — per skin, like the clips. */
  private static rootPaths = new WeakMap<Scene, Map<string, RootPath>>();

  /** A footwork clip's own travel and turn (see ROOT_MOTION), in world metres at this character's size — null if it isn't loaded. */
  rootPath(name: NinjaAnimation): RootPath | null {
    if (!this.animations.has(name)) return null;
    const path = SkeletalCharacter.rootPaths.get(this.scene)?.get(this.clipKey(name));
    if (!path) return null;
    const scale = Math.abs(this.root.scaling.x);
    return { ...path, x: path.x.map((v) => v * scale), z: path.z.map((v) => v * scale) };
  }
  private current: AnimationGroup | null = null;
  private playToken = 0;
  /** Node names under given root bones, cached per root-bone list — see bonesUnder(). */
  private boneNameCache = new Map<string, string[]>();
  /** While an upper-body overlay plays: the clip itself, and the mask that holds the base clip off those same bones. */
  private overlay: { group: AnimationGroup; lowerBodyMask: AnimationGroupMask; token: number; rootKey: string; held: boolean } | null = null;
  /** Separate from playToken, so starting an overlay never cancels a full-body clip's pending onComplete. */
  private overlayToken = 0;

  private constructor(scene: Scene, root: TransformNode, skeleton: Skeleton, mesh: AbstractMesh, avatar: AnimatorAvatar, skinId: CharacterSkinId, namePrefix: string) {
    this.scene = scene;
    this.skinId = skinId;
    this.namePrefix = namePrefix;
    this.root = root;
    this.skeleton = skeleton;
    this.mesh = mesh;
    this.avatar = avatar;
    const skin = CHARACTER_SKINS[skinId] as CharacterSkinDef; // the literal object type from `satisfies` below doesn't carry the optional rootBoneName/groundBoneName fields for skins that don't set them; this cast restores the full interface shape
    this.rootBoneName = skin.rootBoneName ?? ROOT_BONE_NAME;
    this.groundBoneName = skin.groundBoneName ?? GROUND_BONE_NAME;
  }

  /** Creates one independent, animatable instance. Cheap after the first call — see the architecture note above. */
  static async create(
    scene: Scene,
    name: string,
    preloadAnimations: NinjaAnimation[] = ["idle", "walkForward"],
    skinId: CharacterSkinId = "ninja",
    /**
     * How many of `preloadAnimations` (the first ones) it waits for before
     * showing up; the rest load behind it. Default: all of them. (The
     * player has two dozen clips — one slow download on a phone kept the
     * whole character from ever appearing.)
     */
    essential = preloadAnimations.length,
    /**
     * Its owner shows it (see appearIn): it stays hidden till the owner has put it into what it's really doing — no first clip seen
     * blending into the real one (an enemy's idle into its run).
     */
    manualAppear = false,
  ): Promise<SkeletalCharacter> {
    // One of this skin parked (see dispose): woken instead of a new one built — no model copied, no clips made again.
    const parked = SkeletalCharacter.takeFromPool(scene, skinId);
    if (parked) {
      const missing = preloadAnimations.filter((a) => !parked.animations.has(a));
      for (const anim of missing.slice(0, essential)) await parked.loadAnimation(anim).catch(() => undefined);
      void Promise.all(missing.slice(essential).map((a) => parked.loadAnimation(a).catch(() => undefined)));
      if (scene.isDisposed) throw new Error(`SkeletalCharacter.create("${name}"): scene was disposed`);
      const first = preloadAnimations[0];
      if (first) parked.play(first);
      if (!manualAppear) parked.appear();
      return parked;
    }
    const container = await NinjaAssets.getContainer(scene, skinId);
    // The 59MB base fetch is the one await here genuinely long enough for
    // the owning scene to have been disposed in the meantime (a component
    // unmount, a StrictMode cleanup, navigating away) — bail out cleanly
    // rather than trying to instantiate into a scene that's gone.
    if (scene.isDisposed) {
      throw new Error(`SkeletalCharacter.create("${name}"): scene was disposed while the model was loading`);
    }

    // cloneMaterials: true — the actual, confirmed root cause of "one
    // enemy's skin turns another enemy of the same type gray." With
    // this false (as it was), every instance of the same skin — every
    // Brute, every Skirmisher, all of them sharing "leonard" or
    // whichever skin, since multiple of the same archetype are alive at
    // once — shared the literal same material objects. Disposing one
    // instance (its own death/despawn) was disposing state every other
    // living instance of that skin still depended on. Cloning is cheap
    // here: Babylon's material clone is a shallow copy that still
    // references the same underlying textures, so this doesn't
    // duplicate GPU texture memory — only the small per-material
    // property object, which is what actually needed to be independent
    // per character.
    //
    // Now false again: every instance of a skin shares its materials. No
    // character changes its materials (fades use mesh.visibility), and
    // dispose() below leaves materials alone — so sharing is safe. Cloning
    // cost a hitch on every character load (each property set on a clone
    // made Babylon scan all ~3000 meshes in the scene), and the clones
    // were never freed, piling up in the scene with every reload.
    const instantiated = container.instantiateModelsToScene((n) => `${name}_${n}`, false);
    // The characters' own fill light (see GameEngine.characterFill) — they're lit by it, the world isn't. (Disposed meshes drop out of the list by themselves.)
    if (SkeletalCharacter.fillLight) for (const root of instantiated.rootNodes) SkeletalCharacter.fillLight.includedOnlyMeshes.push(...root.getChildMeshes(false));
    // The model's own built-in clips are never played (the shared humanoid library is) — drop this instance's copies.
    instantiated.animationGroups.forEach((g) => g.dispose());
    const root = instantiated.rootNodes[0] as TransformNode;
    dyeCloth(container, root.getChildMeshes(false));
    root.scaling.scaleInPlace(CHARACTER_SKINS[skinId].importScale);
    // Hidden until animations are ready and the first one has actually
    // started playing, a few lines below — instantiateModelsToScene
    // makes the mesh visible immediately, in its raw bind pose, and
    // nothing plays on it until the Promise.all beneath this finishes.
    // With many characters loading at once at startup, that await can
    // genuinely take several seconds, during which every one of them
    // would otherwise sit there visibly T-posed — exactly the reported
    // symptom. Hiding it for this window means each character now pops
    // in already animating instead.
    root.setEnabled(false);
    rememberRestPose(root);
    const mesh = root.getChildMeshes().find((m) => !!m.skeleton) as AbstractMesh;
    const skeleton = instantiated.skeletons[0];
    // _disposeResources: false — Babylon's own default here is true,
    // and AnimatorAvatar.dispose() with that default calls
    // rootNode.dispose(false, true), where that final true explicitly
    // disposes materials AND textures. cloneMaterials: true above
    // already gives each character instance its own material object,
    // but Babylon's material clone is shallow — the cloned materials
    // still point to the exact same underlying texture objects as
    // every other instance of that skin. So disposing one enemy's
    // avatar was deleting the shared GPU texture out from under every
    // other living enemy of the same skin, regardless of each having
    // its own material. Disabled here; this class's own dispose()
    // below now handles cleanup itself, deliberately *not* touching
    // materials/textures at all.
    const avatar = new AnimatorAvatar(name, root, false);

    const character = new SkeletalCharacter(scene, root, skeleton, mesh, avatar, skinId, `${name}_`);
    const drawScale = (CHARACTER_SKINS[skinId] as CharacterSkinDef).drawScale;
    if (drawScale) {
      character.baseScale = drawScale; // (see CharacterSkinDef.drawScale)
      root.scaling.setAll(drawScale);
    }
    character.rememberAsBuilt();
    // Each clip's own retargeting is isolated — a bone-name mismatch on
    // one specific clip for one specific skin (plausible: different
    // downloaded models don't all necessarily share identical skeleton
    // naming) previously meant Promise.all rejected as a whole, which
    // silently threw away the entire character — mesh, skeleton, and
    // every other animation that *would* have loaded fine, not just the
    // one broken clip. Now a failed clip logs a warning and is simply
    // unavailable for this character (play() already no-ops safely on a
    // clip that was never loaded), while everything else that succeeded
    // still works.
    const load = (anim: NinjaAnimation) =>
      character.loadAnimation(anim).catch((err) => {
        if (anim.startsWith("move")) return; // (the footwork clips not converted yet: he goes without them, quietly)
        console.warn(`SkeletalCharacter "${name}" (skin "${skinId}"): animation "${anim}" failed to load/retarget — continuing without it:`, err);
      });
    // One clip a frame in play: each is a fair bit of work (retargeted, or copied from another of this skin), and a whole character's
    // worth in one go was a visible hitch whenever someone came into range (or in a cutscene). Behind the loading screen (nobody sees a
    // hitch), as many as fit in a slice before a breath — a clip a frame there held the loading screen up for twenty seconds and more.
    const inTurn = async (anims: NinjaAnimation[]) => {
      let since = performance.now();
      for (const anim of anims) {
        await load(anim);
        if (scene.isDisposed) return;
        const burst = isLoadingScreen(scene);
        if (burst && performance.now() - since < BURST_SLICE_MS) continue;
        await new Promise<void>((resolve) => setTimeout(resolve, burst ? 0 : 16)); // (a timer, not the next frame: while the world is still being built nothing renders yet)
        since = performance.now();
      }
    };
    // The ones it needs to be seen, at most ESSENTIAL_WAIT_MS (a stalled download mustn't hold up whoever's waiting for it)…
    const essentials = inTurn(preloadAnimations.slice(0, essential));
    await Promise.race([essentials, new Promise((r) => setTimeout(r, ESSENTIAL_WAIT_MS))]);
    // …and the rest as they come (playing one that isn't in yet does nothing).
    void essentials.then(() => inTurn(preloadAnimations.slice(essential)));

    if (scene.isDisposed) {
      instantiated.rootNodes.forEach((n) => n.dispose());
      throw new Error(`SkeletalCharacter.create("${name}"): scene was disposed while animations were loading`);
    }

    // Shown only once its first clip is really playing — never in its bind pose (a T-pose), however long that takes to arrive.
    const first = preloadAnimations[0];
    const show = () => {
      if (character.animations.size === 0 && first) return; // (nothing in yet)
      if (!character.current && first) character.play(first);
      if (character.active) character.appear();
    };
    if (!first || character.animations.has(first)) {
      if (first) character.play(first);
      if (!manualAppear) character.appear(); // re-shown now that the first animation is already playing — see the setEnabled(false) call above
    } else if (!manualAppear) void essentials.then(show);
    return character;
  }

  /** Keeps a copy of a freshly retargeted clip for later instances of this skin (see sharedClips). It isn't played itself. */
  private shareClip(name: NinjaAnimation, retargeted: AnimationGroup) {
    let clips = SkeletalCharacter.sharedClips.get(this.scene);
    if (!clips) {
      clips = new Map();
      SkeletalCharacter.sharedClips.set(this.scene, clips);
    }
    const key = this.clipKey(name);
    if (clips.has(key)) return;
    // Its own group (sharing the keyframes), so this instance disposing its clips later doesn't empty it.
    const template = retargeted.clone(`${key}_shared`, (target) => target);
    template.stop();
    clips.set(key, { group: template, prefix: this.namePrefix });
  }

  /** Gives this instance a clip another instance of its skin already retargeted, pointed at its own bones. False if there isn't one yet (or it doesn't fit). */
  private useSharedClip(name: NinjaAnimation): boolean {
    const shared = SkeletalCharacter.sharedClips.get(this.scene)?.get(this.clipKey(name));
    if (!shared) return false;
    const ownNodes = new Map<string, Node>();
    for (const node of this.root.getDescendants(false)) ownNodes.set(node.name, node);
    const targets: Node[] = [];
    for (const targeted of shared.group.targetedAnimations) {
      const targetName: string = targeted.target?.name ?? "";
      const own = targetName.startsWith(shared.prefix) ? ownNodes.get(this.namePrefix + targetName.slice(shared.prefix.length)) : undefined;
      if (!own) return false;
      targets.push(own);
    }
    let i = 0;
    const group = shared.group.clone(`${name}_retargeted`, () => targets[i++]); // cloneAnimations false: the keyframes are shared
    group.stop();
    this.animations.set(name, group);
    return true;
  }

  /** Loads + retargets one clip onto this instance's own skeleton, if not already loaded. Safe to call repeatedly. */
  async loadAnimation(name: NinjaAnimation): Promise<void> {
    if (this.animations.has(name)) return;
    const source = await NinjaAssets.getAnimationSource(this.scene, name);
    if (this.scene.isDisposed) return; // the character itself is about to be garbage; no point retargeting onto a dead scene
    if (this.animations.has(name)) return; // loaded meanwhile by another call
    if (this.useSharedClip(name)) return;

    // Against the bind pose, whatever the character is doing right now (see withRestPose).
    const retargeted = withRestPose(
      this.root,
      () =>
        withKeys(source, () =>
          this.avatar.retargetAnimationGroup(source, {
            animationGroupName: `${name}_retargeted`,
            rootNodeName: this.rootBoneName,
            groundReferenceNodeName: this.groundBoneName,
            fixGroundReference: true,
            fixRootPosition: true,
          }),
        ),
      [...this.animations.values()],
    );
    if (ROOT_MOTION.has(name)) {
      const path = extractRootPath(retargeted, this.rootBoneName, this.root, TURNS.has(name));
      if (path) {
        let paths = SkeletalCharacter.rootPaths.get(this.scene);
        if (!paths) SkeletalCharacter.rootPaths.set(this.scene, (paths = new Map()));
        paths.set(this.clipKey(name), path);
      }
    }
    if (STRAIGHTEN[name] !== undefined) extractRootPath(retargeted, this.rootBoneName, this.root, true, STRAIGHTEN[name]);
    // (The archers' dive and kick too go by the character's own up: an armature lying turned has its height in another axis, and "keeping its
    // height" kept its travel ahead instead — it slid along upright and never went down over the ground.)
    removeRootMotion(retargeted, this.rootBoneName, KEEPS_HIP_HEIGHT.has(name), ROOT_MOTION.has(name) || name === "archerJump" || name === "stonerRankyaku" ? this.root : null);
    pruneStillTracks(retargeted, this.rootBoneName, this.detailedHands);
    if (QUALITY.name !== "high" && !this.detailedHands) thinKeys(retargeted);
    // Blends into this clip from whatever pose was actually showing the
    // instant it starts playing, rather than cutting instantly — Babylon
    // tracks this per bone/property on the Animation object itself, not
    // per AnimationGroup, so this works across a full switch between two
    // entirely different groups (e.g. running -> a melee swing) exactly
    // the same way it would within one. blendingSpeed 0.15 is well above
    // Babylon's own default (0.01, a much longer blend meant for subtler
    // transitions) — picked to be quick enough not to noticeably delay a
    // combat action's own start, while still smoothing over what was a
    // hard, visible cut, especially reported between a fast, high-motion
    // clip like running and a melee swing's starting pose.
    //
    // Scoped to just the melee attack chain's clips plus headHit, not
    // every animation — applying it globally (the first version of
    // this) made walk/run/idle and every other transition feel slower
    // too, which was never asked for. headHit was added after repeated
    // feedback that it "snaps completely" even at a slow speedRatio —
    // this is the actual fix for that: speed alone can't smooth an
    // instant pose-to-pose cut, only blending can, and this clip was
    // never included here before now.
    // (Not the player's: his clips cross-fade on a curve of their own — see play.)
    if (
      !this.detailedHands &&
      (name === "meleeAttackDownward" ||
        name === "meleeAttackHorizontal" ||
        name === "meleeAttack360" ||
        name === "meleeShieldSlash" ||
        name === "headHit" ||
        name === "punching" ||
        name === "hookPunch" ||
        name === "budMount" ||
        name === "budHover" ||
        name === "budDismount")
    ) {
      for (const targeted of retargeted.targetedAnimations) {
        targeted.animation.enableBlending = true;
        targeted.animation.blendingSpeed = 0.15;
      }
    }
    // People and enemies (not the player, whose own clips must answer at once): standing, walking and talking ease into one
    // another rather than cutting — a stop or a start reads as a step, not a jolt.
    if (!this.detailedHands && (name.startsWith("idle") || name === "walkForward" || name === "running" || name.startsWith("talking"))) {
      for (const targeted of retargeted.targetedAnimations) {
        targeted.animation.enableBlending = true;
        targeted.animation.blendingSpeed = 0.07;
      }
    }
    retargeted.stop();
    packKeys(retargeted);
    this.animations.set(name, retargeted);
    this.shareClip(name, retargeted);
  }

  /**
   * A blow landing: the clip playing now all but stops for `ms`, then runs on — the tiny catch in a swing that makes a hit feel solid.
   */
  hitPause(ms = 30, factor = 0.3) {
    const group = this.current;
    if (!group || this.hitPaused) return;
    const ratio = group.speedRatio;
    this.hitPaused = true;
    group.speedRatio = ratio * factor;
    setTimeout(() => {
      this.hitPaused = false;
      if (this.current === group && group.speedRatio === ratio * factor) group.speedRatio = ratio;
    }, ms);
  }
  private hitPaused = false;

  /** Its clip stopped dead where it is (frozen in ice, stunned) — or, `false`, let go again at the pace it had. */
  setFrozen(on: boolean) {
    const group = this.current;
    if (!group) return;
    if (on) {
      if (this.frozenRatio === null) this.frozenRatio = group.speedRatio || 1;
      group.speedRatio = 0;
    } else if (this.frozenRatio !== null) {
      group.speedRatio = this.frozenRatio;
      this.frozenRatio = null;
    }
  }
  private frozenRatio: number | null = null;

  /** The clip playing now, at this pace — a walk matched to how fast they're really going, so the feet don't slide. */
  setCurrentPace(ratio: number) {
    if (this.current && !this.hitPaused) this.current.speedRatio = ratio;
  }

  /**
   * Switches the active animation. No-ops if it's already playing (looping
   * only — a one-shot can always be restarted), or if it hasn't been
   * loaded via loadAnimation()/preloadAnimations yet. `onComplete` fires
   * once the clip's own duration has elapsed — gated on a per-call token,
   * not on `this.current` still pointing at the same group (verified that
   * check alone is insufficient: restarting the *same* clip mid-attack
   * keeps `current` pointing at the identical object, so an interrupted
   * call's stale timer would still pass an object-identity check; a
   * monotonic token distinguishes "this exact play() call" from any later
   * one, including a restart of the same clip).
   *
   * `speedRatio` (default 1) plays the clip faster/slower than its baked
   * rate via AnimationGroup's own speedRatio property — by default the
   * completion timer is divided by it too, so a sped-up clip's onComplete
   * still fires at the moment it actually visually finishes.
   *
   * `explicitDurationMs`, if given, overrides that computed timing
   * entirely — for a one-shot that should hand control back to the
   * caller sooner than its own visual playback actually finishes,
   * without needing to speed up the clip itself to get there. This is
   * what actually lets combat swings play at something closer to their
   * natural, weighty speed while still cutting back to movement control
   * quickly: since play() is called again immediately once control
   * returns (its own stop(true) cuts the previous group off mid-motion),
   * the swing visibly gets interrupted partway through rather than
   * playing out to its own natural end — "slower motion, quicker
   * cutoff" are two independent knobs once this is set, not the same
   * one.
   */
  play(name: NinjaAnimation, loop = true, onComplete?: () => void, speedRatio = 1, explicitDurationMs?: number) {
    const group = this.animations.get(name);
    if (!group) return;
    this.heldAt = null;
    // A full-body one-shot (a melee swing, a hit reaction, death) takes
    // over the whole skeleton, so any upper-body overlay ends here — as
    // does an overlay of this very clip (it can't be base and overlay at once).
    if (!loop || this.overlay?.group === group) this.stopUpperBody();
    // Already looping: just its pace follows (restarting it whenever the pace changed froze the legs of a clip paced to a speed that
    // wobbles from frame to frame).
    if (loop && group === this.current && group.isPlaying) {
      group.speedRatio = speedRatio;
      return;
    }
    // The player's own clips cross-fade: the one going out keeps playing under the new one while their weights pass over on an eased
    // curve — no longer than a cut would take to read, but with no corner in it (see stepCrossFade). Going back to the clip that's
    // just fading out (a stop and straight on again) picks it up where it is rather than restarting it.
    const fade = this.detailedHands || this.crossFades ? crossFadeSeconds(this.currentName(), name, loop) : 0;
    if (fade > 0 && this.fadingOut?.group === group && loop) {
      const back = this.fadingOut;
      this.fadingOut = this.current ? { group: this.current, from: this.current.weight > 0 ? this.current.weight : 1 } : null;
      this.fadeIn = { elapsed: 0, seconds: fade, from: back.group.weight };
      group.speedRatio = speedRatio;
      group.mask = this.overlay ? this.overlay.lowerBodyMask : null;
      this.current = group;
      ++this.playToken;
      this.stepCrossFade(0);
      return;
    }
    this.endCrossFade();
    if (this.current) {
      if (fade > 0 && this.current !== group) {
        this.fadingOut = { group: this.current, from: 1 };
        this.fadeIn = { elapsed: 0, seconds: fade, from: 0 };
        this.current.mask = this.overlay ? this.overlay.lowerBodyMask : null; // (an overlay keeps the upper body meanwhile)
      } else {
        this.current.stop(true);
        this.current.mask = null;
      }
    }
    group.speedRatio = speedRatio;
    // While an overlay owns the upper body, the new base clip only drives the legs/hips.
    group.mask = this.overlay ? this.overlay.lowerBodyMask : null;
    group.play(loop);
    this.current = group;
    if (this.fadeIn) this.stepCrossFade(0);
    const myToken = ++this.playToken; // invalidates any pending one-shot timer from a previous call, looping or not
    if (onComplete && !loop) {
      const durationMs = explicitDurationMs ?? Math.max(0, (clipSeconds(group) / speedRatio) * 1000);
      setTimeout(() => {
        if (this.playToken === myToken) onComplete();
      }, durationMs);
    }
  }

  /**
   * The full-body clip playing now, put `seconds` into it (its own time) — held there (`hold`: a pose kept, the float's height in the
   * air) or played on from there.
   */
  seekCurrent(seconds: number, hold: boolean, speedRatio?: number) {
    const group = this.current;
    if (!group) return;
    this.heldAt = hold ? seconds : null;
    const fps = group.targetedAnimations[0]?.animation.framePerSecond ?? 60;
    if (speedRatio !== undefined) group.speedRatio = speedRatio;
    if (!group.isStarted) group.play(false);
    group.goToFrame(Math.min(group.to, group.from + seconds * fps));
    if (hold) group.pause();
    else if (!group.isPlaying) group.play(false);
  }

  /** The clip fading out under the current one, and how far the fade in has come (see play). */
  private fadingOut: { group: AnimationGroup; from: number } | null = null;
  private fadeIn: { elapsed: number; seconds: number; from: number } | null = null;

  private stepCrossFade(dt: number) {
    if (!this.fadeIn || !this.current) return;
    this.fadeIn.elapsed += dt;
    const t = Math.min(1, this.fadeIn.elapsed / this.fadeIn.seconds);
    // Smootherstep: starts and ends with no jolt (zero speed and zero acceleration at both ends).
    const k = t * t * t * (t * (t * 6 - 15) + 10);
    const w = this.fadeIn.from + (1 - this.fadeIn.from) * k;
    this.current.weight = w;
    if (this.fadingOut) this.fadingOut.group.weight = this.fadingOut.from * (1 - w);
    if (t >= 1) this.endCrossFade();
  }

  private endCrossFade() {
    if (this.fadingOut) {
      const out = this.fadingOut.group;
      if (out !== this.current) {
        out.stop(true);
        out.mask = null;
      }
      out.weight = -1; // (back to unweighted)
      this.fadingOut = null;
    }
    if (this.current) this.current.weight = -1;
    this.fadeIn = null;
  }

  /** Where holdPose holds the clip playing now (its own seconds), or null: not held. */
  private heldAt: number | null = null;

  /**
   * `name` held still `seconds` into it, the whole body — started first if it isn't what's playing, and if it's playing short of
   * there, played on to it first.
   */
  holdPose(name: NinjaAnimation, seconds: number) {
    const group = this.animations.get(name);
    if (!group) return;
    if (this.current !== group) this.play(name, false);
    else if (this.heldAt === seconds) return;
    else if (group.isPlaying) {
      const fps = group.targetedAnimations[0]?.animation.framePerSecond ?? 60;
      const at = group.animatables[0]?.masterFrame ?? group.to;
      if (at < group.from + seconds * fps) return;
    }
    this.seekCurrent(seconds, true);
  }

  /** Whether `name` is the full-body clip playing now. */
  isCurrent(name: NinjaAnimation): boolean {
    return !!this.current && this.animations.get(name) === this.current;
  }

  /** How long a clip runs (s, at its own pace), 0 if it isn't loaded. */
  clipLength(name: NinjaAnimation): number {
    const group = this.animations.get(name);
    return group ? clipSeconds(group) : 0;
  }

  /** The full-body clip playing now (Multiplayer sends it to the others). */
  currentClipName(): NinjaAnimation | null {
    return this.currentName();
  }

  private currentName(): NinjaAnimation | null {
    for (const [n, g] of this.animations) if (g === this.current) return n;
    return null;
  }

  /** Node names of the given root bones and every bone below them in the hierarchy. */
  private bonesUnder(rootBones: string[]): string[] {
    const key = rootBones.join("|");
    let names = this.boneNameCache.get(key);
    if (!names) {
      const roots = new Set(rootBones);
      const isUnder = (bone: (typeof this.skeleton.bones)[number]): boolean => {
        for (let b: typeof bone | null = bone; b; b = b.getParent()) {
          if (roots.has(b.name)) return true;
        }
        return false;
      };
      names = this.skeleton.bones
        .filter(isUnder)
        .map((b) => b.getTransformNode()?.name)
        .filter((n): n is string => !!n);
      this.boneNameCache.set(key, names);
    }
    return names;
  }

  /**
   * Plays a one-shot clip on part of the body only — by default the
   * upper body (spine and everything above it), or just the bones under
   * `rootBones` — while whatever base clip is playing (walk, run, strafe,
   * idle) keeps driving everything else. E.g. firing a gun with the arms
   * while the legs keep walking, the way GTA layers shooting over
   * movement. Ends after `durationMs` (or the clip's own length), then
   * hands those bones back to the base clip. Restarting it (another shot)
   * just restarts the overlay.
   */
  playUpperBody(name: NinjaAnimation, speedRatio = 1, durationMs?: number, onComplete?: () => void, rootBones: string[] = ["mixamorig:Spine"], fromSeconds = 0) {
    const group = this.animations.get(name);
    if (!group || group === this.current) return;
    const token = this.startOverlay(group, rootBones, speedRatio, false);
    // (Begun part way in — its wind-up skipped, straight to the snap.)
    const fps = group.targetedAnimations[0]?.animation.framePerSecond ?? 30;
    if (fromSeconds > 0) group.goToFrame(Math.min(group.to, group.from + fromSeconds * fps));
    const ms = durationMs ?? Math.max(0, ((clipSeconds(group) - fromSeconds) / speedRatio) * 1000);
    setTimeout(() => {
      if (this.overlay?.token !== token) return; // replaced by a newer overlay or a full-body clip
      this.stopUpperBody();
      onComplete?.();
    }, ms);
  }

  /**
   * Like playUpperBody, but loops and stays on until stopUpperBody() (or
   * a full-body clip, or another overlay) ends it — e.g. holding the arms
   * in the gun-aiming pose while the legs walk. Calling it again with the
   * same clip and bones is a no-op, so it's safe to call every frame.
   */
  holdUpperBody(name: NinjaAnimation, rootBones: string[] = ["mixamorig:Spine"]) {
    const group = this.animations.get(name);
    if (!group || group === this.current) return;
    if (this.overlay?.held && this.overlay.group === group && this.overlay.rootKey === rootBones.join("|")) return;
    this.startOverlay(group, rootBones, 1, true);
  }

  /** Which clip is currently overlaid on part of the body, and whether it's a held (looping) one. */
  /** The full-body clip playing now (not an upper-body overlay). */
  getCurrentAnimation(): NinjaAnimation | null {
    for (const [name, group] of this.animations) {
      if (group === this.current) return name;
    }
    return null;
  }

  getUpperBodyOverlay(): { name: NinjaAnimation; held: boolean } | null {
    if (!this.overlay) return null;
    for (const [name, group] of this.animations) {
      if (group === this.overlay.group) return { name, held: this.overlay.held };
    }
    return null;
  }

  private startOverlay(group: AnimationGroup, rootBones: string[], speedRatio: number, loop: boolean): number {
    const names = this.bonesUnder(rootBones);
    const rootKey = rootBones.join("|");
    // (Eased into, from the pose those bones are in now — a new overlay, not the same one again: a gun's next shot stays sharp.)
    if (!this.overlay || this.overlay.group !== group || this.overlay.rootKey !== rootKey) this.beginFade(names);
    // A different clip or a different set of bones: end the old overlay cleanly first.
    if (this.overlay && (this.overlay.group !== group || this.overlay.rootKey !== rootKey)) this.stopUpperBody(false);
    const lowerBodyMask = this.overlay?.lowerBodyMask ?? new AnimationGroupMask(names, AnimationGroupMaskMode.Exclude);
    const token = ++this.overlayToken;
    this.overlay = { group, lowerBodyMask, token, rootKey, held: loop };

    if (this.current) this.current.mask = lowerBodyMask;
    group.mask = new AnimationGroupMask(names, AnimationGroupMaskMode.Include);
    group.stop(true);
    group.speedRatio = speedRatio;
    group.play(loop);
    return token;
  }

  /** An overlay coming or going: those bones' pose now, eased out of over OVERLAY_FADE_SECONDS (see applyFade). */
  private fade: { nodes: TransformNode[]; from: Quaternion[]; left: number } | null = null;

  private beginFade(names: string[]) {
    if (!this.active) return;
    const nodes: TransformNode[] = [];
    const from: Quaternion[] = [];
    for (const name of names) {
      const node = this.getBoneNode(name);
      if (!node?.rotationQuaternion) continue;
      nodes.push(node);
      from.push(node.rotationQuaternion.clone());
    }
    if (!nodes.length) return;
    this.fade = { nodes, from, left: OVERLAY_FADE_SECONDS };
    fadingCharacters(this.scene).add(this);
  }

  /** After the clips each frame: the faded bones blended from their old pose toward the clips' (see beginFade). */
  applyFade(dt: number) {
    const f = this.fade;
    if (!f || f.left <= 0) {
      this.fade = null;
      fadingCharacters(this.scene).delete(this);
      return;
    }
    f.left -= dt;
    const k = Math.max(0, f.left / OVERLAY_FADE_SECONDS);
    const old = k * k * (3 - 2 * k);
    f.nodes.forEach((node, i) => {
      const q = node.rotationQuaternion;
      if (q) Quaternion.SlerpToRef(f.from[i], q, 1 - old, q);
    });
  }

  /** A bone's animated TransformNode by its Mixamo name (e.g. "mixamorig:Spine2") — for procedural adjustments layered on top of the animation. */
  getBoneNode(name: string): TransformNode | null {
    return this.findBone(name)?.getTransformNode() ?? null;
  }

  /**
   * Closes a hand into a fist round a grip — call after the animations each frame (it overrides what they set): each finger's joints
   * bent from their rest pose by `angle` about `axis` (in the bone's own space), the thumb's by `thumbAngle` about `thumbAxis`.
   */
  curlFingers(side: "Left" | "Right", axis: Vector3, angle: number, thumbAxis: Vector3, thumbAngle: number) {
    for (const finger of ["Index", "Middle", "Ring", "Pinky", "Thumb"]) {
      const thumb = finger === "Thumb";
      for (let joint = 1; joint <= 3; joint++) {
        const node = this.getBoneNode(`mixamorig:${side}Hand${finger}${joint}`);
        const rest = node && restPose.get(node)?.rotation;
        if (!node || !rest || !node.rotationQuaternion) continue;
        // The knuckles a little less than the middle joints, as a hand closes.
        const bend = (thumb ? thumbAngle : angle) * (joint === 1 ? 0.8 : 1);
        rest.multiplyToRef(Quaternion.RotationAxis(thumb ? thumbAxis : axis, bend), node.rotationQuaternion);
      }
    }
  }

  /** Ends any upper-body overlay and gives the upper body back to the base clip (eased back, unless `ease` is false). */
  stopUpperBody(ease = true) {
    if (!this.overlay) return;
    if (ease) this.beginFade(this.bonesUnder(this.overlay.rootKey.split("|")));
    this.overlay.group.stop(true);
    this.overlay.group.mask = null;
    this.overlay = null;
    if (this.current) this.current.mask = null; // un-pauses the base clip's upper-body bones
  }

  /** A loaded clip's natural length in seconds at speedRatio 1, or 0 if it isn't loaded. */
  getAnimationDuration(name: NinjaAnimation): number {
    const group = this.animations.get(name);
    return group ? clipSeconds(group) : 0;
  }

  isAnimationLoaded(name: NinjaAnimation): boolean {
    return this.animations.has(name);
  }

  getCurrentAnimationName(): NinjaAnimation | null {
    let found: NinjaAnimation | null = null;
    this.animations.forEach((group, name) => {
      if (group === this.current) found = name;
    });
    return found;
  }

  private squashTimer = 0;

  /** A quick whole-body squash-and-stretch — call right when landing from a jump. Same technique the old procedural rig used, reapplied here to `root.scaling`. */
  playLandSquash() {
    this.squashTimer = 0.18;
  }

  /**
   * Call once per frame — drives the landing-squash decay. (The skeleton
   * itself is re-posed by Babylon during rendering, only for characters
   * actually on screen; this used to force it for every character every
   * frame, a large cost with ~150 characters in the city.)
   */
  /**
   * Keeps its feet on the ground (people and enemies on uneven ground): the
   * model is stood by its middle, so on a slope one foot was in the air and
   * the other in the hill. Each frame the hips are moved up or down so the
   * planted foot meets the ground under it — on a slope the difference is
   * split, a little in the air and a little in the hill rather than all of
   * either. Only close to the camera (nobody sees it further off).
   */
  get groundFeet(): boolean {
    return this.grounding;
  }
  set groundFeet(on: boolean) {
    this.grounding = on;
    const set = groundedCharacters(this.scene);
    if (on) {
      if (!set.has(this)) this.groundFresh = true; // (its first frame meets the ground at once — no sinking in while it eases there)
      this.groundReleasing = false;
      set.add(this);
    } else if (set.has(this)) {
      this.groundReleasing = true;
      this.groundReleaseTime = 0;
    } // (eased back to the clip's own height, then let go — no pop)
  }
  private grounding = false;
  private groundFresh = false;
  /** Feet held to the ground frame by frame, with no easing down either (the player's own guard: its crouch is quick; a landing). */
  groundSnap = false;
  /** A landing: the hips this far down (m), the knees bending to keep the feet where they are (see groundTheFeet). */
  landCrouch = 0;
  private groundReleasing = false;
  private groundReleaseTime = 0;
  /** The model's own feet-to-ground mismatch, eased (see groundTheFeet). */
  private groundBias = 0;
  /** How far the hips are moved this frame (metres, world up), eased. */
  private groundShift = 0;
  private hipsBefore: Vector3 | null = null;
  /** Each leg's thigh, knee, ankle and toe (see bendLeg). */
  private legs: { up: TransformNode; knee: TransformNode; foot: TransformNode; toe: TransformNode }[] | null | undefined;
  /** Its legs' length (hip to ankle) in its model's own units (see groundTheFeet). */
  private legUnits: number | null = null;
  /** Each leg's lift (m) as eased frame to frame — never switched on or off at once (that snapped the knee out to the side mid-step). */
  private legLift = [0, 0];
  /** The leg bones' own turns before bendLeg turned them, put back with the hips. */
  private legsBefore: [TransformNode, Quaternion][] = [];

  /** Puts the hips (and any leg bent this frame) back where the clip had them (before the next frame's clip, and when grounding stops). */
  restoreHips() {
    for (let i = this.legsBefore.length - 1; i >= 0; i--) this.legsBefore[i][0].rotationQuaternion?.copyFrom(this.legsBefore[i][1]); // (backwards: a bone saved twice ends as first saved)
    this.legsBefore.length = 0;
    if (!this.hipsBefore) return;
    this.getBoneNode(this.rootBoneName)?.position.copyFrom(this.hipsBefore);
    this.hipsBefore = null;
  }

  /** Measures the feet against the ground and moves the hips (see groundFeet). */
  groundTheFeet(dt: number, camera: Vector3 | null) {
    if (!this.active || !this.root.isEnabled()) return;
    const p = this.root.position;
    if (camera && Math.abs(p.x - camera.x) + Math.abs(p.z - camera.z) > GROUNDING_DISTANCE) {
      this.groundShift = 0;
      return;
    }
    if (this.legs === undefined) {
      const leg = (side: string) => {
        const [up, knee, foot] = ["UpLeg", "Leg", "Foot"].map((b) => this.getBoneNode(`mixamorig:${side}${b}`));
        const toe = this.getBoneNode(`mixamorig:${side}ToeBase`) ?? foot;
        return up && knee && foot && toe ? { up, knee, foot, toe } : null;
      };
      const l = leg("Left");
      const r = leg("Right");
      this.legs = l && r ? [l, r] : null;
    }
    const hips = this.getBoneNode(this.rootBoneName);
    if (!this.legs || !hips) return;
    this.root.computeWorldMatrix(true);
    this.fresh.clear();
    // How big it is against a man (a mutant's stride and its feet's mismatches are that much bigger), measured once at its own scale.
    if (this.legUnits === null) {
      const [l] = this.legs;
      this.legUnits = (Vector3.Distance(this.worldOf(l.up), this.worldOf(l.knee)) + Vector3.Distance(this.worldOf(l.knee), this.worldOf(l.foot))) / Math.abs(this.root.scaling.y);
    }
    const size = (this.legUnits * Math.abs(this.root.scaling.y)) / HUMAN_LEG;
    // Worked out from the ground, never from where the feet are this frame (following them bobbed the body up and down with every
    // step — a shake): the hips come down by how much lower a foot stands at the side of it on the slope it's on (its steepness under
    // its middle — smooth as it moves), and each foot's knee bends to lift it by how much higher its own ground is than that (see
    // bendLeg).
    const toes = this.legs.map((leg) => this.worldOf(leg.toe));
    // (In the world: the player's model hangs off his body, so its own position is only its place under that.)
    const at = this.root.getAbsolutePosition();
    const middle = sampleGroundHeight(at.x, at.z);
    const rise = toes.map((t) => sampleGroundHeight(t.x, t.z) - middle);
    const d = SLOPE_SAMPLE;
    // (Four samples of the ground: taken again only once it's moved a hand's breadth — standing, walking slowly, the same slope.)
    if (!this.slopeAt || Math.abs(this.slopeAt.x - at.x) + Math.abs(this.slopeAt.z - at.z) > SLOPE_RESAMPLE) {
      const steepNow = Math.hypot(sampleGroundHeight(at.x + d, at.z) - sampleGroundHeight(at.x - d, at.z), sampleGroundHeight(at.x, at.z + d) - sampleGroundHeight(at.x, at.z - d)) / (2 * d);
      this.slopeAt = { x: at.x, z: at.z, steep: steepNow };
    }
    const steep = this.slopeAt.steep;
    const downhill = -Math.min(1, steep) * STANCE_HALF * size;
    // The model's own mismatch (feet a little in the ground or over it, as its clip and its scale have them): the nearer foot's gap,
    // its ground's rise taken out — eased slowly (a step's lift mustn't move the body), quickly while the guard crouches.
    // (Measured against the middle's ground, not each foot's: the slope's the hips' and knees' to answer, not the mismatch's.)
    const mismatch = Math.min(toes[0].y, toes[1].y) - middle - TOE_CLEARANCE * size;
    // (Not while it's let go — off the ground, in a jump: its height in the air is no mismatch. Taken for one, it pushed the hips 30 cm
    // down through the jump, and after the landing they came back up out of the ground only slowly.)
    if (this.groundFresh) this.groundBias = mismatch;
    else if (!this.groundReleasing) this.groundBias += (mismatch - this.groundBias) * Math.min(1, dt * (this.groundSnap ? 30 : GROUND_BIAS_RATE));
    const most = MAX_GROUND_SHIFT * size; // (a giant's legs are that much longer — and so is any mismatch in them)
    // Letting go (see groundFeet): eased back to the clip's own height, then let go — no pop.
    if (this.groundReleasing) this.groundReleaseTime += dt;
    const fading = this.groundReleasing && this.groundReleaseTime > 0.9;
    const want = fading ? 0 : Math.max(-most, Math.min(most, downhill - this.groundBias));
    if (this.groundFresh) {
      this.groundFresh = false;
      this.groundShift = want;
    } else this.groundShift += (want - this.groundShift) * Math.min(1, dt * (this.groundSnap ? 60 : this.groundReleasing ? 30 : GROUND_SHIFT_RATE));
    if (this.groundReleasing && Math.abs(this.groundShift) < 0.006 && this.groundReleaseTime > 0.15) {
      this.groundReleasing = false;
      this.groundReleaseTime = 0;
      this.groundShift = 0;
      groundedCharacters(this.scene).delete(this);
      return;
    }
    const hipShift = this.groundShift - (this.groundReleasing ? 0 : this.landCrouch);
    if (Math.abs(hipShift) >= 0.002) {
      // Up in the world, in the hips' parent's frame.
      const parent = hips.parent as TransformNode | null;
      if (!parent) return;
      parent.computeWorldMatrix(true);
      const local = Vector3.TransformNormal(new Vector3(0, hipShift, 0), parent.getWorldMatrix().clone().invert());
      this.hipsBefore = hips.position.clone();
      hips.position.addInPlace(local);
      this.fresh.clear(); // (everything hangs off the hips)
    }
    // The uphill foot (its ground higher than the downhill one's): its knee bent to lift it that much — eased in and out, and let go
    // of while it's off the ground (a jump: no ground to reach for — bending for it in the air wobbled the legs about).
    const easeLift = Math.min(1, dt * LEG_LIFT_RATE);
    if (fading || this.groundReleasing) {
      this.legLift[0] += (0 - this.legLift[0]) * easeLift;
      this.legLift[1] += (0 - this.legLift[1]) * easeLift;
      if (fading) return;
    }
    // (The way the body faces: square to the line between its hips, flat — up × left-to-right, in Babylon's left-handed world.)
    const [left, right] = this.legs;
    const facing = Vector3.Cross(Vector3.Up(), this.worldOf(right.up).subtract(this.worldOf(left.up)));
    facing.y = 0;
    if (facing.lengthSquared() < 1e-8) return;
    facing.normalize();
    // Which feet the clip has down (2026-11-16): a foot it has lifted mid-step gets only part of its ground's rise — enough to clear the
    // slope — not the planted foot's full bend (that folded the swinging leg up oddly on rough ground). Judged by the toes' own heights
    // over the model's root, as the clip has them (the hips aren't moved yet), never by the ground.
    const toeRel = toes.map((t) => t.y - at.y);
    const lowest = Math.min(toeRel[0], toeRel[1]);
    const planted = toeRel.map((r) => 1 - smoothstep01((r - lowest - 0.03 * size) / (STEP_LIFT * size)));
    this.legs.forEach((leg, i) => {
      if (!this.groundReleasing) {
        const want = Math.min(MAX_FOOT_LIFT * size, rise[i] - downhill) * (0.5 + 0.5 * planted[i]);
        this.legLift[i] += ((want > LEG_IK_MIN * size ? want : 0) - this.legLift[i]) * easeLift;
      }
      const lift = this.legLift[i] + (this.groundReleasing ? 0 : this.landCrouch);
      if (lift > 0.004 * size) this.bendLeg(leg, lift, facing);
    });
    if (this.groundReleasing) return;
    // A planted foot set to the slope (toes up a hill, down it), as a real foot is — never more than FOOT_PITCH_MAX, eased in and out.
    const footLen = 0.25 * size;
    this.legs.forEach((leg, i) => {
      const toe = this.worldOf(leg.toe);
      const slope = (sampleGroundHeight(toe.x + facing.x * footLen, toe.z + facing.z * footLen) - sampleGroundHeight(toe.x - facing.x * footLen, toe.z - facing.z * footLen)) / (2 * footLen);
      const wantPitch = Math.max(-FOOT_PITCH_MAX, Math.min(FOOT_PITCH_MAX, Math.atan(slope))) * planted[i] * 0.8;
      this.footPitch[i] += (wantPitch - this.footPitch[i]) * Math.min(1, dt * FOOT_PITCH_RATE);
      if (Math.abs(this.footPitch[i]) < 0.01) return;
      const foot = this.worldOf(leg.foot);
      const along = Math.hypot(toe.x - foot.x, toe.z - foot.z);
      if (along < 1e-4 || !leg.foot.rotationQuaternion) return;
      this.legsBefore.push([leg.foot, leg.foot.rotationQuaternion.clone()]);
      this.aimBone(leg.foot, toe, toe.add(new Vector3(0, along * Math.tan(this.footPitch[i]), 0)));
      this.stale(leg.foot);
    });
    // The body leans into a hill — forward climbing it, a little back going down — as a walker does to keep his balance over his feet.
    const spine = this.spineBone();
    if (!spine?.rotationQuaternion) return;
    const reach = 0.6 * size;
    const bodySlope = (sampleGroundHeight(at.x + facing.x * reach, at.z + facing.z * reach) - sampleGroundHeight(at.x - facing.x * reach, at.z - facing.z * reach)) / (2 * reach);
    const wantLean = Math.max(-LEAN_MAX * 0.6, Math.min(LEAN_MAX, bodySlope * LEAN_PER_SLOPE));
    this.lean += (wantLean - this.lean) * Math.min(1, dt * LEAN_RATE);
    if (Math.abs(this.lean) < 0.005) return;
    const pivot = this.worldOf(spine);
    const chest = this.worldOf(this.chestBone() ?? spine);
    const up = chest.subtract(pivot);
    const len = up.length();
    if (len < 1e-4) return;
    this.legsBefore.push([spine, spine.rotationQuaternion.clone()]);
    this.aimBone(spine, chest, chest.add(facing.scale(len * Math.tan(this.lean))));
    this.fresh.clear();
  }

  /** Each planted foot's tilt to the slope (radians, eased), and the body's lean into it (see groundTheFeet). */
  private footPitch = [0, 0];
  private lean = 0;
  private spineNode: TransformNode | null | undefined;
  private chestNode: TransformNode | null | undefined;
  private spineBone(): TransformNode | null {
    if (this.spineNode === undefined) this.spineNode = this.getBoneNode("mixamorig:Spine") ?? null;
    return this.spineNode;
  }
  private chestBone(): TransformNode | null {
    if (this.chestNode === undefined) this.chestNode = this.getBoneNode("mixamorig:Neck") ?? this.getBoneNode("mixamorig:Spine2") ?? null;
    return this.chestNode;
  }

  /**
   * A node's place in the world this frame (its chain from the model's root brought up to date first — only as far up as hasn't been
   * already this pass: see fresh). It was the whole chain every time, a dozen and more times a character a frame: the foot-planting
   * was the biggest single cost of a fight with many about.
   */
  private worldOf(node: TransformNode): Vector3 {
    const chain: TransformNode[] = [];
    for (let n: Node | null = node; n && n !== this.root && !this.fresh.has(n as TransformNode); n = n.parent) if (n instanceof TransformNode) chain.unshift(n);
    for (const n of chain) {
      n.computeWorldMatrix(true);
      this.fresh.add(n);
    }
    return node.getAbsolutePosition().clone();
  }
  /** The bones brought up to date this pass of groundTheFeet (one turned since — it and those under it — taken out again). */
  private fresh = new Set<TransformNode>();
  /** The slope under it, as last measured — and where (measured again only once it's moved a little: see groundTheFeet). */
  private slopeAt: { x: number; z: number; steep: number } | null = null;

  /**
   * Lifts a foot `lift` metres (world up) by bending its leg: the thigh and shin turned (two-bone IK) so the ankle reaches its
   * place lifted, the knee bending forward — the way the body faces (`forward`, flat) — and the foot itself kept turned the way the
   * clip has it.
   */
  private bendLeg(leg: { up: TransformNode; knee: TransformNode; foot: TransformNode }, lift: number, facing: Vector3) {
    const hip = this.worldOf(leg.up);
    const knee = this.worldOf(leg.knee);
    const ankle = this.worldOf(leg.foot);
    const thigh = Vector3.Distance(hip, knee);
    const shin = Vector3.Distance(knee, ankle);
    lift = Math.min(lift, (thigh + shin) * LEG_IK_MAX_SHARE);
    const footTurn = leg.foot.absoluteRotationQuaternion.clone();
    const target = ankle.add(new Vector3(0, lift, 0));
    const toTarget = target.subtract(hip);
    const reach = Math.max(Math.abs(thigh - shin) + 1e-3, Math.min(thigh + shin - 1e-3, toTarget.length()));
    const along = toTarget.normalize();
    // The way the knee bends: forward, the way the body faces (off the hip-to-ankle line) — with a little of the way the clip has it.
    // (The clip's alone: a leg near straight has its knee hardly off that line, pointing any old way — up a hill, every step's knee
    // bent out to the side. The foot's own way was no better: tipped through each step, it swung about as much.)
    const forward = facing.clone();
    forward.subtractInPlace(along.scale(Vector3.Dot(forward, along)));
    const own = knee.subtract(hip);
    own.subtractInPlace(along.scale(Vector3.Dot(own, along)));
    if (forward.lengthSquared() < 1e-8) return;
    forward.normalize();
    const bend = own.lengthSquared() > 1e-8 && Vector3.Dot(own.normalize(), forward) > 0 ? forward.scale(0.85).addInPlace(own.scale(0.15)) : forward;
    bend.normalize();
    const x = (thigh * thigh - shin * shin + reach * reach) / (2 * reach);
    const kneeTo = hip.add(along.scale(x)).add(bend.scale(Math.sqrt(Math.max(0, thigh * thigh - x * x))));
    for (const node of [leg.up, leg.knee, leg.foot]) if (node.rotationQuaternion) this.legsBefore.push([node, node.rotationQuaternion.clone()]);
    this.aimBone(leg.up, knee, kneeTo);
    this.stale(leg.up, leg.knee, leg.foot);
    this.aimBone(leg.knee, this.worldOf(leg.foot), hip.add(along.scale(reach)));
    this.stale(leg.knee, leg.foot);
    // The foot as it was turned in the world (not tipped with the shin).
    const parent = leg.foot.parent as TransformNode;
    parent.computeWorldMatrix(true);
    leg.foot.rotationQuaternion = Quaternion.Inverse(parent.absoluteRotationQuaternion).multiply(footTurn);
    this.stale(leg.foot);
  }

  /** These bones turned: no longer up to date this pass (see worldOf). */
  private stale(...nodes: TransformNode[]) {
    for (const n of nodes) this.fresh.delete(n);
  }

  /** Turns `node` (in the world, about itself) so what's now at `from` comes round to `to`. */
  private aimBone(node: TransformNode, from: Vector3, to: Vector3) {
    const pivot = this.worldOf(node);
    const a = from.subtract(pivot).normalize();
    const b = to.subtract(pivot).normalize();
    const parent = node.parent as TransformNode | null;
    if (!parent || !node.rotationQuaternion) return;
    const delta = Quaternion.FromUnitVectorsToRef(a, b, new Quaternion());
    const parentTurn = parent.absoluteRotationQuaternion;
    node.rotationQuaternion = Quaternion.Inverse(parentTurn).multiply(delta).multiply(parentTurn).multiply(node.rotationQuaternion);
  }

  /** Where these bones are now (world), the lowest of them — the body's lowest point (a fallen body's back, head or hands). */
  lowestBone(names: string[]): number | null {
    this.root.computeWorldMatrix(true);
    let low: number | null = null;
    for (const name of names) {
      const node = this.getBoneNode(name);
      if (!node) continue;
      const chain: TransformNode[] = [];
      for (let n: Node | null = node; n && n !== this.root; n = n.parent) if (n instanceof TransformNode) chain.unshift(n);
      chain.forEach((n) => n.computeWorldMatrix(true));
      const y = node.getAbsolutePosition().y;
      if (low === null || y < low) low = y;
    }
    return low;
  }

  /** The character's size (1 = as made; a child in a cutscene is smaller) — what the landing squash settles back to. */
  baseScale = 1;

  update(dt = 0) {
    this.pauseWhenUnseen(dt);
    this.stepCrossFade(dt);
    if (this.squashTimer > 0) {
      this.squashTimer = Math.max(0, this.squashTimer - dt);
      const progress = 1 - this.squashTimer / 0.18;
      const arc = Math.sin(progress * progress * (3 - 2 * progress) * Math.PI);
      // Barely there: a landing you feel more than see (was 14% down, 7% out).
      const s = this.baseScale;
      this.root.scaling.y = s * (1 - arc * 0.025);
      this.root.scaling.x = s * (1 + arc * 0.012);
      this.root.scaling.z = s * (1 + arc * 0.012);
    } else if (!this.root.scaling.equalsToFloats(this.baseScale, this.baseScale, this.baseScale)) {
      const ease = Math.min(1, dt * 10);
      const s = this.baseScale;
      this.root.scaling.x += (s - this.root.scaling.x) * ease;
      this.root.scaling.y += (s - this.root.scaling.y) * ease;
      this.root.scaling.z += (s - this.root.scaling.z) * ease;
    }
  }

  private active = true;
  /** Animation paused because nobody can see this character (see pauseWhenUnseen). */
  private unseenPaused = false;
  private unseenCheck = Math.random() * 0.25;
  /** Off for characters whose clips must keep running unseen (the player's own). */
  pauseOffscreen = true;

  /**
   * A character out of the camera's view and more than UNSEEN_DISTANCE
   * away has its animation paused — nobody sees it (or its shadow, which
   * only reaches so far), and posing dozens of skeletons behind the camera
   * was a large part of a busy street's cost. It picks up where it was the
   * moment it comes into view.
   */
  private pauseWhenUnseen(dt: number) {
    this.unseenCheck -= dt;
    if (this.unseenCheck > 0 || !this.active) return;
    this.unseenCheck = 0.2;
    const camera = this.root.getScene().activeCamera;
    let unseen = false;
    if (this.pauseOffscreen && camera) {
      const c = camera.globalPosition;
      const p = this.root.position;
      const dx = p.x - c.x;
      const dy = p.y - c.y;
      const dz = p.z - c.z;
      const dist = Math.hypot(dx, dy, dz);
      // A little way off, its skeleton is posed every other frame (nobody can tell at that distance).
      // A little way off, posed (and its clips worked out) every other frame; further, every third; far, every fourth.
      // (By how big it looks from here: a giant a long way off still fills the view — it's posed every frame till it doesn't.)
      const looks = dist / Math.max(1, this.baseScale);
      const div = looks > 70 ? 4 : looks > 40 ? 3 : looks > HALF_RATE_DISTANCE ? 2 : 1;
      if (div > 1) distantSkeletons.set(this.skeleton, div);
      else distantSkeletons.delete(this.skeleton);
      for (const g of [this.current, this.overlay?.group]) {
        if (!g) continue;
        for (const a of g.animatables) {
          if (div > 1) distantAnimatables.set(a, { div, id: this.skeleton.uniqueId });
          else distantAnimatables.delete(a);
        }
      }
      if (dist > UNSEEN_DISTANCE) {
        camera.getDirectionToRef(FORWARD, LOOK);
        const f = LOOK;
        // Outside a cone a good deal wider than any screen's view (a margin, so nobody is seen standing still at the edge).
        unseen = (dx * f.x + dy * f.y + dz * f.z) / dist < 0.2;
      }
    }
    if (unseen === this.unseenPaused) return;
    this.unseenPaused = unseen;
    const groups = [this.current, this.overlay?.group].filter((g): g is AnimationGroup => !!g);
    for (const g of groups) {
      if (unseen) g.pause();
      else g.play(g.loopAnimation);
    }
  }

  /**
   * Switches a far-away character off entirely — hidden and its
   * animations paused, so it costs nothing to draw or animate — and back
   * on when it's near again (animations resume where they were).
   */
  setActive(active: boolean) {
    if (active === this.active) return;
    this.active = active;
    if (active) this.appear();
    else this.root.setEnabled(false);
    const groups = [this.current, this.overlay?.group].filter((g): g is AnimationGroup => !!g);
    for (const g of groups) {
      if (active) g.play(g.loopAnimation);
      else g.pause();
    }
  }

  /** Shown, fading in (see appearingCharacters) — not popped up whole. */
  /**
   * Into `clip` at once — no blend in from whatever it held — posed a frame (hidden, so that first frame isn't its bind pose or its last
   * clip's), then faded in (see appearingCharacters). For a character created with manualAppear.
   */
  appearIn(clip: NinjaAnimation, loop = true) {
    const fades = this.crossFades;
    this.crossFades = false;
    this.play(clip, loop);
    this.endCrossFade(); // (a blend already begun into it — from the clip it was made with — finished at once)
    this.crossFades = fades;
    this.root.setEnabled(false);
    this.scene.onAfterRenderObservable.addOnce(() => {
      if (this.root.isDisposed() || this.parked || !this.active) return;
      this.appear();
    });
  }

  appear() {
    for (const m of this.root.getChildMeshes()) m.visibility = 0;
    this.root.setEnabled(true);
    appearingCharacters(this.scene).set(this, 0);
  }

  isActive(): boolean {
    return this.active;
  }

  get position(): Vector3 {
    return this.root.position;
  }

  set position(v: Vector3) {
    this.root.position = v;
  }

  /**
   * The imported root has a `rotationQuaternion` already set — Babylon's
   * glTF loader bakes in a fixed rotation to correct for glTF's coordinate
   * convention, and once that's set, Babylon *always* uses it over the
   * plain `.rotation` Euler property, silently ignoring any further writes
   * to `.rotation` entirely. Verified this directly: setting `.rotation.y`
   * to a drastically different value produced zero change to the world
   * matrix. That's why facing never actually updated before — every
   * character was stuck at whatever that one baked orientation happened to
   * be, regardless of movement or camera direction. The fix has to go
   * through the quaternion instead, composing the desired yaw with that
   * same baked 180° offset (measured as exactly Math.PI, confirmed against
   * the actual foot geometry: at yaw 0 the character's own toes point
   * along world +Z, matching what the rest of the game already assumes as
   * "forward").
   */
  setFacing(yawRadians: number) {
    if (!this.root.rotationQuaternion) this.root.rotationQuaternion = Quaternion.Identity();
    Quaternion.FromEulerAnglesToRef(0, yawRadians, 0, this.root.rotationQuaternion);
  }

  /** Facing plus a lean — pitch (nose down positive) and roll — e.g. tilting with a vehicle the character rides. */
  setOrientation(yawRadians: number, pitchRadians: number, rollRadians: number) {
    if (!this.root.rotationQuaternion) this.root.rotationQuaternion = Quaternion.Identity();
    Quaternion.FromEulerAnglesToRef(pitchRadians, yawRadians, rollRadians, this.root.rotationQuaternion);
  }

  /** Finds a bone by its Mixamo name (e.g. "mixamorig:RightHand") — for attaching weapons or reading world positions. */
  findBone(name: string) {
    return this.skeleton.bones.find((b) => b.name === name) ?? null;
  }

  /**
   * The real TransformNode a weapon should parent to for a given hand —
   * NOT the same as searching the scene by name, since every instance's
   * nodes get prefixed (e.g. "player_mixamorig:RightHand") by
   * instantiateModelsToScene. bone.getTransformNode() resolves to the
   * correct per-instance node directly; verified this returns genuinely
   * different, correctly-offset nodes for two different character
   * instances before relying on it here.
   */
  getFootNode(side: "left" | "right"): TransformNode | null {
    return this.findBone(side === "right" ? "mixamorig:RightFoot" : "mixamorig:LeftFoot")?.getTransformNode() ?? null;
  }

  getHandNode(side: "left" | "right"): TransformNode | null {
    const bone = this.findBone(side === "right" ? "mixamorig:RightHand" : "mixamorig:LeftHand");
    return bone?.getTransformNode() ?? null;
  }

  addShadowCasters(register: (mesh: AbstractMesh) => void) {
    register(this.mesh);
  }

  dispose() {
    // (Parked for the next of its skin instead, while there's room — see park.)
    if (this.park()) return;
    this.destroy();
  }

  // ---- The pool (2026-11-29): a character let go is parked, put back as it was built, and woken for the next of its skin ----
  private static pools = new WeakMap<Scene, Map<CharacterSkinId, SkeletalCharacter[]>>();
  /** At most this many parked of each skin, and of all skins together (fewer on a phone: each holds its skeleton and clips). */
  private static readonly POOL_PER_SKIN = QUALITY.name === "high" ? 4 : 2;
  private static readonly POOL_TOTAL = QUALITY.name === "high" ? 24 : 10;
  private parked = false;
  /** As built: every node it came with, its scale, and each of its meshes' look (see park). */
  private built: { nodes: Set<Node>; rootScale: Vector3; baseScale: number; meshes: { mesh: AbstractMesh; visibility: number; isVisible: boolean; enabled: boolean }[] } | null = null;
  private rememberAsBuilt() {
    this.built = {
      nodes: new Set<Node>([this.root, ...this.root.getDescendants(false)]),
      rootScale: this.root.scaling.clone(),
      baseScale: this.baseScale,
      meshes: this.root.getChildMeshes(false).map((mesh) => ({ mesh, visibility: mesh.visibility, isVisible: mesh.isVisible, enabled: mesh.isEnabled(false) })),
    };
  }
  private static takeFromPool(scene: Scene, skinId: CharacterSkinId): SkeletalCharacter | null {
    const list = this.pools.get(scene)?.get(skinId);
    while (list && list.length) {
      const c = list.pop()!;
      if (c.root.isDisposed()) continue;
      c.parked = false;
      return c;
    }
    return null;
  }
  /** Whether this character's been parked (true) — or isn't one that's kept (the player's own, the pool full: false, so it's freed). */
  private park(): boolean {
    if (this.parked) return true;
    if (!this.built || this.detailedHands || this.scene.isDisposed || this.root.isDisposed()) return false;
    let pools = SkeletalCharacter.pools.get(this.scene);
    if (!pools) SkeletalCharacter.pools.set(this.scene, (pools = new Map()));
    let total = 0;
    for (const l of pools.values()) total += l.length;
    const list = pools.get(this.skinId) ?? [];
    if (list.length >= SkeletalCharacter.POOL_PER_SKIN || total >= SkeletalCharacter.POOL_TOTAL) return false;
    this.resetToBuilt();
    this.parked = true;
    list.push(this);
    pools.set(this.skinId, list);
    return true;
  }
  /**
   * Everything about it put back as it was built: no clip playing or fading, no upper-body layer, no held pose, no pause or freeze,
   * feet not held to the ground, its bones in their bind pose, its size and its meshes' look (a hit's flash, a death's fade, hidden
   * parts) as they came — and anything hung on it since (a weapon, an orb, a block of ice someone forgot) taken off and freed.
   */
  private resetToBuilt() {
    const b = this.built!;
    this.restoreHips();
    groundedCharacters(this.scene).delete(this);
    fadingCharacters(this.scene).delete(this);
    appearingCharacters(this.scene).delete(this);
    distantSkeletons.delete(this.skeleton);
    this.stopUpperBody();
    this.endCrossFade();
    for (const g of this.animations.values()) {
      for (const a of g.animatables) distantAnimatables.delete(a);
      g.stop();
      g.mask = null;
      g.weight = -1;
      g.speedRatio = 1;
    }
    this.current = null;
    this.overlay = null;
    this.fade = null;
    this.heldAt = null;
    this.playToken++;
    this.overlayToken++;
    this.hitPaused = false;
    this.frozenRatio = null;
    this.squashTimer = 0;
    this.grounding = this.groundFresh = this.groundSnap = this.groundReleasing = false;
    this.groundReleaseTime = this.groundBias = this.groundShift = this.landCrouch = this.lean = 0;
    this.legLift = [0, 0];
    this.footPitch = [0, 0];
    this.slopeAt = null;
    this.crossFades = false;
    this.pauseOffscreen = true;
    this.unseenPaused = false;
    this.active = true;
    for (const node of this.root.getDescendants(false)) if (!b.nodes.has(node) && !node.isDisposed()) node.dispose();
    for (const node of b.nodes) {
      const rest = restPose.get(node as TransformNode);
      if (!rest || node === this.root) continue;
      const t = node as TransformNode;
      t.position.copyFrom(rest.position);
      if (rest.rotation) (t.rotationQuaternion ??= new Quaternion()).copyFrom(rest.rotation);
      t.scaling.copyFrom(rest.scaling);
    }
    for (const m of b.meshes) {
      if (m.mesh.isDisposed()) continue;
      m.mesh.visibility = m.visibility;
      m.mesh.isVisible = m.isVisible;
      m.mesh.setEnabled(m.enabled);
      m.mesh.renderOverlay = false;
      m.mesh.overlayAlpha = 0.5;
      m.mesh.renderOutline = false;
    }
    this.baseScale = b.baseScale;
    this.root.scaling.copyFrom(b.rootScale);
    this.root.parent = null;
    this.root.position.set(0, -1000, 0);
    if (this.root.rotationQuaternion) this.root.rotationQuaternion.copyFromFloats(0, 0, 0, 1);
    this.root.setEnabled(false);
  }

  /** Freed for good (the player's own; the pool full; the scene going). */
  private destroy() {
    groundedCharacters(this.scene).delete(this);
    this.animations.forEach((g) => g.dispose());
    // avatar.dispose() is now a no-op (constructed with
    // _disposeResources: false above) — this handles actual cleanup
    // itself instead, deliberately leaving materials/textures alone
    // since those may still be in active use by other living
    // instances of the same skin. root.dispose() with no arguments
    // uses Babylon's own defaults: it recurses through every child
    // mesh (freeing their geometry, transforms, and this instance's
    // own per-character cloned material objects) but does NOT touch
    // materials or textures — exactly the split needed here. The
    // skeleton is disposed separately since, unlike materials/
    // textures, instantiateModelsToScene gives each character
    // instance its own independent skeleton (needed for independent
    // per-character animation) — never shared, always safe to clean
    // up per-instance.
    this.root.dispose();
    this.skeleton.dispose();
  }
}
