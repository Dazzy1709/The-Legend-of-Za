// src/babylon/world/SmokeEffect.ts
// A column of dark smoke rising from a burning roof (the Cordozar house,
// while the king's soldiers raid Splifford in Chapter Four) — or, as a
// "chimney", a thin pale curl from a hearth (the hut in the snow). One
// particle system with a soft procedural puff texture; switched on and off
// by whoever owns it.

import { Color4, ParticleSystem, Scene, Vector3 } from "@babylonjs/core";
import { smokePuffTexture } from "./smokeTexture";

export class SmokeEffect {
  private system: ParticleSystem;
  private running = false;

  constructor(scene: Scene, at: Vector3, kind: "fire" | "chimney" = "fire") {
    const texture = smokePuffTexture(scene); // (lumpy and billowing, not a flat disc)

    const s = new ParticleSystem("smoke", 260, scene);
    s.particleTexture = texture;
    s.emitter = at;
    s.minEmitBox = new Vector3(-2.5, 0, -2);
    s.maxEmitBox = new Vector3(2.5, 0.5, 2);
    // (A burning roof's: near-black and dense where it pours out, browner grey and thinner as it climbs and spreads — faded in, no pop.)
    s.addColorGradient(0, new Color4(0.12, 0.11, 0.1, 0));
    s.addColorGradient(0.07, new Color4(0.14, 0.13, 0.12, 0.7));
    s.addColorGradient(0.45, new Color4(0.3, 0.28, 0.26, 0.45));
    s.addColorGradient(1, new Color4(0.45, 0.44, 0.44, 0));
    s.addSizeGradient(0, 1.6);
    s.addSizeGradient(0.4, 5);
    s.addSizeGradient(1, 11);
    s.addVelocityGradient(0, 1);
    s.addVelocityGradient(1, 0.35);
    s.minLifeTime = 4;
    s.maxLifeTime = 8;
    s.emitRate = 26;
    s.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    s.gravity = new Vector3(0.6, 1.1, 0.2); // drifts up and a little downwind
    s.direction1 = new Vector3(-0.4, 1.6, -0.4);
    s.direction2 = new Vector3(0.4, 2.4, 0.4);
    if (kind === "chimney") {
      // A hearth's: pale, thin and slow — a few small puffs from one flue.
      s.minEmitBox = new Vector3(-0.15, 0, -0.15);
      s.maxEmitBox = new Vector3(0.15, 0.2, 0.15);
      s.removeColorGradient(0);
      s.removeColorGradient(0.07);
      s.removeColorGradient(0.45);
      s.removeColorGradient(1);
      s.removeSizeGradient(0);
      s.removeSizeGradient(0.4);
      s.removeSizeGradient(1);
      s.addColorGradient(0, new Color4(0.62, 0.62, 0.64, 0));
      s.addColorGradient(0.1, new Color4(0.66, 0.66, 0.68, 0.4));
      s.addColorGradient(1, new Color4(0.85, 0.85, 0.88, 0));
      s.addSizeGradient(0, 0.4);
      s.addSizeGradient(1, 3.2);
      s.minLifeTime = 3;
      s.maxLifeTime = 6;
      s.emitRate = 7;
      s.gravity = new Vector3(0.5, 0.5, 0.15);
      s.direction1 = new Vector3(-0.15, 0.8, -0.15);
      s.direction2 = new Vector3(0.15, 1.2, 0.15);
    }
    s.minEmitPower = 0.6;
    s.maxEmitPower = 1.3;
    s.minInitialRotation = 0;
    s.maxInitialRotation = Math.PI * 2;
    s.minAngularSpeed = -0.3;
    s.maxAngularSpeed = 0.3;
    s.updateSpeed = 0.016;
    this.system = s;
  }

  setRunning(running: boolean) {
    if (running === this.running) return;
    this.running = running;
    if (running) this.system.start();
    else this.system.stop();
  }
}
