// src/babylon/combat/FireFx.ts
// The look of all his fire — the fire magic, the fire weapons, the fire staff (the user's two references, 2026-12-23): bodies of flame
// built of turning, ragged puffs shot through with bright veins, white-gold where they're born, burning down through orange and a deep
// red to a last wisp of smoke; round sparks thrown off them; a circle of glowing lines burnt into the ground, its light flickering on
// the grass; light standing up out of its middle and ribbons of fire winding up round it; and a blast throwing strings of sparks out
// every way. One of these a scene, shared by every fire attack. Only the look; the damage is dealt by whoever sets it off.

import { Color3, Color4, type DynamicTexture, Mesh, MeshBuilder, NoiseProceduralTexture, ParticleSystem, type Scene, StandardMaterial, Vector3, VertexData } from "@babylonjs/core";
import { QUALITY } from "../core/Quality";
import { sampleGroundHeight } from "../world/TerrainBuilder";
import { IceFx } from "./IceFx";
import { ask, canvas, CrumblePlugin, drape, feed, type Queued, queued } from "./fxKit";

/** Lights lying on the ground at once at most, pillars standing, whirls turning. */
const LIGHTS = 8;
const RISES = 3;
const WHIRLS = 3;
/** The flame sheet: this many puffs a side, each so many pixels. */
const SHEET = 2;
const CELL = 192;

const scenes = new WeakMap<Scene, FireFx>();

export class FireFx {
  /** This scene's own (made the first time it's asked for). */
  static of(scene: Scene): FireFx {
    let fx = scenes.get(scene);
    if (!fx) scenes.set(scene, (fx = new FireFx(scene)));
    return fx;
  }

  private puffTex: DynamicTexture;
  private sparkTex: DynamicTexture;
  /** The turbulence that tosses flames about. */
  readonly noise: NoiseProceduralTexture;
  private body: Queued;
  private embers: Queued;
  private lights: { mesh: Mesh; t: number; life: number }[] = [];
  private circleMat: StandardMaterial;
  private poolMat: StandardMaterial;
  private rises: { mesh: Mesh; at: Vector3; t: number; life: number; radius: number; height: number }[] = [];
  private riseMat: StandardMaterial;
  private whirls: { mesh: Mesh; at: Vector3; t: number; life: number; radius: number; height: number }[] = [];
  private whirlMat: StandardMaterial;
  private clock = 0;

  private constructor(private scene: Scene) {
    this.puffTex = puffTexture(scene);
    this.sparkTex = sparkTexture(scene);
    const noise = new NoiseProceduralTexture("fire-turbulence", 128, scene);
    noise.persistence = 1.6;
    noise.brightness = 0.5;
    noise.octaves = 3;
    // Drawn once, never again: the flames drift through it as they rise, so it still throws them about, never two alike. (Animated, it
    // was redrawn every other frame — and every fire's particles read it back off the GPU each time (readPixels): a stall that cost a
    // fifth of every frame, all game long, and more on a phone.)
    noise.refreshRate = 0;
    this.noise = noise;

    const body = new ParticleSystem("fire-body", Math.round(420 * QUALITY.particleScale), scene);
    this.flame(body, 0.8, 1.2);
    body.minLifeTime = 0.35;
    body.maxLifeTime = 0.8;
    body.addVelocityGradient(0, 1);
    body.addVelocityGradient(0.3, 0.35);
    body.addVelocityGradient(1, 0.12);
    this.body = queued(body, 0.7);

    const embers = new ParticleSystem("fire-embers", Math.round(620 * QUALITY.particleScale), scene);
    this.spark(embers, 0.08, 0.18);
    embers.minLifeTime = 0.5;
    embers.maxLifeTime = 1.3;
    embers.addVelocityGradient(0, 1);
    embers.addVelocityGradient(0.35, 0.3);
    embers.addVelocityGradient(1, 0.12);
    this.embers = queued(embers, 0.8);

    this.circleMat = light(scene, "fire-circle-mat", circleTexture(scene, true));
    this.poolMat = light(scene, "fire-pool-mat", circleTexture(scene, false));
    for (const m of [this.circleMat, this.poolMat]) new CrumblePlugin(m, true);
    this.riseMat = light(scene, "fire-rise-mat", raysTexture(scene));
    this.whirlMat = light(scene, "fire-whirl-mat");
    this.whirlMat.emissiveColor = Color3.White();

    const tick = scene.onBeforeRenderObservable.add(() => this.update(Math.min(0.05, scene.getEngine().getDeltaTime() / 1000) * (scene.animationTimeScale ?? 1)));
    scene.onDisposeObservable.addOnce(() => {
      scene.onBeforeRenderObservable.remove(tick);
      scenes.delete(scene);
    });
  }

  // ---------- What the fire attacks use ----------

  /** Makes a particle system burn: its particles these puffs of flame, `min` to `max` m across at their fullest. */
  flame(ps: ParticleSystem, min: number, max: number) {
    ps.particleTexture = this.puffTex;
    ps.isAnimationSheetEnabled = true;
    ps.spriteCellWidth = ps.spriteCellHeight = CELL;
    ps.startSpriteCellID = 0;
    ps.endSpriteCellID = SHEET * SHEET - 1;
    ps.spriteRandomStartCell = true;
    ps.spriteCellChangeSpeed = 0;
    ps.noiseTexture = this.noise;
    ps.noiseStrength = new Vector3(1.5, 1, 1.5);
    // (Any way up, and turning as they go: that's what makes the flames boil.)
    ps.minInitialRotation = 0;
    ps.maxInitialRotation = Math.PI * 2;
    ps.minAngularSpeed = -2.2;
    ps.maxAngularSpeed = 2.2;
    ps.minScaleX = ps.maxScaleX = ps.minScaleY = ps.maxScaleY = 1;
    ps.gravity = new Vector3(0, 3, 0); // (hot air: it rises faster as it goes)
    sizes(ps, min, max, [
      [0, 0.4],
      [0.25, 0.85],
      [0.7, 1],
      [1, 0.9],
    ]);
    heat(ps, [
      // (Over 1: its veins burn out to white-gold, the flame between them keeps its colour.)
      [0, 1.5, 1.25, 0.4, 0],
      [0.06, 1.5, 1.2, 0.36, 1],
      [0.26, 1.35, 0.8, 0.09, 1],
      [0.5, 1.12, 0.36, 0.01, 0.92],
      [0.74, 0.5, 0.07, 0.01, 0.45],
      [1, 0.07, 0.04, 0.03, 0],
    ]);
    ps.blendMode = ParticleSystem.BLENDMODE_STANDARD; // (laid over the world, as fire is: it keeps its reds by day, and its smoke's dark)
  }

  /** Makes a particle system's particles sparks: round, white-hot in the middle, `min` to `max` m across with their glow. */
  spark(ps: ParticleSystem, min: number, max: number) {
    ps.particleTexture = this.sparkTex;
    ps.noiseTexture = this.noise;
    ps.noiseStrength = new Vector3(2.5, 1.5, 2.5);
    ps.gravity = new Vector3(0, 0.7, 0);
    sizes(ps, min, max, [
      [0, 1],
      [0.5, 0.85],
      [1, 0],
    ]);
    heat(ps, [
      [0, 1.5, 1.05, 0.3, 1],
      [0.4, 1.3, 0.68, 0.02, 1],
      [1, 0.8, 0.2, 0, 0.6],
    ]);
    ps.blendMode = ParticleSystem.BLENDMODE_ADD;
  }

  /** Flames: `count` puffs born where `place` puts each, `size` m across, thrown out at `speed` m/s. */
  flames(count: number, place: (out: Vector3) => void, size: number, speed = 1) {
    ask(this.body, count, place, speed, size);
  }

  /** Sparks: `count` of them, thrown out at `speed`, then drifting up. */
  sparks(count: number, place: (out: Vector3) => void, speed = 2, size = 1) {
    ask(this.embers, count, place, speed, size);
  }

  /** Strings of sparks shot out from `at` every way (up and out), out to about `reach` m: `strings` of them. */
  strings(at: Vector3, reach: number, strings = 11) {
    const from = at.clone();
    const beads = 9;
    const off = Math.random() * 6;
    for (let i = 0; i < strings; i++) {
      const a = off + ((i + Math.random() * 0.5) / strings) * Math.PI * 2;
      const up = 0.05 + Math.random() * 0.9;
      const way = new Vector3(Math.cos(a) * Math.cos(up), Math.sin(up), Math.sin(a) * Math.cos(up));
      const far = reach * (0.75 + Math.random() * 0.4);
      let k = 0;
      let k1 = 0;
      // (Each bead a little quicker than the one behind: strung out along its line as it flies.)
      ask(
        this.embers,
        beads,
        (out) => out.copyFrom(from).addInPlace(way.scale(far * 0.12 * (k++ / beads))),
        0,
        1,
        (out) => out.copyFrom(way).scaleInPlace(far * (0.9 + 2.3 * (k1++ / beads))),
      );
    }
  }

  /** A blast of fire at `at`, about `radius` m round: flame thrown out every way, strings of sparks, the ground lit up under it. */
  explode(at: Vector3, radius: number) {
    const spot = at.clone();
    const ball = (r: number) => (out: Vector3) => {
      out.set(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).normalize().scaleInPlace(Math.random() * r).addInPlace(spot);
    };
    this.flames(12 + radius * 2, ball(radius * 0.3), radius * 0.72, radius * 1.5);
    this.flames(14 + radius * 3, ball(radius * 0.45), radius * 0.46, radius * 2.4);
    this.strings(spot, radius * 2.1);
    this.sparks(24 + radius * 5, ball(radius * 0.4), radius * 2);
    this.pool(at, radius * 1.3, 1);
  }

  /** The circle of glowing lines burnt into the ground round `at`, `radius` m, burning away by `life` s. */
  circle(at: Vector3, radius: number, life = 2) {
    this.lay(at, radius, life, this.circleMat);
  }

  /** Only fire's light on the ground, no lines. */
  pool(at: Vector3, radius: number, life = 0.9) {
    this.lay(at, radius, life, this.poolMat);
  }

  /** Light standing up out of the ground in a ring `radius` m round, `height` m high. */
  rise(at: Vector3, radius: number, height: number, life = 0.8) {
    let r = this.rises.find((k) => k.t >= k.life);
    if (!r && this.rises.length < RISES) this.rises.push((r = { mesh: this.riseMesh(this.rises.length), at: new Vector3(), t: 0, life: 0, radius, height }));
    r ??= this.rises[0];
    this.stand(r, at, radius, height, life);
  }

  /** Ribbons of fire winding up round `at`, `radius` m off, to `height` m. */
  whirl(at: Vector3, radius: number, height: number, life = 0.9) {
    let w = this.whirls.find((k) => k.t >= k.life);
    if (!w && this.whirls.length < WHIRLS) this.whirls.push((w = { mesh: this.whirlMesh(this.whirls.length), at: new Vector3(), t: 0, life: 0, radius, height }));
    w ??= this.whirls[0];
    this.stand(w, at, radius, height, life);
  }

  /** Its shaders ready before they're first needed (while the world loads). */
  warm() {
    if (!this.lights.length) this.lights.push(this.lightMesh(0));
    if (!this.rises.length) this.rises.push({ mesh: this.riseMesh(0), at: new Vector3(), t: 1, life: 1, radius: 1, height: 1 });
    if (!this.whirls.length) this.whirls.push({ mesh: this.whirlMesh(0), at: new Vector3(), t: 1, life: 1, radius: 1, height: 1 });
    for (const m of [this.circleMat, this.poolMat]) m.forceCompilation(this.lights[0].mesh);
    this.riseMat.forceCompilation(this.rises[0].mesh);
    this.whirlMat.forceCompilation(this.whirls[0].mesh);
    this.body.ps.isReady();
    this.embers.ps.isReady();
  }

  /** Everything of it put away at once. */
  clear() {
    for (const k of [...this.lights, ...this.rises, ...this.whirls]) {
      k.t = k.life;
      k.mesh.setEnabled(false);
    }
    this.body.queue.length = this.embers.queue.length = 0;
  }

  // ---------- Each frame ----------

  private update(dt: number) {
    this.clock += dt;
    // (The light flickering, as a fire's does.)
    const flicker = 0.86 + 0.1 * Math.sin(this.clock * 13) + 0.08 * Math.sin(this.clock * 31 + 1);
    this.circleMat.emissiveTexture!.level = flicker;
    this.poolMat.emissiveTexture!.level = flicker;
    (this.riseMat.emissiveTexture as DynamicTexture).vOffset -= dt * 1.6;
    for (const l of this.lights) {
      if (l.t >= l.life) continue;
      l.t += dt;
      l.mesh.visibility = Math.min(1, l.t / 0.12, Math.max(0, (1 - l.t / l.life) / 0.55)) || 0.001;
      if (l.t >= l.life) l.mesh.setEnabled(false);
    }
    for (const r of this.rises) {
      if (r.t >= r.life) continue;
      r.t += dt;
      const k = Math.min(1, r.t / r.life);
      const h = r.height * (1 - (1 - Math.min(1, k * 2.5)) ** 2);
      r.mesh.scaling.set(r.radius * (1 - 0.15 * k), h, r.radius * (1 - 0.15 * k));
      r.mesh.position.copyFrom(r.at);
      r.mesh.rotation.y += dt * 1.5;
      r.mesh.visibility = Math.min(1, k * 8) * Math.min(1, (1 - k) / 0.6);
      if (k >= 1) r.mesh.setEnabled(false);
    }
    for (const w of this.whirls) {
      if (w.t >= w.life) continue;
      w.t += dt;
      const k = Math.min(1, w.t / w.life);
      // (Turned the way it winds, climbing and drawing in: the ribbons run up round him.)
      const up = 1 - (1 - k) ** 2;
      const r = w.radius * (1.1 - 0.35 * k);
      w.mesh.rotation.y -= dt * 9;
      w.mesh.scaling.set(r, w.height * (0.35 + 0.65 * up), r);
      w.mesh.position.set(w.at.x, w.at.y + w.height * 0.25 * up, w.at.z);
      w.mesh.visibility = Math.min(1, k * 7) * Math.min(1, (1 - k) / 0.45);
      if (k >= 1) w.mesh.setEnabled(false);
    }
    feed(this.body);
    feed(this.embers);
  }

  // ---------- Pieces ----------

  private stand(s: { mesh: Mesh; at: Vector3; t: number; life: number; radius: number; height: number }, at: Vector3, radius: number, height: number, life: number) {
    s.at.set(at.x, sampleGroundHeight(at.x, at.z, at.y) - 0.1, at.z);
    s.t = 0;
    s.life = life;
    s.radius = radius;
    s.height = height;
    s.mesh.visibility = 0.01;
    s.mesh.setEnabled(true);
  }

  private lay(at: Vector3, radius: number, life: number, mat: StandardMaterial) {
    let l = this.lights.find((k) => k.t >= k.life);
    if (!l && this.lights.length < LIGHTS) this.lights.push((l = this.lightMesh(this.lights.length)));
    l ??= this.lights.reduce((a, b) => (b.life - b.t < a.life - a.t ? b : a));
    l.mesh.material = mat;
    drape(l.mesh, at, radius, 0.13);
    l.t = 0;
    l.life = life;
    l.mesh.visibility = 0.02;
    l.mesh.setEnabled(true);
  }

  private lightMesh(i: number) {
    const mesh = MeshBuilder.CreateGround(`fire-light-${i}`, { width: 2, height: 2, subdivisions: 16, updatable: true }, this.scene);
    mesh.material = this.poolMat;
    return { mesh: this.quiet(mesh), t: 0, life: 0 };
  }

  private riseMesh(i: number): Mesh {
    const mesh = MeshBuilder.CreateCylinder(`fire-rise-${i}`, { height: 1, diameterTop: 2.15, diameterBottom: 1.9, tessellation: 22, cap: Mesh.NO_CAP }, this.scene);
    const pos = mesh.getVerticesData("position")!;
    const col: number[] = [];
    // (Its foot on the ground, full of light; nothing left of it at its top.)
    for (let k = 0; k < pos.length; k += 3) {
      pos[k + 1] += 0.5;
      const top = pos[k + 1] > 0.5;
      col.push(1, top ? 0.4 : 0.9, top ? 0.05 : 0.5, top ? 0 : 0.85);
    }
    mesh.setVerticesData("position", pos);
    mesh.setVerticesData("color", col);
    mesh.hasVertexAlpha = true;
    mesh.material = this.riseMat;
    return this.quiet(mesh);
  }

  /** Three ribbons wound up a unit drum (1 m round, 1 m high): each thin at its tail, brightest just behind its head. */
  private whirlMesh(i: number): Mesh {
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    const along = 34;
    // (Across: nothing, red, white-gold, red, nothing.)
    const across: [number, number, number, number, number][] = [
      [-1, 1, 0.12, 0.02, 0],
      [-0.36, 1, 0.34, 0.06, 0.55],
      [0, 1, 0.92, 0.6, 1],
      [0.36, 1, 0.34, 0.06, 0.55],
      [1, 1, 0.12, 0.02, 0],
    ];
    for (let s = 0; s < 3; s++) {
      const base = pos.length / 3;
      const from = (s / 3) * Math.PI * 2 + s * 0.5;
      for (let k = 0; k <= along; k++) {
        const t = k / along;
        const a = from + t * Math.PI * (1.25 + s * 0.2);
        const wide = 0.1 * Math.sin(Math.PI * Math.min(1, t * 0.98 + 0.01)) * (0.5 + 0.7 * t);
        const r = 1 + 0.08 * Math.sin(t * 9 + s * 2);
        const y = s * 0.1 + t * (0.75 - s * 0.08);
        const bright = Math.min(1, t * 1.6) * Math.min(1, (1 - t) / 0.22);
        for (const [w, cr, cg, cb, ca] of across) {
          pos.push(Math.cos(a) * r, y + w * wide, Math.sin(a) * r);
          col.push(cr, cg, cb, ca * bright);
        }
        if (!k) continue;
        for (let c = 0; c < 4; c++) {
          const v = base + k * 5 + c;
          idx.push(v, v + 1, v - 5, v + 1, v - 4, v - 5);
        }
      }
    }
    const mesh = new Mesh(`fire-whirl-${i}`, this.scene);
    const data = new VertexData();
    data.positions = pos;
    data.colors = col;
    data.indices = idx;
    data.normals = pos.map((_, k) => (k % 3 === 1 ? 1 : 0)); // (unlit — but the material wants them)
    data.applyToMesh(mesh);
    mesh.hasVertexAlpha = true;
    mesh.material = this.whirlMat;
    return this.quiet(mesh);
  }

  private quiet(mesh: Mesh): Mesh {
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.metadata = { moves: true }; // (made while the world loads: without it, it's frozen where it was made — GameEngine)
    mesh.setEnabled(false);
    return mesh;
  }

  /** Somewhere on the ground within `radius` of `at`, up to `up` m over it: for flames and sparks. */
  static around = IceFx.around;
}

/** A particle system's sizes over its life (as shares of `min` to `max` m), in place of any it had. (A gradient's the size itself: minSize and maxSize count for nothing beside one.) */
export function sizes(ps: ParticleSystem, min: number, max: number, over: [number, number][]) {
  for (const g of [...(ps.getSizeGradients() ?? [])]) ps.removeSizeGradient(g.gradient);
  for (const [t, k] of over) ps.addSizeGradient(t, min * k, max * k);
}

/** Its colours over its life ([when, r, g, b, a]), in place of any it had. */
export function heat(ps: ParticleSystem, over: [number, number, number, number, number][]) {
  for (const g of [...(ps.getColorGradients() ?? [])]) ps.removeColorGradient(g.gradient);
  for (const [t, r, g, b, a] of over) ps.addColorGradient(t, new Color4(r, g, b, a));
}

// ---------- Painted ----------

/** Added light, no more. */
export function light(scene: Scene, name: string, tex?: DynamicTexture): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.disableLighting = true;
  m.diffuseColor = Color3.Black();
  m.specularColor = Color3.Black();
  if (tex) {
    m.emissiveTexture = tex;
    m.opacityTexture = tex;
  }
  m.backFaceCulling = false;
  m.disableDepthWrite = true;
  m.alphaMode = 1;
  m.zOffset = -2;
  m.zOffsetUnits = -40;
  return m;
}

/** Smooth noise over the plane, always the same. */
function noise2(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const u = x - xi;
  const v = y - yi;
  const h = (a: number, b: number) => {
    let n = Math.imul(a, 374761393) + Math.imul(b, 668265263);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const su = u * u * (3 - 2 * u);
  const sv = v * v * (3 - 2 * v);
  const a = h(xi, yi) + (h(xi + 1, yi) - h(xi, yi)) * su;
  const b = h(xi, yi + 1) + (h(xi + 1, yi + 1) - h(xi, yi + 1)) * su;
  return a + (b - a) * sv;
}

/**
 * The puffs of flame (a sheet of them): each a ragged cloud, torn into licks at its rim, bright veins branching all through it. White
 * where it's hottest and only a little darker between — its colour is the particle's own.
 */
function puffTexture(scene: Scene): DynamicTexture {
  const S = SHEET * CELL;
  return canvas(scene, "fire-puff-tex", S, S, (ctx) => {
    const img = ctx.createImageData(S, S);
    for (let py = 0; py < S; py++)
      for (let px = 0; px < S; px++) {
        const seed = (Math.floor(px / CELL) + Math.floor(py / CELL) * SHEET) * 37.7 + 5;
        const x = (((px % CELL) + 0.5) / CELL) * 2 - 1;
        const y = (((py % CELL) + 0.5) / CELL) * 2 - 1;
        const r = Math.hypot(x, y);
        if (r > 0.99) continue;
        // (Everything dragged about by a slow noise first: it curls.)
        const wx = x + (noise2(x * 2.4 + seed, y * 2.4) - 0.5) * 0.9;
        const wy = y + (noise2(x * 2.4, y * 2.4 + seed) - 0.5) * 0.9;
        const rough = noise2(wx * 3 + seed, wy * 3 + seed) * 0.55 + noise2(wx * 7 - seed, wy * 7) * 0.3 + noise2(wx * 15, wy * 15 + seed) * 0.15;
        const vein = (f: number, o: number) => 1 - Math.abs(2 * noise2(wx * f + seed + o, wy * f - o) - 1);
        const veins = Math.min(1, vein(3.2, 11) ** 7 * 0.8 + vein(6.5, 23) ** 6 * 0.6 + vein(12, 41) ** 5 * 0.3);
        const there = 0.92 - r * 1.25 + (rough - 0.5) * 2.1 + veins * 0.22;
        const a = Math.max(0, Math.min(1, there * 2.2)) * Math.min(1, (0.99 - r) * 7) * (0.5 + 0.5 * Math.min(1, veins * 1.3));
        const lit = Math.min(1, 0.32 + 0.3 * rough + 0.7 * veins);
        const i = (py * S + px) * 4;
        img.data[i] = 255 * Math.min(1, lit + 0.12);
        img.data[i + 1] = 255 * lit;
        img.data[i + 2] = 255 * lit * (0.75 + 0.25 * veins);
        img.data[i + 3] = 255 * a;
      }
    ctx.putImageData(img, 0, 0);
  });
}

/** A spark: a hard bright point in a soft glow. */
export function sparkTexture(scene: Scene, name = "fire-spark-tex", near = "255,170,70", far = "255,90,10"): DynamicTexture {
  return canvas(scene, name, 64, 64, (ctx) => {
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 31);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.24, "rgba(255,255,255,1)");
    g.addColorStop(0.36, `rgba(${near},0.5)`);
    g.addColorStop(1, `rgba(${far},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  });
}

/** Fire's light on the ground — and, with `lines`, a circle drawn in it by hand in glowing strokes: rings, a star's arms, broken arcs. */
function circleTexture(scene: Scene, lines: boolean): DynamicTexture {
  const S = lines ? 512 : 128;
  return canvas(scene, lines ? "fire-circle-tex" : "fire-pool-tex", S, S, (ctx) => {
    const c = S / 2;
    const g = ctx.createRadialGradient(c, c, 0, c, c, c);
    const k = lines ? 0.62 : 1;
    g.addColorStop(0, `rgba(255,150,50,${0.6 * k})`);
    g.addColorStop(0.35, `rgba(255,100,22,${0.36 * k})`);
    g.addColorStop(0.75, `rgba(230,60,8,${0.13 * k})`);
    g.addColorStop(1, "rgba(200,40,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
    if (!lines) return;
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    /** A stroke along `at(0..1)`: a wide red glow, then orange, then a thin hot line. */
    const stroke = (at: (t: number) => [number, number], w: number) => {
      ctx.beginPath();
      for (let i = 0; i <= 60; i++) ctx[i ? "lineTo" : "moveTo"](...at(i / 60));
      for (const [wide, colour] of [
        [6, "rgba(230,50,5,0.14)"],
        [2.6, "rgba(255,95,15,0.5)"],
        [1, "rgba(255,205,120,0.95)"],
      ] as [number, string][]) {
        ctx.lineWidth = w * wide;
        ctx.strokeStyle = colour;
        ctx.stroke();
      }
    };
    const arc = (r: number, from: number, long: number, w: number, wob = 3) => {
      const o = Math.random() * 9;
      stroke((t) => {
        const a = from + t * long;
        const rr = r + Math.sin(a * 3 + o) * wob + Math.sin(a * 7 + o * 2) * wob * 0.4;
        return [c + Math.cos(a) * rr, c + Math.sin(a) * rr];
      }, w);
    };
    const full = Math.PI * 2;
    arc(232, 0, full, 1.9);
    arc(220, 0.6, full * 0.8, 1);
    arc(172, 0, full, 1.4);
    arc(92, 0, full, 1.5);
    for (let i = 0; i < 9; i++) arc(182 + Math.random() * 34, Math.random() * 6, 0.3 + Math.random() * 0.8, 0.8 + Math.random() * 0.5, 1);
    // The star: arms bowed from ring to ring.
    for (let i = 0; i < 7; i++) {
      const a0 = (i / 7) * full;
      const a1 = ((i + 3) / 7) * full;
      stroke((t) => {
        const x = Math.cos(a0) * 172 * (1 - t) + Math.cos(a1) * 172 * t;
        const y = Math.sin(a0) * 172 * (1 - t) + Math.sin(a1) * 172 * t;
        const bow = 1 + 0.25 * Math.sin(Math.PI * t);
        return [c + x * bow, c + y * bow];
      }, 1.1);
    }
  });
}

/** Shafts of light side by side, soft-edged (round it: u), broken up a little along them (v) so they're seen to climb. */
function raysTexture(scene: Scene): DynamicTexture {
  return canvas(scene, "fire-rays-tex", 128, 64, (ctx) => {
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < 46; i++) {
      const x = Math.random() * 128;
      const w = 2 + Math.random() * 7;
      const y = Math.random() * 64;
      const h = 20 + Math.random() * 44;
      const a = 0.25 + Math.random() * 0.5;
      for (const ox of [-128, 0, 128])
        for (const oy of [-64, 0]) {
          const g = ctx.createLinearGradient(x + ox, 0, x + ox + w, 0);
          g.addColorStop(0, "rgba(255,90,10,0)");
          g.addColorStop(0.5, `rgba(255,185,85,${a})`);
          g.addColorStop(1, "rgba(255,90,10,0)");
          ctx.fillStyle = g;
          ctx.fillRect(x + ox, y + oy, w, h);
        }
    }
  });
}
