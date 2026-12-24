// src/content/cutscenes/story/chapterOne.ts
// Chapter One: The Holy Royal Knights. Clipper's eighteenth birthday in
// Splifford, the King's summons, the knighting before the palace, his two
// first orders — Trichome Glen beset, a sealed package for Hashbury — the
// order that followed its theft, the moment he refused it, the family he
// saved, his oath at home, and a rumour of a banished man in the
// mountains. The missions that play these are in content/story/missions.ts;
// the conversations between them in content/dialogue/chapterOne.ts.
//
// Staging rules every scene here keeps (the user's: "no characters just
// disappearing or anyone moving through buildings"):
//  - People stand and walk on open ground: a square, a lane between rings
//    of houses, a doorstep, a yard (actors also route round anything solid).
//  - Someone leaves a scene by walking out of the shot; "hide" only once
//    the camera is looking elsewhere.
//  - Whoever's still there when the scene ends stands where their NPC
//    stands afterwards (the mission's cast), so nobody jumps.
//  - Two people talking face each other; whoever speaks plays a talking
//    clip (CutsceneActors.speaking — both of them, by turns).

import type { CutsceneDefinition, CutsceneEvent } from "../../../babylon/cutscenes/types";
import { orbitShot } from "../shots/orbit";
import { pathShot } from "../shots/path";
import { sequence } from "../shots/sequence";
import { spread } from "../../../../shared/mapShrink";
import { inSplifford } from "../../world/geography";
import { sampleGroundHeight } from "../../../babylon/world/TerrainBuilder";
import { BUDBROOK, FAMILY, GLEN, HASHBURY, PALACE, from } from "../../story/places";
import { LOOKS, above, actor, between, lines, yawFrom } from "./cast";

const ground = (p: { x: number; z: number }, up: number) => ({ x: p.x, y: sampleGroundHeight(p.x, p.z) + up, z: p.z });

// =====================================================================
// Chapter Three opens: a birthday morning in Splifford
// =====================================================================

/**
 * Chapter Three's opening (it was the game's first scene, telling the legend, the murder and the flight — now played in the flashbacks,
 * Chapters One and Two): Splifford, fifteen years on, the morning Clipper turns eighteen, and Snoop at the door.
 */
export const K1_PROLOGUE = sequence(
  "k1Prologue",
  [
    orbitShot({
      id: "k1-splifford",
      seconds: 11.5,
      focus: above(inSplifford(-8, 6), 2),
      radius: 34,
      beta: 1.08,
      fromAngle: -0.9,
      sweep: -0.7,
      handover: false,
      captions: [
        { from: 0.4, to: 3.8, text: "Splifford. A river town, where nobody asks too many questions." },
        { from: 4, to: 7, text: "And today, one of its boys turns eighteen." },
        { from: 7.2, to: 11, speaker: "Snoop Cordozar", text: "CLIPPER! Happy birthday, you lazy lump — get out here!" },
      ],
      events: [{ at: 7.4, type: "say", npcId: "snoop", text: "Happy birthday!", seconds: 3.5 }],
    }),
  ],
  // Facing Snoop (east) so the follow camera settles west of Clipper, not inside the house behind him.
  { timeOfDay: 0.08, playerAt: { ...inSplifford(-14, 12.5), yaw: yawFrom(inSplifford(-14, 12.5), inSplifford(-9, 13)) } },
);

// =====================================================================
// A birthday tradition: the couchers in Papa Mousse's field
// =====================================================================

/** The couchers lounging in the Haze — where the fight's squad stands, too. */
export const FIELD_SQUAD = [inSplifford(-6, 54), inSplifford(5, 57), inSplifford(11, 50)];
/** Where Clipper and Snoop stop at the field's edge (Snoop stays there while the fight's on). */
export const FIELD_EDGE = { clipper: inSplifford(0.5, 41), snoop: inSplifford(-2.6, 40) };
const field = lines(3.6, [
  ["Snoop Cordozar", "There they are. Couchers. Lying in Papa Mousse's Haze like they own the place.", "Clipper Zaza"],
  ["Clipper Zaza", "Every year on my birthday. I'm starting to take it personally.", "Snoop Cordozar"],
  ["Snoop Cordozar", "Then make it personal, birthday boy. I've got your back. From right here.", "Clipper Zaza"],
]);

export const K1_FIELD: CutsceneDefinition = {
  ...sequence(
    "k1Field",
    [
      // The field, and the three of them in it.
      pathShot({
        id: "k1-field-reveal",
        seconds: 3.6,
        handover: false,
        keys: [
          { position: above(inSplifford(18, 44), 4), lookAt: above(FIELD_SQUAD[1], 1) },
          { position: above(inSplifford(10, 40), 3), lookAt: above(FIELD_SQUAD[0], 1) },
        ],
      }),
      orbitShot({
        id: "k1-field-talk",
        seconds: field.end - 3.6 + 1.2,
        focus: above(between(FIELD_EDGE.clipper, FIELD_EDGE.snoop), 1.5),
        radius: 7,
        beta: 1.34,
        fromAngle: -2.3,
        sweep: 0.5,
        handover: false,
      }),
    ],
    {
      actors: [
        actor("clipper", LOOKS.clipper, FIELD_EDGE.clipper, { toward: FIELD_SQUAD[1], weapon: "broadsword" }),
        actor("snoop", LOOKS.snoop, FIELD_EDGE.snoop, { toward: FIELD_EDGE.clipper }),
        actor("coucher1", "couchers", FIELD_SQUAD[0], { toward: FIELD_EDGE.clipper, anim: "idle2" }),
        actor("coucher2", "couchers", FIELD_SQUAD[1], { toward: FIELD_EDGE.clipper, anim: "idle3" }),
        actor("coucher3", "couchers", FIELD_SQUAD[2], { toward: FIELD_EDGE.clipper, anim: "idle2" }),
      ],
      hideNpcs: ["snoop"],
      hidePlayer: true,
      playerAt: { ...FIELD_EDGE.clipper, yaw: yawFrom(FIELD_EDGE.clipper, FIELD_SQUAD[1]) },
      timeOfDay: 0.12,
    },
  ),
  captions: field.captions,
  events: [
    { at: 1.2, type: "act", actor: "coucher2", anim: "insult" },
    { at: field.captions[2].from + 1.2, type: "face", actor: "clipper", toward: FIELD_SQUAD[1] },
    { at: field.captions[2].from + 1.4, type: "act", actor: "coucher1", anim: "taunt" },
  ],
};

// =====================================================================
// The Royal Seal: a herald from the capital
// =====================================================================

/** Where everyone stands in the Cordozars' yard when the herald comes (and where their NPCs stand afterwards). */
export const YARD = {
  clipper: inSplifford(-14, 11),
  chronic: inSplifford(-16.6, 8.2),
  mama: inSplifford(-17.2, 12.4),
  snoop: inSplifford(-10.8, 12.9),
  kenny: inSplifford(-9.6, 10.1),
  maryJane: inSplifford(-11.6, 8.2),
};
const heraldStop = inSplifford(-12.6, 6.4);
const letter = lines(7.2, [
  ["Chronic Cordozar", "Clipper. Everyone. There's someone here from the capital. For you.", "Clipper Zaza"],
  ["Royal Herald", "Clipper of Splifford?", "Clipper Zaza"],
  ["Clipper Zaza", "Depends who's asking.", "Royal Herald"],
  ["Royal Herald", "By order of His Majesty King Doobie El Hashish, protector of Eladoria—", "Clipper Zaza"],
  ["Royal Herald", "—word of your blade has reached the palace. You are summoned to Kushtar, to swear the oath of the Holy Royal Knights.", "Clipper Zaza"],
  ["Snoop Cordozar", "A KNIGHT?! On your BIRTHDAY?!", "Clipper Zaza"],
  ["Kenny Mousse", "Shiny armour, free food, girls throwing flowers... I hate you so much right now.", "Clipper Zaza"],
  ["Mary Jane", "Sir Clipper. ...It suits you.", "Clipper Zaza"],
  ["Clipper Zaza", "Free food, nice armour, and nobody calls me the orphan boy any more. ...Alright. I'll come.", "Royal Herald"],
  ["Royal Herald", "The palace expects you before sundown. Don't keep the King waiting.", "Clipper Zaza"],
  ["Kenny Mousse", "Before sundown? It's a long walk to the capital, Sir Clipper. Better get those legs moving.", "Clipper Zaza"],
  ["Chronic Cordozar", "...Clipper. A word, before you go.", "Clipper Zaza"],
]);

export const K1_ROYAL_LETTER: CutsceneDefinition = {
  ...sequence(
    "k1RoyalLetter",
    [
      // In from the square: the herald in the King's colours, Chronic beside him.
      pathShot({
        id: "k1-letter-arrive",
        seconds: 7.2,
        handover: false,
        keys: [
          { position: above(inSplifford(-6, -2), 2.6), lookAt: above(inSplifford(0, 4), 1.4) },
          { position: above(inSplifford(-18, 2), 2.4), lookAt: above(inSplifford(-11, 6), 1.5) },
        ],
      }),
      orbitShot({
        id: "k1-letter-yard",
        seconds: letter.end - 7.2 + 1.2,
        focus: above(between(YARD.clipper, heraldStop), 1.5),
        radius: 9,
        beta: 1.33,
        fromAngle: -2.7,
        sweep: 0.55,
        handover: false,
      }),
    ],
    {
      actors: [
        actor("royalHerald", LOOKS.soldier, inSplifford(5, 3.2), { toward: heraldStop, weapon: "broadsword" }),
        actor("chronic", LOOKS.chronic, inSplifford(5.5, 5.4), { toward: YARD.chronic }),
        actor("clipper", LOOKS.clipper, YARD.clipper, { toward: heraldStop }),
        actor("mama", LOOKS.mama, YARD.mama, { toward: YARD.clipper }),
        actor("snoop", LOOKS.snoop, YARD.snoop, { toward: YARD.clipper }),
        actor("kenny", LOOKS.kenny, YARD.kenny, { toward: YARD.clipper }),
        actor("mary", LOOKS.maryJane, YARD.maryJane, { toward: YARD.clipper }),
      ],
      hideNpcs: ["chronic-cordozar", "mama-cordozar", "snoop", "kenny-mousse", "mary-jane"],
      hidePlayer: true,
      playerAt: { ...YARD.clipper, yaw: yawFrom(YARD.clipper, YARD.chronic) },
      timeOfDay: 0.18,
    },
  ),
  captions: letter.captions,
  events: [
    // (Round the well in the square — not through it.)
    { at: 0.2, type: "move", actor: "royalHerald", to: inSplifford(1.5, 0.6), seconds: 1.8 },
    { at: 2.0, type: "move", actor: "royalHerald", to: heraldStop, seconds: 5.1 },
    { at: 0.4, type: "move", actor: "chronic", to: inSplifford(0, 7.4), seconds: 2.4 },
    { at: 2.8, type: "move", actor: "chronic", to: YARD.chronic, seconds: 4.6 },
    { at: 7.1, type: "face", actor: "royalHerald", toward: YARD.clipper },
    { at: 7.1, type: "face", actor: "chronic", toward: YARD.clipper },
    // Everyone turns to the herald as he reads.
    ...(["mama", "snoop", "kenny", "mary", "clipper"] as const).map((id): CutsceneEvent => ({ at: letter.captions[3].from, type: "face", actor: id, toward: heraldStop })),
    // The herald unrolls the King's word and reads it out; Snoop can't believe it.
    { at: letter.captions[3].from - 0.3, type: "act", actor: "royalHerald", anim: "actExamine" },
    { at: letter.captions[5].from, type: "act", actor: "snoop", anim: "reactExcited" },
    { at: letter.captions[6].from + 1.2, type: "face", actor: "kenny", toward: YARD.clipper },
    // The herald goes back the way he came — out of the yard, past the camera's back.
    { at: letter.captions[10].from, type: "move", actor: "royalHerald", to: inSplifford(14, 3), seconds: 12 },
    { at: letter.end - 0.4, type: "hide", actor: "royalHerald" },
    { at: letter.captions[11].from, type: "face", actor: "clipper", toward: YARD.chronic },
  ],
};

// =====================================================================
// The Holy Royal Knights: before the palace
// =====================================================================

const knighting = lines(6.6, [
  ["Sir Jeremias Blunt", "Clipper of Splifford. Before you stand His Majesty King Doobie El Hashish — and Her Majesty, Queen Chantal. Kneel.", "Clipper Zaza"],
  [null, "Clipper did not kneel."],
  ["Sir Jeremias Blunt", "I said KNEEL, boy!", "Clipper Zaza"],
  ["King Doobie El Hashish", "Leave him, Jeremias.", "Sir Jeremias Blunt"],
  ["King Doobie El Hashish", "They say no blade in Eladoria moves like yours. Not even my knights'. Is it true?", "Clipper Zaza"],
  ["Clipper Zaza", "Lend me one of them and find out.", "King Doobie El Hashish"],
  ["King Doobie El Hashish", "Hm. Pride. I can use pride.", "Clipper Zaza"],
  ["King Doobie El Hashish", "Your family name, boy.", "Clipper Zaza"],
  ["Clipper Zaza", "...Cordozar, Your Majesty.", "King Doobie El Hashish"],
  ["Queen Chantal", "How old are you, Sir Clipper?", "Clipper Zaza"],
  ["Clipper Zaza", "Eighteen. Today, actually.", "Queen Chantal"],
  ["Queen Chantal", "...Eighteen. Today.", "Clipper Zaza"],
  ["King Doobie El Hashish", "Chantal.", "Queen Chantal"],
  ["King Doobie El Hashish", "A Holy Royal Knight does not ask why. He does not hesitate. When the crown speaks, he is its sword.", "Clipper Zaza"],
  ["King Doobie El Hashish", "Swear it.", "Clipper Zaza"],
  ["Clipper Zaza", "I swear it.", "King Doobie El Hashish"],
  ["King Doobie El Hashish", "Then it is done, Sir Clipper Cordozar. Jeremias will give you your orders.", "Clipper Zaza"],
  ["Sir Jeremias Blunt", "Don't let it go to your head, Splifford. Fancy words don't make a knight. Come — your orders.", "Clipper Zaza"],
]);
const K = knighting.captions;
const knights = [...PALACE.aisleWest, ...PALACE.aisleEast];

export const K1_KNIGHTING: CutsceneDefinition = {
  ...sequence(
    "k1Knighting",
    [
      // Up the aisle between the knights, the palace looming over it.
      pathShot({
        id: "k1-knight-aisle",
        seconds: 6.6,
        handover: false,
        keys: [
          // (Well up off the forecourt's paving — it lies higher than the ground under it.)
          { position: ground({ x: 32.5, z: -14 }, 4.6), lookAt: ground({ x: 32.5, z: 12 }, 6) },
          { position: ground({ x: 30.5, z: -7 }, 3.4), lookAt: ground(PALACE.king, 2.2) },
        ],
      }),
      orbitShot({
        id: "k1-knight-court",
        seconds: knighting.end - 6.6 + 1.2,
        focus: above(between(PALACE.clipper, PALACE.king), 1.6),
        radius: 10,
        beta: 1.32,
        fromAngle: -2.2,
        sweep: -0.5,
        handover: false,
      }),
    ],
    {
      actors: [
        actor("clipper", LOOKS.clipper, PALACE.clipperFrom, { toward: PALACE.clipper }),
        actor("kingDoobie", LOOKS.doobie, PALACE.king, { toward: PALACE.clipper }),
        actor("queenChantal", LOOKS.chantal, PALACE.queen, { toward: PALACE.clipper }),
        actor("sirJeremias", LOOKS.jeremias, PALACE.jeremias, { toward: PALACE.clipper, weapon: "broadsword" }),
        ...knights.map((spot, i) => actor(`knight${i}`, LOOKS.holyKnight, spot, { yaw: i < 3 ? Math.PI / 2 : -Math.PI / 2, weapon: "broadsword" })),
      ],
      hideNpcs: ["jeremias-blunt"],
      hidePlayer: true,
      hideCrowdsNear: { x: 32, z: 4, radius: 32 },
      playerAt: { ...PALACE.clipper, yaw: yawFrom(PALACE.clipper, PALACE.jeremias) },
      timeOfDay: 0.38,
    },
  ),
  captions: knighting.captions,
  events: [
    { at: 0.3, type: "move", actor: "clipper", to: PALACE.clipper, seconds: 6 },
    { at: 6.4, type: "face", actor: "clipper", toward: PALACE.king },
    { at: K[2].from, type: "act", actor: "sirJeremias", anim: "reactPointing" },
    { at: K[0].from + 1.2, type: "act", actor: "sirJeremias", anim: "actPointForward" },
    { at: K[3].from, type: "face", actor: "sirJeremias", toward: PALACE.king },
    { at: K[3].from + 0.2, type: "act", actor: "kingDoobie", anim: "actDismiss" },
    { at: K[4].from + 0.4, type: "act", actor: "kingDoobie", anim: "actAsk" },
    { at: K[6].from, type: "act", actor: "kingDoobie", anim: "actNodSarcastic" },
    { at: K[7].from, type: "act", actor: "kingDoobie", anim: "actThinking" },
    { at: K[8].from + 0.3, type: "act", actor: "queenChantal", anim: "actSurprised" },
    { at: K[11].from, type: "act", actor: "queenChantal", anim: "actSad" },
    { at: K[14].from, type: "act", actor: "kingDoobie", anim: "actHandRaise" },
    { at: K[5].to - 0.3, type: "face", actor: "sirJeremias", toward: PALACE.clipper },
    // The queen can't take her eyes off him — until the King says her name.
    { at: K[9].from, type: "face", actor: "clipper", toward: PALACE.queen },
    { at: K[12].from + 0.6, type: "face", actor: "queenChantal", toward: { x: PALACE.queen.x, z: PALACE.queen.z + 10 } },
    { at: K[13].from, type: "face", actor: "clipper", toward: PALACE.king },
    // "Swear it." — and he goes down on one knee to swear it (the Queen throws it back at him later: "You knelt in front of me"),
    // up again once it's done; the knights salute their new brother before they march off.
    { at: K[15].from - 0.7, type: "act", actor: "clipper", anim: "actKneelDown" },
    { at: K[15].from + 0.9, type: "act", actor: "clipper", anim: "actKneelIdle" },
    { at: K[16].to - 1.6, type: "act", actor: "clipper", anim: "actKneelUp" },
    { at: K[16].to + 0.4, type: "act", actor: "clipper", anim: "idle" },
    ...knights.map((_, i): CutsceneEvent => ({ at: K[16].from + 0.2 + i * 0.1, type: "act", actor: `knight${i}`, anim: "actSalute" })),
    // Sworn: the knights march off down the aisle, the King and Queen go back up to the palace.
    ...knights.map((spot, i): CutsceneEvent => ({ at: K[16].from + 2.2 + i * 0.15, type: "move", actor: `knight${i}`, to: { x: spot.x, z: spot.z - 30 }, seconds: 13 })),
    { at: K[16].to, type: "move", actor: "kingDoobie", to: { x: 32.5, z: 16.6 }, seconds: 2 },
    { at: K[16].to + 0.3, type: "move", actor: "queenChantal", to: { x: 35.4, z: 16.6 }, seconds: 2 },
    { at: K[17].from, type: "face", actor: "clipper", toward: PALACE.jeremias },
    // (By now the camera is on Jeremias, looking west, away from the palace and the aisle.)
    { at: K[17].from + 1.4, type: "hide", actor: "kingDoobie" },
    { at: K[17].from + 1.4, type: "hide", actor: "queenChantal" },
    ...knights.map((_, i): CutsceneEvent => ({ at: K[17].from + 1.4, type: "hide", actor: `knight${i}` })),
  ],
};

// =====================================================================
// First Orders: Trichome Glen
// =====================================================================

/** The ring of them round the village, in the lane between its first and second rings of houses. */
export const GLEN_SQUAD = [0.5, 1.35, 2.2, 3.05, 3.9, 4.75, 5.6].map((a) => from(GLEN, Math.sin(a) * 31.5, Math.cos(a) * 31.5));
/** More of them, further out between those (not in the scene — they come running once the fight's on). */
export const GLEN_SQUAD_OUTER = [0.92, 1.78, 2.62, 3.48, 4.32, 5.18, 6.0].map((a) => from(GLEN, Math.sin(a) * 40, Math.cos(a) * 40));
/** Where Clipper comes in, up the road from the west. */
export const GLEN_ARRIVAL = from(GLEN, -27, -7.5);
const glen = lines(6.2, [
  [null, "Trichome Glen. For three days the kushers had circled it — and the village had stopped hoping anyone would come."],
  ["Clipper Zaza", "Seven of them. ...Should've brought Snoop."],
  ["Clipper Zaza", "Nah. He'd only slow me down."],
]);

export const K1_GLEN_SIEGE: CutsceneDefinition = {
  ...sequence(
    "k1GlenSiege",
    [
      orbitShot({
        id: "k1-glen-wide",
        seconds: 6.2,
        focus: ground(GLEN, 3),
        radius: 46,
        beta: 1.1,
        fromAngle: 2.4,
        sweep: 0.6,
        handover: false,
      }),
      // Low along the lane behind the houses, past them: kushers lounging, one showing off.
      pathShot({
        id: "k1-glen-lane",
        seconds: glen.captions[0].to - 6.2 + 0.2,
        handover: false,
        keys: [
          { position: ground(from(GLEN, -12, -30), 2), lookAt: ground(GLEN_SQUAD[4], 1.4) },
          { position: ground(from(GLEN, -27, -17), 2), lookAt: ground(GLEN_SQUAD[5], 1.4) },
          { position: ground(from(GLEN, -32, -5), 2.2), lookAt: ground(GLEN_SQUAD[6], 1.4) },
        ],
      }),
      orbitShot({
        id: "k1-glen-clipper",
        seconds: glen.end - glen.captions[1].from + 1.2,
        focus: ground(GLEN_ARRIVAL, 1.6),
        radius: 6,
        beta: 1.36,
        fromAngle: 0.4,
        sweep: 0.4,
        handover: false,
      }),
    ],
    {
      actors: [
        actor("clipper", LOOKS.clipper, from(GLEN, -40, -10.5), { toward: GLEN, weapon: "broadsword" }),
        ...GLEN_SQUAD.map((spot, i) => actor(`enemy${i}`, "kushers", spot, { toward: GLEN, anim: i % 2 ? "idle3" : "idle2" })),
      ],
      hidePlayer: true,
      hideCrowdsNear: { ...GLEN, radius: 80 },
      playerAt: { ...GLEN_ARRIVAL, yaw: yawFrom(GLEN_ARRIVAL, GLEN) },
      timeOfDay: 0.22,
    },
  ),
  captions: glen.captions,
  events: [
    { at: 0.1, type: "flag", flag: "glen-under-siege" },
    { at: 2, type: "act", actor: "enemy0", anim: "taunt" },
    { at: 3.4, type: "act", actor: "enemy3", anim: "insult" },
    { at: glen.captions[0].to - 4, type: "move", actor: "clipper", to: GLEN_ARRIVAL, seconds: 5 },
  ],
};

/** The elder comes out of his house once it's quiet. */
const ELDER_DOOR = from(GLEN, -4.4, 18.6);
export const GLEN_ELDER_SPOT = from(GLEN, -3.2, 7.4);
export const K1_GLEN_FREED: CutsceneDefinition = {
  ...pathShot({
    id: "k1GlenFreed",
    seconds: 7,
    keys: [
      { position: ground(from(GLEN, 4.5, 3), 2.4), lookAt: ground(from(GLEN, -4, 15), 1.5) },
      { position: ground(from(GLEN, 3.5, 5), 2.1), lookAt: ground(GLEN_ELDER_SPOT, 1.5) },
    ],
    actors: [actor("elderMoss", "wizard", ELDER_DOOR, { toward: GLEN })],
    hideNpcs: ["glen-elder"],
    captions: [{ from: 0.6, to: 5.6, text: "One by one, the doors of Trichome Glen opened." }],
    events: [
      { at: 0.1, type: "flag", flag: "glen-freed" },
      { at: 0.8, type: "move", actor: "elderMoss", to: GLEN_ELDER_SPOT, seconds: 5 },
    ],
  }),
};

// =====================================================================
// Second Orders: the sealed package, stolen in Hashbury
// =====================================================================

/** Down the road out of Hashbury (south-east, toward the capital) — the way the thief runs, and the knights come. */
const roadOut = (d: number) => from(HASHBURY, 0.566 * d, -0.824 * d);
export const HASHBURY_ROAD_END = roadOut(62);
export const HASHBURY_ELDER_SPOT = from(HASHBURY, 3.5, -3.5);
const clipperAtElder = from(HASHBURY, 1.2, -6.8);
/** Where the thief snatches it from the elder's hands. */
const THIEF_GRAB = from(HASHBURY, 4.6, -2.4);
const theft = lines(0.8, [
  ["Elder Rosin", "Heavy little thing. I do wonder what the King would send to a village like ours—", "Clipper Zaza"],
  ["Clipper Zaza", "Hey— HEY!"],
  ["Elder Rosin", "The package! He's got the King's package!", "Clipper Zaza"],
  ["Clipper Zaza", "Stay here. I'll get it back.", "Elder Rosin"],
]);
const snatch = theft.captions[1].from;

export const K1_PACKAGE_STOLEN: CutsceneDefinition = {
  ...sequence(
    "k1PackageStolen",
    [
      orbitShot({
        id: "k1-theft-talk",
        seconds: snatch,
        focus: ground(between(HASHBURY_ELDER_SPOT, clipperAtElder), 1.55),
        radius: 5,
        beta: 1.38,
        fromAngle: 0.3,
        sweep: 0.25,
        handover: false,
      }),
      // He comes out of nowhere — low, fast: close in on the elder's hands as he's barged and the package torn away, the thief turning
      // to grin at the knight with it, and off.
      pathShot({
        id: "k1-theft-snatch",
        seconds: 3.4,
        handover: false,
        keys: [
          { position: ground(from(HASHBURY, 1.2, -1.2), 1.3), lookAt: ground(between(HASHBURY_ELDER_SPOT, THIEF_GRAB), 1.15) },
          { position: ground(from(HASHBURY, 0.6, -2.6), 1.5), lookAt: ground(THIEF_GRAB, 1.3) },
          { position: ground(from(HASHBURY, -1, -9), 1.4), lookAt: ground(from(HASHBURY, 6, -8), 1.2) },
        ],
      }),
      // And away down the road.
      pathShot({
        id: "k1-theft-road",
        seconds: theft.end - snatch - 3.4 + 1.2,
        handover: false,
        keys: [
          { position: ground(from(HASHBURY, -3, -4), 2.6), lookAt: ground(roadOut(30), 1.2) },
          { position: ground(from(HASHBURY, -1, -7), 2.2), lookAt: ground(roadOut(45), 1) },
        ],
      }),
    ],
    {
      actors: [
        actor("elderRosin", LOOKS.papaMousse, HASHBURY_ELDER_SPOT, { toward: clipperAtElder }),
        actor("clipper", LOOKS.clipper, clipperAtElder, { toward: HASHBURY_ELDER_SPOT, weapon: "broadsword" }),
        actor("thief", LOOKS.thug, from(HASHBURY, 9, 9), { toward: HASHBURY_ELDER_SPOT }),
      ],
      hideNpcs: ["hashbury-elder"],
      hidePlayer: true,
      hideCrowdsNear: { ...HASHBURY, radius: 30 },
      playerAt: { ...clipperAtElder, yaw: yawFrom(clipperAtElder, roadOut(40)) },
      timeOfDay: 0.3,
    },
  ),
  captions: theft.captions,
  events: [
    { at: snatch - 1.6, type: "move", actor: "thief", to: THIEF_GRAB, seconds: 1.5, run: true },
    { at: snatch, type: "act", actor: "thief", anim: "punching" },
    { at: snatch + 0.2, type: "act", actor: "elderRosin", anim: "headHit" },
    { at: snatch + 0.2, type: "say", actor: "elderRosin", text: "My— the package!", seconds: 2 },
    { at: snatch + 0.2, type: "face", actor: "clipper", toward: THIEF_GRAB },
    // He turns, grins at the knight with the King's package in his fist — then runs.
    { at: snatch + 0.9, type: "face", actor: "thief", toward: clipperAtElder },
    { at: snatch + 1.0, type: "act", actor: "thief", anim: "taunt" },
    { at: snatch + 1.0, type: "say", actor: "thief", text: "Thanks for the delivery, Sir Knight!", seconds: 2.2 },
    { at: snatch + 2.3, type: "move", actor: "thief", to: roadOut(70), seconds: 9, run: true },
    { at: theft.captions[2].from, type: "act", actor: "elderRosin", anim: "reactPointing" },
    { at: theft.captions[3].from, type: "face", actor: "clipper", toward: roadOut(40) },
    { at: theft.end + 0.6, type: "hide", actor: "thief" },
  ],
};

// =====================================================================
// The King's order
// =====================================================================

/** Where Clipper stands in Hashbury's square when the knights come — and his place for the fight after. */
export const HASHBURY_SQUARE = from(HASHBURY, -2, -5.5);
const bobbySpot = from(HASHBURY, 4.5, -9.2);
const heraldSpot = from(HASHBURY, 7.4, -11);
const orderKnights = [from(HASHBURY, 6.5, -13.5), from(HASHBURY, 9.6, -11.8), from(HASHBURY, 3, -14), from(HASHBURY, 11, -14.6), from(HASHBURY, 7.6, -16.6), from(HASHBURY, 1.2, -16)];
const villagers = [
  { id: "villagerA", skin: LOOKS.papaMousse, at: from(HASHBURY, -6.4, 3.2), flee: from(HASHBURY, -16, 30) },
  { id: "villagerB", skin: LOOKS.mama, at: from(HASHBURY, -4.4, 6.8), flee: from(HASHBURY, -20, 26) },
  { id: "villagerC", skin: LOOKS.steven, at: from(HASHBURY, 0.6, 7.8), flee: from(HASHBURY, -2, 32) },
  { id: "villagerD", skin: LOOKS.maryJane, at: from(HASHBURY, -8.2, -1.2), flee: from(HASHBURY, -32, 2) },
];
const order = lines(0.8, [
  [null, "The thief was gone — into the fields, into the dusk. By the time Clipper came back, the King's knights had come to Hashbury."],
  ["Sir Bobby Johnson", "Lost it already, Splifford? Your very first errand. His Majesty will be thrilled.", "Clipper Zaza"],
  ["Clipper Zaza", "It was one thief. One. These people had nothing to do with it.", "Sir Bobby Johnson"],
  ["Royal Herald", "Sir Bobby! From the palace — under His Majesty's own seal.", "Sir Bobby Johnson"],
  ["Royal Herald", "His Majesty has heard. The King's package is lost, and Hashbury hid the hand that took it.", "Sir Bobby Johnson"],
  ["Royal Herald", "His Majesty's word: Hashbury will answer for it. All of it. Every soul.", "Sir Bobby Johnson"],
  ["Elder Rosin", "Every... no. No, please — there are children here!", "Sir Bobby Johnson"],
  ["Sir Bobby Johnson", "You heard His Majesty. Knights — draw.", "Clipper Zaza"],
  ["Clipper Zaza", "You can't be serious. They're farmers!", "Sir Bobby Johnson"],
  ["Sir Bobby Johnson", "The crown speaks, and we are its sword. You swore it yourself this morning.", "Clipper Zaza"],
]);
const O = order.captions;
const charge = O[9].to + 0.2;

export const K1_THE_ORDER: CutsceneDefinition = {
  ...sequence(
    "k1TheOrder",
    [
      orbitShot({
        id: "k1-order-dusk",
        seconds: O[1].from,
        focus: ground(HASHBURY, 3),
        radius: 34,
        beta: 1.12,
        fromAngle: -1.2,
        sweep: 0.7,
        handover: false,
      }),
      orbitShot({
        id: "k1-order-square",
        seconds: charge - O[1].from,
        focus: ground(between(HASHBURY_SQUARE, bobbySpot), 1.6),
        radius: 11,
        beta: 1.3,
        fromAngle: -0.4,
        sweep: 0.45,
        handover: false,
      }),
      // The knights go in: low, behind them, then across the square.
      pathShot({
        id: "k1-order-charge",
        seconds: 3.4,
        handover: false,
        keys: [
          { position: ground(from(HASHBURY, 9, -19), 1.3), lookAt: ground(from(HASHBURY, -2, 4), 1.4) },
          { position: ground(from(HASHBURY, 4, -15), 1.6), lookAt: ground(from(HASHBURY, -6, 10), 1.6) },
        ],
      }),
      pathShot({
        id: "k1-order-clipper",
        seconds: 4.6,
        handover: false,
        keys: [
          { position: ground(from(HASHBURY, -4.2, -8.4), 1.7), lookAt: ground(HASHBURY_SQUARE, 1.65) },
          { position: ground(from(HASHBURY, -3.6, -7.6), 1.7), lookAt: ground(HASHBURY_SQUARE, 1.65) },
        ],
      }),
    ],
    {
      actors: [
        actor("clipper", LOOKS.clipper, HASHBURY_SQUARE, { toward: bobbySpot, weapon: "broadsword" }),
        actor("elderRosin", LOOKS.papaMousse, HASHBURY_ELDER_SPOT, { toward: bobbySpot }),
        actor("sirBobby", LOOKS.bobby, bobbySpot, { toward: HASHBURY_SQUARE, weapon: "broadsword" }),
        actor("royalHerald", LOOKS.soldier, roadOut(34), { toward: heraldSpot, weapon: "broadsword" }),
        ...orderKnights.map((spot, i) => actor(`knight${i}`, LOOKS.holyKnight, spot, { toward: HASHBURY, weapon: "broadsword" })),
        ...villagers.map((v) => actor(v.id, v.skin, v.at, { toward: bobbySpot })),
      ],
      hidePlayer: true,
      hideCrowdsNear: { ...HASHBURY, radius: 80 },
      playerAt: { ...HASHBURY_SQUARE, yaw: yawFrom(HASHBURY_SQUARE, bobbySpot) },
      timeOfDay: 0.44,
    },
  ),
  captions: [...order.captions, { from: charge + 3.6, to: charge + 7.6, text: "Some of them hesitated. Not one of them refused." }],
  events: [
    { at: O[3].from - 3.4, type: "move", actor: "royalHerald", to: heraldSpot, seconds: 3.3, run: true },
    { at: O[4].from, type: "face", actor: "royalHerald", toward: bobbySpot },
    { at: O[6].from, type: "act", actor: "elderRosin", anim: "insult" },
    ...villagers.map((v): CutsceneEvent => ({ at: O[6].from + 0.4, type: "face", actor: v.id, toward: bobbySpot })),
    { at: O[7].from, type: "act", actor: "sirBobby", anim: "reactPointing" },
    { at: O[9].from, type: "act", actor: "sirBobby", anim: "taunt" },
    { at: charge - 0.4, type: "flag", flag: "hashbury-razed" },
    // The knights charge; the village runs.
    ...orderKnights.map((_, i): CutsceneEvent => ({ at: charge + 0.1 * i, type: "move", actor: `knight${i}`, to: villagers[i % villagers.length].flee, seconds: 7, run: true })),
    ...villagers.map((v, i): CutsceneEvent => ({ at: charge + 0.3 + i * 0.12, type: "move", actor: v.id, to: v.flee, seconds: 5, run: true, gait: "reactPanicRun" })),
    { at: charge + 0.2, type: "move", actor: "elderRosin", to: from(HASHBURY, -30, -13), seconds: 6, run: true },
    { at: charge + 3.4, type: "face", actor: "clipper", toward: from(HASHBURY, -10, 20) },
    { at: charge + 6.2, type: "fade", opacity: 1, durationMs: 1200 },
    // (Under the black, for the scene that follows.)
    ...villagers.map((v): CutsceneEvent => ({ at: charge + 7.9, type: "hide", actor: v.id })),
  ],
};

// =====================================================================
// No: the moment Clipper refuses — and remembers why
// =====================================================================

const grandpaSpot = inSplifford(-50.5, -6);
const littleClipper = inSplifford(-47.3, -6.2);
const goad = lines(1, [
  ["Sir Bobby Johnson", "Your turn, Sir Clipper. That one, by the door. Make His Majesty proud.", "Clipper Zaza"],
  ["Tobin Hayes", "Please... please. Not my little girl. Take me if you have to. Just — not them.", "Clipper Zaza"],
  [null, "Clipper's hands were shaking."],
  ["Sir Bobby Johnson", "Do it. Or I tell the King exactly what kind of knight he made today.", "Clipper Zaza"],
]);
const swing = goad.end + 0.2;
const memory = lines(swing + 1.6, [
  ["Grandpa", "Listen to me, little one. The world will put a great many things in front of you."],
  ["Grandpa", "Crowns. Gold. Orders from men who think they own you."],
  ["Grandpa", "Whatever it is — never go against what you know is right. Not for a crown. Not for anyone."],
  ["Little Clipper", "Not even for a king, Grandpa?"],
  ["Grandpa", "Not even for a king. Promise me."],
  ["Little Clipper", "...I promise."],
]);
const back = memory.end + 0.8;
const refusal = lines(back + 1.6, [
  ["Clipper Zaza", "No.", "Sir Bobby Johnson"],
  ["Sir Bobby Johnson", "...What did you say?", "Clipper Zaza"],
  ["Clipper Zaza", "I said no. Not them. Not anyone.", "Sir Bobby Johnson"],
  ["Sir Bobby Johnson", "Then you'll die with them, traitor. KNIGHTS! TO ME!", "Clipper Zaza"],
]);
/** Where Sir Bobby and the knights who come running stand when the fight begins (the squad's first members stand there too). */
export const NO_MORE = {
  bobby: from(HASHBURY, 1.4, 6.8),
  knightA: from(HASHBURY, -3.6, 9.2),
  knightB: from(HASHBURY, 10.8, 8.6),
};

export const K1_NO_MORE: CutsceneDefinition = {
  ...sequence(
    "k1NoMore",
    [
      orbitShot({
        id: "k1-no-door",
        seconds: swing,
        focus: ground(between(FAMILY.clipper, FAMILY.father), 1.5),
        radius: 6.5,
        beta: 1.36,
        fromAngle: 2.6,
        sweep: 0.35,
        handover: false,
      }),
      // The blade comes up...
      pathShot({
        id: "k1-no-swing",
        seconds: 1.6,
        handover: false,
        // From beside the father, at chest height: the blade coming up over Clipper's shoulder.
        keys: [
          { position: ground(from(HASHBURY, 6.6, 12.2), 1.55), lookAt: ground(FAMILY.clipper, 1.7) },
          { position: ground(from(HASHBURY, 6.4, 12.4), 1.5), lookAt: ground(FAMILY.clipper, 1.8) },
        ],
      }),
      // ...and he's a child again, on the pier at home, looking up at his grandfather.
      pathShot({
        id: "k1-no-memory",
        seconds: memory.end - swing - 1.6 + 0.8,
        handover: false,
        // A child's eye height, looking up a little — not at the sky.
        // (Heights from the pier he stands on — the camera's own spot is over the water's edge.)
        keys: [
          { position: { ...littleClipper, y: ground(grandpaSpot, 1.15).y }, lookAt: ground(grandpaSpot, 1.25) },
          { position: { ...inSplifford(-47.8, -6.25), y: ground(grandpaSpot, 1.15).y }, lookAt: ground(grandpaSpot, 1.3) },
        ],
      }),
      orbitShot({
        id: "k1-no-refusal",
        seconds: refusal.end - back + 1.4,
        focus: ground(between(FAMILY.clipper, NO_MORE.bobby), 1.6),
        radius: 7,
        beta: 1.34,
        fromAngle: 0.9,
        sweep: 0.4,
        handover: false,
      }),
    ],
    {
      actors: [
        actor("clipper", LOOKS.clipper, FAMILY.clipper, { toward: FAMILY.father, weapon: "broadsword" }),
        actor("tobin", LOOKS.papaMousse, FAMILY.father, { toward: FAMILY.clipper }),
        actor("lena", LOOKS.mama, FAMILY.mother, { toward: FAMILY.clipper }),
        actor("pip", LOOKS.maryJane, FAMILY.child, { toward: FAMILY.clipper, scale: 0.62 }),
        actor("sirBobby", LOOKS.bobby, NO_MORE.bobby, { toward: FAMILY.clipper, weapon: "broadsword" }),
        actor("knightA", LOOKS.holyKnight, from(HASHBURY, -12, 2), { toward: FAMILY.clipper, weapon: "broadsword" }),
        actor("knightB", LOOKS.holyKnight, from(HASHBURY, 18, 4), { toward: FAMILY.clipper, weapon: "broadsword" }),
        actor("grandpa", "wizard", grandpaSpot, { toward: littleClipper }),
      ],
      hideNpcs: ["hashbury-father", "hashbury-mother", "hashbury-child", "mary-jane"],
      hidePlayer: true,
      hideCrowdsNear: { ...HASHBURY, radius: 80 },
      playerAt: { ...FAMILY.clipper, yaw: yawFrom(FAMILY.clipper, NO_MORE.bobby) },
      timeOfDay: 0.45,
    },
  ),
  captions: [...goad.captions, ...memory.captions, ...refusal.captions],
  events: [
    { at: 0, type: "fade", opacity: 0, durationMs: 1400 },
    { at: goad.captions[0].from + 0.4, type: "act", actor: "sirBobby", anim: "actPointForward" },
    { at: goad.captions[1].from, type: "act", actor: "tobin", anim: "actKneelDown" },
    { at: goad.captions[1].from + 1.5, type: "act", actor: "tobin", anim: "actPraying" },
    { at: goad.captions[1].from + 0.5, type: "act", actor: "lena", anim: "actTerrified" },
    { at: goad.captions[2].from, type: "act", actor: "clipper", anim: "actLookNervous" },
    { at: goad.captions[3].from, type: "act", actor: "sirBobby", anim: "reactPointing" },
    // He swings — and the world goes still.
    { at: swing, type: "act", actor: "clipper", anim: "meleeAttackDownward", loop: false },
    { at: swing + 1.25, type: "tint", opacity: 1, durationMs: 350 },
    { at: memory.captions[0].from, type: "act", actor: "grandpa", anim: "actKneelDown" },
    { at: memory.captions[0].from + 1.6, type: "act", actor: "grandpa", anim: "actKneelIdle" },
    { at: memory.captions[3].from, type: "act", actor: "grandpa", anim: "actKneelUp" },
    { at: memory.captions[4].from, type: "act", actor: "grandpa", anim: "actNodYes" },
    { at: memory.end + 0.4, type: "tint", opacity: 0, durationMs: 500 },
    // Back in Hashbury: the blade comes down to his side.
    { at: back - 0.1, type: "act", actor: "clipper", anim: "idle" },
    { at: back + 0.6, type: "face", actor: "clipper", toward: NO_MORE.bobby },
    { at: refusal.captions[0].from, type: "act", actor: "clipper", anim: "actShakeNo" },
    { at: refusal.captions[1].from, type: "act", actor: "sirBobby", anim: "actSurprised" },
    { at: refusal.captions[2].from, type: "act", actor: "clipper", anim: "actAngryGesture" },
    { at: refusal.captions[3].from, type: "act", actor: "sirBobby", anim: "reactPointing" },
    { at: refusal.captions[3].from + 0.4, type: "move", actor: "knightA", to: NO_MORE.knightA, seconds: 2.4, run: true },
    { at: refusal.captions[3].from + 0.5, type: "move", actor: "knightB", to: NO_MORE.knightB, seconds: 2.4, run: true },
  ],
};

// =====================================================================
// The flight to Budbrook
// =====================================================================

const fleeWay = [from(HASHBURY, 1.2, 19.5), from(HASHBURY, 1, 38), from(HASHBURY, -8, 56), from(HASHBURY, -12, 76)];
const crime = lines(9.4, [
  [null, "To raise a blade against a Holy Royal Knight is the gravest crime in Eladoria."],
  [null, "There is one sentence for it. No trial. No exception. Death."],
]);
const arriveAt = crime.end + 0.6;
const BB = {
  clipper: from(BUDBROOK, -6, 1.2),
  tobin: from(BUDBROOK, -6.6, 3.6),
  lena: from(BUDBROOK, -8.2, 2.6),
  pip: from(BUDBROOK, -8.4, 0.6),
  elder: from(BUDBROOK, -2.4, 3.4),
};
const roadIn = (d: number) => from(BUDBROOK, -0.976 * d, 0.219 * d);
const shelter = lines(arriveAt + 6.4, [
  ["Elder Fennel", "Who's there? ...That blade's seen work tonight. Who are you people?", "Clipper Zaza"],
  ["Tobin Hayes", "We're from Hashbury. The King's knights came. They killed everyone. He stopped them — he saved us.", "Elder Fennel"],
  ["Elder Fennel", "A knight who fights knights. Heavens help us all.", "Tobin Hayes"],
  ["Elder Fennel", "Come in, all of you. Quickly — before anyone sees.", "Tobin Hayes"],
  ["Lena Hayes", "Thank you. We'll never forget this. Never.", "Clipper Zaza"],
  ["Clipper Zaza", "Don't thank me. Just live. Somewhere far from Kushtar.", "Lena Hayes"],
  ["Pip Hayes", "Will you come back?", "Clipper Zaza"],
  ["Clipper Zaza", "...Maybe. Stay out of trouble, kid.", "Pip Hayes"],
]);
const S = shelter.captions;
const afterShelter = shelter.end;

export const K1_FLIGHT: CutsceneDefinition = {
  ...sequence(
    "k1Flight",
    [
      pathShot({
        id: "k1-flight-run",
        seconds: 8.2,
        handover: false,
        // Behind them, up over the square, straight through the gap between the houses they run for.
        keys: [
          { position: ground(from(HASHBURY, 1.5, 3), 4.6), lookAt: ground(from(HASHBURY, 1.2, 24), 1.2) },
          { position: ground(from(HASHBURY, 1.4, 10), 5.6), lookAt: ground(from(HASHBURY, -3, 48), 1.2) },
        ],
      }),
      // Black: what he's done, in the eyes of the law.
      orbitShot({ id: "k1-flight-black", seconds: arriveAt - 8.2, focus: ground(BUDBROOK, 2), radius: 30, beta: 1.2, fromAngle: 2.8, sweep: 0, handover: false }),
      pathShot({
        id: "k1-flight-arrive",
        seconds: 6.4,
        handover: false,
        keys: [
          { position: ground(from(BUDBROOK, 2, -5), 2.2), lookAt: ground(roadIn(20), 1.5) },
          { position: ground(from(BUDBROOK, 1, -3), 2), lookAt: ground(BB.clipper, 1.5) },
        ],
      }),
      orbitShot({
        id: "k1-flight-shelter",
        seconds: S[7].to + 0.3 - arriveAt - 6.4,
        focus: ground(between(BB.elder, BB.tobin), 1.5),
        radius: 8.5,
        beta: 1.3,
        fromAngle: -0.6,
        sweep: 0.5,
        handover: false,
      }),
      // On Clipper, alone by the well; behind the camera, the family going in.
      pathShot({
        id: "k1-flight-alone",
        seconds: afterShelter - S[7].to - 0.3 + 6.4,
        handover: false,
        // His face, from the road he'll take (the family goes off the other way, out of the shot).
        keys: [
          { position: ground(from(BUDBROOK, -10.4, 0.2), 1.7), lookAt: ground(BB.clipper, 1.6) },
          { position: ground(from(BUDBROOK, -9.6, 0.4), 1.7), lookAt: ground(BB.clipper, 1.62) },
        ],
      }),
    ],
    {
      actors: [
        actor("clipper", LOOKS.clipper, FAMILY.clipper, { toward: fleeWay[0], weapon: "broadsword" }),
        actor("tobin", LOOKS.papaMousse, FAMILY.father, { toward: fleeWay[0] }),
        actor("lena", LOOKS.mama, FAMILY.mother, { toward: fleeWay[0] }),
        actor("pip", LOOKS.maryJane, FAMILY.child, { toward: fleeWay[0], scale: 0.62 }),
        actor("elderFennel", "wizard", BB.elder, { toward: roadIn(10) }),
      ],
      hideNpcs: ["hashbury-father", "hashbury-mother", "hashbury-child"],
      hidePlayer: true,
      hideCrowdsNear: { ...BUDBROOK, radius: 40 },
      playerAt: { ...BB.clipper, yaw: yawFrom(BB.clipper, BB.elder) },
      timeOfDay: 0.52,
    },
  ),
  captions: [...crime.captions, ...shelter.captions, { from: afterShelter + 0.6, to: afterShelter + 5.6, text: "From that night on, Clipper was a hunted man." }],
  events: [
    // Out of Hashbury, north, into the dark.
    ...(["clipper", "tobin", "lena", "pip"] as const).map((id, i): CutsceneEvent => ({
      at: 0.3 + i * 0.2,
      type: "move",
      actor: id,
      to: fleeWay[Math.min(3, 1 + Math.floor(i / 2))],
      seconds: 7,
      run: true,
    })),
    { at: 6.6, type: "fade", opacity: 1, durationMs: 1400 },
    // Under the black: everyone to the road into Budbrook.
    ...(
      [
        ["clipper", roadIn(26)],
        ["tobin", roadIn(28)],
        ["lena", roadIn(29.5)],
        ["pip", roadIn(31)],
      ] as const
    ).map(([id, at]): CutsceneEvent => ({ at: 8.3, type: "place", actor: id, to: at, toward: BUDBROOK })),
    { at: arriveAt - 0.4, type: "fade", opacity: 0, durationMs: 1400 },
    // In from the road to the well.
    { at: arriveAt + 0.2, type: "move", actor: "clipper", to: BB.clipper, seconds: 6 },
    { at: arriveAt + 0.4, type: "move", actor: "tobin", to: BB.tobin, seconds: 6 },
    { at: arriveAt + 0.5, type: "move", actor: "lena", to: BB.lena, seconds: 6 },
    { at: arriveAt + 0.6, type: "move", actor: "pip", to: BB.pip, seconds: 6 },
    { at: arriveAt + 5.4, type: "face", actor: "elderFennel", toward: BB.clipper },
    { at: S[0].from, type: "act", actor: "elderFennel", anim: "actLookNervous" },
    { at: S[1].from, type: "act", actor: "tobin", anim: "actArguing" },
    { at: S[2].from, type: "act", actor: "elderFennel", anim: "actShakeThoughtful" },
    { at: S[3].from, type: "act", actor: "elderFennel", anim: "actGreeting" },
    { at: S[4].from, type: "act", actor: "lena", anim: "actThankful" },
    { at: S[5].from, type: "face", actor: "clipper", toward: BB.lena },
    { at: S[6].from, type: "face", actor: "clipper", toward: BB.pip },
    // The elder takes them in — away up the lane behind the well, out of the shot (it's on Clipper by now).
    { at: S[7].to + 0.2, type: "move", actor: "elderFennel", to: from(BUDBROOK, 6, 30), seconds: 8 },
    { at: S[7].to + 0.4, type: "move", actor: "tobin", to: from(BUDBROOK, 4.5, 31), seconds: 8 },
    { at: S[7].to + 0.5, type: "move", actor: "lena", to: from(BUDBROOK, 3, 30.5), seconds: 8 },
    { at: S[7].to + 0.6, type: "move", actor: "pip", to: from(BUDBROOK, 4, 29), seconds: 8 },
    { at: afterShelter + 5.4, type: "hide", actor: "elderFennel" },
    { at: afterShelter + 5.4, type: "hide", actor: "tobin" },
    { at: afterShelter + 5.4, type: "hide", actor: "lena" },
    { at: afterShelter + 5.4, type: "hide", actor: "pip" },
    { at: S[7].to + 0.8, type: "face", actor: "clipper", toward: roadIn(30) },
  ],
};

// =====================================================================
// The oath, at home
// =====================================================================

/** Everyone in the Cordozars' yard the night Clipper comes home (where their NPCs stand after). */
export const OATH = {
  clipper: inSplifford(-13.8, 10.4),
  chronic: inSplifford(-16.8, 8.2),
  mama: inSplifford(-17.2, 12.4),
  snoop: inSplifford(-11, 12.9),
  kenny: inSplifford(-10.2, 9.6),
  maryJane: inSplifford(-12.3, 7.5),
};
const oath = lines(5.4, [
  ["Snoop Cordozar", "Clipper? You're back already? How's knight life tr— ...What happened?", "Clipper Zaza"],
  ["Clipper Zaza", "They sent me to bring a package to Hashbury. Someone stole it on the way.", "Snoop Cordozar"],
  ["Clipper Zaza", "So the King ordered his knights to kill everyone in the village. Everyone.", "Snoop Cordozar"],
  ["Mama Cordozar", "Oh, sweet heavens...", "Clipper Zaza"],
  ["Clipper Zaza", "And they did it, Mama. Like it was nothing.", "Mama Cordozar"],
  ["Clipper Zaza", "I stopped them. As many as I could. I killed knights, Chronic. Holy Royal Knights.", "Chronic Cordozar"],
  ["Chronic Cordozar", "...Then they will come for you. All of Eladoria will.", "Clipper Zaza"],
  ["Kenny Mousse", "Let them come. We hid you once. We'll do it again.", "Clipper Zaza"],
  ["Mary Jane", "Clipper... what are you going to do?", "Clipper Zaza"],
  ["Clipper Zaza", "Everyone loves the royal family. Everyone bows. Nobody ever asks why.", "Mary Jane"],
  ["Clipper Zaza", "I'm going to find out what they really are. The King. The crown. All of it.", "Chronic Cordozar"],
  ["Clipper Zaza", "I swear it. On this house.", "King Doobie El Hashish"],
  ["Chronic Cordozar", "...You sound just like your grandfather.", "Clipper Zaza"],
]);
const OA = oath.captions;

export const K1_THE_OATH: CutsceneDefinition = {
  ...sequence(
    "k1TheOath",
    [
      pathShot({
        id: "k1-oath-home",
        seconds: 5.4,
        handover: false,
        keys: [
          { position: above(inSplifford(-2, 2), 2.6), lookAt: above(inSplifford(-8, 6), 1.4) },
          { position: above(inSplifford(-9, 3.5), 2.2), lookAt: above(OATH.clipper, 1.5) },
        ],
      }),
      orbitShot({
        id: "k1-oath-yard",
        seconds: oath.end - 5.4 + 1.4,
        focus: above(between(OATH.clipper, OATH.chronic), 1.5),
        radius: 8.5,
        beta: 1.3,
        fromAngle: -2.5,
        sweep: 0.6,
        handover: false,
      }),
    ],
    {
      actors: [
        actor("clipper", LOOKS.clipper, inSplifford(-6, 4.4), { toward: OATH.clipper, weapon: "broadsword" }),
        actor("chronic", LOOKS.chronic, OATH.chronic, { toward: OATH.clipper }),
        actor("mama", LOOKS.mama, OATH.mama, { toward: OATH.clipper }),
        actor("snoop", LOOKS.snoop, OATH.snoop, { toward: inSplifford(-6, 4.4) }),
        actor("kenny", LOOKS.kenny, OATH.kenny, { toward: OATH.clipper }),
        actor("mary", LOOKS.maryJane, OATH.maryJane, { toward: OATH.clipper }),
      ],
      hideNpcs: ["chronic-cordozar", "mama-cordozar", "snoop", "kenny-mousse", "mary-jane"],
      hidePlayer: true,
      playerAt: { ...OATH.clipper, yaw: yawFrom(OATH.clipper, OATH.chronic) },
      timeOfDay: 0.68,
    },
  ),
  captions: oath.captions,
  events: [
    { at: 0.2, type: "move", actor: "clipper", to: OATH.clipper, seconds: 5 },
    { at: 5.2, type: "face", actor: "snoop", toward: OATH.clipper },
    { at: OA[3].from, type: "face", actor: "clipper", toward: OATH.mama },
    { at: OA[5].from, type: "face", actor: "clipper", toward: OATH.chronic },
    { at: OA[7].from, type: "act", actor: "kenny", anim: "reactPointing" },
    { at: OA[8].from, type: "face", actor: "clipper", toward: OATH.maryJane },
    { at: OA[10].from, type: "face", actor: "clipper", toward: OATH.chronic },
  ],
};

// =====================================================================
// A silhouette in the north (the end of the chapter)
// =====================================================================

/** A peak by the edge of the land in the far north, past any road. */
const RIDGE = spread(896.6, 1759.7); // (where it stood before the land was drawn in — shared/mapShrink)
/** Toward the middle of Eladoria from the peak (d metres), and out beyond it. */
const toCentre = (d: number) => ({ x: RIDGE.x - 0.4542 * d, z: RIDGE.z - 0.8909 * d });

/** A little way off to the side, across the slope. */
const aside = (p: { x: number; z: number }, d: number) => ({ x: p.x + 0.8909 * d, z: p.z - 0.4542 * d });
const ridgeHead = { ...RIDGE, y: sampleGroundHeight(RIDGE.x, RIDGE.z) + 1.6 };

/** From down the slope in front of him, looking up: a lone figure against the dusk sky, gazing out over the land. */
export const K1_SILHOUETTE: CutsceneDefinition = {
  ...pathShot({
    id: "k1Silhouette",
    seconds: 12,
    handover: false, // (it ends under its fade to black — no flight back across the map to him)
    keys: [
      { position: ground(aside(toCentre(11), 3), 1.5), lookAt: ridgeHead },
      { position: ground(aside(toCentre(7.5), 2.2), 1.5), lookAt: { ...ridgeHead, y: ridgeHead.y + 0.1 } },
      { position: ground(aside(toCentre(5), 1.5), 1.5), lookAt: { ...ridgeHead, y: ridgeHead.y + 0.15 } },
    ],
    actors: [actor("stranger", "wizard", RIDGE, { toward: { x: 0, z: 0 } })],
    timeOfDay: 0.49,
    captions: [
      { from: 0.8, to: 5, text: "Far to the north, past the last road, where no map has ever gone..." },
      { from: 5.4, to: 9.6, text: "...someone was watching the lights of Eladoria." },
    ],
  }),
  conversationCamera: false,
  events: [
    { at: 10.2, type: "fade", opacity: 1, durationMs: 1200 },
    { at: 12, type: "fade", opacity: 0, durationMs: 900 },
  ],
};
