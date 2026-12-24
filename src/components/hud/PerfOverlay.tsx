// src/components/hud/PerfOverlay.tsx
// With ?perf in the address: a small corner readout of how the game's running — frame rate, frame time, meshes drawn, the render
// scale and world detail the PerformanceGovernor has chosen, and the enemies about — so whatever's added next can be checked against
// the 60 fps budget on the device itself.

import { useEffect, useState } from "react";
import type { GameEngine } from "../../babylon/core/GameEngine";

const PERF_OVERLAY = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("perf");

export function PerfOverlay({ engineRef }: { engineRef: React.MutableRefObject<GameEngine | null> }) {
  const [stats, setStats] = useState<ReturnType<GameEngine["getPerfStats"]> | null>(null);
  useEffect(() => {
    if (!PERF_OVERLAY) return;
    const id = setInterval(() => setStats(engineRef.current?.getPerfStats() ?? null), 500);
    return () => clearInterval(id);
  }, [engineRef]);
  if (!stats) return null;
  const colour = stats.fps >= 57 ? "text-emerald-300" : stats.fps >= 45 ? "text-amber-300" : "text-rose-300";
  return (
    <div className="pointer-events-none fixed top-[calc(env(safe-area-inset-top)+64px)] left-2 z-50 bg-black/60 px-2 py-1 font-mono text-[10px] leading-tight text-stone-200">
      <div className={colour}>
        {stats.fps.toFixed(0)} fps · {stats.frameMs.toFixed(1)} ms
      </div>
      <div>{stats.activeMeshes} meshes</div>
      <div>
        enemies: {stats.enemiesInView} in view · {stats.enemiesShown} drawn · {stats.enemiesLoaded} loaded · {stats.enemies} alive
      </div>
      <div>
        scale {stats.scale.toFixed(3)} · detail {stats.detail}
      </div>
    </div>
  );
}
