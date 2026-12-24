// src/babylon/vehicles/BudTrailRibbons.ts
// Streaks left behind the Budmobile: ribbons, each from a point on it (given in its own space), following where that point has been,
// turned to the camera, narrowing and fading to their tails. Light, added over the world. Used for its green laser boost, out of the tail's very
// tip, whipping about behind it as it turns; and for BudSlipstream, the air parting round it.

import { Color3, Mesh, type Matrix, type Scene, StandardMaterial, Vector3, VertexData } from "@babylonjs/core";

export interface RibbonLook {
  /** Each one's place on the Budmobile. */
  anchors: Vector3[];
  /** How far back it reaches (s of where it's been), and how wide it is where it leaves (m). */
  seconds: number;
  width: number;
  colour: Color3;
  /** Its brightest (0..1). */
  alpha: number;
}

const SEGMENTS = 14;
const BACK = new Vector3(0, 0, -1);
/** How fast a whip's bends straighten out (per second). */
const WHIP_STRAIGHTEN = 5;

export class BudTrailRibbons {
  private mesh: Mesh;
  private history: { at: Vector3[]; age: number }[] = [];
  private positions: Float32Array;
  private colors: Float32Array;

  constructor(
    private scene: Scene,
    name: string,
    private look: RibbonLook,
  ) {
    const rows = SEGMENTS + 1;
    const vertices = look.anchors.length * rows * 2;
    this.positions = new Float32Array(vertices * 3);
    this.colors = new Float32Array(vertices * 4);
    const indices: number[] = [];
    look.anchors.forEach((_, r) => {
      const base = r * rows * 2;
      for (let i = 0; i < SEGMENTS; i++) {
        const a = base + i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    });
    this.mesh = new Mesh(name, scene);
    const data = new VertexData();
    data.positions = this.positions;
    data.colors = this.colors;
    data.indices = indices;
    data.applyToMesh(this.mesh, true);
    const mat = new StandardMaterial(`${name}-mat`, scene);
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.emissiveColor = Color3.White();
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    mat.alphaMode = 1;
    this.mesh.material = mat;
    this.mesh.hasVertexAlpha = true;
    this.mesh.isPickable = false;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.setEnabled(false);
  }

  /** Each frame: how strong it is now (0: gone), and the Budmobile's body's place in the world. */
  update(dt: number, strength: number, world: Matrix) {
    for (const h of this.history) h.age += dt;
    if (strength <= 0.01) {
      this.history.length = 0;
      this.mesh.setEnabled(false);
      return;
    }
    this.history.unshift({ at: this.look.anchors.map((a) => Vector3.TransformCoordinates(a, world)), age: 0 });
    while (this.history.length > 2 && this.history[this.history.length - 2].age > this.look.seconds) this.history.pop();
    if (this.history.length < 2) return;
    this.mesh.setEnabled(true);
    const camera = this.scene.activeCamera?.globalPosition ?? Vector3.Zero();
    const { anchors, seconds, width, colour, alpha } = this.look;
    let v = 0;
    let c = 0;
    const p = new Vector3();
    const next = new Vector3();
    const sample = (r: number, age: number, out: Vector3) => {
      const h = this.history;
      for (let i = 0; i + 1 < h.length; i++) {
        if (age <= h[i + 1].age) {
          Vector3.LerpToRef(h[i].at[r], h[i + 1].at[r], (age - h[i].age) / Math.max(1e-4, h[i + 1].age - h[i].age), out);
          return;
        }
      }
      out.copyFrom(h[h.length - 1].at[r]);
    };
    for (let r = 0; r < anchors.length; r++) {
      for (let i = 0; i <= SEGMENTS; i++) {
        const u = i / SEGMENTS;
        sample(r, u * seconds, p);
        sample(r, Math.min(seconds, u * seconds + 0.02), next);
        const across = Vector3.Cross(next.subtract(p), camera.subtract(p));
        if (across.lengthSquared() < 1e-8) across.set(0, 1, 0);
        across.normalize();
        const half = (width / 2) * (1 - u * 0.85);
        const a = alpha * strength * (1 - u) * (1 - u);
        for (const sign of [-1, 1]) {
          this.positions[v++] = p.x + across.x * half * sign;
          this.positions[v++] = p.y + across.y * half * sign;
          this.positions[v++] = p.z + across.z * half * sign;
          this.colors[c++] = colour.r;
          this.colors[c++] = colour.g;
          this.colors[c++] = colour.b;
          this.colors[c++] = a;
        }
      }
    }
    this.mesh.updateVerticesData("position", this.positions);
    this.mesh.updateVerticesData("color", this.colors);
  }

  private nodes: Vector3[] = [];

  /**
   * Each frame, as a whip instead (one anchor): straight out of the tip along the body's own line, each point after that dragged after the one before it through
   * the air and only slowly swinging back in line — so it runs straight in steady flight, and bends away as it turns, climbs or dives. `length` m long.
   */
  whip(dt: number, strength: number, world: Matrix, length: number) {
    if (strength <= 0.01) {
      this.nodes.length = 0;
      this.mesh.setEnabled(false);
      return;
    }
    this.mesh.setEnabled(true);
    const camera = this.scene.activeCamera?.globalPosition ?? Vector3.Zero();
    const back = Vector3.TransformNormal(BACK, world).normalize();
    const start = Vector3.TransformCoordinates(this.look.anchors[0], world);
    const seg = length / SEGMENTS;
    if (!this.nodes.length) for (let i = 0; i <= SEGMENTS; i++) this.nodes.push(start.add(back.scale(seg * i)));
    const n = this.nodes;
    n[0].copyFrom(start);
    n[0].addToRef(back.scale(seg), n[1]);
    const dir = back.clone();
    const was = new Vector3();
    // (Back toward the line slowly, frame-rate alike.)
    const straighten = 1 - Math.exp(-dt * WHIP_STRAIGHTEN);
    for (let i = 2; i <= SEGMENTS; i++) {
      n[i].subtractToRef(n[i - 1], was);
      if (was.lengthSquared() < 1e-6) was.copyFrom(dir);
      was.normalize();
      Vector3.LerpToRef(was, dir, straighten, was);
      was.normalize();
      n[i - 1].addToRef(was.scale(seg), n[i]);
      dir.copyFrom(was);
    }
    const { width, colour, alpha } = this.look;
    let v = 0;
    let c = 0;
    for (let i = 0; i <= SEGMENTS; i++) {
      const u = i / SEGMENTS;
      const p = n[i];
      const to = n[Math.min(SEGMENTS, i + 1)].subtract(n[Math.max(0, i === SEGMENTS ? i - 1 : i)]);
      const across = Vector3.Cross(to, camera.subtract(p));
      if (across.lengthSquared() < 1e-8) across.set(0, 1, 0);
      across.normalize();
      // (Fine as the bud's tip where it leaves, swelling a little way out, then narrowing away.)
      const half = (width / 2) * Math.min(1, 0.22 + u * 7) * (1 - u * 0.85);
      const a = alpha * strength * (1 - u) * (1 - u);
      for (const sign of [-1, 1]) {
        this.positions[v++] = p.x + across.x * half * sign;
        this.positions[v++] = p.y + across.y * half * sign;
        this.positions[v++] = p.z + across.z * half * sign;
        this.colors[c++] = colour.r;
        this.colors[c++] = colour.g;
        this.colors[c++] = colour.b;
        this.colors[c++] = a;
      }
    }
    this.mesh.updateVerticesData("position", this.positions);
    this.mesh.updateVerticesData("color", this.colors);
  }

  dispose() {
    this.mesh.dispose(false, true);
  }
}

/** How far behind the tail the air runs on (m at rest; more as it picks up speed), in how many points. */
const WAKE_POINTS = 9;

/**
 * The air parting round the Budmobile (a slipstream): thin streams starting at its nose, curving out along its sides close over its hull, closing in behind it and
 * running on behind the tail, dragged about as it turns. Along each the light flows backward, so it's seen to be air moving past.
 */
export class BudSlipstream {
  private mesh: Mesh;
  private positions: Float32Array;
  private colors: Float32Array;
  private wakes: Vector3[][];
  private time = 0;

  constructor(
    private scene: Scene,
    name: string,
    /** Each stream's way over the hull, nose to tail, in the body's own space. */
    private streams: Vector3[][],
    private width: number,
    private colour: Color3,
    private alpha: number,
  ) {
    const rowsOf = (s: Vector3[]) => s.length + WAKE_POINTS;
    const vertices = streams.reduce((sum, s) => sum + rowsOf(s) * 2, 0);
    this.positions = new Float32Array(vertices * 3);
    this.colors = new Float32Array(vertices * 4);
    const indices: number[] = [];
    let base = 0;
    for (const s of streams) {
      for (let i = 0; i < rowsOf(s) - 1; i++) {
        const a = base + i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      base += rowsOf(s) * 2;
    }
    this.wakes = streams.map(() => []);
    this.mesh = new Mesh(name, scene);
    const data = new VertexData();
    data.positions = this.positions;
    data.colors = this.colors;
    data.indices = indices;
    data.applyToMesh(this.mesh, true);
    const mat = new StandardMaterial(`${name}-mat`, scene);
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.emissiveColor = Color3.White();
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    mat.alphaMode = 1;
    this.mesh.material = mat;
    this.mesh.hasVertexAlpha = true;
    this.mesh.isPickable = false;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.setEnabled(false);
  }

  /** Each frame: how strong it is (0: gone), the body's place, how fast it's going (m/s). */
  update(dt: number, strength: number, world: Matrix, speed: number) {
    if (strength <= 0.01) {
      for (const w of this.wakes) w.length = 0;
      this.mesh.setEnabled(false);
      return;
    }
    this.mesh.setEnabled(true);
    this.time += dt;
    const camera = this.scene.activeCamera?.globalPosition ?? Vector3.Zero();
    const back = Vector3.TransformNormal(BACK, world).normalize();
    const seg = 0.28 + speed * 0.022;
    const straighten = 1 - Math.exp(-dt * WHIP_STRAIGHTEN);
    const was = new Vector3();
    const dir = new Vector3();
    let v = 0;
    let c = 0;
    this.streams.forEach((stream, si) => {
      const points: Vector3[] = stream.map((p) => Vector3.TransformCoordinates(p, world));
      const last = points[points.length - 1];
      const wake = this.wakes[si];
      points[points.length - 1].subtractToRef(points[points.length - 2], dir);
      dir.normalize();
      Vector3.LerpToRef(dir, back, 0.5, dir);
      dir.normalize();
      if (!wake.length) for (let i = 1; i <= WAKE_POINTS; i++) wake.push(last.add(dir.scale(seg * i)));
      let from = last;
      for (const q of wake) {
        q.subtractToRef(from, was);
        if (was.lengthSquared() < 1e-6) was.copyFrom(dir);
        was.normalize();
        Vector3.LerpToRef(was, dir, straighten, was);
        was.normalize();
        from.addToRef(was.scale(seg), q);
        dir.copyFrom(was);
        from = q;
      }
      const all = [...points, ...wake];
      const rows = all.length;
      for (let i = 0; i < rows; i++) {
        const u = i / (rows - 1);
        const p = all[i];
        const to = all[Math.min(rows - 1, i + 1)].subtract(all[Math.max(0, i - 1)]);
        const across = Vector3.Cross(to, camera.subtract(p));
        if (across.lengthSquared() < 1e-8) across.set(0, 1, 0);
        across.normalize();
        // Faint off the nose, strongest along the sides, gone at its end; and the light running back along it in pulses.
        const envelope = Math.min(1, u * 5) * (1 - u) ** 1.2 * 1.5;
        const flow = 0.62 + 0.38 * Math.sin(u * 15 - this.time * 16 + si * 1.9);
        const half = (this.width / 2) * (0.5 + Math.sin(Math.PI * u) * 0.6);
        const a = this.alpha * strength * envelope * flow;
        for (const sign of [-1, 1]) {
          this.positions[v++] = p.x + across.x * half * sign;
          this.positions[v++] = p.y + across.y * half * sign;
          this.positions[v++] = p.z + across.z * half * sign;
          this.colors[c++] = this.colour.r;
          this.colors[c++] = this.colour.g;
          this.colors[c++] = this.colour.b;
          this.colors[c++] = a;
        }
      }
    });
    this.mesh.updateVerticesData("position", this.positions);
    this.mesh.updateVerticesData("color", this.colors);
  }

  dispose() {
    this.mesh.dispose(false, true);
  }
}
