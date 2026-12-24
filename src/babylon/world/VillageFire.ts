// src/babylon/world/VillageFire.ts
// Splifford burning (Chapter Three): fire on the roofs of its houses — tongues of flame licking up off each, embers rising, dark smoke
// pouring up over the village — and afterwards, the fire out, a thin grey smoke still curling from the worst of the ruins. Only the
// nearest houses burn (a handful of small particle systems — a phone's budget); switched between "burning", "smouldering" and "off"
// by whoever owns it (GameEngine, by the story's flags).

import { Color4, DynamicTexture, ParticleSystem, type Scene, Vector3 } from "@babylonjs/core";
import type { BuildingPlacement } from "../../types";
import { sampleTerrainHeight } from "./TerrainBuilder";

export type VillageFireState = "burning" | "smouldering" | "off";

/** At most this many houses burn (the first in the list given — the ones that matter most), and this many smoke. */
const BURNING_HOUSES = 12;
const SMOKING_HOUSES = 8;
const SMOULDERING_HOUSES = 3;

export class VillageFire {
  private flames: ParticleSystem[] = [];
  private embers: ParticleSystem[] = [];
  /** Fire at the walls too (the doors and windows), and the great glow of the heat round each burning house. */
  private walls: ParticleSystem[] = [];
  private glows: ParticleSystem[] = [];
  private smoke: ParticleSystem[] = [];
  private state: VillageFireState = "off";

  constructor(scene: Scene, houses: BuildingPlacement[]) {
    const flame = flameTexture(scene);
    const puff = puffTexture(scene);
    houses.slice(0, BURNING_HOUSES).forEach((h, i) => {
      // (On the roof, not in it: from its eaves up toward its ridge, which stands well over the walls.)
      const roof = new Vector3(h.position.x, sampleTerrainHeight(h.position.x, h.position.z) + h.height + 1.4, h.position.z);
      const half = Math.max(h.width, h.depth) * 0.46;
      // Flames: great tongues of it licking up off the whole roof, orange at their roots, red and gone as they climb.
      const f = new ParticleSystem(`village-fire-${i}`, 120, scene);
      f.particleTexture = flame;
      f.emitter = roof;
      f.minEmitBox = new Vector3(-half, -1.6, -half);
      f.maxEmitBox = new Vector3(half, 1.6, half);
      f.color1 = new Color4(1, 0.62, 0.18, 0.95);
      f.color2 = new Color4(1, 0.3, 0.05, 0.9);
      f.colorDead = new Color4(0.35, 0.05, 0, 0);
      f.minSize = 3;
      f.maxSize = 6.2;
      f.addSizeGradient(0, 0.7);
      f.addSizeGradient(0.4, 1.1);
      f.addSizeGradient(1, 0.4);
      f.minLifeTime = 0.8;
      f.maxLifeTime = 1.6;
      f.direction1 = new Vector3(-0.2, 1, -0.2);
      f.direction2 = new Vector3(0.2, 1.4, 0.2);
      f.minEmitPower = 1;
      f.maxEmitPower = 2.2;
      f.gravity = new Vector3(0.3, 2.5, 0);
      f.emitRate = 75;
      f.blendMode = ParticleSystem.BLENDMODE_ADD;
      this.flames.push(f);
      // Fire at the walls: out of the doors and windows, lower and smaller, all round the house.
      const ground = sampleTerrainHeight(h.position.x, h.position.z);
      const w = f.clone(`village-wallfire-${i}`, new Vector3(h.position.x, ground + 1.2, h.position.z)) as ParticleSystem;
      // (A clone's texture is loaded again by its name — a drawn texture has no file: it never loaded, the fire was never ready, and
      // with it the whole scene never was — every load waited out its longest wait for it. The drawn one, shared.)
      w.particleTexture?.dispose();
      w.particleTexture = flame;
      w.minEmitBox = new Vector3(-h.width / 2, 0, -h.depth / 2);
      w.maxEmitBox = new Vector3(h.width / 2, 1.5, h.depth / 2);
      w.minSize = 1.4;
      w.maxSize = 2.8;
      w.emitRate = 26;
      w.stop();
      this.walls.push(w);
      // The heat's glow: a few huge, faint orange lights round it, flickering — the night lit up by it.
      const g = new ParticleSystem(`village-glow-${i}`, 10, scene);
      g.particleTexture = puff;
      g.emitter = roof.add(new Vector3(0, -1.5, 0));
      g.minEmitBox = new Vector3(-half * 0.6, -1, -half * 0.6);
      g.maxEmitBox = new Vector3(half * 0.6, 1, half * 0.6);
      g.color1 = new Color4(1, 0.45, 0.1, 0.22);
      g.color2 = new Color4(1, 0.3, 0.05, 0.16);
      g.colorDead = new Color4(1, 0.25, 0.05, 0);
      g.minSize = 9;
      g.maxSize = 15;
      g.minLifeTime = 1.2;
      g.maxLifeTime = 2.2;
      g.direction1 = new Vector3(-0.1, 0.2, -0.1);
      g.direction2 = new Vector3(0.1, 0.4, 0.1);
      g.minEmitPower = 0.1;
      g.maxEmitPower = 0.3;
      g.emitRate = 5;
      g.blendMode = ParticleSystem.BLENDMODE_ADD;
      this.glows.push(g);
      const e = new ParticleSystem(`village-embers-${i}`, 40, scene);
      e.particleTexture = puff;
      e.emitter = roof.add(new Vector3(0, 0.8, 0));
      e.minEmitBox = new Vector3(-half, 0, -half);
      e.maxEmitBox = new Vector3(half, 0.5, half);
      e.color1 = new Color4(1, 0.75, 0.3, 1);
      e.color2 = new Color4(1, 0.45, 0.1, 1);
      e.colorDead = new Color4(0.5, 0.1, 0, 0);
      e.minSize = 0.06;
      e.maxSize = 0.16;
      e.minLifeTime = 1.5;
      e.maxLifeTime = 3;
      e.direction1 = new Vector3(-0.6, 1.5, -0.6);
      e.direction2 = new Vector3(0.6, 2.5, 0.6);
      e.minEmitPower = 1;
      e.maxEmitPower = 2.5;
      e.gravity = new Vector3(0.8, 0.6, 0.2);
      e.emitRate = 10;
      e.blendMode = ParticleSystem.BLENDMODE_ADD;
      this.embers.push(e);
      if (i >= SMOKING_HOUSES) return;
      // Smoke: dark and thick over the fire, drifting off downwind.
      const s = new ParticleSystem(`village-smoke-${i}`, 90, scene);
      s.particleTexture = puff;
      s.emitter = roof.add(new Vector3(0, 1.5, 0));
      s.minEmitBox = new Vector3(-half, 0, -half);
      s.maxEmitBox = new Vector3(half, 0.6, half);
      s.color1 = new Color4(0.12, 0.11, 0.11, 0.6);
      s.color2 = new Color4(0.22, 0.2, 0.19, 0.5);
      s.colorDead = new Color4(0.35, 0.34, 0.34, 0);
      s.minSize = 2.5;
      s.maxSize = 6;
      s.minLifeTime = 4;
      s.maxLifeTime = 8;
      s.direction1 = new Vector3(-0.3, 1.6, -0.3);
      s.direction2 = new Vector3(0.3, 2.4, 0.3);
      s.minEmitPower = 0.6;
      s.maxEmitPower = 1.3;
      s.gravity = new Vector3(0.7, 1, 0.2);
      s.minAngularSpeed = -0.4;
      s.maxAngularSpeed = 0.4;
      s.emitRate = 12;
      s.blendMode = ParticleSystem.BLENDMODE_STANDARD;
      this.smoke.push(s);
    });
  }

  setState(state: VillageFireState) {
    if (state === this.state) return;
    this.state = state;
    const burning = state === "burning";
    for (const ps of [...this.flames, ...this.embers, ...this.walls, ...this.glows]) {
      if (burning) ps.start();
      else ps.stop();
    }
    this.smoke.forEach((s, i) => {
      const on = burning || (state === "smouldering" && i < SMOULDERING_HOUSES);
      // (Smouldering: thinner, paler, slower.)
      s.emitRate = burning ? 12 : 4;
      s.color1 = burning ? new Color4(0.12, 0.11, 0.11, 0.6) : new Color4(0.4, 0.39, 0.38, 0.35);
      s.color2 = burning ? new Color4(0.22, 0.2, 0.19, 0.5) : new Color4(0.5, 0.49, 0.48, 0.28);
      if (on) s.start();
      else s.stop();
    });
  }
}

function flameTexture(scene: Scene): DynamicTexture {
  const w = 32;
  const h = 64;
  const tex = new DynamicTexture("village-flame", { width: w, height: h }, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = (x / (w - 1)) * 2 - 1;
      const v = y / (h - 1); // 0 at the tip
      const width = 0.15 + 0.85 * Math.pow(v, 0.6);
      const a = Math.max(0, 1 - Math.abs(u) / width) * Math.min(1, v * 3) * (1 - Math.max(0, v - 0.85) / 0.15);
      const i = (y * w + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(Math.pow(a, 1.3) * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  tex.update();
  tex.hasAlpha = true;
  return tex;
}

function puffTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture("village-puff", { width: 64, height: 64 }, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,0.9)");
  g.addColorStop(0.5, "rgba(255,255,255,0.35)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  tex.hasAlpha = true;
  tex.update();
  return tex;
}
