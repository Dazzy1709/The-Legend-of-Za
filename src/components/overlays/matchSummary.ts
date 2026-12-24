// src/components/overlays/matchSummary.ts
// A Multiplayer match's result (the server's — shared/net's MatchResult) in the shape the after action report shows.

import type { SurvivalSummary } from "../../babylon/core/EventBridge";
import { zombiesReport } from "../../babylon/survival/SurvivalMode";
import { MODE_INFO, type MatchResult } from "../../../shared/net";

/** A match's result (the server's) as the after action report shows it. */
export function matchSummary(r: MatchResult, localId: string): SurvivalSummary {
  const report = zombiesReport(r.final, localId);
  const me = report.players.find((p) => p.local);
  return {
    optionName: MODE_INFO[r.mode].name,
    firstClear: false,
    bossesDefeated: r.bossesDefeated,
    newRecord: false,
    round: r.round,
    completed: r.won,
    died: !r.won,
    kills: me?.kills ?? 0,
    seconds: r.seconds,
    level: me?.level ?? 1,
    topWeapon: null,
    topWeaponDamage: 0,
    xp: r.xp,
    gold: r.gold,
    zombies: report,
  };
}
