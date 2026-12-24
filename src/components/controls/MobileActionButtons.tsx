// src/components/controls/MobileActionButtons.tsx
import { useRef, type ReactNode } from "react";
import type { WeaponKind } from "../../types";
import { WEAPON_SLOTS } from "../hud/weaponSlots";
import { WeaponIcon } from "../shared/WeaponIcon";
import { tapHandlers } from "./tap";
import { ControlIcon } from "./ControlIcon";
import { RUNE_BUTTON, RUNE_BUTTON_ON } from "./runeStyle";

interface MobileActionButtonsProps {
  onJumpChange: (pressed: boolean) => void;
  onAttackChange: (pressed: boolean) => void;
  /** The thumb slid while holding attack: it turns the view too (px moved since the last report). */
  onAttackDrag?: (dx: number, dy: number) => void;
  onAimTap: () => void;
  aiming: boolean;
  equippedWeapon: WeaponKind | null;
  /** Switches to the next weapon the player owns (then bare hands, then round again). */
  onSwitchWeapon: () => void;
  /** The shield: held, its orb is up (whatever's in his hands). */
  onBlockChange: (pressed: boolean) => void;
  /** A blade, an axe or a hammer in hand: no aim button then (aiming's for the staff and the gun). */
  canBlock: boolean;
  /** The dodge roll. */
  onRoll: () => void;
}

/** A round touch button that reports press/release (not just tap) — needed for jump/attack, which read as held keys. */
function HoldButton({ label, className, onPressChange, onDrag }: { label: ReactNode; className: string; onPressChange: (pressed: boolean) => void; onDrag?: (dx: number, dy: number) => void }) {
  // The finger is held onto the button once it's down (pointer capture): sliding a little off it no longer lets go — and sliding it
  // turns the view (onDrag), so you can fire or swing and look round with the same thumb.
  const last = useRef({ x: 0, y: 0 }).current; // (kept across re-renders mid-drag)
  return (
    <button
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        last.x = e.clientX;
        last.y = e.clientY;
        onPressChange(true);
      }}
      onPointerMove={(e) => {
        if (!onDrag || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
        onDrag(e.clientX - last.x, e.clientY - last.y);
        last.x = e.clientX;
        last.y = e.clientY;
      }}
      onPointerUp={() => onPressChange(false)}
      onPointerCancel={() => onPressChange(false)}
      onLostPointerCapture={() => onPressChange(false)}
      className={`touch-none select-none rounded-full border flex items-center justify-center font-medium active:scale-95 transition-transform ${className}`}
    >
      {label}
    </button>
  );
}

/**
 * The right thumb's corner: attack (big, in the corner), jump above it,
 * aim beside it and the weapon switch above that — two short rows tucked
 * into the corner, leaving the middle of the screen to the fight.
 */
export function MobileActionButtons({ onJumpChange, onAttackChange, onAttackDrag, onAimTap, aiming, equippedWeapon, onSwitchWeapon, onBlockChange, canBlock, onRoll }: MobileActionButtonsProps) {
  const weapon = WEAPON_SLOTS.find((slot) => slot.kind === equippedWeapon);
  return (
    <div className="fixed bottom-8 right-8 z-20 flex flex-col items-end gap-3 compact:bottom-3! compact:right-3! compact:gap-2!">
      <div className="flex items-end gap-3 pr-3 compact:gap-2! compact:pr-2!">
        <button
          {...tapHandlers(onSwitchWeapon)}
          className={`relative touch-none select-none w-16 h-16 compact:w-14! compact:h-14! rounded-full flex items-center justify-center active:scale-95 transition-transform ${RUNE_BUTTON}`}
          title={`Switch weapon (now: ${weapon?.label ?? "fists"})`}
          aria-label={`Switch weapon, now ${weapon?.label ?? "fists"}`}
        >
          {weapon ? <WeaponIcon kind={weapon.kind} size={34} /> : <ControlIcon name="fist" size={28} />}
          <span className="pointer-events-none absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full border border-amber-300/60 bg-stone-900 text-amber-200" aria-hidden>
            <ControlIcon name="swap" size={13} />
          </span>
        </button>
        {/* The roll: a tap, a dodge the way the stick points (or straight on). */}
        <button
          {...tapHandlers(onRoll)}
          className={`touch-none select-none w-16 h-16 compact:w-14! compact:h-14! rounded-full flex items-center justify-center active:scale-95 transition-transform ${RUNE_BUTTON}`}
          title="Roll"
          aria-label="Roll"
        >
          <ControlIcon name="roll" size={30} />
        </button>
        <HoldButton label={<ControlIcon name="jump" size={30} />} className={`w-16 h-16 compact:w-14! compact:h-14! ${RUNE_BUTTON}`} onPressChange={onJumpChange} />
      </div>
      <div className="flex items-end gap-3 compact:gap-2!">
        {/* The shield, always (held: its orb's up); and with a staff or a gun, the aim button beside it. */}
        <HoldButton label={<ControlIcon name="shield" size={30} />} className={`w-16 h-16 compact:w-14! compact:h-14! ${RUNE_BUTTON}`} onPressChange={onBlockChange} />
        {!canBlock && (
          <button
            {...tapHandlers(onAimTap)}
            className={`touch-none select-none w-16 h-16 compact:w-14! compact:h-14! rounded-full flex items-center justify-center active:scale-95 transition-transform ${aiming ? RUNE_BUTTON_ON : RUNE_BUTTON}`}
            title="Toggle aim"
          >
            <ControlIcon name="aim" size={30} />
          </button>
        )}
        <HoldButton
          label={<ControlIcon name="attack" size={46} />}
          className={`w-24 h-24 compact:w-20! compact:h-20! border-[3px]! ${RUNE_BUTTON}`}
          onPressChange={onAttackChange}
          onDrag={onAttackDrag}
        />
      </div>
    </div>
  );
}

/**
 * Sprint, on the right — just inside the attack corner, under the right thumb — so the left thumb keeps steering with the stick
 * the whole time. A toggle, not a hold (the right thumb has the look and the attack too). GameScreen turns it off again when the
 * stick is let go.
 * On the Budmobile the same input is its boost.
 */
export function SprintButton({ active, onToggle, label = "Run" }: { active: boolean; onToggle: () => void; label?: string }) {
  return (
    <button
      {...tapHandlers(onToggle)}
      aria-pressed={active}
      title={label}
      className={`fixed right-[13.25rem] bottom-8 z-20 flex h-14 w-14 touch-none select-none flex-col items-center justify-center rounded-full font-serif text-[8px] font-bold tracking-[0.18em] uppercase transition-transform active:scale-95 compact:right-[10.75rem]! compact:bottom-3! ${
        active ? RUNE_BUTTON_ON : RUNE_BUTTON
      }`}
    >
      <ControlIcon name="sprint" size={22} />
      {label}
    </button>
  );
}
