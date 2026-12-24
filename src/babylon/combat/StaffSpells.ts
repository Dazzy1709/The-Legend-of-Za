// src/babylon/combat/StaffSpells.ts
// What the five staffs cast: each its own way of hitting and its own look, all of it built once and reused — pools of bolts, balls
// and blasts, nothing made while the staff fires. Each shows its reach on the ground as it fires, like a skillshot's indicator: a
// flash with every shot (the frost spray's stays up while it sprays).
//  - thunder (Cherry Ember): one or two jagged bolts at a time, flickering out through a narrow cone — everyone in it struck. The
//    hardest-hitting staff, with the Ghost Train the best there is.
//  - frost (Blue Dream): a spray of freezing mist in a cone: damages and slows whatever's in it, and the chill bites on a moment after.
//  - shadow (Ghost Train): a shorter, wider cone of purple shadow: holds whatever's in it nearly still, and strikes in shock waves (two
//    a second) running out through it — healing the holder for a little of what they deal.
//  - fire (Fire OG): round, dense balls of lava shot straight at the crosshair that burst with a pop where they land — everyone round the
//    blast hurt and set burning.
//  - light (Holy Haze): charges a moment, then a green beam, held as long as he likes and light on the staff's energy — where it meets
//    the ground it paints the ground green like a brush, a trail of holy light that lasts 15 s: standing in it heals and blesses
//    (every stat up), and it burns at any enemy in it and slows them a little.

import { Color3, Color4, DynamicTexture, Mesh, MeshBuilder, ParticleSystem, type Scene, StandardMaterial, TransformNode, Vector3, VertexBuffer, VertexData } from "@babylonjs/core";
import { bodyAt, type Combatant } from "./CombatManager";
import { sampleGroundHeight } from "../world/TerrainBuilder";
import { BoltFx } from "./BoltFx";
import { FireFx } from "./FireFx";
import { IceFx } from "./IceFx";
import { ElementBursts } from "./ElementBursts";

/** What a spell needs from whoever's casting it. */
export interface SpellHost {
  scene: Scene;
  enemies(): Combatant[];
  /** Deals `damage` to `target` (one blow of its own); what it actually took. */
  hit(target: Combatant, damage: number): number;
  heal(amount: number): void;
  maxHealth(): number;
  /** Whether the wielder stands in a Holy Haze circle now (blessed: hitting harder, hurt less). */
  blessed(inside: boolean): void;
  playerPosition(): Vector3;
  /** How far along a ray the world (anything solid) stops it, if it does within `length`. */
  worldHit(origin: Vector3, direction: Vector3, length: number): number | null;
}

/** One frame's casting: the staff's crown, the crosshair's aim, and one blow's base damage (the wielder's strength and the staff's level). */
export interface CastInput {
  firing: boolean;
  crown: Vector3;
  aimOrigin: Vector3;
  aimDirection: Vector3;
  baseDamage: number;
  /** The staff's own damage factor (WEAPON_DEFS' staff.dps). */
  dps: number;
}

/** Where on an enemy a spell aims and hits (its chest). */
const BODY_HEIGHT = 1.0;

// ---------- Thunder ----------
const ZAP_INTERVAL = 0.11;
const ZAP_RANGE = 22;
/** Everyone in its cone (this either side of the aim) is struck. */
const ZAP_CONE = 0.14;
/** From each foe the bolt strikes, a shock out to this far (m) through whoever's round it, at this share of the blow. */
const SHOCK_RADIUS = 2.8;
const SHOCK_SHARE = 0.4;
/** At most this many little arcs of it drawn a zap (it strikes them all). */
const SHOCK_ARCS = 1;
// ---------- Frost ----------
const SPRAY_TICK = 0.15;
const SPRAY_RANGE = 11;
const SPRAY_CONE = 0.36; // (0.32 till 2026-11-28: a touch wider, its sides plainer)
/** After the spray leaves it, the chill bites on this long, a bite every CHILL_TICK. */
const CHILL_SECONDS = 2.2;
const CHILL_TICK = 0.4;
// ---------- Shadow ----------
const SHADOW_RANGE = 8;
const SHADOW_CONE = 0.36;
const SHADOW_HEAL = 0.11;
/** Its blows come as shock waves, two a second, each running out to the end of its cone in WAVE_LIFE (hitting as it passes). */
const WAVE_INTERVAL = 0.5;
const WAVE_LIFE = 0.55;
/** Whatever's in its cone is held this slow (×) the whole time it's in it, and a moment after. */
const SHADOW_SLOW = 0.15;
// ---------- Fire ----------
const FIREBALL_INTERVAL = 0.5;
const FIREBALL_SPEED = 38; // (straight at the crosshair, fast)
const FIREBALL_LIFE = 2;
const FIREBALL_RADIUS = 0.2;
const BLAST_RADIUS = 3.6;
const BURN_SECONDS = 3;
const BALL_POOL = 6;
// ---------- Light ----------
const CHARGE_SECONDS = 0.45;
/** How far the holy beam reaches (m). */
const HOLY_RANGE = 26;
/** Each dab of the brush: its radius (m), how far the beam's end moves (m) or how long it stays (s) before the next, how long a dab lasts (s). */
const PAINT_RADIUS = 3.6;
const PAINT_SPACING = 4.6;
const PAINT_EVERY = 0.35;
const PAINT_SECONDS = 15;
/** At most this many dabs at once (the oldest goes first). */
const PAINT_POOL = 24;
/** Standing on the painted ground heals this share of full health a second (and blesses: see SpellHost.blessed); every PAINT_TICK an
 *  enemy on it takes this share of the beam's blow and is slowed to PAINT_SLOW× for a moment. */
const PAINT_HEAL = 0.06;
const PAINT_BURN = 0.22;
const PAINT_TICK = 0.5;
const PAINT_SLOW = 0.82;
const ORB_SPEED = 30;
const ORB_LIFE = 1.4;
const ORB_RADIUS = 0.22;
const ORB_BLAST_RADIUS = 2.6;

/** What firing for one frame costs from the staff's energy (out of 100): the streams by the second, the balls by the ball. */
export const SPELL_COST = { thunder: 15, frost: 13, shadow: 14, fireball: 10, holy: 3 };

export type SpellElement = "thunder" | "frost" | "shadow" | "fire" | "light";

interface Ball {
  mesh: TransformNode;
  trail: ParticleSystem;
  velocity: Vector3;
  life: number;
  live: boolean;
  damage: number;
  kind: "fire" | "light";
}
/** One dab of the holy brush on the ground. */
interface Dab {
  mesh: Mesh;
  life: number;
  live: boolean;
  at: Vector3;
  /** The beam's blow when it was painted (what its burn at enemies is a share of). */
  damage: number;
}
/** One shape of reach-indicator on the ground (a cone, a strip, a ring), flashed and faded. */
interface Marker {
  mesh: Mesh;
  material: StandardMaterial;
  alpha: number;
  /** How bright a flash starts, and whether it's held (the frost spray's) rather than fading. */
  held: boolean;
}

export class StaffSpells {
  private root: TransformNode;
  private dot: DynamicTexture;
  // thunder
  private zapTimer = 0;
  /** The Ghost Train's shock waves: faint arcs running out to the end of its cone. */
  private waves: { mesh: Mesh; material: StandardMaterial; life: number; hits: { enemy: Combatant; at: number }[]; damage: number; from: Vector3; along: Vector3 }[] = [];
  private waveTimer = 0;
  /** Each marker's own flat layout (x, z per vertex), draped over the ground wherever it's put down. */
  private flat = new Map<Mesh, Float32Array>();
  // frost
  private mist: ParticleSystem;
  private frostHaze: ParticleSystem;
  private paintWisps!: ParticleSystem;
  private frostFog: ParticleSystem;
  /** The frost spray's aim this frame: from the crown, flat along the aim (where its fog is born — see frostFog). */
  private sprayAim = { from: new Vector3(), dir: new Vector3(0, 0, 1) };
  /** How far up (or down) the spray's aimed — its mist fanned out flat along it (see the mist's startDirectionFunction). */
  private sprayAimUp = 0;
  private crystals: ParticleSystem;
  private sprayEmitter = new Vector3();
  private sprayTimer = 0;
  private chilled = new Map<Combatant, { until: number; next: number; bite: number }>();
  private shadowMist: ParticleSystem;
  private shadowWisps: ParticleSystem;
  // the reach indicators: cones (thunder, frost, shadow — each its own size), and a strip with a ring at its end (the balls)
  private cones: Record<"thunder" | "frost" | "shadow", Marker>;
  private strip: Marker;
  private ring: Marker;
  // fire & light
  private balls: Ball[] = [];
  /** The balls' bursts, erupting from the ground where they land (shared with the weapons' — see ElementBursts). */
  private bursts: ElementBursts;
  private fireTimer = 0;
  private charge = 0;
  private dabs: Dab[] = [];
  private paintMotes: ParticleSystem;
  /** The holy beam this frame (null: off) — drawn by the staff's StaffBeam (see PlayerController). */
  holyBeam: { from: Vector3; to: Vector3; power: number; hit: boolean } | null = null;
  private beamTime = 0;
  private lastDab: Vector3 | null = null;
  private sinceDab = 0;
  private paintTick = 0;
  private chargeGlow: Mesh;
  private clock = 0;

  constructor(private host: SpellHost) {
    const scene = host.scene;
    this.root = new TransformNode("staff-spells", scene);
    this.dot = softDot(scene);


    // The frost spray: a mist out to the cone's full width (growing as it goes), a slower freezing haze hanging in it after, and tiny
    // splinters of ice flung through it, falling as they go.
    const ice = IceFx.of(scene);
    this.mist = particles(scene, "frost-mist", 320, ice.cloud, this.sprayEmitter);
    this.mist.minSize = 0.4;
    this.mist.maxSize = 1.1;
    this.mist.minLifeTime = 0.35;
    this.mist.maxLifeTime = 0.55;
    this.mist.minEmitPower = 16.5; // (close to its max: the front an even arc)
    this.mist.maxEmitPower = 19.5;
    this.mist.color1 = new Color4(0.8, 0.9, 1, 0.34);
    this.mist.color2 = new Color4(0.5, 0.7, 1, 0.26);
    this.mist.colorDead = new Color4(0.8, 0.95, 1, 0);
    this.mist.addSizeGradient(0, 0.4);
    this.mist.addSizeGradient(1, 3.2);
    // (Fanned out across the whole cone — most of it toward its two sides, so its shape reads plainly (the user, 2026-11-28) — every puff
    // at much the same pace, so together they reach a rounded front at its end, not a jet down the middle.)
    this.mist.startDirectionFunction = (_m, dir) => {
      const a = this.sprayAim.dir;
      const t = Math.random() < 0.5 ? (Math.random() < 0.5 ? -1 : 1) * (0.7 + 0.3 * Math.random()) : Math.random() * 2 - 1;
      const ang = t * SPRAY_CONE;
      const c = Math.cos(ang);
      const sn = Math.sin(ang);
      const aimUp = this.sprayAimUp;
      dir.set(a.x * c + a.z * sn, aimUp + (Math.random() - 0.5) * 0.12, -a.x * sn + a.z * c);
    };
    this.frostHaze = particles(scene, "frost-haze", 160, ice.cloud, this.sprayEmitter);
    this.frostHaze.minSize = 1.2;
    this.frostHaze.maxSize = 2.2;
    this.frostHaze.minLifeTime = 0.9;
    this.frostHaze.maxLifeTime = 1.4;
    this.frostHaze.minEmitPower = 9;
    this.frostHaze.maxEmitPower = 13;
    this.frostHaze.addVelocityGradient(0, 1);
    this.frostHaze.addVelocityGradient(1, 0.1);
    this.frostHaze.addSizeGradient(0, 0.5);
    this.frostHaze.addSizeGradient(1, 2.6);
    this.frostHaze.minAngularSpeed = -0.6;
    this.frostHaze.maxAngularSpeed = 0.6;
    this.frostHaze.color1 = new Color4(0.8, 0.94, 1, 0.13);
    this.frostHaze.color2 = new Color4(0.6, 0.82, 1, 0.09);
    this.frostHaze.colorDead = new Color4(0.85, 0.95, 1, 0);
    // A dense freezing fog through the whole cone at once — born anywhere in it, out to its edges and its end (see sprayAim): the
    // ground it covers an icy haze, not just a jet off the crown.
    this.frostFog = particles(scene, "frost-fog", 220, ice.cloud, this.sprayEmitter);
    this.frostFog.startPositionFunction = (_m, position) => {
      // (Its shape plain to see — the user, 2026-11-28: thickest along its two sides and round its far end, which is rounded, an arc
      // at its full reach — the rest filling it more thinly.)
      const a = this.sprayAim;
      const roll = Math.random();
      let t: number; // across it, -1 … 1 of its half-angle
      let d: number; // out from the crown (m)
      if (roll < 0.36) {
        t = (Math.random() < 0.5 ? -1 : 1) * (0.78 + 0.22 * Math.random());
        d = 1 + Math.random() * (SPRAY_RANGE - 1);
      } else if (roll < 0.6) {
        t = Math.random() * 2 - 1;
        d = SPRAY_RANGE * (0.86 + 0.14 * Math.random());
      } else {
        t = Math.random() * 2 - 1;
        d = 1 + Math.sqrt(Math.random()) * (SPRAY_RANGE - 1);
      }
      const ang = t * SPRAY_CONE;
      const c = Math.cos(ang);
      const sn = Math.sin(ang);
      position.set(a.from.x + (a.dir.x * c + a.dir.z * sn) * d, 0, a.from.z + (-a.dir.x * sn + a.dir.z * c) * d);
      position.y = sampleGroundHeight(position.x, position.z) + 0.3 + Math.random() * 1.6;
    };
    this.frostFog.minSize = 1; // (smaller than 1.4–2.8: its edges crisper)
    this.frostFog.maxSize = 2.1;
    this.frostFog.minLifeTime = 0.45;
    this.frostFog.maxLifeTime = 0.8;
    this.frostFog.minEmitPower = 1.5;
    this.frostFog.maxEmitPower = 3.5;
    this.frostFog.addSizeGradient(0, 0.5);
    this.frostFog.addSizeGradient(1, 1.3);
    this.frostFog.minAngularSpeed = -0.8;
    this.frostFog.maxAngularSpeed = 0.8;
    this.frostFog.color1 = new Color4(0.82, 0.95, 1, 0.2);
    this.frostFog.color2 = new Color4(0.62, 0.85, 1, 0.15);
    this.frostFog.colorDead = new Color4(0.85, 0.96, 1, 0);
    this.crystals = particles(scene, "frost-crystals", 160, this.dot, this.sprayEmitter);
    this.crystals.billboardMode = ParticleSystem.BILLBOARDMODE_STRETCHED; // (splinters: drawn along the way they fly)
    this.crystals.minSize = 0.05;
    this.crystals.maxSize = 0.11;
    this.crystals.minScaleX = 0.5;
    this.crystals.maxScaleX = 0.7;
    this.crystals.minScaleY = 2.5;
    this.crystals.maxScaleY = 4.5;
    this.crystals.minLifeTime = 0.35;
    this.crystals.maxLifeTime = 0.6;
    this.crystals.minEmitPower = 15;
    this.crystals.maxEmitPower = 22;
    this.crystals.gravity = new Vector3(0, -9, 0);
    this.crystals.color1 = new Color4(1, 1, 1, 1);
    this.crystals.color2 = new Color4(0.7, 0.84, 1, 0.9);
    this.crystals.colorDead = new Color4(0.6, 0.8, 1, 0);

    this.shadowMist = particles(scene, "shadow-mist", 260, this.dot, this.sprayEmitter);
    this.shadowMist.minSize = 0.35;
    this.shadowMist.maxSize = 0.9;
    this.shadowMist.minLifeTime = 0.28;
    this.shadowMist.maxLifeTime = 0.42;
    this.shadowMist.minEmitPower = 12;
    this.shadowMist.maxEmitPower = 17;
    this.shadowMist.color1 = new Color4(0.62, 0.25, 0.95, 0.35);
    this.shadowMist.color2 = new Color4(0.35, 0.08, 0.6, 0.28);
    this.shadowMist.colorDead = new Color4(0.15, 0.02, 0.25, 0);
    this.shadowMist.addSizeGradient(0, 0.5);
    this.shadowMist.addSizeGradient(1, 1.8);
    this.shadowWisps = particles(scene, "shadow-wisps", 120, this.dot, this.sprayEmitter);
    this.shadowWisps.minSize = 0.05;
    this.shadowWisps.maxSize = 0.13;
    this.shadowWisps.minLifeTime = 0.3;
    this.shadowWisps.maxLifeTime = 0.5;
    this.shadowWisps.minEmitPower = 13;
    this.shadowWisps.maxEmitPower = 18;
    this.shadowWisps.color1 = new Color4(0.9, 0.7, 1, 0.9);
    this.shadowWisps.color2 = new Color4(0.7, 0.35, 1, 0.8);
    this.shadowWisps.colorDead = new Color4(0.4, 0.1, 0.6, 0);

    const coneMarker = (name: string, range: number, half: number, colour: Color3) => this.marker(this.groundMesh(`${name}-reach`, "fan", range, half), colour, "fan");
    this.cones = {
      thunder: coneMarker("thunder", ZAP_RANGE, ZAP_CONE, new Color3(0.55, 0.78, 1)),
      frost: coneMarker("frost", SPRAY_RANGE, SPRAY_CONE, new Color3(0.6, 0.9, 1)),
      shadow: coneMarker("shadow", SHADOW_RANGE, SHADOW_CONE, new Color3(0.72, 0.4, 1)),
    };
    this.strip = this.marker(this.groundMesh("ball-reach", "strip", 1, 0), new Color3(1, 0.7, 0.4), "strip");
    this.ring = this.marker(this.groundMesh("ball-reach-ring", "ring", 1, Math.PI), new Color3(1, 0.6, 0.3), "ring");
    // The Ghost Train's waves: hypnotic rings standing across its cone (facing back at the caster — and the camera behind him), sent
    // rolling out along it, each as wide as the cone where it's got to — growing the further out it goes.
    const waveTexture = hypnoRingTexture(scene);
    for (let i = 0; i < 3; i++) {
      const mesh = MeshBuilder.CreatePlane(`shadow-wave-${i}`, { size: 2 }, scene);
      const material = glowMaterial(scene, `shadow-wave-mat-${i}`, new Color3(0.85, 0.5, 1), 0);
      material.opacityTexture = waveTexture;
      mesh.alwaysSelectAsActiveMesh = true;
      material.backFaceCulling = false;
      mesh.material = material;
      mesh.isPickable = false;
      mesh.parent = this.root;
      mesh.setEnabled(false);
      this.waves.push({ mesh, material, life: 0, hits: [], damage: 0, from: new Vector3(), along: new Vector3(0, 0, 1) });
    }

    const lava = lavaMaterial(scene);
    const holy = glowMaterial(scene, "holy-orb", new Color3(0.55, 1, 0.55), 1);
    for (let i = 0; i < BALL_POOL; i++) {
      const kind: "fire" | "light" = "fire";
      const node = new TransformNode(`${kind}-ball-${i}`, scene);
      node.parent = this.root;
      const core = MeshBuilder.CreateSphere(`${kind}-ball-core-${i}`, { diameter: (kind === "fire" ? FIREBALL_RADIUS : ORB_RADIUS) * 2, segments: 10 }, scene);
      core.material = kind === "fire" ? lava : holy;
      core.parent = node;
      core.isPickable = false;
      const halo = MeshBuilder.CreatePlane(`${kind}-ball-halo-${i}`, { size: kind === "fire" ? 0.95 : 1.1 }, scene);
      halo.billboardMode = Mesh.BILLBOARDMODE_ALL;
      halo.material = glowMaterial(scene, `${kind}-halo`, kind === "fire" ? new Color3(1, 0.42, 0.08) : new Color3(0.5, 1, 0.55), 0.55, this.dot);
      halo.parent = node;
      halo.isPickable = false;
      const trail = particles(scene, `${kind}-trail-${i}`, 60, this.dot, core);
      FireFx.of(scene).flame(trail, 0.4, 0.75); // (the ball drags its fire behind it)
      trail.minLifeTime = 0.2;
      trail.maxLifeTime = 0.45;
      trail.minEmitPower = 0.1;
      trail.maxEmitPower = 0.5;
      trail.emitRate = 0;
      node.setEnabled(false);
      this.balls.push({ mesh: node, trail, velocity: new Vector3(), life: 0, live: false, damage: 0, kind });
    }
    this.bursts = new ElementBursts(scene);
    // The holy brush's dabs: soft green blots laid over the ground's shape, one material for all (each fades by its own visibility).
    const paint = new StandardMaterial("holy-paint-mat", scene);
    paint.diffuseColor = Color3.Black();
    paint.specularColor = Color3.Black();
    this.paintTexture = holyPaintTexture(scene);
    paint.emissiveTexture = this.paintTexture;
    paint.opacityTexture = this.paintTexture;
    paint.disableLighting = true;
    paint.backFaceCulling = false;
    paint.zOffset = -2;
    for (let i = 0; i < PAINT_POOL; i++) {
      const mesh = this.groundMesh(`holy-paint-${i}`, "ring", PAINT_RADIUS, Math.PI);
      mesh.material = paint;
      mesh.isPickable = false;
      mesh.parent = this.root;
      mesh.setEnabled(false);
      this.dabs.push({ mesh, life: 0, live: false, at: new Vector3(), damage: 0 });
    }
    // Motes of light rising off the painted ground, from a dab picked at random each time.
    this.paintMotes = particles(scene, "holy-paint-motes", 160, this.dot, new Vector3());
    this.paintMotes.minSize = 0.07;
    this.paintMotes.maxSize = 0.17;
    this.paintMotes.minLifeTime = 1.1;
    this.paintMotes.maxLifeTime = 2;
    this.paintMotes.direction1 = new Vector3(-0.05, 1, -0.05);
    this.paintMotes.direction2 = new Vector3(0.05, 1, 0.05);
    this.paintMotes.minEmitPower = 0.8;
    this.paintMotes.maxEmitPower = 1.8;
    this.paintMotes.color1 = new Color4(0.55, 1, 0.55, 0.7);
    this.paintMotes.color2 = new Color4(0.9, 1, 0.7, 0.5);
    this.paintMotes.colorDead = new Color4(0.4, 1, 0.5, 0);
    this.paintMotes.startPositionFunction = (_m, pos) => {
      const live = this.dabs.filter((d) => d.live);
      const d = live[Math.floor(Math.random() * live.length)];
      if (!d) return pos.set(0, -1000, 0);
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * PAINT_RADIUS * 0.85;
      pos.set(d.at.x + Math.cos(a) * r, d.at.y + 0.1, d.at.z + Math.sin(a) * r);
    };
    this.paintMotes.emitRate = 0;
    // Soft wisps of its light, curling up low off the circles (and no higher than a man).
    this.paintWisps = particles(scene, "holy-paint-wisps", 60, this.dot, new Vector3());
    this.paintWisps.minSize = 0.5;
    this.paintWisps.maxSize = 1.1;
    this.paintWisps.minScaleX = 1.3;
    this.paintWisps.maxScaleX = 2;
    this.paintWisps.minScaleY = 0.28;
    this.paintWisps.maxScaleY = 0.42;
    this.paintWisps.minLifeTime = 0.8;
    this.paintWisps.maxLifeTime = 1.3;
    this.paintWisps.direction1 = new Vector3(-0.3, 1, -0.3);
    this.paintWisps.direction2 = new Vector3(0.3, 1, 0.3);
    this.paintWisps.minEmitPower = 0.5;
    this.paintWisps.maxEmitPower = 1;
    this.paintWisps.minAngularSpeed = -1;
    this.paintWisps.maxAngularSpeed = 1;
    this.paintWisps.color1 = new Color4(0.4, 1, 0.5, 0.16);
    this.paintWisps.color2 = new Color4(0.55, 1, 0.6, 0.1);
    this.paintWisps.colorDead = new Color4(0.3, 1, 0.45, 0);
    this.paintWisps.startPositionFunction = this.paintMotes.startPositionFunction;
    this.chargeGlow = MeshBuilder.CreatePlane("holy-charge", { size: 1 }, scene);
    this.chargeGlow.billboardMode = Mesh.BILLBOARDMODE_ALL;
    this.chargeGlow.material = glowMaterial(scene, "holy-charge-mat", new Color3(0.55, 1, 0.55), 0.8, this.dot);
    this.chargeGlow.isPickable = false;
    this.chargeGlow.parent = this.root;
    this.chargeGlow.setEnabled(false);
  }

  /** One frame of the staff in hand (`element` its kind): casts while `input.firing`, and runs on whatever's already loosed. What it cost (energy). */
  update(dt: number, element: SpellElement | null, input: CastInput | null): number {
    this.clock += dt;
    let cost = 0;
    const firing = !!input?.firing;
    if (element === "thunder") cost += this.updateThunder(dt, firing ? input : null);
    else this.zapTimer = 0;
    cost += this.updateSpray(dt, "frost", element === "frost" && firing ? input : null);
    cost += this.updateSpray(dt, "shadow", element === "shadow" && firing ? input : null);
    if (element === "fire" && firing && input) {
      this.fireTimer -= dt;
      if (this.fireTimer <= 0) {
        this.fireTimer = FIREBALL_INTERVAL;
        this.loose("fire", input, input.baseDamage * input.dps * 0.7);
        cost += SPELL_COST.fireball;
      }
    } else this.fireTimer = Math.min(this.fireTimer, 0.08);
    this.holyBeam = null;
    if (element === "light" && firing && input) {
      if (this.charge < CHARGE_SECONDS) {
        // A moment gathering at the crown, then the beam.
        this.charge += dt;
        const k = Math.min(1, this.charge / CHARGE_SECONDS);
        this.chargeGlow.setEnabled(true);
        this.chargeGlow.position.copyFrom(input.crown);
        this.chargeGlow.scaling.setAll(0.25 + k * 0.6 + Math.sin(this.clock * 30) * 0.04);
      } else {
        this.chargeGlow.setEnabled(false);
        this.beamTime += dt;
        cost += SPELL_COST.holy * dt;
        this.paintWith(input, input.baseDamage * input.dps * 0.9, dt);
      }
    } else {
      this.charge = 0;
      this.beamTime = 0;
      this.lastDab = null;
      this.chargeGlow.setEnabled(false);
    }
    this.updateBalls(dt);
    this.bursts.update(dt);
    this.updatePaint(dt);
    this.updateChill();
    this.updateMarkers(dt);
    this.updateWaves(dt);
    return cost;
  }

  /** One of the Ghost Train's shock waves, sent running out from the crown along its cone — striking each foe in it as it reaches them. */
  private sendWave(input: CastInput, damage: number) {
    const w = this.waves.find((x) => x.life <= 0) ?? this.waves[0];
    this.settleWave(w);
    w.life = WAVE_LIFE;
    w.damage = damage;
    w.hits = this.inCone(input, SHADOW_RANGE, SHADOW_CONE).map(({ enemy }) => ({ enemy, at: Vector3.Distance(chest(enemy), input.crown) / SHADOW_RANGE }));
    w.from.copyFrom(input.crown);
    w.along.copyFrom(input.aimDirection);
    const yaw = Math.atan2(input.aimDirection.x, input.aimDirection.z);
    const pitch = Math.asin(Math.max(-1, Math.min(1, input.aimDirection.y)));
    w.mesh.rotation.set(-pitch, yaw, Math.random() * Math.PI * 2);
    w.mesh.setEnabled(true);
  }

  private updateWaves(dt: number) {
    for (const w of this.waves) {
      if (w.life <= 0) continue;
      w.life -= dt;
      const t = 1 - Math.max(0, w.life) / WAVE_LIFE;
      // Out along the aim, as wide as the cone is there, turning slowly as it goes.
      const d = 0.4 + t * SHADOW_RANGE;
      w.mesh.position.copyFrom(w.from).addInPlace(w.along.scale(d));
      w.mesh.scaling.setAll(Math.max(0.25, d * Math.tan(SHADOW_CONE)));
      w.mesh.rotation.z += dt * 2.5;
      w.material.alpha = Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.95));
      // Those it's reached, struck.
      w.hits = w.hits.filter((h) => {
        if (h.at > t) return true;
        this.strikeShadow(h.enemy, w.damage);
        return false;
      });
      if (w.life <= 0) {
        this.settleWave(w);
        w.mesh.setEnabled(false);
      }
    }
  }

  /** Whoever a wave hadn't reached yet when it ended (or was sent again) is struck now — a wave's blow is never lost. */
  private settleWave(w: { hits: { enemy: Combatant }[]; damage: number }) {
    for (const h of w.hits) this.strikeShadow(h.enemy, w.damage);
    w.hits = [];
  }

  private strikeShadow(enemy: Combatant, damage: number) {
    if (enemy.isDead()) return;
    const dealt = this.host.hit(enemy, damage);
    if (dealt > 0) this.host.heal(Math.max(1, Math.round(dealt * SHADOW_HEAL)));
  }

  // ---------- Thunder ----------

  private updateThunder(dt: number, input: CastInput | null): number {
    if (!input) return 0;
    this.zapTimer -= dt;
    if (this.zapTimer > 0) return SPELL_COST.thunder * dt;
    this.zapTimer = ZAP_INTERVAL * (0.75 + Math.random() * 0.5);
    const damage = input.baseDamage * input.dps * ZAP_INTERVAL;
    // Everyone in its cone is struck — and what's seen is just one or two bolts, flickering from the crown out through the cone: to
    // whoever's struck, or off into it where nobody is (as far as its reach, or the wall that stops them).
    this.flash(this.cones.thunder, input, 0.32);
    const struck = this.inCone(input, ZAP_RANGE, ZAP_CONE).map(({ enemy }) => enemy);
    for (const e of struck) this.host.hit(e, damage);
    // Every one it strikes has the current run through its body: little arcs crackling over it, and its body flickering blue.
    struck.forEach((e, i) => {
      e.electrify?.(0.35);
      if (i < 3) BoltFx.of(this.host.scene).crackle(e.getPosition(), size(e));
    });
    const bolts = Math.random() < 0.55 ? 2 : 1;
    const targets = [...struck].sort(() => Math.random() - 0.5);
    for (let k = 0; k < bolts; k++) {
      let end: Vector3;
      if (targets[k]) end = chest(targets[k]);
      else {
        const d = turned(input.aimDirection, (Math.random() * 2 - 1) * ZAP_CONE * 0.85, (Math.random() * 2 - 1) * ZAP_CONE * 0.35);
        end = input.crown.add(d.scale(this.host.worldHit(input.crown, d, ZAP_RANGE) ?? ZAP_RANGE * (0.7 + Math.random() * 0.3)));
      }
      const fx = BoltFx.of(this.host.scene);
      fx.strike(input.crown, end, { width: k === 0 ? 0.62 : 0.36, life: 0.2, grow: 0.045, forks: k === 0 ? 4 : 2 });
      fx.star(end, targets[k] ? 1.3 : 0.8, targets[k] ? 7 : 4, "blue", 1.1, 0.18);
      fx.sparks(targets[k] ? 9 : 4, end, 4);
      if (k > 0) continue;
      fx.flash(end, 1.6);
      // (And run to the ground under it, crackling over it.)
      const ground = new Vector3(end.x, sampleGroundHeight(end.x, end.z, end.y), end.z);
      if (end.y - ground.y < 3 && Math.random() < 0.5) {
        fx.strike(end, ground, { width: 0.3, life: 0.22, grow: 0.05, forks: 1 });
        fx.crawl(ground, 1.6, 3, 0.35);
      }
    }
    BoltFx.of(this.host.scene).flash(input.crown, 1);
    // From each it struck, a shock through whoever's round it — a little crackle of lightning running to each.
    let arcs = 0;
    const shocked = new Set<Combatant>(struck);
    for (const from of struck) {
      const fp = from.getPosition();
      for (const e of this.host.enemies()) {
        if (shocked.has(e) || e.isDead()) continue;
        const ep = e.getPosition();
        if (Math.hypot(ep.x - fp.x, ep.z - fp.z) > SHOCK_RADIUS + (size(from) - 1) * 0.42) continue;
        shocked.add(e);
        this.host.hit(e, damage * SHOCK_SHARE);
        e.slow?.(0.6, 0.3);
        if (arcs++ < SHOCK_ARCS) BoltFx.of(this.host.scene).strike(chest(from), chest(e), { width: 0.3, life: 0.2, forks: 1 });
      }
    }
    return SPELL_COST.thunder * dt;
  }

  // ---------- Frost and shadow: sprays into a cone ----------

  private iceNext = 0;
  /** Where the spray passes over the ground it freezes: crystals bursting up here and there, leaning away from him, glitter hanging over them. */
  private iceUnderSpray(dt: number, input: CastInput) {
    this.iceNext -= dt;
    if (this.iceNext > 0) return;
    this.iceNext = 0.08;
    const ice = IceFx.of(this.host.scene);
    const { dir, from } = this.sprayAim;
    const yaw = Math.atan2(dir.x, dir.z) + (Math.random() * 2 - 1) * SPRAY_CONE * 0.9;
    const d = 2 + Math.sqrt(Math.random()) * (SPRAY_RANGE - 2.5);
    const spot = new Vector3(from.x + Math.sin(yaw) * d, 0, from.z + Math.cos(yaw) * d);
    spot.y = sampleGroundHeight(spot.x, spot.z, input.crown.y - 1.5);
    // (Only where the spray reaches: aimed up over the ground, nothing's frozen on it.)
    if (input.crown.y + this.sprayAimUp * d - spot.y > 3.2) return;
    const h = 0.7 + Math.random() * 1.1;
    ice.grow(spot.x, spot.z, h * 0.38, h, yaw, 0.35 + Math.random() * 0.4, 1 + Math.random() * 0.5, 0, spot.y);
    ice.glitter(5, IceFx.around(spot, 1, 1.4), 1.4);
  }

  private updateSpray(dt: number, kind: "frost" | "shadow", input: CastInput | null): number {
    const [mist, specks] = kind === "frost" ? [this.mist, this.crystals] : [this.shadowMist, this.shadowWisps];
    const [range, cone] = kind === "frost" ? [SPRAY_RANGE, SPRAY_CONE] : [SHADOW_RANGE, SHADOW_CONE];
    if (!input) {
      mist.emitRate = 0;
      specks.emitRate = 0;
      if (kind === "frost") {
        this.frostHaze.emitRate = 0;
        this.frostFog.emitRate = 0;
        this.sprayTimer = 0;
        this.cones.frost.held = false;
      } else this.waveTimer = 0;
      return 0;
    }
    this.sprayEmitter.copyFrom(input.crown);
    const d = input.aimDirection;
    const frost = kind === "frost";
    for (const ps of frost ? [mist, specks, this.frostHaze] : [mist, specks]) {
      // (The frost's mist and haze out to the cone's full width, its splinters most of it; the shadow's a little inside its own.)
      const spread = frost ? Math.tan(cone) * (ps === specks ? 1 : 1.2) : cone * (ps === mist ? 0.75 : 0.55);
      ps.direction1.copyFrom(jitterBound(d, -spread));
      ps.direction2.copyFrom(jitterBound(d, spread));
      // Shorter-lived for the shorter shadow cone, so the spray ends where its reach does.
      if (!ps.isStarted()) ps.start();
    }
    mist.emitRate = frost ? 260 : 220;
    specks.emitRate = frost ? 130 : 90;
    if (frost) {
      this.frostHaze.emitRate = 70;
      this.frostFog.emitRate = 230;
      this.sprayAim.from.copyFrom(input.crown);
      this.sprayAim.dir.set(d.x, 0, d.z).normalize();
      this.sprayAimUp = d.y / Math.max(0.2, Math.hypot(d.x, d.z));
      this.frostFog.direction1.copyFrom(this.sprayAim.dir.add(new Vector3(-0.4, 0.05, -0.4)));
      this.frostFog.direction2.copyFrom(this.sprayAim.dir.add(new Vector3(0.4, 0.35, 0.4)));
      if (!this.frostFog.isStarted()) this.frostFog.start();
      this.iceUnderSpray(dt, input);
    }
    // The frost spray's reach stays shown while it sprays; the shadow's flashes with each pulse.
    if (kind === "frost") {
      this.cones.frost.held = true;
      this.place(this.cones.frost, input);
    }
    // The Ghost Train's blows: a shock wave a second (the first as it starts) — the spray between only holds them slowed.
    if (kind === "shadow") {
      this.waveTimer -= dt;
      if (this.waveTimer <= 0) {
        this.waveTimer = WAVE_INTERVAL;
        this.flash(this.cones.shadow, input, 0.3);
        this.sendWave(input, input.baseDamage * input.dps * WAVE_INTERVAL);
      }
    }
    this.sprayTimer -= dt;
    if (this.sprayTimer <= 0) {
      this.sprayTimer = SPRAY_TICK;
      const damage = input.baseDamage * input.dps * SPRAY_TICK;
      for (const { enemy } of this.inCone(input, range, cone)) {
        if (kind === "frost") {
          this.host.hit(enemy, damage);
          enemy.slow?.(0.25, CHILL_SECONDS);
          this.chilled.set(enemy, { until: this.clock + CHILL_SECONDS, next: this.clock + CHILL_TICK, bite: damage * 0.5 });
        } else enemy.slow?.(SHADOW_SLOW, SPRAY_TICK + 0.25); // (held: renewed every tick it's in the cone)
      }
    }
    return (kind === "frost" ? SPELL_COST.frost : SPELL_COST.shadow) * dt;
  }

  /** The chill biting on after the spray's let go of them. */
  private updateChill() {
    for (const [enemy, c] of this.chilled) {
      if (enemy.isDead() || this.clock > c.until) {
        this.chilled.delete(enemy);
        continue;
      }
      if (this.clock >= c.next) {
        c.next = this.clock + CHILL_TICK;
        this.host.hit(enemy, c.bite);
      }
    }
  }

  // ---------- Fire and light: balls loosed at the crosshair ----------

  private loose(kind: "fire" | "light", input: CastInput, damage: number) {
    const ball = this.balls.find((b) => b.kind === kind && !b.live);
    if (!ball) return;
    // Aimed at what's under the crosshair — the first body on its line, else where it meets the world or the ground (or as far as it
    // goes) — from the crown, straight at it.
    const target = this.aimPoint(input, 55);
    this.flashBall(input.crown, target, kind === "fire" ? BLAST_RADIUS : ORB_BLAST_RADIUS, kind);
    const speed = kind === "fire" ? FIREBALL_SPEED : ORB_SPEED;
    const to = target.subtract(input.crown);
    const time = Math.max(0.05, to.length() / speed);
    ball.velocity.copyFrom(to.scale(1 / time));
    ball.mesh.position.copyFrom(input.crown);
    ball.life = kind === "fire" ? FIREBALL_LIFE : ORB_LIFE;
    ball.live = true;
    ball.damage = damage;
    ball.mesh.setEnabled(true);
    ball.trail.emitRate = kind === "fire" ? 70 : 45;
    if (!ball.trail.isStarted()) ball.trail.start();
  }

  private updateBalls(dt: number) {
    for (const ball of this.balls) {
      if (!ball.live) continue;
      ball.life -= dt;
      const from = ball.mesh.position.clone();
      const step = ball.velocity.scale(dt);
      const len = step.length();
      const dir = len > 1e-5 ? step.scale(1 / len) : Vector3.Up();
      const radius = ball.kind === "fire" ? FIREBALL_RADIUS : ORB_RADIUS;
      // What it meets this frame: an enemy's body, anything solid, or the ground.
      let stop: number | null = null;
      for (const e of this.host.enemies()) {
        if (e.isDead()) continue;
        const c = chest(e, from, dir);
        const along = Vector3.Dot(c.subtract(from), dir);
        if (along < -radius || along > len + radius) continue;
        const miss = from.add(dir.scale(Math.max(0, along))).subtract(c);
        if (Math.hypot(miss.x, miss.z) < 0.5 * size(e) + radius && Math.abs(miss.y) < 0.95 * size(e)) stop = Math.min(stop ?? Infinity, Math.max(0, along));
      }
      const wall = this.host.worldHit(from, dir, len + radius);
      if (wall !== null) stop = Math.min(stop ?? Infinity, Math.max(0, wall - radius));
      const next = from.add(dir.scale(stop ?? len));
      const ground = sampleGroundHeight(next.x, next.z);
      if (stop === null && next.y - radius <= ground) {
        stop = len;
        next.y = ground + radius * 0.5;
      }
      ball.mesh.position.copyFrom(next);
      ball.mesh.rotation.y += dt * 4;
      if (stop !== null || ball.life <= 0) this.burst(ball, next);
    }
  }

  /** A ball's end: the fireball's blast, the holy orb's burst and its circle. */
  private burst(ball: Ball, at: Vector3) {
    ball.live = false;
    ball.mesh.setEnabled(false);
    ball.trail.emitRate = 0;
    const radius = ball.kind === "fire" ? BLAST_RADIUS : ORB_BLAST_RADIUS;
    for (const e of this.host.enemies()) {
      if (e.isDead()) continue;
      const p = bodyAt(e, at);
      const d = Math.hypot(p.x - at.x, p.z - at.z);
      if (d > radius + (size(e) - 1) * 0.42 || Math.abs(p.y + BODY_HEIGHT * size(e) - at.y) > radius + size(e)) continue;
      // Full in the middle, half at the edge.
      this.host.hit(e, ball.damage * (1 - 0.5 * (d / radius)));
      if (ball.kind === "fire") {
        e.burn?.(BURN_SECONDS);
        const bite = ball.damage * 0.12;
        for (let k = 1; k <= BURN_SECONDS; k++) setTimeout(() => !e.isDead() && this.host.hit(e, bite), k * 1000);
      }
    }
    this.blast(at, radius, ball.kind);
  }

  private blast(at: Vector3, radius: number, kind: "fire" | "light") {
    // (The fire one a good deal bigger than its reach: a splash.)
    this.bursts.play(kind === "fire" ? "fire" : "holy", at, kind === "fire" ? radius * 1.15 : radius, kind === "fire");
  }

  /** The holy beam held: from the crown to under the crosshair — and where it meets the ground, the ground painted. */
  private paintWith(input: CastInput, damage: number, dt: number) {
    const to = this.aimPoint(input, HOLY_RANGE);
    const ground = sampleGroundHeight(to.x, to.z);
    const onGround = to.y - ground < (this.aimedAtBody ? 8 : 2.6); // (a body that tall — the wyvern's: the circle's drawn on the ground under it)
    this.holyBeam = { from: input.crown.clone(), to, power: Math.min(1, 0.45 + this.beamTime * 0.6), hit: onGround || Vector3.Distance(input.crown, to) < HOLY_RANGE - 0.5 };
    if (!onGround) return;
    this.sinceDab += dt;
    const here = new Vector3(to.x, ground, to.z);
    // (Still on the last circle: that one kept burning — another is drawn only once the beam's passed beyond it.)
    if (this.lastDab && Vector3.Distance(this.lastDab, here) < PAINT_SPACING) {
      if (this.sinceDab >= PAINT_EVERY && this.lastDabbed?.live) {
        this.sinceDab = 0;
        this.lastDabbed.life = PAINT_SECONDS;
        this.lastDabbed.damage = damage;
      }
      return;
    }
    this.sinceDab = 0;
    this.lastDab = here;
    const d = this.dabs.find((x) => !x.live) ?? this.dabs.reduce((a, b) => (a.life < b.life ? a : b));
    d.live = true;
    d.life = PAINT_SECONDS;
    d.damage = damage;
    d.at.copyFrom(here);
    this.lastDabbed = d;
    this.drape(d.mesh, here.x, here.z, 0, 1, 1);
    d.mesh.visibility = 0;
    d.mesh.setEnabled(true);
  }

  private healOwed = 0;
  private lastDabbed: Dab | null = null;
  private paintTexture!: DynamicTexture;
  private updatePaint(dt: number) {
    this.paintTexture.wAng += dt * 0.28; // (its circles turn, slowly)
    const me = this.host.playerPosition();
    let inside = false;
    let live = 0;
    const on = (p: Vector3, d: Dab) => Math.hypot(p.x - d.at.x, p.z - d.at.z) < PAINT_RADIUS * 0.92 && Math.abs(p.y - d.at.y) < 3;
    for (const d of this.dabs) {
      if (!d.live) continue;
      d.life -= dt;
      if (d.life <= 0) {
        d.live = false;
        d.mesh.setEnabled(false);
        continue;
      }
      live++;
      const age = PAINT_SECONDS - d.life;
      // Brushed on in a blink, glowing softly, fading over its last two seconds.
      d.mesh.visibility = Math.min(1, age / 0.15) * Math.min(1, d.life / 2) * (0.85 + Math.sin(age * 2.4 + d.at.x) * 0.08);
      if (!inside && on(me, d)) inside = true;
    }
    this.paintMotes.emitRate = Math.min(90, live * 9);
    this.paintWisps.emitRate = Math.min(26, live * 3);
    if (live > 0 && !this.paintWisps.isStarted()) this.paintWisps.start();
    if (live > 0 && !this.paintMotes.isStarted()) this.paintMotes.start();
    // Its light burns at any enemy on it (once a tick, however many dabs it stands on) and slows them a little.
    this.paintTick -= dt;
    if (this.paintTick <= 0 && live > 0) {
      this.paintTick = PAINT_TICK;
      for (const e of this.host.enemies()) {
        if (e.isDead()) continue;
        const d = this.dabs.find((x) => x.live && on(bodyAt(e, x.at), x));
        if (!d) continue;
        this.host.hit(e, d.damage * PAINT_BURN);
        e.slow?.(PAINT_SLOW, PAINT_TICK + 0.2);
      }
    }
    this.host.blessed(inside);
    if (!inside) return;
    this.healOwed += this.host.maxHealth() * PAINT_HEAL * dt;
    if (this.healOwed >= 1) {
      const n = Math.floor(this.healOwed);
      this.healOwed -= n;
      this.host.heal(n);
    }
  }

  // ---------- Reach indicators ----------

  /** A flat marker on the ground in `colour`: a fan (bright toward its rim), a strip (a path) or a ring (where a ball bursts). */
  private marker(mesh: Mesh, colour: Color3, shape: "fan" | "strip" | "ring"): Marker {
    const material = new StandardMaterial(`${mesh.name}-mat`, this.host.scene);
    material.diffuseColor = Color3.Black();
    material.specularColor = Color3.Black();
    material.emissiveColor = colour;
    material.opacityTexture = markerTexture(this.host.scene, shape);
    material.disableLighting = true;
    material.backFaceCulling = false;
    material.alphaMode = 1;
    material.zOffset = -3;
    material.alpha = 0;
    mesh.material = material;
    mesh.isPickable = false;
    mesh.parent = this.root;
    mesh.setEnabled(false);
    return { mesh, material, alpha: 0, held: false };
  }

  /** A cone marker laid on the ground under the caster, pointing the way the aim does — over the ground's own shape (up a hill too). */
  private place(m: Marker, input: CastInput) {
    const p = this.host.playerPosition();
    this.drape(m.mesh, p.x, p.z, Math.atan2(input.aimDirection.x, input.aimDirection.z), 1, 1);
    m.mesh.setEnabled(true);
    if (m.held) m.alpha = Math.max(m.alpha, 0.24);
  }

  private flash(m: Marker, input: CastInput, alpha: number) {
    this.place(m, input);
    m.alpha = Math.max(m.alpha, alpha);
  }

  /** A ball's reach: a strip from the caster to where it'll come down, and a ring the size of its burst there — both on the ground. */
  private flashBall(from: Vector3, to: Vector3, radius: number, kind: "fire" | "light") {
    const colour = kind === "fire" ? new Color3(1, 0.62, 0.3) : new Color3(0.55, 1, 0.6);
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const length = Math.max(0.5, Math.hypot(dx, dz));
    this.drape(this.strip.mesh, from.x, from.z, Math.atan2(dx, dz), 1, length);
    this.strip.material.emissiveColor = colour;
    this.strip.mesh.setEnabled(true);
    this.strip.alpha = 0.3;
    this.drape(this.ring.mesh, to.x, to.z, 0, radius, radius);
    this.ring.material.emissiveColor = colour;
    this.ring.mesh.setEnabled(true);
    this.ring.alpha = 0.45;
  }

  /**
   * A flat marker mesh in the XZ plane (`fan`: a sector of `half` either side of +Z, `range` long; `ring`: a whole disc; `band`: a
   * thin arc of a sector's rim; `strip`: a path a little over half a metre wide, from the origin out along +Z, 1 long), finely divided
   * so it can lie over the ground's bumps (see drape). Its UVs are the disc's (the middle at 0.5), or across the strip's width.
   */
  private groundMesh(name: string, shape: "fan" | "ring" | "strip", range: number, half: number): Mesh {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    if (shape === "strip") {
      const segs = 24;
      for (let k = 0; k <= segs; k++) {
        const z = k / segs;
        for (const x of [-0.28, 0, 0.28]) {
          positions.push(x, 0, z);
          uvs.push(x / 0.56 + 0.5, z);
        }
      }
      for (let k = 0; k < segs; k++) {
        const a = k * 3;
        for (let c = 0; c < 2; c++) indices.push(a + c, a + c + 3, a + c + 1, a + c + 1, a + c + 3, a + c + 4);
      }
    } else {
      const rings = 8;
      const segs = shape === "ring" ? 40 : 18;
      for (let r = 0; r <= rings; r++) {
        for (let k = 0; k <= segs; k++) {
          const a = -half + (2 * half * k) / segs;
          // (A fan's far end rounded off — its corners drawn in, as the spray's front is round: the user, 2026-11-28.)
          const rr = (r / rings) * range * (shape === "fan" ? 0.84 + 0.16 * Math.cos(((a / half) * Math.PI) / 2) : 1);
          const x = Math.sin(a) * rr;
          const z = Math.cos(a) * rr;
          positions.push(x, 0, z);
          uvs.push(0.5 + (x / range) * 0.5, 0.5 + (z / range) * 0.5);
        }
      }
      for (let r = 0; r < rings; r++) {
        for (let k = 0; k < segs; k++) {
          const a = r * (segs + 1) + k;
          const b = a + segs + 1;
          indices.push(a, b, a + 1, a + 1, b, b + 1);
        }
      }
    }
    const mesh = new Mesh(name, this.host.scene);
    const data = new VertexData();
    data.positions = positions;
    data.indices = indices;
    data.uvs = uvs;
    data.applyToMesh(mesh, true);
    mesh.alwaysSelectAsActiveMesh = true; // (reshaped wherever it's put down)
    const flat = new Float32Array((positions.length / 3) * 2);
    for (let v = 0; v < positions.length / 3; v++) {
      flat[v * 2] = positions[v * 3];
      flat[v * 2 + 1] = positions[v * 3 + 2];
    }
    this.flat.set(mesh, flat);
    return mesh;
  }

  /** Lays a marker down at (x, z), turned `yaw`, stretched `sx` across and `sz` along: every point of it just over the ground under it. */
  private drape(mesh: Mesh, x: number, z: number, yaw: number, sx: number, sz: number) {
    const flat = this.flat.get(mesh);
    if (!flat) return;
    const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
    if (!positions) return;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    for (let v = 0; v < flat.length / 2; v++) {
      const lx = flat[v * 2] * sx;
      const lz = flat[v * 2 + 1] * sz;
      const wx = x + lx * c + lz * s;
      const wz = z - lx * s + lz * c;
      positions[v * 3] = wx;
      positions[v * 3 + 1] = sampleGroundHeight(wx, wz) + 0.09;
      positions[v * 3 + 2] = wz;
    }
    mesh.position.setAll(0);
    mesh.rotation.setAll(0);
    mesh.scaling.setAll(1);
    mesh.updateVerticesData(VertexBuffer.PositionKind, positions);
  }

  private updateMarkers(dt: number) {
    for (const m of [this.cones.thunder, this.cones.frost, this.cones.shadow, this.strip, this.ring]) {
      if (!m.mesh.isEnabled()) continue;
      if (!m.held) m.alpha = Math.max(0, m.alpha - dt * 1.4);
      m.material.alpha = m.alpha;
      if (m.alpha <= 0 && !m.held) m.mesh.setEnabled(false);
    }
  }

  // ---------- Shared ----------

  /** Whether the last aimPoint was on a foe of many parts. */
  private aimedAtBody = false;
  /** Where the crosshair's line first meets a body, something solid or the ground — no further than `range`. */
  private aimPoint(input: CastInput, range: number): Vector3 {
    const { aimOrigin: o, aimDirection: d } = input;
    let best = this.host.worldHit(o, d, range) ?? range;
    this.aimedAtBody = false;
    for (const e of this.host.enemies()) {
      if (e.isDead()) continue;
      const c = chest(e);
      const along = Vector3.Dot(c.subtract(o), d);
      if (along < 0 || along > best) continue;
      const miss = o.add(d.scale(along)).subtract(c);
      if (Math.hypot(miss.x, miss.z) < 0.6 * size(e) && Math.abs(miss.y) < size(e)) {
        best = along;
        this.aimedAtBody = !!e.partNear;
      }
    }
    // The ground, marched along the line — from in front of the caster (the camera's behind him: uphill, its line can graze the
    // ground under his own feet).
    for (let t = Vector3.Distance(o, input.crown) + 1.5; t < best; t += 1.5) {
      const p = o.add(d.scale(t));
      if (p.y <= sampleGroundHeight(p.x, p.z)) {
        best = t;
        break;
      }
    }
    return o.add(d.scale(best));
  }

  /** The living enemies inside a cone along the aim from the crown (range, half-angle), each with how far off the aim it is. */
  private inCone(input: CastInput, range: number, cone: number): { enemy: Combatant; score: number }[] {
    const out: { enemy: Combatant; score: number }[] = [];
    const wall = this.host.worldHit(input.crown, input.aimDirection, range) ?? range;
    for (const e of this.host.enemies()) {
      if (e.isDead()) continue;
      const to = chest(e).subtract(input.crown);
      const d = to.length();
      if (d > range || d > wall + 1.5 || d < 0.01) continue;
      const angle = Math.acos(Math.max(-1, Math.min(1, Vector3.Dot(to.scale(1 / d), input.aimDirection))));
      // A little wider up close (a body's own width), so one right in front is never missed.
      if (angle > cone + Math.atan2(0.45 * size(e), d)) continue;
      out.push({ enemy: e, score: angle * 6 + d * 0.05 });
    }
    return out;
  }

  dispose() {
    this.root.dispose(false, true);
    this.mist.dispose(false);
    this.frostHaze.dispose(false);
    this.frostFog.dispose(false);
    this.crystals.dispose(false);
    this.shadowMist.dispose(false);
    this.shadowWisps.dispose(false);
    for (const b of this.balls) b.trail.dispose(false);
    this.bursts.dispose();
    this.paintMotes.dispose(false);
    this.dot.dispose();
  }
}

function chest(e: Combatant, at?: Vector3, dir?: Vector3): Vector3 {
  const p = at ? bodyAt(e, at, dir) : e.getPosition();
  return new Vector3(p.x, p.y + BODY_HEIGHT * (e.sizeScale ?? 1), p.z);
}

/** How big it is against the usual (a mutant several times over): its body's that much wider and taller to hit. */
function size(e: Combatant): number {
  return e.sizeScale ?? 1;
}

/** `d` turned `yaw` (radians) round the up axis and tipped `pitch` up. */
function turned(d: Vector3, yaw: number, pitch: number): Vector3 {
  const c = Math.cos(yaw);
  const sn = Math.sin(yaw);
  const flat = new Vector3(d.x * c + d.z * sn, d.y, -d.x * sn + d.z * c);
  return flat.add(new Vector3(0, Math.tan(pitch), 0)).normalize();
}

/** `d` pushed `spread` (×) along both of its sides at once — a particle system's direction bound for a cone round it. */
function jitterBound(d: Vector3, spread: number): Vector3 {
  const side = Vector3.Cross(d, Vector3.Up()).normalize();
  const up = Vector3.Cross(side, d).normalize();
  return d.add(side.scale(spread)).add(up.scale(spread * 0.6));
}

function particles(scene: Scene, name: string, capacity: number, texture: DynamicTexture, emitter: Vector3 | Mesh): ParticleSystem {
  const ps = new ParticleSystem(name, capacity, scene);
  ps.particleTexture = texture;
  ps.emitter = emitter;
  ps.minEmitBox = Vector3.Zero();
  ps.maxEmitBox = Vector3.Zero();
  ps.blendMode = ParticleSystem.BLENDMODE_ADD;
  ps.emitRate = 0;
  return ps;
}

function glowMaterial(scene: Scene, name: string, colour: Color3, alpha: number, texture?: DynamicTexture): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = Color3.Black();
  m.specularColor = Color3.Black();
  m.emissiveColor = colour;
  m.disableLighting = true;
  m.alpha = alpha;
  if (texture) m.opacityTexture = texture;
  m.alphaMode = 1; // additive
  return m;
}

/** A Ghost Train wave: rings within rings, a spiral turning through them — clear in the middle, brightest toward its rim. */
export function hypnoRingTexture(scene: Scene): DynamicTexture {
  const size = 256;
  const tex = new DynamicTexture("shadow-wave-tex", size, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const img = ctx.createImageData(size, size);
  const c = (size - 1) / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - c) / c;
      const dy = (y - c) / c;
      const r = Math.hypot(dx, dy);
      const i = (y * size + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      if (r > 1) {
        img.data[i + 3] = 0;
        continue;
      }
      // A spiral (its arms wound by the angle) over rings, the rim's ring brightest; fading in from the middle and out at the very edge.
      const angle = Math.atan2(dy, dx);
      const spiral = 0.5 + 0.5 * Math.cos(r * 22 - angle * 2);
      const rim = Math.exp(-(((r - 0.9) / 0.06) ** 2));
      const fade = Math.min(1, r * 1.6) * Math.min(1, (1 - r) * 12);
      img.data[i + 3] = Math.round(255 * Math.min(1, (spiral ** 3 * 0.55 + rim) * fade));
    }
  }
  ctx.putImageData(img, 0, 0);
  tex.update();
  tex.hasAlpha = true;
  return tex;
}

function softDot(scene: Scene): DynamicTexture {
  const size = 64;
  const tex = new DynamicTexture("spell-dot", size, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.35, "rgba(255,255,255,0.5)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  tex.update();
  tex.hasAlpha = true;
  return tex;
}

/** Molten rock: a dark crust split by bright, glowing cracks. */
function lavaMaterial(scene: Scene): StandardMaterial {
  const size = 128;
  const tex = new DynamicTexture("lava-tex", size, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = "#ff7a18";
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 26; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 8 + Math.random() * 18;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, "rgba(60,12,4,1)");
    g.addColorStop(0.75, "rgba(110,22,6,0.95)");
    g.addColorStop(1, "rgba(110,22,6,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  tex.update();
  const m = new StandardMaterial("lava-ball", scene);
  m.diffuseColor = Color3.Black();
  m.specularColor = Color3.Black();
  m.emissiveTexture = tex;
  m.emissiveColor = new Color3(1, 1, 1);
  m.disableLighting = true;
  return m;
}

/** A dab of the holy brush: a soft green blot, brightest just inside its ragged edge, with a few brighter flecks — overlapping, a stroke of paint. */
function holyPaintTexture(scene: Scene): DynamicTexture {
  // A circle of holy runes: rings within rings, the runes between the outer two, a swirl of bright light sweeping round its rim.
  const size = 512;
  const tex = new DynamicTexture("holy-paint-tex", size, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const c = size / 2;
  ctx.clearRect(0, 0, size, size);
  const fill = ctx.createRadialGradient(c, c, 0, c, c, c * 0.9);
  fill.addColorStop(0, "rgba(120,255,150,0.34)");
  fill.addColorStop(0.5, "rgba(70,235,110,0.1)");
  fill.addColorStop(1, "rgba(80,255,120,0.16)");
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(c, c, c * 0.9, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineCap = "round";
  ctx.shadowColor = "rgba(90,255,130,0.95)";
  ctx.shadowBlur = 12;
  const ring = (r: number, width: number, alpha: number) => {
    ctx.strokeStyle = `rgba(190,255,200,${alpha})`;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.arc(c, c, r * c, 0, Math.PI * 2);
    ctx.stroke();
  };
  ring(0.9, 4, 1);
  ring(0.74, 3, 0.95);
  ring(0.47, 3, 0.9);
  ring(0.33, 2.5, 0.8);
  ring(0.15, 3, 0.8);
  // Off-centre rings, turning in on the middle.
  ctx.strokeStyle = "rgba(180,255,190,0.7)";
  ctx.lineWidth = 2.5;
  for (const [ox, oy, r] of [
    [0.09, -0.04, 0.24],
    [-0.1, 0.07, 0.18],
  ]) {
    ctx.beginPath();
    ctx.arc(c + ox * c, c + oy * c, r * c, 0, Math.PI * 2);
    ctx.stroke();
  }
  // The runes: each a few straight strokes, its own, standing in the band between the outer rings.
  const runes = 26;
  ctx.strokeStyle = "rgba(215,255,215,0.98)";
  ctx.lineWidth = 3;
  for (let k = 0; k < runes; k++) {
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate((k / runes) * Math.PI * 2);
    ctx.translate(0, -0.82 * c);
    const h = 0.05 * c;
    const w = 0.022 * c;
    ctx.beginPath();
    const strokes = 2 + Math.floor(Math.random() * 3);
    let x = (Math.random() - 0.5) * 2 * w;
    let y = -h;
    ctx.moveTo(x, y);
    for (let j = 0; j < strokes; j++) {
      x = (Math.random() - 0.5) * 2 * w;
      y += (2 * h) / strokes;
      ctx.lineTo(x, y);
    }
    ctx.moveTo(-w, (Math.random() - 0.5) * h);
    ctx.lineTo(w, (Math.random() - 0.5) * h);
    ctx.stroke();
    ctx.restore();
  }
  // The swirl: brushed arcs round the rim, tapering away.
  ctx.shadowBlur = 16;
  for (const start of [0.3, 3.5]) {
    for (let k = 0; k < 7; k++) {
      const len = 1.1 + Math.random() * 0.9;
      const r = (0.93 - k * 0.012) * c;
      const steps = 16;
      for (let j = 0; j < steps; j++) {
        const u = j / steps;
        ctx.strokeStyle = `rgba(175,255,185,${(1 - u) * (0.55 + Math.random() * 0.2)})`;
        ctx.lineWidth = (1 - u) * 7 + 0.5;
        ctx.beginPath();
        ctx.arc(c, c, r, start + k * 0.05 + u * len, start + k * 0.05 + ((j + 1) / steps) * len);
        ctx.stroke();
      }
    }
  }
  ctx.shadowBlur = 0;
  tex.update();
  tex.hasAlpha = true;
  return tex;
}

/** The reach markers' faces: a fan brightest toward its rim, a strip with soft edges, a ring with a bright edge and a faint inside. */
function markerTexture(scene: Scene, shape: "fan" | "strip" | "ring"): DynamicTexture {
  const size = 128;
  const tex = new DynamicTexture(`marker-${shape}`, size, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const c = size / 2;
  ctx.clearRect(0, 0, size, size);
  if (shape === "strip") {
    const g = ctx.createLinearGradient(0, 0, size, 0);
    g.addColorStop(0, "rgba(255,255,255,0)");
    g.addColorStop(0.3, "rgba(255,255,255,0.55)");
    g.addColorStop(0.5, "rgba(255,255,255,0.3)");
    g.addColorStop(0.7, "rgba(255,255,255,0.55)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  } else {
    const g = ctx.createRadialGradient(c, c, 0, c, c, c);
    g.addColorStop(0, shape === "fan" ? "rgba(255,255,255,0.08)" : "rgba(255,255,255,0.12)");
    g.addColorStop(0.82, "rgba(255,255,255,0.28)");
    g.addColorStop(0.94, "rgba(255,255,255,1)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  tex.update();
  tex.hasAlpha = true;
  return tex;
}
