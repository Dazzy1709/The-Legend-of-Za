// src/babylon/combat/HazeMistFx.ts
// The look of Haze's pull, after Blackbeard's black hole (the darkness of One Piece; here in Haze's own violet and pink): a mist that races out over the floor to its
// rim in a moment, ragged at its front, then lies there turning, its streaks and a dust of dark specks all drawn slowly round and in to the middle.
// One mesh draped over the ground where it's cast, two layers of it, its picture laid out round the middle so that scrolling it runs everything inward.

import { Color3, Color4, DynamicTexture, Mesh, ParticleSystem, type Scene, StandardMaterial, Texture, Vector3, VertexData } from "@babylonjs/core";
import { QUALITY } from "../core/Quality";
import { sampleGroundHeight } from "../world/TerrainBuilder";
import { softDot } from "./MagicPowers";

const RINGS = 18;
const SEGMENTS = 64;
/** How long the mist takes to reach its rim (s), and how long it takes to go (s). */
const SPREAD_SECONDS = 0.34;
const FADE_SECONDS = 0.5;
/** Its alpha is worked out this often (s) while it's on the move, not every frame. */
const ALPHA_EVERY = 0.05;
/** How much the streaks wind round on their way in. */
const WIND = 0.42;
/** How long the push's splash takes to race out and thin away (s). */
const SPLASH_SECONDS = 0.75;

export class HazeMistFx {
  private under: Mesh | null = null;
  private over: Mesh | null = null;
  private underTex: Texture | null = null;
  private overTex: Texture | null = null;
  private wisps: ParticleSystem | null = null;
  private specks: ParticleSystem | null = null;
  private alpha = new Float32Array((RINGS + 1) * (SEGMENTS + 1) * 4);
  private angles: number[] = [];
  private shares: number[] = [];
  private at = new Vector3();
  private radius = 1;
  private t = 0;
  private fade = -1;
  private nextAlpha = 0;
  private on = false;

  constructor(private scene: Scene) {}

  private build() {
    const scene = this.scene;
    const layer = (name: string, tex: Texture, colour: Color3, additive: boolean, alpha: number) => {
      const m = new StandardMaterial(`${name}-mat`, scene);
      m.diffuseColor = Color3.Black();
      m.specularColor = Color3.Black();
      m.emissiveColor = colour;
      m.opacityTexture = tex;
      m.disableLighting = true;
      m.backFaceCulling = false;
      m.disableDepthWrite = true;
      m.zOffset = -3;
      if (additive) m.alphaMode = 1;
      m.alpha = alpha;
      const mesh = new Mesh(name, scene);
      mesh.material = m;
      mesh.isPickable = false;
      mesh.hasVertexAlpha = true;
      mesh.alwaysSelectAsActiveMesh = true;
      mesh.setEnabled(false);
      return mesh;
    };
    this.underTex = mistTexture(scene);
    this.overTex = strandTexture(scene);
    this.under = layer("haze-mist", this.underTex, new Color3(0.24, 0.05, 0.32), false, 0.96);
    this.over = layer("haze-mist-strands", this.overTex, new Color3(1, 0.42, 0.92), true, 0.3);
    // (Under them the rolling low mist; over them, the specks.)
    this.under.renderingGroupId = 0;
    const dot = softDot(scene);
    const swirlIn = (out: Vector3, p: Vector3, speed: number) => {
      const dx = this.at.x - p.x;
      const dz = this.at.z - p.z;
      const d = Math.hypot(dx, dz) || 1;
      // (Mostly round, a little in: everything falling slowly toward the middle along a spiral.)
      out.set(((dx / d) * 0.55 + (dz / d) * 0.85) * speed, 0, ((dz / d) * 0.55 - (dx / d) * 0.85) * speed);
    };
    const onFloor = (pos: Vector3, from: number, height: number) => {
      const a = Math.random() * Math.PI * 2;
      const r = this.radius * Math.sqrt(from + Math.random() * (1 - from));
      const x = this.at.x + Math.cos(a) * r;
      const z = this.at.z + Math.sin(a) * r;
      pos.set(x, sampleGroundHeight(x, z, this.at.y) + height, z);
    };
    const wisps = new ParticleSystem("haze-mist-wisps", Math.round(90 * QUALITY.particleScale), scene);
    wisps.particleTexture = dot;
    wisps.emitter = new Vector3();
    wisps.startPositionFunction = (_m, pos) => onFloor(pos, 0.02, 0.35 + Math.random() * 0.5);
    wisps.startDirectionFunction = (_w, out, p) => swirlIn(out, p.position, 1 + Math.random() * 1.6);
    wisps.minEmitPower = wisps.maxEmitPower = 1;
    wisps.minLifeTime = 1.4;
    wisps.maxLifeTime = 2.3;
    wisps.minSize = 2.2;
    wisps.maxSize = 4.6;
    wisps.minScaleY = 0.42;
    wisps.maxScaleY = 0.6;
    wisps.addColorGradient(0, new Color4(0.36, 0.08, 0.46, 0));
    wisps.addColorGradient(0.3, new Color4(0.42, 0.1, 0.52, 0.24));
    wisps.addColorGradient(1, new Color4(0.25, 0.04, 0.34, 0));
    wisps.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    wisps.emitRate = 0;
    wisps.start();
    const specks = new ParticleSystem("haze-mist-specks", Math.round(320 * QUALITY.particleScale), scene);
    specks.particleTexture = dot;
    specks.emitter = new Vector3();
    specks.startPositionFunction = (_m, pos) => onFloor(pos, 0.08, 0.2 + Math.random() * 0.45);
    specks.startDirectionFunction = (_w, out, p) => swirlIn(out, p.position, 2.6 + Math.random() * 3.4);
    specks.minEmitPower = specks.maxEmitPower = 1;
    specks.minLifeTime = 0.9;
    specks.maxLifeTime = 1.8;
    specks.minSize = 0.07;
    specks.maxSize = 0.2;
    specks.addColorGradient(0, new Color4(0.09, 0.01, 0.14, 0));
    specks.addColorGradient(0.15, new Color4(0.09, 0.01, 0.14, 0.95));
    specks.addColorGradient(0.8, new Color4(0.42, 0.08, 0.5, 0.9));
    specks.addColorGradient(1, new Color4(1, 0.45, 0.9, 0));
    specks.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    specks.emitRate = 0;
    specks.start();
    this.wisps = wisps;
    this.specks = specks;
  }

  /** The mist laid out from `at` (his feet), out to `radius`: draped over the ground there, spreading now. */
  start(at: Vector3, radius: number) {
    if (!this.under) this.build();
    this.at.copyFrom(at);
    this.radius = radius;
    this.t = 0;
    this.fade = -1;
    this.nextAlpha = 0;
    this.on = true;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    this.angles.length = 0;
    this.shares.length = 0;
    for (let i = 0; i <= RINGS; i++) {
      // (Closer rings near the middle, where the picture draws tight.)
      const share = Math.pow(i / RINGS, 1.35);
      const r = Math.max(0.05, share * radius);
      const v = Math.log(1 + r * 0.5);
      for (let s = 0; s <= SEGMENTS; s++) {
        const a = (s / SEGMENTS) * Math.PI * 2;
        const x = at.x + Math.cos(a) * r;
        const z = at.z + Math.sin(a) * r;
        positions.push(x, sampleGroundHeight(x, z, at.y) + 0.14, z);
        uvs.push((s / SEGMENTS) * 2 + v * WIND, v * 0.8);
        this.angles.push(a);
        this.shares.push(share);
      }
    }
    const row = SEGMENTS + 1;
    for (let i = 0; i < RINGS; i++) {
      for (let s = 0; s < SEGMENTS; s++) {
        const a = i * row + s;
        indices.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
      }
    }
    const normals = positions.map((_, i) => (i % 3 === 1 ? 1 : 0));
    this.writeAlpha();
    for (const mesh of [this.under!, this.over!]) {
      const data = new VertexData();
      data.positions = positions;
      data.indices = indices;
      data.uvs = uvs;
      data.normals = normals;
      data.colors = this.alpha;
      data.applyToMesh(mesh, true);
      mesh.setEnabled(true);
    }
    // (A rush of specks flung out with its front, then it settles to drawing them in.)
    this.specks!.emitRate = 130 * QUALITY.particleScale;
    this.wisps!.emitRate = 34 * QUALITY.particleScale;
  }

  /**
   * The push: the same mist flung back out of him (`chest`), a band of it racing out over the floor from `at` to `radius` and thinning as it goes, and a burst of it thrown
   * out of his body in the same moment.
   */
  splash(at: Vector3, chest: Vector3, radius: number) {
    if (!this.under) this.build();
    if (!this.splashUnder) {
      this.splashUnder = new Mesh("haze-splash", this.scene);
      this.splashOver = new Mesh("haze-splash-strands", this.scene);
      this.splashUnder.material = this.under!.material;
      this.splashOver.material = this.over!.material;
      for (const m of [this.splashUnder, this.splashOver]) {
        m.isPickable = false;
        m.hasVertexAlpha = true;
        m.alwaysSelectAsActiveMesh = true;
      }
      const flung = (name: string, count: number, power: [number, number], rise: number, life: [number, number], size: [number, number], colours: Color4[]) => {
        const ps = new ParticleSystem(name, Math.round(count * QUALITY.particleScale), this.scene);
        ps.particleTexture = softDot(this.scene);
        ps.emitter = new Vector3();
        ps.minEmitBox = new Vector3(-0.3, -0.7, -0.3);
        ps.maxEmitBox = new Vector3(0.3, 0.6, 0.3);
        ps.startDirectionFunction = (_w, out) => {
          const a = Math.random() * Math.PI * 2;
          out.set(Math.cos(a), Math.random() * rise, Math.sin(a));
        };
        ps.minEmitPower = power[0];
        ps.maxEmitPower = power[1];
        ps.minLifeTime = life[0];
        ps.maxLifeTime = life[1];
        ps.addSizeGradient(0, size[0]);
        ps.addSizeGradient(1, size[1]);
        // (Thrown hard, the air soon taking the speed out of it.)
        ps.addVelocityGradient(0, 1);
        ps.addVelocityGradient(0.5, 0.35);
        ps.addVelocityGradient(1, 0.12);
        colours.forEach((c, i) => ps.addColorGradient(i / (colours.length - 1), c));
        ps.blendMode = ParticleSystem.BLENDMODE_STANDARD;
        ps.emitRate = 0;
        ps.start();
        return ps;
      };
      this.splashMist = flung(
        "haze-splash-mist",
        120,
        [16, 34],
        0.32,
        [0.55, 1],
        [1.1, 4.6],
        [new Color4(0.46, 0.12, 0.58, 0.62), new Color4(0.36, 0.08, 0.48, 0.34), new Color4(0.24, 0.04, 0.34, 0)],
      );
      this.splashSpecks = flung("haze-splash-specks", 140, [20, 44], 0.45, [0.4, 0.8], [0.2, 0.08], [new Color4(0.09, 0.01, 0.14, 1), new Color4(0.5, 0.1, 0.56, 0.9), new Color4(1, 0.45, 0.9, 0)]);
    }
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    this.splashShares.length = 0;
    this.splashAngles.length = 0;
    const rings = 14;
    const segments = 48;
    for (let i = 0; i <= rings; i++) {
      const share = i / rings;
      const r = Math.max(0.05, share * radius);
      const v = Math.log(1 + r * 0.5);
      for (let s = 0; s <= segments; s++) {
        const a = (s / segments) * Math.PI * 2;
        const x = at.x + Math.cos(a) * r;
        const z = at.z + Math.sin(a) * r;
        positions.push(x, sampleGroundHeight(x, z, at.y) + 0.18, z);
        uvs.push((s / segments) * 2 + v * WIND, v * 0.8);
        this.splashShares.push(share);
        this.splashAngles.push(a);
      }
    }
    const row = segments + 1;
    for (let i = 0; i < rings; i++) {
      for (let s = 0; s < segments; s++) {
        const a = i * row + s;
        indices.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
      }
    }
    this.splashAlpha = new Float32Array(this.splashShares.length * 4);
    this.splashT = 0;
    this.writeSplash();
    for (const mesh of [this.splashUnder!, this.splashOver!]) {
      const data = new VertexData();
      data.positions = positions;
      data.indices = indices;
      data.uvs = uvs;
      data.normals = positions.map((_, i) => (i % 3 === 1 ? 1 : 0));
      data.colors = this.splashAlpha;
      data.applyToMesh(mesh, true);
      mesh.setEnabled(true);
    }
    (this.splashMist!.emitter as Vector3).copyFrom(chest);
    (this.splashSpecks!.emitter as Vector3).copyFrom(chest);
    this.splashMist!.manualEmitCount = Math.round(110 * QUALITY.particleScale);
    this.splashSpecks!.manualEmitCount = Math.round(130 * QUALITY.particleScale);
  }

  private splashUnder: Mesh | null = null;
  private splashOver: Mesh | null = null;
  private splashMist: ParticleSystem | null = null;
  private splashSpecks: ParticleSystem | null = null;
  private splashShares: number[] = [];
  private splashAngles: number[] = [];
  private splashAlpha = new Float32Array(0);
  private splashT = -1;

  /** The band of the splash as it stands: its front racing out and easing up, nothing left behind it, all of it thinning as it goes. */
  private writeSplash() {
    const k = Math.min(1, this.splashT / SPLASH_SECONDS);
    const front = 1 - (1 - k) ** 2.4;
    const thin = (1 - k) ** 1.3;
    const out = this.splashAlpha;
    for (let i = 0; i < this.splashShares.length; i++) {
      const a = this.splashAngles[i];
      const r = this.splashShares[i];
      const edge = front * (0.92 + 0.06 * Math.sin(a * 5 + k * 3) + 0.03 * Math.sin(a * 13 - k * 5));
      const ahead = Math.max(0, Math.min(1, (edge - r) / 0.08));
      const behind = Math.max(0, Math.min(1, (r - (edge - 0.42 - 0.2 * k)) / 0.28));
      const v = i * 4;
      out[v] = out[v + 1] = out[v + 2] = 1;
      out[v + 3] = ahead * ahead * (3 - 2 * ahead) * behind * thin;
    }
  }

  private updateSplash(dt: number) {
    if (this.splashT < 0) return;
    this.splashT += dt;
    if (this.splashT >= SPLASH_SECONDS) {
      this.splashT = -1;
      this.splashUnder!.setEnabled(false);
      this.splashOver!.setEnabled(false);
      return;
    }
    this.writeSplash();
    this.splashUnder!.updateVerticesData("color", this.splashAlpha);
    this.splashOver!.updateVerticesData("color", this.splashAlpha);
  }

  /** It's over: fading away where it lies. */
  stop() {
    if (!this.on || this.fade >= 0) return;
    this.fade = 0;
    this.specks!.emitRate = 0;
    this.wisps!.emitRate = 0;
  }

  /** How far it's reached, out of its whole radius (0..1). */
  get reach(): number {
    return Math.min(1, this.t / SPREAD_SECONDS);
  }

  private writeAlpha() {
    const spread = this.reach;
    // (Rushing out and easing up at its rim.)
    const front = 1 - (1 - spread) * (1 - spread) * (1 - spread);
    const gone = this.fade >= 0 ? Math.max(0, 1 - this.fade / FADE_SECONDS) : 1;
    const out = this.alpha;
    const breath = this.t * 0.9;
    for (let i = 0; i < this.shares.length; i++) {
      const a = this.angles[i];
      const r = this.shares[i];
      // Its rim ragged, tongues of mist running on past the rest and drawing back, as it's always moving.
      const rim = 0.93 + 0.05 * Math.sin(a * 3 + breath) + 0.035 * Math.sin(a * 7 - breath * 1.7) + 0.02 * Math.sin(a * 17 + breath * 0.6);
      const edge = front * rim;
      const k = Math.max(0, Math.min(1, (edge - r) / 0.09));
      const v = i * 4;
      out[v] = out[v + 1] = out[v + 2] = 1;
      out[v + 3] = k * k * (3 - 2 * k) * gone;
    }
  }

  update(dt: number) {
    this.updateSplash(dt);
    if (!this.on) return;
    this.t += dt;
    if (this.fade >= 0) this.fade += dt;
    // Everything running in and round.
    this.underTex!.vOffset = (this.underTex!.vOffset + dt * 0.13) % 1;
    this.underTex!.uOffset = (this.underTex!.uOffset + dt * 0.035) % 1;
    this.overTex!.vOffset = (this.overTex!.vOffset + dt * 0.28) % 1;
    this.overTex!.uOffset = (this.overTex!.uOffset - dt * 0.05) % 1;
    this.nextAlpha -= dt;
    if (this.nextAlpha <= 0) {
      this.nextAlpha = this.t < SPREAD_SECONDS + 0.05 ? 0 : ALPHA_EVERY;
      this.writeAlpha();
      this.under!.updateVerticesData("color", this.alpha);
      this.over!.updateVerticesData("color", this.alpha);
    }
    if (this.fade >= FADE_SECONDS) this.hide();
  }

  private hide() {
    this.on = false;
    this.under?.setEnabled(false);
    this.over?.setEnabled(false);
    if (this.specks) this.specks.emitRate = 0;
    if (this.wisps) this.wisps.emitRate = 0;
  }

  clear() {
    this.hide();
    this.splashT = -1;
    this.splashUnder?.setEnabled(false);
    this.splashOver?.setEnabled(false);
  }

  dispose() {
    this.under?.dispose(false, true);
    this.over?.dispose(false, true);
    this.splashUnder?.dispose();
    this.splashOver?.dispose();
    this.splashMist?.dispose();
    this.splashSpecks?.dispose();
    this.wisps?.dispose();
    this.specks?.dispose();
    this.underTex?.dispose();
    this.overTex?.dispose();
  }
}

/** Billowing smoke, soft and uneven, thicker in long drifts that run up the picture (the way that's "in" once it's laid out), and clouds of fine specks, as the reference's ink; tiles. */
function mistTexture(scene: Scene): DynamicTexture {
  const S = 512;
  const tex = new DynamicTexture("haze-mist-tex", S, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  // (A veil over everything first: it's a mist over the floor, not stripes on it.)
  ctx.fillStyle = "rgba(255,255,255,0.58)";
  ctx.fillRect(0, 0, S, S);
  let seed = 11;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  /** Drawn at its place and wrapped across each edge, so it tiles. */
  const wrapped = (x: number, y: number, reach: number, draw: (x: number, y: number) => void) => {
    for (const ox of [-S, 0, S]) {
      for (const oy of [-S, 0, S]) {
        if (x + ox + reach < 0 || x + ox - reach > S || y + oy + reach < 0 || y + oy - reach > S) continue;
        draw(x + ox, y + oy);
      }
    }
  };
  /** A soft puff: nothing hard-edged in it. */
  const puff = (x: number, y: number, rx: number, ry: number, alpha: number, erase: boolean) => {
    ctx.globalCompositeOperation = erase ? "destination-out" : "source-over";
    wrapped(x, y, Math.max(rx, ry), (px, py) => {
      ctx.save();
      ctx.translate(px, py);
      ctx.scale(rx, ry);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      g.addColorStop(0, `rgba(255,255,255,${alpha.toFixed(3)})`);
      g.addColorStop(0.55, `rgba(255,255,255,${(alpha * 0.45).toFixed(3)})`);
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
  };
  // Long drifts, each a string of puffs leaning the same way, and thin places between.
  for (let i = 0; i < 34; i++) {
    let x = rand() * S;
    let y = rand() * S;
    const erase = rand() < 0.3;
    const lean = (rand() - 0.5) * 0.5;
    const n = 6 + Math.floor(rand() * 8);
    for (let k = 0; k < n; k++) {
      puff(x, y, 18 + rand() * 30, 44 + rand() * 60, erase ? 0.12 + rand() * 0.14 : 0.14 + rand() * 0.22, erase);
      y += 26 + rand() * 30;
      x += lean * 26 + (rand() - 0.5) * 16;
    }
  }
  ctx.globalCompositeOperation = "source-over";
  // The specks, in drifts.
  ctx.fillStyle = "#fff";
  for (let c = 0; c < 22; c++) {
    const cx = rand() * S;
    const cy = rand() * S;
    const spread = 16 + rand() * 42;
    for (let i = 0; i < 60; i++) {
      const a = rand() * Math.PI * 2;
      const r = spread * rand() * rand() * 2;
      const size = 0.6 + rand() * 1.5;
      wrapped(cx + Math.cos(a) * r * 0.5, cy + Math.sin(a) * r, 4, (x, y) => {
        ctx.beginPath();
        ctx.arc(x, y, size, 0, Math.PI * 2);
        ctx.fill();
      });
    }
  }
  tex.update();
  tex.hasAlpha = true;
  tex.wrapU = tex.wrapV = Texture.WRAP_ADDRESSMODE;
  return tex;
}

/** Thin bright strands of the same flow, few and wandering, nothing between; tiles. */
function strandTexture(scene: Scene): DynamicTexture {
  const S = 512;
  const tex = new DynamicTexture("haze-mist-strands-tex", S, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, S, S);
  let seed = 29;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  ctx.lineCap = "round";
  for (let i = 0; i < 16; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const len = 110 + rand() * 260;
    const bow = (rand() - 0.5) * 44;
    const width = 1.5 + rand() * 7;
    const alpha = 0.1 + rand() * 0.3;
    for (const ox of [-S, 0, S]) {
      for (const oy of [-S, 0, S]) {
        const g = ctx.createLinearGradient(0, y + oy, 0, y + oy + len);
        g.addColorStop(0, "rgba(255,255,255,0)");
        g.addColorStop(0.5, `rgba(255,255,255,${alpha.toFixed(3)})`);
        g.addColorStop(1, "rgba(255,255,255,0)");
        ctx.strokeStyle = g;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(x + ox, y + oy);
        ctx.quadraticCurveTo(x + ox + bow, y + oy + len / 2, x + ox, y + oy + len);
        ctx.stroke();
      }
    }
  }
  tex.update();
  tex.hasAlpha = true;
  tex.wrapU = tex.wrapV = Texture.WRAP_ADDRESSMODE;
  return tex;
}
