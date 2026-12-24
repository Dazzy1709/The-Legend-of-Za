// src/babylon/progression/LevelUpEffect.ts
// A level of the player's own: a quick laser racing up round him (playLaser).
// A weapon's level: a few thin rings that swirl up around the player,
// widening and fading as they rise, plus a short spiral of light motes —
// about 1.6 seconds, following the player if they keep moving, then gone.
// With `burst`, the moment itself lands first: a flash of light up through
// them, a wave racing out across the ground and a fountain of sparks.

import { Color3, Color4, DynamicTexture, Mesh, MeshBuilder, ParticleSystem, Scene, StandardMaterial, TrailMesh, TransformNode, Vector3 } from "@babylonjs/core";

const DURATION = 1.6;
const RING_COUNT = 3;

export function playLevelUpEffect(scene: Scene, getPosition: () => Vector3, tint = new Color3(0.75, 1, 0.8), burst: false | "level" | "weapon" = false) {
  // A level of his own: a quick laser round him, nothing more (no smoke).
  if (burst === "level") return playLaser(scene, getPosition);
  // (Kept understated: a soft lift of light rather than a blast.)
  if (burst) playBurst(scene, getPosition, tint, 0.42);
  const rings: { mesh: Mesh; material: StandardMaterial; delay: number; spin: number }[] = [];
  for (let i = 0; i < RING_COUNT; i++) {
    const mesh = MeshBuilder.CreateTorus(`levelup-ring-${i}`, { diameter: 1.1, thickness: 0.035, tessellation: 40 }, scene);
    mesh.isPickable = false;
    const material = new StandardMaterial(`levelup-ring-mat-${i}`, scene);
    material.emissiveColor = tint;
    material.diffuseColor = Color3.Black();
    material.specularColor = Color3.Black();
    material.disableLighting = true;
    material.alpha = 0;
    mesh.material = material;
    rings.push({ mesh, material, delay: i * 0.18, spin: (i % 2 === 0 ? 1 : -1) * (5 + i) });
  }

  const motes = createMotes(scene, getPosition(), tint);

  let elapsed = 0;
  const observer = scene.onBeforeRenderObservable.add(() => {
    const dt = scene.getEngine().getDeltaTime() / 1000;
    elapsed += dt;
    const base = getPosition();
    // The player's tracked position is the capsule's center, ~1 above the feet.
    const feetY = base.y - 0.9;
    for (const ring of rings) {
      const t = Math.max(0, Math.min(1, (elapsed - ring.delay) / (DURATION - ring.delay)));
      const eased = 1 - (1 - t) * (1 - t);
      ring.mesh.position.set(base.x, feetY + 0.1 + eased * 2.0, base.z);
      const scale = 0.7 + eased * 0.9;
      ring.mesh.scaling.set(scale, 1, scale);
      // A wobbling tilt plus a spin reads as a gust swirling round the body, not a flat halo.
      ring.mesh.rotation.set(Math.sin(elapsed * 6 + ring.delay * 10) * 0.25, ring.mesh.rotation.y + ring.spin * dt, Math.cos(elapsed * 5 + ring.delay * 7) * 0.25);
      ring.material.alpha = t <= 0 ? 0 : Math.sin(t * Math.PI) * 0.42;
    }
    motes.emitter = base.add(new Vector3(0, -0.9, 0));
    if (elapsed >= DURATION) {
      scene.onBeforeRenderObservable.remove(observer);
      for (const ring of rings) {
        ring.mesh.dispose();
        ring.material.dispose();
      }
      motes.stop();
      setTimeout(() => motes.dispose(), 1200);
    }
  });
}

/** Small glowing specks spiraling upward around the body. */
function createMotes(scene: Scene, at: Vector3, tint: Color3): ParticleSystem {
  const size = 32;
  const texture = new DynamicTexture("levelup-mote", size, scene, false);
  const ctx = texture.getContext() as CanvasRenderingContext2D;
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  texture.update();
  texture.hasAlpha = true;

  const ps = new ParticleSystem("levelup-motes", 120, scene);
  ps.particleTexture = texture;
  ps.emitter = at.clone();
  ps.createCylinderEmitter(0.6, 0.2, 0.2, 0);
  ps.color1 = new Color4(tint.r, tint.g, tint.b, 0.9);
  ps.color2 = new Color4(1, 1, 1, 0.8);
  ps.colorDead = new Color4(tint.r, tint.g, tint.b, 0);
  ps.minSize = 0.04;
  ps.maxSize = 0.1;
  ps.minLifeTime = 0.6;
  ps.maxLifeTime = 1.1;
  ps.emitRate = 45;
  ps.minEmitPower = 0.6;
  ps.maxEmitPower = 1.4;
  ps.gravity = new Vector3(0, 1.6, 0);
  ps.minAngularSpeed = -4;
  ps.maxAngularSpeed = 4;
  ps.blendMode = ParticleSystem.BLENDMODE_ADD;
  ps.start();
  return ps;
}

/**
 * The instant of levelling up: a column of light that flashes up and thins
 * away, a ring racing out over the ground, and sparks thrown up and falling
 * back — about three quarters of a second. `size`: 1 for the character, less
 * for a weapon.
 */
function playBurst(scene: Scene, getPosition: () => Vector3, tint: Color3, size: number) {
  const glow = (name: string) => {
    const material = new StandardMaterial(name, scene);
    material.emissiveColor = tint;
    material.diffuseColor = Color3.Black();
    material.specularColor = Color3.Black();
    material.disableLighting = true;
    material.alphaMode = 1; // additive: light, not paint
    material.backFaceCulling = false;
    material.disableDepthWrite = true;
    return material;
  };
  const pillar = MeshBuilder.CreateCylinder("levelup-pillar", { height: 1, diameterTop: 0.7, diameterBottom: 1.25, tessellation: 16, cap: Mesh.NO_CAP }, scene);
  pillar.isPickable = false;
  const pillarMat = glow("levelup-pillar-mat");
  pillar.material = pillarMat;
  const wave = MeshBuilder.CreateTorus("levelup-wave", { diameter: 1, thickness: 0.07, tessellation: 48 }, scene);
  wave.isPickable = false;
  const waveMat = glow("levelup-wave-mat");
  wave.material = waveMat;

  const at = getPosition();
  const sparks = new ParticleSystem("levelup-sparks", 140, scene);
  sparks.particleTexture = moteTexture(scene);
  sparks.emitter = at.add(new Vector3(0, -0.5, 0));
  sparks.createConeEmitter(0.35 * size, Math.PI / 3.2);
  sparks.color1 = new Color4(tint.r, tint.g, tint.b, 1);
  sparks.color2 = new Color4(1, 1, 1, 1);
  sparks.colorDead = new Color4(tint.r, tint.g, tint.b, 0);
  sparks.minSize = 0.05;
  sparks.maxSize = 0.14 * size + 0.04;
  sparks.minLifeTime = 0.45;
  sparks.maxLifeTime = 1.05;
  sparks.manualEmitCount = Math.round(70 * size);
  sparks.minEmitPower = 2.5 * size;
  sparks.maxEmitPower = 5.5 * size;
  sparks.gravity = new Vector3(0, -6, 0);
  sparks.blendMode = ParticleSystem.BLENDMODE_ADD;
  sparks.start();
  setTimeout(() => sparks.dispose(), 1600);

  const LENGTH = 0.75;
  let elapsed = 0;
  const observer = scene.onBeforeRenderObservable.add(() => {
    elapsed += scene.getEngine().getDeltaTime() / 1000;
    const t = Math.min(1, elapsed / LENGTH);
    const out = 1 - (1 - t) * (1 - t) * (1 - t);
    const base = getPosition();
    const feetY = base.y - 0.9;
    // The column: shoots up in the first instant, then narrows to nothing.
    const height = (2 + out * 7) * size;
    pillar.scaling.set((1 - t * 0.85) * size, height, (1 - t * 0.85) * size);
    pillar.position.set(base.x, feetY + height / 2, base.z);
    pillarMat.alpha = 0.3 * (1 - t) * (1 - t);
    // The wave: out across the ground, fading as it goes.
    const reach = 0.6 + out * 7.5 * size;
    wave.scaling.set(reach, 1, reach);
    wave.position.set(base.x, feetY + 0.08, base.z);
    waveMat.alpha = 0.45 * (1 - t);
    if (t >= 1) {
      scene.onBeforeRenderObservable.remove(observer);
      pillar.dispose();
      pillarMat.dispose();
      wave.dispose();
      waveMat.dispose();
    }
  });
}

function moteTexture(scene: Scene): DynamicTexture {
  const size = 32;
  const texture = new DynamicTexture("levelup-spark", size, scene, false);
  const ctx = texture.getContext() as CanvasRenderingContext2D;
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  texture.update();
  texture.hasAlpha = true;
  return texture;
}

/** The laser's run (s): up round him, then up and away. */
const LASER_SECONDS = 0.8;
const LASER_FADE = 0.35;

/**
 * A level up: two thin beams of gold-white light racing round him — two and a half turns from his feet to over his head in under a
 * second, each drawing a sharp line behind it (a trail ribbon, additive) — then they shoot straight up and are gone, a thin ring of
 * light flicking out on the ground under him as they start. Quick and clean.
 */
function playLaser(scene: Scene, getPosition: () => Vector3) {
  const beam = (name: string, color: Color3) => {
    const material = new StandardMaterial(name, scene);
    material.emissiveColor = color;
    material.diffuseColor = Color3.Black();
    material.specularColor = Color3.Black();
    material.disableLighting = true;
    material.alphaMode = 1; // additive: light
    material.backFaceCulling = false;
    material.disableDepthWrite = true;
    return material;
  };
  const start = getPosition();
  const heads = [0, 1].map((i) => {
    const node = new TransformNode(`levelup-laser-head-${i}`, scene);
    node.position.set(start.x + (i === 0 ? 0.8 : -0.8), start.y - 0.8, start.z);
    const trail = new TrailMesh(`levelup-laser-${i}`, node, scene, 0.045, 26, true);
    trail.isPickable = false;
    const material = beam(`levelup-laser-mat-${i}`, i === 0 ? new Color3(1, 0.88, 0.5) : new Color3(0.8, 0.95, 1));
    trail.material = material;
    return { node, trail, material };
  });
  const ring = MeshBuilder.CreateTorus("levelup-laser-ring", { diameter: 1, thickness: 0.03, tessellation: 48 }, scene);
  ring.isPickable = false;
  const ringMat = beam("levelup-laser-ring-mat", new Color3(1, 0.9, 0.55));
  ring.material = ringMat;
  let elapsed = 0;
  const observer = scene.onBeforeRenderObservable.add(() => {
    elapsed += scene.getEngine().getDeltaTime() / 1000;
    const base = getPosition();
    const feet = base.y - 0.9;
    const k = Math.min(1, elapsed / LASER_SECONDS);
    const eased = 1 - (1 - k) * (1 - k);
    heads.forEach((h, i) => {
      if (k < 1) {
        const a = eased * Math.PI * 5 + i * Math.PI;
        const r = 0.8 - 0.25 * eased;
        h.node.position.set(base.x + Math.cos(a) * r, feet + 0.15 + eased * 2.1, base.z + Math.sin(a) * r);
      } else h.node.position.y += 14 * (scene.getEngine().getDeltaTime() / 1000); // up and away
      h.material.alpha = elapsed < LASER_SECONDS ? 1 : Math.max(0, 1 - (elapsed - LASER_SECONDS) / LASER_FADE);
    });
    const rk = Math.min(1, elapsed / 0.45);
    ring.position.set(base.x, feet + 0.06, base.z);
    ring.scaling.set(0.8 + rk * 2.4, 1, 0.8 + rk * 2.4);
    ringMat.alpha = 0.8 * (1 - rk);
    if (elapsed >= LASER_SECONDS + LASER_FADE) {
      scene.onBeforeRenderObservable.remove(observer);
      for (const h of heads) {
        h.trail.dispose();
        h.material.dispose();
        h.node.dispose();
      }
      ring.dispose();
      ringMat.dispose();
    }
  });
}
