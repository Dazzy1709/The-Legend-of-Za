// src/components/overlays/Zombies.tsx
// A Zombies run on screen (shared/zombies, babylon/survival/ZombiesRun):
//  - ZombiesHud: the run's gold (Black Ops' way — big, bottom right, the last change ticking up beside it), the team down the left
//    (name, level, gold, a skull while down), and the Cauldron's word while someone's still to choose;
//  - WorkbenchMenu: his three weapons, their tiers, and each one's price;
//  - CauldronUpgrade: his power, stronger for gold;
//  - ZombiesNotes: short words (not enough gold, the Cauldron sealed...);
//  - AfterActionReport: the run in detail, everyone in it — Black Ops' end-of-game screen in Eladoria's colours.

import { useEffect, useRef, useState } from "react";
import type { GameEngine } from "../../babylon/core/GameEngine";
import type { SurvivalSummary, ZombiesReportRow } from "../../babylon/core/EventBridge";
import type { WorkbenchRow, ZombiesView } from "../../babylon/survival/ZombiesRun";
import { LEAF_PRICES } from "../../../shared/zombies";
import { STRAINS } from "../../content/items/strains";
import { ItemIcon } from "../shared/ItemIcon";
import { WEAPON_DEFS, WEAPON_TIERS } from "../../content/items/weaponCatalog";
import { MAGIC_ELEMENTS, type MagicElement } from "../../content/magic";
import { MAGIC_DAMAGE_LEVELS, MAGIC_UPGRADE_COST } from "../../../shared/zombies";
import { WeaponIcon } from "../shared/WeaponIcon";
import { PANEL, PANEL_BACKDROP, PANEL_BUTTON, PANEL_CLOSE, PANEL_HEAD, PANEL_NOTE, PANEL_ROW, PANEL_RULE, PANEL_TITLE } from "../shared/panelStyle";

/** Polls something of the engine's each frame (cheap: a few numbers), re-rendering only when it's changed. */
function usePolled<T>(engineRef: React.MutableRefObject<GameEngine | null>, read: (engine: GameEngine) => T): T | null {
  const [view, setView] = useState<T | null>(null);
  const last = useRef("");
  const reader = useRef(read);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const v = engineRef.current ? reader.current(engineRef.current) : null;
      const key = v ? JSON.stringify(v) : "";
      if (key !== last.current) {
        last.current = key;
        setView(v);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [engineRef]);
  return view;
}

const readView = (e: GameEngine): ZombiesView | null => e.getZombiesView();
const readBench = (e: GameEngine): WorkbenchRow[] => e.getWorkbench();
function useZombiesView(engineRef: React.MutableRefObject<GameEngine | null>): ZombiesView | null {
  return usePolled(engineRef, readView) ?? null;
}

export function ZombiesHud({ engineRef }: { engineRef: React.MutableRefObject<GameEngine | null> }) {
  const view = useZombiesView(engineRef);
  const [delta, setDelta] = useState<{ amount: number; key: number } | null>(null);
  const lastGold = useRef<number | null>(null);
  useEffect(() => {
    if (!view) {
      lastGold.current = null;
      return;
    }
    const was = lastGold.current;
    lastGold.current = view.gold;
    if (was !== null && view.gold !== was) setDelta({ amount: view.gold - was, key: performance.now() });
  }, [view]);
  if (!view) return null;
  const many = view.team.length > 1;
  return (
    <>
      {/* The gold, bottom right. */}
      <div className="pointer-events-none fixed right-5 bottom-[calc(env(safe-area-inset-bottom)+232px)] z-10 text-right compact:bottom-[11rem]!">
        {delta && (
          <p key={delta.key} className={`font-display text-sm tabular-nums [animation:gold-pop_900ms_ease-out_forwards] ${delta.amount > 0 ? "text-amber-200" : "text-red-300"}`}>
            {delta.amount > 0 ? "+" : ""}
            {delta.amount}
          </p>
        )}
        <p className="font-display text-3xl font-bold tracking-wide text-amber-300 tabular-nums [text-shadow:0_2px_6px_rgba(0,0,0,0.9)]">{view.gold.toLocaleString()}</p>
        <p className="text-[9px] tracking-[0.3em] text-amber-100/70 uppercase">Gold</p>
      </div>
      {/* The team, down the left (only with friends). */}
      {many && (
        <div className="pointer-events-none fixed top-[calc(env(safe-area-inset-top)+170px)] left-3 z-10 flex flex-col gap-1 compact:top-[6rem]!">
          {view.team.map((p) => (
            <div
              key={p.id}
              className={`flex min-w-36 items-center gap-2 border-l-2 bg-black/45 px-2 py-0.5 text-[11px] ${p.down ? "border-red-500 text-red-200" : "border-amber-300/70 text-stone-100"}`}
            >
              <span className="w-5 text-center font-bold text-amber-200/80 tabular-nums">{p.level}</span>
              <span className="flex-1 truncate">{p.name}</span>
              {p.down ? <span title="Down">☠</span> : <span className="text-amber-300 tabular-nums">{p.gold}</span>}
            </div>
          ))}
        </div>
      )}
      {view.waitingOn.length > 0 && (
        <p className="pointer-events-none fixed top-[calc(env(safe-area-inset-top)+118px)] left-1/2 z-10 -translate-x-1/2 bg-black/50 px-3 py-1 text-center text-[11px] text-orange-200 compact:top-[5.2rem]!">
          The Cauldron waits for everyone to choose — {view.waitingOn.join(", ")}
        </p>
      )}
      {view.cauldron.phase === "filling" && (
        <p className="pointer-events-none fixed top-[calc(env(safe-area-inset-top)+118px)] left-1/2 z-10 -translate-x-1/2 text-center text-[11px] text-orange-200 [text-shadow:0_1px_3px_rgba(0,0,0,0.9)] compact:top-[5.2rem]!">
          Souls {view.cauldron.souls} / {view.cauldron.needed}
        </p>
      )}
    </>
  );
}

/** Short words in the middle of the screen, a few seconds each. */
export function ZombiesNotes({ engineRef }: { engineRef: React.MutableRefObject<GameEngine | null> }) {
  const [notes, setNotes] = useState<{ text: string; id: number }[]>([]);
  useEffect(() => {
    const off = engineRef.current?.bridge.on("zombiesNote", ({ text }) => {
      const id = performance.now() + Math.random();
      setNotes((n) => [...n.slice(-2), { text, id }]);
      setTimeout(() => setNotes((n) => n.filter((x) => x.id !== id)), 3200);
    });
    return off;
  }, [engineRef]);
  if (!notes.length) return null;
  return (
    <div className="pointer-events-none fixed top-[36%] left-1/2 z-20 flex -translate-x-1/2 flex-col items-center gap-1">
      {notes.map((n) => (
        <p key={n.id} className="bg-black/55 px-4 py-1 text-center text-sm text-amber-100 [animation:round-done_3200ms_ease-out_forwards]">
          {n.text}
        </p>
      ))}
    </div>
  );
}

/** The leaf stall: every leaf, its price in the run's gold, and how many he has. */
export function LeafBenchMenu({ engineRef, inventory, onClose }: { engineRef: React.MutableRefObject<GameEngine | null>; inventory: { strainId: string; quantity: number }[]; onClose: () => void }) {
  const view = useZombiesView(engineRef);
  const gold = view?.gold ?? 0;
  return (
    <div className={PANEL_BACKDROP} onClick={onClose}>
      <div className={`${PANEL} max-w-lg`} onClick={(e) => e.stopPropagation()}>
        <div className={PANEL_HEAD}>
          <div>
            <h2 className={PANEL_TITLE}>The Leaf Stall</h2>
            <p className={PANEL_NOTE}>Leaves for gold. You have {gold.toLocaleString()} gold.</p>
          </div>
          <button className={PANEL_CLOSE} onClick={onClose}>
            Close
          </button>
          <span className={PANEL_RULE} />
        </div>
        <div className="flex flex-col gap-2 overflow-y-auto p-3">
          {Object.entries(LEAF_PRICES).map(([id, price]) => {
            const strain = STRAINS[id];
            if (!strain) return null;
            const have = inventory.find((e) => e.strainId === id)?.quantity ?? 0;
            return (
              <div key={id} className={`${PANEL_ROW} flex items-center gap-3 p-2`}>
                <ItemIcon strainId={id} size={36} />
                <div className="min-w-0 flex-1">
                  <p className="font-display text-xs tracking-[0.12em] text-stone-100 uppercase">
                    {strain.name}
                    {have > 0 && <span className="ml-1.5 text-amber-200/70">×{have}</span>}
                  </p>
                  <p className="text-[11px] text-stone-400">{strain.description}</p>
                </div>
                <button className={PANEL_BUTTON} disabled={gold < price} onClick={() => engineRef.current?.buyRunLeaf(id)}>
                  {price.toLocaleString()}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function WorkbenchMenu({ engineRef, onClose }: { engineRef: React.MutableRefObject<GameEngine | null>; onClose: () => void }) {
  const view = useZombiesView(engineRef);
  const rows = usePolled(engineRef, readBench) ?? [];
  const gold = view?.gold ?? 0;
  return (
    <div className={PANEL_BACKDROP} onClick={onClose}>
      <div className={`${PANEL} max-w-lg`} onClick={(e) => e.stopPropagation()}>
        <div className={PANEL_HEAD}>
          <div>
            <h2 className={PANEL_TITLE}>The Workbench</h2>
            <p className={PANEL_NOTE}>Raise a weapon a tier for gold. You have {gold.toLocaleString()} gold.</p>
          </div>
          <button className={PANEL_CLOSE} onClick={onClose}>
            Close
          </button>
          <span className={PANEL_RULE} />
        </div>
        <div className="flex flex-col gap-2 overflow-y-auto p-3">
          {rows.map((r) => {
            const tier = WEAPON_TIERS[r.tier];
            const affordable = r.next && gold >= r.next.gold;
            return (
              <div key={r.kind} className={`${PANEL_ROW} flex items-center gap-3 p-2`}>
                <div
                  className="flex h-14 w-14 shrink-0 items-center justify-center border"
                  style={{ borderColor: tier.color, background: `linear-gradient(135deg, ${tier.gradient[0]}, ${tier.gradient[1]})`, boxShadow: `0 0 10px ${tier.glow}` }}
                >
                  <WeaponIcon kind={r.kind} size={44} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-display text-xs tracking-[0.12em] text-stone-100 uppercase">{r.name}</p>
                  <p className="text-[11px]" style={{ color: tier.color }}>
                    Tier {r.tier + 1} · {tier.name}
                  </p>
                  {r.next ? (
                    <p className="mt-0.5 text-[10px] text-stone-400 tabular-nums">Next tier: {r.next.gold.toLocaleString()} gold</p>
                  ) : (
                    <p className="text-[10px] text-amber-300">At the top tier.</p>
                  )}
                </div>
                {r.next && (
                  <button className={PANEL_BUTTON} disabled={!affordable} onClick={() => engineRef.current?.upgradeRunWeapon(r.kind)}>
                    Upgrade
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function CauldronUpgrade({ engineRef, onClose }: { engineRef: React.MutableRefObject<GameEngine | null>; onClose: () => void }) {
  const view = useZombiesView(engineRef);
  if (!view?.magic) return null;
  const def = MAGIC_ELEMENTS[view.magic as MagicElement];
  const level = view.magicLevel;
  const cost = MAGIC_UPGRADE_COST[level];
  return (
    <div className={PANEL_BACKDROP} onClick={onClose}>
      <div className={`${PANEL} max-w-sm`} onClick={(e) => e.stopPropagation()}>
        <div className={PANEL_HEAD}>
          <div>
            <h2 className={PANEL_TITLE}>The Cauldron</h2>
            <p className={PANEL_NOTE}>Feed it gold: your power strikes harder.</p>
          </div>
          <button className={PANEL_CLOSE} onClick={onClose}>
            Close
          </button>
          <span className={PANEL_RULE} />
        </div>
        <div className="flex flex-col gap-3 p-4 text-sm text-stone-200">
          <div className="flex items-center gap-3">
            <span className="h-10 w-10 rounded-full" style={{ background: `radial-gradient(circle, #fff 0%, ${def.css} 45%, transparent 75%)`, boxShadow: `0 0 18px ${def.css}` }} />
            <div>
              <p className="font-display tracking-[0.15em] uppercase" style={{ color: def.css }}>
                {def.name} · level {level + 1}
              </p>
              <p className="text-[11px] text-stone-400">{Math.round(MAGIC_DAMAGE_LEVELS[level] * 100)}% damage</p>
            </div>
          </div>
          {cost !== undefined ? (
            <button className={PANEL_BUTTON} disabled={view.gold < cost} onClick={() => engineRef.current?.upgradeRunMagic()}>
              Level {level + 2} — {Math.round(MAGIC_DAMAGE_LEVELS[level + 1] * 100)}% damage · {cost.toLocaleString()} gold
            </button>
          ) : (
            <p className="text-center text-amber-300">It can grow no stronger.</p>
          )}
        </div>
      </div>
    </div>
  );
}

const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** The run in detail: the team's totals, then everyone in it — Black Ops' after action report. */
export function AfterActionReport({ summary, onClose }: { summary: SurvivalSummary; onClose: () => void }) {
  const z = summary.zombies!;
  const me = z.players.find((p) => p.local) ?? z.players[0];
  const [tab, setTab] = useState<string>(me?.id ?? "");
  const shown = z.players.find((p) => p.id === tab) ?? me;
  const verdict = summary.completed ? "Victory" : "Defeat";
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-3 [animation:summary-dim_600ms_ease-out]">
      <div className={`${PANEL} max-w-3xl [animation:summary-roll_700ms_cubic-bezier(0.22,1,0.36,1)]`}>
        <div className={PANEL_HEAD}>
          <div>
            <h2 className={PANEL_TITLE}>After Action Report</h2>
            <p className={PANEL_NOTE}>
              {summary.optionName} · <span className={summary.completed ? "text-emerald-300" : "text-red-300"}>{verdict}</span> · round {summary.round} · {fmtTime(summary.seconds)}
              {summary.newRecord && <span className="ml-1 text-amber-300">· New record!</span>}
            </p>
          </div>
          <span className={PANEL_RULE} />
        </div>
        <div className="grid grid-cols-2 gap-2 px-4 py-3 sm:grid-cols-4">
          <Stat label="Team kills" value={z.teamKills} />
          <Stat label="Bosses down" value={summary.bossesDefeated} />
          <Stat label="Box spins" value={z.boxSpins} />
          <Stat label="Upgrades" value={z.upgrades} />
        </div>
        {/* The scoreboard. */}
        <div className="mx-4 overflow-x-auto">
          <table className="w-full text-left text-[11px] text-stone-300 tabular-nums">
            <thead className="text-[9px] tracking-[0.2em] text-stone-500 uppercase">
              <tr>
                <th className="py-1 font-normal">Player</th>
                <th className="font-normal">Kills</th>
                <th className="font-normal">Damage</th>
                <th className="font-normal">Gold earned</th>
                <th className="font-normal">Downs</th>
              </tr>
            </thead>
            <tbody>
              {z.players.map((p) => (
                <tr key={p.id} onClick={() => setTab(p.id)} className={`cursor-pointer border-t border-amber-100/10 ${p.id === shown?.id ? "bg-amber-500/10 text-amber-100" : "hover:bg-white/5"}`}>
                  <td className="py-1.5">
                    <span className="mr-2 inline-block w-6 text-center text-amber-200/80">{p.level}</span>
                    {p.name}
                    {p.local && <span className="ml-1 text-[9px] text-stone-500">(you)</span>}
                  </td>
                  <td>{p.kills}</td>
                  <td>{p.damage.toLocaleString()}</td>
                  <td>{p.goldEarned.toLocaleString()}</td>
                  <td>{p.downs}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {shown && <PlayerDetail row={shown} />}
        <div className="mx-4 h-px bg-amber-100/10" />
        <div className="flex items-center justify-center gap-6 px-4 py-3 text-base font-bold tracking-wider tabular-nums uppercase">
          <span className="text-emerald-300">+{summary.xp} XP</span>
          {summary.gold > 0 && <span className="text-amber-300">+{summary.gold} Gold</span>}
        </div>
        <p className="px-4 pb-1 text-center text-[11px] text-stone-400">
          {summary.completed
            ? "Every kill and round's XP, the run's reward — all +25%. The run's own gold stays in the run."
            : "All the XP your kills and rounds earned. The run's own gold stays in the run."}
        </p>
        <div className="flex justify-center px-4 pb-4">
          <button className={PANEL_BUTTON} onClick={onClose}>
            Continue
          </button>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className={`${PANEL_ROW} px-3 py-2 text-center`}>
      <p className="font-display text-xl text-amber-100 tabular-nums">{value}</p>
      <p className="text-[9px] tracking-[0.2em] text-stone-500 uppercase">{label}</p>
    </div>
  );
}

function PlayerDetail({ row }: { row: ZombiesReportRow }) {
  const best =
    row.bestWeapon && row.bestWeapon in WEAPON_DEFS ? WEAPON_DEFS[row.bestWeapon as keyof typeof WEAPON_DEFS].name : row.bestWeapon === "magic" ? "Magic" : row.bestWeapon === "fists" ? "Fists" : "—";
  const accuracy = row.hits ? Math.round(row.damage / row.hits) : 0;
  return (
    <div className="grid grid-cols-1 gap-3 px-4 py-3 text-[11px] text-stone-300 sm:grid-cols-2">
      <div className="grid grid-cols-2 gap-x-3 gap-y-1">
        <span className="text-stone-500">Hits landed</span>
        <span className="text-right tabular-nums">{row.hits}</span>
        <span className="text-stone-500">Damage per hit</span>
        <span className="text-right tabular-nums">{accuracy}</span>
        <span className="text-stone-500">Damage to bosses</span>
        <span className="text-right tabular-nums">{row.bossDamage.toLocaleString()}</span>
        <span className="text-stone-500">Gold spent</span>
        <span className="text-right tabular-nums">{row.goldSpent.toLocaleString()}</span>
        <span className="text-stone-500">Box spins · upgrades</span>
        <span className="text-right tabular-nums">
          {row.boxSpins} · {row.upgrades}
        </span>
        <span className="text-stone-500">Best weapon</span>
        <span className="text-right">
          {best} ({row.bestKills} kills)
        </span>
        <span className="text-stone-500">Power</span>
        <span className="text-right">{row.magic ? `${MAGIC_ELEMENTS[row.magic as MagicElement].name} · level ${row.magicLevel + 1}` : "—"}</span>
      </div>
      <div>
        <p className="mb-1 text-[9px] tracking-[0.2em] text-stone-500 uppercase">Arsenal at the end</p>
        <div className="flex gap-2">
          {row.arsenal.map((w) => {
            const tier = WEAPON_TIERS[w.tier];
            return (
              <div key={w.kind} className="flex flex-col items-center gap-0.5">
                <div className="flex h-12 w-12 items-center justify-center border" style={{ borderColor: tier.color, background: `linear-gradient(135deg, ${tier.gradient[0]}, ${tier.gradient[1]})` }}>
                  <WeaponIcon kind={w.kind} size={38} />
                </div>
                <span className="text-[9px]" style={{ color: tier.color }}>
                  T{w.tier + 1}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
