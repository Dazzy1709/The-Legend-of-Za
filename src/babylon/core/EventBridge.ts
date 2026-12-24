// src/babylon/core/EventBridge.ts
// A tiny typed pub/sub so the Babylon layer (imperative, runs every frame)
// and the React layer (declarative, renders on state change) can talk
// without either one depending on the other's internals.

import type { WeaponKind, WorldPosition } from "../../types";
import type { InteractableKind } from "../interaction/InteractableManager";
import type { GroundItem } from "../world/GroundItems";
import type { RideState } from "../vehicles/Budmobile";
import type { MissionStatus } from "../story/MissionManager";
import type { EnemyArchetypeId } from "../combat/CombatConfig";
import type { LevelUpEvent, ProgressionSnapshot, WeaponLevelUpEvent } from "../progression/Progression";
import type { ChallengesSnapshot } from "../progression/ChallengeTracker";
import type { LootReveal } from "../world/LootChestManager";
import type { ChestRarity } from "../../content/loot/loot";

export interface SurvivalStatus {
  round: number;
  phase: "intermission" | "wave";
  /** Seconds till the next round starts (between rounds). */
  countdown: number;
  /** Foes still to beat this round (fighting). */
  enemiesLeft: number;
  /** The run (its difficulty's name) and its last round (null: Endless). */
  option: string;
  finalRound: number | null;
  /** A boss on its feet: its name and health. */
  boss: { name: string; health: number; maxHealth: number } | null;
}

export interface SurvivalSummary {
  /** Which run it was. */
  optionName: string;
  /** Finished it for the first time (its one-off bonus is in the payout). */
  firstClear: boolean;
  /** Bosses beaten in it. */
  bossesDefeated: number;
  /** A new best: fastest finish (fixed runs) or furthest round (Endless). */
  newRecord: boolean;
  /** The last round reached (the one he fell in, or ended at), and whether all 100 were beaten. */
  round: number;
  completed: boolean;
  died: boolean;
  kills: number;
  seconds: number;
  level: number;
  /** The weapon that did the most damage (null: fists), and how much. */
  topWeapon: WeaponKind | null;
  topWeaponDamage: number;
  xp: number;
  gold: number;
  /** A Zombies run's After Action Report: everyone in it, in detail (the local player marked). */
  zombies?: { players: ZombiesReportRow[]; teamKills: number; boxSpins: number; upgrades: number; cauldron: string };
}

export interface ZombiesReportRow {
  id: string;
  name: string;
  level: number;
  local: boolean;
  kills: number;
  hits: number;
  damage: number;
  bossDamage: number;
  goldEarned: number;
  goldSpent: number;
  boxSpins: number;
  upgrades: number;
  downs: number;
  magic: string | null;
  magicLevel: number;
  arsenal: { kind: WeaponKind; tier: number }[];
  /** His best weapon by kills, and how many. */
  bestWeapon: string | null;
  bestKills: number;
}

export interface BridgeEvents {
  npcNearby: string | null;
  npcInteract: string;
  positionChanged: WorldPosition;
  districtChanged: string;
  weaponWheelToggled: undefined;
  /** A weapon key: the place in the dock (of the weapons owned) it picks. */
  weaponHotkey: number;
  aimingChanged: boolean;
  playerHealthChanged: { current: number; max: number };
  /** Fired only on genuine damage (not healing) — playerHealthChanged fires on both, so this is the clean, unambiguous signal for reactions that should only trigger on getting hit (a screen flash, a hit-reaction animation), rather than every UI having to compare against the previous value itself. */
  playerDamaged: { amount: number; from?: WorldPosition };
  /** He was hit from this way: `angle` (rad) round the screen from straight ahead (0, the top), clockwise; `strength` the blow's share of his health. */
  playerHitFrom: { angle: number; strength: number };
  playerDied: undefined;
  /** `gold`: what it drops if this was the killing blow. */
  enemyDamaged: { enemyId: string; amount: number; position: WorldPosition; isFinalBlow: boolean; gold: number; weapon: WeaponKind | null; byPlayer?: boolean };
  /** `killedByPlayer` with the weapon that landed the killing blow (null = unarmed), for kill XP. */
  enemyDied: { enemyId: string; level: number; killedByPlayer: boolean; weapon: WeaponKind | null; xpMultiplier: number };
  progressionChanged: ProgressionSnapshot;
  levelUp: LevelUpEvent;
  weaponLevelUp: WeaponLevelUpEvent;
  lockOnChanged: { enemyId: string | null };
  comboChanged: { hitIndex: number; length: number; resetting: boolean };
  goldChanged: number;
  /** A usable thing (not a person) in range — safe house door, etc. — or null. */
  interactableNearby: { id: string; label: string; action: string; alt?: string } | null;
  interactableUsed: { id: string; kind: InteractableKind };
  /** E on something left on the ground (see world/GroundItems): the UI says whether the bag has room for it. */
  groundItemUsed: { id: string; item: GroundItem };
  /** Its second use (G — see Interactable.alt). */
  interactableAlt: { id: string; kind: InteractableKind };
  /** Fade the whole screen to black (opacity 1) or back (0) over durationMs. */
  screenFade: { opacity: number; durationMs: number };
  /** A flashback's faded, warm colour over the picture (opacity 1), or back to normal (0). */
  screenTint: { opacity: number; durationMs: number };
  /** The Budmobile is the player's now (Chapter One done). */
  budmobileUnlocked: undefined;
  /** Rested at a safe house: health is back to full. */
  safeHouseRested: { name: string };
  /** Back on their feet after dying — the death screen can go. */
  playerRespawned: undefined;
  /** A cutscene started or ended: the HUD hides while one plays. */
  /** A character's introduction card (see CutsceneEvent "intro"); null: it's gone. */
  characterIntro: { name: string; title: string } | null;
  cutsceneChanged: { id: string | null; active: boolean; letterbox: boolean; skippable: boolean };
  /** The Budmobile or the horse: parked, being got on/off, or ridden — and whether the rider may get off right now. */
  rideChanged: { state: RideState; canDismount: boolean; vehicle?: "budmobile" | "horse" };
  /** The subtitle line during a cutscene, or null between lines. */
  cutsceneCaption: { speaker: string | null; text: string } | null;
  /** The story mission in progress and its current objective — null once the story is finished. */
  missionChanged: MissionStatus | null;
  /** A kind of enemy seen for the first time in this game. */
  enemyKindMet: { archetype: EnemyArchetypeId };
  /** The player has stepped into the Battle Area for the first time this game. */
  battleAreaEntered: undefined;
  /** A blow caught on his guard (`broken`: it was more than the armour bar held — the guard broke). */
  playerBlocked: { amount: number; broken: boolean };
  /** A cutscene starts in a moment: the HUD fades out first. */
  cutsceneComing: undefined;
  /** A story foe broke off and ran (Sir Bobby, beaten in Hashbury): out of the fight, not dead. */
  enemyFled: { enemyId: string };
  /** He tried to go up the Sleeping Giant past High Haven — it's closed (the Hotbox is shut). */
  mountainSealed: undefined;
  /** His magic taken up or put away (see PlayerController's magic). */
  magicChanged: { active: boolean };
  /** The skull in the Haze Cave, touched the first time: it wakes, and wants souls (a hint says so). */
  skullAwakened: undefined;
  /** A Zombies run's arsenal (three at most, at their tiers) — null: over, his own weapons again. */
  arsenalChanged: { weapons: { kind: WeaponKind; tier: number }[]; persona?: boolean } | null;
  /** The story's flashbacks: who he's played as now (his name, the herbs in his bag) — null: Clipper again. */
  personaChanged: { name: string; herbs: { strainId: string; quantity: number }[] } | null;
  /** Take this weapon up now (just taken from the Mystery Box). */
  arsenalEquip: WeaponKind;
  /** A Zombies run's state changed shape (null: over) — the HUD polls GameEngine.getZombiesView for the rest. */
  zombiesState: null;
  /** Something the economy did (shared/zombies' events: gold, the box, tiers, the Cauldron). */
  zombiesEvent: import("../../../shared/zombies").ZombiesEvent;
  /** A short word on screen (a run's "not enough gold", the Cauldron sealing...). */
  zombiesNote: { text: string };
  /** A Multiplayer match begun (and whether this game's the host's). */
  matchStarted: { host: boolean };
  /** He's down (in a match): watching till the round's end. */
  matchDown: undefined;
  /** Back on his feet at a round's end (in a match). */
  matchRevived: undefined;
  /** The match is over: what the server says it paid. */
  matchOver: import("../../../shared/net").MatchResult;
  /** The Workbench used: its menu. */
  workbenchOpen: undefined;
  /** The Zombies runs' leaf stall opened. */
  leafBenchOpen: undefined;
  /** A blow caught on a shield (a foe's or his), and what by. */
  shieldHit: { x: number; y: number; z: number; kind: "melee" | "staff" | "magic" };
  /** The Cauldron, to choose a power (or change it, while the others choose): its menu. */
  cauldronChoose: { current: import("../../content/magic").MagicElement | null; cost: number };
  /** The Cauldron, full: strengthening the power for gold. */
  cauldronUpgrade: undefined;
  /** His first boss fight: the magic tutorial, once any scene's over. */
  magicTutorialDue: undefined;
  /** His power first chosen at the skull (once its scene's over) — the story's "magic" objective. */
  magicUnlocked: undefined;
  /** The skull in the Haze Cave, full, touched: the choosing of his one power (the React panel; it answers with GameEngine.chooseMagic). */
  /** The skull's choosing (`current`: the power he has now, to change — null, the first choice). */
  magicChoice: { current: import("../../content/magic").MagicElement | null };
  /** The initial load (see LoadingTracker): how far along, rough seconds left, and whether it's done. */
  loadingProgress: { fraction: number; secondsLeft: number | null; done: boolean };
  /** A mission is done (`chapterEnd`: the last of its chapter — "Mission Passed" follows with chapterPassed; any other gets a small toast). */
  missionCompleted: { title: string; chapter: string; xp: number; gold: number; chapterEnd: boolean };
  /** A whole chapter is done (after its closing scene): the big "Mission Passed", with the chapter's rewards. */
  chapterPassed: { chapter: string; xp: number; gold: number };
  /** At the Battle Area's gate: the player's asked whether to start a Survival Challenge. */
  /** The Survival Challenge offered at an arena's gate (`arena`: its name, as the menu shows it). */
  survivalOffer: { arena: string };
  /** A Survival Challenge's state for the HUD: the round, between rounds (with the seconds till the next) or fighting (with the foes left). */
  survivalState: SurvivalStatus | null;
  /** A round of a Survival Challenge won. */
  survivalRoundComplete: { round: number };
  /** A boss comes in (its name, how tall, and a line under its name) — or it's beaten. */
  survivalBoss: { name: string; height: number; phase: "intro" | "defeated" };
  /** A story boss worn down to where the story takes over (see the "boss" objective). */
  bossBroken: string;
  /** An Endless boss beaten: the chest it drops, where it fell (the `bossNumber`th of the run, 0 the first). */
  survivalBossChest: { x: number; z: number; bossNumber: number };
  /** A run finished (not fallen): which difficulty (the story's survival objectives listen for it). */
  survivalCompleted: { option: string };
  /** A Survival Challenge over (died, ended at the hut, or all 100 rounds): how it went and what it earned. */
  survivalEnded: SurvivalSummary;
  /** A strain picked up off the ground (a Survival Challenge's drop) — into the bag. */
  itemFound: { strainId: string };
  /** The player was healed (the amount actually mended — for the green "+" over him). */
  playerHealed: { amount: number; position: WorldPosition };
  /** A weapon's kill challenge reached (see WEAPON_KILL_MILESTONES): worth a level of it. */
  weaponChallenge: { weapon: WeaponKind; kills: number };
  /** A conversation with this NPC just ended (talk objectives count it then, not when it opens). */
  dialogueEnded: string;
  /** Something bought in a shop: a weapon, or a healing herb (for the story's buy objectives). */
  itemBought: "weapon" | "herb";
  /** A town's place used: rested at a Coffeeshop, or the challenges looked over at a Stoners Hall (the story's visit objectives). */
  placeVisited: "coffee" | "feats";
  /** A story object (a mission's notice board, chest, cage...) was used. */
  storyObjectUsed: string;
  /** XP the player earned (any source) — challenges count it. */
  xpGained: number;
  /** A chest was opened: what was inside (already given). */
  lootRevealed: LootReveal;
  /** A weapon came out of a chest that the player didn't have — it's theirs now. */
  weaponLooted: WeaponKind;
  /** The challenges' progress changed (or a new day/week began). */
  challengesChanged: ChallengesSnapshot;
  /** A challenge was just finished — claim it at a Stoners Hall. */
  challengeCompleted: { title: string; period: "daily" | "weekly"; reward: ChestRarity };
  /** Something worth saving just happened (rested, mission progress, level up). */
  requestSave: { reason: string };
}

type Listener<K extends keyof BridgeEvents> = (payload: BridgeEvents[K]) => void;

export class EventBridge {
  private listeners: { [K in keyof BridgeEvents]?: Listener<K>[] } = {};

  on<K extends keyof BridgeEvents>(event: K, listener: Listener<K>): () => void {
    if (!this.listeners[event]) {
      this.listeners[event] = [] as Listener<K>[] as (typeof this.listeners)[K];
    }
    (this.listeners[event] as Listener<K>[]).push(listener);
    return () => this.off(event, listener);
  }

  off<K extends keyof BridgeEvents>(event: K, listener: Listener<K>) {
    const list = this.listeners[event] as Listener<K>[] | undefined;
    if (!list) return;
    (this.listeners[event] as Listener<K>[]) = list.filter((l) => l !== listener);
  }

  emit<K extends keyof BridgeEvents>(event: K, payload: BridgeEvents[K]) {
    const list = this.listeners[event] as Listener<K>[] | undefined;
    list?.forEach((l) => l(payload));
  }
}
