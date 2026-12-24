// src/content/story/places.ts
// Where Chapter One happens, outside Splifford's own spots: the three
// hamlets north of the capital the knights are sent to, and the stage in
// front of the palace. Every spot is on open ground — a village's square
// (about 14 m round its well), the lanes between its rings of houses, or a
// doorstep of the inner ring — so nobody in a scene stands in a wall.

import { GANJAGRAD_CLEARING, HAMLET_SITES, LOST_RUINS, RUINS_CAVE, RUINS_ROAD, RUINS_SKULL, SPLIFFORD_CENTER, townSite, type Point } from "../world/geography";
import { TOWN_BUILDINGS } from "../cities/towns";
import { HIGH_HAVEN } from "../world/giant";

/** A place whose spots were worked out with it turned one way, and that now stands turned by `turn` (radians, clockwise) from that. */
type TurnedPoint = Point & { turn?: number };

/**
 * A hamlet's middle. Its houses stand round it turned to face its lane (roadBearing), and the spots in it below were worked out when
 * its lane ran toward `laidOutBearing`. Since the land was drawn in closer (shared/mapShrink) the lane may run a little differently,
 * so `from` turns the spots by the difference, and they stay on the same ground among the same houses.
 */
function hamlet(id: string, laidOutBearing: number): TurnedPoint {
  const site = HAMLET_SITES.find((h) => h.id === id);
  if (!site) throw new Error(`No hamlet "${id}"`);
  return { x: site.center.x, z: site.center.z, turn: site.roadBearing - laidOutBearing };
}

/** `east` and `north` metres from a place's middle (turned with it, for a hamlet — see hamlet). */
export function from(place: TurnedPoint, east: number, north: number): Point {
  const t = place.turn ?? 0;
  if (!t) return { x: place.x + east, z: place.z + north };
  const c = Math.cos(t);
  const s = Math.sin(t);
  return { x: place.x + east * c + north * s, z: place.z - east * s + north * c };
}

/** The first mission: a village beset by kushers (north-west of the capital). */
export const GLEN = hamlet("trichome-glen", -1.79);
/** The second: the village the sealed package goes to — and where the King's order falls (north of the capital). */
export const HASHBURY = hamlet("hashbury", 2.54);
/** The Hayes family's doorstep in Hashbury (the inner ring's house north-east of the well, facing it): father in front, mother and child behind him. */
export const FAMILY = {
  father: from(HASHBURY, 6.0, 14.6),
  mother: from(HASHBURY, 7.0, 16.2),
  child: from(HASHBURY, 8.3, 15.7),
  /** Where Clipper stands, sword in hand, in front of the father. */
  clipper: from(HASHBURY, 4.4, 10.6),
};

/** Where Clipper takes the family he saved (further north). */
export const BUDBROOK = hamlet("budbrook", -1.35);

/** In front of the palace in Kushtar (its porch is at z ≈ 17, facing south over the plaza). */
export const PALACE = {
  king: { x: 32.5, z: 14.6 },
  queen: { x: 35.6, z: 14.9 },
  herald: { x: 28.6, z: 13.6 },
  /** Where Clipper stands before the throne, and where he walks up from. */
  clipper: { x: 32.5, z: 9.6 },
  clipperFrom: { x: 32.5, z: -2 },
  /** The knights lining the way, each side. */
  aisleWest: [
    { x: 29.4, z: 0.5 },
    { x: 29.4, z: 4 },
    { x: 29.4, z: 7.5 },
  ],
  aisleEast: [
    { x: 35.6, z: 0.5 },
    { x: 35.6, z: 4 },
    { x: 35.6, z: 7.5 },
  ],
  /** Sir Jeremias, after the ceremony (and while he gives out the orders). */
  jeremias: { x: 27.5, z: 10.5 },
};

/** Chapter Two: the Dude, waiting on High Haven's square by the well — and the Budmobile, which he parks a few steps off it. */
export const DUDE_SPOT = from(HIGH_HAVEN, 3.6, -4.4);
export const BUD_AT_HIGH_HAVEN = { ...from(HIGH_HAVEN, -7.5, -6.5), yaw: 0.6 };

/** Places the story empties of their people (no one about the streets) from the moment a flag is set — and, with `until`, till another is. */
export const STORY_EMPTIED_PLACES: { flag: string; until?: string; x: number; z: number; radius: number }[] = [
  // Besieged: everyone indoors till Clipper has cleared the kushers out.
  { flag: "glen-under-siege", until: "glen-freed", x: GLEN.x, z: GLEN.z, radius: 80 },
  { flag: "hashbury-razed", x: HASHBURY.x, z: HASHBURY.z, radius: 80 },
  // Chapter Three: Splifford burned, its people killed — nobody about its lanes from then on.
  // Chapter One: Stickyvale, Stoners in it, its people indoors till it's over.
  { flag: "stickyvale-attacked", until: "stickyvale-freed", x: -95, z: -470, radius: 75 },
  { flag: "splifford-burning", x: SPLIFFORD_CENTER.x, z: SPLIFFORD_CENTER.z, radius: 95 },
];

// ---------- Chapter Three ----------

/** Before the palace in Kushtar: where the King's fight is fought (open paving, the porch at z ≈ 17 behind it). */
export const PALACE_YARD = {
  /** The ring the King and Clipper fight in. */
  arena: { x: 32.5, z: -9.5, radius: 28 }, // (its far edge at the palace door)
  /** The palace door, where the King comes out (and his knights after him). */
  door: { x: 32.5, z: 18.5 },
  /** Where the King stops, facing Clipper. */
  king: { x: 32.5, z: 9 },
  /** Where Clipper stands to face him, and where he walks up from (and is put back if he falls — see the mission). */
  clipper: { x: 32.5, z: -4 },
  clipperFrom: { x: 32.5, z: -24 },
  /** The row of knights standing guard before the palace door (the capital's posts — see EnemyManager), facing out over the square. */
  posts: [19, 22.5, 26, 39, 42.5, 46].map((x) => ({ x, z: 12.5 })),
  /** The fifteen knights the King calls out, in a line behind him. */
  line: Array.from({ length: 15 }, (_, i) => ({ x: 32.5 + (i - 7) * 2.1, z: 13 })),
};

/** Kenny's hideout in Ganjagrad: a house on a quiet street off the main one — its door, and which way its front faces. */
export const KENNY_HIDEOUT = (() => {
  const site = townSite("ganjagrad");
  // Round from the main street, away from the shops: a house a little way out on that side.
  const bearing = site.mainBearing + Math.PI * 0.62;
  const want = { x: site.center.x + Math.sin(bearing) * 62, z: site.center.z + Math.cos(bearing) * 62 };
  const houses = TOWN_BUILDINGS.filter((b) => b.id.startsWith("ganjagrad-house-"));
  const house = houses.reduce((best, b) => (Math.hypot(b.position.x - want.x, b.position.z - want.z) < Math.hypot(best.position.x - want.x, best.position.z - want.z) ? b : best));
  const yaw = house.facingYaw ?? 0;
  const front = house.depth / 2 + 1.4;
  return { door: { x: house.position.x + Math.sin(yaw) * front, z: house.position.z + Math.cos(yaw) * front }, yaw, house };
})();

// ---------- Chapter Four: The Future King ----------

/**
 * Kenny's hideout, where they all are now: who stands where in front of its door (Kenny in the doorway, Mary Jane and Chronic
 * either side of it, Clipper facing them) — in its scenes and while they wait there.
 */
export const HIDEOUT_YARD = (() => {
  const { door, yaw } = KENNY_HIDEOUT;
  const f = { x: Math.sin(yaw), z: Math.cos(yaw) };
  const s = { x: f.z, z: -f.x };
  const at = (out: number, side: number): Point => ({ x: door.x + f.x * out + s.x * side, z: door.z + f.z * out + s.z * side });
  return { kenny: at(0.7, 0), maryJane: at(1.5, 1.9), chronic: at(1.5, -2.1), clipper: at(3.6, -0.2), from: at(9, 1.5) };
})();

/**
 * Ganjagrad's square, where Aubrey Gramm makes his speech: him in front of the great cog, his two friends at his shoulders, a crowd
 * round him, and Clipper and the others watching from the foot of the main street (along it from the square's middle, then across).
 */
export const GANJAGRAD_SQUARE = (() => {
  const site = townSite("ganjagrad");
  const f = { x: Math.sin(site.mainBearing), z: Math.cos(site.mainBearing) };
  const s = { x: f.z, z: -f.x };
  const at = (along: number, side: number): Point => ({ x: site.center.x + f.x * along + s.x * side, z: site.center.z + f.z * along + s.z * side });
  return {
    middle: site.center,
    aubrey: at(7, 0),
    tim: at(6, -2.6),
    manfred: at(6, 2.6),
    clipper: at(19, -1),
    kenny: at(19.4, 1.4),
    maryJane: at(18.2, 2.8),
    chronic: at(20.2, -3.2),
    /** Where Aubrey stops, walking off down the main street — right into Clipper. */
    bump: at(17.6, -1),
    /** Where he and his friends go after (on down the street, past them). */
    away: at(40, -4),
    crowd: [at(11, -8), at(12.5, -4.5), at(13, 4.2), at(11.5, 8), at(9, -10.5), at(9.5, 10.5), at(13.8, 0.4)],
  };
})();

/** Outside Ganjagrad's walls to the south, where Aubrey waits — a clearing in the woods: the ring they fight in, and who stands where. */
export const AUBREYS_MEETING = (() => {
  const c = { x: GANJAGRAD_CLEARING.x, z: GANJAGRAD_CLEARING.z };
  return {
    arena: { ...c, radius: 19 },
    aubrey: { x: c.x, z: c.z - 4 },
    tim: { x: c.x - 3.2, z: c.z - 7 },
    manfred: { x: c.x + 3.4, z: c.z - 7 },
    clipper: { x: c.x, z: c.z + 6 },
    /** Where Clipper comes from (the town, north) and is put back if he falls. */
    from: { x: c.x, z: c.z + 26 },
    /** Where they walk off to after (away south, into the snow). */
    away: { x: c.x + 8, z: c.z - 60 },
    /** The town's knights Tim calls, after the all-out fight (they come from the town, north). */
    knights: [
      { x: c.x - 6, z: c.z + 70 },
      { x: c.x + 6, z: c.z + 72 },
      { x: c.x, z: c.z + 78 },
      { x: c.x - 12, z: c.z + 76 },
      { x: c.x + 12, z: c.z + 74 },
      { x: c.x + 2, z: c.z + 84 },
    ],
  };
})();

/** The way into the Lost Haze Ruins: before the broken gateway on its east side. */
export const RUINS_APPROACH = { x: LOST_RUINS.center.x + 150, z: LOST_RUINS.center.z + 3 };

/**
 * Chapter Five, in the Haze Cave: where the ghost waits (facing the skull, its back to whoever comes down the road), where Clipper's
 * stopped by the sight of it, where he runs for the way out — and where the ghost is, all at once, in front of him; and the top of the
 * road, out of the ground again.
 */
export const HAZE_CAVE = (() => {
  const k = RUINS_CAVE;
  const on = (east: number, north = 0) => ({ x: k.x + east, z: k.z + north });
  return {
    ghost: on(-k.radius + 26),
    /** Clipper comes up behind it this far off (the objective's spot). */
    behind: on(-k.radius + 38),
    /** Running for the way out — and stopped here. */
    run: on(k.radius - 18, 1),
    /** The ghost, in his way: between him and the mouth. */
    block: on(k.radius - 11, 0.5),
    /** Round him as it talks (it drifts from one to the next). */
    drift: [on(k.radius - 15, 5), on(k.radius - 21, 4.5), on(k.radius - 22, -3.5), on(k.radius - 16, -5)],
    /** By the skull, after: Clipper, and the ghost beside it. */
    skull: { ...RUINS_SKULL.touch },
    ghostBySkull: on(-k.radius + 20, 4.5),
    /** The top of the road, out in the open again. */
    roadTop: { x: RUINS_ROAD.from.x + RUINS_ROAD.length + 6, z: RUINS_ROAD.from.z },
  };
})();

/** Just out of the cave, on the avenue: Aubrey Gramm and his friends, there to train (Chapter Five) — and the ring they fight in. */
export const RUINS_AMBUSH = (() => {
  const top = { x: RUINS_ROAD.from.x + RUINS_ROAD.length, z: RUINS_ROAD.from.z };
  const on = (east: number, north = 0) => ({ x: top.x + east, z: top.z + north });
  return {
    arena: { ...on(26), radius: 22 },
    clipper: on(24),
    aubrey: on(36),
    tim: on(40, -5),
    manfred: on(40, 5),
    /** Where Clipper's put back if he falls (the top of the road). */
    from: on(6),
  };
})();

// ---------- The flashbacks (Chapters One and Two: King Zaza's Kushtar, long before Clipper) ----------

/** Before the palace, in the old King's day: where he holds court on the steps, and who stands about him. */
export const OLD_COURT = {
  /** The King's place on the steps (and where he's put when a scene hands him back). */
  king: { x: 32.5, z: 6 },
  // (The rest of the court about the city, each where their day takes them — not all stood about before the palace.)
  /** La Mousse at the market in the Handelsviertel, the morning's business in hand. */
  laMousse: { x: 74, z: 29 },
  /** Benjamin at the Rathaus (the city's business is his, as governor). */
  benjamin: { x: -26, z: -12 },
  /** The princes, sparring on the main plaza for all to see. */
  cone: { x: -3, z: -1 },
  doobie: { x: 3, z: -1.5 },
  /** Cone's wife and little boy, years later, at home in the Bauernviertel. */
  chantal: { x: -22, z: 40 },
  littleClipper: { x: -21, z: 38 },
  /** Where La Mousse has the Budmobile waiting for the King: before the Werkstatt, in the Handwerksviertel. */
  budmobile: { x: -72, z: -100, yaw: -Math.PI / 2 },
  /** Where the crowd gathers to watch a challenge (round the main plaza). */
  crowd: [
    { x: -14, z: -16 },
    { x: -8, z: -24 },
    { x: 8, z: -24 },
    { x: 14, z: -16 },
    { x: 20, z: -4 },
    { x: -20, z: -4 },
  ],
  /** The main plaza's ring, where the flashbacks' great fights are fought (the challenge, the duel for the crown). */
  arena: { x: 0, z: -4, radius: 22 },
};

/** Out along the west road beyond the gate: the farms the Budmobile's maiden flight goes out over (Chapter One), and the King's road west (Chapter Two). */
/**
 * The village Stoners take in Chapter One, the whole of it the fight — first the King beside the Holy Royal Knights holding it, then
 * Jürgen Skunk's challenge. Round its square and along its lanes (no one spawns in a house).
 */
const ATTACKED = HAMLET_SITES.find((h) => h.id === "stickyvale")!;
const round = (radius: number, a: number) => ({ x: ATTACKED.center.x + Math.sin(a) * radius, z: ATTACKED.center.z + Math.cos(a) * radius });
export const ATTACKED_VILLAGE = {
  center: ATTACKED.center,
  bearing: ATTACKED.roadBearing,
  at: round,
  /** Along the lane in, where the King sets down. */
  king: round(8, ATTACKED.roadBearing),
  captain: round(3.5, ATTACKED.roadBearing + 0.4),
  /** The knights holding the square. */
  knights: [0.9, 2, 3.1, 4.2, 5.3].map((a) => round(5.5, ATTACKED.roadBearing + a)),
  /** The stoners: all round the square's edge, and along the ring lane. */
  stoners: [
    ...Array.from({ length: 7 }, (_, i) => round(9.5, ATTACKED.roadBearing + 0.9 + (i / 7) * 4.5)),
    ...Array.from({ length: 8 }, (_, i) => round(32, ATTACKED.roadBearing + 0.7 + (i / 8) * 4.9)),
  ],
  /** The boss fight's ring (grown a third more by the fight): the whole village. */
  arena: { x: ATTACKED.center.x, z: ATTACKED.center.z, radius: 56 },
  /** Jürgen's way in, and where he stops. */
  jurgenFrom: round(26, ATTACKED.roadBearing),
  jurgen: round(16, ATTACKED.roadBearing),
  /** Where the King's turned to meet him, in the square. */
  duelKing: round(3, ATTACKED.roadBearing + 3),
};

export const WEST_ROAD = {
  /** The Kettle farms. */
  farms: { x: -338, z: 58 },
  /** Outside the west gate: where Doobie's men bar the road west. */
  gate: { x: -270, z: 5 },
  loyalists: [
    { x: -286, z: 12 },
    { x: -290, z: 4 },
    { x: -294, z: 18 },
    { x: -282, z: 22 },
    { x: -298, z: 8 },
    { x: -278, z: -4 },
  ],
};

/** The old watchtower on the west road: where Jürgen Skunk keeps the stolen prince (Chapter Two). */
export const JURGENS_TOWER = {
  meet: { x: -300, z: 78 },
  jurgen: { x: -296, z: 86 },
  doobie: { x: -299, z: 90.5 }, // (clear of the tower's walls — at -293 he stood half inside one)
  men: [
    { x: -306, z: 90 },
    { x: -288, z: 96 },
    { x: -310, z: 80 },
    { x: -284, z: 84 },
    { x: -302, z: 100 },
    { x: -314, z: 92 },
  ],
};
