// src/babylon/player/ImpactWaveFx.ts
// The ground slam's wave: where the blade comes down, a ring of jagged, blown-out light bursting flat across the floor round a dark
// crater, streaks flung outward. A sword with an effect makes the same wave in its colour, little bits of its effect flying up inside
// it (embers, ice, sparks). Pooled; made the first time it's used. Its two discs are grids laid over the ground where it lands (they
// grow by their textures' scale, so the ground's looked up only once), so it shows on a slope, a kerb or a bump as on the flat.

import { Color3, Color4, DynamicTexture, Mesh, MeshBuilder, ParticleSystem, type Scene, StandardMaterial, Texture, Vector3, VertexBuffer } from "@babylonjs/core";
import { QUALITY } from "../core/Quality";
import { sampleGroundHeight } from "../world/TerrainBuilder";

export type WaveLook = "plain" | "fire" | "frost" | "thunder" | "gold" | "violet";

const LOOKS: Record<WaveLook, { glow: Color3; bits: [Color4, Color4] | null }> = {
  plain: { glow: new Color3(0.86, 0.88, 1), bits: null },
  fire: { glow: new Color3(1, 0.52, 0.14), bits: [new Color4(1, 0.8, 0.3, 1), new Color4(1, 0.35, 0.05, 1)] },
  frost: { glow: new Color3(0.55, 0.88, 1), bits: [new Color4(0.85, 0.97, 1, 1), new Color4(0.45, 0.8, 1, 1)] },
  thunder: { glow: new Color3(0.36, 0.55, 1), bits: [new Color4(0.85, 0.93, 1, 1), new Color4(0.35, 0.55, 1, 1)] },
  violet: { glow: new Color3(0.66, 0.26, 1), bits: [new Color4(0.92, 0.75, 1, 1), new Color4(0.6, 0.15, 1, 1)] },
  gold: { glow: new Color3(1, 0.82, 0.38), bits: [new Color4(1, 0.95, 0.7, 1), new Color4(1, 0.72, 0.2, 1)] },
};
const LIFE = 0.85; // (0.62 till 2026-11-28: a longer, softer fade out)
/** How finely the discs follow the ground (cells across). */
const GRID = 20; // (28 before: fewer ground look-ups on the blow's frame)
/** Their lift off the ground (m): enough to clear the drawn ground between two looks at it. */
const CRATER_LIFT = 0.1;
const GLOW_LIFT = 0.13;
/** How long (s) the cracks it leaves stay in the ground. */
const CRACK_LIFE = 1.7;

function crackTex(m: StandardMaterial): DynamicTexture {
  return m.opacityTexture as DynamicTexture;
}

export class ImpactWaveFx {
  private glow: Mesh;
  private crater: Mesh;
  private glowMat: StandardMaterial;
  private craterMat: StandardMaterial;
  private bits: ParticleSystem;
  private glowTexture: DynamicTexture;
  private craterTexture: DynamicTexture;
  private life = 0;
  /** The cracks left in the ground (see crackTexture): dark, a glow of the look's colour down them at first; they outlast the wave. */
  private cracks: Mesh;
  private cracksGlow: Mesh;
  private cracksMat: StandardMaterial;
  private cracksGlowMat: StandardMaterial;
  private crackLife = 0;
  private groundAt: Float32Array | null = null;

  constructor(scene: Scene) {
    const disc = (name: string) => {
      const m = MeshBuilder.CreateGround(name, { width: 2, height: 2, subdivisions: GRID, updatable: true }, scene);
      m.isPickable = false;
      m.alwaysSelectAsActiveMesh = true; // (its bounds are the flat grid's, not the ground's it's laid on)
      m.setEnabled(false);
      return m;
    };
    this.crater = disc("impact-wave-crater");
    this.craterMat = new StandardMaterial("impact-wave-crater-mat", scene);
    this.craterMat.diffuseColor = Color3.Black();
    this.craterMat.specularColor = Color3.Black();
    this.craterMat.disableLighting = true;
    this.craterMat.disableDepthWrite = true;
    this.craterMat.zOffset = -2;
    this.craterTexture = craterTexture(scene);
    this.craterMat.opacityTexture = this.craterTexture;
    this.crater.material = this.craterMat;
    this.glow = disc("impact-wave-glow");
    this.glowMat = new StandardMaterial("impact-wave-mat", scene);
    this.glowMat.diffuseColor = Color3.Black();
    this.glowMat.specularColor = Color3.Black();
    this.glowMat.disableLighting = true;
    this.glowMat.disableDepthWrite = true;
    this.glowMat.zOffset = -3;
    this.glowTexture = waveTexture(scene);
    this.glowMat.opacityTexture = this.glowTexture;
    this.glowMat.alphaMode = 1; // (added: blown out, a light on the floor, not a shape laid over it)
    this.glow.material = this.glowMat;
    // (2026-11-28, the user: the 4th swing's and the jump slam's blow wanted more weight — the ground split under it.)
    const crackTex = crackTexture(scene);
    this.cracks = disc("impact-wave-cracks");
    this.cracksMat = new StandardMaterial("impact-wave-cracks-mat", scene);
    this.cracksMat.diffuseColor = Color3.Black();
    this.cracksMat.specularColor = Color3.Black();
    this.cracksMat.emissiveColor = new Color3(0.05, 0.04, 0.03);
    this.cracksMat.disableLighting = true;
    this.cracksMat.disableDepthWrite = true;
    this.cracksMat.zOffset = -2.5;
    this.cracksMat.opacityTexture = crackTex;
    this.cracks.material = this.cracksMat;
    this.cracksGlow = disc("impact-wave-cracks-glow");
    this.cracksGlowMat = new StandardMaterial("impact-wave-cracks-glow-mat", scene);
    this.cracksGlowMat.diffuseColor = Color3.Black();
    this.cracksGlowMat.specularColor = Color3.Black();
    this.cracksGlowMat.disableLighting = true;
    this.cracksGlowMat.disableDepthWrite = true;
    this.cracksGlowMat.zOffset = -3;
    this.cracksGlowMat.opacityTexture = crackTex;
    this.cracksGlowMat.alphaMode = 1;
    this.cracksGlow.material = this.cracksGlowMat;
    // (See-through and scaled from the start: a material's alpha leaving 1, or a texture's first scaling, has Babylon go over every mesh
    // in the world — five of them at once was most of the first finisher's 60 ms stop. 2026-12-22.)
    for (const m of [this.craterMat, this.glowMat, this.cracksMat, this.cracksGlowMat]) m.alpha = 0.5;
    grown(this.glowTexture, 0.9);
    grown(this.craterTexture, 0.62);
    crackTex.wAng = 1;
    for (const t of [this.glowTexture, this.craterTexture, crackTex]) t.getTextureMatrix(); // (worked out now, not at the first draw)
    const dot = new DynamicTexture("impact-wave-dot", 32, scene, false);
    const ctx = dot.getContext() as CanvasRenderingContext2D;
    const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 32, 32);
    dot.update();
    this.bits = new ParticleSystem("impact-wave-bits", Math.round(90 * QUALITY.particleScale), scene);
    this.bits.particleTexture = dot;
    this.bits.emitter = new Vector3();
    this.bits.direction1 = new Vector3(-0.6, 1, -0.6);
    this.bits.direction2 = new Vector3(0.6, 2.2, 0.6);
    this.bits.minEmitPower = 1;
    this.bits.maxEmitPower = 3;
    this.bits.minSize = 0.05;
    this.bits.maxSize = 0.16;
    this.bits.minLifeTime = 0.25;
    this.bits.maxLifeTime = 0.6;
    this.bits.gravity = new Vector3(0, -3, 0);
    this.bits.colorDead = new Color4(0, 0, 0, 0);
    this.bits.blendMode = ParticleSystem.BLENDMODE_ADD;
    this.bits.emitRate = 0;
    this.bits.targetStopDuration = 0.1;
  }

  /** It lands at `at` (on the ground), `radius` m across at its widest. */
  play(at: Vector3, radius: number, look: WaveLook = "plain") {
    const def = LOOKS[look];
    this.life = LIFE;
    this.crackLife = CRACK_LIFE;
    this.glowMat.emissiveColor = def.glow;
    this.cracksGlowMat.emissiveColor = def.glow;
    crackTex(this.cracksMat).wAng = Math.random() * Math.PI * 2;
    this.glowTexture.wAng = Math.random() * Math.PI * 2;
    this.craterTexture.wAng = Math.random() * Math.PI * 2;
    const positions = this.glow.getVerticesData(VertexBuffer.PositionKind) as Float32Array | number[];
    // (The ground looked up once for both discs — it was twice, ~13 ms on the blow's frame, a hitch every slam.)
    const ground = (this.groundAt ??= new Float32Array(positions.length / 3));
    // (Every other point looked up, those between filled in from their neighbours — a look-up costs ~20 µs: 441 of them were 10 ms.)
    const side = GRID + 1;
    for (let r = 0; r < side; r += 2)
      for (let c = 0; c < side; c += 2) {
        const j = r * side + c;
        ground[j] = sampleGroundHeight(at.x + positions[j * 3] * radius, at.z + positions[j * 3 + 2] * radius) - at.y;
      }
    for (let r = 0; r < side; r++)
      for (let c = 0; c < side; c++) {
        if (r % 2 === 0 && c % 2 === 0) continue;
        const r0 = r - (r % 2);
        const c0 = c - (c % 2);
        const r1 = Math.min(side - 1, r0 + 2);
        const c1 = Math.min(side - 1, c0 + 2);
        const a = ground[r0 * side + c0];
        const b = ground[r0 * side + c1];
        const d = ground[r1 * side + c0];
        const e = ground[r1 * side + c1];
        const fr = r % 2 ? 0.5 : 0;
        const fc = c % 2 ? 0.5 : 0;
        ground[r * side + c] = (a * (1 - fc) + b * fc) * (1 - fr) + (d * (1 - fc) + e * fc) * fr;
      }
    for (const [mesh, lift] of [
      [this.crater, CRATER_LIFT],
      [this.cracks, CRATER_LIFT + 0.01],
      [this.cracksGlow, GLOW_LIFT],
      [this.glow, GLOW_LIFT],
    ] as const) {
      mesh.position.set(at.x, at.y, at.z);
      mesh.scaling.set(radius, 1, radius);
      for (let i = 0, j = 0; i < positions.length; i += 3, j++) positions[i + 1] = ground[j] + lift;
      mesh.updateVerticesData(VertexBuffer.PositionKind, positions);
      mesh.setEnabled(true);
    }
    this.update(0);
    if (def.bits) {
      (this.bits.emitter as Vector3).copyFrom(at);
      this.bits.minEmitBox = new Vector3(-radius * 0.7, 0.1, -radius * 0.7);
      this.bits.maxEmitBox = new Vector3(radius * 0.7, 0.3, radius * 0.7);
      this.bits.color1 = def.bits[0];
      this.bits.color2 = def.bits[1];
      this.bits.manualEmitCount = Math.round(70 * QUALITY.particleScale);
      // (No reset: it cleared the last slam's bits still in the air — they popped away.)
      this.bits.start();
    }
  }

  /** Its shaders made ready before it's first needed (the first slam hitched). */
  warm() {
    this.glowMat.forceCompilation(this.glow);
    this.cracksMat.forceCompilation(this.cracks);
    this.cracksGlowMat.forceCompilation(this.cracksGlow);
    this.craterMat.forceCompilation(this.crater);
  }

  update(dt: number) {
    if (this.crackLife > 0) {
      this.crackLife -= dt;
      const age = CRACK_LIFE - this.crackLife;
      // Split open in a blink; the dark lingers and eases away; the glow down them dies down sooner.
      const open = Math.min(1, age / 0.06);
      this.cracksMat.alpha = 0.7 * open * (this.crackLife <= 0 ? 0 : 0.5 + 0.5 * Math.cos(Math.PI * Math.min(1, age / CRACK_LIFE)));
      this.cracksGlowMat.alpha = 0.85 * open * Math.max(0, 1 - age / 0.55) ** 1.6;
      if (this.crackLife <= 0) {
        this.cracks.setEnabled(false);
        this.cracksGlow.setEnabled(false);
      }
    }
    if (this.life <= 0) return;
    this.life -= dt;
    if (this.life <= 0) {
      this.glow.setEnabled(false);
      this.crater.setEnabled(false);
      return;
    }
    const t = 1 - this.life / LIFE;
    // Out hard at once, slowing as it spreads; gone by its end.
    const grow = 1 - Math.pow(1 - Math.min(1, t * 1.7), 3);
    grown(this.glowTexture, 0.3 + 0.7 * grow);
    this.glowMat.alpha = 0.55 * (t < 0.08 ? t / 0.08 : Math.pow(1 - (t - 0.08) / 0.92, 1.5));
    grown(this.craterTexture, 0.62);
    this.craterMat.alpha = 0.3 * Math.pow(1 - t, 1.2);
  }

  dispose() {
    this.glow.dispose(false, true);
    this.crater.dispose(false, true);
    this.cracks.dispose(false, true);
    this.cracksGlow.dispose(false, true);
    this.bits.dispose();
  }
}

/** A texture drawn at `share` of its disc's full size, round the disc's middle (nothing past its edges: they're clear). */
function grown(tex: DynamicTexture, share: number) {
  tex.uScale = tex.vScale = 1 / share;
  tex.uOffset = tex.vOffset = 0.5 - 0.5 / share;
}

/** A dark, soft-edged scorch: the crater in the middle of the wave. */
function craterTexture(scene: Scene): DynamicTexture {
  const size = 128;
  const tex = new DynamicTexture("impact-wave-crater-tex", size, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.55, "rgba(255,255,255,0.75)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  tex.hasAlpha = true;
  tex.wrapU = tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  tex.update();
  return tex;
}

/** The burst: flares and jagged shards of light in a broken ring, thrown outward, soft at their ends (drawn once). */
function waveTexture(scene: Scene): DynamicTexture {
  const size = 512;
  const tex = new DynamicTexture("impact-wave-tex", size, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, size, size);
  const c = size / 2;
  const shard = (angle: number, from: number, to: number, width: number, alpha: number) => {
    const a = Math.cos(angle);
    const b = Math.sin(angle);
    ctx.fillStyle = `rgba(255,255,255,${alpha})`;
    ctx.beginPath();
    ctx.moveTo(c + a * from, c + b * from);
    ctx.lineTo(c + a * (from + (to - from) * 0.35) - b * width, c + b * (from + (to - from) * 0.35) + a * width);
    ctx.lineTo(c + a * to, c + b * to);
    ctx.lineTo(c + a * (from + (to - from) * 0.35) + b * width, c + b * (from + (to - from) * 0.35) - a * width);
    ctx.closePath();
    ctx.fill();
  };
  // A soft bed under the shards, then the long streaks, then the bright broken ring, its glow drawn with them.
  ctx.shadowColor = "rgba(255,255,255,0.9)";
  ctx.shadowBlur = 18;
  for (let i = 0; i < 46; i++) shard(Math.random() * Math.PI * 2, c * (0.3 + Math.random() * 0.3), c * (0.72 + Math.random() * 0.26), 4 + Math.random() * 7, 0.45);
  ctx.shadowBlur = 10;
  for (let i = 0; i < 34; i++) shard((i / 34) * Math.PI * 2 + Math.random() * 0.12, c * (0.42 + Math.random() * 0.16), c * (0.66 + Math.random() * 0.14), 7 + Math.random() * 11, 0.95);
  // Cross-pieces, torn across the ring, and a few splinters in toward the crater.
  for (let i = 0; i < 18; i++) {
    const angle = Math.random() * Math.PI * 2;
    const r = c * (0.46 + Math.random() * 0.2);
    const tilt = angle + Math.PI / 2 + (Math.random() - 0.5) * 0.9;
    const length = 16 + Math.random() * 30;
    const x = c + Math.cos(angle) * r;
    const y = c + Math.sin(angle) * r;
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.beginPath();
    ctx.moveTo(x - Math.cos(tilt) * length, y - Math.sin(tilt) * length);
    ctx.lineTo(x - Math.sin(tilt) * 4, y + Math.cos(tilt) * 4);
    ctx.lineTo(x + Math.cos(tilt) * length, y + Math.sin(tilt) * length);
    ctx.lineTo(x + Math.sin(tilt) * 4, y - Math.cos(tilt) * 4);
    ctx.closePath();
    ctx.fill();
  }
  for (let i = 0; i < 10; i++) shard(Math.random() * Math.PI * 2, c * 0.42, c * (0.1 + Math.random() * 0.12), 3 + Math.random() * 5, 0.8);
  tex.hasAlpha = true;
  tex.wrapU = tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  tex.update();
  return tex;
}

/** The ground split by the blow: jagged cracks running out from the middle, forking as they go, thin at their ends (drawn once). */
function crackTexture(scene: Scene): DynamicTexture {
  const size = 512;
  const tex = new DynamicTexture("impact-wave-cracks-tex", size, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, size, size);
  const c = size / 2;
  ctx.strokeStyle = "rgba(255,255,255,1)";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const crack = (x: number, y: number, angle: number, length: number, width: number, depth: number) => {
    let px = x;
    let py = y;
    let a = angle;
    const steps = 6 + Math.floor(Math.random() * 4);
    const step = length / steps;
    for (let i = 0; i < steps; i++) {
      a += (Math.random() - 0.5) * 0.7;
      const nx = px + Math.cos(a) * step;
      const ny = py + Math.sin(a) * step;
      ctx.lineWidth = Math.max(1, width * (1 - i / steps));
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(nx, ny);
      ctx.stroke();
      if (depth > 0 && Math.random() < 0.28) crack(nx, ny, a + (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.5), length * 0.45, width * 0.6, depth - 1);
      px = nx;
      py = ny;
    }
  };
  // A broken ring round the middle where it struck, and the cracks running out from it.
  const main = 9 + Math.floor(Math.random() * 3);
  for (let i = 0; i < main; i++) {
    const a = (i / main) * Math.PI * 2 + (Math.random() - 0.5) * 0.5;
    const from = c * (0.04 + Math.random() * 0.06);
    crack(c + Math.cos(a) * from, c + Math.sin(a) * from, a, c * (0.3 + Math.random() * 0.22), 7 + Math.random() * 4, 2);
  }
  ctx.lineWidth = 3;
  for (let i = 0; i < 14; i++) {
    const a0 = Math.random() * Math.PI * 2;
    const r = c * (0.13 + Math.random() * 0.06);
    ctx.beginPath();
    ctx.arc(c, c, r, a0, a0 + 0.3 + Math.random() * 0.4);
    ctx.stroke();
  }
  tex.hasAlpha = true;
  tex.wrapU = tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  tex.update();
  return tex;
}
