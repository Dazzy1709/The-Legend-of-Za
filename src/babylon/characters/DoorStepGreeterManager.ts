// src/babylon/characters/DoorStepGreeterManager.ts
// A scattering of stationary villagers standing just outside building
// doors across the city — never wandering, just idling in place, facing
// out toward the street the way someone might linger at their own
// doorstep. Built from the same real skinned ninja rig as CrowdManager's
// wanderers, but deliberately kept as its own small, focused class
// rather than folded into CrowdManager: this behavior has nothing in
// common with wandering/street-walking (no target-picking, no pausing
// logic, no movement at all), and the one thing it does need — where the
// doors actually are — comes from CityBuilder's own exported building-
// placement generators (generateCityLayout/buildAvenueFrontage/
// generateOutskirtsHomesteads), the same pure functions Minimap.tsx
// already reuses to draw the real city layout rather than an
// approximation of it.
//
// Every procedurally generated building's door is built on its local +Z
// face (CityBuilder's composeBuilding/doorParts), and buildOne then
// rotates the whole building by its BuildingPlacement.facingYaw (avenue
// row houses and the organic-district clusters set one; everything else
// is unrotated). So a greeter's spot is worked out in the building's own
// local space and rotated by that same yaw, and the greeter faces the
// same way the door does.

import { Scene, ShadowGenerator, Vector3 } from "@babylonjs/core";
import { QUALITY } from "../core/Quality";
import { CHARACTER_ACTIVE_RADIUS, CHARACTER_LOAD_RADIUS, pickNpcSkin } from "./CrowdManager";
import { beginCharacterLoad, CHARACTER_UNLOAD_SECONDS, disposeCharacterLater, endCharacterLoad } from "./characterBudget";
import { buildAvenueFrontage, generateOutskirtsHomesteads, PLAZA_CLEARANCE } from "../world/CityBuilder";
import { SkeletalCharacter } from "./SkeletalCharacter";
import { sampleGroundHeight } from "../world/TerrainBuilder";
import type { BuildingPlacement } from "../../types";
import type { CharacterSkinId } from "../../content/characters/skins";

// How far in front of a building's door face a greeter stands, and how
// far to the side of the door's own centerline — enough to clearly read
// as "beside the door," not blocking it or standing on top of it.
const DOOR_STANDOFF = 1.1;
const DOOR_SIDE_OFFSET = 1.0;

// Only a fraction of all buildings get a greeter — with 300+ ambient
// crowd members already wandering the streets, giving every single
// building its own doorstep NPC on top of that would be a real
// additional character-count cost for a background detail, and would
// read as crowded rather than "a few people lingering by their door."
// Deterministic (seed-based, not Math.random) so the same buildings get
// greeters on every reload rather than reshuffling.
const GREETER_CHANCE = 0.05 * QUALITY.greeterScale; // fewer on phones — see Quality.ts

function seedFor(x: number, z: number): number {
  const s = Math.sin(x * 63.71 + z * 19.31) * 29104.171;
  return s - Math.floor(s);
}

interface Greeter {
  id: string;
  position: Vector3;
  yaw: number;
  character: SkeletalCharacter | null;
  loading: boolean;
  farSeconds: number;
}

/** A greeter's look — the same one each time they're loaded (from where they stand). */
function greeterSkin(g: { position: Vector3 }): CharacterSkinId {
  return pickNpcSkin(seedFor(g.position.z * 1.7, g.position.x * 0.9));
}

export class DoorstepGreeterManager {
  private greeters: Greeter[] = [];

  constructor(
    private scene: Scene,
    private shadows?: ShadowGenerator,
    /** The villages' houses: about one in three has someone standing about it — at the door, or along a wall, as if they live there. */
    villageHouses: BuildingPlacement[] = [],
    /** The capital's houses: one in six or so has someone at it the same way (the city's busier streets have their own crowds). */
    cityHouses: BuildingPlacement[] = [],
  ) {
    [...villageHouses.map((b) => [b, 0.34] as const), ...cityHouses.map((b) => [b, 0.17] as const)].forEach(([b, share], i) => {
      const roll = seedFor(b.position.x + 7.7, b.position.z - 3.1);
      if (roll > share * QUALITY.greeterScale) return;
      const yaw = b.facingYaw ?? 0;
      const atDoor = roll < share / 2;
      const side = i % 2 ? 1 : -1;
      // (At the door, beside it; or round the side, by the wall, looking out the way the house does.)
      const localX = atDoor ? side * (b.width / 4 + DOOR_SIDE_OFFSET) : side * (b.width / 2 + 1);
      const localZ = atDoor ? b.depth / 2 + DOOR_STANDOFF : (seedFor(b.position.z, b.position.x) - 0.5) * b.depth * 0.6;
      const x = b.position.x + localX * Math.cos(yaw) + localZ * Math.sin(yaw);
      const z = b.position.z - localX * Math.sin(yaw) + localZ * Math.cos(yaw);
      const turn = atDoor ? yaw : yaw + side * (Math.PI / 2) * 0.6;
      this.greeters.push({ id: `greeter-${b.id}`, position: new Vector3(x, sampleGroundHeight(x, z), z), yaw: turn, character: null, loading: false, farSeconds: 0 });
    });
    // (The capital's own houses are among cityHouses above; out here, the homesteads round it.)
    const candidates: BuildingPlacement[] = [...buildAvenueFrontage(), ...generateOutskirtsHomesteads()];

    for (const b of candidates) {
      // Skip anything right at the plaza's own edge — already busy with
      // its own hand-placed crowd groups (see GameEngine's central-core
      // CrowdManager instances).
      if (Math.hypot(b.position.x, b.position.z) < PLAZA_CLEARANCE + 4) continue;
      const roll = seedFor(b.position.x, b.position.z);
      if (roll > GREETER_CHANCE) continue;

      // Alternates which side of the door each greeter stands on, using
      // the same roll rather than a second seed call — purely visual
      // variety so every greeter isn't lined up on an identical offset.
      const side = roll < GREETER_CHANCE / 2 ? -1 : 1;
      const localX = side * (b.width / 4 + DOOR_SIDE_OFFSET);
      const localZ = b.depth / 2 + DOOR_STANDOFF;
      // Same convention as Babylon's rotation.y (and facingYaw everywhere
      // else here): local +Z maps to (sin yaw, cos yaw), local +X to (cos yaw, -sin yaw).
      const yaw = b.facingYaw ?? 0;
      const x = b.position.x + localX * Math.cos(yaw) + localZ * Math.sin(yaw);
      const z = b.position.z - localX * Math.sin(yaw) + localZ * Math.cos(yaw);
      const groundY = sampleGroundHeight(x, z);
      const id = `greeter-${b.id}`;

      // The model loads once the player comes near (see update) — see characterBudget.ts.
      this.greeters.push({ id, position: new Vector3(x, groundY, z), yaw, character: null, loading: false, farSeconds: 0 });
    }
  }

  /** Call once per frame — greeters never move, but still need their idle animation's skeleton advanced each frame like any other skinned character. */
  update(dt: number, playerPos: Vector3) {
    for (const g of this.greeters) {
      const p = g.position;
      const near = Math.abs(p.x - playerPos.x) < CHARACTER_ACTIVE_RADIUS && Math.abs(p.z - playerPos.z) < CHARACTER_ACTIVE_RADIUS;
      const inLoadRange = Math.abs(p.x - playerPos.x) < CHARACTER_LOAD_RADIUS && Math.abs(p.z - playerPos.z) < CHARACTER_LOAD_RADIUS;
      if (inLoadRange) {
        g.farSeconds = 0;
        if (!g.character && !g.loading) this.load(g);
      } else {
        g.farSeconds += dt;
        if (g.character && g.farSeconds > CHARACTER_UNLOAD_SECONDS) {
          disposeCharacterLater(this.scene, g.character);
          g.character = null;
        }
      }
      if (!g.character) continue;
      g.character.setActive(near); // far away: hidden and not animated
      if (near) g.character.update(dt);
    }
  }

  // ---------- Talked to (as a passer-by is — see GameEngine.passerByNear) ----------

  /** The one being talked to (turned to him), or -1. */
  private chatting = -1;

  /** The nearest greeter standing there (loaded) within `radius` of (x, z). */
  nearestTalkable(x: number, z: number, radius: number): { index: number; distance: number; skin: CharacterSkinId } | null {
    let best: { index: number; distance: number; skin: CharacterSkinId } | null = null;
    this.greeters.forEach((g, index) => {
      if (!g.character) return;
      const d = Math.hypot(g.position.x - x, g.position.z - z);
      if (d < radius && (!best || d < best.distance)) best = { index, distance: d, skin: greeterSkin(g) };
    });
    return best;
  }

  positionOf(index: number): Vector3 | null {
    return this.greeters[index]?.position ?? null;
  }

  skinOf(index: number): CharacterSkinId | null {
    const g = this.greeters[index];
    return g ? greeterSkin(g) : null;
  }

  /** Talked to: they turn to him. */
  beginChat(index: number, player: Vector3) {
    this.endChat();
    const g = this.greeters[index];
    if (!g?.character) return;
    g.character.setFacing(Math.atan2(player.x - g.position.x, player.z - g.position.z));
    this.chatting = index;
  }

  /** Done talking: back the way they stood. */
  endChat() {
    const g = this.greeters[this.chatting];
    g?.character?.setFacing(g.yaw);
    this.chatting = -1;
  }

  private load(g: Greeter) {
    if (!beginCharacterLoad(this.scene)) return;
    g.loading = true;
    // (A villager's look, as the crowd's — never the player's own model.)
    SkeletalCharacter.create(this.scene, g.id, ["idle"], greeterSkin(g))
      .then((character) => {
        character.groundFeet = true; // feet on the ground, even on a slope (see SkeletalCharacter.groundFeet)
        character.position = g.position.clone();
        character.setFacing(g.yaw); // the same direction this building's door faces, outward toward the street
        character.play("idle");
        if (this.shadows) character.addShadowCasters((m) => this.shadows!.addShadowCaster(m));
        g.character = character;
      })
      .catch((err) => console.warn(`Doorstep greeter ${g.id} failed to load:`, err))
      .finally(() => {
        g.loading = false;
        endCharacterLoad(this.scene);
      });
  }
}
