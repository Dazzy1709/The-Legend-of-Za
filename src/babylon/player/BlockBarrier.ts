// src/babylon/player/BlockBarrier.ts
// Clipper's shield, as he throws it up: an orb all round him (Super Smash Bros.' shield) of clean, light-blue glass — clear through its
// middle, brightest at its rim, nothing drawn on it. It pops up (swelling a touch past its size and settling) and pops away
// (a little swell, then gone); it shrinks as his armour (the shield bar) runs down, its blue burning toward red as it gets low, and a
// blow it catches makes it flare and bulge. It doesn't pop: it fades in round him, settling into its size, and fades away again. One mesh and one material, built the first time it's needed.

import { Color3, FresnelParameters, Mesh, MeshBuilder, type Scene, StandardMaterial, Vector3 } from "@babylonjs/core";

/** Its size round his middle (m) at a full bar, how much taller than wide, and where its middle sits over his feet. */
const RADIUS = 1.15;
const TALL = 1.24; // (an egg round him — 2026-11-27; was 1.2 wide × 1.12)
const CENTRE_HEIGHT = 0.95;
/** At an empty bar it's this share of its full size. */
const SMALLEST = 0.6;
/** How long its pop in and its pop out take (s). */
const POP_IN = 0.4; // (0.22 till 2026-11-27: it comes from his hands now, then spreads round him — see update)
const POP_OUT = 0.08;
/** Of the pop in, the share it takes to come from his hands to his middle (as a small orb), before it spreads round him. */
const FROM_HANDS = 0.3;
/** A caught blow's flare: how long it lasts (s) and how much it swells. */
const FLARE_SECONDS = 0.3;
const FLARE_SWELL = 0.05;
/** The glass's light blue, and the red it burns toward as the bar runs low. */
const BLUE = new Color3(0.62, 0.86, 1);
const LOW = new Color3(1, 0.3, 0.32);

export class BlockBarrier {
  private mesh: Mesh;
  private material: StandardMaterial;
  /** 0 gone … 1 fully up — through the pop in (`raising`) or the pop out. */
  private progress = 0;
  private raising = false;
  private flare = 0;
  private size = 1;
  private clock = 0;
  private colour = BLUE.clone();

  constructor(scene: Scene) {
    this.mesh = MeshBuilder.CreateSphere("shield-orb", { diameter: 2, segments: 28 }, scene);
    this.mesh.isPickable = false;
    const m = new StandardMaterial("shield-orb-mat", scene);
    m.diffuseColor = Color3.Black();
    m.specularColor = Color3.Black();
    m.emissiveColor = BLUE.clone();
    m.disableLighting = true;
    m.backFaceCulling = true; // (its far side drawn too, its rim's sheen turned the whole orb into a solid blue disc — only the near side now)
    m.disableDepthWrite = true;
    m.alphaMode = 2; // (blended over the world as glass is — tinting what's behind it — not added on as light)
    // Clear through its middle, a bright pale rim at its edge (as a glass ball catches the light) — nothing drawn on it.
    m.emissiveFresnelParameters = new FresnelParameters();
    m.emissiveFresnelParameters.leftColor = new Color3(0.5, 0.6, 0.7); // (dimmer, 2026-11-28: far too bright — and kept out of the glow pass)
    m.emissiveFresnelParameters.rightColor = new Color3(0.12, 0.18, 0.25);
    m.emissiveFresnelParameters.power = 3.4;
    m.opacityFresnelParameters = new FresnelParameters();
    // (Babylon adds this to the material's alpha rather than scaling it: white here made the rim solid whatever the alpha — a faint
    // sheen at the rim, and next to nothing over its face.)
    m.opacityFresnelParameters.leftColor = new Color3(0.13, 0.13, 0.13);
    m.opacityFresnelParameters.rightColor = new Color3(0.01, 0.01, 0.01);
    m.opacityFresnelParameters.power = 3;
    this.material = m;
    this.mesh.material = m;
    this.mesh.setEnabled(false);
  }

  /** Up (true) or down (false) — it pops there. */
  setRaised(raised: boolean) {
    this.raising = raised;
  }

  /** A blow caught: it flares and bulges for a moment. */
  flash() {
    this.flare = FLARE_SECONDS;
  }

  /** Call every frame with where his feet are and how full his armour is (0..1: it shrinks, and reddens, as it runs down). */
  update(dt: number, feet: Vector3, armour: number, hands: Vector3 | null = null) {
    this.clock += dt;
    this.progress = this.raising ? Math.min(1, this.progress + dt / POP_IN) : Math.max(0, this.progress - dt / POP_OUT);
    if (this.flare > 0) this.flare = Math.max(0, this.flare - dt);
    if (this.progress <= 0) {
      if (this.mesh.isEnabled()) this.mesh.setEnabled(false);
      return;
    }
    if (!this.mesh.isEnabled()) this.mesh.setEnabled(true);
    const bar = Math.max(0, Math.min(1, armour));
    // Its size follows the armour, eased (a blow's cost shows as it shrinking, not jumping).
    this.size += (SMALLEST + (1 - SMALLEST) * bar - this.size) * Math.min(1, dt * 8);
    // Appearing (2026-11-27, the user: not just there — out of his hands, then spreading round him fast, an egg about him): a small
    // bright orb leaves his hands and darts to his middle, then swells out round him to its full size, settling as it does. Going:
    // drifting out a touch as it fades.
    const t = this.progress;
    const f = this.flare / FLARE_SECONDS; // 1 → 0 through the flare
    const wobble = 1 + 0.015 * Math.sin(this.clock * 9);
    const centre = new Vector3(feet.x, feet.y + CENTRE_HEIGHT, feet.z);
    let grow: number;
    let ease: number;
    if (this.raising && t < FROM_HANDS && hands) {
      const u = t / FROM_HANDS;
      const k = 1 - (1 - u) * (1 - u);
      Vector3.LerpToRef(hands, centre, k, this.mesh.position);
      grow = 0.08 + 0.17 * k;
      ease = 0.6 + 0.4 * k;
    } else {
      const u = this.raising ? Math.max(0, (t - (hands ? FROM_HANDS : 0)) / (1 - (hands ? FROM_HANDS : 0))) : t;
      const k = 1 - Math.pow(1 - u, 3);
      this.mesh.position.copyFrom(centre);
      grow = this.raising ? 0.25 + 0.75 * k + 0.05 * Math.sin(Math.PI * k) : 1 + 0.06 * (1 - t);
      ease = this.raising ? 1 : 1 - (1 - t) * (1 - t);
    }
    const s = RADIUS * this.size * grow * wobble * (1 + FLARE_SWELL * f * f);
    this.mesh.scaling.set(s, s * TALL, s);
    // Light blue, burning toward red as the bar runs low; white as it flares.
    const low = Math.max(0, Math.min(1, (0.4 - bar) / 0.4));
    Color3.LerpToRef(BLUE, LOW, low, this.colour);
    this.material.emissiveColor.set(this.colour.r, this.colour.g + (1 - this.colour.g) * f * 0.35, this.colour.b + (1 - this.colour.b) * f * 0.35);
    // (Thin glass — he and the fight stay plain to see through it: its rim the brightest, its middle all but clear.)
    // (Faint glass — a sheen at its rim, its middle all but clear: there, not in the way of the fight.)
    // (The small orb on its way from his hands brighter — it's to be seen going — fading to the faint glass as it spreads.)
    this.material.alpha = ease * (0.04 + 0.01 * Math.sin(this.clock * 5)) * (1 + 3 * f) * (1 + 6 * Math.max(0, 1 - grow));
  }

  dispose() {
    this.material.dispose();
    this.mesh.dispose();
  }
}
