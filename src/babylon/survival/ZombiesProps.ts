// src/babylon/survival/ZombiesProps.ts
// The Zombies runs' three things in the Battle Area (shared/zombies): the Mystery Box, the Workbench and the Cauldron — their looks and
// what they do on screen. ZombiesRun says what state they're in; this draws it:
//  - the Box: a treasure chest in the manner of Clash Royale's — a chunky slate-iron frame round gold panels, gold studs at its corners,
//    a crowned shield of a lock on its front with a glowing question mark, a gold ridge over its lid — out by the arena's wall, a column
//    of light over it while it waits. Spun, its lid flies up and the weapons go through over it, quick then slowing, till it stops on
//    one — floating there, sinking slowly back;
//  - the Workbench: a heavy table, an anvil, a grindstone and tools hung over it;
//  - the Cauldron: a great black pot on three legs over embers. Empty; then the souls fly to it (a lava-red light each) and the lava
//    rises; under it a bar and its count; full, it boils over — lava runs down its sides and sparks go up.
// Only built for a Zombies run (and hidden outside one): nothing in the arena costs anything the rest of the time.

import { type AbstractMesh, Color3, Color4, DynamicTexture, Mesh, MeshBuilder, ParticleSystem, Ray, type Scene, StandardMaterial, TransformNode, Vector3 } from "@babylonjs/core";
import { BATTLE_AREA, type Point } from "../../content/world/geography";
import type { WeaponKind } from "../../types";
import { footBlocked } from "../core/ColliderIndex";
import { createWeapon, type WeaponHandle } from "../combat/Weapons";
import { sampleGroundHeight } from "../world/TerrainBuilder";
import { BOX_SPIN_SECONDS, BOX_WEIGHTS, type BoxState, type CauldronState } from "../../../shared/zombies";

/** The weapon over the box, this much bigger than in a hand. */
const SHOWN_SCALE = 1.9;
/** Where each stands: off the arena's middle (east, toward the gate), on open ground — moved to the nearest clear spot if built on. */
const WANT = { box: { east: -24, north: 58 }, bench: { east: 22, north: -20 }, cauldron: { east: 6, north: 0 }, leaves: { east: 30, north: -10 } };

export interface PropSpots {
  box: Vector3;
  bench: Vector3;
  cauldron: Vector3;
  leaves: Vector3;
}

/** Room each needs round it (m): nothing solid this near — no pillar's foot, no wall. */
const ROOM = 4.5;

/**
 * Whether anything solid stands within `room` of (x, z): a footprint, or — felt for with a ring of rays at knee and chest height,
 * against the true shapes (the arena's pillars are merged into one great mesh with its walls, its box no use) — a pillar's broad
 * foot, a wall. (Once, as a run starts, behind its fade.)
 */
function crowded(scene: Scene, x: number, z: number, room: number): boolean {
  if (footBlocked(x, z, room)) return true;
  const ground = sampleGroundHeight(x, z);
  const solid = (m: AbstractMesh) => m.checkCollisions && m.isEnabled() && !m.name.startsWith("zombies");
  for (const h of [0.35, 1.3]) {
    const from = new Vector3(x, ground + h, z);
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      if (scene.pickWithRay(new Ray(from, new Vector3(Math.sin(a), 0, Math.cos(a)), room), solid)?.hit) return true;
    }
  }
  return false;
}

function clearSpot(scene: Scene, east: number, north: number, c: Point): Vector3 {
  for (let r = 0; r < 24; r += 1.5) {
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const x = c.x + east + Math.sin(a) * r;
      const z = c.z + north + Math.cos(a) * r;
      if (!crowded(scene, x, z, ROOM)) return new Vector3(x, sampleGroundHeight(x, z), z);
      if (r === 0) break;
    }
  }
  const x = c.x + east;
  const z = c.z + north;
  return new Vector3(x, sampleGroundHeight(x, z), z);
}

export class ZombiesProps {
  readonly spots: PropSpots;
  private readonly root: TransformNode;
  // the box
  private readonly boxRoot: TransformNode;
  private readonly lid: TransformNode;
  private readonly beam: Mesh;
  private readonly boxGlow: ParticleSystem;
  private shown: WeaponHandle | null = null;
  private shownKind: WeaponKind | null = null;
  private readonly models = new Map<WeaponKind, WeaponHandle>();
  private cycleT = 0;
  private cycleIndex = 0;
  // the cauldron
  private readonly lava: Mesh;
  private readonly lavaMat: StandardMaterial;
  private readonly bar: Mesh;
  private readonly barTex: DynamicTexture;
  private barShown = "";
  private readonly embers: ParticleSystem;
  private readonly spill: ParticleSystem;
  private readonly souls: { mesh: Mesh; from: Vector3; t: number }[] = [];
  private readonly soulMat: StandardMaterial;
  private overflowT = -1;
  private clock = 0;

  /** Where it's set up: the middle of the arena the run's in. */
  constructor(
    private scene: Scene,
    readonly center: Point = BATTLE_AREA.center,
  ) {
    this.spots = {
      box: clearSpot(scene, WANT.box.east, WANT.box.north, center),
      bench: clearSpot(scene, WANT.bench.east, WANT.bench.north, center),
      cauldron: clearSpot(scene, WANT.cauldron.east, WANT.cauldron.north, center),
      leaves: clearSpot(scene, WANT.leaves.east, WANT.leaves.north, center),
    };
    this.root = new TransformNode("zombies-props", scene);
    const mat = (name: string, colour: Color3, emissive = Color3.Black(), specular = 0.08) => {
      const m = new StandardMaterial(name, scene);
      m.diffuseColor = colour;
      m.emissiveColor = emissive;
      m.specularColor = new Color3(specular, specular, specular);
      return m;
    };
    const wood = mat("zombies-wood", new Color3(0.36, 0.22, 0.12));
    const darkWood = mat("zombies-dark-wood", new Color3(0.22, 0.13, 0.07));
    const iron = mat("zombies-iron", new Color3(0.2, 0.2, 0.22), Color3.Black(), 0.35);
    const stone = mat("zombies-stone", new Color3(0.45, 0.44, 0.42));
    const at = (node: TransformNode, spot: Vector3, faceMiddle = true) => {
      node.position.copyFrom(spot);
      const c = this.center;
      if (faceMiddle) node.rotation.y = Math.atan2(c.x - spot.x, c.z - spot.z);
    };

    // ---------- The Mystery Box ----------
    this.boxRoot = new TransformNode("zombies-box", scene);
    this.boxRoot.parent = this.root;
    at(this.boxRoot, this.spots.box);
    // (Built about the origin, each material's parts merged into one mesh — a few draws, not dozens — then hung on the box / its lid.)
    const W = 1.5;
    const HB = 0.8; // the body, up to the lid
    const HL = 0.5; // the lid
    const D = 1.25;
    const slate = mat("zombies-box-slate", new Color3(0.24, 0.29, 0.37), new Color3(0.02, 0.025, 0.035), 0.3);
    const gold = mat("zombies-box-gold", new Color3(0.98, 0.7, 0.12), new Color3(0.2, 0.12, 0), 0.9);
    gold.specularColor = new Color3(1, 0.88, 0.5);
    gold.specularPower = 40;
    const parts = { slate: [] as Mesh[], gold: [] as Mesh[], lidSlate: [] as Mesh[], lidGold: [] as Mesh[] };
    const block = (into: Mesh[], w: number, h: number, d: number, x: number, y: number, z: number, rz = 0) => {
      const m = MeshBuilder.CreateBox("zombies-box-part", { width: w, height: h, depth: d }, scene);
      m.position.set(x, y, z);
      m.rotation.z = rz;
      into.push(m);
      return m;
    };
    /** A gold stud: a squat four-sided pyramid, pointing along `out` (x, y or z, ±). */
    const stud = (into: Mesh[], x: number, y: number, z: number, out: "x" | "-x" | "y" | "z" | "-z", size = 0.15) => {
      const m = MeshBuilder.CreateCylinder("zombies-box-stud", { height: size * 0.5, diameterTop: size * 0.35, diameterBottom: size, tessellation: 4 }, scene);
      m.position.set(x, y, z);
      if (out === "z") m.rotation.set(Math.PI / 2, Math.PI / 4, 0);
      else if (out === "-z") m.rotation.set(-Math.PI / 2, Math.PI / 4, 0);
      else if (out === "x") m.rotation.set(0, Math.PI / 4, -Math.PI / 2);
      else if (out === "-x") m.rotation.set(0, Math.PI / 4, Math.PI / 2);
      else m.rotation.y = Math.PI / 4;
      into.push(m);
    };
    // The body: gold inside, a slate plinth, slate corner posts, and two slate bands round its top (a groove between).
    block(parts.gold, W - 0.1, HB - 0.12, D - 0.1, 0, HB / 2 + 0.04, 0);
    block(parts.slate, W + 0.04, 0.14, D + 0.04, 0, 0.07, 0);
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        block(parts.slate, 0.28, HB - 0.1, 0.28, sx * (W / 2 - 0.12), HB / 2, sz * (D / 2 - 0.12));
        stud(parts.gold, sx * (W / 2 - 0.12), 0.32, sz * (D / 2 + 0.03), sz > 0 ? "z" : "-z");
        stud(parts.gold, sx * (W / 2 + 0.03), 0.32, sz * (D / 2 - 0.12), sx > 0 ? "x" : "-x");
      }
    block(parts.slate, W + 0.12, 0.12, D + 0.12, 0, HB - 0.06, 0);
    block(parts.slate, W + 0.06, 0.08, D + 0.06, 0, HB - 0.22, 0);
    // The lock: a crowned shield on the front — a slate diamond, gold within, three gold points over it — and its question mark.
    block(parts.slate, 0.5, 0.5, 0.08, 0, HB - 0.12, D / 2 + 0.07, Math.PI / 4);
    block(parts.gold, 0.38, 0.38, 0.06, 0, HB - 0.12, D / 2 + 0.1, Math.PI / 4);
    for (const x of [-0.13, 0, 0.13]) stud(parts.gold, x, HB + 0.22 + (x === 0 ? 0.04 : 0), D / 2 + 0.08, "y", 0.12);
    // The lid (hinged at the back): gold, slate posts at its corners, slate edges along its top and a stepped gold ridge over its middle.
    block(parts.lidGold, W - 0.1, HL - 0.08, D - 0.1, 0, HL / 2, D / 2);
    for (const sx of [-1, 1]) {
      for (const sz of [0, 1]) {
        const z = sz ? D - 0.12 : 0.12;
        block(parts.lidSlate, 0.28, HL, 0.28, sx * (W / 2 - 0.12), HL / 2, z);
        stud(parts.lidGold, sx * (W / 2 - 0.12), HL + 0.03, z, "y", 0.16);
      }
      block(parts.lidSlate, 0.3, 0.1, D - 0.2, sx * (W / 2 - 0.15), HL - 0.03, D / 2);
    }
    block(parts.lidGold, 0.56, 0.12, D - 0.12, 0, HL + 0.02, D / 2);
    block(parts.lidGold, 0.36, 0.08, D - 0.3, 0, HL + 0.12, D / 2);
    const merged = (list: Mesh[], material: StandardMaterial, parent: TransformNode, name: string) => {
      const m = Mesh.MergeMeshes(list, true, true);
      if (!m) return;
      m.name = name;
      m.material = material;
      m.parent = parent;
    };
    merged(parts.slate, slate, this.boxRoot, "zombies-box-slate-body");
    merged(parts.gold, gold, this.boxRoot, "zombies-box-gold-body");
    this.lid = new TransformNode("zombies-box-lid", scene);
    this.lid.parent = this.boxRoot;
    this.lid.position.set(0, HB, -D / 2); // (hinged at the back)
    merged(parts.lidSlate, slate, this.lid, "zombies-box-slate-lid");
    merged(parts.lidGold, gold, this.lid, "zombies-box-gold-lid");
    const markTex = questionTexture(scene);
    const markMat = new StandardMaterial("zombies-box-mark", scene);
    markMat.diffuseColor = Color3.Black();
    markMat.specularColor = Color3.Black();
    markMat.emissiveTexture = markTex;
    markMat.opacityTexture = markTex;
    markMat.disableLighting = true;
    const mark = MeshBuilder.CreatePlane("zombies-box-q", { size: 0.34 }, scene);
    mark.position.set(0, HB - 0.12, D / 2 + 0.135);
    mark.rotation.y = Math.PI;
    mark.material = markMat;
    mark.parent = this.boxRoot;
    // The column of light while it waits.
    this.beam = MeshBuilder.CreateCylinder("zombies-box-beam", { height: 40, diameterTop: 1.6, diameterBottom: 1.1, tessellation: 18, cap: Mesh.NO_CAP }, scene);
    this.beam.position.y = 20;
    this.beam.parent = this.boxRoot;
    const beamMat = new StandardMaterial("zombies-box-beam-mat", scene);
    beamMat.disableLighting = true;
    beamMat.diffuseColor = Color3.Black();
    beamMat.emissiveColor = new Color3(0.45, 0.8, 1);
    beamMat.opacityTexture = verticalFade(scene);
    beamMat.alphaMode = 1;
    beamMat.backFaceCulling = false;
    beamMat.disableDepthWrite = true;
    this.beam.material = beamMat;
    this.boxGlow = sparkles(scene, "zombies-box-glow", new Color4(0.6, 0.9, 1, 1), new Color4(1, 0.85, 0.4, 1));
    this.boxGlow.emitter = this.spots.box.add(new Vector3(0, HB + HL + 0.4, 0));

    // ---------- The Workbench ----------
    const bench = new TransformNode("zombies-bench", scene);
    bench.parent = this.root;
    at(bench, this.spots.bench);
    const top = MeshBuilder.CreateBox("zombies-bench-top", { width: 2.6, height: 0.16, depth: 1.1 }, scene);
    top.position.y = 0.95;
    top.material = wood;
    top.parent = bench;
    for (const [x, z] of [
      [-1.15, -0.42],
      [1.15, -0.42],
      [-1.15, 0.42],
      [1.15, 0.42],
    ]) {
      const leg = MeshBuilder.CreateBox("zombies-bench-leg", { width: 0.14, height: 0.95, depth: 0.14 }, scene);
      leg.position.set(x, 0.47, z);
      leg.material = darkWood;
      leg.parent = bench;
    }
    const anvilBase = MeshBuilder.CreateBox("zombies-anvil-base", { width: 0.34, height: 0.22, depth: 0.3 }, scene);
    anvilBase.position.set(-0.55, 1.14, 0);
    anvilBase.material = iron;
    anvilBase.parent = bench;
    const anvil = MeshBuilder.CreateBox("zombies-anvil", { width: 0.7, height: 0.18, depth: 0.3 }, scene);
    anvil.position.set(-0.55, 1.33, 0);
    anvil.material = iron;
    anvil.parent = bench;
    const horn = MeshBuilder.CreateCylinder("zombies-anvil-horn", { height: 0.32, diameterTop: 0, diameterBottom: 0.17, tessellation: 10 }, scene);
    horn.rotation.z = Math.PI / 2;
    horn.position.set(-1.05, 1.33, 0);
    horn.material = iron;
    horn.parent = bench;
    const wheel = MeshBuilder.CreateCylinder("zombies-grindstone", { height: 0.14, diameter: 0.62, tessellation: 22 }, scene);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(0.7, 1.36, 0);
    wheel.material = stone;
    wheel.parent = bench;
    // A rack over it with blades hung up.
    const rack = MeshBuilder.CreateBox("zombies-bench-rack", { width: 2.4, height: 0.1, depth: 0.1 }, scene);
    rack.position.set(0, 2.3, 0.5);
    rack.material = darkWood;
    rack.parent = bench;
    for (const x of [-1.15, 1.15]) {
      const post = MeshBuilder.CreateBox("zombies-bench-post", { width: 0.1, height: 1.35, depth: 0.1 }, scene);
      post.position.set(x, 1.65, 0.5);
      post.material = darkWood;
      post.parent = bench;
    }
    for (let i = 0; i < 4; i++) {
      const tool = MeshBuilder.CreateBox("zombies-bench-tool", { width: 0.06, height: 0.6, depth: 0.02 }, scene);
      tool.position.set(-0.8 + i * 0.52, 1.95, 0.52);
      tool.material = iron;
      tool.parent = bench;
    }
    const fire = sparkles(scene, "zombies-bench-sparks", new Color4(1, 0.7, 0.3, 1), new Color4(1, 0.45, 0.1, 1));
    fire.emitter = this.spots.bench.add(new Vector3(0, 1.45, 0));
    fire.emitRate = 6;

    // ---------- The leaf stall: a small table, its baskets of leaves in their colours ----------
    const stall = new TransformNode("zombies-leaves", scene);
    stall.parent = this.root;
    at(stall, this.spots.leaves);
    const plank = MeshBuilder.CreateBox("zombies-leaves-top", { width: 1.5, height: 0.09, depth: 0.7 }, scene);
    plank.position.y = 0.72;
    plank.material = mat("zombies-leaves-wood", new Color3(0.36, 0.23, 0.12));
    plank.parent = stall;
    for (const [x, z] of [
      [-0.64, -0.26],
      [0.64, -0.26],
      [-0.64, 0.26],
      [0.64, 0.26],
    ]) {
      const leg = MeshBuilder.CreateBox("zombies-leaves-leg", { width: 0.08, height: 0.68, depth: 0.08 }, scene);
      leg.position.set(x, 0.34, z);
      leg.material = plank.material;
      leg.parent = stall;
    }
    const wicker = mat("zombies-leaves-basket", new Color3(0.55, 0.4, 0.2));
    (
      [
        [-0.47, new Color3(0.2, 0.75, 0.3)],
        [0, new Color3(0.9, 0.3, 0.6)],
        [0.47, new Color3(0.3, 0.62, 0.9)],
      ] as const
    ).forEach(([x, colour], i) => {
      const basket = MeshBuilder.CreateCylinder("zombies-leaves-basket", { diameterTop: 0.42, diameterBottom: 0.3, height: 0.2, tessellation: 12 }, scene);
      basket.position.set(x, 0.86, 0);
      basket.material = wicker;
      basket.parent = stall;
      const heap = MeshBuilder.CreateSphere("zombies-leaves-heap", { diameter: 0.38, segments: 6 }, scene);
      heap.scaling.y = 0.55;
      heap.position.set(x, 0.97, 0);
      heap.material = mat(`zombies-leaves-green-${i}`, colour, colour.scale(0.28));
      heap.parent = stall;
    });

    // ---------- The Cauldron ----------
    const pot = new TransformNode("zombies-cauldron", scene);
    pot.parent = this.root;
    at(pot, this.spots.cauldron, false);
    // (Old blackened iron — dark, but lit: its round reads, its rim catches the light and the fire glows up its belly.)
    const potMat = mat("zombies-pot", new Color3(0.2, 0.19, 0.2), new Color3(0.07, 0.02, 0.01), 0.45);
    potMat.specularPower = 24;
    const bowl = MeshBuilder.CreateSphere("zombies-pot-bowl", { diameter: 2.6, segments: 20, slice: 0.62 }, scene);
    bowl.rotation.x = Math.PI; // (open at the top)
    bowl.position.y = 1.55;
    // (Its inside drawn too — empty, a single-sided bowl let the view straight through its far wall from within.)
    const bowlMat = potMat.clone("zombies-pot-bowl");
    bowlMat.backFaceCulling = false;
    bowlMat.twoSidedLighting = true;
    bowl.material = bowlMat;
    bowl.parent = pot;
    const rim = MeshBuilder.CreateTorus("zombies-pot-rim", { diameter: 2.2, thickness: 0.16, tessellation: 36 }, scene);
    rim.position.y = 1.86;
    rim.material = iron;
    // Rivets round its belly.
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const rivet = MeshBuilder.CreateSphere("zombies-pot-rivet", { diameter: 0.1, segments: 4 }, scene);
      rivet.position.set(Math.sin(a) * 1.22, 1.35, Math.cos(a) * 1.22);
      rivet.material = iron;
      rivet.parent = pot;
    }
    rim.parent = pot;
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const leg = MeshBuilder.CreateCylinder("zombies-pot-leg", { height: 0.7, diameterTop: 0.16, diameterBottom: 0.1, tessellation: 8 }, scene);
      leg.position.set(Math.sin(a) * 0.85, 0.32, Math.cos(a) * 0.85);
      leg.rotation.set(Math.cos(a) * 0.25, 0, -Math.sin(a) * 0.25);
      leg.material = potMat;
      leg.parent = pot;
    }
    // (A low mound of coals, not a flat disc laid on the floor — that flickered against the arena's paving under it.)
    const coals = MeshBuilder.CreateCylinder("zombies-pot-coals", { height: 0.18, diameterTop: 1.3, diameterBottom: 1.8, tessellation: 20 }, scene);
    coals.position.y = 0.09;
    coals.material = mat("zombies-coals", new Color3(0.1, 0.03, 0.02), new Color3(0.6, 0.15, 0.02));
    coals.parent = pot;
    this.lavaMat = new StandardMaterial("zombies-lava", scene);
    this.lavaMat.diffuseColor = Color3.Black();
    this.lavaMat.specularColor = Color3.Black();
    this.lavaMat.emissiveTexture = lavaTexture(scene);
    this.lavaMat.disableLighting = true;
    this.lava = MeshBuilder.CreateDisc("zombies-lava-top", { radius: 1.02, tessellation: 32 }, scene);
    this.lava.rotation.x = Math.PI / 2;
    this.lava.material = this.lavaMat;
    this.lava.parent = pot;
    this.lava.setEnabled(false);
    this.embers = sparkles(scene, "zombies-pot-embers", new Color4(1, 0.5, 0.15, 1), new Color4(1, 0.2, 0.05, 1));
    this.embers.emitter = this.spots.cauldron.add(new Vector3(0, 0.3, 0));
    this.embers.emitRate = 5;
    this.spill = new ParticleSystem("zombies-pot-spill", 160, scene);
    this.spill.particleTexture = glowDot(scene);
    this.spill.emitter = this.spots.cauldron.add(new Vector3(0, 1.85, 0));
    this.spill.createCylinderEmitter(1.05, 0.05, 0, 0);
    this.spill.direction1 = new Vector3(-0.6, 0.2, -0.6);
    this.spill.direction2 = new Vector3(0.6, 1.4, 0.6);
    this.spill.gravity = new Vector3(0, -9, 0);
    this.spill.minEmitPower = 0.6;
    this.spill.maxEmitPower = 1.6;
    this.spill.minLifeTime = 0.5;
    this.spill.maxLifeTime = 1.1;
    this.spill.minSize = 0.12;
    this.spill.maxSize = 0.32;
    this.spill.color1 = new Color4(1, 0.45, 0.08, 1);
    this.spill.color2 = new Color4(1, 0.2, 0.04, 1);
    this.spill.colorDead = new Color4(0.4, 0.05, 0, 0);
    this.spill.blendMode = ParticleSystem.BLENDMODE_ADD;
    this.spill.emitRate = 0;
    this.spill.start();
    // The bar under it (souls so far, and how many it wants).
    this.barTex = new DynamicTexture("zombies-pot-bar", { width: 512, height: 96 }, scene, true);
    this.barTex.hasAlpha = true;
    const barMat = new StandardMaterial("zombies-pot-bar-mat", scene);
    barMat.diffuseColor = Color3.Black();
    barMat.specularColor = Color3.Black();
    barMat.emissiveTexture = this.barTex;
    barMat.opacityTexture = this.barTex;
    barMat.disableLighting = true;
    barMat.backFaceCulling = false;
    this.bar = MeshBuilder.CreatePlane("zombies-pot-bar-plane", { width: 2.6, height: 0.49 }, scene);
    this.bar.billboardMode = Mesh.BILLBOARDMODE_Y;
    this.bar.position.copyFrom(this.spots.cauldron.add(new Vector3(0, 2.75, 0)));
    this.bar.material = barMat;
    this.bar.parent = this.root;
    this.soulMat = new StandardMaterial("zombies-soul", scene);
    this.soulMat.disableLighting = true;
    this.soulMat.diffuseColor = Color3.Black();
    this.soulMat.emissiveColor = new Color3(1, 0.3, 0.08);
    this.soulMat.opacityTexture = glowDot(scene);
    this.soulMat.alphaMode = 1;
    this.soulMat.disableDepthWrite = true;
    for (const m of this.root.getChildMeshes()) m.isPickable = false;
    this.setVisible(false);
  }

  setVisible(on: boolean) {
    this.root.setEnabled(on);
    this.boxGlow.emitRate = on ? 10 : 0;
    this.embers.emitRate = on ? 5 : 0;
    if (!on) {
      this.spill.emitRate = 0;
      this.hideShown();
      for (const s of this.souls) s.mesh.dispose();
      this.souls.length = 0;
    }
  }

  /** A soul, from where a foe fell, to the cauldron. */
  sendSoul(from: Vector3) {
    if (this.souls.length > 24) return;
    const mesh = MeshBuilder.CreatePlane("zombies-soul-orb", { size: 0.7 }, this.scene);
    mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
    mesh.material = this.soulMat;
    mesh.isPickable = false;
    mesh.position.copyFrom(from);
    this.souls.push({ mesh, from: from.clone(), t: 0 });
  }

  /** It boils over (its souls all in). */
  overflow() {
    this.overflowT = 0;
  }

  update(dt: number, box: BoxState, sink: number, cauldron: CauldronState) {
    this.clock += dt;
    // ---------- The box ----------
    const open = box.phase === "idle" ? 0 : 1;
    const lidAngle = -1.9 * open;
    this.lid.rotation.x += (lidAngle - this.lid.rotation.x) * Math.min(1, dt * 8);
    this.beam.setEnabled(box.phase === "idle");
    (this.beam.material as StandardMaterial).alpha = 0.55 + 0.15 * Math.sin(this.clock * 2);
    const over = this.spots.box.add(new Vector3(0, 1.9, 0));
    if (box.phase === "spinning") {
      // Through them all, quick at first, slowing down — the last few seconds settling on what it rolled.
      const k = Math.min(1, box.t / BOX_SPIN_SECONDS);
      const gap = 0.07 + 0.32 * k * k;
      this.cycleT -= dt;
      if (this.cycleT <= 0) {
        this.cycleT = gap;
        this.cycleIndex = (this.cycleIndex + 1 + Math.floor(Math.random() * 3)) % BOX_WEIGHTS.length;
        this.showWeapon(k > 0.92 && box.weapon ? box.weapon : BOX_WEIGHTS[this.cycleIndex][0]);
      }
      this.placeShown(over.add(new Vector3(0, 0.35 * k, 0)), this.clock * 1.5);
    } else if (box.phase === "offer" && box.weapon) {
      this.showWeapon(box.weapon);
      // Floating over it, turning slowly — sinking back into it as the seconds go.
      this.placeShown(over.add(new Vector3(0, 0.35 - 1.3 * sink + Math.sin(this.clock * 2.2) * 0.05, 0)), this.clock * 0.8);
    } else this.hideShown();
    // ---------- The cauldron ----------
    const fill = cauldron.phase === "full" ? 1 : cauldron.phase === "filling" ? cauldron.souls / Math.max(1, cauldron.needed) : 0;
    this.lava.setEnabled(fill > 0.001);
    this.lava.position.y = 0.55 + 1.24 * fill;
    this.lava.scaling.setAll(0.5 + 0.5 * Math.sqrt(fill));
    const tex = this.lavaMat.emissiveTexture as DynamicTexture;
    tex.uOffset += dt * 0.03;
    tex.vOffset += dt * 0.02;
    this.lavaMat.emissiveColor = new Color3(0.2, 0.02, 0).scale(0.5 + 0.5 * Math.sin(this.clock * 3));
    this.embers.emitRate = this.root.isEnabled() ? 5 + 25 * fill : 0;
    // Boiling over: a burst, then a steady spill down its sides.
    if (this.overflowT >= 0) {
      this.overflowT += dt;
      this.spill.emitRate = this.overflowT < 1.2 ? 260 : 40;
    } else this.spill.emitRate = cauldron.phase === "full" ? 40 : 0;
    this.drawBar(cauldron);
    // The souls flying in: up from the foe, then down into the pot.
    const into = this.spots.cauldron.add(new Vector3(0, 1.6, 0));
    for (let i = this.souls.length - 1; i >= 0; i--) {
      const s = this.souls[i];
      s.t += dt / 1.1;
      const t = Math.min(1, s.t);
      const p = Vector3.Lerp(s.from, into, t * t * (3 - 2 * t));
      p.y += Math.sin(t * Math.PI) * 4;
      s.mesh.position.copyFrom(p);
      if (t >= 1) {
        s.mesh.dispose();
        this.souls.splice(i, 1);
      }
    }
  }

  private drawBar(c: CauldronState) {
    const key = `${c.phase}:${c.souls}:${c.needed}`;
    if (key === this.barShown) return;
    this.barShown = key;
    const ctx = this.barTex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 512, 96);
    const label =
      c.phase === "empty"
        ? "THE CAULDRON — CHOOSE A POWER"
        : c.phase === "choosing"
          ? "WAITING FOR EVERYONE TO CHOOSE"
          : c.phase === "full"
            ? "OVERFLOWING — POWER AWAKE"
            : `SOULS  ${c.souls} / ${c.needed}`;
    ctx.font = "bold 30px Georgia, serif";
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(0,0,0,0.65)";
    ctx.fillText(label, 258, 36);
    ctx.fillStyle = c.phase === "full" ? "#ffb347" : "#ffe7c9";
    ctx.fillText(label, 256, 34);
    ctx.fillStyle = "rgba(0,0,0,0.6)";
    roundRect(ctx, 26, 52, 460, 26, 13);
    ctx.fill();
    const k = c.phase === "full" ? 1 : c.phase === "filling" ? c.souls / Math.max(1, c.needed) : 0;
    if (k > 0) {
      const g = ctx.createLinearGradient(30, 0, 482, 0);
      g.addColorStop(0, "#7a0d00");
      g.addColorStop(1, "#ff5a1a");
      ctx.fillStyle = g;
      roundRect(ctx, 30, 56, Math.max(18, 452 * k), 18, 9);
      ctx.fill();
    }
    ctx.strokeStyle = "rgba(255,200,150,0.6)";
    ctx.lineWidth = 2;
    roundRect(ctx, 26, 52, 460, 26, 13);
    ctx.stroke();
    this.barTex.update();
  }

  private showWeapon(kind: WeaponKind) {
    if (this.shownKind === kind && this.shown) return;
    this.shown?.root.setEnabled(false);
    let model = this.models.get(kind);
    if (!model) {
      model = createWeapon(this.scene, kind, "zombies-box");
      model.root.parent = null;
      this.models.set(kind, model);
    }
    model.root.setEnabled(true);
    this.shown = model;
    this.shownKind = kind;
  }

  private placeShown(at: Vector3, spin: number) {
    if (!this.shown) return;
    const r = this.shown.root;
    r.rotationQuaternion = null;
    r.position.copyFrom(at);
    r.rotation.set(0, spin, Math.PI / 2); // (lying along, turning slowly)
    r.scaling.setAll(SHOWN_SCALE); // (bigger than in a hand: it has to read from a few strides off)
  }

  private hideShown() {
    this.shown?.root.setEnabled(false);
    this.shown = null;
    this.shownKind = null;
  }

  dispose() {
    for (const m of this.models.values()) m.root.dispose(false, true);
    this.models.clear();
    for (const p of [this.boxGlow, this.embers, this.spill]) p.dispose();
    this.root.dispose(false, true);
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function glowDot(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture("zombies-dot", 32, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.4, "rgba(255,255,255,0.5)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  tex.update();
  tex.hasAlpha = true;
  return tex;
}

function sparkles(scene: Scene, name: string, a: Color4, b: Color4): ParticleSystem {
  const ps = new ParticleSystem(name, 60, scene);
  ps.particleTexture = glowDot(scene);
  ps.emitter = Vector3.Zero();
  ps.minEmitBox = new Vector3(-0.8, 0, -0.5);
  ps.maxEmitBox = new Vector3(0.8, 0.3, 0.5);
  ps.direction1 = new Vector3(-0.2, 0.6, -0.2);
  ps.direction2 = new Vector3(0.2, 1.4, 0.2);
  ps.minEmitPower = 0.4;
  ps.maxEmitPower = 1;
  ps.minLifeTime = 0.8;
  ps.maxLifeTime = 1.6;
  ps.minSize = 0.05;
  ps.maxSize = 0.14;
  ps.color1 = a;
  ps.color2 = b;
  ps.colorDead = new Color4(a.r, a.g, a.b, 0);
  ps.blendMode = ParticleSystem.BLENDMODE_ADD;
  ps.emitRate = 0;
  ps.start();
  return ps;
}

/** A glowing blue question mark, hand-lettered. */
function questionTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture("zombies-question", 128, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, 128, 128);
  ctx.font = "bold 104px Georgia, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(120, 210, 255, 1)";
  ctx.shadowBlur = 18;
  ctx.fillStyle = "rgba(200, 240, 255, 1)";
  ctx.fillText("?", 64, 70);
  tex.update();
  tex.hasAlpha = true;
  return tex;
}

/** Bright at its foot, gone toward its top. */
function verticalFade(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture("zombies-fade", { width: 8, height: 128 }, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, "rgba(255,255,255,0)");
  g.addColorStop(0.7, "rgba(255,255,255,0.35)");
  g.addColorStop(1, "rgba(255,255,255,0.9)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 8, 128);
  tex.update();
  tex.hasAlpha = true;
  return tex;
}

/** Molten rock: dark crust cracked with bright orange. */
function lavaTexture(scene: Scene): DynamicTexture {
  const size = 256;
  const tex = new DynamicTexture("zombies-lava-tex", size, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = "#ff4a0a";
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 90; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 6 + Math.random() * 26;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, "rgba(255,220,90,0.9)");
    g.addColorStop(1, "rgba(255,220,90,0)");
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = `rgba(60,10,0,${0.4 + Math.random() * 0.4})`;
    ctx.beginPath();
    ctx.ellipse(Math.random() * size, Math.random() * size, 8 + Math.random() * 20, 5 + Math.random() * 12, Math.random() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  tex.update();
  tex.wrapU = 1;
  tex.wrapV = 1;
  return tex;
}
