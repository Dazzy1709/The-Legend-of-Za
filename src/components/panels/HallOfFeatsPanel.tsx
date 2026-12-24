// src/components/panels/HallOfFeatsPanel.tsx
// The board at a Stoners Hall: today's challenges and this week's, each
// with its progress, its reward chest and how long it's still on. A
// finished one is claimed here — its chest appears and opens right away.
// The challenges are the same for every player and change for everyone
// at once (daily at 00:00 UTC, weekly on Mondays at 00:00 UTC).

import { useEffect, useState } from "react";
import type { ChallengeStatus, ChallengesSnapshot } from "../../babylon/progression/ChallengeTracker";
import { CHEST_KINDS, type ChestRarity } from "../../content/loot/loot";
import { PANEL, PANEL_BACKDROP, PANEL_BUTTON, PANEL_CLOSE, PANEL_HEAD, PANEL_NOTE, PANEL_RULE, PANEL_TITLE } from "../shared/panelStyle";

interface HallOfFeatsPanelProps {
  challenges: ChallengesSnapshot | null;
  /** Given at a Stoners Hall only. */
  onClaim?: (id: string) => void;
  onClose: () => void;
}

/** "2d 4h", "5h 12m", "3m 20s". */
function timeLeft(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${s % 60}s`;
}

/** When a reset falls, in the player's own time ("Mon 02:00"). */
function localTime(at: number, withDay: boolean): string {
  return new Date(at).toLocaleString(undefined, { weekday: withDay ? "short" : undefined, hour: "2-digit", minute: "2-digit" });
}

/** A small chest in a reward's colours. */
export function ChestIcon({ rarity, size = 28 }: { rarity: ChestRarity; size?: number }) {
  const kind = CHEST_KINDS[rarity];
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <rect x="4" y="14" width="24" height="14" rx="1.5" fill={kind.color} stroke="#1c1917" strokeWidth="1.2" />
      <path d="M4 14 Q4 6 16 6 Q28 6 28 14 Z" fill={kind.color} stroke="#1c1917" strokeWidth="1.2" />
      <rect x="9" y="6.5" width="2.6" height="21.5" fill={kind.accent} opacity="0.9" />
      <rect x="20.4" y="6.5" width="2.6" height="21.5" fill={kind.accent} opacity="0.9" />
      <rect x="3.5" y="13" width="25" height="2.4" fill={kind.accent} />
      <rect x="13.5" y="12" width="5" height="6" rx="1" fill={kind.accent} stroke="#1c1917" strokeWidth="0.8" />
      <circle cx="16" cy="15" r="1.2" fill="#1c1917" />
    </svg>
  );
}

/** Without `onClaim` (the board seen away from a Stoners Hall), a finished challenge says where to claim it. */
function ChallengeRow({ c, now, onClaim }: { c: ChallengeStatus; now: number; onClaim?: (id: string) => void }) {
  const kind = CHEST_KINDS[c.reward];
  const pct = Math.round((c.progress / c.target) * 100);
  return (
    <div
      className={`flex items-center gap-3 border px-3 py-2 ${c.claimed ? "border-amber-100/5 bg-black/20 opacity-60" : c.complete ? "border-amber-300/60 bg-amber-500/10" : "border-amber-100/10 bg-black/30"}`}
    >
      <div className="shrink-0" title={`Reward: ${kind.name}`}>
        <ChestIcon rarity={c.reward} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] leading-snug text-stone-100">{c.title}</p>
        <div className="mt-1 h-1 w-full overflow-hidden border border-amber-100/10 bg-black/50">
          <div className="h-full transition-[width] duration-500" style={{ width: `${pct}%`, background: c.complete ? "#fbbf24" : kind.color }} />
        </div>
        <p className="mt-0.5 flex justify-between gap-2 text-[10px] text-stone-400 tabular-nums">
          <span>
            {c.progress.toLocaleString("en-US")} / {c.target.toLocaleString("en-US")} · <span style={{ color: kind.color }}>{kind.name}</span>
          </span>
          <span>⏳ {timeLeft(c.endsAt - now)} left</span>
        </p>
      </div>
      {c.claimed ? (
        <span className="shrink-0 text-[11px] text-emerald-400">✓ Claimed</span>
      ) : onClaim ? (
        <button onClick={() => onClaim(c.id)} disabled={!c.complete} className={PANEL_BUTTON}>
          Claim
        </button>
      ) : (
        c.complete && <span className="max-w-20 shrink-0 text-right text-[10px] leading-tight text-amber-300">Claim at a Stoners Hall</span>
      )}
    </div>
  );
}

/** Today's and this week's challenges, with when each set changes — the Stoners Hall's board, the HUD's 🏆 and the pause menu all show this. */
export function ChallengeList({ challenges, onClaim }: { challenges: ChallengesSnapshot; onClaim?: (id: string) => void }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <p className="font-display text-xs tracking-[0.22em] text-stone-100 uppercase">Daily</p>
        <p className="text-right text-[10px] text-stone-400">
          New in <span className="text-stone-200 tabular-nums">{timeLeft(challenges.dailyEndsAt - now)}</span> · every day 00:00 UTC ({localTime(challenges.dailyEndsAt, false)} your time)
        </p>
      </div>
      <div className="flex flex-col gap-2">
        {challenges.daily.map((c) => (
          <ChallengeRow key={c.id} c={c} now={now} onClaim={onClaim} />
        ))}
      </div>
      <div className="mt-5 mb-2 flex items-baseline justify-between gap-2">
        <p className="font-display text-xs tracking-[0.22em] text-amber-200 uppercase">Weekly</p>
        <p className="text-right text-[10px] text-stone-400">
          New in <span className="text-stone-200 tabular-nums">{timeLeft(challenges.weeklyEndsAt - now)}</span> · Mondays 00:00 UTC ({localTime(challenges.weeklyEndsAt, true)} your time)
        </p>
      </div>
      <div className="flex flex-col gap-2">
        {challenges.weekly.map((c) => (
          <ChallengeRow key={c.id} c={c} now={now} onClaim={onClaim} />
        ))}
      </div>
    </div>
  );
}

/** The board: at a Stoners Hall (`onClaim` given) finished ones are claimed here; anywhere else it's for looking. */
export function HallOfFeatsPanel({ challenges, onClaim, onClose }: HallOfFeatsPanelProps) {
  // (Escape closes it through GameScreen, which owns the key.)
  return (
    <div className={PANEL_BACKDROP}>
      <div className={`${PANEL} max-w-xl`}>
        <div className={PANEL_HEAD}>
          <div>
            <p className={PANEL_TITLE}>{onClaim ? "Stoners Hall" : "Challenges"}</p>
            <p className={`mt-0.5 ${PANEL_NOTE}`}>
              {onClaim ? "Finish challenges, claim them here for a free chest." : "Finish challenges, then claim your chest at the Stoners Hall in any town."} Same challenges for every player.
            </p>
          </div>
          <button onClick={onClose} className={PANEL_CLOSE} aria-label="Close">
            Close
          </button>
          <span className={PANEL_RULE} />
        </div>
        {!challenges ? (
          <p className="p-4 text-sm text-stone-400">Loading…</p>
        ) : (
          <div className="min-h-0 overflow-y-auto p-4 short:p-3">
            <ChallengeList challenges={challenges} onClaim={onClaim} />
          </div>
        )}
      </div>
    </div>
  );
}
