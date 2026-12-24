// src/content/story/types.ts
// The shape of the story: chapters made of missions, missions made of
// objectives done one after another. See missions.ts for the story itself
// and babylon/story/MissionManager.ts for how it's played.

import type { EnemyArchetypeId } from "../../babylon/combat/CombatConfig";
import type { CutsceneId } from "../cutscenes";
import type { CharacterSkinId } from "../characters/skins";
import type { VoiceId } from "../dialogue/barks";
import type { PersonaId } from "./personas";

/** Enemies a mission puts in a particular place (an ambush, a camp, a boss and his men). */
export interface Squad {
  /** Who fights on his side against them (they don't count toward beating the squad, can't be brought down, and go when the next scene starts). */
  allies?: Squad["members"];
  /** They come for him as soon as they're placed (out of the fields, down the road) rather than waiting where they stand. */
  charge?: boolean;
  members: {
    /** An enemy archetype id (combat/CombatConfig.ts). */
    archetype: EnemyArchetypeId;
    x: number;
    z: number;
    /** A different look or voice from the archetype's (a royal soldier, an Opp). */
    skin?: CharacterSkinId;
    voice?: VoiceId;
    /** 1 = the top of the usual range (a lieutenant, a boss). */
    levelBonus?: number;
    /** The name over their head, if not the archetype's ("Holy Royal Knight"). */
    name?: string;
    /** A fixed level: a story fight is as hard as it's written, whatever the player's level (they can go and get stronger first). */
    level?: number;
    /** Levels above the player instead (fewest, most — rolled as they're placed): a fight that keeps up with him (the Holy Royal Knights). */
    above?: [number, number];
    /** Doesn't die here: beaten down to `below` of its health it says `line` and runs for it (it counts as beaten). */
    flee?: { below: number; line: string };
    /** Its pace × this (a chase he's meant to be able to outrun). */
    pace?: number;
  }[];
}

export type ObjectiveKind =
  /** Talk to a named NPC (their id in the city's placements). It's done once the conversation is over. `dialogue` picks the conversation. */
  | { kind: "talk"; npcId: string; text: string; dialogue?: string }
  /** Rest at a safe house. */
  | { kind: "rest"; text: string }
  /** Get on the Budmobile. */
  | { kind: "ride"; text: string }
  /** Defeat enemies: a mission's own `squad` (only they count), or any `count` of them out in the wilds. */
  | { kind: "defeat"; count?: number; squad?: Squad; text: string; marker?: { x: number; z: number } }
  /** Reach a place. */
  | { kind: "goTo"; x: number; z: number; radius: number; text: string }
  /** Buy something: a weapon at a Headshop, or a healing herb from a dealer. `at` is the shop's door (an NPC id) for the minimap's marker. */
  | { kind: "buy"; what: "weapon" | "herb"; at: string; text: string }
  /** Use a place in a town: rest at a Coffeeshop, or look over the challenges in a Stoners Hall. `at` is its door (an NPC id) for the minimap. */
  | { kind: "visit"; place: "coffee" | "feats"; at: string; text: string }
  /** Finish a Survival Challenge trial at the Battle Area (any but Endless — they all end in a boss). */
  | { kind: "survival"; text: string }
  /** Use something the story put in the world: read a notice, search a chest, open a cage ("Press E to {action} {label}"). */
  | { kind: "interact"; id: string; label: string; action: string; x: number; z: number; text: string }
  /**
   * A one-on-one with a boss inside a ring of light (`arena`) neither he nor anyone else can leave or enter: done once the boss is
   * down to `until` of his health (the story takes it from there — he's never beaten outright). `allies` fight beside him in the
   * ring (Aubrey's friends): it's done once they're beaten too (dead, or fled — see Squad's `flee`).
   */
  | { kind: "boss"; boss: Squad["members"][number]; allies?: Squad["members"]; arena: { x: number; z: number; radius: number }; until: number; text: string }
  /** Wake his magic: the Haze Cave's skull filled and his power chosen (done at once if he has one already). */
  | { kind: "magic"; text: string }
  /** Get away: out past `radius` of (x, z), with a squad after him (they give up once he's out). */
  | { kind: "escape"; x: number; z: number; radius: number; squad: Squad; text: string };

export type Objective = ObjectiveKind & {
  /** Plays as this objective begins (the scene that sets it up) — or several, one after another. */
  cutscene?: CutsceneId | CutsceneId[];
};

/** Where a character stands while a mission is on (and afterwards, until a later mission moves them) — or "hidden" (not in the world). */
/** Or "default": back where the world has them (after a flashback put them out of it). */
export type CastSpot = { x: number; z: number; yaw?: number; dialogue?: string } | "hidden" | "default";

export interface MissionDef {
  id: string;
  chapter: string;
  title: string;
  objectives: Objective[];
  rewards: { xp: number; gold: number };
  /** Played when the mission begins / once it's done. */
  startCutscene?: CutsceneId;
  endCutscene?: CutsceneId;
  /** Story flags set when it's completed. */
  setsFlags?: string[];
  /** Who's where from this mission on (the story moves people between Splifford and the capital). `dialogue` is what they say when you talk to them meanwhile. */
  cast?: Record<string, CastSpot>;
  /** Who he's played as (the story's flashbacks — see personas.ts); unset: Clipper himself. */
  persona?: PersonaId;
  /** Failed if he falls: he's back here (facing `yaw`) and the mission starts over from its first objective, its scenes again too. */
  restartOnDeath?: { x: number; z: number; yaw: number };
}
