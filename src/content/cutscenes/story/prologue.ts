// src/content/cutscenes/story/prologue.ts
// The flashbacks — the story's first two chapters, long before Clipper (see docs/STORY_BIBLE.md, the backstory's timeline):
//  Chapter One, "The Fire King": King J.R. Zaza at the height of his power. His court on the palace steps (La Mousse, Benjamin Haze,
//   his sons sparring below); La Mousse's gift, the Budmobile, built with Ganjagrad's inventors for the King himself, and her maiden
//   flight to Stickyvale, Stoners all over it and Holy Royal Knights holding its square, the King fighting at their side; there Jürgen
//   Skunk's challenge after seven years' training — the blade that opens the King's cheek, the wound that closes before the whole
//   village, the challenger spared and made Commander of the City Guard; and,
//   at night, Jürgen with his father and brothers, and the jar the monks buried: The Wax.
//  Chapter Two, "Brothers": as Cone, master of lightning. Years on: the brothers, the crowd that cheers only one of them; Doobie
//   taken by Jürgen — a copy of the Za as ransom, the prince who comes back changed; Cone married, his son three; Doobie and Chantal
//   in the dusk; the duel, the cup, Moon Rocks; the old King and Benjamin Haze, the stone carried up the Sleeping Giant; the
//   coronation, the knife, "You will never find it." — and fifteen years on, Doobie El Hashish, asking after a boy.
// Staging as everywhere: people stand on open ground, leave by walking out of the shot, and whoever's still there when a scene ends
// stands where their NPC stands after (the mission's cast).

import type { CutsceneDefinition, CutsceneEvent } from "../../../babylon/cutscenes/types";
import { orbitShot } from "../shots/orbit";
import { pathShot } from "../shots/path";
import { sequence } from "../shots/sequence";
import { ATTACKED_VILLAGE, JURGENS_TOWER, OLD_COURT, PALACE_YARD } from "../../story/places";
import { KUSHTAR_SPOTS } from "../../cities/kushtar/placements";
import { HIGH_HAVEN } from "../../world/giant";
import { inSplifford } from "../../world/geography";
import { LOOKS, above, actor, between, lines, offset, yawFrom } from "./cast";
import { LAGOON } from "../../world/lagoon";
import { SHRINE } from "../../world/giant";
import { townSite, SPLIFFORD_CENTER } from "../../world/geography";
import { sampleGroundHeight } from "../../../babylon/world/TerrainBuilder";

/** Who plays whom in the flashbacks. */
export const OLD_LOOKS = {
  king: "jrzaza",
  laMousse: "lamousse",
  benjamin: "benjaminhaze",
  cone: "ninja",
  doobie: LOOKS.doobie,
  jurgen: "leonard",
  chantal: LOOKS.chantal,
  thug: LOOKS.thug,
} as const;

/** An orbit's angle for a camera standing toward `bearing` from what it looks at (ArcRotateCamera's alpha). */
const facing = (bearing: number) => Math.PI / 2 - bearing;
const COURT = OLD_COURT;
const YARD = PALACE_YARD;
/** Where the King stands below the steps to face a challenger (the yard's middle). */
/** Where the King (or Cone) stands to face a challenger, and the challenger — on the main plaza. */
const DUEL_KING = { x: 0, z: 0 };
const DUEL_FOE = { x: 0, z: -8 };
/** Beside the King on the palace steps — where La Mousse and Benjamin stand in a scene with him (about the city, they're elsewhere). */
const BY_KING_LEFT = offset(COURT.king, -4.2, 1.4);
const BY_KING_RIGHT = offset(COURT.king, 4.2, 1.4);
/** Watching from the plaza's edge: the King (and Chantal) at the duel; the King and Benjamin, the night after, where Cone fell. */
const PLAZA_KING = offset(DUEL_KING, -7, 5);
const PLAZA_BESIDE = offset(DUEL_KING, -3.6, 6.2);
/** The King come down to his son's house (the heir scene), and La Mousse with him. */
const HOME_KING = offset(COURT.chantal, 4, 2.5);
const HOME_LA_MOUSSE = offset(COURT.chantal, -3, 3);
const SOUTH_ROAD = KUSHTAR_SPOTS.southGateOutside;
const COUCHERS_AT = { x: SOUTH_ROAD.x + 6, z: SOUTH_ROAD.z - 26 };

// =====================================================================
// Chapter One: The Fire King
// =====================================================================

// The very first thing a new game shows: the camera over Kushtar, then out over Eladoria, place by place, the lore told over it.
const tour: [spot: { x: number; z: number }, up: number, radius: number, beta: number, angle: number, line: string][] = [
  [{ x: 0, z: 0 }, 10, 190, 0.95, 2.4, "This is Eladoria. An island, a kingdom — and at its heart Kushtar, the city of the Zazas."],
  [townSite("ganjagrad").center, 8, 300, 0.85, 3.9, "In Ganjagrad, the inventors build things nobody asked for. Half of them explode. The other half change the world."],
  [SPLIFFORD_CENTER, 6, 120, 1.05, 3.6, "West, along the river, the farms and the villages: hard work, cheap herb, and nobody's business but their own."],
  [LAGOON, 10, 330, 0.85, 5.1, "On its lagoon, Hashenza: canals, money, and a long memory for who owes what."],
  [SHRINE, 0, 520, 0.9, 1.2, "And in the north-west the Sleeping Giant, older than any crown. Nobody climbs him without a reason."],
];
const TOUR_SHOT = 7;
const legend = lines(0.8, [
  [null, "For all of its history, nothing here was a miracle. What people had, they made with their hands."],
  [null, "Then a green stone fell from the sky. The professors studied it for a year, and called it 'an unknown energy'. It glowed."],
  [null, "King J.R. Zaza touched it. They called it the Holy Za."],
  [null, "Wounds closed in seconds. Rage left him for good. And fire came when he called it."],
  [null, "No challenger ever beat him. And he spared every one."],
]);
const morning = lines(0.6, [
  ["La Mousse", "Your Majesty. The kingdom's awake, the bread's warm, and your sons are trying to kill each other in the yard again.", "King Zaza"],
  ["King Zaza", "Are they winning?", "La Mousse"],
  ["La Mousse", "Cone is. Loudly.", "King Zaza"],
  ["Benjamin Haze", "And Doobie's stopped looking at Cone, Jay. He's looking at you. Has been all morning.", "King Zaza"],
  ["King Zaza", "He's young. He has time.", "Benjamin Haze"],
  ["Benjamin Haze", "All these years, and you still think time fixes everything.", "King Zaza"],
  ["La Mousse", "Speaking of which. The professors want the stone back, Sire. For more tests. They have a new theory.", "King Zaza"],
  ["King Zaza", "And what's the theory?", "La Mousse"],
  ["La Mousse", "That it glows.", "King Zaza"],
  ["King Zaza", "...It stays where it is.", "La Mousse"],
  ["Benjamin Haze", "People talk, you know. They say it does more than heal you. They say whoever stands near you stops seeing your faults.", "King Zaza"],
  ["King Zaza", "And do you?", "Benjamin Haze"],
  ["Benjamin Haze", "I see all of them. I keep a list.", "King Zaza"],
  ["La Mousse", "Two copies. One's for me.", "King Zaza"],
]);

/** Chapter One opens — the game itself does: Eladoria from the air, its lore over it, the legend of the stone over Kushtar; then the King with La Mousse and Benjamin on the palace steps, the princes sparring below. */
const P1_LEGEND_SHOTS = sequence(
  "p1Legend",
  [
    ...tour.map(([spot, up, radius, beta, angle, line], i) =>
      orbitShot({
        id: `p1-lore-${i}`,
        seconds: TOUR_SHOT,
        focus: { x: spot.x, y: sampleGroundHeight(spot.x, spot.z) + up, z: spot.z },
        radius,
        beta,
        fromAngle: angle,
        sweep: 0.34,
        handover: false,
        captions: [{ from: 0.5, to: TOUR_SHOT - 0.4, speaker: undefined, text: line }],
        events: [
          { at: 0, type: "fade", opacity: 0, durationMs: 700 },
          { at: TOUR_SHOT - 0.55, type: "fade", opacity: 1, durationMs: 500 },
        ],
      }),
    ),
    orbitShot({
      id: "p1-legend-city",
      seconds: legend.end + 0.6,
      focus: { x: 10, y: 18, z: 0 },
      radius: 130,
      beta: 1.0,
      fromAngle: 2.2,
      sweep: -1.1,
      handover: false,
      captions: legend.captions,
      events: [
        { at: 0, type: "fade", opacity: 0, durationMs: 700 },
        { at: 0, type: "tint", opacity: 0.35, durationMs: 1200 },
      ],
    }),
    orbitShot({
      id: "p1-legend-court",
      seconds: morning.end + 0.8,
      focus: above(between(COURT.king, COURT.cone), 1.5),
      radius: 15,
      beta: 1.25,
      fromAngle: facing(yawFrom(COURT.king, COURT.cone)) + 0.6,
      sweep: -0.5,
      captions: morning.captions,
      events: [
        { at: 0.2, type: "act", actor: "cone", anim: "meleeAttackHorizontal" },
        { at: 0.4, type: "act", actor: "doobie", anim: "swordBlockHold" },
        { at: 2.6, type: "act", actor: "cone", anim: "meleeAttack360" },
        { at: 4.6, type: "act", actor: "doobie", anim: "meleeAttackDownward" },
        { at: morning.end, type: "tint", opacity: 0, durationMs: 900 },
      ],
    }),
  ],
  {
    actors: [
      actor("king", OLD_LOOKS.king, COURT.king, { toward: COURT.cone }),
      actor("lamousse", OLD_LOOKS.laMousse, BY_KING_LEFT, { toward: COURT.king }),
      actor("benjamin", OLD_LOOKS.benjamin, BY_KING_RIGHT, { toward: COURT.king }),
      actor("cone", OLD_LOOKS.cone, COURT.cone, { toward: COURT.doobie, weapon: "broadsword" }),
      actor("doobie", OLD_LOOKS.doobie, COURT.doobie, { toward: COURT.cone, weapon: "broadsword" }),
    ],
    hideNpcs: ["la-mousse", "benjamin-haze", "cone-zaza", "young-doobie"],
    hidePlayer: true,
    playerAt: { ...COURT.king, yaw: yawFrom(COURT.king, BY_KING_LEFT) },
    timeOfDay: 0.1,
  },
);

const gift = lines(1.2, [
  ["La Mousse", "Your Majesty. A gift — from Ganjagrad's inventors, and from me. Three years in a barn, and only two fires.", "King Zaza"],
  ["La Mousse", "She flies, Sire. Built for one man in all Eladoria. The King himself.", "King Zaza"],
  ["King Zaza", "...La Mousse. She's beautiful. What's she called?", "La Mousse"],
  ["La Mousse", "Whatever you like. The boys call her the Budmobile. I've given up.", "King Zaza"],
  ["King Zaza", "Then the Budmobile it is.", "La Mousse"],
  ["Benjamin Haze", "If you fly her into a hayrick, Jay, I'm not carrying you home.", "King Zaza"],
  ["King Zaza", "You never have, Ben. Not once in forty years.", "Benjamin Haze"],
]);

/** La Mousse's gift: the Budmobile, built for the King himself — waiting in the yard. */
export const P1_LEGEND: CutsceneDefinition = { ...P1_LEGEND_SHOTS, aerial: true };

// Her maiden flight's end: Stickyvale, Stoners all over it, a handful of Holy Royal Knights holding the square — waiting for their King.
const V = ATTACKED_VILLAGE;
const arrival = lines(0.8, [
  ["Knight-Captain", "There — over the barns! It's him. It's His Majesty!", "King Zaza"],
  ["Knight-Captain", "Your Majesty. The Holy Royal Knights are yours, as ever. We knew you'd come.", "King Zaza"],
  ["King Zaza", "How many, Captain?", "Knight-Captain"],
  ["Knight-Captain", "Fifteen, Sire. Stoners. They came down on Stickyvale at dawn and took everything but this square.", "King Zaza"],
  ["King Zaza", "And you held it. With five men.", "Knight-Captain"],
  ["Knight-Captain", "We held it for you, Sire. It's the honour of my life to stand beside you.", "King Zaza"],
  ["King Zaza", "...Then stand beside me. Up, all of you. Let's give them their village back.", "Knight-Captain"],
  ["Knight-Captain", "For the King! With the King!", "King Zaza"],
]);
export const P1_VILLAGE: CutsceneDefinition = {
  ...orbitShot({
    id: "p1Village",
    seconds: arrival.end + 0.8,
    focus: above(between(V.king, V.captain), 1.4),
    radius: 14,
    beta: 1.2,
    fromAngle: 0.7,
    sweep: 0.5,
    actors: [
      actor("king", OLD_LOOKS.king, V.king, { toward: V.captain }),
      actor("captain", LOOKS.holyKnight, V.captain, { toward: V.king, weapon: "broadsword" }),
      ...V.knights.map((spot, i) => actor(`knight${i}`, LOOKS.holyKnight, spot, { toward: V.king, weapon: "broadsword" })),
      ...V.stoners.slice(0, 4).map((spot, i) => actor(`stoner${i}`, "stoners", spot, { toward: V.center, anim: "stonerTaunt" })),
    ],
    hidePlayer: true,
    playerAt: { ...V.king, yaw: yawFrom(V.king, V.captain) },
    hideCrowdsNear: { ...V.center, radius: 75 },
  }),
  captions: arrival.captions,
  events: [
    { at: 0, type: "flag", flag: "stickyvale-attacked" },
    ...V.knights.map((_, i): CutsceneEvent => ({ at: arrival.captions[1].from + i * 0.15, type: "act", actor: `knight${i}`, anim: "reactBow", loop: false })),
    { at: arrival.captions[1].from, type: "act", actor: "captain", anim: "reactBow", loop: false },
    { at: arrival.captions[7].from, type: "act", actor: "captain", anim: "reactCheering", loop: false },
  ],
};

export const P1_BUDMOBILE: CutsceneDefinition = {
  ...orbitShot({
    id: "p1Budmobile",
    seconds: gift.end + 0.6,
    focus: above(between(COURT.budmobile, offset(COURT.budmobile, -5, 0)), 1.2),
    radius: 11,
    beta: 1.2,
    fromAngle: facing(-Math.PI / 2) - 0.7,
    sweep: 0.6,
    actors: [
      actor("king", OLD_LOOKS.king, offset(COURT.budmobile, -6, 1.5), { toward: COURT.budmobile }),
      actor("lamousse", OLD_LOOKS.laMousse, offset(COURT.budmobile, -2.4, 2.4), { toward: offset(COURT.budmobile, -6, 1.5) }),
      actor("benjamin", OLD_LOOKS.benjamin, offset(COURT.budmobile, -6, -1.6), { toward: COURT.budmobile }),
    ],
    hideNpcs: ["la-mousse", "benjamin-haze"],
    hidePlayer: true,
    playerAt: { ...offset(COURT.budmobile, -6, 1.5), yaw: yawFrom(offset(COURT.budmobile, -6, 1.5), COURT.budmobile) },
  }),
  captions: gift.captions,
  events: [
    { at: 0, type: "flag", flag: "bud-for-the-king" },
    { at: gift.captions[0].from, type: "act", actor: "lamousse", anim: "reactPointing", loop: false },
  ],
};

const challenge = lines(0.8, [
  ["Knight-Captain", "It's done, Sire. Stickyvale stands. Not one of us would be, without you.", "King Zaza"],
  ["King Zaza", "You held it, Captain. I only finished it.", "Knight-Captain"],
  ["Jürgen Skunk", "J.R. Zaza!", "King Zaza"],
  ["Jürgen Skunk", "I am Jürgen Skunk. Seven years I've trained for this. Every fight you ever fought, I've studied.", "King Zaza"],
  ["Jürgen Skunk", "And while you sat on your throne, the wind learned my name.", "King Zaza"],
  ["Knight-Captain", "Sire — say the word.", "King Zaza"],
  ["King Zaza", "Stand down, Captain. This one's come a long way. ...Seven years. That's a long time to spend on one man.", "Jürgen Skunk"],
  ["Jürgen Skunk", "My father says your family took everything mine ever had.", "King Zaza"],
  ["King Zaza", "Your father says a great many things, son. ...Call your wind, then. And Jürgen — I won't kill you.", "Jürgen Skunk"],
  ["Jürgen Skunk", "Then you're a fool.", "King Zaza"],
]);

/** Jürgen Skunk's challenge, in the village just saved, before its knights and its people. */
export const P1_CHALLENGE: CutsceneDefinition = {
  ...orbitShot({
    id: "p1Challenge",
    seconds: challenge.end + 0.4,
    focus: above(between(V.duelKing, V.jurgen), 1.5),
    radius: 16,
    beta: 1.2,
    fromAngle: 2.2,
    sweep: 0.7,
    actors: [
      actor("king", OLD_LOOKS.king, V.duelKing, { toward: V.captain }),
      actor("captain", LOOKS.holyKnight, V.captain, { toward: V.duelKing, weapon: "broadsword" }),
      actor("skunk", OLD_LOOKS.jurgen, V.jurgenFrom, { toward: V.duelKing, weapon: "broadsword" }),
      ...V.knights.map((spot, i) => actor(`knight${i}`, LOOKS.holyKnight, spot, { toward: V.duelKing, weapon: "broadsword" })),
      actor("villager0", "men", V.at(9, V.bearing + 1.8), { toward: V.duelKing }),
      actor("villager1", "women", V.at(9, V.bearing + 2.6), { toward: V.duelKing }),
      actor("villager2", "men", V.at(9, V.bearing + 3.6), { toward: V.duelKing }),
    ],
    hidePlayer: true,
    playerAt: { ...V.duelKing, yaw: yawFrom(V.duelKing, V.jurgen) },
    hideCrowdsNear: { ...V.center, radius: 75 },
  }),
  captions: challenge.captions,
  events: [
    { at: challenge.captions[2].from, type: "face", actor: "king", toward: V.jurgen },
    { at: challenge.captions[2].from, type: "face", actor: "captain", toward: V.jurgen },
    { at: challenge.captions[2].from - 0.2, type: "move", actor: "skunk", to: V.jurgen, seconds: 2.6 },
    { at: challenge.captions[5].from, type: "act", actor: "captain", anim: "reactPointing", loop: false },
    { at: challenge.captions[9].from, type: "act", actor: "skunk", anim: "taunt", loop: false },
  ],
};

const SPARED_FOE = offset(V.duelKing, 0, -2.4);
const cut = lines(0.6, [
  [null, "Jürgen's last cut opened the King's cheek to the bone."],
  [null, "...And the whole village watched it close."],
  ["King Zaza", "You're good, Jürgen. Very good.", "Jürgen Skunk"],
  ["Jürgen Skunk", "...Finish it.", "King Zaza"],
  ["King Zaza", "No. Kushtar needs a Commander of the City Guard. Someone who studies every fight before it's fought.", "Jürgen Skunk"],
  ["Jürgen Skunk", "...You're giving me the guard?", "King Zaza"],
  ["King Zaza", "I'm giving you a reason to stop hating us. Take it.", "Jürgen Skunk"],
  ["Knight-Captain", "...He spares all of them. Every single one.", "King Zaza"],
]);

/** Beaten: the cut that heals, the challenger spared — and given the city's guard. */
export const P1_SPARED: CutsceneDefinition = {
  ...orbitShot({
    id: "p1Spared",
    seconds: cut.end + 0.6,
    focus: above(between(V.duelKing, SPARED_FOE), 1.3),
    radius: 9,
    beta: 1.2,
    fromAngle: 1.1,
    sweep: -0.6,
    actors: [
      actor("king", OLD_LOOKS.king, V.duelKing, { toward: SPARED_FOE }),
      actor("skunk", OLD_LOOKS.jurgen, SPARED_FOE, { toward: V.duelKing, weapon: "broadsword" }),
      actor("captain", LOOKS.holyKnight, V.captain, { toward: V.duelKing, weapon: "broadsword" }),
      ...V.knights.slice(0, 3).map((spot, i) => actor(`knight${i}`, LOOKS.holyKnight, spot, { toward: V.duelKing, weapon: "broadsword" })),
    ],
    hidePlayer: true,
    playerAt: { ...V.duelKing, yaw: yawFrom(V.duelKing, SPARED_FOE) },
    hideCrowdsNear: { ...V.center, radius: 75 },
  }),
  captions: cut.captions,
  events: [
    { at: 0, type: "flag", flag: "stickyvale-freed" },
    { at: 0.3, type: "act", actor: "skunk", anim: "meleeAttackHorizontal", loop: false },
    { at: 0.9, type: "act", actor: "king", anim: "headHit", loop: false },
    { at: cut.captions[1].from, type: "act", actor: "king", anim: "idle" },
    { at: cut.captions[3].from, type: "act", actor: "skunk", anim: "kipUp", loop: false },
    { at: cut.captions[6].from, type: "act", actor: "skunk", anim: "reactBow", loop: false },
  ],
};

const JURGEN_HOME = { x: -24, z: -52 };
const wax = lines(0.8, [
  [null, "That night, in a house near the south wall."],
  ["Skunk Senior", "Commander of the Guard. My son. The Zazas' new dog.", "Jürgen Skunk"],
  ["Skunk Brother", "Sit, Jürgen. Fetch. Lick the King's boots.", "Jürgen Skunk"],
  ["Jürgen Skunk", "...He spared me.", "Skunk Senior"],
  ["Skunk Senior", "He humiliated you. And you thanked him for it.", "Jürgen Skunk"],
  [null, "Under the old monastery, the monks had buried something they were afraid of."],
  [null, "The Wax. A gel, the legend said, that wakes whatever evil sleeps in a man."],
  ["Jürgen Skunk", "...Not in me. Never in me."],
  ["Jürgen Skunk", "In one of his."],
]);

/** Chapter One's end: Jürgen at home — his family's contempt — and the jar the monks buried. */
export const P1_WAX: CutsceneDefinition = {
  ...orbitShot({
    id: "p1Wax",
    seconds: wax.end + 1,
    focus: above(JURGEN_HOME, 1.4),
    radius: 8,
    beta: 1.3,
    fromAngle: 0.6,
    sweep: 0.9,
    handover: false,
    actors: [
      actor("skunk", OLD_LOOKS.jurgen, JURGEN_HOME, { toward: offset(JURGEN_HOME, 2.5, 1) }),
      actor("senior", "wizard", offset(JURGEN_HOME, 2.5, 1), { toward: JURGEN_HOME }),
      actor("brother", "adam", offset(JURGEN_HOME, 2, -1.8), { toward: JURGEN_HOME }),
    ],
    hidePlayer: true,
    timeOfDay: 0.82,
  }),
  captions: wax.captions,
  events: [
    { at: wax.captions[5].from - 0.5, type: "fade", opacity: 1, durationMs: 700 },
    { at: wax.captions[5].from + 0.4, type: "place", actor: "senior", to: offset(JURGEN_HOME, 40, 40) },
    { at: wax.captions[5].from + 0.4, type: "place", actor: "brother", to: offset(JURGEN_HOME, 42, 40) },
    { at: wax.captions[5].from + 0.6, type: "tint", opacity: 0.6, durationMs: 400 },
    { at: wax.captions[5].from + 0.7, type: "fade", opacity: 0, durationMs: 900 },
    { at: wax.end + 0.2, type: "fade", opacity: 1, durationMs: 800 },
  ],
};

// =====================================================================
// Chapter Two: Brothers
// =====================================================================

const years = lines(0.8, [
  [null, "Years passed. Jürgen Skunk kept the city's gates — and kept to himself."],
  [null, "His father was hanged for theft and attempted murder. He swore he was innocent to the last."],
  [null, "Jürgen never forgave the Zazas."],
  [null, "The King's sons grew up. And one of them mastered lightning as no one had in a hundred years. The other learned, in secret, the spirit realm's green Kush."],
]);

/** Chapter Two opens: years on, over the city — then the yard, Cone's turn. */
export const P2_YEARS = sequence(
  "p2Years",
  [
    pathShot({
      id: "p2-years-city",
      seconds: years.end + 0.6,
      handover: false,
      keys: [
        { position: { x: -60, y: 60, z: -120 }, lookAt: { x: 20, y: 12, z: 0 } },
        { position: { x: 0, y: 26, z: -40 }, lookAt: { x: 32, y: 6, z: 10 } },
      ],
      captions: years.captions,
      events: [{ at: 0, type: "tint", opacity: 0.35, durationMs: 1000 }],
    }),
    orbitShot({
      id: "p2-years-yard",
      seconds: 5,
      focus: above(between(COURT.cone, COURT.doobie), 1.4),
      radius: 9,
      beta: 1.25,
      fromAngle: facing(Math.PI) + 0.4,
      sweep: -0.4,
      captions: [{ from: 0.4, to: 4.4, speaker: "Doobie Zaza", text: "Cone. A word.", listener: "Cone Zaza" }],
      events: [{ at: 0.2, type: "tint", opacity: 0, durationMs: 900 }],
    }),
  ],
  {
    actors: [actor("cone", OLD_LOOKS.cone, COURT.cone, { toward: COURT.doobie, weapon: "broadsword" }), actor("doobie", OLD_LOOKS.doobie, COURT.doobie, { toward: COURT.cone })],
    hideNpcs: ["young-doobie", "cone-zaza"],
    hidePlayer: true,
    playerAt: { ...COURT.cone, yaw: yawFrom(COURT.cone, COURT.doobie) },
    timeOfDay: 0.12,
  },
);

const cheers = lines(0.8, [
  [null, "Word went ahead of them. By the gate, people were waiting."],
  ["Doobie Zaza", "...Did you hear them? 'Prince Cone.' I was standing right next to you.", "Cone Zaza"],
  ["Cone Zaza", "Then next time you go in front. I'll carry the bags.", "Doobie Zaza"],
  ["Doobie Zaza", "...You don't even mean that as a joke. That's the worst part.", "Cone Zaza"],
]);
const CHEER_CONE = offset(SOUTH_ROAD, 2, -6);
const CHEER_DOOBIE = offset(SOUTH_ROAD, -1.5, -7);

/** The couchers beaten: the crowd at the south gate cheers one brother. */
export const P2_CHEERS: CutsceneDefinition = {
  ...orbitShot({
    id: "p2Cheers",
    seconds: cheers.end + 0.4,
    focus: above(between(CHEER_CONE, CHEER_DOOBIE), 1.4),
    radius: 9,
    beta: 1.22,
    fromAngle: facing(0) + 0.6,
    sweep: -0.5,
    actors: [
      actor("cone", OLD_LOOKS.cone, CHEER_CONE, { toward: CHEER_DOOBIE, weapon: "broadsword" }),
      actor("doobie", OLD_LOOKS.doobie, CHEER_DOOBIE, { toward: CHEER_CONE }),
      ...[0, 1, 2, 3].map((i) => actor(`crowd${i}`, i % 2 ? "women" : "men", offset(SOUTH_ROAD, -4 + i * 2.6, 3), { toward: CHEER_CONE })),
    ],
    hidePlayer: true,
    playerAt: { ...CHEER_CONE, yaw: yawFrom(CHEER_CONE, SOUTH_ROAD) },
  }),
  captions: cheers.captions,
  events: [
    { at: 0.2, type: "act", actor: "crowd0", anim: "reactCheering" },
    { at: 0.5, type: "act", actor: "crowd1", anim: "reactCheering" },
    { at: 0.7, type: "act", actor: "crowd2", anim: "reactCheering" },
    { at: 0.95, type: "act", actor: "crowd3", anim: "reactCheering" },
    { at: 0.5, type: "say", actor: "crowd0", text: "Prince Cone!", seconds: 2 },
    { at: 1.2, type: "say", actor: "crowd2", text: "Long live Prince Cone!", seconds: 2 },
  ],
};

const taken = lines(0.8, [
  [null, "Months later. Midnight."],
  ["La Mousse", "Sire! The stables — Prince Doobie's horse came back alone.", "King Zaza"],
  ["King Zaza", "...With a note.", "La Mousse"],
  ["King Zaza", "'The Holy Za, at the old tower on the west road. Or the boy dies. — J.S.'", "Cone Zaza"],
  ["Cone Zaza", "...Jürgen.", "King Zaza"],
]);

/** Doobie taken: the horse come back alone, the note on its saddle. */
export const P2_TAKEN: CutsceneDefinition = {
  ...orbitShot({
    id: "p2Taken",
    seconds: taken.end + 0.4,
    focus: above(between(COURT.king, BY_KING_LEFT), 1.5),
    radius: 9,
    beta: 1.2,
    fromAngle: facing(Math.PI) - 0.5,
    sweep: 0.5,
    actors: [
      actor("king", OLD_LOOKS.king, COURT.king, { toward: offset(COURT.king, 0, -4) }),
      actor("lamousse", OLD_LOOKS.laMousse, BY_KING_LEFT, { toward: COURT.king }),
      actor("benjamin", OLD_LOOKS.benjamin, BY_KING_RIGHT, { toward: COURT.king }),
      actor("cone", OLD_LOOKS.cone, offset(COURT.king, 0, -4), { toward: COURT.king, weapon: "broadsword" }),
    ],
    hideNpcs: ["king-zaza", "la-mousse", "benjamin-haze"],
    hidePlayer: true,
    playerAt: { ...offset(COURT.king, 0, -4), yaw: yawFrom(offset(COURT.king, 0, -4), COURT.king) },
    timeOfDay: 0.8,
  }),
  captions: taken.captions,
};

const ransom = lines(0.8, [
  [null, "The old watchtower. Jürgen was waiting — and Doobie was on his knees, something dark and glistening smeared across his face."],
  ["Jürgen Skunk", "The prince who always comes. Of course they sent you.", "Cone Zaza"],
  ["Cone Zaza", "Let him go, Jürgen. Here. Your stone.", "Jürgen Skunk"],
  ["Jürgen Skunk", "...Heavy. Your brother and I had a long talk, Cone. About who gets cheered — and who gets forgotten.", "Cone Zaza"],
  ["Doobie Zaza", "...He's right, Cone.", "Cone Zaza"],
  ["Jürgen Skunk", "Keep him. He's yours. What's left of him. ...Boys!", "Cone Zaza"],
]);

/** The tower: Jürgen, Doobie on his knees with The Wax on his face — the trade, and Jürgen's men. */
export const P2_RANSOM: CutsceneDefinition = {
  ...orbitShot({
    id: "p2Ransom",
    seconds: ransom.end + 0.4,
    focus: above(between(JURGENS_TOWER.meet, JURGENS_TOWER.jurgen), 1.4),
    radius: 12,
    beta: 1.2,
    fromAngle: facing(yawFrom(JURGENS_TOWER.jurgen, JURGENS_TOWER.meet)) + 1,
    sweep: -0.5,
    actors: [
      actor("cone", OLD_LOOKS.cone, JURGENS_TOWER.meet, { toward: JURGENS_TOWER.jurgen, weapon: "broadsword" }),
      actor("skunk", OLD_LOOKS.jurgen, JURGENS_TOWER.jurgen, { toward: JURGENS_TOWER.meet, weapon: "broadsword" }),
      actor("doobie", OLD_LOOKS.doobie, JURGENS_TOWER.doobie, { toward: JURGENS_TOWER.meet, anim: "idle3" }),
    ],
    hidePlayer: true,
    playerAt: { ...JURGENS_TOWER.meet, yaw: yawFrom(JURGENS_TOWER.meet, JURGENS_TOWER.jurgen) },
    timeOfDay: 0.82,
  }),
  captions: ransom.captions,
  events: [
    { at: ransom.captions[5].from + 1.2, type: "move", actor: "skunk", to: offset(JURGENS_TOWER.jurgen, -10, 30), seconds: 3, run: true },
    { at: ransom.end, type: "hide", actor: "skunk" },
  ],
};

const home = lines(0.6, [
  ["Cone Zaza", "Doobie. It's over. I'm taking you home.", "Doobie Zaza"],
  ["Doobie Zaza", "...Did Father send the real one?", "Cone Zaza"],
  ["Cone Zaza", "He'd have sent the moon for you.", "Doobie Zaza"],
  ["Doobie Zaza", "...No. He wouldn't.", "Cone Zaza"],
  [null, "Doobie came home quiet. Grave. Angry in a way that never raised its voice."],
  [null, "He spoke of nothing but the stone. He proposed tests — on prisoners, on beggars — to learn what it could do."],
  [null, "And in the taverns they whispered: that would never have happened to Cone."],
]);

/** Jürgen's men beaten: the brothers at the tower — and what came home with Doobie. */
export const P2_RETURNED: CutsceneDefinition = {
  ...orbitShot({
    id: "p2Returned",
    seconds: home.end + 0.8,
    focus: above(between(JURGENS_TOWER.doobie, offset(JURGENS_TOWER.doobie, -1.6, -1.6)), 1.2),
    radius: 7,
    beta: 1.25,
    fromAngle: 0.4,
    sweep: 0.6,
    handover: false,
    actors: [
      actor("cone", OLD_LOOKS.cone, offset(JURGENS_TOWER.doobie, -1.6, -1.6), { toward: JURGENS_TOWER.doobie, weapon: "broadsword" }),
      actor("doobie", OLD_LOOKS.doobie, JURGENS_TOWER.doobie, { toward: offset(JURGENS_TOWER.doobie, -1.6, -1.6), anim: "idle3" }),
    ],
    hidePlayer: true,
    playerAt: { ...COURT.cone, yaw: yawFrom(COURT.cone, COURT.king) },
    timeOfDay: 0.84,
  }),
  captions: home.captions,
  events: [
    { at: home.captions[4].from - 0.2, type: "tint", opacity: 0.45, durationMs: 900 },
    { at: home.end + 0.2, type: "fade", opacity: 1, durationMs: 600 },
    { at: home.end + 0.6, type: "tint", opacity: 0, durationMs: 300 },
  ],
};

const heir = lines(0.8, [
  [null, "More years. Jürgen Skunk was found in the hills, and hanged."],
  [null, "Cone married Chantal. Their son was three, and he had decided he was a knight."],
  [null, "The King meant to step down within the year. Cone would be King."],
]);

/** Years on: Cone's family at home in the Bauernviertel, the King come down to see them. */
export const P2_HEIR: CutsceneDefinition = {
  ...orbitShot({
    id: "p2Heir",
    seconds: heir.end + 0.8,
    focus: above(between(COURT.chantal, HOME_KING), 1.2),
    radius: 16,
    beta: 1.18,
    fromAngle: facing(Math.PI) + 0.9,
    sweep: -0.6,
    actors: [
      actor("king", OLD_LOOKS.king, HOME_KING, { toward: COURT.chantal }),
      actor("chantal", OLD_LOOKS.chantal, COURT.chantal, { toward: COURT.littleClipper }),
      actor("clipper", LOOKS.clipper, COURT.littleClipper, { toward: COURT.chantal, scale: 0.5 }),
      actor("lamousse", OLD_LOOKS.laMousse, HOME_LA_MOUSSE, { toward: HOME_KING }),
      // (Dancing for his little boy, the King looking on.)
      actor("cone", OLD_LOOKS.cone, offset(COURT.littleClipper, 1.5, 1.2), { toward: COURT.littleClipper, anim: "reactConeDance" }),
    ],
    hideNpcs: ["king-zaza", "chantal-zaza", "little-clipper", "la-mousse"],
    hidePlayer: true,
    playerAt: { ...offset(COURT.chantal, -4, -2), yaw: yawFrom(offset(COURT.chantal, -4, -2), COURT.chantal) },
    timeOfDay: 0.14,
  }),
  captions: heir.captions,
  events: [
    { at: 0, type: "tint", opacity: 0.3, durationMs: 800 },
    { at: heir.end - 0.4, type: "tint", opacity: 0, durationMs: 900 },
  ],
};

const DUSK_DOOBIE = { x: 52, z: 6 };
const DUSK_CHANTAL = { x: 53.2, z: 7.4 };
const whispers = lines(0.8, [
  [null, "That evening, round the palace's east side, where the lamps weren't lit yet."],
  ["Doobie Zaza", "A year, Chantal. One year — and he's King, and you're a king's wife who'll never touch the Za.", "Chantal Zaza"],
  ["Chantal Zaza", "And you? What are you?", "Doobie Zaza"],
  ["Doobie Zaza", "The one who finds it. ...With you.", "Chantal Zaza"],
  ["Chantal Zaza", "...If he ever found out —", "Doobie Zaza"],
  ["Doobie Zaza", "Cone? Cone sees the best in everyone. It's his only weakness.", "Chantal Zaza"],
  ["Cone Zaza", "There you two are! Father wants everyone at supper. Even you, Doobie. Especially you.", "Doobie Zaza"],
  ["Doobie Zaza", "...Of course he does.", "Cone Zaza"],
]);

/** Dusk: Doobie and Chantal, close — and Cone, who sees nothing. */
export const P2_WHISPERS: CutsceneDefinition = {
  ...orbitShot({
    id: "p2Whispers",
    seconds: whispers.end + 0.4,
    focus: above(between(DUSK_DOOBIE, DUSK_CHANTAL), 1.5),
    radius: 6,
    beta: 1.3,
    fromAngle: facing(Math.PI / 2) + 0.4,
    sweep: -0.3,
    actors: [
      actor("doobie", OLD_LOOKS.doobie, DUSK_DOOBIE, { toward: DUSK_CHANTAL }),
      actor("chantal", OLD_LOOKS.chantal, DUSK_CHANTAL, { toward: DUSK_DOOBIE }),
      actor("cone", OLD_LOOKS.cone, offset(DUSK_DOOBIE, -14, -6), { toward: DUSK_DOOBIE, absent: false }),
    ],
    hideNpcs: ["young-doobie", "chantal-zaza"],
    hidePlayer: true,
    playerAt: { ...offset(DUSK_DOOBIE, -4, -2), yaw: yawFrom(offset(DUSK_DOOBIE, -4, -2), DUSK_DOOBIE) },
    timeOfDay: 0.52,
  }),
  captions: whispers.captions,
  events: [{ at: whispers.captions[6].from - 2.4, type: "move", actor: "cone", to: offset(DUSK_DOOBIE, -3.5, -2), seconds: 2.4 }],
};

const duel = lines(0.8, [
  [null, "The next morning, before the whole court."],
  ["Doobie Zaza", "Father. By the old law, any son of the King may ask to be tested for the crown. I ask.", "King Zaza"],
  ["King Zaza", "...Doobie.", "Doobie Zaza"],
  ["Cone Zaza", "It's all right, Father. A fair fight. And then we're done with all this.", "King Zaza"],
  ["Doobie Zaza", "To brothers, then. Whatever happens.", "Cone Zaza"],
  [null, "Cone drank. He always trusted his brother."],
  ["Doobie Zaza", "You were never the only one with gifts, brother. I just never showed you mine.", "Cone Zaza"],
]);

/** The challenge for the crown — and the cup. */
export const P2_DUEL: CutsceneDefinition = {
  ...orbitShot({
    id: "p2Duel",
    seconds: duel.end + 0.4,
    focus: above(between(DUEL_KING, DUEL_FOE), 1.5),
    radius: 13,
    beta: 1.2,
    fromAngle: facing(-Math.PI / 2) + 0.3,
    sweep: 0.6,
    actors: [
      actor("cone", OLD_LOOKS.cone, DUEL_KING, { toward: DUEL_FOE, weapon: "broadsword" }),
      actor("doobie", OLD_LOOKS.doobie, DUEL_FOE, { toward: DUEL_KING, weapon: "broadsword" }),
      actor("king", OLD_LOOKS.king, PLAZA_KING, { toward: between(DUEL_KING, DUEL_FOE) }),
      actor("chantal", OLD_LOOKS.chantal, PLAZA_BESIDE, { toward: between(DUEL_KING, DUEL_FOE) }),
      ...COURT.crowd.map((spot, i) => actor(`crowd${i}`, i % 2 ? "women" : "men", spot, { toward: DUEL_KING })),
    ],
    hideNpcs: ["king-zaza", "chantal-zaza", "young-doobie"],
    hidePlayer: true,
    playerAt: { ...DUEL_KING, yaw: yawFrom(DUEL_KING, DUEL_FOE) },
    timeOfDay: 0.22,
  }),
  captions: duel.captions,
  events: [
    { at: duel.captions[1].from, type: "act", actor: "doobie", anim: "actFormalBow" },
    { at: duel.captions[1].from + 1.2, type: "act", actor: "chantal", anim: "actLookNervous" },
    { at: duel.captions[2].from, type: "act", actor: "king", anim: "actShakeThoughtful" },
    { at: duel.captions[3].from, type: "act", actor: "cone", anim: "actAcknowledge" },
    { at: duel.captions[4].from, type: "move", actor: "doobie", to: offset(DUEL_KING, 0, -1.6), seconds: 2 },
    { at: duel.captions[5].from, type: "act", actor: "cone", anim: "actDrinking" },
    { at: duel.captions[6].from, type: "act", actor: "doobie", anim: "actLaughing" },
    { at: duel.captions[5].from + 2, type: "move", actor: "doobie", to: DUEL_FOE, seconds: 2 },
  ],
};

const fall = lines(0.6, [
  ["Cone Zaza", "...My hands... What was in the cup, Doobie?", "Doobie Zaza"],
  ["Doobie Zaza", "Moon Rocks. It won't kill you.", "Cone Zaza"],
  ["Doobie Zaza", "...I will.", "Cone Zaza"],
  ["King Zaza", "DOOBIE — NO!", "Doobie Zaza"],
]);
const FALL_END = fall.end + 0.4;
const after = lines(FALL_END + 1.4, [
  [null, "Cone Zaza died in the palace yard, before his father's eyes."],
  [null, "And the old King understood, too late, what had come home from the tower."],
]);

/** The duel's end: the poison, the blow — the screen goes black before it falls. */
export const P2_MOON_ROCKS: CutsceneDefinition = {
  ...orbitShot({
    id: "p2MoonRocks",
    seconds: after.end + 0.8,
    focus: above(between(DUEL_KING, DUEL_FOE), 1.3),
    radius: 7,
    beta: 1.22,
    fromAngle: facing(yawFrom(DUEL_FOE, DUEL_KING)) + 0.9,
    sweep: -0.4,
    handover: false,
    actors: [
      actor("cone", OLD_LOOKS.cone, offset(DUEL_KING, 0, -3), { toward: DUEL_FOE, weapon: "broadsword", anim: "injuredRun" }),
      actor("doobie", OLD_LOOKS.doobie, offset(DUEL_KING, 0, -5.2), { toward: offset(DUEL_KING, 0, -3), weapon: "broadsword" }),
      actor("king", OLD_LOOKS.king, PLAZA_KING, { toward: DUEL_KING }),
    ],
    hideNpcs: ["king-zaza", "young-doobie", "chantal-zaza"],
    hidePlayer: true,
    playerAt: { ...PLAZA_KING, yaw: yawFrom(PLAZA_KING, DUEL_KING) },
  }),
  captions: [...fall.captions, ...after.captions],
  events: [
    { at: 0.2, type: "act", actor: "cone", anim: "headHit", loop: false },
    { at: fall.captions[2].from, type: "act", actor: "doobie", anim: "meleeAttackDownward", loop: false },
    { at: fall.captions[2].from + 0.5, type: "act", actor: "cone", anim: "reactConeDeath", loop: false },
    { at: fall.captions[3].from, type: "act", actor: "king", anim: "reactPointing", loop: false },
    { at: fall.captions[3].from + 0.5, type: "fade", opacity: 1, durationMs: 250 },
    { at: FALL_END + 1.2, type: "tint", opacity: 0.5, durationMs: 300 },
    { at: after.end + 0.4, type: "tint", opacity: 0, durationMs: 300 },
  ],
};

/** Chapter Two, as the old King again: the night after, Benjamin Haze. */
export const P2_GRIEF: CutsceneDefinition = {
  ...orbitShot({
    id: "p2Grief",
    seconds: 8,
    focus: above(between(PLAZA_KING, PLAZA_BESIDE), 1.5),
    radius: 8,
    beta: 1.2,
    fromAngle: facing(Math.PI) + 0.3,
    sweep: -0.3,
    actors: [actor("king", OLD_LOOKS.king, PLAZA_KING, { toward: DUEL_KING, anim: "actSad" }), actor("benjamin", OLD_LOOKS.benjamin, PLAZA_BESIDE, { toward: PLAZA_KING })],
    hideNpcs: ["benjamin-haze"],
    hidePlayer: true,
    playerAt: { ...PLAZA_KING, yaw: yawFrom(PLAZA_KING, PLAZA_BESIDE) },
    timeOfDay: 0.8,
  }),
  captions: [
    { from: 0.6, to: 4, text: "That night, the old King sat alone on the plaza where his son had died." },
    { from: 4.2, to: 7.6, text: "There was one man left he trusted with everything." },
  ],
  events: [{ at: 0, type: "fade", opacity: 0, durationMs: 1200 }],
};

// ---------- The crowning, the knife — and fifteen years on ----------

const crown = lines(0.8, [
  [null, "With Cone dead, the old law gave the crown to Doobie. The King did not fight it."],
  ["King Zaza", "...Your mother would have wept today.", "Doobie Zaza"],
  ["Doobie Zaza", "Then it's good she isn't here.", "King Zaza"],
]);
const KNIFE = crown.end + 0.8;
const last = lines(KNIFE + 1.2, [["King Zaza", "...You will never find it.", "Doobie Zaza"]]);
const CROWN_END = last.end + 1.6;
const montage = lines(0.6, [
  [null, "By then Benjamin Haze was already on the Sleeping Giant, the Holy Za on his back. He never came down. His body was never found."],
  [null, "Doobie found only a copy in the vaults. He had La Mousse tortured for the truth. La Mousse knew nothing. He died anyway."],
  [null, "Doobie took a new name — El Hashish — so that no one in Eladoria would be called Zaza ever again."],
  [null, "He married a girl called Jennifer, and poisoned her within the month. Two weeks later, he married Chantal."],
]);
const MONTAGE_END = montage.end + 0.6;
const boy = lines(0.6, [
  [null, "To Cone's little boy he offered a choice: be raised by the man who killed his father... or run, and starve."],
  [null, "The boy ran. The King's spears followed him into the wilds."],
  [null, "Days later, half-starved, he was found on a doorstep in Splifford — by a family called Cordozar."],
]);
const BOY_END = boy.end + 0.6;
const PRESENT_DOOBIE = { x: 32.5, z: 12 };
const PRESENT_HERALD = { x: 30.2, z: 9.6 };
const PRESENT_QUEEN = { x: 35.4, z: 11.4 };
const now = lines(1.2, [
  [null, "Fifteen years later."],
  ["Royal Herald", "Majesty. The scholars found nothing in the north again.", "King Doobie El Hashish"],
  ["King Doobie El Hashish", "Then they dig in the south.", "Royal Herald"],
  ["Royal Herald", "...And the boy, Majesty? Cone's boy?", "King Doobie El Hashish"],
  ["King Doobie El Hashish", "Eighteen this year. If he lives. My father whispered something to someone before he died. That boy knows what.", "Royal Herald"],
  ["King Doobie El Hashish", "Find him.", "Royal Herald"],
  ["Queen Chantal", "...Eighteen."],
]);

/** Chapter Two's end: the crowning and the knife; what followed; and, fifteen years on, the King who's still looking. */
export const P2_CORONATION = sequence(
  "p2Coronation",
  [
    orbitShot({
      id: "p2-crown",
      seconds: CROWN_END,
      focus: above(between(COURT.king, offset(COURT.king, 0, -2.2)), 1.4),
      radius: 9,
      beta: 1.2,
      fromAngle: facing(-Math.PI / 2) - 0.3,
      sweep: 0.5,
      handover: false,
      captions: [...crown.captions, ...last.captions],
      events: [
        { at: crown.captions[1].from, type: "act", actor: "doobie", anim: "idle2" },
        { at: KNIFE, type: "act", actor: "doobie", anim: "meleeAttackHorizontal", loop: false },
        { at: KNIFE + 0.4, type: "act", actor: "king", anim: "headHit", loop: false },
        { at: last.captions[0].to, type: "act", actor: "king", anim: "fallingBackDeath", loop: false },
        { at: CROWN_END - 0.6, type: "fade", opacity: 1, durationMs: 500 },
      ],
    }),
    pathShot({
      id: "p2-montage",
      seconds: MONTAGE_END,
      handover: false,
      keys: [
        { position: above(offset(HIGH_HAVEN, -60, -90), 70), lookAt: above(HIGH_HAVEN, 60) },
        { position: above(offset(HIGH_HAVEN, -20, -50), 90), lookAt: above(offset(HIGH_HAVEN, 30, 40), 120) },
      ],
      captions: montage.captions,
      events: [
        { at: 0, type: "tint", opacity: 0.7, durationMs: 400 },
        { at: 0.2, type: "fade", opacity: 0, durationMs: 1200 },
      ],
    }),
    pathShot({
      id: "p2-boy",
      seconds: BOY_END,
      handover: false,
      keys: [
        { position: above(inSplifford(90, 60), 40), lookAt: above(inSplifford(10, 10), 2) },
        { position: above(inSplifford(20, 30), 14), lookAt: above(inSplifford(-12, 10), 1) },
      ],
      captions: boy.captions,
      events: [{ at: BOY_END - 0.6, type: "fade", opacity: 1, durationMs: 500 }],
    }),
    orbitShot({
      id: "p2-now",
      seconds: now.end + 1,
      focus: above(PRESENT_DOOBIE, 1.6),
      radius: 7.5,
      beta: 1.25,
      fromAngle: facing(Math.PI) + 0.5,
      sweep: -0.4,
      handover: false,
      captions: now.captions,
      events: [
        { at: 0, type: "tint", opacity: 0, durationMs: 300 },
        { at: 0.1, type: "fade", opacity: 0, durationMs: 1400 },
        { at: now.end + 0.4, type: "fade", opacity: 1, durationMs: 600 },
      ],
    }),
  ],
  {
    actors: [
      actor("king", OLD_LOOKS.king, COURT.king, { toward: offset(COURT.king, 0, -2.2) }),
      actor("doobie", OLD_LOOKS.doobie, offset(COURT.king, 0, -2.2), { toward: COURT.king, anim: "idle3" }),
      // Fifteen years on, on the palace steps at night (the scene's own — no one's left standing there after).
      actor("elhashish", LOOKS.doobie, PRESENT_DOOBIE, { toward: PRESENT_HERALD }),
      actor("herald", LOOKS.soldier, PRESENT_HERALD, { toward: PRESENT_DOOBIE }),
      actor("chantal", LOOKS.chantal, PRESENT_QUEEN, { toward: PRESENT_DOOBIE }),
    ],
    hideNpcs: ["king-zaza", "young-doobie", "benjamin-haze", "la-mousse"],
    hidePlayer: true,
    timeOfDay: 0.3,
  },
);

/** Every flashback scene, by id (listed in cutscenes/index.ts). */
export const PROLOGUE_CUTSCENES = {
  p1Village: P1_VILLAGE,
  p1Legend: P1_LEGEND,
  p1Budmobile: P1_BUDMOBILE,
  p1Challenge: P1_CHALLENGE,
  p1Spared: P1_SPARED,
  p1Wax: P1_WAX,
  p2Years: P2_YEARS,
  p2Cheers: P2_CHEERS,
  p2Taken: P2_TAKEN,
  p2Ransom: P2_RANSOM,
  p2Returned: P2_RETURNED,
  p2Heir: P2_HEIR,
  p2Whispers: P2_WHISPERS,
  p2Duel: P2_DUEL,
  p2MoonRocks: P2_MOON_ROCKS,
  p2Grief: P2_GRIEF,
  p2Coronation: P2_CORONATION,
} satisfies Record<string, CutsceneDefinition>;

/** (For the missions: where the flashbacks' fights stand.) */
export const PROLOGUE_SPOTS = { DUEL_KING, DUEL_FOE, SOUTH_ROAD, COUCHERS_AT, YARD, PLAZA_BESIDE } as const;
