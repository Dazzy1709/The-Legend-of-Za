// src/babylon/world/Fireflies.ts
// Clear nights in the open: fireflies drifting about the player, blinking — a little life in the dark. Off by day, in the rain, and
// underground (see GameEngine.updateDayNightCycle).

import { Color4, DynamicTexture, ParticleSystem, type Scene, Vector3 } from "@babylonjs/core";

/** How many at most, how far round him they're born (m), and how many a second at full night. */
const CAPACITY = 70;
const SPREAD = 22;
const RATE = 14;

export class Fireflies {
  private readonly system: ParticleSystem;
  private readonly at = new Vector3();

  constructor(scene: Scene) {
    const ps = new ParticleSystem("fireflies", CAPACITY, scene);
    ps.particleTexture = glowDot(scene);
    ps.emitter = this.at;
    ps.minEmitBox = new Vector3(-SPREAD, 0.3, -SPREAD);
    ps.maxEmitBox = new Vector3(SPREAD, 2.6, SPREAD);
    ps.direction1 = new Vector3(-0.35, -0.12, -0.35);
    ps.direction2 = new Vector3(0.35, 0.22, 0.35);
    ps.minEmitPower = 0.4;
    ps.maxEmitPower = 0.9;
    ps.minLifeTime = 3.5;
    ps.maxLifeTime = 6;
    ps.minSize = 0.09;
    ps.maxSize = 0.17;
    // (Blinking: bright, dim, bright again, gone.)
    // (Will-o'-wisps since 2026-11-12: a pale ghostly green-cyan, slow to fade in and out — eerie, not cheerful.)
    ps.addColorGradient(0, new Color4(0.45, 1, 0.8, 0));
    ps.addColorGradient(0.25, new Color4(0.55, 1, 0.85, 0.85));
    ps.addColorGradient(0.5, new Color4(0.4, 0.85, 0.75, 0.25));
    ps.addColorGradient(0.7, new Color4(0.6, 1, 0.9, 0.9));
    ps.addColorGradient(1, new Color4(0.4, 0.85, 0.75, 0));
    ps.blendMode = ParticleSystem.BLENDMODE_ADD;
    ps.emitRate = 0;
    ps.start();
    this.system = ps;
  }

  /** Each frame: where he is (on the ground there), and how much they're about (0-1: night, clear, out in the open). */
  update(x: number, groundY: number, z: number, amount: number) {
    this.at.set(x, groundY, z);
    this.system.emitRate = RATE * amount;
  }
}

function glowDot(scene: Scene): DynamicTexture {
  const size = 32;
  const tex = new DynamicTexture("firefly-dot", size, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.3, "rgba(255,255,255,0.6)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  tex.update();
  tex.hasAlpha = true;
  return tex;
}
