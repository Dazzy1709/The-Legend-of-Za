// src/babylon/vehicles/BudPulseFx.ts
// The Budmobile climbing: the Ghost Train's hypnotic rings, in green, beating out from under it in time — each swelling and sinking away
// below as the next comes, a jellyfish's pulse. Pooled; off the rest of the time.

import { Color3, Mesh, MeshBuilder, type Scene, StandardMaterial, Vector3 } from "@babylonjs/core";
import { hypnoRingTexture } from "../combat/StaffSpells";

/** One every this long (s), each lasting this long, how far it sinks (m), and how wide it goes (m across): small at the body, wide below. */
const BEAT = 0.3;
const LIFE = 0.78;
const SINK = 2.5;
const FROM = 1.1;
const TO = 4.4;
const POOL = 4;

export class BudPulseFx {
  private rings: { mesh: Mesh; life: number; at: Vector3 }[] = [];
  private beat = 0;

  constructor(scene: Scene) {
    const material = new StandardMaterial("bud-pulse-mat", scene);
    material.diffuseColor = Color3.Black();
    material.specularColor = Color3.Black();
    material.emissiveColor = new Color3(0.42, 1, 0.42);
    material.opacityTexture = hypnoRingTexture(scene);
    material.disableLighting = true;
    material.disableDepthWrite = true;
    material.backFaceCulling = false;
    material.alphaMode = 1;
    for (let i = 0; i < POOL; i++) {
      const mesh = MeshBuilder.CreatePlane(`bud-pulse-${i}`, { size: 1 }, scene);
      mesh.rotation.x = Math.PI / 2;
      mesh.material = material;
      mesh.isPickable = false;
      mesh.alwaysSelectAsActiveMesh = true;
      mesh.setEnabled(false);
      this.rings.push({ mesh, life: 0, at: new Vector3() });
    }
  }

  /** Each frame: `climbing` while it ascends, `under` the point just beneath the body. */
  update(dt: number, climbing: boolean, under: Vector3) {
    this.beat -= dt;
    if (climbing && this.beat <= 0) {
      this.beat = BEAT;
      const r = this.rings.find((x) => x.life <= 0) ?? this.rings[0];
      r.life = LIFE;
      r.mesh.setEnabled(true);
    }
    if (!climbing) this.beat = Math.min(this.beat, 0);
    for (const r of this.rings) {
      if (r.life <= 0) continue;
      r.life -= dt;
      if (r.life <= 0) {
        r.mesh.setEnabled(false);
        continue;
      }
      const u = 1 - r.life / LIFE;
      // Swelling fast then easing, the way a bell of a jellyfish opens, sinking the while.
      const open = 1 - (1 - u) * (1 - u);
      r.mesh.position.set(under.x, under.y - SINK * u, under.z);
      r.mesh.scaling.setAll(FROM + (TO - FROM) * open);
      r.mesh.visibility = 0.95 * Math.min(1, u / 0.12) * Math.pow(1 - u, 1.3);
    }
  }

  dispose() {
    this.rings.forEach((r) => r.mesh.dispose());
  }
}
