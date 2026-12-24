// src/babylon/player/GroundRuptureFx.ts
// The sprint attack's line (the user, 2026-11-27): where the blade slams down, a slash of light bursts up out of the ground and races
// away straight ahead along it — a tall curved blade standing up out of a glowing crack, bits of stone (or embers, ice, sparks — the
// weapon's effect) flung up as it goes. (First made as spikes of rock: "it should fire like a slash that comes from the ground".) In the weapon effect's colour, as the slam's
// wave is (see ImpactWaveFx's looks). Only the look; the damage along it is dealt by the player as the front passes.
// (And — the user's picture, a swordsman's slash splitting the ice — a great sheet of light bursting up out of the split as the front
// passes, its crest jagged, tall near him and lower far off, falling away behind; chunks flung up off it.)
// Made once, reused: the slash (two crossed planes, its crescent seen from behind and from the side), one crack strip laid over the
// ground, one wall of light, two particle systems.

import { Color3, Color4, DynamicTexture, Mesh, MeshBuilder, ParticleSystem, type Scene, StandardMaterial, Vector3, VertexBuffer, VertexData } from "@babylonjs/core";
import { QUALITY } from "../core/Quality";
import { sampleGroundHeight } from "../world/TerrainBuilder";
import { BoltFx, type BoltTint } from "../combat/BoltFx";
import { FireFx } from "../combat/FireFx";
import { IceFx } from "../combat/IceFx";
import type { WaveLook } from "./ImpactWaveFx";

/** How fast the split runs out along the ground (m/s). */
export const RUPTURE_SPEED = 42;
/** Where bits are thrown up along the line: every this many metres. */
const SPACING = 1.25;
const MAX_POINTS = 14;
/** The slash: its height near him and at the far end (m), its width, how fast it rises out of the ground (s). */
const SLASH_NEAR = 4.4;
const SLASH_FAR = 2.6;
const SLASH_WIDTH = 2.2;
const SLASH_RISE = 0.06;
/** The crack's own life (s). */
const CRACK_LIFE = 1.1;
/** How long (s) the slash takes to fade away once it's run its length. */
const SLASH_FADE = 0.28;
const CRACK_SEGMENTS = 30;
/** The wall of light: its height near him and at the far end (m), how quickly it shoots up and how long it takes to fall away (s). */
const WALL_NEAR = 4.2;
const WALL_FAR = 2.2;
const WALL_RISE = 0.06;
const WALL_FALL = 0.5;

const LOOKS: Record<WaveLook, { rock: Color3; glow: Color3; bits: [Color4, Color4] }> = {
  plain: { rock: new Color3(0.42, 0.38, 0.33), glow: new Color3(0.78, 0.82, 1), bits: [new Color4(0.62, 0.56, 0.48, 1), new Color4(0.9, 0.92, 1, 1)] },
  fire: { rock: new Color3(0.3, 0.16, 0.1), glow: new Color3(1, 0.5, 0.12), bits: [new Color4(1, 0.82, 0.32, 1), new Color4(1, 0.35, 0.05, 1)] },
  frost: { rock: new Color3(0.55, 0.72, 0.85), glow: new Color3(0.55, 0.88, 1), bits: [new Color4(0.9, 0.98, 1, 1), new Color4(0.45, 0.8, 1, 1)] },
  thunder: { rock: new Color3(0.38, 0.34, 0.26), glow: new Color3(0.36, 0.55, 1), bits: [new Color4(0.85, 0.93, 1, 1), new Color4(0.35, 0.55, 1, 1)] },
  violet: { rock: new Color3(0.26, 0.18, 0.34), glow: new Color3(0.66, 0.26, 1), bits: [new Color4(0.92, 0.75, 1, 1), new Color4(0.6, 0.15, 1, 1)] },
  gold: { rock: new Color3(0.45, 0.38, 0.26), glow: new Color3(1, 0.82, 0.38), bits: [new Color4(1, 0.95, 0.7, 1), new Color4(1, 0.72, 0.2, 1)] },
};

export class GroundRuptureFx {
  private slash: Mesh;
  private slashMat: StandardMaterial;
  private slashTime = -1;
  private slashFrom = new Vector3();
  private slashYaw = 0;
  private slashLength = 0;
  private crack: Mesh;
  private crackMat: StandardMaterial;
  private crackShape: Float32Array;
  private crackLife = 0;
  private bits: ParticleSystem;
  /** Where the next bits are thrown from (one burst point's place, queued as the front reaches it). */
  private bursts: { at: Vector3; wait: number }[] = [];
  private emitAt = new Vector3();
  private wall!: Mesh;
  private wallMat!: StandardMaterial;
  /** The wall's columns along the line: where each stands on the ground and how far along it is. */
  private wallFeet!: Float32Array;
  private wallAlong!: Float32Array;
  private wallJag!: Float32Array;
  private wallTime = -1;
  private wallLength = 0;
  private chunks: ParticleSystem;

  constructor(private scene: Scene) {
    // The slash: a crescent of light standing up out of the ground — two planes crossed, one across the line (seen from behind him), one
    // along it (from the side), its foot at the origin.
    const front = MeshBuilder.CreatePlane("rupture-slash-a", { width: 1, height: 1, sideOrientation: Mesh.DOUBLESIDE }, scene);
    const side = MeshBuilder.CreatePlane("rupture-slash-b", { width: 1, height: 1, sideOrientation: Mesh.DOUBLESIDE }, scene);
    side.rotation.y = Math.PI / 2;
    for (const m of [front, side]) m.bakeTransformIntoVertices(m.computeWorldMatrix(true).clone().setTranslationFromFloats(0, 0.5, 0));
    const slash = Mesh.MergeMeshes([front, side], true)!;
    slash.name = "rupture-slash";
    slash.isPickable = false;
    slash.alwaysSelectAsActiveMesh = true;
    slash.metadata = { moves: true };
    slash.setEnabled(false);
    this.slashMat = new StandardMaterial("rupture-slash-mat", scene);
    this.slashMat.diffuseColor = Color3.Black();
    this.slashMat.specularColor = Color3.Black();
    this.slashMat.disableLighting = true;
    this.slashMat.disableDepthWrite = true;
    this.slashMat.backFaceCulling = false;
    this.slashMat.alphaMode = 1; // (added: light)
    this.slashMat.opacityTexture = slashTexture(scene);
    slash.material = this.slashMat;
    this.slash = slash;

    // The crack: a strip down the line, its glow brightest down the middle, jagged.
    this.crack = MeshBuilder.CreateGround("rupture-crack", { width: 1, height: 1, subdivisionsX: 2, subdivisionsY: CRACK_SEGMENTS, updatable: true }, scene);
    this.crack.isPickable = false;
    this.crack.alwaysSelectAsActiveMesh = true;
    this.crack.metadata = { moves: true };
    this.crack.setEnabled(false);
    this.crackShape = new Float32Array(this.crack.getVerticesData(VertexBuffer.PositionKind)!);
    this.crackMat = new StandardMaterial("rupture-crack-mat", scene);
    this.crackMat.diffuseColor = Color3.Black();
    this.crackMat.specularColor = Color3.Black();
    this.crackMat.disableLighting = true;
    this.crackMat.disableDepthWrite = true;
    this.crackMat.backFaceCulling = false;
    this.crackMat.zOffset = -3;
    this.crackMat.alphaMode = 1; // (added: a light in the floor)
    this.crackMat.opacityTexture = crackTexture(scene);
    this.crack.material = this.crackMat;

    const dot = new DynamicTexture("rupture-dot", 32, scene, false);
    const ctx = dot.getContext() as CanvasRenderingContext2D;
    const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 32, 32);
    dot.update();
    dot.hasAlpha = true;
    const bits = new ParticleSystem("rupture-bits", Math.round(220 * QUALITY.particleScale), scene);
    bits.particleTexture = dot;
    bits.emitter = this.emitAt;
    bits.minEmitBox = new Vector3(-0.35, 0, -0.35);
    bits.maxEmitBox = new Vector3(0.35, 0.3, 0.35);
    bits.direction1 = new Vector3(-0.8, 2, -0.8);
    bits.direction2 = new Vector3(0.8, 3.2, 0.8);
    bits.minEmitPower = 1.6;
    bits.maxEmitPower = 3.6;
    bits.minSize = 0.06;
    bits.maxSize = 0.17;
    bits.minLifeTime = 0.3;
    bits.maxLifeTime = 0.7;
    bits.gravity = new Vector3(0, -12, 0);
    bits.colorDead = new Color4(0, 0, 0, 0);
    bits.blendMode = ParticleSystem.BLENDMODE_ADD;
    bits.emitRate = 0;
    bits.updateSpeed = 0.016;
    bits.start();
    this.bits = bits;

    // The chunks: bigger bits of the ground (or ice, or cinders) flung high off the wall, tumbling, falling back.
    const chunks = new ParticleSystem("rupture-chunks", Math.round(60 * QUALITY.particleScale), scene);
    chunks.particleTexture = chunkTexture(scene);
    chunks.emitter = this.emitAt;
    chunks.minEmitBox = new Vector3(-0.4, 0.2, -0.4);
    chunks.maxEmitBox = new Vector3(0.4, 1.2, 0.4);
    chunks.direction1 = new Vector3(-1, 3, -1);
    chunks.direction2 = new Vector3(1, 5, 1);
    chunks.minEmitPower = 1.5;
    chunks.maxEmitPower = 3.2;
    chunks.minSize = 0.16;
    chunks.maxSize = 0.42;
    chunks.minLifeTime = 0.7;
    chunks.maxLifeTime = 1.2;
    chunks.minAngularSpeed = -6;
    chunks.maxAngularSpeed = 6;
    chunks.gravity = new Vector3(0, -14, 0);
    chunks.colorDead = new Color4(0, 0, 0, 0);
    chunks.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    chunks.emitRate = 0;
    chunks.updateSpeed = 0.016;
    chunks.start();
    this.chunks = chunks;
    this.buildWall(scene);
  }

  private frost = false;
  private burning = false;
  /** Lightning's (or none): its colour. */
  private bolts: BoltTint | null = null;
  private ice(): IceFx {
    return IceFx.of(this.scene);
  }

  private buildWall(scene: Scene) {
    const cols = CRACK_SEGMENTS + 1;
    const positions = new Float32Array(cols * 2 * 3);
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let c = 0; c < cols; c++) {
      const u = (c / (cols - 1)) * 6; // (its streaks repeated along it)
      uvs.push(u, 0, u, 1);
      if (c < cols - 1) {
        const a = c * 2;
        indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
    const mesh = new Mesh("rupture-wall", scene);
    const data = new VertexData();
    data.positions = positions;
    data.uvs = uvs;
    data.indices = indices;
    data.normals = new Array(positions.length).fill(0).map((_, i) => (i % 3 === 2 ? 1 : 0)); // (unlit — but the material wants them)
    data.applyToMesh(mesh, true);
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.metadata = { moves: true };
    mesh.setEnabled(false);
    const mat = new StandardMaterial("rupture-wall-mat", scene);
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.disableLighting = true;
    mat.disableDepthWrite = true;
    mat.backFaceCulling = false;
    mat.alphaMode = 1; // (added: light, blown out where it's thickest)
    mat.opacityTexture = wallTexture(scene);
    mesh.material = mat;
    this.wall = mesh;
    this.wallMat = mat;
    this.wallFeet = new Float32Array(cols * 3);
    this.wallAlong = new Float32Array(cols);
    this.wallJag = new Float32Array(cols);
  }

  /** The split from `from` (on the ground) out along `yaw` for `length` m, `halfWidth` m either side, in `look`'s colours. */
  play(from: Vector3, yaw: number, length: number, halfWidth: number, look: WaveLook) {
    const def = LOOKS[look];
    this.frost = look === "frost";
    this.burning = look === "fire";
    this.bolts = look === "thunder" ? "blue" : look === "violet" ? "violet" : null;
    this.slashMat.emissiveColor = def.glow.scale(1.7); // (bright, but its colour kept — 2.4 washed fire out to yellow)
    this.crackMat.emissiveColor = def.glow;
    this.bits.color1 = def.bits[0];
    this.bits.color2 = def.bits[1];
    this.wallMat.emissiveColor = def.glow.scale(2.2); // (added light: bright enough to read against a sunlit field)
    const r = def.rock;
    this.chunks.color1 = new Color4(r.r * 1.25, r.g * 1.25, r.b * 1.25, 1);
    this.chunks.color2 = new Color4(r.r, r.g, r.b, 1);
    this.chunks.colorDead = new Color4(r.r, r.g, r.b, 0);
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);

    // The crack laid over the ground along the line.
    const shape = this.crackShape;
    const out = new Float32Array(shape.length);
    const baseY = sampleGroundHeight(from.x, from.z);
    for (let i = 0; i < shape.length; i += 3) {
      const lx = shape[i] * 2 * halfWidth;
      const lz = (shape[i + 2] + 0.5) * length;
      const wx = lx * cos + lz * sin;
      const wz = -lx * sin + lz * cos;
      out[i] = wx;
      out[i + 1] = sampleGroundHeight(from.x + wx, from.z + wz) - baseY + 0.1;
      out[i + 2] = wz;
    }
    this.crack.position.set(from.x, baseY, from.z);
    this.crack.updateVerticesData(VertexBuffer.PositionKind, out);
    this.crack.refreshBoundingInfo();
    this.crack.setEnabled(true);
    this.crackLife = CRACK_LIFE;
    this.crackMat.alpha = 0;

    // The wall's feet along the middle of the split, each column's crest a little higher or lower than the next (jagged).
    const cols = this.wallAlong.length;
    for (let c = 0; c < cols; c++) {
      const d = 0.4 + (c / (cols - 1)) * (length - 0.4);
      const x = d * sin;
      const z = d * cos;
      this.wallAlong[c] = d;
      this.wallFeet[c * 3] = x;
      this.wallFeet[c * 3 + 1] = sampleGroundHeight(from.x + x, from.z + z) - baseY - 0.1;
      this.wallFeet[c * 3 + 2] = z;
      this.wallJag[c] = 0.7 + Math.random() * 0.5 + (c % 3 === 0 ? 0.25 : 0);
    }
    this.wall.position.set(from.x, baseY, from.z);
    this.wallLength = length;
    this.wallTime = 0;
    this.updateWall();
    this.wall.setEnabled(true);

    // The slash, off from here; and bits thrown up along its way as it passes.
    this.slashFrom.copyFrom(from);
    this.slashYaw = yaw;
    this.slashLength = length;
    this.slashTime = 0;
    this.slash.rotation.y = yaw;
    this.placeSlash();
    this.slash.setEnabled(true);
    const points = Math.min(MAX_POINTS, Math.floor(length / SPACING));
    this.bursts.length = 0;
    for (let p = 0; p < points; p++) {
      const d = 1.2 + p * SPACING;
      const bx = from.x + d * sin;
      const bz = from.z + d * cos;
      this.bursts.push({ at: new Vector3(bx, sampleGroundHeight(bx, bz), bz), wait: d / RUPTURE_SPEED });
      if (look !== "frost") continue;
      // Ice: a pair of crystals burst up out of the split as the front passes, leaning away along it and out to its sides.
      const h = 2.3 - 1.1 * (p / points);
      for (const s of [-1, 1]) {
        const tall = h * (0.7 + Math.random() * 0.5);
        const off = s * (0.25 + Math.random() * 0.45);
        this.ice().grow(bx + cos * off, bz - sin * off, tall * 0.36, tall, yaw + s * (0.5 + Math.random() * 0.5), 0.35 + Math.random() * 0.35, 1.2 + Math.random() * 0.4, d / RUPTURE_SPEED, from.y);
      }
    }
  }

  /** The slash where it's got to: shot up out of the ground, lower as it goes, thinning away over its last stretch. */
  private placeSlash() {
    const d = Math.min(this.slashLength, this.slashTime * RUPTURE_SPEED);
    const x = this.slashFrom.x + Math.sin(this.slashYaw) * d;
    const z = this.slashFrom.z + Math.cos(this.slashYaw) * d;
    this.slash.position.set(x, sampleGroundHeight(x, z) - 0.15, z);
    const u = d / this.slashLength;
    const rise = Math.min(1, this.slashTime / SLASH_RISE);
    const h = (SLASH_NEAR + (SLASH_FAR - SLASH_NEAR) * u) * (1 - (1 - rise) * (1 - rise));
    this.slash.scaling.set(SLASH_WIDTH * (1 - 0.3 * u), Math.max(0.01, h), SLASH_WIDTH * (1 - 0.3 * u));
    // (Thinning over its last stretch, then — stopped there — fading away, sinking, over SLASH_FADE: it popped off at its end, 2026-11-28.)
    const after = Math.max(0, this.slashTime - this.slashLength / RUPTURE_SPEED) / SLASH_FADE;
    this.slashMat.alpha = (u < 0.6 ? 1 : 1 - 0.45 * ((u - 0.6) / 0.4)) * (1 - after) ** 1.5;
    if (after > 0) this.slash.scaling.y *= 1 - 0.5 * after;
  }

  update(dt: number) {
    if (this.slashTime >= 0) {
      this.slashTime += dt;
      if (this.slashTime >= this.slashLength / RUPTURE_SPEED + SLASH_FADE) {
        this.slashTime = -1;
        this.slash.setEnabled(false);
      } else this.placeSlash();
    }
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.wait -= dt;
      if (b.wait > 0) continue;
      this.emitAt.copyFrom(b.at);
      this.bits.manualEmitCount = Math.max(3, Math.round(14 * QUALITY.particleScale));
      if (!this.frost && !this.burning && !this.bolts) this.chunks.manualEmitCount = Math.max(1, Math.round(4 * QUALITY.particleScale));
      if (this.frost) {
        const place = IceFx.around(b.at, 0.9, 0.9, 0.2);
        this.ice().fog(4, place, 1.4);
        this.ice().glitter(12, place, 2.4);
      } else if (this.burning) {
        // Fire: flames boiling up out of the split as the front passes, sparks off them, their light on the ground.
        const fx = FireFx.of(this.scene);
        fx.flames(7, FireFx.around(b.at, 0.6, 1, 0.2), 1, 1.6);
        fx.sparks(14, FireFx.around(b.at, 0.6, 1, 0.2), 3);
        if (i % 2 === 0) fx.pool(b.at, 1.9, 0.9);
      } else if (this.bolts) {
        // Lightning: a bolt up out of the split as the front passes, crackling over the ground round it.
        const fx = BoltFx.of(this.scene);
        fx.strike(b.at, b.at.add(new Vector3((Math.random() - 0.5) * 1.6, 2.6 + Math.random() * 1.6, (Math.random() - 0.5) * 1.6)), { width: 0.5, life: 0.32, forks: 3, tint: this.bolts });
        fx.crawl(b.at, 1.5, 3, 0.4, this.bolts);
        fx.sparks(7, b.at, 5);
      }
      this.bursts.splice(i, 1);
      break; // (one point's bits a frame: they're thrown from where the emitter is when the system next runs)
    }
    if (this.wallTime >= 0) {
      this.wallTime += dt;
      if (this.wallTime > this.wallLength / RUPTURE_SPEED + WALL_RISE + WALL_FALL) {
        this.wallTime = -1;
        this.wall.setEnabled(false);
      } else this.updateWall();
    }
    if (this.crackLife > 0) {
      this.crackLife -= dt;
      const age = CRACK_LIFE - this.crackLife;
      // In fast as the front runs out, then fading slowly, eased.
      this.crackMat.alpha = age < 0.12 ? age / 0.12 : Math.max(0, 0.5 + 0.5 * Math.cos(Math.PI * Math.min(1, (age - 0.12) / (CRACK_LIFE - 0.12))));
      if (this.crackLife <= 0) this.crack.setEnabled(false);
    }
  }

  /** The wall as it stands now: each column shot up as the front reaches it, then falling away — tall near him, lower far off. */
  private updateWall() {
    const cols = this.wallAlong.length;
    const pos = new Float32Array(cols * 6);
    for (let c = 0; c < cols; c++) {
      const d = this.wallAlong[c];
      const age = this.wallTime - d / RUPTURE_SPEED;
      let k = 0;
      if (age > 0) k = age < WALL_RISE ? 1 - (1 - age / WALL_RISE) ** 2 : Math.max(0, 1 - (age - WALL_RISE) / WALL_FALL) ** 1.6;
      const tall = (WALL_NEAR + (WALL_FAR - WALL_NEAR) * (d / this.wallLength)) * this.wallJag[c] * k;
      // (Its ends drawn in to nothing, not cut off square.)
      const end = Math.min(1, (c / (cols - 1)) * 6, ((cols - 1 - c) / (cols - 1)) * 4);
      const x = this.wallFeet[c * 3];
      const y = this.wallFeet[c * 3 + 1];
      const z = this.wallFeet[c * 3 + 2];
      pos.set([x, y, z, x, y + Math.max(0.01, tall * end), z], c * 6);
    }
    this.wall.updateVerticesData(VertexBuffer.PositionKind, pos);
  }

  /** Its shaders made ready before it's first needed (no hitch on the first slam). */
  warm() {
    this.slashMat.forceCompilation(this.slash);
    this.crackMat.forceCompilation(this.crack);
    this.wallMat.forceCompilation(this.wall);
    this.bits.isReady();
    this.chunks.isReady();
  }

  dispose() {
    this.bits.dispose();
    this.slash.dispose(false, true);
    this.crack.dispose(false, true);
    this.chunks.dispose();
    this.wall.dispose(false, true);
  }
}

/** The crack's glow: a jagged bright line down the strip's middle, a soft glow round it, fading out at its two ends. */
function crackTexture(scene: Scene): DynamicTexture {
  const w = 64;
  const h = 512;
  const tex = new DynamicTexture("rupture-crack-tex", { width: w, height: h }, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, w, h);
  const path = () => {
    ctx.beginPath();
    let x = w / 2;
    ctx.moveTo(x, 0);
    for (let y = 0; y <= h; y += 16) {
      x = w / 2 + (Math.random() - 0.5) * 14;
      ctx.lineTo(x, y);
    }
  };
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = "rgba(255,255,255,0.18)";
  ctx.lineWidth = 26;
  path();
  ctx.stroke();
  ctx.strokeStyle = "rgba(255,255,255,0.45)";
  ctx.lineWidth = 10;
  path();
  ctx.stroke();
  ctx.strokeStyle = "rgba(255,255,255,1)";
  ctx.lineWidth = 3;
  path();
  ctx.stroke();
  // (Its two ends faded away, not cut off.)
  ctx.globalCompositeOperation = "destination-in";
  const fade = ctx.createLinearGradient(0, 0, 0, h);
  fade.addColorStop(0, "rgba(0,0,0,0)");
  fade.addColorStop(0.06, "rgba(0,0,0,1)");
  fade.addColorStop(0.8, "rgba(0,0,0,1)");
  fade.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = "source-over";
  tex.update();
  tex.hasAlpha = true;
  return tex;
}

/** The wall of light's look: bright streaks rising from its foot, thinning and fading upward to a ragged crest. */
function wallTexture(scene: Scene): DynamicTexture {
  const w = 256;
  const h = 256;
  const tex = new DynamicTexture("rupture-wall-tex", { width: w, height: h }, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, w, h);
  // (v = 0 is its foot: drawn at the canvas's bottom — the texture's flipped as it's uploaded.)
  const base = ctx.createLinearGradient(0, h, 0, 0);
  base.addColorStop(0, "rgba(255,255,255,0.95)");
  base.addColorStop(0.35, "rgba(255,255,255,0.5)");
  base.addColorStop(0.85, "rgba(255,255,255,0.14)");
  base.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);
  // Streaks of brighter light shooting up it, each to its own height.
  for (let i = 0; i < 26; i++) {
    const x = Math.random() * w;
    const top = h * (0.05 + Math.random() * 0.55);
    const width = 2 + Math.random() * 7;
    const g = ctx.createLinearGradient(0, h, 0, top);
    g.addColorStop(0, "rgba(255,255,255,0.9)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x - width, h);
    ctx.lineTo(x, top);
    ctx.lineTo(x + width, h);
    ctx.fill();
  }
  // Its sides faded (the strip repeats along the line: no seam).
  tex.update();
  tex.hasAlpha = true;
  return tex;
}

/** A chunk of the ground: a rough, hard-edged shard. */
function chunkTexture(scene: Scene): DynamicTexture {
  const size = 32;
  const tex = new DynamicTexture("rupture-chunk-tex", size, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = "rgba(255,255,255,1)";
  ctx.beginPath();
  ctx.moveTo(6, 10);
  ctx.lineTo(17, 3);
  ctx.lineTo(28, 11);
  ctx.lineTo(25, 26);
  ctx.lineTo(11, 29);
  ctx.lineTo(3, 20);
  ctx.closePath();
  ctx.fill();
  // (A lit face and a shaded one.)
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.beginPath();
  ctx.moveTo(17, 16);
  ctx.lineTo(28, 11);
  ctx.lineTo(25, 26);
  ctx.lineTo(11, 29);
  ctx.closePath();
  ctx.fill();
  tex.update();
  tex.hasAlpha = true;
  return tex;
}

/**
 * The slash's look: a crescent standing up — thick and bright through its middle, curving and thinning to points at its foot and its
 * top, a soft glow round it and streaks trailing off its back edge. Its foot at the canvas's bottom (v = 0).
 */
function slashTexture(scene: Scene): DynamicTexture {
  const w = 128;
  const h = 256;
  const tex = new DynamicTexture("rupture-slash-tex", { width: w, height: h }, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, w, h);
  const crescent = (outer: number, inner: number) => {
    // The outer curve bowed out to the right (its leading edge), the inner one less: between them, the blade.
    ctx.beginPath();
    ctx.moveTo(w * 0.3, h);
    ctx.quadraticCurveTo(w * (0.3 + outer), h * 0.5, w * 0.36, 0);
    ctx.quadraticCurveTo(w * (0.3 + inner), h * 0.5, w * 0.3, h);
    ctx.closePath();
    ctx.fill();
  };
  ctx.filter = "blur(6px)";
  ctx.fillStyle = "rgba(255,255,255,0.35)";
  crescent(0.85, 0.05);
  ctx.filter = "blur(2px)";
  ctx.fillStyle = "rgba(255,255,255,0.75)";
  crescent(0.7, 0.25);
  ctx.filter = "none";
  ctx.fillStyle = "rgba(255,255,255,1)";
  crescent(0.6, 0.42);
  // Streaks trailing off its back.
  ctx.strokeStyle = "rgba(255,255,255,0.4)";
  ctx.lineWidth = 2;
  for (let i = 0; i < 9; i++) {
    const y = h * (0.15 + 0.7 * Math.random());
    ctx.beginPath();
    ctx.moveTo(w * 0.42, y);
    ctx.lineTo(w * (0.05 + Math.random() * 0.15), y + (Math.random() - 0.5) * 10);
    ctx.stroke();
  }
  tex.update();
  tex.hasAlpha = true;
  return tex;
}
