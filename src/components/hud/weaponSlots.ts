// src/components/hud/weaponSlots.ts
// The weapons in dock order, with their name and hotkey — shared by the HUD dock, the weapon wheel and the touch weapon button.
import type { WeaponKind } from "../../types";
import { WEAPON_DEFS, WEAPON_ORDER } from "../../content/items/weaponCatalog";

export interface WeaponSlot {
  kind: WeaponKind;
  label: string;
  key: string;
}

/** Every weapon in dock order (no keys: those go by what's owned — see ownedSlots). */
export const WEAPON_SLOTS: WeaponSlot[] = WEAPON_ORDER.map((kind) => ({ kind, label: WEAPON_DEFS[kind].name, key: "" }));

/** The weapons owned, in the player's own order (the keys 1 to 7 go by the bag now: see Hotbar). */
export function ownedSlots(owned: WeaponKind[]): WeaponSlot[] {
  return owned.filter((kind) => WEAPON_DEFS[kind]).map((kind) => ({ kind, label: WEAPON_DEFS[kind].name, key: "" }));
}

/**
 * The wheel's order: by kind of weapon — the staffs, then the quick blades (a sword's pace or quicker), then the slow ones (the
 * heavy and the hard-hitting), then the gun — each kind in the player's own order (keys stay with their weapons).
 */
export function wheelSlots(owned: WeaponKind[]): WeaponSlot[] {
  const group = (kind: WeaponKind) => {
    const def = WEAPON_DEFS[kind];
    if (def.staff) return 0;
    if (def.type === "ranged") return 3;
    return def.heavy || def.speed < 1 ? 2 : 1;
  };
  return ownedSlots(owned)
    .map((slot, i) => ({ slot, i }))
    .sort((a, b) => group(a.slot.kind) - group(b.slot.kind) || a.i - b.i)
    .map(({ slot }) => slot);
}
