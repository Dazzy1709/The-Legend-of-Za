// src/babylon/player/LandingDustFx.ts
// A landing's touch on the ground: a little dust thrown out low from under his feet and a faint ring of air rolling out flat along the
// floor (the double jump's kick off the air — see SkyWalkFx — but from the ground, and only just there), both a bit more the further he
// fell. One of each, shared, made the first time he lands.

import { Color3, Color4, DynamicTexture, Mesh, MeshBuilder, type Observer, ParticleSystem, type Scene, StandardMaterial, Vector3 } from "@babylonjs/core";
import { QUALITY } from "../core/Quality";
import { ringTexture } from "./SkyWalkFx";

/** The ring: how long it lives (s), how wide it gets (m, a hop's and the most a long fall's), and how see-through it is at its strongest. */
/** How it looks: the ring's life (s), its size (m: a hop's, a long fall's), how see-through it is at its strongest, and the dust (×). */
export interface DustLook {
  ringLife: number;
  ringSize: [number, number];
  ringAlpha: number;
  dust: number;
  dustAlpha: number;
  /** The dust's colour (default: the ground's sandy dust) and its puffs' size (×). */
  tint?: [number, number, number];
  puff?: number;
  /** How hard it's thrown out (×). */
  spread?: number;
}
/** A landing's: only just there (2026-11-27, the user: way more subtle, smaller and see-through). Was 0.34 s, 0.9–1.9 m, 0.2, ×1. */
// (Later the same day: the landing's only its dust, a little of it; the ring's the double jump's — the user had them the wrong way round.)
export const LANDING_LOOK: DustLook = { ringLife: 0.4, ringSize: [0.55, 1.15], ringAlpha: 0, dust: 0.5, dustAlpha: 0.55 };
/** The double jump's kick off the air: the burst the landing had, and a little more — the user's pick for it (2026-11-27). */
// (Later: "not visible" — a flat ring in the air is seen edge-on from behind him. Now a white cloud puffed out round his feet as well,
// the CP9 kick off the air, and the ring stronger.)
export const AIR_KICK_LOOK: DustLook = { ringLife: 0.75, ringSize: [2, 2.6], ringAlpha: 0.55, dust: 1.1, dustAlpha: 2.8, tint: [0.97, 0.97, 0.95], puff: 2, spread: 1.9 };

export class LandingDustFx {
  private dust: ParticleSystem;
  private ring: Mesh;
  private ringMat: StandardMaterial;
  private ringLife = 0;
  private ringSize = 1;
  private ticking: Observer<Scene> | null = null;

  constructor(
    private scene: Scene,
    private look: DustLook = LANDING_LOOK,
  ) {
    const size = 64;
    const tex = new DynamicTexture("landing-dust-tex", size, scene, false);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, "rgba(255,255,255,0.75)");
    g.addColorStop(0.6, "rgba(255,255,255,0.28)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    tex.update();
    tex.hasAlpha = true;
    const ps = new ParticleSystem("landing-dust", Math.round(30 * QUALITY.particleScale), scene);
    ps.particleTexture = tex;
    ps.emitter = new Vector3();
    ps.minSize = 0.18;
    ps.maxSize = 0.42;
    ps.minLifeTime = 0.25;
    ps.maxLifeTime = 0.5;
    ps.minEmitPower = 1;
    ps.maxEmitPower = 2;
    const a = look.dustAlpha;
    const [r, gr, b] = look.tint ?? [0.72, 0.66, 0.54];
    ps.color1 = new Color4(r, gr, b, Math.min(1, 0.2 * a));
    ps.color2 = new Color4(r * 0.9, gr * 0.9, b * 0.9, Math.min(1, 0.15 * a));
    ps.colorDead = new Color4(r, gr, b, 0);
    // (Fading out softly over the second half of its life, not cut off.)
    ps.addColorGradient(0, new Color4(r, gr, b, Math.min(1, 0.2 * a)));
    ps.addColorGradient(0.45, new Color4(r, gr, b, Math.min(1, 0.17 * a)));
    ps.addColorGradient(1, new Color4(r, gr, b, 0));
    if (look.puff) {
      ps.minSize *= look.puff;
      ps.maxSize *= look.puff;
      ps.maxLifeTime *= 1.2;
    }
    ps.addSizeGradient(0, 0.5);
    ps.addSizeGradient(1, 1.9);
    ps.addVelocityGradient(0, 1);
    ps.addVelocityGradient(1, 0.12);
    ps.gravity = new Vector3(0, 0.25, 0);
    ps.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    ps.emitRate = 0;
    ps.targetStopDuration = 0.1;
    // Out along the ground, every way round.
    ps.startDirectionFunction = (_m, dir) => {
      const a = Math.random() * Math.PI * 2;
      dir.set(Math.cos(a), 0.06 + Math.random() * 0.12, Math.sin(a));
    };
    ps.startPositionFunction = (_m, pos) => {
      const e = ps.emitter as Vector3;
      const a = Math.random() * Math.PI * 2;
      pos.set(e.x + Math.cos(a) * 0.25, e.y + 0.08, e.z + Math.sin(a) * 0.25);
    };
    this.dust = ps;

    this.ring = MeshBuilder.CreateDisc("landing-ring", { radius: 1, tessellation: 32 }, scene);
    this.ringMat = new StandardMaterial("landing-ring-mat", scene);
    this.ringMat.diffuseColor = Color3.Black();
    this.ringMat.specularColor = Color3.Black();
    this.ringMat.emissiveColor = new Color3(0.95, 0.95, 0.92);
    this.ringMat.opacityTexture = ringTexture(scene);
    this.ringMat.disableLighting = true;
    this.ringMat.backFaceCulling = false;
    this.ringMat.disableDepthWrite = true;
    this.ring.material = this.ringMat;
    this.ring.rotation.x = Math.PI / 2;
    this.ring.isPickable = false;
    // (Put wherever he kicks off: made at load to be ready, the world's freeze took it for a still thing — it stood for good where it was
    // made, out of sight. The double jump's "not visible", 2026-11-27.)
    this.ring.metadata = { moves: true };
    this.ring.setEnabled(false);
  }

  /** At his feet; `force`: 0 (a little hop) to 1 (a long fall). */
  play(feet: Vector3, force: number) {
    (this.dust.emitter as Vector3).copyFrom(feet);
    const spread = this.look.spread ?? 1;
    this.dust.minEmitPower = (0.7 + force * 1.3) * spread;
    this.dust.maxEmitPower = (1.5 + force * 2.2) * spread;
    if (this.look.dust > 0) {
      this.dust.manualEmitCount = Math.max(1, Math.round((4 + force * 16) * this.look.dust * QUALITY.particleScale));
      // (No reset: it cleared the last puff still fading — it popped away.)
      this.dust.start();
    }

    this.ring.position.set(feet.x, feet.y + 0.07, feet.z);
    this.ring.rotation.y = Math.random() * Math.PI * 2;
    this.ringLife = this.look.ringLife;
    this.ringSize = this.look.ringSize[0] + (this.look.ringSize[1] - this.look.ringSize[0]) * force;
    this.ring.scaling.setAll(this.ringSize * 0.3);
    this.ringMat.alpha = this.look.ringAlpha;
    if (this.look.ringAlpha <= 0) return; // (no ring: only the dust)
    this.ring.setEnabled(true);
    this.ticking ??= this.scene.onBeforeRenderObservable.add(() => this.tick());
  }

  private tick() {
    this.ringLife -= this.scene.getEngine().getDeltaTime() / 1000;
    if (this.ringLife <= 0) {
      this.ring.setEnabled(false);
      if (this.ticking) this.scene.onBeforeRenderObservable.remove(this.ticking);
      this.ticking = null;
      return;
    }
    const t = 1 - this.ringLife / this.look.ringLife;
    this.ring.scaling.setAll(this.ringSize * (0.3 + 0.7 * (1 - (1 - t) * (1 - t))));
    this.ringMat.alpha = this.look.ringAlpha * (0.5 + 0.5 * Math.cos(Math.PI * t)); // (eased away, not dropped)
  }

  /** Its shaders made ready before it's first needed. */
  warm() {
    this.ringMat.forceCompilation(this.ring);
    this.dust.isReady();
  }

  dispose() {
    if (this.ticking) this.scene.onBeforeRenderObservable.remove(this.ticking);
    this.dust.dispose();
    this.ring.dispose(false, true);
  }
}
