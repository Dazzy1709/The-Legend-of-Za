// src/babylon/world/TerrainBuilder.ts
// The ground of the whole world: the flat plateau the capital sits on,
// then wide Skyrim-style wilds — rolling tundra hills and valleys, rising
// into foothills and a ring of snow-capped mountains on the horizon — with
// the river town of Splifford levelled out west of the capital and its
// river carved through the land (content/world/geography.ts).
//
// `sampleTerrainHeight` is the single source of truth for elevation; the
// player, NPCs, buildings, trees and vehicles all stand on it, so the
// visual mesh and gameplay can never drift apart.
//
// Performance: the world is ~2.3 km across, but the mesh is a polar grid
// whose rings are tight near the city (where you walk) and widen with
// distance (where hills and mountains are big and seen through haze) —
// about 50k vertices for the lot, one draw call.

import { heightBlendEdge } from "./HeightBlendEdge";
import { villageFeel, villageWealth } from "../../content/cities/towns/villageLayouts";
import { Color3, Mesh, PBRMaterial, Scene, VertexData } from "@babylonjs/core";
import { applyTriplanarAlbedo } from "./TriplanarAlbedo";
import { applyGroundLayers, setGroundLayers } from "./GroundLayers";
import { createPbrTextureSetMaterial } from "./PbrTextureSet";
import { applyWorldScaledUV } from "./UvUtils";
import { SNOW_GROUND, addSnowCover } from "./SnowCover";
import { CAVE, CAVE_LOWER_MOUTH, CAVE_UPPER_MOUTH, GIANT_BODY, GIANT_BRIDGE, SHRINE, caveAt, giantShape, giantWayAt, onGiantBridge } from "../../content/world/giant";
import { MAINLAND_END, MAIN_BRIDGE, PAVING_HEIGHT, cityBridgeAt, hashenzaGround } from "../../content/world/hashenza";
import { LAGOON, LAGOON_BANK, LAGOON_BASIN_INNER, LAGOON_BASIN_OUTER, LAGOON_DEPTH, LAKE, inLagoonWater, lagoonWaterDistance, lakeShoreDistance, CHANNEL_HALF_END, CHANNEL_HALF_START, SEA_CHANNEL, lagoonShore, lakeShore } from "../../content/world/lagoon";
import { hypot } from "../../content/world/hypot";
import { cityPavingLift } from "../../content/cities/kushtar/streets";
import { pavedLift } from "./pavedGround";
import { inKushtarHouse, kushtarQuarter, kushtarStreetRoom } from "../../content/cities/kushtar/plan";
import { WALL_RADIUS } from "../../content/cities/kushtar/streets";
import { townPavingLift } from "../../content/cities/towns";
import {
  DECK_HEIGHT,
  HARBOR_CENTER,
  HARBOR_RADIUS,
  RIVER_BANK_WIDTH,
  RIVER_DEPTH,
  RIVER_HALF_WIDTH,
  RIVER_LINE,
  SPLIFFORD_BLEND_RADIUS,
  SPLIFFORD_CENTER,
  SPLIFFORD_FLAT_RADIUS,
  TOWN_SITES,
  BATTLE_AREA,
  LOST_RUINS,
  WYVERN_REST,
  inLostRuins,
  RUINS_CAVE,
  RUINS_ROAD,
  RUINS_LAYOUT,
  ruinsHallCeiling,
  ruinsRoadAt,
  HAMLET_SITES,
  HEMPFORD_BRIDGE,
  onHempfordBridge,
  riverVillageBridge,
  type TownSite,
  climateAt,
  distanceToRiver,
  distanceToBrook,
  pondAt,
  nearestOnBrook,
  BROOK_LINE,
  BROOK_HALF_WIDTH,
  BROOK_DEPTH,
  MOAT_DEPTH,
  MOAT_INNER,
  MOAT_LEVEL,
  MOAT_OUTER,
  MOAT_BRIDGE_TOP,
  onMoatBridge,
  inMoat,
  nearestOnRiver,
  isWater,
  COAST_LINE,
  COAST_MAX,
  COAST_RADIUS,
  coastAt,
  distanceToCoast,
  nearestOnLine,
  onDeck,
  distanceToRoad,
  nearRoad,
  ROAD_HALF_WIDTH,
  samplePath,
  PONDS,
  onRiverVillageBridge,
} from "../../content/world/geography";

/** Flat plateau the city sits on. */
export const CITY_RADIUS = 285; // the capital's plateau (its wall stands at ~244)
export { COAST_MAX, COAST_RADIUS, coastAt } from "../../content/world/geography";
/** How deep the sea floor lies, well out from the shore. */
const SEABED = -14;
/** The land starts to feel the coast this far in from it (m; see shoreProfile). */
const SHORE_FROM = -100;
/** How big a piece of the shores' ground is (m). */
const SHORE_PIECE = 320;
/** Nothing of the shores lies nearer the middle than this (a coarse ring's cells needn't be looked at). */
const SHORE_MESH_FROM = 300;
/** The wilds: open country from the city out to here, where it gives way to the shore. */
export const MOUNTAIN_BASE = COAST_RADIUS - 110;
/** World edge: open sea well out from the coast, even off the giant's headland (the Budmobile turns back there). */
export const MAP_RADIUS = Math.ceil(COAST_MAX + 270);

/** Ring spacing of the terrain mesh: fine near the city, coarse far out. */
const INNER_RING_STEP = 4;
const INNER_DETAIL_RADIUS = CITY_RADIUS + 20;
const OUTER_RING_GROWTH = 0.032; // extra metres of ring spacing per metre beyond INNER_DETAIL_RADIUS
const ANGULAR_SEGMENTS = 360;

function hash(x: number, z: number): number {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function valueNoise(x: number, z: number): number {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const xf = x - xi;
  const zf = z - zi;
  const h00 = hash(xi, zi);
  const h10 = hash(xi + 1, zi);
  const h01 = hash(xi, zi + 1);
  const h11 = hash(xi + 1, zi + 1);
  const u = xf * xf * (3 - 2 * xf);
  const v = zf * zf * (3 - 2 * zf);
  return (h00 * (1 - u) + h10 * u) * (1 - v) + (h01 * (1 - u) + h11 * u) * v;
}

export function fbm(x: number, z: number, octaves = 4): number {
  let total = 0;
  let amp = 0.5;
  let freq = 1;
  let max = 0;
  for (let i = 0; i < octaves; i++) {
    total += valueNoise(x * freq, z * freq) * amp;
    max += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return total / max; // 0..1
}

/**
 * The open country's fields of grass (0..1, a field past ~0.66): broad stretches a hundred metres and more across, ragged at the edge —
 * the grass grows thick in them and hardly at all between (GrassBuilder), and the ground under them is greener (groundColor).
 */
export function meadowField(x: number, z: number): number {
  let field = fbm(x * 0.0042 + 71, z * 0.0042 - 33, 3) + (fbm(x * 0.028 + 5, z * 0.028 - 9, 2) - 0.5) * 0.1;
  // (Round a town the land's been kept in grass — pasture and verges, not the bare earth it could be out in the wilds.)
  for (const t of TOWN_SITES) {
    const d = hypot(x - t.center.x, z - t.center.z);
    if (d < t.flatRadius + 130) field += 0.16 * smoothstep(t.flatRadius + 130, t.flatRadius + 50, d);
  }
  return field;
}
/** Which kind of grass grows round (x, z), 0..1: deep green at one end, plain, golden at the other — the land's patchwork. */
export function meadowHue(x: number, z: number): number {
  return fbm(x * 0.0035 - 51, z * 0.0035 + 23, 2);
}

/**
 * Where the land's tall, thick grass grows, 0..1: the woods and round them, and broad green stretches of the open country, its edges wandering. Elsewhere
 * the ground is bare of it — the short light green of the grass ground itself, with a little dirt showing (see landColour, groundLayersAt) — and hardly a flower.
 */
export function furAt(x: number, z: number): number {
  const woods = smoothstep(0.58, 0.64, fbm(x * 0.0026 + 5, z * 0.0026 - 2, 3));
  const greens = smoothstep(0.67, 0.73, fbm(x * 0.0058 + 31, z * 0.0058 - 17, 3) + (fbm(x * 0.04 - 8, z * 0.04 + 3, 2) - 0.5) * 0.09);
  return Math.max(woods, greens);
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** The single source of truth for world elevation at any (x, z): the land, with Splifford, the towns, the hamlets and Hashenza's basin levelled and the water carved in. */
export function sampleTerrainHeight(x: number, z: number): number {
  return carveWater(x, z, landHeight(x, z));
}

/** The land before any water's cut into it. */
function landHeight(x: number, z: number): number {
  // (Splifford levelled last: it stands within the reach of the lagoon's basin and the ruins' — those mustn't drop its ground from under its things.)
  return levelSplifford(x, z, levelRuins(x, z, levelLagoon(x, z, levelHamlets(x, z, levelWyvernRest(x, z, levelBattleArea(x, z, levelTowns(x, z, lowerRoads(x, z, shapeGiant(x, z, naturalHeight(x, z))))))))));
}

/** How far the roads between the places lie under the land beside them (m), and how far out from a road's middle that eases away. */
const ROAD_SUNK = 0.7;
const ROAD_SUNK_REACH = 16;

/**
 * The country roads worn down into the land: a broad, gentle hollow along each road between the places (not in the towns, hamlets,
 * Splifford or the capital — their streets keep their own levels — nor at the bridges, whose decks the roads meet), deepest under
 * the road, easing out to nothing ROAD_SUNK_REACH m off. (The land's mesh is metres to tens of metres across out there: a gentle
 * hollow reads; a narrow trench couldn't be drawn.)
 */
function lowerRoads(x: number, z: number, h: number): number {
  return h - ROAD_SUNK * roadBand(x, z, ROAD_SUNK_REACH);
}

/**
 * How much a point lies in a country road's band (1 on the road, easing to 0 `reach` m off it) — not in the towns, hamlets, Splifford
 * or the capital (their streets keep their own levels), nor at the bridges (whose decks the roads meet).
 */
function roadBand(x: number, z: number, reach: number, cityFrom = 40, cityTo = 140): number {
  const fromCentre = hypot(x, z);
  if (fromCentre < CITY_RADIUS + cityFrom) return 0;
  const road = distanceToRoad(x, z);
  if (road >= reach) return 0;
  let k = smoothstep(reach, ROAD_HALF_WIDTH * 0.6, road) * smoothstep(CITY_RADIUS + cityFrom, CITY_RADIUS + cityTo, fromCentre);
  for (const t of TOWN_SITES) k *= smoothstep(t.flatRadius + 15, t.blendRadius + 30, hypot(x - t.center.x, z - t.center.z));
  for (const s of HAMLET_SITES) k *= smoothstep(s.flatRadius + 5, s.blendRadius + 25, hypot(x - s.center.x, z - s.center.z));
  k *= smoothstep(SPLIFFORD_FLAT_RADIUS + 10, SPLIFFORD_FLAT_RADIUS + 80, hypot(x - SPLIFFORD_CENTER.x, z - SPLIFFORD_CENTER.z));
  for (const b of [HEMPFORD_BRIDGE.west, HEMPFORD_BRIDGE.east, GIANT_BRIDGE.west, GIANT_BRIDGE.east, MAINLAND_END]) k *= smoothstep(25, 70, hypot(x - b.x, z - b.z));
  return k;
}

/** How wide the calm band either side of a country road is (m) — see naturalHeight. */
const ROAD_CALM_REACH = 60; // (36 till 2026-11-27: the land beside the roads nearer their height, further out)

/** The land as nature made it — the city plateau, the wilds' hills, the mountains, the Sleeping Giant. */
export function naturalHeight(x: number, z: number): number {
  const dist = Math.sqrt(x * x + z * z);
  // (Dead level inside the capital's wall — its houses, stalls, carts and barrels all stand on the ground, none half in it or over it;
  // the faint unevenness of the plateau only out past the wall.)
  const city = fbm(x * 0.05, z * 0.05) * 0.25 * smoothstep(WALL_RADIUS - 2, WALL_RADIUS + 20, dist);
  if (dist <= CITY_RADIUS) return city;

  const out = dist - CITY_RADIUS;
  // Open, even country: broad low swells (a few metres from dip to rise) with small bumps on top — easy to cross and to fight on,
  // and cheap to draw. Eases in over the first ~90 m past the plateau so the city edge stays level.
  const ease = smoothstep(0, 90, out);
  // (The whole land a little flatter on 2026-11-27 — the user: nearer the height of the paths: the swells ×0.8, the hills ×0.72.)
  // (And smoother on 2026-12-23 — the user: no sudden heights in a landscape that's flat: the hills lower and longer, their small breaks gone,
  // the knolls swelling up out of the land instead of starting at an edge.)
  const swells = (fbm(x * 0.0085 + 11, z * 0.0085 - 7, 3) - 0.38) * 5.4;
  const bumps = fbm(x * 0.06, z * 0.06, 2) * 0.6;
  // And the hills: long rolling rises, here and there a knoll standing up out of them (a tower on it, as often as not — see WildsBuilder).
  const knoll = Math.max(0, fbm(x * 0.012 - 5, z * 0.012 + 2, 2) - 0.42);
  const rolling = smoothstep(0.26, 0.88, fbm(x * 0.0042 + 3, z * 0.0042 - 9, 3)) * 11 + knoll * knoll * 24;
  // (Along the country roads the land calms — 2026-11-16, the user: the streets went up and down too much: the small bumps gone, the
  // knolls and long rises halved, the swells eased — so a road climbs a hill through a gentle cutting, not over every hump.)
  // (Right from the plateau's edge — out of the gates the roads climbed 11–14 m in the first fifty metres. 2026-11-27.)
  const calm = roadBand(x, z, ROAD_CALM_REACH, 2, 45);
  // (Flatter again on 2026-11-27 — the user: the roads' surface a bit more level: the swells eased 55 %, the long rises 75 %; were 30 % / 50 %.)
  const hills = Math.max(-2, swells) * (1 - 0.55 * calm) + bumps * (1 - calm) + rolling * (1 - 0.75 * calm);
  const land = city * (1 - ease) + hills * ease + giantRock(x, z);
  return shoreProfile(x, z, distanceToCoast(x, z), land);
}

/** The sea's (and the lake's, and the lagoon's) one level. */
const SEA_SURFACE = -1.96;

/**
 * The land's edge, `s` m past the coast (inland: negative): like the coast of a green headland, the turf rising a little toward the edge, then a face of rock
 * down to the water, in places broken down to a low bank or a cove where the land just slopes in. Exactly at the water's level on the coast's own line, so the
 * shore is as smooth as that line is. Past it, the bed shelves away.
 */
function shoreProfile(x: number, z: number, s: number, land: number): number {
  if (s <= SHORE_FROM) return land;
  if (s >= 0) return SEA_SURFACE + (SEABED - SEA_SURFACE) * smoothstep(0, 90, s);
  // How much of a cliff it is here (0: a cove), wandering along the shore; and none where the river comes in.
  const n = fbm(x * 0.0065 + 31, z * 0.0065 - 13, 3);
  let cliff = smoothstep(0.34, 0.6, n);
  const river = distanceToRiver(x, z);
  if (river < 90) cliff *= smoothstep(40, 90, river);
  // (Low all round: the coast's been brought down — the user wanted it flatter — its highest bluffs only a few metres over the water.)
  const top = SEA_SURFACE + 1 + cliff * (2.6 + 3.2 * smoothstep(0.5, 0.75, n));
  // The turf easing up (never down) toward the edge…
  const risen = land + Math.max(0, top - land) * smoothstep(SHORE_FROM, -26, s);
  // …and its face: steep where it's a cliff, a long easy bank where it isn't.
  const width = 56 - cliff * 34;
  if (s <= -width) return risen;
  const u = (s + width) / width; // 0 at the top, 1 at the water
  // (A cliff drops at once and runs out in a little apron at its foot; a bank just slopes.)
  const fall = cliff > 0.5 ? 1 - Math.pow(1 - u, 1.45) : u;
  // (A little rough on the way down.)
  const rough = (fbm(x * 0.09, z * 0.09, 2) - 0.5) * 1.2 * cliff * u * (1 - u) * 4;
  return risen + (SEA_SURFACE - risen) * Math.min(1, fall) + rough;
}

/**
 * The giant as rock: his smooth shape (content/world/giant) broken up into
 * crags, shelves and gullies — rougher the higher up, a few metres at his
 * feet and a dozen or more on his chest. Smoothed away along the way up
 * (the trail, the stair, the cave mouths) and round the shrine, so those
 * keep the ground they were laid out on.
 */
function giantRock(x: number, z: number): number {
  const g = giantShape(x, z);
  if (g <= 0) return 0;
  const way = giantWayAt(x, z);
  const cave = caveAt(x, z);
  const calm = Math.min(
    way ? smoothstep(19, 51, way.d) : 1, // the way runs through calm ground, the crags well back from it
    // (Over the caves too: no gully may cut down into a passage.)
    cave ? smoothstep(cave.w + 8, cave.w + 30, cave.d) : 1,
    smoothstep(SHRINE.radius + 6, SHRINE.radius + 40, hypot(x - SHRINE.x, z - SHRINE.z)),
  );
  if (calm <= 0) return g;
  // Broad crags and shelves (ridged, so there are edges and gullies, not blobs), with finer breaks on top.
  const ridged = 1 - Math.abs(fbm(x * 0.011 + 71, z * 0.011 - 19, 4) * 2 - 1);
  const breaks = fbm(x * 0.045 - 5, z * 0.045 + 33, 3) - 0.5;
  const rough = (ridged - 0.55) * (5 + g * 0.085) + breaks * (2.5 + g * 0.03);
  // Nothing at his very edge (he still rises out of the meadow cleanly).
  return g + rough * calm * smoothstep(4, 30, g);
}

// ---------- The Sleeping Giant (content/world/giant.ts) ----------

/** Half the trail's width, and how far beyond it the ground eases back to the mountainside — wide and gentle, so it reads as a path cut into him, not a gully. */
export const GIANT_WAY_HALF_WIDTH = 5.5;
const GIANT_WAY_BANK = 12;

/** The giant's ground as people made it: level round the shrine on his chest, and cut or banked to the trail and the great stair. */
function shapeGiant(x: number, z: number, h: number): number {
  let out = h;
  const fromShrine = hypot(x - SHRINE.x, z - SHRINE.z);
  if (fromShrine < SHRINE.radius + SHRINE.blend) {
    const keep = smoothstep(SHRINE.radius, SHRINE.radius + SHRINE.blend, fromShrine);
    out = SHRINE.h * (1 - keep) + out * keep;
  }
  const way = giantWayAt(x, z);
  if (way && way.d < GIANT_WAY_HALF_WIDTH + GIANT_WAY_BANK) {
    const keep = smoothstep(GIANT_WAY_HALF_WIDTH, GIANT_WAY_HALF_WIDTH + GIANT_WAY_BANK, way.d);
    // (Out over the meadow from the bridge the way lies on the land as it is: its heights were worked out for land that's since come down, and it stood up from the bridge as a steep mound. It takes over from the land on the way to his feet.)
    const onLand = 1 - smoothstep(70, 240, hypot(x - GIANT_BRIDGE.west.x, z - GIANT_BRIDGE.west.z));
    const path = way.h + (out - way.h) * onLand;
    out = path * (1 - keep) + out * keep;
  }
  return out;
}

/** The bridge's deck at `t` along it (0 west, 1 east): from bank to bank with a gentle hump, as old stone bridges have. */
const BRIDGE_ENDS = [naturalHeight(GIANT_BRIDGE.west.x, GIANT_BRIDGE.west.z), naturalHeight(GIANT_BRIDGE.east.x, GIANT_BRIDGE.east.z)];
export function giantBridgeDeck(t: number): number {
  return BRIDGE_ENDS[0] + (BRIDGE_ENDS[1] - BRIDGE_ENDS[0]) * t + 0.35 + Math.sin(Math.PI * t) * 1.6;
}
/**
 * A deck from bank to bank: each end exactly at the ground (the road's paving) just off it — no step on or off — and a hump high enough
 * everywhere to clear the banks' lips under it (at least `minHump`). Worked out when first asked (the ground isn't ready before).
 */
function bridgeDeck(get: () => { west: { x: number; z: number }; east: { x: number; z: number } } | null, minHump: number): (t: number) => number {
  let p: { a: number; b: number; hump: number } | null = null;
  return (t: number) => {
    if (!p) {
      const br = get();
      if (!br) return 0;
      const at = (s: number) => sampleGroundHeight(br.west.x + (br.east.x - br.west.x) * s, br.west.z + (br.east.z - br.west.z) * s);
      const a = at(-0.012);
      const b = at(1.012);
      let hump = minHump;
      for (let i = 4; i <= 36; i++) {
        const s = i / 40;
        const ground = sampleDrawnTerrainHeight(br.west.x + (br.east.x - br.west.x) * s, br.west.z + (br.east.z - br.west.z) * s);
        hump = Math.max(hump, (ground + 0.5 - (a + (b - a) * s)) / Math.sin(Math.PI * s));
      }
      p = { a, b, hump: Math.min(hump, 4.5) };
    }
    return p.a + (p.b - p.a) * t + Math.sin(Math.PI * t) * p.hump;
  };
}
/** Hempford's bridge, the same old stone (see geography's HEMPFORD_BRIDGE). */
export const hempfordBridgeDeck = bridgeDeck(() => HEMPFORD_BRIDGE, 1.4);

/** The river village's bridge (see geography's riverVillageBridge): Hempford's kind, a little narrower. */
export const riverVillageBridgeDeck = bridgeDeck(riverVillageBridge, 1.6);

// ---------- Splifford and its river (content/world/geography.ts) ----------

/** The village's ground height: the land at its square. */
export const SPLIFFORD_HEIGHT = naturalHeight(SPLIFFORD_CENTER.x, SPLIFFORD_CENTER.z);
/** The top of Splifford's wooden decks (quay, pier, jetty). */
export const SPLIFFORD_DECK_TOP = SPLIFFORD_HEIGHT + DECK_HEIGHT;

/**
 * What people stand on: the ground as it's actually drawn (out in the
 * country the mesh's triangles are big, and the smooth height function
 * runs above them over a crest and below them in a hollow — people set on
 * it float or sink), or a deck where there is one (the harbour's quay and pier).
 */
export function sampleGroundHeight(x: number, z: number, y?: number): number {
  // (In the Lost Haze Ruins' cave, and on its road down: the level they're built to. `y`: where the feet asking are — see ruinsFloorAt.)
  const ruins = ruinsFloorAt(x, z, y);
  if (ruins !== null) return ruins;
  // On a road, its paving: the stones lie a little over the ground (see VillageBuilder's road lines), so people's feet stand on them, not in them.
  const road = nearRoad(x, z) ? distanceToRoad(x, z) : Infinity;
  const drawn = sampleDrawnTerrainHeight(x, z);
  // (In the capital: on its streets, and a curb higher on their sidewalks — see content/cities/kushtar/streets.)
  // (And whatever's laid over the ground as a village's is — a lane's stones, a patch of mud, a square — or a town's streets and sidewalks.)
  const paving = Math.max(x * x + z * z < CITY_RADIUS * CITY_RADIUS ? cityPavingLift(x, z) : townPavingLift(x, z), pavedLift(x, z));
  const ground = drawn + Math.max(paving, road < ROAD_HALF_WIDTH + 0.6 ? ROAD_PAVING_LIFT * Math.min(1, (ROAD_HALF_WIDTH + 0.6 - road) / 0.6) : 0);
  if (onMoatBridge(x, z)) return Math.max(ground, MOAT_BRIDGE_TOP);
  const bridge = onGiantBridge(x, z);
  if (bridge) return Math.max(ground, giantBridgeDeck(bridge.t));
  const hempford = onHempfordBridge(x, z);
  if (hempford) return Math.max(ground, hempfordBridgeDeck(hempford.t));
  const twin = onRiverVillageBridge(x, z);
  if (twin) return Math.max(ground, riverVillageBridgeDeck(twin.t));
  const city = cityGroundHeight(x, z);
  if (city !== null) return Math.max(ground, city);
  return onDeck(x, z) ? Math.max(ground, SPLIFFORD_DECK_TOP) : ground;
}

/**
 * Steeper than this (rise over run, ~39°) nobody walks up — a mountain wall, a cliff, the steepest hillsides (where the ground's
 * drawn as bare rock). Judged over CLIMB_LOOK metres ahead, not one frame's step: sidling up a wall a little at a time, or across it
 * at a slant, it's just as steep.
 */
export const MAX_CLIMB_SLOPE = 0.8;
const CLIMB_LOOK = 0.6;
/** Within this of the way up the Sleeping Giant (m, its middle) — or on any road — the climb's always open (see tooSteepToClimb). */
const WAY_HALF = 4;

/**
 * Whether a step from (fromX, fromZ) toward (toX, toZ) goes up ground too steep to walk. Down, onto something built, along a road
 * or up the mountain's way is always open — a road or a path is never a wall, however it climbs.
 */
export function tooSteepToClimb(fromX: number, fromZ: number, toX: number, toZ: number): boolean {
  const d = hypot(toX - fromX, toZ - fromZ);
  if (d < 1e-4) return false;
  // (Over the Haze Cave the ground's on two levels: no slope to judge from one to the other. Its hall has its walls.)
  if (hypot(toX - RUINS_CAVE.x, toZ - RUINS_CAVE.z) < RUINS_CAVE.radius + RUINS_CAP + 1) return false;
  const x = fromX + ((toX - fromX) / d) * CLIMB_LOOK;
  const z = fromZ + ((toZ - fromZ) / d) * CLIMB_LOOK;
  if (nearRoad(x, z) && distanceToRoad(x, z) < ROAD_HALF_WIDTH + 1) return false;
  const way = giantWayAt(x, z);
  if (way && way.d < WAY_HALF) return false;
  const to = sampleGroundHeight(x, z);
  // (Onto something built — a bridge's deck, a quay, a kerb — is a step up, not a slope: the land itself is what's too steep.)
  if (to - sampleDrawnTerrainHeight(x, z) > 0.08) return false;
  return (to - sampleGroundHeight(fromX, fromZ)) / CLIMB_LOOK > MAX_CLIMB_SLOPE;
}

/** Hashenza's ground (content/world/hashenza): an island's paving, a bridge's deck, or the causeway's — or null off the city. */
export function cityGroundHeight(x: number, z: number): number | null {
  const on = cityBridgeAt(x, z);
  if (on && on.bridge === MAIN_BRIDGE) return causewayDeck(on.t);
  const rel = hashenzaGround(x, z);
  return rel === null ? null : LAKE_LEVEL + rel;
}

/** How far the roads' paving lies over the ground (VillageBuilder draws it there). */
export const ROAD_PAVING_LIFT = 0.09;

/** Where the causeway leaves the mainland, the ground's height (it starts level with it). */
let causewayStart: number | null = null;

/** The causeway's deck `t` of the way from the mainland to the city: down from the shore to the islands' level, with a gentle rise over the strait. */
export function causewayDeck(t: number): number {
  causewayStart ??= sampleTerrainHeight(MAINLAND_END.x, MAINLAND_END.z);
  const end = LAKE_LEVEL + PAVING_HEIGHT;
  // Both ends run level onto the plaza and the arrival square (no slope at either end), the arch rising smoothly between them.
  const ease = t * t * (3 - 2 * t);
  const arch = Math.sin(Math.PI * t);
  return causewayStart + (end - causewayStart) * ease + arch * arch * MAIN_BRIDGE.rise;
}

/** What a hovering vehicle floats over: the ground, a deck or bridge — or, where there's water (the river, the harbour, the moat), its surface. */
export function sampleSurfaceHeight(x: number, z: number): number {
  const ground = sampleGroundHeight(x, z);
  if (inSea(x, z)) return Math.max(ground, LAKE_LEVEL);
  if (!isWater(x, z, 1)) return ground;
  let level = -Infinity;
  if (inMoat(x, z)) level = MOAT_LEVEL;
  if (HARBOR_RADIUS > 0 && hypot(x - HARBOR_CENTER.x, z - HARBOR_CENTER.z) < HARBOR_RADIUS + 1) level = Math.max(level, HARBOR_LEVEL);
  const near = nearestOnRiver(x, z);
  if (near && near.dist < RIVER_HALF_WIDTH + 1) level = Math.max(level, riverLevelAt(near.index, near.t));
  if (inLagoonWater(x, z, 1)) level = Math.max(level, LAKE_LEVEL);
  return Math.max(ground, level);
}

/** The sea round the island: past the shore, where the ground lies under its water (the lake's level — the lagoon opens into it). */
export function inSea(x: number, z: number, margin = 0): boolean {
  const d = hypot(x, z);
  if (d < coastAt(x, z) - 200) return false;
  return sampleTerrainHeight(x, z) < LAKE_LEVEL - margin;
}

/** Open water nobody can walk into (there's no swimming) — the river and harbour, apart from the decks over them, and the sea. */
export function isDeepWater(x: number, z: number): boolean {
  // (The ruins are dry land: the Haze Cave's floor lies under sea level, near enough the coast to count as sea — it stood across the hall as an unseen wall.)
  if (inLostRuins(x, z)) return false;
  if (inSea(x, z, 0.6)) return true;
  // (The brook's shallow: you can wade in it, and jump it.)
  if (distanceToBrook(x, z) < BROOK_HALF_WIDTH + 1.5 && distanceToRiver(x, z) > RIVER_HALF_WIDTH + 2 && !pondAt(x, z, -1)) return false;
  return isWater(x, z, -1.4) && !onDeck(x, z) && !onMoatBridge(x, z) && !onGiantBridge(x, z) && !onHempfordBridge(x, z) && !onRiverVillageBridge(x, z) && cityGroundHeight(x, z) === null; // (Twinbridge's bridge too: left out, the river under it stood across the deck as an unseen wall)
}

/** Splifford sits on level ground, blending back into the hills around it. */
function levelSplifford(x: number, z: number, h: number): number {
  const d = hypot(x - SPLIFFORD_CENTER.x, z - SPLIFFORD_CENTER.z);
  if (d >= SPLIFFORD_BLEND_RADIUS) return h;
  const keep = smoothstep(SPLIFFORD_FLAT_RADIUS, SPLIFFORD_BLEND_RADIUS, d);
  return SPLIFFORD_HEIGHT * (1 - keep) + h * keep;
}

/** Each of the other towns' ground height: the land at its centre. */
/**
 * The land's even now, so a few places stand up out of it — on a broad rise they're seen from a long way off, its slopes easy: Blazeberg
 * on its hill, the Battle Area's ruined city, and every third hamlet (m over the land there).
 */
const TOWN_RISE: Partial<Record<TownSite["id"], number>> = { blazeberg: 16 };
const BATTLE_RISE = 5;
/** How much further than its own reach (m) each levelled place's ground takes to come back to the land round it: a long easy slope, no edge to it. */
const EASE_OUT = { battle: 85, wyvern: 95, hamlet: 60 };
/** How far past its flat radius a hamlet's ground stays level (m: its stray houses stand there), and how far its outskirts rise and sink beyond (m). */
const HAMLET_LEVEL_BEYOND = 18;
const HAMLET_OUTSKIRT_RELIEF = 2;
const TOWN_HEIGHTS = new Map(TOWN_SITES.map((t) => [t.id, naturalHeight(t.center.x, t.center.z) + (TOWN_RISE[t.id] ?? 0)]));

/** A town's ground height (see TOWN_SITES). */
export function townHeight(id: TownSite["id"]): number {
  return TOWN_HEIGHTS.get(id)!;
}

/** The other towns sit on level ground too, each blending back into the land around it. */
function levelTowns(x: number, z: number, h: number): number {
  for (const t of TOWN_SITES) {
    const d = hypot(x - t.center.x, z - t.center.z);
    if (d >= t.blendRadius) continue;
    const keep = smoothstep(t.flatRadius, t.blendRadius, d);
    return TOWN_HEIGHTS.get(t.id)! * (1 - keep) + h * keep;
  }
  return h;
}

/** The Battle Area's ground height: the land at its middle. */
export const BATTLE_HEIGHT = naturalHeight(BATTLE_AREA.center.x, BATTLE_AREA.center.z) + BATTLE_RISE;

/** The Battle Area sits on level ground too, blending back into the land round it. */
function levelBattleArea(x: number, z: number, h: number): number {
  const d = hypot(x - BATTLE_AREA.center.x, z - BATTLE_AREA.center.z);
  if (d >= BATTLE_AREA.blendRadius + EASE_OUT.battle) return h;
  const keep = smoothstep(BATTLE_AREA.flatRadius, BATTLE_AREA.blendRadius + EASE_OUT.battle, d);
  return BATTLE_HEIGHT * (1 - keep) + h * keep;
}

/** The Wyvern's Rest is level too, so the beast's feet meet the ground wherever it treads. */
const WYVERN_HEIGHT = naturalHeight(WYVERN_REST.center.x, WYVERN_REST.center.z);
function levelWyvernRest(x: number, z: number, h: number): number {
  const d = hypot(x - WYVERN_REST.center.x, z - WYVERN_REST.center.z);
  if (d >= WYVERN_REST.blendRadius + EASE_OUT.wyvern) return h;
  const keep = smoothstep(WYVERN_REST.flatRadius, WYVERN_REST.blendRadius + EASE_OUT.wyvern, d);
  return WYVERN_HEIGHT * (1 - keep) + h * keep;
}

/** The Lost Haze Ruins' ground height: the land at its middle (the basin's cut back into the hillside west of it — a cliff there). */
export const RUINS_HEIGHT = naturalHeight(LOST_RUINS.center.x, LOST_RUINS.center.z);

function levelRuins(x: number, z: number, h: number): number {
  const d = hypot(x - LOST_RUINS.center.x, z - LOST_RUINS.center.z);
  if (d >= LOST_RUINS.blendRadius) return h;
  const keep = smoothstep(LOST_RUINS.flatRadius, LOST_RUINS.blendRadius, d);
  const level = (RUINS_HEIGHT + ruinsDunes(x, z, d) + ruinsRipples(x, z, d)) * (1 - keep) + h * keep;
  return carveRuinsCave(x, z, level);
}

/** How far out from the cave's wall the pit it stands in reaches (m) — all of it under the sand's cap over it. */
export const RUINS_CAP = 6;
/** The cave's floor (under the ground of the ruins — see RUINS_CAVE). */
export const RUINS_CAVE_FLOOR = RUINS_HEIGHT - RUINS_CAVE.depth;

/** The road down at `along` its length (0: the cave's mouth): its surface, from the cave's floor up to the ground, eased at both ends. */
export function ruinsRoadHeight(along: number): number {
  const t = Math.max(0, Math.min(1, along / RUINS_ROAD.length));
  return RUINS_CAVE_FLOOR + (RUINS_HEIGHT - RUINS_CAVE_FLOOR) * (t * t * (3 - 2 * t) * 0.25 + t * 0.75);
}

/**
 * The sand's own unevenness all over the basin: low swells and hollows (up to half a metre or so either way), a few strides across —
 * smoothed away round the cave's ground and its road (they keep the levels they're built to).
 */
/** The ground over the cave: a low, smooth hill (a sand mound with the hall under it), rounding off into the basin all round. */
const RUINS_MOUND = { height: 3, top: 7, reach: 24 };
function ruinsMound(x: number, z: number): number {
  return RUINS_MOUND.height * (1 - smoothstep(RUINS_MOUND.top, RUINS_CAVE.radius + RUINS_MOUND.reach, hypot(x - RUINS_CAVE.x, z - RUINS_CAVE.z)));
}

/** The walked surface over the cave, on the hall's roof (the cap — LostRuinsBuilder lays it to this). */
export function ruinsCapHeight(x: number, z: number): number {
  return RUINS_HEIGHT + ruinsMound(x, z);
}

function ruinsRipples(x: number, z: number, d: number): number {
  if (d > LOST_RUINS.blendRadius) return 0;
  const cave = smoothstep(RUINS_CAVE.radius + RUINS_CAP + 2, RUINS_CAVE.radius + RUINS_CAP + 10, hypot(x - RUINS_CAVE.x, z - RUINS_CAVE.z));
  const road = ruinsRoadAt(x, z);
  const clear = road ? smoothstep(RUINS_ROAD.halfWidth + 7, RUINS_ROAD.halfWidth + 10, Math.abs(road.off)) : 1;
  // (Levelled under what's built big and flat: the avenue's paving, the temple's floor, the ring.)
  const L = RUINS_LAYOUT;
  const avenue = Math.abs(z - L.wayZ) < 16 && x > RUINS_ROAD.from.x && x < L.gateX + 10 ? smoothstep(10, 16, Math.abs(z - L.wayZ)) : 1;
  const temple = smoothstep(4, 10, Math.max(Math.abs(x - L.temple.x) - L.temple.w / 2, Math.abs(z - L.temple.z) - L.temple.d / 2));
  const ring = smoothstep(L.ring.r + 3, L.ring.r + 9, hypot(x - L.ring.x, z - L.ring.z));
  const flat = cave * clear * avenue * temple * ring;
  if (flat <= 0) return 0;
  const swell = (fbm(x * 0.045 + 21, z * 0.045 - 8, 3) - 0.5) * 2.6;
  const ripple = Math.sin(x * 0.21 + z * 0.13 + fbm(x * 0.02, z * 0.02, 2) * 4) * 0.12;
  return (swell + ripple) * flat;
}

/**
 * The cave dug into the ground: the land's a low round hill over it; right under the hall it drops to its floor (a pit no wider than
 * the hall, all under the sand's cap — LostRuinsBuilder: wider, the ring round it was a crater that held whoever walked in, unseen under
 * the cap), and the road's trench runs down to it from the east — the ground along the road a little under the road itself (which is
 * built over it), and up again beyond the walls either side.
 */
function carveRuinsCave(x: number, z: number, level: number): number {
  const h = level + ruinsMound(x, z);
  let out = h;
  const dk = hypot(x - RUINS_CAVE.x, z - RUINS_CAVE.z);
  if (dk < RUINS_CAVE.radius + 3) {
    const t = smoothstep(RUINS_CAVE.radius + 1, RUINS_CAVE.radius + 3, dk);
    out = Math.min(out, RUINS_CAVE_FLOOR * (1 - t) + h * t);
  }
  const road = ruinsRoadAt(x, z);
  if (road) {
    const across = smoothstep(RUINS_ROAD.halfWidth + 5.5, RUINS_ROAD.halfWidth + 6.5, Math.abs(road.off)); // (all under the road's broad walls)
    const end = smoothstep(RUINS_ROAD.length, RUINS_ROAD.length + 6, road.along);
    const k = Math.max(across, end);
    out = Math.min(out, (ruinsRoadHeight(road.along) - 0.4) * (1 - k) + h * k);
  }
  return out;
}

/**
 * What's stood on in the cave and on its road (built level — not the drawn ground under them), or null anywhere else. Over the hall
 * there are two levels: `y` (where his feet are) says which — above the hall's roof it's the hill on top; not given, the cave's floor.
 */
export function ruinsFloorAt(x: number, z: number, y?: number): number | null {
  const road = ruinsRoadAt(x, z);
  if (road && road.along >= -0.5 && road.along <= RUINS_ROAD.length && Math.abs(road.off) < RUINS_ROAD.halfWidth + 0.3) return ruinsRoadHeight(road.along) + 0.03;
  const dx = x - RUINS_CAVE.x;
  const dz = z - RUINS_CAVE.z;
  const d2 = dx * dx + dz * dz;
  if (d2 < (RUINS_CAVE.radius + 0.5) ** 2) return y !== undefined && y >= RUINS_HEIGHT - 1 ? ruinsCapHeight(x, z) : RUINS_CAVE_FLOOR + 0.06;
  if (d2 < (RUINS_CAVE.radius + RUINS_CAP) ** 2) return ruinsCapHeight(x, z); // (the pit's rim, under the cap)
  return null;
}

/** The Haze Cave's roof over (x, z), for feet at `y` — a little under the shell, so nothing shows through it — or null with no roof over them there. */
export function ruinsCeilingAt(x: number, z: number, y: number): number | null {
  const roof = ruinsHallCeiling(x, z, RUINS_CAVE_FLOOR, RUINS_HEIGHT - 1, y);
  return roof === null ? null : roof - 0.5;
}

/**
 * Dunes round the ruins: long crests a hundred metres and more apart (the mesh out here is coarse), rising round the basin's edge —
 * none among the ruins themselves, nor round the cave.
 */
function ruinsDunes(x: number, z: number, d: number): number {
  const ring = smoothstep(138, 165, d);
  if (ring <= 0) return 0;
  const cave = smoothstep(RUINS_CAVE.radius + 8, RUINS_CAVE.radius + 26, hypot(x - RUINS_CAVE.x, z - RUINS_CAVE.z));
  const along = ((x * 0.8 + z * 0.6) / 125) * Math.PI * 2 + fbm(x * 0.004 + 3, z * 0.004 - 6, 2) * 5;
  return Math.pow(0.5 + 0.5 * Math.sin(along), 2) * 5 * ring * cave;
}

/** How much the Lost Haze Ruins' sand covers (x, z), 0..1: all its basin, thinning out raggedly past its edge. */
export function ruinsSand(x: number, z: number): number {
  const d = hypot(x - LOST_RUINS.center.x, z - LOST_RUINS.center.z);
  if (d > LOST_RUINS.blendRadius + 40) return 0;
  const edge = d + (fbm(x * 0.018 + 7, z * 0.018 - 3, 3) - 0.5) * 50;
  return 1 - smoothstep(LOST_RUINS.flatRadius + 5, LOST_RUINS.flatRadius + 60, edge);
}

/** Each hamlet's ground height: the land at its middle. */
const HAMLET_HEIGHTS = new Map(HAMLET_SITES.map((h) => [h.id, h.height ?? naturalHeight(h.center.x, h.center.z)]));

/** A hamlet's ground height (see HAMLET_SITES). */
export function hamletHeight(id: string): number {
  return HAMLET_HEIGHTS.get(id)!;
}

/** The hamlets sit on level ground too, blending back into the land round them. */
function levelHamlets(x: number, z: number, h: number): number {
  for (const t of HAMLET_SITES) {
    const d = hypot(x - t.center.x, z - t.center.z);
    if (d >= t.blendRadius + EASE_OUT.hamlet) continue;
    // (Level out past the village's last houses, its strays too; then the land comes back.)
    // (And back to the land as it nears the capital's plateau, whatever its own reach: Twinbridge's level ground ran right up to the
    // west gate, 14 m over the plateau — the road out of the gate climbed a wall. Its houses stand well clear of that. 2026-11-27.)
    const keep = Math.max(smoothstep(t.flatRadius + HAMLET_LEVEL_BEYOND, t.blendRadius + EASE_OUT.hamlet, d), 1 - smoothstep(CITY_RADIUS + 25, CITY_RADIUS + 100, hypot(x, z)));
    // Its outskirts aren't all one slope: here the land rises round it, there it's sunk a little — the village itself stays level.
    const relief = (fbm(x * 0.03 + 17, z * 0.03 - 41, 2) - 0.5) * 2 * HAMLET_OUTSKIRT_RELIEF * Math.sin(Math.PI * keep);
    // (Some villages aren't levelled flat: their outer streets rise and fall a little with the land.)
    const lie = villageFeel(t).uneven ? (fbm(x * 0.045 + 3, z * 0.045 - 8, 2) - 0.5) * 3.2 * smoothstep(t.flatRadius * 0.45, t.flatRadius, d) * (1 - keep) : 0;
    h = HAMLET_HEIGHTS.get(t.id)! * (1 - keep) + h * keep + relief + lie; // (and on to the next: where two reach the same ground, no step between them)
  }
  return h;
}

/**
 * The water surface along the river, one value per point of RIVER_LINE:
 * just under the lowest ground nearby (so it never floods its banks),
 * smoothed so it runs gently downhill rather than in steps.
 */
const RAW_RIVER_LEVELS: number[] = (() => {
  const ground = RIVER_LINE.map((p) => levelSplifford(p.x, p.z, naturalHeight(p.x, p.z)));
  const lowest = ground.map((_, i) => Math.min(...ground.slice(Math.max(0, i - 7), i + 8)));
  // Averaging the neighbours' lows can't rise above this point's own ground (each of those lows already counts it).
  return lowest.map((_, i) => {
    const near = lowest.slice(Math.max(0, i - 5), i + 6);
    return near.reduce((a, b) => a + b, 0) / near.length - 0.9;
  });
})();

/**
 * The water of the Long Lake, the lagoon, the channel and the sea past it
 * (content/world/lagoon): one level — the river's where it flows in, or
 * under the lowest of the lake's shore, whichever is lower.
 */
export const LAKE_LEVEL = SEA_SURFACE;

/** The river's water down its course — easing down to the lake's level over its last stretch, so the two meet flat. */
const RIVER_LEVELS: number[] = RAW_RIVER_LEVELS.map((level, i) => {
  // (Into the lake at the lake's level; out of the sea on the north shore at the sea's.)
  const p = RIVER_LINE[i];
  const shore = Math.min(lakeShoreDistance(p.x, p.z), coastAt(p.x, p.z) - hypot(p.x, p.z));
  if (shore > 220) return level;
  return level + (LAKE_LEVEL - level) * smoothstep(220, 0, shore);
});
// (Never steeper than ~3 % along its course, either way: where the land beside it fell away fast — by Splifford's old place, since it
// moved — the water ran down a ramp. Only ever lowered, so it stays down in its channel.)
for (let i = 1; i < RIVER_LEVELS.length; i++) RIVER_LEVELS[i] = Math.min(RIVER_LEVELS[i], RIVER_LEVELS[i - 1] + 0.12);
for (let i = RIVER_LEVELS.length - 2; i >= 0; i--) RIVER_LEVELS[i] = Math.min(RIVER_LEVELS[i], RIVER_LEVELS[i + 1] + 0.12);

/** The river's water height at a spot along it (segment `index`, `t` of the way to the next point). */
export function riverLevelAt(index: number, t: number): number {
  const a = RIVER_LEVELS[index];
  const b = RIVER_LEVELS[Math.min(RIVER_LEVELS.length - 1, index + 1)];
  return a + (b - a) * t;
}

// A village on both banks stands a little over its river's water, levelled to just over it — so the water lies down in its channel
// between the two halves, never up over their streets. (Set here, once the river's levels are known: nothing's asked a hamlet's height yet.)
for (const h of HAMLET_SITES) {
  if (!h.river || h.height !== undefined) continue;
  const near = nearestOnLine(RIVER_LINE, h.river.point.x, h.river.point.z);
  HAMLET_HEIGHTS.set(h.id, riverLevelAt(near.index, near.t) + 1.5);
}

/** The harbour's water: the river's, where the harbour opens off it. */
export const HARBOR_LEVEL = (() => {
  const near = nearestOnLine(RIVER_LINE, HARBOR_CENTER.x, HARBOR_CENTER.z);
  return riverLevelAt(near.index, near.t);
})();

/** A riverbed (or harbour basin) shape: the bed under the water, then a bank sloping up to the land. */
function bedProfile(d: number, halfWidth: number, level: number, land: number): number {
  if (d < halfWidth) {
    const u = d / halfWidth;
    return level - RIVER_DEPTH * (1 - u * u);
  }
  return level + (land - level) * smoothstep(halfWidth, halfWidth + RIVER_BANK_WIDTH, d);
}

/** The river's graben: its walls rise this far (m) out from the water's edge, to a lip this high over the water. */
const RIVER_WALL = 2.4;
const RIVER_RIM = 0.95;

/**
 * The big river runs in a graben: a bed deepening to the middle under the water; at the water's edge a short, steep wall up to a lip
 * well above the water (where the land lies lower than that, banked up to it) — so the water always sits down in its channel and
 * never shows spilling over flat ground; and from the lip the bank eases back to the land as it was.
 */
function riverChannel(d: number, level: number, land: number): number {
  if (d < RIVER_HALF_WIDTH) {
    const u = d / RIVER_HALF_WIDTH;
    return level - RIVER_DEPTH * (1 - u * u * u);
  }
  const lip = level + RIVER_RIM;
  if (d < RIVER_HALF_WIDTH + RIVER_WALL) return level + (Math.max(lip, Math.min(land, lip + 2)) - level) * smoothstep(RIVER_HALF_WIDTH, RIVER_HALF_WIDTH + RIVER_WALL, d);
  const top = Math.max(lip, Math.min(land, lip + 2));
  return top + (land - top) * smoothstep(RIVER_HALF_WIDTH + RIVER_WALL, RIVER_HALF_WIDTH + RIVER_WALL + RIVER_BANK_WIDTH, d);
}

/**
 * Hashenza's lagoon lies in a wide, low basin: the land round it is brought down to a little above the water (keeping a hint of its
 * rise and fall) out to LAGOON_BASIN_INNER, and eases back up to the land as it was by LAGOON_BASIN_OUTER — so the mountains stand
 * well back from the city. Only ever lowered, never raised.
 */
function levelLagoon(x: number, z: number, h: number): number {
  const d = hypot(x - LAGOON.x, z - LAGOON.z);
  if (d >= LAGOON_BASIN_OUTER) return h;
  const low = LAKE_LEVEL + 2.5 + Math.max(0, h - LAKE_LEVEL) * 0.05;
  const keep = smoothstep(LAGOON_BASIN_INNER, LAGOON_BASIN_OUTER, d);
  return Math.min(h, low + (h - low) * keep);
}

/** How far the Long Lake's shore shelves down to its water. */
const LAKE_STRAND = 80;
/** How high the land stands over the lake's and lagoon's water right at their shore (m). */
const SHORE_LIP = 0.12;

/** Steep short banks for the moat — the wall stands just inside it, the plateau's edge just outside. */
const MOAT_BANK = 3;

/** The brook's banks: from its water's edge they rise over this far (m) to the land; its water lies BROOK_LIP under the lower bank. */
export const BROOK_BANK = 2.6;
export const BROOK_LIP = 0.4;
/**
 * The brook's water level at each of its points: under the lower of its two banks (it runs along hillsides too — cut level into the
 * slope, the high side's bank steeper), evened out along it.
 */
export const BROOK_LEVELS: number[] = (() => {
  const n = BROOK_LINE.length;
  const raw = BROOK_LINE.map((p, i) => {
    const prev = BROOK_LINE[Math.max(0, i - 1)];
    const next = BROOK_LINE[Math.min(n - 1, i + 1)];
    const len = hypot(next.x - prev.x, next.z - prev.z) || 1;
    const nx = -(next.z - prev.z) / len;
    const nz = (next.x - prev.x) / len;
    const centre = landHeight(p.x, p.z);
    let low = centre;
    for (const o of [BROOK_HALF_WIDTH, BROOK_HALF_WIDTH + BROOK_BANK * 0.5])
      for (const side of [-1, 1]) low = Math.min(low, landHeight(p.x + nx * o * side, p.z + nz * o * side));
    // (Under the lower bank — but on a hillside never more than a metre into it: there the low bank's banked up into a lip instead.)
    return Math.min(centre - 0.3, Math.max(low - BROOK_LIP, centre - 1));
  });
  // (Evened out along it.)
  return raw.map((_, i) => {
    let sum = 0;
    let k = 0;
    for (let j = Math.max(0, i - 3); j <= Math.min(n - 1, i + 3); j++, k++) sum += raw[j];
    return sum / k;
  });
})();
/** The brook's level at (x, z) and how far from its middle (null: not by it). */
function brookAt(x: number, z: number): { d: number; level: number } | null {
  const n = nearestOnBrook(x, z);
  if (!n || n.dist >= BROOK_HALF_WIDTH + BROOK_BANK) return null;
  const a = BROOK_LEVELS[n.index];
  const b = BROOK_LEVELS[Math.min(BROOK_LEVELS.length - 1, n.index + 1)];
  return { d: n.dist, level: a + (b - a) * n.t };
}
/** The brook's channel at (x, z), cut into land `h`: its bed under the water, then its bank up to the land — none under a road. */
function brookBed(x: number, z: number, h: number): number {
  const at = brookAt(x, z);
  if (!at) return h;
  const k = smoothstep(ROAD_HALF_WIDTH + 1.5, ROAD_HALF_WIDTH + 6, distanceToRoad(x, z));
  if (k <= 0) return h;
  const { d, level } = at;
  let y: number;
  if (d < BROOK_HALF_WIDTH) y = level - (BROOK_DEPTH - BROOK_LIP) * (1 - (d / BROOK_HALF_WIDTH) ** 2);
  else {
    // Up from the water's edge to the bank's top (the land — or, where the land lies low, a lip a hand over the water), then back to the land.
    const top = Math.max(h, level + BROOK_LIP * 0.6);
    const mid = BROOK_HALF_WIDTH + BROOK_BANK * 0.55;
    y = level + (top - level) * smoothstep(BROOK_HALF_WIDTH, mid, d);
    y += (h - y) * smoothstep(mid, BROOK_HALF_WIDTH + BROOK_BANK, d);
  }
  return h + (y - h) * k;
}
/** How far the brook's channel is cut down under the land at (x, z) (0: not at all). */
export function brookCut(x: number, z: number): number {
  const h = landHeight(x, z);
  return h - brookBed(x, z, h);
}
/** The brook's water level at its point `i`. */
export function brookLevel(i: number): number {
  return BROOK_LEVELS[i];
}

function carveWater(x: number, z: number, h: number): number {
  let out = h;
  const r = hypot(x, z);
  if (r > MOAT_INNER - MOAT_BANK && r < MOAT_OUTER + MOAT_BANK) {
    const mid = (MOAT_INNER + MOAT_OUTER) / 2;
    const half = (MOAT_OUTER - MOAT_INNER) / 2;
    const d = Math.abs(r - mid);
    const bed = d < half ? MOAT_LEVEL - MOAT_DEPTH * (1 - (d / half) ** 2) : MOAT_LEVEL + (h - MOAT_LEVEL) * smoothstep(half, half + MOAT_BANK, d);
    out = Math.min(out, bed);
  }
  const harbor = hypot(x - HARBOR_CENTER.x, z - HARBOR_CENTER.z);
  if (HARBOR_RADIUS > 0 && harbor < HARBOR_RADIUS + RIVER_BANK_WIDTH) out = Math.min(out, bedProfile(harbor, HARBOR_RADIUS, HARBOR_LEVEL, h));
  const near = nearestOnRiver(x, z);
  if (near && near.dist < RIVER_HALF_WIDTH + RIVER_WALL + RIVER_BANK_WIDTH + 4) {
    // (Its banks wander a little, each its own way — no ruled line — on top of its bends.)
    const bank = fbm(x * 0.021 + 7, z * 0.021 - 3, 2) * 9 - 4.5 + (fbm(x * 0.08, z * 0.08, 2) - 0.5) * 1.6;
    const channel = riverChannel(Math.max(0, near.dist + bank * smoothstep(4, 14, near.dist)), riverLevelAt(near.index, near.t), h);
    // (Cut down into the land — or, where the land lies low, banked up into a lip the water can't spill over.)
    // (Its lip stands up out of the land — not out of the sea, past where the land ends.)
    out = channel > out && near.dist > RIVER_HALF_WIDTH && distanceToCoast(x, z) < -40 ? channel : Math.min(out, channel);
  }
  // The brook (a narrow channel under short steep banks) and the ponds (a bowl in the land) — but never under a road: there the brook runs under it.
  out = brookBed(x, z, out);
  for (const p of PONDS) {
    const d = hypot(x - p.x, z - p.z);
    if (d < p.r + 10) out = Math.min(out, h - 2.4 * (1 - smoothstep(p.r * 0.55, p.r + 10, d)));
  }
  // The Long Lake, Hashenza's lagoon and the channel to the sea: deepening away from the shore, the banks sloping up to the land.
  // (The lake's own shore shelves gently down to it over a broad strand; the lagoon and the channel lie in the mountains, under steep banks.)
  const water = lagoonWaterDistance(x, z);
  if (water < LAKE_STRAND) {
    const bank = lakeShoreDistance(x, z) <= water + 1 ? LAKE_STRAND : LAGOON_BANK;
    if (water < bank) {
      // (One profile across the shore, no step: a hand's breadth over the water right at the shore, shelving down quickly at first and
      // more gently further out — and up to the land behind. Till 2026-11-27 the shore itself lay a metre under the water and the land
      // only came up out of it 10–20 m inland — so the water's edge ran wherever it crossed the land's big triangles, in zigzags.)
      const lip = LAKE_LEVEL + SHORE_LIP;
      const bed =
        water < 0
          ? lip - (LAGOON_DEPTH + SHORE_LIP) * (1 - (1 - Math.min(1, -water / 40)) ** 2)
          : lip + Math.max(0, h - lip) * (1 - (1 - Math.min(1, water / bank)) ** 1.6);
      out = Math.min(out, bed);
    }
  }
  return out;
}

// Ground tints, multiplied over the ground texture. The city plateau
// keeps the texture as it is; the wilds go a muted tundra olive (drier
// gold in patches), steep slopes and high ground turn to bare rock, and
// the peaks to snow.
const PLATEAU = new Color3(1, 1, 1);
// The wilds use a grass texture, tinted toward muted Skyrim tundra.
const TUNDRA = new Color3(0.86, 1.05, 0.72); // (lighter than it was over leafy_grass: grass_ground is a darker, drier photo)
const DRY_GRASS = new Color3(1.05, 0.95, 0.68);
const ROCK = new Color3(0.82, 0.8, 0.8);
const GIANT_STONE = new Color3(1, 0.98, 0.95);
/** Roughly where the giant's spine runs (he lies north–south): east of it his flank falls east, west of it west. */
const GIANT_SPINE_X = -960;
/** Snow is drawn by SnowCover (vertex alpha); under it, the tint goes neutral. */
const SNOW = new Color3(1, 1, 1);
// The towns' climates (geography's climateAt): golden-dry, lush, autumn.
const DRY_GOLD = new Color3(1.16, 1.04, 0.7);
const LUSH = new Color3(0.68, 1.02, 0.58);
const AUTUMN = new Color3(1.08, 0.92, 0.62);
const AUTUMN_RUST = new Color3(1.16, 0.82, 0.54);
const SAND = new Color3(1.3, 1.1, 0.78);
const MEADOW_GREEN = new Color3(0.74, 1.02, 0.6);
/** The open ground with no tall grass on it: the grass ground's own light, slightly dry green. */
const FAIR_GREEN = new Color3(1.12, 1.22, 0.72);
const SCORCHED = new Color3(0.4, 0.37, 0.34);
const VILLAGE_EARTH = new Color3(1.5, 1.12, 0.72);
const TERRAIN_TEXTURE_TILE_SIZE = 9; // metres one repeat of the ground texture covers
const WILDS_TEXTURE_TILE_SIZE = 6;
/** The plateau mesh (city ground texture) covers the rings out to here; the wilds mesh (grass) from here on. */
const PLATEAU_MESH_RADIUS = 0; // (none now: the capital stands on the land's own ground — see groundLayersAt)

/** The ground's tint at a point, and how much snow lies there (see SnowCover). */
function groundColor(x: number, z: number, h: number, slopeUp: number): [Color3, number] {
  const dist = hypot(x, z);
  const wild = 1; // (the capital's ground is the land's own now — grass, its earth and mud worn through it, as a village's)
  let grass = Color3.Lerp(TUNDRA, DRY_GRASS, smoothstep(0.45, 0.7, fbm(x * 0.02 + 40, z * 0.02 - 40, 3)));
  // The land's patchwork (meadowHue): greener stretches and golden ones — and the fields, greener still, under their thick grass.
  const hue = meadowHue(x, z);
  grass = Color3.Lerp(grass, MEADOW_GREEN, smoothstep(0.5, 0.36, hue) * 0.6);
  grass = Color3.Lerp(grass, DRY_GOLD, smoothstep(0.52, 0.66, hue) * 0.4);
  grass = Color3.Lerp(grass, MEADOW_GREEN, smoothstep(0.58, 0.68, meadowField(x, z)) * 0.55);
  grass = Color3.Lerp(grass, FAIR_GREEN, (1 - furAt(x, z)) * 0.8);
  // (The capital's own country: the greenest, its meadows kept.)
  grass = Color3.Lerp(grass, MEADOW_GREEN, smoothstep(CITY_RADIUS + 480, CITY_RADIUS + 40, dist) * 0.5);
  // (A village's own ground: trodden, more earth than green.)
  for (const h of HAMLET_SITES) grass = Color3.Lerp(grass, VILLAGE_EARTH, smoothstep(h.flatRadius + 14, h.flatRadius - 4, hypot(x - h.center.x, z - h.center.z)) * 0.72);
  // (The capital's too — less so round the castle, where the yards are kept.)
  // (Kept green: the yards and verges of a well-kept city, the noble quarter's lawns greenest.)
  if (dist < CITY_RADIUS) {
    const inside = smoothstep(CITY_RADIUS, WALL_RADIUS - 10, dist);
    const quarter = kushtarQuarter(x, z);
    if (quarter === "farm") {
      // (The farmers' quarter less green: its grass dry and golden, in broad patches — trodden, grazed, cut for hay.)
      const dry = 0.55 + 0.45 * smoothstep(0.35, 0.65, fbm(x * 0.03 + 21, z * 0.03 - 17, 3));
      grass = Color3.Lerp(grass, DRY_GRASS, inside * dry * 0.75);
      grass = Color3.Lerp(grass, VILLAGE_EARTH, inside * 0.14);
    } else {
      grass = Color3.Lerp(grass, MEADOW_GREEN, inside * (quarter === "noble" ? 0.6 : 0.42));
      grass = Color3.Lerp(grass, VILLAGE_EARTH, inside * (quarter === "noble" ? 0.04 : 0.12));
    }
  }
  let c = Color3.Lerp(PLATEAU, grass, wild);
  // Rock where it's steep, or high (greyed down from the grass texture).
  const rockiness = Math.max(smoothstep(0.88, 0.7, slopeUp), smoothstep(55, 95, h));
  c = Color3.Lerp(c, ROCK, rockiness * wild);
  // The Sleeping Giant is bare stone from his feet up (drawn with a rock face of its own — see buildGiantGround): its own greys, lighter and darker in bands.
  const giant = smoothstep(8, 34, giantShape(x, z));
  if (giant > 0) c = Color3.Lerp(c, GIANT_STONE.scale(0.82 + fbm(x * 0.05 + 3, z * 0.05 - 8, 3) * 0.36), giant);
  // The Lost Haze Ruins' sand (drawn with a sand skin of its own — see buildRuinsSand — the ground under it tinted to match), and the
  // beaches all round the coast.
  const sand = ruinsSand(x, z); // (the beaches by the water are their own ground now — see groundLayersAt)
  if (sand > 0) c = Color3.Lerp(c, SAND, sand * (1 - rockiness * 0.5));
  // The climate round a town.
  const { climate, weight } = climateAt(x, z);
  let snow = 0;
  if (climate === "dry") c = Color3.Lerp(c, DRY_GOLD, weight * (1 - rockiness * 0.6));
  else if (climate === "humid") c = Color3.Lerp(c, LUSH, weight * (1 - rockiness * 0.6));
  else if (climate === "autumn") c = Color3.Lerp(c, Color3.Lerp(AUTUMN, AUTUMN_RUST, fbm(x * 0.03 - 9, z * 0.03 + 4, 2)), weight * (1 - rockiness * 0.6));
  else if (climate === "snow") snow = smoothstep(0.05, 0.55, weight) * (0.85 + 0.15 * smoothstep(0.6, 0.9, slopeUp)); // (deep, and lying further out round the snow town)
  // Snow caps, thinner on steep faces.
  snow = Math.max(snow, smoothstep(140, 185, h) * smoothstep(0.55, 0.8, slopeUp));
  c = Color3.Lerp(c, SNOW, snow);
  // The wyvern's rest: burnt black by its fire, the snow melted off it but for patches towards the edge.
  const burnt = smoothstep(WYVERN_REST.flatRadius + 6, WYVERN_REST.radius - 34, hypot(x - WYVERN_REST.center.x, z - WYVERN_REST.center.z) + (fbm(x * 0.05 + 7, z * 0.05 - 3, 3) - 0.5) * 60);
  if (burnt > 0) {
    c = Color3.Lerp(c, SCORCHED.scale(0.7 + fbm(x * 0.09 - 4, z * 0.09 + 6, 3) * 0.8), burnt);
    snow *= 1 - burnt;
  }
  return [c, snow];
}

/**
 * How much of each of the wilds' grounds lies at (x, z) over the grass (see GroundLayers): brown mud — all of it at the capital's
 * edge (its own ground runs on out, fading), along the roads' verges, more in the dry country, and in broad patches off the fields of
 * grass; rocky ground up on the rises (the raised towns and hamlets, the Battle Area, the giant's foot); and sand in a strip where the
 * land meets the water — the river, the Long Lake, the sea (not round Hashenza's lagoon). Each fades smoothly into the next.
 */
/** The land's local average height, on a coarse grid (built once, when first asked): how far a spot stands over the land round about. */
const RELIEF_CELL = 32;
const RELIEF_SIDE = Math.ceil((MAP_RADIUS * 2) / RELIEF_CELL) + 1;
let reliefMean: Float32Array | null = null;
function localMean(x: number, z: number): number {
  if (!reliefMean) {
    const raw = new Float32Array(RELIEF_SIDE * RELIEF_SIDE);
    for (let j = 0; j < RELIEF_SIDE; j++) for (let i = 0; i < RELIEF_SIDE; i++) raw[j * RELIEF_SIDE + i] = sampleTerrainHeight(i * RELIEF_CELL - MAP_RADIUS, j * RELIEF_CELL - MAP_RADIUS);
    // (Averaged over ~2 cells each way — about 70 m round.)
    const mean = new Float32Array(raw.length);
    for (let j = 0; j < RELIEF_SIDE; j++)
      for (let i = 0; i < RELIEF_SIDE; i++) {
        let sum = 0;
        let n = 0;
        for (let b = -2; b <= 2; b++)
          for (let a = -2; a <= 2; a++) {
            const ii = i + a;
            const jj = j + b;
            if (ii < 0 || jj < 0 || ii >= RELIEF_SIDE || jj >= RELIEF_SIDE) continue;
            sum += raw[jj * RELIEF_SIDE + ii];
            n++;
          }
        mean[j * RELIEF_SIDE + i] = sum / n;
      }
    reliefMean = mean;
  }
  const fx = Math.min(RELIEF_SIDE - 1.001, Math.max(0, (x + MAP_RADIUS) / RELIEF_CELL));
  const fz = Math.min(RELIEF_SIDE - 1.001, Math.max(0, (z + MAP_RADIUS) / RELIEF_CELL));
  const i = Math.floor(fx);
  const j = Math.floor(fz);
  const u = fx - i;
  const v = fz - j;
  const m = reliefMean;
  const a = m[j * RELIEF_SIDE + i] + (m[j * RELIEF_SIDE + i + 1] - m[j * RELIEF_SIDE + i]) * u;
  const b = m[(j + 1) * RELIEF_SIDE + i] + (m[(j + 1) * RELIEF_SIDE + i + 1] - m[(j + 1) * RELIEF_SIDE + i]) * u;
  return a + (b - a) * v;
}

export function groundLayersAt(x: number, z: number, h: number): [number, number, number, number] {
  const dist = hypot(x, z);
  const field = smoothstep(0.62, 0.7, meadowField(x, z));
  let mud = smoothstep(0.66, 0.76, fbm(x * 0.0055 + 17, z * 0.0055 - 41, 3)) * 0.4 * (1 - field); // (bare ground only here and there: it's grass country)
  const { climate, weight } = climateAt(x, z);
  if (climate === "dry") mud = Math.min(1, mud + weight * 0.4);
  else if (climate === "humid") mud *= 1 - weight * 0.5;
  // Where no tall grass grows: a little dirt showing through, here and there. Round the places people live, and it isn't green, patches of worn dirt and mud.
  const bare = 1 - furAt(x, z);
  if (bare > 0.02) {
    mud = Math.max(mud, smoothstep(0.54, 0.68, fbm(x * 0.024 + 71, z * 0.024 - 13, 3)) * 0.42 * bare);
    let lived = 0;
    for (const h of HAMLET_SITES) lived = Math.max(lived, smoothstep(h.flatRadius + 130, h.flatRadius + 25, hypot(x - h.center.x, z - h.center.z)));
    for (const t of TOWN_SITES) lived = Math.max(lived, smoothstep(t.blendRadius + 170, t.blendRadius + 20, hypot(x - t.center.x, z - t.center.z)));
    if (lived > 0) mud = Math.max(mud, smoothstep(0.46, 0.6, fbm(x * 0.033 - 5, z * 0.033 + 19, 3)) * 0.95 * bare * lived);
  }
  if (nearRoad(x, z)) mud = Math.max(mud, smoothstep(ROAD_HALF_WIDTH + 4, ROAD_HALF_WIDTH + 0.5, distanceToRoad(x, z)) * 0.55);
  // The capital's own ground, as a village's: worn earth with the grass coming through — more of it the poorer the quarter, and worn
  // most along its streets.
  if (dist < CITY_RADIUS + 450) mud *= 1 - 0.7 * smoothstep(CITY_RADIUS + 450, CITY_RADIUS + 60, dist) * smoothstep(CITY_RADIUS + 10, CITY_RADIUS + 40, dist);
  if (dist < WALL_RADIUS + 4) {
    const quarter = kushtarQuarter(x, z);
    const share = quarter === "farm" ? 0.36 : quarter === "craft" ? 0.26 : quarter === "trade" ? 0.18 : 0.05; // (subtle: a little bare earth here and there)
    const patch = smoothstep(0.38, 0.64, fbm(x * 0.06 + 13, z * 0.06 - 7, 2));
    // (None worn in beside the streets: the earth showing at a street's edge read as mud spilling onto it — and none within a few metres of one.)
    const worn = 0;
    const offStreet = smoothstep(1.5, 5, kushtarStreetRoom(x, z));
    let quarterMud = share * (0.25 + 0.75 * patch);
    if (quarter === "farm") {
      // The farmers' quarter dirtier (the user, 2026-11-27): broad soft patches of trodden earth and mud between the houses, ragged at their
      // edges, and the yards round the houses worn bare — still kept off the streets themselves (see offStreet), and still grass between.
      const broad = smoothstep(0.34, 0.6, fbm(x * 0.028 + 5, z * 0.028 - 11, 3));
      const ragged = smoothstep(0.38, 0.64, fbm(x * 0.12 - 3, z * 0.12 + 7, 2));
      const yard = inKushtarHouse(x, z, 4.5) ? 0.55 + 0.25 * ragged : 0;
      quarterMud = Math.max(quarterMud, (0.2 + 0.8 * broad) * (0.5 + 0.5 * ragged) * 0.85, yard);
    }
    mud = Math.max(mud, Math.max(quarterMud * offStreet, worn) * smoothstep(WALL_RADIUS + 4, WALL_RADIUS - 4, dist));
    mud *= offStreet + (1 - offStreet) * smoothstep(WALL_RADIUS - 4, WALL_RADIUS + 4, dist); // (whatever else lay there too)
  }
  // (Only up on the rises: a crest or knoll well over the land round about, and the high ground of the hills — not every field that
  // happens to lie a few metres up.)
  const relief = h - localMean(x, z);
  let rocky = Math.max(smoothstep(3.2, 7.5, relief), smoothstep(34, 52, h)) * (0.5 + 0.5 * fbm(x * 0.03 - 7, z * 0.03 + 3, 2));
  // (The turf on top of the sea cliffs is green to its edge — their faces are rock by their steepness — like the land's edge anywhere: no mud, no bare stone.)
  const fromCoast = distanceToCoast(x, z);
  if (fromCoast > -240 && fromCoast < 0) {
    const edge = smoothstep(-240, -90, fromCoast);
    rocky *= 1 - edge;
    mud *= 1 - edge;
  }
  // (Not on a town's own banks: people live there, the ground's turf and trodden earth — a bare rock slope right up to its wall looked dug out.)
  for (const t of TOWN_SITES) {
    const d = hypot(x - t.center.x, z - t.center.z);
    if (d < t.blendRadius + 60) {
      rocky *= 1 - 0.92 * smoothstep(t.blendRadius + 60, t.blendRadius, d);
      if (d > t.flatRadius - 2) mud *= 0.45 + 0.55 * smoothstep(0.42, 0.62, fbm(x * 0.05 + 3, z * 0.05 - 9, 2));
    }
  }
  // A village's own ground, rich or poor and however near the capital: worn earth with the grass coming through.
  for (const h of HAMLET_SITES) {
    const d = hypot(x - h.center.x, z - h.center.z);
    // (A well-off village's ground is mostly green — its yards and verges kept — a poor one's worn to earth.)
    if (d < h.flatRadius + 14) mud = Math.max(mud, smoothstep(h.flatRadius + 14, h.flatRadius - 2, d) * (0.3 + 0.6 * smoothstep(0.38, 0.62, fbm(x * 0.06 + 13, z * 0.06 - 7, 2))) * (1 - 0.7 * villageWealth(h)));
  }
  // Bare wet earth along the brook and round the ponds, giving way to the grass up their banks.
  const brookD = distanceToBrook(x, z);
  if (brookD < BROOK_HALF_WIDTH + 9) mud = Math.max(mud, 0.9 * (1 - smoothstep(BROOK_HALF_WIDTH + 1.2, BROOK_HALF_WIDTH + 8, brookD)));
  for (const p of PONDS) {
    const d = hypot(x - p.x, z - p.z);
    if (d < p.r + 12) mud = Math.max(mud, 0.9 * (1 - smoothstep(p.r + 1, p.r + 11, d)));
  }
  let sand = 0;
  const river = distanceToRiver(x, z);
  // (A narrow strip — but out where the land's mesh is coarse its cells are tens of metres across, so the strip's reach is about one.)
  // (The river's bed and banks are stones and gravel, not sand.)
  if (river !== Infinity) {
    // (Only right at the water: the grass comes down close to it, and no mud lies near it.)
    const strand = smoothstep(RIVER_HALF_WIDTH + 4, RIVER_HALF_WIDTH + 0.8, river);
    rocky = Math.max(rocky, strand * 0.4);
    sand = Math.max(sand, strand * 0.35);
    mud *= smoothstep(RIVER_HALF_WIDTH + 2, RIVER_HALF_WIDTH + 70, river);
  }
  // (By the lake and the sea, wherever the land lies only just over their water — its shore shelves a long way out, so it's the
  // height that says where the beach is, not the lake's outline.)
  const lakeSide = Math.abs(x - LAKE.x) < LAKE.radius * 1.8 && Math.abs(z - LAKE.z) < LAKE.radius * 1.8 && lakeShoreDistance(x, z) < 90;
  if (lakeSide || dist > coastAt(x, z) - 160) sand = Math.max(sand, smoothstep(LAKE_LEVEL + 0.95, LAKE_LEVEL + 0.2, h));
  // (No mud by the shore either.)
  if (lakeSide) mud *= smoothstep(LAKE_LEVEL + 0.5, LAKE_LEVEL + 5, h);
  const fromLagoon = hypot(x - LAGOON.x, z - LAGOON.z);
  if (fromLagoon < LAGOON_BASIN_OUTER) sand *= smoothstep(LAGOON_BASIN_INNER, LAGOON_BASIN_OUTER, fromLagoon); // (none at Hashenza)
  // The fields' other grass: broad stretches of a patchier, drier turf (the rest changes colour and texture in the ground's own shader).
  const patchy = smoothstep(0.46, 0.6, fbm(x * 0.0105 + 91, z * 0.0105 + 37, 3));
  return [mud * (1 - sand), rocky * (1 - sand), sand, patchy * (1 - sand)];
}

/** Radii of the mesh's rings, from the centre out to the edge. */
function ringRadii(): number[] {
  const radii = [0];
  let r = 0;
  while (r < COAST_MAX + 220) {
    const step = r < INNER_DETAIL_RADIUS ? INNER_RING_STEP : INNER_RING_STEP + (r - INNER_DETAIL_RADIUS) * OUTER_RING_GROWTH;
    r += step;
    radii.push(r);
  }
  return radii;
}

const RING_RADII = ringRadii();

// ---------- Finer ground ----------
// Far out the mesh's cells are tens of metres across — far too coarse for a mountain trail, or a road down into the ground. A sector
// of the mesh (whole cells of it, so the seams are exact) is drawn much finer instead, where that matters: the Sleeping Giant, and
// the Lost Haze Ruins.

/** A sector of the ring mesh drawn finer: these segments (degrees clockwise from north), between these distances out (m), each coarse cell split `across` times across and into rows about `step` long. */
class FineSector {
  readonly ring0: number;
  readonly ring1: number;
  readonly radii: number[] = [];
  readonly rowStart: number[] = [];
  readonly cols: number;
  private heights: Float32Array;

  constructor(
    readonly seg0: number,
    readonly seg1: number,
    from: number,
    to: number,
    readonly across: number,
    readonly step: number,
  ) {
    this.ring0 = RING_RADII.findIndex((r) => r >= from);
    this.ring1 = RING_RADII.findIndex((r) => r >= to);
    for (let ring = this.ring0; ring < this.ring1; ring++) {
      this.rowStart.push(this.radii.length);
      const n = this.splits(ring);
      for (let i = 0; i < n; i++) this.radii.push(RING_RADII[ring] + ((RING_RADII[ring + 1] - RING_RADII[ring]) * i) / n);
    }
    this.rowStart.push(this.radii.length);
    this.radii.push(RING_RADII[this.ring1]);
    this.cols = (seg1 - seg0) * across;
    this.heights = new Float32Array(this.radii.length * (this.cols + 1)).fill(NaN);
  }

  splits(ring: number): number {
    return Math.max(1, Math.round((RING_RADII[ring + 1] - RING_RADII[ring]) / this.step));
  }

  contains(ring: number, seg: number): boolean {
    return ring >= this.ring0 && ring < this.ring1 && seg >= this.seg0 && seg < this.seg1;
  }

  /** Where a fine vertex is: on the straight edge between its coarse segment's two rays (as the coarse cells' edges are), at its row's radius. */
  point(row: number, col: number): [number, number] {
    const r = this.radii[row];
    const seg = this.seg0 + Math.floor(col / this.across);
    const f = (col % this.across) / this.across;
    const a0 = (seg / ANGULAR_SEGMENTS) * Math.PI * 2;
    const a1 = ((seg + 1) / ANGULAR_SEGMENTS) * Math.PI * 2;
    return [(Math.sin(a0) * (1 - f) + Math.sin(a1) * f) * r, (Math.cos(a0) * (1 - f) + Math.cos(a1) * f) * r];
  }

  /** A fine vertex's height: the true ground — easing, toward the sector's edge, into the coarse mesh's flat cells so the two meet without a crack. */
  height(row: number, col: number): number {
    const i = row * (this.cols + 1) + col;
    if (!Number.isNaN(this.heights[i])) return this.heights[i];
    const [x, z] = this.point(row, col);
    const edge = Math.min(row, this.radii.length - 1 - row, col, this.cols - col);
    const w = Math.min(1, edge / FINE_EASE);
    const h = w >= 1 ? sampleTerrainHeight(x, z) : coarseDrawnHeight(x, z) * (1 - w) + sampleTerrainHeight(x, z) * w;
    this.heights[i] = h;
    return h;
  }

  /** The drawn height in this sector's coarse cell (`ring`, `seg`), `u` across and `v` out through it. */
  drawn(ring: number, seg: number, u: number, v: number): number {
    const splits = this.splits(ring);
    const rowF = Math.min(splits - 1e-6, v * splits);
    const colF = Math.min(this.across - 1e-6, u * this.across);
    const row = this.rowStart[ring - this.ring0] + Math.floor(rowF);
    const col = (seg - this.seg0) * this.across + Math.floor(colF);
    const fu = colF - Math.floor(colF);
    const fv = rowF - Math.floor(rowF);
    const a = this.height(row, col);
    const a1 = this.height(row, col + 1);
    const b = this.height(row + 1, col);
    const b1 = this.height(row + 1, col + 1);
    return fv >= fu ? a + fv * (b - a) + fu * (b1 - b) : a + fu * (a1 - a) + fv * (b1 - a1);
  }
}

/** How many fine cells in from a sector's edge the ground has eased from the coarse mesh's shape to its true one. */
const FINE_EASE = 3;
/** The giant: the segments his body spans (bar the far foot of his slopes), from his bridge out to past his shrine (so his crags show), cells ~7.5 m. */
const GIANT_FINE = (() => {
  const toSegments = ANGULAR_SEGMENTS / 360;
  let from = Infinity;
  let to = -Infinity;
  for (const p of GIANT_BODY) {
    const d = hypot(p.x, p.z);
    const bearing = ((Math.atan2(p.x, p.z) * 180) / Math.PI + 360) % 360;
    const half = (Math.asin(Math.min(1, (p.w * 0.5) / d)) * 180) / Math.PI;
    from = Math.min(from, bearing - half);
    to = Math.max(to, bearing + half);
  }
  const near = hypot(GIANT_BRIDGE.west.x, GIANT_BRIDGE.west.z) - 40;
  return new FineSector(Math.floor(from * toSegments), Math.ceil(to * toSegments), near, hypot(SHRINE.x, SHRINE.z) + 320, 4, 7.5);
})();
/** The Lost Haze Ruins: their basin and the land round it (the road down into the cave, the uneven sand), cells ~4.5 m. */
const RUINS_FINE = (() => {
  const { center: c, blendRadius } = LOST_RUINS;
  const d = hypot(c.x, c.z);
  const bearing = (((Math.atan2(c.x, c.z) * 180) / Math.PI + 360) % 360) * (ANGULAR_SEGMENTS / 360);
  const half = ((Math.asin(Math.min(1, (blendRadius + 25) / d)) * 180) / Math.PI) * (ANGULAR_SEGMENTS / 360);
  return new FineSector(Math.floor(bearing - half), Math.ceil(bearing + half), d - blendRadius - 25, d + blendRadius + 25, 6, 4.5);
})();
/** Each pond's hollow, drawn fine enough to show (cells ~3.5 m). */
const POND_FINE = PONDS.map((p) => {
  const d = hypot(p.x, p.z);
  const bearing = (((Math.atan2(p.x, p.z) * 180) / Math.PI + 360) % 360) * (ANGULAR_SEGMENTS / 360);
  const half = ((Math.asin(Math.min(1, (p.r + 22) / d)) * 180) / Math.PI) * (ANGULAR_SEGMENTS / 360);
  return new FineSector(Math.floor(bearing - half), Math.ceil(bearing + half), d - p.r - 22, d + p.r + 22, 6, 3.5);
});
const FINE_SECTORS = [GIANT_FINE, RUINS_FINE, ...POND_FINE];

/**
 * The ground's height as the terrain mesh actually draws it — between its
 * vertices the mesh is flat triangles, which over a rounded crest sit a
 * little below sampleTerrainHeight (and above it in a hollow). Things laid
 * on the ground (roads) use this so they meet the drawn surface exactly.
 * Same ring/segment layout and triangle split as the mesh built below.
 */
export function sampleDrawnTerrainHeight(x: number, z: number): number {
  return drawnHeight(x, z, true);
}

/** The coarse mesh's height alone (what the giant's sector would be without its finer ground). */
function coarseDrawnHeight(x: number, z: number): number {
  return drawnHeight(x, z, false);
}

/** The coarse mesh's points' heights, as they're first asked for (NaN: not yet) — see drawnHeight. */
const DRAWN_POINTS = new Float32Array(RING_RADII.length * ANGULAR_SEGMENTS).fill(NaN);

function drawnHeight(x: number, z: number, fine: boolean): number {
  if (fine) {
    // Over a shore strip: its own triangles, exactly as drawn. (Worked out from the formula, the strip's cells — 6 to 9 m — sat above the
    // ground's true curve across every dip: where a road crossed a brook or the river's valley, the strip's grass covered its stones.)
    const strip = stripHeightAt(x, z);
    // (Where a coarse cell was only partly cut out for the strip it's still drawn, under or over it: the higher of the two is what shows.)
    if (strip !== null) return coarseCellKept(x, z) ? Math.max(strip, baseDrawnHeight(x, z, true)) : strip;
    const inset = shoreInset(x, z);
    if (inset > 0) return shoreHeight(x, z, inset);
  }
  return baseDrawnHeight(x, z, fine);
}

function baseDrawnHeight(x: number, z: number, fine: boolean): number {
  const r = hypot(x, z);
  let lo = 0;
  let hi = RING_RADII.length - 1;
  if (r >= RING_RADII[hi]) return sampleTerrainHeight(x, z);
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (RING_RADII[mid] <= r) lo = mid;
    else hi = mid;
  }
  if (lo === 0) return sampleTerrainHeight(x, z); // the tiny centre fan
  const angle = (Math.atan2(x, z) + Math.PI * 2) % (Math.PI * 2);
  const segF = (angle / (Math.PI * 2)) * ANGULAR_SEGMENTS;
  const s = Math.floor(segF) % ANGULAR_SEGMENTS;
  const u = segF - Math.floor(segF);
  const v = (r - RING_RADII[lo]) / (RING_RADII[lo + 1] - RING_RADII[lo]);
  if (fine) {
    // In a finer sector: the same, over its finer cells.
    const sector = FINE_SECTORS.find((f) => f.contains(lo, s));
    if (sector) return sector.drawn(lo, s, u, v);
  }
  const at = (ring: number, seg: number) => {
    // (Each of the mesh's points worked out once and kept — the land doesn't change. Worked out afresh every time, four a sample,
    // the ground under every foot and every step of every foe made it one of the dearest things in a busy frame.)
    const k = ring * ANGULAR_SEGMENTS + (seg % ANGULAR_SEGMENTS);
    const known = DRAWN_POINTS[k];
    if (known === known) return known; // (not NaN: worked out already)
    const a = (seg / ANGULAR_SEGMENTS) * Math.PI * 2;
    return (DRAWN_POINTS[k] = sampleTerrainHeight(Math.sin(a) * RING_RADII[ring], Math.cos(a) * RING_RADII[ring]));
  };
  const hA = at(lo, s);
  const hA1 = at(lo, s + 1);
  const hB = at(lo + 1, s);
  const hB1 = at(lo + 1, s + 1);
  // The quad's two triangles meet along A–B1 (see the index order below).
  return v >= u ? hA + v * (hB - hA) + u * (hB1 - hB) : hA + u * (hA1 - hA) + v * (hB1 - hA1);
}

// ---------- The shores ----------
// Water's edges are drawn on ground of their own. The land's mesh is cells of tens of metres out here: where it crossed the water's flat surface, the shore came out
// as those cells' zigzag. So along the coast, the river and the lake, lagoon and channel there's a strip of finer ground laid out along the shore itself — its rows
// across the shore, its columns along it, so the waterline is one of its own smooth lines — and the coarse cells under it are left out. At a strip's outer edge
// it comes to exactly the coarse mesh's height.

/** The coast's strip, from this far inland to this far out to sea (m); and the coarse cells left out between these (a cell that's only partly in the strip stays, under it). */
const COAST_STRIP_IN = 125;
const COAST_STRIP_OUT = 110;
const COAST_CUT_IN = 92;
const COAST_CUT_OUT = 84;
/** The river's strip: this far either side of its middle; coarse cells left out within this. */
const RIVER_STRIP = 76;
const RIVER_CUT = 58;
/** The lake's, the lagoon's and the channel's: from this far out over the water to this far inland (from the shore). */
const WATER_STRIP_IN = 40;
const WATER_STRIP_OUT = 85;
const WATER_CUT_IN = 28;
const WATER_CUT_OUT = 60;
/** Over this far in from a strip's edge, the coarse mesh's height gives way to the true ground's. */
const SHORE_EASE = 14;
/** The brook's strip: this far either side of its middle; coarse cells left out within this. (Only out in the country, away from the other strips: by the lagoon and the sea it runs in theirs.) */
const BROOK_STRIP = 56;
const BROOK_CUT = 40;
/** Where along the brook it has a strip of its own (by its points). */
const BROOK_ROW_OK: boolean[] = (() => {
  const ok = BROOK_LINE.map((p) => otherShoreInsetAt(p.x, p.z) < -(BROOK_STRIP + 20));
  // (No strip shorter than a few rows.)
  return ok.map((v, i) => v && ok.slice(Math.max(0, i - 3), i + 4).every(Boolean));
})();
/** How far (x, z) is from the brook, if it's by a stretch of it with its own strip. */
function brookStripDistance(x: number, z: number): number {
  const n = nearestOnBrook(x, z);
  return n && BROOK_ROW_OK[n.index] && BROOK_ROW_OK[Math.min(BROOK_ROW_OK.length - 1, n.index + 1)] ? n.dist : Infinity;
}
/** How far in from the edge of the nearest strip (x, z) is: negative outside them all. */
function shoreInsetAt(x: number, z: number): number {
  const brook = brookStripDistance(x, z);
  return Math.max(otherShoreInsetAt(x, z), brook === Infinity ? -Infinity : BROOK_STRIP - brook);
}
/** The same, the brook's strip left out. */
function otherShoreInsetAt(x: number, z: number): number {
  const s = distanceToCoast(x, z);
  let inset = Math.min(s + COAST_STRIP_IN, COAST_STRIP_OUT - s);
  const river = distanceToRiver(x, z);
  if (river !== Infinity) inset = Math.max(inset, RIVER_STRIP - river);
  const water = lagoonWaterDistance(x, z);
  if (water !== Infinity) inset = Math.max(inset, Math.min(water + WATER_STRIP_IN, WATER_STRIP_OUT - water));
  return inset;
}

/** Whether a point of the coarse mesh is inside what's cut out for the strips. */
function shoreCuts(x: number, z: number): boolean {
  const s = distanceToCoast(x, z);
  if (s > -COAST_CUT_IN && s < COAST_CUT_OUT) return true;
  if (distanceToRiver(x, z) < RIVER_CUT) return true;
  if (brookStripDistance(x, z) < BROOK_CUT) return true;
  const water = lagoonWaterDistance(x, z);
  return water > -WATER_CUT_IN && water < WATER_CUT_OUT;
}

/** Where a strip's near enough to matter, by 8 m cells over the land (0: not looked at yet, 1: no strip near, 2: maybe) — it's asked for every foot, every frame. */
const SHORE_CELL = 8;
const SHORE_GRID_SIDE = Math.ceil((MAP_RADIUS * 2) / SHORE_CELL) + 1;
const SHORE_GRID = new Uint8Array(SHORE_GRID_SIDE * SHORE_GRID_SIDE);
function shoreInset(x: number, z: number): number {
  const cx = Math.floor((x + MAP_RADIUS) / SHORE_CELL);
  const cz = Math.floor((z + MAP_RADIUS) / SHORE_CELL);
  if (cx < 0 || cz < 0 || cx >= SHORE_GRID_SIDE || cz >= SHORE_GRID_SIDE) return -1;
  const key = cz * SHORE_GRID_SIDE + cx;
  let known = SHORE_GRID[key];
  if (!known) {
    known = shoreInsetAt((cx + 0.5) * SHORE_CELL - MAP_RADIUS, (cz + 0.5) * SHORE_CELL - MAP_RADIUS) > -SHORE_CELL * 1.5 ? 2 : 1;
    SHORE_GRID[key] = known;
  }
  return known === 1 ? -1 : shoreInsetAt(x, z);
}

/** The ground as a strip draws it, `inset` m in from its edge. */
function shoreHeight(x: number, z: number, inset: number): number {
  const coarse = baseDrawnHeight(x, z, true);
  const h = coarse + (sampleTerrainHeight(x, z) - coarse) * smoothstep(0, SHORE_EASE, inset);
  // (Out where a coarse cell that's only partly cut out may still lie under the strip, the strip stays over it. Not where the land's been cut down to the water: those cells are all gone.)
  const s = distanceToCoast(x, z);
  const water = lagoonWaterDistance(x, z);
  const carved = s > -30 || distanceToRiver(x, z) < 30 || (water !== Infinity && water < 30) || brookStripDistance(x, z) < 7;
  return carved ? h : Math.max(h, coarse + 0.03);
}

/**
 * The shore strips' triangles as built (see buildShores), on a grid for finding the one under a point — so the drawn height over a strip
 * is the strip itself (see drawnHeight). Empty until the strips are built.
 */
const STRIP_CELL = 8;
let STRIP_POS: Float32Array | null = null;
let STRIP_TRIS: Uint32Array | null = null;
const STRIP_GRID = new Map<number, number[]>();
const stripKey = (cx: number, cz: number) => (cx + 4096) * 8192 + (cz + 4096);

function indexStrips(positions: number[], indices: number[]) {
  STRIP_POS = Float32Array.from(positions);
  STRIP_TRIS = Uint32Array.from(indices);
  STRIP_GRID.clear();
  for (let t = 0; t < indices.length; t += 3) {
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (let k = 0; k < 3; k++) {
      const v = indices[t + k] * 3;
      x0 = Math.min(x0, positions[v]);
      x1 = Math.max(x1, positions[v]);
      z0 = Math.min(z0, positions[v + 2]);
      z1 = Math.max(z1, positions[v + 2]);
    }
    for (let cx = Math.floor(x0 / STRIP_CELL); cx <= Math.floor(x1 / STRIP_CELL); cx++)
      for (let cz = Math.floor(z0 / STRIP_CELL); cz <= Math.floor(z1 / STRIP_CELL); cz++) {
        const key = stripKey(cx, cz);
        let list = STRIP_GRID.get(key);
        if (!list) STRIP_GRID.set(key, (list = []));
        list.push(t);
      }
  }
}

/** Whether the coarse mesh's cell under a point is drawn (not cut out for a shore strip — see the coarse mesh's build): kept per cell. */
const CELL_KEPT = new Map<number, boolean>();
function coarseCellKept(x: number, z: number): boolean {
  const r = hypot(x, z);
  let lo = 0;
  let hi = RING_RADII.length - 1;
  if (r >= RING_RADII[hi]) return true;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (RING_RADII[mid] <= r) lo = mid;
    else hi = mid;
  }
  if (lo === 0 || RING_RADII[lo] <= SHORE_MESH_FROM) return true;
  const angle = (Math.atan2(x, z) + Math.PI * 2) % (Math.PI * 2);
  const s = Math.floor((angle / (Math.PI * 2)) * ANGULAR_SEGMENTS) % ANGULAR_SEGMENTS;
  const key = lo * ANGULAR_SEGMENTS + s;
  const known = CELL_KEPT.get(key);
  if (known !== undefined) return known;
  const corner = (ring: number, seg: number) => {
    const a = (seg / ANGULAR_SEGMENTS) * Math.PI * 2;
    return shoreCuts(Math.sin(a) * RING_RADII[ring], Math.cos(a) * RING_RADII[ring]);
  };
  const kept = !(corner(lo, s) && corner(lo + 1, s) && corner(lo, s + 1) && corner(lo + 1, s + 1));
  CELL_KEPT.set(key, kept);
  return kept;
}

/** The shore strip's drawn height at a point, if a strip's over it (the highest, where two meet); else null. */
function stripHeightAt(x: number, z: number): number | null {
  if (!STRIP_POS || !STRIP_TRIS) return null;
  const list = STRIP_GRID.get(stripKey(Math.floor(x / STRIP_CELL), Math.floor(z / STRIP_CELL)));
  if (!list) return null;
  let best: number | null = null;
  const P = STRIP_POS;
  for (const t of list) {
    const a = STRIP_TRIS[t] * 3;
    const b = STRIP_TRIS[t + 1] * 3;
    const c = STRIP_TRIS[t + 2] * 3;
    const ax = P[a], az = P[a + 2], bx = P[b], bz = P[b + 2], cx = P[c], cz = P[c + 2];
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(d) < 1e-9) continue;
    const w0 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
    const w1 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
    const w2 = 1 - w0 - w1;
    if (w0 < -1e-5 || w1 < -1e-5 || w2 < -1e-5) continue;
    const h = w0 * P[a + 1] + w1 * P[b + 1] + w2 * P[c + 1];
    if (best === null || h > best) best = h;
  }
  return best;
}

/** A strip's rows, each its points across the shore, ready for the mesh. */
type ShoreRow = [number, number][];

/** Columns for a strip, in m from the shore line (negative: over the water, for the lake's; see each use). */
const WATER_COLUMNS = [-WATER_STRIP_IN, -26, -14, -7, -3.5, -1.5, 0, 1, 2, 3.5, 5.5, 8, 12, 18, 27, 40, 60, WATER_STRIP_OUT];
const COAST_INLAND = [0.8, 1.8, 3, 4.5, 6.5, 9, 12, 16, 21, 27, 35, 46, 60, 78, 100, COAST_STRIP_IN];
const COAST_SEAWARD = [1, 2.5, 5, 10, 20, 40, 70, COAST_STRIP_OUT];
const RIVER_COLUMNS = [RIVER_HALF_WIDTH - 8, RIVER_HALF_WIDTH - 3, RIVER_HALF_WIDTH - 1, RIVER_HALF_WIDTH, RIVER_HALF_WIDTH + 0.8, RIVER_HALF_WIDTH + 1.6, RIVER_HALF_WIDTH + 2.4, RIVER_HALF_WIDTH + 3.6, RIVER_HALF_WIDTH + 5.5, RIVER_HALF_WIDTH + 8.5, RIVER_HALF_WIDTH + 13, 38, 48, 62, RIVER_STRIP];

const BROOK_COLUMNS = [
  0.7,
  BROOK_HALF_WIDTH * 0.8,
  BROOK_HALF_WIDTH,
  BROOK_HALF_WIDTH + 0.45,
  BROOK_HALF_WIDTH + 0.9,
  BROOK_HALF_WIDTH + BROOK_BANK,
  BROOK_HALF_WIDTH + BROOK_BANK + 1.2,
  6,
  9,
  13,
  18,
  25,
  33,
  42,
  BROOK_STRIP,
];

/** The strips: the coast all round; the river, a band each side (kept from folding over itself on a tight bend) with its bed between; the lake and the lagoon round their shores; the channel, each side. */
function shoreStrips(): ShoreRow[][] {
  const strips: ShoreRow[][] = [];
  // The coast: a band inland and a band out to sea, from its one line, about 8 m a row.
  const coastRows = COAST_LINE.filter((_, i) => i % 2 === 0 || i === COAST_LINE.length - 1);
  for (const [side, columns] of [
    [-1, COAST_INLAND],
    [1, COAST_SEAWARD],
  ] as const) {
    strips.push(
      coastRows.map((p, i) => {
        const prev = coastRows[i === 0 ? coastRows.length - 2 : i - 1];
        const next = coastRows[i === coastRows.length - 1 ? 1 : i + 1];
        const len = hypot(next.x - prev.x, next.z - prev.z) || 1;
        // (The line runs clockwise seen from above, by bearing: out is to its left going along it.)
        const nx = ((next.z - prev.z) / len) * side;
        const nz = (-(next.x - prev.x) / len) * side;
        const row: [number, number][] = [[p.x, p.z]];
        for (const d of columns) {
          const x = p.x + nx * d;
          const z = p.z + nz * d;
          if (Math.abs(distanceToCoast(x, z)) < d * 0.9) row.push(row[row.length - 1]);
          else row.push([x, z]);
        }
        return row;
      }),
    );
  }
  // The river.
  for (const side of [-1, 1]) {
    const band: ShoreRow[] = [];
    for (let i = 0; i < RIVER_LINE.length; i += 2) {
      const p = RIVER_LINE[i];
      const prev = RIVER_LINE[Math.max(0, i - 2)];
      const next = RIVER_LINE[Math.min(RIVER_LINE.length - 1, i + 2)];
      const len = hypot(next.x - prev.x, next.z - prev.z) || 1;
      const nx = (-(next.z - prev.z) / len) * side;
      const nz = ((next.x - prev.x) / len) * side;
      const row: [number, number][] = [[p.x, p.z]];
      for (const d of RIVER_COLUMNS) {
        const x = p.x + nx * d;
        const z = p.z + nz * d;
        // (On the inside of a bend, past where another stretch of the river is nearer: this column stops where the last one did.)
        if (distanceToRiver(x, z) < d * 0.9) row.push(row[row.length - 1]);
        else row.push([x, z]);
      }
      band.push(row);
    }
    strips.push(band);
  }
  // The brook: a band each side, in runs (where it has a strip of its own).
  for (const side of [-1, 1]) {
    let band: ShoreRow[] = [];
    for (let i = 0; i < BROOK_LINE.length; i++) {
      if (!BROOK_ROW_OK[i]) {
        if (band.length > 1) strips.push(band);
        band = [];
        continue;
      }
      const p = BROOK_LINE[i];
      const prev = BROOK_LINE[Math.max(0, i - 1)];
      const next = BROOK_LINE[Math.min(BROOK_LINE.length - 1, i + 1)];
      const len = hypot(next.x - prev.x, next.z - prev.z) || 1;
      const nx = (-(next.z - prev.z) / len) * side;
      const nz = ((next.x - prev.x) / len) * side;
      const row: [number, number][] = [[p.x, p.z]];
      for (const d of BROOK_COLUMNS) {
        const x = p.x + nx * d;
        const z = p.z + nz * d;
        if (distanceToBrook(x, z) < d * 0.9) row.push(row[row.length - 1]);
        else row.push([x, z]);
      }
      band.push(row);
    }
    if (band.length > 1) strips.push(band);
  }
  // The lake and the lagoon.
  for (const [c, shore] of [
    [LAKE, lakeShore],
    [LAGOON, lagoonShore],
  ] as const) {
    const ring: ShoreRow[] = [];
    const steps = Math.ceil((Math.PI * 2 * c.radius) / 6);
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const r = shore(a);
      ring.push(WATER_COLUMNS.map((s) => [c.x + Math.sin(a) * (r + s), c.z + Math.cos(a) * (r + s)]));
    }
    strips.push(ring);
  }
  // The channel: each side, from the lagoon to the sea.
  const line = samplePath(SEA_CHANNEL, 7);
  for (const side of [-1, 1]) {
    strips.push(
      line.map((p, i) => {
        const prev = line[Math.max(0, i - 1)];
        const next = line[Math.min(line.length - 1, i + 1)];
        const len = hypot(next.x - prev.x, next.z - prev.z) || 1;
        const half = CHANNEL_HALF_START + (CHANNEL_HALF_END - CHANNEL_HALF_START) * (i / (line.length - 1));
        const nx = (-(next.z - prev.z) / len) * side;
        const nz = ((next.x - prev.x) / len) * side;
        return WATER_COLUMNS.map((s) => [p.x + nx * (half + s), p.z + nz * (half + s)] as [number, number]);
      }),
    );
  }
  return strips;
}

/** Whether a spot on the giant's ground is in a cave mouth — the ground there is left open, so the caves can be walked into. */
function inCaveMouth(x: number, z: number): boolean {
  const c = caveAt(x, z);
  if (!c || c.d > c.w + 0.6) return false;
  // From each mouth to ~9 m under the mountain (the stonework built round the mouth — GiantBuilder — closes whatever shows round the opening).
  const along = (index: number) => hypot(x - CAVE[index].x, z - CAVE[index].z);
  if (c.index === CAVE_LOWER_MOUTH && along(CAVE_LOWER_MOUTH) < 9) return true;
  if (c.index === CAVE_UPPER_MOUTH - 1 && along(CAVE_UPPER_MOUTH) < 9) return true;
  return false;
}

/**
 * UVs (in `tile`-metre repeats) that follow the ground's true length outward along each spoke of the ring mesh: where the land rises
 * or falls, a vertex's texture coordinate moves on by the extra length of the slope — so a texture laid on a hillside keeps its size
 * instead of smearing down it. Unchanged on level ground (and continuous with plain top-down UVs there).
 */
function slopeUvs(positions: number[], rings: number, ringStart: (ri: number) => number, tile: number): Float32Array {
  const uv = new Float32Array((positions.length / 3) * 2);
  uv[0] = positions[0] / tile;
  uv[1] = positions[2] / tile;
  for (let s = 0; s < ANGULAR_SEGMENTS; s++) {
    let extra = 0;
    let prev = 0; // (the centre)
    for (let ri = 1; ri < rings; ri++) {
      const v = ringStart(ri) + s;
      const x = positions[v * 3];
      const y = positions[v * 3 + 1];
      const z = positions[v * 3 + 2];
      const run = Math.hypot(x - positions[prev * 3], z - positions[prev * 3 + 2]);
      extra += Math.hypot(run, y - positions[prev * 3 + 1]) - run;
      const r = Math.hypot(x, z) || 1;
      uv[v * 2] = (x + (x / r) * extra) / tile;
      uv[v * 2 + 1] = (z + (z / r) * extra) / tile;
      prev = v;
    }
  }
  return uv;
}

export class TerrainBuilder {
  /** The city plateau's ground. */
  readonly ground: Mesh;
  /** Everything outside it — hills, valleys, mountains. */
  readonly wilds: Mesh;
  /** The Sleeping Giant's flank, drawn much finer (see GIANT_FINE). */
  readonly giant: Mesh;
  /** The Lost Haze Ruins' basin, drawn much finer (see RUINS_FINE) — its uneven sand, the road down into the cave. */
  readonly ruins: Mesh;
  /** Bare rock over the grass wherever the land's steep (the mountain walls, the steepest hillsides). */
  readonly rock: Mesh | null;

  constructor(scene: Scene) {
    const radii = RING_RADII;
    const positions: number[] = [];
    const indices: number[] = [];
    // Centre vertex, then ANGULAR_SEGMENTS vertices per ring.
    positions.push(0, sampleTerrainHeight(0, 0), 0);
    for (let ri = 1; ri < radii.length; ri++) {
      const r = radii[ri];
      for (let s = 0; s < ANGULAR_SEGMENTS; s++) {
        const a = (s / ANGULAR_SEGMENTS) * Math.PI * 2;
        const x = Math.sin(a) * r;
        const z = Math.cos(a) * r;
        positions.push(x, sampleTerrainHeight(x, z), z);
      }
    }
    const ringStart = (ri: number) => 1 + (ri - 1) * ANGULAR_SEGMENTS;
    for (let s = 0; s < ANGULAR_SEGMENTS; s++) {
      indices.push(0, ringStart(1) + s, ringStart(1) + ((s + 1) % ANGULAR_SEGMENTS));
    }
    let splitIndex = 0; // index-buffer offset where the wilds rings begin
    for (let ri = 1; ri < radii.length - 1; ri++) {
      if (!splitIndex && radii[ri] >= PLATEAU_MESH_RADIUS) splitIndex = indices.length;
      const a0 = ringStart(ri);
      const b0 = ringStart(ri + 1);
      for (let s = 0; s < ANGULAR_SEGMENTS; s++) {
        // The giant's sector has its own, finer ground (below).
        if (FINE_SECTORS.some((f) => f.contains(ri, s))) continue;
        const s1 = (s + 1) % ANGULAR_SEGMENTS;
        // (The shores have theirs too: see shoreStrips.)
        if (radii[ri] > SHORE_MESH_FROM) {
          const cut = (v: number) => shoreCuts(positions[v * 3], positions[v * 3 + 2]);
          if (cut(a0 + s) && cut(b0 + s) && cut(a0 + s1) && cut(b0 + s1)) continue;
        }
        indices.push(a0 + s, b0 + s, b0 + s1);
        indices.push(a0 + s, b0 + s1, a0 + s1);
      }
    }
    let normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);
    // Wound the wrong way round for Babylon? Flip so the faces (and normals) point up.
    const flipped = normals[1] < 0;
    if (flipped) {
      for (let i = 0; i < indices.length; i += 3) {
        const t = indices[i + 1];
        indices[i + 1] = indices[i + 2];
        indices[i + 2] = t;
      }
      normals = [];
      VertexData.ComputeNormals(positions, indices, normals);
    }
    const colors: number[] = [];
    const snowCover: number[] = [];
    for (let i = 0; i < positions.length; i += 3) {
      const [c, snow] = groundColor(positions[i], positions[i + 2], positions[i + 1], normals[i + 1]);
      colors.push(c.r, c.g, c.b, 1);
      snowCover.push(snow);
    }

    // Two meshes over the same vertices: the plateau with the city's
    // ground texture, the wilds with grass. They share the ring between
    // them, so there's no seam.
    const build = (name: string, tris: number[]) => {
      const mesh = new Mesh(name, scene);
      const data = new VertexData();
      data.positions = positions;
      data.indices = tris;
      data.normals = normals;
      data.colors = colors;
      data.applyToMesh(mesh);
      mesh.checkCollisions = false;
      mesh.receiveShadows = true;
      return mesh;
    };
    this.ground = build("terrain", indices.slice(0, splitIndex));
    this.ground.material = createPbrTextureSetMaterial(scene, {
      name: "brown_mud_03",
      diffuseFile: "brown_mud_03_diff_1k.jpg",
      normalFile: "brown_mud_03_nor_gl_1k.png",
      uScale: 1,
      vScale: 1,
    });
    applyWorldScaledUV(this.ground, TERRAIN_TEXTURE_TILE_SIZE);

    this.wilds = build("terrain-wilds", indices.slice(splitIndex));
    // The wilds' ground: grass, with mud, rocky ground and beach sand blended in over it (GroundLayers — the weights per vertex).
    this.wilds.material = createPbrTextureSetMaterial(scene, {
      name: "grass_ground",
      diffuseFile: "grass_ground_diff_1k.jpg",
      normalFile: "grass_ground_nor_gl_1k.png",
      uScale: 1,
      vScale: 1,
    });
    (this.wilds.material as PBRMaterial).roughness = 0.95;
    setGroundLayers(this.wilds, groundLayersAt);
    // The ground's own small unevenness (tufts, ruts, stones) drawn deeper by its normal map — costs nothing, and it's what the
    // eye reads as the ground being uneven close by, where the mesh is too coarse to be.
    const wildsBump = (this.wilds.material as PBRMaterial).bumpTexture;
    if (wildsBump) wildsBump.level = 1.7;
    const groundBump = (this.ground.material as PBRMaterial).bumpTexture;
    if (groundBump) groundBump.level = 1.4;
    addSnowCover(this.wilds, this.wilds.material as PBRMaterial, snowCover, SNOW_GROUND);
    // Laid on from straight above, the grass smeared down every steep hillside and mountain wall: its UVs run instead along the
    // ground's true length up and down each spoke of the mesh (the way the hills and the mountain ring mostly rise).
    const slopeUv = slopeUvs(positions, radii.length, ringStart, WILDS_TEXTURE_TILE_SIZE);
    this.wilds.setVerticesData("uv", slopeUv);
    applyGroundLayers(this.wilds.material as PBRMaterial, scene);
    this.rock = this.buildSteepRock(scene, positions, indices.slice(splitIndex), normals, colors, snowCover, slopeUv);
    this.buildRuinsSand(scene, positions, indices.slice(splitIndex), normals);
    this.giant = this.buildGiantGround(scene, flipped);
    this.ruins = this.buildRuinsGround(scene, flipped);
    // (Each pond's hollow, drawn as finely as the ruins' ground.)
    POND_FINE.forEach((f, i) => this.buildRuinsGround(scene, flipped, f, `terrain-pond-${i}`));
    this.buildShores(scene);
  }

  /** The strips of finer ground along every shore (see shoreStrips): the wilds' own ground, in pieces of a few hundred metres (so what's out of view isn't drawn), rock over it where it's steep. */
  private buildShores(scene: Scene) {
    const positions: number[] = [];
    const indices: number[] = [];
    for (const rows of shoreStrips()) {
      const cols = rows[0].length;
      const base = positions.length / 3;
      for (const row of rows) {
        for (const [x, z] of row) {
          const inset = shoreInsetAt(x, z);
          positions.push(x, inset > 0 ? shoreHeight(x, z, inset) : baseDrawnHeight(x, z, true), z);
        }
      }
      for (let r = 0; r < rows.length - 1; r++) {
        for (let c = 0; c < cols - 1; c++) {
          const a = base + r * cols + c;
          const b = a + cols;
          for (const [i0, i1, i2] of [
            [a, b, b + 1],
            [a, b + 1, a + 1],
          ]) {
            const ux = positions[i1 * 3] - positions[i0 * 3];
            const uz = positions[i1 * 3 + 2] - positions[i0 * 3 + 2];
            const vx = positions[i2 * 3] - positions[i0 * 3];
            const vz = positions[i2 * 3 + 2] - positions[i0 * 3 + 2];
            const area = uz * vx - ux * vz;
            if (Math.abs(area) < 1e-4) continue; // (a column stopped short at a bend)
            // (Facing up, whichever way round this strip runs.)
            if (area > 0) indices.push(i0, i2, i1);
            else indices.push(i0, i1, i2);
          }
        }
      }
    }
    const normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);
    const colors: number[] = [];
    const snowCover: number[] = [];
    const uv = new Float32Array((positions.length / 3) * 2);
    for (let i = 0; i < positions.length; i += 3) {
      const [c, snow] = groundColor(positions[i], positions[i + 2], positions[i + 1], normals[i + 1]);
      colors.push(c.r, c.g, c.b, 1);
      snowCover.push(snow);
      uv[(i / 3) * 2] = positions[i] / WILDS_TEXTURE_TILE_SIZE;
      uv[(i / 3) * 2 + 1] = positions[i + 2] / WILDS_TEXTURE_TILE_SIZE;
    }
    indexStrips(positions, indices); // (the drawn height over the strips is theirs from here on — see drawnHeight)
    // In pieces, by a grid over the land.
    const pieces = new Map<number, number[]>();
    for (let t = 0; t < indices.length; t += 3) {
      const key = Math.floor(positions[indices[t] * 3] / SHORE_PIECE) * 1000 + Math.floor(positions[indices[t] * 3 + 2] / SHORE_PIECE);
      let piece = pieces.get(key);
      if (!piece) pieces.set(key, (piece = []));
      piece.push(indices[t], indices[t + 1], indices[t + 2]);
    }
    let n = 0;
    for (const tris of pieces.values()) {
      const map = new Map<number, number>();
      const own: number[] = [];
      const take = (v: number) => {
        let k = map.get(v);
        if (k === undefined) map.set(v, (k = map.size));
        return k;
      };
      for (const v of tris) own.push(take(v));
      const pick = <T,>(from: ArrayLike<T>, size: number): T[] => {
        const out: T[] = new Array(map.size * size);
        for (const [v, k] of map) for (let i = 0; i < size; i++) out[k * size + i] = from[v * size + i];
        return out;
      };
      const mesh = new Mesh(`terrain-shore-${n++}`, scene);
      const data = new VertexData();
      data.positions = pick(positions, 3);
      data.indices = own;
      data.normals = pick(normals, 3);
      data.colors = pick(colors, 4);
      data.uvs = pick(uv, 2);
      data.applyToMesh(mesh);
      mesh.material = this.wilds.material;
      mesh.checkCollisions = false;
      mesh.receiveShadows = true;
      mesh.isPickable = false;
      addSnowCover(mesh, this.wilds.material as PBRMaterial, pick(snowCover, 1), SNOW_GROUND);
      setGroundLayers(mesh, groundLayersAt);
      mesh.freezeWorldMatrix();
    }
    this.buildSteepRock(scene, positions, indices, normals, colors, snowCover, uv);
  }

  /**
   * Rock where the land is steep: a second skin over the wilds' steep cells only, its weathered stone fading in with the slope (from
   * about 25° to full by about 42°) — so a mountainside reads as rock with grass on its ledges, not as a lawn tilted on end. Snow lies
   * over it as over the grass.
   */
  private buildSteepRock(scene: Scene, positions: number[], tris: number[], normals: number[], colors: number[], snowCover: number[], uv: Float32Array): Mesh | null {
    const rockAt = (v: number) => smoothstep(0.91, 0.74, normals[v * 3 + 1]);
    const steep: number[] = [];
    for (let i = 0; i < tris.length; i += 3) {
      if (Math.max(rockAt(tris[i]), rockAt(tris[i + 1]), rockAt(tris[i + 2])) > 0.02) steep.push(tris[i], tris[i + 1], tris[i + 2]);
    }
    if (!steep.length) return null;
    const mesh = new Mesh("terrain-steep-rock", scene);
    const data = new VertexData();
    data.positions = positions;
    data.indices = steep;
    data.normals = normals;
    data.colors = colors.map((c, i) => (i % 4 === 3 ? rockAt((i - 3) / 4) : c));
    data.uvs = uv;
    data.applyToMesh(mesh);
    const rock = createPbrTextureSetMaterial(scene, { name: "rock_face_03", diffuseFile: "rock_face_03_diff_1k.jpg", normalFile: "rock_face_03_nor_gl_1k.png", uScale: 1, vScale: 1 });
    rock.name = "steep-rock";
    rock.albedoColor = new Color3(0.8, 0.8, 0.79); // (the photo's red-brown toned down to a dark, natural earth-grey — the blue "cooling" it had turned the banks mauve)
    rock.zOffset = -3; // lies over the grass under it
    // Its own tiling: the grass's UVs are a 6 m tile, the rock wants a broad one.
    for (const tex of [rock.albedoTexture, rock.bumpTexture]) {
      if (!tex) continue;
      (tex as import("@babylonjs/core").Texture).uScale = WILDS_TEXTURE_TILE_SIZE / 14;
      (tex as import("@babylonjs/core").Texture).vScale = WILDS_TEXTURE_TILE_SIZE / 14;
    }
    applyTriplanarAlbedo(rock, 14); // (on a ridge running any way, the rock keeps its size — see TriplanarAlbedo)
    mesh.material = rock;
    heightBlendEdge(rock);
    mesh.hasVertexAlpha = true;
    mesh.alphaIndex = 0;
    mesh.receiveShadows = true;
    mesh.isPickable = false;
    mesh.checkCollisions = false;
    addSnowCover(mesh, rock, snowCover, SNOW_GROUND);
    return mesh;
  }

  /**
   * The Lost Haze Ruins' sand: a skin of sand over the wilds' cells round the ruins, fading out raggedly past the basin's edge (see
   * ruinsSand) and off the steep (the cliff behind it stays rock).
   */
  private buildRuinsSand(scene: Scene, positions: number[], tris: number[], normals: number[]) {
    const sandAt = (v: number) => ruinsSand(positions[v * 3], positions[v * 3 + 2]) * smoothstep(0.72, 0.9, normals[v * 3 + 1]);
    const cells: number[] = [];
    for (let i = 0; i < tris.length; i += 3) {
      if (Math.max(sandAt(tris[i]), sandAt(tris[i + 1]), sandAt(tris[i + 2])) > 0.02) cells.push(tris[i], tris[i + 1], tris[i + 2]);
    }
    if (!cells.length) return;
    const mesh = new Mesh("terrain-ruins-sand", scene);
    const data = new VertexData();
    data.positions = positions;
    data.indices = cells;
    data.normals = normals;
    // (White, the sand's own colour — only its alpha says how much of it lies there.)
    data.colors = Array.from({ length: (positions.length / 3) * 4 }, (_, i) => (i % 4 === 3 ? sandAt((i - 3) / 4) : 1));
    data.applyToMesh(mesh);
    const sand = createPbrTextureSetMaterial(scene, { name: "sand_01", diffuseFile: "sand_01_diff_1k.jpg", roughnessFile: "sand_01_rough_1k.jpg", uScale: 1, vScale: 1 });
    sand.name = "ruins-sand";
    sand.albedoColor = new Color3(1.15, 1.02, 0.86); // (a pale desert gold)
    sand.zOffset = -3; // lies over the grass under it
    mesh.material = sand;
    heightBlendEdge(sand);
    applyWorldScaledUV(mesh, 7);
    mesh.hasVertexAlpha = true;
    mesh.alphaIndex = 0;
    mesh.receiveShadows = true;
    mesh.isPickable = false;
    mesh.checkCollisions = false;
  }

  /** The Lost Haze Ruins' sector of the ground, finely meshed: the wilds' grass under it all, its sand laid over, rock where it's steep. */
  private buildRuinsGround(scene: Scene, flipped: boolean, F: FineSector = RUINS_FINE, name = "terrain-ruins"): Mesh {
    const ruins = F === RUINS_FINE;
    const rows = F.radii.length;
    const cols = F.cols + 1;
    const positions: number[] = [];
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const [x, z] = F.point(row, col);
        positions.push(x, F.height(row, col), z);
      }
    }
    const indices: number[] = [];
    for (let row = 0; row < rows - 1; row++) {
      for (let col = 0; col < cols - 1; col++) {
        const a = row * cols + col;
        const b = (row + 1) * cols + col;
        if ([a, a + 1, b, b + 1].every((v) => shoreCuts(positions[v * 3], positions[v * 3 + 2]))) continue;
        // The same split as the coarse cells (and drawnHeight): along A–B1.
        if (flipped) indices.push(a, b + 1, b, a, a + 1, b + 1);
        else indices.push(a, b, b + 1, a, b + 1, a + 1);
      }
    }
    const normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);
    const colors: number[] = [];
    const snowCover: number[] = [];
    const uv = new Float32Array((positions.length / 3) * 2);
    for (let i = 0; i < positions.length; i += 3) {
      const [c, snow] = groundColor(positions[i], positions[i + 2], positions[i + 1], normals[i + 1]);
      colors.push(c.r, c.g, c.b, 1);
      snowCover.push(snow);
      uv[(i / 3) * 2] = positions[i] / WILDS_TEXTURE_TILE_SIZE;
      uv[(i / 3) * 2 + 1] = positions[i + 2] / WILDS_TEXTURE_TILE_SIZE;
    }
    const mesh = new Mesh(name, scene);
    const data = new VertexData();
    data.positions = positions;
    data.indices = indices;
    data.normals = normals;
    data.colors = colors;
    data.uvs = uv;
    data.applyToMesh(mesh);
    mesh.material = this.wilds.material;
    mesh.checkCollisions = false;
    mesh.receiveShadows = true;
    addSnowCover(mesh, this.wilds.material as PBRMaterial, snowCover, SNOW_GROUND);
    this.buildSteepRock(scene, positions, indices, normals, colors, snowCover, uv);
    if (ruins) this.buildRuinsSand(scene, positions, indices, normals);
    setGroundLayers(mesh, groundLayersAt);
    return mesh;
  }

  /** The giant's sector of the ground, finely meshed — with the cave mouths left open. */
  private buildGiantGround(scene: Scene, flipped: boolean): Mesh {
    const rows = GIANT_FINE.radii.length;
    const cols = GIANT_FINE.cols + 1;
    const positions: number[] = [];
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const [x, z] = GIANT_FINE.point(row, col);
        positions.push(x, GIANT_FINE.height(row, col), z);
      }
    }
    // How much each vertex is the giant's stone rather than meadow: his feet up, the line between them ragged.
    const stoneAt: number[] = [];
    for (let i = 0; i < positions.length; i += 3) {
      const x = positions[i];
      const z = positions[i + 2];
      stoneAt.push(smoothstep(12, 30, giantShape(x, z) + (fbm(x * 0.04 + 5, z * 0.04 - 2, 2) - 0.5) * 18));
    }
    // Three sets of cells over the same vertices: the meadow round him (grass, like the rest of the wilds), the giant himself
    // (stone), and where the two meet — grass with the stone laid over it, thinning out (or the line between them is the cells' own zigzag).
    const indices: number[] = [];
    const stone: number[] = [];
    const fringe: number[] = [];
    for (let row = 0; row < rows - 1; row++) {
      for (let col = 0; col < cols - 1; col++) {
        const a = row * cols + col;
        const b = (row + 1) * cols + col;
        const mx = (positions[a * 3] + positions[(b + 1) * 3]) / 2;
        const mz = (positions[a * 3 + 2] + positions[(b + 1) * 3 + 2]) / 2;
        if (inCaveMouth(mx, mz)) continue;
        // (The shores have their own, finer again: see shoreStrips.)
        if ([a, a + 1, b, b + 1].every((v) => shoreCuts(positions[v * 3], positions[v * 3 + 2]))) continue;
        const least = Math.min(stoneAt[a], stoneAt[a + 1], stoneAt[b], stoneAt[b + 1]);
        const most = Math.max(stoneAt[a], stoneAt[a + 1], stoneAt[b], stoneAt[b + 1]);
        for (const into of least >= 1 ? [stone] : most <= 0 ? [indices] : [indices, fringe]) {
          // The same split as the coarse cells (and drawnHeight): along A–B1.
          if (flipped) into.push(a, b + 1, b, a, a + 1, b + 1);
          else into.push(a, b, b + 1, a, b + 1, a + 1);
        }
      }
    }
    const normals: number[] = [];
    VertexData.ComputeNormals(positions, [...indices, ...stone], normals);
    const colors: number[] = [];
    const snowCover: number[] = [];
    for (let i = 0; i < positions.length; i += 3) {
      const [c, snow] = groundColor(positions[i], positions[i + 2], positions[i + 1], normals[i + 1]);
      colors.push(c.r, c.g, c.b, 1);
      snowCover.push(snow);
    }
    const build = (name: string, tris: number[], material: PBRMaterial, tile: number, vertexColors = colors) => {
      const mesh = new Mesh(name, scene);
      const data = new VertexData();
      data.positions = positions;
      data.indices = tris;
      data.normals = normals;
      data.colors = vertexColors;
      data.applyToMesh(mesh);
      mesh.checkCollisions = false;
      mesh.receiveShadows = true;
      mesh.material = material;
      addSnowCover(mesh, material, snowCover, SNOW_GROUND);
      applyWorldScaledUV(mesh, tile);
      return mesh;
    };
    // Rock is steep: laid on from straight above (as the meadow's grass is) its texture would smear down every cliff. The
    // giant's flanks fall away east and west of his spine, so how far a point has dropped is added to how far out it is —
    // the texture then runs down each flank at its true length. (Eased across the spine itself, where he's nearly level.)
    const rockUvs = (mesh: Mesh, tile: number) => {
      const uv = new Float32Array((positions.length / 3) * 2);
      for (let v = 0; v < positions.length / 3; v++) {
        const x = positions[v * 3];
        const drop = 300 - positions[v * 3 + 1];
        const flank = Math.tanh((x - GIANT_SPINE_X) / 45); // -1 on his west flank, +1 on his east
        uv[v * 2] = (x + flank * drop * 0.85) / tile;
        uv[v * 2 + 1] = positions[v * 3 + 2] / tile;
      }
      mesh.setVerticesData("uv", uv);
    };
    // The giant's own rock: a photographed rock face (a dark one — lifted to a weathered grey), tiled large.
    const rock = createPbrTextureSetMaterial(scene, { name: "rock_face_03", diffuseFile: "rock_face_03_diff_1k.jpg", normalFile: "rock_face_03_nor_gl_1k.png", uScale: 1, vScale: 1 });
    rock.name = "giant-rock";
    rock.albedoColor = new Color3(0.74, 0.9, 1.12); // (cooled from the photo's warm red-brown to the giant's old grey stone)
    // (Its twin for the fringe is made first: a material can't be copied once the snow has been added to it.)
    const thinning = rock.clone("giant-rock-fringe");
    rockUvs(build("terrain-giant-rock", stone, rock, 13), 13);
    if (fringe.length) {
      thinning.zOffset = -3; // lies on the grass under it
      const edge = build(
        "terrain-giant-rock-fringe",
        fringe,
        thinning,
        13,
        colors.map((c, i) => (i % 4 === 3 ? stoneAt[(i - 3) / 4] : c)),
      );
      rockUvs(edge, 13);
      heightBlendEdge(thinning);
      edge.hasVertexAlpha = true;
      edge.alphaIndex = 0; // before the roads and anything else see-through
    }
    const meadow = build("terrain-giant", indices, this.wilds.material as PBRMaterial, WILDS_TEXTURE_TILE_SIZE);
    setGroundLayers(meadow, groundLayersAt);
    return meadow;
  }
}
