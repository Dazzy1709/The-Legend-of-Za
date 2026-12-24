// src/components/overlays/CharacterIntro.tsx
// A new character's introduction in a cutscene, Super Smash Bros style: a slanted band slashes across the screen with their name, huge,
// and who they are in the story under it, while the camera holds on them (see CutsceneDirector.startIntro).

export function CharacterIntro({ name, title }: { name: string; title: string }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[17vh] z-50 overflow-hidden py-6">
      <div className="[animation:intro-band_420ms_cubic-bezier(.15,.9,.3,1)] -skew-y-2 border-y-2 border-amber-300/80 bg-linear-to-r from-black/95 via-black/80 to-transparent py-3 pl-[8vw] pr-6 shadow-[0_8px_30px_rgba(0,0,0,0.6)]">
        <p className="font-display text-5xl font-bold tracking-wide text-amber-100 uppercase italic [animation:intro-name_520ms_cubic-bezier(.15,.9,.3,1)] drop-shadow-[0_3px_0_rgba(90,40,0,0.9)] sm:text-7xl compact:text-4xl">
          {name}
        </p>
        <p className="mt-1 font-serif text-lg tracking-[0.12em] text-amber-200/90 italic [animation:intro-name_700ms_cubic-bezier(.15,.9,.3,1)] sm:text-2xl compact:text-base">{title}</p>
      </div>
    </div>
  );
}
