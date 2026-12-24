// src/babylon/progression/ChallengeTracker.ts
// Counts what the challenges ask for (content/challenges) — kills, metres
// walked and ridden, gold, XP, chests, conversations, purchases — for the
// current day and the current week, and hands out a challenge's chest when
// it's claimed at a Stoners Hall. A new day (or week) starts its counts
// from zero; what was done and claimed is kept in the save.

import type { SavedChallengePeriod, SaveGame } from "../../../shared/save";
import type { EventBridge } from "../core/EventBridge";
import { challengesFor, challengeTitle, dailyPeriod, weeklyPeriod, type ChallengeMetric, type ChallengePeriod } from "../../content/challenges/challenges";
import type { ChestRarity } from "../../content/loot/loot";
import { WEAPON_DEFS } from "../../content/items/weaponCatalog";

export interface ChallengeStatus {
  id: string;
  period: ChallengePeriod;
  title: string;
  progress: number;
  target: number;
  reward: ChestRarity;
  complete: boolean;
  claimed: boolean;
  /** When it ends (ms since 1970) — the period's reset. */
  endsAt: number;
}

export interface ChallengesSnapshot {
  daily: ChallengeStatus[];
  weekly: ChallengeStatus[];
  dailyEndsAt: number;
  weeklyEndsAt: number;
}

/** A walk/ride step longer than this in one frame is a teleport (respawn, load), not travel. */
const MAX_STEP = 25;

export class ChallengeTracker {
  private periods: Record<ChallengePeriod, SavedChallengePeriod> = {
    daily: { key: dailyPeriod().key, counts: {}, claimed: [] },
    weekly: { key: weeklyPeriod().key, counts: {}, claimed: [] },
  };
  private last: { x: number; z: number } | null = null;
  /** Metres not yet added to the counts (whole metres are added, so the board isn't refreshed every frame). */
  private pending = { walk: 0, ride: 0 };
  private checkTimer = 0;
  private dirty = false;

  constructor(private bridge: EventBridge) {
    bridge.on("enemyDied", ({ killedByPlayer, weapon }) => {
      if (!killedByPlayer) return;
      this.add("kills", 1);
      if (weapon && WEAPON_DEFS[weapon].type === "melee") this.add("meleeKills", 1);
      if (weapon === "gun") this.add("gunKills", 1);
    });
    bridge.on("goldChanged", (amount) => amount > 0 && this.add("gold", amount));
    bridge.on("xpGained", (amount) => this.add("xp", amount));
    bridge.on("dialogueEnded", () => this.add("talks", 1));
  }

  /** A chest from the wild opened, or a purchase made. */
  count(metric: "chests" | "purchases") {
    this.add(metric, 1);
  }

  /** Call once per frame with where the player is and whether they're riding (the Budmobile) — or on ground that counts for nothing (a horse). */
  update(dt: number, x: number, z: number, riding: boolean, uncounted = false) {
    if (this.last) {
      const step = Math.hypot(x - this.last.x, z - this.last.z);
      if (step < MAX_STEP && !uncounted) this.pending[riding ? "ride" : "walk"] += step;
    }
    this.last = { x, z };
    for (const metric of ["walk", "ride"] as const) {
      if (this.pending[metric] >= 1) {
        const whole = Math.floor(this.pending[metric]);
        this.pending[metric] -= whole;
        this.add(metric, whole, false);
      }
    }
    // Once a second: a new day or week, and the board's refresh.
    this.checkTimer -= dt;
    if (this.checkTimer > 0) return;
    this.checkTimer = 1;
    this.rollOver();
    if (this.dirty) {
      this.dirty = false;
      this.bridge.emit("challengesChanged", this.getSnapshot());
    }
  }

  /** The player's position jumped (respawn, a load) — that isn't travel. */
  resetTravel() {
    this.last = null;
  }

  getSnapshot(): ChallengesSnapshot {
    this.rollOver();
    const status = (period: ChallengePeriod, endsAt: number): ChallengeStatus[] =>
      challengesFor(period, this.periods[period].key).map((def) => {
        const progress = Math.min(def.target, Math.floor(this.periods[period].counts[def.metric] ?? 0));
        return {
          id: `${this.periods[period].key}:${def.id}`,
          period,
          title: challengeTitle(def),
          progress,
          target: def.target,
          reward: def.reward,
          complete: progress >= def.target,
          claimed: this.periods[period].claimed.includes(def.id),
          endsAt,
        };
      });
    const day = dailyPeriod();
    const week = weeklyPeriod();
    return { daily: status("daily", day.endsAt), weekly: status("weekly", week.endsAt), dailyEndsAt: day.endsAt, weeklyEndsAt: week.endsAt };
  }

  /** Claims a finished challenge: returns its chest's rarity, or null if it can't be claimed (not done, done already, or gone). */
  claim(id: string): ChestRarity | null {
    this.rollOver();
    const [key, defId] = id.split(":");
    const period = (["daily", "weekly"] as const).find((p) => this.periods[p].key === key);
    if (!period) return null;
    const state = this.periods[period];
    const def = challengesFor(period, key).find((d) => d.id === defId);
    if (!def || state.claimed.includes(def.id) || (state.counts[def.metric] ?? 0) < def.target) return null;
    state.claimed.push(def.id);
    this.bridge.emit("challengesChanged", this.getSnapshot());
    this.bridge.emit("requestSave", { reason: "challenge" });
    return def.reward;
  }

  exportState(): NonNullable<SaveGame["challenges"]> {
    const copy = (p: SavedChallengePeriod): SavedChallengePeriod => ({ key: p.key, counts: { ...p.counts }, claimed: [...p.claimed] });
    return { daily: copy(this.periods.daily), weekly: copy(this.periods.weekly) };
  }

  importState(saved: SaveGame["challenges"]) {
    if (!saved) return;
    for (const period of ["daily", "weekly"] as const) {
      const p = saved[period];
      if (p && typeof p.key === "string") this.periods[period] = { key: p.key, counts: { ...(p.counts ?? {}) }, claimed: [...(p.claimed ?? [])] };
    }
    this.rollOver();
    this.dirty = true;
  }

  private add(metric: ChallengeMetric, amount: number, announce = true) {
    if (amount <= 0) return;
    this.rollOver();
    for (const period of ["daily", "weekly"] as const) {
      const state = this.periods[period];
      const before = state.counts[metric] ?? 0;
      state.counts[metric] = before + amount;
      // Just finished one: say so (claim it at a Stoners Hall).
      for (const def of challengesFor(period, state.key)) {
        if (def.metric === metric && before < def.target && before + amount >= def.target) this.bridge.emit("challengeCompleted", { title: challengeTitle(def), period, reward: def.reward });
      }
    }
    this.dirty = true;
    if (announce) this.checkTimer = Math.min(this.checkTimer, 0.15); // the board catches up quickly after a kill or a coin
  }

  /** A new day (or week) — a fresh start for that period's challenges. */
  private rollOver() {
    const day = dailyPeriod().key;
    const week = weeklyPeriod().key;
    if (this.periods.daily.key !== day) {
      this.periods.daily = { key: day, counts: {}, claimed: [] };
      this.dirty = true;
    }
    if (this.periods.weekly.key !== week) {
      this.periods.weekly = { key: week, counts: {}, claimed: [] };
      this.dirty = true;
    }
  }
}
