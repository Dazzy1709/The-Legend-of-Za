// src/babylon/combat/Weapons.ts
// The player's weapons — the sword, and the models scripts/build-weapons.mjs
// makes (the axe, the pistol and the ones sold at the Headshop) — each
// built as its own TransformNode group so
// they can be parented straight onto the equipping character's right hand
// (now the ninja skeleton's actual "mixamorig:RightHand" bone transform,
// via SkeletalCharacter.getHandNode — see PlayerController.equipWeapon)
// and follow that hand's real bone animation automatically, whatever clip
// happens to be playing.

import { AssetContainer, Matrix, Quaternion, Scene, SceneLoader, StandardMaterial, TransformNode, Vector3 } from "@babylonjs/core";
import { LoadingTracker } from "../core/LoadingTracker";
import type { WeaponKind } from "../../types";
import { WEAPONS_FOLDER } from "../../content/assetPaths";

export type { WeaponKind };

export interface WeaponHandle {
  kind: WeaponKind;
  root: TransformNode;
  /** Only present for the gun — the point tracers/muzzle flashes spawn from, in world space via getAbsolutePosition(). */
  muzzle?: TransformNode;
  /** Melee weapons: a point near the blade's tip or the head — where a swing's trail streams from. */
  tip?: TransformNode;
  dispose(): void;
}

export function createWeapon(scene: Scene, kind: WeaponKind, ownerName: string): WeaponHandle {
  const root = new TransformNode(`weapon-${kind}-${ownerName}`, scene);
  // (None of a weapon's own parts can be hit by its owner's raycasts — see attachWeaponModel — or every shot self-hit the barrel.)

  const model = HELD_MODELS[kind];
  // A model laid out by scripts/build-weapons.mjs: its grip at the origin, its length up +Y (the pistol's barrel along +Z), sized.
  // `spin` turns it about its own length so its edge or bit faces the way it swings; `lift` slides it along the grip in the hand.
  const pivot = new TransformNode(`${kind}Pivot-${ownerName}`, scene);
  pivot.parent = root;
  pivot.rotation.y = model.spin;
  pivot.position.y = model.lift;
  let muzzle: TransformNode | undefined;
  if (kind === "gun") {
    muzzle = new TransformNode(`gunMuzzle-${ownerName}`, scene);
    muzzle.parent = pivot;
    muzzle.position.copyFrom(GUN_MUZZLE);
  }
  let tip: TransformNode | undefined;
  if (kind !== "gun") {
    tip = new TransformNode(`${kind}Tip-${ownerName}`, scene);
    tip.parent = root;
    tip.position.y = model.lift + model.reach * 0.85;
  }
  const disposeModel = attachWeaponModel(scene, pivot, model.file ?? `${kind}.glb`, `${ownerName}-${kind}`);
  return {
    kind,
    root,
    muzzle,
    tip,
    dispose: () => {
      disposeModel();
      muzzle?.dispose();
      tip?.dispose();
      pivot.dispose();
      root.dispose();
    },
  };
}

/**
 * Every weapon, as built by scripts/build-weapons.mjs (public/assets/weapons/<kind>.glb): how far each is turned about its length (`spin`) and slid along its grip (`lift`, m) to sit right in the hand — checked
 * from the side and from behind, standing, walking and swinging.
 */
const HELD_MODELS: Record<WeaponKind, { spin: number; lift: number; reach: number; file?: string }> = {
  // (`reach`: how far the blade or head runs above the grip, m — from build-weapons.mjs's length and grip.)
  gun: { spin: 0, lift: 0, reach: 0 },
  broadsword: { spin: 0, lift: 0, reach: 0.97 },
  beardedAxe: { spin: 0, lift: 0, reach: 0.77 },
  katana: { spin: 0, lift: 0, reach: 0.9 },
  staff: { spin: 0, lift: 0, reach: 0.96 },
  frostblade: { spin: 0, lift: 0, reach: 0.99 },
  violetShadow: { spin: 0, lift: 0, reach: 1.06 },
  sylvaxe: { spin: 0, lift: 0, reach: 0.8 },
  xBlade: { spin: 0, lift: 0, reach: 0.94 },
  ironGreatsword: { spin: 0, lift: 0, reach: 1.21 },
  hashHammer: { spin: Math.PI / 2, lift: 0, reach: 0.94 }, // its head ran across the swing (a striking face to each side): turned so the faces lead
  fireGreatsword: { spin: 0, lift: 0, reach: 1.21 },
  volcanicAxe: { spin: Math.PI, lift: 0, reach: 1.03 }, // its great blade trailed the swing: turned round
  frostStaff: { spin: 0, lift: 0, reach: 0.96 },
  holyStaff: { spin: 0, lift: 0, reach: 0.99 },
  necroStaff: { spin: 0, lift: 0, reach: 0.99 },
  fireStaff: { spin: 0, lift: 0, reach: 0.96 },
};
/** The pistol's barrel tip, from its grip (see build-weapons.mjs: barrel along +Z, grip at the origin). */
const GUN_MUZZLE = new Vector3(0, 0.085, 0.22);

const weaponContainers = new WeakMap<Scene, Map<string, Promise<AssetContainer>>>();
function loadWeaponContainer(scene: Scene, file: string): Promise<AssetContainer> {
  let byFile = weaponContainers.get(scene);
  if (!byFile) {
    byFile = new Map();
    weaponContainers.set(scene, byFile);
  }
  let promise = byFile.get(file);
  if (!promise) {
    promise = LoadingTracker.for(scene).track((onProgress) => SceneLoader.LoadAssetContainerAsync(WEAPONS_FOLDER, file, scene, onProgress));
    byFile.set(file, promise);
  }
  return promise;
}

/**
 * Loads a weapon model (once per scene, from public/assets/weapons/) and
 * puts a copy under `parent`, giving each part the material `materialFor`
 * picks. Returns a dispose function; disposing before the load finishes
 * just means the copy is never created. Every part is unpickable, so the
 * owner's own bullets/raycasts never hit their weapon.
 */
function attachWeaponModel(scene: Scene, parent: TransformNode, file: string, namePrefix: string, materialFor?: (meshName: string) => StandardMaterial): () => void {
  let disposed = false;
  const nodes: TransformNode[] = [];
  loadWeaponContainer(scene, file)
    .then((container) => {
      if (disposed || scene.isDisposed) return;
      const instance = container.instantiateModelsToScene((n) => `${namePrefix}-${n}`, false);
      instance.rootNodes.forEach((node) => {
        node.parent = parent;
        nodes.push(node as TransformNode);
        node.getChildMeshes(false).forEach((m) => {
          m.isPickable = false;
          if (materialFor) m.material = materialFor(m.name);
        });
      });
    })
    .catch((err) => console.warn(`Weapon model ${file} failed to load:`, err));
  return () => {
    disposed = true;
    nodes.forEach((n) => n.dispose());
  };
}

/** Where a melee weapon's grip sits in the right hand (from the wrist bone into the palm) — through the middle of the closed fist, measured off its bones. */
export const MELEE_HAND_GRIP_OFFSET = new Vector3(-0.012, 0.085, 0.023);

/**
 * Puts a held weapon in a character's hand, at its grip, sized to the character (`bodyScale`: its model's own scale) whatever scale
 * the rig's bones are in — some rigs keep theirs in centimetres (the Holy Royal Knights'): their hand is a hundredth the scale, and a
 * weapon simply parented to it came out a speck in the fist, unseen.
 */
export function gripInHand(weapon: WeaponHandle, hand: TransformNode, bodyScale = 1) {
  hand.computeWorldMatrix(true);
  const handScale = Math.abs(hand.absoluteScaling.x) || 1;
  const k = bodyScale / handScale;
  weapon.root.parent = hand;
  weapon.root.scaling.setAll(k);
  weapon.root.position.copyFrom(MELEE_HAND_GRIP_OFFSET).scaleInPlace(k);
}
/** The facing a held melee weapon's angle was tuned at, and that angle: blade leaning about 50° forward of upright, away from the body. */
const HELD_REFERENCE_YAW = -Math.PI / 2;
const HELD_WORLD_ROTATION = Quaternion.FromEulerAngles(-Math.PI / 80, 0, 0.9);

/**
 * Holds a melee weapon (parented to `hand`) at its resting angle relative to a body facing `bodyYaw`, whatever the hand bone's own
 * orientation is now — inverse(hand's world rotation) times the angle wanted, turned with the body. (Not during a swing: then the
 * weapon follows the hand.)
 */
export function holdMeleeWeapon(root: TransformNode, hand: TransformNode, bodyYaw: number) {
  root.rotationQuaternion = heldMeleeRotation(hand, bodyYaw);
}

/** The local rotation (in the hand's space) that holdMeleeWeapon gives a weapon. */
export function heldMeleeRotation(hand: TransformNode, bodyYaw: number): Quaternion {
  hand.computeWorldMatrix(true);
  const desiredWorld = Matrix.Identity();
  HELD_WORLD_ROTATION.toRotationMatrix(desiredWorld);
  const bodyTurn = Matrix.RotationY(bodyYaw - HELD_REFERENCE_YAW);
  const handWorld = Matrix.Identity();
  hand.absoluteRotationQuaternion.toRotationMatrix(handWorld);
  const local = desiredWorld.multiply(bodyTurn).multiply(Matrix.Invert(handWorld));
  return Quaternion.FromRotationMatrix(local);
}

/**
 * The local rotation (in the hand's space) that stands a weapon upright in the world — leaning `lean` radians forward, the way a body
 * facing `bodyYaw` faces, and its top tipped `roll` radians out to the left — whatever the hand is doing: a staff carried like a walking stick.
 */
export function heldUprightRotation(hand: TransformNode, bodyYaw: number, lean: number, roll = 0): Quaternion {
  hand.computeWorldMatrix(true);
  const desiredWorld = Matrix.RotationZ(-roll).multiply(Matrix.RotationX(lean)).multiply(Matrix.RotationY(bodyYaw));
  const handWorld = Matrix.Identity();
  hand.absoluteRotationQuaternion.toRotationMatrix(handWorld);
  return Quaternion.FromRotationMatrix(desiredWorld.multiply(Matrix.Invert(handWorld)));
}

/**
 * A melee weapon gripped in the right fist, as a real one is — fixed in the hand, so it goes wherever the hand goes: its handle through
 * the closed fingers (pinky to index along the hand bone's X), the blade or head out past the thumb side, its edge leading the way the
 * knuckles face (the hand bone's Y, along the fingers). Worked out from the Mixamo hand's own bones (index and pinky knuckles at ±X, the
 * fingers along +Y, curling toward +Z). An axe's bit — the weapon's +X — leads the knuckles, the way the resting hold has it too, so it
 * doesn't turn round in the hand as a swing begins or ends.
 */
export const MELEE_FIST_GRIP = Quaternion.FromRotationMatrix(Matrix.FromValues(0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1));

/** The same grip in the left fist (its bones mirrored: the thumb side is -X) — the staff, held up like a torch. */
export const LEFT_FIST_GRIP = Quaternion.FromRotationMatrix(Matrix.FromValues(0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1));
/** Where a grip sits in the left hand (through the middle of its closed fist, as MELEE_HAND_GRIP_OFFSET). */
export const LEFT_HAND_GRIP_OFFSET = new Vector3(-0.002, 0.086, 0.021);
