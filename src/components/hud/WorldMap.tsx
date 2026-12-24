// src/components/hud/WorldMap.tsx
// The big map of all Eladoria — opened from the minimap (a click or tap,
// or M), north up, the whole country shown: every town, road, river and
// wood. Drag to look round, scroll or pinch to zoom; a tap sets a waypoint
// there (the minimap points the way to it), a tap on the waypoint takes it
// away again.

import { useCallback, useEffect, useRef, useState } from "react";
import type { GameEngine } from "../../babylon/core/GameEngine";
import { drawArt, drawBadge, drawFeatures, drawPlaceNames, drawShops, drawWaypointPin, getWorldArt, LEGEND_BADGES, WORLD_HALF, type MapView } from "./mapArt";

/** Most and least zoomed in: pixels a metre (least: the whole world fits). */
const MAX_SCALE = 2.5;
/** Shops and countryside places show from this close in. */
const DETAIL_SCALE = 0.55;
/** A press that moves less than this is a tap. */
const TAP_SLOP = 8;
/** Redraws this often anyway (the player moves). */
const REFRESH_MS = 250;

interface WorldMapProps {
  engineRef: React.MutableRefObject<GameEngine | null>;
  onClose: () => void;
}

export function WorldMap({ engineRef, onClose }: WorldMapProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  const minScale = Math.min(size.w, size.h) / (WORLD_HALF * 2);
  // About 2 km across, centred on the player (as soon as it opens, below).
  const view = useRef<{ cx: number; cz: number; scale: number } | null>({ cx: 0, cz: 0, scale: Math.max(minScale, Math.min(size.w, size.h) / 2000) });
  const [, setArtReady] = useState(false);
  const dirty = useRef(true);
  useEffect(() => {
    const p = engineRef.current?.getPlayerPosition();
    if (p && view.current) {
      view.current.cx = p.x;
      view.current.cz = p.z;
      dirty.current = true;
    }
  }, [engineRef]);

  useEffect(() => {
    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", onResize);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "m" || e.key === "M") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [onClose]);

  const makeView = useCallback((): MapView => {
    const v = view.current!;
    return { scale: v.scale, toScreen: (x, z) => [size.w / 2 + (x - v.cx) * v.scale, size.h / 2 - (z - v.cz) * v.scale] };
  }, [size]);

  const toWorld = useCallback(
    (sx: number, sz: number) => {
      const v = view.current!;
      return { x: v.cx + (sx - size.w / 2) / v.scale, z: v.cz - (sz - size.h / 2) / v.scale };
    },
    [size],
  );

  // ---------- Drawing ----------
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(size.w * dpr);
    canvas.height = Math.round(size.h * dpr);
    const ctx = canvas.getContext("2d")!;
    dirty.current = true;
    let raf = 0;
    let last = 0;

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (!dirty.current && now - last < REFRESH_MS) return;
      dirty.current = false;
      last = now;
      const engine = engineRef.current;
      const v = makeView();
      const image = getWorldArt(() => setArtReady(true));

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#0e0c0a";
      ctx.fillRect(0, 0, size.w, size.h);
      if (image) drawArt(ctx, v, image);
      drawFeatures(ctx, v, v.scale >= DETAIL_SCALE);

      if (v.scale >= DETAIL_SCALE) drawShops(ctx, v, 1.1);
      drawPlaceNames(ctx, v, Math.max(12, Math.min(18, 12 + v.scale * 6)));

      if (engine) {
        // The story's objective, the Budmobile, the waypoint, the player.
        const objective = engine.getObjectiveMarker();
        if (objective) {
          const [x, y] = v.toScreen(objective.x, objective.z);
          drawBadge(ctx, x, y, "M", "#fbbf24", 1.4);
        }
        const horse = engine.getHorseMarker();
        for (const [marker, fill, stroke] of [
          [engine.getVehicleMarker(), "#86efac", "#14532d"],
          [horse, "#e0a46a", "#5b2f12"],
        ] as const) {
          if (!marker || marker.ridden) continue;
          const [x, y] = v.toScreen(marker.x, marker.z);
          ctx.beginPath();
          ctx.arc(x, y, 6, 0, Math.PI * 2);
          ctx.fillStyle = fill;
          ctx.strokeStyle = stroke;
          ctx.lineWidth = 2;
          ctx.fill();
          ctx.stroke();
        }
        const waypoint = engine.getWaypoint();
        if (waypoint) {
          const [x, y] = v.toScreen(waypoint.x, waypoint.z);
          drawWaypointPin(ctx, x, y, 1.1);
        }
        const p = engine.getPlayerPosition();
        const [px, py] = v.toScreen(p.x, p.z);
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(engine.getCameraForwardYaw());
        ctx.beginPath();
        ctx.moveTo(0, -11);
        ctx.lineTo(7.5, 8);
        ctx.lineTo(0, 4);
        ctx.lineTo(-7.5, 8);
        ctx.closePath();
        ctx.fillStyle = "#ef4444";
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 2;
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [size, engineRef, makeView]);

  // ---------- Panning, zooming, waypoints ----------
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ moved: number; pinch: number | null }>({ moved: 0, pinch: null });

  const zoomAt = (sx: number, sy: number, factor: number) => {
    const v = view.current!;
    const before = toWorld(sx, sy);
    v.scale = Math.max(minScale, Math.min(MAX_SCALE, v.scale * factor));
    const after = toWorld(sx, sy);
    v.cx += before.x - after.x;
    v.cz += before.z - after.z;
    dirty.current = true;
  };

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 1) gesture.current = { moved: 0, pinch: null };
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current.pinch = Math.hypot(a.x - b.x, a.y - b.y);
      gesture.current.moved = TAP_SLOP + 1; // a pinch is never a tap
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const now = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, now);
    const v = view.current!;
    if (pointers.current.size >= 2 && gesture.current.pinch) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, d / gesture.current.pinch);
      gesture.current.pinch = d;
      return;
    }
    gesture.current.moved += Math.hypot(now.x - prev.x, now.y - prev.y);
    if (gesture.current.moved > TAP_SLOP) {
      v.cx -= (now.x - prev.x) / v.scale;
      v.cz += (now.y - prev.y) / v.scale;
      dirty.current = true;
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size > 0 || gesture.current.moved > TAP_SLOP) return;
    // A tap: a waypoint here — or, on the waypoint, none.
    const engine = engineRef.current;
    if (!engine) return;
    const at = toWorld(e.clientX, e.clientY);
    const current = engine.getWaypoint();
    const v = view.current!;
    if (current && Math.hypot(current.x - at.x, current.z - at.z) * v.scale < 18) engine.setWaypoint(null);
    else engine.setWaypoint(at);
    dirty.current = true;
  };
  const onWheel = (e: React.WheelEvent) => zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015));

  const button = "pointer-events-auto flex h-10 w-10 items-center justify-center rounded-full border border-amber-900/50 bg-stone-900/85 text-lg font-bold text-amber-100 shadow-lg active:scale-95";
  const centre = () => {
    const p = engineRef.current?.getPlayerPosition();
    if (p && view.current) {
      view.current.cx = p.x;
      view.current.cz = p.z;
      dirty.current = true;
    }
  };

  return (
    <div className="fixed inset-0 z-[55] select-none bg-stone-950" style={{ touchAction: "none" }}>
      <canvas
        ref={canvasRef}
        className="absolute inset-0 h-full w-full cursor-crosshair"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={(e) => pointers.current.delete(e.pointerId)}
        onWheel={onWheel}
      />
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between p-[max(0.75rem,env(safe-area-inset-top))] px-[max(0.75rem,env(safe-area-inset-left))]">
        <div className="rounded-xl bg-stone-900/80 px-3 py-2 text-amber-100 shadow-lg">
          <div className="font-serif text-lg font-bold leading-tight tracking-wide">Eladoria</div>
          <div className="text-[11px] text-stone-300">Tap to set a waypoint · tap it again to remove</div>
        </div>
        <button type="button" className={button} onClick={onClose} aria-label="Close the map">
          ✕
        </button>
      </div>
      <div className="pointer-events-none absolute bottom-[max(1rem,env(safe-area-inset-bottom))] right-[max(1rem,env(safe-area-inset-right))] flex flex-col gap-2">
        <button type="button" className={button} onClick={() => zoomAt(size.w / 2, size.h / 2, 1.4)} aria-label="Zoom in">
          +
        </button>
        <button type="button" className={button} onClick={() => zoomAt(size.w / 2, size.h / 2, 1 / 1.4)} aria-label="Zoom out">
          −
        </button>
        <button type="button" className={button} onClick={centre} aria-label="Centre on me">
          ◎
        </button>
        <button
          type="button"
          className={button}
          onClick={() => {
            engineRef.current?.setWaypoint(null);
            dirty.current = true;
          }}
          aria-label="Clear the waypoint"
        >
          ⌫
        </button>
      </div>
      <div className="pointer-events-none absolute bottom-[max(1rem,env(safe-area-inset-bottom))] left-[max(1rem,env(safe-area-inset-left))] flex flex-col gap-1 rounded-xl bg-stone-900/80 px-3 py-2 text-[11px] text-stone-200 shadow-lg">
        <span>
          <span className="text-red-400">▲</span> You · <span className="text-purple-400">●</span> Waypoint · <span className="text-green-300">●</span> Budmobile · <span className="text-orange-300">●</span> Horse
        </span>
        {/* The map's marks, as they're drawn on it (mapArt's BADGE_STYLE). */}
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {LEGEND_BADGES.map(([label, color, name]) => (
            <span key={label} className="inline-flex items-center gap-1">
              <span
                className={`inline-flex h-3.5 min-w-5 items-center justify-center px-0.5 text-[8px] font-bold ${label === "M" ? "rounded-full text-amber-950" : "rounded-[3px] text-amber-50"}`}
                style={{ background: color, outline: `1px solid ${label === "M" ? "#451a03" : "#fef3c7"}` }}
              >
                {label}
              </span>
              {name}
            </span>
          ))}
        </span>
      </div>
    </div>
  );
}
