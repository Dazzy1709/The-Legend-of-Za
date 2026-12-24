// src/components/hud/InteractionPrompt.tsx
// What you can do with whatever's in front of you. With a keyboard it's a
// hint ("Press E to talk to Snoop"); on a touch screen it's the button
// itself — one tap does it, nothing to read about keys.

import { tapHandlers } from "../controls/tap";

interface InteractionPromptProps {
  label: string | null;
  /** "talk to" for people, "rest at" for the safe house, ... */
  action?: string;
  onTap: () => void;
  touch: boolean;
  /** A second thing to do with it (G) — the Mystery Box's weapon, shared — and its tap. */
  alt?: string;
  onAlt?: () => void;
}

export function InteractionPrompt({ label, action = "talk to", onTap, touch, alt, onAlt }: InteractionPromptProps) {
  if (!label) return null;
  if (touch) {
    return (
      <>
        {alt && onAlt && (
          <button
            {...tapHandlers(onAlt)}
            className="fixed bottom-[164px] left-1/2 z-20 flex min-h-10 -translate-x-1/2 touch-none items-center border border-sky-200/40 bg-black/65 px-4 py-1 text-xs text-sky-100 capitalize active:scale-95"
          >
            {alt}
          </button>
        )}
        <button
          {...tapHandlers(onTap)}
          className="fixed bottom-[116px] left-1/2 z-20 flex min-h-11 -translate-x-1/2 touch-none items-center gap-2 border border-amber-200/40 bg-black/65 py-1.5 pr-4 pl-1.5 text-sm text-amber-100 backdrop-blur-[2px] transition-transform [animation:prompt-pulse_1.6s_ease-in-out_infinite] active:scale-95"
        >
          <span className="flex h-7 w-7 items-center justify-center border border-amber-200/40 text-[11px] text-amber-200" aria-hidden>
            ▶
          </span>
          <span className="capitalize">
            {action} {label}
          </span>
        </button>
      </>
    );
  }
  return (
    <button
      onClick={onTap}
      className="fixed bottom-[156px] compact:bottom-[116px]! left-1/2 -translate-x-1/2 font-display tracking-[0.12em] bg-linear-to-r from-transparent via-black/65 to-transparent border-y border-amber-200/25 text-amber-100 text-sm px-8 py-1.5 z-20 active:scale-95 transition-transform"
    >
      Press <kbd className="px-1.5 py-0.5 border border-amber-200/40 font-sans text-amber-200 mx-1">E</kbd>
      to {action} {label}
      {alt && (
        <span className="ml-3 text-sky-200">
          · <kbd className="px-1.5 py-0.5 border border-sky-200/40 font-sans mx-1">G</kbd> to {alt}
        </span>
      )}
    </button>
  );
}
