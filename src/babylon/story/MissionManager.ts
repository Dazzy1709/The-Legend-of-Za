// src/babylon/story/MissionManager.ts
// Runs story mode: which mission is active, which objective is next, and
// what counts toward it. Objectives are completed by listening to what
// happens in the game (finishing a conversation, resting, riding,
// defeating enemies, reaching a place, using a story object, finishing a
// Survival trial) on the event
// bridge — gameplay code never needs to know about missions.
//
// It also stages the story: each mission's cast puts characters where
// the story has them now; an objective can open with its own cutscene,
// put a squad of enemies somewhere, or put a story object in the world.
// Finishing a mission pays its rewards, plays its cutscene and starts the
// next one; finishing a chapter (its last mission) plays the chapter's
// closing scene, then "Mission Passed", before the next chapter. The
// whole state goes in the save (exportState/importState); squads and
// story objects are put back from it on load.

import type { SaveGame, SavedMissionProgress } from "../../../shared/save";
import { STORY } from "../../content/story/missions";
import type { CastSpot, MissionDef, Objective, Squad } from "../../content/story/types";
import type { PersonaId } from "../../content/story/personas";

/** How many chapters the flashbacks take up at the story's start (the chapter gold counts from the first of Clipper's). */
const STORY_FLASHBACK_CHAPTERS = new Set(STORY.filter((m) => m.persona).map((m) => m.chapter)).size;
import type { CutsceneId } from "../../content/cutscenes";
import type { EventBridge } from "../core/EventBridge";
import { BATTLE_GATE, RUINS_SKULL } from "../../content/world/geography";

/** The gold for finishing a chapter (on top of its missions' own): this much for the first, and this much more for each one after. */
const CHAPTER_GOLD_FIRST = 400;
const CHAPTER_GOLD_STEP = 300;
/** After the last of a fight's enemies falls, this long (ms) before the story moves on (the next scene) — a breath, not a cut. */
const AFTER_FIGHT_MS = 2000;
/** How long the "Chapter Complete" moment (end of a chapter) lasts — the story waits this long before moving on. */
export const MISSION_PASSED_MS = 4800;

/** What the HUD shows about the current mission. */
export interface MissionStatus {
  missionId: string;
  chapter: string;
  title: string;
  objective: string;
  /** "2 / 3" for counted objectives. */
  progress: string | null;
  step: number;
  steps: number;
}

/** A story object as the world needs it (the interactables). */
export interface StoryObject {
  id: string;
  label: string;
  action: string;
  x: number;
  z: number;
}

/** What the mission system needs from the rest of the game. */
export interface MissionHost {
  grantXp(amount: number): void;
  grantGold(amount: number): void;
  /** Plays a cutscene, then calls `done` (immediately if it can't be played). */
  playCutscene(id: CutsceneId, done: () => void): void;
  npcPosition(npcId: string): { x: number; z: number } | null;
  safeHousePosition(): { x: number; z: number } | null;
  vehiclePosition(): { x: number; z: number } | null;
  /** Puts the story's characters where it has them now; anyone not listed goes back to where they normally stand. */
  setCast(cast: Record<string, CastSpot>): void;
  /** Who he's played as now (the flashbacks' King Zaza, his son) — null: Clipper himself. */
  setPersona(persona: PersonaId | null): void;
  /** Puts a squad in the world (all but the first `skip`, who were already beaten) and returns their enemy ids. */
  spawnSquad(squad: Squad, skip: number): string[];
  removeEnemies(ids: string[]): void;
  enemyPosition(id: string): { x: number; z: number } | null;
  addStoryObject(object: StoryObject): void;
  removeStoryObject(id: string): void;
  /** A boss fight begins (see the "boss" objective): returns the boss's enemy id. */
  startBossFight(objective: Extract<Objective, { kind: "boss" }>): string;
  /** Whether he has his magic already (the "magic" objective's done then). */
  hasMagic(): boolean;
  endBossFight(): void;
}

type StoryState = Omit<SaveGame["story"], "reputation">;

export class MissionManager {
  private missions: Record<string, SavedMissionProgress> = {};
  private activeId: string | null = null;
  private flags = new Set<string>();
  private seenCutscenes = new Set<string>();
  /** The current objective's squad, and its story object — what was put in the world for it. */
  private squadIds = new Set<string>();
  private storyObjectId: string | null = null;
  private bossId: string | null = null;
  /** The objective is set up and counting (not still waiting on its opening cutscene). */
  private objectiveLive = false;

  constructor(
    private bridge: EventBridge,
    private host: MissionHost,
  ) {
    bridge.on("dialogueEnded", (npcId) => this.progressIf((o) => o.kind === "talk" && o.npcId === npcId));
    bridge.on("safeHouseRested", () => this.progressIf((o) => o.kind === "rest"));
    bridge.on("rideChanged", ({ state, vehicle }) => {
      // (The story's rides are the Budmobile's — getting on the horse isn't one.)
      if (state === "riding" && vehicle !== "horse") this.progressIf((o) => o.kind === "ride");
    });
    bridge.on("enemyDied", ({ enemyId, killedByPlayer }) => {
      const objective = this.currentObjective();
      if (objective?.kind !== "defeat") return;
      if (objective.squad ? this.squadIds.has(enemyId) : killedByPlayer) this.progressIf((o) => o.kind === "defeat");
    });
    bridge.on("enemyFled", ({ enemyId }) => {
      if (this.currentObjective()?.kind === "defeat" && this.squadIds.has(enemyId)) this.progressIf((o) => o.kind === "defeat");
    });
    bridge.on("positionChanged", ({ x, z }) => {
      this.progressIf((o) => o.kind === "goTo" && Math.hypot(x - o.x, z - o.z) <= o.radius);
      this.progressIf((o) => o.kind === "escape" && Math.hypot(x - o.x, z - o.z) > o.radius);
    });
    bridge.on("bossBroken", (enemyId) => this.progressIf((o) => o.kind === "boss" && enemyId === this.bossId));
    bridge.on("storyObjectUsed", (id) => this.progressIf((o) => o.kind === "interact" && o.id === id));
    bridge.on("itemBought", (what) => this.progressIf((o) => o.kind === "buy" && o.what === what));
    bridge.on("survivalCompleted", () => this.progressIf((o) => o.kind === "survival"));
    bridge.on("placeVisited", (place) => this.progressIf((o) => o.kind === "visit" && o.place === place));
    bridge.on("magicUnlocked", () => this.progressIf((o) => o.kind === "magic"));
  }

  /**
   * A new game (nothing started yet): begins the first mission. A loaded
   * game picks up where it was — including a mission cutscene that was cut
   * off (the page refreshed mid-scene), which plays again from its start.
   */
  beginStory() {
    this.applyCast();
    if (Object.keys(this.missions).length === 0 && STORY.length > 0) return this.start(STORY[0]);
    const def = this.activeDef();
    const progress = def ? this.missions[def.id] : undefined;
    if (def && progress?.status === "completed") return this.continueAfter(def);
    if (def && progress?.status === "active" && progress.step === 0 && def.startCutscene && !this.seenCutscenes.has(def.startCutscene)) {
      return this.playCutscene(def.startCutscene, () => this.enterObjective());
    }
    if (def) this.enterObjective();
    else this.emitStatus();
  }

  /** Records a story flag (from a cutscene event, say). */
  addFlag(flag: string) {
    this.flags.add(flag);
  }

  hasFlag(flag: string): boolean {
    return this.flags.has(flag);
  }

  /** The conversation `npcId` has now: the current objective's, or the one their cast gives them — null for their usual one. */
  dialogueFor(npcId: string): string | null {
    const objective = this.currentObjective();
    if (this.objectiveLive && objective?.kind === "talk" && objective.npcId === npcId && objective.dialogue) return objective.dialogue;
    const spot = this.castNow()[npcId];
    return spot && typeof spot === "object" && spot.dialogue ? spot.dialogue : null;
  }

  /** Where the current objective is, for the minimap — null when it isn't anywhere in particular. */
  getObjectiveMarker(): { x: number; z: number } | null {
    const objective = this.currentObjective();
    if (!objective || !this.objectiveLive) return null;
    switch (objective.kind) {
      case "talk":
        return this.host.npcPosition(objective.npcId);
      case "buy":
      case "visit":
        return this.host.npcPosition(objective.at);
      case "rest":
        return this.host.safeHousePosition();
      case "ride":
        return this.host.vehiclePosition();
      case "goTo":
      case "interact":
        return { x: objective.x, z: objective.z };
      case "survival":
        return { x: BATTLE_GATE.outside.x, z: BATTLE_GATE.outside.z };
      case "defeat": {
        if (objective.marker) return objective.marker;
        for (const id of this.squadIds) {
          const p = this.host.enemyPosition(id);
          if (p) return p;
        }
        return null;
      }
      case "boss":
        return { x: objective.arena.x, z: objective.arena.z };
      case "escape":
        return null; // (away — anywhere out of it)
      case "magic":
        return { ...RUINS_SKULL.touch };
    }
  }

  /** The mission being played now (its id), if any. */
  get activeMissionId(): string | null {
    return this.activeId;
  }

  getStatus(): MissionStatus | null {
    const def = this.activeDef();
    const p = def && this.missions[def.id];
    const objective = this.currentObjective();
    if (!def || !p || !objective || !this.objectiveLive) return null;
    return {
      missionId: def.id,
      chapter: def.chapter,
      title: def.title,
      objective: objective.text,
      progress: objective.kind === "defeat" ? `${p.counter} / ${defeatTotal(objective)}` : null,
      step: p.step,
      steps: def.objectives.length,
    };
  }

  exportState(): StoryState {
    return {
      activeMissionId: this.activeId,
      missions: structuredClone(this.missions),
      flags: [...this.flags],
      seenCutscenes: [...this.seenCutscenes],
    };
  }

  /**
   * Restores a saved story. A save from an older version of the story
   * (none of its missions exist any more) starts the story over — the
   * return value says so, so the world can put the player at the start too.
   */
  importState(state: StoryState): { restarted: boolean } {
    const saved = state.missions ?? {};
    const known = Object.keys(saved).filter((id) => STORY.some((m) => m.id === id));
    if (Object.keys(saved).length > 0 && known.length === 0) {
      this.missions = {};
      this.activeId = null;
      this.flags = new Set();
      this.seenCutscenes = new Set();
      return { restarted: true };
    }
    this.missions = Object.fromEntries(known.map((id) => [id, structuredClone(saved[id])]));
    // A save from before the flashback chapters came first (it's on with Clipper's story already): they're behind him — done.
    if (known.length > 0 && !STORY.some((m) => m.persona && saved[m.id])) {
      for (const m of STORY) if (m.persona) this.missions[m.id] = { status: "completed", step: m.objectives.length, counter: 0 };
    }
    this.activeId = state.activeMissionId && STORY.some((m) => m.id === state.activeMissionId) ? state.activeMissionId : null;
    this.flags = new Set(state.flags ?? []);
    this.seenCutscenes = new Set(state.seenCutscenes ?? []);
    // A save from before newer missions were added: carry on with the next unfinished one.
    if (!this.activeId) {
      const next = STORY.find((m) => this.missions[m.id]?.status !== "completed");
      if (next && Object.keys(this.missions).length > 0) {
        this.activeId = next.id;
        this.missions[next.id] ??= { status: "active", step: 0, counter: 0 };
      }
    }
    return { restarted: false };
  }

  // ---------- Progress ----------

  private activeDef(): MissionDef | null {
    return STORY.find((m) => m.id === this.activeId) ?? null;
  }

  private currentObjective(): Objective | null {
    const def = this.activeDef();
    const p = def && this.missions[def.id];
    return def && p && p.status === "active" ? (def.objectives[p.step] ?? null) : null;
  }

  /** Counts something toward the current objective if it `matches`. */
  private progressIf(matches: (objective: Objective) => boolean) {
    const def = this.activeDef();
    const objective = this.currentObjective();
    if (!def || !objective || !this.objectiveLive || !matches(objective)) return;
    const p = this.missions[def.id];
    if (objective.kind === "defeat") {
      p.counter++;
      if (p.counter < defeatTotal(objective)) {
        this.emitStatus();
        return;
      }
      // The last one down: a moment's pause (it falls, he lowers his blade) before whatever comes next.
      this.objectiveLive = false;
      const id = def.id;
      setTimeout(() => {
        if (this.activeId === id && this.missions[id] === p && p.status === "active") this.advance(def);
      }, AFTER_FIGHT_MS);
      return;
    }
    this.advance(def);
  }

  /** The current objective's done: on to the next — or the mission's done. */
  private advance(def: MissionDef) {
    const p = this.missions[def.id];
    this.leaveObjective();
    p.step++;
    p.counter = 0;
    if (p.step >= def.objectives.length) this.complete(def);
    else {
      this.bridge.emit("requestSave", { reason: "objective" });
      this.enterObjective();
    }
  }

  /** The current objective begins: its cutscene (once), then whatever it puts in the world. */
  private enterObjective() {
    const objective = this.currentObjective();
    this.objectiveLive = false;
    if (!objective) return this.emitStatus();
    const unseen = cutscenesOf(objective).filter((id) => !this.seenCutscenes.has(id));
    if (unseen.length) {
      this.emitStatus(); // the tracker clears while they play
      const next = (i: number): void => (i < unseen.length ? this.playCutscene(unseen[i], () => next(i + 1)) : this.setUpObjective());
      return next(0);
    }
    this.setUpObjective();
  }

  private setUpObjective() {
    const def = this.activeDef();
    const objective = this.currentObjective();
    if (!def || !objective) return;
    this.leaveObjective();
    // (Saved in the pause after a fight's last enemy fell: it's won — on with the story.)
    if (objective.kind === "defeat" && this.missions[def.id].counter >= defeatTotal(objective)) return this.advance(def);
    // (His magic woken already — before the story sent him to the skull: on with it.)
    if (objective.kind === "magic" && this.host.hasMagic()) return this.advance(def);
    // (Started over where he fell — already at the end of the ride (the next objective's place): no climbing back aboard. Fallen to
    // Jürgen in Stickyvale, he was told to climb aboard the Budmobile, a quarter of a kilometre off, and fly back to where he stood.)
    if (objective.kind === "ride" && this.restartedAt) {
      const next = def.objectives[this.missions[def.id].step + 1];
      if (next?.kind === "goTo" && Math.hypot(this.restartedAt.x - next.x, this.restartedAt.z - next.z) <= next.radius) return this.advance(def);
    }
    if (objective.kind === "defeat" && objective.squad) {
      const beaten = this.missions[def.id].counter;
      this.host.spawnSquad(objective.squad, beaten).forEach((id) => this.squadIds.add(id));
    }
    if (objective.kind === "escape") this.host.spawnSquad(objective.squad, 0).forEach((id) => this.squadIds.add(id));
    if (objective.kind === "boss") this.bossId = this.host.startBossFight(objective);
    if (objective.kind === "interact") {
      this.host.addStoryObject({ id: objective.id, label: objective.label, action: objective.action, x: objective.x, z: objective.z });
      this.storyObjectId = objective.id;
    }
    this.objectiveLive = true;
    this.emitStatus();
  }

  /** Takes away what the objective put in the world. */
  private leaveObjective() {
    if (this.squadIds.size > 0) this.host.removeEnemies([...this.squadIds]);
    this.squadIds.clear();
    if (this.storyObjectId) this.host.removeStoryObject(this.storyObjectId);
    this.storyObjectId = null;
    if (this.bossId) this.host.endBossFight();
    this.bossId = null;
    this.objectiveLive = false;
  }

  /** Where he's put back if he falls now — the mission starts over (see MissionDef.restartOnDeath) — or null (just the checkpoint). */
  restartPoint(): { x: number; z: number; yaw: number } | null {
    const def = this.activeDef();
    return def && this.missions[def.id]?.status === "active" ? (def.restartOnDeath ?? null) : null;
  }

  /** He fell in a mission that starts over: back to its first objective, its scenes to be seen again. */
  restartMission() {
    const def = this.activeDef();
    if (!def?.restartOnDeath) return;
    this.leaveObjective();
    for (const id of [def.startCutscene, ...def.objectives.flatMap(cutscenesOf)]) if (id) this.seenCutscenes.delete(id);
    this.start(def, def.restartOnDeath);
  }

  /** Where he was put back when the mission started over (see restartMission) — null: it began as ever. */
  private restartedAt: { x: number; z: number } | null = null;

  private start(def: MissionDef, restartedAt: { x: number; z: number } | null = null) {
    this.restartedAt = restartedAt;
    this.activeId = def.id;
    this.missions[def.id] = { status: "active", step: 0, counter: 0 };
    this.applyCast();
    this.bridge.emit("requestSave", { reason: "mission-start" });
    if (def.startCutscene && !this.seenCutscenes.has(def.startCutscene)) this.playCutscene(def.startCutscene, () => this.enterObjective());
    else this.enterObjective();
  }

  private complete(def: MissionDef) {
    this.missions[def.id] = { status: "completed", step: def.objectives.length, counter: 0 };
    def.setsFlags?.forEach((f) => this.flags.add(f));
    if (def.rewards.xp > 0) this.host.grantXp(def.rewards.xp);
    if (def.rewards.gold > 0) this.host.grantGold(def.rewards.gold);
    const chapter = STORY.filter((m) => m.chapter === def.chapter);
    const chapterEnd = STORY[STORY.indexOf(def) + 1]?.chapter !== def.chapter;
    this.bridge.emit("missionCompleted", { title: def.title, chapter: def.chapter, xp: def.rewards.xp, gold: def.rewards.gold, chapterEnd });
    this.bridge.emit("requestSave", { reason: "mission-complete" });
    this.emitStatus();
    if (!chapterEnd) return this.continueAfter(def);
    // The end of a chapter: its closing scene, then "Chapter Complete" plays out — with a good purse of gold for it — then the next.
    const passed = () => {
      const chapterNumber = [...new Set(STORY.map((m) => m.chapter))].indexOf(def.chapter) + 1;
      // (The flashbacks pay nothing: it isn't Clipper's purse — see personas.ts.)
      const bonus = def.persona ? 0 : CHAPTER_GOLD_FIRST + CHAPTER_GOLD_STEP * Math.max(0, chapterNumber - 1 - STORY_FLASHBACK_CHAPTERS);
      this.host.grantGold(bonus);
      this.bridge.emit("chapterPassed", {
        chapter: def.chapter,
        xp: chapter.reduce((sum, m) => sum + m.rewards.xp, 0),
        gold: chapter.reduce((sum, m) => sum + m.rewards.gold, 0) + bonus,
      });
      setTimeout(() => this.startNext(def), MISSION_PASSED_MS);
    };
    if (def.endCutscene && !this.seenCutscenes.has(def.endCutscene)) this.playCutscene(def.endCutscene, passed);
    else passed();
  }

  /** After a finished mission (within a chapter): its end cutscene (if not seen yet), then the next mission. */
  private continueAfter(def: MissionDef) {
    if (def.endCutscene && !this.seenCutscenes.has(def.endCutscene)) this.playCutscene(def.endCutscene, () => this.startNext(def));
    else this.startNext(def);
  }

  private startNext(def: MissionDef) {
    const next = STORY[STORY.indexOf(def) + 1];
    if (next) return this.start(next);
    this.activeId = null;
    this.applyCast();
    this.emitStatus();
    this.bridge.emit("requestSave", { reason: "story-complete" });
  }

  /** Who's where now: every finished mission's cast and the current one's, later ones overriding earlier. */
  private castNow(): Record<string, CastSpot> {
    const cast: Record<string, CastSpot> = {};
    for (const m of STORY) {
      if (!this.missions[m.id]) break;
      Object.assign(cast, m.cast ?? {});
      if (m.id === this.activeId) break;
    }
    return cast;
  }

  private applyCast() {
    this.host.setCast(this.castNow());
    this.host.setPersona(this.activeDef()?.persona ?? null);
  }

  private playCutscene(id: CutsceneId, done: () => void) {
    this.host.playCutscene(id, () => {
      this.seenCutscenes.add(id);
      done();
    });
  }

  private emitStatus() {
    this.bridge.emit("missionChanged", this.getStatus());
  }
}

/** How many enemies a defeat objective wants beaten: its squad, or its count. */
function defeatTotal(objective: Extract<Objective, { kind: "defeat" }>): number {
  return objective.squad?.members.length ?? objective.count ?? 1;
}

/** The cutscenes an objective opens with, in order. */
function cutscenesOf(objective: Objective): CutsceneId[] {
  return objective.cutscene === undefined ? [] : Array.isArray(objective.cutscene) ? objective.cutscene : [objective.cutscene];
}
