// src/babylon/dragon/DragonBoss.ts
// The boss fight round the Obsidian Wyvern, out in the open country (WYVERN_REST in content/world/geography).
//
// The wyvern itself — its moves, its brain, its fire — is dragon-enemy.js, which is left as it came. This file is what joins it to the
// game: it fetches the files as he comes near, wakes it, raises the ring of light, passes the player's blows to it and its blows to the
// player, and settles how the fight ends. GameEngine calls update() once a frame; the bar on screen is components/hud/DragonBar.tsx.
//
//   away -> loading -> asleep -> fighting -> dying -> beaten
//                        ^----------'  (he fell, or was taken away: it goes back to sleep)

import {
  Color3,
  Color4,
  DynamicTexture,
  LoadAssetContainerAsync,
  MeshBuilder,
  ParticleSystem,
  PointLight,
  type Scene,
  type ShadowGenerator,
  StandardMaterial,
  TransformNode,
  Vector3,
  BoundingInfo,
  type PBRMaterial,
} from "@babylonjs/core";
import { WYVERN_REST } from "../../content/world/geography";
import { DRAGON_FOLDER, versioned } from "../../content/assetPaths";
import { weaponDamageAt } from "../../content/items/weaponCatalog";
import type { CombatManager, Combatant } from "../combat/CombatManager";
import { Fireballs } from "../combat/Fireballs";
import { FireFx, heat, sizes } from "../combat/FireFx";
import { QUALITY } from "../core/Quality";
import { PLAYER_DAMAGE_BOOST, type PlayerController } from "../player/PlayerController";
import { maxHealthForEndurance, statForLevel } from "../progression/Progression";
import { ArenaBarrier } from "../world/ArenaBarrier";
import { sampleGroundHeight } from "../world/TerrainBuilder";
import type { DragonAttack, DragonEnemy, DragonHit, DragonSettings } from "./dragon-enemy.js";

/** Everything there is to tune about the fight, in one place. (Its moves' own numbers: DEFAULT_SETTINGS and DEFAULT_ATTACKS in dragon-enemy.js.) */
export const DRAGON_BOSS = {
  name: "The Obsidian Wyvern",
  /** Where it sleeps, and which way it faces (degrees; toward the road he comes from). */
  position: WYVERN_REST.center,
  yaw: -52,
  /** Levels above the player's own. */
  levelBonus: 2,

  // How hard it is. Both grow with the player's level, so it's the same fight at level 5 and at 50.
  /** How many plain sword blows of a player of its time it takes to fell it. More: a longer fight. */
  healthInBlows: 150,
  /** Its blows against the player: 1 = a bite's 30 takes 30 % of an ordinary player's health. Less: an easier fight. */
  damage: 0.7,
  /**
   * Its hide: struck for more than `most` (plain sword blows) at once, the rest barely gets through (`beyond` of it); `most` comes back
   * at `recovers` a second. A sword never gets near it. A storm of forty icicles does — against a man one or two of them hit, against
   * something this size every one, and a single spell took a fifth of its health.
   */
  // (In the air it recovers only at `aloft`: a spell every few seconds from below felled it in 45 s. Down on the ground, blows count `landed` times: the sword's chance.)
  hide: { most: 5, recovers: 2.6, aloft: 0.6, beyond: 0.08, landed: 2.5 },

  /** What the script itself is told (anything from DEFAULT_SETTINGS can go here). */
  settings: {
    // 1 = 31 m long, 45 m from wing tip to wing tip. The ring is 160 m across: room for it at full size, flying.
    scale: 1,
    canFly: true,
    flightHeight: 14,
    // (Quicker in its turns than the script's 34: at that its curve's 57 m across, and in a closed ring it circled on and on, never lined up.)
    flyTurnRate: 70,
    // Waking is this file's to decide; and once awake it never loses him — the ring's shut, there's nowhere to go.
    wakeDistance: 0,
    noticeDistance: 400,
    noticeAngle: 180,
    forgetDistance: 400,
    passesPerFlight: [2, 2],
    // Its flamethrower: how far (m), how wide (degrees either side), how quickly it follows him (degrees a second).
    fireRange: 46,
    fireHalfAngle: 9,
    fireAimSpeed: 17,
    lookPitchDown: 52, // (from up there it has to look well down at him)
  } satisfies Partial<DragonSettings> as Partial<DragonSettings>,
  /** What's changed of its attacks (the rest as in DEFAULT_ATTACKS): its breath reaches far across the ring now, and comes more often. */
  attacks: {
    fire_ground: { range: [13, 50], weight: 5, cooldown: 4, damage: 8 },
    fire_sweep: { range: [12, 44], weight: 2.5, cooldown: 7, damage: 8 },
  } as Record<string, Partial<DragonAttack>>,

  /**
   * Its breath takes turns: once the flamethrower, once fireballs — `count` of them (`enraged` below half its health), `gap` s apart,
   * each bursting `blast` m round. `damage` counts as its other blows' does (a bite's 30).
   */
  fireballs: { count: 5, enraged: 7, gap: 0.35, speed: 36, size: 1.35, blast: 4.5, damage: 8, push: 4 },

  /**
   * It fights from the sky: `share` of the fight in the air, down only for a breather (`first` s before it first goes up, then `ground` s
   * each time — the sword's chance), no flight shorter than `least` s. (The script's own clock only runs while it's walking about: it hardly
   * flew at all.) Up there it goes through `moves` in turn: hangs before him and spits fireballs, or its flamethrower for `flames` s; sweeps
   * over him breathing fire; drops on him. Between them it circles for `between` s, a fireball every `shot` s as it comes round.
   */
  flight: {
    share: 0.8,
    first: 1.5,
    ground: 6,
    least: 25,
    between: 2.2,
    shot: 0.6,
    flames: 3,
    moves: ["balls", "sweep", "flames", "balls", "sweep", "dive"] as const,
  },

  /** He's this near (m): it wakes, and the ring shuts. */
  wakeRadius: 55,
  /** Its files are fetched this far out (m) — well before he's there — and let go of again past `freeAt`. */
  loadAt: 300,
  freeAt: 420,
  /** How much further back the camera stands in the fight (m). */
  cameraBack: 5,
  /** How high he may fly in the ring (m). */
  ceiling: 26,
  /** How far off its two lighter meshes take over (m) — much nearer on a phone. */
  lodDistances: (QUALITY.name === "high" ? [75, 140] : [18, 60]) as [number, number],

  /** What felling it's worth: gold where it falls, its kill's XP (× a common foe's of its level), and a chest holding a weapon he hasn't got yet and more gold. */
  reward: { gold: 1500, xpMultiplier: 25, chest: "ultra" as const, chestGold: 2500 },
} as const;

/** The story flag that says it's been beaten — saved with the game, so it never comes back. */
export const DRAGON_BEATEN = "obsidian-wyvern-beaten";

/**
 * ============ ITS SOUNDS GO HERE ============
 * The game has no sound files yet (content/audio/sounds.ts is empty). Once it has: put the sound there and its id here, and it plays
 * at the right moment — e.g.  roar: "wyvernRoar".
 */
const DRAGON_SOUNDS: Partial<Record<"roar" | "footstep" | "wingbeat" | "jaw_snap" | "fire_start" | "fire_stop", string>> = {};

/** How hard the ground shakes under what it does (m, at its feet; nothing past SHAKE_REACH). */
const SHAKES: Record<string, number> = { footstep: 0.03, impact: 0.16, shockwave: 0.2, touchdown: 0.2, body_fall: 0.24, ground_impact: 0.28, head_fall: 0.12, roar: 0.07 };
const SHAKE_REACH = 45;

/** His middle stands this far over his feet (the player's capsule). */
const FEET = 1;
const HEIGHT = 1.8;
/** How far up a spell on the ground still reaches (m). */
const SPELL_UP = 4.5;

/** What it needs of the game (GameEngine). */
export interface DragonBossHost {
  scene: Scene;
  player: PlayerController;
  combat: CombatManager;
  shadows: ShadowGenerator;
  /** Whether it's in the world at all just now (not in a match, a Survival run, a flashback — nor once it's beaten). */
  present(): boolean;
  /** Whether the world's holding still for something: a cutscene, his fall, a conversation. */
  held(): boolean;
  /** The ring shuts: everyone else out of it, and he's off his horse. */
  clearRing(): void;
  playSound(id: string): void;
  /** It's down and still: the chest set at (x, z), its fall written into the save. */
  beaten(x: number, z: number): void;
}

/** What its bar shows. */
export interface DragonBarView {
  name: string;
  level: number;
  /** 0–1: its health, and the paler strip just lost. */
  health: number;
  trail: number;
  /** Where it flies into a rage, and whether it has. */
  rageAt: number;
  enraged: boolean;
  /** Just felled: the bar gives way to the word of it. */
  fallen: boolean;
}

type Stage = "away" | "loading" | "asleep" | "fighting" | "dying" | "beaten";

export class DragonBoss {
  private stage: Stage = "away";
  private dragon: DragonEnemy | null = null;
  private barrier: ArenaBarrier | null = null;
  private disposed = false;
  private level = 1;
  /** Its health in the game's own measure, against the script's (2000): `points` = script points a point of the game's damage is worth. */
  private maxHealth = 1;
  private points = 1;
  private trail = 1;
  private clearIn = 0;
  private sinceEnd = 0;
  private flash = 0;
  /** What its hide will still take in full just now (plain blows — see DRAGON_BOSS.hide). */
  private hide = DRAGON_BOSS.hide.most as number;
  /** What the player's blows meet — see DragonBody. */
  private body: DragonBody | null = null;
  private feet = new Vector3();
  /** Its fireballs, and the hot heart and sparks of its flamethrower (the script's own flames restyled as the game's — see dressFire). */
  private balls: Fireballs | null = null;
  private heat: ParticleSystem[] = [];
  private breath: "flames" | "balls" = "balls";
  private ballsLeft = 0;
  private nextBall = 0;
  /** Since it was last in the air (s), and how many of its flights at `atHealth` it's had. */
  private grounded = 0;
  private flights = 0;
  /** The fight's seconds in the air and on the ground, this flight's, which of its moves is next, and till its next shot as it circles. */
  private aloft = 0;
  private afoot = 0;
  private flown = 0;
  private move = 0;
  private nextShot = 0;
  /** How long its flames have burned as it hangs there (s). */
  private burnt = 0;
  /** Where he was last frame, and how he's moving (m/s): its fireballs are aimed a little ahead of him. */
  private lastFeet = new Vector3();
  private running = new Vector3();
  private pausedSpeeds: Map<ParticleSystem, number> | null = null;

  constructor(private host: DragonBossHost) {}

  get fighting(): boolean {
    return this.stage === "fighting" || this.stage === "dying";
  }

  /** It, as one of the foes the player's attacks look through (nothing while it isn't there to be hit). */
  combatants(): Combatant[] {
    return this.body && (this.stage === "asleep" || this.stage === "fighting") ? [this.body] : [];
  }

  getBar(): DragonBarView | null {
    const d = this.dragon;
    if (!d) return null;
    const fallen = this.stage === "beaten" && this.sinceEnd < 6;
    if (!this.fighting && !fallen) return null;
    return { name: DRAGON_BOSS.name, level: this.level, health: d.health / d.maxHealth, trail: this.trail, rageAt: d.settings.enrageAt, enraged: d.enraged, fallen };
  }

  /** Once a frame, after the player has moved (not while the game's paused: then nothing here runs at all). */
  update(dt: number) {
    this.setPaused(false);
    const p = this.host.player.getPosition();
    const away = Math.hypot(p.x - WYVERN_REST.center.x, p.z - WYVERN_REST.center.z);
    const d = this.dragon;
    if (this.stage === "away") {
      if (away < DRAGON_BOSS.loadAt && this.host.present()) void this.load();
      return;
    }
    if (!d) return; // (still loading)

    // Taken out of the ring some way other than walking (his fall, a story's scene, a Survival run): the fight's off.
    if (this.stage === "fighting" && (!this.host.present() || away > WYVERN_REST.radius + 25)) this.leave();
    if (!this.fighting && (away > DRAGON_BOSS.freeAt || (this.stage === "asleep" && !this.host.present()))) return this.free();

    if (this.host.held()) return this.setPaused(true);
    if (this.stage === "asleep" && away < DRAGON_BOSS.wakeRadius && !this.host.player.isDead() && d.stateName === "sleep") d.setState("wake"); // (-> onStateChange: the fight's on)

    // (Asleep far off, it needn't breathe; nor, once down, do anything but lie there.)
    if (this.stage === "beaten" ? this.sinceEnd < 4 : away < 180) {
      if (d.isFlying) this.keepInTheAir(d, dt);
      if (this.stage === "fighting") this.takeWing(d, dt);
      d.update(dt);
      this.keepInTheRing(d);
      this.breathe(d, dt);
      this.flash = Math.max(0, this.flash - dt * 4);
      this.hide = Math.min(DRAGON_BOSS.hide.most, this.hide + (d.isFlying ? DRAGON_BOSS.hide.aloft : DRAGON_BOSS.hide.recovers) * dt);
    }
    this.pushPlayerOut(d);
    this.body?.aim();

    if (this.stage === "fighting") {
      this.keepPlayerIn();
      if ((this.clearIn -= dt) <= 0) {
        this.clearIn = 1;
        this.host.clearRing();
      }
    }
    if (this.fighting) {
      const share = d.health / d.maxHealth;
      this.trail = Math.max(share, this.trail - dt * 0.12);
    }
    if (this.stage === "dying" && d.clips.done) this.win(d);
    if (this.stage === "beaten") this.sinceEnd += dt;
  }

  /**
   * The world held still (the pause menu, a scene): its fire and dust hang in the air with it. The script isn't being told the time any
   * more by then; the particles are drawn by the engine, though, and would carry on by themselves.
   */
  setPaused(paused: boolean) {
    if (!this.dragon || paused === !!this.pausedSpeeds) return;
    if (paused) {
      const { stream, burn, smoke, dusts } = this.dragon.effects;
      this.pausedSpeeds = new Map([stream, burn, smoke, ...dusts, ...this.heat, ...(this.balls?.systems() ?? [])].map((s) => [s, s.updateSpeed]));
      for (const s of this.pausedSpeeds.keys()) s.updateSpeed = 0;
    } else {
      this.pausedSpeeds!.forEach((speed, s) => (s.updateSpeed = speed));
      this.pausedSpeeds = null;
    }
  }

  /** He fell in the fight and is back at his checkpoint. */
  playerRespawned() {
    if (this.stage === "fighting") this.leave();
  }

  dispose() {
    this.disposed = true;
    this.free();
  }

  // ---------- Loading ----------

  private async load() {
    this.stage = "loading";
    const { scene, player } = this.host;
    try {
      // (The script's fetched only now too: most of a game is played nowhere near it.)
      const [{ createDragonEnemy, DEFAULT_ATTACKS, AIR_ATTACKS }, manifest] = await Promise.all([
        import("./dragon-enemy.js"),
        fetch(`${DRAGON_FOLDER}dragon.clips.json`).then((r) => r.json() as Promise<unknown>),
      ]);
      this.airFire = AIR_ATTACKS.fire_air;
      this.airDive = AIR_ATTACKS.dive_attack;
      const model = QUALITY.name === "high" ? "dragon.glb" : "dragon.phone.glb"; // (the same beast; smaller pictures)
      const { x, z } = DRAGON_BOSS.position;
      const dragon = await createDragonEnemy({
        scene,
        BABYLON: { Color3, Color4, DynamicTexture, LoadAssetContainerAsync, MeshBuilder, ParticleSystem, PointLight, StandardMaterial, TransformNode, Vector3 },
        modelUrl: DRAGON_FOLDER + versioned(DRAGON_FOLDER, model),
        lodUrl: DRAGON_FOLDER + versioned(DRAGON_FOLDER, "dragon_lods.glb"),
        lodDistances: DRAGON_BOSS.lodDistances,
        manifest,
        position: new Vector3(x, sampleGroundHeight(x, z), z),
        yaw: DRAGON_BOSS.yaw,
        autoUpdate: false, // (the game's own loop tells it the time: so it stops when the game does)
        fireLight: false, // (one more lamp in the scene makes every material in view build its shader anew: a freeze at each breath of fire)
        settings: DRAGON_BOSS.settings,
        attacks: DEFAULT_ATTACKS.map((a) => ({ ...a, ...DRAGON_BOSS.attacks[a.clip] })),
        getGroundHeight: sampleGroundHeight,
        // Its measure of him is from his feet; the game's is from his middle.
        getPlayer: () => {
          const p = player.getPosition();
          this.feet.set(p.x, p.y - FEET, p.z);
          return { position: this.feet, radius: 0.4, height: player.isRolling() ? 0.9 : HEIGHT, grounded: this.feet.y - sampleGroundHeight(p.x, p.z) < 0.25, alive: !player.isDead() };
        },
        onPlayerHit: (hit) => this.strikePlayer(hit),
        onEvent: (e) => this.onEvent(e.type, e.position, !!e.heavy),
        onStateChange: (state) => {
          if (state === "wake" && this.stage === "asleep") this.begin();
        },
        onDeath: () => {
          this.stage = "dying";
        },
      });
      if (this.disposed) return dragon.dispose();
      this.dress(dragon);
      this.dressFire(dragon);
      this.dragon = dragon;
      this.body = new DragonBody(this, dragon, player);
      this.setLevel();
      this.stage = "asleep";
      // Its shaders built now, out of sight, not as he first sees it.
      for (const m of dragon.meshes) void m.material?.forceCompilationAsync(m).catch(() => {});
    } catch (err) {
      if (this.disposed) return;
      console.error("The wyvern could not be loaded:", err);
      setTimeout(() => this.stage === "loading" && (this.stage = "away"), 15000); // (a dropped connection: tried again in a while)
    }
  }

  /** Fits its model into the game's way of drawing: culled, casting shadows, and glowing without holding up the frame. */
  private dress(d: DragonEnemy) {
    const span = 30;
    for (const m of d.meshes) {
      // (The script draws it always, its box being that of its rest pose. With one wide enough for every pose it can be left out when it's behind him.)
      const box = new BoundingInfo(new Vector3(-span, -6, -span), new Vector3(span, 26, span));
      m.setBoundingInfo(box);
      m.alwaysSelectAsActiveMesh = false;
      m.isPickable = false;
      m.receiveShadows = QUALITY.name === "high";
      this.host.shadows.addShadowCaster(m, false);
    }
    // The script sets each material's glow every frame. That setter has Babylon look over every mesh in the scene, thousands of them;
    // changing the colour's own numbers does the same for free.
    const glowing = [...new Set(d.meshes.map((m) => m.material as PBRMaterial))].map((m) => ({ colour: m.emissiveColor, full: m.emissiveColor.clone() }));
    const flash = () => this.flash;
    d.materials = [
      {
        get emissiveIntensity() {
          return 1;
        },
        set emissiveIntensity(v: number) {
          for (const g of glowing) g.full.scaleToRef(v + flash() * 2, g.colour);
        },
      },
    ];
  }

  /** Its fire made the game's own (FireFx — what Clipper's is): the script still says where it comes from and when. */
  private dressFire(d: DragonEnemy) {
    const { scene } = this.host;
    const fx = FireFx.of(scene);
    const { stream, burn, effects } = { ...d.effects, effects: d.effects };
    // The stream: out as far as it burns, billowing wider as it goes.
    const reach = DRAGON_BOSS.settings.fireRange!;
    const spread = Math.tan((DRAGON_BOSS.settings.fireHalfAngle! * Math.PI) / 180);
    const along = (quick: number, wide: number) => (_m: unknown, out: Vector3) => {
      const v = reach * quick * (0.85 + Math.random() * 0.4);
      const off = () => (Math.random() + Math.random() - 1) * spread * wide;
      out.set((effects.dir.x + off()) * v, (effects.dir.y + off()) * v, (effects.dir.z + off()) * v);
    };
    fx.flame(stream, 2.6, 4);
    sizes(stream, 2.6, 4, [
      [0, 0.22],
      [0.3, 0.65],
      [1, 1.25],
    ]);
    stream.startDirectionFunction = along(1.25, 1);
    stream.minLifeTime = 0.6;
    stream.maxLifeTime = 0.9;
    stream.gravity = new Vector3(0, 2, 0);
    // Where it meets the ground: flames washing up off it.
    fx.flame(burn, 2, 3.4);
    // A white-hot heart down its middle, and sparks flung ahead.
    const heart = new ParticleSystem("dragon-fire-heart", Math.round(260 * QUALITY.particleScale), scene);
    fx.flame(heart, 1.3, 2);
    sizes(heart, 1.3, 2, [
      [0, 0.3],
      [1, 1.3],
    ]);
    heat(heart, [
      [0, 1, 0.95, 0.75, 0.6],
      [0.5, 1, 0.7, 0.26, 0.4],
      [1, 1, 0.38, 0.05, 0],
    ]);
    heart.blendMode = ParticleSystem.BLENDMODE_ADD;
    heart.minLifeTime = 0.3;
    heart.maxLifeTime = 0.5;
    heart.startDirectionFunction = along(1.25, 0.35);
    const sparks = new ParticleSystem("dragon-fire-sparks", Math.round(160 * QUALITY.particleScale), scene);
    fx.spark(sparks, 0.14, 0.32);
    sparks.minLifeTime = 0.5;
    sparks.maxLifeTime = 1;
    sparks.startDirectionFunction = along(1.1, 1.8);
    for (const ps of [heart, sparks]) {
      ps.emitter = effects.mouth;
      ps.updateSpeed = 1 / 60;
      ps.minEmitPower = ps.maxEmitPower = 1;
      ps.minEmitBox = new Vector3(-0.2, -0.2, -0.2);
      ps.maxEmitBox = new Vector3(0.2, 0.2, 0.2);
      ps.emitRate = 0;
      ps.start();
    }
    this.heat = [heart, sparks];
    this.balls = new Fireballs(scene, "dragon-ball");
    this.balls.warm(7);
    fx.warm();
    for (const ps of [stream, burn, heart, sparks]) ps.isReady();
    // (And one thrown and burst deep in the ground, unseen, as he comes near: a graphics card only gets its work ready when a thing's first
    // drawn — its first fireball in the fight held the game up for half a second.)
    const { x, z } = DRAGON_BOSS.position;
    const deep = new Vector3(x, sampleGroundHeight(x, z) - 60, z);
    this.balls.launch({ from: deep, dir: new Vector3(1, 0, 0), speed: 1, range: 0.4, size: 1, hug: -60, meets: () => null, end: (at) => this.balls?.firework(at, 2, 1) });
  }

  /** Everything of it let go of again. */
  private free() {
    const d = this.dragon;
    this.setPaused(false);
    this.balls?.dispose();
    this.balls = null;
    for (const ps of this.heat) ps.dispose(false); // (their pictures are FireFx's, everyone's)
    this.heat = [];
    this.barrier?.dispose();
    this.barrier = null;
    this.host.player.cameraPull = 0;
    this.host.player.cameraBlock = null;
    if (d) {
      for (const m of d.meshes) this.host.shadows.removeShadowCaster(m, false);
      d.dispose();
    }
    this.dragon = null;
    this.body = null;
    this.stage = "away";
  }

  // ---------- The fight ----------

  private setLevel() {
    const own = this.host.player.getLevel();
    this.level = own + DRAGON_BOSS.levelBonus;
    this.maxHealth = Math.round(DRAGON_BOSS.healthInBlows * (statForLevel(own, "strength") + weaponDamageAt("broadsword", own)) * PLAYER_DAMAGE_BOOST);
    this.points = (this.dragon?.maxHealth ?? 1) / this.maxHealth;
  }

  /** Awake — he came too near, or struck it as it slept: the ring shuts round them. */
  private begin() {
    this.stage = "fighting";
    this.grounded = this.flights = this.aloft = this.afoot = this.flown = this.move = this.ballsLeft = 0;
    this.breath = "balls"; // (so its first is the flamethrower: they take turns)
    this.trail = 1;
    this.clearIn = 0;
    this.setLevel();
    this.barrier = new ArenaBarrier(this.host.scene, { ...WYVERN_REST.center, radius: WYVERN_REST.radius }, { dome: false, colour: new Color3(0.2, 0.75, 0.35) });
    this.host.player.cameraPull = DRAGON_BOSS.cameraBack;
    this.host.player.cameraBlock = (from, dir, reach) => this.body?.inTheWay(from, dir, reach) ?? null;
  }

  private openRing() {
    this.barrier?.dispose();
    this.barrier = null;
    this.host.player.cameraPull = 0;
  }

  /** Not beaten: the ring opens, and it's asleep again in its place, whole. */
  private leave() {
    this.openRing();
    this.balls?.clear();
    this.host.player.cameraBlock = null;
    this.stage = "asleep";
    this.dragon?.reset();
  }

  /** It's lain down for good. */
  private win(d: DragonEnemy) {
    this.stage = "beaten";
    this.sinceEnd = 0;
    this.openRing();
    // The chest between him and it, clear of its body.
    const p = this.host.player.getPosition();
    const spot = Vector3.Lerp(p, d.position, 0.35);
    spot.y = sampleGroundHeight(spot.x, spot.z);
    d.pushOut(spot, 1.6, 2);
    this.host.beaten(spot.x, spot.z);
  }

  /** One of its blows reaching him. */
  private strikePlayer(hit: DragonHit) {
    const { player, combat } = this.host;
    if (this.stage !== "fighting" || !this.body || player.isDead()) return;
    if (player.isRolling()) return; // (dodged)
    const fire = hit.attack.startsWith("fire");
    if (!fire && player.deflectBlow(this.body)) return; // (caught on his lightning cage)
    // `hit.damage` is the share (%) of an ordinary player's health at his level it's meant to take. His armour's worked out by
    // CombatManager, as for any foe's blow — so what an ordinary one's would take off is put on here, and only what's better than that helps.
    const own = player.getLevel();
    const raw = ((hit.damage * DRAGON_BOSS.damage) / 100) * maxHealthForEndurance(statForLevel(own, "endurance")) * (1 + statForLevel(own, "defense") / 100);
    this.body.strikesFrom = hit.from;
    const id = combat.beginAttackInstance();
    let landed = false;
    try {
      landed = combat.applyDamage(this.body, player, raw, id);
    } finally {
      combat.endAttackInstance(id);
      this.body.strikesFrom = null;
    }
    // (Blocked, he's only shoved.)
    if (hit.knockback.lengthSquared() > 1) player.knockBack(hit.knockback.scale(landed ? 1 : 0.35));
  }

  /** A blow of the player's, `amount` in the game's measure, on the part at `at`. Returns what it took (0: it met nothing). */
  hurt(at: Vector3, amount: number): number {
    const { healthInBlows, hide } = DRAGON_BOSS;
    const blow = this.maxHealth / healthInBlows;
    const whole = Math.min(amount, this.hide * blow);
    this.hide -= whole / blow;
    amount = whole + (amount - whole) * hide.beyond;
    if (this.stage === "fighting" && !this.dragon?.isFlying) amount *= hide.landed;
    const struck = this.dragon?.attackAt(at, 0.1, amount * this.points);
    if (!struck) return 0;
    this.flash = 1;
    return struck.dealt / this.points;
  }

  get healthNow(): number {
    return this.dragon ? this.dragon.health / this.points : 0;
  }
  get healthMax(): number {
    return this.maxHealth;
  }
  get ownLevel(): number {
    return this.level;
  }

  private onEvent(type: string, at: Vector3, heavy: boolean) {
    // A new breath: the other kind from the last. (Its air clip runs round and starts again: still the same one.)
    const now = this.dragon;
    if (type === "fire_start" && now && now.stateTime < 2) {
      this.breath = now.isFlying || this.breath === "balls" ? "flames" : "balls"; // (sweeping over him: always the flamethrower)
      this.ballsLeft = this.breath === "balls" ? (now.enraged ? DRAGON_BOSS.fireballs.enraged : DRAGON_BOSS.fireballs.count) : 0;
      this.nextBall = 0;
    }
    const sound = DRAGON_SOUNDS[type as keyof typeof DRAGON_SOUNDS];
    if (sound) this.host.playSound(sound);
    const shake = SHAKES[type];
    if (!shake || this.stage === "asleep") return;
    const near = 1 - Vector3.Distance(at, this.host.player.getPosition()) / SHAKE_REACH;
    if (near > 0) this.host.player.shake(shake * near * (heavy ? 2 : 1), type === "roar" ? 1.2 : 0.35);
  }

  // ---------- Its fire, and its wings ----------

  /** Its breath, after its own frame: the flamethrower as the game's fire burns — or, every other time, fireballs in its place. */
  private breathe(d: DragonEnemy, dt: number) {
    const { effects } = d;
    const { fireballs: B } = DRAGON_BOSS;
    const p = this.host.player.getPosition();
    if (dt > 0) {
      const now = new Vector3(p.x, p.y - FEET, p.z);
      const pace = now.subtract(this.lastFeet).scale(1 / dt);
      if (pace.length() < 20) Vector3.LerpToRef(this.running, pace, Math.min(1, dt * 6), this.running);
      this.lastFeet.copyFrom(now);
    }
    if (this.breath === "balls") {
      d.fire.on = false;
      if (this.ballsLeft > 0 && (d.isDead || (d.stateName !== "attack" && !d.state.hold))) this.ballsLeft = 0; // (struck out of it)
      if (this.ballsLeft > 0 && (this.nextBall -= dt) <= 0) {
        this.ballsLeft--;
        this.nextBall = B.gap;
        this.spit(d);
      }
    }
    // (The script asks for as many puffs as its own small ones needed.)
    // (Fewer as it hangs before him: they pour right over the picture there.)
    const thick = QUALITY.particleScale * (d.state.hold ? 0.75 : 1);
    const burning = d.fire.on ? 1 : 0;
    effects.stream.emitRate *= 0.42 * thick;
    effects.burn.emitRate *= 0.5 * thick;
    this.heat[0].emitRate = burning * 260 * QUALITY.particleScale;
    this.heat[1].emitRate = burning * 130 * QUALITY.particleScale;
    this.balls?.update(dt);
  }

  /** A fireball out of its mouth, at where he'll be. */
  private spit(d: DragonEnemy) {
    const { fireballs: B } = DRAGON_BOSS;
    const { player } = this.host;
    const from = d.effects.mouth.clone();
    const feet = () => {
      const p = player.getPosition();
      return new Vector3(p.x, p.y - FEET, p.z);
    };
    const there = feet();
    const seconds = Vector3.Distance(from, there) / B.speed;
    const at = new Vector3(there.x + this.running.x * seconds * 0.7, there.y + 0.5, there.z + this.running.z * seconds * 0.7);
    this.balls?.launch({
      from,
      dir: at.subtract(from),
      speed: B.speed,
      range: 90,
      size: B.size,
      meets: (ball, dir, step) => {
        const to = feet().add(new Vector3(0, HEIGHT / 2, 0)).subtract(ball);
        const along = Vector3.Dot(to, dir);
        return along >= 0 && along <= step + B.size && to.subtract(dir.scale(along)).length() < B.size + 0.3 ? Math.max(0, along - 0.5) : null;
      },
      end: (spot) => {
        this.balls?.firework(spot, B.blast, 2);
        const off = feet().subtract(spot);
        const away = Math.hypot(off.x, off.z);
        const near = Math.max(0, 1 - Vector3.Distance(spot, feet()) / SHAKE_REACH);
        player.shake(0.16 * near, 0.3);
        if (away > B.blast || off.y > B.blast * 0.7) return;
        const share = 1 - 0.5 * (away / B.blast);
        const push = new Vector3(off.x, 0, off.z).normalize().scale(B.push * share);
        this.strikePlayer({ attack: "fireball", damage: B.damage * share * (d.enraged ? 1.25 : 1), knockback: push, from: spot });
      },
    });
    player.shake(0.05, 0.15);
  }

  /** Up it goes again, once it's had its breather — whatever he does about it. */
  private takeWing(d: DragonEnemy, dt: number) {
    const { flight } = DRAGON_BOSS;
    if (d.isFlying) {
      this.grounded = 0;
      this.aloft += dt;
      this.flown += dt;
      this.fightFromAbove(d, dt);
      return;
    }
    this.flown = 0;
    if (d.stateName === "wake" || d.stateName === "notice") return;
    this.grounded += dt;
    this.afoot += dt;
    if (d.stateName !== "stalk") return; // (between two moves: never out of the middle of one)
    if (!d.enraged && d.health < d.maxHealth * d.settings.enrageAt) return; // (its rage comes first)
    if (this.grounded < (this.flights ? flight.ground : flight.first)) return;
    this.flights++;
    this.grounded = 0;
    d.setState("takeoff");
  }

  /** How far round from it he is (degrees; 0: straight before it). */
  private turnedFrom(d: DragonEnemy): number {
    const p = this.host.player.getPosition();
    const at = (Math.atan2(p.x - d.position.x, p.z - d.position.z) * 180) / Math.PI;
    return Math.abs(((((at - d.yaw + 180) % 360) + 360) % 360) - 180);
  }

  /** Its moves in the air, one after another, till it's flown its share of the fight. */
  private fightFromAbove(d: DragonEnemy, dt: number) {
    const { flight } = DRAGON_BOSS;
    // Hanging in the air before him (the script's own hover before it lands, held up here).
    if (d.state.hold) {
      d.altitude = Math.min(d.settings.flightHeight, d.altitude + 10 * dt);
      const flames = this.breath === "flames";
      // (It turns to him first; then the flames.)
      if (this.burnt > 0 || (d.stateTime > 0.7 && (this.turnedFrom(d) < 35 || d.stateTime > 4))) this.burnt += dt;
      if (flames) d.fire.on = this.burnt > 0;
      if (flames ? this.burnt > flight.flames : this.ballsLeft <= 0 && d.stateTime > 1) d.setState("circle");
      return;
    }
    if (d.stateName !== "circle") return;
    // (`passes`: how many more times it means to come at him. None: it comes down.)
    const enough = this.flown > flight.least && this.aloft + 6 > (flight.share / (1 - flight.share)) * (this.afoot + flight.ground + 2);
    d.passes = enough ? 0 : 2;
    if (enough) return;
    const p = this.host.player.getPosition();
    const off = Math.hypot(p.x - d.position.x, p.z - d.position.z);
    const turned = this.turnedFrom(d);
    if ((this.nextShot -= dt) <= 0 && turned < 75) {
      this.nextShot = flight.shot;
      this.spit(d);
    }
    if (d.stateTime < flight.between) return;
    let move: (typeof flight.moves)[number] = flight.moves[this.move % flight.moves.length];
    const fits = { balls: off > 10, flames: off > 15 && off < 46, sweep: turned < 24 && off > 20 && off < 52, dive: turned < 8 && off > 30 && off < 38 }[move];
    if (!fits) {
      if (move !== "balls" && off < 15) d.state.away = true; // (right over him: it gets its distance first)
      if (d.stateTime < flight.between + 5) return;
      move = "balls"; // (he's never where it wants him: fireballs, then, wherever he is)
    }
    this.move++;
    if (move === "sweep") return d.setState("strafe", { attack: this.airFire });
    if (move === "dive") return d.setState("dive", { attack: this.airDive });
    this.breath = move;
    this.burnt = 0;
    this.ballsLeft = move === "balls" ? (d.enraged ? DRAGON_BOSS.fireballs.enraged : DRAGON_BOSS.fireballs.count) : 0;
    this.nextBall = 0.5;
    d.setState("approachLanding", { attack: this.airFire, hold: true });
    d.state.slow = true;
    Object.assign(d.aim, { yaw: 1, pitch: 1, speed: d.settings.fireAimSpeed * 2 });
  }

  // ---------- Inside the ring ----------

  private airFire?: DragonAttack;
  private airDive?: DragonAttack;
  /** In the air it comes round before the edge, rather than being stopped by it. */
  private keepInTheAir(d: DragonEnemy, dt: number) {
    if (d.state.hold) return; // (hanging still, facing him)
    if (d.stateName === "approachLanding" && d.stateTime > 4) d.state.slow = true; // (near enough: it hovers and sinks where it is)
    const { center, radius } = WYVERN_REST;
    const x = center.x - d.position.x;
    const z = center.z - d.position.z;
    const out = Math.hypot(x, z) - (radius - 14);
    const p = this.host.player.getPosition();
    // Far enough off for this ring: time to turn on him. (The script would wait till it was 50 m away.)
    const off = Math.hypot(p.x - d.position.x, p.z - d.position.z);
    if (d.stateName === "circle" && off > (out > 0 ? 34 : 42)) d.state.away = false;
    // Getting its distance, it makes for the far side of the ring: with him near the edge there's no room to turn on him behind him.
    const px = p.x - center.x;
    const pz = p.z - center.z;
    const side = Math.hypot(px, pz);
    if (d.stateName === "circle" && d.state.away && side > 10) {
      const far = (Math.atan2(x - (px / side) * 60, z - (pz / side) * 60) * 180) / Math.PI;
      const round = ((((far - d.yaw + 180) % 360) + 360) % 360) - 180;
      d.yaw += Math.sign(round) * Math.min(Math.abs(round), 60 * dt);
    }
    if (out <= 0) return;
    // (In a pass it holds its line till it's over him: turned off it here, its fire would never reach anyone standing by the edge.)
    if (d.stateName === "strafe" || d.stateName === "dive") {
      const at = (Math.atan2(p.x - d.position.x, p.z - d.position.z) * 180) / Math.PI;
      if (Math.abs((((at - d.yaw + 180) % 360) + 360) % 360 - 180) < 70) return;
    }
    const home = (Math.atan2(x, z) * 180) / Math.PI;
    const turn = ((((home - d.yaw + 180) % 360) + 360) % 360) - 180;
    if (Math.abs(turn) < 95) return; // (on its way in already)
    d.yaw += Math.sign(turn) * Math.min(Math.abs(turn), 90 * Math.min(1, out / 12) * dt);
  }

  /** The script knows no edges: whatever it does, it's held inside them. */
  private keepInTheRing(d: DragonEnemy) {
    const { center, radius } = WYVERN_REST;
    const limit = radius - (d.isFlying ? 6 : 14);
    const x = d.position.x - center.x;
    const z = d.position.z - center.z;
    const out = Math.hypot(x, z);
    if (out <= limit) return;
    d.position.x = center.x + (x / out) * limit;
    d.position.z = center.z + (z / out) * limit;
  }

  private keepPlayerIn() {
    const { player } = this.host;
    if (player.isDead()) return;
    const { center, radius } = WYVERN_REST;
    const p = player.getPosition();
    const x = p.x - center.x;
    const z = p.z - center.z;
    const out = Math.hypot(x, z);
    const limit = radius - 0.8;
    if (out > limit) {
      p.x = center.x + (x / out) * limit;
      p.z = center.z + (z / out) * limit;
    }
    player.capHeight(sampleGroundHeight(center.x, center.z) + DRAGON_BOSS.ceiling);
  }

  /** He can't walk through it. */
  private pushPlayerOut(d: DragonEnemy) {
    const p = this.host.player.getPosition();
    this.feet.set(p.x, p.y - FEET, p.z);
    d.pushOut(this.feet, 0.4, HEIGHT);
    p.x = this.feet.x;
    p.z = this.feet.z;
  }
}

/**
 * The wyvern as the game's combat knows a foe: one Combatant, with one id — so a swing hits it once, however many parts it goes through.
 * It's far too big to be "at" one point, though: asked where it is, it gives the point of its body that matters — the part under the
 * crosshair, or the nearest one — and remembers which, so the blow that follows lands on that part (a wing takes less, the weak point more).
 */
class DragonBody implements Combatant {
  readonly id = "obsidian-wyvern";
  readonly isEnemy = true;
  readonly bodyRadius = 0.5; // (the points it gives are on its skin already)
  /** Where the blow it's dealing comes from (the way he's shown it came). */
  strikesFrom: Vector3 | null = null;
  private part: DragonEnemy["hitboxes"][number];
  private aimed = new Vector3();
  private aimedPart: DragonEnemy["hitboxes"][number];

  constructor(
    private boss: DragonBoss,
    private dragon: DragonEnemy,
    private player: PlayerController,
  ) {
    this.part = this.aimedPart = dragon.hitboxes[0];
    this.aim();
  }

  isDead() {
    return this.dragon.isDead;
  }
  isInvulnerable() {
    return false;
  }
  getCurrentHealth() {
    return this.boss.healthNow;
  }
  getMaxHealth() {
    return this.boss.healthMax;
  }
  getLevel() {
    return this.boss.ownLevel;
  }
  getDefense() {
    return 0;
  }
  getRewards() {
    return { gold: DRAGON_BOSS.reward.gold, xpMultiplier: DRAGON_BOSS.reward.xpMultiplier };
  }
  receiveDamage(amount: number) {
    return this.boss.hurt(this.part.center, amount);
  }

  /** (A foe's position is at its feet, its chest a metre over it: so a metre under the point that's meant.) */
  getPosition(): Vector3 {
    if (this.strikesFrom) return this.strikesFrom;
    this.part = this.aimedPart;
    return this.aimed;
  }

  /** Once a frame: which part he's aiming at — the first his crosshair meets, else the one nearest him. */
  aim() {
    const { origin, direction } = this.player.getAimRay();
    let first = 150;
    let found = false;
    for (const h of this.dragon.hitboxes) {
      const along = Vector3.Dot(h.center.subtract(origin), direction);
      if (along < 0) continue;
      const miss = Vector3.Distance(origin.add(direction.scale(along)), h.center);
      const r = h.radius + 0.3;
      if (miss > r) continue;
      const skin = along - Math.sqrt(r * r - miss * miss) * 0.5;
      if (skin >= first) continue;
      first = skin;
      found = true;
      this.aimedPart = h;
      origin.addToRef(direction.scale(skin), this.aimed);
    }
    if (found) this.aimed.y -= 1;
    else {
      this.aimed.copyFrom(this.partNear(this.player.getPosition(), undefined, 1000));
      this.aimedPart = this.part;
    }
  }

  partNear(at: Vector3, dir?: Vector3, up = SPELL_UP): Vector3 {
    let best: DragonEnemy["hitboxes"][number] | null = null;
    let bestGap = Infinity;
    const point = new Vector3();
    const meant = new Vector3();
    for (const h of this.dragon.hitboxes) {
      const to = h.center.subtract(at);
      const d = to.length();
      let gap: number;
      const along = dir ? Vector3.Dot(to, dir) : 0;
      // (Too high overhead for it — unless it's aimed up there: then what it climbs on the way counts.)
      const climb = dir ? Math.max(0, dir.y * along) : 0;
      if (h.center.y - h.radius > at.y + up + climb) continue;
      if (dir && along > 0) {
        // A blow with a direction: where its line goes into this part — or the spot on it nearest the line, if it goes past.
        const past = Math.sqrt(Math.max(0, d * d - along * along));
        const entry = Math.max(0, along - Math.sqrt(Math.max(0, h.radius * h.radius - past * past)));
        at.addToRef(dir.scale(past < h.radius ? entry : along), meant);
        if (past > h.radius) meant.subtractInPlace(h.center).scaleInPlace(h.radius / past).addInPlace(h.center);
        // (What it goes through counts as nearer than what's beside it.)
        gap = entry + 3 * Math.max(0, past - h.radius);
      } else {
        // Else the spot on its skin facing the blow (never quite at the blow itself: that has no direction to it).
        at.addToRef(to.scale(Math.max(Math.min(0.3, d), d - h.radius) / Math.max(d, 1e-3)), meant);
        gap = Math.max(0, d - h.radius) + (dir ? 8 : 0);
      }
      if (gap >= bestGap) continue;
      [best, bestGap] = [h, gap];
      point.copyFrom(meant);
    }
    if (!best) return new Vector3(at.x + 1e4, at.y, at.z + 1e4); // (all of it out of reach overhead)
    this.part = best;
    point.y -= 1;
    return point;
  }

  /** How far along the way from `from` its body's met, or null: for the camera.  */
  inTheWay(from: Vector3, dir: Vector3, reach: number): number | null {
    let first: number | null = null;
    for (const h of this.dragon.hitboxes) {
      const to = h.center.subtract(from);
      // (Standing right against it, the margin shrinks to what room there is.)
      const r = Math.min(h.radius + 0.7, Math.max(h.radius, to.length() - 0.05));
      const along = Vector3.Dot(to, dir);
      const miss2 = to.lengthSquared() - along * along;
      if (to.lengthSquared() < r * r) {
        // (Standing in this part's round himself, right under it: the camera's either out past it, or close behind his head.)
        if (reach < along + Math.sqrt(r * r - miss2)) return 0;
        continue;
      }
      if (along < 0) continue;
      if (miss2 > r * r) continue;
      const met = along - Math.sqrt(r * r - miss2);
      if (met < reach && (first === null || met < first)) first = met;
    }
    return first;
  }
}
