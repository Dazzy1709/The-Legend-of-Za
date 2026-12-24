// src/babylon/core/Quality.ts
// How much the game puts on screen, by device. Phones and tablets get a
// lighter world: a browser tab there has far less memory (iOS Safari
// reloads the page, then gives up, once it runs out) and a slower GPU.
// Every animated character costs memory and time, so the crowd thins out
// most; the extra full-screen effect passes go too.
//
// If a game start never got going (the tab ran out of memory and the
// browser reloaded it), the next start steps down — first to "lite" (the
// phone's world with smaller textures and fewer people), and only if that
// doesn't survive either to the bare "minimal" — and the device stays on
// the step that worked rather than trying, and crashing on, the full one at
// every other start. See markLoadStarted/markLoadSettled.
//
// `?quality=low`, `lite`, `minimal` or `high` in the address forces one (for testing).

export interface QualityProfile {
  name: "minimal" | "lite" | "low" | "high";
  /** Share of the ambient crowd that's actually spawned. */
  crowdScale: number;
  /** Share of doorstep greeters spawned. */
  greeterScale: number;
  /** Share of each enemy archetype's population cap. */
  enemyScale: number;
  shadowMapSize: number;
  /** Shadows with a crisp edge (percentage-closer filtering on a finer map) rather than the wide soft blur. */
  crispShadows: boolean;
  /**
   * The soft shadows are blurred on a copy this many times smaller than the
   * shadow map. The kernel shrinks with it (see GameEngine), so the
   * softness on screen is the same — 4 is an eighth of the blur work of 2.
   */
  shadowBlurScale: number;
  /** Share of the full grass draw distance. Cut-out grass blades are among the most expensive things a phone GPU draws (they defeat its hidden-surface removal), and far grass is mostly lost in the haze. */
  grassRange: number;
  /** Share of the ground's small things kept — grass, flowers, weeds, pebbles and stones (a phone's screen is busy enough with fewer). */
  groundClutter: number;
  /** Share of the full number of raindrops. */
  rainDensity: number;
  /**
   * Share of every effect's particles (fire, magic, sparks, smoke…): each system makes this many of what it would. A phone's GPU pays
   * for every soft, overlapping particle it fills; with a little over half, the effects look the same at a phone's size.
   */
  particleScale: number;
  /** Bloom, sharpening and an HDR buffer (the colour grading stays either way). */
  fancyPostProcessing: boolean;
  /** Multisampled anti-aliasing of the rendered picture (the post-processing renders off-screen, where the canvas's own anti-aliasing doesn't reach). 1 = off. */
  msaaSamples: number;
  /** A light sharpening pass (part of fancyPostProcessing on desktop; on its own here, since it's one cheap pass). */
  sharpen: boolean;
  /** The glow pass that makes lit windows shine at night. */
  glowLayer: boolean;
  /** Largest image texture side; bigger ones are scaled down as they load (0 = no limit). */
  maxTextureSize: number;
  /** Characters keep their normal maps (surface detail). */
  characterNormalMaps: boolean;
  /** Characters keep their metal/roughness maps (2048px each, and hardly visible on a phone). */
  characterMetalMaps: boolean;
  /**
   * Render resolution in device pixels per CSS pixel, capped by the screen's
   * own density. 1 = one pixel per CSS pixel: blurry on a phone's 2-3x
   * screen (or a Retina display), but the cheapest.
   */
  renderScale: number;
  /** The lowest the render scale may drop to, as a last resort when even the least world detail can't hold 30 fps (see PerformanceGovernor). */
  minRenderScale: number;
  /**
   * The most device pixels the picture may have (0 = no limit): the render scale is brought down to fit. A phone's small screen stays
   * at full sharpness; a tablet's big one (an iPad renders 2½ times an iPhone's pixels at the same density) gives a little — its GPU
   * is quicker, but not that much quicker, and the game is limited by the pixels it fills.
   */
  pixelBudget: number;
  /** The world detail level a game starts on (0-4, see GameEngine's DETAIL_LEVELS); the PerformanceGovernor adapts from there. */
  startDetail: number;
  /** The wilds' trees are the real tree models (off: simple cones and lumps, far lighter on memory). */
  treeModels: boolean;
  /** Which of the tree models' copies is drawn: "lod1" (half the leaf cards) or the lighter "lod2" (a quarter). */
  treeDetail: "lod1" | "lod2";
  /** Far off, the trees are their own very sparse copy ("lod3") rather than a stand-in cone or lump. */
  treeFarModels: boolean;
  /** Share of the full distance the far trees are drawn out to. */
  treeFarRange: number;
  /** The house models: drawn in full out to this far (m), their sparser copy beyond, nothing past `modelFar`. */
  modelNear: number;
  modelFar: number;
  /** The shadow map's redrawn every this many frames (2: every other — half the shadow work; the shadows still keep up at 60 fps). */
  shadowRefresh: number;
  /** The soft see-through patches laid on the ground (trodden earth in the yards, dirt on the streets): drawn (each one is overdraw a phone pays for). */
  groundPatches: boolean;
}

const HIGH: QualityProfile = {
  name: "high",
  crowdScale: 1,
  greeterScale: 1,
  enemyScale: 1,
  shadowMapSize: 2048,
  crispShadows: true,
  shadowBlurScale: 2,
  grassRange: 1,
  groundClutter: 1,
  rainDensity: 1,
  particleScale: 1,
  fancyPostProcessing: true,
  msaaSamples: 2, // (the picture's already rendered at 1.5×: 4× on top cost a tenth of the frame rate for edges no smoother to the eye)
  sharpen: true,
  glowLayer: true,
  maxTextureSize: 0,
  characterNormalMaps: true,
  characterMetalMaps: true,
  // Sharp on HiDPI and Retina screens too, without drawing every last Retina pixel (a laptop GPU spends its frame on that); capped by the
  // screen's own density, the PerformanceGovernor gives some back only as a last resort.
  renderScale: 1.25,
  minRenderScale: 0.85,
  // (The game's limited by the pixels it fills: a big or Retina screen gives a little sharpness for its frame rate. Measured: the most reliable gain there is.)
  pixelBudget: 2_100_000,
  // A step below the most: the governor climbs from here only while the frame rate holds (the settings can fix any level).
  startDetail: 2,
  treeModels: true,
  treeDetail: "lod1",
  treeFarModels: true,
  treeFarRange: 1,
  modelNear: 80,
  modelFar: 400,
  shadowRefresh: 2, // (every other frame on a computer too since 2026-11-26: the shadows were ~4.6 ms of a 20 ms frame in Kushtar; no visible difference)
  groundPatches: true,
};
const LOW: QualityProfile = {
  name: "low",
  crowdScale: 0.42, // (0.25 till 2026-11-29: the user found the villages all but empty)
  greeterScale: 0.25,
  enemyScale: 0.4,
  shadowMapSize: 1024,
  // (Crisp on a phone too since 2026-12-22: the soft ones, blurred on a map of 256, showed as stair-steps half a metre wide on the ground.)
  crispShadows: true,
  shadowBlurScale: 4,
  grassRange: 0.55,
  groundClutter: 0.25,
  rainDensity: 0.45,
  particleScale: 0.6,
  fancyPostProcessing: false,
  msaaSamples: 2, // (at the phone's own 2× density, 2× is as smooth to the eye as 4×, at half the buffer memory and fill)
  sharpen: true,
  glowLayer: false,
  maxTextureSize: 1024,
  characterNormalMaps: true,
  characterMetalMaps: true,
  // As sharp as the screen allows, to 2.25× (capped by its own density — a 3× phone's full density cost memory enough to crash it now
  // and then): the governor eases it down only if frames can't hold.
  renderScale: 2.25,
  // Phones stay sharp: the picture never drops below this (the world's detail gives way first).
  minRenderScale: 1.75,
  // (An iPhone landscape at 2× is ~1.5 million — kept whole; an iPad Air's 3.9 million comes to ~1.36×, a 12.9" iPad Pro's ~1.13×:
  // the game is limited by the pixels it fills, and a tablet's GPU isn't 2½ times a phone's.)
  pixelBudget: 1_800_000,
  // The world in full from the start (the governor steps it back if it must).
  startDetail: 4,
  treeModels: true,
  treeDetail: "lod1",
  // Far trees are a twelfth of the leaf cards each: cheap enough for a phone out to a middle distance, and the forests no longer pop in close by.
  treeFarModels: true,
  treeFarRange: 0.8,
  // (The house models in full only close by; their sparse copies out to 200 m. The shadows redrawn every other frame, and none of
  // the see-through patches of trodden earth laid on the ground — overdraw a phone pays for.)
  modelNear: 40,
  modelFar: 200,
  shadowRefresh: 2,
  groundPatches: false,
};

/** After a start that didn't survive: the phone's world as it is — trees, shadows, sharp picture — on less memory. */
const LITE: QualityProfile = {
  ...LOW,
  name: "lite",
  particleScale: 0.5,
  crowdScale: 0.18,
  greeterScale: 0.12,
  enemyScale: 0.33,
  grassRange: 0.42,
  shadowMapSize: 512,
  maxTextureSize: 512,
  characterMetalMaps: false,
  msaaSamples: 2,
  renderScale: 2,
  startDetail: 2,
  treeDetail: "lod2",
};

/** Last resort, when "lite" didn't survive either: a near-empty crowd and the smallest textures. */
const MINIMAL: QualityProfile = {
  ...LOW,
  name: "minimal",
  particleScale: 0.4,
  crowdScale: 0.1,
  greeterScale: 0,
  enemyScale: 0.28,
  grassRange: 0.3,
  shadowMapSize: 512,
  maxTextureSize: 256,
  characterNormalMaps: false,
  characterMetalMaps: false,
  msaaSamples: 1,
  sharpen: false,
  // Still reasonably sharp (a 1x picture on a 3x phone screen looks broken), but light: this profile is the one that has to survive.
  renderScale: 1.25,
  minRenderScale: 1,
  startDetail: 1,
  // (Real trees, plants and stones here too, in their lightest copies: until 2026-12-22 this drew cones and lumps for them, and a phone sent
  // here by one bad start showed a world of blocks from then on.)
  treeDetail: "lod2",
};

/** Set while a game is starting up (and its first moments), cleared once it's running fine. Still set on the next load = that start crashed. */
const UNSETTLED_KEY = "zaza.unsettledStart";
/** How long into play a crash still counts against the start. */
const SETTLE_MS = 20_000;

/** The step down this device has settled on (0 = none), kept between visits. */
const STEP_KEY = "zaza.safeStep";
/** Raised whenever a build makes the start lighter: devices that stepped down under an older build try the full profile once more. */
const STEP_EPOCH = 9; // (9: a phone's keyframes packed, ~60 MB less while it loads; 7: phones build the world lighter — fewer people, foes, grass and ruins, the city put up in smaller steps; 6: the phone crowd cut to four looks, its clips at half the keys, the shaders' source let go — a stepped-down phone tries the full profile again)

/**
 * Set while a game is up in front of the player (not while the page is hidden or closed): still set on the next load, the game crashed
 * mid-play (a phone out of memory, the GPU lost). Two of those and this device starts a step lighter — a safety net for crashes long
 * after the start, which the start's own check (UNSETTLED_KEY) never sees.
 */
const PLAYING_KEY = "zaza.playing";
const MIDGAME_CRASHES_KEY = "zaza.midgameCrashes";
const MIDGAME_CRASHES_TO_STEP = 2;

/** The game is (or isn't) up in front of the player now — see PLAYING_KEY. */
export function markPlaying(on: boolean) {
  try {
    if (on) localStorage.setItem(PLAYING_KEY, "1");
    else localStorage.removeItem(PLAYING_KEY);
  } catch {
    // Storage blocked: no crash memory, no harm.
  }
}

/** The GPU's been lost mid-play (the browser took it back): counted as a crash straight away, the page about to reload. */
export function noteGpuLost() {
  try {
    localStorage.setItem(PLAYING_KEY, "1");
  } catch {
    // As above.
  }
}

/** Whether the last game crashed mid-play often enough (see PLAYING_KEY) to start lighter — the count kept between visits. */
function crashedMidGame(): boolean {
  try {
    if (localStorage.getItem(PLAYING_KEY) !== "1") return false;
    localStorage.removeItem(PLAYING_KEY);
    const crashes = Number(localStorage.getItem(MIDGAME_CRASHES_KEY) ?? "0") + 1;
    if (crashes < MIDGAME_CRASHES_TO_STEP) {
      localStorage.setItem(MIDGAME_CRASHES_KEY, String(crashes));
      return false;
    }
    localStorage.removeItem(MIDGAME_CRASHES_KEY);
    return true;
  } catch {
    return false;
  }
}

function crashedLastTime(): boolean {
  try {
    return localStorage.getItem(UNSETTLED_KEY) === "1";
  } catch {
    return false;
  }
}

/** How far down this device starts: 0 = its own profile, 1 = lite, 2 = minimal. One further each time a start didn't survive. */
function safeStep(): number {
  try {
    const saved = JSON.parse(localStorage.getItem(STEP_KEY) ?? "null") as { step: number; epoch: number } | null;
    let step = saved && saved.epoch === STEP_EPOCH ? saved.step : 0;
    if (crashedLastTime() || crashedMidGame()) {
      step = Math.min(2, step + 1);
      localStorage.setItem(STEP_KEY, JSON.stringify({ step, epoch: STEP_EPOCH }));
      localStorage.removeItem(UNSETTLED_KEY); // counted
    }
    return step;
  } catch {
    return 0;
  }
}

/** A game is about to start building its world. */
export function markLoadStarted() {
  const note = () => {
    try {
      // (Not while the page is out of sight: a phone closes it there without a word — Safari swiped away, another app opened — and each
      // time counted as a crash, sending a healthy phone down to the bare world.)
      if (document.visibilityState === "visible") localStorage.setItem(UNSETTLED_KEY, "1");
      else localStorage.removeItem(UNSETTLED_KEY);
    } catch {
      // Storage blocked: no crash memory, no harm.
    }
  };
  stopWatchingStart?.();
  document.addEventListener("visibilitychange", note);
  stopWatchingStart = () => document.removeEventListener("visibilitychange", note);
  note();
}
let stopWatchingStart: (() => void) | null = null;

/** The world has loaded: once it's been running a little while (`delayMs`), the start counts as having survived. */
export function markLoadSettled(delayMs = SETTLE_MS) {
  const clear = () => {
    stopWatchingStart?.();
    stopWatchingStart = null;
    try {
      localStorage.removeItem(UNSETTLED_KEY);
    } catch {
      // As above.
    }
  };
  if (delayMs > 0) setTimeout(clear, delayMs);
  else clear(); // straight away — this may be the page unloading
}

// Leaving the page normally (closing the tab, a refresh) isn't a crash — a crash never gets this far.
if (typeof window !== "undefined")
  window.addEventListener("pagehide", () => {
    markLoadSettled(0);
    markPlaying(false);
  });

function pickQuality(): QualityProfile {
  if (typeof window === "undefined") return HIGH;
  const forced = new URLSearchParams(window.location.search).get("quality");
  if (forced === "minimal") return MINIMAL;
  if (forced === "low") return LOW;
  if (forced === "high") return HIGH;
  if (forced === "lite") return LITE;
  const step = safeStep();
  if (step >= 2) return MINIMAL;
  const touch = window.matchMedia?.("(pointer: coarse)").matches ?? false;
  const mobileUa = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1); // iPadOS reports itself as a Mac
  const lowMemory = ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) <= 4;
  if (step === 1) return LITE;
  return touch || mobileUa || lowMemory ? LOW : HIGH;
}

export const QUALITY: QualityProfile = pickQuality();

/**
 * The render scale for this screen: the profile's, capped by the screen's own density and by the pixel budget — and the lowest the
 * governor may take it to (never above it).
 */
export function screenRenderScale(): { scale: number; min: number } {
  if (typeof window === "undefined") return { scale: 1, min: 1 };
  let scale = Math.min(QUALITY.renderScale, window.devicePixelRatio || 1);
  if (QUALITY.pixelBudget > 0) {
    const css = Math.max(1, window.innerWidth * window.innerHeight);
    scale = Math.min(scale, Math.max(1, Math.sqrt(QUALITY.pixelBudget / css)));
  }
  return { scale, min: Math.min(QUALITY.minRenderScale, Math.max(1, scale * 0.85)) };
}

/** `count` scaled by `share`, rounded — a group of one or two can thin out to nobody. */
export function scaledCount(count: number, share: number): number {
  return share >= 1 ? count : Math.round(count * share);
}
