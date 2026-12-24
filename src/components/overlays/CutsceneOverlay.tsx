// src/components/overlays/CutsceneOverlay.tsx
// Cinematic letterbox while a cutscene plays: black bars slide in from
// the top and bottom, each with a faint light edge, and a quiet skip hint.

interface CutsceneOverlayProps {
  letterbox: boolean;
  /** The line being spoken, shown as a subtitle. */
  caption?: { speaker: string | null; text: string } | null;
  skippable: boolean;
  touch: boolean;
  onSkip: () => void;
  /** A click or tap anywhere while a line's up: on to the next one. */
  onAdvance?: () => void;
}

export function CutsceneOverlay({ letterbox, caption, skippable, touch, onSkip, onAdvance }: CutsceneOverlayProps) {
  return (
    <div className="pointer-events-none fixed inset-0 z-40">
      {caption && onAdvance && (
        // The whole screen takes the click that moves the dialogue on (the skip button sits over it).
        <div className="pointer-events-auto absolute inset-0 cursor-pointer" onPointerDown={onAdvance} />
      )}
      {letterbox && (
        <>
          <div className="absolute inset-x-0 top-0 h-[11vh] border-b border-white/15 bg-black [animation:letterbox-top-in_700ms_ease-out]" />
          <div className="absolute inset-x-0 bottom-0 h-[11vh] border-t border-white/15 bg-black [animation:letterbox-bottom-in_700ms_ease-out]" />
        </>
      )}
      {caption && caption.speaker && (
        // Someone speaking: their name on a tab over a dark panel, the way an RPG's dialogue reads.
        <div key={caption.text} className="absolute inset-x-0 bottom-[12.5vh] flex justify-center px-4 [animation:levelup-in_300ms_ease-out]">
          <div className="relative w-full max-w-2xl rounded-md border border-amber-700/50 bg-stone-950/80 px-5 pt-4 pb-3 shadow-[0_6px_24px_rgba(0,0,0,0.6)] backdrop-blur-[2px] short:pt-3 short:pb-2">
            <span className="absolute -top-3 left-4 rounded-sm border border-amber-600/70 bg-linear-to-b from-amber-800 to-amber-950 px-2.5 py-0.5 font-serif text-[15px] font-semibold tracking-wide text-amber-100 shadow sm:text-base">
              {caption.speaker}
            </span>
            <p className="text-lg leading-snug text-stone-100 sm:text-xl short:text-base">{caption.text}</p>
            {onAdvance && <span className="mt-1 block text-right text-[10px] tracking-[0.2em] text-amber-200/50 uppercase">{touch ? "Tap" : "Click"} ▸</span>}
          </div>
        </div>
      )}
      {caption && !caption.speaker && (
        // Narration: plain, centred, in italics.
        <div key={caption.text} className="absolute inset-x-0 bottom-[13vh] flex justify-center px-6 [animation:levelup-in_300ms_ease-out]">
          <p className="max-w-2xl text-center font-serif text-xl text-stone-100 italic drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)] sm:text-2xl short:text-lg">{caption.text}</p>
        </div>
      )}
      {skippable && (
        <button onClick={onSkip} className="pointer-events-auto absolute bottom-[3.5vh] right-6 text-[11px] tracking-[0.2em] text-white/45 uppercase transition-colors hover:text-white/80">
          {touch ? "Tap to skip" : "Space to skip"}
        </button>
      )}
    </div>
  );
}
