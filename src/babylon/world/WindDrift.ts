// src/babylon/world/WindDrift.ts
// A light wind you can see: now and then a leaf or a fleck of chaff carried past on it, turning over as it goes, and every so often a
// faint streak of a gust running low over the ground — the way the trees and the grass already lean (see WindSway). Round the player,
// out of doors; fewer on a phone. Nothing in it is solid; it's all a couple of small particle systems.

import { Color3, Color4, DynamicTexture, Mesh, ParticleSystem, StandardMaterial, Vector3, VertexData, type Scene } from "@babylonjs/core";
import { QUALITY } from "../core/Quality";

/** Which way the wind blows (the way WindSway's swell crosses the land). */
const WIND = new Vector3(0.83, 0, 0.55).normalize();

export class WindDrift {
  private leaves: ParticleSystem;
  private streaks: ParticleSystem;
  private at = new Vector3();
  private gustT = 0;

  constructor(scene: Scene) {
    // A leaf: a small pointed oval, soft at its edge.
    const leafTex = new DynamicTexture("wind-leaf", 32, scene, false);
    {
      const ctx = leafTex.getContext() as CanvasRenderingContext2D;
      ctx.clearRect(0, 0, 32, 32);
      ctx.fillStyle = "rgba(255,255,255,1)";
      ctx.beginPath();
      ctx.moveTo(16, 2);
      ctx.quadraticCurveTo(29, 16, 16, 30);
      ctx.quadraticCurveTo(3, 16, 16, 2);
      ctx.fill();
      leafTex.update();
      leafTex.hasAlpha = true;
    }
    const leaves = new ParticleSystem("wind-leaves", Math.round(60 * QUALITY.particleScale), scene);
    leaves.particleTexture = leafTex;
    leaves.emitter = this.at;
    leaves.minEmitBox = new Vector3(-26, 0.3, -26);
    leaves.maxEmitBox = new Vector3(26, 4, 26);
    // Autumn-and-summer leaf colours, never bright: they're there to be glimpsed.
    leaves.color1 = new Color4(0.55, 0.6, 0.28, 0.85);
    leaves.color2 = new Color4(0.62, 0.45, 0.22, 0.85);
    leaves.colorDead = new Color4(0.5, 0.45, 0.25, 0);
    leaves.minSize = 0.07;
    leaves.maxSize = 0.13;
    leaves.minLifeTime = 4;
    leaves.maxLifeTime = 7;
    leaves.emitRate = 3 * QUALITY.particleScale;
    leaves.direction1 = WIND.scale(1).add(new Vector3(-0.2, -0.15, -0.2));
    leaves.direction2 = WIND.scale(1.6).add(new Vector3(0.2, 0.25, 0.2));
    leaves.minEmitPower = 1.4;
    leaves.maxEmitPower = 2.6;
    leaves.gravity = new Vector3(0, -0.25, 0);
    leaves.minAngularSpeed = -3;
    leaves.maxAngularSpeed = 3;
    leaves.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    leaves.updateSpeed = 0.016;
    leaves.start();
    this.leaves = leaves;

    // A gust's streak: a long, thin, faint smear of light, low over the ground, quick.
    const streakTex = new DynamicTexture("wind-streak", { width: 64, height: 8 }, scene, false);
    {
      const ctx = streakTex.getContext() as CanvasRenderingContext2D;
      const g = ctx.createLinearGradient(0, 0, 64, 0);
      g.addColorStop(0, "rgba(255,255,255,0)");
      g.addColorStop(0.5, "rgba(255,255,255,1)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 2, 64, 4);
      streakTex.update();
      streakTex.hasAlpha = true;
    }
    const streaks = new ParticleSystem("wind-streaks", Math.round(24 * QUALITY.particleScale), scene);
    streaks.particleTexture = streakTex;
    streaks.emitter = this.at;
    streaks.minEmitBox = new Vector3(-18, 0.4, -18);
    streaks.maxEmitBox = new Vector3(18, 2.2, 18);
    streaks.color1 = new Color4(1, 1, 1, 0.12); // (0.07 / 0.05 till 2026-11-27: a little easier to see)
    streaks.color2 = new Color4(0.9, 0.95, 1, 0.09);
    streaks.colorDead = new Color4(1, 1, 1, 0);
    streaks.billboardMode = ParticleSystem.BILLBOARDMODE_STRETCHED;
    streaks.minSize = 0.05;
    streaks.maxSize = 0.08;
    streaks.minScaleY = 18;
    streaks.maxScaleY = 34;
    streaks.minLifeTime = 0.6;
    streaks.maxLifeTime = 1.1;
    streaks.emitRate = 0;
    streaks.direction1 = WIND.scale(1).add(new Vector3(0, -0.02, 0));
    streaks.direction2 = WIND.scale(1).add(new Vector3(0, 0.05, 0));
    streaks.minEmitPower = 9;
    streaks.maxEmitPower = 13;
    streaks.blendMode = ParticleSystem.BLENDMODE_ADD;
    streaks.updateSpeed = 0.016;
    streaks.start();
    this.streaks = streaks;
    this.scene = scene;
    this.buildRibbons(scene);
  }

  // ---------- The wind's ribbons (2026-11-27, the user: the wind more visible — curved, flying through the land now and then) ----------

  private scene: Scene;
  private ribbons: Ribbon[] = [];
  private nextRibbon = 1.5;

  private buildRibbons(scene: Scene) {
    const mat = new StandardMaterial("wind-ribbon-mat", scene);
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.emissiveColor = new Color3(0.95, 0.98, 1);
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    mat.alphaMode = 1; // additive: light on the air
    const count = QUALITY.particleScale < 0.5 ? 6 : 12;
    for (let i = 0; i < count; i++) {
      const mesh = new Mesh(`wind-ribbon-${i}`, scene);
      const positions = new Float32Array(RIBBON_POINTS * 2 * 3);
      const colors = new Float32Array(RIBBON_POINTS * 2 * 4);
      const indices: number[] = [];
      for (let k = 0; k < RIBBON_POINTS - 1; k++) {
        const a = k * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      const data = new VertexData();
      data.positions = positions;
      data.colors = colors;
      data.indices = indices;
      data.applyToMesh(mesh, true);
      mesh.material = mat;
      mesh.hasVertexAlpha = true;
      mesh.isPickable = false;
      mesh.alwaysSelectAsActiveMesh = true; // (its bounds move every frame)
      mesh.setEnabled(false);
      this.ribbons.push({ mesh, positions, colors, life: 0, len: 0, delay: 0, speed: 0, origin: new Vector3(), side: new Vector3(), wave: 0, phase: 0, loopAt: -1, loopR: 0, lift: 0 });
    }
  }

  /**
   * A gust (2026-11-27, the user: the wind thinner, subtler, several strands not one, short and snappy, fading in and out like real
   * wind): a few fine strands side by side, a moment apart, rushing past upwind of the player along the wind — barely bent, now and
   * then one with a little curl — each gone in about a second.
   */
  private launchGust(x: number, ground: number, z: number) {
    const side = new Vector3(-WIND.z, 0, WIND.x);
    const across = (Math.random() - 0.5) * 36;
    const back = 8 + Math.random() * 8;
    const y = ground + 0.8 + Math.random() * 2.4;
    const phase = Math.random() * Math.PI * 2;
    const wave = 0.8 + Math.random() * 1.6;
    const speed = 9 + Math.random() * 4; // (18–24, then 14–19 till 2026-11-27: slower again — less snappy)
    const strands = 3 + Math.floor(Math.random() * 3);
    let launched = 0;
    for (const r of this.ribbons) {
      if (launched >= strands) break;
      if (r.mesh.isEnabled() || r.delay > 0) continue;
      const k = launched - (strands - 1) / 2;
      r.origin.set(x - WIND.x * back + side.x * (across + k * (0.5 + Math.random() * 0.5)), y + k * 0.25 + (Math.random() - 0.5) * 0.3, z - WIND.z * back + side.z * (across + k * 0.7));
      r.side.copyFrom(side);
      r.speed = speed * (0.92 + Math.random() * 0.16);
      r.len = 2.1 + Math.random() * 0.8; // (seconds it's seen — 0.85–1.35, then 1.3–1.9 before)
      r.life = 0;
      r.delay = Math.random() * 0.25 + launched * 0.04;
      r.wave = wave * (0.85 + Math.random() * 0.3);
      r.phase = phase + (Math.random() - 0.5) * 0.4;
      r.loopAt = Math.random() < 0.15 ? 6 + Math.random() * 8 : -1;
      r.loopR = 0.35 + Math.random() * 0.3;
      r.lift = (Math.random() - 0.5) * 0.6;
      launched++;
    }
  }

  /** A point of a ribbon's path, `s` m along it. */
  private pathAt(r: Ribbon, s: number, out: Vector3): Vector3 {
    let along = s;
    let up = Math.sin(s * 0.07 + r.phase) * 0.3 + r.lift * (s / 40);
    let sideways = Math.sin(s * 0.08 + r.phase) * r.wave + Math.sin(s * 0.21 + r.phase * 2) * 0.25;
    // (The loop: for a turn's length the path goes round a circle standing across the wind, then on.)
    if (r.loopAt > 0 && s > r.loopAt) {
      const turn = Math.min(1, (s - r.loopAt) / (Math.PI * 2 * r.loopR));
      const a = turn * Math.PI * 2;
      along = r.loopAt + Math.sin(a) * r.loopR + Math.max(0, s - r.loopAt - Math.PI * 2 * r.loopR);
      up += (1 - Math.cos(a)) * r.loopR * (turn < 1 ? 1 : 0);
    }
    out.set(r.origin.x + WIND.x * along + r.side.x * sideways, r.origin.y + up, r.origin.z + WIND.z * along + r.side.z * sideways);
    return out;
  }

  private updateRibbons(x: number, ground: number, z: number, amount: number, gust: number, dt: number) {
    this.nextRibbon -= dt * (0.6 + gust * 1.5);
    if (this.nextRibbon <= 0 && amount > 0.2) {
      this.launchGust(x, ground, z);
      this.nextRibbon = 1.2 + Math.random() * 2.2;
    }
    const cam = this.scene.activeCamera?.globalPosition;
    if (!cam) return;
    const p = new Vector3();
    const q = new Vector3();
    const tangent = new Vector3();
    const toCam = new Vector3();
    const sideV = new Vector3();
    for (const r of this.ribbons) {
      if (r.delay > 0) {
        r.delay -= dt;
        if (r.delay <= 0) r.mesh.setEnabled(true);
        continue;
      }
      if (!r.mesh.isEnabled()) continue;
      r.life += dt;
      if (r.life >= r.len || amount <= 0) {
        r.mesh.setEnabled(false);
        continue;
      }
      // Its head runs on along the path; its body is the stretch behind the head, RIBBON_LENGTH long — fading in at both ends, and the
      // whole of it fading in as it sets off and out as it goes.
      const head = r.life * r.speed;
      const fade = Math.min(1, r.life / 0.6, (r.len - r.life) / 0.9) * amount; // (in and out, slowly and softly)
      for (let k = 0; k < RIBBON_POINTS; k++) {
        const u = k / (RIBBON_POINTS - 1); // 0 tail, 1 head
        const s = head - RIBBON_LENGTH * (1 - u);
        this.pathAt(r, s, p);
        this.pathAt(r, s + 0.5, q);
        q.subtractToRef(p, tangent);
        cam.subtractToRef(p, toCam);
        Vector3.CrossToRef(tangent, toCam, sideV);
        const l = sideV.length() || 1;
        const width = RIBBON_WIDTH * Math.sin(Math.PI * Math.min(1, u * 1.15)) * (0.4 + 0.6 * u);
        sideV.scaleInPlace(width / l);
        const o = k * 6;
        r.positions[o] = p.x + sideV.x;
        r.positions[o + 1] = p.y + sideV.y;
        r.positions[o + 2] = p.z + sideV.z;
        r.positions[o + 3] = p.x - sideV.x;
        r.positions[o + 4] = p.y - sideV.y;
        r.positions[o + 5] = p.z - sideV.z;
        // (Gone close to the eye: a strand passing right by the camera was a broad white slab across the picture.)
        const near = Math.min(1, Math.max(0, (toCam.length() - 3) / 5));
        const a = RIBBON_ALPHA * fade * near * Math.sin(Math.PI * u) ** 0.7;
        for (const c of [k * 8, k * 8 + 4]) {
          r.colors[c] = r.colors[c + 1] = r.colors[c + 2] = 1;
          r.colors[c + 3] = a;
        }
      }
      r.mesh.updateVerticesData("position", r.positions);
      r.mesh.updateVerticesData("color", r.colors);
    }
  }

  /** Each frame: round the player (`x`, `ground`, `z`), `amount` 0..1 of it (none indoors, under a cave roof, in a cutscene's dark). */
  update(x: number, ground: number, z: number, amount: number, dt: number) {
    // (Upwind of him a little, so what's carried past is seen coming.)
    this.at.set(x - WIND.x * 8, ground, z - WIND.z * 8);
    this.leaves.emitRate = 3 * QUALITY.particleScale * amount;
    // The gusts come and go: a few seconds of streaks, then quiet.
    this.gustT += dt;
    const gust = Math.max(0, Math.sin(this.gustT * 0.45) * 1.4 - 0.6);
    this.streaks.emitRate = 7 * QUALITY.particleScale * gust * amount;
    this.updateRibbons(x, ground, z, amount, gust, dt);
  }
}

/** The wind's ribbons: how many points along each, how long (m) and wide (m) the visible stretch is, and how bright at most. */
const RIBBON_POINTS = 26;
const RIBBON_LENGTH = 12; // (7 till 2026-11-27: longer trails)
const RIBBON_WIDTH = 0.035;
const RIBBON_ALPHA = 0.17; // (0.3 till 2026-11-27: more see-through)

interface Ribbon {
  mesh: Mesh;
  positions: Float32Array;
  colors: Float32Array;
  life: number;
  len: number;
  /** Seconds before it sets off (the strands of a gust a moment apart). */
  delay: number;
  speed: number;
  origin: Vector3;
  side: Vector3;
  wave: number;
  phase: number;
  loopAt: number;
  loopR: number;
  lift: number;
}
