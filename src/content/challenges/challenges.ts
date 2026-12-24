// src/content/challenges/challenges.ts
// The challenges: small daily ones and longer weekly ones, claimed at any
// Stoners Hall for a free chest. Which ones are on is worked out from the
// date alone (UTC) — so every player has the same challenges at the same
// time, and they change for everyone at once: dailies at 00:00 UTC, the
// weeklies on Monday at 00:00 UTC.

import type { ChestRarity } from "../loot/loot";

/** What a challenge counts. */
export type ChallengeMetric = "kills" | "meleeKills" | "gunKills" | "walk" | "ride" | "gold" | "xp" | "chests" | "talks" | "purchases";

export type ChallengePeriod = "daily" | "weekly";

export interface ChallengeDef {
  id: string;
  /** "{n}" becomes the target. */
  title: string;
  metric: ChallengeMetric;
  target: number;
  reward: ChestRarity;
}

/** Simple ones — a single sitting. */
const DAILY_POOL: ChallengeDef[] = [
  { id: "d-kills", title: "Defeat {n} enemies", metric: "kills", target: 8, reward: "epic" },
  { id: "d-melee", title: "Defeat {n} enemies with a melee weapon", metric: "meleeKills", target: 5, reward: "epic" },
  { id: "d-gun", title: "Defeat {n} enemies with a gun", metric: "gunKills", target: 3, reward: "epic" },
  { id: "d-walk", title: "Travel {n} m on foot", metric: "walk", target: 1500, reward: "epic" },
  { id: "d-ride", title: "Ride the Budmobile {n} m", metric: "ride", target: 3000, reward: "epic" },
  { id: "d-gold", title: "Collect {n} gold", metric: "gold", target: 150, reward: "epic" },
  { id: "d-xp", title: "Earn {n} XP", metric: "xp", target: 1500, reward: "epic" },
  { id: "d-chest", title: "Find and open a chest out in the wild", metric: "chests", target: 1, reward: "epic" },
  { id: "d-talk", title: "Talk to {n} people", metric: "talks", target: 4, reward: "epic" },
  { id: "d-buy", title: "Buy {n} things at a shop", metric: "purchases", target: 2, reward: "epic" },
];

/** Longer ones — worth a better chest. */
const WEEKLY_POOL: ChallengeDef[] = [
  { id: "w-kills", title: "Defeat {n} enemies", metric: "kills", target: 120, reward: "legendary" },
  { id: "w-melee", title: "Defeat {n} enemies with a melee weapon", metric: "meleeKills", target: 70, reward: "legendary" },
  { id: "w-gun", title: "Defeat {n} enemies with a gun", metric: "gunKills", target: 40, reward: "legendary" },
  { id: "w-walk", title: "Travel {n} m on foot", metric: "walk", target: 20000, reward: "legendary" },
  { id: "w-ride", title: "Ride the Budmobile {n} m", metric: "ride", target: 40000, reward: "legendary" },
  { id: "w-gold", title: "Collect {n} gold", metric: "gold", target: 3000, reward: "legendary" },
  { id: "w-xp", title: "Earn {n} XP", metric: "xp", target: 30000, reward: "legendary" },
  { id: "w-chest", title: "Find and open {n} chests out in the wild", metric: "chests", target: 5, reward: "legendary" },
  { id: "w-talk", title: "Talk to {n} people", metric: "talks", target: 30, reward: "legendary" },
];

export const DAILY_COUNT = 3;
export const WEEKLY_COUNT = 4;

const DAY_MS = 24 * 3600 * 1000;

/** The day's key ("2026-10-09", UTC) and when it ends. */
export function dailyPeriod(now = Date.now()): { key: string; endsAt: number } {
  const start = Math.floor(now / DAY_MS) * DAY_MS;
  return { key: new Date(start).toISOString().slice(0, 10), endsAt: start + DAY_MS };
}

/** The week's key (its Monday, UTC) and when it ends — the next Monday at 00:00 UTC. */
export function weeklyPeriod(now = Date.now()): { key: string; endsAt: number } {
  const day = Math.floor(now / DAY_MS);
  // 1 Jan 1970 was a Thursday: (day + 3) % 7 is 0 on Mondays.
  const monday = (day - ((day + 3) % 7)) * DAY_MS;
  return { key: `w${new Date(monday).toISOString().slice(0, 10)}`, endsAt: monday + 7 * DAY_MS };
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** `count` of the pool, picked by the period's key alone — the same for everyone. */
function pick(pool: ChallengeDef[], count: number, key: string): ChallengeDef[] {
  let seed = hash(key) || 1;
  const rand = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
  const left = [...pool];
  const out: ChallengeDef[] = [];
  while (out.length < count && left.length) out.push(left.splice(Math.floor(rand() * left.length), 1)[0]);
  return out;
}

export function challengesFor(period: ChallengePeriod, key: string): ChallengeDef[] {
  return period === "daily" ? pick(DAILY_POOL, DAILY_COUNT, key) : pick(WEEKLY_POOL, WEEKLY_COUNT, key);
}

export function challengeTitle(def: ChallengeDef): string {
  const n = def.metric === "walk" || def.metric === "ride" ? (def.target >= 1000 ? `${def.target / 1000} k` : String(def.target)) : def.target.toLocaleString("en-US");
  return def.title.replace("{n}", n).replace(" k m", " km");
}
