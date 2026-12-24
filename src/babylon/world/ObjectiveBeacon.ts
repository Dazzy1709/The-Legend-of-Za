// src/babylon/world/ObjectiveBeacon.ts
// Where the story wants him next, plain to see in the world: a tall shaft of golden light standing on the spot — seen over roofs and
// from far out in the wilds (no fog on it) — and a ring on the ground at its foot, breathing. It fades as he gets close (the spot's
// own marks — a person's diamond, a door — take over there) and is gone with no objective, or in a scene. Made once, moved each frame.

import { Color3, DynamicTexture, Mesh, MeshBuilder, type Scene, StandardMaterial, Vector3 } from "@babylonjs/core";
import { sampleGroundHeight } from "./TerrainBuilder";

/** The shaft's height and width (m), and how close he gets before it's faded out (m) — it starts to fade from FADE_FROM. */
const HEIGHT = 70;
const WIDTH = 1.6;
const GONE_WITHIN = 5;
const FADE_FROM = 16;

export class ObjectiveBeacon {
  private shaft: Mesh;
  private shaftMat: StandardMaterial;
  private ring: Mesh;
  private ringMat: StandardMaterial;
  private clock = 0;

  /** `colour`: the shaft's light — gold for the story's objective, the map's own violet for a waypoint he's set (see GameEngine). */
  constructor(scene: Scene, colour = new Color3(1, 0.78, 0.3), name = "objective-beacon") {
    this.shaft = MeshBuilder.CreateCylinder(name, { height: HEIGHT, diameterTop: WIDTH * 0.6, diameterBottom: WIDTH, tessellation: 16, cap: Mesh.NO_CAP }, scene);
    this.shaftMat = glow(scene, `${name}-mat`, colour);
    this.shaftMat.opacityTexture = shaftTexture(scene);
    this.shaft.material = this.shaftMat;
    this.ring = MeshBuilder.CreateTorus(`${name}-ring`, { diameter: 3.2, thickness: 0.16, tessellation: 48 }, scene);
    this.ringMat = glow(scene, `${name}-ring-mat`, Color3.Lerp(colour, Color3.White(), 0.1));
    this.ring.material = this.ringMat;
    for (const m of [this.shaft, this.ring]) {
      m.isPickable = false;
      m.alwaysSelectAsActiveMesh = true; // (seen from afar: never culled for being small)
      m.metadata = { ...(m.metadata ?? {}), moves: true }; // (never frozen in place — see GameEngine.freezeStaticMeshes)
      m.setEnabled(false);
    }
  }

  /** Each frame: where the objective is (null: none, or hidden) and where he is. */
  update(dt: number, at: { x: number; z: number } | null, player: Vector3) {
    this.clock += dt;
    const d = at ? Math.hypot(at.x - player.x, at.z - player.z) : 0;
    const shown = !!at && d > GONE_WITHIN;
    this.shaft.setEnabled(shown);
    this.ring.setEnabled(shown);
    if (!at || !shown) return;
    const ground = sampleGroundHeight(at.x, at.z);
    const near = Math.min(1, (d - GONE_WITHIN) / (FADE_FROM - GONE_WITHIN));
    const breathe = 0.75 + 0.25 * Math.sin(this.clock * 3);
    this.shaft.position.set(at.x, ground + HEIGHT / 2 - 0.2, at.z);
    // (Wider the further off it is, so it never thins to nothing on the horizon.)
    const wide = 1 + Math.min(3, d / 120);
    this.shaft.scaling.set(wide, 1, wide);
    this.shaftMat.alpha = 0.75 * near * breathe;
    this.ring.position.set(at.x, ground + 0.15, at.z);
    const swell = 1 + 0.15 * Math.sin(this.clock * 4);
    this.ring.scaling.set(swell, 1, swell);
    this.ringMat.alpha = 0.85 * near;
  }

  dispose() {
    this.shaft.dispose();
    this.ring.dispose();
  }
}

function glow(scene: Scene, name: string, colour: Color3): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = Color3.Black();
  m.specularColor = Color3.Black();
  m.emissiveColor = colour;
  m.disableLighting = true;
  m.backFaceCulling = false;
  m.disableDepthWrite = true;
  m.fogEnabled = false; // (seen from far out in the wilds, through the haze)
  m.alphaMode = 1; // additive: light
  return m;
}

/** The shaft's light: brightest at its foot, thinning away up it, its edges soft. */
function shaftTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture("objective-beacon-tex", { width: 32, height: 128 }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const g = ctx.createLinearGradient(0, 128, 0, 0);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.25, "rgba(255,255,255,0.7)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 128);
  tex.hasAlpha = true;
  tex.update();
  return tex;
}
