// src/components/controls/runeStyle.ts
// The touch screen's buttons in the HUD's own dress (see ControlHints): dark worn stone, edged in gilt, a faint warm light along the
// top, their marks in gold — round seals rather than plain grey discs. Shared by the action buttons, the magic's and the stick.

/** Just the seal's stone (its edge coloured by whoever uses it — the magic's buttons, in their element's colour). */
export const RUNE_STONE =
  "bg-[radial-gradient(circle_at_38%_30%,rgba(74,62,46,0.94),rgba(26,21,16,0.92)_70%)] shadow-[0_3px_10px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,236,190,0.18),inset_0_0_0_3px_rgba(0,0,0,0.28)]";

/** A round seal: stone dark at its rim, a little warmer toward the light, a gilt edge and a dark inner ring. */
export const RUNE_BUTTON =
  "border-2 border-amber-300/50 bg-[radial-gradient(circle_at_38%_30%,rgba(74,62,46,0.94),rgba(26,21,16,0.92)_70%)] text-amber-200 shadow-[0_3px_10px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,236,190,0.18),inset_0_0_0_3px_rgba(0,0,0,0.28)]";

/** The same seal lit up (a toggle that's on). */
export const RUNE_BUTTON_ON =
  "border-2 border-amber-200 bg-[radial-gradient(circle_at_38%_30%,rgba(196,146,62,0.95),rgba(110,72,24,0.95)_70%)] text-amber-50 shadow-[0_0_16px_rgba(251,191,36,0.55),inset_0_1px_0_rgba(255,236,190,0.35)]";

/** Its mark: gold, with a dark edge so it reads over anything. */
export const RUNE_MARK = "drop-shadow-[0_1px_1px_rgba(0,0,0,0.85)]";
