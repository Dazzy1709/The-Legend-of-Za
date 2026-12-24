// src/services/save/SaveSystem.ts
// Builds a save from the two halves of the game's state — the engine's
// (position, levels, story, vehicles, clock, stats) and the UI's (gold,
// items, equipped weapon, reputation) — and splits a save back into the
// UI's starting state. The save's shape is shared/save.ts.

import { SAVE_VERSION, type SaveGame } from "../../../shared/save";
import type { EngineState } from "../../babylon/core/GameEngine";
import type { GameState } from "../../state/useGameState";
import { clampInventory, strainSellPrice } from "../../content/items/bag";

const REMOVED_WEAPONS: string[] = ["xBlade", "gun", "katana"];

export function buildSave(engine: EngineState, ui: GameState): SaveGame {
  return {
    version: SAVE_VERSION,
    savedAt: new Date().toISOString(),
    player: { ...engine.player, gold: ui.player.gold, equippedWeapon: ui.equippedWeapon, ownedWeapons: [...ui.ownedWeapons], bagOrder: [...ui.bagOrder] },
    progression: engine.progression,
    inventory: ui.player.inventory.map((i) => ({ itemId: i.strainId, quantity: i.quantity })),
    story: {
      ...engine.story,
      // Flags set by conversations live in the UI state; mission flags in the engine — saved together.
      flags: [...new Set([...engine.story.flags, ...ui.questFlags])],
      reputation: { ...ui.player.reputation },
    },
    vehicles: engine.vehicles,
    world: engine.world,
    stats: engine.stats,
    loot: engine.loot,
    challenges: engine.challenges,
    // (These three were left out once — the Budmobile's upgrades, the Survival records and his magic were lost on every reload.)
    garage: engine.garage,
    shield: engine.shield,
    survival: engine.survival,
    magic: engine.magic,
  };
}

/** The parts of a save the UI state starts from. */
export interface UiStartState {
  gold: number;
  equippedWeapon: GameState["equippedWeapon"];
  ownedWeapons: GameState["ownedWeapons"];
  bagOrder: string[];
  inventory: { strainId: string; quantity: number }[];
  reputation: Record<string, number>;
  questFlags: string[];
}

export function uiStateFromSave(save: SaveGame): UiStartState {
  // A save from before the bag's limit: what's over 10 g of a strain goes for what Customer Support would have paid. (Its weapons and
  // strains all stay, even over the ten slots — nothing new fits till he's under.)
  const { inventory, over } = clampInventory(save.inventory.map((i) => ({ strainId: i.itemId, quantity: i.quantity })));
  const refund = over.reduce((sum, i) => sum + i.quantity * strainSellPrice(i.strainId), 0);
  return {
    gold: save.player.gold + refund,
    // (The Skunk X-Blade, the Blunderbud and the Kief Katana are gone from the game: a save that had them simply doesn't any more.)
    equippedWeapon: save.player.equippedWeapon && REMOVED_WEAPONS.includes(save.player.equippedWeapon) ? null : save.player.equippedWeapon,
    ownedWeapons: save.player.ownedWeapons.filter((k) => !REMOVED_WEAPONS.includes(k)),
    bagOrder: save.player.bagOrder ?? [],
    inventory,
    reputation: save.story.reputation,
    questFlags: save.story.flags,
  };
}
