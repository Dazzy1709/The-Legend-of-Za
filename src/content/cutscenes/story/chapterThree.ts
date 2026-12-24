// src/content/cutscenes/story/chapterThree.ts
// Chapter Three: Ashes. Clipper comes home on foot from the Battle Area to find Splifford burning and the Holy Royal Knights cutting down its people
// — Mama Cordozar and Snoop among them. He kills every knight there, waits out the fire with the last of them at his sword's point
// (they came for him, and everyone tied to him), finds Kenny's letter (a hideout in Ganjagrad) and swears to bring the King down. He
// storms the palace, cuts through the knights before it — and the King himself comes out: Doobie El Hashish, a sorcerer. Worn down,
// the King calls out his knights for Clipper's head; Clipper runs, out of the capital and east, to Kenny's door. The missions are in
// content/story/missions.ts; the King's fight in combat/Sorcery.ts.
//
// The same staging rules as the earlier chapters' scenes (see chapterOne.ts): open ground, people walk in and out of the shot, whoever
// is left stands where the fight that follows puts them.

import type { CutsceneDefinition, CutsceneEvent } from "../../../babylon/cutscenes/types";
import { pathShot } from "../shots/path";
import { orbitShot } from "../shots/orbit";
import { sequence } from "../shots/sequence";
import { inSplifford } from "../../world/geography";
import { KENNY_HIDEOUT, PALACE_YARD } from "../../story/places";
import { LOOKS, above, actor, between, lines, offset, yawFrom } from "./cast";

// =====================================================================
// Splifford burning
// =====================================================================

/** The Cordozar house (burned): he turns to it to swear his oath. */
const CORDOZAR_HOUSE = inSplifford(-14, 22);
/** Where he comes running in from (the north lane, off the meadow), and where he stops. */
const RUN_FROM = inSplifford(0, 40);
const RUN_TO = inSplifford(-2, 11);
/** The Cordozar door — Mama in front of it, Snoop running to her — and where he ends up, facing it. */
const MAMA = inSplifford(-14, 14.2);
const SNOOP_FROM = inSplifford(-8, 9);
const SNOOP_AT = inSplifford(-11.2, 12.6);
const KNIGHT_MAMA_FROM = inSplifford(-7, 6);
const KNIGHT_MAMA_AT = inSplifford(-13.2, 12.4);
const KNIGHT_SNOOP_FROM = inSplifford(-3, 13);
const KNIGHT_SNOOP_AT = inSplifford(-10, 13.8);
/** By the well: three of the village's people, and the knights at them. */
const VILLAGERS = [inSplifford(4, 7.5), inSplifford(-4.5, 1.5), inSplifford(5.5, -0.5)];
const VILLAGE_KNIGHTS = [inSplifford(5.6, 9.2), inSplifford(-6, 2.6), inSplifford(7.4, -1.2)];

/** The knights he fights afterwards (the ones in the scene among them), spread over the burning village. */
export const SPLIFFORD_KNIGHTS = [
  inSplifford(-9.6, 9.4),
  inSplifford(-6.8, 13.8),
  ...VILLAGE_KNIGHTS,
  inSplifford(14, 6),
  inSplifford(18, 16),
  inSplifford(-20, 4),
  inSplifford(10, -10),
  inSplifford(-12, -6),
  inSplifford(26, 3),
  inSplifford(2, 22),
];

const smoke = lines(0.6, [
  [null, "He saw the smoke from the old stone bridge."],
  [null, "By the time he reached the meadow, Splifford was burning."],
]);
const RUN = smoke.end + 0.2;
const SQUARE = RUN + 5.2;
const square = lines(SQUARE + 1.6, [["Clipper Zaza", "No... no, no, no—"]]);
const DOOR = square.end + 0.4;
const door = lines(DOOR + 0.3, [
  ["Mama Cordozar", "Snoop! Get inside — get INSIDE!"],
  ["Snoop Cordozar", "Leave her alone! Get AWAY from her!"],
]);
const STRIKE_SNOOP = door.end + 0.3;
const STRIKE_MAMA = STRIKE_SNOOP + 2.2;
/** Where he's stopped, the two knights stepping back off the bodies into his way, blades up — he can't get to them. */
const STAND_AT = inSplifford(-4.2, 10.4);
const KNIGHT_MAMA_BACK = inSplifford(-9.6, 9.4);
const KNIGHT_SNOOP_BACK = inSplifford(-6.8, 13.8);
const cry = lines(STRIKE_MAMA + 1.2, [["Clipper Zaza", "MAMA!"]]);
const RAGE = cry.end + 0.6;
const after = lines(RAGE, [
  ["Clipper Zaza", "...You did this."],
  ["Clipper Zaza", "Every one of you. Every last one of you dies here."],
]);
const BURNING_END = after.end + 0.8;

export const K3_BURNING: CutsceneDefinition = {
  ...sequence(
    "k3Burning",
    [
      // 1. High over the north meadow: the village below, burning.
      pathShot({
        id: "k3-burning-wide",
        seconds: RUN,
        handover: false,
        keys: [
          { position: above(inSplifford(10, 78), 26), lookAt: above(inSplifford(0, 8), 4) },
          { position: above(inSplifford(4, 62), 18), lookAt: above(inSplifford(-2, 6), 3) },
        ],
      }),
      // 2. Low ahead of him as he runs down the lane.
      pathShot({
        id: "k3-burning-run",
        seconds: SQUARE - RUN,
        handover: false,
        keys: [
          { position: above(inSplifford(1.5, 24), 1.6), lookAt: above(RUN_FROM, 1.5) },
          { position: above(inSplifford(1.2, 14), 1.8), lookAt: above(inSplifford(0, 26), 1.5) },
        ],
      }),
      // 3. Over his shoulder at the well: the knights cutting the village's people down.
      pathShot({
        id: "k3-burning-square",
        seconds: DOOR - SQUARE,
        handover: false,
        keys: [
          { position: above(offset(RUN_TO, -1.2, 4.2), 2.1), lookAt: above(inSplifford(2, 3), 1.2) },
          { position: above(offset(RUN_TO, -0.6, 3.6), 1.9), lookAt: above(inSplifford(3, 2), 1) },
        ],
      }),
      // 4. The Cordozar door: Mama in front of it, Snoop running to her — the knights.
      pathShot({
        id: "k3-burning-door",
        seconds: STRIKE_MAMA + 1.4 - DOOR,
        handover: false,
        keys: [
          { position: above(inSplifford(-6.5, 8.5), 2.2), lookAt: above(between(MAMA, SNOOP_AT), 1.3) },
          { position: above(inSplifford(-7.5, 9.8), 1.9), lookAt: above(between(MAMA, SNOOP_AT), 1) },
        ],
      }),
      // 5. On him as he runs for them — and the knights stepping into his way; the grief turning to rage.
      orbitShot({
        id: "k3-burning-rage",
        seconds: BURNING_END - (STRIKE_MAMA + 1.4),
        focus: above(STAND_AT, 1.55),
        radius: 3.4,
        beta: 1.42,
        fromAngle: -0.4,
        sweep: 0.4,
      }),
    ],
    {
      actors: [
        actor("clipper", LOOKS.clipper, RUN_FROM, { toward: RUN_TO, weapon: "broadsword" }),
        actor("mama", LOOKS.mama, MAMA, { toward: KNIGHT_MAMA_FROM }),
        actor("snoop", LOOKS.snoop, SNOOP_FROM, { toward: MAMA }),
        actor("knightMama", LOOKS.holyKnight, KNIGHT_MAMA_FROM, { toward: MAMA, weapon: "broadsword" }),
        actor("knightSnoop", LOOKS.holyKnight, KNIGHT_SNOOP_FROM, { toward: SNOOP_AT, weapon: "broadsword" }),
        ...VILLAGERS.map((at, i) => actor(`villager${i}`, i === 1 ? LOOKS.maryJane : LOOKS.papaMousse, at, { toward: VILLAGE_KNIGHTS[i] })),
        ...VILLAGE_KNIGHTS.map((at, i) => actor(`villageKnight${i}`, LOOKS.holyKnight, at, { toward: VILLAGERS[i], weapon: "broadsword" })),
      ],
      hidePlayer: true,
      playerAt: { ...STAND_AT, yaw: yawFrom(STAND_AT, KNIGHT_MAMA_BACK) },
      timeOfDay: 0.54,
    },
  ),
  captions: [...smoke.captions, ...square.captions, ...door.captions, ...cry.captions, ...after.captions],
  events: [
    // The fire's up from the first frame (and stays up till it's burned out — see the hostage scene).
    { at: 0, type: "flag", flag: "splifford-burning" },
    { at: RUN - 0.6, type: "move", actor: "clipper", to: RUN_TO, seconds: SQUARE - RUN + 1.2, run: true },
    // The village's people cut down by the well.
    ...VILLAGE_KNIGHTS.map((_, i): CutsceneEvent => ({ at: SQUARE + 0.4 + i * 0.7, type: "act", actor: `villageKnight${i}`, anim: i === 1 ? "meleeAttackHorizontal" : "meleeAttackDownward" })),
    ...VILLAGERS.map((_, i): CutsceneEvent => ({ at: SQUARE + 1 + i * 0.7, type: "act", actor: `villager${i}`, anim: (["actDeath", "fallingBackDeath", "actDyingKnees", "actDeathForward"] as const)[i % 4] })),
    { at: SQUARE + 1.2, type: "face", actor: "clipper", toward: VILLAGERS[0] },
    // At the door: the knight comes for Mama, Snoop runs at him — and the second one cuts Snoop down, the first Mama.
    { at: DOOR, type: "move", actor: "knightMama", to: KNIGHT_MAMA_AT, seconds: 3 },
    { at: DOOR + 0.6, type: "move", actor: "snoop", to: SNOOP_AT, seconds: 2.2, run: true },
    { at: DOOR + 0.8, type: "move", actor: "knightSnoop", to: KNIGHT_SNOOP_AT, seconds: 2.6 },
    { at: DOOR, type: "face", actor: "clipper", toward: MAMA },
    { at: door.captions[1].from + 0.8, type: "face", actor: "snoop", toward: KNIGHT_MAMA_AT },
    { at: door.captions[1].from + 1.2, type: "act", actor: "snoop", anim: "punching" },
    { at: STRIKE_SNOOP - 0.4, type: "face", actor: "knightSnoop", toward: SNOOP_AT },
    { at: STRIKE_SNOOP, type: "act", actor: "knightSnoop", anim: "meleeAttackHorizontal" },
    { at: STRIKE_SNOOP + 0.6, type: "act", actor: "snoop", anim: "fallingBackDeath" },
    { at: STRIKE_MAMA - 0.4, type: "face", actor: "knightMama", toward: MAMA },
    { at: STRIKE_MAMA, type: "act", actor: "knightMama", anim: "meleeAttackDownward" },
    { at: STRIKE_MAMA + 0.6, type: "act", actor: "mama", anim: "fallingBackDeath" },
    // He runs for them — and the two knights step back off the bodies, into his way: he won't reach them through these.
    { at: cry.captions[0].from, type: "move", actor: "clipper", to: STAND_AT, seconds: 1.4, run: true },
    { at: cry.captions[0].from + 0.2, type: "move", actor: "knightMama", to: KNIGHT_MAMA_BACK, seconds: 1.8 },
    { at: cry.captions[0].from + 0.3, type: "move", actor: "knightSnoop", to: KNIGHT_SNOOP_BACK, seconds: 1.8 },
    { at: RAGE, type: "face", actor: "clipper", toward: KNIGHT_MAMA_BACK },
    // They turn from the dead to him.
    ...[...VILLAGE_KNIGHTS.map((_, i) => `villageKnight${i}`), "knightMama", "knightSnoop"].map((id, i): CutsceneEvent => ({
      at: RAGE + 0.6 + i * 0.2,
      type: "face",
      actor: id,
      toward: STAND_AT,
    })),
  ],
};

// =====================================================================
// After the fight: Mama and Snoop
// =====================================================================

/** Where he falls to his knees, between the two of them — and where he comes running from (the last knight down). */
export const GRIEF_AT = inSplifford(-12.4, 12.6);
const GRIEF_FROM = inSplifford(-5, 7);
const reach = lines(1.4, [["Clipper Zaza", "Mama... Snoop..."]]);
const KNEEL = reach.end + 0.4;
const grief = lines(KNEEL + 0.4, [
  ["Clipper Zaza", "Mama... no. No, no. You were supposed to go inside. You were supposed to go INSIDE."],
  ["Clipper Zaza", "Snoop. Hey. Hey — look at me. Come on, brother. Look at me..."],
  [null, "Snoop didn't answer. He never would again."],
]);
const LOOK = grief.end + 0.6;
const lost = lines(LOOK + 0.2, [
  ["Clipper Zaza", "...Chronic? CHRONIC! Kenny?! Mary Jane?!"],
  ["Clipper Zaza", "Where is everyone... where did everybody go?"],
]);
const GRIEF_END = lost.end + 1;

export const K3_GRIEF: CutsceneDefinition = {
  ...sequence(
    "k3Grief",
    [
      // 1. Behind him as he runs to them, the last of the knights down behind him.
      pathShot({
        id: "k3-grief-run",
        seconds: KNEEL,
        handover: false,
        keys: [
          { position: above(offset(GRIEF_FROM, 3, -3), 2.2), lookAt: above(GRIEF_AT, 1) },
          { position: above(offset(GRIEF_FROM, -1, 0.5), 2), lookAt: above(GRIEF_AT, 0.8) },
        ],
      }),
      // 2. Close, low: him between the two of them, as it sinks in.
      orbitShot({
        id: "k3-grief-close",
        seconds: LOOK - KNEEL,
        focus: above(GRIEF_AT, 1.2),
        radius: 2.8,
        beta: 1.3,
        fromAngle: Math.PI / 2 + 0.9,
        sweep: -0.35,
        handover: false,
      }),
      // 3. Wide over the burning village as he calls out for the others — nobody answers.
      pathShot({
        id: "k3-grief-lost",
        seconds: GRIEF_END - LOOK,
        keys: [
          { position: above(offset(GRIEF_AT, 6, -7), 6), lookAt: above(GRIEF_AT, 1.2) },
          { position: above(offset(GRIEF_AT, 9, -10), 9), lookAt: above(GRIEF_AT, 1) },
        ],
      }),
    ],
    {
      actors: [
        actor("clipper", LOOKS.clipper, GRIEF_FROM, { toward: GRIEF_AT, weapon: "broadsword" }),
        actor("mama", LOOKS.mama, MAMA, { toward: KNIGHT_MAMA_FROM }),
        actor("snoop", LOOKS.snoop, SNOOP_AT, { toward: KNIGHT_MAMA_AT }),
      ],
      hidePlayer: true,
      playerAt: { ...GRIEF_AT, yaw: yawFrom(GRIEF_AT, inSplifford(0, 4)) },
      timeOfDay: 0.54,
    },
  ),
  captions: [...reach.captions, ...grief.captions, ...lost.captions],
  events: [
    // (Under a moment's black: the two of them lying where they fell.)
    { at: 0, type: "fade", opacity: 1, durationMs: 0 },
    { at: 0, type: "act", actor: "mama", anim: "fallingBackDeath" },
    { at: 0, type: "act", actor: "snoop", anim: "fallingBackDeath" },
    { at: 0.6, type: "fade", opacity: 0, durationMs: 900 },
    { at: 0.8, type: "move", actor: "clipper", to: GRIEF_AT, seconds: KNEEL - 0.8, run: true },
    // (He drops to his knees between them, and stays down through it — up again only to look for the others.)
    { at: KNEEL - 0.15, type: "act", actor: "clipper", anim: "actKneelDown" },
    { at: KNEEL + 1.5, type: "act", actor: "clipper", anim: "actKneelIdle" },
    { at: grief.captions[0].from, type: "face", actor: "clipper", toward: MAMA },
    { at: grief.captions[1].from, type: "face", actor: "clipper", toward: SNOOP_AT },
    { at: LOOK - 0.5, type: "act", actor: "clipper", anim: "actKneelUp" },
    { at: LOOK + 0.9, type: "act", actor: "clipper", anim: "actLookNervous" },
    // Looking round for the others: the square, the lane north, the harbour.
    { at: lost.captions[0].from, type: "face", actor: "clipper", toward: inSplifford(0, 4) },
    { at: lost.captions[0].from + 1.4, type: "face", actor: "clipper", toward: inSplifford(-2, 30) },
    { at: lost.captions[1].from + 0.4, type: "face", actor: "clipper", toward: inSplifford(-25, -6) },
  ],
};

// =====================================================================
// The fire burned out: the last knight, and why
// =====================================================================

const HOSTAGE_AT = inSplifford(1, 9.2);
const CLIPPER_OVER = inSplifford(1, 7.4);
const waited = lines(1.2, [[null, "He stayed until the fire burned itself out. He didn't move. He didn't speak."]]);
const TALK = waited.end + 0.6;
const hostage = lines(TALK + 0.6, [
  ["Clipper Zaza", "Farmers. Mothers. A woman who baked me a cake on my birthday. Why?", "Holy Royal Knight"],
  ["Holy Royal Knight", "...Orders. From the King. From his own mouth.", "Clipper Zaza"],
  ["Clipper Zaza", "What orders?", "Holy Royal Knight"],
  ["Holy Royal Knight", "Find Clipper Cordozar. Him — and everyone tied to him. Burn the rest.", "Clipper Zaza"],
  ["Clipper Zaza", "...Everyone tied to me.", "Holy Royal Knight"],
  ["Clipper Zaza", "Chronic. Kenny. Mary Jane. Where are they?", "Holy Royal Knight"],
  ["Holy Royal Knight", "Some ran. Some didn't. ...I didn't ask their names, boy.", "Clipper Zaza"],
  ["Holy Royal Knight", "You can't hide from the crown, boy. Nobody can. Not your friends. Not your—", "Clipper Zaza"],
]);
const STRIKE = hostage.end - 0.6;
const ashes = lines(STRIKE + 1.6, [[null, "Among the ashes, one thing was left where only Clipper would think to look — pinned to Kenny's shed."]]);
const HOSTAGE_END = ashes.end + 0.6;

export const K3_HOSTAGE: CutsceneDefinition = {
  ...sequence(
    "k3Hostage",
    [
      // 1. Dark, then the grey morning over the ruins — the smoke thin now.
      pathShot({
        id: "k3-hostage-ruins",
        seconds: TALK,
        handover: false,
        keys: [
          { position: above(inSplifford(-2, 36), 18), lookAt: above(inSplifford(-4, 8), 2) },
          { position: above(inSplifford(0, 28), 13), lookAt: above(inSplifford(0, 8), 1.5) },
        ],
      }),
      // 2. The knight on his back, Clipper over him, the blade at his throat.
      orbitShot({
        id: "k3-hostage-talk",
        seconds: STRIKE + 0.4 - TALK,
        focus: above(between(HOSTAGE_AT, CLIPPER_OVER), 0.9),
        radius: 4.2,
        beta: 1.25,
        fromAngle: Math.PI - 0.6,
        sweep: 0.5,
        handover: false,
      }),
      // 3. Away, as it falls — the burned Cordozar house's door — and back to him.
      pathShot({
        id: "k3-hostage-after",
        seconds: HOSTAGE_END - (STRIKE + 0.4),
        keys: [
          // (At its door, where Mama fell — looked at inside the house, the camera was pulled in through its wall.)
          { position: above(inSplifford(-6.5, 8.5), 2.4), lookAt: above(MAMA, 1.8) },
          { position: above(inSplifford(-3.5, 6.5), 3), lookAt: above(MAMA, 1.5) },
        ],
      }),
    ],
    {
      actors: [
        actor("clipper", LOOKS.clipper, CLIPPER_OVER, { toward: HOSTAGE_AT, weapon: "broadsword", drawn: true }),
        actor("knight", LOOKS.holyKnight, HOSTAGE_AT, { toward: CLIPPER_OVER }),
        actor("mama", LOOKS.mama, MAMA, { toward: KNIGHT_MAMA_FROM }),
        actor("snoop", LOOKS.snoop, SNOOP_AT, { toward: KNIGHT_MAMA_AT }),
      ],
      hidePlayer: true,
      playerAt: { ...CLIPPER_OVER, yaw: yawFrom(CLIPPER_OVER, inSplifford(25, 25)) },
      timeOfDay: 0.02,
    },
  ),
  captions: [...waited.captions, ...hostage.captions, ...ashes.captions],
  events: [
    { at: 0, type: "fade", opacity: 1, durationMs: 0 },
    // (In the dark: the fire's out, the dead lie where they fell, the last knight's down.)
    { at: 0, type: "flag", flag: "splifford-fire-out" },
    { at: 0, type: "act", actor: "mama", anim: "fallingBackDeath" },
    { at: 0, type: "act", actor: "snoop", anim: "fallingBackDeath" },
    { at: 0, type: "act", actor: "knight", anim: "fallingBackDeath" },
    { at: 0.8, type: "fade", opacity: 0, durationMs: 1800 },
    { at: hostage.captions[0].from, type: "act", actor: "clipper", anim: "reactPointing" },
    { at: STRIKE, type: "act", actor: "clipper", anim: "meleeAttackDownward" },
  ],
};

// =====================================================================
// Kenny's letter, and the oath
// =====================================================================

const SHED = inSplifford(25, 25);
const READ_AT = inSplifford(23.4, 23.2);
const letter = lines(1, [
  ["Kenny Mousse", "Clip. If you're reading this, they came. I got out the back way — I'm sorry. I couldn't get to the others."],
  ["Kenny Mousse", "Go east, to Ganjagrad. Off the main street, round the back of town — I've marked the door. My hideout. Nobody knows it, not even Pa."],
  ["Kenny Mousse", "Don't do anything stupid. ...You're going to do something stupid. Come anyway. — K."],
]);
const oath = lines(letter.end + 1.2, [
  [null, "For the first time since he was a boy, Clipper Zaza cried."],
  ["Clipper Zaza", "Mama. Snoop. ...I'm sorry. I should've been here."],
  ["Clipper Zaza", "I swear it — on this house, on everything you were."],
  ["Clipper Zaza", "Doobie El Hashish. I'm coming for you. Whatever it costs."],
]);
const LETTER_END = oath.end + 1;

export const K3_LETTER: CutsceneDefinition = {
  ...sequence(
    "k3Letter",
    [
      // Reading it, from beside him (his face half turned to the page).
      pathShot({
        id: "k3-letter-read",
        seconds: letter.end + 0.6,
        handover: false,
        keys: [
          { position: above(offset(READ_AT, -1.9, 0.9), 1.7), lookAt: above(offset(READ_AT, 0.6, 0.7), 1.45) },
          { position: above(offset(READ_AT, -1.6, 1.3), 1.65), lookAt: above(offset(READ_AT, 0.5, 0.8), 1.45) },
        ],
      }),
      // He turns to the burned house: his face, close — then the camera draws back and up over the ruins.
      pathShot({
        id: "k3-letter-oath",
        seconds: LETTER_END - (letter.end + 0.6),
        keys: [
          { position: above(offset(READ_AT, -1.9, -0.1), 1.62), lookAt: above(READ_AT, 1.58) },
          { position: above(offset(READ_AT, -2.4, 0.1), 1.65), lookAt: above(READ_AT, 1.56) },
          { position: above(offset(READ_AT, -9, 4), 7), lookAt: above(READ_AT, 1.4) },
        ],
      }),
    ],
    {
      actors: [actor("clipper", LOOKS.clipper, READ_AT, { toward: SHED })],
      hidePlayer: true,
      playerAt: { ...READ_AT, yaw: yawFrom(READ_AT, SHED) },
      timeOfDay: 0.04,
    },
  ),
  conversationCamera: false, // (a letter and a man alone: no close-ups to cut to)
  captions: [...letter.captions, ...oath.captions],
  events: [
    // Reading it — head down over the page, taking it in.
    { at: 0.6, type: "act", actor: "clipper", anim: "actThinking" },
    { at: letter.end + 0.3, type: "face", actor: "clipper", toward: CORDOZAR_HOUSE },
    // He weeps; then down on one knee before the burned house to swear it; and up, to say whom it's for.
    { at: oath.captions[0].from + 0.2, type: "act", actor: "clipper", anim: "actCrying" },
    { at: oath.captions[2].from - 0.4, type: "act", actor: "clipper", anim: "actKneelDown" },
    { at: oath.captions[2].from + 1.2, type: "act", actor: "clipper", anim: "actKneelIdle" },
    { at: oath.captions[3].from - 1, type: "act", actor: "clipper", anim: "actKneelUp" },
    { at: oath.captions[3].from + 0.8, type: "act", actor: "clipper", anim: "actAngryPoint" },
  ],
};

// =====================================================================
// The palace: the knights before it
// =====================================================================

const { arena, door: PALACE_DOOR, king: KING_AT, clipper: CLIPPER_AT, clipperFrom: CLIPPER_FROM, line: LINE } = PALACE_YARD;
/** The knights before the palace when he comes (the fight's squad stands here too): two rows across its front. */
export const PALACE_KNIGHTS = Array.from({ length: 14 }, (_, i) => {
  const row = i < 7 ? 0 : 1;
  const k = i % 7;
  return { x: arena.x + (k - 3) * 3.4 + (row ? 1.7 : 0), z: 1.5 + row * 3.2 };
});
const storm = lines(1, [
  [null, "He didn't stop at the gate. He didn't stop for anyone."],
  ["Clipper Zaza", "DOOBIE! Come out here!"],
  ["Holy Royal Knight", "On your knees, traitor. By order of the King."],
  ["Clipper Zaza", "Not for a crown. Not for anyone."],
]);
const STORM_END = storm.end + 0.8;

export const K3_PALACE: CutsceneDefinition = {
  ...sequence(
    "k3Palace",
    [
      pathShot({
        id: "k3-palace-walk",
        seconds: storm.captions[1].from,
        handover: false,
        // (From the side of the square, never from behind him: the lamps stand along his way up.)
        keys: [
          { position: above(offset(CLIPPER_FROM, 11, 3), 2.4), lookAt: above(offset(CLIPPER_FROM, 0, 6), 1.8) },
          { position: above(offset(CLIPPER_AT, 11, -6), 2.8), lookAt: above(offset(CLIPPER_AT, 0, 2), 2) },
        ],
      }),
      pathShot({
        id: "k3-palace-knights",
        seconds: STORM_END - storm.captions[1].from,
        keys: [
          { position: above(offset(between(CLIPPER_AT, PALACE_KNIGHTS[3]), 13, -2), 4), lookAt: above(between(CLIPPER_AT, PALACE_KNIGHTS[3]), 2.2) },
          { position: above(offset(between(CLIPPER_AT, PALACE_KNIGHTS[3]), 12, 1.5), 4.4), lookAt: above(between(CLIPPER_AT, PALACE_KNIGHTS[3]), 2.4) },
        ],
      }),
    ],
    {
      actors: [
        actor("clipper", LOOKS.clipper, CLIPPER_FROM, { toward: CLIPPER_AT, weapon: "broadsword" }),
        ...PALACE_KNIGHTS.map((at, i) => actor(`knight${i}`, LOOKS.holyKnight, at, { toward: CLIPPER_AT, weapon: "broadsword" })),
        // (And the row on guard before the door: they're in the fight too.)
        ...PALACE_YARD.posts.map((at, i) => actor(`guard${i}`, LOOKS.holyKnight, at, { toward: CLIPPER_AT, weapon: "broadsword" })),
      ],
      hidePlayer: true,
      playerAt: { ...CLIPPER_AT, yaw: 0 },
      hideCrowdsNear: { x: arena.x, z: arena.z, radius: arena.radius + 40 },
      timeOfDay: 0.2,
    },
  ),
  captions: storm.captions,
  events: [
    { at: 0.3, type: "move", actor: "clipper", to: CLIPPER_AT, seconds: storm.captions[1].from + 1 },
    { at: storm.captions[3].from, type: "act", actor: "clipper", anim: "reactPointing" },
  ],
};

// =====================================================================
// The King
// =====================================================================

/** The people who'd gathered at the edge of the square, and where they run to. */
/** The middle of the square before the palace (the arena reaches back past it, to the door). */
const YARD_MIDDLE = { x: 32.5, z: -3.5 };
const ONLOOKERS = [offset(YARD_MIDDLE, -15, -6), offset(YARD_MIDDLE, -17, 2), offset(YARD_MIDDLE, 15, -4), offset(YARD_MIDDLE, 17, 3), offset(YARD_MIDDLE, -9, -15), offset(YARD_MIDDLE, 10, -15)];
const FLED = ONLOOKERS.map((p) => offset(p, (p.x - YARD_MIDDLE.x) * 2.5, (p.z - YARD_MIDDLE.z) * 2.5 - 10));
const kingOut = 1.2;
const king = lines(kingOut + 4.6, [
  ["King Doobie El Hashish", "So. The rat from Splifford comes knocking at my door.", "Clipper Zaza"],
  ["King Doobie El Hashish", "Look at you. Cone's face. Cone's temper. Did those farmers ever tell you whose blood you carry, boy?", "Clipper Zaza"],
  ["Clipper Zaza", "You burned my home.", "King Doobie El Hashish"],
  ["King Doobie El Hashish", "I burned a nest. Rats breed. Your father was the first of them — I only finished what he started.", "Clipper Zaza"],
  ["King Doobie El Hashish", "Clipper Zaza. A beggar's life in a dead man's name. Kneel, and I'll make it quick.", "Clipper Zaza"],
  ["Clipper Zaza", "I'm going to kill you.", "King Doobie El Hashish"],
  ["King Doobie El Hashish", "...There it is. Your father's temper. It's what got his head cut off.", "Clipper Zaza"],
]);
const KING_END = king.end + 1.6;

export const K3_DOOBIE: CutsceneDefinition = {
  ...sequence(
    "k3Doobie",
    [
      // The doors open; he walks out, unhurried, as the people at the square's edge run.
      pathShot({
        id: "k3-doobie-out",
        seconds: king.captions[0].from,
        handover: false,
        keys: [
          { position: above(offset(CLIPPER_AT, -8.5, 1), 2), lookAt: above(PALACE_DOOR, 2.5) },
          { position: above(offset(CLIPPER_AT, -7.5, 3), 1.9), lookAt: above(KING_AT, 1.7) },
        ],
      }),
      pathShot({
        id: "k3-doobie-talk",
        seconds: KING_END - king.captions[0].from,
        keys: [
          { position: above(offset(between(CLIPPER_AT, KING_AT), 8.5, -2), 2.2), lookAt: above(between(CLIPPER_AT, KING_AT), 1.6) },
          { position: above(offset(between(CLIPPER_AT, KING_AT), 8, 1.5), 2.1), lookAt: above(between(CLIPPER_AT, KING_AT), 1.6) },
        ],
      }),
    ],
    {
      actors: [
        actor("clipper", LOOKS.clipper, CLIPPER_AT, { toward: KING_AT, weapon: "broadsword" }),
        actor("doobie", LOOKS.doobie, PALACE_DOOR, { toward: CLIPPER_AT, anim: "mageIdle" }),
        ...ONLOOKERS.map((at, i) => actor(`onlooker${i}`, i % 2 ? LOOKS.maryJane : LOOKS.steven, at, { toward: KING_AT })),
      ],
      hidePlayer: true,
      playerAt: { ...CLIPPER_AT, yaw: 0 },
      hideCrowdsNear: { x: arena.x, z: arena.z, radius: arena.radius + 40 },
      timeOfDay: 0.2,
    },
  ),
  captions: king.captions,
  events: [
    { at: kingOut, type: "move", actor: "doobie", to: KING_AT, seconds: 4, then: "mageIdle" },
    ...ONLOOKERS.map((_, i): CutsceneEvent => ({ at: kingOut + 0.6 + i * 0.25, type: "move", actor: `onlooker${i}`, to: FLED[i], seconds: 6, run: true, gait: "reactPanicRun" })),
    { at: king.captions[4].from + 1, type: "act", actor: "doobie", anim: "doobieLightning", loop: false },
    { at: king.captions[5].from, type: "act", actor: "clipper", anim: "reactPointing" },
  ],
};

// =====================================================================
// "Bring me his head."
// =====================================================================

const head = lines(1, [
  ["King Doobie El Hashish", "...Enough.", "Clipper Zaza"],
  ["King Doobie El Hashish", "You're good. Better than good. Cone was too — and you see where talent got him.", "Clipper Zaza"],
]);
const MARCH = head.end + 0.2;
const head2 = lines(MARCH + 5.6, [
  ["King Doobie El Hashish", "I could finish this myself. But a king doesn't dirty his hands twice in one day.", "Clipper Zaza"],
  ["King Doobie El Hashish", "Knights. Bring me his head.", "Clipper Zaza"],
  ["Clipper Zaza", "...This isn't over.", "King Doobie El Hashish"],
]);
const RUN_OFF = head2.end;
const HEAD_END = RUN_OFF + 1.6;
/** Where he runs to as the scene ends — the chase starts with him here, the line of knights behind. */
export const ESCAPE_START = offset(CLIPPER_AT, 0, -9);

export const K3_HEAD: CutsceneDefinition = {
  ...sequence(
    "k3Head",
    [
      pathShot({
        id: "k3-head-talk",
        seconds: MARCH,
        handover: false,
        keys: [
          { position: above(offset(between(CLIPPER_AT, KING_AT), -8.5, -1.5), 2.2), lookAt: above(between(CLIPPER_AT, KING_AT), 1.7) },
          { position: above(offset(between(CLIPPER_AT, KING_AT), -8, 1.5), 2.2), lookAt: above(between(CLIPPER_AT, KING_AT), 1.7) },
        ],
      }),
      // Behind him, low: the knights pour out of the palace and form up in a line behind the King.
      pathShot({
        id: "k3-head-line",
        seconds: RUN_OFF - MARCH,
        handover: false,
        keys: [
          { position: above(offset(CLIPPER_AT, -9, -2), 2.6), lookAt: above(PALACE_DOOR, 3) },
          { position: above(offset(CLIPPER_AT, -8, 0), 2.8), lookAt: above(KING_AT, 2.6) },
        ],
      }),
      pathShot({
        id: "k3-head-run",
        seconds: HEAD_END - RUN_OFF,
        keys: [
          { position: above(offset(ESCAPE_START, 9, -3), 2.4), lookAt: above(CLIPPER_AT, 1.6) },
          { position: above(offset(ESCAPE_START, 8, -6), 2.6), lookAt: above(ESCAPE_START, 1.3) },
        ],
      }),
    ],
    {
      actors: [
        actor("clipper", LOOKS.clipper, CLIPPER_AT, { toward: KING_AT, weapon: "broadsword" }),
        actor("doobie", LOOKS.doobie, KING_AT, { toward: CLIPPER_AT, anim: "mageIdle" }),
        ...LINE.map((_, i) => actor(`knight${i}`, LOOKS.holyKnight, offset(PALACE_DOOR, (i - 7) * 0.4, 1 + (i % 3)), { toward: CLIPPER_AT, weapon: "broadsword" })),
      ],
      hidePlayer: true,
      playerAt: { ...ESCAPE_START, yaw: Math.PI },
      hideCrowdsNear: { x: arena.x, z: arena.z, radius: arena.radius + 40 },
      timeOfDay: 0.21,
    },
  ),
  captions: [...head.captions, ...head2.captions],
  events: [
    ...LINE.map((spot, i): CutsceneEvent => ({ at: MARCH + 0.2 + (i % 5) * 0.3, type: "move", actor: `knight${i}`, to: spot, seconds: 4.4, then: "idle" })),
    ...LINE.map((_, i): CutsceneEvent => ({ at: MARCH + 5, type: "face", actor: `knight${i}`, toward: CLIPPER_AT })),
    { at: head2.captions[1].from + 0.4, type: "act", actor: "doobie", anim: "reactPointing" },
    { at: RUN_OFF - 0.3, type: "move", actor: "clipper", to: ESCAPE_START, seconds: 1.6, run: true },
  ],
};

// =====================================================================
// Kenny's door (the chapter's end)
// =====================================================================

const DOOR_AT = KENNY_HIDEOUT.door;
const STAND = offset(DOOR_AT, Math.sin(KENNY_HIDEOUT.yaw) * 1.4, Math.cos(KENNY_HIDEOUT.yaw) * 1.4);
const hideout = lines(1.2, [
  [null, "Ganjagrad. A quiet street round the back of town, and a door with Kenny's mark scratched into it."],
  [null, "Behind him: ashes, a burned village, and a king who wanted his head."],
  ["Clipper Zaza", "...Kenny. It's me. Open up."],
]);

export const K3_HIDEOUT: CutsceneDefinition = {
  ...orbitShot({
    id: "k3Hideout",
    seconds: hideout.end + 2.4,
    focus: above(between(STAND, DOOR_AT), 1.6),
    radius: 5,
    beta: 1.33,
    fromAngle: Math.PI / 2 - KENNY_HIDEOUT.yaw + 0.8,
    sweep: -0.6,
    actors: [actor("clipper", LOOKS.clipper, STAND, { toward: DOOR_AT })],
    hidePlayer: true,
    playerAt: { ...STAND, yaw: yawFrom(STAND, DOOR_AT) },
    timeOfDay: 0.55,
  }),
  captions: hideout.captions,
};
