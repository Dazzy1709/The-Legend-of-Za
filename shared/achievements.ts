// shared/achievements.ts
// Multiplayer's achievements — awarded by the server only (at a match's end, or when a friend is added), saved on the account, shown in
// the friends hub and the after action report. What each needs is checked against what the server itself counted, never what a game
// says it did.

import type { AchievementDef, MatchMode, MatchStats } from "./net.ts";

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: "first-match", name: "Squad Up", text: "Play your first Multiplayer match.", icon: "🤝" },
  { id: "first-win", name: "Made It Out", text: "Win a Multiplayer match.", icon: "🏆" },
  { id: "aubrey-down", name: "Storm Chaser", text: "Win Aubrey's Storm.", icon: "⚡" },
  { id: "doobie-down", name: "Kingslayer", text: "Win Doobie's Last Stand.", icon: "👑" },
  { id: "endless-20", name: "Still Standing", text: "Reach round 20 in Endless.", icon: "🔥" },
  { id: "endless-40", name: "Unkillable", text: "Reach round 40 in Endless.", icon: "💀" },
  { id: "kills-100", name: "Pest Control", text: "100 kills in Multiplayer, all told.", icon: "🗡" },
  { id: "kills-1000", name: "Harvest Season", text: "1,000 kills in Multiplayer, all told.", icon: "⚔" },
  { id: "box-1", name: "Feeling Lucky", text: "Spin the Mystery Box.", icon: "❓" },
  { id: "box-50", name: "Box Addict", text: "Spin the Mystery Box 50 times, all told.", icon: "🎰" },
  { id: "cranked", name: "CRANKED", text: "Raise a weapon to its top tier in a match.", icon: "🛠" },
  { id: "cauldron", name: "Witch's Brew", text: "Fill the Cauldron in a match.", icon: "🧪" },
  { id: "flawless", name: "Untouchable", text: "Win a match without going down once.", icon: "🛡" },
  { id: "friends-3", name: "Crew", text: "Have 3 friends.", icon: "👥" },
  { id: "full-squad", name: "Four Deep", text: "Play a match with a full squad of four.", icon: "4️⃣" },
];

export function achievementDef(id: string): AchievementDef | undefined {
  return ACHIEVEMENTS.find((a) => a.id === id);
}

/** What a finished match earns him (those he hasn't got yet), from the server's own counts. */
export function matchAchievements(
  have: Record<string, string>,
  o: { mode: MatchMode; won: boolean; round: number; players: number; downs: number; topTier: number; cauldronFull: boolean; totals: MatchStats },
): string[] {
  const out: string[] = [];
  const give = (id: string, when: boolean) => {
    if (when && !have[id]) out.push(id);
  };
  give("first-match", true);
  give("first-win", o.won);
  give("aubrey-down", o.won && o.mode === "aubreyStorm");
  give("doobie-down", o.won && o.mode === "doobieStand");
  give("endless-20", o.mode === "endless" && o.round >= 20);
  give("endless-40", o.mode === "endless" && o.round >= 40);
  give("kills-100", o.totals.kills >= 100);
  give("kills-1000", o.totals.kills >= 1000);
  give("box-1", o.totals.boxSpins >= 1);
  give("box-50", o.totals.boxSpins >= 50);
  give("cranked", o.topTier >= 3);
  give("cauldron", o.cauldronFull);
  give("flawless", o.won && o.downs === 0);
  give("full-squad", o.players >= 4);
  return out;
}
