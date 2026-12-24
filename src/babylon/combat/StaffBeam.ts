// src/babylon/combat/StaffBeam.ts
// A staff's beam (the Holy Haze's green one, now — the others cast in their own ways: StaffSpells) — like an inhibitor's, a constant line of blue lightning from the staff's crown to whatever's under the
// crosshair, thickening the longer it's held. Built from a few meshes made once and stretched to fit each frame (no new geometry while
// firing): a white-hot core, a soft glowing sheath round it, two jagged arcs of lightning crackling about it (turned and stretched at
// random every frame), a glow where it lands with a spray of blue sparks, and the crown's own glow in its element's colour — soft while idle, bright and
// pulsing while it fires. Round tubes and soft sprites, not lines, so nothing's pixelated.

import type { StaffElement } from "../../content/items/weaponCatalog";
import { Color3, Color4, DynamicTexture, Mesh, MeshBuilder, ParticleSystem, type Scene, StandardMaterial, TransformNode, Vector3 } from "@babylonjs/core";

/**
 * Each element's look: its core, its sheath and its arcs' colours, how many arcs crackle round it (thunder's are its whole look: forked
 * bolts that jump about every frame), how thick its core and sheath are (× the usual), and the crown's and the sparks' colours.
 */
const LOOKS: Record<
  StaffElement,
  { core: Color3; sheath: Color3; arc: Color3; arcs: number; coreWidth: number; sheathWidth: number; sheathAlpha: number; crown: Color3; sparkA: Color4; sparkB: Color4 }
> = {
  thunder: {
    core: new Color3(0.92, 0.97, 1),
    sheath: new Color3(0.25, 0.5, 1),
    arc: new Color3(0.7, 0.88, 1),
    arcs: 4,
    coreWidth: 0.45,
    sheathWidth: 0.7,
    sheathAlpha: 0.22,
    crown: new Color3(0.6, 0.85, 1),
    sparkA: new Color4(0.8, 0.92, 1, 0.9),
    sparkB: new Color4(0.3, 0.6, 1, 0.8),
  },
  shadow: {
    core: new Color3(0.55, 0.3, 0.75),
    sheath: new Color3(0.35, 0.05, 0.55),
    arc: new Color3(0.7, 0.3, 1),
    arcs: 2,
    coreWidth: 2.2,
    sheathWidth: 3.4,
    sheathAlpha: 0.42,
    crown: new Color3(0.65, 0.3, 1),
    sparkA: new Color4(0.75, 0.4, 1, 0.9),
    sparkB: new Color4(0.2, 0.05, 0.35, 0.8),
  },
  // The Holy Haze's: a calm green beam, two soft swirls of light round it — the brush that paints the ground (see StaffSpells).
  light: {
    core: new Color3(0.85, 1, 0.85),
    sheath: new Color3(0.25, 0.95, 0.4),
    arc: new Color3(0.6, 1, 0.65),
    arcs: 2,
    coreWidth: 1.3,
    sheathWidth: 1.8,
    sheathAlpha: 0.4,
    crown: new Color3(0.5, 1, 0.55),
    sparkA: new Color4(0.75, 1, 0.75, 0.9),
    sparkB: new Color4(0.3, 0.9, 0.45, 0.8),
  },
  frost: {
    core: new Color3(0.9, 1, 1),
    sheath: new Color3(0.3, 0.85, 1),
    arc: new Color3(0.75, 0.95, 1),
    arcs: 1,
    coreWidth: 0.9,
    sheathWidth: 1,
    sheathAlpha: 0.4,
    crown: new Color3(0.6, 0.95, 1),
    sparkA: new Color4(0.85, 1, 1, 0.9),
    sparkB: new Color4(0.4, 0.8, 1, 0.8),
  },
  fire: {
    core: new Color3(1, 0.9, 0.5),
    sheath: new Color3(1, 0.35, 0.05),
    arc: new Color3(1, 0.55, 0.1),
    arcs: 2,
    coreWidth: 1.1,
    sheathWidth: 1.3,
    sheathAlpha: 0.5,
    crown: new Color3(1, 0.55, 0.15),
    sparkA: new Color4(1, 0.8, 0.3, 0.9),
    sparkB: new Color4(1, 0.3, 0.05, 0.8),
  },
};

/** How far the beam reaches (m, from the staff). */
export const BEAM_RANGE = 18;

const UP = new Vector3(0, 1, 0);

export class StaffBeam {
  /** Stretched from the crown to the end each frame: local +Z along the beam, length 1. */
  private beam: TransformNode;
  private core: Mesh;
  private sheath: Mesh;
  private arcs: Mesh[] = [];
  private end: Mesh;
  private crown: Mesh;
  private crownMaterial: StandardMaterial;
  private sparks: ParticleSystem;
  private glowTexture: DynamicTexture;
  private firing = false;
  private time = 0;
  private element: StaffElement = "thunder";

  constructor(scene: Scene) {
    this.glowTexture = new DynamicTexture("beam-glow-tex", 64, scene, false);
    const ctx = this.glowTexture.getContext() as CanvasRenderingContext2D;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.25, "rgba(190,225,255,0.85)");
    g.addColorStop(1, "rgba(60,130,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    this.glowTexture.update();
    this.glowTexture.hasAlpha = true;

    const emissive = (name: string, color: Color3, alpha = 1) => {
      const m = new StandardMaterial(name, scene);
      m.emissiveColor = color;
      m.diffuseColor = Color3.Black();
      m.specularColor = Color3.Black();
      m.disableLighting = true;
      if (alpha < 1) {
        m.alpha = alpha;
        m.alphaMode = 1; // additive
      }
      return m;
    };

    this.beam = new TransformNode("staff-beam", scene);
    // A unit cylinder along +Z from 0 to 1, so scaling.z is the length.
    const unitTube = (name: string, tessellation: number) => {
      const m = MeshBuilder.CreateCylinder(name, { diameter: 1, height: 1, tessellation }, scene);
      m.rotation.x = Math.PI / 2;
      m.position.z = 0.5;
      m.bakeCurrentTransformIntoVertices();
      m.parent = this.beam;
      m.isPickable = false;
      return m;
    };
    this.core = unitTube("staff-beam-core", 10);
    this.core.material = emissive("staff-beam-core-mat", new Color3(0.88, 0.96, 1));
    this.sheath = unitTube("staff-beam-sheath", 14);
    this.sheath.material = emissive("staff-beam-sheath-mat", new Color3(0.2, 0.55, 1), 0.38);
    // Two jagged arcs round the beam (unit length along +Z), turned and stretched every frame so they crackle.
    const arcMat = emissive("staff-beam-arc-mat", new Color3(0.55, 0.82, 1), 0.85);
    for (let a = 0; a < 4; a++) {
      const path: Vector3[] = [];
      const steps = 14;
      for (let k = 0; k <= steps; k++) {
        const j = k === 0 || k === steps ? 0 : 0.6 + Math.random() * 0.8;
        path.push(new Vector3((k % 2 ? 1 : -1) * j, (Math.random() - 0.5) * 0.9, k / steps));
      }
      const arc = MeshBuilder.CreateTube(`staff-beam-arc-${a}`, { path, radius: 0.12, tessellation: 5 }, scene);
      arc.parent = this.beam;
      arc.material = arcMat;
      arc.isPickable = false;
      this.arcs.push(arc);
    }
    this.beam.setEnabled(false);

    const sprite = (name: string, size: number) => {
      const m = MeshBuilder.CreatePlane(name, { size }, scene);
      m.billboardMode = Mesh.BILLBOARDMODE_ALL;
      m.isPickable = false;
      const mat = emissive(`${name}-mat`, new Color3(0.6, 0.85, 1));
      mat.diffuseTexture = this.glowTexture;
      mat.opacityTexture = this.glowTexture;
      mat.alphaMode = 1;
      mat.backFaceCulling = false;
      m.material = mat;
      return m;
    };
    this.end = sprite("staff-beam-end", 1);
    this.end.setEnabled(false);
    this.crown = sprite("staff-crown-glow", 0.55);
    this.crownMaterial = this.crown.material as StandardMaterial;
    this.crown.setEnabled(false);

    const ps = new ParticleSystem("staff-beam-sparks", 120, scene);
    ps.particleTexture = this.glowTexture;
    ps.emitter = Vector3.Zero();
    ps.minEmitBox = new Vector3(-0.1, -0.1, -0.1);
    ps.maxEmitBox = new Vector3(0.1, 0.1, 0.1);
    ps.color1 = new Color4(0.75, 0.9, 1, 0.9);
    ps.color2 = new Color4(0.3, 0.6, 1, 0.8);
    ps.colorDead = new Color4(0.1, 0.3, 1, 0);
    ps.minSize = 0.05;
    ps.maxSize = 0.15;
    ps.minLifeTime = 0.12;
    ps.maxLifeTime = 0.28;
    ps.minEmitPower = 1.5;
    ps.maxEmitPower = 4.5;
    ps.direction1 = new Vector3(-1, -0.3, -1);
    ps.direction2 = new Vector3(1, 1.2, 1);
    ps.gravity = new Vector3(0, -6, 0);
    ps.emitRate = 0;
    ps.blendMode = ParticleSystem.BLENDMODE_ADD;
    ps.start();
    this.sparks = ps;
  }

  /** The staff's element: its colours and its arcs (see LOOKS). */
  setElement(element: StaffElement) {
    if (element === this.element) return;
    this.element = element;
    const look = LOOKS[element];
    (this.core.material as StandardMaterial).emissiveColor = look.core;
    (this.sheath.material as StandardMaterial).emissiveColor = look.sheath;
    (this.arcs[0].material as StandardMaterial).emissiveColor = look.arc;
    (this.end.material as StandardMaterial).emissiveColor = look.arc;
    this.sparks.color1 = look.sparkA;
    this.sparks.color2 = look.sparkB;
  }

  /** The crown's glow, sitting on the staff's tip (shown whenever the staff's in hand). */
  showCrown(at: Vector3 | null) {
    this.crown.setEnabled(!!at);
    if (at) this.crown.position.copyFrom(at);
  }

  /**
   * Draws the beam this frame from `from` to `to` — `power` 0–1 how long it's been held (its thickness and brightness grow with it),
   * `hit` whether it ends on something (the sparks fly there). Null `to`: not firing.
   */
  update(dt: number, from: Vector3 | null, to: Vector3 | null, power: number, hit: boolean) {
    this.time += dt;
    const firing = !!from && !!to;
    if (firing !== this.firing) {
      this.firing = firing;
      this.beam.setEnabled(firing);
      this.end.setEnabled(firing);
      if (!firing) this.sparks.emitRate = 0;
    }
    // The crown: its element's own light (frost blue, shadow violet, fire orange…) — glowing softly idle, bright and pulsing while it fires.
    const pulse = 0.85 + Math.sin(this.time * 18) * 0.15;
    this.crownMaterial.emissiveColor.copyFrom(LOOKS[this.element].crown);
    if (firing) this.crown.scaling.setAll((1.1 + power * 0.9) * pulse);
    else {
      this.crownMaterial.emissiveColor.scaleInPlace(0.8);
      this.crown.scaling.setAll(0.75 + Math.sin(this.time * 3) * 0.08);
    }
    if (!firing || !from || !to) return;

    const length = Vector3.Distance(from, to);
    this.beam.position.copyFrom(from);
    this.beam.lookAt(to, 0, 0, 0);
    if (Math.abs(Vector3.Dot(to.subtract(from).normalize(), UP)) > 0.999) this.beam.rotation.z = 0;
    // Thicker and brighter the longer it's held; a fast flicker in its width.
    const look = LOOKS[this.element];
    // (A touch slighter than it was — a staff's beam, not a cannon's.)
    const width = (0.032 + power * 0.07) * (0.96 + Math.random() * 0.08);
    this.core.scaling.set(width * look.coreWidth, width * look.coreWidth, length);
    this.sheath.scaling.set(width * 2 * look.sheathWidth, width * 2 * look.sheathWidth, length);
    (this.sheath.material as StandardMaterial).alpha = look.sheathAlpha + power * 0.2;
    const thunder = this.element === "thunder";
    this.arcs.forEach((arc, i) => {
      // Thunder: forked bolts that jump about every frame and blink in and out — zaps; the others: a calmer swirl round the beam.
      const spread = width * (thunder ? 1.5 + Math.random() * 2 : 1 + Math.random() * 0.6);
      arc.scaling.set(spread, spread, length * (0.85 + Math.random() * 0.15));
      arc.rotation.z = thunder ? Math.random() * Math.PI * 2 : arc.rotation.z + 0.25;
      arc.setEnabled(i < look.arcs && Math.random() > (thunder ? 0.3 : 0.1));
    });
    this.end.position.copyFrom(to);
    this.end.scaling.setAll((0.24 + power * 0.28) * (0.9 + Math.random() * 0.2));
    (this.sparks.emitter as Vector3).copyFrom(to);
    this.sparks.emitRate = hit ? 60 + power * 80 : 12;
  }

  dispose() {
    this.beam.dispose(false, true);
    this.end.dispose(false, true);
    this.crown.dispose(false, true);
    this.sparks.dispose(true);
  }
}
