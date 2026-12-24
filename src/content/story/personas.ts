// src/content/story/personas.ts
// Who he's played as in the story's flashbacks — its first two chapters, long before Clipper: King J.R. Zaza, the fire king, at the
// height of his power; then his son Cone, master of lightning (Clipper's face — "Cone's face", Doobie says later). Each comes with
// his own level, weapons, herbs and magic, ready to fight; nothing of Clipper's own is touched meanwhile, and nothing they earn is
// his (see GameEngine.applyPersona). From the third chapter on he's Clipper again, as the story's always had him.

import type { CharacterSkinId } from "../characters/skins";
import type { MagicElement } from "../magic";
import type { WeaponKind } from "../../types";

export type PersonaId = "jr" | "cone";

export interface PersonaDef {
  /** The name over his health bar. */
  name: string;
  skin: CharacterSkinId;
  level: number;
  /** His weapons (the first in his hand), each at its level. */
  weapons: { kind: WeaponKind; level: number }[];
  magic: MagicElement;
  /** The herbs in his bag as the chapter opens. */
  herbs: { strainId: string; quantity: number }[];
}

export const PERSONAS: Record<PersonaId, PersonaDef> = {
  jr: {
    name: "King J.R. Zaza",
    skin: "jrzaza",
    level: 40,
    weapons: [
      { kind: "fireGreatsword", level: 40 },
      { kind: "broadsword", level: 36 },
    ],
    magic: "fire",
    herbs: [
      { strainId: "ogKush", quantity: 6 },
      { strainId: "weddingCake", quantity: 2 },
      { strainId: "weddingCake", quantity: 3 },
      { strainId: "ironHaze", quantity: 2 },
    ],
  },
  cone: {
    name: "Prince Cone Zaza",
    skin: "ninja",
    level: 30,
    weapons: [
      { kind: "broadsword", level: 30 },
      { kind: "ironGreatsword", level: 26 },
    ],
    magic: "lightning",
    herbs: [
      { strainId: "ogKush", quantity: 5 },
      { strainId: "weddingCake", quantity: 1 },
      { strainId: "weddingCake", quantity: 2 },
    ],
  },
};
