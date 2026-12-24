// src/types.ts
// Core type definitions for The Legend of Zaza gameplay layer.

import type { CharacterSkinId } from "./babylon/characters/SkeletalCharacter";

export type GameMode = "explore" | "dialogue" | "inventory" | "weaponWheel";

export type WeaponKind =
  | "gun"
  | "broadsword"
  | "katana"
  | "beardedAxe"
  | "frostblade"
  | "staff"
  | "sylvaxe"
  | "volcanicAxe"
  | "violetShadow"
  | "hashHammer"
  | "fireGreatsword"
  | "ironGreatsword"
  | "xBlade"
  | "necroStaff"
  | "holyStaff"
  | "frostStaff"
  | "fireStaff";

/** The four base stats every character (player and enemy) has — see babylon/Progression.ts. */
export type StatName = "strength" | "endurance" | "cardio" | "defense";

// ---------- Player ----------

export interface PlayerState {
  name: string;
  hp: number;
  maxHp: number;
  gold: number;
  inventory: InventoryEntry[];
  reputation: Record<string, number>; // per-NPC/faction trust, e.g. { cordozar: 40, opps: -20 }
  /**
   * Ground-plane position, synced from the Babylon player mesh once per
   * frame via GameEngine -> EventBridge -> SET_POSITION. This is read-only
   * from the reducer's perspective — the source of truth for movement is
   * still the Babylon mesh, this is just a mirror for UI (HUD, minimap).
   */
  position: WorldPosition;
}

export interface InventoryEntry {
  strainId: string;
  quantity: number;
}

// ---------- Strains (items) ----------

export type StrainEffect =
  /** Heals this share of full health at once. */
  | { kind: "heal"; percent: number }
  /** Heals this share of full health, spread over `seconds`. */
  | { kind: "regen"; percent: number; seconds: number }
  /** Raises one base stat by this share of it in the real-time game, for `seconds`. */
  | { kind: "statBuff"; stat: StatName; percent: number; seconds: number }
  /** Refills the armour (shield) bar at once and raises its most by `boost` (a share) for `seconds`. */
  | { kind: "shield"; boost: number; seconds: number }
  /** Fills his magic bar (the skull's power) all the way at once — of no use till he has one. */
  | { kind: "magic" }
  | { kind: "stamina" }
  /** Raises every base stat (Attack, Defense, Agility) by this share of it, for `seconds`. */
  | { kind: "boost"; percent: number; seconds: number }
  /** Frees him of anything holding him (a stun, a slow, a stagger) and keeps such off him for `seconds`. */
  | { kind: "cleanse"; seconds: number };

export interface Strain {
  id: string;
  name: string;
  description: string;
  effect: StrainEffect;
  /** Flavor color used for the item's Glow particle tint in the UI. */
  color: string;
}

// ---------- Dialogue ----------

export interface DialogueChoice {
  id: string;
  text: string;
  nextNodeId: string | null; // null ends the conversation
  reputationDelta?: { target: string; amount: number };
  questFlag?: string;
}

export interface DialogueNode {
  id: string;
  speaker: string;
  text: string;
  choices: DialogueChoice[];
}

export interface DialogueTree {
  npcId: string;
  startNodeId: string;
  nodes: Record<string, DialogueNode>;
}

// ---------- 3D world (Babylon.js) ----------
// Ground-plane coordinates. Babylon's y-axis is "up", so world height is
// handled by the engine layer — placement data only needs x/z.

export interface WorldPosition {
  x: number;
  z: number;
}

export interface NPCPlacement {
  id: string;
  name: string;
  title: string;
  dialogueTreeId: string;
  position: WorldPosition;
  colorHex: string;
  /** Which character model this NPC uses — never "ninja", which is reserved for the player. */
  skin: CharacterSkinId;
  /** Optional character flourish from the story notes — not rendered on the 3D models yet. */
  accessory?: "none" | "sunglasses" | "bandana" | "crown";
  /** Which way they face (atan2(dx, dz): 0 = north). */
  yaw?: number;
  /** Not in the world until the story places them (a mission's cast). */
  hiddenByDefault?: boolean;
  /** Their size (1 = full grown; a child is smaller). */
  scale?: number;
  /** Someone who walks: up and down this way (there and back), stopping to talk when someone comes up to them. */
  walk?: WorldPosition[];
}

export interface BuildingPlacement {
  id: string;
  position: WorldPosition;
  width: number;
  depth: number;
  height: number;
  colorHex: string;
  /** Which of the 6 building types to render as — omitted for hand-placed landmarks (palace, market stalls), which keep the plain generic box+roof look they've always had. Procedurally generated buildings always set this. */
  archetype?: "royal" | "church" | "village" | "shop" | "hut" | "workshop" | "barn";
  /** World-space yaw (radians) the building's own front face (door/windows/sign — always built on local +Z) should be rotated to. Omitted/undefined means the default: front face points world +Z, unrotated. Used by avenue-frontage row-houses so each one actually faces the avenue it fronts, rather than every building facing the same fixed world direction regardless of which side of which avenue it's on. */
  facingYaw?: number;
  /** One of the other towns' house styles (its own wall and roof look — see CityBuilder.townMaterials); omitted inside Kushtar and Splifford, which use the nearest district's. */
  style?: TownStyle;
  /** Built from a model instead (public/assets/models/buildings/<model>.glb — scripts/build-buildings.mjs): the villages' church and mansions. */
  model?: BuildingModel;
  /** × its model's own size, where a plot wants it smaller (the capital's row houses). */
  modelScale?: number;
}

/**
 * The building models (see BuildingPlacement.model): each one's footprint and height (m, as built), and whether its way in is on its
 * own −Z side (the church's front door is) — the game turns every building's +Z to face the way it faces, so such a model's turned round.
 */
export type BuildingModel = "church" | "mansion" | "highHouse" | "barn" | "cottage" | "cottageTall" | "smallHouse" | "stoneCottage" | "tower" | "house3" | "houseRow" | "coffeeshop" | "headshop" | "villageTower1" | "villageTower2" | "villageTower3" | "farmhouse";
export const BUILDING_MODEL_SIZE: Record<
  BuildingModel,
  {
    /** Across and along the way it faces, as it's drawn (m). */
    width: number;
    depth: number;
    height: number;
    doorAtBack?: boolean;
    doorTurn?: number;
    /** × the model's own size. */
    scale?: number;
    /** How far it's let down into the ground (m): its door's sill at ground level, with its footings under the ground. */
    sink?: number;
    /** How far its door lies to the right of its middle, looking at its front from outside (m): the path to it comes in there, not at the middle of the wall. */
    doorAcross?: number;
    /** What's solid of it, if not its whole footprint (a stair left free to walk up): along the way it faces from its middle, and its size. */
    solid?: { along: number; width: number; depth: number };
  }
> = {
  church: { width: 12.4, depth: 16.9, height: 17.8, doorAtBack: true },
  mansion: { width: 10.7, depth: 10.8, height: 12.6, doorTurn: -Math.PI / 2 }, // (its porch is on its own +X side)
  // (A tall narrow house, its door up a short stair at one end of its long side. Its model's small: half as big again to stand among the mansions.)
  highHouse: { width: 10.05, depth: 7.6, height: 12.06, doorTurn: Math.PI / 2, scale: 1.5, sink: 0.2, doorAcross: 3.3, solid: { along: -1, width: 9.3, depth: 4.8 } },
  // (Made very big, with a door 4 m tall and footings a metre deep: brought down in size and let into the ground. Its door's near one end of its long side.)
  barn: { width: 15.8, depth: 12.2, height: 9.8, doorAtBack: true, scale: 0.65, sink: 0.7, doorAcross: -4.9, solid: { along: 0, width: 14, depth: 10.5 } },
  // (The medieval pack: each made a metre across or so, brought up to size. Doors checked by photo.)
  cottage: { width: 9.8, depth: 5.6, height: 7.3, scale: 10, doorTurn: Math.PI / 2 }, // (these four: the door on their own -X side)
  cottageTall: { width: 10.8, depth: 6.4, height: 9.5, scale: 11, doorTurn: Math.PI / 2 },
  smallHouse: { width: 5.3, depth: 5.4, height: 7.4, scale: 7.5, doorTurn: Math.PI / 2 },
  stoneCottage: { width: 10.3, depth: 8, height: 8.6, scale: 10.5, doorTurn: Math.PI / 2 },
  tower: { width: 6, depth: 6.7, height: 12.8, scale: 1.7, doorAtBack: true },
  house3: { width: 10.3, depth: 6.8, height: 8.5, scale: 10.5, doorTurn: Math.PI / 2 },
  houseRow: { width: 9.3, depth: 8.4, height: 7.2, scale: 9.5, doorTurn: Math.PI / 2 },
  coffeeshop: { width: 10, depth: 7.4, height: 6.3, scale: 5 },
  // (A smithy-like shop, made in centimetres: its front is its own −X side — turned the other way round it faced away, the user saw.)
  headshop: { width: 12.5, depth: 9.6, height: 7, scale: 0.0145, doorTurn: Math.PI / 2 },
  villageTower1: { width: 6.3, depth: 6.3, height: 13.7, scale: 14, doorTurn: Math.PI / 2 },
  villageTower2: { width: 6.9, depth: 7, height: 13.7, scale: 14, doorTurn: Math.PI / 2 },
  villageTower3: { width: 5, depth: 5, height: 15.7, scale: 16, doorTurn: Math.PI / 2 },
  // (The Werkstatt: a simple farmhouse, made at 40 m across — brought down to the Werkstatt's 14.)
  farmhouse: { width: 14, depth: 9.93, height: 9.66, scale: 0.345 },
};

/** The house styles of Eladoria's other towns (content/cities/towns). */
/** A town's look (its houses' walls and roofs) — the four towns', and the hamlets' three: rough wood, worn planks, beam walls. */
export type TownStyle = "blazeberg" | "dankonia" | "ganjagrad" | "blazington" | "roughWood" | "wornPlanks" | "beamWall";
