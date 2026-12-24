// src/babylon/progression/Progression.ts
// The leveling system: character levels (1-100), weapon levels (1-100),
// the four base stats, XP, and temporary stat buffs. The math is plain
// functions shared by the player and every enemy; ProgressionSystem holds
// the player's own state and tells React about changes over the bridge.

import type { StatName, WeaponKind } from "../../types";
import { EventBridge } from "../core/EventBridge";
import { MAX_WEAPON_LEVEL, WEAPON_KILL_MILESTONES, WEAPON_ORDER, weaponDamageAt, weaponLevelCap } from "../../content/items/weaponCatalog";

export { MAX_WEAPON_LEVEL };
export const MAX_CHARACTER_LEVEL = 100;
export const STAT_NAMES: StatName[] = ["strength", "endurance", "cardio", "defense"];

/** How many levels above the player an enemy is — each one rolls a value in this range. */
/** Every wild enemy's level against the player's: always 1 or 2 below (never under level 1). The story's own fights have fixed levels. */
export const ENEMY_LEVEL_ABOVE = { min: -2, max: -1 };

// ---------- Stats ----------

export type Stats = Record<StatName, number>;

/**
 * Each stat at level 1 and at level 100, rising evenly in between — and
 * not all alike: agility (cardio) grows the most, attack (strength) and
 * health (endurance) well, defense the least. Enemies of a level have the
 * same stats as the player at it.
 */
export const STAT_GROWTH: Record<StatName, { from: number; to: number }> = {
  strength: { from: 15, to: 115 },
  endurance: { from: 15, to: 110 },
  cardio: { from: 15, to: 140 },
  defense: { from: 12, to: 70 },
};

/** What the player calls each stat. */
export const STAT_LABELS: Record<StatName, string> = { strength: "Attack", endurance: "Health", cardio: "Agility", defense: "Defense" };

export function statForLevel(level: number, stat: StatName = "strength"): number {
  const clamped = Math.max(1, Math.min(MAX_CHARACTER_LEVEL, level));
  const { from, to } = STAT_GROWTH[stat];
  return Math.round(from + ((clamped - 1) * (to - from)) / (MAX_CHARACTER_LEVEL - 1));
}

export function statsForLevel(level: number): Stats {
  return { strength: statForLevel(level, "strength"), endurance: statForLevel(level, "endurance"), cardio: statForLevel(level, "cardio"), defense: statForLevel(level, "defense") };
}

/** Endurance -> max health: 144 at level 1, 950 at level 100 (was ×8: +20%). */
export function maxHealthForEndurance(endurance: number): number {
  return Math.round(endurance * 9.6);
}

/** Cardio -> how many seconds of sprinting a full stamina bar holds: ~8s at level 1, ~21s at level 100. */
export function sprintSecondsForCardio(cardio: number): number {
  // About two minutes at the start (cardio 15), growing with every level (~4.5 min by level 19).
  return (90 + cardio * 2) * 0.8; // (a fifth less than at first: ~1.6 min at the start)
}

/** Cardio (shown as Agility) -> how much faster than the base pace he runs: none at the start (15), a quarter at level 100 (140), a little more on a strain's boost. */
export function runSpeedForCardio(cardio: number): number {
  return 1 + Math.min(1.4, Math.max(0, (cardio - 15) / 125)) * 0.25;
}

/** From this level on, sprinting never tires. */
export const UNLIMITED_SPRINT_LEVEL = 20;

// ---------- XP ----------

import { XP_CAP_LEVEL, xpToNextLevel } from "../../../shared/progression";
export { XP_CAP_LEVEL, xpToNextLevel };

/** XP a weapon needs to go from `level` to the next (it gets the same XP as its kills): slower than the character's. */
export function weaponXpToNext(level: number): number {
  return Math.round(50 + 16 * Math.pow(Math.min(Math.max(1, level), XP_CAP_LEVEL), 1.5)); // (about 2.5× quicker than the player's own)
}

/** XP for killing an enemy of the given level — by far the biggest XP source. */
export function killXp(enemyLevel: number): number {
  return 20 + 8 * enemyLevel;
}

/** XP for a shop purchase: half the price. */
export function purchaseXp(price: number): number {
  return Math.max(1, Math.round(price / 2));
}

/** XP for finishing a conversation — deliberately tiny. */
export const INTERACTION_XP = 5;
/** Seconds before talking to the same person again gives XP again. */
const INTERACTION_XP_COOLDOWN = 120;

// ---------- Weapons & damage ----------

/** A weapon's own base damage at a level — each weapon's range is in content/items/weaponCatalog. */
export function weaponDamageForLevel(kind: WeaponKind, level: number): number {
  return weaponDamageAt(kind, level);
}

/**
 * Damage after the target's defense. Defense works like armor in League of
 * Legends: it never blocks a hit outright, it scales it down —
 * 100 / (100 + defense), so 15 defense takes ~13% off, 99 takes ~50% off.
 */
export function mitigateDamage(raw: number, defense: number): number {
  return Math.max(1, Math.round((raw * 100) / (100 + Math.max(0, defense))));
}

// ---------- Player progression ----------

export interface StatBuff {
  stat: StatName;
  amount: number;
  /** Seconds left. */
  remaining: number;
  /** For the HUD — the item that granted it. */
  source: string;
}

export interface WeaponProgress {
  level: number;
  xp: number;
  xpToNext: number;
  damage: number;
  /** Kills with it (its challenges count these). */
  kills: number;
  /** As far as it can be levelled now (by the character's level — see weaponLevelCap). */
  cap: number;
}

export interface ProgressionSnapshot {
  level: number;
  xp: number;
  /** XP needed for the next level (0 at max level). */
  xpToNext: number;
  baseStats: Stats;
  /** Base stats plus active buffs — what's actually used. */
  stats: Stats;
  buffs: StatBuff[];
  weapons: Record<WeaponKind, WeaponProgress>;
}

export interface LevelUpEvent {
  level: number;
  changes: { stat: StatName; from: number; to: number }[];
  maxHealthFrom: number;
  maxHealthTo: number;
}

export interface WeaponLevelUpEvent {
  weapon: WeaponKind;
  level: number;
  damageFrom: number;
  damageTo: number;
}

const WEAPON_KINDS: WeaponKind[] = WEAPON_ORDER;

export class ProgressionSystem {
  private level = 1;
  private xp = 0;
  // (Every weapon starts at level 1 — the special ones too: their power wakes later, see weaponAbilityAt.)
  private weapons = new Map<WeaponKind, { level: number; xp: number; kills: number }>(WEAPON_KINDS.map((k) => [k, { level: 1, xp: 0, kills: 0 }]));
  private buffs: StatBuff[] = [];
  private lastInteractionXp = new Map<string, number>();
  private elapsed = 0;

  constructor(private bridge: EventBridge) {}

  getLevel(): number {
    return this.personaLevel ?? this.level;
  }

  getBaseStats(): Stats {
    return statsForLevel(this.getLevel());
  }

  /**
   * The story's flashbacks (its first chapters): he's played as someone else — King Zaza, then his son — at their own level and with
   * their own weapons at theirs. Nothing of his own is touched meanwhile, and nothing's learned (no XP). Null: himself again.
   */
  setPersona(persona: { level: number; weapons: Map<WeaponKind, number> } | null) {
    this.personaLevel = persona?.level ?? null;
    this.runLevels = persona ? persona.weapons : null;
    this.emitChanged();
  }
  private personaLevel: number | null = null;

  /** Whether he's being played as someone else now (see setPersona). */
  get inPersona(): boolean {
    return this.personaLevel !== null;
  }

  /** Base stats plus every active buff. */
  getStats(): Stats {
    const stats = this.getBaseStats();
    for (const b of this.buffs) stats[b.stat] += b.amount;
    return stats;
  }

  getMaxHealth(): number {
    return maxHealthForEndurance(this.getStats().endurance);
  }

  getSprintSeconds(): number {
    return sprintSecondsForCardio(this.getStats().cardio);
  }

  /** How much faster than the base pace he runs, by his Agility (see runSpeedForCardio). */
  getRunSpeedFactor(): number {
    return runSpeedForCardio(this.getStats().cardio);
  }

  /** Level 20 and up: sprint without end. */
  hasUnlimitedSprint(): boolean {
    return this.level >= UNLIMITED_SPRINT_LEVEL;
  }

  getWeaponLevel(kind: WeaponKind): number {
    return this.runLevels?.get(kind) ?? this.weapons.get(kind)?.level ?? 1;
  }

  /**
   * A Zombies run's weapons (shared/zombies): no levels there, only tiers — each fights at its tier's level while the run's on (null:
   * it's over, his own levels again). Nothing of his own is touched, and his weapons learn nothing meanwhile.
   */
  setRunWeaponLevels(levels: Map<WeaponKind, number> | null) {
    this.runLevels = levels;
    this.emitChanged();
  }
  private runLevels: Map<WeaponKind, number> | null = null;

  /** A Zombies run's on (his weapons' own levels and XP are left alone). */
  get inRun(): boolean {
    return this.runLevels !== null;
  }

  getWeaponDamage(kind: WeaponKind): number {
    return weaponDamageForLevel(kind, this.getWeaponLevel(kind));
  }

  /** XP for a weapon alone (a Survival run's kills: the character's XP there is paid at the end, the weapon's as it's earned). */
  grantWeaponXp(kind: WeaponKind, amount: number) {
    if (amount <= 0 || this.runLevels) return;
    this.addWeaponXp(kind, Math.max(1, Math.round(amount))); // (whole XP: a kill's share comes in fractions)
    this.emitChanged();
  }

  /** Adds XP to the character — and, if given, the same amount to that weapon. */
  grantXp(amount: number, weapon?: WeaponKind | null) {
    if (amount <= 0 || this.personaLevel !== null) return;
    this.bridge.emit("xpGained", amount);
    this.addCharacterXp(amount);
    if (weapon && !this.runLevels) this.addWeaponXp(weapon, amount);
    this.emitChanged();
  }

  /** As far as weapons can be levelled now (see weaponLevelCap). */
  getWeaponCap(): number {
    return weaponLevelCap(this.getLevel());
  }

  /** The Waffenschmied: one level more for `kind`, if the character's level allows it (the gold's paid by the caller). */
  upgradeWeapon(kind: WeaponKind): boolean {
    const w = this.weapons.get(kind);
    if (!w || w.level >= Math.min(MAX_WEAPON_LEVEL, this.getWeaponCap())) return false;
    const damageFrom = weaponDamageForLevel(kind, w.level);
    w.level += 1;
    w.xp = Math.min(w.xp, weaponXpToNext(w.level) - 1);
    this.bridge.emit("weaponLevelUp", { weapon: kind, level: w.level, damageFrom, damageTo: weaponDamageForLevel(kind, w.level) });
    this.emitChanged();
    return true;
  }

  /** A kill with `kind`: counted, and a challenge mark reached is worth a whole level of it. */
  recordKill(kind: WeaponKind) {
    if (this.runLevels) return;
    const w = this.weapons.get(kind);
    if (!w) return;
    w.kills += 1;
    if (!WEAPON_KILL_MILESTONES.includes(w.kills)) return;
    this.bridge.emit("weaponChallenge", { weapon: kind, kills: w.kills });
    if (w.level < MAX_WEAPON_LEVEL) this.addWeaponXp(kind, weaponXpToNext(w.level) - w.xp);
    this.emitChanged();
  }

  /** A weapon he's parted with (sold, or left behind for good): should he ever get another, it starts over. */
  resetWeapon(kind: WeaponKind) {
    const w = this.weapons.get(kind);
    if (!w) return;
    w.level = 1;
    w.xp = 0;
    w.kills = 0;
    this.emitChanged();
  }

  /** Sets a weapon straight to a level (a better one found in a chest). Never lowers it. */
  raiseWeaponLevel(kind: WeaponKind, level: number) {
    const w = this.weapons.get(kind);
    const to = Math.max(1, Math.min(MAX_WEAPON_LEVEL, this.getWeaponCap(), Math.floor(level)));
    if (!w || to <= w.level) return;
    w.level = to;
    w.xp = 0;
    this.emitChanged();
  }

  /** Small XP for finishing a conversation — once per person per cooldown, so it can't be farmed. */
  grantInteractionXp(npcId: string) {
    const last = this.lastInteractionXp.get(npcId);
    if (last !== undefined && this.elapsed - last < INTERACTION_XP_COOLDOWN) return;
    this.lastInteractionXp.set(npcId, this.elapsed);
    this.grantXp(INTERACTION_XP);
  }

  /** A temporary stat boost (from an item). The same item again refreshes its timer rather than stacking. */
  addBuff(stat: StatName, amount: number, seconds: number, source: string) {
    this.buffs = this.buffs.filter((b) => !(b.stat === stat && b.source === source));
    this.buffs.push({ stat, amount, remaining: seconds, source });
    this.emitChanged();
  }

  /** Call once per frame — counts buffs down. */
  update(dt: number) {
    this.elapsed += dt;
    if (this.buffs.length === 0) return;
    let expired = false;
    for (const b of this.buffs) {
      b.remaining -= dt;
      if (b.remaining <= 0) expired = true;
    }
    if (expired) {
      this.buffs = this.buffs.filter((b) => b.remaining > 0);
      this.emitChanged();
    }
  }

  getBuffs(): readonly StatBuff[] {
    return this.buffs;
  }

  /** What a save keeps: level, XP and each weapon's level and XP (buffs are temporary and aren't saved). */
  exportState(): { level: number; xp: number; weapons: Partial<Record<WeaponKind, { level: number; xp: number; kills?: number }>> } {
    const real = { level: this.level, xp: this.xp, weapons: this.weapons };
    const weapons: Partial<Record<WeaponKind, { level: number; xp: number; kills?: number }>> = {};
    for (const [kind, w] of real.weapons) weapons[kind] = { level: w.level, xp: w.xp, kills: w.kills };
    return { level: real.level, xp: real.xp, weapons };
  }

  /** Restores a saved state (see exportState). */
  importState(state: { level: number; xp: number; weapons: Partial<Record<WeaponKind, { level: number; xp: number; kills?: number }>> }) {
    this.level = Math.max(1, Math.min(MAX_CHARACTER_LEVEL, Math.floor(state.level) || 1));
    this.xp = Math.max(0, state.xp || 0);
    for (const kind of WEAPON_KINDS) {
      const saved = state.weapons[kind];
      if (saved)
        this.weapons.set(kind, { level: Math.max(1, Math.min(MAX_WEAPON_LEVEL, Math.floor(saved.level) || 1)), xp: Math.max(0, saved.xp || 0), kills: Math.max(0, Math.floor(saved.kills ?? 0)) });
    }
    this.emitChanged();
  }

  getSnapshot(): ProgressionSnapshot {
    const weapons = {} as Record<WeaponKind, WeaponProgress>;
    for (const kind of WEAPON_KINDS) {
      const w = this.weapons.get(kind)!;
      // (A Zombies run: its weapons at their tiers' levels — his own levels never come into it.)
      const run = this.runLevels?.get(kind);
      if (run !== undefined) {
        weapons[kind] = { level: run, xp: 0, xpToNext: 0, damage: weaponDamageForLevel(kind, run), kills: w.kills, cap: this.getWeaponCap() };
        continue;
      }
      weapons[kind] = {
        level: w.level,
        xp: Math.floor(w.xp), // (a save from before weapon XP was whole may still hold a fraction)
        xpToNext: w.level >= MAX_WEAPON_LEVEL ? 0 : weaponXpToNext(w.level),
        damage: weaponDamageForLevel(kind, w.level),
        kills: w.kills,
        cap: this.getWeaponCap(),
      };
    }
    if (this.personaLevel !== null) return { level: this.personaLevel, xp: 0, xpToNext: 0, baseStats: this.getBaseStats(), stats: this.getStats(), buffs: this.buffs.map((b) => ({ ...b })), weapons };
    return {
      level: this.level,
      xp: this.xp,
      xpToNext: this.level >= MAX_CHARACTER_LEVEL ? 0 : xpToNextLevel(this.level),
      baseStats: this.getBaseStats(),
      stats: this.getStats(),
      buffs: this.buffs.map((b) => ({ ...b })),
      weapons,
    };
  }

  private addCharacterXp(amount: number) {
    if (this.level >= MAX_CHARACTER_LEVEL) return;
    this.xp += amount;
    // "Reach the XP limit for this level and then surpass it": every full
    // bar is one level, and whatever's left over carries into the next.
    while (this.level < MAX_CHARACTER_LEVEL && this.xp >= xpToNextLevel(this.level)) {
      this.xp -= xpToNextLevel(this.level);
      const before = statsForLevel(this.level);
      const maxHealthFrom = maxHealthForEndurance(before.endurance);
      this.level += 1;
      const after = statsForLevel(this.level);
      const event: LevelUpEvent = {
        level: this.level,
        changes: STAT_NAMES.map((stat) => ({ stat, from: before[stat], to: after[stat] })),
        maxHealthFrom,
        maxHealthTo: maxHealthForEndurance(after.endurance),
      };
      this.bridge.emit("levelUp", event);
    }
    if (this.level >= MAX_CHARACTER_LEVEL) this.xp = 0;
  }

  private addWeaponXp(kind: WeaponKind, amount: number) {
    const w = this.weapons.get(kind);
    if (!w || w.level >= MAX_WEAPON_LEVEL) return;
    // No further than the character's level allows: at the cap, it fills to just short of the next level and waits.
    const cap = Math.min(MAX_WEAPON_LEVEL, this.getWeaponCap());
    w.xp += amount;
    if (w.level >= cap) {
      w.xp = Math.min(w.xp, weaponXpToNext(w.level) - 1);
      return;
    }
    while (w.level < cap && w.xp >= weaponXpToNext(w.level)) {
      w.xp -= weaponXpToNext(w.level);
      const damageFrom = weaponDamageForLevel(kind, w.level);
      w.level += 1;
      this.bridge.emit("weaponLevelUp", { weapon: kind, level: w.level, damageFrom, damageTo: weaponDamageForLevel(kind, w.level) });
    }
    if (w.level >= MAX_WEAPON_LEVEL) w.xp = 0;
    else if (w.level >= cap) w.xp = Math.min(w.xp, weaponXpToNext(w.level) - 1);
  }

  private emitChanged() {
    this.bridge.emit("progressionChanged", this.getSnapshot());
  }
}
