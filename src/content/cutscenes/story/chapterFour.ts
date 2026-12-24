// src/content/cutscenes/story/chapterFour.ts
// Chapter Seven: Still Breathing — the user's plot (see docs/STORY_BIBLE.md):
//  - Kenny's hideout in Ganjagrad: Mary Jane and Chronic are alive. Clipper tells them Mama and Snoop are dead, swears to bring Doobie
//    down — and admits that even with his magic he barely scratched him. He tells them of the ghost, asks Chronic about his father
//    ("Not now, son."), and thinks of the old man in High Haven;
//  - the square: Aubrey Gramm and his two friends announce he'll be king. Walking off he bumps into Clipper — they've met, at the
//    ruins — and calls him out to the edge of town: he made a promise;
//  - Mary Jane and Chronic don't want him to go; he goes, so that Aubrey doesn't come to them;
//  - outside the walls: why Clipper wants Doobie dead, and that revenge isn't reason enough. Then all out (missions.ts). Aubrey falls,
//    out cold; his friends call the town's knights; Clipper runs;
//  - back at the hideout, "nothing happened" — and Clipper's off to High Haven.
// (And, played earlier: the Lost Haze Ruins reached, on Kenny's second stop.)

import type { CutsceneDefinition, CutsceneEvent } from "../../../babylon/cutscenes/types";
import { orbitShot } from "../shots/orbit";
import { pathShot } from "../shots/path";
import { sequence } from "../shots/sequence";
import { LOST_RUINS } from "../../world/geography";
import { AUBREYS_MEETING, GANJAGRAD_SQUARE, HIDEOUT_YARD, KENNY_HIDEOUT, RUINS_APPROACH } from "../../story/places";
import { LOOKS, above, actor, between, lines, offset, yawFrom } from "./cast";

/** The three of them, kept out of sight while a scene plays them (they wait at the hideout as people in the world). */
const FRIENDS = ["kenny-mousse", "mary-jane", "chronic-cordozar"];
/** An orbit's angle for a camera standing toward `bearing` from what it looks at (ArcRotateCamera's alpha). */
const facing = (bearing: number) => Math.PI / 2 - bearing;

// =====================================================================
// Still breathing
// =====================================================================

const Y = HIDEOUT_YARD;
const DOOR = KENNY_HIDEOUT.door;
/** Just inside the door (the house hides them) — where Kenny, then the others, step out from. */
const INSIDE = offset(DOOR, -Math.sin(KENNY_HIDEOUT.yaw) * 1.2, -Math.cos(KENNY_HIDEOUT.yaw) * 1.2);
const opened = lines(0.8, [[null, "The door opened a crack. Then all the way."]]);
const KENNY_OUT = opened.captions[0].from + 0.8;
const hello = lines(opened.end + 0.4, [
  ["Kenny Mousse", "CLIP! You came. You actually— you smell like a chimney, brother.", "Clipper Zaza"],
  ["Clipper Zaza", "Kenny.", "Kenny Mousse"],
  ["Kenny Mousse", "Wait. Before you say anything. There's someone here. Two someones.", "Clipper Zaza"],
]);
const OTHERS_OUT = hello.end - 0.4;
const reunion = lines(OTHERS_OUT + 2.4, [
  ["Mary Jane", "...Clipper.", "Clipper Zaza"],
  ["Clipper Zaza", "Mary Jane. Chronic. You're alive.", "Mary Jane"],
  ["Chronic Cordozar", "We ran when the bells started. Kenny found us on the east road, half frozen.", "Clipper Zaza"],
  ["Chronic Cordozar", "...Where are the others, son? Where are Mama and Snoop?", "Clipper Zaza"],
  ["Clipper Zaza", "...", "Chronic Cordozar"],
  ["Clipper Zaza", "They didn't make it out. I was there, Chronic. I saw it. I couldn't get to them.", "Chronic Cordozar"],
  ["Mary Jane", "No...", "Clipper Zaza"],
  ["Chronic Cordozar", "...Both of them.", "Clipper Zaza"],
  [null, "Nobody said anything for a long time."],
]);
const resolve = lines(reunion.end + 0.6, [
  ["Clipper Zaza", "I'm going to bring him down. Doobie. For them — for all of Splifford.", "Chronic Cordozar"],
  ["Kenny Mousse", "Then we're with you. All of us. Whatever it takes. ...Clip. Are your hands GLOWING?", "Clipper Zaza"],
  ["Clipper Zaza", "The ruins. You were right, Kenny. There's a cave, and a skull — and a ghost.", "Kenny Mousse"],
  ["Kenny Mousse", "A what.", "Clipper Zaza"],
  ["Clipper Zaza", "The last sorcerer of that city. He taught Doobie. Doobie learned his magic in that cave.", "Chronic Cordozar"],
  ["Chronic Cordozar", "...The King. A student, once. All these years, and none of us knew.", "Clipper Zaza"],
  ["Clipper Zaza", "I went at him with all of it, Chronic. Sword and magic. I couldn't even scratch him.", "Chronic Cordozar"],
  ["Clipper Zaza", "The Queen told me I'm just like my father. Aubrey Gramm called me Cone's boy. What do you know about my father?", "Chronic Cordozar"],
  ["Chronic Cordozar", "...Not now, son. Not today. Not with Mama still— Not today.", "Clipper Zaza"],
  ["Mary Jane", "What will you do?", "Clipper Zaza"],
  ["Clipper Zaza", "There's an old man in High Haven. The Dude. He knew a name nobody's ever called me to my face. He knows about the Hotbox.", "Mary Jane"],
  ["Clipper Zaza", "He told me to come when I was ready. And he's got my Budmobile.", "Kenny Mousse"],
  ["Kenny Mousse", "He's got WHAT?", "Clipper Zaza"],
  ["Mary Jane", "Then go. But this time, you tell us before you leave.", "Clipper Zaza"],
]);
const shouting = lines(resolve.end + 0.6, [
  [null, "Down in the square, someone was shouting."],
  ["Kenny Mousse", "...What now?", "Clipper Zaza"],
]);
const REUNION_END = shouting.end + 0.6;

export const K4_REUNION: CutsceneDefinition = {
  ...sequence(
    "k4Reunion",
    [
      // Behind him at the door as it opens.
      pathShot({
        id: "k4-reunion-door",
        seconds: hello.captions[0].from,
        handover: false,
        keys: [
          { position: above(offset(Y.clipper, (Y.clipper.x - DOOR.x) * 0.9, (Y.clipper.z - DOOR.z) * 0.9), 2), lookAt: above(DOOR, 1.6) },
          { position: above(offset(Y.clipper, (Y.clipper.x - DOOR.x) * 0.6 + 1, (Y.clipper.z - DOOR.z) * 0.6), 1.8), lookAt: above(DOOR, 1.5) },
        ],
      }),
      // Round the four of them, slowly, as they talk (the speakers' close shots come of themselves).
      orbitShot({
        id: "k4-reunion-talk",
        seconds: REUNION_END - hello.captions[0].from,
        focus: above(between(Y.clipper, DOOR), 1.5),
        radius: 6.5,
        beta: 1.3,
        fromAngle: facing(KENNY_HIDEOUT.yaw) + 0.9,
        sweep: -0.8,
      }),
    ],
    {
      actors: [
        actor("clipper", LOOKS.clipper, Y.clipper, { toward: DOOR, weapon: "broadsword" }),
        actor("kenny", LOOKS.kenny, INSIDE, { toward: Y.clipper }),
        actor("maryJane", LOOKS.maryJane, INSIDE, { toward: Y.clipper }),
        actor("chronic", LOOKS.chronic, INSIDE, { toward: Y.clipper }),
      ],
      hideNpcs: FRIENDS,
      hidePlayer: true,
      playerAt: { ...Y.clipper, yaw: yawFrom(Y.clipper, GANJAGRAD_SQUARE.middle) },
      timeOfDay: 0.58,
    },
  ),
  captions: [...opened.captions, ...hello.captions, ...reunion.captions, ...resolve.captions, ...shouting.captions],
  events: [
    { at: KENNY_OUT, type: "move", actor: "kenny", to: Y.kenny, seconds: 1.4 },
    { at: hello.captions[0].from, type: "act", actor: "kenny", anim: "reactExcited", loop: false },
    { at: hello.captions[1].from, type: "act", actor: "kenny", anim: "idle" },
    { at: reunion.captions[0].from, type: "act", actor: "maryJane", anim: "actSurprised" },
    { at: reunion.captions[3].from, type: "act", actor: "chronic", anim: "actLookAround" },
    { at: reunion.captions[5].from + 0.4, type: "act", actor: "clipper", anim: "actRejected" },
    { at: reunion.captions[6].from, type: "act", actor: "maryJane", anim: "actCrying" },
    { at: reunion.captions[7].from, type: "act", actor: "chronic", anim: "actKneelDown" },
    { at: reunion.captions[7].from + 1.6, type: "act", actor: "chronic", anim: "actKneelIdle" },
    { at: reunion.captions[8].from, type: "act", actor: "clipper", anim: "actSad" },
    { at: resolve.captions[0].from, type: "act", actor: "maryJane", anim: "idle" },
    { at: resolve.captions[0].from - 0.6, type: "act", actor: "chronic", anim: "actKneelUp" },
    { at: resolve.captions[0].from + 0.4, type: "act", actor: "clipper", anim: "actAngryGesture" },
    { at: resolve.captions[3].from, type: "act", actor: "kenny", anim: "actSurprised" },
    { at: resolve.captions[5].from + 0.3, type: "act", actor: "chronic", anim: "actShakeThoughtful" },
    { at: resolve.captions[1].from + 2.6, type: "act", actor: "kenny", anim: "reactExcited", loop: false },
    { at: resolve.captions[2].from, type: "act", actor: "kenny", anim: "idle" },
    { at: resolve.captions[8].from, type: "act", actor: "chronic", anim: "reactUncomfortable", loop: false },
    { at: resolve.captions[9].from, type: "act", actor: "chronic", anim: "idle" },
    { at: OTHERS_OUT, type: "move", actor: "maryJane", to: Y.maryJane, seconds: 1.8 },
    { at: OTHERS_OUT + 0.5, type: "move", actor: "chronic", to: Y.chronic, seconds: 1.8 },
    { at: OTHERS_OUT + 2.4, type: "face", actor: "maryJane", toward: Y.clipper },
    { at: OTHERS_OUT + 2.9, type: "face", actor: "chronic", toward: Y.clipper },
    { at: reunion.captions[5].from, type: "act", actor: "clipper", anim: "idle" },
    { at: shouting.captions[0].from + 0.6, type: "face", actor: "clipper", toward: GANJAGRAD_SQUARE.middle },
    { at: shouting.captions[0].from + 0.9, type: "face", actor: "kenny", toward: GANJAGRAD_SQUARE.middle },
  ],
};

// =====================================================================
// The square: the future king
// =====================================================================

const Q = GANJAGRAD_SQUARE;
// (Said to the whole square — framed from where Clipper stands, out in the crowd.)
const speech = lines(1.6, [
  ["Aubrey Gramm", "People of Ganjagrad! Look at me. LOOK at me!", "Clipper Zaza"],
  ["Aubrey Gramm", "Ten winters ago I begged on these stones for bread. Today I'm standing on them.", "Clipper Zaza"],
  ["Tim Kush", "Tell 'em, Aubrey!", "Aubrey Gramm"],
  ["Aubrey Gramm", "Your King sits in his palace counting your taxes while your children freeze. I've been that cold. I remember.", "Clipper Zaza"],
  ["Aubrey Gramm", "So hear it from me first: Aubrey Gramm will be the next King of Eladoria. Soon.", "Clipper Zaza"],
  ["Manfred", "Sooner than he thinks.", "Aubrey Gramm"],
]);
const watching = lines(speech.end + 0.3, [
  ["Kenny Mousse", "...Who is this guy?", "Clipper Zaza"],
  ["Clipper Zaza", "Aubrey Gramm. We've met.", "Kenny Mousse"],
  ["Chronic Cordozar", "Trouble. The loud kind.", "Kenny Mousse"],
  ["Aubrey Gramm", "That's all, friends. Go home. Stay warm. Remember the name.", "Clipper Zaza"],
]);
const WALK = watching.end + 0.2;
const bump = lines(WALK + 3.4, [
  ["Aubrey Gramm", "Whoa — sorry, friend. The future King of Eladoria doesn't go round knocking over his own people.", "Clipper Zaza"],
  ["Clipper Zaza", "Aubrey.", "Aubrey Gramm"],
  ["Tim Kush", "...Aubrey. Look at his face.", "Aubrey Gramm"],
  ["Aubrey Gramm", "Hm. ...Well, well. Zaza. Still breathing. I heard about Splifford.", "Clipper Zaza"],
  ["Aubrey Gramm", "I'm sorry for it. I mean that. Nobody should lose a home to that man.", "Clipper Zaza"],
  ["Clipper Zaza", "Get out of my way.", "Aubrey Gramm"],
  ["Aubrey Gramm", "Sure. But I made you a promise in the sand, remember? The next time we meet.", "Clipper Zaza"],
  ["Aubrey Gramm", "Not here. A king doesn't bleed people in front of his voters. Outside the walls, south of town. Alone.", "Clipper Zaza"],
  ["Aubrey Gramm", "Come out to me, or I come in for you. And whoever's standing next to you.", "Clipper Zaza"],
]);
const SQUARE_END = bump.end + 2.2;

export const K4_SQUARE: CutsceneDefinition = {
  ...sequence(
    "k4Square",
    [
      // Over the crowd to him, in front of the great cog.
      pathShot({
        id: "k4-square-crowd",
        seconds: speech.captions[2].from,
        handover: false,
        keys: [
          { position: above(offset(between(Q.crowd[6], Q.clipper), 0, 0), 3.2), lookAt: above(Q.aubrey, 2) },
          { position: above(between(Q.crowd[6], Q.aubrey), 2.4), lookAt: above(Q.aubrey, 1.8) },
        ],
      }),
      // The speech, round him and his friends.
      orbitShot({
        id: "k4-square-speech",
        seconds: WALK - speech.captions[2].from,
        focus: above(Q.aubrey, 1.7),
        radius: 7,
        beta: 1.38,
        fromAngle: facing(yawFrom(Q.aubrey, Q.clipper)) - 0.5,
        sweep: 0.9,
        handover: false,
      }),
      // Him coming down the street, straight into Clipper — and stopping.
      orbitShot({
        id: "k4-square-bump",
        seconds: SQUARE_END - WALK,
        focus: above(between(Q.bump, Q.clipper), 1.6),
        radius: 5.5,
        beta: 1.35,
        fromAngle: facing(yawFrom(Q.clipper, Q.kenny)) + 0.4,
        sweep: -0.5,
      }),
    ],
    {
      actors: [
        actor("clipper", LOOKS.clipper, Q.clipper, { toward: Q.aubrey, weapon: "broadsword" }),
        actor("kenny", LOOKS.kenny, Q.kenny, { toward: Q.aubrey }),
        actor("maryJane", LOOKS.maryJane, Q.maryJane, { toward: Q.aubrey }),
        actor("chronic", LOOKS.chronic, Q.chronic, { toward: Q.aubrey }),
        actor("aubrey", LOOKS.aubrey, Q.aubrey, { toward: Q.clipper }),
        actor("tim", LOOKS.tim, Q.tim, { toward: Q.clipper }),
        actor("manfred", LOOKS.manfred, Q.manfred, { toward: Q.clipper }),
        ...Q.crowd.map((at, i) => actor(`crowd${i}`, i % 3 === 0 ? LOOKS.maryJane : i % 3 === 1 ? LOOKS.steven : LOOKS.papaMousse, at, { toward: Q.aubrey })),
      ],
      hideNpcs: FRIENDS,
      hideCrowdsNear: { x: Q.middle.x, z: Q.middle.z, radius: 45 },
      hidePlayer: true,
      playerAt: { ...Q.clipper, yaw: yawFrom(Q.clipper, Q.middle) },
      timeOfDay: 0.6,
    },
  ),
  captions: [...speech.captions, ...watching.captions, ...bump.captions],
  events: [
    { at: speech.captions[0].from, type: "act", actor: "aubrey", anim: "reactPointing" },
    { at: speech.captions[4].from, type: "act", actor: "aubrey", anim: "reactPointing" },
    ...Q.crowd.map((_, i): CutsceneEvent => ({ at: speech.captions[4].to - 2 + i * 0.12, type: "act", actor: `crowd${i}`, anim: "reactCheering" })),
    // The crowd breaks up; he walks down the street, his friends behind him — straight into Clipper.
    ...Q.crowd.map((at, i): CutsceneEvent => ({ at: WALK + 0.3 + i * 0.2, type: "move", actor: `crowd${i}`, to: offset(at, (at.x - Q.middle.x) * 1.8, (at.z - Q.middle.z) * 1.8), seconds: 8 })),
    { at: WALK, type: "move", actor: "aubrey", to: Q.bump, seconds: 3.2 },
    {
      at: WALK + 0.3,
      type: "move",
      actor: "tim",
      to: offset(Q.bump, (Q.tim.x - Q.aubrey.x) * 0.9 - (Q.clipper.x - Q.aubrey.x) * 0.12, (Q.tim.z - Q.aubrey.z) * 0.9 - (Q.clipper.z - Q.aubrey.z) * 0.12),
      seconds: 3.2,
    },
    {
      at: WALK + 0.3,
      type: "move",
      actor: "manfred",
      to: offset(Q.bump, (Q.manfred.x - Q.aubrey.x) * 0.9 - (Q.clipper.x - Q.aubrey.x) * 0.12, (Q.manfred.z - Q.aubrey.z) * 0.9 - (Q.clipper.z - Q.aubrey.z) * 0.12),
      seconds: 3.2,
    },
    { at: WALK + 3.2, type: "act", actor: "clipper", anim: "headHit" },
    { at: bump.captions[3].from, type: "face", actor: "aubrey", toward: Q.clipper },
    { at: bump.captions[8].from + 1.6, type: "move", actor: "aubrey", to: Q.away, seconds: 7 },
    { at: bump.captions[8].from + 1.8, type: "move", actor: "tim", to: offset(Q.away, -2, 1), seconds: 7 },
    { at: bump.captions[8].from + 1.9, type: "move", actor: "manfred", to: offset(Q.away, 2, -1), seconds: 7 },
  ],
};

// =====================================================================
// Doubts
// =====================================================================

const doubts = lines(1, [
  ["Mary Jane", "You're not actually going.", "Clipper Zaza"],
  ["Clipper Zaza", "If I don't, he comes here. For all of you.", "Mary Jane"],
  ["Mary Jane", "He's baiting you, Clipper. A man who smiles while he says he'll kill you isn't joking.", "Clipper Zaza"],
  ["Chronic Cordozar", "She's right. You've nothing to prove to him, son. Ask yourself what he gets out of it.", "Clipper Zaza"],
  ["Clipper Zaza", "I beat him once.", "Chronic Cordozar"],
  ["Kenny Mousse", "...He's going. Look at him. He's already gone.", "Mary Jane"],
  ["Clipper Zaza", "Mama's dead. Snoop's dead. I'm not losing anyone else. Not to Doobie, not to anybody.", "Chronic Cordozar"],
  ["Chronic Cordozar", "...Then go with your eyes open. And come back to us.", "Clipper Zaza"],
  ["Clipper Zaza", "I always come home.", "Chronic Cordozar"],
  [null, "Home was ashes now. His anger had somewhere to go. That was the dangerous part."],
]);
const DOUBTS_END = doubts.end + 0.8;

export const K4_DOUBTS: CutsceneDefinition = orbitShot({
  id: "k4Doubts",
  seconds: DOUBTS_END,
  focus: above(between(Q.clipper, Q.maryJane), 1.5),
  radius: 6,
  beta: 1.32,
  fromAngle: facing(yawFrom(Q.clipper, Q.middle)) - 0.6,
  sweep: 0.7,
  actors: [
    actor("clipper", LOOKS.clipper, Q.clipper, { toward: Q.maryJane, weapon: "broadsword" }),
    actor("kenny", LOOKS.kenny, Q.kenny, { toward: Q.clipper }),
    actor("maryJane", LOOKS.maryJane, Q.maryJane, { toward: Q.clipper }),
    actor("chronic", LOOKS.chronic, Q.chronic, { toward: Q.clipper }),
  ],
  captions: doubts.captions,
  events: [{ at: doubts.captions[9].from, type: "face", actor: "clipper", toward: AUBREYS_MEETING.arena }],
  hideNpcs: FRIENDS,
  hidePlayer: true,
  playerAt: { ...Q.clipper, yaw: yawFrom(Q.clipper, AUBREYS_MEETING.arena) },
  timeOfDay: 0.6,
});

// =====================================================================
// Outside the walls: the trade
// =====================================================================

const M = AUBREYS_MEETING;
const meeting = lines(1.6, [
  ["Aubrey Gramm", "You came. And alone. I like that.", "Clipper Zaza"],
  ["Aubrey Gramm", "Tell me one thing first. You told me why, in the sand. Is it still the children? Why do you want him dead now?", "Clipper Zaza"],
  ["Clipper Zaza", "He burned my village. He killed the woman who raised me. And my brother.", "Aubrey Gramm"],
  ["Aubrey Gramm", "...Revenge.", "Clipper Zaza"],
  ["Aubrey Gramm", "That's not enough, Clipper. Not for a crown. Hate's a fire — it burns whatever's closest. Today that's Doobie. Tomorrow?", "Clipper Zaza"],
  ["Aubrey Gramm", "Find a bigger reason to live the way you do. Or you'll end up just like him. Full of hate, on a throne.", "Clipper Zaza"],
  ["Clipper Zaza", "And yours is better?", "Aubrey Gramm"],
  ["Aubrey Gramm", "Mine's no better. I never said it was.", "Clipper Zaza"],
  ["Aubrey Gramm", "I told you, didn't I? The next time we meet, I kill you. No talk. No mercy.", "Clipper Zaza"],
  ["Aubrey Gramm", "...All right, I lied about the no talk. I like talking. The rest stands.", "Clipper Zaza"],
  ["Manfred", "Make it quick, Aubrey. It's cold.", "Aubrey Gramm"],
  ["Aubrey Gramm", "Stay back, both of you. This one's mine. All of me this time.", "Clipper Zaza"],
  ["Clipper Zaza", "Then come on.", "Aubrey Gramm"],
]);
const MEETING_END = meeting.end + 1;
/** Where his friends stand off to, out of the ring. */
const STOOD_BACK = { tim: offset(M.tim, -10, -14), manfred: offset(M.manfred, 10, -14) };

export const K4_MEETING: CutsceneDefinition = {
  ...sequence(
    "k4Meeting",
    [
      // In over the snow from the town, to the three of them waiting.
      pathShot({
        id: "k4-meeting-arrive",
        seconds: meeting.captions[1].from,
        handover: false,
        keys: [
          { position: above(offset(M.from, 4, 4), 3.5), lookAt: above(M.aubrey, 1.6) },
          { position: above(offset(M.clipper, 3, 4), 2.4), lookAt: above(M.aubrey, 1.6) },
        ],
      }),
      orbitShot({
        id: "k4-meeting-talk",
        seconds: MEETING_END - meeting.captions[1].from,
        focus: above(between(M.clipper, M.aubrey), 1.5),
        radius: 8,
        beta: 1.3,
        fromAngle: facing(Math.PI / 2) + 0.2,
        sweep: -0.6,
      }),
    ],
    {
      actors: [
        actor("clipper", LOOKS.clipper, offset(M.clipper, 0, 6), { toward: M.aubrey, weapon: "broadsword" }),
        actor("aubrey", LOOKS.aubrey, M.aubrey, { toward: M.clipper }),
        actor("tim", LOOKS.tim, M.tim, { toward: M.clipper }),
        actor("manfred", LOOKS.manfred, M.manfred, { toward: M.clipper }),
      ],
      hidePlayer: true,
      playerAt: { ...M.clipper, yaw: Math.PI },
      timeOfDay: 0.64,
    },
  ),
  captions: meeting.captions,
  events: [
    { at: 0.4, type: "move", actor: "clipper", to: M.clipper, seconds: 4 },
    { at: meeting.captions[8].from, type: "act", actor: "aubrey", anim: "reactPointing" },
    { at: meeting.captions[11].from + 1.4, type: "move", actor: "tim", to: STOOD_BACK.tim, seconds: 4 },
    { at: meeting.captions[11].from + 1.6, type: "move", actor: "manfred", to: STOOD_BACK.manfred, seconds: 4 },
    { at: meeting.captions[12].from, type: "act", actor: "aubrey", anim: "mageIdle" },
  ],
};

// =====================================================================
// Down
// =====================================================================

const down = lines(1.4, [
  [null, "Aubrey Gramm went down — and didn't get up."],
  ["Tim Kush", "AUBREY! Aubrey— get up. Get UP!", "Aubrey Gramm"],
  ["Manfred", "He's breathing. ...Barely. He's out cold.", "Tim Kush"],
  ["Manfred", "You've made a real mistake, Cordozar.", "Clipper Zaza"],
  ["Tim Kush", "The knights — I'll have every knight in Ganjagrad on you! They'll be here in minutes!", "Clipper Zaza"],
  ["Clipper Zaza", "...", "Tim Kush"],
  [null, "Up on the walls of the town, a horn was already blowing."],
]);
const DOWN_END = down.end + 0.6;
/** Where Clipper stands over him, and the way he runs (off round the town, away from its gate). */
const OVER = offset(M.aubrey, 1.5, 4.5);
const RUN_OFF = offset(M.aubrey, 60, 10);

export const K4_AFTER: CutsceneDefinition = {
  ...orbitShot({
    id: "k4After",
    seconds: DOWN_END,
    focus: above(between(OVER, M.aubrey), 0.9),
    radius: 7.5,
    beta: 1.15,
    fromAngle: facing(-Math.PI / 2) - 0.3,
    sweep: 0.5,
    actors: [
      actor("clipper", LOOKS.clipper, OVER, { toward: M.aubrey, weapon: "broadsword", drawn: true }),
      actor("aubrey", LOOKS.aubrey, M.aubrey, { toward: OVER, anim: "mageFlinch" }),
      actor("tim", LOOKS.tim, STOOD_BACK.tim, { toward: M.aubrey }),
      actor("manfred", LOOKS.manfred, STOOD_BACK.manfred, { toward: M.aubrey }),
    ],
    hidePlayer: true,
    playerAt: { ...OVER, yaw: yawFrom(OVER, RUN_OFF) },
    timeOfDay: 0.66,
  }),
  captions: down.captions,
  events: [
    { at: 0.4, type: "act", actor: "aubrey", anim: "defeatFallBack" },
    { at: 1.2, type: "move", actor: "tim", to: offset(M.aubrey, -1.4, -1.2), seconds: 2.6, run: true },
    { at: 1.4, type: "move", actor: "manfred", to: offset(M.aubrey, 1.4, -1.4), seconds: 2.6, run: true },
    { at: 3.8, type: "act", actor: "tim", anim: "actKneelDown" },
    { at: 5.4, type: "act", actor: "tim", anim: "actKneelIdle" },
    { at: down.captions[2].from, type: "act", actor: "manfred", anim: "actExamine" },
    { at: down.captions[3].from - 0.6, type: "act", actor: "tim", anim: "actKneelUp" },
    { at: down.captions[3].from, type: "face", actor: "manfred", toward: OVER },
    { at: down.captions[3].from + 0.2, type: "act", actor: "manfred", anim: "actAngryPoint" },
    { at: down.captions[4].from, type: "act", actor: "tim", anim: "reactPointing" },
    { at: down.captions[6].from + 0.6, type: "face", actor: "clipper", toward: RUN_OFF },
  ],
};

// =====================================================================
// Nothing happened
// =====================================================================

const nothing = lines(1, [
  ["Kenny Mousse", "CLIP! You're back. You're — is that blood?", "Clipper Zaza"],
  ["Clipper Zaza", "Not mine.", "Kenny Mousse"],
  ["Mary Jane", "What happened out there?", "Clipper Zaza"],
  ["Clipper Zaza", "Nothing.", "Mary Jane"],
  ["Chronic Cordozar", "Nothing.", "Clipper Zaza"],
  ["Clipper Zaza", "Nothing happened. We talked. He's all talk.", "Chronic Cordozar"],
  ["Kenny Mousse", "Right. Nothing. Sure. You've got a cut on your face the exact shape of nothing.", "Clipper Zaza"],
  ["Mary Jane", "Clipper.", "Clipper Zaza"],
  ["Clipper Zaza", "I'm fine. Really.", "Mary Jane"],
  ["Clipper Zaza", "Tomorrow I'm going up to High Haven. To the Dude. I'm telling you first — like you asked.", "Chronic Cordozar"],
  ["Chronic Cordozar", "Alone?", "Clipper Zaza"],
  ["Clipper Zaza", "Alone. You three stay here. Stay hidden. If anyone comes asking — you never knew me.", "Chronic Cordozar"],
  ["Kenny Mousse", "We hid you for fifteen years, brother. We can hide ourselves for a few days.", "Clipper Zaza"],
  ["Mary Jane", "...Come back, Clipper. You hear me? Come back.", "Clipper Zaza"],
  ["Clipper Zaza", "Always.", "Mary Jane"],
]);
const NOTHING_END = nothing.end + 1;

export const K4_NOTHING: CutsceneDefinition = {
  ...sequence(
    "k4Nothing",
    [
      pathShot({
        id: "k4-nothing-back",
        seconds: nothing.captions[1].from,
        handover: false,
        keys: [
          { position: above(offset(Y.from, 2, 2), 2.4), lookAt: above(Y.kenny, 1.5) },
          { position: above(offset(Y.clipper, (Y.clipper.x - DOOR.x) * 0.8, (Y.clipper.z - DOOR.z) * 0.8), 2), lookAt: above(Y.kenny, 1.5) },
        ],
      }),
      orbitShot({
        id: "k4-nothing-talk",
        seconds: NOTHING_END - nothing.captions[1].from,
        focus: above(between(Y.clipper, DOOR), 1.5),
        radius: 6.5,
        beta: 1.32,
        fromAngle: facing(KENNY_HIDEOUT.yaw) - 0.7,
        sweep: 0.8,
      }),
    ],
    {
      actors: [
        actor("clipper", LOOKS.clipper, Y.from, { toward: DOOR, weapon: "broadsword" }),
        actor("kenny", LOOKS.kenny, Y.kenny, { toward: Y.from }),
        actor("maryJane", LOOKS.maryJane, Y.maryJane, { toward: Y.from }),
        actor("chronic", LOOKS.chronic, Y.chronic, { toward: Y.from }),
      ],
      hideNpcs: FRIENDS,
      hidePlayer: true,
      playerAt: { ...Y.clipper, yaw: yawFrom(DOOR, Y.clipper) },
      timeOfDay: 0.72,
    },
  ),
  captions: nothing.captions,
  events: [
    { at: 0.3, type: "move", actor: "clipper", to: Y.clipper, seconds: 3.4 },
    { at: 0.6, type: "face", actor: "kenny", toward: Y.clipper },
    { at: 1.2, type: "face", actor: "maryJane", toward: Y.clipper },
    { at: 1.6, type: "face", actor: "chronic", toward: Y.clipper },
  ],
};

// =====================================================================
// The Lost Haze Ruins
// =====================================================================

const sand = lines(0.8, [
  [null, "Past Hashenza the green gave out, and the land turned to sand."],
  [null, "Nobody had drawn it on a map in two hundred years. The wind was still trying to bury it."],
  ["Clipper Zaza", "...The Lost Haze Ruins."],
  [null, "And somewhere at the back of it, in a cave older than any crown, the magic was waiting."],
]);
const RUINS_END = sand.end + 1;
const GATE = { x: LOST_RUINS.center.x + 116, z: LOST_RUINS.center.z + 3 };

export const K4_RUINS: CutsceneDefinition = {
  ...sequence(
    "k4Ruins",
    [
      // High over the dunes, down onto the broken gateway and the ruins beyond it.
      pathShot({
        id: "k4-ruins-wide",
        seconds: sand.captions[2].from,
        handover: false,
        keys: [
          { position: above(offset(RUINS_APPROACH, 40, -30), 34), lookAt: above(LOST_RUINS.center, 6) },
          { position: above(offset(RUINS_APPROACH, 14, 6), 16), lookAt: above(GATE, 7) },
        ],
      }),
      orbitShot({
        id: "k4-ruins-him",
        seconds: RUINS_END - sand.captions[2].from,
        // (Behind him, looking past him to the gateway.)
        focus: above(offset(RUINS_APPROACH, -6, 0), 2),
        radius: 9,
        beta: 1.4,
        fromAngle: facing(Math.PI / 2) + 0.35,
        sweep: -0.5,
      }),
    ],
    {
      actors: [actor("clipper", LOOKS.clipper, RUINS_APPROACH, { toward: GATE, weapon: "broadsword" })],
      hidePlayer: true,
      playerAt: { ...RUINS_APPROACH, yaw: yawFrom(RUINS_APPROACH, GATE) },
      timeOfDay: 0.42,
    },
  ),
  captions: sand.captions,
};
