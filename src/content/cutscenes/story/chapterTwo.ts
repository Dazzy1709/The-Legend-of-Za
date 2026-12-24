// src/content/cutscenes/story/chapterTwo.ts
// Chapter Two: The Training. Clipper goes out west to the Battle Area to
// get better with the sword and clear his head; he comes out of his first
// trial to find the Budmobile gone and the Queen waiting with fifteen
// Holy Royal Knights; an odd old man who calls himself the Dude turns up
// after the fight, knows far too much, and asks him up to High Haven — and
// Clipper sets out for home on foot, to Splifford. The missions that play
// these are in content/story/missions.ts; the conversations between them
// in content/dialogue/chapterTwo.ts.
//
// The same staging rules as Chapter One's scenes (see chapterOne.ts): open
// ground only, people walk in and out of the shot, whoever's left stands
// where their NPC (or the fight's squad) stands afterwards.

import type { CutsceneDefinition, CutsceneEvent } from "../../../babylon/cutscenes/types";
import { orbitShot } from "../shots/orbit";
import { pathShot } from "../shots/path";
import { sequence } from "../shots/sequence";
import { BATTLE_AREA, BATTLE_GATE } from "../../world/geography";
import { LOOKS, above, actor, between, lines, offset, yawFrom } from "./cast";

// =====================================================================
// The Battle Area, the first time (as its trial objective begins)
// =====================================================================

const ruins = lines(0.8, [
  [null, "The Battle Area. Once a city of Eladoria — now a ruin, behind a wall whose gate never opens."],
  [null, "Every wild gang in the land ends up inside it. And with them, the mutants of the bog."],
  [null, "The gate opens for one thing only: the Survival Challenge. Round after round, until the last one — and what waits there."],
  ["Clipper Zaza", "Alright. Let's see what you've got."],
]);

/** Out in front of the gate, facing it. */
const GATE_FRONT = BATTLE_GATE.outside;
const facingGate = Math.atan2(BATTLE_AREA.center.x - GATE_FRONT.x, BATTLE_AREA.center.z - GATE_FRONT.z);

/** A slow circle high over the ruined city, then down to the gate. */
export const K2_BATTLE_AREA = sequence(
  "k2BattleArea",
  [
    // In from the open country east: a long, slow glide down toward the walled city and its one gate. (Seen from outside — the arena
    // is closed overhead to the camera.)
    pathShot({
      id: "k2-ruins-high",
      seconds: ruins.captions[2].to + 0.4,
      handover: false,
      keys: [
        { position: above(offset(GATE_FRONT, 140, 60), 45), lookAt: above(offset(GATE_FRONT, 8, 0), 3) },
        { position: above(offset(GATE_FRONT, 85, 32), 26), lookAt: above(offset(GATE_FRONT, 5, 0), 3.5) },
        { position: above(offset(GATE_FRONT, 40, 14), 12), lookAt: above(offset(GATE_FRONT, -2, 0), 6) },
      ],
      captions: ruins.captions.slice(0, 3),
    }),
    pathShot({
      id: "k2-ruins-gate",
      seconds: 5,
      keys: [
        { position: above(offset(GATE_FRONT, 16, 6), 4), lookAt: above(BATTLE_GATE.inside, 6) },
        { position: above(offset(GATE_FRONT, 7, 3), 2.2), lookAt: above(GATE_FRONT, 1.6) },
      ],
      captions: [{ from: 0.4, to: 3.4, speaker: "Clipper Zaza", text: ruins.captions[3].text }],
    }),
  ],
  {
    actors: [actor("clipper", LOOKS.clipper, offset(GATE_FRONT, 3, 0), { yaw: facingGate })],
    hidePlayer: true,
    playerAt: { ...GATE_FRONT, yaw: facingGate },
  },
);

// =====================================================================
// The Budmobile gone, and the Queen (when he comes out of his first trial)
// =====================================================================

/** Where it happens: out on the open ground east of the gate. */
export const AMBUSH_SPOT = offset(GATE_FRONT, 22, 0);
/** The fifteen knights round him, in a ring (the fight's squad stands here too). Ring angle: 0 north, clockwise (east at a quarter). */
export const KNIGHT_RING = Array.from({ length: 15 }, (_, i) => {
  const a = (i / 15) * Math.PI * 2;
  const r = i % 2 === 0 ? 10 : 12.5;
  return offset(AMBUSH_SPOT, Math.sin(a) * r, Math.cos(a) * r);
});
/**
 * Where each comes running from, 40 m out: the ring's angles squeezed into the open country east, north and south of him — none from
 * the arena's wall behind him (those on the west of the ring come round from the north-west and south-west).
 */
const KNIGHT_FROM = KNIGHT_RING.map((_, i) => {
  const ring = (i / 15) * Math.PI * 2; // 0 north, π/2 east
  const fromEast = Math.atan2(Math.sin(ring - Math.PI / 2), Math.cos(ring - Math.PI / 2)); // −π..π, 0 = east
  const squeezed = Math.PI / 2 + fromEast * (115 / 180);
  return offset(AMBUSH_SPOT, Math.sin(squeezed) * 40, Math.cos(squeezed) * 40);
});
/** The two knights on the east of the ring, who step aside to let her through (and close the gap again after). */
const EAST_PAIR = [3, 4] as const;
const aside = (i: number, by: number) => offset(KNIGHT_RING[i], 0, by);
/** The Queen comes from the east, through that gap, and stops before him; leaving, back the way she came. */
const QUEEN_FROM = offset(AMBUSH_SPOT, 24, 1.2);
const QUEEN_AT = offset(AMBUSH_SPOT, 3.6, 0.3);
const QUEEN_OUT = offset(AMBUSH_SPOT, 30, 1.5);
/** Clipper comes out from the gate this far behind the spot. */
const CLIPPER_FROM = offset(AMBUSH_SPOT, -8, 0);

// The beats. (People walk at most ~2.2 m/s and run ~5.8 m/s in the scenes — the timings allow for it.)
const missing = lines(1.2, [
  ["Clipper Zaza", "...Where's my Budmobile?"],
  ["Clipper Zaza", "I parked it right — oh, come on."],
]);
const RUSH = missing.end + 0.6; // the knights break cover
const surrounded = lines(RUSH + 4.6, [["Holy Royal Knight", "Clipper Cordozar! By order of the crown — stand where you are!", "Clipper Zaza"]]);
const WAY = surrounded.end + 0.4; // the call for the Queen, the gap
const makeWay = lines(WAY, [["Holy Royal Knight", "Make way! Make way for Her Majesty!"]]);
const QUEEN_WALK = WAY + 0.8;
const QUEEN_ARRIVES = QUEEN_WALK + 9.6;
const queen = lines(QUEEN_ARRIVES + 0.6, [
  ["Queen Chantal", "Hashbury. Ten of the King's own knights, cut down by a boy he knighted that same morning.", "Clipper Zaza"],
  ["Clipper Zaza", "They were going to kill children. On his order.", "Queen Chantal"],
  ["Queen Chantal", "You knelt in front of me. You swore yourself to the crown. And then you spat on it.", "Clipper Zaza"],
  ["Clipper Zaza", "I knelt to knights who protect people. I didn't find any.", "Queen Chantal"],
  ["Queen Chantal", "You don't know what that house cost. What it cost me. Every day for fifteen years I have—", "Clipper Zaza"],
  ["Clipper Zaza", "You've what?", "Queen Chantal"],
  ["Queen Chantal", "...There are names buried in Kushtar you've never heard. Do you even know whose blood you carry?", "Clipper Zaza"],
  ["Clipper Zaza", "I know whose house I grew up in. That's all the family I need.", "Queen Chantal"],
  ["Queen Chantal", "Kneel. Ask the King for mercy. I can still—", "Clipper Zaza"],
  ["Clipper Zaza", "I will never kneel to that house again. Not to him. Not to you.", "Queen Chantal"],
  ["Queen Chantal", "...", "Clipper Zaza"],
  ["Queen Chantal", "You are just like your father.", "Clipper Zaza"],
  ["Clipper Zaza", "My father? What do you know about my—", "Queen Chantal"],
  ["Queen Chantal", "Knights. Kill him.", "Holy Royal Knight"],
]);
const Q = queen.captions;
const LEAVES = Q[13].to;
const END = LEAVES + 6.5;

export const K2_AMBUSH: CutsceneDefinition = {
  ...sequence(
    "k2Ambush",
    [
      // 1. Low behind him as he comes out of the gate to where he left it — and stops: nothing there.
      pathShot({
        id: "k2-ambush-empty",
        seconds: RUSH,
        handover: false,
        keys: [
          { position: above(offset(CLIPPER_FROM, -4, 1.6), 1.7), lookAt: above(offset(AMBUSH_SPOT, 6, 0), 1.3) },
          { position: above(offset(AMBUSH_SPOT, -4.5, 2.2), 1.8), lookAt: above(offset(AMBUSH_SPOT, 8, -1), 1.2) },
        ],
      }),
      // 2. High and wide: knights pouring in from every side, the ring closing on him.
      pathShot({
        id: "k2-ambush-rush",
        seconds: WAY - RUSH,
        handover: false,
        keys: [
          { position: above(offset(AMBUSH_SPOT, 26, -24), 17), lookAt: above(AMBUSH_SPOT, 0.5) },
          { position: above(offset(AMBUSH_SPOT, 17, -18), 11), lookAt: above(AMBUSH_SPOT, 1) },
        ],
      }),
      // 3. Down low behind him, looking east: the two knights step aside, and she walks through to him.
      pathShot({
        id: "k2-ambush-queen",
        seconds: QUEEN_ARRIVES - WAY,
        handover: false,
        keys: [
          { position: above(offset(AMBUSH_SPOT, -3.2, -1.6), 1.25), lookAt: above(offset(AMBUSH_SPOT, 18, 1), 1.6) },
          { position: above(offset(AMBUSH_SPOT, -2.4, -1.2), 1.35), lookAt: above(QUEEN_AT, 1.55) },
        ],
      }),
      // 4. The two of them, the ring behind (the close-ups come in on each line); 5. her back as she goes, the ring round him.
      orbitShot({
        id: "k2-ambush-talk",
        seconds: LEAVES - QUEEN_ARRIVES,
        focus: above(between(AMBUSH_SPOT, QUEEN_AT), 1.55),
        radius: 7,
        beta: 1.32,
        fromAngle: -Math.PI / 2 - 0.9,
        sweep: 0.5,
        handover: false,
      }),
      pathShot({
        id: "k2-ambush-leave",
        seconds: END - LEAVES,
        keys: [
          { position: above(offset(AMBUSH_SPOT, -5, 5), 3.5), lookAt: above(offset(AMBUSH_SPOT, 6, 0), 1.2) },
          { position: above(offset(AMBUSH_SPOT, -9, 9), 8), lookAt: above(AMBUSH_SPOT, 0.8) },
        ],
      }),
    ],
    {
      actors: [
        actor("clipper", LOOKS.clipper, CLIPPER_FROM, { toward: AMBUSH_SPOT }),
        actor("chantal", LOOKS.chantal, QUEEN_FROM, { toward: AMBUSH_SPOT }),
        ...KNIGHT_FROM.map((at, i) => actor(`knight${i}`, LOOKS.holyKnight, at, { toward: AMBUSH_SPOT, weapon: "broadsword" })),
      ],
      hidePlayer: true,
      playerAt: { ...AMBUSH_SPOT, yaw: yawFrom(AMBUSH_SPOT, QUEEN_AT) },
      timeOfDay: 0.42,
    },
  ),
  captions: [...missing.captions, ...surrounded.captions, ...makeWay.captions, ...queen.captions],
  events: [
    { at: 0.2, type: "move", actor: "clipper", to: AMBUSH_SPOT, seconds: 4.2 },
    // Looking round for it: north, south.
    { at: 4.6, type: "face", actor: "clipper", toward: offset(AMBUSH_SPOT, 1, 8) },
    { at: missing.captions[1].from + 0.6, type: "face", actor: "clipper", toward: offset(AMBUSH_SPOT, 2, -8) },
    // They come running from every side, a few at a time, and stand in a ring round him, all facing in.
    ...KNIGHT_RING.map((spot, i): CutsceneEvent => ({ at: RUSH + (i % 5) * 0.25, type: "move", actor: `knight${i}`, to: spot, seconds: 5.2, run: true })),
    { at: RUSH + 0.8, type: "face", actor: "clipper", toward: offset(AMBUSH_SPOT, 8, 6) },
    { at: RUSH + 2.6, type: "face", actor: "clipper", toward: offset(AMBUSH_SPOT, 8, -6) },
    ...KNIGHT_RING.map((_, i): CutsceneEvent => ({ at: RUSH + 6.4, type: "face", actor: `knight${i}`, toward: AMBUSH_SPOT })),
    // The gap: the east pair step aside and turn to her; she walks through to him; he turns to meet her.
    ...EAST_PAIR.map((i, k): CutsceneEvent => ({ at: WAY + 0.2, type: "move", actor: `knight${i}`, to: aside(i, k === 0 ? 2.8 : -2.8), seconds: 1.3 })),
    ...EAST_PAIR.map((i): CutsceneEvent => ({ at: WAY + 1.7, type: "face", actor: `knight${i}`, toward: QUEEN_FROM })),
    { at: QUEEN_WALK, type: "move", actor: "chantal", to: QUEEN_AT, seconds: QUEEN_ARRIVES - QUEEN_WALK },
    { at: WAY + 0.5, type: "face", actor: "clipper", toward: QUEEN_FROM },
    ...EAST_PAIR.map((i): CutsceneEvent => ({ at: QUEEN_ARRIVES - 2, type: "face", actor: `knight${i}`, toward: AMBUSH_SPOT })),
    { at: Q[1].from, type: "act", actor: "clipper", anim: "reactPointing" },
    { at: Q[9].from, type: "act", actor: "clipper", anim: "reactAngry", loop: false },
    { at: Q[9].to, type: "act", actor: "clipper", anim: "idle" },
    // She turns her back on him and goes, the way she came; the gap closes behind her.
    { at: LEAVES, type: "move", actor: "chantal", to: QUEEN_OUT, seconds: 12 },
    ...EAST_PAIR.map((i): CutsceneEvent => ({ at: LEAVES + 2.2, type: "move", actor: `knight${i}`, to: KNIGHT_RING[i], seconds: 1.3 })),
    ...EAST_PAIR.map((i): CutsceneEvent => ({ at: LEAVES + 3.6, type: "face", actor: `knight${i}`, toward: AMBUSH_SPOT })),
  ],
};

// =====================================================================
// The Dude (after the fifteen are down)
// =====================================================================

const DUDE_ROCK = offset(AMBUSH_SPOT, 7, 9);
const DUDE_CLOSE = offset(AMBUSH_SPOT, 1.4, 1.6);
const DUDE_OUT = offset(AMBUSH_SPOT, 18, 40);
const dude = lines(1.4, [
  ["The Dude", "Fifteen. Huh. I counted. Lost count around nine, but I'm pretty sure it's fifteen.", "Clipper Zaza"],
  ["Clipper Zaza", "Who are you?", "The Dude"],
  ["The Dude", "Me? I'm the Dude, man. That's what they call me up the mountain. That, or 'hey, you'. Mostly the Dude.", "Clipper Zaza"],
  ["Clipper Zaza", "Did you see who took my Budmobile?", "The Dude"],
  ["The Dude", "Took? Nah. Borrowed. Those tin cans were about to haul it off to Kushtar.", "Clipper Zaza"],
  ["The Dude", "La Mousse's old glider in the King's stables. He'd roll over in his grave.", "Clipper Zaza"],
  ["Clipper Zaza", "You knew La Mousse?", "The Dude"],
  ["The Dude", "I know a lot of things, Clipper Zaza.", "Clipper Zaza"],
  ["Clipper Zaza", "...How do you know that name?", "The Dude"],
  ["The Dude", "Same way I know about the river stone in your pocket. I watch. It's a hobby. Come here — one more thing. Just for you.", "Clipper Zaza"],
  [null, "The old man leans in close, and says something no one else will ever hear."],
  ["Clipper Zaza", "...No. That's impossible.", "The Dude"],
  ["The Dude", "Lots of things are. High Haven, kid — halfway up the Sleeping Giant. My lodge. Your ride's there.", "Clipper Zaza"],
  ["Clipper Zaza", "And if I don't come?", "The Dude"],
  ["The Dude", "Then you walk everywhere for the rest of your life. Your call, man. Abide.", "Clipper Zaza"],
]);
const D = dude.captions;

export const K2_THE_DUDE: CutsceneDefinition = {
  ...orbitShot({
    id: "k2TheDude",
    seconds: dude.end + 2.6,
    focus: above(between(AMBUSH_SPOT, DUDE_CLOSE), 1.55),
    radius: 7.5,
    beta: 1.3,
    fromAngle: -0.4,
    sweep: 0.7,
    actors: [actor("clipper", LOOKS.clipper, AMBUSH_SPOT, { toward: DUDE_ROCK }), actor("dude", "wizard", DUDE_ROCK, { toward: AMBUSH_SPOT })],
    hidePlayer: true,
    playerAt: { ...AMBUSH_SPOT, yaw: yawFrom(AMBUSH_SPOT, DUDE_OUT) },
    timeOfDay: 0.47,
    captions: dude.captions,
  }),
  events: [
    { at: D[2].from, type: "move", actor: "dude", to: offset(AMBUSH_SPOT, 3.4, 4.2), seconds: 4.4 },
    { at: D[9].from + 2.4, type: "move", actor: "dude", to: DUDE_CLOSE, seconds: 1.8 },
    { at: D[7].from, type: "act", actor: "dude", anim: "actShrug" },
    { at: D[9].from, type: "act", actor: "dude", anim: "actNodSarcastic" },
    { at: D[10].from + 0.4, type: "act", actor: "dude", anim: "actWhisper" },
    { at: D[11].from, type: "act", actor: "clipper", anim: "actSurprised" },
    { at: D[11].from + 1.4, type: "act", actor: "clipper", anim: "actShakeNo" },
    { at: D[13].from, type: "act", actor: "dude", anim: "actPointForward" },
    { at: D[14].from + 1.6, type: "act", actor: "dude", anim: "actWave" },
    // He wanders off north, up toward the mountain, and is out of the shot before it ends.
    { at: D[14].to - 0.6, type: "move", actor: "dude", to: DUDE_OUT, seconds: 12 },
    { at: D[14].to - 0.2, type: "face", actor: "clipper", toward: DUDE_OUT },
  ],
};
