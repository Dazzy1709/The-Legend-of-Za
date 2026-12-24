// src/content/story/missions.ts
// The story, mission by mission, in the order it's played: Chapter One,
// "The Holy Royal Knights" — the user's opening, telling the story and
// teaching the game together (talking, fighting, riding, finding your way)
// — with more chapters to come. (An earlier draft — a different Chapter
// One to Three, and Four and Five — is kept below, not played.) Each
// mission is a list of objectives done one after another, with rewards,
// optional cutscenes (at the mission's start and end, and at any
// objective's start), a cast (who's where while it's on) and, for fights,
// a squad placed where the story wants it. Missions are grouped into
// chapters (same `chapter` string, one after another): only the last one
// of a chapter gets the big "Mission Passed". The shapes are in types.ts;
// the cutscenes in content/cutscenes/story/; conversations in
// content/dialogue/dialogueTrees.ts.

import { KUSHTAR_SPOTS } from "../cities/kushtar/placements";
import { SPLIFFORD_SPOTS } from "../cities/splifford/placements";
import { inSplifford } from "../world/geography";
import { RAID_SQUAD_SPOTS } from "../cutscenes/story/chapter1";
import { AMBUSH } from "../cutscenes/story/chapter2";
import { LIBRARY, SOUTH_GATE } from "../cutscenes/story/chapter3";
import { RAID, TOWER } from "../cutscenes/story/chapter4";
import { COTTAGE } from "../cutscenes/story/chapter5";
import { LOOKS } from "../cutscenes/story/cast";
import { FIELD_EDGE, FIELD_SQUAD, GLEN_ARRIVAL, GLEN_ELDER_SPOT, GLEN_SQUAD, GLEN_SQUAD_OUTER, HASHBURY_ELDER_SPOT, HASHBURY_ROAD_END, NO_MORE, OATH, YARD } from "../cutscenes/story/chapterOne";
import { KNIGHT_RING } from "../cutscenes/story/chapterTwo";
import { GRIEF_AT, PALACE_KNIGHTS, SPLIFFORD_KNIGHTS } from "../cutscenes/story/chapterThree";
import { BATTLE_GATE, LOST_RUINS, TOWN_SITES } from "../world/geography";
import { HIGH_HAVEN } from "../world/giant";
import {
  AUBREYS_MEETING,
  DUDE_SPOT,
  FAMILY,
  GANJAGRAD_SQUARE,
  HASHBURY,
  HAZE_CAVE,
  HIDEOUT_YARD,
  JURGENS_TOWER,
  KENNY_HIDEOUT,
  OLD_COURT,
  PALACE,
  PALACE_YARD,
  RUINS_AMBUSH,
  RUINS_APPROACH,
  ATTACKED_VILLAGE, WEST_ROAD,
  from,
} from "./places";
import { PROLOGUE_SPOTS } from "../cutscenes/story/prologue";
import { offset } from "../cutscenes/story/cast";
import type { CastSpot, MissionDef, Squad } from "./types";

export type { CastSpot, MissionDef, Objective, Squad } from "./types";

const CH1 = "Chapter One: Splifford";
const CH2 = "Chapter Two: The Road to Kushtar";
const CH3 = "Chapter Three: The Ancient Library";
const CH4 = "Chapter Four: Smoke over Splifford";
const CH5 = "Chapter Five: Mother";

type Member = Squad["members"][number];

/** An Opp: one of Aubrey Gramm's people. */
function opp(archetype: "james" | "adam" | "leonard", spot: { x: number; z: number }, skin: Member["skin"] = LOOKS.thug, levelBonus = 0): Member {
  return { archetype, x: spot.x, z: spot.z, skin, voice: "opps", levelBonus };
}

/** One of King Doobie's soldiers. */
function soldier(spot: { x: number; z: number }, levelBonus = 0): Member {
  return { archetype: "adam", x: spot.x, z: spot.z, skin: LOOKS.soldier, voice: "royalGuard", levelBonus };
}

const at = inSplifford;

const P1 = "Chapter One: The Fire King";
const P2 = "Chapter Two: Brothers";
/** Clipper's day's people — out of the world while the flashbacks are on, back as the world has them once they're over. */
const PRESENT_DAY = ["emily-cookies", "jeremias-blunt", "olaf-kush", "bobby-johnson", "snoop", "chronic-cordozar", "mama-cordozar", "kenny-mousse", "papa-mousse", "mary-jane", "steven-jungleboy"];
/** The old court's people (the flashbacks'): out of the world after them. */
const OLD_COURT_NPCS = ["la-mousse", "benjamin-haze", "cone-zaza", "young-doobie", "king-zaza", "chantal-zaza", "little-clipper"];
const hidden = (ids: string[]): Record<string, CastSpot> => Object.fromEntries(ids.map((id) => [id, "hidden" as const]));
const defaults = (ids: string[]): Record<string, CastSpot> => Object.fromEntries(ids.map((id) => [id, "default" as const]));
const K1 = "Chapter Three: The Holy Royal Knights";
const K2 = "Chapter Four: The Training";
const K5 = "Chapter Five: The Chosen";
const K3 = "Chapter Six: Ashes";
const K4 = "Chapter Seven: Still Breathing";
/** Splifford's square (where coming home sets off the chapter), and Kenny's shed (where his letter's pinned). */
const SPLIFFORD_SQUARE = SPLIFFORD_SPOTS.square;
const KENNYS_SHED = inSplifford(24, 23.5);

const DANKONIA = TOWN_SITES.find((t) => t.id === "dankonia")!.center;

/** One of the King's own: a Holy Royal Knight. (The story's fights have fixed levels — see Squad's `level`.) */
function knight(spot: { x: number; z: number }, above: [number, number] = [1, 2], name = "Holy Royal Knight"): Member {
  return { archetype: "knight", x: spot.x, z: spot.z, skin: name === "Sir Bobby Johnson" ? LOOKS.bobby : LOOKS.holyKnight, voice: "royalGuard", above, name };
}

/** A wild one, for a story fight (the field's couchers, the kushers round Trichome Glen). */
function wild(archetype: "couchers" | "kushers", spot: { x: number; z: number }, level = 1): Member {
  return { archetype, x: spot.x, z: spot.z, level };
}

export const STORY: MissionDef[] = [
  // =====================================================================
  // Chapter One: The Fire King — a flashback: King J.R. Zaza's Kushtar, long before Clipper (played as the King)
  // =====================================================================
  {
    id: "p1-court",
    chapter: P1,
    title: "The Fire King",
    persona: "jr",
    startCutscene: "p1Legend",
    cast: {
      ...hidden(PRESENT_DAY),
      "la-mousse": { ...OLD_COURT.laMousse, yaw: Math.PI },
      "benjamin-haze": { ...OLD_COURT.benjamin, yaw: Math.PI },
      "cone-zaza": { ...OLD_COURT.cone, yaw: 1.4 },
      "young-doobie": { ...OLD_COURT.doobie, yaw: -1.6 },
    },
    objectives: [
      { kind: "talk", npcId: "la-mousse", dialogue: "p1-la-mousse", text: "La Mousse has the morning's business — at the market" },
      { kind: "talk", npcId: "benjamin-haze", dialogue: "p1-benjamin", text: "Benjamin Haze is waiting at the Rathaus" },
    ],
    rewards: { xp: 0, gold: 0 },
  },
  {
    id: "p1-budmobile",
    chapter: P1,
    title: "Her Maiden Flight",
    persona: "jr",
    startCutscene: "p1Budmobile",
    cast: {
      "la-mousse": { ...offset(OLD_COURT.budmobile, -2.4, 2.4), yaw: -1.6, dialogue: "p1-la-mousse-after" },
      "benjamin-haze": { ...OLD_COURT.benjamin, yaw: Math.PI, dialogue: "p1-benjamin-after" },
      "cone-zaza": { ...OLD_COURT.cone, yaw: 1.4, dialogue: "p1-cone-after" },
      "young-doobie": { ...OLD_COURT.doobie, yaw: -1.6, dialogue: "p1-doobie-after" },
    },
    objectives: [
      { kind: "ride", text: "Climb aboard the Budmobile" },
      { kind: "goTo", x: ATTACKED_VILLAGE.center.x, z: ATTACKED_VILLAGE.center.z, radius: 45, text: "Take her south to Stickyvale — set down by the square" },
      {
        kind: "defeat",
        cutscene: "p1Village",
        text: "Side by side with the Holy Royal Knights: drive the Stoners out of Stickyvale",
        squad: {
          charge: true,
          members: ATTACKED_VILLAGE.stoners.map((spot) => ({ archetype: "stoners", x: spot.x, z: spot.z, level: 30 })),
          allies: [ATTACKED_VILLAGE.captain, ...ATTACKED_VILLAGE.knights].map((spot, i) => ({ archetype: "knight", x: spot.x, z: spot.z, skin: LOOKS.holyKnight, voice: "royalGuard", level: 38, name: i === 0 ? "Knight-Captain" : "Holy Royal Knight" })),
        },
      },
      {
        kind: "boss",
        cutscene: "p1Challenge",
        text: "Beat Jürgen Skunk — but don't kill him",
        boss: { archetype: "jurgen", x: ATTACKED_VILLAGE.jurgen.x, z: ATTACKED_VILLAGE.jurgen.z, name: "Jürgen Skunk", level: 44 },
        arena: ATTACKED_VILLAGE.arena,
        until: 0.15,
      },
    ],
    restartOnDeath: { x: ATTACKED_VILLAGE.king.x, z: ATTACKED_VILLAGE.king.z, yaw: 0 },
    endCutscene: "p1Spared",
    rewards: { xp: 0, gold: 0 },
  },
  {
    id: "p1-night",
    chapter: P1,
    title: "Commander of the Guard",
    persona: "jr",
    cast: { "benjamin-haze": { ...OLD_COURT.benjamin, yaw: Math.PI } },
    objectives: [{ kind: "talk", npcId: "benjamin-haze", dialogue: "p1-benjamin-night", text: "Fly home to Kushtar — Benjamin wants a word before bed" }],
    endCutscene: "p1Wax",
    rewards: { xp: 0, gold: 0 },
  },

  // =====================================================================
  // Chapter Two: Brothers — the flashback goes on: played as Prince Cone (and, at its end, the old King again)
  // =====================================================================
  {
    id: "p2-brothers",
    chapter: P2,
    title: "Brothers",
    persona: "cone",
    startCutscene: "p2Years",
    cast: {
      "cone-zaza": "hidden",
      "young-doobie": { ...OLD_COURT.doobie, yaw: -1.6 },
      "king-zaza": { ...OLD_COURT.king, yaw: Math.PI, dialogue: "p2-king-after" },
      "la-mousse": { ...offset(OLD_COURT.budmobile, -2.4, 2.4), yaw: -1.6, dialogue: "p2-la-mousse" },
      "benjamin-haze": { ...OLD_COURT.benjamin, yaw: Math.PI, dialogue: "p1-benjamin-after" },
    },
    objectives: [
      { kind: "talk", npcId: "young-doobie", dialogue: "p2-doobie", text: "Doobie wants a word" },
      {
        kind: "defeat",
        text: "Clear the couchers off the south road — your lightning is ready: take it up (X)",
        marker: PROLOGUE_SPOTS.COUCHERS_AT,
        squad: {
          charge: true,
          members: [0, 1, 2, 3, 4, 5].map((i) => ({ archetype: "couchers", x: PROLOGUE_SPOTS.COUCHERS_AT.x + (i % 3) * 4 - 4, z: PROLOGUE_SPOTS.COUCHERS_AT.z - Math.floor(i / 3) * 4, level: 20 })),
        },
      },
    ],
    endCutscene: "p2Cheers",
    rewards: { xp: 0, gold: 0 },
  },
  {
    id: "p2-taken",
    chapter: P2,
    title: "Taken",
    persona: "cone",
    startCutscene: "p2Taken",
    cast: { "young-doobie": "hidden", "king-zaza": { ...OLD_COURT.king, yaw: Math.PI } },
    objectives: [
      { kind: "talk", npcId: "king-zaza", dialogue: "p2-king", text: "Hear your father out" },
      { kind: "talk", npcId: "benjamin-haze", dialogue: "p2-benjamin-ransom", text: "Take the ransom from Benjamin" },
      { kind: "goTo", x: JURGENS_TOWER.meet.x, z: JURGENS_TOWER.meet.z, radius: 14, text: "Take it to the old watchtower on the west road — alone" },
      {
        kind: "defeat",
        cutscene: "p2Ransom",
        text: "Jürgen's men are on you — beat them",
        squad: { charge: true, members: JURGENS_TOWER.men.map((spot, i) => ({ archetype: i % 2 ? "james" : "adam", x: spot.x, z: spot.z, skin: LOOKS.thug, level: 24, name: "Jürgen's Man" })) },
      },
    ],
    endCutscene: "p2Returned",
    rewards: { xp: 0, gold: 0 },
  },
  {
    id: "p2-heir",
    chapter: P2,
    title: "The Heir",
    persona: "cone",
    startCutscene: "p2Heir",
    cast: {
      "chantal-zaza": { ...OLD_COURT.chantal, yaw: 1.2 },
      "little-clipper": { ...OLD_COURT.littleClipper, yaw: -1.2 },
      "young-doobie": "hidden",
      "king-zaza": { ...OLD_COURT.king, yaw: Math.PI },
    },
    objectives: [
      { kind: "talk", npcId: "chantal-zaza", dialogue: "p2-chantal", text: "Chantal's at home in the Bauernviertel with your son" },
      { kind: "talk", npcId: "little-clipper", dialogue: "p2-little-clipper", text: "Sir Clipper demands an audience" },
      { kind: "talk", npcId: "la-mousse", dialogue: "p2-la-mousse", text: "La Mousse is by the Budmobile, at the Werkstatt" },
      { kind: "talk", npcId: "king-zaza", dialogue: "p2-king-heir", text: "Your father wants a word" },
    ],
    endCutscene: "p2Whispers",
    rewards: { xp: 0, gold: 0 },
  },
  {
    id: "p2-duel",
    chapter: P2,
    title: "Moon Rocks",
    persona: "cone",
    startCutscene: "p2Duel",
    cast: { "chantal-zaza": "hidden", "little-clipper": "hidden", "young-doobie": "hidden" },
    objectives: [
      {
        kind: "boss",
        text: "The duel for the crown: fight your brother",
        boss: { archetype: "youngDoobie", x: PROLOGUE_SPOTS.DUEL_FOE.x, z: PROLOGUE_SPOTS.DUEL_FOE.z, name: "Doobie Zaza", level: 36 },
        arena: OLD_COURT.arena,
        until: 0.55,
      },
    ],
    restartOnDeath: { x: PROLOGUE_SPOTS.DUEL_KING.x, z: PROLOGUE_SPOTS.DUEL_KING.z + 4, yaw: Math.PI },
    endCutscene: "p2MoonRocks",
    rewards: { xp: 0, gold: 0 },
  },
  {
    id: "p2-za",
    chapter: P2,
    title: "You Will Never Find It",
    persona: "jr",
    startCutscene: "p2Grief",
    cast: { "king-zaza": "hidden", "benjamin-haze": { ...PROLOGUE_SPOTS.PLAZA_BESIDE, yaw: Math.PI }, "la-mousse": "hidden" }, // (Benjamin found him on the plaza that night)
    objectives: [
      { kind: "talk", npcId: "benjamin-haze", dialogue: "p2-benjamin-za", text: "Talk to Benjamin" },
      {
        kind: "defeat",
        text: "The Guard answers to Doobie now, and they're watching the west road — clear it, so Benjamin can slip out to the mountain",
        marker: WEST_ROAD.gate,
        squad: { members: WEST_ROAD.loyalists.map((spot) => ({ archetype: "adam", x: spot.x, z: spot.z, skin: LOOKS.soldier, voice: "royalGuard", level: 34, name: "Doobie's Man" })) },
      },
      { kind: "goTo", x: OLD_COURT.king.x, z: OLD_COURT.king.z - 3, radius: 6, text: "Go back to the palace. At dawn, they crown Doobie." },
    ],
    setsFlags: ["prologue-done"],
    endCutscene: "p2Coronation",
    rewards: { xp: 0, gold: 0 },
  },

  // =====================================================================
  // Chapter Three: The Holy Royal Knights — fifteen years later: Clipper
  // =====================================================================
  {
    id: "k1-birthday",
    chapter: K1,
    title: "Eighteen",
    startCutscene: "k1Prologue",
    cast: {
      // (Out of the flashbacks: Clipper's day's people back where the world has them, the old court's gone.)
      ...defaults(PRESENT_DAY),
      ...hidden(OLD_COURT_NPCS),
      "chronic-cordozar": "hidden",
      "mama-cordozar": { ...YARD.mama, yaw: 1.4 },
      snoop: { ...YARD.snoop, yaw: -1.6 },
      "kenny-mousse": { ...YARD.kenny, yaw: -1.2, dialogue: "k1-kenny-yard" },
      "mary-jane": { ...YARD.maryJane, yaw: -0.6 },
    },
    objectives: [
      { kind: "talk", npcId: "mama-cordozar", dialogue: "k1-mama", text: "Mama Cordozar wants a birthday hug" },
      { kind: "talk", npcId: "mary-jane", dialogue: "k1-mary-jane", text: "Mary Jane has something for you" },
      { kind: "talk", npcId: "snoop", dialogue: "k1-snoop-field", text: "See what Snoop's grinning about" },
    ],
    rewards: { xp: 40, gold: 10 },
  },
  {
    id: "k1-field",
    chapter: K1,
    title: "A Birthday Tradition",
    startCutscene: "k1Field",
    cast: { snoop: { ...FIELD_EDGE.snoop, yaw: 0.2, dialogue: "k1-snoop-field-wait" } },
    objectives: [
      {
        kind: "defeat",
        text: "Chase the couchers out of Papa Mousse's field",
        // (Out of the Haze, further off than where they lounged in the scene — they come running in through the field.)
        squad: { charge: true, members: FIELD_SQUAD.map((spot) => wild("couchers", { x: spot.x + (spot.x - FIELD_EDGE.clipper.x) * 0.4, z: spot.z + (spot.z - FIELD_EDGE.clipper.z) * 1.3 })) },
      },
    ],
    rewards: { xp: 100, gold: 15 },
  },
  {
    id: "k1-letter",
    chapter: K1,
    title: "The Royal Seal",
    startCutscene: "k1RoyalLetter",
    cast: {
      "chronic-cordozar": { ...YARD.chronic, yaw: 0.7 },
      snoop: { ...YARD.snoop, yaw: -1.6, dialogue: "k1-snoop-proud" },
      "kenny-mousse": { ...YARD.kenny, yaw: -1.2, dialogue: "k1-kenny-farewell" },
    },
    objectives: [
      { kind: "talk", npcId: "chronic-cordozar", dialogue: "k1-chronic-oath", text: "Hear Chronic out" },
      { kind: "goTo", x: PALACE.clipperFrom.x, z: PALACE.clipperFrom.z, radius: 14, text: "Make for the palace in Kushtar, east along the river road" },
    ],
    rewards: { xp: 130, gold: 0 }, // (with the two before, level 2 — the Headshop's free blade)
  },
  {
    id: "k1-knighting",
    chapter: K1,
    title: "The Holy Royal Knights",
    startCutscene: "k1Knighting",
    cast: { "jeremias-blunt": { ...PALACE.jeremias, yaw: 1.6 } },
    objectives: [
      { kind: "talk", npcId: "jeremias-blunt", dialogue: "k1-jeremias-orders", text: "Take your orders from Sir Jeremias" },
      // Kitting out before the first fight away from home — and finding the city's places: a weapon, a rest, a healing herb, and the
      // challenges at the Stoners Hall.
      { kind: "buy", what: "weapon", at: "weapons-store", text: "Get the Sativa Broadsword at the Headshop, south of the plaza in the Handwerksviertel — free for a knight" },
      { kind: "visit", place: "coffee", at: "coffee-shop", text: "Rest up at the Coffeeshop — a cup puts you back to full health" },
      { kind: "buy", what: "herb", at: "dealer-kushtar-1", text: "Buy a healing herb from a Dealer" },
      { kind: "visit", place: "feats", at: "feats-hall", text: "Look over the challenges at the Stoners Hall" },
    ],
    rewards: { xp: 60, gold: 30 },
  },
  {
    id: "k1-glen",
    chapter: K1,
    title: "First Orders: Trichome Glen",
    objectives: [
      { kind: "goTo", x: GLEN_ARRIVAL.x, z: GLEN_ARRIVAL.z, radius: 16, text: "Ride to Trichome Glen, north-west of the capital" },
      {
        kind: "defeat",
        text: "Break the kushers' siege of Trichome Glen",
        cutscene: "k1GlenSiege",
        squad: {
          members: [...GLEN_SQUAD.map((spot, i) => wild("kushers", spot, i < 2 ? 4 : 3)), ...GLEN_SQUAD_OUTER.map((spot, i) => wild("kushers", spot, i % 3 === 0 ? 4 : 3))],
        },
      },
    ],
    rewards: { xp: 140, gold: 20 },
  },
  {
    id: "k1-glen-thanks",
    chapter: K1,
    title: "Trichome Glen",
    startCutscene: "k1GlenFreed",
    cast: { "glen-elder": { ...GLEN_ELDER_SPOT, yaw: 2.6 } },
    objectives: [{ kind: "talk", npcId: "glen-elder", dialogue: "k1-glen-elder", text: "Let Elder Moss know it's over" }],
    rewards: { xp: 40, gold: 40 },
  },
  {
    id: "k1-package",
    chapter: K1,
    title: "Second Orders: The Sealed Package",
    endCutscene: "k1TheOrder",
    cast: { "hashbury-elder": { ...HASHBURY_ELDER_SPOT, yaw: -2.6, dialogue: "k1-hashbury-elder-wait" } },
    objectives: [
      { kind: "talk", npcId: "jeremias-blunt", dialogue: "k1-jeremias-package", text: "Report back to Sir Jeremias at the palace" },
      { kind: "goTo", x: from(HASHBURY, 22, -32).x, z: from(HASHBURY, 22, -32).z, radius: 16, text: "Carry the sealed package to Hashbury, north of the capital" },
      { kind: "talk", npcId: "hashbury-elder", dialogue: "k1-hashbury-elder", text: "Hand the package to Elder Rosin" },
      { kind: "goTo", x: HASHBURY_ROAD_END.x, z: HASHBURY_ROAD_END.z, radius: 12, text: "Chase the thief down the road", cutscene: "k1PackageStolen" },
    ],
    rewards: { xp: 80, gold: 0 },
  },
  {
    id: "k1-rebellion",
    chapter: K1,
    title: "Not for Anyone",
    startCutscene: "k1NoMore",
    endCutscene: "k1Flight",
    cast: {
      "hashbury-elder": "hidden",
      "bobby-johnson": "hidden",
      "hashbury-father": { ...FAMILY.father, yaw: -2.6 },
      "hashbury-mother": { ...FAMILY.mother, yaw: -2.6 },
      "hashbury-child": { ...FAMILY.child, yaw: -2.6 },
    },
    objectives: [
      {
        kind: "defeat",
        text: "Defeat the Holy Royal Knights",
        squad: {
          members: [
            // Sir Bobby doesn't die here: beaten, he runs — and from now on he hates Clipper (see docs/STORY_BIBLE.md).
            { ...knight(NO_MORE.bobby, [2, 2], "Sir Bobby Johnson"), flee: { below: 0.3, line: "This isn't over, Splifford! I'll see you hang for this — you hear me?!" } },
            knight(NO_MORE.knightA),
            knight(NO_MORE.knightB),
            knight(from(HASHBURY, -12, -8)),
            knight(from(HASHBURY, 14, -6)),
            knight(from(HASHBURY, -31, 6)),
            knight(from(HASHBURY, 22, 23)),
            knight(from(HASHBURY, -18, 26)),
            knight(from(HASHBURY, 8, -31)),
            knight(from(HASHBURY, 30, -10)),
          ],
        },
      },
      { kind: "talk", npcId: "hashbury-father", dialogue: "k1-father", text: "Get the Hayes family out of Hashbury" },
    ],
    rewards: { xp: 260, gold: 60 },
    // From here on the crown hunts him: Holy Royal Knights patrol the capital (see EnemyManager's capital patrols).
    setsFlags: ["crown-hunts-clipper"],
  },
  {
    id: "k1-home",
    chapter: K1,
    title: "The Oath",
    endCutscene: "k1TheOath",
    cast: {
      "hashbury-father": "hidden",
      "hashbury-mother": "hidden",
      "hashbury-child": "hidden",
      "chronic-cordozar": { ...OATH.chronic, yaw: 0.9 },
      "mama-cordozar": { ...OATH.mama, yaw: 1.7 },
      snoop: { ...OATH.snoop, yaw: -1.9 },
      "kenny-mousse": { ...OATH.kenny, yaw: -1.4 },
      "mary-jane": { ...OATH.maryJane, yaw: -0.4 },
    },
    objectives: [{ kind: "goTo", x: OATH.clipper.x, z: OATH.clipper.z, radius: 9, text: "Go home to Splifford" }],
    rewards: { xp: 60, gold: 0 },
  },
  {
    id: "k1-rumour",
    chapter: K1,
    title: "The Banished Man",
    endCutscene: "k1Silhouette",
    // Kenny waits by the barn with his birthday present — the Budmobile, the player's from the end of this chapter.
    cast: { "kenny-mousse": { ...at(22.5, 24.5), yaw: -2.4, dialogue: "k1-kenny-budmobile" } },
    objectives: [{ kind: "talk", npcId: "chronic-cordozar", dialogue: "k1-chronic-rumour", text: "Chronic has something to tell you" }],
    rewards: { xp: 50, gold: 0 },
    setsFlags: ["chapter-1-complete"],
  },

  // =====================================================================
  // Chapter Four: The Training — Snoop and Kenny's plan: Dankonia first, then the Lost Haze Ruins, then the Battle Area
  // =====================================================================
  {
    id: "k2-train",
    chapter: K2,
    title: "A Clear Head",
    cast: { snoop: { ...OATH.snoop, yaw: -1.9, dialogue: "k2-snoop-wait" } },
    objectives: [
      { kind: "talk", npcId: "chronic-cordozar", dialogue: "k2-chronic-train", text: "Tell Chronic what's on your mind" },
      { kind: "talk", npcId: "snoop", dialogue: "k2-snoop-battle-area", text: "Ask Snoop where to train" },
      { kind: "talk", npcId: "kenny-mousse", dialogue: "k2-kenny-dankonia", text: "Tell Kenny you're going" },
    ],
    rewards: { xp: 60, gold: 0 },
  },
  {
    id: "k2-dankonia",
    chapter: K2,
    title: "Supplies from Dankonia",
    cast: { "kenny-mousse": { ...at(22.5, 24.5), yaw: -2.4, dialogue: "k2-kenny-wait" } },
    objectives: [
      { kind: "goTo", x: DANKONIA.x, z: DANKONIA.z, radius: 70, text: "Fly south to Dankonia, the lake town" },
      // (Kenny sends him for steel too — the Headshop's there for it — but a new blade isn't asked for: he may have every one he can afford.)
      { kind: "buy", what: "herb", at: "dealer-dankonia-1", text: "Stock up on buds from a Dankonia Dealer (and see the Headshop's steel)" },
    ],
    rewards: { xp: 80, gold: 20 },
  },
  {
    id: "k4-ruins",
    chapter: K2,
    title: "Sand and Haze",
    cast: { "kenny-mousse": { ...at(22.5, 24.5), yaw: -2.4, dialogue: "k2-kenny-ruins" } },
    objectives: [{ kind: "goTo", x: RUINS_APPROACH.x, z: RUINS_APPROACH.z, radius: 30, text: "Find the Lost Haze Ruins — far south-west, past Hashenza, where the land turns to sand" }],
    endCutscene: "k4Ruins",
    rewards: { xp: 250, gold: 0 },
    setsFlags: ["chapter-2-complete"],
  },

  // =====================================================================
  // Chapter Five: The Chosen — the ruins, the ghost, his magic woken; and Aubrey Gramm, the first time
  // =====================================================================
  {
    id: "k5-whispers",
    chapter: K5,
    title: "Whispers in the Sand",
    startCutscene: "k5Search",
    objectives: [{ kind: "defeat", count: 5, marker: { ...LOST_RUINS.center }, text: "Look for answers in the ruins — its mages won't let you in peace" }],
    endCutscene: "k5Cave",
    rewards: { xp: 300, gold: 40 },
  },
  {
    id: "k5-ghost",
    chapter: K5,
    title: "The One Who Waits",
    // (The cave empty but for the ghost till it's taught him — see GameEngine's ruinsCaveEmpty, updateRuinsGhost.)
    objectives: [
      { kind: "goTo", x: HAZE_CAVE.behind.x, z: HAZE_CAVE.behind.z, radius: 9, text: "Go down into the cave" },
      { kind: "magic", cutscene: "k5Ghost", text: "Wake the crystal skull, and fill it with the souls of the cave's mages" },
      { kind: "goTo", cutscene: "k5Teacher", x: HAZE_CAVE.roadTop.x, z: HAZE_CAVE.roadTop.z, radius: 10, text: "Head back up the road, out of the cave" },
    ],
    rewards: { xp: 700, gold: 0 },
  },
  {
    id: "k5-aubrey",
    chapter: K5,
    title: "The Future King",
    // Fall in the fight, and it's back to the top of the road: Aubrey and his friends, waiting.
    restartOnDeath: { ...RUINS_AMBUSH.from, yaw: Math.PI / 2 },
    objectives: [
      {
        kind: "boss",
        text: "Defeat Aubrey Gramm and his friends",
        cutscene: "k5Ambush",
        boss: { archetype: "aubrey", x: RUINS_AMBUSH.aubrey.x, z: RUINS_AMBUSH.aubrey.z, name: "Aubrey Gramm", above: [2, 2] },
        // (His friends stand by him to the end — beaten, they back off out of the fight, but they don't leave him.)
        allies: [
          {
            archetype: "kushers",
            x: RUINS_AMBUSH.tim.x,
            z: RUINS_AMBUSH.tim.z,
            skin: LOOKS.tim,
            name: "Tim Kush",
            above: [1, 2],
            flee: { below: 0.2, line: "Agh— I'm out, Aubrey! Finish him!" },
          },
          {
            archetype: "kushers",
            x: RUINS_AMBUSH.manfred.x,
            z: RUINS_AMBUSH.manfred.z,
            skin: LOOKS.manfred,
            name: "Manfred",
            above: [1, 2],
            flee: { below: 0.2, line: "...Your turn, Aubrey. Don't lose." },
          },
        ],
        arena: RUINS_AMBUSH.arena,
        until: 0.2,
      },
    ],
    endCutscene: "k5After",
    rewards: { xp: 700, gold: 120 },
  },
  {
    id: "k2-arena",
    chapter: K5,
    title: "The Battle Area",
    objectives: [
      { kind: "goTo", x: BATTLE_GATE.outside.x, z: BATTLE_GATE.outside.z, radius: 16, text: "Fly to the Battle Area, west across the river from Splifford" },
      // (Its rewards taken, the scene outside the gate follows at once — see GameEngine.setUiHold.)
      { kind: "survival", text: "Beat a Survival trial — start with Beginner: its boss waits at round 5", cutscene: "k2BattleArea" },
    ],
    rewards: { xp: 150, gold: 0 },
    endCutscene: "k2Ambush",
    // While he was inside, the Dude took the Budmobile away before the knights could seize it (back in High Haven, later).
    setsFlags: ["budmobile-taken"],
  },
  {
    id: "k2-knights",
    chapter: K5,
    title: "The Queen's Knights",
    endCutscene: "k2TheDude",
    objectives: [
      {
        kind: "defeat",
        text: "Survive the Queen's knights",
        squad: { charge: true, members: KNIGHT_RING.map((spot) => knight(spot, [0, 2])) },
      },
    ],
    rewards: { xp: 400, gold: 80 },
    setsFlags: ["chapter-5-complete"],
  },

  // =====================================================================
  // Chapter Six: Ashes — home on foot from the Battle Area: Splifford burning, and the King
  // =====================================================================
  {
    id: "k3-ashes",
    chapter: K3,
    title: "Ashes",
    // Splifford's people: dead, fled or gone (none of them about the village from here on).
    cast: {
      "mama-cordozar": "hidden",
      snoop: "hidden",
      "chronic-cordozar": "hidden",
      "kenny-mousse": "hidden",
      "papa-mousse": "hidden",
      "mary-jane": "hidden",
      "steven-jungleboy": "hidden",
    },
    objectives: [
      { kind: "goTo", x: SPLIFFORD_SQUARE.x, z: SPLIFFORD_SQUARE.z, radius: 58, text: "Walk home to Splifford — east, back over the river" },
      {
        kind: "defeat",
        text: "Kill the knights burning Splifford",
        cutscene: "k3Burning",
        squad: { charge: true, members: SPLIFFORD_KNIGHTS.map((spot) => knight(spot, [1, 2])) },
      },
      // (Only now, the last of them down, can he get to them.)
      { kind: "goTo", x: GRIEF_AT.x, z: GRIEF_AT.z, radius: 4, text: "Go to Mama and Snoop" },
      {
        kind: "interact",
        id: "k3-letter",
        label: "the letter on Kenny's shed",
        action: "read",
        x: KENNYS_SHED.x,
        z: KENNYS_SHED.z,
        text: "Read the letter pinned to Kenny's shed",
        cutscene: ["k3Grief", "k3Hostage"],
      },
    ],
    endCutscene: "k3Letter",
    rewards: { xp: 450, gold: 0 },
  },
  {
    id: "k3-king",
    chapter: K3,
    title: "The King",
    // Fall anywhere in it, and it all starts again: back at the palace's square, the knights, the King.
    restartOnDeath: { ...PALACE_YARD.clipperFrom, yaw: 0 },
    cast: { "jeremias-blunt": "hidden" },
    objectives: [
      { kind: "goTo", x: PALACE_YARD.clipperFrom.x, z: PALACE_YARD.clipperFrom.z, radius: 16, text: "Storm the palace in Kushtar" },
      {
        kind: "defeat",
        text: "Cut through the King's knights",
        cutscene: "k3Palace",
        // (Every one of them: the King's knights in the square, and the row standing guard before his door — as tough as any in the city.)
        squad: { charge: true, members: [...PALACE_KNIGHTS, ...PALACE_YARD.posts].map((spot) => knight(spot, [2, 4])) },
      },
      {
        kind: "boss",
        text: "Defeat King Doobie El Hashish",
        cutscene: "k3Doobie",
        boss: { archetype: "doobie", x: PALACE_YARD.king.x, z: PALACE_YARD.king.z, name: "King Doobie El Hashish", above: [3, 3] },
        arena: PALACE_YARD.arena,
        until: 0.8, // (he calls it off early — Clipper's barely scratched him)
      },
      {
        kind: "escape",
        text: "Run — get out of Kushtar",
        cutscene: "k3Head",
        x: 0,
        z: 0,
        radius: 262,
        // (No faster than he walks — the knights never run: he's meant to get away, if he sprints.)
        squad: { charge: true, members: PALACE_YARD.line.map((spot) => knight(spot, [1, 2])) },
      },
    ],
    rewards: { xp: 900, gold: 0 },
  },
  {
    id: "k3-hideout",
    chapter: K3,
    title: "The Marked Door",
    endCutscene: "k3Hideout",
    objectives: [{ kind: "goTo", x: KENNY_HIDEOUT.door.x, z: KENNY_HIDEOUT.door.z, radius: 4, text: "Find Kenny's hideout in Ganjagrad, far to the east" }],
    rewards: { xp: 200, gold: 0 },
    setsFlags: ["chapter-3-complete"],
  },

  // =====================================================================
  // Chapter Seven: Still Breathing — the friends alive; Aubrey all out; the Dude
  // =====================================================================
  {
    id: "k4-reunion",
    chapter: K4,
    title: "Still Breathing",
    startCutscene: "k4Reunion",
    // (They come along to the square — in its scene, not walking with him.)
    cast: { "kenny-mousse": "hidden", "mary-jane": "hidden", "chronic-cordozar": "hidden" },
    objectives: [{ kind: "goTo", x: GANJAGRAD_SQUARE.clipper.x, z: GANJAGRAD_SQUARE.clipper.z, radius: 16, text: "See who's shouting in Ganjagrad's square" }],
    endCutscene: "k4Square",
    rewards: { xp: 120, gold: 0 },
  },
  {
    id: "k4-future-king",
    chapter: K4,
    title: "All Out",
    startCutscene: "k4Doubts",
    // Fall in the fight and it starts again on the way out to him.
    restartOnDeath: { ...AUBREYS_MEETING.from, yaw: Math.PI },
    cast: hideoutCast("k4", "wait"),
    objectives: [
      { kind: "goTo", x: AUBREYS_MEETING.clipper.x, z: AUBREYS_MEETING.clipper.z, radius: 20, text: "Meet Aubrey outside the walls, south of Ganjagrad — alone" },
      {
        kind: "boss",
        text: "Defeat Aubrey Gramm — he's holding nothing back",
        cutscene: "k4Meeting",
        boss: { archetype: "aubreyAllOut", x: AUBREYS_MEETING.aubrey.x, z: AUBREYS_MEETING.aubrey.z, name: "Aubrey Gramm", above: [3, 3] },
        arena: AUBREYS_MEETING.arena,
        until: 0.08, // (down — out cold — not dead)
      },
      {
        kind: "escape",
        text: "Get away — his friends have called the town's knights",
        cutscene: "k4After",
        x: AUBREYS_MEETING.aubrey.x,
        z: AUBREYS_MEETING.aubrey.z,
        radius: 120,
        squad: { charge: true, members: AUBREYS_MEETING.knights.map((spot) => knight(spot, [1, 2])) },
      },
    ],
    rewards: { xp: 1100, gold: 150 },
  },
  {
    id: "k4-nothing",
    chapter: K4,
    title: "Nothing Happened",
    cast: hideoutCast("k4", "wait"),
    objectives: [{ kind: "goTo", x: HIDEOUT_YARD.from.x, z: HIDEOUT_YARD.from.z, radius: 6, text: "Go back to Kenny's hideout" }],
    endCutscene: "k4Nothing",
    rewards: { xp: 80, gold: 0 },
  },
  {
    id: "k5-dude",
    chapter: K4,
    title: "The Old Man on the Mountain",
    cast: { ...hideoutCast("k5", "dude"), "the-dude": { ...DUDE_SPOT, yaw: -2.4 } },
    objectives: [
      { kind: "goTo", x: HIGH_HAVEN.x, z: HIGH_HAVEN.z, radius: 24, text: "Make your way up to High Haven, on the Sleeping Giant (the trail starts at the old stone bridge)" },
      { kind: "talk", npcId: "the-dude", dialogue: "k5-dude-lodge", cutscene: "k5HighHaven", text: "Find the Dude in High Haven" },
    ],
    endCutscene: "k5Continued",
    rewards: { xp: 300, gold: 0 },
    // The Budmobile is back (by High Haven's well — see GameEngine), and the story's told so far.
    setsFlags: ["budmobile-returned", "chapter-4-complete"],
  },
];

/** Kenny, Mary Jane and Chronic at the hideout's door, each with what they've to say (`<chapter>-<who>-<when>`). */
function hideoutCast(chapter: "k4" | "k5", when: "wait" | "dude"): Record<string, CastSpot> {
  const y = HIDEOUT_YARD;
  const toward = (p: { x: number; z: number }) => Math.atan2(y.clipper.x - p.x, y.clipper.z - p.z);
  return {
    "kenny-mousse": { ...y.kenny, yaw: toward(y.kenny), dialogue: `${chapter}-kenny-${when}` },
    "mary-jane": { ...y.maryJane, yaw: toward(y.maryJane), dialogue: `${chapter}-maryjane-${when}` },
    "chronic-cordozar": { ...y.chronic, yaw: toward(y.chronic), dialogue: `${chapter}-chronic-${when}` },
  };
}

/**
 * An earlier draft of the story, before the user's own opening: "Splifford",
 * "The Road to Kushtar" and "The Ancient Library". Not played (a save that
 * was in it starts the story over — see MissionManager.importState); its
 * cutscenes and conversations are still registered.
 */
export const RETIRED_STORY: MissionDef[] = [
  // =====================================================================
  // Chapter One: Splifford
  // =====================================================================
  {
    id: "c1-morning",
    chapter: CH1,
    title: "The Last Zaza",
    startCutscene: "prologue",
    cast: { "chronic-cordozar": "hidden", "mary-jane": { ...at(-10, -15.5), yaw: 0 } },
    objectives: [
      {
        kind: "talk",
        npcId: "snoop",
        dialogue: "c1-snoop-morning",
        text: "Talk to Snoop outside the house",
      },
    ],
    rewards: { xp: 30, gold: 5 },
  },
  {
    id: "c1-chronic",
    chapter: CH1,
    title: "News from the Capital",
    startCutscene: "chronicReturns",
    cast: { "chronic-cordozar": { ...at(-17, 9.5), yaw: 0.6 } },
    objectives: [{ kind: "talk", npcId: "chronic-cordozar", dialogue: "c1-chronic", text: "Hear what Chronic has to say" }],
    rewards: { xp: 40, gold: 0 },
  },
  {
    id: "c1-docks",
    chapter: CH1,
    title: "Strangers at the Docks",
    cast: { "chronic-cordozar": { ...at(-19.5, 14), yaw: Math.PI } },
    objectives: [
      { kind: "goTo", x: SPLIFFORD_SPOTS.quay.x, z: SPLIFFORD_SPOTS.quay.z, radius: 6, text: "Go down to the harbour" },
      { kind: "talk", npcId: "steven-jungleboy", dialogue: "c1-steven", text: "Talk to Steven on the quay" },
      {
        kind: "interact",
        id: "c1-crate",
        label: "the fish crate",
        action: "carry",
        ...at(-33, -18.5),
        text: "Carry the crate in from the jetty",
      },
      { kind: "talk", npcId: "steven-jungleboy", dialogue: "c1-steven-after", text: "Ask Steven about the strangers", cutscene: "strangersAtTheDocks" },
    ],
    rewards: { xp: 60, gold: 15 },
  },
  {
    id: "c1-kenny",
    chapter: CH1,
    title: "Kenny's Secret",
    startCutscene: "mousseQuarrel",
    cast: { "kenny-mousse": { ...at(22, 22.5), yaw: -2.4 }, "papa-mousse": { ...at(12, 31.5), yaw: 0 } },
    objectives: [
      { kind: "talk", npcId: "kenny-mousse", dialogue: "c1-kenny", text: "Find Kenny by his shed" },
      { kind: "interact", id: "c1-shed", label: "the old shed", action: "open", ...at(27.5, 25), text: "Open La Mousse's old shed" },
      {
        kind: "ride",
        text: "Climb aboard the Budmobile",
        cutscene: "theBudmobile",
      },
      { kind: "goTo", x: SPLIFFORD_SPOTS.northMeadow.x, z: SPLIFFORD_SPOTS.northMeadow.z + 30, radius: 14, text: "Take her up over the north meadow" },
    ],
    rewards: { xp: 60, gold: 10 },
  },
  {
    id: "c1-mary-jane",
    chapter: CH1,
    title: "Gold on the River",
    startCutscene: "duskAtThePier",
    cast: { "mary-jane": { ...at(-51, -6), yaw: -Math.PI / 2 } },
    objectives: [{ kind: "talk", npcId: "mary-jane", dialogue: "c1-mary-jane", text: "Meet Mary Jane at the end of the pier" }],
    rewards: { xp: 50, gold: 0 },
  },
  {
    id: "c1-raid",
    chapter: CH1,
    title: "The Night the Opps Came",
    startCutscene: "oppsRaid",
    endCutscene: "timsWarning",
    cast: {
      snoop: "hidden",
      "mama-cordozar": "hidden",
      "mary-jane": "hidden",
      "chronic-cordozar": "hidden",
      "steven-jungleboy": "hidden",
      "papa-mousse": "hidden",
      "kenny-mousse": "hidden",
    },
    objectives: [
      {
        kind: "defeat",
        text: "Drive the Opps out of Splifford",
        squad: {
          members: [opp("james", RAID_SQUAD_SPOTS.tim, LOOKS.tim, 1), opp("adam", RAID_SQUAD_SPOTS.opp1), opp("leonard", RAID_SQUAD_SPOTS.opp2, LOOKS.brute), opp("james", RAID_SQUAD_SPOTS.opp3)],
        },
      },
    ],
    rewards: { xp: 150, gold: 40 },
    setsFlags: ["chapter-1-complete"],
  },

  // =====================================================================
  // Chapter Two: The Road to Kushtar
  // =====================================================================
  {
    id: "c2-first-light",
    chapter: CH2,
    title: "First Light",
    startCutscene: "firstLight",
    cast: {
      snoop: { ...at(-10, 10.5), yaw: -0.6 },
      "mama-cordozar": { ...at(-12, 13.5), yaw: Math.PI },
      "chronic-cordozar": { ...at(-17, 12), yaw: 2.6 },
      "mary-jane": { ...at(-10, -15.5), yaw: 0 },
      "steven-jungleboy": { ...at(-26, -16), yaw: 0 },
      "papa-mousse": { ...at(12, 31.5), yaw: 0 },
      "kenny-mousse": { ...at(20, 31), yaw: 0 },
    },
    objectives: [
      { kind: "talk", npcId: "mama-cordozar", dialogue: "c2-mama", text: "Say goodbye to Mama Cordozar" },
      {
        kind: "rest",
        text: "Rest at the Cordozar house before the road",
      },
    ],
    rewards: { xp: 40, gold: 20 },
  },
  {
    id: "c2-road",
    chapter: CH2,
    title: "The River Road",
    cast: { snoop: "hidden" },
    objectives: [
      { kind: "goTo", x: -326, z: 50, radius: 14, text: "Follow the road east toward Kushtar" },
      {
        kind: "defeat",
        text: "Fight off the Opps on the road",
        cutscene: "ambushOnTheRoad",
        squad: { members: [opp("leonard", AMBUSH.leader, LOOKS.brute, 1), opp("adam", AMBUSH.left), opp("james", AMBUSH.right, LOOKS.tim)] },
      },
      { kind: "goTo", x: KUSHTAR_SPOTS.westGateOutside.x, z: KUSHTAR_SPOTS.westGateOutside.z, radius: 10, text: "Reach Kushtar's west gate" },
    ],
    rewards: { xp: 120, gold: 25 },
  },
  {
    id: "c2-gate",
    chapter: CH2,
    title: "Gates of the Capital",
    startCutscene: "theGate",
    cast: {
      "jeremias-blunt": { x: -248, z: 5, yaw: -Math.PI / 2 },
      snoop: { x: -255, z: -4, yaw: Math.PI / 2, dialogue: "c2-snoop-kushtar" },
    },
    objectives: [{ kind: "talk", npcId: "jeremias-blunt", dialogue: "c2-jeremias", text: "Get past Sir Jeremias at the gate" }],
    rewards: { xp: 50, gold: 0 },
  },
  {
    id: "c2-decree",
    chapter: CH2,
    title: "The King's Decree",
    cast: { "jeremias-blunt": { x: 14, z: 56, yaw: Math.PI }, snoop: { x: -2, z: -6, yaw: 0, dialogue: "c2-snoop-kushtar" } },
    objectives: [
      { kind: "goTo", x: KUSHTAR_SPOTS.plaza.x, z: KUSHTAR_SPOTS.plaza.z, radius: 12, text: "Head into the city, to the plaza" },
      {
        kind: "interact",
        id: "c2-decree",
        label: "the royal decree",
        action: "read",
        x: KUSHTAR_SPOTS.noticeBoard.x,
        z: KUSHTAR_SPOTS.noticeBoard.z - 1.2,
        text: "Read the decree on the plaza's notice board",
      },
      { kind: "talk", npcId: "snoop", dialogue: "c2-snoop-plaza", text: "Get Snoop and get out of sight", cutscene: "kingsAddress" },
    ],
    rewards: { xp: 70, gold: 0 },
  },
  {
    id: "c2-olaf",
    chapter: CH2,
    title: "The Keefer",
    endCutscene: "theOpps",
    cast: { snoop: { x: -24, z: 10, yaw: -0.8, dialogue: "c2-snoop-kushtar" } },
    objectives: [{ kind: "talk", npcId: "olaf-kush", dialogue: "c2-olaf", text: "Find Olaf Kush — he'll know what Tim is up to" }],
    rewards: { xp: 60, gold: 20 },
    setsFlags: ["chapter-2-complete"],
  },

  // =====================================================================
  // Chapter Three: The Ancient Library
  // =====================================================================
  {
    id: "c3-emily",
    chapter: CH3,
    title: "The Judge's Daughter",
    cast: { snoop: { x: -10, z: 38, yaw: 2.4, dialogue: "c2-snoop-kushtar" } },
    objectives: [
      { kind: "talk", npcId: "emily-cookies", dialogue: "c3-emily", text: "Ask Emily Cookies for help (her father holds the archive keys)" },
      { kind: "goTo", x: LIBRARY.clipper.x, z: LIBRARY.clipper.z, radius: 6, text: "Meet Emily at the Ancient Library after dark" },
    ],
    rewards: { xp: 60, gold: 0 },
  },
  {
    id: "c3-archive",
    chapter: CH3,
    title: "Into the Archive",
    startCutscene: "libraryNight",
    endCutscene: "tornPage",
    cast: { "emily-cookies": { ...LIBRARY.emily, yaw: 0.6 }, snoop: { ...LIBRARY.snoop, yaw: -0.6, dialogue: "c2-snoop-kushtar" } },
    objectives: [
      { kind: "interact", id: "c3-records", label: "the governor's records", action: "search", x: LIBRARY.door.x, z: LIBRARY.door.z + 1, text: "Search Governor Haze's records" },
      {
        kind: "defeat",
        text: "Fight off Manfred and the Opps",
        cutscene: "hazeJournal",
        squad: {
          members: [opp("leonard", LIBRARY.manfred, LOOKS.manfred, 1), opp("james", LIBRARY.oppA), opp("leonard", LIBRARY.oppB, LOOKS.brute), opp("adam", LIBRARY.oppC, LOOKS.tim)],
        },
      },
    ],
    rewards: { xp: 160, gold: 30 },
  },
  {
    id: "c3-knight",
    chapter: CH3,
    title: "A Knight's Suspicion",
    startCutscene: "guardsArrive",
    cast: { "jeremias-blunt": { x: 28, z: -17, yaw: -2.6 } },
    objectives: [{ kind: "talk", npcId: "jeremias-blunt", dialogue: "c3-jeremias", text: "Talk your way past Sir Jeremias" }],
    rewards: { xp: 60, gold: 0 },
  },
  {
    id: "c3-escape",
    chapter: CH3,
    title: "The King's Wrath",
    startCutscene: "throneRoom",
    endCutscene: "riverIsBorn",
    cast: { "jeremias-blunt": { x: 14, z: 56, yaw: Math.PI }, "emily-cookies": { x: -14, z: 42, yaw: Math.PI }, snoop: "hidden" },
    objectives: [
      { kind: "goTo", x: SOUTH_GATE.player.x, z: SOUTH_GATE.player.z, radius: 9, text: "Slip out through the south gate" },
      {
        kind: "defeat",
        text: "Break through the king's soldiers",
        cutscene: "sealedGate",
        squad: { members: [soldier(SOUTH_GATE.captain, 1), soldier(SOUTH_GATE.left), soldier(SOUTH_GATE.right)] },
      },
      { kind: "goTo", x: KUSHTAR_SPOTS.southGateOutside.x, z: KUSHTAR_SPOTS.southGateOutside.z, radius: 9, text: "Get outside the walls" },
    ],
    rewards: { xp: 180, gold: 40 },
    setsFlags: ["chapter-3-complete"],
  },
];

/**
 * Written, but not in the story yet: the story stops for now at the end of
 * Chapter Three (Clipper out of Kushtar, the river's source ahead — see
 * "riverIsBorn"), with room to tell what comes next later. These were
 * Chapters Four and Five; to bring them back, append them to STORY. (Their
 * cutscenes and conversations are still registered.) A save that had got
 * this far carries on as a finished story.
 */
export const LATER_CHAPTERS: MissionDef[] = [
  // =====================================================================
  // Chapter Four: Smoke over Splifford
  // =====================================================================
  {
    id: "c4-raid",
    chapter: CH4,
    title: "Smoke on the Horizon",
    startCutscene: "smokeRising",
    cast: {
      "chronic-cordozar": "hidden",
      "mama-cordozar": "hidden",
      "papa-mousse": "hidden",
      "kenny-mousse": "hidden",
      "mary-jane": "hidden",
      "steven-jungleboy": "hidden",
      snoop: "hidden",
    },
    objectives: [
      { kind: "goTo", x: SPLIFFORD_SPOTS.eastExit.x, z: SPLIFFORD_SPOTS.eastExit.z, radius: 14, text: "Ride home to Splifford — fast" },
      {
        kind: "defeat",
        text: "Free the square from the king's soldiers",
        cutscene: "raidInProgress",
        squad: { members: [soldier(RAID.captain, 1), soldier(RAID.a), soldier(RAID.b), soldier(RAID.c)] },
      },
    ],
    rewards: { xp: 170, gold: 30 },
  },
  {
    id: "c4-aftermath",
    chapter: CH4,
    title: "What They Took",
    cast: {
      "mama-cordozar": { ...at(-5, 10.5), yaw: Math.PI },
      "papa-mousse": { ...at(2, 11), yaw: Math.PI },
      "kenny-mousse": { ...at(5, 9), yaw: -2.6 },
      snoop: { ...at(-9, 13), yaw: 2.4 },
      "mary-jane": { ...at(-10, -15.5), yaw: 0 },
    },
    objectives: [
      { kind: "talk", npcId: "mama-cordozar", dialogue: "c4-mama", text: "Find out what happened from Mama Cordozar" },
      { kind: "talk", npcId: "kenny-mousse", dialogue: "c4-kenny", text: "Tell Kenny you're going after Chronic", cutscene: "snoopsAnger" },
    ],
    rewards: { xp: 60, gold: 0 },
  },
  {
    id: "c4-tower",
    chapter: CH4,
    title: "The Old Watchtower",
    endCutscene: "chronicFreed",
    cast: { snoop: "hidden", "kenny-mousse": { ...at(20, 31), yaw: 0 } },
    objectives: [
      { kind: "goTo", x: TOWER.approach.x, z: TOWER.approach.z, radius: 10, text: "Reach the old watchtower on the road" },
      {
        kind: "defeat",
        text: "Defeat the soldiers guarding Chronic",
        cutscene: "towerCamp",
        squad: { members: [soldier(TOWER.captain, 1), soldier(TOWER.a), soldier(TOWER.b), soldier(TOWER.c), soldier(TOWER.d)] },
      },
      { kind: "interact", id: "c4-cage", label: "the cage", action: "open", x: TOWER.cage.x - 2, z: TOWER.cage.z - 2, text: "Open Chronic's cage" },
    ],
    rewards: { xp: 220, gold: 50 },
    setsFlags: ["chapter-4-complete", "splifford-safe"],
  },

  // =====================================================================
  // Chapter Five: Mother
  // =====================================================================
  {
    id: "c5-letter",
    chapter: CH5,
    title: "A Letter Sealed in Green",
    startCutscene: "theLetter",
    cast: {
      "chronic-cordozar": { ...at(-17, 12), yaw: 2.6 },
      "mama-cordozar": { ...at(-12, 13.5), yaw: Math.PI },
      "papa-mousse": { ...at(12, 31.5), yaw: 0 },
      "kenny-mousse": { ...at(20, 31), yaw: 0 },
      snoop: { ...at(-10, 10.5), yaw: -0.6 },
      "mary-jane": { ...at(1, 7), yaw: -2 },
      "steven-jungleboy": { ...at(-26, -16), yaw: 0 },
    },
    objectives: [
      { kind: "talk", npcId: "mary-jane", dialogue: "c5-mary-jane", text: "Talk to Mary Jane about the letter" },
      { kind: "goTo", x: COTTAGE.arrive.x, z: COTTAGE.arrive.z, radius: 8, text: "Go to the lake cottage south of the palace" },
    ],
    rewards: { xp: 60, gold: 0 },
  },
  {
    id: "c5-mother",
    chapter: CH5,
    title: "Mother",
    startCutscene: "mother",
    cast: { chantal: { ...COTTAGE.chantal, yaw: Math.PI } },
    objectives: [
      { kind: "talk", npcId: "chantal", dialogue: "c5-chantal", text: "Talk to your mother" },
      {
        kind: "defeat",
        text: "Defeat Aubrey Gramm and his Opps",
        cutscene: "aubreysAmbush",
        squad: { members: [opp("adam", COTTAGE.aubrey, LOOKS.aubrey, 1), opp("james", COTTAGE.tim, LOOKS.tim, 1), opp("adam", COTTAGE.a), opp("leonard", COTTAGE.b, LOOKS.brute)] },
      },
    ],
    rewards: { xp: 240, gold: 60 },
  },
  {
    id: "c5-price",
    chapter: CH5,
    title: "The Price of a Crown",
    startCutscene: "chantalTaken",
    cast: { chantal: "hidden" },
    objectives: [{ kind: "goTo", x: SPLIFFORD_SPOTS.quay.x, z: SPLIFFORD_SPOTS.quay.z, radius: 7, text: "Get back to Splifford's harbour" }],
    rewards: { xp: 60, gold: 0 },
  },
  {
    id: "c5-upriver",
    chapter: CH5,
    title: "Where the River Is Born",
    startCutscene: "council",
    endCutscene: "upriver",
    cast: {
      "chronic-cordozar": { ...at(-27, -1), yaw: -Math.PI / 2 },
      snoop: { ...at(-25.5, 2), yaw: -2 },
      "kenny-mousse": { ...at(-26, -9.5), yaw: -1 },
      "mary-jane": { ...at(-28.5, -12), yaw: -0.6 },
    },
    objectives: [
      { kind: "talk", npcId: "chronic-cordozar", dialogue: "c5-chronic", text: "Talk to Chronic one last time" },
      { kind: "rest", text: "Rest one last night at the Cordozar house" },
      { kind: "goTo", x: SPLIFFORD_SPOTS.quay.x, z: SPLIFFORD_SPOTS.quay.z, radius: 6, text: "Meet the others at the quay at dawn" },
    ],
    rewards: { xp: 120, gold: 50 },
    setsFlags: ["chapter-5-complete"],
  },
];
