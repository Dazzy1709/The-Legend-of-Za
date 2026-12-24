// src/babylon/combat/ShieldHitFx.ts
// A blow caught on a shield, felt — small, and different by what struck it: a blade's a sharp glint and a few sparks off the metal; a
// staff's a thin ring of light rippling out across the shield; magic's a soft bloom that sinks away. Whoever's shield it is. Pooled,
// made the first time one's caught.

import { Color3, Color4, DynamicTexture, Mesh, MeshBuilder, ParticleSystem, type Scene, StandardMaterial, Vector3 } from "@babylonjs/core";
import { QUALITY } from "../core/Quality";

export type ShieldHitKind = "melee" | "staff" | "magic";

const LOOKS: Record<ShieldHitKind, { colour: Color3; life: number; from: number; to: number; alpha: number }> = {
  melee: { colour: new Color3(1, 0.93, 0.72), life: 0.11, from: 0.28, to: 0.8, alpha: 0.95 },
  staff: { colour: new Color3(0.5, 0.86, 1), life: 0.26, from: 0.2, to: 1.15, alpha: 0.8 },
  magic: { colour: new Color3(0.72, 0.5, 1), life: 0.34, from: 0.4, to: 1.05, alpha: 0.5 },
};

function texture(scene: Scene, kind: ShieldHitKind): DynamicTexture {
  const size = 128;
  const tex = new DynamicTexture(`shield-hit-${kind}`, size, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const c = size / 2;
  if (kind === "melee") {
    // A glint: two thin crossed lines and a hot point.
    ctx.fillStyle = "#fff";
    for (const a of [0.5, 2.1]) {
      ctx.save();
      ctx.translate(c, c);
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(-c, 0);
      ctx.quadraticCurveTo(0, -3, c, 0);
      ctx.quadraticCurveTo(0, 3, -c, 0);
      ctx.fill();
      ctx.restore();
    }
    const g = ctx.createRadialGradient(c, c, 0, c, c, 22);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  } else if (kind === "staff") {
    // A thin ring, a fainter one inside it.
    ctx.strokeStyle = "rgba(255,255,255,0.95)";
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(c, c, c - 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,0.35)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(c, c, c - 20, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    const g = ctx.createRadialGradient(c, c, 0, c, c, c);
    g.addColorStop(0, "rgba(255,255,255,0.9)");
    g.addColorStop(0.5, "rgba(255,255,255,0.35)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  tex.update();
  tex.hasAlpha = true;
  return tex;
}

export class ShieldHitFx {
  private pool: { mesh: Mesh; life: number; kind: ShieldHitKind }[] = [];
  private next = 0;
  private materials: Record<ShieldHitKind, StandardMaterial>;
  private sparks: ParticleSystem;

  constructor(scene: Scene) {
    const material = (kind: ShieldHitKind) => {
      const m = new StandardMaterial(`shield-hit-mat-${kind}`, scene);
      m.diffuseColor = Color3.Black();
      m.specularColor = Color3.Black();
      m.emissiveColor = LOOKS[kind].colour;
      m.opacityTexture = texture(scene, kind);
      m.disableLighting = true;
      m.disableDepthWrite = true;
      m.alphaMode = 1;
      return m;
    };
    this.materials = { melee: material("melee"), staff: material("staff"), magic: material("magic") };
    for (let i = 0; i < 6; i++) {
      const mesh = MeshBuilder.CreatePlane(`shield-hit-${i}`, { size: 1 }, scene);
      mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
      mesh.isPickable = false;
      mesh.setEnabled(false);
      this.pool.push({ mesh, life: 0, kind: "melee" });
    }
    const dot = new DynamicTexture("shield-hit-dot", 16, scene, false);
    const ctx = dot.getContext() as CanvasRenderingContext2D;
    const g = ctx.createRadialGradient(8, 8, 0, 8, 8, 8);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 16, 16);
    dot.update();
    dot.hasAlpha = true;
    const ps = new ParticleSystem("shield-hit-sparks", Math.round(32 * QUALITY.particleScale), scene);
    ps.particleTexture = dot;
    ps.emitter = new Vector3();
    ps.direction1 = new Vector3(-1, 0.1, -1);
    ps.direction2 = new Vector3(1, 1.1, 1);
    ps.minEmitPower = 1.6;
    ps.maxEmitPower = 3.6;
    ps.minSize = 0.025;
    ps.maxSize = 0.06;
    ps.minLifeTime = 0.1;
    ps.maxLifeTime = 0.24;
    ps.color1 = new Color4(1, 0.95, 0.75, 1);
    ps.color2 = new Color4(1, 0.72, 0.36, 1);
    ps.colorDead = new Color4(0, 0, 0, 0);
    ps.gravity = new Vector3(0, -6, 0);
    ps.blendMode = ParticleSystem.BLENDMODE_ADD;
    ps.emitRate = 0;
    ps.start();
    this.sparks = ps;
  }

  play(at: Vector3, kind: ShieldHitKind) {
    const p = this.pool[this.next];
    this.next = (this.next + 1) % this.pool.length;
    p.kind = kind;
    p.life = LOOKS[kind].life;
    p.mesh.material = this.materials[kind];
    p.mesh.position.copyFrom(at);
    p.mesh.rotation.z = Math.random() * Math.PI;
    p.mesh.setEnabled(true);
    if (kind === "melee") {
      (this.sparks.emitter as Vector3).copyFrom(at);
      this.sparks.manualEmitCount = Math.round(6 * QUALITY.particleScale);
    }
    this.update(0);
  }

  update(dt: number) {
    for (const p of this.pool) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.mesh.setEnabled(false);
        continue;
      }
      const look = LOOKS[p.kind];
      const t = 1 - p.life / look.life;
      p.mesh.scaling.setAll(look.from + (look.to - look.from) * (1 - (1 - t) * (1 - t)));
      p.mesh.visibility = look.alpha * (1 - t);
    }
  }

  dispose() {
    this.pool.forEach((p) => p.mesh.dispose());
    Object.values(this.materials).forEach((m) => m.dispose(true, true));
    this.sparks.dispose();
  }
}
