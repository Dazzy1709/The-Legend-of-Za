// src/babylon/combat/ElementBursts.ts
// A burst that erupts from the ground: a patch of the ground glowing up in its colour, a faint ring of air running out over the ground,
// and its own stuff — fire's flames licking up a moment and a few embers rising off them; frost's crystals, needles and glitter
// (IceFx); holy light's motes thrown up and falling back; earth's dirt and dust kicked up off the ground as a blow slams into it.
// The fire and frost weapons' bursts (small round an enemy a blow lands on, a great one round the player at the combo's last blow),
// the combo's last blow with any other weapon (earth), the Fire OG's lava balls and the Holy Haze's orb. Only the look; the damage is dealt by whoever set it off. A handful kept and
// reused, nothing made in the middle of a fight.

import { Color3, Color4, DynamicTexture, Mesh, MeshBuilder, ParticleSystem, type Scene, StandardMaterial, TransformNode, Vector3 } from "@babylonjs/core";
import { sampleGroundHeight } from "../world/TerrainBuilder";
import { IceFx } from "./IceFx";
import { BoltFx } from "./BoltFx";
import { FireFx } from "./FireFx";

export type BurstElement = "fire" | "frost" | "holy" | "earth";

const POOL = 8;
/** How long a burst's flare, column and wave last (s). */
const LIFE = 0.55;

const LOOK: Record<BurstElement, { flare: Color3; column: Color3; wave: Color3; a: Color4; b: Color4; dead: Color4; gravity: number }> = {
  // Fire: Demon Slayer's — bright gold at its heart, a bold orange, a red only at its very edges.
  fire: {
    flare: new Color3(1, 0.5, 0.1),
    column: new Color3(1, 0.62, 0.16),
    wave: new Color3(1, 0.45, 0.08),
    a: new Color4(1, 0.85, 0.35, 1),
    b: new Color4(1, 0.4, 0.05, 0.95),
    dead: new Color4(0.55, 0.07, 0.01, 0),
    gravity: -9,
  },
  frost: {
    flare: new Color3(0.55, 0.85, 1),
    column: new Color3(0.75, 0.93, 1),
    wave: new Color3(0.55, 0.85, 1),
    a: new Color4(0.95, 1, 1, 1),
    b: new Color4(0.5, 0.82, 1, 0.95),
    dead: new Color4(0.6, 0.85, 1, 0),
    gravity: -12,
  },
  // Earth: no glow of its own — the dirt of the ground, thrown up.
  earth: {
    flare: new Color3(0, 0, 0),
    column: new Color3(0, 0, 0),
    wave: new Color3(0.62, 0.55, 0.45),
    a: new Color4(0.3, 0.22, 0.14, 1),
    b: new Color4(0.42, 0.33, 0.22, 1),
    dead: new Color4(0.38, 0.3, 0.2, 0),
    gravity: -22,
  },
  holy: {
    flare: new Color3(0.5, 1, 0.55),
    column: new Color3(0.8, 1, 0.75),
    wave: new Color3(0.55, 1, 0.6),
    a: new Color4(0.8, 1, 0.8, 1),
    b: new Color4(1, 1, 0.7, 0.9),
    dead: new Color4(0.5, 1, 0.5, 0),
    gravity: -4,
  },
};

interface Burst {
  element: BurstElement;
  /** A glow hanging over it (fire's a red-hot heat, frost's a cold shine). */
  halo: Mesh;
  haloMat: StandardMaterial;
  /** Earth's dust. */
  smoke: ParticleSystem;
  flare: Mesh;
  flareMat: StandardMaterial;
  column: Mesh;
  columnMat: StandardMaterial;
  wave: Mesh;
  waveMat: StandardMaterial;
  bits: ParticleSystem;
  life: number;
  radius: number;
  live: boolean;
  /** Blasting out from the middle (the combo's last blow) rather than only flaring up. */
  blast: boolean;
}

export class ElementBursts {
  private root: TransformNode;
  private dot: DynamicTexture;
  private bursts: Burst[] = [];
  private next = 0;

  constructor(private scene: Scene) {
    this.root = new TransformNode("element-bursts", scene);
    this.dot = dotTexture(scene);
    for (let i = 0; i < POOL; i++) {
      // The ground flaring: a disc laid on the ground, brightest in the middle.
      const flare = MeshBuilder.CreateDisc(`burst-flare-${i}`, { radius: 1, tessellation: 32 }, scene);
      flare.rotation.x = Math.PI / 2;
      const flareMat = glow(scene, `burst-flare-mat-${i}`, this.dot);
      flareMat.zOffset = -3;
      flare.material = flareMat;
      // The column shooting up out of it: an open tube, wider at the foot, fading as it climbs.
      const column = MeshBuilder.CreateCylinder(`burst-column-${i}`, { height: 1, diameterTop: 0.55, diameterBottom: 1.6, tessellation: 18, cap: Mesh.NO_CAP }, scene);
      const columnMat = glow(scene, `burst-column-mat-${i}`);
      columnMat.disableDepthWrite = true;
      column.material = columnMat;
      // (A thin ring: a breath of air running out over the ground, not a hoop of light.)
      const wave = MeshBuilder.CreateTorus(`burst-wave-${i}`, { diameter: 2, thickness: 0.035, tessellation: 40 }, scene);
      const waveMat = glow(scene, `burst-wave-mat-${i}`);
      wave.material = waveMat;
      for (const m of [flare, column, wave]) {
        m.isPickable = false;
        m.parent = this.root;
        m.setEnabled(false);
      }
      // The fountain: thrown up out of the ground all over the flare, falling back.
      const bits = new ParticleSystem(`burst-bits-${i}`, 160, scene);
      bits.particleTexture = this.dot;
      bits.emitter = new Vector3();
      bits.direction1 = new Vector3(-0.45, 1, -0.45);
      bits.direction2 = new Vector3(0.45, 1.6, 0.45);
      bits.minLifeTime = 0.4;
      bits.maxLifeTime = 0.95;
      bits.blendMode = ParticleSystem.BLENDMODE_ADD;
      bits.emitRate = 0;
      bits.manualEmitCount = 0;
      const smoke = new ParticleSystem(`burst-smoke-${i}`, 30, scene);
      smoke.particleTexture = this.dot;
      smoke.emitter = new Vector3();
      smoke.direction1 = new Vector3(-0.25, 0.8, -0.25);
      smoke.direction2 = new Vector3(0.25, 1.2, 0.25);
      smoke.minLifeTime = 0.8;
      smoke.maxLifeTime = 1.5;
      smoke.color1 = new Color4(0.12, 0.1, 0.09, 0.35);
      smoke.color2 = new Color4(0.2, 0.17, 0.15, 0.28);
      smoke.colorDead = new Color4(0.25, 0.23, 0.22, 0);
      smoke.addSizeGradient(0, 0.6);
      smoke.addSizeGradient(1, 2.2);
      smoke.blendMode = ParticleSystem.BLENDMODE_STANDARD;
      smoke.emitRate = 0;
      const halo = MeshBuilder.CreatePlane(`burst-halo-${i}`, { size: 1 }, scene);
      halo.billboardMode = Mesh.BILLBOARDMODE_ALL;
      const haloMat = glow(scene, `burst-halo-mat-${i}`, this.dot);
      haloMat.disableDepthWrite = true;
      halo.material = haloMat;
      halo.isPickable = false;
      halo.parent = this.root;
      halo.setEnabled(false);
      this.bursts.push({ element: "fire", halo, haloMat, smoke, flare, flareMat, column, columnMat, wave, waveMat, bits, life: 0, radius: 1, live: false, blast: false });
    }
  }

  /** Has every shader these need compiled now (while the world's loading) rather than the first time one goes off (a phone's hitch). */
  warmUp() {
    this.root.getChildMeshes(false).forEach((m) => m.material?.forceCompilation(m));
    for (const b of this.bursts) for (const ps of [b.bits, b.smoke]) ps.isReady();
    IceFx.of(this.scene).warm();
    FireFx.of(this.scene).warm();
    BoltFx.of(this.scene).warm();
  }

  /**
   * A burst of `element` erupting from the ground under `at`, reaching out `radius` (m) — or, a `blast` (fire's and frost's, at the
   * combo's last blow), exploding out from the middle: a shockwave racing out, its stuff thrown outward hard, a brighter flash.
   */
  play(element: BurstElement, at: Vector3, radius: number, blast = false) {
    const b = this.bursts[this.next];
    this.next = (this.next + 1) % POOL;
    const look = LOOK[element];
    b.element = element;
    const ground = sampleGroundHeight(at.x, at.z);
    b.live = true;
    b.life = 0;
    b.radius = radius;
    b.blast = blast && (element === "fire" || element === "frost");
    const fire = element === "fire";
    const frost = element === "frost";
    const earth = element === "earth";
    b.flare.position.set(at.x, ground + 0.07, at.z);
    b.flareMat.emissiveColor = look.flare;
    // (Fire's laid over the ground rather than added to it — added, red on a bright meadow came out pink; laid over, it's lava red.)
    b.flareMat.alphaMode = fire ? 2 : 1;
    b.column.position.set(at.x, ground, at.z);
    b.columnMat.emissiveColor = look.column;
    b.wave.position.set(at.x, ground + 0.1, at.z);
    // The ring of air: pale, its element's colour only a tint.
    b.waveMat.emissiveColor = Color3.Lerp(look.wave, new Color3(0.9, 0.92, 0.95), earth ? 0.5 : b.blast ? 0.3 : 0.65);
    // (Earth's "flare" is the pressure of the blow: a pale disc thrown out flat from under him — see update.)
    b.flare.setEnabled(true);
    if (earth) {
      b.flareMat.emissiveColor = new Color3(0.75, 0.72, 0.66);
      b.flareMat.alphaMode = 1;
    }
    b.column.setEnabled(element === "holy");
    b.wave.setEnabled(!frost && !fire); // (ice and fire have none: their own looks are what runs out over the ground)
    const area = (ps: ParticleSystem, spread: number, up: number) => {
      (ps.emitter as Vector3).set(at.x, ground + 0.08, at.z);
      ps.minEmitBox = new Vector3(-radius * spread, 0, -radius * spread);
      ps.maxEmitBox = new Vector3(radius * spread, up, radius * spread);
    };
    /** Gives `ps` `count` at once — or, `over` seconds, a stream of them (a fire that burns a moment rather than bursting). */
    const emit = (ps: ParticleSystem, count: number, over = 0) => {
      ps.stop();
      // (No reset: it cleared whatever of the last burst was still fading — it popped away.)
      if (over > 0) {
        ps.manualEmitCount = -1;
        ps.emitRate = count / over;
        ps.targetStopDuration = over;
      } else {
        ps.emitRate = 0;
        ps.targetStopDuration = 0;
        ps.manualEmitCount = Math.round(count);
      }
      ps.start();
    };
    const bits = b.bits;
    bits.color1 = look.a;
    bits.color2 = look.b;
    bits.colorDead = look.dead;
    bits.gravity.set(0, look.gravity, 0);
    bits.blendMode = earth ? ParticleSystem.BLENDMODE_STANDARD : ParticleSystem.BLENDMODE_ADD;
    b.halo.setEnabled(false);
    if (element === "holy") {
      area(bits, 0.55, 0.2);
      bits.direction1.set(-0.45, 1, -0.45);
      bits.direction2.set(0.45, 1.6, 0.45);
      bits.minSize = 0.07 + radius * 0.02;
      bits.maxSize = 0.18 + radius * 0.06;
      bits.minEmitPower = 3 + radius * 0.8;
      bits.maxEmitPower = 5.5 + radius * 1.8;
      bits.minLifeTime = 0.4;
      bits.maxLifeTime = 0.95;
      emit(bits, 30 + radius * 26);
      return;
    }
    if (earth) {
      // A shockwave: the blow's force thrown out flat from under him — a ring racing out over the ground (see update), the dust swept
      // out hard and low ahead of it from the very middle, and only a few clods knocked loose.
      area(bits, 0.15, 0.05);
      bits.direction1.set(-1, 0.6, -1);
      bits.direction2.set(1, 1.3, 1);
      bits.minSize = 0.07 + radius * 0.015;
      bits.maxSize = 0.14 + radius * 0.03;
      bits.minEmitPower = 3 + radius * 0.6;
      bits.maxEmitPower = 5 + radius;
      bits.minLifeTime = 0.4;
      bits.maxLifeTime = 0.75;
      emit(bits, 6 + radius * 2);
      const dust = b.smoke;
      dust.color1 = new Color4(0.62, 0.56, 0.47, 0.24);
      dust.color2 = new Color4(0.52, 0.47, 0.4, 0.18);
      dust.colorDead = new Color4(0.55, 0.5, 0.44, 0);
      area(dust, 0.08, 0.15);
      dust.direction1.set(-1, 0.02, -1);
      dust.direction2.set(1, 0.12, 1);
      dust.minSize = 0.5 + radius * 0.15;
      dust.maxSize = 1 + radius * 0.3;
      dust.minEmitPower = 6 + radius * 2;
      dust.maxEmitPower = 9 + radius * 2.6;
      dust.minLifeTime = 0.45;
      dust.maxLifeTime = 0.8;
      emit(dust, 13 + radius * 3);
      return;
    }
    if (fire) {
      // The fire's own look (see FireFx): flames boiling up off the ground a moment, sparks, its light on the grass — and the great one,
      // a blast of flame with strings of sparks shot out of it, over a circle burnt into the ground.
      const fx = FireFx.of(this.scene);
      const spot = new Vector3(at.x, ground, at.z);
      fx.flames(7 + radius * 3, FireFx.around(spot, radius * 0.5, 0.5, 0.2), 0.6 + radius * 0.11, 0.9);
      fx.sparks(14 + radius * 5, FireFx.around(spot, radius * 0.55, 0.8, 0.2), 2.2);
      if (b.blast) {
        fx.explode(new Vector3(at.x, ground + 0.7, at.z), radius * 0.72);
        fx.circle(spot, radius * 1.1, 1.9);
        fx.rise(spot, radius * 0.45, 1.6 + radius * 0.4, 0.75);
      } else fx.pool(spot, radius * 1.2, 0.9);
      b.halo.position.set(at.x, ground + radius * 0.25, at.z);
      b.haloMat.emissiveColor = new Color3(0.95, 0.3, 0.04);
      b.halo.setEnabled(true);
      return;
    }
    if (frost) {
      // The ice's own look (see IceFx): a breath of bright mist, a web of frost needles left lit on the ground, glitter hanging over it
      // — and the great one, a crown of crystals burst up out of the ground all round him, fanned outward.
      const ice = IceFx.of(this.scene);
      const spot = new Vector3(at.x, ground, at.z);
      ice.web(spot, radius * (b.blast ? 1.25 : 0.95), b.blast ? 2.6 : 1.5);
      ice.fog(b.blast ? 18 + radius * 5 : 10, IceFx.around(spot, radius * (b.blast ? 0.7 : 0.45), 0.5, 0.25), b.blast ? 3 : 1);
      ice.glitter(b.blast ? 60 + radius * 18 : 38, IceFx.around(spot, radius * 0.7, b.blast ? 1.6 : 1.4), b.blast ? 3.4 : 1.8);
      if (b.blast) ice.fan(spot, radius * 0.5, radius * 0.95, Math.round(9 + radius * 1.6), 1.1 + radius * 0.32);
      b.halo.position.set(at.x, ground + radius * 0.3, at.z);
      b.haloMat.emissiveColor = new Color3(0.62, 0.8, 1);
      b.halo.setEnabled(true);
    }
  }

  update(dt: number) {
    for (const b of this.bursts) {
      if (!b.live) continue;
      b.life += dt;
      const t = Math.min(1, b.life / (LIFE * (b.element === "earth" ? 1.75 : b.blast ? 1.4 : 1))); // (the slam's a little longer, to fade out in)
      const out = 1 - Math.pow(1 - t, 3);
      // The ground flares out to the burst's size at once and dies down; the column shoots up and thins; the wave races out.
      const fire = b.element !== "holy";
      // The ground glows up out to the burst's size and dies down — softly for fire and frost (no blast), with a pop for holy light.
      const pop = fire ? 0.75 + 0.3 * out : t < 0.12 ? 0.45 + (t / 0.12) * 0.6 : 1.05 - Math.min(1, (t - 0.12) / 0.3) * 0.05;
      const earth = b.element === "earth";
      // (A blast's ring is a shockwave too, like the earth's — racing out bright and fast.)
      const shock = earth || b.blast;
      // (Earth's: thrown out from the middle in a blink to the full ring, fading as it goes — the pressure of the blow.)
      b.flare.scaling.setAll(Math.max(0.05, b.radius * (earth ? 0.2 + 1.1 * Math.min(1, out * 1.6) : pop)));
      // (Earth's — the slam's — eased away over its life, not dropped: it snapped off — 2026-11-27.)
      b.flareMat.alpha = earth ? 0.3 * (0.5 + 0.5 * Math.cos(Math.PI * t)) ** 1.5 : (b.element === "fire" ? 0.2 : b.element === "frost" ? 0.35 : 0.95) * Math.max(0, 1 - t * 1.3);
      // (A squat burst of it — no higher than the burst is wide; fire's hugs the ground, its flames doing the rest.)
      const h = b.radius * (fire ? 0.15 + 0.3 * out : 0.3 + 0.7 * out);
      const w = b.radius * (fire ? 0.9 : 0.7) * (1 - t * 0.5);
      b.column.scaling.set(w, h, w);
      b.column.position.y = sampleGroundHeight(b.column.position.x, b.column.position.z) + h / 2;
      b.columnMat.alpha = 0.42 * Math.pow(1 - t, 2.2);
      // The ring: a breath of air, barely there — or, from a weapon's slam (earth), the shockwave itself, racing out bright and fast.
      const reach = shock ? 0.15 + 1.15 * Math.min(1, out * 1.4) : 0.3 + 0.95 * out;
      b.wave.scaling.set(b.radius * reach, shock ? 3 : 1, b.radius * reach);
      b.waveMat.alpha = earth ? 0.6 * (0.5 + 0.5 * Math.cos(Math.PI * t)) ** 1.2 : (b.blast ? 0.6 : 0.22) * Math.pow(1 - t, 1.5);
      // The glow: up in a blink, lingering as it fades (fire's heat a little longer).
      const hk = Math.min(1, b.life / 0.06) * Math.max(0, 1 - b.life / (LIFE * (b.element === "fire" ? 1.5 : 1.2)));
      b.halo.scaling.setAll(b.radius * (b.element === "fire" ? 2.1 : 2.6) * (0.8 + 0.3 * out));
      b.haloMat.alpha = (b.element === "fire" ? 0.22 : b.element === "frost" ? 0.13 : 0.25) * (b.blast ? 1.3 : 1) * hk;
      if (t >= 1) {
        b.flare.setEnabled(false);
        b.column.setEnabled(false);
        b.wave.setEnabled(false);
        // (Kept going till its glow's gone too.)
        if (hk <= 0) {
          b.live = false;
          b.halo.setEnabled(false);
        }
      }
    }
  }

  dispose() {
    this.root.dispose(false, true);
    for (const b of this.bursts) {
      b.bits.dispose(false);
      b.smoke.dispose(false);
    }
    this.dot.dispose();
  }
}

function glow(scene: Scene, name: string, texture?: DynamicTexture): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = Color3.Black();
  m.specularColor = Color3.Black();
  m.disableLighting = true;
  m.alphaMode = 1; // additive
  m.backFaceCulling = false;
  if (texture) m.opacityTexture = texture;
  return m;
}

function dotTexture(scene: Scene): DynamicTexture {
  const size = 64;
  const tex = new DynamicTexture("burst-dot", size, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.4, "rgba(255,255,255,0.45)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  tex.update();
  tex.hasAlpha = true;
  return tex;
}
