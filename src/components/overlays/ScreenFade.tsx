// src/components/overlays/ScreenFade.tsx
// A full-screen black layer the engine fades in and out (screenFade
// event): resting at the safe house, respawning, the start of the intro.

interface ScreenFadeProps {
  opacity: number;
  durationMs: number;
}

/** A flashback's look over the picture (screenTint event): faded and warm, like an old memory, darker at the edges. */
export function ScreenTint({ opacity, durationMs }: ScreenFadeProps) {
  return (
    <div
      className="pointer-events-none fixed inset-0 z-40"
      style={{
        opacity,
        transition: `opacity ${durationMs}ms ease-in-out`,
        backdropFilter: "sepia(0.75) saturate(0.85) brightness(1.06) contrast(0.92)",
        WebkitBackdropFilter: "sepia(0.75) saturate(0.85) brightness(1.06) contrast(0.92)",
        background: "radial-gradient(ellipse at center, rgba(255, 236, 200, 0.08) 45%, rgba(40, 24, 8, 0.55) 100%)",
      }}
    />
  );
}

export function ScreenFade({ opacity, durationMs }: ScreenFadeProps) {
  return <div className="pointer-events-none fixed inset-0 z-50 bg-black" style={{ opacity, transition: `opacity ${durationMs}ms ease-in-out` }} />;
}
