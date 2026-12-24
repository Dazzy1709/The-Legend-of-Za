// src/babylon/combat/BoltFx.ts
// The look of all his lightning — the lightning magic, the thunder weapons, the thunder staff (the user's two references, 2026-12-23:
// how it moves from the one, its blue from the other). A bolt shoots from where it's let go to what it strikes in a blink, then holds
// there, writhing — its two ends fixed, everything between thrown about anew many times a second — with thin forks splitting off it,
// and thins away. Where it strikes: a star of spikes, long arcs raking out, a net of cracks lit on the ground with little bolts crawling
// over it, and sparks. White-hot down its middle, blue about it. One of these a scene: every bolt there is, one mesh, one draw — ribbons
// turned to the camera. Only the look; the damage is dealt by whoever sets it off.

import { Mesh, ParticleSystem, type Scene, type StandardMaterial, MeshBuilder, Vector3, VertexBuffer, VertexData } from "@babylonjs/core";
import { QUALITY } from "../core/Quality";
import { sampleGroundHeight } from "../world/TerrainBuilder";
import { ask, canvas, CrumblePlugin, drape, feed, type Queued, queued } from "./fxKit";
import { heat, light, sizes, sparkTexture } from "./FireFx";

/** Blue — or the Violet Shadow's violet. */
export type BoltTint = "blue" | "violet";

/** Points all the bolts there are can have between them. */
const POINTS = Math.round(2600 * (0.4 + 0.6 * QUALITY.particleScale));
/** How often a bolt's thrown into a new shape (s). */
const WRITHE = 0.045;
const WEBS = 7;

interface Bolt {
  from: Vector3;
  to: Vector3;
  width: number;
  /** How far it strays off its line (m, at its middle). */
  wild: number;
  /** Points along it, less one: a power of two. */
  n: number;
  /** Each point's place off the line: across it, and up from it. */
  off: Float32Array;
  t: number;
  /** It reaches its end by this (s), and is gone by `life`. */
  grow: number;
  life: number;
  /** Its tail let go too: a dart of lightning flying, not a line held. */
  flies: boolean;
  /** Drawn out to a point at its end (a fork, a spike) rather than striking something with it. */
  pointed: boolean;
  /** Along the ground, over its rises. */
  crawls: boolean;
  tint: BoltTint;
  next: number;
}

export interface BoltLook {
  width?: number;
  /** × how far a bolt strays. */
  wild?: number;
  life?: number;
  grow?: number;
  forks?: number;
  tint?: BoltTint;
}

const scenes = new WeakMap<Scene, BoltFx>();

export class BoltFx {
  /** This scene's own (made the first time it's asked for). */
  static of(scene: Scene): BoltFx {
    let fx = scenes.get(scene);
    if (!fx) scenes.set(scene, (fx = new BoltFx(scene)));
    return fx;
  }

  private bolts: Bolt[] = [];
  private spare: Bolt[] = [];
  private mesh: Mesh;
  private mat: StandardMaterial;
  private pos = new Float32Array(POINTS * 6);
  private uv = new Float32Array(POINTS * 4);
  private col = new Float32Array(POINTS * 8).fill(1);
  private sparkFx: Queued;
  private flashes: Queued;
  private webs: { mesh: Mesh; t: number; life: number }[] = [];
  private webMats: Record<BoltTint, StandardMaterial>;
  private a = new Vector3();
  private b = new Vector3();

  private constructor(private scene: Scene) {
    this.mat = light(scene, "bolt-fx-mat", boltTexture(scene));
    const mesh = new Mesh("bolt-fx", scene);
    const idx: number[] = [];
    // (Every point joined to the next; where one bolt ends and the next begins, nothing's drawn: see draw.)
    for (let i = 0; i < POINTS - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    const data = new VertexData();
    data.positions = this.pos;
    data.uvs = this.uv;
    data.colors = this.col;
    data.normals = new Float32Array(POINTS * 6).map((_, i) => (i % 3 === 1 ? 1 : 0)); // (unlit — but the material wants them)
    data.indices = idx;
    data.applyToMesh(mesh, true);
    mesh.hasVertexAlpha = true;
    mesh.material = this.mat;
    // (Only part of it's ever drawn: then it's asked for its part's own bounds, and has none unless given.)
    mesh.subMeshes[0].setBoundingInfo(mesh.getBoundingInfo());
    this.mesh = this.quiet(mesh);

    const sparks = new ParticleSystem("bolt-sparks", Math.round(420 * QUALITY.particleScale), scene);
    sparks.particleTexture = sparkTexture(scene, "bolt-spark-tex", "150,190,255", "60,110,255");
    sparks.billboardMode = ParticleSystem.BILLBOARDMODE_STRETCHED;
    sizes(sparks, 0.07, 0.16, [
      [0, 1],
      [0.6, 0.7],
      [1, 0],
    ]);
    heat(sparks, [
      [0, 1.3, 1.4, 1.6, 1],
      [0.35, 0.65, 0.85, 1.5, 1],
      [1, 0.15, 0.3, 1.1, 0.5],
    ]);
    sparks.minLifeTime = 0.25;
    sparks.maxLifeTime = 0.75;
    sparks.gravity = new Vector3(0, -9, 0);
    sparks.blendMode = ParticleSystem.BLENDMODE_ADD;
    this.sparkFx = queued(sparks, 1);

    const flashes = new ParticleSystem("bolt-flashes", 40, scene);
    flashes.particleTexture = flashTexture(scene);
    sizes(flashes, 0.9, 1.1, [
      [0, 0.6],
      [0.2, 1],
      [1, 0.75],
    ]);
    heat(flashes, [
      [0, 0.8, 0.9, 1.2, 0.9],
      [0.3, 0.45, 0.6, 1.2, 0.6],
      [1, 0.1, 0.2, 0.9, 0],
    ]);
    flashes.minLifeTime = 0.09;
    flashes.maxLifeTime = 0.2;
    flashes.blendMode = ParticleSystem.BLENDMODE_ADD;
    this.flashes = queued(flashes, 0);

    this.webMats = { blue: light(scene, "bolt-web-mat", webTexture(scene, "blue")), violet: light(scene, "bolt-web-violet-mat", webTexture(scene, "violet")) };
    for (const m of Object.values(this.webMats)) new CrumblePlugin(m, true);

    const tick = scene.onBeforeRenderObservable.add(() => this.update(Math.min(0.05, scene.getEngine().getDeltaTime() / 1000) * (scene.animationTimeScale ?? 1)));
    scene.onDisposeObservable.addOnce(() => {
      scene.onBeforeRenderObservable.remove(tick);
      scenes.delete(scene);
    });
  }

  // ---------- What the lightning attacks use ----------

  /** A bolt from `from`, striking `to`: there by `grow` s, writhing between the two till it thins away by `life`. */
  strike(from: Vector3, to: Vector3, look: BoltLook = {}) {
    const { width = 0.4, wild = 1, life = 0.3, grow = 0.05, forks = 2, tint = "blue" } = look;
    const length = Vector3.Distance(from, to);
    if (length < 0.05) return;
    this.add(from, to, width, Math.min(1.5, 0.05 + length * 0.09) * wild, length, life, grow, tint, {});
    for (let i = 0; i < forks; i++) {
      // (Off it somewhere along, out at a slant and on the way it was going, a fifth to two fifths as long.)
      const k = 0.12 + Math.random() * 0.65;
      const at = Vector3.Lerp(from, to, k);
      const way = to
        .subtract(from)
        .scaleInPlace(0.75 / length)
        .addInPlaceFromFloats((Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 1.1, (Math.random() - 0.5) * 1.5)
        .normalize();
      const far = length * (0.16 + Math.random() * 0.24);
      this.add(at, at.add(way.scaleInPlace(far)), width * 0.45, far * 0.13, far, life * (0.5 + Math.random() * 0.4), grow + 0.04, tint, { pointed: true });
    }
  }

  /** Spikes of lightning shot out of `at` every way (`up`: 0 flat along the ground … 1 all round), out to about `reach` m. */
  star(at: Vector3, reach: number, count = 9, tint: BoltTint = "blue", up = 0.6, width = 0.26) {
    const off = Math.random() * 6;
    for (let i = 0; i < count; i++) {
      const a = off + ((i + Math.random() * 0.7) / count) * Math.PI * 2;
      const rise = 0.06 + Math.random() * up;
      const far = reach * (0.45 + Math.random() * 0.6);
      const to = new Vector3(at.x + Math.cos(a) * Math.cos(rise) * far, at.y + Math.sin(rise) * far, at.z + Math.sin(a) * Math.cos(rise) * far);
      this.add(at, to, width * (0.7 + Math.random() * 0.6), far * 0.08, far, 0.16 + Math.random() * 0.14, 0.07, tint, { flies: true, pointed: true });
    }
  }

  /** Little bolts crawling over the ground round `at`, out to `radius` m, for `life` s. */
  crawl(at: Vector3, radius: number, count = 5, life = 0.5, tint: BoltTint = "blue") {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = radius * (0.1 + Math.random() * 0.4);
      const b = a + (Math.random() - 0.5) * 1.6;
      const far = radius * (0.35 + Math.random() * 0.45);
      const from = new Vector3(at.x + Math.cos(a) * r, at.y, at.z + Math.sin(a) * r);
      const to = new Vector3(from.x + Math.cos(b) * far, at.y, from.z + Math.sin(b) * far);
      this.add(from, to, 0.17, far * 0.16, far, life * (0.5 + Math.random() * 0.5), 0.09, tint, { crawls: true, pointed: true });
    }
  }

  /** The net of cracks lit on the ground round `at`, `radius` m, broken up and gone by `life` s. */
  web(at: Vector3, radius: number, life = 0.9, tint: BoltTint = "blue") {
    let w = this.webs.find((k) => k.t >= k.life);
    if (!w && this.webs.length < WEBS) this.webs.push((w = this.makeWeb(this.webs.length)));
    w ??= this.webs.reduce((a, b) => (b.life - b.t < a.life - a.t ? b : a));
    w.mesh.material = this.webMats[tint];
    drape(w.mesh, at, radius, 0.13);
    w.t = 0;
    w.life = life;
    w.mesh.visibility = 0.02;
    w.mesh.setEnabled(true);
  }

  /** Sparks thrown out of `at`. */
  sparks(count: number, at: Vector3, speed = 5) {
    const spot = at.clone();
    ask(this.sparkFx, count, (out) => out.copyFrom(spot).addInPlaceFromFloats((Math.random() - 0.5) * 0.3, Math.random() * 0.2, (Math.random() - 0.5) * 0.3), speed);
  }

  /** A blink of light, `size` m across. */
  flash(at: Vector3, size: number) {
    const spot = at.clone();
    // (One's enough on any machine: asked for so it's never rounded away.)
    ask(this.flashes, 1 / QUALITY.particleScale, (out) => out.copyFrom(spot), 0, size);
  }

  /** What a bolt does where it strikes the ground at `at`: spikes, cracks lit round it, sparks — `radius` m of it. */
  hitGround(at: Vector3, radius: number, tint: BoltTint = "blue") {
    const spot = new Vector3(at.x, sampleGroundHeight(at.x, at.z, at.y) + 0.12, at.z);
    this.star(spot, radius * 1.05, 5 + Math.round(radius * 2), tint, 0.9, 0.16 + radius * 0.05);
    this.web(spot, radius * 1.25, 0.6 + radius * 0.12, tint);
    this.crawl(spot, radius * 1.3, 2 + Math.round(radius), 0.35 + radius * 0.06, tint);
    this.sparks(8 + radius * 6, spot, 4 + radius * 1.4);
    this.flash(spot.addInPlaceFromFloats(0, 0.3, 0), radius * 1.9);
  }

  /** The great one: bolts down out of the sky onto `at`, long rays of lightning raking out of it all round, `radius` m. */
  blast(at: Vector3, radius: number, tint: BoltTint = "blue", sky = 2) {
    const ground = sampleGroundHeight(at.x, at.z, at.y);
    for (let i = 0; i < sky; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = i ? radius * 0.35 : 0;
      const x = at.x + Math.cos(a) * r;
      const z = at.z + Math.sin(a) * r;
      this.strike(new Vector3(x + (Math.random() - 0.5) * 3, ground + 11, z + (Math.random() - 0.5) * 3), new Vector3(x, ground, z), { width: i ? 0.5 : 0.8, life: 0.32 + Math.random() * 0.12, tint, forks: 3 });
    }
    this.hitGround(at, radius, tint);
    this.star(new Vector3(at.x, ground + 0.7, at.z), radius * 1.5, 12, tint, 1.1, 0.42);
  }

  /** Electricity running through a body at `at` (its feet), `size` × a man's: a short arc jumping between two points on it. */
  crackle(at: Vector3, size = 1, tint: BoltTint = "blue") {
    const spot = (low: number) => {
      const a = Math.random() * Math.PI * 2;
      const r = (0.2 + Math.random() * 0.25) * size;
      return new Vector3(at.x + Math.sin(a) * r, at.y + (low + Math.random() * 0.8) * size, at.z + Math.cos(a) * r);
    };
    this.strike(spot(0.15), spot(0.9), { width: 0.16, wild: 2, life: 0.13, grow: 0.02, forks: 1, tint });
  }

  /** Its shaders ready before they're first needed (while the world loads). */
  warm() {
    this.mat.forceCompilation(this.mesh);
    if (!this.webs.length) this.webs.push(this.makeWeb(0));
    for (const m of Object.values(this.webMats)) m.forceCompilation(this.webs[0].mesh);
    this.sparkFx.ps.isReady();
    this.flashes.ps.isReady();
  }

  /** Everything of it put away at once. */
  clear() {
    this.spare.push(...this.bolts.splice(0));
    this.mesh.setEnabled(false);
    for (const w of this.webs) {
      w.t = w.life;
      w.mesh.setEnabled(false);
    }
    this.sparkFx.queue.length = this.flashes.queue.length = 0;
  }

  // ---------- Each frame ----------

  private update(dt: number) {
    feed(this.sparkFx);
    feed(this.flashes);
    for (const w of this.webs) {
      if (w.t >= w.life) continue;
      w.t += dt;
      const k = Math.max(0, 1 - w.t / w.life);
      // (Crackling: its light jumps, more broken up each time.)
      w.mesh.visibility = Math.min(0.999, w.t / 0.05, k * (0.75 + 0.5 * Math.random())) || 0.001;
      if (w.t >= w.life) w.mesh.setEnabled(false);
    }
    if (!this.bolts.length) return;
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.t += dt;
      if (b.t >= b.life) {
        this.spare.push(b);
        this.bolts[i] = this.bolts[this.bolts.length - 1];
        this.bolts.pop();
        continue;
      }
      b.next -= dt;
      if (b.next <= 0) {
        b.next = WRITHE * (0.7 + Math.random() * 0.6);
        this.writhe(b, 0.55);
      }
    }
    if (this.bolts.length) this.draw();
    else this.mesh.setEnabled(false);
  }

  /** A new shape for `b`, `keep` of its last one still in it: each half of it kinked off its line, each half of those again, sharper and smaller. */
  private writhe(b: Bolt, keep: number) {
    const { n, off } = b;
    const fresh = this.fresh;
    fresh[0] = fresh[1] = fresh[n * 2] = fresh[n * 2 + 1] = 0;
    let by = b.wild;
    for (let step = n / 2; step >= 1; step /= 2) {
      for (let m = step; m < n; m += step * 2)
        for (let c = 0; c < 2; c++) fresh[m * 2 + c] = (fresh[(m - step) * 2 + c] + fresh[(m + step) * 2 + c]) / 2 + (Math.random() - 0.5) * 2 * by;
      by *= 0.56;
    }
    for (let k = 0; k <= n * 2 + 1; k++) off[k] = off[k] * keep + fresh[k] * (1 - keep * 0.55);
  }
  private fresh = new Float32Array(33 * 2);

  /** Every bolt as it stands, into the one mesh: a ribbon each, turned to the camera. */
  private draw() {
    const eye = this.scene.activeCamera!.globalPosition;
    const { pos, uv, col, a, b: nextAt } = this;
    let v = 0;
    const put = (x: number, y: number, z: number, u: number, row: number, alpha: number) => {
      pos[v * 3] = x;
      pos[v * 3 + 1] = y;
      pos[v * 3 + 2] = z;
      uv[v * 2] = u;
      uv[v * 2 + 1] = row;
      col[v * 4 + 3] = alpha;
      v++;
    };
    for (const b of this.bolts) {
      if (v / 2 + b.n + 3 > POINTS) break;
      const line = this.line.copyFrom(b.to).subtractInPlace(b.from);
      const len = line.length();
      line.scaleInPlace(1 / len);
      // Across it: level; and up from it.
      let sx = -line.z;
      let sz = line.x;
      const flat = Math.hypot(sx, sz);
      if (flat < 0.05) {
        sx = 1;
        sz = 0;
      } else {
        sx /= flat;
        sz /= flat;
      }
      const ux = -line.y * sz;
      const uy = line.x * sz - line.z * sx;
      const uz = line.y * sx;
      const k = b.t / b.life;
      const head = Math.min(1, b.t / b.grow);
      const tail = b.flies ? Math.max(0, (k - 0.25) / 0.75) ** 1.3 : 0;
      // (Full while it holds, flickering; then thinning away.)
      const dying = Math.max(0, (k - 0.5) / 0.5);
      const alpha = (0.8 + Math.random() * 0.2) * (1 - dying * dying);
      const wide = b.width * 0.5 * (1 - 0.65 * dying);
      const row = b.tint === "violet" ? 0.75 : 0.25;
      const place = (i: number, out: Vector3) => {
        const t = tail + (head - tail) * (i / b.n);
        const c = b.off[i * 2];
        const u = b.off[i * 2 + 1];
        out.set(b.from.x + line.x * len * t + sx * c + ux * u, b.from.y + line.y * len * t + uy * u, b.from.z + line.z * len * t + sz * c + uz * u);
        if (b.crawls) out.y = sampleGroundHeight(out.x, out.z, b.from.y) + 0.12 + Math.abs(u) * 0.5;
      };
      place(0, a);
      let px = 0;
      let py = 0;
      let pz = 0;
      for (let i = 0; i <= b.n; i++) {
        if (i < b.n) place(i + 1, nextAt);
        // Side on to the camera, by the way it's going here (at a corner, between the two ways).
        const dx = i < b.n ? nextAt.x - a.x : px;
        const dy = i < b.n ? nextAt.y - a.y : py;
        const dz = i < b.n ? nextAt.z - a.z : pz;
        const mx = dx + px;
        const my = dy + py;
        const mz = dz + pz;
        const ex = eye.x - a.x;
        const ey = eye.y - a.y;
        const ez = eye.z - a.z;
        let ox = my * ez - mz * ey;
        let oy = mz * ex - mx * ez;
        let oz = mx * ey - my * ex;
        const o = Math.hypot(ox, oy, oz) || 1;
        const t = i / b.n;
        const w = (wide * Math.min(1, 0.45 + t * 5) * (b.pointed ? 1 - t * 0.85 : 1)) / o;
        ox *= w;
        oy *= w;
        oz *= w;
        // (Its first and last points twice over, the outer ones unseen: that's what parts one bolt from the next.)
        if (i === 0) {
          put(a.x, a.y, a.z, 0, row, 0);
          put(a.x, a.y, a.z, 1, row, 0);
        }
        put(a.x - ox, a.y - oy, a.z - oz, 0, row, alpha);
        put(a.x + ox, a.y + oy, a.z + oz, 1, row, alpha);
        if (i === b.n) {
          put(a.x, a.y, a.z, 0, row, 0);
          put(a.x, a.y, a.z, 1, row, 0);
        }
        px = dx;
        py = dy;
        pz = dz;
        a.copyFrom(nextAt);
      }
    }
    this.mesh.updateVerticesData(VertexBuffer.PositionKind, pos);
    this.mesh.updateVerticesData(VertexBuffer.UVKind, uv);
    this.mesh.updateVerticesData(VertexBuffer.ColorKind, col);
    this.mesh.subMeshes[0].indexCount = Math.max(0, v / 2 - 1) * 6;
    this.mesh.setEnabled(v > 0);
  }
  private line = new Vector3();

  // ---------- Pieces ----------

  private add(from: Vector3, to: Vector3, width: number, wild: number, length: number, life: number, grow: number, tint: BoltTint, how: { flies?: boolean; pointed?: boolean; crawls?: boolean }) {
    const b: Bolt = this.spare.pop() ?? {
      from: new Vector3(),
      to: new Vector3(),
      off: new Float32Array(33 * 2),
      width: 0,
      wild: 0,
      n: 8,
      t: 0,
      grow: 0,
      life: 0,
      flies: false,
      pointed: false,
      crawls: false,
      tint,
      next: 0,
    };
    b.from.copyFrom(from);
    b.to.copyFrom(to);
    b.width = width;
    b.wild = wild;
    b.n = length > 7 ? 32 : length > 1.6 ? 16 : 8;
    b.t = 0;
    b.grow = grow;
    b.life = life;
    b.flies = !!how.flies;
    b.pointed = !!how.pointed;
    b.crawls = !!how.crawls;
    b.tint = tint;
    b.next = WRITHE;
    b.off.fill(0);
    this.writhe(b, 0);
    this.bolts.push(b);
  }

  private makeWeb(i: number) {
    const mesh = MeshBuilder.CreateGround(`bolt-web-${i}`, { width: 2, height: 2, subdivisions: 14, updatable: true }, this.scene);
    mesh.material = this.webMats.blue;
    return { mesh: this.quiet(mesh), t: 0, life: 0 };
  }

  private quiet(mesh: Mesh): Mesh {
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.metadata = { moves: true }; // (made while the world loads: without it, it's frozen where it was made — GameEngine)
    mesh.setEnabled(false);
    return mesh;
  }
}

// ---------- Painted ----------

/** Light falling off softly from a point, no edge to it. */
function flashTexture(scene: Scene) {
  return canvas(scene, "bolt-flash-tex", 64, 64, (ctx) => {
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    for (const [t, c] of [
      [0, "255,255,255,0.95"],
      [0.12, "190,215,255,0.6"],
      [0.35, "90,140,255,0.2"],
      [0.65, "50,100,255,0.05"],
      [1, "40,80,255,0"],
    ] as [number, string][])
      g.addColorStop(t, `rgba(${c})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  });
}

const TINTS: Record<BoltTint, { near: string; far: string }> = {
  blue: { near: "120,170,255", far: "40,90,255" },
  violet: { near: "200,130,255", far: "130,40,255" },
};

/** A bolt's light across it (u): white-hot in the middle, a hard edge, then its colour glowing out to nothing. Its two colours one over the other (v). */
function boltTexture(scene: Scene) {
  return canvas(scene, "bolt-fx-tex", 128, 8, (ctx) => {
    (["violet", "blue"] as const).forEach((tint, row) => {
      const { near, far } = TINTS[tint];
      const g = ctx.createLinearGradient(0, 0, 128, 0);
      for (const [d, c] of [
        [0, "255,255,255,1"],
        [0.085, "255,255,255,1"],
        [0.15, `${near},0.85`],
        [0.32, `${far},0.36`],
        [0.62, `${far},0.1`],
        [1, `${far},0`],
      ] as [number, string][]) {
        g.addColorStop(0.5 - d / 2, `rgba(${c})`);
        g.addColorStop(0.5 + d / 2, `rgba(${c})`);
      }
      ctx.fillStyle = g;
      ctx.fillRect(0, row * 4, 128, 4);
    });
  });
}

/** Cracks of light run out over the ground from the middle, forking, in a pool of their own colour. */
function webTexture(scene: Scene, tint: BoltTint) {
  const { near, far } = TINTS[tint];
  return canvas(scene, `bolt-web-${tint}-tex`, 384, 384, (ctx) => {
    const c = 192;
    const g = ctx.createRadialGradient(c, c, 0, c, c, c);
    g.addColorStop(0, `rgba(${near},0.6)`);
    g.addColorStop(0.3, `rgba(${far},0.34)`);
    g.addColorStop(0.75, `rgba(${far},0.1)`);
    g.addColorStop(1, `rgba(${far},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 384, 384);
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const crack = (x: number, y: number, way: number, steps: number, w: number) => {
      const pts: [number, number][] = [[x, y]];
      for (let i = 0; i < steps; i++) {
        const a = way + (Math.random() - 0.5) * 1.7;
        const d = 7 + Math.random() * 13;
        x += Math.cos(a) * d;
        y += Math.sin(a) * d;
        if (Math.hypot(x - c, y - c) > 180) break;
        pts.push([x, y]);
        if (w > 0.7 && Math.random() < 0.24) crack(x, y, way + (Math.random() < 0.5 ? 1 : -1) * (0.5 + Math.random() * 0.7), Math.ceil(steps * 0.45), w * 0.6);
      }
      ctx.beginPath();
      pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
      for (const [k, colour] of [
        [7, `rgba(${far},0.16)`],
        [3, `rgba(${near},0.45)`],
        [1, "rgba(255,255,255,0.95)"],
      ] as [number, string][]) {
        ctx.lineWidth = w * k;
        ctx.strokeStyle = colour;
        ctx.stroke();
      }
    };
    for (let i = 0; i < 13; i++) crack(c, c, (i / 13) * Math.PI * 2 + Math.random() * 0.3, 12 + Math.random() * 6, 1 + Math.random() * 0.8);
  });
}
