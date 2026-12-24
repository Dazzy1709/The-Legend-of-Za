// src/components/controls/VirtualJoystick.tsx
import { useRef, useState } from "react";

interface VirtualJoystickProps {
  /** Called continuously while dragging with x/z each in [-1, 1] (analog — partial drag gives partial values), and once with (0, 0) on release. */
  onMove: (x: number, z: number) => void;
}

const BASE_RADIUS = 60;
const THUMB_RADIUS = 28;
/** The stick takes a touch this far outside its ring too (px), so a thumb that lands a little off still catches it. */
const GRAB_MARGIN = 22;

export function VirtualJoystick({ onMove }: VirtualJoystickProps) {
  const baseRef = useRef<HTMLDivElement>(null);
  const activePointerId = useRef<number | null>(null);
  const [thumbOffset, setThumbOffset] = useState({ x: 0, y: 0 });

  function updateFromClientPoint(clientX: number, clientY: number) {
    const base = baseRef.current;
    if (!base) return;
    const rect = base.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;

    let dx = clientX - centerX;
    let dy = clientY - centerY;
    const dist = Math.hypot(dx, dy);
    const maxDist = BASE_RADIUS - THUMB_RADIUS * 0.3;
    if (dist > maxDist) {
      dx = (dx / dist) * maxDist;
      dy = (dy / dist) * maxDist;
    }
    setThumbOffset({ x: dx, y: dy });

    // Screen-up (negative Y) is "forward" (+z); right (positive X) is +x.
    onMove(dx / maxDist, -dy / maxDist);
  }

  function handlePointerDown(e: React.PointerEvent) {
    if (activePointerId.current !== null) return; // already steering with another finger
    e.preventDefault();
    activePointerId.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateFromClientPoint(e.clientX, e.clientY);
  }

  function handlePointerMove(e: React.PointerEvent) {
    if (activePointerId.current !== e.pointerId) return;
    updateFromClientPoint(e.clientX, e.clientY);
  }

  function release(e: React.PointerEvent) {
    if (activePointerId.current !== e.pointerId) return;
    activePointerId.current = null;
    setThumbOffset({ x: 0, y: 0 });
    onMove(0, 0);
  }

  return (
    // An invisible margin round the ring catches the touch; the ring itself is what's drawn.
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={release}
      onPointerCancel={release}
      className="fixed bottom-[calc(2rem-22px)] left-[calc(2rem-22px)] z-20 touch-none select-none compact:bottom-[calc(0.75rem-22px)]! compact:left-[calc(1rem-22px)]!"
      style={{ padding: GRAB_MARGIN }}
    >
      <div
        ref={baseRef}
        className="relative rounded-full border-2 border-amber-300/35 bg-[radial-gradient(circle,rgba(26,21,16,0.35),rgba(26,21,16,0.6)_70%)] shadow-[inset_0_0_0_3px_rgba(0,0,0,0.2)]"
        style={{ width: BASE_RADIUS * 2, height: BASE_RADIUS * 2 }}
      >
        <div
          className="absolute rounded-full border-2 border-amber-200/80 bg-[radial-gradient(circle_at_38%_30%,rgba(120,98,64,0.95),rgba(48,38,26,0.95)_70%)] shadow-[0_2px_8px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,236,190,0.3)]"
          style={{
            width: THUMB_RADIUS * 2,
            height: THUMB_RADIUS * 2,
            left: BASE_RADIUS - THUMB_RADIUS + thumbOffset.x,
            top: BASE_RADIUS - THUMB_RADIUS + thumbOffset.y,
          }}
        />
      </div>
    </div>
  );
}
