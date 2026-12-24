// src/babylon/player/SkyWalkFx.ts
// The double jump's kick off the air (One Piece's Sky Walk, as anime draws it): where his feet push off, a ring of white force bursts
// out flat under him — ragged at its edge, like a shock wave of air — a second, smaller one hard behind it, and a puff of white flecks.
// Gone in a moment. Pooled, made the first time it's used.

import { Color3, Color4, DynamicTexture, Mesh, MeshBuilder, ParticleSystem, type Scene, StandardMaterial, Vector3 } from "@babylonjs/core";

const LIFE = 0.5; // (0.38 till 2026-11-27: held a moment longer, so the burst reads)

interface Ring {
  mesh: Mesh;
  mat: StandardMaterial;
  life: number;
  delay: number;
  size: number;
}

export class SkyWalkFx {
  private rings: Ring[] = [];
  private flecks: ParticleSystem;

  constructor(scene: Scene) {
    const tex = ringTexture(scene);
    for (let i = 0; i < 4; i++) {
      const mesh = MeshBuilder.CreateDisc(`skywalk-ring-${i}`, { radius: 1, tessellation: 40 }, scene);
      const mat = new StandardMaterial(`skywalk-ring-mat-${i}`, scene);
      mat.diffuseColor = Color3.Black();
      mat.specularColor = Color3.Black();
      mat.emissiveColor = new Color3(0.92, 0.97, 1);
      mat.opacityTexture = tex;
      mat.disableLighting = true;
      mat.backFaceCulling = false;
      mat.disableDepthWrite = true;
      mesh.material = mat;
      mesh.rotation.x = Math.PI / 2;
      mesh.isPickable = false;
      mesh.setEnabled(false);
      this.rings.push({ mesh, mat, life: 0, delay: 0, size: 1 });
    }
    const dot = new DynamicTexture("skywalk-dot", 32, scene, false);
    const ctx = dot.getContext() as CanvasRenderingContext2D;
    const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 32, 32);
    dot.update();
    this.flecks = new ParticleSystem("skywalk-flecks", 60, scene);
    this.flecks.particleTexture = dot;
    this.flecks.emitter = new Vector3();
    this.flecks.createCylinderEmitter(0.4, 0.05, 0.1, 0);
    this.flecks.direction1 = new Vector3(-1, -0.3, -1);
    this.flecks.direction2 = new Vector3(1, 0.2, 1);
    this.flecks.minEmitPower = 3;
    this.flecks.maxEmitPower = 6;
    this.flecks.minSize = 0.06;
    this.flecks.maxSize = 0.2;
    this.flecks.minLifeTime = 0.15;
    this.flecks.maxLifeTime = 0.45;
    this.flecks.color1 = new Color4(1, 1, 1, 0.9);
    this.flecks.color2 = new Color4(0.8, 0.92, 1, 0.7);
    this.flecks.colorDead = new Color4(0.8, 0.9, 1, 0);
    this.flecks.blendMode = ParticleSystem.BLENDMODE_ADD;
    this.flecks.emitRate = 0;
    this.flecks.targetStopDuration = 0.08;
  }

  /** Its shaders made ready before it's first needed (the first double jump hitched while they were built). */
  warm() {
    for (const r of this.rings) r.mat.forceCompilation(r.mesh);
    this.flecks.isReady();
  }

  /** He's kicked off the air at `feet`: the rings burst out under him. */
  burst(feet: Vector3) {
    [
      { delay: 0, size: 3 },
      { delay: 0.07, size: 1.9 },
    ].forEach((spec, k) => {
      const r = this.rings.find((x) => x.life <= 0 && x.delay <= 0) ?? this.rings[k];
      r.mesh.position.set(feet.x, feet.y - 0.05 - k * 0.15, feet.z);
      r.mesh.rotation.y = Math.random() * Math.PI * 2;
      r.life = LIFE;
      r.delay = spec.delay;
      r.size = spec.size;
      r.mesh.setEnabled(false);
    });
    (this.flecks.emitter as Vector3).copyFrom(feet);
    this.flecks.manualEmitCount = 40;
    this.flecks.reset();
    this.flecks.start();
  }

  update(dt: number) {
    for (const r of this.rings) {
      if (r.life <= 0) continue;
      if (r.delay > 0) {
        r.delay -= dt;
        continue;
      }
      r.life -= dt;
      if (r.life <= 0) {
        r.mesh.setEnabled(false);
        continue;
      }
      r.mesh.setEnabled(true);
      const t = 1 - r.life / LIFE;
      r.mesh.scaling.setAll(r.size * (0.25 + 0.75 * (1 - (1 - t) * (1 - t))));
      r.mat.alpha = 1 - t * t; // (back to its full burst, as CP9's Sky Walk — the user, 2026-11-27: it had gone far too faint)
    }
  }

  dispose() {
    for (const r of this.rings) r.mesh.dispose(false, true);
    this.flecks.dispose();
  }
}

/** A ring of white with a ragged, wind-torn edge (drawn once). */
export function ringTexture(scene: Scene): DynamicTexture {
  const size = 256;
  const tex = new DynamicTexture("skywalk-ring-tex", size, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, size, size);
  const c = size / 2;
  const edge = (r: number, jag: number, seed: number) => {
    ctx.beginPath();
    for (let i = 0; i <= 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      const rr = r + Math.sin(a * 7 + seed) * jag * 0.5 + Math.sin(a * 13 + seed * 2) * jag * 0.35 + (Math.random() - 0.5) * jag * 0.5;
      ctx[i ? "lineTo" : "moveTo"](c + Math.cos(a) * rr, c + Math.sin(a) * rr);
    }
    ctx.closePath();
  };
  // A thick band, ragged on both sides, brightest along its middle.
  ctx.fillStyle = "rgba(255,255,255,0.95)";
  edge(c * 0.96, c * 0.1, 1);
  ctx.fill();
  ctx.globalCompositeOperation = "destination-out";
  edge(c * 0.78, c * 0.12, 4);
  ctx.fill();
  ctx.globalCompositeOperation = "source-over";
  tex.update();
  tex.hasAlpha = true;
  return tex;
}
