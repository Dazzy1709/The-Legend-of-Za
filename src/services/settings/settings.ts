// src/services/settings/settings.ts
// Player preferences (controls, sound, graphics). These belong to the
// device, not the save, so they're kept in this browser's storage. Add a
// setting by adding it to GameSettings and DEFAULT_SETTINGS, then apply it
// in GameEngine.applySettings.

/** "auto": the game sets the graphics itself and adapts them to hold 60 fps. The others are fixed; "custom" is any mix of the options. */
export type GraphicsPreset = "auto" | "low" | "medium" | "high" | "ultra" | "custom";

/** The graphics options that cost the most — each applied at once, no reload. */
export interface GraphicsSettings {
  preset: GraphicsPreset;
  /** Sharpness: a share (0.5–1) of the screen's own pixel density (capped at 2x). */
  resolution: number;
  /** How far the world is drawn in full — forests, house details (0–4). */
  viewDistance: number;
  /** Grass: 0 none, 1 near, 2 far. */
  grass: number;
  shadows: boolean;
  /** Anti-aliasing: 1 off, 2 or 4 samples. */
  antialiasing: number;
  /** Bloom and sharpening. */
  effects: boolean;
}

/** The fixed presets (Auto keeps the game's own, adaptive choice). */
export const GRAPHICS_PRESETS: Record<"low" | "medium" | "high" | "ultra", Omit<GraphicsSettings, "preset">> = {
  low: { resolution: 0.6, viewDistance: 0, grass: 0, shadows: false, antialiasing: 1, effects: false },
  // A gentle step up from Low — shadows and some grass, but no anti-aliasing and hardly more pixels (those two cost a weak graphics chip the most).
  medium: { resolution: 0.6, viewDistance: 1, grass: 1, shadows: true, antialiasing: 1, effects: false },
  high: { resolution: 0.85, viewDistance: 3, grass: 2, shadows: true, antialiasing: 2, effects: true },
  ultra: { resolution: 1, viewDistance: 4, grass: 2, shadows: true, antialiasing: 4, effects: true },
};

export interface GameSettings {
  /** Mouse / drag look speed, 0.25–3 (1 = default). */
  lookSensitivity: number;
  /** Moving the mouse up looks down. */
  invertLookY: boolean;
  /** Seen through Clipper's own eyes (first person) rather than from behind him. */
  firstPerson: boolean;
  /** How far behind him the camera sits (m, 4–14). */
  cameraDistance: number;
  /** The auto-lock: a swing turns to a foe close by, a spell or a staff's shot to the one by the crosshair (see PlayerController). */
  autoAim: boolean;
  /** 0–1. */
  masterVolume: number;
  graphics: GraphicsSettings;
}

export const DEFAULT_SETTINGS: GameSettings = {
  lookSensitivity: 1,
  invertLookY: false,
  firstPerson: false,
  cameraDistance: 6.5,
  autoAim: true,
  masterVolume: 0.8,
  graphics: { preset: "auto", ...GRAPHICS_PRESETS.high },
};

const KEY = "zaza.settings";

export function loadSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const stored = JSON.parse(raw) as Partial<GameSettings>;
    // (The old default, 9.5 m, kept by everyone who saved any setting: the closer, Dark Souls-like view is the default now.)
    if (stored.cameraDistance === 9.5 || stored.cameraDistance === 6 || stored.cameraDistance === 7.5) stored.cameraDistance = DEFAULT_SETTINGS.cameraDistance; // (the old defaults: the view's further back now)
    return { ...DEFAULT_SETTINGS, ...stored, graphics: { ...DEFAULT_SETTINGS.graphics, ...stored.graphics } };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function storeSettings(settings: GameSettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // not remembered, still applied
  }
}
