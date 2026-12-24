// src/babylon/core/materialDirtyPatch.ts
// Setting almost any property on a Babylon material ("this changed, look
// again") makes it scan every mesh in the scene for submeshes drawn with
// it — ~3000 meshes here. For a material that's just been made (an enemy's
// name label, a character's clip, an effect) nothing has ever been drawn
// with it, so there is nothing to find: building one cost a full scan per
// property set, a visible hitch whenever something new appeared.
//
// This skips the scan for a Standard or PBR material until it's first
// readied for drawing (only then can a submesh hold its state). From then
// on it behaves exactly as before.

import { GPUParticleSystem, InstancedMesh, Material, Mesh, ParticleSystem, PBRBaseMaterial, type Scene, Skeleton, StandardMaterial } from "@babylonjs/core";
import { Animatable } from "@babylonjs/core/Animations/animatable.core";

const drawn = new WeakSet<Material>();
let installed = false;

export function installMaterialDirtyPatch() {
  if (installed) return;
  installed = true;
  for (const cls of [StandardMaterial, PBRBaseMaterial] as unknown as { prototype: { isReadyForSubMesh: (...args: unknown[]) => boolean } }[]) {
    const ready = cls.prototype.isReadyForSubMesh;
    cls.prototype.isReadyForSubMesh = function (this: Material, ...args: unknown[]) {
      drawn.add(this);
      return ready.apply(this, args);
    };
  }
  const proto = Material.prototype as unknown as { _markAllSubMeshesAsDirty: (func: unknown) => void };
  const mark = proto._markAllSubMeshesAsDirty;
  proto._markAllSubMeshesAsDirty = function (this: Material, func: unknown) {
    if ((this instanceof StandardMaterial || this instanceof PBRBaseMaterial) && !drawn.has(this)) return;
    mark.call(this, func);
  };
}

/**
 * Babylon poses a skeleton (works out every bone's matrix) once per render
 * *pass* — and the shadow map is a pass of its own, so every character on
 * screen was posed twice a frame: once for its shadow, once for the picture.
 * Nothing moves a bone between the two; this poses each skeleton once per
 * frame. (A caller that forces it — prepare(true) — still gets it.)
 */
const posedOn = new WeakMap<Skeleton, number>();
/**
 * Skeletons far enough from the camera that posing them only every few
 * frames can't be told from every frame (see SkeletalCharacter): each is
 * posed one frame in this many (2 a little way off, more further) — spread
 * over the frames by its id, so they don't all fall on the same one.
 */
export const distantSkeletons = new WeakMap<Skeleton, number>();
/**
 * Their clips too: an animatable here is worked out only on the frames its
 * skeleton is posed (`div`, `id` — the skeleton's). Its time runs on as
 * ever in between; nothing is evaluated that nobody would see.
 */
export const distantAnimatables = new WeakMap<Animatable, { div: number; id: number }>();
let animatablePatched = false;

export function installAnimatableThrottle() {
  if (animatablePatched) return;
  animatablePatched = true;
  const proto = Animatable.prototype as unknown as { _animate: (delay: number) => boolean; _scene: Scene };
  const animate = proto._animate;
  proto._animate = function (this: Animatable, delay: number) {
    const t = distantAnimatables.get(this);
    if (t && t.div > 1 && ((this as unknown as { _scene: Scene })._scene.getFrameId() + t.id) % t.div !== 0) return true;
    return animate.call(this, delay);
  };
}
let skeletonPatched = false;

export function installSkeletonPosePatch() {
  if (skeletonPatched) return;
  skeletonPatched = true;
  const proto = Skeleton.prototype as unknown as { prepare: (dontCheckFrameId?: boolean) => void };
  const prepare = proto.prepare;
  proto.prepare = function (this: Skeleton, dontCheckFrameId = false) {
    if (!dontCheckFrameId) {
      const frame = this.getScene().getFrameId();
      if (posedOn.get(this) === frame) return;
      const div = distantSkeletons.get(this) ?? 1;
      if (div > 1 && posedOn.has(this) && (frame + this.uniqueId) % div !== 0) return;
      posedOn.set(this, frame);
    }
    prepare.call(this, dontCheckFrameId);
  };
}

/**
 * Every time a mesh's bounds are worked out (made, cloned, a character instantiated — over and over in the world's build), Babylon also
 * keeps a copy of all its points as one Vector3 object each, on the mesh, "for picking". Nothing here picks by those: picking and
 * collisions build their own once, shared by the geometry, if ever asked for. For a character that's its whole body again in objects —
 * some 45 MB over the people about at once, the biggest thing in the game's memory. Bounds are still worked out as before; the copy's
 * no longer kept.
 */
let boundsPatched = false;
export function installBoundsMemoryPatch() {
  if (boundsPatched) return;
  boundsPatched = true;
  const lean = (applySkeletonOrOptions: boolean | object = false, applyMorph = false) =>
    typeof applySkeletonOrOptions === "object" ? { updatePositionsArray: false, ...applySkeletonOrOptions } : { applySkeleton: applySkeletonOrOptions, applyMorph, updatePositionsArray: false };
  for (const proto of [Mesh.prototype, InstancedMesh.prototype] as { refreshBoundingInfo: (a?: boolean | object, b?: boolean) => unknown }[]) {
    const original = proto.refreshBoundingInfo;
    proto.refreshBoundingInfo = function (this: unknown, a?: boolean | object, b?: boolean) {
      return original.call(this, lean(a, b));
    };
  }
}

/**
 * Every particle system makes `scale` of the particles it's set to (QUALITY.particleScale — on a phone, a little over half): its emit
 * rate, as set anywhere, read back that much lower. One place, so every effect in the game — and any new one — keeps to it.
 */
let particlesScaled = false;
export function installParticleBudget(scale: number) {
  if (particlesScaled || scale >= 1) return;
  particlesScaled = true;
  for (const proto of [ParticleSystem.prototype, GPUParticleSystem.prototype]) {
    Object.defineProperty(proto, "emitRate", {
      configurable: true,
      get(this: { _budgetRate?: number }) {
        return (this._budgetRate ?? 0) * scale;
      },
      set(this: { _budgetRate?: number }, rate: number) {
        this._budgetRate = rate;
      },
    });
  }
}
