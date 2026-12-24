// src/components/overlays/LoadingScreen.tsx
// While the game loads (the world, every model in it, and the opening
// cutscene): the loading painting drifting behind (in the main menu's style), the title in the
// middle, a card about Eladoria under it that changes every few seconds
// (its places and ways — no story), and a progress bar with the percentage
// and a rough time left (from LoadingTracker via the loadingProgress
// event). When loading is done it fades out and calls onHidden.

import { useEffect, useState } from "react";
import { GameTitle } from "../../screens/menu/GameTitle";
import { LOADING_LORE } from "../../content/lore/loadingLore";

const LOADING_ART_URL = "/assets/ui/loading.webp";
const FADE_OUT_MS = 700;
/** How long each card about Eladoria stays up. */
const LORE_MS = 7000;

export interface LoadingState {
  fraction: number;
  secondsLeft: number | null;
  done: boolean;
}

export function LoadingScreen({ state, onHidden }: { state: LoadingState; onHidden: () => void }) {
  // The bar eases toward the real value rather than jumping.
  const [shown, setShown] = useState(0);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      setShown((cur) => {
        const next = cur + (state.fraction - cur) * 0.12;
        return Math.abs(state.fraction - next) < 0.001 ? state.fraction : next;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [state.fraction]);

  useEffect(() => {
    if (!state.done) return;
    const t = setTimeout(onHidden, FADE_OUT_MS);
    return () => clearTimeout(t);
  }, [state.done, onHidden]);

  const percent = Math.round(shown * 100);
  const label = state.done
    ? "Ready"
    : state.fraction < 0.02
      ? "Building the world…"
      : state.secondsLeft !== null && state.secondsLeft > 0
        ? `About ${formatSeconds(state.secondsLeft)} left`
        : "Loading characters…";

  return (
    <div
      className="fixed inset-0 z-[60] overflow-hidden bg-stone-950"
      style={{ opacity: state.done ? 0 : 1, transition: `opacity ${FADE_OUT_MS}ms ease-in-out` }}
      role="progressbar"
      aria-label="Loading the game"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
    >
      <img src={LOADING_ART_URL} alt="" aria-hidden className="menu-drift absolute inset-0 h-full w-full object-cover object-center" />
      <div className="absolute inset-0 bg-stone-950/45" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_30%,rgba(0,0,0,0.75)_100%)]" />

      <div className="absolute inset-0 flex flex-col items-center justify-center gap-8 px-6 pb-16 short:gap-3 short:pb-12">
        <GameTitle size="center" />
        <LoreCard />
      </div>

      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-[max(1rem,env(safe-area-inset-left))] pt-10 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="mb-2 flex items-end justify-between gap-4 text-xs text-stone-200 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] sm:text-sm">
          <span>{label}</span>
          <span className="font-semibold tabular-nums text-amber-300">{percent}%</span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
          <div className="h-full rounded-full bg-gradient-to-r from-amber-600 via-amber-400 to-amber-200 shadow-[0_0_10px_rgba(251,191,36,0.6)]" style={{ width: `${Math.max(2, percent)}%` }} />
        </div>
      </div>
    </div>
  );
}

/** A card about Eladoria, changing every LORE_MS — starting at a random one, so each load tells something else. */
function LoreCard() {
  const [index, setIndex] = useState(() => Math.floor(Math.random() * LOADING_LORE.length));
  useEffect(() => {
    const t = setInterval(() => setIndex((i) => (i + 1) % LOADING_LORE.length), LORE_MS);
    return () => clearInterval(t);
  }, []);
  const card = LOADING_LORE[index];
  return (
    <div
      key={index}
      className="relative w-full max-w-xl border border-amber-700/40 bg-stone-950/70 px-6 py-4 text-center shadow-[0_10px_40px_rgba(0,0,0,0.6)] backdrop-blur-sm [animation:menu-fade-in_700ms_ease-out] short:px-4 short:py-2"
    >
      {["top-0 left-0 border-t border-l", "top-0 right-0 border-t border-r", "bottom-0 left-0 border-b border-l", "bottom-0 right-0 border-b border-r"].map((c) => (
        <span key={c} aria-hidden className={`pointer-events-none absolute h-3 w-3 border-amber-400/80 ${c}`} />
      ))}
      <p className="font-display text-sm tracking-[0.3em] text-amber-200 uppercase short:text-xs">{card.title}</p>
      <p className="font-serif mt-2 text-lg leading-snug text-stone-200 italic short:mt-1 short:text-base">{card.text}</p>
    </div>
  );
}

function formatSeconds(s: number): string {
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return `${m} min ${s % 60} s`;
}
