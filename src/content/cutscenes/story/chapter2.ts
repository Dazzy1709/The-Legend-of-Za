// src/content/cutscenes/story/chapter2.ts
// Chapter Two: The Road to Kushtar. Chronic tells Clipper about Benjamin
// Haze, an ambush on the river road, the capital's west gate, King
// Doobie's address from the palace, and the Opps' council at night.

import type { CutsceneDefinition } from "../../../babylon/cutscenes/types";
import { orbitShot } from "../shots/orbit";
import { pathShot } from "../shots/path";
import { sequence } from "../shots/sequence";
import { inSplifford } from "../../world/geography";
import { LOOKS, above, actor, between, lines, offset, yawFrom } from "./cast";

// ---------- First light ----------

const porch = {
  chronic: inSplifford(-16, 12.5),
  mama: inSplifford(-12, 13),
  snoop: inSplifford(-10, 10.5),
  clipper: inSplifford(-14, 9),
};
const haze = lines(0.8, [
  ["Chronic Cordozar", "You know your grandfather was King Zaza. What you don't know is the name Benjamin Haze."],
  ["Chronic Cordozar", "Haze was his best friend. Governor of Kushtar. The only man he ever trusted with the stone."],
  ["Chronic Cordozar", "The night your father died, the king gave Haze the Holy Za to hide. Haze rode out — and never came back."],
  ["Chronic Cordozar", "No body. No stone. Doobie has hunted for both for sixteen years. Now the Opps are hunting too."],
  ["Chronic Cordozar", "If Haze left any trail at all, it's in the old records in Kushtar."],
  ["Mama Cordozar", "And you'll both eat something before you go anywhere."],
  ["Snoop Cordozar", "Both? So I'm coming. Good. Someone has to keep him alive."],
]);

/** Dawn on the porch: Chronic finally tells Clipper about Benjamin Haze. */
export const FIRST_LIGHT: CutsceneDefinition = {
  ...orbitShot({
    id: "firstLight",
    seconds: haze.end + 1,
    focus: above(between(porch.chronic, porch.clipper), 1.5),
    radius: 8,
    beta: 1.33,
    fromAngle: -1.3,
    sweep: 0.9,
    timeOfDay: 0.03,
    actors: [
      actor("chronic", LOOKS.chronic, porch.chronic, { toward: porch.clipper, anim: "talking1" }),
      actor("mama", LOOKS.mama, porch.mama, { toward: porch.clipper }),
      actor("snoop", LOOKS.snoop, porch.snoop, { toward: porch.chronic }),
      actor("clipper", LOOKS.clipper, porch.clipper, { toward: porch.chronic }),
    ],
    hideNpcs: ["chronic-cordozar", "mama-cordozar", "snoop"],
    hidePlayer: true,
    playerAt: { ...porch.clipper, yaw: yawFrom(porch.clipper, porch.chronic) },
  }),
  captions: haze.captions,
  events: [
    { at: haze.captions[0].from + 0.4, type: "act", actor: "clipper", anim: "actSurprised" },
    { at: haze.captions[1].from + 0.6, type: "act", actor: "snoop", anim: "actNodThoughtful" },
    { at: haze.captions[2].from, type: "act", actor: "chronic", anim: "actSad" },
    { at: haze.captions[3].from, type: "act", actor: "chronic", anim: "actShakeThoughtful" },
    { at: haze.captions[3].from + 1.2, type: "act", actor: "clipper", anim: "actLookNervous" },
    { at: haze.captions[4].from, type: "act", actor: "chronic", anim: "actPointForward" },
    { at: haze.captions[5].from, type: "act", actor: "mama", anim: "actAngryPoint" },
    { at: haze.captions[5].from + 1, type: "act", actor: "chronic", anim: "actShrug" },
    { at: haze.captions[6].from, type: "act", actor: "snoop", anim: "actLaughing" },
  ],
};

// ---------- The ambush on the road ----------

/** Where the ambush happens: the river road, halfway to the capital. */
export const AMBUSH = {
  player: { x: -322, z: 47 },
  leader: { x: -306, z: 42 },
  left: { x: -303, z: 48 },
  right: { x: -308, z: 36 },
};
const ambushLines = lines(3.2, [
  ["Opp", "Halt! Toll road, Zaza boy."],
  ["Opp", "The toll's gone up. Today it costs your head."],
  ["Snoop Cordozar", "...Friends of yours?"],
]);

/** Three Opps step out onto the road. */
export const AMBUSH_ON_THE_ROAD: CutsceneDefinition = {
  ...sequence(
    "ambushOnTheRoad",
    [
      pathShot({
        id: "ambush-reveal",
        seconds: 3.2,
        handover: false,
        keys: [
          { position: above({ x: -330, z: 54 }, 4), lookAt: above(AMBUSH.leader, 1.4) },
          { position: above({ x: -318, z: 50 }, 2.4), lookAt: above(AMBUSH.leader, 1.6) },
        ],
      }),
      orbitShot({
        id: "ambush-close",
        seconds: ambushLines.end - 3.2 + 0.6,
        focus: above(between(AMBUSH.player, AMBUSH.leader), 1.5),
        radius: 10,
        beta: 1.3,
        fromAngle: 1.2,
        sweep: 0.5,
        handover: false,
      }),
    ],
    {
      actors: [
        actor("leader", LOOKS.brute, offset(AMBUSH.leader, 6, 8), { toward: AMBUSH.player }),
        actor("left", LOOKS.thug, offset(AMBUSH.left, 6, 8), { toward: AMBUSH.player }),
        actor("right", LOOKS.tim, offset(AMBUSH.right, 6, -6), { toward: AMBUSH.player }),
        actor("clipper", LOOKS.clipper, AMBUSH.player, { toward: AMBUSH.leader }),
        actor("snoop", LOOKS.snoop, offset(AMBUSH.player, -2, 2.5), { toward: AMBUSH.leader }),
      ],
      hidePlayer: true,
      playerAt: { ...AMBUSH.player, yaw: yawFrom(AMBUSH.player, AMBUSH.leader) },
    },
  ),
  captions: ambushLines.captions,
  events: [
    { at: 0.2, type: "move", actor: "leader", to: AMBUSH.leader, seconds: 2.4, run: true, then: "taunt" },
    { at: 0.3, type: "move", actor: "left", to: AMBUSH.left, seconds: 2.4, run: true },
    { at: 0.3, type: "move", actor: "right", to: AMBUSH.right, seconds: 2.4, run: true },
    { at: ambushLines.captions[1].from, type: "act", actor: "leader", anim: "point" },
    { at: ambushLines.captions[1].from + 0.5, type: "act", actor: "left", anim: "insult" },
    { at: ambushLines.captions[2].from, type: "act", actor: "snoop", anim: "actShrug" },
  ],
};

// ---------- The west gate ----------

const gateSpot = { x: -249, z: 0 };
const gateLines = lines(0.8, [
  [null, "Kushtar. The capital. Clipper hadn't seen its walls since he was three years old."],
  ["Gate Guard", "By order of the king, every traveller is searched! Papers!"],
  [null, "Posters on the gate: a reward for 'the son of the traitor Cone'."],
]);

/** The capital's west gate — searches, posters, and a knight who doesn't like country boys. */
export const THE_GATE: CutsceneDefinition = pathShot({
  id: "theGate",
  seconds: gateLines.end + 1,
  keys: [
    { position: above({ x: -297, z: 18 }, 9), lookAt: above(gateSpot, 6) },
    { position: above({ x: -273, z: 10 }, 5), lookAt: above(gateSpot, 3) },
    { position: above({ x: -261, z: 5 }, 2.6), lookAt: above({ x: -248, z: 6 }, 1.7) },
  ],
  captions: gateLines.captions,
  timeOfDay: 0.16,
  playerAt: { x: -259, z: 1, yaw: Math.PI / 2 },
  events: [{ at: gateLines.captions[1].from, type: "say", npcId: "jeremias-blunt", text: "Papers!", seconds: 2.5 }],
});

// ---------- The king's address ----------

// On the palace steps (the market stall in front of the palace sits to the south-west — kept out of shot).
const balcony = { doobie: { x: 32.5, z: 15.8 }, chantal: { x: 36, z: 16.2 }, guardA: { x: 29.7, z: 15.6 }, guardB: { x: 39.5, z: 15.6 } };
const crowdSpot = { x: -2, z: -2 };
const address = lines(0.8, [
  ["King Doobie El Hashish", "People of Kushtar! Sixteen years ago, my father was murdered."],
  ["King Doobie El Hashish", "Murdered by his own son — my brother Cone, a traitor who wanted the stone for himself."],
  ["King Doobie El Hashish", "Cone's son still lives. He carries his father's poison in his blood."],
  ["King Doobie El Hashish", "A thousand gold to whoever brings him to me. Alive... if possible."],
  [null, "Beside the king stood the queen. Chantal El Hashish — Clipper's mother. He hadn't seen her in sixteen years."],
  ["Snoop Cordozar", "Clipper. Don't. Not here. Come on."],
]);

/** Doobie speaks from the palace steps; Chantal stands beside him. */
export const KINGS_ADDRESS: CutsceneDefinition = {
  ...sequence(
    "kingsAddress",
    [
      pathShot({
        id: "address-wide",
        seconds: address.captions[2].from,
        handover: false,
        keys: [
          { position: above({ x: 47.5, z: -12 }, 5), lookAt: above(balcony.doobie, 2.5) },
          { position: above({ x: 40.5, z: 3 }, 3), lookAt: above(balcony.doobie, 2) },
        ],
      }),
      orbitShot({
        id: "address-king",
        seconds: address.captions[4].from - address.captions[2].from,
        focus: above(balcony.doobie, 1.7),
        radius: 6,
        beta: 1.42,
        fromAngle: -1.3,
        sweep: 0.3,
        handover: false,
      }),
      orbitShot({
        id: "address-queen",
        seconds: address.captions[5].from - address.captions[4].from,
        focus: above(balcony.chantal, 1.7),
        radius: 4.5,
        beta: 1.4,
        fromAngle: -1.7,
        sweep: 0.25,
        handover: false,
      }),
      orbitShot({
        id: "address-clipper",
        seconds: address.end - address.captions[5].from + 0.6,
        focus: above(crowdSpot, 1.6),
        radius: 5,
        beta: 1.35,
        fromAngle: 1.3,
        sweep: 0.3,
        handover: false,
      }),
    ],
    {
      timeOfDay: 0.3,
      actors: [
        actor("doobie", LOOKS.doobie, balcony.doobie, { yaw: Math.PI, anim: "talking1" }),
        actor("chantal", LOOKS.chantal, balcony.chantal, { yaw: Math.PI }),
        actor("guardA", LOOKS.soldier, balcony.guardA, { yaw: Math.PI }),
        actor("guardB", LOOKS.soldier, balcony.guardB, { yaw: Math.PI }),
        actor("clipper", LOOKS.clipper, crowdSpot, { toward: balcony.doobie }),
        actor("snoop", LOOKS.snoop, offset(crowdSpot, -1.4, -1.2), { toward: crowdSpot }),
      ],
      hideNpcs: ["snoop"],
      hidePlayer: true,
      playerAt: { ...offset(crowdSpot, -4, -6), yaw: Math.PI },
    },
  ),
  captions: address.captions,
  events: [
    { at: address.captions[0].from, type: "act", actor: "doobie", anim: "actRally" },
    { at: address.captions[0].from + 0.3, type: "act", actor: "guardA", anim: "actSalute" },
    { at: address.captions[0].from + 0.4, type: "act", actor: "guardB", anim: "actSalute" },
    { at: address.captions[1].from, type: "act", actor: "doobie", anim: "actAngryPoint" },
    { at: address.captions[1].from + 0.5, type: "act", actor: "clipper", anim: "actShakeAnnoyed" },
    { at: address.captions[2].from, type: "act", actor: "doobie", anim: "actYell" },
    { at: address.captions[3].from, type: "act", actor: "doobie", anim: "actDismiss" },
    { at: address.captions[4].from, type: "act", actor: "chantal", anim: "actSad" },
    { at: address.captions[4].from + 0.3, type: "act", actor: "clipper", anim: "actSigh" },
    { at: address.captions[5].from, type: "act", actor: "snoop", anim: "talking2" },
    { at: address.captions[5].from + 1.2, type: "move", actor: "clipper", to: offset(crowdSpot, -4, -6), seconds: 2.5 },
  ],
};

// ---------- The Opps' council ----------

const camp = { aubrey: { x: -32, z: -36 }, tim: { x: -29, z: -38.5 }, manfred: { x: -35.5, z: -38.5 }, thugA: { x: -30, z: -33 }, thugB: { x: -34, z: -33 } };
const council = lines(0.8, [
  ["Tim Kush", "He was in Splifford, Aubrey. Just like you said. The Cordozars hid him."],
  ["Aubrey Gramm", "Of course they did. Everyone protects a prince."],
  ["Aubrey Gramm", "Nobody protected me. My parents coughed themselves to death in a room with no fire."],
  ["Aubrey Gramm", "When I hold the Holy Za, no child in Eladoria goes hungry again."],
  ["Manfred El Hashish", "Spare me the sermon, Gramm. My father murdered my mother for a new name."],
  ["Manfred El Hashish", "I want that stone so I can watch him lose everything he killed for."],
  ["Aubrey Gramm", "Haze was governor here. His records are in the Ancient Library."],
  ["Aubrey Gramm", "We take them tonight — before the king's men do. Or the Zaza boy."],
]);

/** Behind the Rathaus at night: Aubrey Gramm, Tim Kush and Manfred El Hashish. End of Chapter Two. */
export const THE_OPPS: CutsceneDefinition = {
  ...orbitShot({
    id: "theOpps",
    seconds: council.end + 1,
    focus: above(camp.aubrey, 1.4),
    radius: 8,
    beta: 1.25,
    fromAngle: -0.6,
    sweep: 1.4,
    timeOfDay: 0.78,
    actors: [
      actor("aubrey", LOOKS.aubrey, camp.aubrey, { yaw: Math.PI }),
      actor("tim", LOOKS.tim, camp.tim, { toward: camp.aubrey }),
      actor("manfred", LOOKS.manfred, camp.manfred, { toward: camp.aubrey }),
      actor("thugA", LOOKS.thug, camp.thugA, { toward: camp.aubrey }),
      actor("thugB", LOOKS.brute, camp.thugB, { toward: camp.aubrey }),
    ],
  }),
  captions: council.captions,
  events: [
    { at: council.captions[0].from, type: "act", actor: "tim", anim: "talking1" },
    { at: council.captions[1].from, type: "act", actor: "aubrey", anim: "actLaughing" },
    { at: council.captions[2].from, type: "act", actor: "aubrey", anim: "actSad" },
    { at: council.captions[3].from, type: "act", actor: "aubrey", anim: "actRally" },
    { at: council.captions[3].from + 0.6, type: "act", actor: "thugA", anim: "actClap" },
    { at: council.captions[4].from, type: "act", actor: "manfred", anim: "actDismiss" },
    { at: council.captions[5].from, type: "act", actor: "manfred", anim: "actAngryGesture" },
    { at: council.captions[6].from, type: "act", actor: "aubrey", anim: "actPointForward" },
    { at: council.captions[7].from, type: "act", actor: "aubrey", anim: "actWhisper" },
    { at: council.captions[7].from + 0.4, type: "act", actor: "thugB", anim: "taunt" },
  ],
};
