// src/content/dialogue/chapterFive.ts
// Chapter Seven's last conversations: Kenny, Mary Jane and Chronic at Kenny's hideout in Ganjagrad while Clipper sets out for High
// Haven — the old man who knew his real name, who has his Budmobile, who told him to come back when he was stronger — and the Dude
// himself, at his lodge. The missions are in content/story/missions.ts, the scenes in content/cutscenes/story/chapterFive.ts.
//
// Voices as ever (see docs/STORY_BIBLE.md): Kenny loud and warm, Mary Jane quiet and honest, Chronic grave, the Dude slow, friendly,
// odd — and he knows far more than he says.

import type { DialogueTree } from "../../types";
import { chat } from "./chat";

export const CHAPTER_FIVE_TREES: Record<string, DialogueTree> = {
  // ---------- While he goes to High Haven, to the Dude ----------
  "k5-kenny-dude": chat("kenny-mousse", "Kenny Mousse", [
    ["An old man on a mountain who stole your ride and knows your name. And you're just... walking up there.", "He borrowed it.", "He's on our side."],
    ["Sure he is. If he turns out to be a ghost too, I don't want to know. And bring HER back. I miss her.", { text: "Deal.", rep: { target: "mousse", amount: 1 } }],
  ]),
  "k5-maryjane-dude": chat("mary-jane", "Mary Jane", [
    ["Your hands still glow when you're angry. I see it, even when you don't.", "I'll keep it in check.", "It's just magic."],
    ["The ghost was right, you know. Don't let it steer you. ...Come back as you."],
  ]),
  "k5-chronic-dude": chat("chronic-cordozar", "Chronic Cordozar", [
    ["Doobie learned his magic in that cave. All of it. ...I served that man for fifteen years and never knew.", "Nobody knew."],
    ["The old ones keep the old secrets, son. If that man in High Haven knows anything, he'll make you work for it."],
  ]),

  // ---------- The Dude, at his lodge ----------
  "k5-dude-lodge": chat("the-dude", "The Dude", [
    ["Look who walked all the way up! You're sweating, man. The mountain does that. I keep asking it to stop.", "You said we'd talk."],
    ["We will. Sit. Tea? It's mostly hot water and a leaf I found. Good leaf, though.", "Where's my Budmobile?", "Just tell me who you are."],
    ["Your ride's by the well, right over there. Not a scratch. Okay — one scratch. A goat had opinions.", "Splifford's gone, Dude. He burned it."],
    ["...I know, kid. I saw the smoke from up here. I'm sorry. Truly. Sit a minute.", "I fought him. With everything I had. He barely noticed."],
    ["Doobie's been at this longer than you've been alive. You don't beat a man like that on your second try. Or your tenth.", "Then how?"],
    ["Patience, Clipper. You've got the sword arm. You've got the spark, now. What you need is the head. Answers come to people who stay alive long enough to hear them.", "That's not an answer."],
    ["No. It's advice. The answers are up there.", "The church on the summit?"],
    ["The Hotbox. Biggest door in Eladoria, and it's shut. Nobody gets in. Not you, not me, not the King — not yet.", "What's inside it?"],
    [
      "Come back when you're stronger and maybe I'll tell you. Till then: fly safe, keep training, and don't trust anybody in a crown. Abide, man.",
      { text: "...Thanks, Dude.", rep: { target: "dude", amount: 5 } },
      "You're a strange old man.",
    ],
  ]),
};
