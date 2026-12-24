// src/babylon/net/RemotePlayers.ts
// The others in a match, as this game shows them: each as Clipper's figure (the same skin), eased to where their own game last said
// they were, turned their way, playing the clip their game's playing, their weapon in hand — with their name and level over them, and
// a cartoon "DOWN" mark (a skull in a burst) while they're down, seen through walls so they're found.

import { Color3, DynamicTexture, Mesh, MeshBuilder, type Scene, StandardMaterial, Vector3 } from "@babylonjs/core";
import { SkeletalCharacter, type NinjaAnimation } from "../characters/SkeletalCharacter";
import { createWeapon, gripInHand, MELEE_FIST_GRIP, type WeaponHandle } from "../combat/Weapons";
import type { PlayerPose } from "../../../shared/net";
import type { WeaponKind } from "../../types";

/** A one-shot clip (a swing, a cast, a flinch...) — played once, not looped. */
const ONE_SHOT = /attack|melee|punch|cast|pull|push|headHit|death|Death|jump|Float|Beam|reload|budMount|budDismount|horseMount|horseDismount/i;
const LOCOMOTION_ANIMS: NinjaAnimation[] = ["idle", "walkForward", "running", "walkBackward", "jumping", "headHit", "meleeAttackDownward", "meleeAttackHorizontal", "fallingBackDeath"];

interface Remote {
  id: string;
  name: string;
  level: number;
  character: SkeletalCharacter | null;
  loading: boolean;
  pose: PlayerPose | null;
  at: Vector3;
  yaw: number;
  clip: string;
  weapon: WeaponHandle | null;
  weaponKind: WeaponKind | null;
  tag: Mesh;
  tagTex: DynamicTexture;
  downMark: Mesh;
  down: boolean;
}

export class RemotePlayers {
  private remotes = new Map<string, Remote>();
  private downMat: StandardMaterial;

  constructor(private scene: Scene) {
    this.downMat = new StandardMaterial("remote-down-mat", scene);
    this.downMat.disableLighting = true;
    this.downMat.diffuseColor = Color3.Black();
    this.downMat.specularColor = Color3.Black();
    const tex = downTexture(scene);
    this.downMat.emissiveTexture = tex;
    this.downMat.opacityTexture = tex;
    this.downMat.disableDepthWrite = true;
    this.downMat.depthFunction = 519; // (ALWAYS: seen through the walls, so the fallen are found)
  }

  /** Someone in the match (not this game's own player). */
  add(id: string, name: string, level: number) {
    if (this.remotes.has(id)) return;
    const tagTex = new DynamicTexture(`remote-tag-${id}`, { width: 512, height: 96 }, this.scene, true);
    tagTex.hasAlpha = true;
    drawTag(tagTex, name, level);
    const tagMat = new StandardMaterial(`remote-tag-mat-${id}`, this.scene);
    tagMat.disableLighting = true;
    tagMat.diffuseColor = Color3.Black();
    tagMat.specularColor = Color3.Black();
    tagMat.emissiveTexture = tagTex;
    tagMat.opacityTexture = tagTex;
    tagMat.backFaceCulling = false;
    const tag = MeshBuilder.CreatePlane(`remote-tag-plane-${id}`, { width: 2.2, height: 0.41 }, this.scene);
    tag.billboardMode = Mesh.BILLBOARDMODE_ALL;
    tag.material = tagMat;
    tag.isPickable = false;
    const downMark = MeshBuilder.CreatePlane(`remote-down-${id}`, { size: 1.3 }, this.scene);
    downMark.billboardMode = Mesh.BILLBOARDMODE_ALL;
    downMark.material = this.downMat;
    downMark.isPickable = false;
    downMark.renderingGroupId = 1;
    downMark.setEnabled(false);
    const r: Remote = { id, name, level, character: null, loading: true, pose: null, at: new Vector3(), yaw: 0, clip: "", weapon: null, weaponKind: null, tag, tagTex, downMark, down: false };
    this.remotes.set(id, r);
    void SkeletalCharacter.create(this.scene, `remote-${id}`, LOCOMOTION_ANIMS, "ninja", 2).then((c) => {
      if (!this.remotes.has(id)) {
        c.dispose();
        return;
      }
      r.character = c;
      r.loading = false;
      c.pauseOffscreen = false;
      c.crossFades = true;
      c.groundFeet = true;
    });
  }

  remove(id: string) {
    const r = this.remotes.get(id);
    if (!r) return;
    r.weapon?.dispose();
    r.character?.dispose();
    r.tag.dispose(false, true);
    r.downMark.dispose();
    this.remotes.delete(id);
  }

  setPose(id: string, pose: PlayerPose) {
    const r = this.remotes.get(id);
    if (!r) return;
    if (!r.pose) {
      r.at.set(pose.x, pose.y, pose.z);
      r.yaw = pose.yaw;
    }
    r.pose = pose;
  }

  setDown(id: string, down: boolean) {
    const r = this.remotes.get(id);
    if (r) r.down = down;
  }

  /** Where each is (for the foes on the host's game, and the spectator camera). */
  positions(): { id: string; name: string; pos: Vector3; down: boolean }[] {
    return [...this.remotes.values()].map((r) => ({ id: r.id, name: r.name, pos: r.at, down: r.down }));
  }

  update(dt: number) {
    const k = Math.min(1, dt * 12);
    for (const r of this.remotes.values()) {
      const p = r.pose;
      if (p) {
        r.at.set(r.at.x + (p.x - r.at.x) * k, r.at.y + (p.y - r.at.y) * k, r.at.z + (p.z - r.at.z) * k);
        let turn = p.yaw - r.yaw;
        turn = Math.atan2(Math.sin(turn), Math.cos(turn));
        r.yaw += turn * k;
      }
      r.tag.position.set(r.at.x, r.at.y + 1.45, r.at.z);
      r.downMark.setEnabled(r.down);
      if (r.down) r.downMark.position.set(r.at.x, r.at.y + 2.3 + Math.sin(performance.now() / 300) * 0.12, r.at.z);
      const c = r.character;
      if (!c || !p) continue;
      c.position = new Vector3(r.at.x, r.at.y - 0.97, r.at.z);
      c.setFacing(r.yaw);
      const clip = r.down ? "fallingBackDeath" : p.anim;
      if (clip !== r.clip) {
        r.clip = clip;
        const name = clip as NinjaAnimation;
        void c.loadAnimation(name).then(() => {
          if (r.clip === clip) c.play(name, !ONE_SHOT.test(clip));
        });
      }
      // His weapon in hand (or none, his magic up).
      const want = p.magic || r.down ? null : (p.weapon as WeaponKind | null);
      if (want !== r.weaponKind) {
        r.weaponKind = want;
        r.weapon?.dispose();
        r.weapon = null;
        const hand = want ? c.getHandNode("right") : null;
        if (want && hand) {
          r.weapon = createWeapon(this.scene, want, `remote-${r.id}`);
          gripInHand(r.weapon, hand, Math.abs(c.root.scaling.x));
          r.weapon.root.rotationQuaternion = MELEE_FIST_GRIP.clone();
        }
      }
      c.update(dt);
    }
  }

  dispose() {
    for (const id of [...this.remotes.keys()]) this.remove(id);
    this.downMat.dispose(true, true);
  }
}

function drawTag(tex: DynamicTexture, name: string, level: number) {
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, 512, 96);
  ctx.font = "bold 40px Georgia, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const text = `${name}`;
  const w = Math.min(470, ctx.measureText(text).width + 90);
  ctx.fillStyle = "rgba(0,0,0,0.55)";
  ctx.fillRect(256 - w / 2, 14, w, 64);
  ctx.fillStyle = "#fcd34d";
  ctx.fillRect(256 - w / 2, 14, 56, 64);
  ctx.fillStyle = "#1c1917";
  ctx.font = "bold 34px Georgia, serif";
  ctx.fillText(String(level), 256 - w / 2 + 28, 47);
  ctx.fillStyle = "#fef3c7";
  ctx.font = "bold 36px Georgia, serif";
  ctx.fillText(text, 256 + 28, 47);
  tex.update();
}

/** A cartoon "down" mark: a white skull in a red burst. */
function downTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture("remote-down-tex", 256, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, 256, 256);
  ctx.translate(128, 128);
  ctx.fillStyle = "#dc2626";
  ctx.strokeStyle = "#1c1917";
  ctx.lineWidth = 8;
  ctx.beginPath();
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const r = i % 2 ? 78 : 112;
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.font = "bold 92px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#fff";
  ctx.fillText("☠", 0, 6);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  tex.update();
  tex.hasAlpha = true;
  return tex;
}
