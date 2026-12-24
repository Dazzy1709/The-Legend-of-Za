// src/content/vehicles/garage.ts
// The Werkstatt's upgrades for the Budmobile — what each does at each level and what it costs. Bought with gold at any Werkstatt;
// GameEngine keeps the levels (saved with the game) and tunes the Budmobile from them (see garageTuning).

export type GarageUpgradeId = "engine" | "lift" | "haze" | "afterburn";

export interface GarageUpgrade {
  id: GarageUpgradeId;
  name: string;
  /** What it does, in a line. */
  text: string;
  /** Price of each level, in order (its length is how many levels there are). */
  prices: number[];
  /** What a level gives, for the panel. */
  levelText: (level: number) => string;
}

export const GARAGE_UPGRADES: GarageUpgrade[] = [
  {
    id: "engine",
    name: "Haze-Oil Engine",
    text: "A bigger burner and a cleaner blend — faster through the air, cruising and boosting.",
    prices: [150, 320, 550, 850, 1250],
    levelText: (l) => `+${l * 10}% speed`,
  },
  {
    id: "lift",
    name: "Thermal Lift",
    text: "Wider vents and a lighter frame: climbs quicker and flies higher.",
    prices: [220, 480, 850],
    levelText: (l) => `+${l * 20}% climb · +${l * 30} m height`,
  },
  {
    id: "haze",
    name: "Healing Haze",
    text: "A slow-burning bowl in the cockpit. Mends your wounds while you ride.",
    prices: [400, 850, 1450],
    levelText: (l) => `${[0, 2, 4, 7][l]} health a second while riding`,
  },
  {
    id: "afterburn",
    name: "Afterburn",
    text: "Climb off with the rush still in you: a boost to attack and defense when you hop off.",
    prices: [350, 750, 1250],
    levelText: (l) => `+${l * 6} attack & defense for 45 s after hopping off`,
  },
];

export type GarageLevels = Record<GarageUpgradeId, number>;

export const NO_UPGRADES: GarageLevels = { engine: 0, lift: 0, haze: 0, afterburn: 0 };

/** How the Budmobile handles and what it gives with these upgrades. */
export function garageTuning(levels: GarageLevels) {
  return {
    speed: 1 + levels.engine * 0.1,
    climb: 1 + levels.lift * 0.2,
    altitude: levels.lift * 30,
    healPerSecond: [0, 2, 4, 7][levels.haze] ?? 0,
    afterburn: levels.afterburn > 0 ? { amount: levels.afterburn * 6, seconds: 45 } : null,
  };
}

export type GarageTuning = ReturnType<typeof garageTuning>;
