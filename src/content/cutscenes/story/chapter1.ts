// src/content/cutscenes/story/chapter1.ts
// Chapter One: Splifford. The legend, a morning at home, strangers at the
// docks, Kenny's secret, dusk with Mary Jane, and the night the Opps came.
// The missions that play these are in content/story/missions.ts.

import type { CutsceneDefinition } from "../../../babylon/cutscenes/types";
import { orbitShot } from "../shots/orbit";
import { pathShot } from "../shots/path";
import { sequence } from "../shots/sequence";
import { spread } from "../../../../shared/mapShrink";
import { inSplifford } from "../../world/geography";
import { LOOKS, SP, above, actor, between, lines, offset, yawFrom } from "./cast";

// ---------- The prologue ----------

const legend = lines(0.8, [
  [null, "Eladoria. A land of rivers, forests and mountains, ruled from the capital, Kushtar."],
  [null, "Long ago a green stone fell from the sky. King J.R. Zaza touched it — the Holy Za."],
  [null, "Wounds closed in seconds. Rage left him for good. No challenger ever beat him, and he spared every one."],
]);
const murder = lines(0.6, [
  [null, "But his son Doobie wanted the stone — and the throne."],
  [null, "He poisoned his brother Cone, killed him in a duel, and at his own coronation..."],
  [null, "...drove a knife into his father's heart."],
  ["King J.R. Zaza", "You will never find it."],
]);
const flight = lines(0.6, [
  [null, "Doobie took the crown and a new name: El Hashish. The Holy Za was never found."],
  [null, "Cone's little boy ran into the wilds — and was never seen in Kushtar again."],
  [null, "Sixteen years later..."],
]);

/** New game: the legend, the murder, the flight — then a quiet dawn in Splifford, and Snoop at the door. */
export const PROLOGUE = sequence(
  "prologue",
  [
    orbitShot({
      id: "prologue-legend",
      seconds: legend.end + 0.6,
      focus: { x: 18, y: 10, z: 26 },
      radius: 85,
      beta: 1.08,
      fromAngle: -2.4,
      sweep: 1.1,
      handover: false,
      captions: legend.captions,
    }),
    pathShot({
      id: "prologue-murder",
      seconds: murder.end + 0.8,
      handover: false,
      keys: [
        { position: { x: 0, y: 30, z: -40 }, lookAt: { x: 18, y: 10, z: 22 } },
        { position: { x: 10, y: 14, z: -6 }, lookAt: { x: 18, y: 8, z: 22 } },
        { position: { x: 16, y: 9, z: 6 }, lookAt: { x: 18, y: 7, z: 18 } },
      ],
      captions: murder.captions,
      events: [
        { at: murder.captions[2].from - 0.4, type: "fade", opacity: 0.85, durationMs: 500 },
        { at: murder.captions[3].from + 0.4, type: "fade", opacity: 0, durationMs: 900 },
      ],
    }),
    pathShot({
      id: "prologue-flight",
      seconds: flight.end + 1.5,
      handover: false,
      keys: [
        // Out of the capital's west gate and away down the road, south-west along the river, to Splifford.
        { position: { x: -250, y: 30, z: 10 }, lookAt: { x: -330, y: 6, z: 20 } },
        { position: { ...spread(-360, -120), y: 40 }, lookAt: { ...spread(-410, -300), y: 8 } },
        { position: above(inSplifford(70, 70), 30), lookAt: above(inSplifford(-10, 4), 1) },
      ],
      captions: flight.captions,
    }),
    orbitShot({
      id: "prologue-splifford",
      seconds: 9,
      focus: above(inSplifford(-8, 6), 2),
      radius: 34,
      beta: 1.08,
      fromAngle: -0.9,
      sweep: -0.7,
      handover: false,
      captions: [
        { from: 0.4, to: 3.8, text: "Splifford. A river town, where nobody asks too many questions." },
        { from: 4, to: 8.6, speaker: "Snoop Cordozar", text: "CLIPPER! Mama's been calling you for an hour! Get out here!" },
      ],
      events: [{ at: 4.2, type: "say", npcId: "snoop", text: "Clipper! Get up!", seconds: 3.5 }],
    }),
  ],
  // Facing Snoop (east) so the follow camera settles west of Clipper, not inside the house behind him.
  { timeOfDay: 0.05, playerAt: { ...inSplifford(-14, 12.5), yaw: yawFrom(inSplifford(-14, 12.5), inSplifford(-9, 13)) } },
);

// ---------- Chronic comes home ----------

const chronicLines = lines(5.6, [
  ["Chronic Cordozar", "Clipper. Snoop. Good — you're both here."],
  ["Chronic Cordozar", "I rode all night from Kushtar. We need to talk. Now."],
]);
const chronicStop = inSplifford(-17, 9.5);

/** Snoop's father, a royal guard, comes home from the capital in a hurry. */
export const CHRONIC_RETURNS = pathShot({
  id: "chronicReturns",
  seconds: chronicLines.end + 0.8,
  keys: [
    { position: above(inSplifford(22, 14), 5), lookAt: above(inSplifford(10, 4), 1.4) },
    { position: above(inSplifford(0, 14), 3.5), lookAt: above(inSplifford(-8, 6), 1.5) },
    { position: above(inSplifford(-12, 3), 2.4), lookAt: above(chronicStop, 1.6) },
  ],
  actors: [actor("chronic", LOOKS.chronic, inSplifford(18, 4), { toward: chronicStop })],
  hideNpcs: ["chronic-cordozar"],
  events: [
    { at: 0.2, type: "move", actor: "chronic", to: inSplifford(-6, 4), seconds: 3.6, run: true },
    { at: 3.8, type: "move", actor: "chronic", to: chronicStop, seconds: 1.6, then: "talking1" },
    { at: chronicLines.captions[1].from, type: "act", actor: "chronic", anim: "point" },
  ],
  captions: chronicLines.captions,
  timeOfDay: 0.1,
});

// ---------- Strangers at the docks ----------

const clipperDock = inSplifford(-27, -10.5);
const stevenDock = inSplifford(-28.5, -14);
const timStop = inSplifford(-30, -7.5);
const docks = lines(5.2, [
  ["Tim Kush", "Jungleboy! Still hauling fish for rich men, I see."],
  ["Steven Jungleboy", "Tim Kush. I thought you'd left Splifford for good."],
  ["Tim Kush", "I did. Now I'm back on business. We're looking for an old man. Benjamin Haze."],
  ["Tim Kush", "...Well, well. Clipper. The orphan nobody wanted."],
  ["Clipper Zaza", "Get off our docks, Tim."],
  ["Tim Kush", "Careful. Aubrey Gramm sends his regards. He says your family owes the world a stone."],
  ["Tim Kush", "We'll be seeing you, Zaza."],
]);

/** Tim Kush and two Opps walk up the pier — and Tim knows exactly who Clipper is. */
export const STRANGERS_AT_THE_DOCKS: CutsceneDefinition = {
  ...sequence(
    "strangersAtTheDocks",
    [
      pathShot({
        id: "docks-arrive",
        seconds: 5.2,
        handover: false,
        keys: [
          { position: above(inSplifford(-46, -16), 3), lookAt: above(SP.pierEnd, 1.4) },
          { position: above(inSplifford(-36, -13), 2.6), lookAt: above(inSplifford(-40, -6), 1.5) },
        ],
      }),
      orbitShot({
        id: "docks-talk",
        seconds: docks.end - 5.2 + 1.6,
        focus: above(between(timStop, stevenDock), 1.5),
        radius: 7,
        beta: 1.36,
        fromAngle: 0.15,
        sweep: 0.5,
        handover: false,
      }),
    ],
    {
      actors: [
        actor("tim", LOOKS.tim, inSplifford(-53, -5.6), { toward: SP.quay }),
        actor("opp1", LOOKS.thug, inSplifford(-55, -4.9), { toward: SP.quay }),
        actor("opp2", LOOKS.brute, inSplifford(-55, -7.1), { toward: SP.quay }),
        actor("steven", LOOKS.steven, stevenDock, { toward: timStop }),
        actor("clipper", LOOKS.clipper, clipperDock, { toward: timStop }),
      ],
      hideNpcs: ["steven-jungleboy"],
      hidePlayer: true,
      playerAt: { ...clipperDock, yaw: yawFrom(clipperDock, timStop) },
    },
  ),
  captions: docks.captions,
  events: [
    { at: 0.2, type: "move", actor: "tim", to: timStop, seconds: 5.2 },
    { at: 0.4, type: "move", actor: "opp1", to: inSplifford(-33, -5.2), seconds: 5 },
    { at: 0.4, type: "move", actor: "opp2", to: inSplifford(-33.5, -8.6), seconds: 5 },
    { at: 5.6, type: "act", actor: "tim", anim: "taunt" },
    { at: docks.captions[3].from, type: "face", actor: "tim", toward: clipperDock },
    { at: docks.captions[3].from, type: "act", actor: "tim", anim: "point" },
    { at: docks.captions[4].from, type: "act", actor: "clipper", anim: "talking2" },
    { at: docks.captions[5].from, type: "act", actor: "opp2", anim: "insult" },
    { at: docks.captions[5].from, type: "act", actor: "tim", anim: "talking3" },
    { at: docks.captions[6].from + 0.6, type: "move", actor: "tim", to: SP.pierEnd, seconds: 4 },
    { at: docks.captions[6].from + 0.8, type: "move", actor: "opp1", to: inSplifford(-54, -5), seconds: 4 },
    { at: docks.captions[6].from + 0.8, type: "move", actor: "opp2", to: inSplifford(-54, -7), seconds: 4 },
  ],
};

// ---------- Kenny's family ----------

const papaSpot = inSplifford(16, 14);
const kennySpot = inSplifford(18.5, 12.5);
const quarrel = lines(0.6, [
  ["Papa Mousse", "Eighteen years old and not one day of honest work!"],
  ["Kenny Mousse", "Honest work? You sell Haze to the same guards who spit on us!"],
  ["Papa Mousse", "Your grandfather served a KING, boy. And look at you."],
  ["Kenny Mousse", "Grandpa served a king — and that king's son killed him for it!"],
  ["Papa Mousse", "...Get out of my sight."],
]);

/** Kenny and his father at it again in front of the Mousse house. */
export const MOUSSE_QUARREL = orbitShot({
  id: "mousseQuarrel",
  seconds: quarrel.end + 3,
  focus: above(between(papaSpot, kennySpot), 1.5),
  radius: 7.5,
  beta: 1.34,
  fromAngle: -1.2,
  sweep: 0.6,
  actors: [actor("papa", LOOKS.papaMousse, papaSpot, { toward: kennySpot, anim: "talking1" }), actor("kenny", LOOKS.kenny, kennySpot, { toward: papaSpot })],
  hideNpcs: ["kenny-mousse", "papa-mousse"],
  captions: quarrel.captions,
  events: [
    { at: quarrel.captions[0].from, type: "act", actor: "papa", anim: "actYell" },
    { at: quarrel.captions[0].from + 0.5, type: "act", actor: "kenny", anim: "actShakeAnnoyed" },
    { at: quarrel.captions[1].from, type: "act", actor: "kenny", anim: "actArguing" },
    { at: quarrel.captions[2].from, type: "act", actor: "papa", anim: "actAngryPoint" },
    { at: quarrel.captions[3].from, type: "act", actor: "kenny", anim: "actYellOut" },
    { at: quarrel.captions[4].from, type: "act", actor: "papa", anim: "actDismiss" },
    { at: quarrel.captions[4].from + 0.6, type: "move", actor: "kenny", to: inSplifford(24, 22), seconds: 3.2 },
    { at: quarrel.captions[4].from + 2.4, type: "act", actor: "papa", anim: "actSigh" },
  ],
});

// ---------- The Budmobile ----------

const budSpot = inSplifford(25, 27);
const kennyShed = inSplifford(22.5, 24.5);
const clipperShed = inSplifford(22, 21.5);
const budLines = lines(0.8, [
  ["Kenny Mousse", "Grandpa La Mousse built her with the inventors of Ganjagrad. For King Zaza himself."],
  ["Kenny Mousse", "No magic. Just hot air, Haze oil and a lot of swearing."],
  ["Kenny Mousse", "He said one day a Zaza would need her more than he did."],
  ["Kenny Mousse", "...I think that's you. Take her up. Gently."],
]);

/** Kenny pulls the cover off his grandfather's glider. */
export const THE_BUDMOBILE: CutsceneDefinition = {
  ...sequence(
    "theBudmobile",
    [
      pathShot({
        id: "bud-reveal",
        seconds: 6,
        handover: false,
        keys: [
          { position: above(inSplifford(18, 20), 2.2), lookAt: above(budSpot, 1.2) },
          { position: above(inSplifford(21, 22.5), 1.8), lookAt: above(budSpot, 1) },
        ],
      }),
      orbitShot({
        id: "bud-talk",
        seconds: budLines.end - 6 + 1,
        focus: above(between(kennyShed, clipperShed), 1.5),
        radius: 6.5,
        beta: 1.35,
        fromAngle: -2.8,
        sweep: 0.5,
        handover: false,
      }),
    ],
    {
      actors: [actor("kenny", LOOKS.kenny, kennyShed, { toward: clipperShed }), actor("clipper", LOOKS.clipper, clipperShed, { toward: budSpot })],
      hideNpcs: ["kenny-mousse"],
      hidePlayer: true,
      playerAt: { ...clipperShed, yaw: yawFrom(clipperShed, budSpot) },
    },
  ),
  captions: budLines.captions,
  events: [
    { at: 0.6, type: "act", actor: "kenny", anim: "actPointForward" },
    { at: 2.2, type: "act", actor: "clipper", anim: "actSurprised" },
    { at: 3, type: "act", actor: "kenny", anim: "talking1" },
    { at: budLines.captions[1].from, type: "act", actor: "kenny", anim: "actLaughing" },
    { at: budLines.captions[2].from, type: "face", actor: "clipper", toward: kennyShed },
    { at: budLines.captions[3].from, type: "act", actor: "kenny", anim: "actHandRaise" },
    { at: budLines.captions[3].from + 1.4, type: "act", actor: "clipper", anim: "actNodYes" },
  ],
};

// ---------- Dusk ----------

/** Sunset over the harbour — Mary Jane waits at the end of the pier. */
export const DUSK_AT_THE_PIER = orbitShot({
  id: "duskAtThePier",
  seconds: 9,
  focus: above(SP.pierMid, 1.5),
  radius: 26,
  beta: 1.22,
  fromAngle: 0.6,
  sweep: -0.9,
  timeOfDay: 0.46,
  captions: [
    { from: 0.6, to: 4.4, text: "That evening, the river turned to gold." },
    { from: 4.6, to: 8.6, text: "Mary Jane was waiting at the end of the pier. She usually was." },
  ],
});

// ---------- The night the Opps came ----------

const raidPlayer = inSplifford(-14, 9);
const raidLines = lines(4.4, [
  ["Snoop Cordozar", "CLIPPER! Opps — in the square! Four of them!"],
  ["Tim Kush", "Burn nothing. Take everything. And find me the Zaza boy."],
  ["Tim Kush", "...There he is. Get him!"],
]);

/** Where the raid's squad stands when the fight starts (the actors' final spots). */
export const RAID_SQUAD_SPOTS = {
  tim: inSplifford(4, 4),
  opp1: inSplifford(6, 7.5),
  opp2: inSplifford(6, 0.5),
  opp3: inSplifford(9, 4),
};

/** Night. Tim Kush comes back with three Opps. */
export const OPPS_RAID: CutsceneDefinition = {
  ...sequence(
    "oppsRaid",
    [
      pathShot({
        id: "raid-arrive",
        seconds: 4.4,
        handover: false,
        keys: [
          { position: above(inSplifford(28, -4), 3), lookAt: above(inSplifford(38, 4), 1.4) },
          { position: above(inSplifford(14, -6), 2.6), lookAt: above(inSplifford(8, 4), 1.5) },
        ],
      }),
      orbitShot({
        id: "raid-square",
        seconds: raidLines.end - 4.4 + 0.6,
        focus: above(between(RAID_SQUAD_SPOTS.tim, raidPlayer), 1.5),
        radius: 19,
        beta: 1.18,
        fromAngle: -1.7,
        sweep: 0.35,
        handover: false,
      }),
    ],
    {
      timeOfDay: 0.72,
      actors: [
        actor("tim", LOOKS.tim, inSplifford(40, 4), { toward: SP.square }),
        actor("opp1", LOOKS.thug, inSplifford(42, 6), { toward: SP.square }),
        actor("opp2", LOOKS.brute, inSplifford(42, 2), { toward: SP.square }),
        actor("opp3", LOOKS.thug, inSplifford(44, 4), { toward: SP.square }),
        actor("snoop", LOOKS.snoop, inSplifford(-10, 10), { toward: SP.square }),
        actor("clipper", LOOKS.clipper, raidPlayer, { toward: SP.square }),
      ],
      hideNpcs: ["snoop"],
      hidePlayer: true,
      playerAt: { ...raidPlayer, yaw: yawFrom(raidPlayer, SP.square) },
    },
  ),
  captions: raidLines.captions,
  events: [
    { at: 0.2, type: "move", actor: "tim", to: RAID_SQUAD_SPOTS.tim, seconds: 4.2, run: true, then: "taunt" },
    { at: 0.3, type: "move", actor: "opp1", to: RAID_SQUAD_SPOTS.opp1, seconds: 4.2, run: true },
    { at: 0.3, type: "move", actor: "opp2", to: RAID_SQUAD_SPOTS.opp2, seconds: 4.2, run: true },
    { at: 0.4, type: "move", actor: "opp3", to: RAID_SQUAD_SPOTS.opp3, seconds: 4.2, run: true },
    { at: 4.4, type: "say", actor: "snoop", text: "Opps!!", seconds: 2 },
    { at: 4.6, type: "act", actor: "snoop", anim: "point" },
    { at: raidLines.captions[2].from, type: "act", actor: "tim", anim: "point" },
    { at: raidLines.captions[2].from + 0.6, type: "act", actor: "opp2", anim: "insult" },
  ],
};

const warning = lines(1.6, [
  ["Tim Kush", "Ugh... this isn't over, Zaza."],
  ["Tim Kush", "Aubrey will find what your grandfather hid. With you or without you."],
  ["Chronic Cordozar", "Clipper! Are you hurt?"],
  ["Chronic Cordozar", "They know who you are. Splifford isn't safe any more."],
  ["Chronic Cordozar", "At first light we ride for Kushtar. There's something I should have told you years ago."],
]);
const timDown = inSplifford(3, 2);
const clipperSquare = inSplifford(-3, 4);

/** After the fight: Tim limps off into the dark; Chronic comes running. End of Chapter One. */
export const TIMS_WARNING = orbitShot({
  id: "timsWarning",
  seconds: warning.end + 1,
  focus: above(between(timDown, clipperSquare), 1.4),
  radius: 8.5,
  beta: 1.3,
  fromAngle: -1.9,
  sweep: 0.8,
  actors: [
    actor("tim", LOOKS.tim, timDown, { toward: clipperSquare, anim: "fallingBackDeath" }),
    actor("clipper", LOOKS.clipper, clipperSquare, { toward: timDown }),
    actor("chronic", LOOKS.chronic, inSplifford(-14, 14), { toward: clipperSquare }),
  ],
  hideNpcs: ["chronic-cordozar"],
  hidePlayer: true,
  playerAt: { ...clipperSquare, yaw: yawFrom(clipperSquare, timDown) },
  captions: warning.captions,
  events: [
    { at: 0.6, type: "act", actor: "tim", anim: "kipUp" },
    { at: warning.captions[0].from + 0.4, type: "act", actor: "tim", anim: "actInjuredStumble" },
    { at: warning.captions[1].from, type: "act", actor: "tim", anim: "actAngryPoint" },
    { at: warning.captions[2].from - 0.4, type: "move", actor: "tim", to: offset(SP.quay, 0, 1), seconds: 3.4, gait: "actInjuredWalk" },
    { at: warning.captions[3].from + 0.3, type: "act", actor: "chronic", anim: "actLookNervous" },
    { at: warning.captions[2].from - 0.6, type: "move", actor: "chronic", to: offset(clipperSquare, -2, 2), seconds: 2.6, run: true, then: "talking1" },
    { at: warning.captions[2].from + 5.5, type: "hide", actor: "tim" },
    { at: warning.captions[3].from, type: "face", actor: "clipper", toward: offset(clipperSquare, -2, 2) },
  ],
});
