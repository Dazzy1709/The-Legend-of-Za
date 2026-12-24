// src/babylon/world/ArenaBarrier.ts
// The dome of light a story boss fight is fought in (see the "boss" objective): a wall of blue lattice rising round it, brightest at
// its foot, closing over the top in a shallow dome of the same lattice — a cage of light, roof and all, its pattern drifting slowly
// round — with a bright line on the ground where it stands and another where the wall meets the roof. It comes up and goes down with
// a short fade. Nobody gets through it (GameEngine keeps the player in and everyone else out) — this is its look.

import { Color3, DynamicTexture, Mesh, MeshBuilder, type Scene, StandardMaterial, Texture } from "@babylonjs/core";
import { sampleGroundHeight } from "./TerrainBuilder";

const HEIGHT = 9.1;
/** How high the roof rises over the wall's top, as a share of the arena's radius (a dome, not a ball). */
const DOME_RISE = 0.5;
const FADE_SECONDS = 0.6;

export class ArenaBarrier {
  private wall: Mesh;
  private wallMat: StandardMaterial;
  private line: Mesh;
  private lineMat: StandardMaterial;
  private shown = 0;
  private wanted = 1;
  private clock = 0;
  private texture: DynamicTexture;
  private dome: Mesh;
  private domeMat: StandardMaterial;
  private domeTexture: DynamicTexture;
  private seam: Mesh;

  /** Where its roof is (world height) `d` m out from its middle — nobody gets out over it (GameEngine keeps him under it). */
  roofAt(d: number): number {
    const k = Math.min(1, d / this.arena.radius);
    return this.ground + HEIGHT - 0.2 + this.arena.radius * DOME_RISE * Math.sqrt(1 - k * k);
  }
  private ground: number;

  constructor(
    private scene: Scene,
    private arena: { x: number; z: number; radius: number },
    /** `dome`: false for an open sky over it (a foe that flies). `colour`: its light's, if not blue. */
    look: { dome?: boolean; colour?: Color3 } = {},
  ) {
    const ground = sampleGroundHeight(arena.x, arena.z);
    this.ground = ground;
    this.wall = MeshBuilder.CreateCylinder("arena-barrier", { height: HEIGHT, diameter: arena.radius * 2, tessellation: 72, cap: Mesh.NO_CAP }, scene);
    this.wall.position.set(arena.x, ground + HEIGHT / 2 - 0.2, arena.z);
    this.texture = latticeTexture(scene);
    this.texture.wrapU = Texture.WRAP_ADDRESSMODE;
    this.texture.uScale = Math.round((arena.radius * 2 * Math.PI) / 3);
    this.wallMat = new StandardMaterial("arena-barrier-mat", scene);
    this.wallMat.diffuseColor = Color3.Black();
    this.wallMat.specularColor = Color3.Black();
    this.wallMat.emissiveColor = look.colour ?? new Color3(0.35, 0.65, 1);
    this.wallMat.opacityTexture = this.texture;
    this.wallMat.disableLighting = true;
    this.wallMat.backFaceCulling = false;
    this.wallMat.disableDepthWrite = true;
    this.wallMat.alphaMode = 1; // additive: light, not glass
    this.wallMat.alpha = 0;
    this.wall.material = this.wallMat;
    this.line = MeshBuilder.CreateTorus("arena-barrier-line", { diameter: arena.radius * 2, thickness: 0.12, tessellation: 96 }, scene);
    this.line.position.set(arena.x, ground + 0.06, arena.z);
    this.lineMat = new StandardMaterial("arena-barrier-line-mat", scene);
    this.lineMat.diffuseColor = Color3.Black();
    this.lineMat.specularColor = Color3.Black();
    this.lineMat.emissiveColor = look.colour?.scale(1.4) ?? new Color3(0.55, 0.85, 1);
    this.lineMat.disableLighting = true;
    this.lineMat.alpha = 0;
    this.line.material = this.lineMat;
    // The roof: the top half of a sphere, squashed into a shallow dome sitting on the wall.
    this.dome = MeshBuilder.CreateSphere("arena-barrier-dome", { diameter: arena.radius * 2, segments: 32, slice: 0.5, sideOrientation: Mesh.DOUBLESIDE }, scene);
    this.dome.scaling.y = DOME_RISE;
    this.dome.position.set(arena.x, ground + HEIGHT - 0.2, arena.z);
    this.domeTexture = domeTexture(scene);
    this.domeTexture.wrapU = Texture.WRAP_ADDRESSMODE;
    this.domeTexture.wrapV = Texture.WRAP_ADDRESSMODE;
    this.domeTexture.uScale = Math.round((arena.radius * 2 * Math.PI) / 6);
    this.domeTexture.vScale = Math.max(2, Math.round(arena.radius / 5));
    this.domeMat = this.wallMat.clone("arena-barrier-dome-mat");
    this.domeMat.opacityTexture = this.domeTexture;
    this.dome.material = this.domeMat;
    this.seam = MeshBuilder.CreateTorus("arena-barrier-seam", { diameter: arena.radius * 2, thickness: 0.1, tessellation: 96 }, scene);
    this.seam.position.set(arena.x, ground + HEIGHT - 0.2, arena.z);
    this.seam.material = this.lineMat;
    this.dome.setEnabled(look.dome !== false);
    for (const m of [this.wall, this.line, this.dome, this.seam]) {
      m.isPickable = false;
      m.alwaysSelectAsActiveMesh = true;
    }
    this.observer = scene.onBeforeRenderObservable.add(() => this.update(Math.min(0.1, scene.getEngine().getDeltaTime() / 1000)));
  }

  private observer: ReturnType<Scene["onBeforeRenderObservable"]["add"]>;

  /** Takes it down (fading), then gone for good. */
  dispose() {
    this.wanted = 0;
  }

  private update(dt: number) {
    this.clock += dt;
    this.shown += Math.max(-dt / FADE_SECONDS, Math.min(dt / FADE_SECONDS, this.wanted - this.shown));
    const pulse = 0.85 + 0.15 * Math.sin(this.clock * 2.2);
    this.wallMat.alpha = 0.75 * this.shown * pulse;
    this.domeMat.alpha = 0.55 * this.shown * pulse;
    this.lineMat.alpha = this.shown;
    this.texture.uOffset = this.clock * 0.02;
    this.domeTexture.uOffset = this.clock * 0.02;
    if (this.wanted === 0 && this.shown <= 0) {
      this.scene.onBeforeRenderObservable.remove(this.observer);
      this.wall.dispose();
      this.line.dispose();
      this.dome.dispose();
      this.seam.dispose();
      this.wallMat.dispose();
      this.domeMat.dispose();
      this.lineMat.dispose();
      this.texture.dispose();
      this.domeTexture.dispose();
    }
  }
}

/** The wall's lattice: diamond lines, brightest at the foot, fainter as it climbs — but still there where it meets the roof. */
function latticeTexture(scene: Scene): DynamicTexture {
  const w = 64;
  const h = 128;
  const tex = new DynamicTexture("arena-barrier-tex", { width: w, height: h }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const v = y / (h - 1); // 0 at the top
      const a = (u + v * 2) % 0.5;
      const b = (u - v * 2 + 10) % 0.5;
      const line = Math.max(Math.max(0, 1 - Math.min(a, 0.5 - a) / 0.03), Math.max(0, 1 - Math.min(b, 0.5 - b) / 0.03));
      const rise = 0.35 + 0.65 * Math.pow(v, 1.6); // (bright at its foot, fainter toward the top)
      const alpha = (0.12 + 0.75 * line) * rise + Math.exp(-Math.pow((1 - v) / 0.04, 2)) * 0.6;
      const i = (y * w + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(Math.min(1, alpha) * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  tex.update();
  tex.hasAlpha = true;
  return tex;
}

/** The roof's lattice: the same diamond lines, evenly faint all over. */
function domeTexture(scene: Scene): DynamicTexture {
  const w = 64;
  const h = 64;
  const tex = new DynamicTexture("arena-barrier-dome-tex", { width: w, height: h }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const v = y / h;
      const a = (u + v) % 0.5;
      const b = (u - v + 10) % 0.5;
      const line = Math.max(Math.max(0, 1 - Math.min(a, 0.5 - a) / 0.04), Math.max(0, 1 - Math.min(b, 0.5 - b) / 0.04));
      const i = (y * w + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(Math.min(1, 0.06 + 0.5 * line) * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  tex.update();
  tex.hasAlpha = true;
  return tex;
}
