// src/babylon/world/GroundItems.ts
// What's been dropped from the bag: it hangs a little over the ground where it was left, turning slowly and bobbing over a soft ring of
// light, for as long as the player's anywhere near — E takes it back, walking off leaves it to vanish. Never saved.

import { Color3, DynamicTexture, Mesh, MeshBuilder, type Scene, StandardMaterial, TransformNode, type Vector3 } from "@babylonjs/core";
import type { WeaponKind } from "../../types";
import { STRAINS, strainLight } from "../../content/items/strains";
import { WEAPON_DEFS } from "../../content/items/weaponCatalog";
import { createWeapon, type WeaponHandle } from "../combat/Weapons";
import type { InteractableManager } from "../interaction/InteractableManager";

export type GroundItem = { type: "weapon"; kind: WeaponKind } | { type: "strain"; strainId: string; grams: number };

/** Further off than this (m) and it's gone. */
const GONE_AT = 70;
const HOVER = 0.72;
const BOB = 0.09;
const SPIN = 0.9;
/** A strain's light (HealFx's colour names) as a colour for its bud and ring. */
const BUD_COLOUR: Record<string, [number, number, number]> = {
  emerald: [0.35, 0.85, 0.35],
  slate: [0.8, 0.85, 0.9],
  blue: [0.35, 0.65, 1],
  purple: [0.68, 0.42, 1],
  orange: [1, 0.62, 0.22],
  red: [1, 0.32, 0.28],
};
const WEAPON_COLOUR: [number, number, number] = [1, 0.84, 0.5];

interface Lying {
  id: string;
  item: GroundItem;
  root: TransformNode;
  ring: Mesh;
  ringMat: StandardMaterial;
  weapon: WeaponHandle | null;
  x: number;
  y: number;
  z: number;
  born: number;
}

export class GroundItems {
  private lying: Lying[] = [];
  private next = 0;
  private time = 0;
  private ringTex: DynamicTexture | null = null;

  constructor(
    private scene: Scene,
    private interactables: InteractableManager,
    private getPlayerPosition: () => Vector3,
    /** A weapon left too far behind: it's gone for good. */
    private onWeaponGone: (kind: WeaponKind) => void,
  ) {}

  /** Leaves it just in front of `at` (`yaw`: the way he's facing). */
  drop(item: GroundItem, at: Vector3, yaw: number) {
    const id = `ground-item-${++this.next}`;
    const x = at.x + Math.sin(yaw) * 1.3;
    const z = at.z + Math.cos(yaw) * 1.3;
    const y = at.y;
    const root = new TransformNode(id, this.scene);
    root.position.set(x, y + HOVER, z);
    let weapon: WeaponHandle | null = null;
    let colour = WEAPON_COLOUR;
    if (item.type === "weapon") {
      weapon = createWeapon(this.scene, item.kind, id);
      weapon.root.parent = root;
      // Tipped over, its middle about where it hovers.
      const tip = weapon.tip?.position.y ?? 1;
      weapon.root.position.set(0, -tip * 0.42, 0);
      root.rotation.z = 0.5;
    } else {
      const strain = STRAINS[item.strainId];
      colour = (strain && BUD_COLOUR[strainLight(strain.effect)]) ?? BUD_COLOUR.emerald;
      this.bud(colour).parent = root;
    }
    const ring = MeshBuilder.CreateDisc(`${id}-ring`, { radius: 0.62, tessellation: 24 }, this.scene);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(x, y + 0.06, z);
    ring.isPickable = false;
    const ringMat = new StandardMaterial(`${id}-ring-mat`, this.scene);
    ringMat.diffuseColor = Color3.Black();
    ringMat.specularColor = Color3.Black();
    ringMat.emissiveColor = new Color3(colour[0], colour[1], colour[2]);
    ringMat.opacityTexture = this.ringTexture();
    ringMat.disableLighting = true;
    ringMat.disableDepthWrite = true;
    ring.material = ringMat;
    this.interactables.add(this.scene, { id, kind: "ground", label: this.name(item), action: "pick up", position: { x, z }, radius: 2.2, showMarker: false });
    this.lying.push({ id, item, root, ring, ringMat, weapon, x, y, z, born: this.time });
  }

  /** What's lying under this id. */
  get(id: string): GroundItem | null {
    return this.lying.find((l) => l.id === id)?.item ?? null;
  }

  /** It's been picked up. */
  take(id: string) {
    const i = this.lying.findIndex((l) => l.id === id);
    if (i >= 0) this.remove(i);
  }

  update(dt: number) {
    this.time += dt;
    const p = this.getPlayerPosition();
    for (let i = this.lying.length - 1; i >= 0; i--) {
      const l = this.lying[i];
      if (Math.hypot(p.x - l.x, p.z - l.z) > GONE_AT) {
        if (l.item.type === "weapon") this.onWeaponGone(l.item.kind);
        this.remove(i);
        continue;
      }
      const age = this.time - l.born;
      const grown = Math.min(1, age / 0.25);
      l.root.scaling.setAll(grown);
      l.root.rotation.y += dt * SPIN;
      l.root.position.y = l.y + HOVER + Math.sin(age * 2.1) * BOB;
      l.ringMat.alpha = 0.32 + 0.1 * Math.sin(age * 2.1);
    }
  }

  private name(item: GroundItem): string {
    return item.type === "weapon" ? `the ${WEAPON_DEFS[item.kind].name}` : `${item.grams} g of ${STRAINS[item.strainId]?.name ?? "bud"}`;
  }

  /** A bud: a little cluster of lumps in its strain's colour, with a few hairs of a lighter one. */
  private bud(colour: [number, number, number]): Mesh {
    const parts: Mesh[] = [];
    const lumps: [number, number, number, number][] = [
      [0, 0, 0, 0.17],
      [0.09, 0.07, 0.03, 0.12],
      [-0.08, 0.06, -0.05, 0.13],
      [0.02, 0.14, -0.03, 0.11],
      [-0.03, -0.09, 0.07, 0.11],
      [0.07, -0.06, -0.08, 0.1],
    ];
    for (const [x, y, z, d] of lumps) {
      const lump = MeshBuilder.CreateIcoSphere("bud-lump", { radius: d, subdivisions: 1, flat: true }, this.scene);
      lump.position.set(x, y, z);
      parts.push(lump);
    }
    const merged = Mesh.MergeMeshes(parts, true, true) as Mesh;
    merged.isPickable = false;
    const mat = new StandardMaterial("bud-mat", this.scene);
    mat.diffuseColor = new Color3(colour[0] * 0.75, colour[1] * 0.75, colour[2] * 0.75);
    mat.emissiveColor = new Color3(colour[0] * 0.28, colour[1] * 0.28, colour[2] * 0.28);
    mat.specularColor = new Color3(0.12, 0.12, 0.12);
    merged.material = mat;
    return merged;
  }

  private ringTexture(): DynamicTexture {
    if (this.ringTex) return this.ringTex;
    const tex = new DynamicTexture("ground-item-ring", 64, this.scene, false);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "rgba(255,255,255,0.7)");
    g.addColorStop(0.6, "rgba(255,255,255,0.25)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    tex.update();
    tex.hasAlpha = true;
    this.ringTex = tex;
    return tex;
  }

  private remove(i: number) {
    const [l] = this.lying.splice(i, 1);
    this.interactables.remove(l.id);
    l.weapon?.dispose();
    l.root.getChildMeshes().forEach((m) => {
      m.material?.dispose();
      m.dispose();
    });
    l.root.dispose();
    l.ring.dispose();
    l.ringMat.dispose();
  }
}
