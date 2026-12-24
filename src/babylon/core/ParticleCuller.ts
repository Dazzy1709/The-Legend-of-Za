// src/babylon/core/ParticleCuller.ts
// Particle effects far off sleep (2026-11-26, performance): ~200 particle systems in the world — fountains, braziers, chimney smoke,
// every stoner's fists, loot chests' mist — were all updated (and drawn, where they had anything alive) wherever the player was,
// a few milliseconds a frame in a busy place. Twice a second, any running system whose emitter is further than CULL_DISTANCE from the
// camera is stopped (its last puffs fade as usual), and started again once it's back in range — only the ones this stopped, never one
// the game stopped itself. Systems that place their own particles anywhere (an emitter at the world's middle — chimney smoke, rain,
// fireflies follow the player) are left alone.

import { AbstractMesh, type IParticleSystem, type Scene, Vector3 } from "@babylonjs/core";

const CULL_DISTANCE = 120;
const RESUME_DISTANCE = 105; // (a little nearer than it sleeps at: no flicker on the line)
const CHECK_EVERY = 0.5;

export class ParticleCuller {
  private readonly asleep = new Set<IParticleSystem>();
  private wait = 0;

  constructor(private readonly scene: Scene) {}

  update(dt: number) {
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = CHECK_EVERY;
    const camera = this.scene.activeCamera;
    if (!camera) return;
    const eye = camera.globalPosition;
    for (const ps of this.scene.particleSystems) {
      const at = emitterOf(ps);
      if (!at) continue;
      if (at.x === 0 && at.y === 0 && at.z === 0) continue; // (places its own particles — see the top)
      const d = Math.hypot(at.x - eye.x, at.z - eye.z);
      if (this.asleep.has(ps)) {
        if (d < RESUME_DISTANCE) {
          this.asleep.delete(ps);
          ps.start();
        }
      } else if (d > CULL_DISTANCE && ps.isStarted()) {
        ps.stop();
        this.asleep.add(ps);
      }
    }
    // (Disposed meanwhile: forgotten.)
    for (const ps of this.asleep) if (!this.scene.particleSystems.includes(ps)) this.asleep.delete(ps);
  }
}

function emitterOf(ps: IParticleSystem): Vector3 | null {
  const e = ps.emitter;
  if (!e) return null;
  if (e instanceof AbstractMesh) return e.getAbsolutePosition();
  return e as Vector3;
}
