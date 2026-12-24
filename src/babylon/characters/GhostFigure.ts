// src/babylon/characters/GhostFigure.ts
// The ghost of the Lost Haze Ruins (Chapter Five): the ancient sorcerer only the chosen can see. Not a skinned character — one still
// model ("Low Poly Ghost Character" by TheoClarke, CC-BY-4.0), made to haunt: drawn pale and see-through, glowing a cold blue, hovering
// a little off the ground and bobbing, swaying as it drifts, wisps of light rising off it; it fades in and out rather than popping.
// Played in cutscenes as an actor (see CutsceneActors) and stood in the cave by GameEngine while it waits for Clipper.

import { Color3, Color4, type AbstractMesh, DynamicTexture, Mesh, MeshBuilder, ParticleSystem, type Scene, SceneLoader, StandardMaterial, type Texture, TransformNode, Vector3 } from "@babylonjs/core";
import { GHOST_MODEL } from "../../content/assetPaths";
import { sampleGroundHeight } from "../world/TerrainBuilder";

/** How tall it stands (m), how high it hovers off the ground, and how far it bobs (m) and how quickly. */
const HEIGHT = 2.4;
const HOVER = 0.35;
const BOB = 0.14;
const BOB_RATE = 1.5;
/** How quickly it fades in or out (opacity a second). */
const FADE_RATE = 1.6;
/** How see-through it is, fully there. */
const OPACITY = 0.55;
const GLOW = new Color3(0.55, 0.85, 1);

export class GhostFigure {
  readonly root: TransformNode;
  readonly position = new Vector3();
  yaw = 0;
  private meshes: AbstractMesh[] = [];
  private material: StandardMaterial;
  private halo: Mesh;
  private wisps: ParticleSystem;
  private clock = Math.random() * 10;
  private shown = 0;
  private wantShown = 1;
  /** Speaking: its glow quickens (see update). */
  speaking = false;

  private constructor(scene: Scene) {
    this.root = new TransformNode("haze-ghost", scene);
    this.material = new StandardMaterial("haze-ghost-mat", scene);
    this.material.disableLighting = true;
    this.material.diffuseColor = Color3.Black();
    this.material.specularColor = Color3.Black();
    this.material.backFaceCulling = false;
    this.material.alpha = 0;
    const halo = MeshBuilder.CreatePlane("haze-ghost-halo", { size: HEIGHT * 1.9 }, scene);
    halo.billboardMode = Mesh.BILLBOARDMODE_ALL;
    const hm = new StandardMaterial("haze-ghost-halo-mat", scene);
    hm.disableLighting = true;
    hm.emissiveColor = new Color3(0.25, 0.5, 0.8);
    hm.opacityTexture = softDot(scene);
    hm.alphaMode = 1;
    hm.disableDepthWrite = true;
    halo.material = hm;
    halo.isPickable = false;
    halo.parent = this.root;
    halo.position.y = HEIGHT * 0.5;
    this.halo = halo;
    const wisps = new ParticleSystem("haze-ghost-wisps", 70, scene);
    wisps.particleTexture = hm.opacityTexture as DynamicTexture;
    wisps.emitter = new Vector3();
    wisps.minEmitBox = new Vector3(-0.45, 0, -0.45);
    wisps.maxEmitBox = new Vector3(0.45, HEIGHT * 0.7, 0.45);
    wisps.direction1 = new Vector3(-0.1, 0.5, -0.1);
    wisps.direction2 = new Vector3(0.1, 1, 0.1);
    wisps.minEmitPower = 0.3;
    wisps.maxEmitPower = 0.7;
    wisps.minLifeTime = 1;
    wisps.maxLifeTime = 2;
    wisps.minSize = 0.06;
    wisps.maxSize = 0.18;
    wisps.color1 = new Color4(0.7, 0.92, 1, 0.9);
    wisps.color2 = new Color4(0.45, 0.75, 1, 0.7);
    wisps.colorDead = new Color4(0.3, 0.5, 1, 0);
    wisps.blendMode = ParticleSystem.BLENDMODE_ADD;
    wisps.emitRate = 0;
    wisps.start();
    this.wisps = wisps;
  }

  /** Loads the model; resolves once it's ready (hidden — see show). */
  static async create(scene: Scene): Promise<GhostFigure> {
    const ghost = new GhostFigure(scene);
    const container = await SceneLoader.LoadAssetContainerAsync(GHOST_MODEL.folder, GHOST_MODEL.file, scene);
    container.addAllToScene();
    // Its own picture as a glow (see-through, cold blue over it) in place of the file's material.
    const original = container.materials[0] as unknown as { albedoTexture?: Texture; emissiveTexture?: Texture } | undefined;
    ghost.material.emissiveTexture = original?.emissiveTexture ?? original?.albedoTexture ?? null;
    ghost.material.emissiveColor = GLOW.scale(0.55);
    const top = container.meshes[0];
    top.parent = ghost.root;
    ghost.meshes = container.meshes.filter((m) => m.getTotalVertices() > 0);
    for (const m of ghost.meshes) {
      m.material = ghost.material;
      m.isPickable = false;
    }
    for (const m of container.materials) if (m !== ghost.material) m.dispose(false, false);
    // Stood on the ground at HEIGHT tall, whatever size it was made at.
    top.computeWorldMatrix(true);
    const { min, max } = top.getHierarchyBoundingVectors(true);
    const k = HEIGHT / Math.max(0.01, max.y - min.y);
    top.scaling.scaleInPlace(k);
    top.position.y -= min.y * k;
    top.position.x -= ((min.x + max.x) / 2) * k;
    top.position.z -= ((min.z + max.z) / 2) * k;
    ghost.root.setEnabled(false);
    return ghost;
  }

  /** Puts it at (x, z) on the ground, facing `yaw`. */
  place(x: number, z: number, yaw = this.yaw) {
    this.position.set(x, sampleGroundHeight(x, z), z);
    this.yaw = yaw;
  }

  /** Fades it in (or out); `now` skips the fade. */
  show(on: boolean, now = false) {
    this.wantShown = on ? 1 : 0;
    if (now) this.shown = this.wantShown;
    if (on) this.root.setEnabled(true);
  }

  get visible(): boolean {
    return this.shown > 0.01 || this.wantShown > 0;
  }

  update(dt: number) {
    this.clock += dt;
    this.shown += Math.sign(this.wantShown - this.shown) * Math.min(Math.abs(this.wantShown - this.shown), dt * FADE_RATE);
    if (this.shown <= 0.001 && this.wantShown === 0) {
      this.root.setEnabled(false);
      this.wisps.emitRate = 0;
      return;
    }
    const bob = Math.sin(this.clock * BOB_RATE) * BOB;
    this.root.position.set(this.position.x, this.position.y + HOVER + bob, this.position.z);
    this.root.rotation.set(Math.sin(this.clock * 0.9) * 0.03, this.yaw, Math.sin(this.clock * 0.7) * 0.04);
    // A cold glow, breathing — quicker, brighter while it speaks — and a flicker now and then.
    const breath = 0.85 + 0.15 * Math.sin(this.clock * (this.speaking ? 6 : 2));
    const flicker = Math.random() < 0.02 ? 0.6 : 1;
    this.material.alpha = OPACITY * this.shown * flicker;
    this.material.emissiveColor.copyFrom(GLOW.scale((this.speaking ? 0.8 : 0.6) * breath));
    this.halo.visibility = 0.5 * this.shown * breath;
    (this.wisps.emitter as Vector3).set(this.position.x, this.position.y + HOVER, this.position.z);
    this.wisps.emitRate = 22 * this.shown;
  }

  dispose() {
    this.wisps.dispose(false);
    this.root.dispose(false, true);
    this.material.dispose(true, true);
  }
}

function softDot(scene: Scene): DynamicTexture {
  const size = 64;
  const tex = new DynamicTexture("haze-ghost-dot", size, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, "rgba(255,255,255,0.9)");
  g.addColorStop(0.4, "rgba(255,255,255,0.35)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  tex.update();
  tex.hasAlpha = true;
  return tex;
}
