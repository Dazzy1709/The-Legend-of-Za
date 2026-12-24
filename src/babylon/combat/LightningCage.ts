// src/babylon/combat/LightningCage.ts
// Lightning magic's Q (content/magic's ELEMENT_POWER.thunder.cage): a small dome of crackling bars round him for a moment. Nothing gets through it: what's thrown at it goes back
// the way it came, and a blow struck at it comes back on whoever struck it. Whoever touches its bars is zapped, then slowed to a crawl for as long as they stay against it.

import { Color3, Color4, DynamicTexture, FresnelParameters, Mesh, MeshBuilder, ParticleSystem, type Scene, StandardMaterial, TransformNode, Vector3, VertexData } from "@babylonjs/core";
import { BoltFx } from "./BoltFx";
import { bodyAt, type Combatant } from "./CombatManager";
import { glow, painted, softDot, type MagicHost } from "./MagicPowers";
import { ELEMENT_POWER } from "../../content/magic";

const C = ELEMENT_POWER.thunder.cage;
const BLUE = new Color3(0.32, 0.5, 1);
const PALE = new Color3(0.72, 0.84, 1);
/** Shapes of the bars made ready (shown in turn, so the whole cage crackles), and how often they change (s). */
const SHAPES = 4;
const FLICKER = 0.045;
/** Up in a snap, gone in a snap (s). */
const OPEN_SECONDS = 0.12;
const SHATTER_SECONDS = 0.2;
/** Zaps jumping from its bars to whoever's touching them, at most. */
const ARCS = 6;
const FLASHES = 5;

const bodyRadius = (e: Combatant) => (e.bodyRadius ?? 0.5) * (e.sizeScale ?? 1);

/** A jagged line's two crossed bands (so it's seen from every side), pushed onto a mesh's lists. */
function pushBolt(positions: number[], indices: number[], points: Vector3[], width: number) {
  const base = positions.length / 3;
  points.forEach((p, i) => {
    const w = width * (0.75 + Math.random() * 0.5);
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    const along = next.subtract(prev).normalize();
    const side = Vector3.Cross(along, Math.abs(along.y) > 0.9 ? Vector3.Right() : Vector3.Up()).normalize();
    const out = Vector3.Cross(along, side).normalize();
    for (const q of [p.add(side.scale(w)), p.subtract(side.scale(w)), p.add(out.scale(w)), p.subtract(out.scale(w))]) positions.push(q.x, q.y, q.z);
    if (i < points.length - 1) {
      const v = base + i * 4;
      indices.push(v, v + 1, v + 4, v + 1, v + 5, v + 4, v + 2, v + 3, v + 6, v + 3, v + 7, v + 6);
    }
  });
}

export class LightningCage {
  private parts: {
    node: TransformNode;
    dome: Mesh;
    domeMat: StandardMaterial;
    bars: Mesh[];
    barMat: StandardMaterial;
    ring: Mesh;
    ringMat: StandardMaterial;
    shock: Mesh;
    shockMat: StandardMaterial;
    flashes: { mesh: Mesh; life: number }[];
    sparks: ParticleSystem;
  } | null = null;

  private at = new Vector3();
  private t = -1;
  private shatter = -1;
  private flicker = 0;
  private shown = 0;
  /** A blow's worth of his magic, as it was cast. */
  private blow = 0;
  private touching = new Map<Combatant, number>();
  private flare = 0;
  private arcUse: { enemy: Combatant; left: number }[] = [];
  private arcClock = 0;

  constructor(
    private host: MagicHost,
    private scene: Scene,
    private root: TransformNode,
  ) {}

  /** Whether it's standing now. */
  get up(): boolean {
    return this.t >= 0 && this.t < C.seconds;
  }

  private build() {
    const scene = this.scene;
    const node = new TransformNode("thunder-cage", scene);
    node.parent = this.root;
    // The skin between the bars: all but clear at its middle, light at its rim, an uneven crackle over it.
    const dome = MeshBuilder.CreateSphere("thunder-cage-dome", { diameter: 2, segments: 24, slice: 0.5 }, scene);
    const domeMat = new StandardMaterial("thunder-cage-dome-mat", scene);
    domeMat.diffuseColor = Color3.Black();
    domeMat.specularColor = Color3.Black();
    domeMat.emissiveTexture = crackleTexture(scene);
    domeMat.emissiveColor = new Color3(0.42, 0.62, 1);
    domeMat.disableLighting = true;
    domeMat.backFaceCulling = false;
    domeMat.disableDepthWrite = true;
    domeMat.alphaMode = 1;
    domeMat.opacityFresnelParameters = new FresnelParameters();
    domeMat.opacityFresnelParameters.leftColor = new Color3(0.34, 0.34, 0.34);
    domeMat.opacityFresnelParameters.rightColor = new Color3(0.03, 0.03, 0.03);
    domeMat.opacityFresnelParameters.power = 1.8;
    dome.material = domeMat;
    dome.parent = node;
    dome.isPickable = false;
    // The bars: lines of lightning up over it from the ground to its crown, and two hoops round it. Several shapes of it, shown by turns.
    const barMat = glow(scene, "thunder-cage-bar-mat", PALE, 1);
    barMat.backFaceCulling = false;
    barMat.disableDepthWrite = true;
    const bars = Array.from({ length: SHAPES }, (_, n) => {
      const positions: number[] = [];
      const indices: number[] = [];
      const jitter = () => (Math.random() - 0.5) * 0.085;
      const count = 8;
      for (let b = 0; b < count; b++) {
        const a = (b / count) * Math.PI * 2 + (n % 2 ? 0.03 : 0);
        const points: Vector3[] = [];
        const steps = 12;
        for (let i = 0; i <= steps; i++) {
          const up = (i / steps) * Math.PI * 0.5;
          const r = 1 + jitter() * (i === steps ? 0 : 1);
          const flat = Math.cos(up);
          const off = i === 0 || i === steps ? 0 : jitter() * 1.5;
          points.push(new Vector3(Math.cos(a + off) * flat * r, Math.sin(up) * r, Math.sin(a + off) * flat * r));
        }
        pushBolt(positions, indices, points, 0.0075);
      }
      for (const height of [0.36, 0.72]) {
        const points: Vector3[] = [];
        const steps = 40;
        const flat = Math.sqrt(1 - height * height);
        for (let i = 0; i <= steps; i++) {
          const a = (i / steps) * Math.PI * 2;
          const r = flat * (1 + (i % steps === 0 ? 0 : jitter() * 0.7));
          points.push(new Vector3(Math.cos(a) * r, height + (i % steps === 0 ? 0 : jitter() * 0.5), Math.sin(a) * r));
        }
        pushBolt(positions, indices, points, 0.006);
      }
      const mesh = new Mesh(`thunder-cage-bars-${n}`, scene);
      const data = new VertexData();
      data.positions = positions;
      data.indices = indices;
      data.applyToMesh(mesh);
      mesh.material = barMat;
      mesh.parent = node;
      mesh.isPickable = false;
      mesh.setEnabled(false);
      return mesh;
    });
    // Its foot on the ground, and the shock as it snaps up.
    const ring = MeshBuilder.CreateTorus("thunder-cage-foot", { diameter: 2, thickness: 0.035, tessellation: 64 }, scene);
    const ringMat = glow(scene, "thunder-cage-foot-mat", PALE, 1);
    ring.material = ringMat;
    ring.parent = node;
    ring.isPickable = false;
    const shock = MeshBuilder.CreateTorus("thunder-cage-shock", { diameter: 2, thickness: 0.05, tessellation: 64 }, scene);
    const shockMat = glow(scene, "thunder-cage-shock-mat", BLUE, 1);
    shock.material = shockMat;
    shock.parent = node;
    shock.isPickable = false;
    const dot = softDot(scene);
    const flashMat = glow(scene, "thunder-cage-flash-mat", PALE, 1, dot);
    const flashes = Array.from({ length: FLASHES }, (_, i) => {
      const mesh = MeshBuilder.CreatePlane(`thunder-cage-flash-${i}`, { size: 1 }, scene);
      mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
      mesh.material = flashMat;
      mesh.parent = this.root;
      mesh.isPickable = false;
      mesh.setEnabled(false);
      return { mesh, life: 0 };
    });
    const sparks = new ParticleSystem("thunder-cage-sparks", 260, scene);
    sparks.particleTexture = dot;
    sparks.emitter = new Vector3();
    sparks.startPositionFunction = (_m, pos) => {
      // (Off the bars, anywhere on the dome.)
      const a = Math.random() * Math.PI * 2;
      const up = Math.random() * Math.PI * 0.5;
      pos.set(this.at.x + Math.cos(a) * Math.cos(up) * C.radius, this.at.y + Math.sin(up) * C.radius, this.at.z + Math.sin(a) * Math.cos(up) * C.radius);
    };
    sparks.direction1 = new Vector3(-1.2, -0.4, -1.2);
    sparks.direction2 = new Vector3(1.2, 1.4, 1.2);
    sparks.minEmitPower = 1;
    sparks.maxEmitPower = 3.5;
    sparks.minLifeTime = 0.1;
    sparks.maxLifeTime = 0.28;
    sparks.minSize = 0.03;
    sparks.maxSize = 0.09;
    sparks.color1 = new Color4(0.85, 0.95, 1, 1);
    sparks.color2 = new Color4(0.45, 0.72, 1, 1);
    sparks.colorDead = new Color4(0.2, 0.4, 1, 0);
    sparks.blendMode = ParticleSystem.BLENDMODE_ADD;
    sparks.emitRate = 0;
    sparks.start();
    node.setEnabled(false);
    this.parts = { node, dome, domeMat, bars, barMat, ring, ringMat, shock, shockMat, flashes, sparks };
  }

  /** Up round him (`at`, his feet — the ground under them), for its moment. `blow`: one blow of his magic. */
  cast(at: Vector3, blow: number) {
    if (!this.parts) this.build();
    this.at.copyFrom(at);
    this.t = 0;
    this.shatter = -1;
    this.blow = blow;
    this.touching.clear();
    this.arcUse.length = 0;
    const p = this.parts!;
    p.node.setEnabled(true);
    p.sparks.manualEmitCount = 70;
    const fx = BoltFx.of(this.scene);
    fx.web(at, C.radius * 1.7, C.seconds + 0.4);
    fx.blast(at, C.radius * 0.9, "blue", 1);
    this.flash(at.add(new Vector3(0, 1.1, 0)), C.radius * 1.1);
    this.host.shake?.(0.1, 0.22);
  }

  /** It goes with him. */
  follow(at: Vector3) {
    if (this.up) this.at.copyFrom(at);
  }

  /** A blow struck at him while it's up: it goes no further, and comes back on whoever struck it. True: caught. */
  catchBlow(enemy: Combatant): boolean {
    if (!this.up) return false;
    const p = enemy.getPosition();
    const dx = p.x - this.at.x;
    const dz = p.z - this.at.z;
    const d = Math.hypot(dx, dz) || 1;
    this.flash(new Vector3(this.at.x + (dx / d) * C.radius, this.at.y + 1.1, this.at.z + (dz / d) * C.radius), 2.6);
    this.flare = 1;
    if (!enemy.isDead()) {
      if (this.host.hit(enemy, this.blow * C.thrownBack) > 0) enemy.electrify?.(0.5);
      enemy.knockFlinch?.();
      this.arc(enemy, 0.14);
    }
    return true;
  }

  private flash(at: Vector3, size: number) {
    const f = this.parts?.flashes.find((x) => x.life <= 0);
    if (!f) return;
    f.life = 0.14;
    f.mesh.position.copyFrom(at);
    f.mesh.metadata = size;
    f.mesh.setEnabled(true);
  }

  private arc(enemy: Combatant, seconds: number) {
    if (this.arcUse.some((a) => a.enemy === enemy)) return;
    if (this.arcUse.length < ARCS) this.arcUse.push({ enemy, left: seconds });
  }

  /** A bolt from the bars to each foe it has hold of. */
  private drawArcs() {
    for (const { enemy } of this.arcUse) {
      const e = enemy.getPosition();
      const size = enemy.sizeScale ?? 1;
      const dx = e.x - this.at.x;
      const dz = e.z - this.at.z;
      const d = Math.hypot(dx, dz) || 1;
      const from = new Vector3(this.at.x + (dx / d) * C.radius * 0.95, this.at.y + 0.5 + Math.random() * C.radius * 0.6, this.at.z + (dz / d) * C.radius * 0.95);
      BoltFx.of(this.scene).strike(from, new Vector3(e.x, e.y + (0.3 + Math.random() * 1.1) * size, e.z), { width: 0.34, wild: 1.6, life: 0.12, grow: 0.02, forks: 1 });
    }
  }

  private nextBar = 0;
  /** While it stands: bolts running down it from its crown to the ground, crackling where they come down. */
  private pour(dt: number) {
    this.nextBar -= dt;
    if (this.nextBar > 0) return;
    this.nextBar = 0.06 + Math.random() * 0.07;
    const fx = BoltFx.of(this.scene);
    const a = Math.random() * Math.PI * 2;
    const on = (up: number, turn: number) =>
      new Vector3(this.at.x + Math.cos(a + turn) * Math.cos(up) * C.radius, this.at.y + Math.sin(up) * C.radius, this.at.z + Math.sin(a + turn) * Math.cos(up) * C.radius);
    const turn = (Math.random() - 0.5) * 0.6;
    fx.strike(on(1.45, 0), on(0.75, turn), { width: 0.3, wild: 0.9, life: 0.2, grow: 0.04, forks: 1 });
    fx.strike(on(0.75, turn), on(0, turn * 1.4), { width: 0.3, wild: 0.9, life: 0.2, grow: 0.07, forks: 1 });
    const foot = on(0, turn * 1.4);
    fx.crawl(foot, 1.1, 2, 0.28);
    if (Math.random() < 0.4) fx.star(foot, 0.8, 4, "blue", 0.9, 0.14);
    fx.sparks(3, foot, 3.5);
  }

  update(dt: number) {
    const p = this.parts;
    if (!p) return;
    for (const f of p.flashes) {
      if (f.life <= 0) continue;
      f.life -= dt;
      const k = Math.max(0, f.life / 0.14);
      f.mesh.scaling.setAll(((f.mesh.metadata as number) ?? 1) * (1.25 - 0.25 * k));
      f.mesh.visibility = k * k;
      if (f.life <= 0) f.mesh.setEnabled(false);
    }
    this.arcClock -= dt;
    for (const a of this.arcUse) a.left -= dt;
    this.arcUse = this.arcUse.filter((a) => a.left > 0 && !a.enemy.isDead());
    if (this.arcClock <= 0) {
      this.arcClock = FLICKER;
      this.drawArcs();
    }
    if (this.shatter >= 0) {
      // Gone: bursting outward, thinning to nothing.
      this.shatter += dt;
      const k = Math.min(1, this.shatter / SHATTER_SECONDS);
      const r = C.radius * (1 + 0.28 * k);
      p.node.scaling.setAll(r);
      p.barMat.alpha = (1 - k) * (1 - k);
      p.domeMat.alpha = 0.3 * (1 - k);
      p.ringMat.alpha = 1 - k;
      p.shockMat.alpha = 0;
      if (k >= 1) {
        this.shatter = -1;
        this.t = -1;
        p.node.setEnabled(false);
        p.barMat.alpha = 1;
      }
      return;
    }
    if (this.t < 0) return;
    this.t += dt;
    this.pour(dt);
    p.node.position.copyFrom(this.at);
    const open = Math.min(1, this.t / OPEN_SECONDS);
    // (Snapping up from his feet, overshooting a little before it sets.)
    const s = C.radius * (open < 1 ? 1.08 * open * (2 - open) : 1 + 0.06 * Math.max(0, 1 - (this.t - OPEN_SECONDS) * 7));
    p.node.scaling.setAll(s);
    // Its shape jumps, a new crackle every few frames.
    this.flicker -= dt;
    if (this.flicker <= 0) {
      this.flicker = FLICKER;
      p.bars[this.shown].setEnabled(false);
      this.shown = (this.shown + 1 + Math.floor(Math.random() * (SHAPES - 1))) % SHAPES;
      p.bars[this.shown].setEnabled(true);
      p.bars[this.shown].rotation.y = Math.random() * Math.PI * 2;
      (p.domeMat.emissiveTexture as DynamicTexture).uOffset = Math.random();
      (p.domeMat.emissiveTexture as DynamicTexture).vOffset = Math.random();
    }
    this.flare = Math.max(0, this.flare - dt * 5);
    // (From inside, where the camera can be, its skin's barely there: the bars are the look.)
    const eye = this.scene.activeCamera?.globalPosition;
    const inside = eye && Vector3.Distance(eye, this.at) < C.radius * 1.05 ? 0.3 : 1;
    p.domeMat.alpha = (0.07 + Math.random() * 0.04 + this.flare * 0.2) * inside; // (its bolts are the look: the skin only just there)
    p.barMat.alpha = 0.75 + Math.random() * 0.25;
    p.ring.scaling.y = 1;
    p.ringMat.alpha = 0.7 + Math.random() * 0.3;
    p.shock.setEnabled(this.t < 0.34);
    const shockK = Math.min(1, this.t / 0.34);
    p.shock.scaling.set(1 + shockK * 1.1, 1, 1 + shockK * 1.1);
    p.shockMat.alpha = (1 - shockK) * 0.9;
    p.sparks.emitRate = 90 + this.flare * 200;
    // What's thrown at it goes back the way it came.
    if (
      this.host.deflectProjectiles?.(
        this.at,
        C.radius + 0.5,
        (e, damage) => this.host.hit(e, damage),
        (at) => this.deflected(at),
      )
    )
      this.flare = 1;
    // Whoever touches it: zapped once, a moment all but stopped — then slowed to a crawl for as long as they're against it.
    for (const e of this.host.enemies()) {
      if (e.isDead()) continue;
      const q = bodyAt(e, this.at);
      const d = Math.hypot(q.x - this.at.x, q.z - this.at.z) - bodyRadius(e);
      if (d > C.radius) {
        continue;
      }
      if (!this.touching.has(e)) {
        this.touching.set(e, this.t);
        if (this.host.hit(e, this.blow * C.zap) > 0) e.electrify?.(C.zapSeconds + 0.1);
        e.slow?.(C.zapSlow, C.zapSeconds);
        this.arc(e, C.zapSeconds);
        this.flare = 1;
        this.host.shake?.(0.06, 0.12);
      } else if (this.t - this.touching.get(e)! > C.zapSeconds) {
        e.slow?.(C.slow, 0.16);
        if (Math.random() < dt * 3) this.arc(e, 0.08);
      }
    }
    if (this.t >= C.seconds) {
      this.shatter = 0;
      p.sparks.emitRate = 0;
      p.sparks.manualEmitCount = 90;
      p.shock.setEnabled(false);
      for (const b of p.bars) b.setEnabled(false);
      p.bars[this.shown].setEnabled(true);
    }
  }

  private deflected(at: Vector3) {
    this.flash(at, 2.4);
  }

  clear() {
    const p = this.parts;
    this.t = -1;
    this.shatter = -1;
    this.arcUse.length = 0;
    if (!p) return;
    p.node.setEnabled(false);
    p.sparks.emitRate = 0;
    p.barMat.alpha = 1;
  }
}

/** A faint net of branching cracks: the skin of the dome, between its bars. */
function crackleTexture(scene: Scene): DynamicTexture {
  return painted(scene, "thunder-cage-skin-tex", 256, 256, (ctx) => {
    ctx.fillStyle = "#050a14";
    ctx.fillRect(0, 0, 256, 256);
    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(170,215,255,0.8)";
    ctx.shadowColor = "rgba(90,160,255,1)";
    ctx.shadowBlur = 5;
    const crack = (x: number, y: number, heading: number, steps: number, width: number) => {
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let i = 0; i < steps; i++) {
        const a = heading + (Math.random() - 0.5) * 1.5;
        x += Math.cos(a) * (6 + Math.random() * 11);
        y += Math.sin(a) * (6 + Math.random() * 11);
        ctx.lineTo(x, y);
        if (width > 0.8 && Math.random() < 0.16) {
          ctx.stroke();
          crack(x, y, heading + (Math.random() < 0.5 ? 1 : -1) * (0.5 + Math.random() * 0.8), Math.floor(steps * 0.5), width * 0.6);
          ctx.lineWidth = width;
          ctx.beginPath();
          ctx.moveTo(x, y);
        }
      }
      ctx.stroke();
    };
    for (let i = 0; i < 9; i++) crack(Math.random() * 256, Math.random() * 256, Math.random() * Math.PI * 2, 18, 1.4);
  });
}
