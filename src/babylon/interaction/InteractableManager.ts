// src/babylon/interaction/InteractableManager.ts
// Things in the world (not people) the player can use with E: a safe
// house door now; later chests, signs, vehicles, travel points. Each one
// is a spot with a radius; the nearest in range is "nearby" (React shows
// the prompt), and E — or the touch prompt — uses it. Talking to an NPC
// takes priority when both are in range, so the two never fight over E.

import { Color3, KeyboardEventTypes, Mesh, MeshBuilder, Scene, StandardMaterial, Vector3 } from "@babylonjs/core";
import type { WorldPosition } from "../../types";
import type { EventBridge } from "../core/EventBridge";
import { sampleTerrainHeight } from "../world/TerrainBuilder";

/** "story": something a mission asks you to use — a notice board, a chest, a cage door. */
/** "zombies": the Zombies runs' Mystery Box, Workbench and Cauldron (see survival/ZombiesProps). */
export type InteractableKind = "safeHouse" | "vehicle" | "story" | "chest" | "survival" | "skull" | "zombies" | "ground";

export interface Interactable {
  id: string;
  kind: InteractableKind;
  /** Shown in the prompt: "Press E to {action} {label}". */
  label: string;
  action: string;
  position: WorldPosition;
  radius: number;
  /** The floating diamond over the spot (default true) — off for things with their own label. */
  showMarker?: boolean;
  /** A second thing to do with it, on G ("Press G to {alt}") — the Mystery Box's weapon, shared. */
  alt?: string;
}

export interface NearbyInteractable {
  id: string;
  label: string;
  action: string;
  alt?: string;
}

const MARKER_HEIGHT = 1.6;

export class InteractableManager {
  private entries: { def: Interactable; groundY: number; marker: Mesh | null; available: boolean }[] = [];
  private markerMat: StandardMaterial;
  private nearbyId: string | null = null;
  private enabled = true;
  private elapsed = 0;

  constructor(
    scene: Scene,
    interactables: Interactable[],
    private getPlayerPosition: () => Vector3,
    private bridge: EventBridge,
    /** True while something else (an NPC to talk to) has E. */
    private isBlocked: () => boolean,
  ) {
    this.markerMat = new StandardMaterial("interactable-marker-mat", scene);
    this.markerMat.diffuseColor = Color3.Black();
    this.markerMat.specularColor = Color3.Black();
    this.markerMat.emissiveColor = new Color3(0.35, 1, 0.6);
    this.markerMat.alpha = 0.85;

    for (const def of interactables) this.add(scene, def);

    scene.onKeyboardObservable.add((kbInfo) => {
      if (kbInfo.type !== KeyboardEventTypes.KEYDOWN) return;
      const key = kbInfo.event.key.toLowerCase();
      if (key === "e") this.triggerInteract();
      else if (key === "g") this.triggerAlt();
    });
  }

  add(scene: Scene, def: Interactable) {
    const groundY = sampleTerrainHeight(def.position.x, def.position.z);
    // A small glowing diamond floating over the spot, like the NPC talk markers (none for things with their own look).
    let marker: Mesh | null = null;
    if (def.showMarker !== false) {
      marker = MeshBuilder.CreatePolyhedron(`interactable-marker-${def.id}`, { type: 1, size: 0.16 }, scene);
      marker.material = this.markerMat;
      marker.isPickable = false;
      marker.position.set(def.position.x, groundY + MARKER_HEIGHT, def.position.z);
    }
    this.entries.push({ def: { ...def, position: { ...def.position } }, groundY, marker, available: true });
  }

  /** Takes one away (a story object that's done with). */
  remove(id: string) {
    const i = this.entries.findIndex((e) => e.def.id === id);
    if (i < 0) return;
    this.entries[i].marker?.dispose();
    this.entries.splice(i, 1);
  }

  /** For things that move (a parked vehicle). */
  setPosition(id: string, x: number, z: number) {
    const entry = this.entries.find((e) => e.def.id === id);
    if (!entry) return;
    entry.def.position.x = x;
    entry.def.position.z = z;
    entry.groundY = sampleTerrainHeight(x, z);
    if (entry.marker) {
      entry.marker.position.x = x;
      entry.marker.position.z = z;
    }
  }

  /** What it says now (the Mystery Box: spin it, take it, share it...) — the prompt follows at once if it's the one in range. */
  setPrompt(id: string, label: string, action: string, alt?: string) {
    const entry = this.entries.find((e) => e.def.id === id);
    if (!entry || (entry.def.label === label && entry.def.action === action && entry.def.alt === alt)) return;
    entry.def.label = label;
    entry.def.action = action;
    entry.def.alt = alt;
    if (this.nearbyId === id) this.bridge.emit("interactableNearby", { id, label, action, alt });
  }

  /** An unavailable one can't be used and gives no prompt (a vehicle someone is riding). */
  setAvailable(id: string, available: boolean) {
    const entry = this.entries.find((e) => e.def.id === id);
    if (entry) entry.available = available;
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
  }

  getNearbyId(): string | null {
    return this.nearbyId;
  }

  /** Uses whatever is in range — E, or the touch prompt. */
  triggerInteract() {
    if (!this.enabled || !this.nearbyId || this.isBlocked()) return;
    const entry = this.entries.find((e) => e.def.id === this.nearbyId);
    if (entry) this.bridge.emit("interactableUsed", { id: entry.def.id, kind: entry.def.kind });
  }

  /** Its second use (G, or the touch prompt's second button), if it has one. */
  triggerAlt() {
    if (!this.enabled || !this.nearbyId || this.isBlocked()) return;
    const entry = this.entries.find((e) => e.def.id === this.nearbyId);
    if (entry?.def.alt) this.bridge.emit("interactableAlt", { id: entry.def.id, kind: entry.def.kind });
  }

  update(dt: number) {
    this.elapsed += dt;
    const pos = this.getPlayerPosition();
    let closest: Interactable | null = null;
    let closestDist = Infinity;
    for (const { def, groundY, marker, available } of this.entries) {
      const d = Math.hypot(pos.x - def.position.x, pos.z - def.position.z);
      if (available && d < def.radius && d < closestDist) {
        closest = def;
        closestDist = d;
      }
      if (!marker) continue;
      marker.rotation.y += dt * 1.6;
      marker.position.y = groundY + MARKER_HEIGHT + Math.sin(this.elapsed * 2.2) * 0.1;
    }
    // An NPC in range wins the prompt (and E).
    const id = closest && !this.isBlocked() ? closest.id : null;
    if (id !== this.nearbyId) {
      this.nearbyId = id;
      this.bridge.emit("interactableNearby", closest && id ? { id, label: closest.label, action: closest.action, alt: closest.alt } : null);
    }
  }
}
