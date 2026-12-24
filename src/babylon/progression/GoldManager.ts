// src/babylon/progression/GoldManager.ts
// "Drop gold that the user can then walk over and picks up
// automatically" — listens for a killing blow via the existing
// enemyDamaged event (isFinalBlow already tells us exactly this, no
// separate death-position tracking needed), spawns a small pickup, and
// auto-collects it once the player gets close enough — from a few metres
// off it's drawn to him like a magnet, quicker the closer it gets.

import { Color3, Mesh, MeshBuilder, Scene, StandardMaterial, Vector3 } from "@babylonjs/core";
import { EventBridge } from "../core/EventBridge";
import { sampleTerrainHeight } from "../world/TerrainBuilder";

const PICKUP_RADIUS = 1.4;
/** From this near (m) a coin flies to the player. */
const MAGNET_RADIUS = 4.5;
/** How fast (m/s) it flies: from this… */
const MAGNET_SPEED = 4;
/** …gaining this much speed every second it's flying. */
const MAGNET_ACCEL = 22;
const BOB_HEIGHT = 0.12;
const BOB_SPEED = 2.4;
const SPIN_SPEED = 2.0;

interface GoldPickup {
  mesh: Mesh;
  /** How much gold it is (each kind of enemy drops its own amount). */
  amount: number;
  baseY: number;
  phase: number;
  /** Flying to the player (m/s), once drawn in; 0 before. */
  pull: number;
}

export class GoldManager {
  private pickups: GoldPickup[] = [];
  private goldCount = 0;
  private sharedMaterial: StandardMaterial;

  constructor(
    private scene: Scene,
    private bridge: EventBridge,
  ) {
    this.sharedMaterial = new StandardMaterial("gold-coin-mat", scene);
    this.sharedMaterial.diffuseColor = new Color3(0.85, 0.68, 0.15);
    this.sharedMaterial.emissiveColor = new Color3(0.55, 0.42, 0.08);
    this.sharedMaterial.specularColor = new Color3(1, 0.9, 0.5);

    bridge.on("enemyDamaged", (payload) => {
      if (payload.isFinalBlow && payload.gold > 0) this.spawnGold(payload.position.x, payload.position.z, payload.gold);
    });
  }

  private spawnGold(x: number, z: number, amount: number) {
    const groundY = sampleTerrainHeight(x, z) + 0.25;
    const mesh = MeshBuilder.CreateCylinder(`gold-${Date.now()}-${Math.random().toString(36).slice(2)}`, { diameter: 0.3, height: 0.06, tessellation: 12 }, this.scene);
    mesh.position.set(x, groundY, z);
    mesh.material = this.sharedMaterial;
    mesh.isPickable = false;
    this.pickups.push({ mesh, amount, baseY: groundY, phase: Math.random() * Math.PI * 2, pull: 0 });
  }

  /** Call once per frame. */
  update(dt: number, playerPos: Vector3) {
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      p.mesh.rotation.y += dt * SPIN_SPEED;
      const m = p.mesh.position;
      const dx = playerPos.x - m.x;
      const dz = playerPos.z - m.z;
      const flat = Math.hypot(dx, dz);
      if (p.pull === 0 && flat <= MAGNET_RADIUS) p.pull = MAGNET_SPEED;
      if (p.pull > 0) {
        // Drawn in: straight to him, rising to his middle as it comes, quicker every moment.
        p.pull += MAGNET_ACCEL * dt;
        const step = Math.min(flat, p.pull * dt);
        if (flat > 0.001) {
          m.x += (dx / flat) * step;
          m.z += (dz / flat) * step;
        }
        m.y += (playerPos.y - 0.2 - m.y) * Math.min(1, dt * 8);
        p.mesh.rotation.y += dt * SPIN_SPEED * 3;
      } else {
        p.phase += dt * BOB_SPEED;
        m.y = p.baseY + Math.sin(p.phase) * BOB_HEIGHT;
      }

      const dist = Math.hypot(playerPos.x - m.x, playerPos.z - m.z);
      if (dist <= (p.pull > 0 ? 0.35 : PICKUP_RADIUS)) {
        p.mesh.dispose();
        this.pickups.splice(i, 1);
        this.goldCount += p.amount;
        // The amount just gained, not the running total — the UI adds it to its own.
        this.bridge.emit("goldChanged", p.amount);
      }
    }
  }

  getGoldCount(): number {
    return this.goldCount;
  }

  dispose() {
    this.pickups.forEach((p) => p.mesh.dispose());
    this.pickups = [];
    this.sharedMaterial.dispose();
  }
}
