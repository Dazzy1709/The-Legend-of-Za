// src/screens/menu/MenuList.tsx
// The option list, in the manner of Portal 2's menu but carved for an old
// realm: plain lines of capitals, no boxes — the highlighted one brightens
// to gold with a small diamond beside it and a fine gilt rule under it.
// Mouse hover selects, click confirms; arrow keys / W-S move, Enter / Space
// confirm. Disabled entries ("coming soon") can be highlighted to read
// their description but not chosen.

import { useEffect } from "react";

export interface MenuItem {
  id: string;
  label: string;
  /** Shown in the details panel while the entry is highlighted. */
  description: string;
  /** e.g. "COMING SOON". */
  tag?: string;
  disabled?: boolean;
}

interface MenuListProps {
  items: MenuItem[];
  selected: number;
  onSelect: (index: number) => void;
  onConfirm: (item: MenuItem) => void;
  /** Keyboard input is ignored while false (e.g. a text field has focus elsewhere). */
  keyboard: boolean;
}

export function MenuList({ items, selected, onSelect, onConfirm, keyboard }: MenuListProps) {
  useEffect(() => {
    if (!keyboard) return;
    const onKey = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (key === "arrowdown" || key === "s") {
        e.preventDefault();
        onSelect((selected + 1) % items.length);
      } else if (key === "arrowup" || key === "w") {
        e.preventDefault();
        onSelect((selected - 1 + items.length) % items.length);
      } else if (key === "enter" || key === " ") {
        e.preventDefault();
        const item = items[selected];
        if (item && !item.disabled) onConfirm(item);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [keyboard, items, selected, onSelect, onConfirm]);

  return (
    <nav className="flex flex-col gap-0.5" aria-label="Main menu">
      {items.map((item, i) => {
        const active = i === selected;
        return (
          <button
            key={item.id}
            onMouseEnter={() => onSelect(i)}
            onFocus={() => onSelect(i)}
            onClick={() => !item.disabled && onConfirm(item)}
            aria-disabled={item.disabled}
            className={`font-display group relative flex items-baseline gap-3 py-1.5 pl-7 text-left text-xl font-medium tracking-[0.14em] uppercase transition-[color,padding] duration-200 outline-none sm:text-[1.6rem] short:py-0.5 short:text-lg ${
              active ? (item.disabled ? "pl-8 text-stone-400" : "pl-8 text-amber-200") : item.disabled ? "text-stone-500/80" : "text-stone-200/90 hover:text-stone-50"
            }`}
          >
            {/* The diamond and the gilt rule, only on the highlighted line. */}
            <span
              aria-hidden
              className={`absolute top-1/2 left-1 -translate-y-1/2 rotate-45 border transition-all duration-200 ${
                active
                  ? item.disabled
                    ? "h-2 w-2 border-stone-400 opacity-100"
                    : "h-2.5 w-2.5 border-amber-200 bg-amber-400/80 opacity-100 shadow-[0_0_10px_rgba(251,191,36,0.8)]"
                  : "h-1.5 w-1.5 border-transparent opacity-0"
              }`}
            />
            <span className="drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]">{item.label}</span>
            {item.tag && <span className="font-serif text-sm tracking-normal text-stone-400 normal-case italic">— {item.tag.toLowerCase()}</span>}
            <span
              aria-hidden
              className={`absolute bottom-0 left-7 h-px bg-linear-to-r from-amber-300/80 via-amber-500/40 to-transparent transition-all duration-300 ${active && !item.disabled ? "w-64 opacity-100" : "w-0 opacity-0"}`}
            />
          </button>
        );
      })}
    </nav>
  );
}
