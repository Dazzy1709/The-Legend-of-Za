// src/state/useGameState.ts
// A single predictable reducer drives the whole game — cheap to re-render,
// easy to reason about, and easy to save/load (just serialize `state`).
// Movement and world placement now live in the Babylon layer; this reducer
// owns RPG state only: health/gold mirror, dialogue, inventory, quest flags.

import { useCallback, useMemo, useReducer } from "react";
import type { DialogueTree, GameMode, InventoryEntry, PlayerState, WeaponKind, WorldPosition } from "../types";
import { DIALOGUE_TREES } from "../content/dialogue/dialogueTrees";
import { STRAINS, STRAIN_PRICES } from "../content/items/strains";
import { MAX_GRAMS, bagHasRoom, clampInventory, gramsThatFit } from "../content/items/bag";
import { STARTING_WEAPONS, WEAPON_STORE } from "../content/items/weapons";
import type { UiStartState } from "../services/save/SaveSystem";
import { maxHealthForEndurance, statForLevel } from "../babylon/progression/Progression";

// ---------- Initial state ----------

const initialPlayer: PlayerState = {
  name: "Clipper Zaza",
  // Same starting value as the real-time health system — its own first
  // playerHealthChanged fires before React subscribes to the bridge, so
  // this has to already agree with it rather than wait for a sync.
  hp: maxHealthForEndurance(statForLevel(1, "endurance")),
  maxHp: maxHealthForEndurance(statForLevel(1, "endurance")),
  gold: 15,
  inventory: [
    { strainId: "ogKush", quantity: 3 },
    { strainId: "weddingCake", quantity: 2 },
  ],
  reputation: { cordozar: 20, "mary-jane": 10, opps: -10 },
  position: { x: 0, z: 0 },
};

export interface GameState {
  mode: GameMode;
  player: PlayerState;
  activeDialogue: { tree: DialogueTree; nodeId: string } | null;
  questFlags: string[];
  message: string | null; // transient toast, e.g. "You found 5 gold"
  equippedWeapon: WeaponKind | null;
  /** Weapons the player has — only these can be equipped. */
  ownedWeapons: WeaponKind[];
  /** The bag's order, weapons and buds alike (see content/items/bag). */
  bagOrder: string[];
}

const initialState: GameState = {
  mode: "explore",
  player: initialPlayer,
  activeDialogue: null,
  questFlags: [],
  message: null,
  equippedWeapon: null,
  ownedWeapons: STARTING_WEAPONS,
  bagOrder: [],
};

// ---------- Actions ----------

type Action =
  | { type: "TALK_TO_NPC"; npcId: string; treeId: string }
  | { type: "CHOOSE_DIALOGUE"; choiceId: string }
  | { type: "OPEN_INVENTORY" }
  | { type: "CLOSE_INVENTORY" }
  | { type: "USE_STRAIN"; strainId: string }
  | { type: "CLEAR_MESSAGE" }
  | { type: "SET_POSITION"; position: WorldPosition }
  | { type: "SHOW_MESSAGE"; text: string }
  | { type: "OPEN_WEAPON_WHEEL" }
  | { type: "CLOSE_WEAPON_WHEEL" }
  | { type: "EQUIP_WEAPON"; weapon: WeaponKind | null }
  | { type: "SYNC_PLAYER_HEALTH"; current: number; max: number }
  | { type: "ADD_GOLD"; amount: number }
  | { type: "BUY_STRAIN"; strainId: string }
  | { type: "GAIN_STRAIN"; strainId: string; grams: number }
  | { type: "BUY_WEAPON"; weapon: WeaponKind }
  | { type: "GRANT_WEAPON"; weapon: WeaponKind }
  | { type: "SPEND_GOLD"; amount: number; message: string }
  | { type: "SET_BAG_ORDER"; order: string[] }
  /** Out of the bag — dropped, or sold for `gold`. */
  | { type: "REMOVE_WEAPON"; weapon: WeaponKind; gold: number; message: string }
  | { type: "REMOVE_STRAIN"; strainId: string; grams: number; gold: number; message: string }
  /** The story's flashbacks: played as someone else (his name, his herbs) — or null: Clipper again, as a new game has him. */
  | { type: "PERSONA"; persona: { name: string; herbs: { strainId: string; quantity: number }[] } | null }
  | { type: "SET_INVENTORY"; inventory: { strainId: string; quantity: number }[] };

function reducer(state: GameState, action: Action): GameState {
  switch (action.type) {
    case "TALK_TO_NPC": {
      if (state.mode !== "explore") return state;
      const tree = DIALOGUE_TREES[action.treeId];
      if (!tree || tree.npcId !== action.npcId) return state;
      return {
        ...state,
        mode: "dialogue",
        activeDialogue: { tree, nodeId: tree.startNodeId },
      };
    }

    case "CHOOSE_DIALOGUE": {
      if (!state.activeDialogue) return state;
      const node = state.activeDialogue.tree.nodes[state.activeDialogue.nodeId];
      const choice = node.choices.find((c) => c.id === action.choiceId);
      if (!choice) return state;

      let player = state.player;
      if (choice.reputationDelta) {
        const { target, amount } = choice.reputationDelta;
        player = {
          ...player,
          reputation: {
            ...player.reputation,
            [target]: (player.reputation[target] ?? 0) + amount,
          },
        };
      }
      const questFlags = choice.questFlag ? Array.from(new Set([...state.questFlags, choice.questFlag])) : state.questFlags;

      if (!choice.nextNodeId) {
        return { ...state, mode: "explore", activeDialogue: null, player, questFlags };
      }
      return {
        ...state,
        player,
        questFlags,
        activeDialogue: { ...state.activeDialogue, nodeId: choice.nextNodeId },
      };
    }

    case "OPEN_INVENTORY":
      if (state.mode !== "explore") return state;
      return { ...state, mode: "inventory" };

    case "CLOSE_INVENTORY":
      if (state.mode !== "inventory") return state;
      return { ...state, mode: "explore" };

    case "OPEN_WEAPON_WHEEL":
      if (state.mode !== "explore") return state;
      return { ...state, mode: "weaponWheel" };

    case "CLOSE_WEAPON_WHEEL":
      if (state.mode !== "weaponWheel") return state;
      return { ...state, mode: "explore" };

    case "EQUIP_WEAPON":
      return { ...state, equippedWeapon: action.weapon, mode: "explore" };

    case "SYNC_PLAYER_HEALTH":
      // A one-way mirror from the real-time combat system's own health
      // tracking (PlayerController) into this reducer's player.hp/maxHp
      // — the same field HUD has always displayed, now actually kept
      // current instead of frozen at its initial value. Fired on every
      // playerHealthChanged bridge event (damage taken, and healing —
      // see USE_STRAIN below, which updates the real-time side and
      // lets its own resulting event flow back here rather than this
      // reducer guessing the new total itself).
      return { ...state, player: { ...state.player, hp: action.current, maxHp: action.max } };

    case "ADD_GOLD":
      return { ...state, player: { ...state.player, gold: state.player.gold + action.amount } };

    case "USE_STRAIN": {
      const entry = state.player.inventory.find((i: InventoryEntry) => i.strainId === action.strainId);
      const strain = STRAINS[action.strainId];
      if (!entry || entry.quantity <= 0 || !strain) return state;

      // The effect itself (healing, stat buffs) happens in the real-time
      // game — see App's handleUseHealingLeaf. Here the item is used up.
      const player = {
        ...state.player,
        inventory: state.player.inventory.map((i) => (i.strainId === action.strainId ? { ...i, quantity: i.quantity - 1 } : i)).filter((i) => i.quantity > 0),
      };
      return { ...state, player, message: `Used ${strain.name}.` };
    }

    case "BUY_STRAIN": {
      const strain = STRAINS[action.strainId];
      const price = STRAIN_PRICES[action.strainId];
      if (!strain || price === undefined || state.player.gold < price || gramsThatFit(action.strainId, state.ownedWeapons, state.player.inventory) <= 0) return state;
      const existing = state.player.inventory.find((i) => i.strainId === action.strainId);
      const inventory = existing
        ? state.player.inventory.map((i) => (i.strainId === action.strainId ? { ...i, quantity: i.quantity + 1 } : i))
        : [...state.player.inventory, { strainId: action.strainId, quantity: 1 }];
      return {
        ...state,
        player: { ...state.player, gold: state.player.gold - price, inventory },
        message: `Bought ${strain.name} for ${price} gold.`,
      };
    }

    case "GAIN_STRAIN": {
      // Picked up for free (a Survival Challenge's drop, or what he left on the ground).
      const strain = STRAINS[action.strainId];
      if (!strain) return state;
      const existing = state.player.inventory.find((i) => i.strainId === action.strainId);
      const inventory = existing
        ? state.player.inventory.map((i) => (i.strainId === action.strainId ? { ...i, quantity: Math.min(MAX_GRAMS, i.quantity + action.grams) } : i))
        : [...state.player.inventory, { strainId: action.strainId, quantity: Math.min(MAX_GRAMS, action.grams) }];
      return { ...state, player: { ...state.player, inventory }, message: `Picked up ${strain.name}.` };
    }

    case "SPEND_GOLD":
      if (action.amount <= 0 || state.player.gold < action.amount) return state;
      return { ...state, player: { ...state.player, gold: state.player.gold - action.amount }, message: action.message };

    case "BUY_WEAPON": {
      const item = WEAPON_STORE.find((w) => w.kind === action.weapon);
      if (!item || state.ownedWeapons.includes(item.kind) || state.player.gold < item.price || !bagHasRoom(state.ownedWeapons, state.player.inventory)) return state;
      return {
        ...state,
        ownedWeapons: [...state.ownedWeapons, item.kind],
        player: { ...state.player, gold: state.player.gold - item.price },
        message: item.price === 0 ? `Got the ${item.name} — free for a knight. It's in your bag.` : `Bought the ${item.name} for ${item.price} gold. It's in your bag.`,
      };
    }

    case "GRANT_WEAPON":
      // Out of a chest: the player has it now (its level is the engine's).
      if (state.ownedWeapons.includes(action.weapon)) return state;
      return { ...state, ownedWeapons: [...state.ownedWeapons, action.weapon] };

    case "SET_BAG_ORDER":
      return { ...state, bagOrder: action.order };

    case "REMOVE_WEAPON":
      return {
        ...state,
        ownedWeapons: state.ownedWeapons.filter((k) => k !== action.weapon),
        equippedWeapon: state.equippedWeapon === action.weapon ? null : state.equippedWeapon,
        player: { ...state.player, gold: state.player.gold + action.gold },
        message: action.message,
      };

    case "REMOVE_STRAIN":
      return {
        ...state,
        player: {
          ...state.player,
          gold: state.player.gold + action.gold,
          inventory: state.player.inventory.map((i) => (i.strainId === action.strainId ? { ...i, quantity: i.quantity - action.grams } : i)).filter((i) => i.quantity > 0),
        },
        message: action.message,
      };

    case "PERSONA":
      if (action.persona) return { ...state, player: { ...state.player, name: action.persona.name, inventory: clampInventory(action.persona.herbs).inventory } };
      // (Only coming out of a flashback — the flashbacks are a new game's opening: his bag as a new game gives it.)
      if (state.player.name === initialPlayer.name) return state;
      return { ...state, player: { ...state.player, name: initialPlayer.name, inventory: initialPlayer.inventory.map((i) => ({ ...i })) } };

    case "SET_INVENTORY":
      return { ...state, player: { ...state.player, inventory: clampInventory(action.inventory).inventory } };

    case "CLEAR_MESSAGE":
      return { ...state, message: null };

    case "SET_POSITION":
      return { ...state, player: { ...state.player, position: action.position } };

    case "SHOW_MESSAGE":
      return { ...state, message: action.text };

    default:
      return state;
  }
}

/** The starting state — a new game's, or a loaded save's (see services/save/SaveSystem). */
function startState(from?: UiStartState | null): GameState {
  if (!from) return initialState;
  return {
    ...initialState,
    equippedWeapon: from.equippedWeapon,
    ownedWeapons: from.ownedWeapons,
    bagOrder: from.bagOrder,
    questFlags: from.questFlags,
    player: {
      ...initialState.player,
      gold: from.gold,
      inventory: from.inventory,
      reputation: from.reputation,
    },
  };
}

export function useGameState(from?: UiStartState | null) {
  const [state, dispatch] = useReducer(reducer, from, startState);

  /** Opens `treeId` (see dialogueTreeFor) with `npcId`. */
  const talkToNpc = useCallback((npcId: string, treeId: string) => dispatch({ type: "TALK_TO_NPC", npcId, treeId }), []);
  const chooseDialogue = useCallback((choiceId: string) => dispatch({ type: "CHOOSE_DIALOGUE", choiceId }), []);
  const openInventory = useCallback(() => dispatch({ type: "OPEN_INVENTORY" }), []);
  const closeInventory = useCallback(() => dispatch({ type: "CLOSE_INVENTORY" }), []);
  const openWeaponWheel = useCallback(() => dispatch({ type: "OPEN_WEAPON_WHEEL" }), []);
  const closeWeaponWheel = useCallback(() => dispatch({ type: "CLOSE_WEAPON_WHEEL" }), []);
  const equipWeapon = useCallback((weapon: WeaponKind | null) => dispatch({ type: "EQUIP_WEAPON", weapon }), []);
  // Not named useStrain — a "use" prefix makes React's hooks lint rules
  // and the React Compiler treat this plain callback as a hook.
  const consumeStrain = useCallback((strainId: string) => dispatch({ type: "USE_STRAIN", strainId }), []);
  const clearMessage = useCallback(() => dispatch({ type: "CLEAR_MESSAGE" }), []);
  const setPosition = useCallback((position: WorldPosition) => dispatch({ type: "SET_POSITION", position }), []);
  const showMessage = useCallback((text: string) => dispatch({ type: "SHOW_MESSAGE", text }), []);
  const syncPlayerHealth = useCallback((current: number, max: number) => dispatch({ type: "SYNC_PLAYER_HEALTH", current, max }), []);
  const addGold = useCallback((amount: number) => dispatch({ type: "ADD_GOLD", amount }), []);
  const buyStrain = useCallback((strainId: string) => dispatch({ type: "BUY_STRAIN", strainId }), []);
  const gainStrain = useCallback((strainId: string, grams = 1) => dispatch({ type: "GAIN_STRAIN", strainId, grams }), []);
  const buyWeapon = useCallback((weapon: WeaponKind) => dispatch({ type: "BUY_WEAPON", weapon }), []);
  const grantWeapon = useCallback((weapon: WeaponKind) => dispatch({ type: "GRANT_WEAPON", weapon }), []);
  /** Pays for something the engine hands over (e.g. ammo) — callers check the gold first. */
  const spendGold = useCallback((amount: number, message: string) => dispatch({ type: "SPEND_GOLD", amount, message }), []);
  const setBagOrder = useCallback((order: string[]) => dispatch({ type: "SET_BAG_ORDER", order }), []);
  const removeWeapon = useCallback((weapon: WeaponKind, gold: number, message: string) => dispatch({ type: "REMOVE_WEAPON", weapon, gold, message }), []);
  const removeStrain = useCallback((strainId: string, grams: number, gold: number, message: string) => dispatch({ type: "REMOVE_STRAIN", strainId, grams, gold, message }), []);
  const setPersona = useCallback((persona: { name: string; herbs: { strainId: string; quantity: number }[] } | null) => dispatch({ type: "PERSONA", persona }), []);
  /** His bag's herbs replaced (a Zombies run's empty one, and his own back after). */
  const setInventory = useCallback((inventory: { strainId: string; quantity: number }[]) => dispatch({ type: "SET_INVENTORY", inventory }), []);

  return useMemo(
    () => ({
      state,
      talkToNpc,
      chooseDialogue,
      openInventory,
      closeInventory,
      consumeStrain,
      clearMessage,
      setPosition,
      showMessage,
      openWeaponWheel,
      closeWeaponWheel,
      equipWeapon,
      syncPlayerHealth,
      addGold,
      buyStrain,
      gainStrain,
      buyWeapon,
      grantWeapon,
      spendGold,
      setBagOrder,
      removeWeapon,
      removeStrain,
      setPersona,
      setInventory,
    }),
    [
      state,
      talkToNpc,
      chooseDialogue,
      openInventory,
      closeInventory,
      consumeStrain,
      clearMessage,
      setPosition,
      showMessage,
      openWeaponWheel,
      closeWeaponWheel,
      equipWeapon,
      syncPlayerHealth,
      addGold,
      buyStrain,
      gainStrain,
      buyWeapon,
      grantWeapon,
      spendGold,
      setBagOrder,
      removeWeapon,
      removeStrain,
      setPersona,
      setInventory,
    ],
  );
}
