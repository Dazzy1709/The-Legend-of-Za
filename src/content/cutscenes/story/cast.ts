// src/content/cutscenes/story/cast.ts
// Shared pieces for the story's cutscenes: who looks like whom (the skin
// each character is played with), a shorthand for actors, and the places
// scenes are set.

import type { CutsceneActor, CutsceneCaption, Spot } from "../../../babylon/cutscenes/types";
import type { CharacterSkinId } from "../../characters/skins";
import { inSplifford } from "../../world/geography";
import { sampleGroundHeight } from "../../../babylon/world/TerrainBuilder";

/** The model each story character is played with — in cutscenes, as NPCs and as enemies. */
export const LOOKS = {
  clipper: "ninja",
  snoop: "brute", // (the user's Brute: Snoop's own look)
  chronic: "warriorMale",
  mama: "women",
  kenny: "seller",
  papaMousse: "men",
  maryJane: "maryjane",
  steven: "men",
  emily: "women",
  jeremias: "warriorMale",
  olaf: "wizard",
  tim: "timkush",
  aubrey: "aubreygramm",
  manfred: "leonard",
  thug: "adam",
  brute: "leonard",
  doobie: "moggers", // (the vain, elegant one — not a knight's armour)
  chantal: "chantal",
  /** The King's royal guards and heralds. */
  soldier: "royalknight",
  /** The Holy Royal Knights (Clipper's order). */
  holyKnight: "holyroyalknight",
  bobby: "ogbobbyjohnson",
} satisfies Record<string, CharacterSkinId>;

/** A cutscene actor: `actor("tim", LOOKS.tim, spot, { toward: clipperSpot })`. */
export function actor(id: string, skin: CharacterSkinId, at: Spot, options: Omit<CutsceneActor, "id" | "skin" | "at"> = {}): CutsceneActor {
  return { id, skin, at, ...options };
}

/**
 * Lines of dialogue one after another, each shown for as long as it takes
 * to read (about 15 characters a second, at least 2.4 s), from `start`.
 * Returns the captions and when the last one ends.
 */
export function lines(start: number, spoken: [speaker: string | null, text: string, listener?: string][]): { captions: CutsceneCaption[]; end: number } {
  let t = start;
  const captions = spoken.map(([speaker, text, listener]) => {
    const seconds = Math.max(2.4, text.length / 15 + 0.8);
    const caption: CutsceneCaption = { from: t, to: t + seconds - 0.15, text, ...(speaker ? { speaker } : {}), ...(listener ? { listener } : {}) };
    t += seconds;
    return caption;
  });
  return { captions, end: t };
}

/** Facing from one spot to another (0 = north). */
export function yawFrom(from: Spot, to: Spot): number {
  return Math.atan2(to.x - from.x, to.z - from.z);
}

/** A point between two spots (for framing two people talking). */
export function between(a: Spot, b: Spot, y = 1.6): { x: number; y: number; z: number } {
  return { x: (a.x + b.x) / 2, y, z: (a.z + b.z) / 2 };
}

/** Story places in Splifford (east, north from its square). */
export const SP = {
  door: inSplifford(-14, 15.4),
  frontYard: inSplifford(-14, 11),
  lane: inSplifford(-8, 4),
  square: inSplifford(0, 4),
  eastExit: inSplifford(40, 4),
  mousseFront: inSplifford(16, 15),
  shed: inSplifford(25, 25),
  quay: inSplifford(-28, -6),
  pierMid: inSplifford(-40, -6),
  pierEnd: inSplifford(-52, -6),
  jetty: inSplifford(-36, -18.5),
  maryJane: inSplifford(-10, -15),
};

/** A camera point `up` metres above the ground at a spot (Splifford sits higher than the capital). */
export function above(spot: Spot, up: number): { x: number; y: number; z: number } {
  return { x: spot.x, y: sampleGroundHeight(spot.x, spot.z) + up, z: spot.z };
}

/** `spot` moved `east` and `north` metres. */
export function offset(spot: Spot, east: number, north: number): Spot {
  return { x: spot.x + east, z: spot.z + north };
}
