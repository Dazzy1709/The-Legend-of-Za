// src/babylon/combat/MagicAuraFx.ts
// The magic's own signs about him, whatever the element (its colour): taking it up — a thin shockwave racing out from him in a blink;
// putting it away (or running dry) — its light drawn back into him, collapsing, and a last puff; and while he flies, smooth bright
// jets streaming down from his feet (as a jump-jet's). Made the first time each is needed, then reused.

import { Color3, Color4, FresnelParameters, Mesh, MeshBuilder, ParticleSystem, type Scene, StandardMaterial, TransformNode, Vector3, type DynamicTexture } from "@babylonjs/core";
import { FireFx } from "./FireFx";
import { MAGIC_ELEMENTS, type MagicElement } from "../../content/magic";

/** The taking-up shockwave: out to this far (m) in this long (s). */
const ON_RADIUS = 5;
const ON_SECONDS = 0.2;
/** The putting-away collapse: from this big (m) into him over this long (s). */
const OFF_RADIUS = 2.2;
const OFF_SECONDS = 0.38;

export class MagicAuraFx {
  private root: TransformNode;
  constructor(
    private scene: Scene,
    private dot: DynamicTexture,
  ) {
    this.root = new TransformNode("magic-aura-fx", scene);
  }

  // ---------- Taking it up, putting it away ----------

  private on: { ring: Mesh; ringMat: StandardMaterial; flash: Mesh; flashMat: StandardMaterial; sparks: ParticleSystem; t: number } | null = null;
  private off: { sphere: Mesh; mat: StandardMaterial; motes: ParticleSystem; puff: ParticleSystem; t: number; at: Vector3 } | null = null;

  /** Magic taken up at `at` (his middle): a tiny shockwave of its colour, gone in a blink. */
  activate(element: MagicElement, at: Vector3) {
    if (!this.on) {
      const ring = MeshBuilder.CreateTorus("magic-on-ring", { diameter: 2, thickness: 0.03, tessellation: 64 }, this.scene);
      const ringMat = this.glow("magic-on-ring-mat");
      ring.material = ringMat;
      const flash = MeshBuilder.CreateSphere("magic-on-flash", { diameter: 2, segments: 16 }, this.scene);
      const flashMat = this.glow("magic-on-flash-mat");
      flashMat.opacityFresnelParameters = rim();
      flash.material = flashMat;
      for (const m of [ring, flash]) {
        m.parent = this.root;
        m.isPickable = false;
        m.setEnabled(false);
      }
      const sparks = this.particles("magic-on-sparks", 120);
      sparks.createSphereEmitter(0.4, 1);
      sparks.minEmitPower = 5;
      sparks.maxEmitPower = 9;
      this.on = { ring, ringMat, flash, flashMat, sparks, t: 9 };
    }
    const o = this.on;
    const c = colour(element);
    o.ringMat.emissiveColor.copyFrom(c);
    o.flashMat.emissiveColor.copyFrom(c);
    o.ring.position.copyFrom(at);
    o.flash.position.copyFrom(at);
    o.t = 0;
    o.ring.setEnabled(true);
    o.flash.setEnabled(true);
    tint(o.sparks, c);
    (o.sparks.emitter as Vector3).copyFrom(at);
    o.sparks.manualEmitCount = 40;
  }

  /** Magic put away (or run dry) at `at` (his middle): its light drawn back into him, collapsing, and a last puff of it. */
  deactivate(element: MagicElement, at: Vector3) {
    if (!this.off) {
      const sphere = MeshBuilder.CreateSphere("magic-off-sphere", { diameter: 2, segments: 20 }, this.scene);
      const mat = this.glow("magic-off-mat");
      mat.opacityFresnelParameters = rim();
      sphere.material = mat;
      sphere.parent = this.root;
      sphere.isPickable = false;
      sphere.setEnabled(false);
      const motes = this.particles("magic-off-motes", 160);
      motes.createSphereEmitter(OFF_RADIUS, 0);
      motes.minEmitPower = -7; // (drawn in)
      motes.maxEmitPower = -5;
      motes.minLifeTime = 0.25;
      motes.maxLifeTime = 0.32;
      const puff = this.particles("magic-off-puff", 80);
      puff.createSphereEmitter(0.3, 1);
      puff.minEmitPower = 1;
      puff.maxEmitPower = 2.5;
      puff.minSize = 0.3;
      puff.maxSize = 0.7;
      puff.minLifeTime = 0.4;
      puff.maxLifeTime = 0.7;
      this.off = { sphere, mat, motes, puff, t: 9, at: new Vector3() };
    }
    const f = this.off;
    const c = colour(element);
    f.mat.emissiveColor.copyFrom(c);
    tint(f.motes, c);
    tint(f.puff, c);
    f.at.copyFrom(at);
    f.t = 0;
    f.sphere.setEnabled(true);
    (f.motes.emitter as Vector3).copyFrom(at);
    (f.puff.emitter as Vector3).copyFrom(at);
    f.motes.manualEmitCount = 70;
  }

  // ---------- Flight ----------

  private jets: { left: ParticleSystem; right: ParticleSystem; element: MagicElement | null } | null = null;

  /** Flying: flame jets of `element`'s colour streaming down from his feet (null: not flying — they die away). */
  flightJets(element: MagicElement | null, left: Vector3 | null, right: Vector3 | null) {
    if (!element && !this.jets) return;
    if (!this.jets) {
      // (Smooth, not smoky: a bright streaming core — soft dots drawn stretched down the way they go — with only a breath of turbulence.)
      const jet = (name: string) => {
        const ps = new ParticleSystem(name, 360, this.scene);
        ps.particleTexture = this.dot;
        ps.noiseTexture = FireFx.of(this.scene).noise;
        ps.noiseStrength = new Vector3(0.5, 0.1, 0.5);
        ps.emitter = new Vector3();
        ps.minEmitBox = new Vector3(-0.03, 0, -0.03);
        ps.maxEmitBox = new Vector3(0.03, 0, 0.03);
        ps.direction1 = new Vector3(-0.08, -1, -0.08);
        ps.direction2 = new Vector3(0.08, -1, 0.08);
        ps.minEmitPower = 6;
        ps.maxEmitPower = 8;
        ps.minLifeTime = 0.1;
        ps.maxLifeTime = 0.2;
        ps.minSize = 0.05;
        ps.maxSize = 0.09;
        ps.addSizeGradient(0, 1);
        ps.addSizeGradient(1, 0.3);
        ps.blendMode = ParticleSystem.BLENDMODE_ADD;
        ps.isLocal = false;
        ps.emitRate = 0;
        ps.start();
        return ps;
      };
      this.jets = { left: jet("magic-jet-left"), right: jet("magic-jet-right"), element: null };
    }
    const j = this.jets;
    if (element && element !== j.element) {
      // Its colours: born white-hot at the foot, its own colour through the flame, fading out as it trails away.
      const [r, g, b] = MAGIC_ELEMENTS[element].rgb;
      for (const ps of [j.left, j.right]) {
        ps.removeColorGradient(0);
        ps.removeColorGradient(0.15);
        ps.removeColorGradient(0.6);
        ps.removeColorGradient(1);
        ps.addColorGradient(0, new Color4(0.95, 0.97, 1, 0.7));
        ps.addColorGradient(0.15, new Color4(r, g, b, 0.6));
        ps.addColorGradient(0.6, new Color4(r * 0.8, g * 0.8, b * 0.8, 0.3));
        ps.addColorGradient(1, new Color4(r * 0.5, g * 0.5, b * 0.5, 0));
      }
    }
    j.element = element ?? j.element;
    for (const [ps, at] of [
      [j.left, left],
      [j.right, right],
    ] as const) {
      if (element && at) (ps.emitter as Vector3).copyFrom(at);
      ps.emitRate = element && at ? 200 : 0;
    }
  }

  // ---------- Each frame ----------

  update(dt: number) {
    const o = this.on;
    if (o && o.t < ON_SECONDS) {
      o.t += dt;
      const k = Math.min(1, o.t / ON_SECONDS);
      const out = 1 - (1 - k) * (1 - k);
      o.ring.scaling.set(ON_RADIUS * out, 1, ON_RADIUS * out);
      o.ringMat.alpha = 0.9 * (1 - k);
      o.flash.scaling.setAll(0.4 + 1.1 * out);
      o.flashMat.alpha = 0.45 * (1 - k);
      if (k >= 1) {
        o.ring.setEnabled(false);
        o.flash.setEnabled(false);
      }
    }
    const f = this.off;
    if (f && f.t < OFF_SECONDS) {
      f.t += dt;
      const k = Math.min(1, f.t / OFF_SECONDS);
      // Drawn in, faster and faster — then a last puff where it's gone.
      const r = OFF_RADIUS * (1 - k * k);
      f.sphere.scaling.setAll(Math.max(0.05, r));
      f.mat.alpha = 0.55 * Math.sin(k * Math.PI * 0.5 + 0.3);
      if (k >= 1) {
        f.sphere.setEnabled(false);
        f.puff.manualEmitCount = 30;
      }
    }
  }

  clear() {
    this.on?.ring.setEnabled(false);
    this.on?.flash.setEnabled(false);
    this.off?.sphere.setEnabled(false);
    this.flightJets(null, null, null);
  }

  // ---------- Pieces ----------

  private glow(name: string): StandardMaterial {
    const m = new StandardMaterial(name, this.scene);
    m.diffuseColor = Color3.Black();
    m.specularColor = Color3.Black();
    m.emissiveColor = Color3.White();
    m.disableLighting = true;
    m.backFaceCulling = false;
    m.disableDepthWrite = true;
    m.alphaMode = 1; // additive: light
    return m;
  }

  private particles(name: string, capacity: number): ParticleSystem {
    const ps = new ParticleSystem(name, capacity, this.scene);
    ps.particleTexture = this.dot;
    ps.emitter = new Vector3();
    ps.minSize = 0.08;
    ps.maxSize = 0.2;
    ps.minLifeTime = 0.2;
    ps.maxLifeTime = 0.4;
    ps.blendMode = ParticleSystem.BLENDMODE_ADD;
    ps.emitRate = 0;
    ps.start();
    return ps;
  }
}

function colour(element: MagicElement): Color3 {
  const [r, g, b] = MAGIC_ELEMENTS[element].rgb;
  return new Color3(r, g, b);
}

function tint(ps: ParticleSystem, c: Color3) {
  ps.color1 = new Color4(Math.min(1, c.r + 0.3), Math.min(1, c.g + 0.3), Math.min(1, c.b + 0.3), 1);
  ps.color2 = new Color4(c.r, c.g, c.b, 1);
  ps.colorDead = new Color4(c.r, c.g, c.b, 0);
}

/** Bright at its rim, clear through its middle (a camera inside it isn't washed over). */
function rim(): FresnelParameters {
  const f = new FresnelParameters();
  f.leftColor = Color3.White();
  f.rightColor = new Color3(0.05, 0.05, 0.05);
  f.power = 2;
  return f;
}
