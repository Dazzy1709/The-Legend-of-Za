// src/components/hud/Minimap.tsx
// A rotating, player-centered local-area minimap — shows a fixed WORLD
// radius around the player (not the whole city at once), rotated so the
// player's current facing is always "up." Built from the same pure,
// Babylon-free generator functions CityBuilder itself uses to lay the
// real city out (generateCityLayout, buildAvenueFrontage,
// generateOutskirtsHomesteads, all exported from CityBuilder.ts
// specifically for this), plus the hand-placed landmarks and district
// geometry — not a live second camera render, and not a hand-drawn
// approximation either: this is the actual building layout.
//
// Rendering is split in two for cost reasons. The full world (every
// building, the full street grid, district regions, the wall, the lake,
// landmark and interactable-NPC markers) is rendered ONCE, at load, onto
// an offscreen canvas sized to cover the whole world at this component's
// fixed world-to-pixel scale. Every frame, the visible canvas just
// re-draws that one offscreen image with a translate+rotate transform
// (to re-center it on the player's current position and rotate it to
// the player's current facing) — one drawImage call, not re-drawing
// hundreds of buildings and dozens of streets 60 times a second.

import { villageRoads } from "../../content/cities/towns/villageLayouts";
import { useEffect, useRef, useState } from "react";
import { GameEngine } from "../../babylon/core/GameEngine";
import { generateCityLayout, generateOutskirtsHomesteads, WALL_RADIUS } from "../../babylon/world/CityBuilder";
import { KUSHTAR_STREETS, PLAZA_DISCS } from "../../content/cities/kushtar/plan";
import { ADEL_RING_OUTER_RADIUS, DISTRICTS } from "../../babylon/world/Districts";
import { BUILDINGS } from "../../content/cities/kushtar/placements";
import { BUILDINGS as SPLIFFORD_BUILDINGS, SAFE_HOUSES, SPLIFFORD_LANES } from "../../content/cities/splifford/placements";
import { DECKS, HARBOR_CENTER, HARBOR_RADIUS, RIVER_HALF_WIDTH, RIVER_LINE, ROAD_HALF_WIDTH, ROAD_LINE, ROAD_LINES, WATCHTOWER, inSplifford, type Point } from "../../content/world/geography";
import { landmarkAt, TOWN_BUILDINGS, TOWN_DESIGNS, townStreets, type TownDesign } from "../../content/cities/towns";
import type { BuildingPlacement } from "../../types";
import { GIANT_BRIDGE, GIANT_WAY } from "../../content/world/giant";
import { BLOCK_U, BLOCK_W, CITY_BRIDGES, ISLANDS, LANDING_SQUARE, planToWorld } from "../../content/world/hashenza";
import { BATTLE_AREA, HAMLET_LANES, HAMLET_LANE_HALF_WIDTH } from "../../content/world/geography";
import { TRAIL_HALF_WIDTH, trailLines } from "../../content/world/trails";
import { drawArt, drawBadge, drawWaypointPin, getWorldArt, PLACES, SHOP_BADGES, WATER_COLOR } from "./mapArt";
import { MOAT_BRIDGE_HALF_WIDTH, MOAT_INNER, MOAT_OUTER } from "../../content/world/geography";
import { tapHandlers } from "../controls/tap";

const MAP_WIDTH = 272; // px — the visible rectangular widget, bottom-right
const MAP_HEIGHT = 184;
const MAP_PADDING = 6; // px between the widget's edge and its usable drawing area
const MAP_CORNER = 10; // px rounding of the widget's corners
const MAP_RADIUS = MAP_HEIGHT / 2; // the shorter half-extent — sets the scale, so LOCAL_VIEW_RADIUS fits top to bottom
/** World-space radius actually shown around the player at any moment — this is what makes it a local view rather than the whole city shrunk down; buildings and streets need to be at a scale large enough to actually read. */
const LOCAL_VIEW_RADIUS = 125; // (wide enough that a town's streets and houses show well before he's in them)
const WORLD_TO_MAP_SCALE = (MAP_RADIUS - MAP_PADDING) / LOCAL_VIEW_RADIUS;

/** The offscreen cache covers the capital and, to the west, Splifford and the road between (the player can be anywhere there), at the same scale as the local view above. */
const OFFSCREEN_WORLD_RADIUS = WALL_RADIUS + 12;
const OFFSCREEN_WEST = -560;
const OFFSCREEN_NORTH = OFFSCREEN_WORLD_RADIUS;
const OFFSCREEN_WIDTH = Math.ceil((OFFSCREEN_WORLD_RADIUS - OFFSCREEN_WEST) * WORLD_TO_MAP_SCALE);
const OFFSCREEN_HEIGHT = Math.ceil(OFFSCREEN_WORLD_RADIUS * 2 * WORLD_TO_MAP_SCALE);

interface MinimapProps {
  engineRef: React.MutableRefObject<GameEngine | null>;
  /** Position classes — bottom-right by default. */
  className?: string;
  /** Tapped: open the big map. */
  onOpenMap?: () => void;
  /** On a keyboard, the key that opens the map too — shown in the corner. */
  hotkey?: string;
}

/** World (x, z) -> offscreen-canvas (x, y). North (+z) is up, east (+x) is right — same convention bearingDeg()/facingYaw already use. */
function worldToOffscreen(x: number, z: number): [number, number] {
  return [(x - OFFSCREEN_WEST) * WORLD_TO_MAP_SCALE, (OFFSCREEN_NORTH - z) * WORLD_TO_MAP_SCALE];
}

function drawDistrictWedge(ctx: CanvasRenderingContext2D, bearingCenterDeg: number, color: string) {
  const steps = 20;
  const startDeg = bearingCenterDeg - 60;
  const endDeg = bearingCenterDeg + 60;
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const deg = startDeg + ((endDeg - startDeg) * i) / steps;
    const rad = (deg * Math.PI) / 180;
    const [cx, cy] = worldToOffscreen(OFFSCREEN_WORLD_RADIUS * Math.sin(rad), OFFSCREEN_WORLD_RADIUS * Math.cos(rad));
    if (i === 0) ctx.moveTo(cx, cy);
    else ctx.lineTo(cx, cy);
  }
  for (let i = steps; i >= 0; i--) {
    const deg = startDeg + ((endDeg - startDeg) * i) / steps;
    const rad = (deg * Math.PI) / 180;
    const [cx, cy] = worldToOffscreen(ADEL_RING_OUTER_RADIUS * Math.sin(rad), ADEL_RING_OUTER_RADIUS * Math.cos(rad));
    ctx.lineTo(cx, cy);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

function drawBuilding(ctx: CanvasRenderingContext2D, b: BuildingPlacement, color: string) {
  const [cx, cy] = worldToOffscreen(b.position.x, b.position.z);
  const w = Math.max(1.5, b.width * WORLD_TO_MAP_SCALE);
  const d = Math.max(1.5, b.depth * WORLD_TO_MAP_SCALE);
  ctx.fillStyle = color;
  ctx.fillRect(cx - w / 2, cy - d / 2, w, d);
}

/** A thick line along a path (the river, the road). */
function strokePath(ctx: CanvasRenderingContext2D, line: Point[], width: number, color: string) {
  ctx.beginPath();
  line.forEach((p, i) => {
    const [x, y] = worldToOffscreen(p.x, p.z);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = color;
  ctx.lineWidth = width * WORLD_TO_MAP_SCALE;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.stroke();
}

/**
 * The lines drawn over the land every frame — the roads to the towns, the way up the Sleeping Giant, Hashenza's bridges — cut into
 * short stretches with their bounds, so only the few round the player are drawn (the map shows ~55 m; the roads run for kilometres).
 */
interface MapStretch {
  points: Point[];
  width: number;
  color: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

function stretches(line: Point[], width: number, color: string, size = 20): MapStretch[] {
  const out: MapStretch[] = [];
  for (let i = 0; i < line.length - 1; i += size) {
    const points = line.slice(i, i + size + 1);
    const xs = points.map((p) => p.x);
    const zs = points.map((p) => p.z);
    out.push({ points, width, color, minX: Math.min(...xs) - width, maxX: Math.max(...xs) + width, minZ: Math.min(...zs) - width, maxZ: Math.max(...zs) + width });
  }
  return out;
}

const ROAD_COLOR = "rgba(214, 190, 140, 0.8)";
const MAP_STRETCHES: MapStretch[] = [
  ...ROAD_LINES.slice(1).flatMap((line) => stretches(line, ROAD_HALF_WIDTH * 2, ROAD_COLOR)),
  ...villageRoads().flatMap((line) => stretches(line, ROAD_HALF_WIDTH * 2, ROAD_COLOR)),
  // (Each village's lane down to its road, and the footpaths between the roads — on the map too since 2026-11-26.)
  ...HAMLET_LANES.flatMap((line) => stretches(line, HAMLET_LANE_HALF_WIDTH * 2, ROAD_COLOR)),
  ...trailLines().flatMap((line) => stretches(line, TRAIL_HALF_WIDTH * 2, "rgba(200, 180, 140, 0.55)")),
  ...stretches([GIANT_BRIDGE.east, GIANT_BRIDGE.west], ROAD_HALF_WIDTH * 2, "#8f8a80"),
  ...GIANT_WAY.flatMap((line) => stretches(line, ROAD_HALF_WIDTH * 2, ROAD_COLOR)),
  ...CITY_BRIDGES.flatMap((b) => stretches([b.a, b.b], b.width, "#d8c7a0")),
];

/** Hashenza's islands, as world-space corners — drawn when the player's near the city. */
const CITY_ISLANDS = ISLANDS.map((isle) => ({
  corners: [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([a, b]) => planToWorld(isle.u + (a * BLOCK_U) / 2, isle.w + (b * BLOCK_W) / 2)),
  color: isle.kind === "houses" ? "#b98a68" : "#d8c7a0",
})).concat({
  // The arrival square before the doge's palace, where the great bridge comes down.
  corners: [
    [LANDING_SQUARE.u0, LANDING_SQUARE.w0],
    [LANDING_SQUARE.u1, LANDING_SQUARE.w0],
    [LANDING_SQUARE.u1, LANDING_SQUARE.w1],
    [LANDING_SQUARE.u0, LANDING_SQUARE.w1],
  ].map(([u, w]) => planToWorld(u, w)),
  color: "#d8c7a0",
});
const CITY_MIDDLE = planToWorld(0, 0);

/** Splifford: its river and harbour, the road to the capital, its lanes, docks and houses, and the watchtower. */
function drawSplifford(ctx: CanvasRenderingContext2D) {
  strokePath(ctx, ROAD_LINE, ROAD_HALF_WIDTH * 2, "rgba(214, 190, 140, 0.8)");
  strokePath(ctx, RIVER_LINE, RIVER_HALF_WIDTH * 2, "#1c4c63");
  const [hx, hy] = worldToOffscreen(HARBOR_CENTER.x, HARBOR_CENTER.z);
  ctx.beginPath();
  ctx.arc(hx, hy, HARBOR_RADIUS * WORLD_TO_MAP_SCALE, 0, Math.PI * 2);
  ctx.fillStyle = "#1c4c63";
  ctx.fill();
  for (const l of SPLIFFORD_LANES) strokePath(ctx, [inSplifford(...l.from), inSplifford(...l.to)], l.width, "rgba(214, 190, 140, 0.8)");
  for (const d of DECKS) {
    const [x1, y1] = worldToOffscreen(d.minX, d.maxZ);
    ctx.fillStyle = "#8a6a44";
    ctx.fillRect(x1, y1, (d.maxX - d.minX) * WORLD_TO_MAP_SCALE, (d.maxZ - d.minZ) * WORLD_TO_MAP_SCALE);
  }
  for (const b of SPLIFFORD_BUILDINGS) drawBuilding(ctx, b, "#b9a27a");
  const [tx, ty] = worldToOffscreen(WATCHTOWER.x, WATCHTOWER.z);
  ctx.beginPath();
  ctx.arc(tx, ty, 3.2 * WORLD_TO_MAP_SCALE, 0, Math.PI * 2);
  ctx.fillStyle = "#8a8578";
  ctx.fill();
}

/** Renders the whole world once onto an offscreen canvas — everything from generateCityLayout/buildAvenueFrontage/generateOutskirtsHomesteads (the same pure functions CityBuilder itself calls to build the real city), the full street grid, district regions, the wall, the lake, and markers for landmarks and interactable NPCs. Deliberately excludes ambient crowd NPCs — CrowdManager instances aren't individually tracked anywhere accessible outside Babylon, and per the request only NPCs the player can actually talk to should show up here. */
function renderWorldToOffscreen(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = OFFSCREEN_WIDTH;
  canvas.height = OFFSCREEN_HEIGHT;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#2b3a24"; // outskirts/countryside base
  ctx.fillRect(0, 0, OFFSCREEN_WIDTH, OFFSCREEN_HEIGHT);

  for (const d of DISTRICTS) {
    if (d.id === "noble") continue;
    drawDistrictWedge(ctx, d.bearingDeg, d.palette[0]);
  }
  const noble = DISTRICTS.find((d) => d.id === "noble");
  const [ringCx, ringCy] = worldToOffscreen(12, 12); // (the noble quarter round the castle — see Districts)
  ctx.beginPath();
  ctx.arc(ringCx, ringCy, ADEL_RING_OUTER_RADIUS * WORLD_TO_MAP_SCALE, 0, Math.PI * 2);
  ctx.fillStyle = noble?.palette[0] ?? "#8a8578";
  ctx.fill();

  // The plaza round the castle, and the capital's winding streets (content/cities/kushtar/plan) — the main ways in from the gates
  // drawn thicker and brighter.
  for (const d of PLAZA_DISCS) {
    const [px, py] = worldToOffscreen(d.x, d.z);
    ctx.beginPath();
    ctx.arc(px, py, d.r * WORLD_TO_MAP_SCALE, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(200, 190, 165, 0.55)";
    ctx.fill();
  }
  for (const street of KUSHTAR_STREETS) {
    ctx.strokeStyle = street.main ? "rgba(235, 226, 205, 0.8)" : "rgba(200, 190, 165, 0.45)";
    ctx.lineWidth = Math.max(street.main ? 3 : 1.5, street.width * WORLD_TO_MAP_SCALE);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    street.pts.forEach((p, i) => {
      const [x, y] = worldToOffscreen(p.x, p.z);
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    ctx.stroke();
  }

  // Every generated building — the actual procedural city layout, not
  // just the hand-placed landmarks.
  const layout = generateCityLayout();
  for (const b of layout.buildings) drawBuilding(ctx, b, "#9c8f74");
  for (const b of generateOutskirtsHomesteads()) drawBuilding(ctx, b, "#6b7a4e");

  // Hand-placed landmarks on top — the palace stands out; everything
  // else in BUILDINGS gets a plainer marker.
  for (const b of BUILDINGS) {
    const [cx, cy] = worldToOffscreen(b.position.x, b.position.z);
    const isPalace = b.id === "palace-gate";
    ctx.beginPath();
    ctx.arc(cx, cy, isPalace ? 5 : 3, 0, Math.PI * 2);
    ctx.fillStyle = isPalace ? "#ffd76a" : "#e8dcc0";
    ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,0.45)";
    ctx.lineWidth = 0.75;
    ctx.stroke();
  }

  // The city wall.
  const [wallCx, wallCy] = worldToOffscreen(0, 0);
  ctx.beginPath();
  ctx.arc(wallCx, wallCy, WALL_RADIUS * WORLD_TO_MAP_SCALE, 0, Math.PI * 2);
  ctx.strokeStyle = "#c9b98a";
  ctx.lineWidth = 3;
  ctx.stroke();

  drawSplifford(ctx);

  // The player's safe house — a small green house glyph.
  for (const house of SAFE_HOUSES) {
    const [cx, cy] = worldToOffscreen(house.building.position.x, house.building.position.z);
    ctx.beginPath();
    ctx.moveTo(cx, cy - 6);
    ctx.lineTo(cx + 5.5, cy - 1);
    ctx.lineTo(cx + 4, cy - 1);
    ctx.lineTo(cx + 4, cy + 4.5);
    ctx.lineTo(cx - 4, cy + 4.5);
    ctx.lineTo(cx - 4, cy - 1);
    ctx.lineTo(cx - 5.5, cy - 1);
    ctx.closePath();
    ctx.fillStyle = "#34d399";
    ctx.strokeStyle = "rgba(0,0,0,0.7)";
    ctx.lineWidth = 1;
    ctx.fill();
    ctx.stroke();
  }

  return canvas;
}

/** The other towns' map images: a little canvas each (the main one only covers the capital and Splifford — stretching it over the whole world would cost the phone ~11 MB). */
interface TownMap {
  canvas: HTMLCanvasElement;
  /** World x/z of the canvas's top-left corner. */
  minX: number;
  maxZ: number;
  center: Point;
}

const TOWN_MAP_MARGIN = 12;
/** A town's map is only drawn while the player's within this of it. */
const TOWN_MAP_SHOW_DISTANCE = 400;

function renderTownMap(design: TownDesign): TownMap {
  const { site } = design;
  const half = site.flatRadius + TOWN_MAP_MARGIN;
  const size = Math.ceil(half * 2 * WORLD_TO_MAP_SCALE);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const minX = site.center.x - half;
  const maxZ = site.center.z + half;
  const at = (x: number, z: number): [number, number] => [(x - minX) * WORLD_TO_MAP_SCALE, (maxZ - z) * WORLD_TO_MAP_SCALE];
  const [cx, cy] = at(site.center.x, site.center.z);
  // The town's ground, fading out at its edge.
  const grd = ctx.createRadialGradient(cx, cy, site.flatRadius * 0.7 * WORLD_TO_MAP_SCALE, cx, cy, half * WORLD_TO_MAP_SCALE);
  grd.addColorStop(0, "rgba(58, 70, 46, 0.95)");
  grd.addColorStop(1, "rgba(58, 70, 46, 0)");
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, size, size);
  // Streets, the ring street, the middle.
  ctx.strokeStyle = "rgba(214, 190, 140, 0.85)";
  ctx.lineCap = "round";
  ctx.lineWidth = design.streetWidth * WORLD_TO_MAP_SCALE;
  // (Its winding streets, as they're laid — content/cities/towns' townStreets.)
  for (const st of townStreets(design)) {
    ctx.lineWidth = Math.max(1.2, st.width * WORLD_TO_MAP_SCALE);
    ctx.beginPath();
    st.pts.forEach((p, i) => (i ? ctx.lineTo(...at(p.x, p.z)) : ctx.moveTo(...at(p.x, p.z))));
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(cx, cy, design.plazaRadius * WORLD_TO_MAP_SCALE, 0, Math.PI * 2);
  ctx.fillStyle = "#cfc3a4";
  ctx.fill();
  if (site.lake) {
    const [lx, ly] = at(site.center.x + site.lake.east, site.center.z + site.lake.north);
    ctx.beginPath();
    ctx.arc(lx, ly, site.lake.radius * WORLD_TO_MAP_SCALE, 0, Math.PI * 2);
    ctx.fillStyle = "#1c4c63";
    ctx.fill();
  }
  // Houses, turned the way they stand.
  for (const b of TOWN_BUILDINGS) {
    if (b.style !== design.style) continue;
    const [hx, hy] = at(b.position.x, b.position.z);
    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(b.facingYaw ?? 0);
    ctx.fillStyle = "#b9a27a";
    ctx.fillRect((-b.width / 2) * WORLD_TO_MAP_SCALE, (-b.depth / 2) * WORLD_TO_MAP_SCALE, b.width * WORLD_TO_MAP_SCALE, b.depth * WORLD_TO_MAP_SCALE);
    ctx.restore();
  }
  // Landmarks: a gold mark each.
  for (const spot of Object.values(design.landmarks)) {
    const p = landmarkAt(design, spot);
    const [lx, ly] = at(p.x, p.z);
    ctx.beginPath();
    ctx.arc(lx, ly, Math.max(3, spot.radius * 0.35 * WORLD_TO_MAP_SCALE), 0, Math.PI * 2);
    ctx.fillStyle = "#ffd76a";
    ctx.strokeStyle = "rgba(0,0,0,0.5)";
    ctx.lineWidth = 0.75;
    ctx.fill();
    ctx.stroke();
  }
  return { canvas, minX, maxZ, center: site.center };
}

/** Pins a point (map-space offset from the centre) to the frame's edge if it's beyond it. */
function pinToFrame(rx: number, ry: number, inset: number): [number, number, boolean] {
  const limitX = MAP_WIDTH / 2 - MAP_PADDING - inset;
  const limitY = MAP_HEIGHT / 2 - MAP_PADDING - inset;
  const k = Math.min(1, limitX / Math.max(1e-6, Math.abs(rx)), limitY / Math.max(1e-6, Math.abs(ry)));
  return [rx * k, ry * k, k < 1];
}

export function Minimap({ engineRef, className = "bottom-4 right-4", onOpenMap, hotkey }: MinimapProps) {
  const visibleCanvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef<number | undefined>(undefined);

  // The whole world only ever needs rendering once — nothing about the
  // city layout changes at runtime. A lazy useState initializer runs it
  // exactly once, before the first frame draws it.
  const [offscreen] = useState(renderWorldToOffscreen);
  const [townMaps] = useState(() => TOWN_DESIGNS.map(renderTownMap));

  useEffect(() => {
    const canvas = visibleCanvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    // Drawn at the screen's own sharpness (a retina screen has two or three pixels to every point), not blown up from one.
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(MAP_WIDTH * dpr);
    canvas.height = Math.round(MAP_HEIGHT * dpr);
    ctx.imageSmoothingQuality = "high";

    let last = 0;
    const draw = (now: number) => {
      // 30 times a second is plenty for a map this small — the rest of the frame goes to the game.
      if (now - last < 32) {
        rafRef.current = requestAnimationFrame(draw);
        return;
      }
      last = now;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, MAP_WIDTH, MAP_HEIGHT);

      const engine = engineRef.current;
      if (engine && offscreen) {
        const pos = engine.getPlayerPosition();
        // Uses the camera's own look direction, not the character
        // body's facing — the body now always turns to face wherever
        // it's actually moving (PlayerController's update()), which is
        // frequently a different direction from wherever the player is
        // actually looking (strafing, standing still while looking
        // around). The minimap should rotate with what the player is
        // looking at, not with which way the character model happens to
        // be walking.
        const facing = engine.getCameraForwardYaw();
        const [playerOffX, playerOffY] = worldToOffscreen(pos.x, pos.z);

        // Clip to the rounded-rectangle widget before drawing the (much
        // larger) offscreen image into it.
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(MAP_PADDING / 2, MAP_PADDING / 2, MAP_WIDTH - MAP_PADDING, MAP_HEIGHT - MAP_PADDING, MAP_CORNER - 2);
        ctx.clip();

        // Re-centers the offscreen world image on the player's current
        // position and rotates it by -facing, so whichever way the
        // player is currently facing always ends up pointing "up" —
        // verified this exact sign/order numerically (all four cardinal
        // directions) before relying on it: rotating the WORLD by
        // -facing while keeping the player arrow itself fixed pointing
        // up achieves the same "forward is always up" result as rotating
        // the arrow by +facing against a fixed north-up world did in the
        // previous version, just inverted, since here the world moves
        // and the player doesn't.
        ctx.translate(MAP_WIDTH / 2, MAP_HEIGHT / 2);
        ctx.rotate(-facing);
        ctx.translate(-playerOffX, -playerOffY);
        // The land underneath it all: woods, climates, hills, water (see mapArt).
        const art = getWorldArt();
        const offscreenView = { scale: WORLD_TO_MAP_SCALE, toScreen: worldToOffscreen };
        if (art) drawArt(ctx, offscreenView, art);
        ctx.drawImage(offscreen, 0, 0);
        // Kushtar's moat, and its bridges.
        {
          const [cx, cy] = worldToOffscreen(0, 0);
          ctx.beginPath();
          ctx.arc(cx, cy, ((MOAT_INNER + MOAT_OUTER) / 2) * WORLD_TO_MAP_SCALE, 0, Math.PI * 2);
          ctx.strokeStyle = WATER_COLOR;
          ctx.lineWidth = (MOAT_OUTER - MOAT_INNER) * WORLD_TO_MAP_SCALE;
          ctx.stroke();
          ctx.fillStyle = "#8f8a80";
          for (let g = 0; g < 4; g++) {
            const a = (g * Math.PI) / 2;
            ctx.save();
            ctx.translate(cx, cy);
            ctx.rotate(a);
            ctx.fillRect(
              -MOAT_BRIDGE_HALF_WIDTH * WORLD_TO_MAP_SCALE,
              -(MOAT_OUTER + 5) * WORLD_TO_MAP_SCALE,
              MOAT_BRIDGE_HALF_WIDTH * 2 * WORLD_TO_MAP_SCALE,
              (MOAT_OUTER - MOAT_INNER + 10) * WORLD_TO_MAP_SCALE,
            );
            ctx.restore();
          }
        }
        // Hashenza's islands, when it's near.
        if (Math.hypot(pos.x - CITY_MIDDLE.x, pos.z - CITY_MIDDLE.z) < 260) {
          for (const isle of CITY_ISLANDS) {
            ctx.beginPath();
            isle.corners.forEach((c, i) => {
              const [x, y] = worldToOffscreen(c.x, c.z);
              if (i) ctx.lineTo(x, y);
              else ctx.moveTo(x, y);
            });
            ctx.closePath();
            ctx.fillStyle = isle.color;
            ctx.fill();
          }
        }
        // The roads out to the other towns (Splifford's is in the image), the way up the Sleeping Giant and Hashenza's bridges —
        // the stretches within sight — and the towns themselves when they're near.
        const reach = LOCAL_VIEW_RADIUS * 1.6;
        for (const st of MAP_STRETCHES) {
          if (st.maxX < pos.x - reach || st.minX > pos.x + reach || st.maxZ < pos.z - reach || st.minZ > pos.z + reach) continue;
          strokePath(ctx, st.points, st.width, st.color);
        }
        // The arenas, when near: their ground and wall (the Battle Area dusky red).
        for (const [area, fill, edge] of [[BATTLE_AREA, "#8a6a5e", "#3b2a26"]] as const) {
          if (Math.hypot(pos.x - area.center.x, pos.z - area.center.z) >= area.wallRadius + LOCAL_VIEW_RADIUS * 1.6) continue;
          const [bx, by] = worldToOffscreen(area.center.x, area.center.z);
          ctx.beginPath();
          ctx.arc(bx, by, area.wallRadius * WORLD_TO_MAP_SCALE, 0, Math.PI * 2);
          ctx.fillStyle = fill;
          ctx.fill();
          ctx.lineWidth = 3 * WORLD_TO_MAP_SCALE;
          ctx.strokeStyle = edge;
          ctx.stroke();
        }
        for (const t of townMaps) {
          if (Math.hypot(pos.x - t.center.x, pos.z - t.center.z) > TOWN_MAP_SHOW_DISTANCE) continue;
          const [tx, ty] = worldToOffscreen(t.minX, t.maxZ);
          ctx.drawImage(t.canvas, tx, ty);
        }
        ctx.restore();

        // Every town's mark and name where it is (upright, whichever way the map is turned) — when it's on the map.
        const cos = Math.cos(-facing);
        const sin = Math.sin(-facing);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        for (const place of PLACES) {
          const dx = (place.at.x - pos.x) * WORLD_TO_MAP_SCALE;
          const dy = -(place.at.z - pos.z) * WORLD_TO_MAP_SCALE;
          const rx = dx * cos - dy * sin;
          const ry = dx * sin + dy * cos;
          if (Math.abs(rx) > MAP_WIDTH / 2 + 40 || Math.abs(ry) > MAP_HEIGHT / 2 + 20) continue;
          const x = MAP_WIDTH / 2 + rx;
          const y = MAP_HEIGHT / 2 + ry;
          ctx.beginPath();
          ctx.arc(x, y, place.hamlet ? 3 : 4, 0, Math.PI * 2);
          ctx.fillStyle = place.capital ? "#fbbf24" : "#fde68a";
          ctx.fill();
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = "#1c1917";
          ctx.stroke();
          ctx.font = place.hamlet ? "bold 9px Georgia, serif" : "bold 11px Georgia, serif";
          ctx.lineWidth = 3;
          ctx.strokeStyle = "rgba(20, 16, 12, 0.85)";
          ctx.strokeText(place.name, x, y - 11);
          ctx.fillStyle = "#fef3c7";
          ctx.fillText(place.name, x, y - 11);
        }

        // The shops, halls and Werkstätten in view — GTA-style marks with their initials (upright, like the names). The nearest
        // Werkstatt is always shown, held to the edge when it's off the map, so there's always one to head for to call the Budmobile.
        let nearestWerk: (typeof SHOP_BADGES)[number] | null = null;
        let nearestWerkDist = Infinity;
        for (const b of SHOP_BADGES) {
          const dx = (b.x - pos.x) * WORLD_TO_MAP_SCALE;
          const dy = -(b.z - pos.z) * WORLD_TO_MAP_SCALE;
          const rx = dx * cos - dy * sin;
          const ry = dx * sin + dy * cos;
          if (b.kind === "werkstatt") {
            const d = Math.hypot(b.x - pos.x, b.z - pos.z);
            if (d < nearestWerkDist) {
              nearestWerkDist = d;
              nearestWerk = b;
            }
          }
          if (Math.abs(rx) > MAP_WIDTH / 2 - MAP_PADDING || Math.abs(ry) > MAP_HEIGHT / 2 - MAP_PADDING) continue;
          drawBadge(ctx, MAP_WIDTH / 2 + rx, MAP_HEIGHT / 2 + ry, b.label, b.color, 0.85);
        }
        if (nearestWerk) {
          const dx = (nearestWerk.x - pos.x) * WORLD_TO_MAP_SCALE;
          const dy = -(nearestWerk.z - pos.z) * WORLD_TO_MAP_SCALE;
          const [wx, wy, pinned] = pinToFrame(dx * cos - dy * sin, dx * sin + dy * cos, 9);
          if (pinned) drawBadge(ctx, MAP_WIDTH / 2 + wx, MAP_HEIGHT / 2 + wy, nearestWerk.label, nearestWerk.color, 0.8);
        }

        // The waypoint: a purple pin, held to the edge when it's off the map, with how far it is.
        const waypoint = engine.getWaypoint();
        if (waypoint) {
          const dx = (waypoint.x - pos.x) * WORLD_TO_MAP_SCALE;
          const dy = -(waypoint.z - pos.z) * WORLD_TO_MAP_SCALE;
          const [wx, wy, pinned] = pinToFrame(dx * cos - dy * sin, dx * sin + dy * cos, 9);
          const x = MAP_WIDTH / 2 + wx;
          const y = MAP_HEIGHT / 2 + wy;
          drawWaypointPin(ctx, x, y + (pinned ? 8 : 0), 0.62);
          const metres = Math.hypot(waypoint.x - pos.x, waypoint.z - pos.z);
          const label = metres >= 1000 ? `${(metres / 1000).toFixed(1)} km` : `${Math.round(metres)} m`;
          ctx.font = "bold 10px sans-serif";
          ctx.lineWidth = 3;
          ctx.strokeStyle = "rgba(20, 16, 12, 0.9)";
          const ly = Math.min(MAP_HEIGHT - MAP_PADDING - 6, y + (pinned ? 16 : 9));
          ctx.strokeText(label, x, ly);
          ctx.fillStyle = "#e9d5ff";
          ctx.fillText(label, x, ly);
        }
      }

      // The Budmobile where it's parked — a green dot that moves with it; the horse where it stands — a chestnut one.
      if (engine && offscreen) {
        const horse = engine.getHorseMarker();
        for (const [vehicle, fill, stroke] of [
          [engine.getVehicleMarker(), "#86efac", "#14532d"],
          [horse.ridden ? null : horse, "#e0a46a", "#5b2f12"],
        ] as const) {
          if (!vehicle || vehicle.ridden) continue;
          const pos = engine.getPlayerPosition();
          const facing = engine.getCameraForwardYaw();
          ctx.save();
          ctx.beginPath();
          ctx.roundRect(MAP_PADDING / 2, MAP_PADDING / 2, MAP_WIDTH - MAP_PADDING, MAP_HEIGHT - MAP_PADDING, MAP_CORNER - 2);
          ctx.clip();
          ctx.translate(MAP_WIDTH / 2, MAP_HEIGHT / 2);
          ctx.rotate(-facing);
          ctx.beginPath();
          ctx.arc((vehicle.x - pos.x) * WORLD_TO_MAP_SCALE, -(vehicle.z - pos.z) * WORLD_TO_MAP_SCALE, 3.5, 0, Math.PI * 2);
          ctx.fillStyle = fill;
          ctx.strokeStyle = stroke;
          ctx.lineWidth = 1.5;
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }

      // The current story objective — GTA's gold "M" (pinned to the edge when it's off the map).
      const objective = engine?.getObjectiveMarker();
      if (engine && objective) {
        const pos = engine.getPlayerPosition();
        const facing = engine.getCameraForwardYaw();
        let dx = (objective.x - pos.x) * WORLD_TO_MAP_SCALE;
        let dy = -(objective.z - pos.z) * WORLD_TO_MAP_SCALE;
        // Into map-space (the map turns with the camera), then clamp to the frame.
        const cos = Math.cos(-facing);
        const sin = Math.sin(-facing);
        const rx = dx * cos - dy * sin;
        const ry = dx * sin + dy * cos;
        const limitX = MAP_WIDTH / 2 - MAP_PADDING - 6;
        const limitY = MAP_HEIGHT / 2 - MAP_PADDING - 6;
        const k = Math.min(1, limitX / Math.max(1e-6, Math.abs(rx)), limitY / Math.max(1e-6, Math.abs(ry)));
        dx = rx * k;
        dy = ry * k;
        drawBadge(ctx, MAP_WIDTH / 2 + dx, MAP_HEIGHT / 2 + dy, "M", "#fbbf24", 1);
      }

      // The compass: N, E, S and W round the frame's edge, turning with the map (north in gold).
      {
        const facing = engine?.getCameraForwardYaw() ?? 0;
        const cos = Math.cos(-facing);
        const sin = Math.sin(-facing);
        const limitX = MAP_WIDTH / 2 - MAP_PADDING - 3;
        const limitY = MAP_HEIGHT / 2 - MAP_PADDING - 3;
        ctx.save();
        ctx.font = "bold 11px Georgia, serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.lineWidth = 3;
        ctx.strokeStyle = "rgba(12, 10, 9, 0.9)";
        for (const [letter, wx, wz] of [
          ["N", 0, 1],
          ["E", 1, 0],
          ["S", 0, -1],
          ["W", -1, 0],
        ] as const) {
          // World direction to map space (z north is up the image), turned with the map, out to the frame.
          const rx = wx * cos + wz * sin;
          const ry = wx * sin - wz * cos;
          const k = Math.min(limitX / Math.max(1e-6, Math.abs(rx)), limitY / Math.max(1e-6, Math.abs(ry)));
          const x = MAP_WIDTH / 2 + rx * k;
          const y = MAP_HEIGHT / 2 + ry * k;
          ctx.strokeText(letter, x, y);
          ctx.fillStyle = letter === "N" ? "#fbbf24" : "#e7e5e4";
          ctx.fillText(letter, x, y);
        }
        ctx.restore();
      }

      // The player marker — fixed at the exact center, pointing the way the character faces (the map itself turns with the camera,
      // so that's his facing less the camera's).
      ctx.save();
      ctx.translate(MAP_WIDTH / 2, MAP_HEIGHT / 2);
      if (engine) ctx.rotate(engine.getPlayerFacing() - engine.getCameraForwardYaw());
      ctx.beginPath();
      ctx.moveTo(0, -6);
      ctx.lineTo(4, 5);
      ctx.lineTo(-4, 5);
      ctx.closePath();
      ctx.fillStyle = "#ff5555";
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1;
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      rafRef.current = requestAnimationFrame(draw);
    };
    rafRef.current = requestAnimationFrame(draw);

    return () => {
      if (rafRef.current !== undefined) cancelAnimationFrame(rafRef.current);
    };
  }, [engineRef, offscreen, townMaps]);

  return (
    <div
      className={`absolute z-20 overflow-hidden rounded-[10px] border border-amber-100/20 bg-black/55 shadow-[0_2px_12px_rgba(0,0,0,0.45)] ${onOpenMap ? "cursor-pointer" : ""} ${className}`}
      style={{ width: MAP_WIDTH, height: MAP_HEIGHT }}
      {...tapHandlers(() => onOpenMap?.())}
      role={onOpenMap ? "button" : undefined}
      aria-label={onOpenMap ? "Open the map of Eladoria" : undefined}
    >
      <canvas ref={visibleCanvasRef} className="absolute inset-0 h-full w-full" />
      {hotkey && (
        <kbd
          className="pointer-events-none absolute bottom-1.5 left-1.5 rounded border border-b-2 border-stone-600 bg-stone-900/85 px-1.5 text-[10px] font-bold text-amber-100"
          title={`Map (${hotkey})`}
        >
          {hotkey}
        </kbd>
      )}
    </div>
  );
}
