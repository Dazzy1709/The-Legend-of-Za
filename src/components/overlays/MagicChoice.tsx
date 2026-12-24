// src/components/overlays/MagicChoice.tsx
// The skull in the Haze Cave, full and touched: the choosing of Clipper's power. Seven elements, each with what it does. The engine
// takes the answer (GameEngine.chooseMagic) and plays the moment it's his. Touched again later (`current`: his power now), it lets him
// change it — the bar as it was.

import { useState } from "react";
import { MAGIC_ELEMENTS, MAGIC_ORDER, type MagicElement } from "../../content/magic";
import { PANEL, PANEL_BACKDROP, PANEL_BUTTON, PANEL_HEAD, PANEL_NOTE, PANEL_RULE, PANEL_TITLE } from "../shared/panelStyle";

/** A Zombies run's Cauldron asks the same way: its own title and words, no haze or kush, and what the first choice costs. */
export interface CauldronAsk {
  cost: number;
}

export function MagicChoice({ current, onChoose, onClose, cauldron }: { current: MagicElement | null; onChoose: (element: MagicElement) => void; onClose: () => void; cauldron?: CauldronAsk }) {
  const [picked, setPicked] = useState<MagicElement>(current ?? "fire");
  const order = cauldron ? MAGIC_ORDER.filter((id) => id !== "haze" && id !== "kush") : MAGIC_ORDER;
  const def = MAGIC_ELEMENTS[picked];
  return (
    <div className={PANEL_BACKDROP}>
      <div className={`${PANEL} max-w-2xl`} onClick={(e) => e.stopPropagation()}>
        <div className={PANEL_HEAD}>
          <div>
            <h2 className={PANEL_TITLE}>{cauldron ? "The Cauldron" : "The Crystal Skull"}</h2>
            <p className={PANEL_NOTE}>
              {cauldron
                ? current
                  ? `Your power is ${MAGIC_ELEMENTS[current].name}. While the others still choose, you can change it — free.`
                  : `Choose your power for this run — ${cauldron.cost.toLocaleString()} gold. Once everyone has chosen, the team's kills fill it with souls.`
                : current
                  ? `Your power is ${MAGIC_ELEMENTS[current].name}. Choose another — your magic bar stays as it is.`
                  : "Thirty souls. It answers you. Choose your power — you can come back to the skull and change it."}
            </p>
          </div>
          <button className="text-xs text-stone-400 hover:text-stone-200" onClick={onClose}>
            Not yet
          </button>
          <span className={PANEL_RULE} />
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 sm:flex-row">
          <div className="flex shrink-0 flex-col gap-1 sm:w-48">
            {order.map((id) => {
              const e = MAGIC_ELEMENTS[id];
              return (
                <button
                  key={id}
                  onClick={() => setPicked(id)}
                  className={`flex items-center gap-2 border px-3 py-2 text-left text-xs transition-colors ${
                    id === picked ? "border-amber-300/60 bg-amber-500/15 text-amber-100" : "border-amber-100/10 bg-black/30 text-stone-300 hover:border-amber-100/30"
                  }`}
                >
                  <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: e.css, boxShadow: `0 0 8px ${e.css}` }} />
                  <span className="font-display tracking-[0.12em] uppercase">{e.name}</span>
                  {id === current && <span className="ml-auto text-[9px] tracking-widest text-stone-400 uppercase">Yours</span>}
                </button>
              );
            })}
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-3 border border-amber-100/10 bg-black/30 p-4 text-sm text-stone-200">
            <div className="flex items-center gap-3">
              <span className="h-10 w-10 shrink-0 rounded-full" style={{ background: `radial-gradient(circle, #fff 0%, ${def.css} 45%, transparent 75%)`, boxShadow: `0 0 18px ${def.css}` }} />
              <div>
                <h3 className="font-display text-base tracking-[0.15em] uppercase" style={{ color: def.css }}>
                  {def.name}
                </h3>
                <p className="text-[11px] text-stone-400">{def.title}</p>
              </div>
            </div>
            <p>{def.attack}</p>
            <p className="text-[11px] text-stone-400">
              Taken up with <b>X</b> (or the magic button) in place of your weapon, while its bar lasts. Kills fill the bar. Every spell strikes an area.
            </p>
            <div className="mt-auto flex flex-col gap-2">
              <button className={`${PANEL_BUTTON} disabled:opacity-40`} disabled={picked === current} onClick={() => onChoose(picked)}>
                {picked === current ? `${def.name} is yours` : current ? `Change to ${def.name}` : cauldron ? `Choose ${def.name} — ${cauldron.cost.toLocaleString()} gold` : `Choose ${def.name}`}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
