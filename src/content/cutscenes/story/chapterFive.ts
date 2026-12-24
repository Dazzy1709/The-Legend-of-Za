// src/content/cutscenes/story/chapterFive.ts
// Chapter Five: The Chosen — the user's plot (see docs/STORY_BIBLE.md), on Kenny's second stop:
//  - the Lost Haze Ruins: Clipper looks for the truth about magic among the ruins; its mages won't let him. They all keep looking at
//    one place — the cave;
//  - the cave is empty. No mages — only a pale figure at the back, facing the skull. He means to fight it; it turns (all at once),
//    and he runs — and it's already in front of him, in the way out. It tells him of the place, its history and the magic behind it,
//    asks why he's come (Hashbury; to stop the Doobie family) and warns him off sour feelings. It is the ancient sorcerer, son of the
//    man who founded magic; only the chosen can see him. It tells him how to wake the skull, and is gone;
//  - his magic woken, it comes back: he carries an aura it remembers. A student it once taught, with Kush and no morals at
//    all: Doobie El Hashish. He can't beat that yet — power grows with use. Go and use it (the Battle Area, next);
//  - out of the cave, Aubrey Gramm and his friends, there to train. The first meeting: he knows the wanted face, and whose blood it
//    is, and means to trade him to the King. The fight; he grants the win, and promises to kill him next time.
// And the story's end so far: High Haven, the Dude.

import type { CutsceneDefinition } from "../../../babylon/cutscenes/types";
import { orbitShot } from "../shots/orbit";
import { pathShot } from "../shots/path";
import { sequence } from "../shots/sequence";
import { LOST_RUINS, RUINS_LAYOUT } from "../../world/geography";
import { HIGH_HAVEN } from "../../world/giant";
import { DUDE_SPOT, HAZE_CAVE, RUINS_AMBUSH } from "../../story/places";
import type { CutsceneActor, Spot } from "../../../babylon/cutscenes/types";
import { LOOKS, above, actor, between, lines, offset, yawFrom } from "./cast";

/** An orbit's angle for a camera standing toward `bearing` from what it looks at (ArcRotateCamera's alpha). */
const facing = (bearing: number) => Math.PI / 2 - bearing;
/** The ghost (see babylon/characters/GhostFigure): it glides, it fades — "The Ghost" in the captions. */
const ghost = (at: Spot, options: Omit<CutsceneActor, "id" | "skin" | "at"> = {}): CutsceneActor => ({ id: "ghost", skin: "ghost", at, ...options });
const G = HAZE_CAVE;

// =====================================================================
// Whispers in the sand
// =====================================================================

const AVENUE = { x: LOST_RUINS.center.x + 72, z: RUINS_LAYOUT.wayZ };
const AHEAD = { x: LOST_RUINS.center.x + 20, z: RUINS_LAYOUT.wayZ };
const search = lines(0.8, [
  [null, "The ruins went on and on. Streets of sand, columns holding up nothing, blue crystal growing out of the stone."],
  ["Clipper Zaza", "...A whole city. Gone."],
  ["Clipper Zaza", "Somebody built all of this with magic. Somebody knew how it works."],
  ["Clipper Zaza", "And somebody here still does."],
  [null, "Between the columns, robes moved. The mages had seen him."],
  ["Clipper Zaza", "...Or they'll just throw glowing things at me. Kenny did warn me."],
]);
const SEARCH_END = search.end + 0.8;

export const K5_SEARCH: CutsceneDefinition = {
  ...sequence(
    "k5Search",
    [
      // Low along the avenue, over his shoulder, toward the heart of the ruins.
      pathShot({
        id: "k5-search-avenue",
        seconds: search.captions[1].from,
        handover: false,
        keys: [
          { position: above(offset(AVENUE, 14, 4), 4.5), lookAt: above(AHEAD, 4) },
          { position: above(offset(AVENUE, 5, 2), 2.4), lookAt: above(AHEAD, 2.5) },
        ],
      }),
      orbitShot({
        id: "k5-search-him",
        seconds: SEARCH_END - search.captions[1].from,
        focus: above(AVENUE, 1.6),
        radius: 6,
        beta: 1.35,
        fromAngle: facing(-Math.PI / 2) + 0.5,
        sweep: -0.9,
      }),
    ],
    {
      actors: [actor("clipper", LOOKS.clipper, offset(AVENUE, 6, 0), { toward: AHEAD, weapon: "broadsword" })],
      hidePlayer: true,
      playerAt: { ...AVENUE, yaw: yawFrom(AVENUE, AHEAD) },
      timeOfDay: 0.4,
    },
  ),
  captions: search.captions,
  events: [{ at: 0.4, type: "move", actor: "clipper", to: AVENUE, seconds: 3.2 }],
};

// =====================================================================
// The cave
// =====================================================================

const DOWN = { x: G.roadTop.x - 30, z: G.roadTop.z };
const cave = lines(0.8, [
  ["Clipper Zaza", "They're not guarding the city. There's nothing left of it to guard."],
  ["Clipper Zaza", "But they keep looking at the same place. Every one of them."],
  [null, "A road sloped down into the ground between walls of sandstone — down into the dark."],
  ["Clipper Zaza", "...The cave. Whatever this place is hiding, it's down there."],
]);
const CAVE_END = cave.end + 0.8;

export const K5_CAVE: CutsceneDefinition = {
  ...sequence(
    "k5Cave",
    [
      orbitShot({
        id: "k5-cave-top",
        seconds: cave.captions[2].from,
        focus: above(G.roadTop, 1.6),
        radius: 5.5,
        beta: 1.32,
        fromAngle: facing(Math.PI / 2) - 0.6,
        sweep: 0.5,
        handover: false,
      }),
      // Over his shoulder and down the road, into the ground.
      pathShot({
        id: "k5-cave-road",
        seconds: CAVE_END - cave.captions[2].from,
        keys: [
          { position: above(offset(G.roadTop, 5, 2), 2.6), lookAt: above(DOWN, -2) },
          { position: above(offset(G.roadTop, 2, 1), 2.2), lookAt: above(DOWN, -4) },
        ],
      }),
    ],
    {
      actors: [actor("clipper", LOOKS.clipper, G.roadTop, { toward: DOWN, weapon: "broadsword" })],
      hidePlayer: true,
      playerAt: { ...G.roadTop, yaw: yawFrom(G.roadTop, DOWN) },
    },
  ),
  captions: cave.captions,
};

// =====================================================================
// The one who waits
// =====================================================================

const empty = lines(0.6, [
  [null, "No mages. No footsteps. Only the hum of the crystals — and a pale shape at the back of the cave, facing the skull."],
  ["Clipper Zaza", "...Hey. You."],
  ["Clipper Zaza", "I'm talking to you. Turn around."],
]);
const TURN = empty.end + 0.4;
const turned = lines(TURN + 1.2, [
  [null, "It turned. All at once — no feet, no sound."],
  ["Clipper Zaza", "WHAT— what ARE you?!"],
]);
const RUN = turned.end;
/** It's gone — and there, in front of him. */
const GONE = RUN + 0.3;
const THERE = RUN + 1.9;
const blocked = lines(THERE + 0.6, [
  ["Clipper Zaza", "...No. No, no, no.", "The Ghost"],
  ["The Ghost", "There's no outrunning the dead, boy. We don't run. We're simply... already there.", "Clipper Zaza"],
]);
const TALK = blocked.end;
const history = lines(TALK + 0.3, [
  ["The Ghost", "Be still. If I wanted you harmed, you'd never have reached the bottom of the road.", "Clipper Zaza"],
  ["Clipper Zaza", "...What is this place?", "The Ghost"],
  ["The Ghost", "This was Haze. The first city of magic, long before any crown. Its people breathed magic like air.", "Clipper Zaza"],
  ["The Ghost", "Magic isn't a gift, whatever the mages tell you. It's an energy. It lives here — in the ground, the crystals, the dust.", "Clipper Zaza"],
  ["The Ghost", "It gathers in those who can hold it. A few can. Most can't.", "Clipper Zaza"],
  ["The Ghost", "The city fell to its own greed, and the sand took what was left. The energy stayed. It always stays.", "Clipper Zaza"],
  ["The Ghost", "The mages still come. They feel it, the way moths feel a flame. Few of them understand what they're feeling.", "Clipper Zaza"],
  ["The Ghost", "Now. A boy walks into my cave with his sword drawn. Tell me why.", "Clipper Zaza"],
  ["Clipper Zaza", "The King's knights came to Hashbury to kill children. On his order. Doobie El Hashish.", "The Ghost"],
  ["Clipper Zaza", "I want to know everything there is about the Doobie family. And I want to be strong enough to stop them.", "The Ghost"],
  ["The Ghost", "...Anger.", "Clipper Zaza"],
  ["The Ghost", "Take it from one who's had a very long time to think: never let sour feelings take the reins. They ride you off a cliff.", "Clipper Zaza"],
  ["Clipper Zaza", "I know what I'm doing.", "The Ghost"],
  ["Clipper Zaza", "And it's not just anger. That family is an injustice. Somebody has to end it.", "The Ghost"],
  ["The Ghost", "Hm. Somebody always says that.", "Clipper Zaza"],
]);
const who = lines(history.end + 0.4, [
  ["Clipper Zaza", "...Who are you?", "The Ghost"],
  ["The Ghost", "The last sorcerer of Haze. My father was the first to draw magic out of the air. He founded it — all of it.", "Clipper Zaza"],
  ["The Ghost", "Ordinary eyes look straight through me. Only a few have ever seen me. The old books called them the chosen.", "Clipper Zaza"],
  ["Clipper Zaza", "Chosen. ...Chosen for what?", "The Ghost"],
  ["The Ghost", "To wake what sleeps in them. That's why I stay. I guide the chosen to their full power.", "Clipper Zaza"],
  ["The Ghost", "Behind me is the city's heart — the crystal skull. Lay your hand on it, and it will wake.", "Clipper Zaza"],
  ["The Ghost", "Then feed it. Every mage who falls in this cave gives up his magic, and the skull drinks it in.", "Clipper Zaza"],
  ["The Ghost", "Thirty souls, and it will answer you. You'll choose what you become.", "Clipper Zaza"],
  ["The Ghost", "The mages will come back now. They always do. ...Try not to die. It's very dull.", "Clipper Zaza"],
]);
const VANISH = who.end + 0.2;
const after = lines(VANISH + 1.4, [
  ["Clipper Zaza", "Wait— hey! HEY!"],
  [null, "Footsteps on the road above. Voices. The cave was filling again."],
]);
const GHOST_END = after.end + 0.6;
const TALK_AT = between(G.run, G.block);

export const K5_GHOST: CutsceneDefinition = {
  ...sequence(
    "k5Ghost",
    [
      // Behind him, past his shoulder to the pale shape at the back.
      pathShot({
        id: "k5-ghost-back",
        seconds: TURN,
        handover: false,
        keys: [
          { position: above(offset(G.behind, 6, 1.5), 2.2), lookAt: above(G.ghost, 1.6) },
          { position: above(offset(G.behind, 3, 1), 1.9), lookAt: above(G.ghost, 1.7) },
        ],
      }),
      // It turns — and the camera's on its face, pushed in hard.
      pathShot({
        id: "k5-ghost-face",
        seconds: RUN - TURN,
        handover: false,
        keys: [
          { position: above(offset(G.ghost, 3.2, 0.6), 2.2), lookAt: above(G.ghost, 2.1) },
          { position: above(offset(G.ghost, 1.5, 0.2), 2.3), lookAt: above(G.ghost, 2.2) },
        ],
      }),
      // He runs for the way out; low behind him, toward the light — and it's there.
      pathShot({
        id: "k5-ghost-run",
        seconds: TALK - RUN,
        handover: false,
        keys: [
          { position: above(offset(G.behind, -4, 2), 2), lookAt: above(G.block, 1.8) },
          { position: above(offset(G.run, -5, 2), 2), lookAt: above(G.block, 2) },
        ],
      }),
      // Round the two of them as it drifts about him, talking.
      orbitShot({
        id: "k5-ghost-talk",
        seconds: GHOST_END - TALK,
        focus: above(TALK_AT, 1.7),
        radius: 7,
        beta: 1.32,
        fromAngle: facing(Math.PI) + 0.3,
        sweep: 1.4,
      }),
    ],
    {
      actors: [actor("clipper", LOOKS.clipper, G.behind, { toward: G.ghost, weapon: "broadsword", drawn: true }), ghost(G.ghost, { toward: G.skull })],
      hidePlayer: true,
      playerAt: { ...G.run, yaw: yawFrom(G.run, G.skull) },
    },
  ),
  captions: [...empty.captions, ...turned.captions, ...blocked.captions, ...history.captions, ...who.captions, ...after.captions],
  events: [
    { at: 0.1, type: "flag", flag: "ghost-met" },
    { at: empty.captions[1].from, type: "move", actor: "clipper", to: offset(G.behind, -3, 0), seconds: 2.4 },
    // All at once: turned (no turning), and he flinches back.
    { at: TURN, type: "place", actor: "ghost", to: G.ghost, toward: G.behind },
    { at: turned.captions[1].from, type: "act", actor: "clipper", anim: "headHit" },
    { at: RUN, type: "move", actor: "clipper", to: G.run, seconds: 1.6, run: true },
    { at: GONE, type: "hide", actor: "ghost" },
    { at: GONE + 1.1, type: "place", actor: "ghost", to: G.block, toward: G.run },
    { at: THERE, type: "appear", actor: "ghost" },
    { at: THERE + 0.3, type: "act", actor: "clipper", anim: "walkBackward" },
    { at: THERE + 0.9, type: "act", actor: "clipper", anim: "idle" },
    { at: THERE + 1, type: "face", actor: "clipper", toward: G.block },
    // Drifting round him as it talks.
    { at: history.captions[2].from, type: "move", actor: "ghost", to: G.drift[0], seconds: 5 },
    { at: history.captions[5].from, type: "move", actor: "ghost", to: G.drift[1], seconds: 6 },
    { at: history.captions[10].from, type: "move", actor: "ghost", to: G.drift[2], seconds: 6 },
    { at: who.captions[1].from, type: "move", actor: "ghost", to: G.drift[3], seconds: 6 },
    { at: who.captions[5].from, type: "face", actor: "ghost", toward: G.skull },
    { at: who.captions[6].from, type: "face", actor: "ghost", toward: G.run },
    { at: VANISH, type: "hide", actor: "ghost" },
    { at: after.captions[0].from, type: "act", actor: "clipper", anim: "reactPointing" },
    { at: GHOST_END - 0.3, type: "flag", flag: "ghost-taught" },
  ],
};

// =====================================================================
// The teacher
// =====================================================================

const teacher = lines(0.8, [
  [null, "The light was still dying in the skull when the cold came back."],
  ["The Ghost", "So. It answered you.", "Clipper Zaza"],
  ["Clipper Zaza", "You again.", "The Ghost"],
  ["The Ghost", "Me again. I had faith you'd manage, you know. You carry an aura I haven't felt in a long time.", "Clipper Zaza"],
  ["The Ghost", "...Someone I remember.", "Clipper Zaza"],
  ["Clipper Zaza", "Who?", "The Ghost"],
  ["The Ghost", "A student of mine, long ago. The most frightening gift I ever saw.", "Clipper Zaza"],
  ["The Ghost", "The first in over a hundred years to master Kush — the spirit realm's own green lightning. All of it.", "Clipper Zaza"],
  ["The Ghost", "And not a single moral to carry it with. Proud. Hungry. He could talk a man into thanking him for the knife.", "Clipper Zaza"],
  ["The Ghost", "That man was Doobie El Hashish.", "Clipper Zaza"],
  ["Clipper Zaza", "...Doobie learned it here.", "The Ghost"],
  ["The Ghost", "Here. From me. I've had a long time to regret it.", "Clipper Zaza"],
  ["Clipper Zaza", "Then tell me how to beat him.", "The Ghost"],
  ["The Ghost", "Beat him? Boy, you woke your magic a minute ago. He's held the Kush since before you were born.", "Clipper Zaza"],
  ["Clipper Zaza", "So that's it?", "The Ghost"],
  ["The Ghost", "I didn't say that. The skull only opens the door. What's behind it grows with use, the way a sword arm does.", "Clipper Zaza"],
  ["The Ghost", "So go and use it. Fight things that want you dead. Learn what it's for, before you ask it to win you anything.", "Clipper Zaza"],
  ["Clipper Zaza", "There's a place out west. Every wild gang in the land ends up behind its wall.", "The Ghost"],
  ["The Ghost", "Then you know where to go. Go carefully, chosen one.", "Clipper Zaza"],
]);
const TEACHER_GONE = teacher.end + 0.2;
const home = lines(TEACHER_GONE + 1.4, [["Clipper Zaza", "...Stop three, then. Kenny's going to lose his mind."]]);
const TEACHER_END = home.end + 0.6;

export const K5_TEACHER: CutsceneDefinition = {
  ...orbitShot({
    id: "k5Teacher",
    seconds: TEACHER_END,
    focus: above(between(G.skull, G.ghostBySkull), 1.8),
    radius: 7,
    beta: 1.3,
    fromAngle: facing(Math.PI / 2) - 0.4,
    sweep: 0.9,
    actors: [actor("clipper", LOOKS.clipper, G.skull, { toward: G.ghostBySkull, weapon: "broadsword" }), ghost(G.ghostBySkull, { toward: G.skull, absent: true })],
    hidePlayer: true,
    // (Handed back a few strides from the skull, facing the way out — right at it, the camera sat in its glow, a white screen.)
    playerAt: { ...offset(G.skull, 18, 0), yaw: yawFrom(G.skull, G.roadTop) },
  }),
  captions: [...teacher.captions, ...home.captions],
  events: [
    { at: 0.6, type: "appear", actor: "ghost" },
    { at: teacher.captions[2].from, type: "face", actor: "clipper", toward: G.ghostBySkull },
    { at: TEACHER_GONE, type: "hide", actor: "ghost" },
    { at: home.captions[0].from, type: "face", actor: "clipper", toward: G.roadTop },
  ],
};

// =====================================================================
// The future king, the first time
// =====================================================================

const A = RUINS_AMBUSH;
const ambush = lines(1.4, [
  [null, "Out of the ground, back into the light — and into the sound of thunder from no cloud at all."],
  ["Tim Kush", "...Aubrey. Look who just crawled out of the ground.", "Aubrey Gramm"],
  ["Aubrey Gramm", "Well, well. Hold on. I know that face. It's on every guard post from here to Kushtar.", "Clipper Zaza"],
  ["Aubrey Gramm", "Clipper Cordozar. The boy from Splifford who cut down the King's own knights.", "Clipper Zaza"],
  ["Clipper Zaza", "Who are you?", "Aubrey Gramm"],
  ["Aubrey Gramm", "Aubrey Gramm. The next King of Eladoria — remember the name. We came out here to train. Old air, old magic. Didn't think it'd bring me you.", "Clipper Zaza"],
  ["Aubrey Gramm", "The Cordozars raised you. Not your blood, though. Zaza blood, they whisper in Kushtar.", "Clipper Zaza"],
  ["Clipper Zaza", "Who whispers that?", "Aubrey Gramm"],
  ["Aubrey Gramm", "People who know where the King keeps his secrets. Cone's boy. Hunted by his own uncle. ...You're worth a great deal, Clipper.", "Clipper Zaza"],
  ["Clipper Zaza", "I don't know what you're talking about.", "Aubrey Gramm"],
  ["Aubrey Gramm", "Doobie wants you more than anything in his kingdom. I bring you to him in chains — and he lets me close. Close enough for a knife.", "Clipper Zaza"],
  ["Clipper Zaza", "...Or we do it together. I want him gone as much as you do.", "Aubrey Gramm"],
  ["Aubrey Gramm", "Together! Ha! Did you hear that, Tim?", "Tim Kush"],
  ["Tim Kush", "I heard it.", "Aubrey Gramm"],
  ["Aubrey Gramm", "No, friend. Kings don't share. Tim. Manfred. Let's take him.", "Clipper Zaza"],
  ["Clipper Zaza", "Your mistake.", "Aubrey Gramm"],
]);
const AMBUSH_END = ambush.end + 0.8;

export const K5_AMBUSH: CutsceneDefinition = {
  ...sequence(
    "k5Ambush",
    [
      // Up out of the road behind him, onto the three of them on the avenue — Aubrey throwing lightning at nothing.
      pathShot({
        id: "k5-ambush-up",
        seconds: ambush.captions[2].from,
        handover: false,
        keys: [
          { position: above(offset(G.roadTop, -8, 2), 1.6), lookAt: above(A.aubrey, 2) },
          { position: above(offset(A.clipper, -5, 2.5), 2.3), lookAt: above(A.aubrey, 1.7) },
        ],
      }),
      orbitShot({
        id: "k5-ambush-talk",
        seconds: AMBUSH_END - ambush.captions[2].from,
        focus: above(between(A.clipper, A.aubrey), 1.6),
        radius: 9,
        beta: 1.3,
        fromAngle: facing(0) + 0.3,
        sweep: -0.7,
      }),
    ],
    {
      actors: [
        actor("clipper", LOOKS.clipper, G.roadTop, { toward: A.aubrey, weapon: "broadsword" }),
        actor("aubrey", LOOKS.aubrey, A.aubrey, { yaw: Math.PI / 2, anim: "mageIdle" }),
        actor("tim", LOOKS.tim, A.tim, { toward: A.aubrey }),
        actor("manfred", LOOKS.manfred, A.manfred, { toward: A.aubrey }),
      ],
      hidePlayer: true,
      playerAt: { ...A.clipper, yaw: yawFrom(A.clipper, A.aubrey) },
      timeOfDay: 0.5,
    },
  ),
  captions: ambush.captions,
  events: [
    { at: 0.2, type: "act", actor: "aubrey", anim: "doobieLightning", loop: false },
    { at: 0.6, type: "move", actor: "clipper", to: A.clipper, seconds: 4 },
    { at: ambush.captions[1].from, type: "face", actor: "tim", toward: A.clipper },
    { at: ambush.captions[1].from + 0.4, type: "face", actor: "manfred", toward: A.clipper },
    { at: ambush.captions[2].from - 0.4, type: "face", actor: "aubrey", toward: A.clipper },
    { at: ambush.captions[2].from, type: "act", actor: "aubrey", anim: "idle" },
    { at: ambush.captions[12].from, type: "act", actor: "aubrey", anim: "reactPointing" },
    { at: ambush.captions[14].from + 1, type: "act", actor: "aubrey", anim: "mageIdle" },
  ],
};

// =====================================================================
// After the fight: a promise
// =====================================================================

const afterFight = lines(1.2, [
  ["Aubrey Gramm", "...Hah. Hah. You hit like a mule, Cordozar. Zaza. Whatever you are.", "Clipper Zaza"],
  ["Aubrey Gramm", "Fine. Today's yours. I'll get mine back — don't you forget it.", "Clipper Zaza"],
  ["Aubrey Gramm", "Tell me one thing. Honestly. Why do you want him gone?", "Clipper Zaza"],
  ["Clipper Zaza", "He sends knights to kill children. Somebody has to stop him.", "Aubrey Gramm"],
  ["Aubrey Gramm", "...A hero. Heroes don't last long in this kingdom.", "Clipper Zaza"],
  ["Clipper Zaza", "And you? What's your reason?", "Aubrey Gramm"],
  ["Aubrey Gramm", "...My mother and father died of a cough nobody would pay to cure. I've been hungry since.", "Clipper Zaza"],
  ["Aubrey Gramm", "I know I'm not the man to lead anyone. I know it. But I won't feel whole till that crown's on my head. It's how I'm made.", "Clipper Zaza"],
  ["Clipper Zaza", "Then stop.", "Aubrey Gramm"],
  ["Aubrey Gramm", "Can't. ...I like you, Zaza. That's a shame — for you.", "Clipper Zaza"],
  ["Aubrey Gramm", "Next time we meet, I kill you. No talk. No mercy.", "Clipper Zaza"],
  ["Manfred", "Come on, Aubrey. I hate sand.", "Aubrey Gramm"],
]);
const LEAVE = afterFight.end + 0.2;
const gone = lines(LEAVE + 2.4, [
  [null, "He watched them go until the sand had them."],
  ["Clipper Zaza", "...Zaza. Why does everyone keep calling me that?"],
]);
const AFTER_END = gone.end + 0.8;
const AUBREY_OFF = offset(A.aubrey, 60, 24);

export const K5_AFTER: CutsceneDefinition = {
  ...orbitShot({
    id: "k5After",
    seconds: AFTER_END,
    focus: above(between(A.clipper, A.aubrey), 1.4),
    radius: 8,
    beta: 1.25,
    fromAngle: facing(Math.PI) + 0.2,
    sweep: 0.6,
    actors: [
      actor("clipper", LOOKS.clipper, A.clipper, { toward: A.aubrey, weapon: "broadsword", drawn: true }),
      actor("aubrey", LOOKS.aubrey, A.aubrey, { toward: A.clipper, anim: "defeatSit" }),
      actor("tim", LOOKS.tim, A.tim, { toward: A.aubrey }),
      actor("manfred", LOOKS.manfred, A.manfred, { toward: A.aubrey }),
    ],
    hidePlayer: true,
    playerAt: { ...A.clipper, yaw: yawFrom(A.clipper, AUBREY_OFF) },
    timeOfDay: 0.54,
  }),
  captions: [...afterFight.captions, ...gone.captions],
  events: [
    // (Sat on the sand where he fell; up again, slowly, before he goes.)
    { at: afterFight.captions[0].from + 0.4, type: "act", actor: "tim", anim: "actLookNervous" },
    { at: afterFight.captions[1].from + 0.5, type: "act", actor: "manfred", anim: "actShakeAnnoyed" },
    { at: afterFight.captions[3].from, type: "act", actor: "clipper", anim: "actAngryGesture" },
    { at: afterFight.captions[6].from + 0.6, type: "act", actor: "tim", anim: "actSad" },
    { at: afterFight.captions[7].from + 0.8, type: "act", actor: "clipper", anim: "actShakeThoughtful" },
    { at: afterFight.captions[8].from, type: "act", actor: "aubrey", anim: "defeatGetUp" },
    { at: afterFight.captions[10].from, type: "act", actor: "aubrey", anim: "actAngryPoint" },
    { at: afterFight.captions[11].from, type: "act", actor: "manfred", anim: "actDismiss" },
    { at: LEAVE, type: "move", actor: "aubrey", to: AUBREY_OFF, seconds: 14 },
    { at: LEAVE + 0.4, type: "move", actor: "tim", to: offset(AUBREY_OFF, 1, -2.4), seconds: 14 },
    { at: LEAVE + 0.6, type: "move", actor: "manfred", to: offset(AUBREY_OFF, 1, 2.4), seconds: 14 },
    { at: LEAVE + 0.5, type: "face", actor: "clipper", toward: AUBREY_OFF },
  ],
};

// =====================================================================
// The old man on the mountain
// =====================================================================

const haven = lines(1, [
  [null, "High Haven. Smoke drifted up from the old man's lodge, as if he'd known someone was coming."],
  ["Clipper Zaza", "...Dude. We need to talk."],
]);
const HAVEN_END = haven.end + 0.8;
const UP_TO = offset(DUDE_SPOT, -3.5, -3);

export const K5_HIGH_HAVEN: CutsceneDefinition = {
  ...orbitShot({
    id: "k5HighHaven",
    seconds: HAVEN_END,
    focus: above(between(UP_TO, DUDE_SPOT), 1.6),
    radius: 7.5,
    beta: 1.3,
    fromAngle: facing(yawFrom(HIGH_HAVEN, DUDE_SPOT)) + 0.5,
    sweep: -0.6,
    actors: [actor("clipper", LOOKS.clipper, offset(UP_TO, -4, -3), { toward: DUDE_SPOT, weapon: "broadsword" }), actor("dude", "wizard", DUDE_SPOT, { yaw: -2.4 })],
    hideNpcs: ["the-dude"],
    hidePlayer: true,
    playerAt: { ...UP_TO, yaw: yawFrom(UP_TO, DUDE_SPOT) },
  }),
  captions: haven.captions,
  events: [
    { at: 0.4, type: "move", actor: "clipper", to: UP_TO, seconds: 3.2 },
    { at: haven.captions[1].from - 0.8, type: "face", actor: "dude", toward: UP_TO },
    { at: haven.captions[1].from + 0.6, type: "act", actor: "dude", anim: "actWave" },
  ],
};

// =====================================================================
// The story so far
// =====================================================================

const continued = lines(0.8, [
  [null, "Below the lodge, Eladoria went on without him. For now."],
  [null, "The Legend of Za — to be continued."],
]);

export const K5_CONTINUED: CutsceneDefinition = orbitShot({
  id: "k5Continued",
  seconds: continued.end + 1.4,
  focus: above(between(UP_TO, DUDE_SPOT), 1.6),
  radius: 11,
  beta: 1.2,
  fromAngle: facing(yawFrom(HIGH_HAVEN, DUDE_SPOT)) - 0.4,
  sweep: 0.5,
  actors: [actor("clipper", LOOKS.clipper, UP_TO, { toward: DUDE_SPOT, weapon: "broadsword" }), actor("dude", "wizard", DUDE_SPOT, { yaw: -2.4 })],
  hideNpcs: ["the-dude"],
  hidePlayer: true,
  playerAt: { ...UP_TO, yaw: yawFrom(UP_TO, DUDE_SPOT) },
  captions: continued.captions,
});
