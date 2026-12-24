// src/babylon/player/RollWindFx.ts
// The roll's rush of air (as games and cartoons draw speed): a short, smooth trail of wind left behind him — a few soft ribbons streaming
// off his body, turned to the camera, fading away toward their tails. Barely there, and gone a moment after he's up. Made the first time
// he rolls.

import { Color3, Mesh, type Scene, StandardMaterial, Vector3, VertexData } from "@babylonjs/core";

/** How long the trail is (s of where he's been), and its segments. */
const TRAIL_SECONDS = 0.1; // (shorter since 2026-11-27)
const SEGMENTS = 12;
/** Each ribbon: off to his side (m), how high (m), and how wide it is at its broadest (m). */
const RIBBONS: [side: number, height: number, width: number][] = [
  // (Thinner since 2026-11-27 — was 0.11 / 0.08.)
  [-0.34, 0.42, 0.06],
  [0.34, 0.5, 0.06],
  [-0.22, 1.02, 0.045],
  [0.26, 0.92, 0.045],
];
/** How strong it is at its strongest. */
const STRENGTH = 0.11; // (0.16 till 2026-11-27: subtler)
const FADE_IN = 12;
const FADE_OUT = 40; // (16 till 2026-11-27, 26 till 2026-11-28: it ends quicker)

export class RollWindFx {
  private mesh: Mesh;
  private history: { x: number; y: number; z: number; age: number }[] = [];
  private strength = 0;
  private side = new Vector3(1, 0, 0);
  private positions: Float32Array;
  private colors: Float32Array;

  constructor(private scene: Scene) {
    const rows = SEGMENTS + 1;
    const vertices = RIBBONS.length * rows * 2;
    this.positions = new Float32Array(vertices * 3);
    this.colors = new Float32Array(vertices * 4);
    const indices: number[] = [];
    RIBBONS.forEach((_, r) => {
      const base = r * rows * 2;
      for (let i = 0; i < SEGMENTS; i++) {
        const a = base + i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    });
    this.mesh = new Mesh("roll-wind", scene);
    const data = new VertexData();
    data.positions = this.positions;
    data.colors = this.colors;
    data.indices = indices;
    data.applyToMesh(this.mesh, true);
    const mat = new StandardMaterial("roll-wind-mat", scene);
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.emissiveColor = new Color3(0.9, 0.96, 1);
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    this.mesh.material = mat;
    this.mesh.hasVertexAlpha = true;
    this.mesh.isPickable = false;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.setEnabled(false);
  }

  /** Each frame: `on` while he's rolling, `at` his feet, `velocity` the way he's going. */
  update(dt: number, on: boolean, at: Vector3, velocity: Vector3) {
    const speed = Math.hypot(velocity.x, velocity.z);
    if (on && speed > 1) this.side.set(velocity.z / speed, 0, -velocity.x / speed);
    this.strength += ((on ? 1 : 0) - this.strength) * (1 - Math.exp(-(on ? FADE_IN : FADE_OUT) * dt));
    if (!on && this.strength < 0.01) {
      this.history.length = 0;
      this.mesh.setEnabled(false);
      return;
    }
    for (const h of this.history) h.age += dt;
    this.history.unshift({ x: at.x, y: at.y, z: at.z, age: 0 });
    while (this.history.length > 2 && this.history[this.history.length - 2].age > TRAIL_SECONDS) this.history.pop();
    this.mesh.setEnabled(true);
    this.build();
  }

  /** Where he was `age` seconds ago, along the history. */
  private sample(age: number, out: Vector3) {
    const h = this.history;
    for (let i = 0; i + 1 < h.length; i++) {
      if (age <= h[i + 1].age) {
        const k = (age - h[i].age) / Math.max(1e-4, h[i + 1].age - h[i].age);
        out.set(h[i].x + (h[i + 1].x - h[i].x) * k, h[i].y + (h[i + 1].y - h[i].y) * k, h[i].z + (h[i + 1].z - h[i].z) * k);
        return;
      }
    }
    const last = h[h.length - 1];
    out.set(last.x, last.y, last.z);
  }

  private build() {
    const camera = this.scene.activeCamera?.globalPosition ?? Vector3.Zero();
    const p = new Vector3();
    const next = new Vector3();
    let v = 0;
    let c = 0;
    for (const [sideOff, height, width] of RIBBONS) {
      for (let i = 0; i <= SEGMENTS; i++) {
        const u = i / SEGMENTS; // (0 at his body, 1 at the tail)
        this.sample(u * TRAIL_SECONDS, p);
        this.sample(Math.min(TRAIL_SECONDS, u * TRAIL_SECONDS + 0.02), next);
        p.addInPlace(this.side.scale(sideOff));
        p.y += height;
        next.addInPlace(this.side.scale(sideOff));
        next.y += height;
        // (Across the way it runs, turned to the camera: straight behind him it still reads, as lines running in to him.)
        const along = next.subtract(p);
        const across = Vector3.Cross(along, camera.subtract(p));
        if (across.lengthSquared() < 1e-6) across.set(0, 1, 0);
        across.normalize();
        // Narrow where it leaves him, broadest a third along, drawn out to nothing at its tail.
        const shape = Math.sin(Math.PI * Math.pow(u, 0.7));
        const half = (width / 2) * (0.25 + 0.75 * shape);
        const alpha = STRENGTH * this.strength * shape;
        for (const sign of [-1, 1]) {
          this.positions[v++] = p.x + across.x * half * sign;
          this.positions[v++] = p.y + across.y * half * sign;
          this.positions[v++] = p.z + across.z * half * sign;
          this.colors[c++] = 1;
          this.colors[c++] = 1;
          this.colors[c++] = 1;
          this.colors[c++] = alpha;
        }
      }
    }
    this.mesh.updateVerticesData("position", this.positions);
    this.mesh.updateVerticesData("color", this.colors);
  }

  dispose() {
    this.mesh.dispose(false, true);
  }
}
