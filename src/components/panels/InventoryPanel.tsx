// src/components/panels/InventoryPanel.tsx
// The bag: ten slots, weapons and buds alike. Tap one to see what it is and to use it, hold it or drop it; drag one onto another to swap
// them (the first seven are the bar at the bottom of the screen, on the keys 1 to 7).
import { useRef, useState } from "react";
import type { InventoryEntry, WeaponKind } from "../../types";
import { STRAINS } from "../../content/items/strains";
import { BAG_SLOTS, HOTBAR_SLOTS, MAX_GRAMS, type BagItem, bagItems } from "../../content/items/bag";
import { ItemIcon } from "../shared/ItemIcon";
import type { WeaponProgress } from "../../babylon/progression/Progression";
import { WeaponCard } from "../shared/WeaponIcon";
import { ABILITIES, ELEMENTS, WEAPON_DEFS, weaponAbilityAt, weaponSpeedName, weaponTier } from "../../content/items/weaponCatalog";
import { PANEL, PANEL_BACKDROP, PANEL_BUTTON, PANEL_CLOSE, PANEL_HEAD, PANEL_NOTE, PANEL_RULE, PANEL_TITLE } from "../shared/panelStyle";

interface InventoryPanelProps {
  weapons: WeaponKind[];
  inventory: InventoryEntry[];
  order: string[];
  equippedWeapon: WeaponKind | null;
  progress?: Record<WeaponKind, WeaponProgress>;
  /** Off in a Zombies run and the flashbacks: what's carried there isn't his to leave lying about. */
  canDrop: boolean;
  onUseStrain: (strainId: string) => void;
  onSelectWeapon: (weapon: WeaponKind) => void;
  onUnequipWeapon: () => void;
  /** Drop the thing in slot `from` onto slot `to`. */
  onMove: (from: number, to: number) => void;
  /** Leave it on the ground — for a strain, `grams` of it. */
  onDropWeapon: (weapon: WeaponKind) => void;
  onDropStrain: (strainId: string, grams: number) => void;
  onClose: () => void;
}

/** Pointer travel (px) before a press counts as a drag rather than a tap. */
const DRAG_THRESHOLD = 6;

function slotAt(x: number, y: number): number | null {
  const value = document.elementFromPoint(x, y)?.closest("[data-slot]")?.getAttribute("data-slot");
  return value == null ? null : Number(value);
}

export function InventoryPanel({
  weapons,
  inventory,
  order,
  equippedWeapon,
  progress,
  canDrop,
  onUseStrain,
  onSelectWeapon,
  onUnequipWeapon,
  onMove,
  onDropWeapon,
  onDropStrain,
  onClose,
}: InventoryPanelProps) {
  const items = bagItems(weapons, inventory, order);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ from: number; startX: number; startY: number; x: number; y: number; active: boolean; over: number | null } | null>(null);
  const dragged = useRef(false);
  const selected = items.find((i) => i.key === selectedKey) ?? null;
  const slots = Math.max(BAG_SLOTS, items.length);
  const over = items.length > BAG_SLOTS;
  const drawn = drag?.active ? items[drag.from] : null;

  const icon = (item: BagItem, size: number, faded = false) =>
    item.type === "weapon" ? (
      <WeaponCard kind={item.kind} level={progress?.[item.kind]?.level ?? 1} size={size} selected={equippedWeapon === item.kind} />
    ) : (
      <ItemIcon strainId={item.strainId} size={size - 14} className={faded ? "opacity-30" : ""} />
    );

  return (
    <div className={PANEL_BACKDROP}>
      <div className={`${PANEL} max-w-lg short:max-w-2xl`}>
        <div className={PANEL_HEAD}>
          <div>
            <span className={PANEL_TITLE}>Bag</span>
            <span className={`ml-3 font-display text-xs tabular-nums ${over ? "text-red-300" : "text-amber-300"}`}>
              {items.length} / {BAG_SLOTS}
            </span>
          </div>
          <button onClick={onClose} className={PANEL_CLOSE}>
            Close
          </button>
          <span className={PANEL_RULE} />
        </div>

        <div className="min-h-0 overflow-y-auto">
          <p className={`px-4 pt-3 short:pt-2 ${PANEL_NOTE}`}>
            {over
              ? `You're carrying more than the ${BAG_SLOTS} a bag holds — nothing new fits till you drop or sell some.`
              : `Tap a thing to use or drop it, drag to swap. Slots 1–${HOTBAR_SLOTS} are on your bar, and on those keys. Up to ${MAX_GRAMS} g of each bud.`}
          </p>

          <div className="grid grid-cols-5 gap-2 p-4 short:grid-cols-10 short:p-3">
            {Array.from({ length: slots }, (_, index) => {
              const item = items[index];
              const isTarget = drag?.active && drag.over === index && drag.from !== index;
              return (
                <button
                  key={index}
                  data-slot={index}
                  disabled={!item && !drag?.active}
                  onPointerDown={(e) => {
                    if (!item || e.button !== 0) return;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setDrag({ from: index, startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY, active: false, over: null });
                  }}
                  onPointerMove={(e) => {
                    if (!drag) return;
                    const active = drag.active || Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > DRAG_THRESHOLD;
                    setDrag({ ...drag, x: e.clientX, y: e.clientY, active, over: active ? slotAt(e.clientX, e.clientY) : null });
                  }}
                  onPointerUp={(e) => {
                    if (drag?.active) {
                      dragged.current = true;
                      const to = slotAt(e.clientX, e.clientY);
                      if (to !== null && to !== drag.from) onMove(drag.from, to);
                    }
                    setDrag(null);
                  }}
                  onPointerCancel={() => setDrag(null)}
                  onClick={() => {
                    if (dragged.current) {
                      dragged.current = false;
                      return;
                    }
                    if (item) setSelectedKey(item.key === selectedKey ? null : item.key);
                  }}
                  className={`med-slot relative flex aspect-square touch-none select-none items-center justify-center transition-colors ${item ? "cursor-grab hover:border-amber-200" : "opacity-55"} ${item && item.key === selectedKey ? "med-slot-on" : ""} ${isTarget ? "border-amber-300! bg-amber-500/15!" : ""} ${index < HOTBAR_SLOTS ? "border-b-2 border-b-amber-400/70" : ""}`}
                >
                  {item && <span className={drag?.active && drag.from === index ? "opacity-30" : ""}>{icon(item, 54)}</span>}
                  {index < HOTBAR_SLOTS && <span className="font-display pointer-events-none absolute top-0 left-1 text-[10px] text-amber-100/80 [text-shadow:0_1px_2px_#000]">{index + 1}</span>}
                  {item?.type === "strain" && <span className="med-tag font-display pointer-events-none absolute -right-1 -bottom-1 px-1 text-[10px]">{item.quantity}g</span>}
                </button>
              );
            })}
          </div>

          {/* What's chosen: its story, and what can be done with it. */}
          <div className="min-h-24 border-t border-amber-100/10 px-4 py-3 short:min-h-0 short:py-2">
            {!selected && <p className={PANEL_NOTE}>Nothing chosen.</p>}
            {selected?.type === "weapon" &&
              (() => {
                const def = WEAPON_DEFS[selected.kind];
                const p = progress?.[selected.kind];
                const level = p?.level ?? 1;
                const power = weaponAbilityAt(selected.kind, level);
                const held = equippedWeapon === selected.kind;
                return (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-stone-100">{def.name}</p>
                      <p className="text-xs text-stone-400">
                        {weaponTier(level).name}, level {level}
                        {p ? ` · ${p.damage} dmg` : ""} · {weaponSpeedName(selected.kind)}
                        {def.staff ? ` · ⚡ ${ELEMENTS[def.staff.element].name}` : power ? ` · ✦ ${ABILITIES[power].name}` : ""}
                      </p>
                      <p className="mt-0.5 text-xs leading-snug text-stone-500">{def.description}</p>
                    </div>
                    <div className="flex shrink-0 gap-1.5">
                      <button onClick={() => (held ? onUnequipWeapon() : onSelectWeapon(selected.kind))} className={PANEL_BUTTON}>
                        {held ? "Put away" : "Hold"}
                      </button>
                      {canDrop && (
                        <button onClick={() => onDropWeapon(selected.kind)} className={PANEL_BUTTON}>
                          Drop
                        </button>
                      )}
                    </div>
                  </div>
                );
              })()}
            {selected?.type === "strain" && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-stone-100">
                    {STRAINS[selected.strainId]?.name} <span className="text-stone-500">{selected.quantity} g</span>
                  </p>
                  <p className="mt-0.5 text-xs leading-snug text-stone-500">{STRAINS[selected.strainId]?.description}</p>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <button onClick={() => onUseStrain(selected.strainId)} className={PANEL_BUTTON}>
                    Use
                  </button>
                  {canDrop && (
                    <button onClick={() => onDropStrain(selected.strainId, 1)} className={PANEL_BUTTON}>
                      Drop 1 g
                    </button>
                  )}
                  {canDrop && selected.quantity > 1 && (
                    <button onClick={() => onDropStrain(selected.strainId, selected.quantity)} className={PANEL_BUTTON}>
                      Drop all
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* The thing following the pointer while it's dragged. */}
      {drawn && drag && (
        <div className="pointer-events-none fixed z-30 -translate-x-1/2 -translate-y-1/2 drop-shadow-lg" style={{ left: drag.x, top: drag.y }}>
          {icon(drawn, 48)}
        </div>
      )}
    </div>
  );
}
