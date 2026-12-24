// src/content/cutscenes/story/chapter3.ts
// Chapter Three: The Ancient Library. Emily lets them into the archive at
// night, Haze's last entry, Manfred El Hashish tears the page in half,
// Sir Jeremias arrives, the king seals the city, and the escape south.

import type { CutsceneDefinition } from "../../../babylon/cutscenes/types";
import { orbitShot } from "../shots/orbit";
import { pathShot } from "../shots/path";
import { sequence } from "../shots/sequence";
import { LOOKS, above, actor, between, lines, offset, yawFrom } from "./cast";

/** The library's front steps and who stands where in front of them. */
export const LIBRARY = {
  door: { x: 28.5, z: -26.5 },
  emily: { x: 26.5, z: -24 },
  clipper: { x: 29, z: -21.5 },
  snoop: { x: 32, z: -22.5 },
  manfred: { x: 30.5, z: -15 },
  oppA: { x: 35, z: -17 },
  oppB: { x: 25, z: -16 },
  oppC: { x: 32.5, z: -12 },
};

// ---------- Into the archive ----------

const night = lines(0.8, [
  ["Emily Cookies", "If Father finds out, he'll lock me in my room until I'm forty."],
  ["Emily Cookies", "The governor's records are in the east wing. Be quick — the night watch passes at the bell."],
  ["Snoop Cordozar", "Since when do judges' daughters break into libraries?"],
  ["Emily Cookies", "Since a certain boy from Splifford came back to town."],
]);

/** Midnight at the Ancient Library; Emily has her father's key. */
export const LIBRARY_NIGHT: CutsceneDefinition = {
  ...orbitShot({
    id: "libraryNight",
    seconds: night.end + 1,
    focus: above(between(LIBRARY.emily, LIBRARY.clipper), 1.6),
    radius: 9,
    beta: 1.3,
    fromAngle: 0.9,
    sweep: 0.7,
    timeOfDay: 0.8,
    actors: [
      actor("emily", LOOKS.emily, LIBRARY.emily, { toward: LIBRARY.clipper, anim: "talking1" }),
      actor("clipper", LOOKS.clipper, LIBRARY.clipper, { toward: LIBRARY.emily }),
      actor("snoop", LOOKS.snoop, LIBRARY.snoop, { toward: LIBRARY.emily }),
    ],
    hideNpcs: ["emily-cookies", "snoop"],
    hidePlayer: true,
    playerAt: { ...LIBRARY.clipper, yaw: Math.PI },
  }),
  captions: night.captions,
  events: [
    { at: night.captions[0].from + 0.3, type: "act", actor: "emily", anim: "actLookNervous" },
    { at: night.captions[1].from, type: "act", actor: "emily", anim: "actPointForward" },
    { at: night.captions[2].from, type: "act", actor: "snoop", anim: "actAsk" },
    { at: night.captions[2].from + 0.5, type: "act", actor: "clipper", anim: "actShrug" },
    { at: night.captions[3].from, type: "act", actor: "emily", anim: "actLaughing" },
    { at: night.captions[3].from + 0.8, type: "act", actor: "snoop", anim: "actNodSarcastic" },
  ],
};

// ---------- Haze's last entry, and Manfred ----------

const journal = lines(0.8, [
  ["Clipper Zaza", "Here. Haze's last entry — written the night he left."],
  [null, "'The stone must never reach the throne. I carry it home, to the mountains where the river is born.'"],
  [null, "'The giant sleeps there. He will keep it until a Zaza comes who does not want it.'"],
  ["Clipper Zaza", "The giant sleeps... what giant?"],
]);
const manfredLines = lines(journal.end + 2.4, [
  ["Manfred El Hashish", "Thank you, cousin. You found it for us."],
  ["Clipper Zaza", "Cousin?"],
  ["Manfred El Hashish", "Manfred El Hashish. Doobie's son. Your family's other disappointment."],
  ["Manfred El Hashish", "Take the page. Kill the rest."],
]);

/** Haze's riddle — and then Manfred El Hashish walks out of the dark. */
export const HAZE_JOURNAL: CutsceneDefinition = {
  ...sequence(
    "hazeJournal",
    [
      orbitShot({
        id: "journal-read",
        seconds: journal.end + 0.4,
        focus: above(LIBRARY.clipper, 1.6),
        radius: 4.2,
        beta: 1.4,
        fromAngle: -1.2,
        sweep: 0.4,
        handover: false,
      }),
      pathShot({
        id: "journal-manfred",
        seconds: manfredLines.end - journal.end - 0.4 + 0.6,
        handover: false,
        keys: [
          { position: above(offset(LIBRARY.clipper, -2, -3), 2), lookAt: above(offset(LIBRARY.manfred, 4, 6), 1.6) },
          { position: above(offset(LIBRARY.clipper, -3, -2), 2.4), lookAt: above(between(LIBRARY.manfred, LIBRARY.clipper), 1.6) },
        ],
      }),
    ],
    {
      timeOfDay: 0.82,
      actors: [
        actor("clipper", LOOKS.clipper, LIBRARY.clipper, { yaw: Math.PI }),
        actor("emily", LOOKS.emily, LIBRARY.emily, { toward: LIBRARY.clipper }),
        actor("snoop", LOOKS.snoop, LIBRARY.snoop, { toward: LIBRARY.clipper }),
        actor("manfred", LOOKS.manfred, offset(LIBRARY.manfred, 8, 10), { toward: LIBRARY.clipper }),
        actor("oppA", LOOKS.thug, offset(LIBRARY.oppA, 8, 10), { toward: LIBRARY.clipper }),
        actor("oppB", LOOKS.brute, offset(LIBRARY.oppB, 4, 12), { toward: LIBRARY.clipper }),
        actor("oppC", LOOKS.tim, offset(LIBRARY.oppC, 6, 10), { toward: LIBRARY.clipper }),
      ],
      hideNpcs: ["emily-cookies", "snoop"],
      hidePlayer: true,
      playerAt: { ...LIBRARY.clipper, yaw: yawFrom(LIBRARY.clipper, LIBRARY.manfred) },
    },
  ),
  captions: [...journal.captions, ...manfredLines.captions],
  events: [
    { at: journal.end, type: "move", actor: "manfred", to: LIBRARY.manfred, seconds: 2.4 },
    { at: journal.end, type: "move", actor: "oppA", to: LIBRARY.oppA, seconds: 2.4 },
    { at: journal.end + 0.2, type: "move", actor: "oppB", to: LIBRARY.oppB, seconds: 2.4 },
    { at: journal.end + 0.2, type: "move", actor: "oppC", to: LIBRARY.oppC, seconds: 2.4 },
    { at: journal.end + 0.4, type: "face", actor: "clipper", toward: LIBRARY.manfred },
    { at: manfredLines.captions[0].from, type: "act", actor: "manfred", anim: "actClap" },
    { at: manfredLines.captions[0].from + 0.4, type: "act", actor: "emily", anim: "actTerrified" },
    { at: manfredLines.captions[1].from, type: "act", actor: "clipper", anim: "actSurprised" },
    { at: manfredLines.captions[2].from, type: "act", actor: "manfred", anim: "actFormalBow" },
    { at: manfredLines.captions[3].from, type: "act", actor: "manfred", anim: "actDismiss" },
    { at: manfredLines.captions[3].from + 0.6, type: "act", actor: "oppB", anim: "insult" },
  ],
};

// ---------- The torn page ----------

const torn = lines(1.8, [
  ["Manfred El Hashish", "Ha... you hit like your father. Father says he fought well too — right up until he lost his head."],
  ["Clipper Zaza", "No — the page!"],
  ["Manfred El Hashish", "Half for you, half for me. Let's see who reaches the giant first."],
  ["Emily Cookies", "Clipper... your uncle is the KING?"],
  ["Snoop Cordozar", "Long story. Guards are coming."],
]);

/** Manfred gets up, tears Haze's page in two and runs. */
export const TORN_PAGE: CutsceneDefinition = {
  ...orbitShot({
    id: "tornPage",
    seconds: torn.end + 0.8,
    focus: above(between(LIBRARY.manfred, LIBRARY.clipper), 1.4),
    radius: 8,
    beta: 1.3,
    fromAngle: 1.8,
    sweep: -0.8,
    timeOfDay: 0.84,
    actors: [
      actor("manfred", LOOKS.manfred, LIBRARY.manfred, { toward: LIBRARY.clipper, anim: "fallingBackDeath" }),
      actor("clipper", LOOKS.clipper, offset(LIBRARY.clipper, 0, 2), { toward: LIBRARY.manfred }),
      actor("emily", LOOKS.emily, LIBRARY.emily, { toward: LIBRARY.clipper }),
      actor("snoop", LOOKS.snoop, LIBRARY.snoop, { toward: LIBRARY.manfred }),
    ],
    hideNpcs: ["emily-cookies", "snoop"],
    hidePlayer: true,
    playerAt: { ...offset(LIBRARY.clipper, 0, 2), yaw: 0 },
  }),
  captions: torn.captions,
  events: [
    { at: 0.6, type: "act", actor: "manfred", anim: "kipUp" },
    { at: torn.captions[0].from + 0.6, type: "act", actor: "manfred", anim: "actLaughing" },
    { at: torn.captions[1].from, type: "act", actor: "clipper", anim: "actYellOut" },
    { at: torn.captions[2].from, type: "act", actor: "manfred", anim: "taunt" },
    { at: torn.captions[2].from + 1.6, type: "move", actor: "manfred", to: offset(LIBRARY.manfred, 30, 16), seconds: 4, run: true },
    { at: torn.captions[3].from, type: "face", actor: "clipper", toward: LIBRARY.emily },
    { at: torn.captions[3].from, type: "act", actor: "emily", anim: "actSurprised" },
    { at: torn.captions[4].from, type: "act", actor: "snoop", anim: "actLookNervous" },
    { at: torn.end, type: "hide", actor: "manfred" },
  ],
};

// ---------- The knight ----------

const guards = lines(2.6, [
  ["Jeremias Blunt", "Nobody move! A brawl at the Ancient Library — at midnight?"],
  ["Emily Cookies", "Sir Jeremias! Thieves broke into the archive. My friends stopped them."],
  ["Jeremias Blunt", "Your friends. At midnight. With swords."],
]);

/** Sir Jeremias and the night watch come running. */
export const GUARDS_ARRIVE: CutsceneDefinition = {
  ...orbitShot({
    id: "guardsArrive",
    seconds: guards.end + 0.8,
    focus: above(between(LIBRARY.clipper, { x: 31.5, z: -17 }), 1.6),
    radius: 9,
    beta: 1.3,
    fromAngle: -2.6,
    sweep: 0.6,
    timeOfDay: 0.85,
    actors: [
      actor("jeremias", LOOKS.jeremias, { x: 45.5, z: -12 }, { toward: LIBRARY.clipper }),
      actor("watchA", LOOKS.soldier, { x: 47.5, z: -9 }, { toward: LIBRARY.clipper }),
      actor("watchB", LOOKS.soldier, { x: 48.5, z: -14 }, { toward: LIBRARY.clipper }),
      actor("clipper", LOOKS.clipper, LIBRARY.clipper, { toward: { x: 31.5, z: -17 } }),
      actor("emily", LOOKS.emily, LIBRARY.emily, { toward: { x: 31.5, z: -17 } }),
    ],
    hideNpcs: ["jeremias-blunt", "emily-cookies"],
    hidePlayer: true,
    playerAt: { ...LIBRARY.clipper, yaw: 0.4 },
  }),
  captions: guards.captions,
  events: [
    { at: 0.2, type: "move", actor: "jeremias", to: { x: 31.5, z: -17 }, seconds: 2.4, run: true, then: "point" },
    { at: 0.3, type: "move", actor: "watchA", to: { x: 34.5, z: -15 }, seconds: 2.4, run: true },
    { at: 0.3, type: "move", actor: "watchB", to: { x: 35.5, z: -19 }, seconds: 2.4, run: true },
    { at: guards.captions[1].from, type: "act", actor: "emily", anim: "actArguing" },
    { at: guards.captions[2].from, type: "act", actor: "jeremias", anim: "actShakeAnnoyed" },
    { at: guards.captions[2].from + 0.6, type: "act", actor: "clipper", anim: "actShrug" },
  ],
};

// ---------- The king's wrath ----------

const palace = { doobie: { x: 32.5, z: 15.8 }, captain: { x: 33, z: 12 }, chantal: { x: 36, z: 16.2 } };
const wrath = lines(0.8, [
  ["Guard Captain", "Majesty. The Opps broke into the Ancient Library tonight. The Cordozar boy was there."],
  ["King Doobie El Hashish", "The Cordozar boy. My brother's son... in my own city."],
  ["King Doobie El Hashish", "Seal every gate. Search every cellar. I want him alive — he knows where my father's friend went."],
  ["Queen Chantal El Hashish", "He's just a boy, Doobie."],
  ["King Doobie El Hashish", "So was I, once. Nobody spared me."],
]);

/** At the palace, in the dark: Doobie gives his orders. Chantal listens. */
export const THRONE_ROOM: CutsceneDefinition = {
  ...orbitShot({
    id: "throneRoom",
    seconds: wrath.end + 0.8,
    focus: above(palace.doobie, 1.7),
    radius: 7,
    beta: 1.36,
    fromAngle: -1.9,
    sweep: 0.7,
    timeOfDay: 0.86,
    actors: [
      actor("doobie", LOOKS.doobie, palace.doobie, { toward: palace.captain }),
      actor("captain", LOOKS.soldier, palace.captain, { toward: palace.doobie, anim: "talking1" }),
      actor("chantal", LOOKS.chantal, palace.chantal, { toward: palace.doobie }),
    ],
  }),
  captions: wrath.captions,
  events: [
    { at: wrath.captions[0].from + 0.4, type: "act", actor: "captain", anim: "actFormalBow" },
    { at: wrath.captions[1].from, type: "act", actor: "doobie", anim: "actThinking" },
    { at: wrath.captions[2].from, type: "act", actor: "doobie", anim: "actAngryPoint" },
    { at: wrath.captions[2].from + 1, type: "act", actor: "captain", anim: "actSalute" },
    { at: wrath.captions[3].from, type: "act", actor: "chantal", anim: "actSad" },
    { at: wrath.captions[4].from, type: "face", actor: "doobie", toward: palace.chantal },
    { at: wrath.captions[4].from, type: "act", actor: "doobie", anim: "actDismiss" },
  ],
};

// ---------- The sealed gate ----------

/** The south gate's guard, inside the walls. */
export const SOUTH_GATE = {
  player: { x: 0, z: -215 },
  captain: { x: 0, z: -230 },
  left: { x: -4, z: -227 },
  right: { x: 4, z: -227 },
};
const sealed = lines(1.6, [
  ["Royal Soldier", "Gate's sealed by order of the king! Nobody leaves the city!"],
  ["Royal Soldier", "...Wait. That face. It's him! Seize him!"],
]);

/** Royal soldiers hold the south gate. */
export const SEALED_GATE: CutsceneDefinition = {
  ...orbitShot({
    id: "sealedGate",
    seconds: sealed.end + 0.6,
    focus: above(between(SOUTH_GATE.player, SOUTH_GATE.captain), 1.6),
    radius: 11,
    beta: 1.3,
    fromAngle: 0.3,
    sweep: 0.5,
    timeOfDay: 0.92,
    actors: [
      actor("captain", LOOKS.soldier, SOUTH_GATE.captain, { toward: SOUTH_GATE.player }),
      actor("left", LOOKS.soldier, SOUTH_GATE.left, { toward: SOUTH_GATE.player }),
      actor("right", LOOKS.soldier, SOUTH_GATE.right, { toward: SOUTH_GATE.player }),
      actor("clipper", LOOKS.clipper, SOUTH_GATE.player, { toward: SOUTH_GATE.captain }),
    ],
    hidePlayer: true,
    playerAt: { ...SOUTH_GATE.player, yaw: Math.PI },
  }),
  captions: sealed.captions,
  events: [
    { at: sealed.captions[0].from, type: "act", actor: "captain", anim: "actYell" },
    { at: sealed.captions[1].from, type: "act", actor: "captain", anim: "actAngryPoint" },
    { at: sealed.captions[1].from + 0.6, type: "act", actor: "left", anim: "taunt" },
  ],
};

// ---------- Where the river is born ----------

const outside = { clipper: { x: -1.5, z: -263 }, snoop: { x: 1.5, z: -264 } };
const river = lines(0.8, [
  ["Snoop Cordozar", "Half a page. Half a riddle. Manfred has the rest."],
  ["Clipper Zaza", "'Where the river is born.' Snoop... the river at home comes down from the northern mountains."],
  ["Snoop Cordozar", "Then this sleeping giant is up there somewhere."],
  ["Clipper Zaza", "And so is Manfred, soon. We go home first. Your father needs to hear this."],
]);

/** Dawn outside the walls: Clipper works out the first half of the riddle. End of Chapter Three. */
export const RIVER_IS_BORN: CutsceneDefinition = {
  ...orbitShot({
    id: "riverIsBorn",
    seconds: river.end + 1.4,
    focus: above(between(outside.clipper, outside.snoop), 1.6),
    radius: 7,
    beta: 1.32,
    fromAngle: -1.4,
    sweep: -1.1,
    timeOfDay: 0.03,
    actors: [actor("clipper", LOOKS.clipper, outside.clipper, { yaw: -2.3 }), actor("snoop", LOOKS.snoop, outside.snoop, { toward: outside.clipper, anim: "talking1" })],
    hidePlayer: true,
    playerAt: { ...outside.clipper, yaw: -2.3 },
  }),
  captions: river.captions,
  events: [
    { at: river.captions[0].from, type: "act", actor: "snoop", anim: "actSigh" },
    { at: river.captions[1].from, type: "act", actor: "clipper", anim: "actPointForward" },
    { at: river.captions[3].from, type: "face", actor: "clipper", toward: outside.snoop },
    { at: river.captions[2].from, type: "act", actor: "snoop", anim: "actThinking" },
    { at: river.captions[3].from, type: "act", actor: "clipper", anim: "actNodYes" },
  ],
};
