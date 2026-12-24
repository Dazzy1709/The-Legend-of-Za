// src/screens/GameScreen.tsx
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useGameState, type GameState } from "../state/useGameState";
import { GameEngine } from "../babylon/core/GameEngine";
import { GameCanvas } from "../components/GameCanvas";
import { HUD } from "../components/hud/HUD";
import { ownedSlots } from "../components/hud/weaponSlots";
import { DialogueBox } from "../components/panels/DialogueBox";
import { InventoryPanel } from "../components/panels/InventoryPanel";
import { ShopPanel } from "../components/panels/ShopPanel";
import { CustomerSupportPanel } from "../components/panels/CustomerSupportPanel";
import { bagHasRoom, bagItems, gramsThatFit, movedBagOrder } from "../content/items/bag";
import { WeaponStorePanel } from "../components/panels/WeaponStorePanel";
import { MissionPassed, type MissionPassedInfo } from "../components/overlays/MissionPassed";
import { MISSION_PASSED_MS } from "../babylon/story/MissionManager";
import { InteractionPrompt } from "../components/hud/InteractionPrompt";
import { Crosshair } from "../components/hud/Crosshair";
import { WeaponWheelOverlay } from "../components/panels/WeaponWheelOverlay";
import { VirtualJoystick } from "../components/controls/VirtualJoystick";
import { MobileActionButtons, SprintButton } from "../components/controls/MobileActionButtons";
import { Minimap } from "../components/hud/Minimap";
import { WorldMap } from "../components/hud/WorldMap";
import { SeaWarning } from "../components/hud/SeaWarning";
import { ComboTimer, ReloadTimer } from "../components/hud/TimerRings";
import { PerfOverlay } from "../components/hud/PerfOverlay";
import { StaffEnergyBar } from "../components/hud/StaffEnergyBar";
import { MagicBar } from "../components/hud/MagicBar";
import { MagicChoice } from "../components/overlays/MagicChoice";
import { SkullSouls } from "../components/hud/SkullSouls";
import type { MagicElement } from "../content/magic";
import { MutantBar } from "../components/hud/MutantBar";
import { DragonBar } from "../components/hud/DragonBar";
import { AmmoCounter } from "../components/hud/AmmoCounter";
import { ELADORIA } from "../content/cities";
import { STRAINS, STRAIN_PRICES, strainLight } from "../content/items/strains";
import { LevelUpBanner, type LevelUpNotice } from "../components/overlays/LevelUpBanner";
import { XpFeed, type XpFeedLine } from "../components/hud/XpFeed";
import { CutsceneOverlay } from "../components/overlays/CutsceneOverlay";
import { ScreenFade, ScreenTint } from "../components/overlays/ScreenFade";
import { DeathScreen } from "../components/overlays/DeathScreen";
import { HitIndicators } from "../components/hud/HitIndicators";
import { Hotbar } from "../components/hud/Hotbar";
import { AbilityBar } from "../components/hud/AbilityBar";
import { StatsPanel } from "../components/hud/StatsPanel";
import { CoinToast, type CoinPickup } from "../components/hud/CoinToast";
import { RestToast } from "../components/hud/RestToast";
import { ComboCounter } from "../components/hud/ComboCounter";
import { SwingChain } from "../components/hud/SwingChain";
import { CharacterIntro } from "../components/overlays/CharacterIntro";
import type { SurvivalChoice } from "../babylon/survival/SurvivalMode";
import { SurvivalBossBanner, SurvivalHud, SurvivalOffer, SurvivalRoundDone, SurvivalSummaryScreen } from "../components/overlays/Survival";
import { AfterActionReport, CauldronUpgrade, LeafBenchMenu, WorkbenchMenu, ZombiesHud, ZombiesNotes } from "../components/overlays/Zombies";
import { matchSummary } from "../components/overlays/matchSummary";
import type { SurvivalStatus, SurvivalSummary } from "../babylon/core/EventBridge";
import { WaffenschmiedPanel } from "../components/panels/WaffenschmiedPanel";
import { WerkstattPanel } from "../components/panels/WerkstattPanel";
import { GARAGE_UPGRADES, type GarageLevels } from "../content/vehicles/garage";
import { useComboChain } from "../components/hud/useComboChain";
import type { BridgeEvents } from "../babylon/core/EventBridge";
import type { LevelUpEvent, ProgressionSnapshot, WeaponLevelUpEvent } from "../babylon/progression/Progression";
import type { ChallengesSnapshot } from "../babylon/progression/ChallengeTracker";
import type { LootReveal as LootRevealInfo } from "../babylon/world/LootChestManager";
import { LootReveal } from "../components/overlays/LootReveal";
import { UnlockReveal } from "../components/overlays/UnlockReveal";
import { WEAPON_STORE } from "../content/items/weapons";
import { LEVEL_POP_MS, LevelUpPop, type LevelPop } from "../components/overlays/LevelUpPop";
import { HallOfFeatsPanel } from "../components/panels/HallOfFeatsPanel";
import { WEAPON_DEFS, isStaff } from "../content/items/weaponCatalog";
import { CHEST_KINDS } from "../content/loot/loot";

/** How long the "Picked up N coins" box stays after the last pickup (ms). */
const COIN_TOAST_MS = 2200;
/** How long each level-up message stays up (ms). */
const LEVEL_NOTICE_MS = 4500;
/** How long an XP line stays (matches its CSS animation), and how soon after a gain another of the same kind still adds to it. */
const XP_LINE_MS = 2400;
const XP_MERGE_MS = 1200;
const WEAPON_LABELS = Object.fromEntries(Object.entries(WEAPON_DEFS).map(([kind, def]) => [kind, def.name])) as Record<WeaponKind, string>;
/** How long a chest's loot card stays up (ms). */
const LOOT_REVEAL_MS = 4200;
import type { WeaponKind } from "../types";
import type { SaveGame } from "../../shared/save";
import { buildSave, uiStateFromSave } from "../services/save/SaveSystem";
import { PauseMenu } from "../components/overlays/PauseMenu";
import { loadSettings, storeSettings, type GameSettings } from "../services/settings/settings";
import { ObjectiveTracker } from "../components/hud/ObjectiveTracker";
import { ObjectivePointer } from "../components/hud/ObjectivePointer";
import { HintToast } from "../components/hud/HintToast";
import { ControlsScreen } from "../components/overlays/ControlsScreen";
import { MagicTutorial } from "../components/overlays/MagicTutorial";
import { FOURTH_SWING_LEVEL } from "../babylon/player/PlayerController";
import {
  BATTLE_AREA_HINT,
  BUDMOBILE_HINT,
  FOURTH_SWING_HINT,
  MOUNTAIN_SEALED_HINT,
  SKULL_HINT,
  ENEMY_HINTS,
  PLACE_HINTS,
  PLACE_HINTS_UNTIL_LEVEL,
  PLACE_HINT_DISTANCE,
  placeKindOf,
  type Hint,
  type PlaceKind,
} from "../content/hints";
import { DEALER_FAREWELLS, DEALER_GREETINGS, isDealer } from "../content/cities/dealers";

/** What a headshop's keeper says as he's come to, and as he's left (one at random each time). */
const HEADSHOP_GREETINGS = ["Steel for the road? Have a look.", "Mind the edges — they're sharp.", "Fresh off the anvil. What'll it be?", "Looking to hit harder? You've come to the right place.", "Welcome in. Everything on the rack's for sale."];
const HEADSHOP_FAREWELLS = ["Swing it well.", "Come back when you outgrow it.", "Keep it oiled.", "Stay sharp out there.", "Good hunting."];
import { DIALOGUE_TREES } from "../content/dialogue/dialogueTrees";
import { SaveIndicator, type SaveState } from "../components/hud/SaveIndicator";
import type { MissionStatus } from "../babylon/story/MissionManager";

function isTouchDevice(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;
}

/** How often the game saves on its own, besides the moments that trigger a save. */
const AUTOSAVE_SECONDS = 60;
/** Event-triggered saves closer together than this are folded into one. */
const MIN_SECONDS_BETWEEN_SAVES = 8;

interface GameScreenProps {
  /** The running game, already built (see App's GameHost). */
  engine: GameEngine;
  /** The save to continue from; null starts a new game. */
  initialSave: SaveGame | null;
  username: string;
  /** Persists a save (to this device or the server — the shell decides). */
  onSave: (save: SaveGame, options?: { keepalive?: boolean }) => Promise<void>;
  onExitToMenu: () => void;
  /** How far the initial load has got (for the loading screen, which the shell shows). */
  onLoadingProgress: (progress: BridgeEvents["loadingProgress"]) => void;
  /** Picking up after a page refresh: straight back in, no opening shot. */
  resume?: boolean;
}

/** The state a save's made from: in a Zombies run, his own herbs (put by for it), not the run's. */
function forSave(state: GameState, stash: { strainId: string; quantity: number }[] | null): GameState {
  return stash ? { ...state, player: { ...state.player, inventory: stash } } : state;
}

/** The combo's milestones (hits in a row) and the shield each gives, as a share of his health: small at 3, big at 100. */
const COMBO_SHIELDS: Record<number, number> = { 3: 0.08, 10: 0.14, 25: 0.22, 50: 0.32, 75: 0.42, 100: 0.6 };

export default function GameScreen({ engine, initialSave, username, onSave, onExitToMenu, onLoadingProgress, resume = false }: GameScreenProps) {
  const {
    state,
    talkToNpc,
    chooseDialogue,
    openInventory,
    closeInventory,
    consumeStrain,
    clearMessage,
    showMessage,
    openWeaponWheel,
    closeWeaponWheel,
    equipWeapon,
    syncPlayerHealth,
    addGold,
    buyStrain,
    gainStrain,
    setPersona,
    setInventory,
    buyWeapon,
    grantWeapon,
    spendGold,
    setBagOrder,
    removeWeapon,
    removeStrain,
  } = useGameState(initialSave ? uiStateFromSave(initialSave) : null);

  const engineRef = useRef<GameEngine | null>(null);
  const stateRef = useRef(state);
  // (A Zombies run on, or a flashback's: see the run's effect below.)
  const inRun = useRef(false);
  const [characterIntro, setCharacterIntro] = useState<{ name: string; title: string } | null>(null);
  const [nearbyNpcId, setNearbyNpcId] = useState<string | null>(null);
  /** What a passer-by in reach is called (their kind — see content/dialogue/crowdChatter), taken as they come into reach. */
  const [passerByName, setPasserByName] = useState<string | null>(null);
  const onNpcNearbyChange = useCallback((id: string | null) => {
    setNearbyNpcId(id);
    setPasserByName(id?.startsWith("crowd:") ? (engineRef.current?.passerByName(id) ?? null) : null);
  }, []);
  const [isAiming, setIsAiming] = useState(false);
  const [touchDevice] = useState(isTouchDevice);
  // A counter, not a boolean — used as the flash overlay's own React
  // key below, so each hit forces a fresh remount (and therefore
  // restarts the CSS fade-out from scratch) even if hits land in rapid
  // succession, rather than a boolean that can't "re-trigger" on a
  // value that's already true.
  const [damageFlash, setDamageFlash] = useState(0);
  /** Counts the player's hits landing — each flashes the crosshair's hitmarker. */
  const [hits, setHits] = useState(0);
  const [showDeathScreen, setShowDeathScreen] = useState(false);
  const [showShop, setShowShop] = useState(false);
  /** The dealer being dealt with (his farewell as his wares are shut). */
  const dealerRef = useRef<string | null>(null);
  const closeDealer = useCallback(() => {
    setShowShop(false);
    const npcId = dealerRef.current;
    dealerRef.current = null;
    if (!npcId) return;
    engineRef.current?.npcSay(npcId, DEALER_FAREWELLS[Math.floor(Math.random() * DEALER_FAREWELLS.length)], 1.8);
    engineRef.current?.setTalkingNpc(null);
  }, []);
  const [showWeaponStore, setShowWeaponStore] = useState(false);
  /** The headshop keeper being dealt with (his farewell as his wares are shut). */
  const headshopRef = useRef<string | null>(null);
  const closeWeaponStore = useCallback(() => {
    setShowWeaponStore(false);
    const npcId = headshopRef.current;
    headshopRef.current = null;
    if (!npcId) return;
    engineRef.current?.npcSay(npcId, HEADSHOP_FAREWELLS[Math.floor(Math.random() * HEADSHOP_FAREWELLS.length)], 1.8);
    engineRef.current?.setTalkingNpc(null);
  }, []);
  const [showSupport, setShowSupport] = useState(false);
  /** The Werkstatt's window, with the Budmobile's upgrade levels as they stand (read from the engine when it opens). */
  const [werkstatt, setWerkstatt] = useState<{ levels: GarageLevels; hasBudmobile: boolean } | null>(null);
  const [showSmith, setShowSmith] = useState(false);
  // ---- The Survival Challenge (the Battle Area) ----
  /** The gate's menu, open with its trials as they stand for him now (null: closed). */
  const [survivalOffer, setSurvivalOffer] = useState<{ choices: SurvivalChoice[]; arena: string } | null>(null);
  const [magicChoice, setMagicChoice] = useState<{ current: MagicElement | null } | null>(null);
  const [survivalStatus, setSurvivalStatus] = useState<SurvivalStatus | null>(null);
  const [roundDone, setRoundDone] = useState<{ id: number; round: number } | null>(null);
  const [survivalSummary, setSurvivalSummary] = useState<SurvivalSummary | null>(null);
  // ---- A Zombies run (shared/zombies): its arsenal in place of his own weapons, its Workbench and Cauldron ----
  const [arsenal, setArsenal] = useState<{ kind: WeaponKind; tier: number }[] | null>(null);
  const [workbenchOpen, setWorkbenchOpen] = useState(false);
  const [leafBenchOpen, setLeafBenchOpen] = useState(false);
  const [cauldronChoose, setCauldronChoose] = useState<{ current: MagicElement | null; cost: number } | null>(null);
  const [cauldronUpgradeOpen, setCauldronUpgradeOpen] = useState(false);
  // ---- A Multiplayer match ----
  const [dragonFight, setDragonFight] = useState(false);
  const [matchDown, setMatchDown] = useState(false);
  /** The match is over: closing its report goes back to the Multiplayer menu. */
  const [matchEnded, setMatchEnded] = useState(false);
  /** The arsenal's the story's flashbacks' (King Zaza's, his son's) — not a Zombies run's: no tiers shown, his herbs his own. */
  const [personaArsenal, setPersonaArsenal] = useState(false);
  /** The weapon in his hand before a run (back in it after). */
  const storyWeapon = useRef<WeaponKind | null>(null);
  // (A story scene due after a run — Chapter Two's — waits till its summary's been closed.)
  useEffect(() => engineRef.current?.setUiHold(!!survivalSummary), [survivalSummary]);
  const [bossBanner, setBossBanner] = useState<{ id: number; name: string; height: number; phase: "intro" | "defeated" } | null>(null);
  useEffect(() => {
    if (!bossBanner) return;
    const t = setTimeout(() => setBossBanner(null), 3300);
    return () => clearTimeout(t);
  }, [bossBanner]);
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const offs = [
      engine.bridge.on("survivalOffer", ({ arena }) => setSurvivalOffer({ choices: engine.getSurvivalChoices(), arena })),
      engine.bridge.on("magicChoice", (choice) => setMagicChoice(choice)),
      engine.bridge.on("characterIntro", setCharacterIntro),
      engine.bridge.on("survivalState", setSurvivalStatus),
      engine.bridge.on("survivalRoundComplete", ({ round }) => setRoundDone({ id: performance.now(), round })),
      engine.bridge.on("survivalBoss", (b) => setBossBanner({ ...b, id: performance.now() })),
      engine.bridge.on("survivalEnded", (summary) => {
        setSurvivalStatus(null);
        setSurvivalSummary(summary);
      }),
      engine.bridge.on("itemFound", ({ strainId }) => {
        // (No room for it, out in the story: it stays on the ground at his feet.)
        const now = stateRef.current;
        if (!inRun.current && gramsThatFit(strainId, now.ownedWeapons, now.player.inventory) <= 0) {
          engine.dropGroundItem({ type: "strain", strainId, grams: 1 });
          showMessage("Your bag's full — it's on the ground.");
          return;
        }
        gainStrain(strainId);
      }),
      engine.bridge.on("arsenalChanged", (a) => {
        setArsenal(a ? a.weapons : null);
        setPersonaArsenal(!!a?.persona);
        personaRun.current = !!a?.persona;
      }),
      engine.bridge.on("personaChanged", (p) => setPersona(p)),
      engine.bridge.on("workbenchOpen", () => setWorkbenchOpen(true)),
      engine.bridge.on("leafBenchOpen", () => setLeafBenchOpen(true)),
      engine.bridge.on("cauldronChoose", (c) => setCauldronChoose(c)),
      engine.bridge.on("cauldronUpgrade", () => setCauldronUpgradeOpen(true)),
      engine.bridge.on("matchDown", () => setMatchDown(true)),
      engine.bridge.on("matchRevived", () => setMatchDown(false)),
      engine.bridge.on("matchOver", (result) => {
        setMatchDown(false);
        setSurvivalStatus(null);
        setSurvivalSummary(matchSummary(result, engine.matchLocalId()));
        setMatchEnded(true);
      }),
    ];
    // (A game loaded in a flashback was told who he is before we were listening.)
    engine.announcePersona();
    return () => offs.forEach((off) => off());
  }, [gainStrain, setPersona, showMessage]);
  useEffect(() => {
    if (!roundDone) return;
    const t = setTimeout(() => setRoundDone(null), 3500);
    return () => clearTimeout(t);
  }, [roundDone]);
  /** The pistol's spare rounds while the Headshop is open (read when it opens, and after each purchase). */
  const [storeAmmo, setStoreAmmo] = useState<{ reserve: number; maxReserve: number } | null>(null);
  const [progression, setProgression] = useState<ProgressionSnapshot | null>(null);
  const [levelNotices, setLevelNotices] = useState<LevelUpNotice[]>([]);
  const [xpLines, setXpLines] = useState<XpFeedLine[]>([]);
  /** The last progression seen, to tell how much XP just came in; and the newest XP line per kind, so quick gains add up on it. */
  const lastProgressionRef = useRef<ProgressionSnapshot | null>(null);
  const openXpLineRef = useRef(new Map<string, { id: number; amount: number; at: number }>());
  // The game opens on the intro cutscene (not when resuming after a
  // refresh), from a black screen — both set here too, since the engine
  // announces them before React is listening.
  /** A cutscene's about to start: the HUD fades out (see GameEngine's CUTSCENE_LEAD_MS). */
  const [hudLeaving, setHudLeaving] = useState(false);
  useEffect(() => engineRef.current?.bridge.on("cutsceneComing", () => setHudLeaving(true)), []);
  const [cutscene, setCutscene] = useState<BridgeEvents["cutsceneChanged"]>(
    resume ? { id: null, active: false, letterbox: false, skippable: false } : { id: "intro", active: true, letterbox: true, skippable: true },
  );
  const [screenFade, setScreenFade] = useState<BridgeEvents["screenFade"]>({ opacity: 1, durationMs: 0 });
  const [screenTint, setScreenTint] = useState<BridgeEvents["screenTint"]>({ opacity: 0, durationMs: 0 });
  const [nearbyInteractable, setNearbyInteractable] = useState<BridgeEvents["interactableNearby"]>(null);
  const [ride, setRide] = useState<BridgeEvents["rideChanged"]>({ state: "parked", canDismount: false });
  const riding = ride.state === "riding";
  const noticeIdRef = useRef(0);

  const pushXpLine = useCallback((line: Omit<XpFeedLine, "id">) => {
    const id = ++noticeIdRef.current;
    setXpLines((list) => [...list.slice(-4), { ...line, id }]);
    setTimeout(() => setXpLines((list) => list.filter((l) => l.id !== id)), XP_LINE_MS);
    return id;
  }, []);

  /** "+12 XP" / "+8 Sword XP" — a gain shortly after another of the same kind adds to its line instead of a new one. */
  const addXpGain = useCallback(
    (key: string, amount: number, label: string, tone: XpFeedLine["tone"]) => {
      const open = openXpLineRef.current.get(key);
      const now = performance.now();
      if (open && now - open.at < XP_MERGE_MS) {
        open.amount += amount;
        open.at = now;
        const text = `+${Math.round(open.amount)} ${label}`;
        setXpLines((list) => list.map((l) => (l.id === open.id ? { ...l, text } : l)));
        return;
      }
      const id = pushXpLine({ text: `+${Math.round(amount)} ${label}`, tone }); // (whole numbers: a weapon's XP can come in fractions)
      openXpLineRef.current.set(key, { id, amount, at: now });
    },
    [pushXpLine],
  );

  const handleProgressionChanged = useCallback(
    (next: ProgressionSnapshot) => {
      const prev = lastProgressionRef.current;
      lastProgressionRef.current = next;
      setProgression(next);
      if (!prev) return;
      // XP only counts up within a level (a level-up resets it) — the level-up line says that part.
      if (next.level === prev.level && next.xp > prev.xp) addXpGain("level", next.xp - prev.xp, "XP", "level");
      for (const kind of Object.keys(next.weapons) as WeaponKind[]) {
        const a = prev.weapons[kind];
        const b = next.weapons[kind];
        if (a && b && b.level === a.level && b.xp > a.xp) addXpGain(kind, b.xp - a.xp, `${WEAPON_LABELS[kind]} XP`, "weapon");
      }
    },
    [addXpGain],
  );

  const pushLevelNotice = useCallback((notice: Omit<LevelUpNotice, "id">) => {
    const id = ++noticeIdRef.current;
    setLevelNotices((list) => [...list, { ...notice, id }]);
    setTimeout(() => setLevelNotices((list) => list.filter((n) => n.id !== id)), LEVEL_NOTICE_MS);
  }, []);

  // "Level 5" + what each stat went up to.
  // Level-ups: a line in the XP feed (a touch bigger), not a box.
  // …and the moment itself pops up in the middle of the screen (the character's above, a weapon's below it).
  const [levelPop, setLevelPop] = useState<LevelPop | null>(null);
  const [weaponPop, setWeaponPop] = useState<LevelPop | null>(null);
  useEffect(() => {
    if (!levelPop) return;
    const t = setTimeout(() => setLevelPop(null), LEVEL_POP_MS);
    return () => clearTimeout(t);
  }, [levelPop]);
  useEffect(() => {
    if (!weaponPop) return;
    const t = setTimeout(() => setWeaponPop(null), LEVEL_POP_MS);
    return () => clearTimeout(t);
  }, [weaponPop]);
  // Weapons newly on sale, shown one after another (UnlockReveal).
  const [unlocks, setUnlocks] = useState<WeaponKind[]>([]);
  const nextUnlock = useCallback(() => setUnlocks((q) => q.slice(1)), []);
  const handleLevelUp = useCallback(
    (e: LevelUpEvent) => {
      openXpLineRef.current.delete("level");
      pushXpLine({ tone: "level", big: true, text: `Level ${e.level}! · Max health ${e.maxHealthTo}` });
      setLevelPop({ id: ++noticeIdRef.current, kind: "level", level: e.level });
      const fresh = WEAPON_STORE.filter((w) => w.requiresLevel === e.level).map((w) => w.kind);
      if (fresh.length > 0) setUnlocks((q) => [...q, ...fresh]);
    },
    [pushXpLine],
  );
  const handleWeaponLevelUp = useCallback(
    (e: WeaponLevelUpEvent) => {
      openXpLineRef.current.delete(e.weapon);
      pushXpLine({ tone: "weapon", big: true, text: `${WEAPON_LABELS[e.weapon]} level ${e.level} · damage ${e.damageTo}` });
      setWeaponPop({ id: ++noticeIdRef.current, kind: "weapon", weapon: e.weapon, level: e.level });
    },
    [pushXpLine],
  );

  // "The user can move while the inventory is open" — but not the shop,
  // which still pauses movement. Inventory mode is deliberately
  // excluded from the pause check here, unlike every other non-explore
  // mode (dialogue, weaponWheel), which still fully pause.
  // ---------- Saving ----------
  // The latest UI state, for saves started from timers and engine events.
  useEffect(() => {
    stateRef.current = state;
  });
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const lastSaveAt = useRef(0);
  const saveIndicatorTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** His own herbs while a Zombies run has his bag (see the run's effect) — saved as his, not the run's. */
  const runStash = useRef<{ strainId: string; quantity: number }[] | null>(null);
  const saveNow = useCallback(async (): Promise<boolean> => {
    const engine = engineRef.current;
    if (!engine) return false;
    lastSaveAt.current = performance.now();
    setSaveState("saving");
    let ok = true;
    try {
      await onSave(buildSave(engine.exportState(), forSave(stateRef.current, runStash.current)));
    } catch {
      ok = false;
    }
    setSaveState(ok ? "saved" : "error");
    if (saveIndicatorTimer.current) clearTimeout(saveIndicatorTimer.current);
    saveIndicatorTimer.current = setTimeout(() => setSaveState("idle"), ok ? 1800 : 4000);
    return ok;
  }, [onSave]);
  // Moments that matter (resting, mission progress, level-ups) save right
  // away; otherwise every AUTOSAVE_SECONDS.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const off = engine.bridge.on("requestSave", ({ reason }) => {
      if (reason === "rest" || performance.now() - lastSaveAt.current > MIN_SECONDS_BETWEEN_SAVES * 1000) void saveNow();
    });
    const timer = setInterval(() => void saveNow(), AUTOSAVE_SECONDS * 1000);
    return () => {
      off();
      clearInterval(timer);
    };
  }, [saveNow]);
  // Refreshing or closing the page saves the very latest state, so a
  // refresh picks up exactly where the player was. (keepalive lets the
  // request finish after the page is gone.)
  useEffect(() => {
    const onPageHide = () => {
      const engine = engineRef.current;
      if (engine) void onSave(buildSave(engine.exportState(), forSave(stateRef.current, runStash.current)), { keepalive: true }).catch(() => {});
    };
    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, [onSave]);

  // ---------- Loading ----------
  useEffect(() => engineRef.current?.bridge.on("loadingProgress", onLoadingProgress), [onLoadingProgress]);

  // ---------- Story ----------
  // "Mission Passed" at the end of a chapter — shown for MISSION_PASSED_MS.
  // Missions within a chapter just get a toast.
  const [missionPassed, setMissionPassed] = useState<MissionPassedInfo | null>(null);
  const [mission, setMission] = useState<MissionStatus | null>(null);
  const [caption, setCaption] = useState<{ speaker: string | null; text: string } | null>(null);
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    setMission(engine.getMissionStatus());
    const offs = [
      engine.bridge.on("missionChanged", setMission),
      engine.bridge.on("cutsceneCaption", setCaption),
      engine.bridge.on("missionCompleted", (m) => {
        if (!m.chapterEnd) showMessage(`✓ ${m.title}${m.xp > 0 ? ` · +${m.xp} XP` : ""}`);
      }),
      engine.bridge.on("weaponChallenge", (c) => showMessage(`⚔ ${WEAPON_DEFS[c.weapon].name}: ${c.kills} kills — challenge done, +1 level!`)),
      engine.bridge.on("chapterPassed", (c) => setMissionPassed({ id: performance.now(), chapter: c.chapter, xp: c.xp, gold: c.gold })),
    ];
    return () => offs.forEach((off) => off());
  }, [showMessage]);
  useEffect(() => {
    if (!missionPassed) return;
    const t = setTimeout(() => setMissionPassed(null), MISSION_PASSED_MS);
    return () => clearTimeout(t);
  }, [missionPassed]);

  // ---------- Loot & challenges ----------
  // The engine decides what a chest's weapon means (new, an upgrade, or gold) from the weapons the player has.
  useEffect(() => {
    engineRef.current?.setOwnedWeapons(state.ownedWeapons);
  }, [state.ownedWeapons]);
  const [lootReveal, setLootReveal] = useState<(LootRevealInfo & { id: number }) | null>(null);
  // ---- The controls screen (once, as the story starts) and the small hints after it ----
  const [showControls, setShowControls] = useState(false);
  const [hints, setHints] = useState<Hint[]>([]);
  const pushHint = useCallback((hint: Hint) => setHints((q) => [...q, hint]), []);
  const nextHint = useCallback(() => setHints((q) => q.slice(1)), []);
  // The end of Chapter One: the Budmobile is the player's (once per game).
  useEffect(() => {
    const hint = () => {
      const engine = engineRef.current;
      if (!engine || !engine.hasStoryFlag("chapter-1-complete") || engine.hasStoryFlag("hinted-budmobile")) return;
      engine.addStoryFlag("hinted-budmobile");
      pushHint(BUDMOBILE_HINT);
    };
    hint(); // (a game loaded after the chapter, before the hint was ever shown)
    return engineRef.current?.bridge.on("budmobileUnlocked", hint);
  }, [engineRef, pushHint]);
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || showControls || cutscene.active || state.mode !== "explore" || !mission) return;
    if (engine.hasStoryFlag("seen-controls")) return;
    setShowControls(true);
    engine.setWorldPaused(true);
  }, [showControls, cutscene.active, state.mode, mission]);
  const closeControls = useCallback(() => {
    const engine = engineRef.current;
    engine?.addStoryFlag("seen-controls");
    engine?.setWorldPaused(false);
    setShowControls(false);
  }, []);
  // His first boss fight: how magic works — as soon as no scene's playing.
  const [magicTutorialDue, setMagicTutorialDue] = useState(false);
  useEffect(() => engineRef.current?.bridge.on("magicTutorialDue", () => setMagicTutorialDue(true)), []);
  const magicTutorialOpen = magicTutorialDue && !cutscene.active && !showControls && state.mode === "explore";
  useEffect(() => {
    if (magicTutorialOpen) engineRef.current?.setWorldPaused(true);
  }, [magicTutorialOpen]);
  const closeMagicTutorial = useCallback(() => {
    const engine = engineRef.current;
    engine?.addStoryFlag("seen-magic-tutorial");
    engine?.setWorldPaused(false);
    setMagicTutorialDue(false);
  }, []);
  // A new kind of enemy: who they are.
  useEffect(() => engineRef.current?.bridge.on("enemyKindMet", ({ archetype }) => pushHint(ENEMY_HINTS[archetype])), [pushHint]);
  useEffect(() => engineRef.current?.bridge.on("battleAreaEntered", () => pushHint(BATTLE_AREA_HINT)), [pushHint]);
  useEffect(() => engineRef.current?.bridge.on("mountainSealed", () => pushHint(MOUNTAIN_SEALED_HINT)), [pushHint]);
  useEffect(() => engineRef.current?.bridge.on("skullAwakened", () => pushHint(SKULL_HINT)), [pushHint]);
  useEffect(() => engineRef.current?.bridge.on("levelUp", (e) => e.level === FOURTH_SWING_LEVEL && pushHint(FOURTH_SWING_HINT)), [pushHint]);
  // Early on: a shop, the headshop or a Stoners Hall close by that the player hasn't been into yet.
  useEffect(() => {
    const timer = setInterval(() => {
      const engine = engineRef.current;
      if (!engine || engine.isCutscenePlaying() || engine.getProgression().level > PLACE_HINTS_UNTIL_LEVEL) return;
      const p = engine.getPlayerPosition();
      for (const npc of ELADORIA.npcs) {
        const kind: PlaceKind | null = placeKindOf(npc.id);
        if (!kind || engine.hasStoryFlag(`visited-${kind}`) || engine.hasStoryFlag(`hinted-${kind}`)) continue;
        if (Math.hypot(npc.position.x - p.x, npc.position.z - p.z) > PLACE_HINT_DISTANCE) continue;
        engine.addStoryFlag(`hinted-${kind}`);
        pushHint(PLACE_HINTS[kind]);
      }
    }, 1500);
    return () => clearInterval(timer);
  }, [pushHint]);

  /** When the player last rested at a Coffeeshop (shows the "fully rested" card), or null. */
  const [restedAt, setRestedAt] = useState<number | null>(null);
  const clearRested = useCallback(() => setRestedAt(null), []);
  const [showFeatsHall, setShowFeatsHall] = useState(false);
  /** The board opened at a Stoners Hall (claiming) rather than from the HUD's 🏆 (looking). */
  const [atFeatsHall, setAtFeatsHall] = useState(false);
  const [challenges, setChallenges] = useState<ChallengesSnapshot | null>(null);
  /** Finished challenges not claimed yet — the badge on the HUD's 🏆. */
  const [challengesReady, setChallengesReady] = useState(0);
  const countReady = useCallback(() => {
    const snap = engineRef.current?.getChallenges();
    setChallengesReady(snap ? [...snap.daily, ...snap.weekly].filter((c) => c.complete && !c.claimed).length : 0);
  }, []);
  const openChallenges = useCallback((atHall: boolean) => {
    setChallenges(engineRef.current?.getChallenges() ?? null);
    setAtFeatsHall(atHall);
    setShowFeatsHall(true);
  }, []);
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const offs = [
      engine.bridge.on("weaponLooted", (weapon) => {
        // (No slot for it: it's on the ground in front of him, for him to make room.)
        const now = stateRef.current;
        if (!now.ownedWeapons.includes(weapon) && !bagHasRoom(now.ownedWeapons, now.player.inventory)) {
          engine.dropGroundItem({ type: "weapon", kind: weapon });
          showMessage("Your bag's full — it's on the ground.");
          return;
        }
        grantWeapon(weapon);
      }),
      engine.bridge.on("lootRevealed", (r) => setLootReveal({ ...r, id: performance.now() })),
      engine.bridge.on("challengeCompleted", (c) => {
        pushXpLine({ tone: "level", big: true, text: `Challenge complete: ${c.title} · claim your ${CHEST_KINDS[c.reward].name} at a Stoners Hall` });
        countReady();
      }),
    ];
    countReady();
    // A new day or week brings new challenges (and clears the badge) — looked at once a minute.
    const timer = setInterval(countReady, 60_000);
    return () => {
      offs.forEach((off) => off());
      clearInterval(timer);
    };
  }, [grantWeapon, pushXpLine, countReady, showMessage]);
  // The board's progress — only listened to while it's open (walking changes it constantly).
  useEffect(() => {
    if (!showFeatsHall) return;
    return engineRef.current?.bridge.on("challengesChanged", setChallenges);
  }, [showFeatsHall]);
  useEffect(() => {
    if (!lootReveal) return;
    const t = setTimeout(() => setLootReveal(null), LOOT_REVEAL_MS);
    return () => clearTimeout(t);
  }, [lootReveal]);
  const handleClaimChallenge = useCallback(
    (id: string) => {
      const engine = engineRef.current;
      if (!engine?.claimChallenge(id)) return;
      countReady();
      // Close the board so the chest opening in front of the player is seen.
      setShowFeatsHall(false);
    },
    [countReady],
  );

  // ---------- Pause menu & settings ----------
  const [menuOpen, setMenuOpen] = useState(false);
  // Only the pause menu pauses the game (the world held still); every other menu just takes the controls while it's open.
  useEffect(() => {
    engineRef.current?.setMenuPaused(menuOpen);
  }, [menuOpen, engineRef]);
  // The big map of Eladoria (M, or a tap on the minimap).
  const [mapOpen, setMapOpen] = useState(false);
  useEffect(() => {
    if (mapOpen || menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === "m" || e.key === "M") && state.mode === "explore" && !engineRef.current?.isCutscenePlaying()) setMapOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mapOpen, menuOpen, state.mode]);
  useEffect(() => {
    if (mapOpen) document.exitPointerLock?.();
  }, [mapOpen]);
  // Esc opens it (closing is the menu's own Esc handling).
  useEffect(() => {
    if (menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || engineRef.current?.isCutscenePlaying()) return;
      if (state.mode !== "explore") return; // Escape belongs to the open panel
      if (showFeatsHall) {
        setShowFeatsHall(false);
        return;
      }
      setMenuOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state.mode, menuOpen, showFeatsHall]);
  const [settings, setSettings] = useState<GameSettings>(loadSettings);
  useEffect(() => {
    engineRef.current?.applySettings(settings);
    storeSettings(settings);
  }, [settings]);
  // V: first person ⇄ third (the same setting as in the menu, kept the same way).
  useEffect(() => {
    if (mapOpen || menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== "v" && e.key !== "V") || e.repeat || state.mode !== "explore" || engineRef.current?.isCutscenePlaying()) return;
      setSettings((s) => ({ ...s, firstPerson: !s.firstPerson }));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mapOpen, menuOpen, state.mode]);
  useEffect(() => {
    if (menuOpen) document.exitPointerLock?.();
  }, [menuOpen]);
  const handleQuit = useCallback(async () => {
    // (A match: left — nothing of it is saved from here; the server pays what it pays.)
    if (engineRef.current?.inMatch) {
      engineRef.current.leaveMatch();
      onExitToMenu();
      return;
    }
    await saveNow();
    onExitToMenu();
  }, [saveNow, onExitToMenu]);

  const paused =
    (state.mode !== "explore" && state.mode !== "inventory") ||
    showShop ||
    showWeaponStore ||
    showFeatsHall ||
    !!werkstatt ||
    showSmith ||
    !!survivalOffer ||
    !!survivalSummary ||
    !!magicChoice ||
    workbenchOpen ||
    leafBenchOpen ||
    !!cauldronChoose ||
    cauldronUpgradeOpen ||
    menuOpen ||
    mapOpen;
  const nearbyNpcName = nearbyNpcId ? (nearbyNpcId.startsWith("crowd:") ? passerByName : (ELADORIA.npcs.find((n) => n.id === nearbyNpcId)?.name ?? null)) : null;

  // Only act on an interact key-press while actually exploring — the engine
  // also gates this itself via setInputEnabled, this is a second guard.
  const handleInteract = useCallback(
    (npcId: string) => {
      if (state.mode !== "explore") return;
      const place = placeKindOf(npcId);
      if (place) engineRef.current?.addStoryFlag(`visited-${place}`); // no more "there's one nearby" hints for it
      if (npcId.startsWith("crowd:")) {
        // Someone in the street: a little conversation made for them, there and then.
        const tree = engineRef.current?.passerByChat(npcId);
        if (!tree) return;
        DIALOGUE_TREES[`chat-${npcId}`] = tree;
        talkToNpc(npcId, `chat-${npcId}`);
        return;
      }
      if (isDealer(npcId)) {
        // A dealer: a quick word (he turns to talking), then his wares a moment later.
        const engine = engineRef.current;
        engine?.npcSay(npcId, DEALER_GREETINGS[Math.floor(Math.random() * DEALER_GREETINGS.length)]);
        engine?.setTalkingNpc(npcId);
        dealerRef.current = npcId;
        window.setTimeout(() => setShowShop(true), 650);
        return;
      }
      if (npcId === "healing-shop" || npcId.startsWith("healing-shop-")) {
        setShowShop(true);
        return;
      }
      if (npcId === "feats-hall" || npcId.startsWith("feats-hall-")) {
        openChallenges(true);
        engineRef.current?.reportVisit("feats");
        return;
      }
      if (place === "support") {
        // (Not in a flashback or a Zombies run: what's carried there isn't his to sell.)
        if (arsenal) showMessage("Customer Support is closed to you right now.");
        else setShowSupport(true);
        return;
      }
      if (place === "smith") {
        setShowSmith(true);
        return;
      }
      if (place === "werkstatt") {
        const engine = engineRef.current;
        if (engine) setWerkstatt({ levels: engine.getGarage(), hasBudmobile: engine.hasBudmobile() });
        return;
      }
      if (place === "coffee") {
        void engineRef.current?.restAtCoffeeshop().then((rested) => {
          if (!rested) return;
          setRestedAt(Date.now());
          engineRef.current?.reportVisit("coffee");
        });
        return;
      }
      if (npcId === "weapons-store" || npcId.startsWith("weapons-store-")) {
        // The keeper behind his counter: the camera comes in, a word from him, then his wares (as a dealer's).
        const engine = engineRef.current;
        engine?.npcSay(npcId, HEADSHOP_GREETINGS[Math.floor(Math.random() * HEADSHOP_GREETINGS.length)]);
        engine?.setTalkingNpc(npcId);
        headshopRef.current = npcId;
        setStoreAmmo(engine?.getGunAmmo() ?? null);
        window.setTimeout(() => setShowWeaponStore(true), 650);
        return;
      }
      const placement = ELADORIA.npcs.find((n) => n.id === npcId);
      const engine = engineRef.current;
      if (!placement || !engine) return;
      // The story's conversation for them right now, or their usual one.
      talkToNpc(npcId, engine.dialogueFor(npcId) ?? placement.dialogueTreeId);
    },
    [state.mode, talkToNpc, openChallenges, arsenal, showMessage],
  );

  const [placeBanner, setPlaceBanner] = useState<{ name: string; key: number } | null>(null);
  const handleDistrictChanged = useCallback((districtName: string) => setPlaceBanner((b) => ({ name: districtName, key: (b?.key ?? 0) + 1 })), []);

  const handleWeaponWheelToggled = useCallback(() => {
    if (state.mode !== "explore") return;
    openWeaponWheel();
  }, [state.mode, openWeaponWheel]);

  const handlePlayerHealthChanged = useCallback((health: { current: number; max: number }) => syncPlayerHealth(health.current, health.max), [syncPlayerHealth]);
  // Coins picked up show in a little box; pickups within a couple of
  // seconds of each other add up in the same box.
  const [coinPickup, setCoinPickup] = useState<CoinPickup | null>(null);
  const coinTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleGoldChanged = useCallback(
    (amount: number) => {
      addGold(amount);
      if (amount <= 0) return;
      setCoinPickup((prev) => ({ id: (prev?.id ?? 0) + 1, amount: (prev?.amount ?? 0) + amount }));
      if (coinTimerRef.current) clearTimeout(coinTimerRef.current);
      coinTimerRef.current = setTimeout(() => setCoinPickup(null), COIN_TOAST_MS);
    },
    [addGold],
  );
  const { combo, hit: comboHit, interrupt: comboInterrupt } = useComboChain();
  // A combo's milestones: a shield over his health each time (see PlayerController.grantComboShield) — so a long chain can go on.
  useEffect(() => {
    if (combo.broken) return;
    const share = COMBO_SHIELDS[combo.count];
    if (share) engineRef.current?.grantComboShield(share);
  }, [combo.count, combo.broken, engineRef]);
  const handlePlayerDamaged = useCallback(() => {
    setDamageFlash((n) => n + 1);
    comboInterrupt();
  }, [comboInterrupt]);
  const handleEnemyDamaged = useCallback(
    (weapon: WeaponKind | null) => {
      setHits((n) => n + 1);
      if (!isStaff(weapon)) comboHit(); // (a staff's shots don't count to the combo — it's the blows that do)
    },
    [comboHit],
  );
  // "YOU DIED" stays up until the engine has respawned the player.
  const handlePlayerDied = useCallback(() => setShowDeathScreen(true), []);
  const handlePlayerRespawned = useCallback(() => setShowDeathScreen(false), []);
  const handleSafeHouseRested = useCallback(() => pushLevelNotice({ tone: "rest", title: "Fully rested", lines: ["Your health has been restored to full."] }), [pushLevelNotice]);
  const handleSkipCutscene = useCallback(() => engineRef.current?.skipCutscene(), []);
  // (A Zombies run on — and his own herbs as it started: see the run's effect below.)
  /** That "run" is the flashbacks' (see personaArsenal) — his herbs are his own there. */
  const personaRun = useRef(false);
  const handleUseHealingLeaf = useCallback(
    (strainId: string) => {
      const strain = STRAINS[strainId];
      if (!strain) return;
      // Both sides updated together: consumeStrain decrements the reducer's
      // own inventory count (the thing genuinely owned there), and
      // healPlayer applies the actual heal to the real-time combat
      // system's own health — which then emits its own
      // playerHealthChanged, syncing player.hp back to the true new
      // value rather than this handler trying to compute it itself.
      // A heal can't revive the player (PlayerController.heal() refuses
      // while dead), so don't spend the item on one that would do nothing.
      if ((strain.effect.kind === "heal" || strain.effect.kind === "regen" || strain.effect.kind === "magic") && state.player.hp <= 0) return;
      // (The magic bud's no use till he has a power — or with its bar full already: not spent.)
      if (strain.effect.kind === "magic") {
        const magic = engineRef.current?.getMagic();
        if (!magic?.element || magic.energy >= 0.999) return;
      }
      consumeStrain(strainId);
      const engine = engineRef.current;
      engine?.playLeafEffect(strainLight(strain.effect)); // (every leaf the same swirl of light, in the colour of what it does)
      // (In a match his health is the server's: a healing strain's sent there — it counts what he picked up.)
      if ((strain.effect.kind === "heal" || strain.effect.kind === "regen") && engine?.netUseStrain(strainId)) return;
      if (strain.effect.kind === "heal") engine?.healPlayerShare(strain.effect.percent);
      else if (strain.effect.kind === "regen") engine?.startPlayerRegen(strain.effect.percent, strain.effect.seconds);
      else if (strain.effect.kind === "shield") engine?.boostArmour(strain.effect.boost, strain.effect.seconds);
      else if (strain.effect.kind === "magic") engine?.refillMagic();
      else if (strain.effect.kind === "stamina") engine?.refillStamina();
      else if (strain.effect.kind === "boost")
        for (const stat of ["strength", "defense", "cardio"] as const) engine?.applyStatBuffShare(stat, strain.effect.percent, strain.effect.seconds, strain.name);
      else if (strain.effect.kind === "cleanse") engine?.cleansePlayer(strain.effect.seconds);
      else engine?.applyStatBuffShare(strain.effect.stat, strain.effect.percent, strain.effect.seconds, strain.name);
    },
    [consumeStrain, state.player.hp],
  );
  // On a keyboard: I opens the bag (and shuts it again).
  useEffect(() => {
    if (mapOpen || menuOpen || (state.mode !== "explore" && state.mode !== "inventory")) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.code !== "KeyI" || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (state.mode === "inventory") closeInventory();
      else if (!engineRef.current?.isCutscenePlaying()) openInventory();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mapOpen, menuOpen, state.mode, openInventory, closeInventory]);

  // Buying from the shop gives a little XP (half the price) — only for a
  // purchase that actually goes through.
  const handleBuyStrain = useCallback(
    (strainId: string) => {
      if (gramsThatFit(strainId, state.ownedWeapons, state.player.inventory) <= 0) return;
      const price = STRAIN_PRICES[strainId];
      if (price !== undefined && state.player.gold >= price) {
        engineRef.current?.grantPurchaseXp(price);
        if (STRAINS[strainId]?.effect.kind === "heal") engineRef.current?.reportPurchase("herb");
      }
      buyStrain(strainId);
    },
    [buyStrain, state.player.gold, state.player.inventory, state.ownedWeapons],
  );

  // Finishing a conversation gives a very small amount of XP (once per
  // person per couple of minutes — see Progression.grantInteractionXp).
  const handleChooseDialogue = useCallback(
    (choiceId: string) => {
      const dialogue = state.activeDialogue;
      const choice = dialogue?.tree.nodes[dialogue.nodeId]?.choices.find((c) => c.id === choiceId);
      if (dialogue && choice && !choice.nextNodeId) engineRef.current?.grantInteractionXp(dialogue.tree.npcId);
      chooseDialogue(choiceId);
    },
    [chooseDialogue, state.activeDialogue],
  );

  /** The weapons he can take up now: a Zombies run's arsenal, or his own. */
  const weaponsHere = useMemo(() => (arsenal ? arsenal.map((w) => w.kind) : state.ownedWeapons), [arsenal, state.ownedWeapons]);

  // The reducer's `equippedWeapon` is the source of truth for the UI (HUD
  // icon, wheel highlight); the engine call is what actually attaches the
  // 3D weapon model to the player's hand. Both need to happen together —
  // neither one alone is enough.
  // Only owned weapons equip — the gun is bought at the Headshop.
  const handleWeaponSelect = useCallback(
    (weapon: WeaponKind) => {
      if (!weaponsHere.includes(weapon)) {
        closeWeaponWheel();
        showMessage(arsenal ? "That's not in your arsenal this run." : "You don't have that yet. Find weapons in chests, or buy them at a Headshop.");
        return;
      }
      engineRef.current?.setEquippedWeapon(weapon);
      equipWeapon(weapon);
    },
    [equipWeapon, weaponsHere, arsenal, showMessage, closeWeaponWheel],
  );

  // A Zombies run: its first weapon in his hand as it starts (his own put by), a box weapon taken up at once, his own back after.
  useEffect(() => {
    const engine = engineRef.current;
    if (arsenal && !inRun.current) {
      inRun.current = true;
      storyWeapon.current = stateRef.current.equippedWeapon;
      // (His own herbs put by for the run — its bag starts empty, room for what he finds in it — and given back after. Not in the
      // flashbacks: their herbs are the King's and the prince's own.)
      if (!personaRun.current) {
        runStash.current = stateRef.current.player.inventory.map((i) => ({ ...i }));
        setInventory([]);
      }
    } else if (!arsenal && inRun.current) {
      inRun.current = false;
      if (runStash.current) {
        setInventory(runStash.current);
        runStash.current = null;
      }
      const back = storyWeapon.current && stateRef.current.ownedWeapons.includes(storyWeapon.current) ? storyWeapon.current : null;
      engine?.setEquippedWeapon(back);
      equipWeapon(back);
      return;
    }
    if (arsenal && !arsenal.some((w) => w.kind === stateRef.current.equippedWeapon)) {
      engine?.setEquippedWeapon(arsenal[0].kind);
      equipWeapon(arsenal[0].kind);
    }
  }, [arsenal, equipWeapon, setInventory]);
  useEffect(
    () =>
      engineRef.current?.bridge.on("arsenalEquip", (kind) => {
        engineRef.current?.setEquippedWeapon(kind);
        equipWeapon(kind);
      }),
    [equipWeapon],
  );
  // (The bag's strains, for a run's five-of-each pick-ups.)
  useEffect(() => {
    const counts: Record<string, number> = {};
    for (const item of state.player.inventory) if (item) counts[item.strainId] = (counts[item.strainId] ?? 0) + item.quantity;
    engineRef.current?.setInventoryCounts(counts);
  }, [state.player.inventory]);

  const handleMagicToggle = useCallback(() => {
    engineRef.current?.toggleMagic();
  }, []);
  const handleHazeBeam = useCallback((held: boolean) => {
    engineRef.current?.setHazeBeamHeld(held);
  }, []);
  const handleAbility3 = useCallback((held: boolean) => {
    engineRef.current?.setAbility3Held(held);
  }, []);

  const handleWeaponUnequip = useCallback(() => {
    engineRef.current?.setEquippedWeapon(null);
    equipWeapon(null);
  }, [equipWeapon]);

  // A loaded game puts its saved weapon back in the player's hand.
  useEffect(() => {
    engineRef.current?.setEquippedWeapon(stateRef.current.equippedWeapon);
  }, []);

  // What the bag's slots hold here (a Zombies run: its arsenal in place of his own weapons).
  const bagHere = useMemo(() => bagItems(weaponsHere, state.player.inventory, state.bagOrder), [weaponsHere, state.player.inventory, state.bagOrder]);

  // 1 to 7, or a press on the bar: a weapon's taken up — or, already in his hand, put away; a bud's used.
  const handleWeaponHotkey = useCallback(
    (slot: number) => {
      const item = bagHere[slot];
      if (!item) return;
      if (item.type === "strain") {
        handleUseHealingLeaf(item.strainId);
        return;
      }
      // (With the magic up, the weapon in hand's own key takes it back up — rather than holstering it.)
      if (state.equippedWeapon === item.kind && !engineRef.current?.getMagic().active) handleWeaponUnequip();
      else handleWeaponSelect(item.kind);
    },
    [bagHere, state.equippedWeapon, handleUseHealingLeaf, handleWeaponSelect, handleWeaponUnequip],
  );

  // Dragged in the bag: the new order, with whatever isn't to hand here (his own weapons, in a run) kept behind it.
  const handleMoveBagItem = useCallback(
    (from: number, to: number) => {
      const keys = movedBagOrder(bagHere, from, to);
      setBagOrder([...keys, ...state.bagOrder.filter((k) => !keys.includes(k))]);
    },
    [bagHere, state.bagOrder, setBagOrder],
  );

  /** Off his hands, if it's in them. */
  const letGoOf = useCallback((weapon: WeaponKind) => {
    if (stateRef.current.equippedWeapon === weapon) engineRef.current?.setEquippedWeapon(null);
  }, []);
  const handleDropWeapon = useCallback(
    (weapon: WeaponKind) => {
      letGoOf(weapon);
      removeWeapon(weapon, 0, `Dropped the ${WEAPON_DEFS[weapon].name}.`);
      engineRef.current?.dropGroundItem({ type: "weapon", kind: weapon });
    },
    [letGoOf, removeWeapon],
  );
  const handleDropStrain = useCallback(
    (strainId: string, grams: number) => {
      removeStrain(strainId, grams, 0, `Dropped ${grams} g of ${STRAINS[strainId]?.name}.`);
      engineRef.current?.dropGroundItem({ type: "strain", strainId, grams });
    },
    [removeStrain],
  );
  const handleSellWeapon = useCallback(
    (weapon: WeaponKind, price: number) => {
      letGoOf(weapon);
      removeWeapon(weapon, price, `Sold the ${WEAPON_DEFS[weapon].name} for ${price} gold.`);
      engineRef.current?.forgetWeapon(weapon);
    },
    [letGoOf, removeWeapon],
  );
  const handleSellStrain = useCallback(
    (strainId: string, grams: number, price: number) => removeStrain(strainId, grams, price, `Sold ${grams} g of ${STRAINS[strainId]?.name} for ${price} gold.`),
    [removeStrain],
  );
  // E on what's lying on the ground: back in the bag, if it fits.
  useEffect(
    () =>
      engineRef.current?.bridge.on("groundItemUsed", ({ id, item }) => {
        const now = stateRef.current;
        if (item.type === "weapon") {
          if (!now.ownedWeapons.includes(item.kind) && !bagHasRoom(now.ownedWeapons, now.player.inventory)) {
            showMessage("Your bag's full — drop or sell something first.");
            return;
          }
          grantWeapon(item.kind);
          engineRef.current?.takeGroundItem(id);
          return;
        }
        const room = gramsThatFit(item.strainId, now.ownedWeapons, now.player.inventory);
        if (room < item.grams) {
          showMessage(room > 0 ? `Only room for ${room} g more of that.` : "Your bag's full — drop or sell something first.");
          return;
        }
        gainStrain(item.strainId, item.grams);
        engineRef.current?.takeGroundItem(id);
      }),
    [gainStrain, grantWeapon, showMessage],
  );

  // The touch weapon button: the next owned weapon in dock order, then bare hands, then round again.
  const handleWeaponCycle = useCallback(() => {
    const order: (WeaponKind | null)[] = [null, ...ownedSlots(weaponsHere).map((slot) => slot.kind)];
    const next = order[(order.indexOf(state.equippedWeapon) + 1) % order.length];
    if (next) handleWeaponSelect(next);
    else handleWeaponUnequip();
  }, [weaponsHere, state.equippedWeapon, handleWeaponSelect, handleWeaponUnequip]);

  // Touch control handlers — each just forwards to the engine, which
  // simulates the equivalent keyboard input (or, for the joystick, drives
  // movement directly), so none of PlayerController's actual input logic
  // needed to change to support mobile.
  // Touch sprint is a toggle (SprintButton) that switches off once the stick is let go.
  const [sprinting, setSprinting] = useState(false);
  const setSprint = useCallback((on: boolean) => {
    setSprinting(on);
    engineRef.current?.setVirtualSprint(on);
  }, []);
  const handleJoystickMove = useCallback(
    (x: number, z: number) => {
      engineRef.current?.setVirtualMove(x, z);
      if (x === 0 && z === 0) setSprint(false);
    },
    [setSprint],
  );
  const handleJumpChange = useCallback((pressed: boolean) => {
    engineRef.current?.setJumpHeld(pressed);
  }, []);
  const handleAttackChange = useCallback((pressed: boolean) => {
    engineRef.current?.setAttackHeld(pressed);
  }, []);
  const handleAimTap = useCallback(() => {
    engineRef.current?.triggerAimToggle();
  }, []);
  const handleInteractTap = useCallback(() => {
    engineRef.current?.triggerInteract();
  }, []);

  useEffect(() => {
    if (!state.message) return;
    const t = setTimeout(clearMessage, 2500);
    return () => clearTimeout(t);
  }, [state.message, clearMessage]);

  useEffect(() => {
    engineRef.current?.setTalkingNpc(state.mode === "dialogue" ? (state.activeDialogue?.tree.npcId ?? null) : null);
  }, [state.mode, state.activeDialogue]);

  // A conversation just closed: tell the story (talk objectives count it now, not when it opened).
  const talkingWith = state.mode === "dialogue" ? (state.activeDialogue?.tree.npcId ?? null) : null;
  const lastTalkingWith = useRef<string | null>(null);
  useEffect(() => {
    if (lastTalkingWith.current && !talkingWith) engineRef.current?.endDialogue(lastTalkingWith.current);
    lastTalkingWith.current = talkingWith;
  }, [talkingWith]);

  return (
    <div className="fixed inset-0 overflow-hidden bg-stone-950 font-sans text-stone-100">
      <div className="absolute inset-0">
        <GameCanvas
          engine={engine}
          paused={paused}
          engineRef={engineRef}
          onNpcNearbyChange={onNpcNearbyChange}
          onNpcInteract={handleInteract}
          onDistrictChanged={handleDistrictChanged}
          onWeaponWheelToggled={handleWeaponWheelToggled}
          onWeaponHotkey={handleWeaponHotkey}
          onAimingChanged={setIsAiming}
          onPlayerHealthChanged={handlePlayerHealthChanged}
          onGoldChanged={handleGoldChanged}
          onPlayerDamaged={handlePlayerDamaged}
          onPlayerDied={handlePlayerDied}
          onEnemyDamaged={handleEnemyDamaged}
          onProgressionChanged={handleProgressionChanged}
          onLevelUp={handleLevelUp}
          onWeaponLevelUp={handleWeaponLevelUp}
          onInteractableNearby={setNearbyInteractable}
          onScreenFade={setScreenFade}
          onScreenTint={setScreenTint}
          onSafeHouseRested={handleSafeHouseRested}
          onPlayerRespawned={handlePlayerRespawned}
          onCutsceneChanged={(c) => {
            setCutscene(c);
            setHudLeaving(false);
          }}
          onRideChanged={setRide}
        />
      </div>

      {/* A red glow round the screen's edge on taking damage (a soft wide band plus a bright rim) — key={damageFlash}
          forces a fresh remount (and therefore a restarted CSS
          transition) on every hit, even several in quick succession,
          since a boolean state wouldn't "re-trigger" on a value that's
          already true. It hugs the edges, so the middle of the
          screen — where the fight is — stays clear.
          pointer-events-none throughout — it must never block clicks/
          input underneath it. */}
      <div
        key={`damage-${damageFlash}`}
        className={
          damageFlash === 0
            ? "hidden"
            : "pointer-events-none fixed inset-0 z-30 opacity-0 [animation:damage-flash_800ms_ease-out] bg-[radial-gradient(ellipse_at_center,transparent_55%,rgba(150,0,0,0.35)_100%)] [box-shadow:inset_0_0_140px_36px_rgba(220,30,30,0.85),inset_0_0_20px_6px_rgba(255,50,50,0.95)]"
        }
      />

      <HitIndicators engine={engine} />

      {showDeathScreen && <DeathScreen />}

      <LevelUpBanner notices={levelNotices} />
      {!cutscene.active && <XpFeed lines={xpLines} />}

      {/* The HUD and everything else placed around the screen's edges sits
          in the safe frame, clear of a phone's notch and home indicator. */}
      <div className="safe-frame z-20">
        {/* Everything on screen during play. Hidden while a cutscene runs,
          and faded back in once it's over. */}
        {!cutscene.active && (
          <div className={hudLeaving ? "opacity-0 transition-opacity duration-700" : "[animation:hud-in_600ms_ease-out]"}>
            <div className="absolute top-0 left-0 right-0 z-10">
              <HUD
                player={state.player}
                hideGold={!!arsenal && !personaArsenal}
                onOpenInventory={openInventory}
                progression={progression}
                engineRef={engineRef}
                onOpenMenu={() => setMenuOpen(true)}
                onOpenChallenges={() => openChallenges(false)}
                challengesReady={challengesReady}
                touch={touchDevice}
              />
            </div>

            {/* On touch devices the interact prompt is itself the button (no
            keyboard to press E on) — see InteractionPrompt's onTap. */}
            <InteractionPrompt
              label={state.mode !== "explore" ? null : riding ? (ride.canDismount ? (ride.vehicle === "horse" ? "the horse" : "the Budmobile") : null) : (nearbyNpcName ?? nearbyInteractable?.label ?? null)}
              action={riding ? "get off" : nearbyNpcName ? (nearbyNpcId && placeKindOf(nearbyNpcId) && !isDealer(nearbyNpcId) && placeKindOf(nearbyNpcId) !== "weapons" ? "enter" : "talk to") : nearbyInteractable?.action}
              onTap={handleInteractTap}
              touch={touchDevice}
              alt={state.mode === "explore" && !riding && !nearbyNpcName ? nearbyInteractable?.alt : undefined}
              onAlt={() => engineRef.current?.triggerInteractAlt()}
            />

            {state.mode === "explore" && <Crosshair hits={hits} />}

            {state.mode === "explore" && <ComboTimer engineRef={engineRef} />}

            {state.mode === "explore" && <ReloadTimer engineRef={engineRef} />}
            {state.mode === "explore" && <StaffEnergyBar engineRef={engineRef} touch={touchDevice} />}
            {state.mode === "explore" && <SeaWarning engineRef={engineRef} />}
            {state.mode === "explore" && (
              <MagicBar engineRef={engineRef} touch={touchDevice} onToggle={handleMagicToggle} onBeam={handleHazeBeam} onAbility3={handleAbility3} />
            )}
            {state.mode === "explore" && <SkullSouls engineRef={engineRef} />}
            {state.mode === "explore" && <ZombiesHud engineRef={engineRef} />}
            <ZombiesNotes engineRef={engineRef} />
            {matchDown && (
              <div className="pointer-events-none fixed top-[22%] left-1/2 z-20 -translate-x-1/2 text-center">
                <p className="font-display text-3xl tracking-[0.3em] text-red-400 uppercase [text-shadow:0_2px_8px_rgba(0,0,0,0.9)]">Down</p>
                <p className="text-xs text-stone-200 [text-shadow:0_1px_3px_rgba(0,0,0,0.9)]">You're back when the round's won · Q / E watch a teammate · F free camera</p>
              </div>
            )}
            {state.mode === "explore" && <MutantBar engineRef={engineRef} />}
            {state.mode === "explore" && <DragonBar engineRef={engineRef} onShown={setDragonFight} />}
            <PerfOverlay engineRef={engineRef} />

            {state.mode === "explore" && <AmmoCounter engineRef={engineRef} />}

            {/* Bottom-right; on touch screens that corner has the action buttons, so it sits top-right instead. */}
            {/* On touch screens (and short ones) it's shrunk — less on a tablet — with the gold and Bag under it. */}
            {state.mode === "explore" && (
              <Minimap
                engineRef={engineRef}
                onOpenMap={() => setMapOpen(true)}
                hotkey={touchDevice ? undefined : "M"}
                className={`${touchDevice ? "top-28 right-3" : "bottom-4 right-4"} compact:bottom-auto! compact:right-2! ${touchDevice ? "compact:top-2!" : "compact:top-[3.25rem]!"} compact:origin-top-right! compact:scale-[0.62]! ${touchDevice ? "[@media(min-height:600px)]:scale-[0.8]!" : ""}`}
              />
            )}

            {state.mode === "explore" && progression && (
              <StatsPanel progression={progression} className={`${touchDevice ? "bottom-44 left-3" : "bottom-4 left-4"} compact:hidden!`} showKeyHint={!touchDevice} />
            )}

            {state.mode === "explore" && touchDevice && (
              <>
                <VirtualJoystick onMove={handleJoystickMove} />
                <SprintButton active={sprinting} onToggle={() => setSprint(!sprinting)} label={riding ? (ride.vehicle === "horse" ? "Gallop" : "Boost") : "Run"} />
                <MobileActionButtons
                  onJumpChange={handleJumpChange}
                  onAttackChange={handleAttackChange}
                  onAttackDrag={(dx, dy) => engineRef.current?.lookBy(dx, dy)}
                  onAimTap={handleAimTap}
                  aiming={isAiming}
                  equippedWeapon={state.equippedWeapon}
                  onSwitchWeapon={handleWeaponCycle}
                  onBlockChange={(held) => engineRef.current?.setBlockHeld(held)}
                  canBlock={!!state.equippedWeapon && !isStaff(state.equippedWeapon)}
                  onRoll={() => engineRef.current?.roll()}
                />
              </>
            )}

            {/* (Not on touch screens: the tap-to-get-off button sits there; the controls screen covers the ride.) */}
            {state.mode === "explore" && riding && !touchDevice && !ride.canDismount && ride.vehicle !== "horse" && (
              <div className="absolute bottom-[72px] left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-stone-900/70 px-3 py-1.5 text-xs text-emerald-300">Land to get off</div>
            )}

            {(state.mode === "explore" || state.mode === "inventory") && (
              <Hotbar
                weapons={weaponsHere}
                inventory={state.player.inventory}
                order={state.bagOrder}
                equipped={state.equippedWeapon}
                progression={progression}
                touch={touchDevice}
                onUse={handleWeaponHotkey}
              />
            )}
            {state.mode === "explore" && !touchDevice && ride.state === "parked" && <AbilityBar engine={engine} />}
          </div>
        )}

        {!cutscene.active && <CoinToast pickup={coinPickup} />}
        {characterIntro && <CharacterIntro key={characterIntro.name} {...characterIntro} />}
        {!cutscene.active && <ComboCounter combo={combo} />}
        {!cutscene.active && <SwingChain engineRef={engineRef} />}
        {!cutscene.active && restedAt !== null && <RestToast key={restedAt} onDone={clearRested} />}

        {/* (The wyvern's bar takes its place while that fight's on.) */}
        {!cutscene.active && !dragonFight && state.mode === "explore" && <ObjectiveTracker status={mission} />}
        {!cutscene.active && state.mode === "explore" && <ObjectivePointer engineRef={engineRef} />}
        {!cutscene.active && state.mode === "explore" && <ObjectivePointer engineRef={engineRef} kind="waypoint" />}
        {!cutscene.active && survivalStatus && <SurvivalHud status={survivalStatus} />}
        {!cutscene.active && roundDone && <SurvivalRoundDone key={roundDone.id} round={roundDone.round} />}
        {!cutscene.active && bossBanner && <SurvivalBossBanner key={bossBanner.id} name={bossBanner.name} height={bossBanner.height} phase={bossBanner.phase} />}
        {!cutscene.active && !showControls && state.mode === "explore" && hints.length > 0 && <HintToast key={hints[0].title} hint={hints[0]} onDone={nextHint} />}
        {showControls && <ControlsScreen touch={touchDevice} intro onClose={closeControls} />}
        {magicTutorialOpen && <MagicTutorial touch={touchDevice} onClose={closeMagicTutorial} />}

        {!cutscene.active && <SaveIndicator state={saveState} />}

        {placeBanner && !cutscene.active && (
          // (Its key restarts its one slow animation; it clears itself when that ends.)
          <div key={placeBanner.key} className="place-banner" onAnimationEnd={() => setPlaceBanner(null)}>
            <div className="font-display text-[10px] tracking-[0.42em] text-amber-200/70 uppercase">Entering</div>
            <div className="font-display mt-1 text-2xl tracking-[0.18em] text-amber-50 uppercase sm:text-3xl">{placeBanner.name}</div>
            <div className="place-banner-rule" />
          </div>
        )}

        {state.message && (
          <div className="absolute bottom-[72px] left-1/2 -translate-x-1/2 bg-stone-800 border border-amber-900/40 text-amber-200 text-sm px-4 py-2 rounded-full shadow-lg z-30">{state.message}</div>
        )}

        {state.mode === "dialogue" && state.activeDialogue && <DialogueBox tree={state.activeDialogue.tree} nodeId={state.activeDialogue.nodeId} onChoose={handleChooseDialogue} />}
      </div>

      {mapOpen && <WorldMap engineRef={engineRef} onClose={() => setMapOpen(false)} />}

      {menuOpen && (
        <PauseMenu
          username={username}
          saveState={saveState}
          settings={settings}
          onChangeSettings={setSettings}
          onResume={() => setMenuOpen(false)}
          onSave={() => void saveNow()}
          onQuitToMenu={() => void handleQuit()}
          getChallenges={() => engineRef.current?.getChallenges() ?? null}
          touch={touchDevice}
        />
      )}

      {cutscene.active && (
        <CutsceneOverlay
          letterbox={cutscene.letterbox}
          caption={caption}
          skippable={cutscene.skippable}
          touch={touchDevice}
          onSkip={handleSkipCutscene}
          onAdvance={() => engineRef.current?.advanceCutsceneLine()}
        />
      )}

      <ScreenTint opacity={screenTint.opacity} durationMs={screenTint.durationMs} />
      <ScreenFade opacity={screenFade.opacity} durationMs={screenFade.durationMs} />

      {state.mode === "inventory" && (
        <InventoryPanel
          weapons={weaponsHere}
          inventory={state.player.inventory}
          order={state.bagOrder}
          equippedWeapon={state.equippedWeapon}
          progress={progression?.weapons}
          canDrop={!arsenal}
          onUseStrain={handleUseHealingLeaf}
          onSelectWeapon={handleWeaponSelect}
          onUnequipWeapon={handleWeaponUnequip}
          onMove={handleMoveBagItem}
          onDropWeapon={handleDropWeapon}
          onDropStrain={handleDropStrain}
          onClose={closeInventory}
        />
      )}
      {showSupport && (
        <CustomerSupportPanel
          gold={state.player.gold}
          weapons={state.ownedWeapons}
          inventory={state.player.inventory}
          order={state.bagOrder}
          progress={progression?.weapons}
          onSellWeapon={handleSellWeapon}
          onSellStrain={handleSellStrain}
          onClose={() => setShowSupport(false)}
        />
      )}

      {missionPassed && !cutscene.active && <MissionPassed key={missionPassed.id} info={missionPassed} />}
      {showWeaponStore && (
        <WeaponStorePanel
          gold={state.player.gold}
          owned={state.ownedWeapons}
          bagFull={!bagHasRoom(state.ownedWeapons, state.player.inventory)}
          hasFlag={(flag) => engineRef.current?.hasStoryFlag(flag) ?? false}
          level={progression?.level ?? 1}
          onBuy={(weapon) => {
            buyWeapon(weapon);
            engineRef.current?.reportPurchase("weapon");
            closeWeaponStore();
          }}
          ammo={storeAmmo}
          onBuyAmmo={(rounds, price) => {
            const engine = engineRef.current;
            if (!engine) return;
            const added = engine.addAmmo(rounds);
            if (added > 0) spendGold(price, `Bought ${added} pistol rounds for ${price} gold.`);
            setStoreAmmo(engine.getGunAmmo());
          }}
          onClose={closeWeaponStore}
        />
      )}
      {werkstatt && (
        <WerkstattPanel
          gold={state.player.gold}
          levels={werkstatt.levels}
          hasBudmobile={werkstatt.hasBudmobile}
          onUpgrade={(id, price) => {
            const engine = engineRef.current;
            if (!engine?.upgradeBudmobile(id)) return;
            const name = GARAGE_UPGRADES.find((u) => u.id === id)?.name ?? "Upgrade";
            spendGold(price, `${name} fitted to the Budmobile for ${price} gold.`);
            engine.grantPurchaseXp(price);
            setWerkstatt({ levels: engine.getGarage(), hasBudmobile: true });
          }}
          onCall={() => {
            setWerkstatt(null);
            void engineRef.current?.callBudmobile();
          }}
          onCallHorse={() => {
            setWerkstatt(null);
            void engineRef.current?.callHorse();
          }}
          onClose={() => setWerkstatt(null)}
        />
      )}
      {survivalOffer && (
        <SurvivalOffer
          choices={survivalOffer.choices}
          arena={survivalOffer.arena}
          onStart={(id) => {
            setSurvivalOffer(null);
            void engineRef.current?.startSurvival(id);
          }}
          onClose={() => setSurvivalOffer(null)}
        />
      )}
      {magicChoice && (
        <MagicChoice
          current={magicChoice.current}
          onChoose={(element) => {
            setMagicChoice(null);
            engineRef.current?.chooseMagic(element);
          }}
          onClose={() => setMagicChoice(null)}
        />
      )}
      {survivalSummary &&
        (survivalSummary.zombies ? (
          <AfterActionReport
            summary={survivalSummary}
            onClose={() => {
              setSurvivalSummary(null);
              if (matchEnded) onExitToMenu();
            }}
          />
        ) : (
          <SurvivalSummaryScreen summary={survivalSummary} onClose={() => setSurvivalSummary(null)} />
        ))}
      {workbenchOpen && <WorkbenchMenu engineRef={engineRef} onClose={() => setWorkbenchOpen(false)} />}
      {leafBenchOpen && <LeafBenchMenu engineRef={engineRef} inventory={state.player.inventory} onClose={() => setLeafBenchOpen(false)} />}
      {cauldronUpgradeOpen && <CauldronUpgrade engineRef={engineRef} onClose={() => setCauldronUpgradeOpen(false)} />}
      {cauldronChoose && (
        <MagicChoice
          current={cauldronChoose.current}
          cauldron={{ cost: cauldronChoose.cost }}
          onChoose={(element) => {
            setCauldronChoose(null);
            engineRef.current?.chooseRunMagic(element);
          }}
          onClose={() => setCauldronChoose(null)}
        />
      )}
      {showSmith && (
        <WaffenschmiedPanel
          gold={state.player.gold}
          owned={state.ownedWeapons}
          progression={progression}
          onUpgrade={(kind, price) => {
            const engine = engineRef.current;
            if (!engine?.upgradeWeapon(kind)) return;
            spendGold(price, `${WEAPON_DEFS[kind].name} worked up a level for ${price} gold.`);
          }}
          shieldLevel={engine.getShieldLevel()}
          onUpgradeShield={(price) => {
            if (!engineRef.current?.upgradeShield()) return;
            spendGold(price, `Your shield strengthened for ${price} gold — it holds more now.`);
          }}
          onClose={() => setShowSmith(false)}
        />
      )}
      {showFeatsHall && <HallOfFeatsPanel challenges={challenges} onClaim={atFeatsHall ? handleClaimChallenge : undefined} onClose={() => setShowFeatsHall(false)} />}
      {levelPop && !cutscene.active && <LevelUpPop key={levelPop.id} pop={levelPop} />}
      {weaponPop && !cutscene.active && <LevelUpPop key={weaponPop.id} pop={weaponPop} />}
      {lootReveal && !cutscene.active && !showFeatsHall && <LootReveal key={lootReveal.id} reveal={lootReveal} />}
      {unlocks.length > 0 && !cutscene.active && !lootReveal && !levelPop && <UnlockReveal key={unlocks[0] + unlocks.length} weapon={unlocks[0]} onDone={nextUnlock} />}
      {showShop && <ShopPanel player={state.player} onBuyStrain={handleBuyStrain} gramsThatFit={(id) => gramsThatFit(id, state.ownedWeapons, state.player.inventory)} onClose={closeDealer} />}

      {state.mode === "weaponWheel" && (
        <WeaponWheelOverlay
          equipped={state.equippedWeapon}
          owned={weaponsHere}
          onSelect={handleWeaponSelect}
          onUnequip={handleWeaponUnequip}
          onClose={closeWeaponWheel}
          weapons={progression?.weapons}
          runTiers={arsenal && !personaArsenal ? Object.fromEntries(arsenal.map((w) => [w.kind, w.tier])) : undefined}
        />
      )}
    </div>
  );
}
