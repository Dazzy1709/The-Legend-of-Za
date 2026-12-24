// src/content/cutscenes/index.ts
// Every cutscene, by id. Missions and the engine refer to cutscenes only
// by these ids. To add one: build it in a file under system/ (game flow:
// load-in, respawn...) or story/ (one file per chapter), from the shots
// in shots/ (orbit, path, sequence), then list it here.

import type { CutsceneDefinition } from "../../babylon/cutscenes/types";
import { LOAD_IN } from "./system/loadIn";
import { ARRIVAL_CUTSCENES } from "./story/arrivals";
import {
  K1_FIELD,
  K1_FLIGHT,
  K1_GLEN_FREED,
  K1_GLEN_SIEGE,
  K1_KNIGHTING,
  K1_NO_MORE,
  K1_PACKAGE_STOLEN,
  K1_PROLOGUE,
  K1_ROYAL_LETTER,
  K1_SILHOUETTE,
  K1_THE_OATH,
  K1_THE_ORDER,
} from "./story/chapterOne";
import { K2_AMBUSH, K2_BATTLE_AREA, K2_THE_DUDE } from "./story/chapterTwo";
import { GATEKEEPER_INTRO } from "./story/gatekeeper";
import { MAGIC_UNLOCKED } from "./story/magic";
import { withIntros } from "./story/intros";
import { PROLOGUE_CUTSCENES } from "./story/prologue";
import { K4_AFTER, K4_DOUBTS, K4_MEETING, K4_NOTHING, K4_REUNION, K4_RUINS, K4_SQUARE } from "./story/chapterFour";
import { K5_AFTER, K5_AMBUSH, K5_CAVE, K5_CONTINUED, K5_GHOST, K5_HIGH_HAVEN, K5_SEARCH, K5_TEACHER } from "./story/chapterFive";
import { K3_BURNING, K3_DOOBIE, K3_GRIEF, K3_HEAD, K3_HIDEOUT, K3_HOSTAGE, K3_LETTER, K3_PALACE } from "./story/chapterThree";
import { CHRONIC_RETURNS, DUSK_AT_THE_PIER, MOUSSE_QUARREL, OPPS_RAID, PROLOGUE, STRANGERS_AT_THE_DOCKS, THE_BUDMOBILE, TIMS_WARNING } from "./story/chapter1";
import { AMBUSH_ON_THE_ROAD, FIRST_LIGHT, KINGS_ADDRESS, THE_GATE, THE_OPPS } from "./story/chapter2";
import { GUARDS_ARRIVE, HAZE_JOURNAL, LIBRARY_NIGHT, RIVER_IS_BORN, SEALED_GATE, THRONE_ROOM, TORN_PAGE } from "./story/chapter3";
import { CHRONIC_FREED, RAID_IN_PROGRESS, SMOKE_RISING, SNOOPS_ANGER, TOWER_CAMP } from "./story/chapter4";
import { AUBREYS_AMBUSH, CHANTAL_TAKEN, COUNCIL, MOTHER, THE_LETTER, UPRIVER } from "./story/chapter5";

export const CUTSCENES = withIntros({
  // System
  loadIn: LOAD_IN,
  // The first time at each city's gate: a tour of it (story/arrivals.ts)
  ...ARRIVAL_CUTSCENES,
  // The first time up the trail to the Gatekeeper (story/gatekeeper.ts)
  gatekeeper: GATEKEEPER_INTRO,
  // The Haze Cave's skull, its gift taken (story/magic.ts)
  magicUnlocked: MAGIC_UNLOCKED,
  // The flashbacks — Chapters One and Two: King Zaza's Kushtar, long before Clipper
  ...PROLOGUE_CUTSCENES,
  // Chapter Three (once Chapter One): The Holy Royal Knights
  k1Prologue: K1_PROLOGUE,
  k1Field: K1_FIELD,
  k1RoyalLetter: K1_ROYAL_LETTER,
  k1Knighting: K1_KNIGHTING,
  k1GlenSiege: K1_GLEN_SIEGE,
  k1GlenFreed: K1_GLEN_FREED,
  k1PackageStolen: K1_PACKAGE_STOLEN,
  k1TheOrder: K1_THE_ORDER,
  k1NoMore: K1_NO_MORE,
  k1Flight: K1_FLIGHT,
  k1TheOath: K1_THE_OATH,
  k1Silhouette: K1_SILHOUETTE,
  // Chapter Two: The Training
  k2BattleArea: K2_BATTLE_AREA,
  k2Ambush: K2_AMBUSH,
  k2TheDude: K2_THE_DUDE,
  // Chapter Three: Ashes
  k3Burning: K3_BURNING,
  k3Grief: K3_GRIEF,
  k3Hostage: K3_HOSTAGE,
  k3Letter: K3_LETTER,
  k3Palace: K3_PALACE,
  k3Doobie: K3_DOOBIE,
  k3Head: K3_HEAD,
  k3Hideout: K3_HIDEOUT,
  // Chapter Four: The Future King
  k4Reunion: K4_REUNION,
  k4Square: K4_SQUARE,
  k4Doubts: K4_DOUBTS,
  k4Meeting: K4_MEETING,
  k4After: K4_AFTER,
  k4Nothing: K4_NOTHING,
  k4Ruins: K4_RUINS,
  // Chapter Five: The Chosen (story/chapterFive.ts)
  k5Search: K5_SEARCH,
  k5Cave: K5_CAVE,
  k5Ghost: K5_GHOST,
  k5Teacher: K5_TEACHER,
  k5Ambush: K5_AMBUSH,
  k5After: K5_AFTER,
  k5HighHaven: K5_HIGH_HAVEN,
  k5Continued: K5_CONTINUED,
  // (An earlier draft of the story, no longer played — see content/story/missions.ts RETIRED_STORY.)
  // Chapter One: Splifford
  prologue: PROLOGUE,
  chronicReturns: CHRONIC_RETURNS,
  strangersAtTheDocks: STRANGERS_AT_THE_DOCKS,
  mousseQuarrel: MOUSSE_QUARREL,
  theBudmobile: THE_BUDMOBILE,
  duskAtThePier: DUSK_AT_THE_PIER,
  oppsRaid: OPPS_RAID,
  timsWarning: TIMS_WARNING,
  // Chapter Two: The Road to Kushtar
  firstLight: FIRST_LIGHT,
  ambushOnTheRoad: AMBUSH_ON_THE_ROAD,
  theGate: THE_GATE,
  kingsAddress: KINGS_ADDRESS,
  theOpps: THE_OPPS,
  // Chapter Three: The Ancient Library
  libraryNight: LIBRARY_NIGHT,
  hazeJournal: HAZE_JOURNAL,
  tornPage: TORN_PAGE,
  guardsArrive: GUARDS_ARRIVE,
  throneRoom: THRONE_ROOM,
  sealedGate: SEALED_GATE,
  riverIsBorn: RIVER_IS_BORN,
  // Chapter Four: Smoke over Splifford
  smokeRising: SMOKE_RISING,
  raidInProgress: RAID_IN_PROGRESS,
  snoopsAnger: SNOOPS_ANGER,
  towerCamp: TOWER_CAMP,
  chronicFreed: CHRONIC_FREED,
  // Chapter Five: Mother
  theLetter: THE_LETTER,
  mother: MOTHER,
  aubreysAmbush: AUBREYS_AMBUSH,
  chantalTaken: CHANTAL_TAKEN,
  council: COUNCIL,
  upriver: UPRIVER,
}) satisfies Record<string, CutsceneDefinition>;

export type CutsceneId = keyof typeof CUTSCENES;
