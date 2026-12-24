// src/babylon/world/WeatherSystem.ts
//
// A real weather cycle — clear, partly cloudy, overcast, fog, rain and
// thunderstorms (with lightning), each spell a little different from the
// last — not a fixed state, and not tied to the day/night
// clock. Weather holds steady for a while, then smoothly transitions to a
// new state over several seconds (sky shader parameters, light intensity,
// fog density, and rain all interpolate together, not snap), and which
// weather comes next is picked with a natural-progression bias rather
// than pure chance: clear mostly drifts into cloudy, cloudy is the
// transitional state that tips toward either clear or rain, and rain
// almost always clears back through cloudy rather than switching
// straight to sunshine.
//
// "Cloudy"/"rain" skies are genuine atmospheric-shader parameter shifts
// on the same physically-based sky (SkyBuilder's Preetham/Rayleigh
// model) the clear sky already uses — higher turbidity (haze) and lower
// luminance/rayleigh are what that real model produces for an overcast
// look, not a separate cloud texture layered on top.

import { Color3, Color4, GPUParticleSystem, ParticleSystem, Scene, Vector3 } from "@babylonjs/core";
import { QUALITY } from "../core/Quality";
import type { SkyWeatherParams } from "./SkyBuilder";
import { createRaindropTexture, createSnowflakeTexture } from "./TextureFactory";
import { climateAt, type Climate } from "../../content/world/geography";

export type WeatherKind = "clear" | "partly" | "cloudy" | "fog" | "rain" | "storm";

interface WeatherPreset {
  sky: SkyWeatherParams;
  /** Multiplies the day/night cycle's own sun+ambient intensity — an overcast or rainy sky is genuinely dimmer at the same time of day. */
  lightMultiplier: number;
  /** Multiplies the scene's base fog density — reduced visibility in poor weather. */
  fogDensityMultiplier: number;
  /** 0-1, drives the rain particle system's emit rate. */
  rainIntensity: number;
  /** 0-1: how often lightning flashes. */
  lightning: number;
  /** Multiplies the haze colour: milky in fog, grey under rain, dark in a storm. */
  fogTint: Color3;
}

const WEATHER_PRESETS: Record<WeatherKind, WeatherPreset> = {
  clear: {
    sky: { turbidity: 10, luminance: 0.8, rayleigh: 1.6, mieCoefficient: 0.012, cloudCoverage: 0.38, cloudDarkness: 0.18 }, // (even its clearest a washed-out, uneasy sky — eerie since 2026-11-12)
    lightMultiplier: 1,
    fogDensityMultiplier: 1,
    rainIntensity: 0,
    lightning: 0,
    fogTint: new Color3(1, 1, 1),
  },
  // Sun with big fair-weather clouds drifting through.
  partly: {
    sky: { turbidity: 11, luminance: 0.85, rayleigh: 2.0, mieCoefficient: 0.01, cloudCoverage: 0.45, cloudDarkness: 0.12 },
    lightMultiplier: 0.92,
    fogDensityMultiplier: 1.15,
    rainIntensity: 0,
    lightning: 0,
    fogTint: new Color3(0.98, 1, 1),
  },
  cloudy: {
    sky: { turbidity: 18, luminance: 0.55, rayleigh: 1.1, mieCoefficient: 0.02, cloudCoverage: 0.75, cloudDarkness: 0.35 },
    lightMultiplier: 0.66,
    fogDensityMultiplier: 1.45,
    rainIntensity: 0,
    lightning: 0,
    fogTint: new Color3(0.84, 0.88, 0.94), // cold grey-blue, as in the north
  },
  // A soft, milky mist over everything — still light, but the distance is gone.
  fog: {
    sky: { turbidity: 14, luminance: 0.7, rayleigh: 1.4, mieCoefficient: 0.03, cloudCoverage: 0.4, cloudDarkness: 0.08 },
    lightMultiplier: 0.82,
    fogDensityMultiplier: 2.1, // was 3.6 — fog that still lets the land be seen
    rainIntensity: 0,
    lightning: 0,
    fogTint: new Color3(1.12, 1.1, 1.06),
  },
  rain: {
    sky: { turbidity: 24, luminance: 0.32, rayleigh: 0.7, mieCoefficient: 0.035, cloudCoverage: 0.92, cloudDarkness: 0.85 },
    lightMultiplier: 0.42,
    fogDensityMultiplier: 2.0,
    rainIntensity: 0.5,
    lightning: 0,
    fogTint: new Color3(0.62, 0.68, 0.78),
  },
  storm: {
    sky: { turbidity: 28, luminance: 0.24, rayleigh: 0.5, mieCoefficient: 0.04, cloudCoverage: 1, cloudDarkness: 1 },
    lightMultiplier: 0.34,
    fogDensityMultiplier: 2.3,
    rainIntensity: 0.85,
    lightning: 1,
    fogTint: new Color3(0.44, 0.48, 0.58),
  },
};

/** From a given current weather, the relative likelihood of transitioning to each other weather — deliberately NOT uniform, so the sequence reads as real weather drifting rather than a random state jumping around. */
const TRANSITION_WEIGHTS: Record<WeatherKind, Partial<Record<WeatherKind, number>>> = {
  // (Eerie since 2026-11-12: fog and overcast the usual, a clear sky rare.)
  clear: { partly: 0.45, cloudy: 0.25, fog: 0.2, rain: 0.1 },
  partly: { clear: 0.15, cloudy: 0.5, fog: 0.2, rain: 0.15 },
  cloudy: { partly: 0.3, rain: 0.3, fog: 0.3, storm: 0.1 }, // (rain and storm a little rarer: they cost the most to draw)
  fog: { clear: 0.1, partly: 0.3, cloudy: 0.6 },
  rain: { cloudy: 0.55, storm: 0.15, partly: 0.3 },
  storm: { rain: 0.7, cloudy: 0.3 },
};

/** What a session starts with. */
const START_WEIGHTS: Partial<Record<WeatherKind, number>> = { clear: 0.08, partly: 0.3, cloudy: 0.3, fog: 0.25, rain: 0.07 };

const MIN_HOLD_SECONDS = 60;
const MAX_HOLD_SECONDS = 150;
/** After a story scene clears the sky, it stays clear only this long before the weather moves on again. */
const CLEARED_HOLD_SECONDS = 45;
const TRANSITION_SECONDS = 35; // weather eases in over most of a minute — no sudden darkening

// (A tighter box round him, and lower: as thick where it's seen, with about a third of the drops alive — the rain was costly.)
// (And a third fewer again, 2026-10: rain was still the dearest thing in the sky — about +2 ms a frame on a phone.)
const RAIN_PARTICLE_CAPACITY = 1000;
const RAIN_MAX_EMIT_RATE = 430;
/** The faint splashes round the player at the heaviest rain (a second). */
const SPLASH_MAX_EMIT_RATE = 140;
const RAIN_BOX_HALF_WIDTH = 22;
const RAIN_BOX_HEIGHT_MIN = 13;
const RAIN_BOX_HEIGHT_MAX = 15;

const SNOW_PARTICLE_CAPACITY = 3000;
const SNOW_MAX_EMIT_RATE = 420;
const SNOW_BOX_HALF_WIDTH = 32;

/**
 * How each town's climate (geography's climateAt) bends the weather where
 * it holds, at full strength: a little more or less light, haze and cloud,
 * the haze's colour, how much of the rain still falls (snow falls instead
 * round Ganjagrad), and a drizzle that comes whenever it's cloudy.
 */
const CLIMATE_WEATHER: Record<Climate, { light: number; fog: number; fogTint: Color3; clouds: number; turbidity: number; rain: number; drizzle: number }> = {
  snow: { light: 1.08, fog: 1.25, fogTint: new Color3(0.92, 0.97, 1.1), clouds: 0.3, turbidity: 1.2, rain: 0, drizzle: 0 },
  dry: { light: 1.08, fog: 0.85, fogTint: new Color3(1.1, 1.0, 0.82), clouds: -0.55, turbidity: 1.45, rain: 0.15, drizzle: 0 },
  humid: { light: 0.94, fog: 1.35, fogTint: new Color3(0.9, 0.98, 0.95), clouds: 0.25, turbidity: 1.25, rain: 1, drizzle: 0.25 },
  autumn: { light: 0.96, fog: 1.25, fogTint: new Color3(1.07, 0.98, 0.88), clouds: 0.12, turbidity: 1.2, rain: 1, drizzle: 0.08 },
};

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep01(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

export interface WeatherFrameResult {
  sky: SkyWeatherParams;
  lightMultiplier: number;
  fogDensityMultiplier: number;
  /** 0-1: a lightning flash right now (decays within a fraction of a second). */
  flash: number;
  fogTint: Color3;
}

/** Picks one key of `weights` at random, in proportion to its weight. */
function pickWeighted<K extends string>(weights: Partial<Record<K, number>>): K {
  const entries = Object.entries(weights) as [K, number][];
  let r = Math.random() * entries.reduce((sum, [, w]) => sum + w, 0);
  for (const [kind, w] of entries) {
    if (r < w) return kind;
    r -= w;
  }
  return entries[entries.length - 1][0];
}

/** The same kind of weather is never quite the same twice: a preset nudged a little (cloud cover, haze, brightness). */
function vary(p: WeatherPreset): WeatherPreset {
  const j = (v: number, amount: number, min = 0, max = Infinity) => Math.min(max, Math.max(min, v * (1 + (Math.random() * 2 - 1) * amount)));
  return {
    sky: {
      turbidity: j(p.sky.turbidity, 0.15, 1),
      luminance: j(p.sky.luminance, 0.08, 0.1, 1),
      rayleigh: j(p.sky.rayleigh, 0.15, 0.2),
      mieCoefficient: j(p.sky.mieCoefficient, 0.2, 0.001),
      cloudCoverage: j(p.sky.cloudCoverage + 0.05, 0.3, 0, 1),
      cloudDarkness: j(p.sky.cloudDarkness + 0.03, 0.25, 0, 1),
    },
    lightMultiplier: j(p.lightMultiplier, 0.06, 0.2, 1.05),
    fogDensityMultiplier: j(p.fogDensityMultiplier, 0.15, 0.6),
    rainIntensity: p.rainIntensity > 0 ? j(p.rainIntensity, 0.3, 0.2, 1) : 0,
    lightning: p.lightning,
    fogTint: p.fogTint,
  };
}

export class WeatherSystem {
  private current: WeatherKind;
  private next: WeatherKind;
  /** This spell's own take on its preset (see vary), and the one it's turning into. */
  private currentLook: WeatherPreset;
  private nextLook: WeatherPreset;
  private transitioning = false;
  private transitionProgress = 0;
  private holdTimer: number;
  private rain: ParticleSystem | GPUParticleSystem;
  private splashes: ParticleSystem;
  private snow: ParticleSystem | GPUParticleSystem;
  private flash = 0;
  private lightningTimer = 3;

  constructor(scene: Scene) {
    this.current = this.next = pickWeighted(START_WEIGHTS);
    this.currentLook = this.nextLook = vary(WEATHER_PRESETS[this.current]);
    this.holdTimer = this.randomHold();
    this.rain = this.createRainParticles(scene);
    this.splashes = this.createSplashes(scene);
    this.snow = this.createSnowParticles(scene);
  }

  /** Snowfall round the player, like the rain: slow, drifting flakes over a wide box. */
  private createSnowParticles(scene: Scene): ParticleSystem | GPUParticleSystem {
    const capacity = Math.round(SNOW_PARTICLE_CAPACITY * QUALITY.rainDensity);
    const ps = GPUParticleSystem.IsSupported ? new GPUParticleSystem("snow", { capacity, emitRateControl: true }, scene) : new ParticleSystem("snow", capacity, scene);
    ps.particleTexture = createSnowflakeTexture(scene);
    ps.emitter = Vector3.Zero();
    ps.createBoxEmitter(new Vector3(-0.5, -1, -0.3), new Vector3(0.5, -1, 0.3), new Vector3(-SNOW_BOX_HALF_WIDTH, 8, -SNOW_BOX_HALF_WIDTH), new Vector3(SNOW_BOX_HALF_WIDTH, 16, SNOW_BOX_HALF_WIDTH));
    ps.minEmitPower = 1.2;
    ps.maxEmitPower = 2.2;
    ps.gravity = new Vector3(0.4, -1.2, 0);
    ps.minLifeTime = 5;
    ps.maxLifeTime = 7;
    ps.minSize = 0.08 / Math.sqrt(QUALITY.rainDensity);
    ps.maxSize = 0.2 / Math.sqrt(QUALITY.rainDensity);
    ps.color1 = new Color4(1, 1, 1, 0.95);
    ps.color2 = new Color4(0.92, 0.95, 1, 0.8);
    ps.colorDead = new Color4(1, 1, 1, 0);
    ps.emitRate = 0;
    ps.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    ps.start();
    return ps;
  }

  private randomHold(): number {
    return MIN_HOLD_SECONDS + Math.random() * (MAX_HOLD_SECONDS - MIN_HOLD_SECONDS);
  }

  /** Weighted-random pick among this weather's plausible next states — see TRANSITION_WEIGHTS. */
  private pickNext(from: WeatherKind): WeatherKind {
    return pickWeighted(TRANSITION_WEIGHTS[from]);
  }

  /**
   * Follows the player around rather than raining over the whole
   * (200+ unit) city at once — a box emitter just above and around
   * wherever `emitter` currently is, repositioned every frame in
   * update(). Lifetime is tuned against gravity + the emit box's own
   * height so a drop's fall roughly finishes right as its life runs
   * out (0.5 * 55 * 0.68^2 ~= 12.7, matching the ~13-15 unit spawn
   * height) rather than particles visibly vanishing mid-air or
   * persisting underground.
   */
  private createRainParticles(scene: Scene): ParticleSystem | GPUParticleSystem {
    // Simulated on the GPU where it can be (WebGL2 — every current phone): a downpour costs the main thread nothing.
    // emitRateControl: emitRate governs how much falls (without it, a GPU system keeps recycling every drop it ever made, and never stops).
    const ps = GPUParticleSystem.IsSupported
      ? new GPUParticleSystem("rain", { capacity: RAIN_PARTICLE_CAPACITY, emitRateControl: true }, scene)
      : new ParticleSystem("rain", RAIN_PARTICLE_CAPACITY, scene);
    ps.particleTexture = createRaindropTexture(scene);
    ps.emitter = Vector3.Zero(); // repositioned every frame in update()
    ps.createBoxEmitter(
      new Vector3(0, -1, 0),
      new Vector3(0, -1, 0),
      new Vector3(-RAIN_BOX_HALF_WIDTH, RAIN_BOX_HEIGHT_MIN, -RAIN_BOX_HALF_WIDTH),
      new Vector3(RAIN_BOX_HALF_WIDTH, RAIN_BOX_HEIGHT_MAX, RAIN_BOX_HALF_WIDTH),
    );
    ps.direction1 = new Vector3(-0.4, -1, -0.4);
    ps.direction2 = new Vector3(0.4, -1, 0.4);
    ps.minEmitPower = 1;
    ps.maxEmitPower = 1.4;
    ps.gravity = new Vector3(0, -55, 0);
    ps.minLifeTime = 0.6;
    ps.maxLifeTime = 0.75;
    // Thin, fine streaks — a long, narrow quad stretched along the way each falls — not big drops.
    ps.minSize = 0.42;
    ps.maxSize = 0.62;
    ps.minScaleX = 0.035;
    ps.maxScaleX = 0.05;
    ps.minScaleY = 1;
    ps.maxScaleY = 1.3;
    ps.billboardMode = ParticleSystem.BILLBOARDMODE_STRETCHED;
    ps.emitRate = 0; // driven per-frame by the current weather's rain intensity
    ps.updateSpeed = 0.02;
    ps.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    ps.start();
    return ps;
  }

  /**
   * The rain landing: tiny, faint, short-lived flicks of water on the ground in a ring round the player (only near him — that's all
   * that's seen), barely there. A few dozen at a time at most.
   */
  private createSplashes(scene: Scene): ParticleSystem {
    const ps = new ParticleSystem("rain-splashes", 60, scene);
    ps.particleTexture = createRaindropTexture(scene);
    ps.emitter = Vector3.Zero();
    ps.minEmitBox = new Vector3(-9, 0, -9);
    ps.maxEmitBox = new Vector3(9, 0.05, 9);
    ps.direction1 = new Vector3(-0.4, 1, -0.4);
    ps.direction2 = new Vector3(0.4, 1.4, 0.4);
    ps.minEmitPower = 0.6;
    ps.maxEmitPower = 1.1;
    ps.gravity = new Vector3(0, -9, 0);
    ps.minLifeTime = 0.1;
    ps.maxLifeTime = 0.18;
    ps.minSize = 0.04;
    ps.maxSize = 0.08;
    ps.color1 = new Color4(0.85, 0.9, 0.95, 0.35);
    ps.color2 = new Color4(0.8, 0.86, 0.92, 0.25);
    ps.colorDead = new Color4(0.8, 0.86, 0.92, 0);
    ps.emitRate = 0;
    ps.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    ps.start();
    return ps;
  }

  /**
   * Call once per frame. `nearPosition` is where rain should center
   * itself (the player's position is the right choice — close enough to
   * the camera that it always reads as "raining around you" regardless
   * of the camera's current orbit distance). Returns the current
   * (possibly mid-transition, already-interpolated) sky/light/fog values
   * for GameEngine to apply; the rain particle system itself is updated
   * directly here, not returned.
   */
  update(dt: number, nearPosition: Vector3): WeatherFrameResult {
    if (this.transitioning) {
      this.transitionProgress += dt / TRANSITION_SECONDS;
      if (this.transitionProgress >= 1) {
        this.transitionProgress = 1;
        this.current = this.next;
        this.currentLook = this.nextLook;
        this.transitioning = false;
        this.holdTimer = this.randomHold();
      }
    } else {
      if (!this.heldClear) this.holdTimer -= dt;
      if (this.holdTimer <= 0) {
        this.next = this.pickNext(this.current);
        this.nextLook = vary(WEATHER_PRESETS[this.next]);
        this.transitioning = true;
        this.transitionProgress = 0;
      }
    }

    const fromPreset = this.currentLook;
    const toPreset = this.transitioning ? this.nextLook : this.currentLook;
    // Eased, so a change of weather starts and settles gently instead of at a constant rate.
    const raw = this.transitioning ? this.transitionProgress : 0;
    const t = raw * raw * (3 - 2 * raw);

    const sky: SkyWeatherParams = {
      turbidity: lerp(fromPreset.sky.turbidity, toPreset.sky.turbidity, t),
      luminance: lerp(fromPreset.sky.luminance, toPreset.sky.luminance, t),
      rayleigh: lerp(fromPreset.sky.rayleigh, toPreset.sky.rayleigh, t),
      mieCoefficient: lerp(fromPreset.sky.mieCoefficient, toPreset.sky.mieCoefficient, t),
      cloudCoverage: lerp(fromPreset.sky.cloudCoverage, toPreset.sky.cloudCoverage, t),
      cloudDarkness: lerp(fromPreset.sky.cloudDarkness, toPreset.sky.cloudDarkness, t),
    };
    let lightMultiplier = lerp(fromPreset.lightMultiplier, toPreset.lightMultiplier, t);
    let fogDensityMultiplier = lerp(fromPreset.fogDensityMultiplier, toPreset.fogDensityMultiplier, t);
    let rainIntensity = lerp(fromPreset.rainIntensity, toPreset.rainIntensity, t);
    let fogTint = Color3.Lerp(fromPreset.fogTint, toPreset.fogTint, t);

    // The local climate, where there is one, bends all of it.
    const { climate, weight: w } = climateAt(nearPosition.x, nearPosition.z);
    let snowIntensity = 0;
    if (climate && w > 0) {
      const c = CLIMATE_WEATHER[climate];
      const cloudiness = sky.cloudCoverage;
      sky.cloudCoverage = Math.min(1, Math.max(0, cloudiness + c.clouds * w));
      sky.turbidity *= 1 + (c.turbidity - 1) * w;
      lightMultiplier *= 1 + (c.light - 1) * w;
      fogDensityMultiplier *= 1 + (c.fog - 1) * w;
      fogTint = Color3.Lerp(fogTint, fogTint.multiply(c.fogTint), w);
      const wetness = Math.max(rainIntensity, smoothstep01((cloudiness - 0.5) / 0.4) * 0.3);
      if (climate === "snow") snowIntensity = w * (0.5 + 0.5 * Math.min(1, wetness * 1.6));
      rainIntensity = rainIntensity * (1 - w + w * c.rain) + c.drizzle * w * smoothstep01((cloudiness - 0.4) / 0.4);
    }

    this.rain.emitter = nearPosition;
    this.rain.emitRate = rainIntensity * RAIN_MAX_EMIT_RATE * QUALITY.rainDensity;
    this.idle(this.rain, dt, 0);
    // Where it lands round him, the faintest flick of a splash.
    (this.splashes.emitter as Vector3).set(nearPosition.x, nearPosition.y - 0.95, nearPosition.z);
    this.splashes.emitRate = rainIntensity * SPLASH_MAX_EMIT_RATE * QUALITY.rainDensity;
    this.snow.emitter = nearPosition;
    this.snow.emitRate = snowIntensity * SNOW_MAX_EMIT_RATE * QUALITY.rainDensity;
    this.idle(this.snow, dt, 1);

    // Lightning: in a storm, a flash every few seconds — sometimes a double strike.
    const lightning = lerp(fromPreset.lightning, toPreset.lightning, t);
    this.flash = Math.max(0, this.flash - dt * 5);
    if (lightning > 0.3) {
      this.lightningTimer -= dt * lightning;
      if (this.lightningTimer <= 0) {
        this.flash = 0.7 + Math.random() * 0.3;
        this.lightningTimer = Math.random() < 0.3 ? 0.18 : 4 + Math.random() * 9;
      }
    }

    return { sky, lightMultiplier, fogDensityMultiplier, flash: this.flash, fogTint };
  }

  /** How long each of rain and snow has had nothing falling (s) — see idle. */
  private idleFor = [0, 0];

  /**
   * Rain or snow with nothing falling a while (past its flakes' and drops' lifetime): stopped outright, and started again when it
   * falls. A GPU system left running goes on working through (and drawing) every particle it ever made — after Ganjagrad's snow, some
   * six hundred dead flakes a frame, everywhere, for good.
   */
  private idle(ps: ParticleSystem | GPUParticleSystem, dt: number, which: number) {
    if (ps.emitRate > 0) {
      this.idleFor[which] = 0;
      if (this.parked[which] || !ps.isStarted()) ps.start();
      this.parked[which] = false;
      return;
    }
    this.idleFor[which] += dt;
    // (Once. A GPU system still says it's started after stop(): asked that, it was stopped and reset again every frame — its buffers
    // made over each time, all the while the sky was clear.)
    if (this.idleFor[which] > ps.maxLifeTime + 1 && !this.parked[which]) {
      this.parked[which] = true;
      ps.stop();
      ps.reset();
    }
  }
  /** Rain's and snow's systems stopped and emptied (see idle). */
  private parked = [false, false];

  /** Which weather is currently active (mid-transition counts as its starting state) — for anything that wants to show or announce it later, e.g. a HUD weather icon. */
  /** Clears the sky at once and keeps it clear for a while (a story scene wants its light as written). */
  clearNow() {
    this.current = "clear";
    this.next = "clear";
    this.currentLook = this.nextLook = vary(WEATHER_PRESETS.clear);
    this.transitioning = false;
    this.transitionProgress = 0;
    this.flash = 0;
    this.holdTimer = CLEARED_HOLD_SECONDS;
  }

  /** Held clear while `on` (the Survival arena is fought under a sunny sky): cleared at once and kept so; let go, it drifts on again. */
  setHeldClear(on: boolean) {
    if (on === this.heldClear) return;
    this.heldClear = on;
    if (on) this.clearNow();
  }
  private heldClear = false;

  getCurrentWeather(): WeatherKind {
    return this.current;
  }

  dispose() {
    this.rain.dispose();
    this.splashes.dispose();
    this.snow.dispose();
  }
}
