// src/content/cutscenes/story/chapter4.ts
// Chapter Four: Smoke over Splifford. The king's soldiers raid the
// village and take Chronic; Snoop breaks; the watchtower; Cone's key.

import type { CutsceneDefinition } from "../../../babylon/cutscenes/types";
import { orbitShot } from "../shots/orbit";
import { pathShot } from "../shots/path";
import { inSplifford, WATCHTOWER } from "../../world/geography";
import { LOOKS, SP, above, actor, between, lines, offset, yawFrom } from "./cast";

// ---------- Smoke ----------

const smoke = lines(1, [
  [null, "They saw the smoke from the road."],
  ["Snoop Cordozar", "No... that's our street. That's our HOUSE."],
]);

/** Riding home: smoke rising over Splifford. (Sets the flag that lights the fire — see GameEngine's smoke.) */
export const SMOKE_RISING: CutsceneDefinition = pathShot({
  id: "smokeRising",
  seconds: smoke.end + 2,
  keys: [
    { position: above(inSplifford(120, 40), 24), lookAt: above(SP.door, 6) },
    { position: above(inSplifford(70, 30), 16), lookAt: above(SP.door, 5) },
    { position: above(inSplifford(48, 14), 8), lookAt: above(SP.square, 3) },
  ],
  captions: smoke.captions,
  timeOfDay: 0.2,
  events: [{ at: 0.1, type: "flag", flag: "splifford-raided" }],
});

// ---------- The raid ----------

/** Where the royal soldiers hold the square. */
export const RAID = {
  captain: inSplifford(-2, 7),
  a: inSplifford(4, 9),
  b: inSplifford(-6, 1),
  c: inSplifford(6, 0),
  mama: inSplifford(-5, 10.5),
  papa: inSplifford(1, 11),
  player: inSplifford(24, 4),
};
const raidLines = lines(1, [
  ["Royal Captain", "By order of King Doobie, this village is under arrest for harbouring a traitor!"],
  ["Royal Captain", "The old guard is already on his way to the tower. Now — where is the boy?"],
  ["Mama Cordozar", "Clipper — RUN!"],
  ["Royal Captain", "...No need to look any further. Take him!"],
]);

/** Royal soldiers hold Mama Cordozar and Papa Mousse in the square. */
export const RAID_IN_PROGRESS: CutsceneDefinition = {
  ...orbitShot({
    id: "raidInProgress",
    seconds: raidLines.end + 0.6,
    focus: above(RAID.captain, 1.6),
    radius: 12,
    beta: 1.27,
    fromAngle: -0.3,
    sweep: -0.8,
    timeOfDay: 0.22,
    actors: [
      actor("captain", LOOKS.soldier, RAID.captain, { toward: RAID.player, anim: "talking1" }),
      actor("a", LOOKS.soldier, RAID.a, { toward: RAID.player }),
      actor("b", LOOKS.soldier, RAID.b, { toward: RAID.player }),
      actor("c", LOOKS.soldier, RAID.c, { toward: RAID.player }),
      actor("mama", LOOKS.mama, RAID.mama, { toward: RAID.player }),
      actor("papa", LOOKS.papaMousse, RAID.papa, { toward: RAID.captain }),
      actor("clipper", LOOKS.clipper, RAID.player, { toward: RAID.captain }),
    ],
    hidePlayer: true,
    playerAt: { ...RAID.player, yaw: yawFrom(RAID.player, RAID.captain) },
  }),
  captions: raidLines.captions,
  events: [
    { at: raidLines.captions[0].from, type: "act", actor: "captain", anim: "actYell" },
    { at: raidLines.captions[0].from + 0.5, type: "act", actor: "papa", anim: "actTerrified" },
    { at: raidLines.captions[1].from, type: "act", actor: "captain", anim: "actPointForward" },
    { at: raidLines.captions[1].from + 0.6, type: "act", actor: "mama", anim: "actCrying" },
    { at: raidLines.captions[2].from, type: "act", actor: "mama", anim: "actYellOut" },
    { at: raidLines.captions[3].from, type: "act", actor: "a", anim: "taunt" },
    { at: raidLines.captions[3].from + 0.4, type: "move", actor: "clipper", to: offset(RAID.player, -6, 0), seconds: 1.2, run: true },
  ],
};

// ---------- Snoop ----------

const snoopSpot = inSplifford(-9, 13);
const clipperSpot = inSplifford(-12, 10);
const anger = lines(0.8, [
  ["Snoop Cordozar", "Sixteen years. Sixteen years my father lied to the crown for you."],
  ["Snoop Cordozar", "And now he's in a cage — because of a stone none of us have ever even SEEN!"],
  ["Clipper Zaza", "...You're right. Stay with your mother, Snoop. I'll get him back myself."],
  ["Snoop Cordozar", "Idiot. I didn't say I was leaving. I said I'm angry."],
  ["Snoop Cordozar", "We get him back. Together."],
]);

/** By the burnt porch, Snoop says what he's never said. */
export const SNOOPS_ANGER: CutsceneDefinition = {
  ...orbitShot({
    id: "snoopsAnger",
    seconds: anger.end + 1,
    focus: above(between(snoopSpot, clipperSpot), 1.6),
    radius: 5.5,
    beta: 1.36,
    fromAngle: -0.4,
    sweep: 0.8,
    actors: [actor("snoop", LOOKS.snoop, snoopSpot, { toward: clipperSpot, anim: "insult" }), actor("clipper", LOOKS.clipper, clipperSpot, { toward: snoopSpot })],
    hideNpcs: ["snoop"],
    hidePlayer: true,
    playerAt: { ...clipperSpot, yaw: yawFrom(clipperSpot, snoopSpot) },
  }),
  captions: anger.captions,
  events: [
    { at: anger.captions[0].from + 0.2, type: "act", actor: "snoop", anim: "actArguing" },
    { at: anger.captions[1].from, type: "act", actor: "snoop", anim: "actAngryGesture" },
    { at: anger.captions[1].from + 0.6, type: "act", actor: "clipper", anim: "actRejected" },
    { at: anger.captions[2].from, type: "act", actor: "clipper", anim: "actNodThoughtful" },
    { at: anger.captions[3].from, type: "act", actor: "snoop", anim: "actShakeAnnoyed" },
    { at: anger.captions[4].from, type: "act", actor: "snoop", anim: "actHandRaise" },
    { at: anger.captions[4].from + 1, type: "act", actor: "clipper", anim: "actNodYes" },
  ],
};

// ---------- The watchtower ----------

/** The camp at the old watchtower: the cage, the fire, the soldiers. */
export const TOWER = {
  cage: { x: WATCHTOWER.x + 7, z: WATCHTOWER.z - 5 },
  fire: { x: WATCHTOWER.x + 1, z: WATCHTOWER.z - 9 },
  captain: { x: WATCHTOWER.x + 2, z: WATCHTOWER.z - 12 },
  a: { x: WATCHTOWER.x + 6, z: WATCHTOWER.z - 11 },
  b: { x: WATCHTOWER.x - 3, z: WATCHTOWER.z - 11 },
  c: { x: WATCHTOWER.x + 10, z: WATCHTOWER.z - 2 },
  d: { x: WATCHTOWER.x - 6, z: WATCHTOWER.z - 4 },
  approach: { x: WATCHTOWER.x - 8, z: WATCHTOWER.z - 26 },
};
const camp = lines(0.8, [
  ["Royal Captain", "The king wants the old guard alive until the boy comes for him. And he will come."],
  ["Chronic Cordozar", "Then you'll wait a long time. He's smarter than me."],
  ["Royal Captain", "...Or not. There he is. Take him!"],
]);

/** Chronic in the cage; soldiers round the fire. */
export const TOWER_CAMP: CutsceneDefinition = {
  ...pathShot({
    id: "towerCamp",
    seconds: camp.end + 0.6,
    keys: [
      { position: above(offset(TOWER.cage, 6, -6), 3), lookAt: above(TOWER.cage, 1.5) },
      { position: above(offset(TOWER.fire, -4, -8), 2.6), lookAt: above(TOWER.captain, 1.6) },
      { position: above(offset(TOWER.approach, 4, -4), 3), lookAt: above(TOWER.captain, 1.6) },
    ],
    timeOfDay: 0.74,
    actors: [
      actor("chronic", LOOKS.chronic, TOWER.cage, { toward: TOWER.fire }),
      actor("captain", LOOKS.soldier, TOWER.captain, { toward: TOWER.cage }),
      actor("a", LOOKS.soldier, TOWER.a, { toward: TOWER.fire }),
      actor("b", LOOKS.soldier, TOWER.b, { toward: TOWER.fire }),
      actor("clipper", LOOKS.clipper, TOWER.approach, { toward: TOWER.captain }),
    ],
    hidePlayer: true,
    playerAt: { ...TOWER.approach, yaw: yawFrom(TOWER.approach, TOWER.captain) },
  }),
  captions: camp.captions,
  events: [
    { at: camp.captions[0].from, type: "act", actor: "captain", anim: "talking1" },
    { at: camp.captions[1].from, type: "act", actor: "chronic", anim: "actLaughing" },
    { at: camp.captions[2].from, type: "face", actor: "captain", toward: TOWER.approach },
    { at: camp.captions[2].from, type: "act", actor: "captain", anim: "actAngryPoint" },
  ],
};

// ---------- The key ----------

const free = {
  chronic: offset(TOWER.cage, -2.5, -2.5),
  clipper: offset(TOWER.cage, -5, -4.5),
  snoop: offset(TOWER.cage, -2, -6),
};
const key = lines(0.8, [
  ["Chronic Cordozar", "You came. Both of you. Fools — the pair of you."],
  ["Chronic Cordozar", "Listen to me. The night before the duel, your father gave me this."],
  [null, "A small iron key, worn smooth, stamped with the Zaza crest."],
  ["Chronic Cordozar", "Benjamin Haze had two keys made for the Hotbox — the box that holds the stone."],
  ["Chronic Cordozar", "One went into the mountains with Haze. This is the other."],
  ["Chronic Cordozar", "Cone told me: if Doobie ever wins, give it to the boy."],
  ["Clipper Zaza", "My father knew."],
  ["Chronic Cordozar", "He knew his brother. That's why he left you a key, and not a crown."],
]);

/** Chronic, free, gives Clipper his father's key. End of Chapter Four. */
export const CHRONIC_FREED: CutsceneDefinition = {
  ...orbitShot({
    id: "chronicFreed",
    seconds: key.end + 1.2,
    focus: above(between(free.chronic, free.clipper), 1.6),
    radius: 6.5,
    beta: 1.33,
    fromAngle: 2.6,
    sweep: -0.9,
    timeOfDay: 0.8,
    actors: [
      actor("chronic", LOOKS.chronic, free.chronic, { toward: free.clipper, anim: "talking1" }),
      actor("clipper", LOOKS.clipper, free.clipper, { toward: free.chronic }),
      actor("snoop", LOOKS.snoop, free.snoop, { toward: free.chronic }),
    ],
    hidePlayer: true,
    playerAt: { ...free.clipper, yaw: yawFrom(free.clipper, free.chronic) },
  }),
  captions: key.captions,
  events: [
    { at: key.captions[0].from, type: "act", actor: "chronic", anim: "actShakeThoughtful" },
    { at: key.captions[1].from, type: "act", actor: "chronic", anim: "actWhisper" },
    { at: key.captions[2].from, type: "act", actor: "clipper", anim: "actExamine" },
    { at: key.captions[5].from, type: "act", actor: "chronic", anim: "actSad" },
    { at: key.captions[6].from, type: "act", actor: "clipper", anim: "actSigh" },
    { at: key.captions[7].from + 0.4, type: "act", actor: "snoop", anim: "actNodThoughtful" },
    { at: key.end, type: "flag", flag: "has-hotbox-key" },
  ],
};
