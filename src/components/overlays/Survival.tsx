// src/components/overlays/Survival.tsx
// The Survival Challenge's screens: the question at the Battle Area's gate, the round readout while it runs (with the breather's
// countdown between rounds and a very quiet "Round N completed"), and the summary when it's over — how it went and what it paid.

import { useEffect, useState } from "react";
import type { SurvivalStatus, SurvivalSummary } from "../../babylon/core/EventBridge";
import type { SurvivalChoice } from "../../babylon/survival/SurvivalMode";
import type { SurvivalOptionId } from "../../content/survival/options";
import { WEAPON_DEFS } from "../../content/items/weaponCatalog";
import { WeaponCard } from "../shared/WeaponIcon";
import { PANEL, PANEL_BACKDROP, PANEL_BUTTON, PANEL_CLOSE, PANEL_HEAD, PANEL_NOTE, PANEL_RULE, PANEL_TITLE } from "../shared/panelStyle";

/** At the gate: the seven difficulties — each with its level, rounds, boss, how hard, and what it pays — and what a run means. */
export function SurvivalOffer({ choices, arena, onStart, onClose }: { choices: SurvivalChoice[]; arena: string; onStart: (id: SurvivalOptionId) => void; onClose: () => void }) {
  const firstOpen = choices.find((c) => c.unlocked && c.completions === 0) ?? choices.find((c) => c.unlocked) ?? choices[0];
  const [picked, setPicked] = useState<SurvivalOptionId>(firstOpen.option.id);
  const chosen = choices.find((c) => c.option.id === picked) ?? firstOpen;
  const o = chosen.option;
  return (
    <div className={PANEL_BACKDROP} onClick={onClose}>
      <div className={`${PANEL} max-w-2xl`} onClick={(e) => e.stopPropagation()}>
        <div className={PANEL_HEAD}>
          <div>
            <h2 className={PANEL_TITLE}>Survival Challenge</h2>
            <p className={PANEL_NOTE}>{arena} · choose your trial</p>
          </div>
          <button className={PANEL_CLOSE} onClick={onClose}>
            Not now
          </button>
          <span className={PANEL_RULE} />
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 sm:flex-row">
          {/* The list. */}
          <div className="flex shrink-0 flex-col gap-1 sm:w-56">
            {choices.map((c) => (
              <button
                key={c.option.id}
                onClick={() => setPicked(c.option.id)}
                className={`flex items-center justify-between gap-2 border px-3 py-2 text-left text-xs transition-colors ${
                  c.option.id === picked ? "border-amber-300/60 bg-amber-500/15 text-amber-100" : "border-amber-100/10 bg-black/30 text-stone-300 hover:border-amber-100/30"
                } ${c.unlocked ? "" : "opacity-60"}`}
              >
                <span className="font-display tracking-[0.12em] uppercase">{c.option.name.replace(" Survival", "")}</span>
                <span className="shrink-0 text-[10px] tabular-nums">{c.unlocked ? (c.completions > 0 ? "✓" : "") : `🔒 Lv ${c.option.requiredLevel}`}</span>
              </button>
            ))}
          </div>
          {/* The chosen one in full. */}
          <div className="flex min-w-0 flex-1 flex-col gap-2 border border-amber-100/10 bg-black/30 p-3 text-sm text-stone-200">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="font-display text-base tracking-[0.15em] text-amber-100 uppercase">{o.name}</h3>
              <span className="text-[11px] text-stone-400">
                {chosen.unlocked ? (chosen.completions > 0 ? `Finished ×${chosen.completions}` : "Not yet finished") : `Locked — level ${o.requiredLevel}`}
              </span>
            </div>
            <p className="text-xs text-stone-300">{o.blurb}</p>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
              <dt className="text-stone-400">Required level</dt>
              <dd className="text-right tabular-nums">{o.requiredLevel}</dd>
              <dt className="text-stone-400">Rounds</dt>
              <dd className="text-right tabular-nums">{o.finalRound ?? "Endless"}</dd>
              <dt className="text-stone-400">{o.bosses.length > 1 ? "Final bosses" : "Final boss"}</dt>
              <dd className="text-right">{o.finalRound === null ? "Every 10 rounds from 20" : o.bosses.map((b) => `${b.name} (${b.height} m)`).join(" → ")}</dd>
              <dt className="text-stone-400">Difficulty</dt>
              <dd className="text-right">
                {o.difficulty > 0 && (
                  <span className="mr-1 text-amber-300">
                    {"◆".repeat(o.difficulty)}
                    <span className="text-stone-600">{"◆".repeat(6 - o.difficulty)}</span>
                  </span>
                )}
                {o.difficultyLabel}
              </dd>
              <dt className="text-stone-400">Completion reward</dt>
              <dd className="text-right tabular-nums">{o.finalRound === null ? "Personal best" : `${o.reward.xp} XP · ${o.reward.gold} gold`}</dd>
              {o.finalRound !== null && (
                <>
                  <dt className="text-stone-400">First clear bonus</dt>
                  <dd className="text-right tabular-nums">{chosen.firstClaimed ? "Claimed" : `+${o.firstClearBonus.xp} XP · +${o.firstClearBonus.gold} gold`}</dd>
                </>
              )}
              {chosen.fastest !== null && (
                <>
                  <dt className="text-stone-400">Fastest</dt>
                  <dd className="text-right tabular-nums">{clock(chosen.fastest)}</dd>
                </>
              )}
            </dl>
            <ul className="mt-1 flex flex-col gap-0.5 text-[11px] text-stone-400">
              <li>✦ No way out once it starts — finish it or fall.</li>
              <li>✦ Finish: everything you earned in it, plus its reward — all of it +25%.</li>
              <li>✦ Fall: all the XP you earned in it, a quarter of its gold.</li>
              <li>✦ Leave the game mid-run: the run is lost (nothing earned in it is kept).</li>
            </ul>
            <div className="mt-auto flex justify-end pt-2">
              <button className={PANEL_BUTTON} disabled={!chosen.unlocked} onClick={() => onStart(o.id)}>
                {chosen.unlocked ? "Begin" : `Level ${o.requiredLevel} required`}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** A boss coming in: its name, huge, a moment — or "defeated" over it as it falls. */
export function SurvivalBossBanner({ name, height, phase }: { name: string; height: number; phase: "intro" | "defeated" }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[22%] z-30 flex flex-col items-center [animation:boss-banner_3200ms_ease-out_forwards]">
      <p className="font-display text-[11px] tracking-[0.6em] text-red-300/90 uppercase [text-shadow:0_1px_6px_rgba(0,0,0,0.95)]">{phase === "intro" ? "Boss" : "Defeated"}</p>
      <p className="font-display text-3xl tracking-[0.12em] text-stone-50 uppercase [text-shadow:0_2px_14px_rgba(0,0,0,0.95)] sm:text-5xl">{name}</p>
      {phase === "intro" && height > 0 && <p className="mt-1 text-xs tracking-[0.3em] text-stone-300/80 uppercase [text-shadow:0_1px_4px_rgba(0,0,0,0.9)]">{height} metres</p>}
      <span className="mt-2 h-px w-64 bg-linear-to-r from-transparent via-red-400/80 to-transparent" />
    </div>
  );
}

/** While it runs: the round, and either the foes left or the seconds till the next round — under the top of the screen. */
export function SurvivalHud({ status }: { status: SurvivalStatus }) {
  const between = status.phase === "intermission";
  return (
    <div className="pointer-events-none fixed top-[calc(env(safe-area-inset-top)+58px)] left-1/2 z-10 -translate-x-1/2 text-center compact:top-[2.6rem]!">
      <p className="font-display text-[11px] tracking-[0.35em] text-rose-200/90 uppercase [text-shadow:0_1px_3px_rgba(0,0,0,0.9)]">
        Round {status.round}
        {status.finalRound !== null && <span className="text-rose-200/50"> / {status.finalRound}</span>}
      </p>
      {status.boss && (
        // The boss's health, across the top.
        <div className="mt-1 w-[min(70vw,420px)]">
          <p className="font-display text-xs tracking-[0.2em] text-red-100 uppercase [text-shadow:0_1px_3px_rgba(0,0,0,0.9)]">{status.boss.name}</p>
          <div className="mt-0.5 h-2 w-full overflow-hidden border border-red-900/70 bg-black/60">
            <div className="h-full bg-linear-to-r from-red-700 to-red-500 transition-[width] duration-200" style={{ width: `${(100 * status.boss.health) / Math.max(1, status.boss.maxHealth)}%` }} />
          </div>
        </div>
      )}
      {between ? (
        <div className="mt-0.5 flex items-center justify-center gap-2">
          <span className="relative h-6 w-6">
            <svg viewBox="0 0 24 24" className="absolute inset-0 -rotate-90">
              <circle cx="12" cy="12" r="10" fill="none" stroke="rgba(0,0,0,0.5)" strokeWidth="2.5" />
              <circle cx="12" cy="12" r="10" fill="none" stroke="#fda4af" strokeWidth="2.5" strokeDasharray={`${(status.countdown / 5) * 62.8} 62.8`} />
            </svg>
            <span className="absolute inset-0 flex items-center justify-center text-[10px] font-bold text-stone-100 tabular-nums">{status.countdown}</span>
          </span>
          <span className="text-xs text-stone-200 [text-shadow:0_1px_3px_rgba(0,0,0,0.9)]">begins</span>
        </div>
      ) : (
        <p className="text-xs text-stone-200 tabular-nums [text-shadow:0_1px_3px_rgba(0,0,0,0.9)]">{status.enemiesLeft} left</p>
      )}
    </div>
  );
}

/** A round won: a quiet line that rises a little and fades. */
export function SurvivalRoundDone({ round }: { round: number }) {
  return (
    <>
      {/* A warm flash round the screen's edge. */}
      <div className="pointer-events-none fixed inset-0 z-10 [animation:round-clear-flash_1400ms_ease-out_forwards] shadow-[inset_0_0_180px_50px_rgba(251,191,36,0.55)]" />
      <div className="pointer-events-none fixed inset-x-0 top-[24%] z-20 flex flex-col items-center [animation:round-clear_3400ms_cubic-bezier(0.22,1,0.36,1)_forwards] compact:top-[16%]">
        <p className="font-display text-sm tracking-[0.55em] text-amber-200 uppercase [text-shadow:0_1px_6px_rgba(0,0,0,0.95)] compact:text-xs">Round {round}</p>
        <p className="font-display bg-linear-to-b from-yellow-100 via-amber-300 to-amber-600 bg-clip-text text-6xl font-bold tracking-[0.08em] text-transparent uppercase drop-shadow-[0_3px_14px_rgba(0,0,0,0.9)] compact:text-4xl">
          Cleared
        </p>
        <div className="mt-2 h-0.5 w-72 bg-linear-to-r from-transparent via-amber-200 to-transparent [animation:round-clear-line_900ms_ease-out_forwards] compact:w-48" />
      </div>
    </>
  );
}

/** It's over: the screen darkens and the tally rolls up — and what it paid. */
export function SurvivalSummaryScreen({ summary, onClose }: { summary: SurvivalSummary; onClose: () => void }) {
  const xp = useCountUp(summary.xp, 1100, 900);
  const gold = useCountUp(summary.gold, 1100, 1100);
  const minutes = Math.floor(summary.seconds / 60);
  const seconds = summary.seconds % 60;
  const title = summary.completed ? "Survived" : summary.died ? "You fell" : "Challenge ended";
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-4 [animation:summary-dim_600ms_ease-out]">
      <div className={`${PANEL} max-w-sm [animation:summary-roll_700ms_cubic-bezier(0.22,1,0.36,1)]`}>
        <div className={PANEL_HEAD}>
          <div>
            <h2 className={PANEL_TITLE}>Survival Challenge</h2>
            <p className={PANEL_NOTE}>
              {summary.optionName} · {title} · round {summary.round}
              {summary.newRecord && <span className="ml-1 text-amber-300">· New record!</span>}
            </p>
          </div>
          <span className={PANEL_RULE} />
        </div>
        <div className="grid grid-cols-2 gap-x-4 gap-y-2 px-4 py-3 text-sm">
          <span className="text-stone-400">Enemies defeated</span>
          <span className="text-right font-bold text-stone-100 tabular-nums">{summary.kills}</span>
          <span className="text-stone-400">Time survived</span>
          <span className="text-right font-bold text-stone-100 tabular-nums">
            {minutes}:{String(seconds).padStart(2, "0")}
          </span>
          <span className="text-stone-400">Bosses defeated</span>
          <span className="text-right font-bold text-stone-100 tabular-nums">{summary.bossesDefeated}</span>
          <span className="self-center text-stone-400">Most damage with</span>
          <span className="flex items-center justify-end gap-2 text-right font-bold text-stone-100">
            {summary.topWeapon && <WeaponCard kind={summary.topWeapon} level={summary.level} size={28} />}
            <span>
              {summary.topWeapon ? WEAPON_DEFS[summary.topWeapon].name : "Fists"}
              <span className="block text-[10px] font-normal text-stone-400 tabular-nums">{summary.topWeaponDamage} damage</span>
            </span>
          </span>
        </div>
        <div className="mx-4 h-px bg-amber-100/10" />
        <div className="flex items-center justify-center gap-6 px-4 py-3 text-base font-bold tracking-wider tabular-nums uppercase">
          <span className="text-emerald-300">+{xp} XP</span>
          <span className="text-amber-300">+{gold} Gold</span>
        </div>
        <p className="px-4 pb-1 text-center text-[11px] text-stone-400">
          {summary.completed
            ? summary.firstClear
              ? "Everything you earned, the reward and the first-clear bonus — all +25%."
              : "Everything you earned and the reward — all +25%."
            : "You fell: all the XP you earned in the run, a quarter of its gold."}
        </p>
        <div className="flex justify-center px-4 pb-4">
          <button className={PANEL_BUTTON} onClick={onClose}>
            Continue
          </button>
        </div>
      </div>
    </div>
  );
}

/** Counts from 0 to `target` over `durationMs`, starting after `delayMs`. */
function useCountUp(target: number, durationMs: number, delayMs: number): number {
  const [value, setValue] = useState(0);
  useEffect(() => {
    let raf = 0;
    const start = performance.now() + delayMs;
    const tick = () => {
      const t = Math.max(0, Math.min(1, (performance.now() - start) / durationMs));
      setValue(Math.round(target * (1 - Math.pow(1 - t, 3))));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, durationMs, delayMs]);
  return value;
}
