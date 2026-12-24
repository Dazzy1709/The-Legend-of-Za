// src/babylon/player/BladeAuraFx.ts
// A special weapon shows what it holds while it's only in the hand: a faint skin of fire hugging a fire blade all the way round, frost drifting off an ice
// one, small zaps of lightning jumping round a thunder one. Faint, and never smoke. One of each, made the first time it's wanted.

import { IceFx } from "../combat/IceFx";
import { ParticleSystem, type Scene, type TransformNode, Vector3 } from "@babylonjs/core";
import { BoltFx } from "../combat/BoltFx";
import { FireFx, heat } from "../combat/FireFx";
import type { WeaponAbility } from "../../content/items/weaponCatalog";

export type BladeElement = "fire" | "ice" | "lightning" | "violet";

/** Which element a weapon's ability shows on its blade (null: a plain blade). */
export function bladeElement(ability: WeaponAbility | null | undefined): BladeElement | null {
  if (ability === "fireBurst" || ability === "kindle") return "fire";
  if (ability === "frostBurst" || ability === "frostbite") return "ice";
  if (ability === "thunderclap") return "lightning";
  if (ability === "violetStorm") return "violet";
  return null;
}

/** How far off the blade its skin of fire lies (m). */
const BLADE_SLEEVE = 0.045;
/** Licks a second along the blade. */
const BLADE_FIRE_RATE = 110;
/** How long a zap's there (s), and how long at most between them. */
const ZAP_LIFE = 0.07;
const ZAP_GAP = 0.32;

export class BladeAuraFx {
  private fire: ParticleSystem | null = null;
  private frost: ParticleSystem | null = null;
  private zapIn = 0;
  private base = new Vector3();
  private tip = new Vector3();
  /** How fast the blade's point is moving (m/s), smoothed. */
  private tipSpeed = 0;

  constructor(private scene: Scene) {}

  private along(pos: Vector3, spread: number) {
    const k = 0.2 + Math.random() * 0.8;
    pos.set(
      this.base.x + (this.tip.x - this.base.x) * k + (Math.random() - 0.5) * spread,
      this.base.y + (this.tip.y - this.base.y) * k + (Math.random() - 0.5) * spread,
      this.base.z + (this.tip.z - this.base.z) * k + (Math.random() - 0.5) * spread,
    );
  }

  /** A point on a thin sleeve round the whole blade, from just over the hand to just past the tip — every side of it alike. */
  private roundBlade(pos: Vector3) {
    const k = 0.1 + Math.random() * 1.05;
    const axis = this.tip.subtract(this.base);
    const len = axis.length() || 1;
    axis.scaleInPlace(1 / len);
    // (Two ways across the blade, whichever way it's held.)
    const up = Math.abs(axis.y) > 0.9 ? Vector3.Right() : Vector3.Up();
    const a = Vector3.Cross(axis, up).normalize();
    const b = Vector3.Cross(axis, a);
    const turn = Math.random() * Math.PI * 2;
    // (Narrowing toward the point.)
    const r = BLADE_SLEEVE * (1.15 - 0.6 * Math.min(1, k)) * (0.8 + Math.random() * 0.4);
    pos.set(
      this.base.x + axis.x * len * k + (a.x * Math.cos(turn) + b.x * Math.sin(turn)) * r,
      this.base.y + axis.y * len * k + (a.y * Math.cos(turn) + b.y * Math.sin(turn)) * r,
      this.base.z + axis.z * len * k + (a.z * Math.cos(turn) + b.z * Math.sin(turn)) * r,
    );
  }

  private sparks: ParticleSystem | null = null;
  private fireParts(): ParticleSystem {
    if (this.fire) return this.fire;
    const ps = new ParticleSystem("blade-fire", 48, this.scene);
    FireFx.of(this.scene).flame(ps, 0.13, 0.26);
    ps.emitter = new Vector3();
    ps.startPositionFunction = (_m, pos) => this.roundBlade(pos);
    ps.noiseStrength = new Vector3(0.25, 0.2, 0.25);
    ps.direction1 = new Vector3(-0.05, 0.1, -0.05);
    ps.direction2 = new Vector3(0.05, 0.3, 0.05);
    ps.minEmitPower = 0.05;
    ps.maxEmitPower = 0.18;
    heat(ps, [
      [0, 1, 0.85, 0.45, 0],
      [0.15, 1, 0.72, 0.25, 0.75],
      [0.6, 1, 0.36, 0.06, 0.6],
      [1, 0.6, 0.08, 0, 0],
    ]);
    ps.minLifeTime = 0.16;
    ps.maxLifeTime = 0.3;
    ps.gravity = new Vector3(0, 0.3, 0);
    ps.blendMode = ParticleSystem.BLENDMODE_ADD; // (a glow on the steel: over the dark blade it reads, and never hides it)
    ps.emitRate = 0;
    ps.start();
    const sparks = new ParticleSystem("blade-sparks", 160, this.scene);
    FireFx.of(this.scene).spark(sparks, 0.05, 0.12);
    sparks.emitter = new Vector3();
    sparks.startPositionFunction = (_m, pos) => this.roundBlade(pos);
    sparks.direction1 = new Vector3(-0.5, 0, -0.5);
    sparks.direction2 = new Vector3(0.5, 1, 0.5);
    sparks.minEmitPower = 0.3;
    sparks.maxEmitPower = 1;
    sparks.minLifeTime = 0.35;
    sparks.maxLifeTime = 0.9;
    sparks.emitRate = 0;
    sparks.start();
    this.sparks = sparks;
    this.fire = ps;
    return ps;
  }

  private frostParts(): ParticleSystem {
    if (this.frost) return this.frost;
    const ps = new ParticleSystem("blade-frost", 130, this.scene);
    IceFx.of(this.scene).glint(ps, 0.05, 0.17);
    ps.emitter = new Vector3();
    ps.startPositionFunction = (_m, pos) => this.along(pos, 0.06);
    ps.direction1 = new Vector3(-0.1, -0.25, -0.1);
    ps.direction2 = new Vector3(0.1, 0, 0.1);
    ps.minEmitPower = 0.1;
    ps.maxEmitPower = 0.3;
    ps.minLifeTime = 0.4;
    ps.maxLifeTime = 1.1;
    ps.gravity = new Vector3(0, -0.25, 0);
    ps.blendMode = ParticleSystem.BLENDMODE_ADD;
    ps.emitRate = 0;
    ps.start();
    this.frost = ps;
    return ps;
  }

  private zap(violet = false) {
    const a = new Vector3();
    const b = new Vector3();
    const fx = BoltFx.of(this.scene);
    for (let z = 0; z < (violet ? 2 : 1); z++) {
      this.along(a, 0.06);
      this.along(b, 0.06);
      fx.strike(a, b, { width: 0.15, wild: 1.8, life: 0.13, grow: 0.02, forks: 1, tint: violet ? "violet" : "blue" });
    }
  }

  /** Each frame: what's to show (null: nothing), and the blade, from `hand` to `tip`. */
  update(dt: number, element: BladeElement | null, hand: TransformNode | null, tip: TransformNode | null) {
    const on = hand && tip ? element : null;
    if (hand && tip) {
      const now = tip.getAbsolutePosition();
      const speed = dt > 0 ? Vector3.Distance(now, this.tip) / dt : 0;
      this.tipSpeed = speed > 60 ? 0 : speed * 0.5 + this.tipSpeed * 0.5;
      this.base.copyFrom(hand.getAbsolutePosition());
      this.tip.copyFrom(tip.getAbsolutePosition());
    }
    if (this.fire || on === "fire") this.fireParts().emitRate = on === "fire" ? BLADE_FIRE_RATE : 0;
    if (this.sparks) this.sparks.emitRate = on === "fire" ? 6 + Math.min(150, this.tipSpeed * 9) : 0; // (swung: a trail of sparks left hanging along its path)
    if (this.frost || on === "ice") this.frostParts().emitRate = on === "ice" ? 12 + Math.min(150, this.tipSpeed * 9) : 0; // (swung: a stream of glitter left hanging along its sweep)
    if (on !== "lightning" && on !== "violet") return;
    this.zapIn -= dt;
    if (this.zapIn <= 0) {
      // (The Violet Shadow's storm's never still: more of them, one after the other.)
      this.zap(on === "violet");
      // (And swung, a stream of them along its path.)
      this.zapIn = (ZAP_LIFE + Math.random() * (on === "violet" ? ZAP_GAP * 0.25 : ZAP_GAP)) * (this.tipSpeed > 5 ? 0.25 : 1);
    }
  }

  dispose() {
    this.fire?.dispose(false); // (their textures are everyone's)
    this.sparks?.dispose(false);
    this.frost?.dispose(false);
  }
}
