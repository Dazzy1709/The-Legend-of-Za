// src/babylon/player/LightningHits.ts
// The thunder weapons' lightning (their Thunderclap and Violet Storm — see PlayerController.weaponAbility): every blow cracks on the foe
// in a star of short bolts; the combo's last blow brings lightning down on the ground round him, bolts raking out over it. Blue — the
// Violet Shadow's violet. (All of it drawn by BoltFx, as the lightning magic's is.)

import { type Scene, Vector3 } from "@babylonjs/core";
import { BoltFx, type BoltTint } from "../combat/BoltFx";

export class LightningHits {
  private fx: BoltFx;
  private tint: BoltTint;

  constructor(scene: Scene, violet = false) {
    this.fx = BoltFx.of(scene);
    this.tint = violet ? "violet" : "blue";
  }

  /** Its shaders compiled now (made as the blade's taken in hand) — not on the first blow, which hitched. */
  warm() {
    this.fx.warm();
  }

  /** A blow landing at `at` (the foe's chest): spikes cracking out of it, and a bolt run down through him into the ground. */
  hit(at: Vector3) {
    this.fx.star(at, 1.5, 8, this.tint, 1.1, 0.26);
    this.fx.flash(at, 1.5);
    this.fx.sparks(10, at, 5);
    const foot = new Vector3(at.x + (Math.random() - 0.5) * 0.7, at.y - 1.15, at.z + (Math.random() - 0.5) * 0.7);
    this.fx.strike(at, foot, { width: 0.32, wild: 1.5, life: 0.24, forks: 1, tint: this.tint });
    this.fx.crawl(foot, 1.3, 3, 0.35, this.tint);
  }

  /** The combo's last blow, round `at` (his feet): lightning down out of the sky, and bolts raking out over the ground to `radius`. */
  shock(at: Vector3, radius: number) {
    this.fx.blast(at, radius * 0.7, this.tint, 3);
    this.fx.crawl(at, radius, 9, 0.6, this.tint);
  }

  /** A slash: a few bolts leaping off the blade along the way it's going, at `at`. */
  slash(at: Vector3, along: Vector3, length: number) {
    for (let k = 0; k < 5; k++) {
      const dir = along.add(new Vector3((Math.random() - 0.5) * 0.9, (Math.random() - 0.4) * 0.8, (Math.random() - 0.5) * 0.9)).normalize();
      this.fx.strike(at, at.add(dir.scaleInPlace(length * (0.45 + Math.random() * 0.55))), { width: 0.26, life: 0.2, forks: 1, tint: this.tint });
    }
    this.fx.flash(at, 1);
  }
}
