// src/components/hud/mapArt.ts
// The picture of Eladoria both maps draw from (the minimap underneath its
// detailed capital, the big map whole): the land painted from the same
// functions the 3D world is built from — its height (shaded, so hills and
// the mountain ring read), its climates (Ganjagrad's snow, Blazeberg's dry
// gold, Dankonia's deep green, Blazington's autumn), its woods (the wilds'
// own forest mask) and its water — plus crisp vector layers on top: the
// river, the roads, the moat, every town with its wall, the shops, and
// the names.
//
// The painted land is one small canvas (ART_SIZE square, ~8.6 m a pixel),
// made once, a few rows at a time so it never holds up a frame, and shared.

import { BROOK_HALF_WIDTH, BROOK_LINE, PONDS } from "../../content/world/geography";
import { villageRoads } from "../../content/cities/towns/villageLayouts";
import { forestDensity } from "../../babylon/world/WildsBuilder";
import { GIANT_BRIDGE, GIANT_WAY, SHRINE } from "../../content/world/giant";
import { HASHENZA } from "../../content/world/lagoon";
import { BLOCK_U, BLOCK_W, CITY_BRIDGES, ISLANDS, LANDING_SQUARE, MAINLAND_PLAZA, MAIN_BRIDGE, planToWorld } from "../../content/world/hashenza";
import { LAKE_LEVEL, MAP_RADIUS, coastAt, sampleTerrainHeight } from "../../babylon/world/TerrainBuilder";
import { WALL_RADIUS } from "../../babylon/world/CityBuilder";
import { ELADORIA } from "../../content/cities";
import { placeKindOf, type PlaceKind } from "../../content/hints";
import { TOWN_DESIGNS, townStreets } from "../../content/cities/towns";
import {
  GIANT_TRACK,
  HAMLET_SITES,
  HARBOR_CENTER,
  HARBOR_RADIUS,
  MOAT_INNER,
  MOAT_OUTER,
  OUTSKIRT_SPOTS,
  RIVER_HALF_WIDTH,
  RIVER_LINE,
  ROAD_HALF_WIDTH,
  ROAD_LINES,
  SPLIFFORD_CENTER,
  TOWN_SITES,
  climateAt,
  isWater,
  type Point,
  BATTLE_AREA,
  WYVERN_REST,
  LOST_RUINS, distanceToCoast, HAMLET_LANES, HAMLET_LANE_HALF_WIDTH } from "../../content/world/geography";
import { TRAIL_HALF_WIDTH, trailLines } from "../../content/world/trails";

/** The art covers the world square out to this far from the centre: the whole island (the giant's headland too) and a strip of sea round it. */
export const WORLD_HALF = (() => {
  let half = 0;
  for (let i = 0; i < 720; i++) {
    const a = (i / 720) * Math.PI * 2;
    const r = coastAt(Math.sin(a), Math.cos(a));
    half = Math.max(half, Math.abs(Math.sin(a)) * r, Math.abs(Math.cos(a)) * r);
  }
  return Math.ceil(half + 180);
})();
const ART_SIZE = 512;
/** Over how many metres either side of the coast's line the art's land passes into its sea (about a pixel). */
const SHORE_BLEND = 7;
const ROWS_PER_SLICE = 6;

export const WATER_COLOR = "#2c5f7c";
const ROAD_COLOR = "rgba(222, 198, 146, 0.9)";

let art: HTMLCanvasElement | null = null;
let building = false;
const waiting: (() => void)[] = [];

/** The painted land, if it's ready; starts painting it (and calls `onReady` when done) if not. */
export function getWorldArt(onReady?: () => void): HTMLCanvasElement | null {
  if (art) return art;
  if (onReady) waiting.push(onReady);
  if (!building) {
    building = true;
    paintArt();
  }
  return null;
}

type RGB = [number, number, number];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const GRASS: RGB = [118, 138, 84];
const DRY: RGB = [196, 172, 104];
const LUSH: RGB = [70, 118, 62];
const AUTUMN: RGB = [176, 120, 70];
const SNOW: RGB = [226, 233, 240];
const FOREST: RGB = [44, 76, 46];
const SNOW_FOREST: RGB = [118, 140, 132];
const ROCK: RGB = [128, 126, 120];
const PEAK: RGB = [232, 236, 242];
const PLATEAU: RGB = [150, 136, 106];
const WATER: RGB = [44, 95, 124];
const SAND: RGB = [214, 188, 132];
const SEA: RGB = [38, 84, 116];
const DEEP_SEA: RGB = [26, 60, 92];

function landColor(x: number, z: number, h: number): RGB {
  const dist = Math.hypot(x, z);
  // The sea all round the island (deeper further out), and its beaches.
  const shore = distanceToCoast(x, z);
  const seaHere = () => mix(SEA, DEEP_SEA, Math.min(1, Math.max(0, (LAKE_LEVEL - h) / 10)));
  // (Past the shore's line, by more than a pixel of the art: all sea. Over the pixel or two at the line itself, one blended into the other — no stair-steps.)
  if (shore > SHORE_BLEND) return seaHere();
  if (isWater(x, z)) return WATER;
  if (dist < 250) return PLATEAU;
  const { climate, weight } = climateAt(x, z);
  let c = GRASS;
  if (climate === "dry") c = mix(c, DRY, weight);
  else if (climate === "humid") c = mix(c, LUSH, weight);
  else if (climate === "autumn") c = mix(c, AUTUMN, weight * 0.85);
  else if (climate === "snow") c = mix(c, SNOW, weight);
  const forest = forestDensity(x, z);
  if (forest > 0.05) c = mix(c, climate === "snow" && weight > 0.5 ? SNOW_FOREST : FOREST, Math.min(1, forest * 1.2) * 0.85);
  // The Lost Haze Ruins' basin of sand — shown, but not named (the place stays a secret till it's found).
  const ruins = Math.hypot(x - LOST_RUINS.center.x, z - LOST_RUINS.center.z);
  c = mix(c, SAND, Math.min(1, Math.max(0, (LOST_RUINS.blendRadius - ruins) / (LOST_RUINS.blendRadius - LOST_RUINS.flatRadius))));
  c = mix(c, SAND, Math.min(1, Math.max(0, (shore + 34) / 22)) * 0.75);
  // High ground (only the Sleeping Giant rises so far now): bare rock, snow up top.
  c = mix(c, ROCK, Math.min(1, Math.max(0, (h - 30) / 60)));
  c = mix(c, PEAK, Math.min(1, Math.max(0, (h - 140) / 50)));
  if (shore > -SHORE_BLEND) c = mix(c, seaHere(), (shore + SHORE_BLEND) / (SHORE_BLEND * 2));
  return c;
}

function paintArt() {
  const canvas = document.createElement("canvas");
  canvas.width = ART_SIZE;
  canvas.height = ART_SIZE;
  const ctx = canvas.getContext("2d")!;
  const image = ctx.createImageData(ART_SIZE, ART_SIZE);
  const step = (WORLD_HALF * 2) / ART_SIZE;
  let row = 0;
  const slice = () => {
    const end = Math.min(ART_SIZE, row + ROWS_PER_SLICE);
    for (; row < end; row++) {
      const z = WORLD_HALF - (row + 0.5) * step;
      for (let col = 0; col < ART_SIZE; col++) {
        const x = -WORLD_HALF + (col + 0.5) * step;
        const k = (row * ART_SIZE + col) * 4;
        if (Math.hypot(x, z) > MAP_RADIUS) {
          image.data[k + 3] = 0;
          continue;
        }
        const h = sampleTerrainHeight(x, z);
        const c = landColor(x, z, h);
        // Light from the north-west: slopes facing it brighter, away from it darker.
        const shade = 1 + Math.max(-0.35, Math.min(0.35, (sampleTerrainHeight(x - step, z + step) - h) * -0.035));
        image.data[k] = Math.min(255, c[0] * shade);
        image.data[k + 1] = Math.min(255, c[1] * shade);
        image.data[k + 2] = Math.min(255, c[2] * shade);
        image.data[k + 3] = 255;
      }
    }
    if (row < ART_SIZE) {
      setTimeout(slice, 0);
      return;
    }
    ctx.putImageData(image, 0, 0);
    art = canvas;
    waiting.splice(0).forEach((f) => f());
  };
  slice();
}

/** How a map maps the world onto its canvas: north up, `scale` pixels a metre. */
export interface MapView {
  toScreen(x: number, z: number): [number, number];
  scale: number;
}

/** The painted land, placed in the view. */
export function drawArt(ctx: CanvasRenderingContext2D, view: MapView, image: HTMLCanvasElement) {
  const [x, y] = view.toScreen(-WORLD_HALF, WORLD_HALF);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(image, x, y, WORLD_HALF * 2 * view.scale, WORLD_HALF * 2 * view.scale);
}

function strokeLine(ctx: CanvasRenderingContext2D, view: MapView, line: Point[], width: number, color: string, minPx = 1, skip?: (p: Point) => boolean) {
  ctx.beginPath();
  // (Where `skip` says, the line's left out — drawn in pieces round it.)
  let open = false;
  line.forEach((p) => {
    if (skip?.(p)) {
      open = false;
      return;
    }
    const [x, y] = view.toScreen(p.x, p.z);
    if (!open) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
    open = true;
  });
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(minPx, width * view.scale);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.stroke();
}

function disc(ctx: CanvasRenderingContext2D, view: MapView, at: Point, radius: number, fill: string | null, stroke?: string, strokeWidth = 0) {
  const [x, y] = view.toScreen(at.x, at.z);
  ctx.beginPath();
  ctx.arc(x, y, Math.max(1, radius * view.scale), 0, Math.PI * 2);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = Math.max(1, strokeWidth * view.scale);
    ctx.stroke();
  }
}

/** Inside a village, a town, the capital or Splifford — where, zoomed out, the map leaves the roads off. */
function insidePlace(p: Point): boolean {
  if (p.x * p.x + p.z * p.z < WALL_RADIUS * WALL_RADIUS) return true;
  if (Math.hypot(p.x - SPLIFFORD_CENTER.x, p.z - SPLIFFORD_CENTER.z) < 62) return true;
  for (const t of TOWN_SITES) if (Math.hypot(p.x - t.center.x, p.z - t.center.z) < t.flatRadius) return true;
  for (const h of HAMLET_SITES) if (Math.hypot(p.x - h.center.x, p.z - h.center.z) < h.flatRadius) return true;
  return false;
}

/** The towns' colours on the map — their roofs. */
const TOWN_COLORS: Record<string, string> = {
  blazeberg: "#b5603f",
  dankonia: "#d9dccf",
  ganjagrad: "#9aa7b4",
  blazington: "#b5603f", // (the Blaze Fest's warm terracotta — Blazeberg's, before it went)
};

/** The water, roads, towns and their walls, the countryside places. `detailed` adds the small things (shops, places), for a closer look. */
export function drawFeatures(ctx: CanvasRenderingContext2D, view: MapView, detailed: boolean) {
  strokeLine(ctx, view, RIVER_LINE, RIVER_HALF_WIDTH * 2, WATER_COLOR, 2);
  strokeLine(ctx, view, BROOK_LINE, BROOK_HALF_WIDTH * 2, WATER_COLOR, 1.2);
  for (const p of PONDS) disc(ctx, view, p, p.r, WATER_COLOR);
  disc(ctx, view, HARBOR_CENTER, HARBOR_RADIUS, WATER_COLOR);
  // Kushtar's moat, then the roads over it.
  disc(ctx, view, { x: 0, z: 0 }, (MOAT_INNER + MOAT_OUTER) / 2, null, WATER_COLOR, MOAT_OUTER - MOAT_INNER);
  // (Zoomed out, only the ways between the places: their streets — a road's own way through a village or town too — once looked at
  // closely, as the shops are. The user, 2026-11-27.)
  const inside = detailed ? undefined : insidePlace;
  for (const line of ROAD_LINES) strokeLine(ctx, view, line, ROAD_HALF_WIDTH * 2, ROAD_COLOR, 1.5, inside);
  for (const line of villageRoads()) strokeLine(ctx, view, line, ROAD_HALF_WIDTH * 2, ROAD_COLOR, 1.2, inside);
  // Each village's lane down to its road, and the footpaths between the roads (they weren't on the map — 2026-11-26).
  for (const line of HAMLET_LANES) strokeLine(ctx, view, line, HAMLET_LANE_HALF_WIDTH * 2, ROAD_COLOR, 1.2, inside);
  for (const line of trailLines()) strokeLine(ctx, view, line, TRAIL_HALF_WIDTH * 2, "rgba(190, 170, 130, 0.7)", 0.8, inside);
  // The way up the Sleeping Giant (the bridge, the trail, the great stair — the caves between them stay off the map).
  strokeLine(ctx, view, GIANT_TRACK, ROAD_HALF_WIDTH * 2, ROAD_COLOR, 1.2);
  strokeLine(ctx, view, [GIANT_BRIDGE.east, GIANT_BRIDGE.west], ROAD_HALF_WIDTH * 2, "#8f8a80", 1.5);
  for (const line of GIANT_WAY) strokeLine(ctx, view, line, ROAD_HALF_WIDTH * 2, ROAD_COLOR, 1.2);
  // The Battle Area: its ruins inside its wall, in a dusky red.
  disc(ctx, view, BATTLE_AREA.center, BATTLE_AREA.wallRadius, "#8a6a5e", "#3b2a26", 6);
  // The Wyvern's Rest: scorched earth.
  disc(ctx, view, WYVERN_REST.center, WYVERN_REST.radius, "#5b5148", "#2c2622", 4);
  // The capital: its streets inside the wall, the wall itself.
  disc(ctx, view, { x: 0, z: 0 }, WALL_RADIUS, "#a3927a", "#4b463f", 6);
  if (detailed) {
  ctx.save();
  ctx.strokeStyle = "rgba(240, 225, 190, 0.7)";
  ctx.lineWidth = Math.max(1, 8 * view.scale);
  for (const [dx, dz] of [
    [1, 0],
    [0, 1],
  ]) {
    const [x1, y1] = view.toScreen(-dx * WALL_RADIUS, -dz * WALL_RADIUS);
    const [x2, y2] = view.toScreen(dx * WALL_RADIUS, dz * WALL_RADIUS);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  ctx.restore();
  }
  disc(ctx, view, { x: 0, z: 0 }, 30, "#d8c7a0");
  // Splifford.
  disc(ctx, view, SPLIFFORD_CENTER, 62, "rgba(185, 162, 122, 0.85)");
  // The towns: their ground, their wall, their lake.
  for (const t of TOWN_SITES) {
    disc(ctx, view, t.center, t.flatRadius, TOWN_COLORS[t.id] ?? "#a3927a", "#3f3a33", 5);
    if (t.lake) disc(ctx, view, { x: t.center.x + t.lake.east, z: t.center.z + t.lake.north }, t.lake.radius, WATER_COLOR);
  }
  for (const design of detailed ? TOWN_DESIGNS : []) {
    for (const st of townStreets(design)) {
      if (st.width < 3.5) continue;
      ctx.beginPath();
      st.pts.forEach((p, i) => {
        const [x, y] = view.toScreen(p.x, p.z);
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      });
      ctx.strokeStyle = "rgba(240, 225, 190, 0.55)";
      ctx.lineWidth = Math.max(1, st.width * view.scale);
      ctx.stroke();
    }
    disc(ctx, view, design.site.center, design.plazaRadius, "rgba(240, 225, 190, 0.7)");
  }
  // Hashenza: its islands, and the bridges and causeway that join them (and it to the mainland).
  for (const isle of ISLANDS) {
    const corners = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([a, b]) => view.toScreen(...(Object.values(planToWorld(isle.u + (a * BLOCK_U) / 2, isle.w + (b * BLOCK_W) / 2)) as [number, number])));
    ctx.beginPath();
    corners.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = isle.kind === "houses" ? "#b98a68" : "#d8c7a0";
    ctx.fill();
  }
  {
    const q = LANDING_SQUARE;
    ctx.beginPath();
    [
      [q.u0, q.w0],
      [q.u1, q.w0],
      [q.u1, q.w1],
      [q.u0, q.w1],
    ].forEach(([u, w], i) => {
      const p = planToWorld(u, w);
      const [x, y] = view.toScreen(p.x, p.z);
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    ctx.closePath();
    ctx.fillStyle = "#d8c7a0";
    ctx.fill();
  }
  for (const b of CITY_BRIDGES) strokeLine(ctx, view, [b.a, b.b], b.width, "#d8c7a0", 1.2);
  // The plaza before Hashenza's great bridge: the road's end and the bridge's, joined.
  disc(ctx, view, MAINLAND_PLAZA, MAINLAND_PLAZA.radius, ROAD_COLOR);
  strokeLine(ctx, view, [MAINLAND_PLAZA, MAIN_BRIDGE.a, MAIN_BRIDGE.b], MAIN_BRIDGE.width, "#d8c7a0", 1.2);
  if (!detailed) return;
  // The countryside places: small dots.
  ctx.fillStyle = "rgba(90, 64, 40, 0.85)";
  for (const o of OUTSKIRT_SPOTS) {
    if (o.kind === "plot" || o.kind === "yard") continue; // (the towns' own back yards: no places to find)
    const [x, y] = view.toScreen(o.x, o.z);
    ctx.fillRect(x - 2, y - 2, 4, 4);
  }
}

/** Each kind of place's map mark, GTA-style: its initials on its colour. */
const BADGE_STYLE: Record<PlaceKind, { label: string; color: string }> = {
  shop: { label: "DL", color: "#15803d" }, // (the dealers)
  weapons: { label: "HS", color: "#991b1b" },
  feats: { label: "CH", color: "#7e22ce" },
  coffee: { label: "CS", color: "#92400e" },
  werkstatt: { label: "WS", color: "#334155" },
  smith: { label: "WF", color: "#c2410c" },
  support: { label: "$", color: "#0f766e" },
};

/** The marks as the legend lists them: initials, colour, what they are. */
export const LEGEND_BADGES: [string, string, string][] = [
  ["M", "#fbbf24", "Main quest"],
  [BADGE_STYLE.shop.label, BADGE_STYLE.shop.color, "Dealer"],
  [BADGE_STYLE.weapons.label, BADGE_STYLE.weapons.color, "Headshop"],
  [BADGE_STYLE.coffee.label, BADGE_STYLE.coffee.color, "Coffeeshop"],
  [BADGE_STYLE.feats.label, BADGE_STYLE.feats.color, "Challenge Hall"],
  [BADGE_STYLE.werkstatt.label, BADGE_STYLE.werkstatt.color, "Werkstatt"],
  [BADGE_STYLE.smith.label, BADGE_STYLE.smith.color, "Waffenschmied"],
  [BADGE_STYLE.support.label, BADGE_STYLE.support.color, "Customer Support"],
];

/** Every shop, hall and Werkstatt in Eladoria, with its mark. */
export const SHOP_BADGES: { x: number; z: number; kind: PlaceKind; label: string; color: string }[] = ELADORIA.npcs.flatMap((npc) => {
  const kind = placeKindOf(npc.id);
  return kind ? [{ x: npc.position.x, z: npc.position.z, kind, ...BADGE_STYLE[kind] }] : [];
});

/**
 * One map mark, upright at (x, y): a little rounded tag in the place's colour with a light rim and its initials — the main story's
 * objective a gold disc with an "M". `size` scales it.
 */
export function drawBadge(ctx: CanvasRenderingContext2D, x: number, y: number, label: string, color: string, size = 1) {
  const w = (label.length > 1 ? 17 : 13) * size;
  const h = 12 * size;
  ctx.beginPath();
  if (label === "M") ctx.arc(x, y, 7.5 * size, 0, Math.PI * 2);
  else ctx.roundRect(x - w / 2, y - h / 2, w, h, 3 * size);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 1.4 * size;
  ctx.strokeStyle = label === "M" ? "#451a03" : "#fef3c7";
  ctx.stroke();
  ctx.fillStyle = label === "M" ? "#451a03" : "#fef3c7";
  ctx.font = `bold ${Math.round(8.5 * size)}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, x, y + 0.5 * size);
}

/** The shops' marks on the big map (it doesn't turn, so they're simply drawn where they are). */
export function drawShops(ctx: CanvasRenderingContext2D, view: MapView, size = 1) {
  // (Shops side by side, seen from far out: nudged apart, each clear of the last — not printed over one another.)
  const taken: [number, number][] = [];
  const room = 25 * size;
  for (const b of SHOP_BADGES) {
    const [startX, y] = view.toScreen(b.x, b.z);
    let x = startX;
    for (let tries = 0; tries < 8 && taken.some(([tx, ty]) => Math.abs(tx - x) < room && Math.abs(ty - y) < room * 0.7); tries++) x += room;
    taken.push([x, y]);
    drawBadge(ctx, x, y, b.label, b.color, size);
  }
}

/** Every place's name, and where it is. */
export const PLACES: { name: string; at: Point; capital?: boolean; hamlet?: boolean }[] = [
  { name: "Kushtar", at: { x: 0, z: 0 }, capital: true },
  { name: "Battle Area", at: BATTLE_AREA.center },
  { name: "The Wyvern's Rest", at: WYVERN_REST.center },
  { name: "Splifford", at: SPLIFFORD_CENTER },
  ...TOWN_DESIGNS.map((d) => ({ name: d.name, at: d.site.center })),
  ...HAMLET_SITES.map((h) => ({ name: h.name, at: h.center, hamlet: true })),
  { name: "The Hotbox", at: { x: SHRINE.x, z: SHRINE.z } },
  { name: HASHENZA.name, at: HASHENZA.center },
];

/** The places' names, each over a round marker — always shown, so the player knows where to go even before they've been. */
export function drawPlaceNames(ctx: CanvasRenderingContext2D, view: MapView, fontPx = 15) {
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const p of PLACES) {
    const [x, y] = view.toScreen(p.at.x, p.at.z);
    const r = p.capital ? 7 : p.hamlet ? 3.5 : 5.5;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = p.capital ? "#fbbf24" : "#fde68a";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#1c1917";
    ctx.stroke();
    const size = p.capital ? fontPx * 1.25 : p.hamlet ? fontPx * 0.75 : fontPx;
    ctx.font = `bold ${size}px Georgia, serif`;
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(20, 16, 12, 0.85)";
    ctx.strokeText(p.name, x, y - r - size * 0.75);
    ctx.fillStyle = "#fef3c7";
    ctx.fillText(p.name, x, y - r - size * 0.75);
  }
}

/** A waypoint pin: a purple teardrop with a white centre, its tip on the spot. */
export function drawWaypointPin(ctx: CanvasRenderingContext2D, x: number, y: number, size = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(-3, -6, -9, -10, -9, -16);
  ctx.arc(0, -16, 9, Math.PI, 0);
  ctx.bezierCurveTo(9, -10, 3, -6, 0, 0);
  ctx.fillStyle = "#a855f7";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#f5f3ff";
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, -16, 3.5, 0, Math.PI * 2);
  ctx.fillStyle = "#f5f3ff";
  ctx.fill();
  ctx.restore();
}
