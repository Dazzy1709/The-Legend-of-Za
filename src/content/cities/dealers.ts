// src/content/cities/dealers.ts
// The dealers: where the buds are bought now (there's no Budshop any more). Quiet, hooded men who stand in the out-of-the-way corners
// of every place — five round the capital, inside its wall; two in each town, in Splifford, in Hashenza and in every village — always
// at the same spots, always on the map. Speak to one: a quick word, and his wares (the Dealer's menu); leave, and another word.
// Each is an NPC whose id starts "dealer-" (GameScreen opens the Dealer for them; content/hints counts them as the "shop").

import type { BuildingPlacement, NPCPlacement } from "../../types";
import { HAMLET_SITES, ROAD_HALF_WIDTH, SPLIFFORD_CENTER, TOWN_SITES, distanceToRoad, isWater, type Point } from "../world/geography";
import { villagePlan } from "./towns/villageLayouts";
import { HASHENZA_DEALER_SPOTS } from "../world/hashenza";
import { RING_INNER_EDGE } from "./kushtar/streets";
import { SPLIFFORD } from "./splifford";
import { HAMLET_BUILDINGS, HAMLET_SHOPS, HAMLET_WERKSTAETTEN, TOWN_BUILDINGS } from "./towns";

/** Whether this NPC is a dealer. */
export function isDealer(npcId: string): boolean {
  return npcId.startsWith("dealer-");
}

/** What a dealer says as he's approached, and as you go (one at random each time). */
export const DEALER_GREETINGS = ["Psst. Over here.", "You looking? I got what you need.", "Quiet now. What'll it be?", "Fresh stock. Don't ask where from.", "Keep your voice down. Take a look."];
export const DEALER_FAREWELLS = ["You never saw me.", "Stay green.", "Come back when you're hurting.", "Tell no one.", "Easy, now."];

/** Clear of every building by this much (m), so he stands in the open. */
const CLEARANCE = 2.6;

/** Whether (x, z) is clear of `buildings` (each a rectangle, turned by its facing). */
function clearOf(x: number, z: number, buildings: BuildingPlacement[]): boolean {
  for (const b of buildings) {
    const dx = x - b.position.x;
    const dz = z - b.position.z;
    if (Math.abs(dx) > 40 || Math.abs(dz) > 40) continue;
    const yaw = b.facingYaw ?? 0;
    const lx = dx * Math.cos(yaw) - dz * Math.sin(yaw);
    const lz = dx * Math.sin(yaw) + dz * Math.cos(yaw);
    if (Math.abs(lx) < b.width / 2 + CLEARANCE && Math.abs(lz) < b.depth / 2 + CLEARANCE) return false;
  }
  return true;
}

/**
 * `count` spots round `center`, spread evenly round it (from `bearing`), each as far out as it can be (from `far` in to `near`) where
 * the ground's open — clear of the buildings and off the water: a place's out-of-the-way corners. Each faces back in, toward its middle.
 */
function spotsRound(center: Point, near: number, far: number, count: number, bearing: number, buildings: BuildingPlacement[]): { at: Point; yaw: number }[] {
  const out: { at: Point; yaw: number }[] = [];
  for (let k = 0; k < count; k++) {
    const want = bearing + (k / count) * Math.PI * 2;
    let found: Point | null = null;
    for (let r = far; r >= near && !found; r -= 3) {
      for (const turn of [0, 0.08, -0.08, 0.16, -0.16, 0.26, -0.26, 0.38, -0.38]) {
        const a = want + turn;
        const x = center.x + Math.sin(a) * r;
        const z = center.z + Math.cos(a) * r;
        if (!clearOf(x, z, buildings) || isWater(x, z, 4) || out.some((o) => Math.hypot(o.at.x - x, o.at.z - z) < 12)) continue;
        found = { x, z };
        break;
      }
    }
    if (found) out.push({ at: found, yaw: Math.atan2(center.x - found.x, center.z - found.z) });
  }
  return out;
}

function dealer(id: string, spot: { at: Point; yaw: number }): NPCPlacement {
  return { id, name: "Dealer", title: "Buds, quietly", dialogueTreeId: "dealer-unused", position: { x: spot.at.x, z: spot.at.z }, yaw: spot.yaw, colorHex: "#34d399", skin: "dealer" };
}

/** The capital's five: on the sidewalk along the inside of its wall, well away from its four gates (on the axes). */
const KUSHTAR_DEALERS: NPCPlacement[] = [0.62, 1.95, 2.85, 4.15, 5.55].map((bearing, i) => {
  const r = RING_INNER_EDGE + 1.2;
  const at = { x: Math.sin(bearing) * r, z: Math.cos(bearing) * r };
  return dealer(`dealer-kushtar-${i + 1}`, { at, yaw: Math.atan2(-at.x, -at.z) });
});

const TOWN_DEALERS: NPCPlacement[] = TOWN_SITES.flatMap((t) =>
  spotsRound(t.center, t.flatRadius * 0.35, t.flatRadius * 0.78, 2, t.mainBearing + Math.PI * 0.5, TOWN_BUILDINGS).map((spot, i) => dealer(`dealer-${t.id}-${i + 1}`, spot)),
);

const SPLIFFORD_DEALERS: NPCPlacement[] = spotsRound(SPLIFFORD_CENTER, 18, 66, 2, 0.9, SPLIFFORD.buildings).map((spot, i) => dealer(`dealer-splifford-${i + 1}`, spot));

/**
 * A village's two: one waiting out on its edge, just past its last houses (a quiet word where nobody's looking), and one walking its
 * streets — up and down its longest lane, there and back.
 */
const HAMLET_DEALERS: NPCPlacement[] = HAMLET_SITES.flatMap((h) => {
  const built = [...HAMLET_BUILDINGS, ...HAMLET_SHOPS.buildings, ...HAMLET_WERKSTAETTEN.buildings];
  const out: NPCPlacement[] = [];
  const outside = spotsRound(h.center, h.flatRadius + 6, h.flatRadius + 24, 1, h.roadBearing + Math.PI * 0.5, built).filter((s) => distanceToRoad(s.at.x, s.at.z) > ROAD_HALF_WIDTH + 4);
  const edge = outside[0] ?? spotsRound(h.center, 12, h.flatRadius - 4, 1, h.roadBearing + Math.PI * 0.5, built)[0];
  if (edge) out.push(dealer(`dealer-${h.id}-1`, edge));
  // (The longest of its lanes, kept to the village: the walk's way.)
  const plan = villagePlan(h);
  const lane = [...plan.lanes]
    .map((l) => l.line.filter((p) => Math.hypot(p.x - h.center.x, p.z - h.center.z) < h.flatRadius - 4))
    .sort((a, b) => b.length - a.length)[0];
  const walk = lane && lane.length >= 4 ? lane : null;
  if (walk) out.push({ ...dealer(`dealer-${h.id}-2`, { at: walk[0], yaw: 0 }), walk });
  else {
    const spot = spotsRound(h.center, 12, h.flatRadius - 4, 1, h.roadBearing - Math.PI * 0.5, built)[0];
    if (spot) out.push(dealer(`dealer-${h.id}-2`, spot));
  }
  return out;
});

const HASHENZA_DEALERS: NPCPlacement[] = HASHENZA_DEALER_SPOTS.map((spot, i) => dealer(`dealer-hashenza-${i + 1}`, spot));

/** Every dealer in Eladoria. */
export const DEALERS: NPCPlacement[] = [...KUSHTAR_DEALERS, ...TOWN_DEALERS, ...SPLIFFORD_DEALERS, ...HAMLET_DEALERS, ...HASHENZA_DEALERS];
