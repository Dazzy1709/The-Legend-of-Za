// src/babylon/combat/IceFx.ts
// The look of all his ice — the ice magic, the frost weapons, the frost staff (the user's reference, 2026-12-23): thick cut crystals,
// pale blue-white and veined, fanned outward out of a glow at their foot, crumbling away at the end rather than sinking; a cold bright
// mist that comes first; a web of frost needles left lit on the ground; and four-pointed glitter, a few of it pink, hanging in the air
// long after. One of these a scene, shared by every ice attack: the crystals are instances of three shapes (three draws for all of
// them), the glitter and the mist one particle system each. Only the look; the damage is dealt by whoever sets it off.

import {
  type AbstractMesh,
  Color3,
  Color4,
  DynamicTexture,
  type InstancedMesh,
  type Material,
  Matrix,
  Mesh,
  MeshBuilder,
  ParticleSystem,
  type Scene,
  StandardMaterial,
  Vector3,
  VertexData,
} from "@babylonjs/core";
import { QUALITY } from "../core/Quality";
import { sampleGroundHeight } from "../world/TerrainBuilder";
import { ask, canvas, CrumblePlugin, drape, feed, type Queued, queued } from "./fxKit";

/** Crystals of its own standing at once at most (see grow), and frost webs lying. */
const CRYSTALS = 56;
const WEBS = 6;
/** How long a crystal takes to shoot up, and the share of its life over which it crumbles away. */
const RISE = 0.09;
const CRUMBLE = 0.45;

// ---------- The crystals' shape ----------

/** Always the same shapes: a little run of random numbers from a seed. */
function dice(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

/**
 * One shard's facets into `out`: six-sided, narrow at its foot, thickest a third of the way up, drawn out to a point thrown off to one
 * side. Its foot at (x, y0, z), `r` thick, `h` high, its point `ox`, `oz` off.
 */
function shard(out: { pos: number[]; uv: number[]; col: number[]; idx: number[]; nor: number[] }, rnd: () => number, x: number, y0: number, z: number, r: number, h: number, ox: number, oz: number) {
  const sides = 6;
  const levels: [number, number][] = [
    [0, 0.72],
    [0.3, 1],
    [0.68, 0.62],
  ];
  const wobble = Array.from({ length: sides }, () => 0.78 + rnd() * 0.44);
  const turn = rnd() * 6;
  const at = (l: number, i: number): Vector3 => {
    const [t, w] = levels[l];
    const a = turn + ((i % sides) / sides) * Math.PI * 2;
    const k = r * w * wobble[i % sides];
    // (Bowed: further off its foot the higher up.)
    return new Vector3(x + ox * t * t + Math.cos(a) * k, y0 + h * (t + (l ? (wobble[(i + 2) % sides] - 1) * 0.16 : 0)), z + oz * t * t + Math.sin(a) * k * 0.78);
  };
  const tip = new Vector3(x + ox, y0 + h, z + oz);
  const face = (a: Vector3, b: Vector3, c: Vector3, u: number, light: number) => {
    let n = Vector3.Cross(a.subtract(b), c.subtract(b)).normalize();
    const t = ((a.y + b.y + c.y) / 3 - y0) / h;
    const out0 = new Vector3((a.x + b.x + c.x) / 3 - x - ox * t * t, 0, (a.z + b.z + c.z) / 3 - z - oz * t * t);
    if (Vector3.Dot(n, out0) < 0) {
      [b, c] = [c, b];
      n = n.scale(-1);
    }
    for (const p of [a, b, c]) {
      out.idx.push(out.pos.length / 3);
      out.pos.push(p.x, p.y, p.z);
      out.nor.push(n.x, n.y, n.z);
      out.uv.push(u + (p.x - x) * 0.35 + (p.z - z) * 0.35, Math.max(0.01, Math.min(0.99, p.y + 0.5)));
      out.col.push(light * 0.95, light, Math.min(1.08, light * 1.06), 1);
    }
  };
  for (let i = 0; i < sides; i++) {
    const u = i / sides;
    // (Each side its own shade, painted in: they read as cut faces by night too, with no sun to tell them apart.)
    const light = 0.66 + 0.36 * (0.5 + 0.5 * Math.cos(turn + (i / sides) * Math.PI * 2)) + rnd() * 0.08;
    for (let l = 0; l < 2; l++) {
      const l1 = light * (0.94 + rnd() * 0.12);
      face(at(l, i), at(l + 1, i), at(l + 1, i + 1), u, l1);
      face(at(l, i), at(l + 1, i + 1), at(l, i + 1), u, l1);
    }
    face(at(2, i), tip, at(2, i + 1), u, light * 1.05);
  }
}

/** A crystal: a great shard and two small ones at its foot, in a unit box (its middle at the origin, its point up). */
function crystalData(seed: number, alone = false): VertexData {
  const rnd = dice(seed);
  const out = { pos: [] as number[], uv: [] as number[], col: [] as number[], idx: [] as number[], nor: [] as number[] };
  const bow = alone ? 0 : 0.35 + rnd() * 0.25;
  shard(out, rnd, 0, -0.5, 0, alone ? 0.5 : 0.42, 1, bow, 0);
  if (!alone)
    for (const side of [-1, 1]) {
      const a = side * (1.1 + rnd() * 0.8);
      const x = Math.cos(a) * 0.32;
      const z = Math.sin(a) * 0.32;
      shard(out, rnd, x, -0.5, z, 0.22 + rnd() * 0.08, 0.34 + rnd() * 0.24, Math.cos(a) * 0.45, Math.sin(a) * 0.45);
    }
  const data = new VertexData();
  data.positions = out.pos;
  data.normals = out.nor;
  data.uvs = out.uv;
  data.colors = out.col;
  data.indices = out.idx;
  return data;
}

// ---------- One a scene ----------

interface Crystal {
  mesh: InstancedMesh;
  x: number;
  z: number;
  ground: number;
  size: number;
  height: number;
  wait: number;
  t: number;
  life: number;
}

const scenes = new WeakMap<Scene, IceFx>();

export class IceFx {
  /** This scene's own (made the first time it's asked for). */
  static of(scene: Scene): IceFx {
    let fx = scenes.get(scene);
    if (!fx) scenes.set(scene, (fx = new IceFx(scene)));
    return fx;
  }

  readonly crystalMaterial: StandardMaterial;
  /** Eight glints in a row, one of them pink (see stars). */
  private glintTex: DynamicTexture;
  private cloudTex: DynamicTexture;
  private masters: Mesh[] = [];
  private spikeMaster: Mesh | null = null;
  private crystals: Crystal[] = [];
  private webs: { mesh: Mesh; t: number; life: number; radius: number }[] = [];
  private webMat: StandardMaterial | null = null;
  private stars: Queued;
  private mist: Queued;
  private made = 0;

  private constructor(private scene: Scene) {
    this.crystalMaterial = crystalMaterial(scene);
    this.glintTex = glintTexture(scene);
    this.cloudTex = cloudTexture(scene);
    for (let i = 0; i < 3; i++) this.masters.push(this.master(`ice-crystal-${i}`, crystalData(911 + i * 77)));

    const stars = new ParticleSystem("ice-glitter", Math.round(700 * QUALITY.particleScale), scene);
    this.glint(stars, 0.1, 0.34);
    stars.minLifeTime = 0.7;
    stars.maxLifeTime = 2;
    stars.gravity = new Vector3(0, 0.12, 0); // (hanging, drifting up a little)
    stars.addVelocityGradient(0, 1);
    stars.addVelocityGradient(0.3, 0.22);
    stars.addVelocityGradient(1, 0.1);
    this.stars = queued(stars, 0.5);

    const mist = new ParticleSystem("ice-mist", Math.round(240 * QUALITY.particleScale), scene);
    mist.particleTexture = this.cloudTex;
    mist.minLifeTime = 0.45;
    mist.maxLifeTime = 1.05;
    mist.minInitialRotation = 0;
    mist.maxInitialRotation = Math.PI * 2;
    mist.minAngularSpeed = -0.5;
    mist.maxAngularSpeed = 0.5;
    // (White-hot with cold where it bursts, blue as it thins.)
    mist.addColorGradient(0, new Color4(0.7, 0.86, 1, 0));
    mist.addColorGradient(0.08, new Color4(0.7, 0.86, 1, 0.42));
    mist.addColorGradient(0.4, new Color4(0.45, 0.66, 1, 0.2));
    mist.addColorGradient(1, new Color4(0.25, 0.42, 0.9, 0));
    // (A size gradient's the size itself, in metres — it takes the place of minSize and maxSize.)
    mist.addSizeGradient(0, 0.9, 1.5);
    mist.addSizeGradient(0.3, 1.9, 3.2);
    mist.addSizeGradient(1, 2.6, 4.4);
    mist.addVelocityGradient(0, 1);
    mist.addVelocityGradient(0.4, 0.3);
    mist.addVelocityGradient(1, 0.1);
    mist.blendMode = ParticleSystem.BLENDMODE_ADD; // (lit from within: cold light, not smoke)
    this.mist = queued(mist, 0.08);

    const tick = scene.onBeforeRenderObservable.add(() => this.update(Math.min(0.05, scene.getEngine().getDeltaTime() / 1000) * (scene.animationTimeScale ?? 1)));
    scene.onDisposeObservable.addOnce(() => {
      scene.onBeforeRenderObservable.remove(tick);
      scenes.delete(scene);
    });
  }

  // ---------- What the ice attacks use ----------

  /** A crystal to move about as its owner likes: a unit tall and wide, its middle at its place. See melt. */
  crystal(name: string): InstancedMesh {
    return this.instance(this.masters[this.made++ % this.masters.length], name);
  }

  /** A single straight shard, a point at its top: the ones that fly. */
  spike(name: string): InstancedMesh {
    this.spikeMaster ??= this.master("ice-spike", crystalData(4242, true));
    return this.instance(this.spikeMaster, name);
  }

  /** How much of a crystal is left (1 whole … 0 crumbled away). */
  melt(mesh: InstancedMesh, left: number) {
    (mesh.instancedBuffers.color as Color4).a = left;
  }

  /**
   * A crystal thrust up out of the ground at (`x`, `z`) in `wait` s, `size` m thick and `height` m tall, leaning over toward `yaw` by
   * `lean` (radians), and crumbled away after `life` s. (With every one of them up already, none.)
   */
  grow(x: number, z: number, size: number, height: number, yaw: number, lean: number, life = 1.3, wait = 0, y?: number) {
    let c = this.crystals.find((k) => k.t >= k.life);
    if (!c) {
      if (this.crystals.length >= CRYSTALS) return;
      c = { mesh: this.crystal(`ice-grown-${this.crystals.length}`), x, z, ground: 0, size, height, wait, t: 0, life };
      this.crystals.push(c);
    }
    c.x = x;
    c.z = z;
    c.ground = sampleGroundHeight(x, z, y);
    c.size = size;
    c.height = height;
    c.wait = wait;
    c.t = 0;
    c.life = life;
    IceFx.lean(c.mesh, yaw, lean);
    this.melt(c.mesh, 1);
    c.mesh.setEnabled(false);
  }

  /** Tips a crystal over toward `yaw` by `lean`, its own bow bending the same way. */
  static lean(mesh: AbstractMesh, yaw: number, lean: number) {
    // (Its bow's along its +x: turned to `yaw`, then tipped that way — about its own z.)
    mesh.rotation.set(0, yaw - Math.PI / 2, -lean);
  }

  /** A crystal standing on the ground at (`x`, `ground`, `z`), `k` (0..1) of its height up, along the way it leans. */
  static stand(mesh: AbstractMesh, x: number, ground: number, z: number, size: number, height: number, k: number) {
    const h = Math.max(0.01, height * k);
    mesh.scaling.set(size, h, size);
    // (Its foot on its spot, a little sunk: its middle half its height off along its own way up.)
    const lean = -mesh.rotation.z;
    const yaw = mesh.rotation.y + Math.PI / 2;
    const half = h * 0.5 - 0.12;
    mesh.position.set(x + Math.sin(yaw) * Math.sin(lean) * half, ground + Math.cos(lean) * half, z + Math.cos(yaw) * Math.sin(lean) * half);
  }

  /** A ring of crystals round `at`, fanned outward: `count` of them between `inner` and `outer` m off, up to `height` m tall. */
  fan(at: Vector3, inner: number, outer: number, count: number, height: number, life = 1.4) {
    const off = Math.random() * 6;
    for (let i = 0; i < count; i++) {
      const a = off + ((i + Math.random() * 0.7) / count) * Math.PI * 2;
      const r = inner + Math.random() * (outer - inner);
      const h = height * (0.5 + Math.random() * 0.5);
      this.grow(at.x + Math.sin(a) * r, at.z + Math.cos(a) * r, h * (0.3 + Math.random() * 0.12), h, a, 0.4 + Math.random() * 0.4, life * (0.8 + Math.random() * 0.4), 0.03 + Math.random() * 0.07, at.y);
    }
  }

  /** Glitter: `count` glints born where `place` puts each, thrown out at `speed` m/s, then hanging. */
  glitter(count: number, place: (out: Vector3) => void, speed = 1) {
    ask(this.stars, count, place, speed);
  }

  /** Cold bright mist: `count` puffs of it. */
  fog(count: number, place: (out: Vector3) => void, speed = 0.8) {
    ask(this.mist, count, place, speed);
  }

  /** Somewhere on the ground within `radius` of `at`, up to `up` m over it: for glitter and fog. */
  static around(at: Vector3, radius: number, up: number, low = 0.1): (out: Vector3) => void {
    const { x, y, z } = at;
    return (out) => {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * radius;
      const px = x + Math.cos(a) * r;
      const pz = z + Math.sin(a) * r;
      out.set(px, sampleGroundHeight(px, pz, y) + low + Math.random() * up, pz);
    };
  }

  /** The web of frost needles left lit on the ground round `at`, spreading out to `radius`, crumbling away by `life` s. */
  web(at: Vector3, radius: number, life = 2) {
    let w = this.webs.find((k) => k.t >= k.life);
    if (!w && this.webs.length < WEBS) this.webs.push((w = this.makeWeb(this.webs.length)));
    w ??= this.webs.reduce((a, b) => (b.life - b.t < a.life - a.t ? b : a));
    drape(w.mesh, at, radius, 0.14);
    w.t = 0;
    w.life = life;
    w.radius = radius;
    w.mesh.visibility = 0.02;
    w.mesh.setEnabled(true);
  }

  /** Makes a particle system's sparks these glints: each one of the eight, `min` to `max` m across, twinkling as it goes. */
  glint(ps: ParticleSystem, min: number, max: number) {
    ps.particleTexture = this.glintTex;
    ps.isAnimationSheetEnabled = true;
    ps.spriteCellWidth = 64;
    ps.spriteCellHeight = 64;
    ps.startSpriteCellID = 0;
    ps.endSpriteCellID = 7;
    ps.spriteRandomStartCell = true;
    ps.spriteCellChangeSpeed = 0;
    ps.color1 = new Color4(1, 1, 1, 1);
    ps.color2 = new Color4(0.78, 0.9, 1, 1);
    ps.colorDead = new Color4(0.6, 0.78, 1, 0);
    ps.minAngularSpeed = -0.8;
    ps.maxAngularSpeed = 0.8;
    for (const g of [...(ps.getSizeGradients() ?? [])]) ps.removeSizeGradient(g.gradient);
    for (const [t, k] of [
      [0, 0.3],
      [0.15, 1],
      [0.4, 0.5],
      [0.6, 0.95],
      [1, 0],
    ])
      ps.addSizeGradient(t, min * k, max * k);
    ps.blendMode = ParticleSystem.BLENDMODE_ADD;
  }

  /** Its puffy cloud, for a particle system of someone else's. */
  get cloud(): DynamicTexture {
    return this.cloudTex;
  }

  /** The ice a foe's frozen in: a rough clear lump round it, crystals bursting out at its feet. Its middle 1.1 m over the ground. */
  block(name: string, shell: Material): Mesh {
    const out = new Mesh(name, this.scene);
    crystalData(1337, true).applyToMesh(out);
    out.bakeTransformIntoVertices(Matrix.Scaling(1.55, 2.75, 1.55).multiply(Matrix.Translation(0, 0.25, 0)));
    out.material = shell;
    out.isPickable = false;
    const parts = Array.from({ length: 7 }, (_, i) => {
      const a = (i / 7) * Math.PI * 2 + (i % 2) * 0.3;
      const h = 0.65 + ((i * 37) % 10) * 0.055;
      const m = new Mesh(`${name}-foot`, this.scene);
      crystalData(911 + (i % 3) * 77).applyToMesh(m);
      IceFx.lean(m, a, 0.55);
      IceFx.stand(m, Math.sin(a) * 0.45, -1.1, Math.cos(a) * 0.45, h * 0.42, h, 1);
      return m;
    });
    const foot = Mesh.MergeMeshes(parts, true)!;
    foot.name = `${name}-foot`;
    foot.material = this.crystalMaterial;
    foot.isPickable = false;
    foot.parent = out;
    return out;
  }

  /** Its shaders ready before they're first needed (while the world loads). */
  warm() {
    for (const m of this.masters) this.crystalMaterial.forceCompilation(m, undefined, { useInstances: true });
    if (!this.webs.length) this.webs.push(this.makeWeb(0));
    this.webMat!.forceCompilation(this.webs[0].mesh);
    this.stars.ps.isReady();
    this.mist.ps.isReady();
  }

  /** Everything of it put away at once. */
  clear() {
    for (const c of this.crystals) {
      c.t = c.life;
      c.mesh.setEnabled(false);
    }
    for (const w of this.webs) {
      w.t = w.life;
      w.mesh.setEnabled(false);
    }
    this.stars.queue.length = this.mist.queue.length = 0;
  }

  // ---------- Each frame ----------

  private update(dt: number) {
    for (const c of this.crystals) {
      if (c.t >= c.life) continue;
      if (c.wait > 0) {
        c.wait -= dt;
        continue;
      }
      if (c.t === 0) c.mesh.setEnabled(true);
      c.t += dt;
      const up = Math.min(1, c.t / RISE);
      IceFx.stand(c.mesh, c.x, c.ground, c.z, c.size, c.height, up * (2 - up));
      this.melt(c.mesh, Math.min(1, (1 - c.t / c.life) / CRUMBLE));
      if (c.t >= c.life) c.mesh.setEnabled(false);
    }
    for (const w of this.webs) {
      if (w.t >= w.life) continue;
      w.t += dt;
      // (In with a flash as the cold lands; its thinnest needles going first.)
      w.mesh.visibility = Math.min(1, w.t / 0.1, Math.max(0, (1 - w.t / w.life) / 0.7)) || 0.001;
      if (w.t >= w.life) w.mesh.setEnabled(false);
    }
    feed(this.stars);
    feed(this.mist);
  }

  // ---------- Pieces ----------

  private master(name: string, data: VertexData): Mesh {
    const m = new Mesh(name, this.scene);
    data.applyToMesh(m);
    m.material = this.crystalMaterial;
    m.isPickable = false;
    m.registerInstancedBuffer("color", 4);
    m.instancedBuffers.color = new Color4(1, 1, 1, 1);
    m.setEnabled(false);
    return m;
  }

  private instance(master: Mesh, name: string): InstancedMesh {
    const mesh = master.createInstance(name);
    mesh.instancedBuffers.color = new Color4(1, 1, 1, 1);
    mesh.isPickable = false;
    mesh.metadata = { moves: true };
    mesh.setEnabled(false);
    return mesh;
  }

  private makeWeb(i: number) {
    if (!this.webMat) {
      const tex = needleTexture(this.scene);
      const m = new StandardMaterial("ice-web-mat", this.scene);
      m.disableLighting = true;
      m.diffuseColor = Color3.Black();
      m.specularColor = Color3.Black();
      m.emissiveTexture = tex;
      m.opacityTexture = tex;
      m.backFaceCulling = false;
      m.disableDepthWrite = true;
      m.alphaMode = 1;
      m.zOffset = -2;
      m.zOffsetUnits = -40;
      new CrumblePlugin(m, true);
      this.webMat = m;
    }
    const mesh = MeshBuilder.CreateGround(`ice-web-${i}`, { width: 2, height: 2, subdivisions: 16, updatable: true }, this.scene);
    mesh.material = this.webMat;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.metadata = { moves: true }; // (made while the world loads: without it, it's frozen where it was made — GameEngine)
    mesh.setEnabled(false);
    return { mesh, t: 0, life: 0, radius: 1 };
  }
}

// ---------- Painted ----------

/** Cloudy, veined ice: near white at its foot, where the light's in it; blue-grey marbling and fine white veins up it; a bright point. */
function crystalMaterial(scene: Scene): StandardMaterial {
  const S = 256;
  const tex = canvas(scene, "ice-crystal-tex", S, S, (ctx) => {
    const g = ctx.createLinearGradient(0, S, 0, 0);
    g.addColorStop(0, "#ffffff");
    g.addColorStop(0.16, "#e8f3ff");
    g.addColorStop(0.45, "#b9d6fb");
    g.addColorStop(0.8, "#c4dcfb");
    g.addColorStop(1, "#f4faff");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
    // (Everything drawn again a width to each side: it goes round.)
    const wrap = (draw: () => void) => {
      for (const s of [-S, 0, S]) {
        ctx.save();
        ctx.translate(s, 0);
        draw();
        ctx.restore();
      }
    };
    for (let i = 0; i < 46; i++) {
      const x = Math.random() * S;
      const y = Math.random() * S * 0.86;
      const r = 8 + Math.random() * 26;
      const tilt = (Math.random() - 0.5) * 1.2;
      const deep = Math.random() < 0.6;
      wrap(() => {
        ctx.translate(x, y);
        ctx.rotate(tilt);
        ctx.scale(0.5, 1.5);
        const b = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
        b.addColorStop(0, deep ? "rgba(70,108,186,0.62)" : "rgba(250,253,255,0.6)");
        b.addColorStop(1, deep ? "rgba(84,124,196,0)" : "rgba(250,253,255,0)");
        ctx.fillStyle = b;
        ctx.fillRect(-r, -r, r * 2, r * 2);
      });
    }
    ctx.lineCap = "round";
    for (let i = 0; i < 40; i++) {
      const pts = [[Math.random() * S, Math.random() * S]];
      let a = Math.PI / 2 + (Math.random() - 0.5) * 1.6;
      for (let k = 0; k < 6; k++) {
        a += (Math.random() - 0.5) * 1.1;
        const p = pts[pts.length - 1];
        pts.push([p[0] + Math.cos(a) * 13, p[1] + Math.sin(a) * 13]);
      }
      ctx.strokeStyle = Math.random() < 0.7 ? `rgba(255,255,255,${0.3 + Math.random() * 0.5})` : "rgba(70,108,180,0.35)";
      ctx.lineWidth = 0.7 + Math.random() * 1.3;
      wrap(() => {
        ctx.beginPath();
        pts.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.stroke();
      });
    }
  });
  tex.hasAlpha = false;
  const m = new StandardMaterial("ice-crystal-mat", scene);
  m.diffuseTexture = tex;
  m.diffuseColor = new Color3(0.42, 0.46, 0.5);
  // (Lit from within: it holds its colour by night.)
  m.emissiveColor = new Color3(0.64, 0.7, 0.8);
  m.specularColor = new Color3(0.5, 0.55, 0.6);
  m.specularPower = 60;
  m.transparencyMode = 0; // (solid, always: it's crumbled away in holes, never faded)
  new CrumblePlugin(m, false);
  return m;
}

/** The frost web: needles of ice thrown out every way, thick and bright in the middle, straggling out to a ragged edge, in a cold glow. */
function needleTexture(scene: Scene): DynamicTexture {
  return canvas(scene, "ice-web-tex", 512, 512, (ctx) => {
    const c = 256;
    const g = ctx.createRadialGradient(c, c, 0, c, c, 235);
    g.addColorStop(0, "rgba(150,195,255,0.6)");
    g.addColorStop(0.55, "rgba(95,145,240,0.32)");
    g.addColorStop(1, "rgba(70,115,220,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 512);
    paintNeedles(ctx, c, c, 225, 620);
  });
}

/** Frost needles over a disc (`cx`, `cy`, `r`): sprays of them, each from a point, more and brighter toward the middle. */
export function paintNeedles(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, count: number) {
  ctx.lineCap = "round";
  for (let i = 0; i < count / 5; i++) {
    const a = Math.random() * Math.PI * 2;
    const d = Math.random() ** 0.7 * r * 0.86;
    const x = cx + Math.cos(a) * d;
    const y = cy + Math.sin(a) * d;
    const near = 1 - d / r;
    for (let k = 0; k < 5; k++) {
      // (Mostly outward, some every way.)
      const b = Math.random() < 0.6 ? a + (Math.random() - 0.5) * 1.5 : Math.random() * Math.PI * 2;
      const len = r * (0.05 + Math.random() * 0.14);
      const ex = x + Math.cos(b) * len;
      const ey = y + Math.sin(b) * len;
      if (Math.hypot(ex - cx, ey - cy) > r) continue;
      const light = 0.35 + near * 0.45 + Math.random() * 0.2;
      const g = ctx.createLinearGradient(x, y, ex, ey);
      g.addColorStop(0, `rgba(245,251,255,${light})`);
      g.addColorStop(1, `rgba(170,208,255,${light * 0.25})`);
      ctx.strokeStyle = g;
      ctx.lineWidth = 0.7 + Math.random() * 1.7;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(ex, ey);
      ctx.stroke();
    }
  }
}

/** Eight four-pointed glints side by side: white and ice blue — and one a pale pink. */
function glintTexture(scene: Scene): DynamicTexture {
  return canvas(scene, "ice-glint-tex", 512, 64, (ctx) => {
    ["255,255,255", "205,228,255", "240,248,255", "255,255,255", "190,218,255", "225,240,255", "255,255,255", "246,196,250"].forEach((rgb, i) => {
      const c = i * 64 + 32;
      const halo = ctx.createRadialGradient(c, 32, 0, c, 32, 15);
      halo.addColorStop(0, `rgba(${rgb},0.55)`);
      halo.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = halo;
      ctx.fillRect(c - 16, 16, 32, 32);
      // (Its rays: a star drawn in on itself, thick enough to be seen small.)
      ctx.fillStyle = `rgba(${rgb},1)`;
      ctx.beginPath();
      ctx.moveTo(c, 3);
      for (let k = 0; k < 4; k++) {
        const a = -Math.PI / 2 + ((k + 1) / 4) * Math.PI * 2;
        ctx.quadraticCurveTo(c, 32, c + Math.cos(a) * 29, 32 + Math.sin(a) * 29);
      }
      ctx.fill();
      ctx.beginPath();
      ctx.arc(c, 32, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255,255,255,1)";
      ctx.fill();
    });
  });
}

/** A puff of mist with some body to it: soft lobes piled up, fading out all round. */
function cloudTexture(scene: Scene): DynamicTexture {
  return canvas(scene, "ice-cloud-tex", 128, 128, (ctx) => {
    for (let i = 0; i < 44; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.sqrt(Math.random()) * 36;
      const r = 10 + Math.random() * 17;
      const x = 64 + Math.cos(a) * d;
      const y = 64 + Math.sin(a) * d;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(255,255,255,${0.06 + Math.random() * 0.13})`);
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // (Its rim thinned away to nothing: no puff's edge to be seen.)
    ctx.globalCompositeOperation = "destination-in";
    const soft = ctx.createRadialGradient(64, 64, 8, 64, 64, 63);
    soft.addColorStop(0, "rgba(0,0,0,1)");
    soft.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = soft;
    ctx.fillRect(0, 0, 128, 128);
  });
}
