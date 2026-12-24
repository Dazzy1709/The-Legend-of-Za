// src/components/shared/ItemIcon.tsx
// One small drawn image per item (strain), used everywhere an item is
// shown: the Satchel, the side dock, the Budshop and the combat picker.
// Plain inline SVG, so there are no image files to load and each icon
// scales cleanly to whatever slot size it's drawn at.
//
// Each carries a badge in its corner saying what it does — the same
// badge for the same kind of effect, read straight from the strain's
// effect (content/items/strains.ts): a red cross heals, a heart heals
// over time, a sword is attack, a grey shield defence, a blue bubble
// the shield, chevrons agility, a star magic.

import { BADGE_INFO, effectBadge, type EffectBadge } from "../../content/items/effectBadge";

interface ItemIconProps {
  strainId: string;
  /** Rendered size in pixels (the icon is square). */
  size?: number;
  className?: string;
}

interface LeafStyle {
  fill: string;
  vein: string;
  /** Leaflet width relative to its length — an indica's broad, a sativa's slender. */
  breadth: number;
  /** Number of leaflets (odd). */
  leaflets: 5 | 7 | 9;
}

const LEAF_STYLES: Record<string, LeafStyle> = {
  ogKush: { fill: "#15803d", vein: "#fde68a", breadth: 0.32, leaflets: 7 },
  weddingCake: { fill: "#db2777", vein: "#fce7f3", breadth: 0.34, leaflets: 7 },
  gorillaGlue: { fill: "#4d7c0f", vein: "#d9f99d", breadth: 0.4, leaflets: 7 },
  whiteWidow: { fill: "#6b8f71", vein: "#ffffff", breadth: 0.3, leaflets: 7 },
  durbanPoison: { fill: "#a3e635", vein: "#ecfccb", breadth: 0.2, leaflets: 9 },
  ironHaze: { fill: "#64748b", vein: "#bae6fd", breadth: 0.3, leaflets: 7 },
  sourDiesel: { fill: "#d97706", vein: "#fef3c7", breadth: 0.26, leaflets: 9 },
  granddaddyPurple: { fill: "#7e22ce", vein: "#f5d0fe", breadth: 0.34, leaflets: 7 },
};

/** A fan of leaflets radiating from a stem, longest in the middle. */
function Leaf({ style }: { style: LeafStyle }) {
  const baseX = 16;
  const baseY = 25;
  const count = style.leaflets;
  const spread = count === 9 ? 160 : count === 7 ? 150 : 130;
  const leaflets = Array.from({ length: count }, (_, i) => {
    const t = i / (count - 1) - 0.5; // -0.5..0.5
    const angle = t * spread;
    const length = 15 * (1 - Math.abs(t) * 0.95);
    return { angle, length };
  });
  return (
    <g>
      <line x1={baseX} y1={baseY} x2={baseX} y2={30} stroke={style.fill} strokeWidth={1.6} strokeLinecap="round" />
      {leaflets.map(({ angle, length }, i) => (
        <g key={i} transform={`rotate(${angle} ${baseX} ${baseY})`}>
          <path
            d={`M ${baseX} ${baseY}
                Q ${baseX + length * style.breadth} ${baseY - length * 0.5} ${baseX} ${baseY - length}
                Q ${baseX - length * style.breadth} ${baseY - length * 0.5} ${baseX} ${baseY} Z`}
            fill={style.fill}
            stroke="rgba(0,0,0,0.35)"
            strokeWidth={0.5}
          />
          <line x1={baseX} y1={baseY} x2={baseX} y2={baseY - length * 0.85} stroke={style.vein} strokeWidth={0.45} opacity={0.8} />
        </g>
      ))}
    </g>
  );
}

/** A round badge in the icon's top-right corner with the effect's sign in white. */
function Badge({ kind }: { kind: EffectBadge }) {
  return (
    <g>
      <circle cx={25} cy={7} r={6.4} fill={BADGE_INFO[kind].color} stroke="#0c0a09" strokeWidth={1} />
      {kind === "heal" && <path d="M23.6 3.6 h2.8 v2 h2 v2.8 h-2 v2 h-2.8 v-2 h-2 v-2.8 h2 Z" fill="#fff" />}
      {kind === "regen" && <path d="M25 10.6 C 20.6 7.6, 21.8 3.6, 25 5.6 C 28.2 3.6, 29.4 7.6, 25 10.6 Z" fill="#fff" />}
      {kind === "attack" && (
        <g stroke="#fff" strokeWidth={1.3} strokeLinecap="round">
          <line x1={22} y1={10} x2={28} y2={4} />
          <line x1={21.8} y1={7.6} x2={24.4} y2={10.2} />
        </g>
      )}
      {kind === "defense" && <path d="M25 2.9 L28.6 4.1 V6.8 Q28.6 9.4 25 10.9 Q21.4 9.4 21.4 6.8 V4.1 Z" fill="#fff" />}
      {kind === "shield" && (
        <g fill="none" stroke="#fff" strokeWidth={1.1}>
          <circle cx={25} cy={7} r={3.4} />
          <path d="M23.2 6.2 Q25 4.4 26.8 6.2" />
        </g>
      )}
      {kind === "agility" && <path d="M21.6 4 L24.6 7 L21.6 10 M25.2 4 L28.2 7 L25.2 10" fill="none" stroke="#fff" strokeWidth={1.3} strokeLinecap="round" strokeLinejoin="round" />}
      {kind === "magic" && <path d="M25 2.6 L26.1 5.9 L29.4 7 L26.1 8.1 L25 11.4 L23.9 8.1 L20.6 7 L23.9 5.9 Z" fill="#fff" />}
      {kind === "stamina" && <path d="M26 2.4 L21.8 8 L24.8 8 L23 12.4 L28.4 6.4 L25.3 6.4 Z" fill="#fde047" stroke="#1c1917" strokeWidth="0.5" />}
      {kind === "boost" && <path d="M22 9.6 L25 6.6 L28 9.6 M22 6.4 L25 3.4 L28 6.4" fill="none" stroke="#fff" strokeWidth={1.3} strokeLinecap="round" strokeLinejoin="round" />}
      {kind === "cleanse" && <path d="M22.2 7.2 L24.3 9.4 L28 4.6" fill="none" stroke="#fff" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />}
    </g>
  );
}

export function ItemIcon({ strainId, size = 24, className }: ItemIconProps) {
  const leafStyle = LEAF_STYLES[strainId] ?? LEAF_STYLES.ogKush;
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" className={className} aria-hidden>
      <Leaf style={leafStyle} />
      <Badge kind={effectBadge(strainId)} />
    </svg>
  );
}
