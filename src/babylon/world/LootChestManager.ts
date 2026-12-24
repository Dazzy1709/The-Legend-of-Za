// src/babylon/world/LootChestManager.ts
// The loot chests (content/loot): Epic, Legendary and Ultra, told apart by
// their own colours. They turn up now and then, at random, somewhere out
// in the countryside round the player — not often, and the better the
// rarer (an Ultra hardly ever). Never on a map: they're found by looking.
// E opens one: it shakes, the lid swings open, a burst of magic rises out
// of it and what was inside is revealed (React shows it); then it sinks
// away. Challenge rewards are chests too, opened right where the player
// stands; and an Endless Survival boss drops one where it falls, holding
// the weapon it's worth (dropPrize).
//
// Cheap on phones: every chest of a kind is a thin instance of one mesh
// (its body and its lid — 6 meshes for all of them).

import { LitMaterial } from "./LitMaterial";
import { Color3, Color4, DynamicTexture, Matrix, Mesh, MeshBuilder, ParticleSystem, Quaternion, Scene, Vector3 } from "@babylonjs/core";
import type { WeaponKind } from "../../types";
import type { EventBridge } from "../core/EventBridge";
import type { SaveGame } from "../../../shared/save";
import { CHEST_KINDS, CHEST_ORDER, CHEST_SPAWN, rollChestRarity, rollLoot, weaponToGold, type ChestRarity } from "../../content/loot/loot";
import { MOUNTAIN_BASE, CITY_RADIUS, sampleGroundHeight, sampleTerrainHeight } from "./TerrainBuilder";
import { isSettled, isWater } from "../../content/world/geography";
import { forestDensity } from "./WildsBuilder";
import { playLevelUpEffect } from "../progression/LevelUpEffect";

/** What came out of a chest, as given. */
export type LootResult =
  | { kind: "gold"; amount: number }
  | { kind: "xp"; amount: number }
  /** `outcome`: a weapon the player didn't have, a better level of one they did, or (already as good) gold instead. */
  | { kind: "weapon"; weapon: WeaponKind; level: number; outcome: "new" | "upgrade" | "gold"; gold: number };

export interface LootReveal {
  rarity: ChestRarity;
  loot: LootResult;
}

/** What the chests need from the rest of the game to hand out loot. */
export interface LootHooks {
  ownsWeapon: (kind: WeaponKind) => boolean;
  /** Every weapon the player has (a chest's weapon is only ever one of them). */
  ownedWeapons: () => WeaponKind[];
  weaponLevel: (kind: WeaponKind) => number;
  /** Raises a weapon's level (never lowers it). */
  raiseWeapon: (kind: WeaponKind, level: number) => void;
  /** The player now has this weapon. */
  grantWeapon: (kind: WeaponKind) => void;
  grantXp: (amount: number) => void;
  grantGold: (amount: number) => void;
  /** A chest from the wild was opened (challenges count them). */
  onWildChestOpened: () => void;
}

// The chest's build, in metres (before its kind's scale): feet, body, lid.
const W = 1.2;
const H = 0.62;
const D = 0.8;
const FEET = 0.08;
const LID_OPEN = -1.95; // radians, about the hinge at the back
const SCALE: Record<ChestRarity, number> = { epic: 1, legendary: 1.12, ultra: 1.25 };
/** Spare chests of each kind for challenge rewards (opened on the spot). */
const REWARD_SLOTS = 3;
const SHAKE_END = 0.35;
const LID_END = 0.85;
const REVEAL_AT = 1.0;
const SINK_AT = 4.2;
const SINK_END = 4.9;
/** Chests further than this from the player aren't drawn (a chest is a speck long before). */
const DRAW_DISTANCE = 400;
/** How far the player goes before which chests are near is worked out again. */
const DRAW_RECHECK = 60;

interface Chest {
  id: string;
  rarity: ChestRarity;
  index: number;
  x: number;
  z: number;
  y: number;
  yaw: number;
  /** Found in the wild, or a challenge's reward. */
  wild: boolean;
  /** What it holds for certain (a boss's chest — see dropPrize), rather than a roll of its kind's loot; null: a weapon he has every one of (gold instead). */
  prize?: { weapon: WeaponKind | null; level: number; gold: number };
  /** Waiting to be opened. */
  available: boolean;
  /** Seconds into its opening, or -1. */
  opening: number;
  openedAt: number;
}

interface KindMeshes {
  body: Mesh;
  lid: Mesh;
  bodyBuf: Float32Array;
  lidBuf: Float32Array;
}

const ZERO = Matrix.Scaling(0, 0, 0);
/** Chests nearer the player than this (m) wear their mist. */
const MIST_DISTANCE = 70;
/** How often (s) which chests wear it is worked out again. */
const MIST_RECHECK = 0.5;

export class LootChestManager {
  private chests: Chest[] = [];
  private meshes = {} as Record<ChestRarity, KindMeshes>;
  private spawnTimer = CHEST_SPAWN.interval;
  /** Where the near chests were last worked out from. */
  private drawFrom = { x: Infinity, z: Infinity };
  private sparkTexture: DynamicTexture;
  private tmp = { a: new Matrix(), b: new Matrix(), c: new Matrix(), q: new Quaternion() };
  /** The mist round each chest near the player, by chest id (see updateMists). */
  private mists = new Map<string, ParticleSystem>();
  private mistTimer = 0;
  /** From the lid's hinge to the body's. */
  private hinge = Matrix.Translation(0, FEET + H, -D / 2);

  constructor(
    private scene: Scene,
    private bridge: EventBridge,
    private hooks: LootHooks,
    /** Puts a chest in reach of E (and takes it away). */
    private interactables: { add: (id: string, label: string, x: number, z: number) => void; remove: (id: string) => void },
  ) {
    this.sparkTexture = this.makeSparkTexture();
    for (const rarity of CHEST_ORDER) this.meshes[rarity] = this.buildKind(rarity);
    // A pool per kind: some for the wild, a few for challenge rewards — each waiting, unseen, until it's needed.
    for (const rarity of CHEST_ORDER) {
      for (let i = 0; i < CHEST_KINDS[rarity].wildSlots + REWARD_SLOTS; i++) {
        const wild = i < CHEST_KINDS[rarity].wildSlots;
        this.chests.push({ id: `${wild ? "chest" : "reward"}-${rarity}-${i}`, rarity, index: i, x: 0, z: 0, y: 0, yaw: 0, wild, available: false, opening: -1, openedAt: 0 });
      }
      this.flush(rarity);
    }
  }

  // ---------- Chests turning up ----------

  /**
   * Now and then (see CHEST_SPAWN) a chest turns up somewhere out of sight
   * round the player: in the open countryside on flat ground — never in a
   * town or village, on a road, in water, up the mountains, in the thick of
   * a wood (amid the trunks) or on a slope it would sink into.
   */
  private trySpawn(px: number, pz: number) {
    if (Math.random() > CHEST_SPAWN.chance) return;
    const waiting = this.chests.filter((c) => c.wild && c.available).length;
    if (waiting >= CHEST_SPAWN.maxWaiting) return;
    const rarity = rollChestRarity();
    const chest = this.chests.find((c) => c.wild && c.rarity === rarity && !c.available && c.opening < 0);
    if (!chest) return;
    for (let attempt = 0; attempt < 24; attempt++) {
      const a = Math.random() * Math.PI * 2;
      const d = CHEST_SPAWN.minDistance + Math.random() * (CHEST_SPAWN.maxDistance - CHEST_SPAWN.minDistance);
      const x = px + Math.sin(a) * d;
      const z = pz + Math.cos(a) * d;
      const fromCentre = Math.hypot(x, z);
      if (fromCentre < CITY_RADIUS + 60 || fromCentre > MOUNTAIN_BASE - 150) continue;
      if (isSettled(x, z) || isWater(x, z, 6) || forestDensity(x, z) > 0.35) continue;
      // Level ground only: the corners of its footprint within a hand's breadth of each other.
      const heights = [
        [0, 0],
        [1.2, 1.2],
        [-1.2, 1.2],
        [1.2, -1.2],
        [-1.2, -1.2],
      ].map(([dx, dz]) => sampleTerrainHeight(x + dx, z + dz));
      if (Math.max(...heights) - Math.min(...heights) > 0.35) continue;
      chest.x = x;
      chest.z = z;
      chest.y = Math.max(sampleGroundHeight(x, z), ...heights) - 0.04; // sits on the ground, never in it
      chest.yaw = Math.random() * Math.PI * 2;
      chest.available = true;
      this.interactables.add(chest.id, `the ${CHEST_KINDS[rarity].name}`, x, z);
      this.flush(rarity);
      return;
    }
  }

  /** A chest the player has left far behind goes, making room for one somewhere near them. */
  private dropFar(px: number, pz: number) {
    for (const chest of this.chests) {
      if (!chest.wild || !chest.available || Math.hypot(chest.x - px, chest.z - pz) < CHEST_SPAWN.forgetDistance) continue;
      chest.available = false;
      this.interactables.remove(chest.id);
      this.flush(chest.rarity);
    }
  }

  // ---------- Opening ----------

  /** E on a chest in the wild. */
  open(id: string) {
    const chest = this.chests.find((c) => c.id === id);
    if (!chest || !chest.available || chest.opening >= 0) return;
    chest.available = false;
    chest.opening = 0;
    chest.openedAt = Date.now();
    this.interactables.remove(chest.id);
  }

  /** A challenge's reward: a chest of that kind appears just in front of the player and opens. */
  openReward(rarity: ChestRarity, x: number, z: number, facing: number) {
    const chest = this.chests.find((c) => !c.wild && c.rarity === rarity && c.opening < 0) ?? this.chests.find((c) => !c.wild && c.rarity === rarity)!;
    chest.x = x + Math.sin(facing) * 1.8;
    chest.z = z + Math.cos(facing) * 1.8;
    chest.y = sampleGroundHeight(chest.x, chest.z);
    chest.yaw = facing + Math.PI; // its front toward the player
    chest.opening = 0;
  }

  /** A boss's chest: waiting at (x, z), opened with E, holding `prize` (a weapon at a level; or, if null, `gold`). */
  dropPrize(rarity: ChestRarity, x: number, z: number, facing: number, weapon: WeaponKind | null, level: number, gold: number) {
    const chest = this.chests.find((c) => !c.wild && c.rarity === rarity && c.opening < 0 && !c.available);
    if (!chest) {
      // (Every spare chest of that kind in use: given at once.)
      this.giveOut(rarity, { weapon, level, gold });
      return;
    }
    chest.x = x;
    chest.z = z;
    chest.y = sampleGroundHeight(x, z);
    chest.yaw = facing;
    chest.prize = { weapon, level, gold };
    chest.available = true;
    this.interactables.add(chest.id, "the boss's chest", x, z);
    this.flush(rarity);
  }

  /** Any boss's chest left unopened (the run's over — he's out of the arena) is given to him as it stands. */
  claimPrizes() {
    for (const chest of this.chests) {
      if (!chest.prize || !chest.available) continue;
      chest.available = false;
      this.interactables.remove(chest.id);
      this.giveOut(chest.rarity, chest.prize);
      chest.prize = undefined;
      this.flush(chest.rarity);
    }
  }

  update(dt: number, playerX: number, playerZ: number) {
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = CHEST_SPAWN.interval;
      this.dropFar(playerX, playerZ);
      this.trySpawn(playerX, playerZ);
    }
    // Only the chests near the player are drawn — a kind with none near isn't drawn at all.
    if (Math.hypot(playerX - this.drawFrom.x, playerZ - this.drawFrom.z) > DRAW_RECHECK) {
      this.drawFrom = { x: playerX, z: playerZ };
      for (const rarity of CHEST_ORDER) this.flush(rarity);
    }
    const touched = new Set<ChestRarity>();
    for (const chest of this.chests) {
      if (chest.opening < 0) continue;
      const before = chest.opening;
      chest.opening += dt;
      const t = chest.opening;
      if (before < 0.45 && t >= 0.45) this.burst(chest);
      if (before < REVEAL_AT && t >= REVEAL_AT) this.reveal(chest);
      if (t >= SINK_END) chest.opening = -1;
      touched.add(chest.rarity);
    }
    for (const rarity of touched) this.flush(rarity);
    this.mistTimer -= dt;
    if (this.mistTimer <= 0) {
      this.mistTimer = MIST_RECHECK;
      this.updateMists(playerX, playerZ);
    }
  }

  /**
   * A low, slow mist in the chest's own colour curling round it while it waits — seen from a way off, so a chest reads as something
   * special before you're near enough to see what kind. Only round the few chests near the player (each its own small particle
   * system, stopped and let fade when the chest's opened or left behind).
   */
  private updateMists(px: number, pz: number) {
    for (const chest of this.chests) {
      const want = chest.available && Math.hypot(chest.x - px, chest.z - pz) < MIST_DISTANCE;
      const mist = this.mists.get(chest.id);
      if (want && !mist) this.mists.set(chest.id, this.makeMist(chest));
      else if (!want && mist) {
        this.mists.delete(chest.id);
        mist.stop();
        setTimeout(() => mist.dispose(false), 3000); // (the texture is shared)
      }
    }
  }

  private makeMist(chest: Chest): ParticleSystem {
    const color = Color3.FromHexString(CHEST_KINDS[chest.rarity].color);
    const s = SCALE[chest.rarity];
    const ps = new ParticleSystem(`chest-mist-${chest.id}`, 40, this.scene);
    ps.particleTexture = this.sparkTexture;
    ps.emitter = new Vector3(chest.x, chest.y + 0.15, chest.z);
    ps.minEmitBox = new Vector3(-0.9 * s, 0, -0.9 * s);
    ps.maxEmitBox = new Vector3(0.9 * s, 0.25, 0.9 * s);
    ps.color1 = new Color4(color.r, color.g, color.b, 0.3);
    ps.color2 = new Color4(Math.min(1, color.r * 1.2 + 0.1), Math.min(1, color.g * 1.2 + 0.1), Math.min(1, color.b * 1.2 + 0.1), 0.2);
    ps.colorDead = new Color4(color.r, color.g, color.b, 0);
    ps.minSize = 1.1 * s;
    ps.maxSize = 2.2 * s;
    ps.minLifeTime = 2.2;
    ps.maxLifeTime = 3.6;
    ps.emitRate = 11;
    ps.minEmitPower = 0.05;
    ps.maxEmitPower = 0.2;
    ps.direction1 = new Vector3(-0.6, 0.25, -0.6);
    ps.direction2 = new Vector3(0.6, 0.5, 0.6);
    ps.minAngularSpeed = -0.4;
    ps.maxAngularSpeed = 0.4;
    ps.gravity = new Vector3(0, 0.02, 0);
    ps.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    ps.start();
    return ps;
  }

  /** The magic: rings rising round the chest and a fountain of sparks in its colours. */
  private burst(chest: Chest) {
    const kind = CHEST_KINDS[chest.rarity];
    const color = Color3.FromHexString(kind.color);
    const accent = Color3.FromHexString(kind.accent);
    const s = SCALE[chest.rarity];
    // playLevelUpEffect takes a body's centre (~0.9 above its feet).
    const at = new Vector3(chest.x, chest.y + 0.9 + FEET * s, chest.z);
    playLevelUpEffect(this.scene, () => at, color);
    const ps = new ParticleSystem(`chest-burst-${chest.id}`, chest.rarity === "ultra" ? 220 : 150, this.scene);
    ps.particleTexture = this.sparkTexture;
    ps.emitter = new Vector3(chest.x, chest.y + (FEET + H) * s, chest.z);
    ps.createConeEmitter(0.35 * s, Math.PI / 5);
    ps.color1 = new Color4(color.r, color.g, color.b, 1);
    ps.color2 = new Color4(accent.r, accent.g, accent.b, 1);
    ps.colorDead = new Color4(color.r, color.g, color.b, 0);
    ps.minSize = 0.05;
    ps.maxSize = 0.16;
    ps.minLifeTime = 0.5;
    ps.maxLifeTime = 1.3;
    ps.manualEmitCount = chest.rarity === "ultra" ? 200 : chest.rarity === "legendary" ? 150 : 110;
    ps.minEmitPower = 2;
    ps.maxEmitPower = 4.5;
    ps.gravity = new Vector3(0, -2.5, 0);
    ps.minAngularSpeed = -6;
    ps.maxAngularSpeed = 6;
    ps.blendMode = ParticleSystem.BLENDMODE_ADD;
    ps.start();
    // Gone once the last spark has faded (the spark texture is shared, so it stays).
    setTimeout(() => ps.dispose(false), 2000);
  }

  /** What was inside: given, and told to React. */
  private reveal(chest: Chest) {
    if (chest.prize) {
      this.giveOut(chest.rarity, chest.prize);
      chest.prize = undefined;
      return;
    }
    const roll = rollLoot(chest.rarity, this.hooks.ownedWeapons());
    let loot: LootResult;
    if (roll.kind === "gold") {
      this.hooks.grantGold(roll.amount);
      loot = roll;
    } else if (roll.kind === "xp") {
      this.hooks.grantXp(roll.amount);
      loot = roll;
    } else if (!this.hooks.ownsWeapon(roll.weapon)) {
      this.hooks.grantWeapon(roll.weapon);
      this.hooks.raiseWeapon(roll.weapon, roll.level);
      loot = { ...roll, level: Math.max(roll.level, this.hooks.weaponLevel(roll.weapon)), outcome: "new", gold: 0 };
    } else if (roll.level > this.hooks.weaponLevel(roll.weapon)) {
      this.hooks.raiseWeapon(roll.weapon, roll.level);
      loot = { ...roll, outcome: "upgrade", gold: 0 };
    } else {
      const gold = weaponToGold(roll.level);
      this.hooks.grantGold(gold);
      loot = { ...roll, outcome: "gold", gold };
    }
    if (chest.wild) this.hooks.onWildChestOpened();
    this.bridge.emit("lootRevealed", { rarity: chest.rarity, loot });
    this.bridge.emit("requestSave", { reason: "loot" });
  }

  /** A boss's prize given: the weapon (new, or raised to the prize's level), or its gold. */
  private giveOut(rarity: ChestRarity, prize: { weapon: WeaponKind | null; level: number; gold: number }) {
    let loot: LootResult;
    if (!prize.weapon) {
      this.hooks.grantGold(prize.gold);
      loot = { kind: "gold", amount: prize.gold };
    } else {
      const had = this.hooks.ownsWeapon(prize.weapon);
      if (!had) this.hooks.grantWeapon(prize.weapon);
      this.hooks.raiseWeapon(prize.weapon, prize.level);
      loot = { kind: "weapon", weapon: prize.weapon, level: Math.max(prize.level, this.hooks.weaponLevel(prize.weapon)), outcome: had ? "upgrade" : "new", gold: 0 };
    }
    this.bridge.emit("lootRevealed", { rarity, loot });
    this.bridge.emit("requestSave", { reason: "loot" });
  }

  // ---------- Save ----------

  // Chests turn up afresh each session — nothing about them is kept.
  exportState(): NonNullable<SaveGame["loot"]> {
    return { opened: {} };
  }

  importState(saved: SaveGame["loot"]) {
    void saved;
  }

  // ---------- Drawing ----------

  /** Writes every chest of a kind into its thin-instance buffers. */
  private flush(rarity: ChestRarity) {
    const m = this.meshes[rarity];
    const s = SCALE[rarity];
    const { a, b, c, q } = this.tmp;
    let drawn = 0;
    for (const chest of this.chests) {
      if (chest.rarity !== rarity) continue;
      const o = chest.index * 16;
      const shown = chest.available || chest.opening >= 0;
      if (!shown) {
        ZERO.copyToArray(m.bodyBuf, o);
        ZERO.copyToArray(m.lidBuf, o);
        continue;
      }
      if (chest.wild && chest.opening < 0 && Math.hypot(chest.x - this.drawFrom.x, chest.z - this.drawFrom.z) > DRAW_DISTANCE) {
        ZERO.copyToArray(m.bodyBuf, o);
        ZERO.copyToArray(m.lidBuf, o);
        continue;
      }
      drawn++;
      const t = chest.opening;
      // Shake, then still; at the end, sink into the ground and shrink away.
      const shake = t >= 0 && t < SHAKE_END ? Math.sin(t * 70) * 0.06 * (1 - t / SHAKE_END) : 0;
      const sink = t >= SINK_AT ? Math.min(1, (t - SINK_AT) / (SINK_END - SINK_AT)) : 0;
      const size = s * (1 - sink * 0.85);
      Quaternion.RotationYawPitchRollToRef(chest.yaw + shake, 0, shake * 0.5, q);
      Matrix.ComposeToRef(new Vector3(size, size, size), q, new Vector3(chest.x, chest.y - sink * 0.5, chest.z), a);
      a.copyToArray(m.bodyBuf, o);
      // The lid: about the hinge at the back of the body's top.
      let open = 0;
      if (t >= SHAKE_END) {
        const k = Math.min(1, (t - SHAKE_END) / (LID_END - SHAKE_END));
        // Ease out with a small overshoot — it flies open and settles.
        const c = 1.7;
        open = 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2);
      }
      Matrix.RotationXToRef(LID_OPEN * open, b);
      b.multiplyToRef(this.hinge, c);
      c.multiplyToRef(a, b);
      b.copyToArray(m.lidBuf, o);
    }
    for (const mesh of [m.body, m.lid]) mesh.setEnabled(drawn > 0);
    m.body.thinInstanceBufferUpdated("matrix");
    m.lid.thinInstanceBufferUpdated("matrix");
  }

  /** One kind of chest: body and lid, built from parts in its own colours, as thin-instance meshes. */
  private buildKind(rarity: ChestRarity): KindMeshes {
    const kind = CHEST_KINDS[rarity];
    const color = Color3.FromHexString(kind.color);
    const scene = this.scene;
    const mat = (name: string, diffuse: Color3, opts: { emissive?: Color3; specular?: Color3; power?: number } = {}) => {
      const m = new LitMaterial(`chest-${rarity}-${name}`, scene);
      m.diffuseColor = diffuse;
      m.specularColor = opts.specular ?? new Color3(0.15, 0.15, 0.15);
      m.specularPower = opts.power ?? 32;
      if (opts.emissive) m.emissiveColor = opts.emissive;
      return m;
    };
    // Royal wood in the kind's colour, its metal, and a glowing gem.
    const look = {
      // Each kind told apart at a glance by its own colours: royal purple with gold; burnished orange-gold with bright gold; ice cyan with pink-silver.
      epic: { wood: new Color3(0.56, 0.16, 0.92), metal: new Color3(0.82, 0.6, 0.18), woodGlow: new Color3(0.11, 0.02, 0.18) },
      legendary: { wood: new Color3(0.98, 0.56, 0.08), metal: new Color3(0.98, 0.8, 0.22), woodGlow: new Color3(0.2, 0.09, 0) },
      ultra: { wood: new Color3(0.1, 0.78, 0.95), metal: new Color3(0.95, 0.72, 0.95), woodGlow: new Color3(0.02, 0.16, 0.2) },
    }[rarity];
    const wood = mat("wood", look.wood, { emissive: look.woodGlow });
    const metal = mat("metal", look.metal, { specular: new Color3(0.9, 0.8, 0.55), power: 64, emissive: look.metal.scale(0.05) });
    const gem = mat("gem", color, { emissive: color.scale(0.85), specular: Color3.White(), power: 128 });

    const box = (name: string, w: number, h: number, d: number, x: number, y: number, z: number, m: LitMaterial) => {
      const b = MeshBuilder.CreateBox(`chest-${rarity}-${name}`, { width: w, height: h, depth: d }, scene);
      b.position.set(x, y, z);
      b.material = m;
      return b;
    };
    const gemAt = (name: string, size: number, x: number, y: number, z: number, flat = 1) => {
      const g = MeshBuilder.CreatePolyhedron(`chest-${rarity}-${name}`, { type: 1, size }, scene);
      g.position.set(x, y, z);
      g.scaling.z = flat;
      g.material = gem;
      return g;
    };

    // As the Battle Area's Mystery Box (see ZombiesProps), its panels in the colour of what's inside: a chunky slate-iron frame round the
    // coloured panels — plinth, corner posts, two bands round its top — metal studs at its corners, a diamond lock on the front.
    const slate = mat("slate", new Color3(0.24, 0.29, 0.37), { emissive: new Color3(0.02, 0.025, 0.035), specular: new Color3(0.3, 0.3, 0.3) });
    const stud = (name: string, x: number, y: number, z: number, out: "x" | "-x" | "y" | "z" | "-z", size = 0.1) => {
      const m = MeshBuilder.CreateCylinder(`chest-${rarity}-${name}`, { height: size * 0.5, diameterTop: size * 0.35, diameterBottom: size, tessellation: 4 }, scene);
      m.position.set(x, y, z);
      if (out === "z") m.rotation.set(Math.PI / 2, Math.PI / 4, 0);
      else if (out === "-z") m.rotation.set(-Math.PI / 2, Math.PI / 4, 0);
      else if (out === "x") m.rotation.set(0, Math.PI / 4, -Math.PI / 2);
      else if (out === "-x") m.rotation.set(0, Math.PI / 4, Math.PI / 2);
      else m.rotation.y = Math.PI / 4;
      m.material = metal;
      return m;
    };
    const POST = 0.2;
    const body: Mesh[] = [];
    body.push(box("box", W - 0.08, H, D - 0.08, 0, FEET + H / 2, 0, wood));
    body.push(box("plinth", W + 0.04, FEET + 0.08, D + 0.04, 0, (FEET + 0.08) / 2, 0, slate));
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        body.push(box(`post-${sx}-${sz}`, POST, H + 0.02, POST, sx * (W / 2 - POST / 2 + 0.02), FEET + H / 2, sz * (D / 2 - POST / 2 + 0.02), slate));
        body.push(stud(`stud-z-${sx}-${sz}`, sx * (W / 2 - POST / 2 + 0.02), FEET + H * 0.35, sz * (D / 2 + 0.03), sz > 0 ? "z" : "-z"));
        body.push(stud(`stud-x-${sx}-${sz}`, sx * (W / 2 + 0.03), FEET + H * 0.35, sz * (D / 2 - POST / 2 + 0.02), sx > 0 ? "x" : "-x"));
      }
    body.push(box("band-top", W + 0.08, 0.08, D + 0.08, 0, FEET + H - 0.04, 0, slate));
    body.push(box("band-low", W + 0.04, 0.05, D + 0.04, 0, FEET + H - 0.15, 0, slate));
    // The lock: a slate diamond, its colour within, a gem in it.
    const diamond = (name: string, size: number, z: number, m: LitMaterial) => {
      const d = box(name, size, size, 0.05, 0, FEET + H - 0.12, z, m);
      d.rotation.z = Math.PI / 4;
      return d;
    };
    body.push(diamond("lock", 0.32, D / 2 + 0.05, slate));
    body.push(diamond("lock-in", 0.23, D / 2 + 0.075, wood));
    body.push(gemAt("lock-gem", 0.05, 0, FEET + H - 0.12, D / 2 + 0.11, 0.5));
    if (rarity !== "epic") for (const sx of [-1, 1]) body.push(gemAt(`side-gem-${sx}`, 0.06, sx * (W / 2 + 0.01), FEET + H * 0.55, 0, 1));

    // The lid, built with its hinge (the back of its underside) at the origin: its colour, slate posts at its corners and along its top
    // edges, studs on the posts, a stepped ridge down its middle, a crown gem.
    const LID = 0.3;
    const lid: Mesh[] = [];
    lid.push(box("lid", W - 0.08, LID - 0.05, D - 0.08, 0, (LID - 0.05) / 2, D / 2, wood));
    for (const sx of [-1, 1]) {
      for (const z of [POST / 2 - 0.02, D - POST / 2 + 0.02]) {
        lid.push(box(`lid-post-${sx}-${z}`, POST, LID, POST, sx * (W / 2 - POST / 2 + 0.02), LID / 2, z, slate));
        lid.push(stud(`lid-stud-${sx}-${z}`, sx * (W / 2 - POST / 2 + 0.02), LID + 0.02, z, "y", 0.11));
      }
      lid.push(box(`lid-edge-${sx}`, POST + 0.02, 0.07, D - 0.14, sx * (W / 2 - POST / 2), LID - 0.02, D / 2, slate));
    }
    lid.push(box("lid-ridge", W * 0.38, 0.08, D - 0.08, 0, LID + 0.01, D / 2, wood));
    lid.push(box("lid-cap", W * 0.24, 0.05, D - 0.2, 0, LID + 0.07, D / 2, wood));
    lid.push(gemAt("crown-gem", rarity === "ultra" ? 0.1 : 0.075, 0, LID + 0.14, D / 2));

    const merge = (parts: Mesh[], name: string) => {
      const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, true)!;
      merged.name = name;
      merged.isPickable = false;
      merged.alwaysSelectAsActiveMesh = true; // thin instances all over the map — the mesh's own box doesn't cover them
      return merged;
    };
    const bodyMesh = merge(body, `chest-${rarity}-body`);
    const lidMesh = merge(lid, `chest-${rarity}-lid`);

    const slots = kind.wildSlots + REWARD_SLOTS;
    const bodyBuf = new Float32Array(slots * 16);
    const lidBuf = new Float32Array(slots * 16);
    bodyMesh.thinInstanceSetBuffer("matrix", bodyBuf, 16, false);
    lidMesh.thinInstanceSetBuffer("matrix", lidBuf, 16, false);
    return { body: bodyMesh, lid: lidMesh, bodyBuf, lidBuf };
  }

  private makeSparkTexture(): DynamicTexture {
    const size = 32;
    const texture = new DynamicTexture("chest-spark", size, this.scene, false);
    const ctx = texture.getContext() as CanvasRenderingContext2D;
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, "rgba(255,255,255,1)");
    gradient.addColorStop(0.35, "rgba(255,255,255,0.7)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
    texture.update();
    texture.hasAlpha = true;
    return texture;
  }
}
