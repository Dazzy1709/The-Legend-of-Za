// src/screens/menu/GameTitle.tsx
// The game's title, carved in old gold — the main menu's, and the loading
// screen's. `size` "menu" is the big one at the top left; "center" sits in
// the middle of the screen.

export function GameTitle({ size = "menu" }: { size?: "menu" | "center" }) {
  const center = size === "center";
  return (
    <div className={center ? "flex flex-col items-center text-center" : ""}>
      <p className="font-display text-sm font-medium tracking-[0.55em] text-amber-100/80 uppercase drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)] sm:text-base short:text-xs">The Legend of</p>
      <h1 className="font-display menu-title -mt-1 text-6xl leading-none font-bold tracking-[0.06em] uppercase sm:text-8xl short:text-5xl">Za</h1>
      <div className={`mt-3 flex w-56 items-center gap-2 sm:w-72 short:mt-1.5 ${center ? "justify-center" : ""}`} aria-hidden>
        <span className="h-px flex-1 bg-linear-to-r from-amber-400/80 to-amber-600/20" />
        <span className="h-1.5 w-1.5 rotate-45 bg-amber-400/90" />
        <span className="h-px flex-1 bg-linear-to-l from-amber-400/80 to-amber-600/20" />
      </div>
    </div>
  );
}
