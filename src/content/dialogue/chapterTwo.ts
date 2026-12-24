// src/content/dialogue/chapterTwo.ts
// Chapter Four's conversations: "The Training" — Clipper wants to get
// better with the sword and clear his head after Hashbury; Snoop tells him
// about the Battle Area, and Kenny makes a plan of it: Dankonia first, for
// healing and supplies, then the Lost Haze Ruins, to wake the magic in him,
// and only then the Battle Area. The missions that use them are in
// content/story/missions.ts, the scenes between them in
// content/cutscenes/story/chapterTwo.ts (and chapterFour.ts, chapterFive.ts).
//
// Voices as in Chapter One (see docs/STORY_BIBLE.md): Chronic grave and
// fatherly, Snoop teasing but loyal, Kenny loud and warm, the Dude slow,
// friendly, odd — and he knows far more than he says.

import type { DialogueTree } from "../../types";
import { chat } from "./chat";

export const CHAPTER_TWO_TREES: Record<string, DialogueTree> = {
  // ---------- The Training ----------
  "k2-chronic-train": chat("chronic-cordozar", "Chronic Cordozar", [
    ["You're up before the roosters. Couldn't sleep either?", "I keep seeing Hashbury.", "Not really."],
    ["Then say what's on your mind, son. All of it. You've had that look since you came home.", "I want to get better with the sword. Much better."],
    ["Better? You cut down a squad of Holy Royal Knights on your first day.", "And next time they'll send twice as many. I need to be ready. And my head's a mess — I need to clear it."],
    ["...Hm. Fighting to clear your head. Your grandfather used to say the same thing.", "So where do I go?"],
    ["Ask Snoop. He's been out west more often than he lets his mother know. He'll tell you where.", "Snoop? Really?"],
    ["Go on. And Clipper — whatever you find out there, it's only a place to get strong. Don't let it make you cruel.", { text: "I won't. I promise.", rep: { target: "cordozar", amount: 3 } }],
  ]),
  "k2-snoop-battle-area": chat("snoop", "Snoop Cordozar", [
    ["Father sent you, didn't he? He knows about my little trips. Of course he knows. He knows everything.", "Trips where?"],
    ["The Battle Area. West across the river, out past the fields — an old walled city. Nobody's lived there for a hundred years.", "Why not?"],
    ["Because of what moved in. Couchers, kushers, hazers — sooner or later every wild gang in Eladoria ends up behind those walls.", "That's it?"],
    [
      "...And the mutants. Men once, they say, before they ate the wrong patch in the bog. Big as houses. The grannies in Hashbury still call them the demons behind the wall.",
      "Ghost stories again.",
      "Sounds like fun.",
    ],
    [
      "Ghost stories with teeth. The gate only opens for the Survival Challenge: you go in, it shuts behind you, and they come in waves. Round after round — and at the end, the big one.",
      "And if the big one wins?",
    ],
    ["Then you crawl out with what you learned and a quarter of the gold. Start with the Beginner trial. I mean it. Even you.", "I'll start small.", "Small is boring."],
    ["But not yet, Clip. Not with just a sword. The things behind that wall throw fire. See Kenny first — he's been cooking up a plan since you got home.", "Kenny has a plan?"],
    ["I know. I was scared too. Go on — let him fuss over you. It makes him feel useful.", "Fine. Kenny first."],
  ]),
  "k2-snoop-wait": chat("snoop", "Snoop Cordozar", [["Kenny's by his barn, with his plan. Go — and when you do get to the wall, start with the Beginner trial. Don't make me tell Mama."]]),
  "k2-kenny-dankonia": chat("kenny-mousse", "Kenny Mousse", [
    ["Training? Out at the Battle Area? Brother, you're going to die. I JUST gave you a flying machine.", "Relax, Kenny.", "That's why I'm training."],
    ["I'm not relaxing. I'm PLANNING. Three stops, in this order. Number one: fly south to Dankonia. The lake town. Healers, parks, the works.", "Dankonia. Why there?"],
    ["Their Headshop sells steel the capital's never even heard of. And stock up with their dealers — proper leaves. Where you're going, you'll eat them like candy.", "Fine. Number two?"],
    ["Number two. The Lost Haze Ruins. South-west, past Hashenza, out where everything turns to sand. Grandpa La Mousse talked about them for hours.", "Kenny. Those are stories."],
    ["Stories with a PLACE. A whole city, half buried — and a cave where they say magic was born. You go down there, you wake up whatever's sleeping in you.", "And if nothing's sleeping in me?"],
    ["Then you come back with a tan. But Snoop's right — the stuff behind that wall throws fire. You want something to throw back.", "And number three?"],
    [
      "THEN the Battle Area. Steel, leaves, magic — then you go and get good. In that order. And bring her back without a scratch.",
      { text: "No promises.", rep: { target: "mousse", amount: 2 } },
      "Not one scratch.",
    ],
  ]),
  "k2-kenny-wait": chat("kenny-mousse", "Kenny Mousse", [["Stop one: Dankonia. South. The lake town. Headshop for steel, the dealers for leaves. Then the ruins. Then the wall. Go!"]]),
  "k2-kenny-ruins": chat("kenny-mousse", "Kenny Mousse", [
    ["Stop two! Past Hashenza, then keep going till everything's sand. Can't miss it — well, everyone else has, for two hundred years.", "Any advice?"],
    ["Grandpa said the mages there don't talk. They just throw things. Glowing things. Duck a lot.", { text: "Duck a lot. Got it.", rep: { target: "mousse", amount: 1 } }],
  ]),

  // ---------- The Dude (his word in High Haven, once he's been there) ----------
  "k2-dude-after": chat("the-dude", "The Dude", [["Training's going good? You look stronger. Or taller. One of those. Come back when you're ready, man."]]),
};
