// src/babylon/menu/LobbyStage.ts
// The Multiplayer lobby's stage, in the manner of Modern Warfare 2019's and Fortnite's: the party stands together on a round of old
// stone under the evening sky, each idling in his own way — the player in front, the others either side of him as they join (and
// gone again as they leave). A small scene of its own, drawn on the menu's canvas: one light, a little fog, a slow drift of the camera
// — light enough for a phone. The menu puts each player's name over him (positions(), in the canvas's pixels).

import {
  ArcRotateCamera,
  Color3,
  Color4,
  DirectionalLight,
  Engine,
  HemisphericLight,
  MeshBuilder,
  ParticleSystem,
  Scene,
  StandardMaterial,
  Vector3,
  Matrix,
  DynamicTexture,
  Viewport,
  Mesh,
} from "@babylonjs/core";
import { SkeletalCharacter, type NinjaAnimation } from "../characters/SkeletalCharacter";

/** Where each of the four stands: the player in front, the others to his sides and a step behind. */
const SPOTS = [
  { x: 0, z: 0, yaw: 0 },
  { x: -2.1, z: 0.9, yaw: 0.25 },
  { x: 2.1, z: 0.9, yaw: -0.25 },
  { x: -4, z: 1.9, yaw: 0.45 },
];
const IDLES: NinjaAnimation[] = ["idle", "idle2", "idle3", "idle"];

export interface StageMember {
  id: string;
}

export class LobbyStage {
  private engine: Engine;
  private scene: Scene;
  private camera: ArcRotateCamera;
  private figures = new Map<string, { character: SkeletalCharacter | null; spot: number; loading: boolean }>();
  private order: string[] = [];
  private clock = 0;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement) {
    this.engine = new Engine(canvas, true, { antialias: true, stencil: false, powerPreference: "default" });
    this.engine.setHardwareScalingLevel(1 / Math.min(2, window.devicePixelRatio || 1));
    const scene = new Scene(this.engine);
    this.scene = scene;
    scene.clearColor = new Color4(0.07, 0.06, 0.09, 1);
    scene.fogMode = Scene.FOGMODE_EXP2;
    scene.fogDensity = 0.035;
    scene.fogColor = new Color3(0.12, 0.09, 0.12);
    scene.skipPointerMovePicking = true;
    this.camera = new ArcRotateCamera("lobby-cam", -Math.PI / 2, 1.42, 8.2, new Vector3(-0.9, 1.15, 0.6), scene);
    this.camera.minZ = 0.1;
    this.camera.fov = 0.62;
    // A warm key light from the front-left, a cool sky fill: the evening.
    const sky = new HemisphericLight("lobby-sky", new Vector3(0, 1, 0), scene);
    sky.intensity = 0.55;
    sky.diffuse = new Color3(0.6, 0.66, 0.85);
    sky.groundColor = new Color3(0.25, 0.16, 0.12);
    const key = new DirectionalLight("lobby-key", new Vector3(0.5, -0.8, 0.7), scene);
    key.intensity = 1.6;
    key.diffuse = new Color3(1, 0.78, 0.55);
    SkeletalCharacter.fillLight ??= sky;
    // The stone round they stand on, a glowing rim, and the dark beyond.
    const stone = new StandardMaterial("lobby-stone", scene);
    stone.diffuseColor = new Color3(0.36, 0.33, 0.3);
    stone.specularColor = new Color3(0.05, 0.05, 0.05);
    const platform = MeshBuilder.CreateCylinder("lobby-platform", { diameter: 13, height: 0.4, tessellation: 64 }, scene);
    platform.position.y = -0.2;
    platform.material = stone;
    const rim = MeshBuilder.CreateTorus("lobby-rim", { diameter: 13, thickness: 0.08, tessellation: 96 }, scene);
    const rimMat = new StandardMaterial("lobby-rim-mat", scene);
    rimMat.disableLighting = true;
    rimMat.emissiveColor = new Color3(0.95, 0.62, 0.22);
    rim.material = rimMat;
    const ground = MeshBuilder.CreateGround("lobby-ground", { width: 80, height: 80 }, scene);
    ground.position.y = -0.4;
    const groundMat = new StandardMaterial("lobby-ground-mat", scene);
    groundMat.diffuseColor = new Color3(0.08, 0.07, 0.07);
    groundMat.specularColor = Color3.Black();
    ground.material = groundMat;
    // A pale disc of light behind them (the sky's last glow) — and embers drifting up.
    const glowTex = new DynamicTexture("lobby-glow", 128, scene, false);
    const ctx = glowTex.getContext() as CanvasRenderingContext2D;
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "rgba(255,190,120,0.8)");
    g.addColorStop(1, "rgba(255,190,120,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    glowTex.update();
    glowTex.hasAlpha = true;
    const glow = MeshBuilder.CreatePlane("lobby-sun", { size: 26 }, scene);
    glow.position.set(-1, 4, 14);
    const glowMat = new StandardMaterial("lobby-sun-mat", scene);
    glowMat.disableLighting = true;
    glowMat.emissiveColor = new Color3(1, 0.7, 0.45);
    glowMat.opacityTexture = glowTex;
    glowMat.fogEnabled = false;
    glow.material = glowMat;
    glow.billboardMode = Mesh.BILLBOARDMODE_ALL;
    const embers = new ParticleSystem("lobby-embers", 80, scene);
    embers.particleTexture = glowTex;
    embers.emitter = new Vector3(0, 0, 1);
    embers.minEmitBox = new Vector3(-6, 0, -3);
    embers.maxEmitBox = new Vector3(6, 0.5, 4);
    embers.direction1 = new Vector3(-0.1, 0.4, 0);
    embers.direction2 = new Vector3(0.1, 0.9, 0);
    embers.minSize = 0.03;
    embers.maxSize = 0.08;
    embers.minLifeTime = 3;
    embers.maxLifeTime = 6;
    embers.emitRate = 10;
    embers.color1 = new Color4(1, 0.7, 0.3, 1);
    embers.color2 = new Color4(1, 0.45, 0.15, 1);
    embers.colorDead = new Color4(1, 0.3, 0.1, 0);
    embers.blendMode = ParticleSystem.BLENDMODE_ADD;
    embers.start();
    this.engine.runRenderLoop(() => {
      const dt = this.engine.getDeltaTime() / 1000;
      this.clock += dt;
      // (A slow drift, as a camera on a dolly.)
      this.camera.alpha = -Math.PI / 2 + Math.sin(this.clock * 0.12) * 0.06;
      for (const f of this.figures.values()) f.character?.update(dt);
      scene.render();
    });
    window.addEventListener("resize", this.resize);
  }

  private resize = () => this.engine.resize();

  /** Who's in the party now (in order: the player first) — new ones walk on, gone ones go. */
  setMembers(ids: string[]) {
    this.order = ids.slice(0, SPOTS.length);
    for (const [id, f] of this.figures) {
      if (!this.order.includes(id)) {
        f.character?.dispose();
        this.figures.delete(id);
      }
    }
    this.order.forEach((id, spot) => {
      const f = this.figures.get(id);
      if (f) {
        f.spot = spot;
        this.place(f.character, spot);
        return;
      }
      const entry = { character: null as SkeletalCharacter | null, spot, loading: true };
      this.figures.set(id, entry);
      void SkeletalCharacter.create(this.scene, `lobby-${id}`, [IDLES[spot % IDLES.length], "idle"], "ninja", 1).then((c) => {
        if (this.disposed || this.figures.get(id) !== entry) {
          c.dispose();
          return;
        }
        entry.character = c;
        entry.loading = false;
        c.pauseOffscreen = false;
        this.place(c, entry.spot);
        c.play(IDLES[entry.spot % IDLES.length]);
      });
    });
  }

  private place(c: SkeletalCharacter | null, spot: number) {
    if (!c) return;
    const s = SPOTS[spot];
    c.position = new Vector3(s.x, 0, s.z);
    c.setFacing(Math.PI + s.yaw); // (facing the camera)
  }

  /** Each figure's head on the canvas (CSS pixels) — for its name over it. */
  positions(): { id: string; x: number; y: number }[] {
    const out: { id: string; x: number; y: number }[] = [];
    const w = this.engine.getRenderWidth();
    const h = this.engine.getRenderHeight();
    const scale = this.engine.getHardwareScalingLevel();
    const transform = this.scene.getTransformMatrix();
    this.order.forEach((id, spot) => {
      const s = SPOTS[spot];
      const p = Vector3.Project(new Vector3(s.x, 2.15, s.z), Matrix.Identity(), transform, new Viewport(0, 0, w, h));
      out.push({ id, x: p.x * scale, y: p.y * scale });
    });
    return out;
  }

  dispose() {
    this.disposed = true;
    window.removeEventListener("resize", this.resize);
    for (const f of this.figures.values()) f.character?.dispose();
    this.engine.stopRenderLoop();
    this.scene.dispose();
    this.engine.dispose();
  }
}
