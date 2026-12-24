// src/components/shared/WeaponIcon.tsx
// Each weapon's picture (crisp SVG, drawn for the game), and its card: the
// picture on its tier's colours (content/items/weaponCatalog), with its
// level beside it — how a weapon's tier and level are told at a glance in
// the dock, the weapon wheel, the bag and the loot reveal.

import type { ReactElement } from "react";
import type { WeaponKind } from "../../types";
import { WEAPON_DEFS, WEAPON_TIERS, weaponTier } from "../../content/items/weaponCatalog";

const PICTURES: Record<WeaponKind, ReactElement> = {
  gun: (
    <g>
      <path d="M12 26 L72 26 L74 36 L40 36 L36 40 L26 40 L24 36 L12 36 Z" fill="#475569" stroke="#0f172a" strokeWidth="1.5" />
      <path d="M14 28 L70 28" stroke="#94a3b8" strokeWidth="2" />
      <path d="M26 40 L38 40 L34 70 L18 70 Z" fill="#78350f" stroke="#1c0a02" strokeWidth="1.5" />
      <path d="M22 46 L33 46 M21 52 L32 52 M20 58 L31 58" stroke="#451a03" strokeWidth="1.2" />
      <path d="M36 40 Q42 48 34 50" fill="none" stroke="#0f172a" strokeWidth="2" />
    </g>
  ),
  // The bought weapons, each in the same manner: handle low left, blade or head high right.
  broadsword: (
    <g>
      <path d="M58 8 L70 16 L38 60 L28 54 Z" fill="#e2e8f0" stroke="#475569" strokeWidth="1.5" />
      <path d="M60 10 L64 13 L34 57 L31 55 Z" fill="#ffffff" opacity="0.6" />
      <path d="M18 48 L42 66 L38 71 L14 53 Z" fill="#d97706" stroke="#451a03" strokeWidth="1.5" />
      <path d="M26 62 L16 76 L21 80 L32 67 Z" fill="#7c2d12" stroke="#451a03" strokeWidth="1.5" />
      <circle cx="16" cy="79" r="4" fill="#fbbf24" stroke="#451a03" strokeWidth="1.5" />
    </g>
  ),
  beardedAxe: (
    <g>
      <path d="M18 80 L23 82 L56 22 L51 20 Z" fill="#78350f" stroke="#451a03" strokeWidth="1.5" />
      <path d="M48 18 Q58 6 76 10 Q70 22 72 40 Q62 40 56 32 L50 30 Z" fill="#cbd5e1" stroke="#334155" strokeWidth="1.5" />
      <path d="M44 22 L50 18 L54 28 L48 32 Z" fill="#64748b" stroke="#1e293b" strokeWidth="1.2" />
    </g>
  ),
  katana: (
    <g>
      <path d="M30 56 Q50 30 76 8 Q58 34 34 60 Z" fill="#f1f5f9" stroke="#475569" strokeWidth="1.5" />
      <ellipse cx="31" cy="59" rx="6" ry="3" transform="rotate(-45 31 59)" fill="#1e293b" />
      <path d="M29 61 L14 78 L18 81 L33 64 Z" fill="#1c1917" stroke="#000" strokeWidth="1.2" />
      <path d="M26 65 L22 69 M23 68 L19 72" stroke="#b91c1c" strokeWidth="1.5" />
    </g>
  ),
  staff: (
    <g>
      <path d="M12 82 L16 84 L58 24 L54 22 Z" fill="#1c1917" stroke="#000" strokeWidth="1.5" />
      <circle cx="62" cy="18" r="10" fill="#ef4444" stroke="#7f1d1d" strokeWidth="1.5" />
      <circle cx="59" cy="15" r="3.5" fill="#ffffff" opacity="0.8" />
      <path d="M50 28 Q46 18 54 10 M58 30 Q70 30 72 22" fill="none" stroke="#a16207" strokeWidth="2" />
    </g>
  ),
  frostblade: (
    <g>
      <path d="M56 8 L66 14 L36 58 L28 53 Z" fill="#93c5fd" stroke="#1e3a8a" strokeWidth="1.5" />
      <path d="M58 10 L61 12 L33 55 L31 54 Z" fill="#e0f2fe" opacity="0.8" />
      <path d="M18 46 L42 64 L38 69 L14 51 Z" fill="#1d4ed8" stroke="#172554" strokeWidth="1.5" />
      <path d="M26 60 L16 74 L21 78 L31 65 Z" fill="#334155" stroke="#0f172a" strokeWidth="1.5" />
      <path d="M16 78 L12 83 L19 81 Z" fill="#60a5fa" stroke="#172554" strokeWidth="1" />
    </g>
  ),
  sylvaxe: (
    <g>
      <path d="M18 80 L23 82 L56 22 L51 20 Z" fill="#6b4423" stroke="#3b2412" strokeWidth="1.5" />
      <path d="M50 20 Q60 2 78 12 Q66 16 68 34 Q60 38 54 30 Z" fill="#4ade80" stroke="#14532d" strokeWidth="1.5" />
      <path d="M58 14 Q66 12 72 16" stroke="#bbf7d0" strokeWidth="1.5" fill="none" />
    </g>
  ),
  xBlade: (
    <g>
      <path d="M54 6 L72 18 L40 60 L26 50 Z" fill="#e2e8f0" stroke="#334155" strokeWidth="1.5" />
      <path d="M58 10 L66 16 L38 54 L33 50 Z" fill="#ffffff" opacity="0.6" />
      <path d="M16 44 L44 68 M14 70 L44 44" stroke="#7c3aed" strokeWidth="5" strokeLinecap="round" />
      <path d="M26 60 L14 76 L19 80 L31 64 Z" fill="#1e1b4b" stroke="#0f0a2e" strokeWidth="1.5" />
    </g>
  ),
  ironGreatsword: (
    <g>
      <path d="M52 4 L78 20 L40 66 L22 54 Z" fill="#9ca3af" stroke="#374151" strokeWidth="1.5" />
      <path d="M56 9 L72 19 L40 60 L32 54 Z" fill="#d1d5db" opacity="0.7" />
      <path d="M14 46 L44 70 L40 74 L10 50 Z" fill="#4b5563" stroke="#111827" strokeWidth="1.5" />
      <path d="M24 64 L12 80 L17 84 L29 68 Z" fill="#78350f" stroke="#451a03" strokeWidth="1.5" />
    </g>
  ),
  violetShadow: (
    <g>
      <path d="M68 4 L60 26 L66 30 L54 38 L58 44 L44 52 L47 57 L34 62 L27 57 L36 44 L33 39 L44 30 L42 24 L54 16 Z" fill="#1e1033" stroke="#0b0614" strokeWidth="1.5" />
      <path d="M66 8 L50 30 L54 34 L40 46 L43 50 L31 58" fill="none" stroke="#c084fc" strokeWidth="2" strokeLinejoin="round" />
      <path d="M18 46 L40 66 L36 70 L14 50 Z" fill="#581c87" stroke="#0b0614" strokeWidth="1.5" />
      <path d="M26 60 L16 74 L21 78 L31 65 Z" fill="#27272a" stroke="#0b0614" strokeWidth="1.5" />
      <path d="M16 78 L12 83 L19 81 Z" fill="#a855f7" stroke="#0b0614" strokeWidth="1" />
    </g>
  ),
  hashHammer: (
    <g>
      <path d="M18 80 L23 82 L52 32 L47 30 Z" fill="#92400e" stroke="#451a03" strokeWidth="1.5" />
      <rect x="32" y="8" width="44" height="26" rx="2" transform="rotate(30 54 21)" fill="#a16207" stroke="#422006" strokeWidth="1.5" />
      <rect x="36" y="12" width="36" height="6" transform="rotate(30 54 21)" fill="#facc15" opacity="0.6" />
    </g>
  ),
  fireGreatsword: (
    <g>
      <path d="M52 4 L78 20 L40 66 L22 54 Z" fill="#7f1d1d" stroke="#1c0a0a" strokeWidth="1.5" />
      <path d="M56 10 L72 20 L40 60 L32 54 Z" fill="#f97316" opacity="0.9" />
      <path d="M60 14 L66 18 L40 52 L37 50 Z" fill="#fde047" opacity="0.85" />
      <path d="M24 64 L12 80 L17 84 L29 68 Z" fill="#292524" stroke="#0c0a09" strokeWidth="1.5" />
    </g>
  ),
  volcanicAxe: (
    <g>
      <path d="M16 82 L21 84 L54 26 L49 24 Z" fill="#292524" stroke="#0c0a09" strokeWidth="1.5" />
      <path d="M48 22 Q34 6 50 2 Q54 12 58 16 Q66 6 80 10 Q74 26 80 42 Q66 38 58 30 Z" fill="#44403c" stroke="#0c0a09" strokeWidth="1.5" />
      <path d="M56 12 L62 22 L70 18 M64 28 L74 32" stroke="#f97316" strokeWidth="2" fill="none" />
    </g>
  ),
  frostStaff: (
    <g>
      <path d="M12 82 L16 84 L56 26 L52 24 Z" fill="#1e3a8a" stroke="#0b1d4d" strokeWidth="1.5" />
      <path d="M20 72 Q28 66 26 58 Q34 54 34 46 Q42 42 42 34" stroke="#93c5fd" strokeWidth="2" fill="none" />
      <circle cx="61" cy="19" r="10" fill="#38bdf8" stroke="#0c4a6e" strokeWidth="1.5" />
      <circle cx="58" cy="16" r="3.5" fill="#ffffff" opacity="0.85" />
    </g>
  ),
  holyStaff: (
    <g>
      <path d="M12 82 L16 84 L54 28 L50 26 Z" fill="#ca8a04" stroke="#713f12" strokeWidth="1.5" />
      <path d="M44 22 Q48 34 58 30 Q66 26 62 14 M52 26 L64 6 M58 30 L76 18" stroke="#fde047" strokeWidth="2.5" fill="none" strokeLinecap="round" />
      <circle cx="56" cy="26" r="4" fill="#60a5fa" stroke="#1e3a8a" strokeWidth="1" />
    </g>
  ),
  necroStaff: (
    <g>
      <path d="M12 82 L16 84 L52 30 L48 28 Z" fill="#3f3f46" stroke="#18181b" strokeWidth="1.5" />
      <path d="M50 8 Q66 4 70 18 Q72 30 60 32 L54 34 Q44 30 44 20 Q44 12 50 8 Z" fill="#e7e5e4" stroke="#44403c" strokeWidth="1.5" />
      <circle cx="53" cy="20" r="3.5" fill="#a855f7" />
      <circle cx="63" cy="20" r="3.5" fill="#a855f7" />
    </g>
  ),
  fireStaff: (
    <g>
      <path d="M12 82 L16 84 L54 28 L50 26 Z" fill="#57534e" stroke="#1c1917" strokeWidth="1.5" />
      <path d="M44 22 L50 10 L56 18 L62 6 L66 18 L74 14 L70 30 Q60 36 48 30 Z" fill="#f97316" stroke="#7c2d12" strokeWidth="1.5" />
      <path d="M54 26 L58 16 L62 26 Z" fill="#fde047" />
    </g>
  ),
};

/** A weapon's picture alone. */
export function WeaponIcon({ kind, size = 40, dim = false }: { kind: WeaponKind; size?: number; dim?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 86 86" aria-hidden className={dim ? "opacity-30 grayscale" : undefined}>
      {PICTURES[kind]}
    </svg>
  );
}

/**
 * A weapon's card: its picture on its tier's colours, framed in the tier's
 * colour, its level in a badge at the corner (and, `showTier`, the tier's
 * name under it). Without a level, a plain locked card.
 */
export function WeaponCard({
  kind,
  level,
  size = 56,
  showTier = false,
  selected = false,
  runTier,
}: {
  kind: WeaponKind;
  level: number | null;
  size?: number;
  showTier?: boolean;
  selected?: boolean;
  /** A Zombies run's tier (0–3): its card in that tier's colours, not the weapon's own level's. */
  runTier?: number;
}) {
  const tier = runTier !== undefined ? WEAPON_TIERS[runTier] : level ? weaponTier(level) : null;
  return (
    <div className="relative inline-flex flex-col items-center" title={tier ? `${WEAPON_DEFS[kind].name} — ${tier.name}, level ${level}` : `${WEAPON_DEFS[kind].name} — not owned yet`}>
      {/* Square and see-through, in the HUD's manner — the tier still in its colours: a wash of them, its frame, its glow. */}
      <div
        className="relative flex items-center justify-center"
        style={{
          width: size,
          height: size,
          // Oak, a wash of the tier's colours in its middle; bound in gilt, the tier's colour inside that.
          background: tier ? `radial-gradient(circle at 50% 45%, ${tier.gradient[0]}b0, ${tier.gradient[1]}70 62%, rgba(20,13,8,0.92))` : "rgba(26,18,11,0.8)",
          border: `1px solid ${selected ? "#f1d58c" : "#9a7734"}`,
          boxShadow: `0 0 0 1px rgba(0,0,0,0.8), inset 0 0 0 2px rgba(0,0,0,0.5)${tier ? `, inset 0 0 0 3px ${tier.color}` : ""}${selected && tier ? `, 0 0 12px ${tier.glow}` : ""}`,
        }}
      >
        <span className="med-studs pointer-events-none absolute inset-0" />
        <WeaponIcon kind={kind} size={Math.round(size * 0.8)} dim={!tier} />
        {!tier && <span className="absolute right-0.5 bottom-0 text-[10px]">🔒</span>}
      </div>
      {tier && (
        <span
          className="font-display absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center px-1 text-[10px] font-bold tabular-nums text-stone-950"
          style={{ background: `linear-gradient(180deg, #fff6, transparent), ${tier.color}`, border: "1px solid #6a4a18", boxShadow: "0 1px 3px rgba(0,0,0,0.6)" }}
        >
          {level}
        </span>
      )}
      {tier && showTier && (
        <span className="mt-1 text-[9px] font-black tracking-wider uppercase" style={{ color: tier.color }}>
          {tier.name}
        </span>
      )}
    </div>
  );
}
