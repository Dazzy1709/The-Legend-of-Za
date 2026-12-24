// src/babylon/world/ChimneySmoke.ts
// Smoke going up from the roofs of the houses round the player: a thin grey drift, leaning with the wind — what tells a village is lived
// in from far off. One small particle system, its smoke started from whichever of the nearby chimneys it picks; nothing when no house is near.

import { Color4, ParticleSystem, type Scene, Vector3 } from "@babylonjs/core";
import { smokePuffTexture } from "./smokeTexture";
import type { BuildingPlacement } from "../../types";
import { sampleTerrainHeight } from "./TerrainBuilder";

/** Houses smoke within this (m) of the player; at most this many at once. */
const NEAR = 160;
const MOST = 22;

export class ChimneySmoke {
  private readonly chimneys: Vector3[];
  private near: Vector3[] = [];
  private readonly smoke: ParticleSystem;
  private wait = 0;

  constructor(scene: Scene, buildings: BuildingPlacement[]) {
    // (One house in three has its fire lit: the same ones every game.)
    this.chimneys = buildings
      .filter((b) => (b.id.includes("-house-") || b.id.startsWith("splifford-house-") || b.id.startsWith("rural-")) && b.model !== "church" && !b.id.includes("-house-tower") && b.model !== "barn")
      .filter((b) => Math.abs(Math.sin(b.position.x * 12.9898 + b.position.z * 78.233) * 43758.5453) % 1 < 0.34)
      .map((b) => {
        const yaw = b.facingYaw ?? 0;
        const off = b.width * 0.22;
        return new Vector3(b.position.x + Math.cos(yaw) * off, sampleTerrainHeight(b.position.x, b.position.z) + b.height * 0.95, b.position.z - Math.sin(yaw) * off);
      });
    const ps = new ParticleSystem("chimney-smoke", 220, scene);
    ps.particleTexture = smokePuffTexture(scene); // (lumpy and billowing — the plain round gradient read as flat discs)
    ps.emitter = Vector3.Zero();
    ps.startPositionFunction = (_m, pos) => {
      const c = this.near[Math.floor(Math.random() * this.near.length)];
      if (c) pos.set(c.x + (Math.random() - 0.5) * 0.3, c.y, c.z + (Math.random() - 0.5) * 0.3);
    };
    // Realistic chimney smoke (2026-11-12): out of the flue quick and narrow, slowing as it climbs and spreading, turning as it goes,
    // a darker grey at the chimney thinning paler as it drifts off downwind — faded in at the flue (no pop) and out over a long tail.
    ps.addColorGradient(0, new Color4(0.42, 0.4, 0.38, 0));
    ps.addColorGradient(0.08, new Color4(0.45, 0.43, 0.41, 0.34));
    ps.addColorGradient(0.4, new Color4(0.58, 0.57, 0.56, 0.22));
    ps.addColorGradient(1, new Color4(0.7, 0.7, 0.71, 0));
    ps.addSizeGradient(0, 0.45);
    ps.addSizeGradient(0.3, 1.6);
    ps.addSizeGradient(1, 4.2);
    ps.minLifeTime = 5;
    ps.maxLifeTime = 8;
    ps.direction1 = new Vector3(-0.05, 1, -0.05);
    ps.direction2 = new Vector3(0.12, 1.3, 0.08);
    ps.minEmitPower = 0.9;
    ps.maxEmitPower = 1.3;
    ps.addVelocityGradient(0, 1);
    ps.addVelocityGradient(0.4, 0.45);
    ps.addVelocityGradient(1, 0.2);
    ps.gravity = new Vector3(0.32, 0.04, 0.1); // (the wind leans it over, more the higher it's drifted)
    ps.minInitialRotation = 0;
    ps.maxInitialRotation = Math.PI * 2;
    ps.minAngularSpeed = -0.35;
    ps.maxAngularSpeed = 0.35;
    ps.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    ps.emitRate = 0;
    ps.start();
    this.smoke = ps;
  }

  update(player: Vector3, dt: number) {
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = 1.5;
    this.near = this.chimneys.filter((c) => Math.abs(c.x - player.x) < NEAR && Math.abs(c.z - player.z) < NEAR && Math.hypot(c.x - player.x, c.z - player.z) < NEAR).slice(0, MOST);
    this.smoke.emitRate = this.near.length ? Math.min(40, this.near.length * 2.6) : 0;
  }

  dispose() {
    this.smoke.dispose();
  }
}
