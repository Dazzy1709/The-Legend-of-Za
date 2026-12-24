// src/babylon/world/VillageLife.ts
// The little life in the air of a lived-in place (the user, 2026-11-27: some light particles like insects in the villages, so they feel
// alive): motes drifting lazily at head height, flickering as they catch the light, and now and then a small cloud of gnats hanging over
// the ground for a moment. Round the player, only in a village, a town, Splifford or the capital (faded in and out over their edges),
// fewer on a phone. Nothing solid: two small particle systems.

import { Color4, DynamicTexture, ParticleSystem, Vector3, type Scene } from "@babylonjs/core";
import { QUALITY } from "../core/Quality";
import { HAMLET_SITES, SPLIFFORD_CENTER, SPLIFFORD_FLAT_RADIUS, TOWN_SITES } from "../../content/world/geography";

/** How far out from its edge a place's life still reaches (m), fading. */
const EDGE = 25;
/** The capital's wall (m from its middle) — inside it, the life of its streets. */
const CAPITAL = 270;

function smooth(a: number, b: number, v: number): number {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** How much (x, z) is in a lived-in place, 0..1. */
function livedIn(x: number, z: number): number {
  let w = 1 - smooth(CAPITAL - 10, CAPITAL + EDGE, Math.hypot(x, z));
  w = Math.max(w, 1 - smooth(SPLIFFORD_FLAT_RADIUS - 5, SPLIFFORD_FLAT_RADIUS + EDGE, Math.hypot(x - SPLIFFORD_CENTER.x, z - SPLIFFORD_CENTER.z)));
  for (const h of HAMLET_SITES) w = Math.max(w, 1 - smooth(h.flatRadius - 5, h.flatRadius + EDGE, Math.hypot(x - h.center.x, z - h.center.z)));
  for (const t of TOWN_SITES) w = Math.max(w, 1 - smooth(t.flatRadius - 5, t.flatRadius + EDGE, Math.hypot(x - t.center.x, z - t.center.z)));
  return w;
}

function dot(scene: Scene, name: string, soft: number): DynamicTexture {
  const tex = new DynamicTexture(name, 32, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(soft, "rgba(255,255,255,0.6)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  tex.update();
  tex.hasAlpha = true;
  return tex;
}

export class VillageLife {
  private motes: ParticleSystem;
  private gnats: ParticleSystem;
  private at = new Vector3();
  private swarmAt = new Vector3();
  private weight = 0;
  private checkIn = 0;
  private swarmLeft = 0;

  constructor(scene: Scene) {
    const scale = QUALITY.particleScale;
    // The motes: tiny warm specks of light, drifting this way and that, slowly, a few seconds each — flickering as they turn.
    const motes = new ParticleSystem("village-motes", Math.max(12, Math.round(70 * scale)), scene);
    motes.particleTexture = dot(scene, "village-mote", 0.35);
    motes.emitter = this.at;
    motes.minEmitBox = new Vector3(-16, 0.4, -16);
    motes.maxEmitBox = new Vector3(16, 3.2, 16);
    motes.color1 = new Color4(1, 0.95, 0.7, 0.55);
    motes.color2 = new Color4(0.95, 1, 0.75, 0.45);
    motes.colorDead = new Color4(1, 0.9, 0.6, 0);
    // (Flickering: bright, dim, bright, as an insect's wings catch the light.)
    motes.addColorGradient(0, new Color4(1, 0.95, 0.7, 0));
    motes.addColorGradient(0.15, new Color4(1, 0.95, 0.72, 0.7));
    motes.addColorGradient(0.35, new Color4(1, 0.95, 0.72, 0.2));
    motes.addColorGradient(0.55, new Color4(1, 0.96, 0.75, 0.75));
    motes.addColorGradient(0.75, new Color4(1, 0.95, 0.72, 0.25));
    motes.addColorGradient(1, new Color4(1, 0.95, 0.7, 0));
    motes.minSize = 0.035;
    motes.maxSize = 0.07;
    motes.minLifeTime = 3;
    motes.maxLifeTime = 6;
    motes.direction1 = new Vector3(-1, -0.25, -1);
    motes.direction2 = new Vector3(1, 0.35, 1);
    motes.minEmitPower = 0.08;
    motes.maxEmitPower = 0.35;
    motes.gravity = new Vector3(0, 0.02, 0);
    motes.emitRate = 0;
    motes.blendMode = ParticleSystem.BLENDMODE_ADD;
    motes.updateSpeed = 0.016;
    motes.start();
    this.motes = motes;

    // The gnats: a small dark cloud hanging over one spot for a few seconds — specks darting about it, never far.
    const gnats = new ParticleSystem("village-gnats", Math.max(10, Math.round(40 * scale)), scene);
    gnats.particleTexture = dot(scene, "village-gnat", 0.5);
    gnats.emitter = this.swarmAt;
    gnats.minEmitBox = new Vector3(-0.45, -0.3, -0.45);
    gnats.maxEmitBox = new Vector3(0.45, 0.3, 0.45);
    gnats.color1 = new Color4(0.08, 0.08, 0.06, 0.75);
    gnats.color2 = new Color4(0.15, 0.13, 0.1, 0.6);
    gnats.colorDead = new Color4(0.1, 0.1, 0.08, 0);
    gnats.minSize = 0.018;
    gnats.maxSize = 0.03;
    gnats.minLifeTime = 0.35;
    gnats.maxLifeTime = 0.9;
    gnats.direction1 = new Vector3(-1, -0.6, -1);
    gnats.direction2 = new Vector3(1, 0.6, 1);
    gnats.minEmitPower = 0.4;
    gnats.maxEmitPower = 1.1;
    gnats.emitRate = 0;
    gnats.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    gnats.updateSpeed = 0.016;
    gnats.start();
    this.gnats = gnats;
  }

  /** Each frame: round the player (`x`, `ground`, `z`); `amount` 0..1 of it (none indoors, in a cutscene's dark, in the snow). */
  update(x: number, ground: number, z: number, amount: number, dt: number) {
    // (Where he is only looked at now and then — it changes slowly — and eased toward.)
    this.checkIn -= dt;
    if (this.checkIn <= 0) {
      this.checkIn = 0.5;
      this.target = livedIn(x, z);
    }
    this.weight += (this.target * amount - this.weight) * Math.min(1, dt * 1.5);
    this.presence += (this.target - this.presence) * Math.min(1, dt * 1.5);
    this.at.set(x, ground, z);
    this.motes.emitRate = 14 * QUALITY.particleScale * this.weight;
    // A swarm now and then, somewhere near him, a little off the ground; a few seconds, then quiet, then another.
    this.swarmLeft -= dt;
    if (this.swarmLeft <= 0) {
      const a = Math.random() * Math.PI * 2;
      const d = 4 + Math.random() * 10;
      this.swarmAt.set(x + Math.sin(a) * d, ground + 0.7 + Math.random() * 1.1, z + Math.cos(a) * d);
      this.swarmLeft = 3 + Math.random() * 4;
    }
    this.gnats.emitRate = this.swarmLeft > 1 ? 30 * QUALITY.particleScale * this.weight : 0;
  }

  private target = 0;
  /** How much he's in a lived-in place now (0..1, eased) — whatever else (the wind's kept out of them by it: see GameEngine). */
  presence = 0;

  dispose() {
    this.motes.dispose();
    this.gnats.dispose();
  }
}
