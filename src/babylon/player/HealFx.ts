// src/babylon/player/HealFx.ts
// A leaf taking effect: light gathering on the ground under him, ribbons of it swirling up round him for a moment, a shaft of thin rays
// over his head with a four-pointed star at its heart, and little star sparkles rising through it. Every leaf the same, each in its own
// colour; it stays with him as he moves. One set of meshes, drawn only while it plays; made the first time it's used.

import { Color3, Color4, DynamicTexture, Mesh, MeshBuilder, ParticleSystem, type Scene, StandardMaterial, Texture, Vector3, VertexData } from "@babylonjs/core";
import { QUALITY } from "../core/Quality";

/** A leaf's light, by the strain's colour name (content/items/strains). */
const COLOURS: Record<string, Color3> = {
  emerald: new Color3(0.36, 1, 0.42),
  blue: new Color3(0.22, 0.52, 1),
  purple: new Color3(0.68, 0.32, 1),
  orange: new Color3(1, 0.55, 0.1),
  red: new Color3(1, 0.16, 0.14),
  pink: new Color3(1, 0.38, 0.72),
  sky: new Color3(0.36, 0.76, 1),
  amber: new Color3(1, 0.72, 0.2),
  violet: new Color3(0.68, 0.42, 1),
  lime: new Color3(0.78, 1, 0.22),
  stone: new Color3(1, 0.5, 0.26),
  slate: new Color3(0.9, 0.95, 1),
};

const LIFE = 0.95;
const RIBBONS = 3;
const SEGMENTS = 22;
const RAYS = 6;
/** How high the ribbons climb (m), and how wide round him they swing: wide at his feet, closing in as they rise. */
const CLIMB = 2.1;
const WIDE = 0.95;
const NARROW = 0.42;
/** How many times round each goes along its length, and how fast it turns (rad/s). */
const TURNS = 1.15;
const SPIN = 7.5;
const STAR_HEIGHT = 2.6;

function additive(scene: Scene, name: string, tex: DynamicTexture): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = Color3.Black();
  m.specularColor = Color3.Black();
  m.disableLighting = true;
  m.disableDepthWrite = true;
  m.backFaceCulling = false;
  m.opacityTexture = tex;
  m.alphaMode = 1;
  return m;
}

function canvasTexture(scene: Scene, name: string, w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): DynamicTexture {
  const tex = new DynamicTexture(name, { width: w, height: h }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, w, h);
  draw(ctx);
  tex.hasAlpha = true;
  tex.update();
  return tex;
}

/** Soft from the middle out. */
function softDisc(scene: Scene): DynamicTexture {
  return canvasTexture(scene, "heal-soft", 128, 128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "rgba(255,255,255,0.9)");
    g.addColorStop(0.45, "rgba(255,255,255,0.32)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  });
}

/** A ribbon's face: long wisps side by side, feathered at their ends and edges — brushed light, not a flat band. */
function wispTexture(scene: Scene): DynamicTexture {
  return canvasTexture(scene, "heal-wisp", 256, 64, (ctx) => {
    for (let i = 0; i < 26; i++) {
      const y = 6 + Math.random() * 52;
      const from = Math.random() * 110;
      const to = from + 90 + Math.random() * 140;
      const g = ctx.createLinearGradient(from, 0, to, 0);
      const a = 0.28 + Math.random() * 0.55;
      g.addColorStop(0, "rgba(255,255,255,0)");
      g.addColorStop(0.5, `rgba(255,255,255,${a})`);
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.strokeStyle = g;
      ctx.lineWidth = 0.8 + Math.random() * 3.2;
      ctx.beginPath();
      ctx.moveTo(from, y);
      ctx.bezierCurveTo(from + 50, y + (Math.random() - 0.5) * 12, to - 50, y + (Math.random() - 0.5) * 12, to, y + (Math.random() - 0.5) * 8);
      ctx.stroke();
    }
  });
}

/** A four-pointed star: long thin points, a hot middle. */
function starTexture(scene: Scene, name: string, size: number): DynamicTexture {
  return canvasTexture(scene, name, size, size, (ctx) => {
    const c = size / 2;
    const glow = ctx.createRadialGradient(c, c, 0, c, c, c * 0.32);
    glow.addColorStop(0, "rgba(255,255,255,1)");
    glow.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, size);
    // (Two long slivers crossed: all point, hardly any body.)
    ctx.fillStyle = "#fff";
    const w = size * 0.016;
    for (const turn of [0, Math.PI / 2]) {
      ctx.save();
      ctx.translate(c, c);
      ctx.rotate(turn);
      ctx.beginPath();
      ctx.moveTo(0, -c);
      ctx.lineTo(w, 0);
      ctx.lineTo(0, c);
      ctx.lineTo(-w, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  });
}

/** A thin upright shaft: bright up its middle, gone at both ends. */
function rayTexture(scene: Scene): DynamicTexture {
  return canvasTexture(scene, "heal-ray", 32, 128, (ctx) => {
    const across = ctx.createLinearGradient(0, 0, 32, 0);
    across.addColorStop(0, "rgba(255,255,255,0)");
    across.addColorStop(0.5, "rgba(255,255,255,0.75)");
    across.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = across;
    ctx.fillRect(0, 0, 32, 128);
    ctx.globalCompositeOperation = "destination-in";
    const along = ctx.createLinearGradient(0, 0, 0, 128);
    along.addColorStop(0, "rgba(0,0,0,0)");
    along.addColorStop(0.45, "rgba(0,0,0,1)");
    along.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = along;
    ctx.fillRect(0, 0, 32, 128);
  });
}

export class HealFx {
  private root: Mesh;
  private pool: Mesh[] = [];
  private ribbon: Mesh;
  private ribbonMat: StandardMaterial;
  private pos: Float32Array;
  private colors: Float32Array;
  private disc: Mesh;
  private discMat: StandardMaterial;
  private arc: Mesh;
  private arcMat: StandardMaterial;
  private star: Mesh;
  private starMat: StandardMaterial;
  private flare: Mesh;
  private rays: { mesh: Mesh; side: number; depth: number; tall: number }[] = [];
  private rayMat: StandardMaterial;
  private sparkles: ParticleSystem;
  private t = LIFE;
  private spin = 0;

  constructor(scene: Scene) {
    this.root = new Mesh("heal-fx", scene);
    this.root.setEnabled(false);
    const flat = (mesh: Mesh) => {
      mesh.rotation.x = Math.PI / 2;
      mesh.parent = this.root;
      mesh.isPickable = false;
      mesh.alwaysSelectAsActiveMesh = true;
      this.pool.push(mesh);
      return mesh;
    };
    const soft = softDisc(scene);
    // The glow on the ground, and the bright arc swept round its rim.
    this.discMat = additive(scene, "heal-disc-mat", soft);
    this.disc = flat(MeshBuilder.CreatePlane("heal-disc", { size: 2 }, scene));
    this.disc.material = this.discMat;
    const arcTex = canvasTexture(scene, "heal-arc", 256, 256, (ctx) => {
      ctx.lineCap = "round";
      for (let i = 0; i < 9; i++) {
        const start = -0.4 + Math.random() * 0.5;
        const len = 1.7 + Math.random() * 1.9;
        ctx.strokeStyle = `rgba(255,255,255,${0.25 + Math.random() * 0.6})`;
        ctx.lineWidth = 1 + Math.random() * 4;
        ctx.beginPath();
        ctx.arc(128, 128, 112 + Math.random() * 10, start, start + len);
        ctx.stroke();
      }
    });
    this.arcMat = additive(scene, "heal-arc-mat", arcTex);
    this.arc = flat(MeshBuilder.CreatePlane("heal-arc", { size: 2 }, scene));
    this.arc.material = this.arcMat;

    // The ribbons: rebuilt each frame as they turn.
    const rows = SEGMENTS + 1;
    const vertices = RIBBONS * rows * 2;
    this.pos = new Float32Array(vertices * 3);
    this.colors = new Float32Array(vertices * 4);
    const uvs = new Float32Array(vertices * 2);
    const indices: number[] = [];
    for (let r = 0; r < RIBBONS; r++) {
      const base = r * rows * 2;
      for (let i = 0; i < rows; i++) {
        const v = base + i * 2;
        uvs[v * 2] = i / SEGMENTS;
        uvs[v * 2 + 1] = 0;
        uvs[(v + 1) * 2] = i / SEGMENTS;
        uvs[(v + 1) * 2 + 1] = 1;
        if (i < SEGMENTS) indices.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
      }
    }
    this.ribbon = new Mesh("heal-ribbons", scene);
    const data = new VertexData();
    data.positions = this.pos;
    data.colors = this.colors;
    data.uvs = uvs;
    data.indices = indices;
    data.applyToMesh(this.ribbon, true);
    this.ribbonMat = additive(scene, "heal-ribbon-mat", wispTexture(scene));
    this.ribbon.material = this.ribbonMat;
    this.ribbon.hasVertexAlpha = true;
    this.ribbon.isPickable = false;
    this.ribbon.alwaysSelectAsActiveMesh = true;
    this.ribbon.parent = this.root;
    this.pool.push(this.ribbon);

    // The shaft of rays and the star at its heart, with a long flat flare across it.
    this.rayMat = additive(scene, "heal-ray-mat", rayTexture(scene));
    for (let i = 0; i < RAYS; i++) {
      const mesh = MeshBuilder.CreatePlane(`heal-ray-${i}`, { width: 1, height: 1 }, scene);
      mesh.billboardMode = Mesh.BILLBOARDMODE_Y;
      mesh.material = this.rayMat;
      mesh.parent = this.root;
      mesh.isPickable = false;
      mesh.alwaysSelectAsActiveMesh = true;
      this.pool.push(mesh);
      this.rays.push({ mesh, side: (i / (RAYS - 1) - 0.5) * 0.85 + (Math.random() - 0.5) * 0.1, depth: (Math.random() - 0.5) * 0.3, tall: 2.2 + Math.random() * 1.6 });
    }
    this.starMat = additive(scene, "heal-star-mat", starTexture(scene, "heal-star", 256));
    this.star = MeshBuilder.CreatePlane("heal-star", { size: 1 }, scene);
    this.star.billboardMode = Mesh.BILLBOARDMODE_ALL;
    this.star.material = this.starMat;
    this.star.parent = this.root;
    this.star.isPickable = false;
    this.star.alwaysSelectAsActiveMesh = true;
    this.pool.push(this.star);
    this.flare = MeshBuilder.CreatePlane("heal-flare", { size: 1 }, scene);
    this.flare.billboardMode = Mesh.BILLBOARDMODE_ALL;
    const flareMat = additive(scene, "heal-flare-mat", soft);
    this.flare.material = flareMat;
    this.flare.parent = this.root;
    this.flare.isPickable = false;
    this.flare.alwaysSelectAsActiveMesh = true;
    this.pool.push(this.flare);

    this.sparkles = new ParticleSystem("heal-sparkles", Math.round(48 * QUALITY.particleScale), scene);
    this.sparkles.particleTexture = starTexture(scene, "heal-sparkle", 48);
    this.sparkles.particleTexture.wrapU = this.sparkles.particleTexture.wrapV = Texture.CLAMP_ADDRESSMODE;
    this.sparkles.emitter = new Vector3();
    this.sparkles.minEmitBox = new Vector3(-0.75, 0, -0.75);
    this.sparkles.maxEmitBox = new Vector3(0.75, 2, 0.75);
    this.sparkles.direction1 = new Vector3(-0.1, 1, -0.1);
    this.sparkles.direction2 = new Vector3(0.1, 1, 0.1);
    this.sparkles.minEmitPower = 0.5;
    this.sparkles.maxEmitPower = 1.3;
    this.sparkles.minSize = 0.08;
    this.sparkles.maxSize = 0.2;
    this.sparkles.minLifeTime = 0.35;
    this.sparkles.maxLifeTime = 0.75;
    this.sparkles.blendMode = ParticleSystem.BLENDMODE_ADD;
    this.sparkles.emitRate = 0;
    this.sparkles.colorDead = new Color4(0, 0, 0, 0);
    this.sparkles.targetStopDuration = 0.1;
  }

  /** Plays it, in the light of `colour` (a strain's colour name). */
  play(colour: string) {
    const c = COLOURS[colour] ?? COLOURS.emerald;
    for (const m of [this.discMat, this.arcMat, this.ribbonMat, this.rayMat, this.flare.material as StandardMaterial]) (m as StandardMaterial).emissiveColor = c;
    // (The star's heart nearly white, as the light's own.)
    this.starMat.emissiveColor = Color3.Lerp(c, Color3.White(), 0.55);
    this.t = 0;
    this.spin = Math.random() * Math.PI * 2;
    this.root.setEnabled(true);
    const bright = Color3.Lerp(c, Color3.White(), 0.4);
    this.sparkles.color1 = new Color4(bright.r, bright.g, bright.b, 1);
    this.sparkles.color2 = new Color4(c.r, c.g, c.b, 1);
    this.sparkles.manualEmitCount = Math.round(26 * QUALITY.particleScale);
    this.sparkles.reset();
    this.sparkles.start();
  }

  /** Each frame, with where his feet are. */
  update(dt: number, feet: Vector3) {
    if (this.t >= LIFE) return;
    this.t += dt;
    if (this.t >= LIFE) {
      this.root.setEnabled(false);
      return;
    }
    const u = this.t / LIFE;
    this.spin += SPIN * dt * (1 - u * 0.55); // (slowing as it fades)
    this.root.position.copyFrom(feet);
    (this.sparkles.emitter as Vector3).copyFrom(feet);
    const fade = Math.min(1, u / 0.1) * (u > 0.55 ? 1 - (u - 0.55) / 0.45 : 1);

    this.disc.position.y = 0.07;
    this.disc.scaling.setAll(0.75 + 0.55 * Math.min(1, u * 3));
    this.disc.visibility = 0.65 * fade;
    this.arc.position.y = 0.09;
    this.arc.rotation.y = this.spin * 0.8;
    this.arc.scaling.setAll(0.65 + 0.65 * Math.min(1, u * 2.4));
    this.arc.visibility = fade;

    this.buildRibbons(u, fade);

    const rise = Math.min(1, u * 2.5);
    for (const r of this.rays) {
      const tall = r.tall * rise;
      r.mesh.scaling.set(0.14, tall, 1);
      r.mesh.position.set(r.side, 1.05 + tall / 2, r.depth);
      r.mesh.visibility = 0.55 * fade;
    }
    // The star comes up at once and goes first.
    const pop = u < 0.18 ? u / 0.18 : Math.max(0, 1 - (u - 0.18) / 0.5);
    this.star.position.y = STAR_HEIGHT;
    this.star.scaling.setAll(0.3 + 1.5 * pop);
    this.star.visibility = pop;
    this.flare.position.y = STAR_HEIGHT;
    this.flare.scaling.set(2.4 * pop, 0.075, 1);
    this.flare.visibility = pop;
  }

  /** Each ribbon a stretch of a rising helix, winding on as time goes: climbing with it, feathered at both its ends. */
  private buildRibbons(u: number, fade: number) {
    let v = 0;
    let c = 0;
    const climb = 0.15 + 0.85 * Math.min(1, u * 1.7);
    for (let r = 0; r < RIBBONS; r++) {
      const phase = (r / RIBBONS) * Math.PI * 2 + this.spin;
      const low = (r / RIBBONS) * 0.4;
      for (let i = 0; i <= SEGMENTS; i++) {
        const s = i / SEGMENTS;
        const at = low + (1 - low) * s;
        const height = at * CLIMB * climb + 0.1;
        const radius = WIDE + (NARROW - WIDE) * Math.pow(at, 0.7);
        const a = phase + s * TURNS * Math.PI * 2;
        const sn = Math.sin(a);
        const cs = Math.cos(a);
        // Broad and flattish: the band tilts out and up as a wisp of cloud does.
        const half = 0.11 + 0.14 * Math.sin(s * Math.PI);
        const alpha = fade * Math.sin(s * Math.PI);
        for (const side of [-1, 1]) {
          this.pos[v++] = sn * (radius + side * half);
          this.pos[v++] = height + side * half * 0.55;
          this.pos[v++] = cs * (radius + side * half);
          this.colors[c++] = 1;
          this.colors[c++] = 1;
          this.colors[c++] = 1;
          this.colors[c++] = alpha;
        }
      }
    }
    this.ribbon.updateVerticesData("position", this.pos);
    this.ribbon.updateVerticesData("color", this.colors);
  }

  dispose() {
    this.pool.forEach((m) => m.dispose(false, true));
    this.root.dispose();
    this.sparkles.dispose();
  }
}
