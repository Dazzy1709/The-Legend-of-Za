// src/babylon/core/PerformanceGovernor.ts
// Keeps the game at a steady 60 fps while keeping the picture sharp. It walks one ladder of settings: the top rungs are full
// sharpness with more and more of the world drawn (forests, grass, the
// small details on houses, how far each reaches); only the bottom rungs
// give up a little sharpness, as a last resort. A game starts on a
// default rung (full sharpness, a moderate amount of world) and climbs
// while frames hold 60; as soon as they don't, it steps back down — at
// once if they fall well short. Changing how much of the world is drawn is
// instant (no resize), so the adjustments themselves never stutter.
//
// Frames are judged by their median over a couple of seconds, so a load
// hitch doesn't read as a slow device; and not at all during a cutscene,
// a loading screen or a few seconds after (see update's `paused`).
//
// If a step down doesn't actually make frames faster (the device isn't
// held back by what that step changes — e.g. iOS Low Power Mode capping
// at 30 fps), it's undone, and that rung becomes the floor.

/** One rung: the render scale (device pixels per CSS pixel) and the world detail level (see GameEngine's DETAIL_LEVELS). */
export interface GovernorStep {
  scale: number;
  detail: number;
}

/** Frame rate is judged over windows this long. */
const WINDOW_MS = 2000;
/** The aim is 60: below this (a median frame slower than ~17.9 ms), step down after LOW_WINDOWS_TO_DROP windows in a row… */
const LOW_FPS = 56;
const LOW_WINDOWS_TO_DROP = 2;
/** …below this, at once. */
const CRITICAL_FPS = 45;
/** At or above this, held for UPGRADE_AFTER_MS, step up — and if that step can't hold 60, it's undone for good. */
const HIGH_FPS = 59;
const UPGRADE_AFTER_MS = 8000;
/** A step down has to buy at least this much speed to be kept. */
const MIN_GAIN = 1.08;
/**
 * Smoothness, not just the median: a frame over MISS_MS (or 1.6 × the window's middle frame, whichever's more — a device held at 30
 * isn't missing anything) has dropped one; more than JANK_SHARE of a window's frames dropping (about one a second) counts as too slow, however good the
 * middle frame looks (2026-11-29, the user: "a lot of little jerks" — 3 % of frames at 33 ms with a perfect median). Climbing back up
 * needs fewer than SMOOTH_SHARE dropping.
 */
const MISS_MS = 25;
const JANK_SHARE = 0.015;
const SMOOTH_SHARE = 0.006;
/** After a cutscene or a load, frames are only judged again after this long. */
const SETTLE_SECONDS = 4;
/** How long (ms) from the start that dropped frames don't count (see jankFrom). */
const JANK_WARMUP_MS = 25000;

export class PerformanceGovernor {
  private index: number;
  /** Lowest and highest rung still worth trying (raised/lowered when a step didn't help or couldn't hold). */
  private floor = 0;
  private ceiling: number;
  private frameTimes: number[] = [];
  private windowMs = 0;
  private goodMs = 0;
  private lowWindows = 0;
  private settle = SETTLE_SECONDS;
  /** Dropped frames count from then on (ms, performance.now): the first seconds of play, and after a pause, are the world loading in. */
  private jankFrom = performance.now() + JANK_WARMUP_MS;
  private lastCall = -1;
  private last: { action: "down" | "up"; fpsBefore: number; missesBefore: number; from: number } | null = null;

  constructor(
    private ladder: GovernorStep[],
    start: number,
    private apply: (step: GovernorStep) => void,
  ) {
    this.ceiling = ladder.length - 1;
    this.index = Math.max(0, Math.min(this.ceiling, start));
    this.apply(this.ladder[this.index]);
  }

  /** Applies the rung in use again (the player handed the graphics back to Auto). */
  reapply() {
    this.apply(this.ladder[this.index]);
  }

  /** The rung in use. */
  get step(): GovernorStep {
    return this.ladder[this.index];
  }

  /** Call once per frame with how long it took. `paused` while a cutscene or loading screen runs. */
  update(frameMs: number, paused = false) {
    // (Its first call, or back after the world was held — the controls screen, the pause menu: the world's loading in again.)
    const now = performance.now();
    if (this.lastCall < 0 || now - this.lastCall > 1000) this.jankFrom = now + (this.lastCall < 0 ? JANK_WARMUP_MS : JANK_WARMUP_MS * 0.4);
    this.lastCall = now;
    if (paused) {
      this.settle = SETTLE_SECONDS;
      this.jankFrom = performance.now() + JANK_WARMUP_MS * 0.4;
      this.frameTimes.length = 0;
      this.windowMs = 0;
      this.lowWindows = 0;
      return;
    }
    if (this.settle > 0) {
      this.settle -= frameMs / 1000;
      return;
    }
    if (frameMs > 250 || document.hidden) return; // a hitch (a load, a tab switch) says nothing about steady speed
    this.frameTimes.push(frameMs);
    this.windowMs += frameMs;
    if (this.windowMs < WINDOW_MS) return;
    const sorted = this.frameTimes.sort((a, b) => a - b);
    const middle = sorted[Math.floor(sorted.length / 2)];
    const fps = 1000 / middle;
    const missLimit = Math.max(MISS_MS, middle * 1.6);
    let missed = 0;
    for (let i = sorted.length - 1; i >= 0 && sorted[i] > missLimit; i--) missed++;
    const misses = missed / sorted.length;
    const janky = misses > JANK_SHARE && performance.now() > this.jankFrom; // (not while the world's still warming up — shaders, models, the grass round him: says nothing of steady play)
    this.frameTimes.length = 0;
    this.windowMs = 0;

    const last = this.last;
    this.last = null;
    if (last?.action === "down" && fps < last.fpsBefore * MIN_GAIN && !(misses < last.missesBefore * 0.7)) {
      // Less didn't help: whatever holds the device back, it isn't this. Put it back.
      this.floor = last.from;
      this.go(last.from);
      return;
    }
    if (last?.action === "up" && (fps < LOW_FPS || janky)) {
      // That step up couldn't hold: back down, and stay below it from now on.
      this.ceiling = last.from;
      this.go(last.from);
      return;
    }

    if (fps < CRITICAL_FPS) {
      this.goodMs = 0;
      this.lowWindows = 0;
      this.stepDown(fps, misses);
    } else if (fps < LOW_FPS || janky) {
      this.goodMs = 0;
      if (++this.lowWindows >= LOW_WINDOWS_TO_DROP) {
        this.lowWindows = 0;
        this.stepDown(fps, misses);
      }
    } else if (fps >= HIGH_FPS && misses < SMOOTH_SHARE) {
      this.lowWindows = 0;
      this.goodMs += WINDOW_MS;
      if (this.goodMs >= UPGRADE_AFTER_MS && this.index < this.ceiling) {
        this.goodMs = 0;
        this.last = { action: "up", fpsBefore: fps, missesBefore: misses, from: this.index };
        this.go(this.index + 1);
      }
    } else {
      this.lowWindows = 0;
      this.goodMs = 0;
    }
  }

  private stepDown(fps: number, misses: number) {
    if (this.index <= this.floor) return;
    this.last = { action: "down", fpsBefore: fps, missesBefore: misses, from: this.index };
    this.go(this.index - 1);
  }

  private go(index: number) {
    this.index = index;
    this.apply(this.ladder[index]);
  }
}
