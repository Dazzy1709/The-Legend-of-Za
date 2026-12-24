// src/components/shared/panelStyle.ts
// The look the game's windows share — the bag, the shops and the challenges — in the HUD's medieval dress (.med-plate in index.css):
// dark oak bound in gilt and studded at its corners, carved capitals for titles and a gilt rule under them.

/** The dimmed screen behind a window, and where the window sits on it. */
export const PANEL_BACKDROP = "fixed inset-0 z-20 flex items-end justify-center bg-black/55 p-3 backdrop-blur-[2px] sm:items-center sm:p-6 short:p-2";
/** The window itself (give it a max width). */
export const PANEL = "med-plate med-panel flex max-h-full w-full flex-col overflow-hidden";
/** Its title bar. */
export const PANEL_HEAD = "relative flex shrink-0 items-center justify-between gap-3 px-4 py-3";
/** The gilt rule under the title bar. */
export const PANEL_RULE = "pointer-events-none absolute inset-x-4 bottom-0 h-px bg-linear-to-r from-transparent via-amber-300/80 to-transparent";
export const PANEL_TITLE = "font-display text-sm tracking-[0.22em] text-amber-100 uppercase";
/** Small print beside or under a title. */
export const PANEL_NOTE = "font-serif text-[13px] text-amber-100/60";
export const PANEL_CLOSE = "font-display text-[11px] tracking-[0.2em] text-amber-100/60 uppercase hover:text-amber-200";
/** A row or slot in a list. */
export const PANEL_ROW = "border border-amber-700/35 bg-[#1b130c]/70 shadow-[inset_0_0_0_1px_rgba(0,0,0,0.5)]";
/** A buy/claim button. */
export const PANEL_BUTTON =
  "shrink-0 border border-[#c79f4e] bg-linear-to-b from-[#6a4a1e] to-[#2e1f0e] shadow-[inset_0_1px_0_rgba(255,236,190,0.25),0_1px_3px_rgba(0,0,0,0.6)] px-3 py-1.5 font-display text-[11px] tracking-[0.15em] text-amber-100 uppercase transition-colors hover:brightness-125 disabled:cursor-not-allowed disabled:border-stone-700/70 disabled:bg-none disabled:shadow-none disabled:text-stone-500";
/** A problem line (not enough gold…). */
export const PANEL_PROBLEM = "border-b border-red-400/20 bg-red-950/40 px-4 py-2 text-xs text-red-200";
