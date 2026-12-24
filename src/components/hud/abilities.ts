// src/components/hud/abilities.ts
// Each magic's abilities as the HUD shows them — a name and an icon for each slot — shared by the ability bar (a computer's) and the
// touch screen's ability buttons (MagicBar).

import type { AbilitySlot } from "../../babylon/player/PlayerController";
import type { MagicElement } from "../../content/magic";

export type Icon =
  | "orb"
  | "bolt"
  | "field"
  | "storm"
  | "spikes"
  | "freeze"
  | "iceball"
  | "blades"
  | "dash"
  | "sphere"
  | "leaves"
  | "burst"
  | "tornado"
  | "wings"
  | "meteor"
  | "beam"
  | "pull"
  | "clock"
  | "dome"
  | "blink"
  | "float";

/** Each magic's abilities: what each is called and its icon. */
export const ABILITIES: Record<MagicElement, Partial<Record<AbilitySlot, [string, Icon]>>> = {
  haze: { attack: ["Pull · again, any time: Push", "pull"], second: ["Beam", "beam"], jump: ["Float", "float"] },
  fire: { attack: ["Fire spiral", "orb"], second: ["Slam (in the air)", "meteor"], third: ["Flamethrower", "orb"], jump: ["Fire blast & wings", "wings"] },
  lightning: { attack: ["Lightning beam", "bolt"], second: ["Lightning cage", "field"], third: ["Storm", "storm"], jump: ["Jump", "float"] },
  ice: { attack: ["Ice spikes", "spikes"], second: ["Freezing orb · frozen floor", "freeze"], third: ["Ice eruption (from every frozen floor)", "iceball"], jump: ["Jump · freeze", "float"] },
  wind: { attack: ["Wind barrier — slashes over a great cone", "blades"], second: ["Dash", "dash"], third: ["Wind sphere", "sphere"], jump: ["Float", "float"] },
  grass: { attack: ["Leaf storm", "leaves"], second: ["Root burst", "burst"], third: ["Leaf cyclone", "tornado"], jump: ["Jump", "float"] },
  kush: {
    attack: ["Poison orb · again: blink to it", "orb"],
    second: ["Stop time", "clock"],
    third: ["Spirit dome · in it: blink across (once)", "dome"],
    jump: ["Float", "float"],
  },
};
