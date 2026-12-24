// src/content/dialogue/chapterFour.ts
// Chapter Four's conversations: "The Future King" — Kenny, Mary Jane and Chronic waiting at Kenny's hideout in Ganjagrad while
// Clipper goes to meet Aubrey Gramm. The missions that use them are in
// content/story/missions.ts, the scenes between them in content/cutscenes/story/chapterFour.ts.
//
// Voices as ever (see docs/STORY_BIBLE.md): Kenny loud and warm, Mary Jane quiet and honest, Chronic grave — and grieving now.

import type { DialogueTree } from "../../types";
import { chat } from "./chat";

export const CHAPTER_FOUR_TREES: Record<string, DialogueTree> = {
  // ---------- While he goes to meet Aubrey ----------
  "k4-kenny-wait": chat("kenny-mousse", "Kenny Mousse", [
    ["South side of town, outside the walls. If he so much as sneezes funny, you run. Promise me.", "I'll be careful.", "I don't run."],
    ["...Yeah. That's what I'm afraid of.", { text: "Keep the door locked.", rep: { target: "mousse", amount: 1 } }],
  ]),
  "k4-maryjane-wait": chat("mary-jane", "Mary Jane", [["You don't have to prove anything to that man. Not to him, not to anyone. ...Just come back."]]),
  "k4-chronic-wait": chat("chronic-cordozar", "Chronic Cordozar", [["Eyes open, son. And if it's a trap — and it is — don't stay in it out of pride."]]),
};
