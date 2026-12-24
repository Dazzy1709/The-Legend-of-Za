// src/babylon/combat/Fireballs.ts
// Great balls of fire in flight, and the blast one ends in: Clipper's own (FirePowers) and the wyvern's (dragon/DragonBoss) — one look,
// made of FireFx's flames and sparks. What a ball meets and what it does there is its owner's to say; this moves and draws it.
// The balls are made once and used again.

import { ParticleSystem, type Scene, Vector3 } from "@babylonjs/core";
import { QUALITY } from "../core/Quality";
import { sampleGroundHeight } from "../world/TerrainBuilder";
import { FireFx, heat, sizes } from "./FireFx";

export interface FireballFlight {
  from: Vector3;
  dir: Vector3;
  /** m/s, and how far it goes at most (m). */
  speed: number;
  range: number;
  /** From its middle to its edge (m). */
  size: number;
  /** Set: it keeps this far over the ground as it goes (m). Else it flies dead straight, and ends where that meets the ground. */
  hug?: number;
  /** Asked each frame, before it moves on `step` m from `at`: how far along that it's stopped (a foe, a wall), or null. */
  meets(at: Vector3, dir: Vector3, step: number): number | null;
  /** Where it ended. */
  end(at: Vector3): void;
}

interface Ball {
  flames: ParticleSystem;
  heart: ParticleSystem;
  sparks: ParticleSystem;
  at: Vector3;
  prev: Vector3;
  gone: number;
  flight: FireballFlight | null;
}

export class Fireballs {
  private balls: Ball[] = [];
  /** The firework's shells still to burst. */
  private shells: { at: Vector3; wait: number; reach: number }[] = [];

  constructor(
    private scene: Scene,
    private name: string,
  ) {}

  /** Its shaders ready, and `count` balls made, before the first flies. */
  warm(count = 1) {
    while (this.balls.length < count) this.make();
    for (const b of this.balls) for (const ps of [b.flames, b.heart, b.sparks]) ps.isReady();
  }

  /** Every particle system of it (to hold still with the world). */
  systems(): ParticleSystem[] {
    return this.balls.flatMap((b) => [b.flames, b.heart, b.sparks]);
  }

  launch(flight: FireballFlight) {
    // (One whose last flames have burnt out, if there is one.)
    const free = this.balls.filter((b) => !b.flight);
    const b = free.find((x) => x.flames.getActiveCount() === 0) ?? free[0] ?? this.make();
    b.flight = { ...flight, from: flight.from.clone(), dir: flight.dir.normalizeToNew() };
    b.at.copyFrom(flight.from);
    b.prev.copyFrom(flight.from);
    b.gone = 0;
    const s = flight.size;
    sizes(b.flames, s * 1.15, s * 1.7, [
      [0, 0.75],
      [0.2, 1],
      [0.6, 0.7],
      [1, 0.25],
    ]);
    sizes(b.heart, s * 1.1, s * 1.5, [
      [0, 1],
      [1, 0.5],
    ]);
    b.flames.emitRate = 420 * QUALITY.particleScale;
    b.heart.emitRate = 190 * QUALITY.particleScale;
    b.sparks.emitRate = 170 * QUALITY.particleScale;
    // (Let go with a burst of flame and sparks.)
    const fx = FireFx.of(this.scene);
    const near = this.within(b.at.clone(), s * 0.4);
    fx.flames(8, near, s * 0.6, 2);
    fx.sparks(22, near, 4);
  }

  update(dt: number) {
    for (const b of this.balls) {
      const f = b.flight;
      if (!f) continue;
      b.prev.copyFrom(b.at);
      let step = f.speed * dt;
      const met = f.meets(b.at, f.dir, step);
      if (met !== null) step = Math.max(0, Math.min(step, met));
      b.at.addInPlace(f.dir.scale(step));
      b.gone += step;
      const ground = sampleGroundHeight(b.at.x, b.at.z);
      let over = met !== null || b.gone >= f.range;
      if (f.hug !== undefined) b.at.y = Math.max(ground + f.hug * 0.6, b.at.y + (ground + f.hug - b.at.y) * Math.min(1, dt * 14));
      else if (b.at.y <= ground + f.size * 0.4) over = true;
      if (!over) continue;
      this.stop(b);
      b.at.y = Math.max(b.at.y, ground + 0.4);
      f.end(b.at.clone());
    }
    for (const s of this.shells) {
      s.wait -= dt;
      if (s.wait > 0) continue;
      const fx = FireFx.of(this.scene);
      fx.strings(s.at, s.reach, 8);
      fx.flames(5, this.within(s.at, s.reach * 0.15), s.reach * 0.3, s.reach * 0.7);
      fx.sparks(14, this.within(s.at, 0.3), s.reach * 0.9);
    }
    if (this.shells.length) this.shells = this.shells.filter((s) => s.wait > 0);
  }

  /** What a ball ends in: a great blast `radius` m round — and out of it, one after another, shells of sparks bursting overhead as a firework's do (`shells` of them). */
  firework(at: Vector3, radius: number, shells = 9) {
    const fx = FireFx.of(this.scene);
    fx.explode(at, radius * 0.85);
    fx.rise(at, radius * 0.4, radius * 0.7, 0.8);
    const turn = Math.random() * 6.28;
    for (let i = 0; i < shells; i++) {
      const a = turn + (i / shells) * Math.PI * 2;
      const out = radius * (0.25 + Math.random() * 0.45);
      this.shells.push({
        at: new Vector3(at.x + Math.cos(a) * out, at.y + radius * (0.3 + Math.random() * 0.55), at.z + Math.sin(a) * out),
        wait: 0.1 + i * 0.08 + Math.random() * 0.05,
        reach: radius * (0.6 + Math.random() * 0.3),
      });
    }
  }

  clear() {
    for (const b of this.balls) this.stop(b);
    this.shells.length = 0;
  }

  dispose() {
    for (const ps of this.systems()) ps.dispose(false); // (their textures are FireFx's, everyone's)
    this.balls.length = this.shells.length = 0;
  }

  private stop(b: Ball) {
    b.flight = null;
    b.flames.emitRate = b.heart.emitRate = b.sparks.emitRate = 0;
  }

  private within(at: Vector3, r: number) {
    return (out: Vector3) => {
      out.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().scaleInPlace(Math.random() * r).addInPlace(at);
    };
  }

  private make(): Ball {
    const fx = FireFx.of(this.scene);
    const i = this.balls.length;
    const system = (kind: string, capacity: number) => {
      const ps = new ParticleSystem(`${this.name}-${kind}-${i}`, Math.max(20, Math.round(capacity * QUALITY.particleScale)), this.scene);
      return ps;
    };
    const flames = system("flames", 330);
    const heart = system("heart", 60);
    const sparks = system("sparks", 170);
    const b: Ball = { flames, heart, sparks, at: new Vector3(), prev: new Vector3(), gone: 0, flight: null };
    // Its body: flames born all through it along the stretch it's covered since last frame, left behind to burn out: its tail.
    fx.flame(flames, 1, 2);
    flames.minLifeTime = 0.2;
    flames.maxLifeTime = 0.42;
    // Its heart: white-hot, light added, gone almost as it's left.
    fx.flame(heart, 1, 2);
    heart.blendMode = ParticleSystem.BLENDMODE_ADD;
    heat(heart, [
      [0, 1, 0.92, 0.68, 0.75],
      [0.5, 1, 0.66, 0.22, 0.5],
      [1, 1, 0.35, 0.04, 0],
    ]);
    heart.minLifeTime = 0.05;
    heart.maxLifeTime = 0.09;
    fx.spark(sparks, 0.09, 0.2);
    sparks.minLifeTime = 0.25;
    sparks.maxLifeTime = 0.7;
    for (const [ps, spread, along] of [
      [flames, 0.55, true],
      [heart, 0.3, false],
      [sparks, 0.9, true],
    ] as const) {
      ps.emitter = new Vector3();
      ps.direction1 = new Vector3(-1, -0.6, -1);
      ps.direction2 = new Vector3(1, 1.2, 1);
      ps.minEmitPower = 0.3;
      ps.maxEmitPower = 1.6;
      ps.emitRate = 0;
      ps.startPositionFunction = (_m, pos) => {
        const r = (b.flight?.size ?? 1) * spread * Math.cbrt(Math.random());
        pos.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().scaleInPlace(r);
        const k = along ? Math.random() : 1;
        pos.addInPlaceFromFloats(b.prev.x + (b.at.x - b.prev.x) * k, b.prev.y + (b.at.y - b.prev.y) * k, b.prev.z + (b.at.z - b.prev.z) * k);
      };
      ps.start();
    }
    this.balls.push(b);
    return b;
  }
}
