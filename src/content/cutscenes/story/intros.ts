// src/content/cutscenes/story/intros.ts
// Who gets a Smash Bros style introduction, and in which scene: the first scene each is in, just before their first line (or at `at`, s
// into the scene, if they've none) — see the "intro" cutscene event. Their name, and who they are in the story.

import type { CutsceneDefinition, CutsceneEvent } from "../../../babylon/cutscenes/types";

const INTROS: Record<string, { actor: string; name: string; title: string; speaker?: string; at?: number }[]> = {
  p1Legend: [
    { actor: "king", name: "J.R. Zaza", title: "The Fire King of Eladoria", speaker: "King Zaza" },
    { actor: "lamousse", name: "La Mousse", title: "The King's right hand", speaker: "La Mousse" },
    { actor: "benjamin", name: "Benjamin Haze", title: "Governor. The King's oldest friend", speaker: "Benjamin Haze" },
  ],
  p1Challenge: [{ actor: "skunk", name: "Jürgen Skunk", title: "The challenger. Seven years in the making", speaker: "Jürgen Skunk" }],
  p2Heir: [{ actor: "chantal", name: "Chantal Zaza", title: "Wife of Prince Cone", speaker: "Chantal" }],
  k1Field: [
    { actor: "clipper", name: "Clipper", title: "Eighteen today. Raised a Cordozar", speaker: "Clipper Zaza" },
    { actor: "snoop", name: "Snoop Cordozar", title: "His brother, in everything but blood", speaker: "Snoop Cordozar" },
  ],
  k1RoyalLetter: [
    { actor: "chronic", name: "Chronic Cordozar", title: "Head of the house that took him in", speaker: "Chronic Cordozar" },
    { actor: "kenny", name: "Kenny Mousse", title: "Inventor, of a sort. La Mousse's blood", speaker: "Kenny Mousse" },
    { actor: "mary", name: "Mary Jane", title: "The girl from Splifford", speaker: "Mary Jane" },
  ],
  k1Knighting: [
    { actor: "sirJeremias", name: "Sir Jeremias Blunt", title: "Of the Holy Royal Knights", speaker: "Sir Jeremias Blunt" },
    { actor: "kingDoobie", name: "Doobie El Hashish", title: "The King of Eladoria", speaker: "King Doobie El Hashish" },
  ],
  k1TheOrder: [{ actor: "sirBobby", name: "Sir Bobby Johnson", title: "Holy Royal Knight. Finest sword in the order, and he'll tell you", speaker: "Sir Bobby Johnson" }],
};

/** The cutscenes with their introductions put in. */
export function withIntros<T extends Record<string, CutsceneDefinition>>(all: T): T {
  for (const [id, intros] of Object.entries(INTROS)) {
    const scene = all[id];
    if (!scene) continue;
    const events: CutsceneEvent[] = intros
      .filter((i) => scene.actors?.some((a) => a.id === i.actor))
      .map((i) => {
        const line = i.speaker ? scene.captions?.find((c) => c.speaker === i.speaker) : undefined;
        return { at: i.at ?? (line ? line.from - 0.05 : 0.8), type: "intro", actor: i.actor, name: i.name, title: i.title };
      });
    (all as Record<string, CutsceneDefinition>)[id] = { ...scene, events: [...(scene.events ?? []), ...events] };
  }
  return all;
}
