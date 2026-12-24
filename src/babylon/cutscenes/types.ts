// src/babylon/cutscenes/types.ts
// What a cutscene is. Every cutscene — the load-in swirl, a story beat,
// a boss intro — is one of these: a camera move over time, optional
// subtitles, an optional cast of actors (characters who appear just for
// the scene: walking, talking, fighting, falling), and an optional
// timeline of events (fades, sounds, story flags, lines over characters'
// heads, what the actors do...). The shot builders in
// content/cutscenes/shots/ make the camera part; new event types are
// added here and handled in GameEngine.handleCutsceneEvent.

import type { Vector3 } from "@babylonjs/core";
import type { HumanoidAnimation } from "../../content/animations/humanoidAnimations";
import type { CharacterSkinId } from "../../content/characters/skins";
import type { WeaponKind } from "../../types";

/** A ground position (x east, z north). */
export interface Spot {
  x: number;
  z: number;
}

/**
 * Someone who appears just for a cutscene — a story character, a soldier,
 * Clipper himself (with the player hidden). Loaded before the scene
 * starts, gone when it ends.
 */
export interface CutsceneActor {
  id: string;
  /** Its look — or "ghost": the Haze Ruins' ghost (babylon/characters/GhostFigure — it glides rather than walks, and has no clips). */
  skin: CharacterSkinId | "ghost";
  /** Not there as the scene opens (an "appear" event brings it in). */
  absent?: boolean;
  at: Spot;
  /** Which way they face (atan2(dx, dz): 0 = north/+z). Or `toward` a spot. */
  yaw?: number;
  toward?: Spot;
  /** What they're doing when the scene opens (default idle). */
  anim?: HumanoidAnimation;
  /** Their size (1 = full grown; a child is smaller). */
  scale?: number;
  /** A melee weapon in their right hand (a knight's sword, Clipper's blade). */
  weapon?: WeaponKind;
  /** Clipper's own blade in his hand in this scene (he's empty-handed in the scenes otherwise — he talks, he doesn't brandish). */
  drawn?: boolean;
}

/** An ArcRotateCamera pose: angles and distance around a look-at point. */
export interface OrbitPose {
  alpha: number;
  beta: number;
  radius: number;
  target: Vector3;
}

/** A line shown at the bottom of the screen (seconds from the cutscene's start). */
export interface CutsceneCaption {
  from: number;
  to: number;
  speaker?: string;
  text: string;
  /** Who the line is said to (a speaker's name): the camera frames it over their shoulder, and the two face each other. */
  listener?: string;
}

/** Something that happens at a moment in a cutscene (`at`, seconds from its start). */
export type CutsceneEvent = { at: number } &
  /** Fade the screen to black (opacity 1) or back (0). */
  (
    | { type: "fade"; opacity: number; durationMs: number }
    /** Play a sound from content/audio/sounds.ts. */
    | { type: "sound"; soundId: string }
    /** Record a story flag (saved with the game). */
    | { type: "flag"; flag: string }
    /** A speech bubble over a named NPC, or over a cutscene actor. */
    | { type: "say"; npcId?: string; actor?: string; text: string; seconds?: number }
    /** An actor plays an animation (looping by default; one-shots like a death hold their last pose). */
    | { type: "act"; actor: string; anim: HumanoidAnimation; loop?: boolean }
    /** An actor walks (or runs) to a spot over `seconds`, then goes idle (or plays `then`). */
    | { type: "move"; actor: string; to: Spot; seconds: number; run?: boolean; then?: HumanoidAnimation; gait?: HumanoidAnimation }
    /** An actor is put straight at a spot (under a fade to black: a cut to another place). */
    | { type: "place"; actor: string; to: Spot; toward?: Spot }
    /** An actor turns to face a spot (or a yaw). */
    | { type: "face"; actor: string; toward?: Spot; yaw?: number }
    /** An actor disappears (walked off, left the scene) — only ever out of the camera's sight. (The ghost fades away, even in sight.) */
    | { type: "hide"; actor: string }
    /** An actor that wasn't there (see CutsceneActor.absent) is: the ghost fading in. */
    | { type: "appear"; actor: string }
    /** A character's first time on screen, Smash Bros style: the scene holds, the camera flies to them, their name and place in the story fill the screen. */
    | { type: "intro"; actor: string; name: string; title: string }
    /** A colour over the whole picture — a flashback's warm, faded sepia (opacity 1), or back to normal (0). */
    | { type: "tint"; opacity: number; durationMs: number }
  );

/** Broad kinds, for organising and for future players (in-engine, video...). */
export type CutsceneKind = "system" | "story" | "ambient";

export interface CutsceneDefinition {
  id: string;
  kind: CutsceneKind;
  durationSeconds: number;
  /** Black bars top and bottom. */
  letterbox: boolean;
  /** Space / Enter / Escape jumps to the end. */
  skippable: boolean;
  /**
   * The camera at `t` (0 at the start, 1 at the end). `end` is the
   * gameplay camera the cutscene hands over to; returning exactly `end`
   * at t = 1 (with motion easing to a stop) makes the handover seamless.
   */
  camera: (t: number, end: OrbitPose) => OrbitPose;
  /** Spoken lines / narration, shown as subtitles. */
  captions?: CutsceneCaption[];
  /** Timed events. */
  events?: CutsceneEvent[];
  /** Characters who appear for this scene only. */
  actors?: CutsceneActor[];
  /** Named NPCs kept out of sight while it plays (an actor stands in for them, or they're simply elsewhere). */
  hideNpcs?: string[];
  /** Hide the player while it plays (a "clipper" actor plays him). */
  hidePlayer?: boolean;
  /** Where the player stands once it's over (set as it starts, so the camera hands over to him there). */
  playerAt?: Spot & { yaw?: number };
  /** How long its last stretch glides into the gameplay camera (seconds) — the close-ups on speakers stop before it. */
  handoverSeconds?: number;
  /** Coming in close on whoever's speaking (see CutsceneDirector) — on by default for story scenes; false keeps to the shot throughout. */
  conversationCamera?: boolean;
  /** Sets the world clock as it starts (0 sunrise, 0.25 noon, 0.5 sunset, 0.75 midnight) — a night raid, a dawn departure. */
  timeOfDay?: number;
  /** Seen from far up over the land: the haze thinned for it, and the camera left where the shot puts it (nothing "in the way" this far off). */
  aerial?: boolean;
  /** Townsfolk out of sight while it plays within `radius` of a spot (a village the scene empties, or stages with its own actors). */
  hideCrowdsNear?: Spot & { radius: number };
}

/** The staging options every shot builder passes straight through. */
export type CutsceneStaging = Pick<CutsceneDefinition, "actors" | "hideNpcs" | "hidePlayer" | "playerAt" | "timeOfDay" | "hideCrowdsNear">;
