// src/content/items/effectBadge.ts
// What each strain does, as one of a few badges (drawn by components/shared/ItemIcon, named in the Satchel): read straight from its
// effect, so a new strain gets the right one by itself.

import { STRAINS } from "./strains";

export type EffectBadge = "heal" | "regen" | "attack" | "defense" | "agility" | "shield" | "magic" | "stamina" | "boost" | "cleanse";

/** What a strain does, as its badge. */
export function effectBadge(strainId: string): EffectBadge {
  const e = STRAINS[strainId]?.effect;
  if (!e) return "heal";
  if (e.kind === "heal") return "heal";
  if (e.kind === "regen") return "regen";
  if (e.kind === "shield") return "shield";
  if (e.kind === "magic") return "magic";
  if (e.kind === "stamina") return "stamina";
  if (e.kind === "boost") return "boost";
  if (e.kind === "cleanse") return "cleanse";
  return e.stat === "strength" ? "attack" : e.stat === "defense" ? "defense" : "agility";
}

/** The badge's colour and name (for a legend or a label). */
export const BADGE_INFO: Record<EffectBadge, { color: string; label: string }> = {
  heal: { color: "#dc2626", label: "Heal" },
  regen: { color: "#db2777", label: "Heal over time" },
  attack: { color: "#ea580c", label: "Attack" },
  defense: { color: "#475569", label: "Defense" },
  agility: { color: "#ca8a04", label: "Agility" },
  shield: { color: "#0284c7", label: "Shield" },
  magic: { color: "#7c3aed", label: "Magic" },
  stamina: { color: "#d97706", label: "Stamina" },
  boost: { color: "#ea580c", label: "Boost (all stats)" },
  cleanse: { color: "#0d9488", label: "Cure" },
};
