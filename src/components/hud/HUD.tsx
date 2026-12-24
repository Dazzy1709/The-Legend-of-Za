// src/components/hud/HUD.tsx
import { useEffect, useRef, useState } from "react";
import type { PlayerState } from "../../types";
import { LevelBadge, XpBar } from "./LevelBits";
import { ArmourBar, BuffList, HealthBar, LeapBar, StaminaBar } from "./StatusMeters";
import type { GameEngine } from "../../babylon/core/GameEngine";
import type { ProgressionSnapshot } from "../../babylon/progression/Progression";
import { tapHandlers } from "../controls/tap";

interface HUDProps {
  player: PlayerState;
  /** A Zombies run: its own gold shows (ZombiesHud) — the story's is hidden. */
  hideGold?: boolean;
  onOpenInventory: () => void;
  /** Level, XP and weapon levels (null until the engine has started). */
  progression: ProgressionSnapshot | null;
  /** For the stamina bar and buff timers, which change every frame. */
  engineRef: React.MutableRefObject<GameEngine | null>;
  /** Opens the pause menu. */
  onOpenMenu: () => void;
  /** Opens the challenges board (to look — they're claimed at a Stoners Hall). */
  onOpenChallenges: () => void;
  /** Finished challenges waiting to be claimed (a badge on the 🏆). */
  challengesReady: number;
  /** Touch screens: the top right's boxes sit in a row a little below the minimap. */
  touch?: boolean;
}

// Slim and quiet, after Dark Souls and in the main menu's carved capitals: no heavy plates — a faint veil behind what has to be read,
// hairline frames, thin bars.
/** One of the standalone boxes at the top right (gold, Bag, challenges, menu). */
const BOX = "med-plate font-display pointer-events-auto relative flex items-center justify-center text-amber-100/90 transition-colors hover:border-amber-200 hover:text-amber-200";

export function HUD({ player, hideGold = false, onOpenInventory, progression, engineRef, onOpenMenu, onOpenChallenges, challengesReady, touch = false }: HUDProps) {
  return (
    <>
      {/* Floating status plates — sit over the game view rather than pushing
          it down, so the world reads as the full screen and the HUD reads
          as an overlay on top of it. The wrapper is click-through
          (pointer-events-none); only the plates themselves need clicks. */}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-10 flex items-start justify-between gap-2 p-3 sm:gap-3 sm:p-4 compact:p-2!">
        {/* On touch screens (compact) it's pared down to the bars and level — no name or labels — and lets the world show through. */}
        <div className="med-plate pointer-events-auto flex min-w-0 flex-col gap-1.5 py-2.5 pr-4 pl-3.5 compact:gap-1! compact:py-1.5! compact:pr-2.5! compact:pl-2!">
          <span className="font-display truncate border-b border-amber-300/25 pb-1 text-xs tracking-[0.22em] text-amber-100/90 uppercase drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)] sm:text-sm compact:hidden!">
            <span className="mr-1.5 text-amber-300/80">{"\u269C\uFE0E"}</span>
            {player.name}
          </span>
          <div className="flex items-center gap-2.5 compact:gap-1.5!">
            {/* Level, in a round badge right beside the health bar. */}
            {progression && (
              <LevelBadge level={progression.level} size="md" tone="player" title={`Level ${progression.level}`} className="h-12! w-11! text-base! compact:h-7! compact:w-6! compact:text-[10px]!" />
            )}
            <div className="flex flex-col gap-1">
              <HealthBar engineRef={engineRef} hp={player.hp} maxHp={player.maxHp} />
              {/* The armour (shield) bar, right under the health bar — what the guard can take. */}
              <ArmourBar engineRef={engineRef} />
              {/* XP toward the next level, under the health and armour. */}
              {progression && <XpBar xp={progression.xp} xpToNext={progression.xpToNext} showText className="w-40 sm:w-60 compact:w-24!" textClassName="compact:text-[8px]!" />}
            </div>
          </div>
          {/* Sprint stamina (cardio), under the level, health and XP. */}
          <StaminaBar engineRef={engineRef} />
          <LeapBar engineRef={engineRef} />
          <BuffList engineRef={engineRef} />
        </div>

        {/* Gold, Bag, challenges and menu: each its own box. On touch screens a small row a little below the minimap (see GameScreen: 0.62 of its size on a phone, 0.8 on a tablet). */}
        <div
          className={
            touch
              ? "pointer-events-none fixed top-[8.25rem] right-[calc(0.5rem+var(--magic-slot,0px))] flex items-center gap-1 [@media(min-height:600px)]:top-[10.75rem]"
              : "pointer-events-none flex shrink-0 items-center gap-1.5 compact:gap-1!"
          }
        >
          {!hideGold && <GoldTally gold={player.gold} touch={touch} />}
          <button
            {...tapHandlers(onOpenInventory)}
            className={`${BOX} tracking-[0.2em] uppercase ${touch ? "min-h-9 px-2.5 text-[10px]" : "px-2.5 py-1.5 text-[11px] sm:text-xs compact:px-2! compact:py-1!"}`}
          >
            Bag{!touch && <span className="ml-1.5 text-[9px] text-stone-400">I</span>}
          </button>
          <button
            {...tapHandlers(onOpenChallenges)}
            title="Challenges"
            aria-label={`Challenges${challengesReady ? `, ${challengesReady} ready to claim` : ""}`}
            className={`${BOX} ${touch ? "min-h-9 min-w-9 px-2 text-sm" : "px-2.5 py-1.5 text-xs sm:text-sm compact:px-2! compact:py-1!"}`}
          >
            <span className="med-mark">🏆</span>
            {challengesReady > 0 && (
              <span className="absolute -top-1.5 -right-1.5 flex h-4 min-w-4 rotate-0 items-center justify-center border border-amber-200/60 bg-amber-600 px-1 font-sans text-[9px] font-bold text-stone-950">
                {challengesReady}
              </span>
            )}
          </button>
          <button
            {...tapHandlers(onOpenMenu)}
            title="Menu & settings (Esc)"
            aria-label="Menu and settings"
            className={`${BOX} ${touch ? "min-h-9 min-w-9 px-2 text-sm" : "px-2.5 py-1.5 text-xs sm:text-sm compact:px-2! compact:py-1!"}`}
          >
            ⚙
          </button>
        </div>
      </div>
    </>
  );
}

/**
 * His gold, as a Zombies run shows its own (ZombiesHud): a big gold figure in the display face with GOLD under it, and each change
 * popping up beside it (+ in gold, − in red) and fading — but where the story's gold has always been, by the Bag.
 */
function GoldTally({ gold, touch }: { gold: number; touch: boolean }) {
  const [delta, setDelta] = useState<{ amount: number; key: number } | null>(null);
  const last = useRef<number | null>(null);
  useEffect(() => {
    const was = last.current;
    last.current = gold;
    if (was !== null && gold !== was) setDelta({ amount: gold - was, key: performance.now() });
  }, [gold]);
  return (
    <span className={`relative flex flex-col items-end leading-none ${touch ? "mr-1" : "mr-1.5"}`}>
      {delta && (
        <span
          key={delta.key}
          className={`absolute top-full right-0 mt-1 font-display text-xs tabular-nums [animation:gold-pop_900ms_ease-out_forwards] ${delta.amount > 0 ? "text-amber-200" : "text-red-300"}`}
        >
          {delta.amount > 0 ? "+" : ""}
          {delta.amount}
        </span>
      )}
      <span className={`font-display font-bold tracking-wide text-amber-300 tabular-nums [text-shadow:0_2px_6px_rgba(0,0,0,0.9)] ${touch ? "text-lg" : "text-2xl"}`}>{gold.toLocaleString()}</span>
      <span className="mt-0.5 text-[8px] tracking-[0.3em] text-amber-100/70 uppercase">Gold</span>
    </span>
  );
}
