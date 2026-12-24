// src/babylon/characters/characterBudget.ts
// Townspeople, doorstep greeters and story NPCs only hold a skinned model
// while the player is near them: a hidden character still keeps its whole
// skeleton and animation clips (over a megabyte each), and most of the
// world's people are somewhere else at any moment. Models load as the
// player comes near — one at a time, so walking into a busy street
// doesn't stall a frame on a dozen at once — and are freed again after a
// while out of range.

import type { Scene } from "@babylonjs/core";

/** Out of range this long, a model is freed (and loaded again if the player comes back) — long enough that wandering back and forth doesn't keep reloading people. */
export const CHARACTER_UNLOAD_SECONDS = 20;
/** Models loading at once, per scene. */
const MAX_CONCURRENT_LOADS = 1;
/** And at least this long between one starting and the next — on a phone each is a small hitch, and back to back they'd run together. */
const MIN_LOAD_GAP_MS = 250;
/** Behind a loading screen or a cutscene nobody sees a hitch: load flat out. */
const BURST_CONCURRENT_LOADS = 4;

const inFlight = new WeakMap<Scene, number>();
const lastStart = new WeakMap<Scene, number>();
const burst = new WeakMap<Scene, boolean>();

/** While the screen is covered (loading, a cutscene), models load as fast as they can (see GameEngine.setSequenceRunning). */
export function setCharacterLoadBurst(scene: Scene, on: boolean) {
  burst.set(scene, on);
}

/**
 * Whether the loading screen's up (the game not yet shown): a character's clips are made back to back then. Not during a cutscene —
 * that's on screen, and a clip a frame keeps it smooth.
 */
const loadingScreen = new WeakMap<Scene, boolean>();
export function setLoadingScreen(scene: Scene, on: boolean) {
  loadingScreen.set(scene, on);
}
export function isLoadingScreen(scene: Scene): boolean {
  return loadingScreen.get(scene) ?? false;
}

/** Nothing loading, and nothing started for `quietMs` — everyone in range is in. */
export function charactersSettled(scene: Scene, quietMs = 600): boolean {
  return (inFlight.get(scene) ?? 0) === 0 && performance.now() - (lastStart.get(scene) ?? -Infinity) > quietMs;
}

/** Claims a loading slot; false means try again next frame. Pair every true with endCharacterLoad. */
export function beginCharacterLoad(scene: Scene): boolean {
  const n = inFlight.get(scene) ?? 0;
  const bursting = burst.get(scene) ?? false;
  if (n >= (bursting ? BURST_CONCURRENT_LOADS : MAX_CONCURRENT_LOADS)) return false;
  const now = performance.now();
  if (!bursting && now - (lastStart.get(scene) ?? -Infinity) < MIN_LOAD_GAP_MS) return false;
  lastStart.set(scene, now);
  inFlight.set(scene, n + 1);
  return true;
}

export function endCharacterLoad(scene: Scene) {
  inFlight.set(scene, Math.max(0, (inFlight.get(scene) ?? 1) - 1));
}

/**
 * A model out of range a while, freed — but not at once: hidden now, and actually disposed in turn, one at a time with a gap between
 * (DISPOSE_GAP_MS). Each disposal is a fair bit of work (Babylon takes its parts out of a scene of thousands of meshes), and a run
 * through a busy town at speed let go of a dozen people in the same moment: a hitch every time, felt as stutter on the Budmobile.
 */
const DISPOSE_GAP_MS = 120;
const disposals = new WeakMap<Scene, { queue: { dispose(): void }[]; last: number }>();
export function disposeCharacterLater(scene: Scene, character: { dispose(): void; setActive?(on: boolean): void; root?: { setEnabled(on: boolean): void } }) {
  character.root?.setEnabled(false); // (gone from sight at once)
  let d = disposals.get(scene);
  if (!d) {
    const state = { queue: [] as { dispose(): void }[], last: 0 };
    d = state;
    disposals.set(scene, state);
    scene.onAfterRenderObservable.add(() => {
      if (!state.queue.length) return;
      const now = performance.now();
      if (now - state.last < DISPOSE_GAP_MS) return;
      state.last = now;
      state.queue.shift()!.dispose();
    });
  }
  d.queue.push(character);
}
