// src/services/device.ts
// Phones and tablets play the game sideways (see RotateDevice).

/** On a touch device, goes full screen and locks the screen sideways — where the browser allows it (Android Chrome; iPhones don't). Call from a tap. */
export function enterLandscapeFullscreen() {
  if (!window.matchMedia?.("(pointer: coarse)").matches) return;
  const root = document.documentElement;
  if (document.fullscreenElement || typeof root.requestFullscreen !== "function") return;
  root
    .requestFullscreen({ navigationUI: "hide" })
    .then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.("landscape"))
    .catch(() => {
      // Not allowed here (or not from a tap): the rotate card covers it.
    });
}

/** Double taps closer together than this would zoom the page on iOS. */
const DOUBLE_TAP_MS = 350;

/**
 * Keeps the page from zooming — a fast double tap (a combo) or two thumbs
 * on the screen made iOS Safari zoom in, with no way back mid-game. iOS
 * ignores the viewport's user-scalable=no, so pinch and double-tap zoom are
 * blocked here; and should the page end up zoomed anyway, re-applying the
 * viewport snaps it back.
 */
export function preventPageZoom() {
  if (typeof document === "undefined") return;
  // Pinch (Safari's own gesture events).
  for (const type of ["gesturestart", "gesturechange", "gestureend"]) document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
  // Pinch (two-finger touchmove, other browsers).
  document.addEventListener(
    "touchmove",
    (e) => {
      if ((e as TouchEvent & { scale?: number }).scale !== undefined && (e as TouchEvent & { scale?: number }).scale !== 1) e.preventDefault();
    },
    { passive: false },
  );
  // Double-tap zoom: swallow a quick second tap's default.
  let lastTouchEnd = 0;
  document.addEventListener(
    "touchend",
    (e) => {
      const now = performance.now();
      // Buttons are left alone (touch-action already stops them zooming, and this would cancel a quick second press).
      const onControl = e.target instanceof Element && e.target.closest("button, input, textarea, a");
      if (now - lastTouchEnd < DOUBLE_TAP_MS && !onControl) e.preventDefault();
      lastTouchEnd = now;
    },
    { passive: false },
  );
  document.addEventListener("dblclick", (e) => e.preventDefault(), { passive: false });
  // Zoomed anyway: put the viewport back.
  const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  window.visualViewport?.addEventListener("resize", () => {
    if (!viewport || (window.visualViewport?.scale ?? 1) <= 1.01) return;
    const content = viewport.content;
    viewport.content = content.replace("maximum-scale=1", "maximum-scale=1.01");
    requestAnimationFrame(() => (viewport.content = content));
  });
}

/** The roll's key as this player's keyboard has it lettered: the one bottom left beside Shift — Y on a German (or Swiss, Austrian) one, Z elsewhere. */
export const ROLL_KEY = typeof navigator !== "undefined" && /^de\b/i.test(navigator.language) ? "Y" : "Z";
