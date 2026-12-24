// src/components/hud/XpFeed.tsx
// XP as it comes in — "+12 XP", "+8 Sword XP", "Level 5!" — as short lines
// of text that slide in under the player's plate and fade, no boxes. Gains
// that come in quick succession add up on the same line (see GameScreen).

export interface XpFeedLine {
  id: number;
  text: string;
  /** Character XP and levels are green, weapons gold. */
  tone: "level" | "weapon";
  /** A level-up: a touch bigger. */
  big?: boolean;
}

const TONE: Record<XpFeedLine["tone"], string> = {
  level: "text-emerald-300",
  weapon: "text-amber-300",
};

export function XpFeed({ lines }: { lines: XpFeedLine[] }) {
  if (lines.length === 0) return null;
  return (
    <div className="pointer-events-none fixed left-4 top-[8.5rem] z-20 flex flex-col items-start gap-0.5 compact:left-3! compact:top-[6.5rem]!">
      {lines.map((l) => (
        <span
          key={l.id}
          className={`font-semibold tabular-nums [animation:xp-line_2400ms_ease-out_forwards] [text-shadow:0_1px_3px_rgba(0,0,0,0.9)] ${TONE[l.tone]} ${l.big ? "text-base" : "text-xs"}`}
        >
          {l.text}
        </span>
      ))}
    </div>
  );
}
