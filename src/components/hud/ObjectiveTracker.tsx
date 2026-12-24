// src/components/hud/ObjectiveTracker.tsx
// The current story mission and what to do next, top centre. A new
// objective shows in full for SHOW_FULL_MS, then the box shrinks to a
// pill that still says what to do next; tapping or clicking it (or J) opens and
// closes it, with a ▾/▴ to show it can. Touch screens close it sooner.

import { useEffect, useState } from "react";
import type { MissionStatus } from "../../babylon/story/MissionManager";

const SHOW_FULL_MS = 10_000;
const SHOW_FULL_TOUCH_MS = 5_000;
const TOGGLE_KEY = "j";

/** The objective already shown in full — so closing a menu (which remounts this) doesn't pop it open again. */
let lastAnnounced: string | null = null;

export function ObjectiveTracker({ status }: { status: MissionStatus | null }) {
  const objectiveKey = status ? `${status.missionId}-${status.step}` : null;
  const [expandedFor, setExpandedFor] = useState<string | null>(() => (objectiveKey && objectiveKey !== lastAnnounced ? objectiveKey : null));
  // A different objective arrived while mounted: open it (the effect below closes it later).
  const [seenKey, setSeenKey] = useState(objectiveKey);
  if (seenKey !== objectiveKey) {
    setSeenKey(objectiveKey);
    if (objectiveKey && objectiveKey !== lastAnnounced) setExpandedFor(objectiveKey);
  }

  // A new objective: show it in full, then shrink.
  useEffect(() => {
    if (!objectiveKey || objectiveKey === lastAnnounced) return;
    lastAnnounced = objectiveKey;
    const touch = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    const t = setTimeout(() => setExpandedFor((cur) => (cur === objectiveKey ? null : cur)), touch ? SHOW_FULL_TOUCH_MS : SHOW_FULL_MS);
    return () => clearTimeout(t);
  }, [objectiveKey]);

  // J opens / closes it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== TOGGLE_KEY || e.repeat || e.target instanceof HTMLInputElement) return;
      setExpandedFor((cur) => (cur === objectiveKey ? null : objectiveKey));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [objectiveKey]);

  if (!status) return null;
  const expanded = expandedFor === objectiveKey;
  const toggle = () => setExpandedFor(expanded ? null : objectiveKey);

  if (!expanded) {
    return (
      <button
        onClick={toggle}
        title="Show the mission (J)"
        aria-expanded={false}
        className="fixed left-1/2 top-3 compact:top-2! z-10 flex max-w-[min(92vw,34rem)] -translate-x-1/2 items-center gap-2 border border-amber-300/30 bg-black/55 px-3 py-1.5 text-xs text-amber-100 shadow-[0_0_14px_rgba(251,191,36,0.18)] backdrop-blur-[2px] [animation:hud-in_300ms_ease-out] hover:border-amber-200/60 sm:top-4"
      >
        {/* (Folded away, it still says what to do next — only the chapter and title wait for J.) */}
        <span className="animate-pulse text-amber-400">◆</span>
        <span className="truncate text-[13px] font-semibold text-amber-50 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">{status.objective}</span>
        {status.progress && <span className="tabular-nums text-amber-300">{status.progress}</span>}
        <span className="rounded-sm border border-stone-600 px-1 text-[9px] text-stone-400 [@media(pointer:coarse)]:hidden">J</span>
        <span className="text-amber-400" aria-hidden>
          ▾
        </span>
      </button>
    );
  }

  return (
    <button
      onClick={toggle}
      title="Hide (J)"
      aria-expanded
      className="fixed left-1/2 top-3 z-10 w-72 -translate-x-1/2 border-y border-amber-200/15 bg-linear-to-r from-transparent via-black/55 to-transparent px-3.5 py-2 text-center compact:top-2! compact:w-60! compact:py-1.5! [animation:levelup-in_300ms_ease-out] sm:top-4"
    >
      <span className="absolute top-1.5 right-2.5 text-xs text-amber-400" aria-hidden>
        ▴
      </span>
      <p className="text-[10px] tracking-[0.18em] text-amber-500/80 uppercase">{status.chapter}</p>
      <p className="font-display text-sm tracking-[0.14em] text-amber-100 uppercase drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]">{status.title}</p>
      <p key={objectiveKey} className="mt-0.5 text-xs text-stone-200 [animation:levelup-in_350ms_ease-out]">
        <span className="mr-1 text-amber-400">◆</span>
        {status.objective}
        {status.progress && <span className="ml-1.5 tabular-nums text-amber-300">{status.progress}</span>}
      </p>
    </button>
  );
}
