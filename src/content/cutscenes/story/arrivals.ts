// src/content/cutscenes/story/arrivals.ts
// The first time the player comes to each city's gate, a short tour: the city from the air with what it is, then its Budshop, its
// Headshop, its Stoners Hall and its Coffeeshop one after another — where each is and what it's for — and back to the player under a short fade.
// Played by GameEngine (see ARRIVALS and arrivalAt) once per game per city.

import type { CutsceneDefinition } from "../../../babylon/cutscenes/types";
import { orbitShot } from "../shots/orbit";
import { pathShot } from "../shots/path";
import { sequence } from "../shots/sequence";
import { sampleGroundHeight } from "../../../babylon/world/TerrainBuilder";
import { TOWN_DESIGNS, townShops } from "../../cities/towns";
import { WALL_RADIUS } from "../../../babylon/world/CityBuilder";
import { LAGOON } from "../../world/lagoon";
import { HASHENZA_SHOPS } from "../../world/hashenza";
import type { Spot } from "../../../babylon/cutscenes/types";

const ground = (p: Spot, up: number) => ({ x: p.x, y: sampleGroundHeight(p.x, p.z) + up, z: p.z });

type ShopKind = "budshop" | "headshop" | "hall" | "coffee" | "werkstatt" | "smith";

/** What each place is for, said as the camera comes to its door. */
const SHOP_LINES: Record<ShopKind, string> = {
  budshop: "The Budshop — healing herbs to mend your wounds, and strains that sharpen you for a while.",
  headshop: "The Headshop — new weapons as you grow stronger.",
  hall: "The Stoners Hall — finish the day's and the week's challenges, then claim a free chest here.",
  coffee: "The Coffeeshop — sit down for a cup, and you're back to full health. Free, whenever you need it.",
  werkstatt: "The Werkstatt — upgrades for the Budmobile, and they'll bring it round to you from wherever you left it.",
  smith: "The Waffenschmied — level up your weapons for gold, as far as your own level allows.",
};

type CityId = "kushtar" | "blazington" | "blazeberg" | "ganjagrad" | "dankonia" | "hashenza";

interface CityTour {
  id: CityId;
  name: string;
  centre: Spot;
  /** How far out the wide shot circles, and how high it looks down from. */
  radius: number;
  /** The lines over the wide shot. */
  lines: string[];
  /** Each shop's door, and which way it faces (out toward the street). */
  shops: { kind: ShopKind; door: Spot; out: Spot }[];
}

function townTour(id: "blazington" | "blazeberg" | "ganjagrad" | "dankonia", lines: string[]): CityTour {
  const design = TOWN_DESIGNS.find((d) => d.site.id === id)!;
  const { buildings, npcs } = townShops(design);
  const kinds: Record<string, ShopKind> = { "healing-shop": "budshop", "weapons-store": "headshop", "feats-hall": "hall", "coffee-shop": "coffee", werkstatt: "werkstatt", waffenschmied: "smith" };
  // (Customer Support isn't on the tour: the town's own shops are.)
  const shops = npcs
    .filter((npc) => !npc.id.startsWith("customer-support"))
    .map((npc) => {
      const building = buildings.find((b) => b.id === npc.id)!;
      const dx = npc.position.x - building.position.x;
      const dz = npc.position.z - building.position.z;
      const len = Math.hypot(dx, dz) || 1;
      return { kind: kinds[npc.id.replace(`-${id}`, "")], door: npc.position, out: { x: dx / len, z: dz / len } };
    });
  // In the order you'd walk to them from the gate: the Budshop, the Headshop across the street, the Hall further on and the Coffeeshop across from it.
  const order: ShopKind[] = ["budshop", "headshop", "hall", "coffee", "werkstatt", "smith"];
  shops.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  return { id, name: design.name, centre: design.site.center, radius: 95, lines, shops };
}

const TOURS: CityTour[] = [
  {
    id: "kushtar",
    name: "Kushtar",
    centre: { x: 0, z: 0 },
    radius: 170,
    lines: [
      "Kushtar. The capital of Eladoria, and the seat of King Doobie El Hashish.",
      "Markets, gardens and the royal palace at its heart — every road in the land leads here.",
      "Its walls are the highest in Eladoria. Its guards, the most watchful.",
    ],
    // (The capital's shops, each in its quarter: Headshop, smith and Werkstatt in the Handwerksviertel, the Hall in the Adelsviertel, the Coffeeshop in the Handelsviertel.)
    shops: [
      { kind: "headshop", door: { x: 62.5, z: -81.4 }, out: { x: 0, z: 1 } },
      { kind: "smith", door: { x: -37.5, z: -82.4 }, out: { x: 0, z: 1 } },
      { kind: "werkstatt", door: { x: -87.5, z: -106.4 }, out: { x: 0, z: 1 } },
      { kind: "hall", door: { x: -37.5, z: 29.4 }, out: { x: 0, z: -1 } },
      { kind: "coffee", door: { x: 112.5, z: 81.6 }, out: { x: 0, z: -1 } },
    ],
  },
  townTour("blazington", [
    "Blazington. Home of the Blaze Fest.",
    "Eladoria's heart for art and music — its theatre, its bell tower and, once a year, the Blaze Fest.",
    "Hot and dry, and loud from dusk till dawn.",
  ]),
  townTour("ganjagrad", [
    "Ganjagrad. The city of inventors.",
    "Snow on the roofs and sparks in the workshops — its university, its observatory and the windmills of the inventors.",
    "If it flies, ticks or whistles, someone here built it first.",
  ]),
  townTour("dankonia", [
    "Dankonia. Lakes, parks and healing.",
    "Mist on the lake, gardens of healing herbs and the old bathhouse — Eladoria's place of rest and natural medicine.",
    "Its herbalists know a cure for almost everything.",
  ]),
  {
    id: "hashenza",
    name: "Hashenza",
    centre: { x: LAGOON.x, z: LAGOON.z },
    radius: 190,
    lines: [
      "Hashenza. The city on the lagoon.",
      "Islands, canals and bridges far across the Long Lake — built by sailors and merchants from beyond the mountains.",
      "Its people keep to themselves. And to the water.",
    ],
    // (Its shops are houses near the arrival square — see HASHENZA_SHOPS.)
    shops: HASHENZA_SHOPS.filter((shop) => shop.kind !== "customer-support").map((shop) => ({
      kind: ({ "weapons-store": "headshop", "coffee-shop": "coffee", waffenschmied: "smith" } as const)[shop.kind as "weapons-store" | "coffee-shop" | "waffenschmied"],
      door: shop.door,
      out: shop.out,
    })),
  },
];

/** Seconds each part of a tour takes. */
const WIDE_SECONDS = 14;
const SHOP_SECONDS = 6;

function tourCutscene(tour: CityTour): CutsceneDefinition {
  const lineSeconds = WIDE_SECONDS / tour.lines.length;
  const wide = orbitShot({
    id: `arrive-${tour.id}-wide`,
    seconds: WIDE_SECONDS,
    focus: ground(tour.centre, 6),
    radius: tour.radius,
    beta: 1.02,
    fromAngle: -2.2,
    sweep: 1.1,
    handover: false,
    captions: tour.lines.map((text, i) => ({ from: 0.4 + i * lineSeconds, to: (i + 1) * lineSeconds - 0.1, text })),
  });
  const shopShots = tour.shops.map((shop, i) =>
    pathShot({
      id: `arrive-${tour.id}-shop${i}`,
      seconds: SHOP_SECONDS,
      handover: false,
      // Out in the street before its door, easing in toward it.
      keys: [
        { position: ground({ x: shop.door.x + shop.out.x * 18 + shop.out.z * 4, z: shop.door.z + shop.out.z * 18 - shop.out.x * 4 }, 5.2), lookAt: ground(shop.door, 4.2) },
        { position: ground({ x: shop.door.x + shop.out.x * 14 + shop.out.z * 2, z: shop.door.z + shop.out.z * 14 - shop.out.x * 2 }, 4.2), lookAt: ground(shop.door, 3.8) },
      ],
      captions: [{ from: 0.3, to: SHOP_SECONDS - 0.2, text: SHOP_LINES[shop.kind] }],
    }),
  );
  const shots = [wide, ...shopShots];
  const total = shots.reduce((s, x) => s + x.durationSeconds, 0);
  const def = sequence(`arrive-${tour.id}`, shots, { kind: "story" });
  return {
    ...def,
    conversationCamera: false,
    // A short fade back to the player rather than a glide across the town.
    events: [...(def.events ?? []), { at: total - 0.6, type: "fade", opacity: 1, durationMs: 450 }, { at: total, type: "fade", opacity: 0, durationMs: 700 }],
  };
}

export const ARRIVAL_CUTSCENES = Object.fromEntries(TOURS.map((t) => [`arrive_${t.id}`, tourCutscene(t)])) as Record<`arrive_${CityId}`, CutsceneDefinition>;

/** How near each city's middle the player has to come for its tour (about its gate). */
const ARRIVAL_RADIUS: Record<string, number> = { kushtar: WALL_RADIUS + 18, hashenza: 175 };
const TOWN_ARRIVAL_RADIUS = 160 + 4 + 18;

/** The city whose gate the player is at (x, z) — its id — or null. */
export function arrivalAt(x: number, z: number): CityId | null {
  for (const t of TOURS) {
    const r = ARRIVAL_RADIUS[t.id] ?? TOWN_ARRIVAL_RADIUS;
    if (Math.hypot(x - t.centre.x, z - t.centre.z) < r) return t.id;
  }
  return null;
}
