// src/content/cutscenes/story/chapter5.ts
// Chapter Five: Mother. A letter from the palace, Chantal at the lake
// cottage, Aubrey Gramm's ambush, the price Chantal pays, a council on
// the quay — and at dawn, upriver.

import type { CutsceneDefinition } from "../../../babylon/cutscenes/types";
import { orbitShot } from "../shots/orbit";
import { pathShot } from "../shots/path";
import { sequence } from "../shots/sequence";
import { inSplifford } from "../../world/geography";
import { LOOKS, SP, above, actor, between, lines, offset, yawFrom } from "./cast";

// ---------- The letter ----------

const mjSpot = inSplifford(1, 7);
const clipperSquare = inSplifford(-4, 5);
const letter = lines(3, [
  ["Mary Jane", "Clipper! My mother came home from the palace last night."],
  ["Mary Jane", "A lady there pressed this into her hand. For you. She said no one else may read it."],
  [null, "'Meet me at the cottage by the lake, south of the palace, at dusk. Come alone. — C.'"],
  ["Mary Jane", "C... Clipper. The queen's name is Chantal."],
]);

/** Mary Jane runs across the square with a sealed letter. */
export const THE_LETTER: CutsceneDefinition = {
  ...orbitShot({
    id: "theLetter",
    seconds: letter.end + 0.8,
    focus: above(between(mjSpot, clipperSquare), 1.6),
    radius: 7,
    beta: 1.34,
    fromAngle: -1.6,
    sweep: 0.7,
    timeOfDay: 0.14,
    actors: [actor("mj", LOOKS.maryJane, inSplifford(-10, -14), { toward: clipperSquare }), actor("clipper", LOOKS.clipper, clipperSquare, { toward: mjSpot })],
    hideNpcs: ["mary-jane"],
    hidePlayer: true,
    playerAt: { ...clipperSquare, yaw: yawFrom(clipperSquare, mjSpot) },
  }),
  captions: letter.captions,
  events: [
    { at: 0.2, type: "move", actor: "mj", to: mjSpot, seconds: 2.6, run: true, then: "talking1" },
    { at: 0.4, type: "face", actor: "clipper", toward: inSplifford(-6, -6) },
    { at: 2.8, type: "face", actor: "clipper", toward: mjSpot },
    // She holds it out; he takes it and reads it, frowning over it.
    { at: letter.captions[1].from + 0.6, type: "act", actor: "mj", anim: "actHandshakeA" },
    { at: letter.captions[1].from + 0.7, type: "act", actor: "clipper", anim: "actHandshakeB" },
    { at: letter.captions[2].from, type: "act", actor: "clipper", anim: "actThinking" },
    { at: letter.captions[3].from, type: "act", actor: "mj", anim: "actWhisper" },
    { at: letter.captions[3].from + 0.4, type: "act", actor: "clipper", anim: "actSurprised" },
  ],
};

// ---------- Mother ----------

/** At the lake cottage, south of the palace. */
// (Moved 44 m further south, out past the wall round the noble quarter — see content/cities/kushtar/plan.)
export const COTTAGE = {
  chantal: { x: 14, z: -121.5 },
  clipper: { x: 13.5, z: -117 },
  aubrey: { x: 8, z: -109 },
  tim: { x: 19, z: -109.5 },
  a: { x: 4, z: -113 },
  b: { x: 23, z: -114.5 },
  arrive: { x: 12, z: -104 },
};
const mother = lines(1, [
  ["Chantal El Hashish", "You have his eyes. Cone's eyes."],
  ["Clipper Zaza", "You married the man who killed him."],
  ["Chantal El Hashish", "I did worse than that, Clipper. I helped him."],
  ["Chantal El Hashish", "Moon Rocks in your father's wine, the night before the duel. Doobie promised me the stone. And a crown."],
  ["Chantal El Hashish", "I got the crown. It's the loneliest thing I own."],
  ["Chantal El Hashish", "Manfred brought Doobie half of a page tonight. Doobie is gathering soldiers to march north."],
  ["Chantal El Hashish", "To 'where the river is born'. He thinks he's close."],
  ["Chantal El Hashish", "This was in his study. Benjamin Haze's old map of the northern mountains. Take it. Please."],
]);

/** Chantal, alone at the cottage, tells her son the truth. */
export const MOTHER: CutsceneDefinition = {
  ...sequence(
    "mother",
    [
      pathShot({
        id: "mother-arrive",
        seconds: 4,
        handover: false,
        keys: [
          { position: above(offset(COTTAGE.arrive, -6, 6), 3.4), lookAt: above(COTTAGE.chantal, 1.6) },
          { position: above(offset(COTTAGE.clipper, -3, 2), 2), lookAt: above(COTTAGE.chantal, 1.7) },
        ],
      }),
      orbitShot({
        id: "mother-talk",
        seconds: mother.end - 4 + 1.2,
        focus: above(between(COTTAGE.chantal, COTTAGE.clipper), 1.65),
        radius: 5,
        beta: 1.38,
        fromAngle: 0.2,
        sweep: 1.3,
        handover: false,
      }),
    ],
    {
      timeOfDay: 0.47,
      actors: [actor("chantal", LOOKS.chantal, COTTAGE.chantal, { toward: COTTAGE.clipper }), actor("clipper", LOOKS.clipper, COTTAGE.arrive, { toward: COTTAGE.chantal })],
      hideNpcs: ["chantal"],
      hidePlayer: true,
      playerAt: { ...COTTAGE.clipper, yaw: yawFrom(COTTAGE.clipper, COTTAGE.chantal) },
    },
  ),
  captions: mother.captions,
  events: [
    { at: 0.2, type: "move", actor: "clipper", to: COTTAGE.clipper, seconds: 3.6 },
    { at: mother.captions[0].from, type: "act", actor: "chantal", anim: "actSad" },
    { at: mother.captions[1].from, type: "act", actor: "clipper", anim: "actAngryGesture" },
    { at: mother.captions[2].from, type: "act", actor: "chantal", anim: "actRejected" },
    { at: mother.captions[3].from, type: "act", actor: "chantal", anim: "actCrying" },
    { at: mother.captions[3].from + 0.8, type: "act", actor: "clipper", anim: "actShakeNo" },
    { at: mother.captions[4].from, type: "act", actor: "chantal", anim: "actSigh" },
    { at: mother.captions[5].from, type: "act", actor: "chantal", anim: "actLookNervous" },
    { at: mother.captions[6].from, type: "act", actor: "clipper", anim: "actThinking" },
    { at: mother.captions[7].from, type: "act", actor: "chantal", anim: "actPickUp" },
    { at: mother.captions[7].from + 1.8, type: "act", actor: "clipper", anim: "actExamine" },
    { at: mother.end, type: "flag", flag: "has-haze-map" },
  ],
};

// ---------- Aubrey ----------

const aubreyLines = lines(2.8, [
  ["Aubrey Gramm", "A family reunion. How touching."],
  ["Aubrey Gramm", "Do you know what it's like to be hungry, Zaza? Not peckish. Hungry."],
  ["Aubrey Gramm", "My mother sold her shoes for bread. Your family had a stone that heals the world — and hid it."],
  ["Aubrey Gramm", "Give me the map, and your mother keeps her pretty crown."],
  ["Clipper Zaza", "Come and take it."],
]);

/** Aubrey Gramm, Tim Kush and two Opps step out of the reeds. */
export const AUBREYS_AMBUSH: CutsceneDefinition = {
  ...orbitShot({
    id: "aubreysAmbush",
    seconds: aubreyLines.end + 0.6,
    focus: above(between(COTTAGE.aubrey, COTTAGE.clipper), 1.6),
    radius: 11,
    beta: 1.3,
    fromAngle: -0.6,
    sweep: -0.8,
    timeOfDay: 0.49,
    actors: [
      actor("aubrey", LOOKS.aubrey, offset(COTTAGE.aubrey, -4, 8), { toward: COTTAGE.clipper }),
      actor("tim", LOOKS.tim, offset(COTTAGE.tim, 4, 8), { toward: COTTAGE.clipper }),
      actor("a", LOOKS.thug, offset(COTTAGE.a, -6, 6), { toward: COTTAGE.clipper }),
      actor("b", LOOKS.brute, offset(COTTAGE.b, 6, 6), { toward: COTTAGE.clipper }),
      actor("chantal", LOOKS.chantal, COTTAGE.chantal, { toward: COTTAGE.aubrey }),
      actor("clipper", LOOKS.clipper, COTTAGE.clipper, { toward: COTTAGE.aubrey }),
    ],
    hideNpcs: ["chantal"],
    hidePlayer: true,
    playerAt: { ...COTTAGE.clipper, yaw: yawFrom(COTTAGE.clipper, COTTAGE.aubrey) },
  }),
  captions: aubreyLines.captions,
  events: [
    { at: 0.2, type: "move", actor: "aubrey", to: COTTAGE.aubrey, seconds: 2.6, then: "talking1" },
    { at: 0.2, type: "move", actor: "tim", to: COTTAGE.tim, seconds: 2.6, then: "taunt" },
    { at: 0.3, type: "move", actor: "a", to: COTTAGE.a, seconds: 2.6 },
    { at: 0.3, type: "move", actor: "b", to: COTTAGE.b, seconds: 2.6 },
    { at: aubreyLines.captions[1].from, type: "act", actor: "aubrey", anim: "actAsk" },
    { at: aubreyLines.captions[2].from, type: "act", actor: "aubrey", anim: "actAngryGesture" },
    { at: aubreyLines.captions[2].from + 0.5, type: "act", actor: "chantal", anim: "actTerrified" },
    { at: aubreyLines.captions[3].from, type: "act", actor: "aubrey", anim: "actPointForward" },
    { at: aubreyLines.captions[3].from + 0.4, type: "act", actor: "tim", anim: "actLaughing" },
    { at: aubreyLines.captions[4].from, type: "act", actor: "clipper", anim: "taunt" },
  ],
};

// ---------- The price ----------

const price = lines(2.6, [
  ["Royal Soldier", "The queen! Majesty — are you hurt?"],
  ["Chantal El Hashish", "Thieves. They ran toward the east gate. After them!"],
  ["Chantal El Hashish", "(quietly) Go, Clipper. Don't come back for me."],
  ["Royal Captain", "Majesty... the king asks why you are out here alone at night."],
  ["Chantal El Hashish", "Then I'll tell him myself."],
]);

/** Soldiers arrive; Chantal covers for her son and goes back to the palace with them. */
export const CHANTAL_TAKEN: CutsceneDefinition = {
  ...orbitShot({
    id: "chantalTaken",
    seconds: price.end + 2.4,
    focus: above(COTTAGE.chantal, 1.6),
    radius: 9,
    beta: 1.3,
    fromAngle: 1.2,
    sweep: 0.8,
    timeOfDay: 0.52,
    actors: [
      actor("chantal", LOOKS.chantal, COTTAGE.chantal, { toward: COTTAGE.arrive }),
      actor("captain", LOOKS.soldier, offset(COTTAGE.arrive, 0, 10), { toward: COTTAGE.chantal }),
      actor("s1", LOOKS.soldier, offset(COTTAGE.arrive, -3, 12), { toward: COTTAGE.chantal }),
      actor("s2", LOOKS.soldier, offset(COTTAGE.arrive, 3, 12), { toward: COTTAGE.chantal }),
      actor("clipper", LOOKS.clipper, offset(COTTAGE.chantal, 5, 1), { toward: COTTAGE.chantal }),
    ],
    hideNpcs: ["chantal"],
    hidePlayer: true,
    playerAt: { x: 24, z: -130, yaw: Math.PI },
  }),
  captions: price.captions,
  events: [
    { at: 0.2, type: "move", actor: "captain", to: offset(COTTAGE.chantal, 0, 4), seconds: 2.4, run: true },
    { at: 0.3, type: "move", actor: "s1", to: offset(COTTAGE.chantal, -2.5, 5), seconds: 2.4, run: true },
    { at: 0.3, type: "move", actor: "s2", to: offset(COTTAGE.chantal, 2.5, 5), seconds: 2.4, run: true },
    { at: 0.6, type: "move", actor: "clipper", to: offset(COTTAGE.chantal, 8, -6), seconds: 1.6, run: true },
    { at: price.captions[0].from + 0.3, type: "act", actor: "captain", anim: "actFormalBow" },
    { at: price.captions[1].from, type: "act", actor: "chantal", anim: "actPointForward" },
    { at: price.captions[2].from, type: "face", actor: "chantal", toward: offset(COTTAGE.chantal, 8, -6) },
    { at: price.captions[2].from, type: "act", actor: "chantal", anim: "actWhisper" },
    { at: price.captions[3].from, type: "act", actor: "captain", anim: "actAsk" },
    { at: price.captions[4].from + 1, type: "move", actor: "chantal", to: offset(COTTAGE.arrive, 0, 14), seconds: 4 },
    { at: price.captions[4].from + 1.2, type: "move", actor: "captain", to: offset(COTTAGE.arrive, 0, 16), seconds: 4 },
    { at: price.captions[3].from, type: "hide", actor: "clipper" },
  ],
};

// ---------- The council on the quay ----------

const quay = {
  clipper: inSplifford(-29, -5),
  chronic: inSplifford(-27, -1),
  snoop: inSplifford(-25.5, 2),
  kenny: inSplifford(-26, -9.5),
  mj: inSplifford(-28.5, -12),
};
const plan = lines(0.8, [
  ["Kenny Mousse", "Haze's map. Look — the river runs right through it. All the way up into the mountains."],
  ["Chronic Cordozar", "The sleeping giant. A mountain like a man lying on his back. I've seen it from the north road."],
  ["Snoop Cordozar", "Doobie has an army. The Opps have half the riddle. We have... a boat."],
  ["Mary Jane", "And a key. And each other."],
  ["Clipper Zaza", "Then we leave at dawn. Upriver."],
]);

/** Night on the quay: Clipper, Snoop, Kenny, Mary Jane and Chronic make a plan. */
export const COUNCIL: CutsceneDefinition = {
  ...orbitShot({
    id: "council",
    seconds: plan.end + 1,
    focus: above(between(quay.clipper, quay.snoop), 1.6),
    radius: 9,
    beta: 1.3,
    fromAngle: 0.2,
    sweep: -1.2,
    timeOfDay: 0.62,
    actors: [
      actor("clipper", LOOKS.clipper, quay.clipper, { toward: quay.chronic }),
      actor("chronic", LOOKS.chronic, quay.chronic, { toward: quay.clipper }),
      actor("snoop", LOOKS.snoop, quay.snoop, { toward: quay.clipper }),
      actor("kenny", LOOKS.kenny, quay.kenny, { toward: quay.clipper, anim: "talking1" }),
      actor("mj", LOOKS.maryJane, quay.mj, { toward: quay.clipper }),
    ],
    hideNpcs: ["chronic-cordozar", "snoop", "kenny-mousse", "mary-jane"],
    hidePlayer: true,
    playerAt: { ...quay.clipper, yaw: yawFrom(quay.clipper, quay.chronic) },
  }),
  captions: plan.captions,
  events: [
    { at: plan.captions[0].from, type: "act", actor: "kenny", anim: "actPointForward" },
    { at: plan.captions[0].from + 0.6, type: "act", actor: "clipper", anim: "actExamine" },
    { at: plan.captions[1].from, type: "act", actor: "chronic", anim: "actThinking" },
    { at: plan.captions[2].from, type: "act", actor: "snoop", anim: "actShrug" },
    { at: plan.captions[3].from, type: "act", actor: "mj", anim: "actAgree" },
    { at: plan.captions[3].from + 0.5, type: "act", actor: "kenny", anim: "actNodYes" },
    { at: plan.captions[4].from, type: "act", actor: "clipper", anim: "actRally" },
    { at: plan.captions[4].from + 0.6, type: "act", actor: "snoop", anim: "actClap" },
    { at: plan.captions[4].from + 0.8, type: "act", actor: "chronic", anim: "actNodYes" },
  ],
};

// ---------- Upriver ----------

const finale = lines(1.5, [
  [null, "At dawn, a small boat left Splifford's harbour, heading north against the current."],
  [null, "Behind them, a king gathered his army. Ahead, the mountains where the river is born."],
  [null, "Somewhere beneath the sleeping giant, the Holy Za was waiting."],
  [null, "The hunt had begun."],
  [null, "The Legend of Za — to be continued."],
]);

/** Dawn: the friends leave by boat, and the camera follows the river north into the mountains. The end (for now). */
export const UPRIVER: CutsceneDefinition = {
  ...pathShot({
    id: "upriver",
    seconds: finale.end + 1.5,
    keys: [
      { position: above(inSplifford(-30, -20), 6), lookAt: above(inSplifford(-48, 0), 1) },
      { position: above(inSplifford(-50, 30), 14), lookAt: above(inSplifford(-64, 120), 6) },
      { position: above(inSplifford(-62, 160), 30), lookAt: above(inSplifford(-70, 340), 20) },
      { position: above(inSplifford(-66, 260), 60), lookAt: above(inSplifford(-74, 520), 60) },
    ],
    timeOfDay: 0.03,
    actors: [actor("mama", LOOKS.mama, inSplifford(-27, -3), { yaw: -Math.PI / 2 }), actor("chronic", LOOKS.chronic, inSplifford(-27, -7.5), { yaw: -Math.PI / 2 })],
    hideNpcs: ["mama-cordozar", "chronic-cordozar"],
    playerAt: { ...SP.quay, yaw: -Math.PI / 2 },
  }),
  captions: finale.captions,
  events: [
    { at: 0.4, type: "act", actor: "mama", anim: "actWave" },
    { at: 1, type: "act", actor: "chronic", anim: "actSalute" },
    { at: finale.captions[4].from, type: "fade", opacity: 1, durationMs: 1200 },
    { at: finale.end + 1, type: "fade", opacity: 0, durationMs: 1200 },
    { at: finale.end, type: "flag", flag: "act-one-complete" },
  ],
};
