// src/components/hud/Crosshair.tsx
// A simple always-on crosshair, Minecraft-style — shown any time you're
// actually exploring (not just while a gun is equipped/aiming), since the
// character's facing now always matches the camera direction this marks
// the center of, whether or not you're currently holding a weapon.
// Every hit that lands — blade, gun or staff — flashes a tiny X in its middle, in the gap between its arms, and it's gone again at once.

export function Crosshair({ hits = 0 }: { hits?: number }) {
  return (
    <div className="pointer-events-none fixed inset-0 flex items-center justify-center z-10">
      <div className="relative w-5 h-5">
        <div className="absolute left-1/2 top-0 -translate-x-1/2 w-0.5 h-1.5 bg-stone-100/80" />
        <div className="absolute left-1/2 bottom-0 -translate-x-1/2 w-0.5 h-1.5 bg-stone-100/80" />
        <div className="absolute top-1/2 left-0 -translate-y-1/2 h-0.5 w-1.5 bg-stone-100/80" />
        <div className="absolute top-1/2 right-0 -translate-y-1/2 h-0.5 w-1.5 bg-stone-100/80" />
        {hits > 0 && (
          <svg key={hits} viewBox="0 0 20 20" className="absolute inset-0 h-5 w-5 opacity-0 [animation:hit-flash_150ms_ease-out]">
            <path d="M6.5 6.5 9 9M13.5 6.5 11 9M6.5 13.5 9 11M13.5 13.5 11 11" stroke="white" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        )}
      </div>
    </div>
  );
}
