// src/components/hud/LevelBits.tsx
// Small shared pieces of the leveling UI: the round level badge (player
// and weapons) and the thin XP bar under it.

interface LevelBadgeProps {
  level: number;
  /** "md" beside the player's health bar, "sm" beside weapons. */
  size?: "md" | "sm";
  tone?: "player" | "weapon"; // (one look now: the same shield)
  title?: string;
  className?: string;
}

export function LevelBadge({ level, size = "sm", title, className = "" }: LevelBadgeProps) {
  const dims = size === "md" ? "h-9 w-9 text-sm" : "h-6 w-6 text-[10px]";
  // A heater shield, gilt on dark, its number carved in it.
  return (
    <div
      title={title ?? `Level ${level}`}
      className={`relative flex shrink-0 items-center justify-center font-display font-bold tabular-nums text-amber-100 [text-shadow:0_1px_2px_rgba(0,0,0,0.95)] ${dims} ${className}`}
    >
      <svg viewBox="0 0 40 44" className="absolute inset-0 h-full w-full" aria-hidden>
        <defs>
          <linearGradient id="level-gilt" x1="0" y1="0" x2="0.4" y2="1">
            <stop offset="0" stopColor="#f6e2a4" />
            <stop offset="0.45" stopColor="#a67c2d" />
            <stop offset="0.65" stopColor="#e6c26c" />
            <stop offset="1" stopColor="#6a4a18" />
          </linearGradient>
          <linearGradient id="level-field" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#4a1d1a" />
            <stop offset="1" stopColor="#1c0d0b" />
          </linearGradient>
        </defs>
        <path d="M20 1 38.5 6v17c0 10-8.5 16.5-18.5 20C10 39.5 1.5 33 1.5 23V6z" fill="#000" />
        <path d="M20 2.5 37 7v16c0 9-7.6 15-17 18.4C10.6 38 3 32 3 23V7z" fill="url(#level-gilt)" />
        <path d="M20 6 33.6 9.6V23c0 7-5.8 12-13.6 15C12.2 35 6.4 30 6.4 23V9.6z" fill="url(#level-field)" />
      </svg>
      <span className="relative -mt-0.5">{level}</span>
    </div>
  );
}

interface XpBarProps {
  xp: number;
  /** XP needed for the next level; 0 means max level. */
  xpToNext: number;
  /** Show "120 / 400 XP" under the bar. */
  showText?: boolean;
  tone?: "player" | "weapon";
  className?: string;
  /** Classes for the "120 / 400 XP" text (e.g. to hide it on small screens). */
  textClassName?: string;
}

export function XpBar({ xp, xpToNext, showText = false, tone = "player", className = "", textClassName = "" }: XpBarProps) {
  const maxed = xpToNext <= 0;
  const pct = maxed ? 100 : Math.min(100, Math.round((xp / xpToNext) * 100));
  return (
    <div className={className}>
      <div className={`relative w-full overflow-hidden ${tone === "player" ? "h-1 border-y border-black/60 bg-stone-950/70" : "h-1.5 border border-amber-900/70 bg-stone-950"}`}>
        <div className={`h-full ${tone === "player" ? "bg-linear-to-r from-amber-700 to-amber-300" : "bg-linear-to-r from-amber-700 to-amber-300"}`} style={{ width: `${pct}%` }} />
      </div>
      {showText && (
        <div className={`mt-0.5 text-[9px] leading-none text-amber-100/60 tabular-nums drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] sm:text-[10px] ${textClassName}`}>
          {maxed ? "MAX LEVEL" : `${xp.toLocaleString()} / ${xpToNext.toLocaleString()} XP`}
        </div>
      )}
    </div>
  );
}
