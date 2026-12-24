// src/babylon/dragon/dragon-enemy.d.ts
// The shape of dragon-enemy.js for TypeScript: only the parts the game uses. The script itself is left exactly as it came, so a newer
// one can simply be put in its place.

import type { AbstractMesh, Material, ParticleSystem, Scene, TransformNode, Vector3 } from "@babylonjs/core";

export interface DragonHit {
  attack: string;
  damage: number;
  /** Which way he's thrown, and how hard. */
  knockback: Vector3;
  from: Vector3;
}

export interface DragonAttack {
  clip: string;
  damage: number;
  range?: [number, number];
  angle?: [number, number];
  weight?: number;
  cooldown?: number;
  radius?: number;
  push?: number;
  waveDamage?: number;
  aim?: "all" | "pitch";
}

/** Every number is explained in dragon-enemy.js, section 1. */
export interface DragonSettings {
  maxHealth: number;
  scale: number;
  startAsleep: boolean;
  wakeDistance: number;
  noticeDistance: number;
  noticeAngle: number;
  forgetDistance: number;
  stopAt: number;
  pause: [number, number];
  enragedPause: [number, number];
  canFly: boolean;
  flightHeight: number;
  flyTurnRate: number;
  firstFlightAfter: number;
  flightCooldown: number;
  passesPerFlight: [number, number];
  enrageAt: number;
  enragedSpeed: number;
  enragedDamage: number;
  poise: number;
  flinchDamage: number;
  fireRange: number;
  fireTick: number;
  fireHalfAngle: number;
  fireAimSpeed: number;
  lookPitchDown: number;
  /** (Newer versions of the script only.) */
  hitboxScale: number;
  attackScale: number;
}

export interface DragonOptions {
  scene: Scene;
  BABYLON: object;
  modelUrl: string;
  lodUrl?: string;
  lodDistances?: [number, number];
  manifest: unknown;
  position: Vector3;
  yaw?: number;
  autoUpdate?: boolean;
  fireLight?: boolean;
  settings?: Partial<DragonSettings>;
  attacks?: DragonAttack[];
  getPlayer: () => { position: Vector3; radius?: number; height?: number; grounded?: boolean; alive?: boolean } | null;
  getGroundHeight?: (x: number, z: number) => number;
  onPlayerHit?: (hit: DragonHit) => void;
  onDamaged?: (info: { dealt: number; part?: string; health: number; maxHealth: number }) => void;
  onEvent?: (event: { type: string; clip: string; position: Vector3; heavy?: boolean; intensity?: number }) => void;
  onStateChange?: (state: string) => void;
  onDeath?: () => void;
}

export interface DragonEnemy {
  readonly root: TransformNode;
  readonly meshes: AbstractMesh[];
  /** Whose glow the script sets each frame. */
  materials: Pick<Material & { emissiveIntensity: number }, "emissiveIntensity">[];
  readonly position: Vector3;
  readonly home: Vector3;
  /** Which way it faces (degrees). */
  yaw: number;
  altitude: number;
  health: number;
  readonly maxHealth: number;
  readonly enraged: boolean;
  readonly stateName: string;
  /** Seconds in this state, and what the state keeps for itself. */
  readonly stateTime: number;
  readonly state: { away?: boolean; slow?: boolean; hold?: boolean };
  /** How much its head follows the player (0-1 each way), and how quickly (degrees a second). */
  readonly aim: { yaw: number; pitch: number; speed: number };
  /** Passes at him left in this flight. */
  passes: number;
  readonly isDead: boolean;
  readonly isFlying: boolean;
  readonly settings: DragonSettings;
  readonly hitboxes: { part: string; center: Vector3; radius: number; multiplier: number }[];
  readonly clips: { readonly done: boolean };
  /** Whether its breath is burning just now. */
  readonly fire: { on: boolean };
  readonly effects: { mouth: Vector3; dir: Vector3; stream: ParticleSystem; burn: ParticleSystem; smoke: ParticleSystem; dusts: ParticleSystem[] };
  update(dt: number): void;
  setState(state: string, data?: { attack?: DragonAttack; hold?: boolean }): void;
  attackAt(point: Vector3, radius: number, damage: number): { dealt: number; killed: boolean; part?: string } | null;
  pushOut(position: Vector3, radius?: number, height?: number): Vector3;
  showHitboxes(on: boolean): void;
  reset(): void;
  dispose(): void;
}

export const DEFAULT_SETTINGS: DragonSettings;
export const DEFAULT_ATTACKS: DragonAttack[];
export const AIR_ATTACKS: Record<string, DragonAttack>;
export function createDragonEnemy(options: DragonOptions): Promise<DragonEnemy>;
