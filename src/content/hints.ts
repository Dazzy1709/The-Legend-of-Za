// src/content/hints.ts
// The few small hints the game gives once the controls have been shown:
// the first time a new kind of enemy turns up (who they are, what to
// expect), and — early on, while the player hasn't found them yet — the
// places worth knowing in a town (the shop, the headshop, the Hall of
// Feats). Each is shown once per game.

import type { EnemyArchetypeId } from "../babylon/combat/CombatConfig";

export interface Hint {
  title: string;
  text: string;
  /** A small picture beside it (an emoji). */
  icon: string;
}

/** Said the first time each kind of enemy is met. */
const MUTANT_HINT = (title: string): Hint => ({
  icon: "☣️",
  title,
  text: "A mutant — rare, huge and terribly strong. It roars when it sees you, then charges — and from afar it leaps, shaking the ground where it lands. Hurt it and it slows to a lumber. Keep moving, and don't trade blows.",
});

export const ENEMY_HINTS: Record<EnemyArchetypeId, Hint> = {
  mutant1: MUTANT_HINT("Chem Mutant"),
  mutant2: MUTANT_HINT("Rot Mutant"),
  mutant3: MUTANT_HINT("Bog Mutant"),
  doobie: {
    icon: "👑",
    title: "King Doobie El Hashish",
    text: "Kush — the spirit realm's green lightning. He stops time round him, blinks across a dome, sets off marks on the ground and calls green bolts down, floating on his own magic. Every spell shows on the ground before it lands: read the circles and get out. When he raises his shield, back off.",
  },
  youngDoobie: {
    icon: "🌙",
    title: "Doobie Zaza",
    text: "Your brother has been learning: ice, wind, fire, vines and lightning. Every spell shows on the ground before it lands — read the circles, the lanes and the cone, and get out of them. Close the distance when he's done casting.",
  },
  jurgen: {
    icon: "🌪️",
    title: "Jürgen Skunk",
    text: "Wind — volley after volley of spinning blades down a lane, one hard on the last. Each lane shows on the ground first: step out sideways, not back, and hit him between volleys. When his barrier goes up, wait it out.",
  },
  kingZaza: {
    icon: "👑",
    title: "King J.R. Zaza",
    text: "Kush — he blinks in right beside you and a shockwave bursts out of him, calls green bolts down on you and rains a storm of them. Every one shows on the ground first: when he vanishes, get away from where he lands.",
  },
  aubrey: {
    icon: "⚡",
    title: "Aubrey Gramm",
    text: "Lightning — called down on you three times over, thrown out all round him in a ring, raining from a storm. Every bolt shows as a blue circle first: keep moving. Beat his two friends as well.",
  },
  aubreyAllOut: {
    icon: "⚡",
    title: "Aubrey Gramm — All Out",
    text: "He's holding nothing back: his bolts come almost without a pause, his rings and his storm far wider. Every bolt still shows as a blue circle first — never stop moving.",
  },
  knight: {
    icon: "⚔️",
    title: "Holy Royal Knights",
    text: "The King's own — sword in hand, faster on their feet than you, and every cut hurts. Don't let two of them flank you.",
  },
  kushers: {
    icon: "🪓",
    title: "Kushers",
    text: "Big, slow brutes who roam the wilds in small gangs. Each swing is slow — dodge it — but it hits very hard, and they take a lot of beating. Their ground: the northern forests.",
  },
  hazers: {
    icon: "💨",
    title: "Hazers",
    text: "Mages, and loners. They keep their distance and strafe, then stand to lob blue fire — watch the ground for a faint circle and get out of it. A shield catches your shots: break it, or close in. Their ground: the eastern plains toward Ganjagrad.",
  },
  couchers: {
    icon: "🛋️",
    title: "Couchers",
    text: "The commonest pests of the wilds, in gangs of three to five. They're fast and jab nonstop, but one or two good hits put each one down. Their ground: round Splifford, west and south-west.",
  },
  stoners: {
    icon: "👹",
    title: "Stoners",
    text: "Blue demons the Za's magic took. They keep their distance and fight with magic: a fast dash, a thrown fist of magic that bursts where it lands, and a slam — a great fist driven into the ground at you that bursts wide. Run, and they'll taunt you. Most of all at the Lost Haze Ruins.",
  },
  archer: {
    icon: "🏹",
    title: "The King's Archers",
    text: "The King's secret assassins — tough, and they see you from far off. They shoot from range (now and then three arrows at once) and strafe between shots; get close and they leap at you with a knife — a kick, a stab — then back off again. Some lurk crouched in the bushes.",
  },
  moggers: {
    icon: "😎",
    title: "Moggers",
    text: "Rare, vain and dangerous mages: tough, and their blue fire hits hard — and they never shut up about their looks. Their shields catch your shots. A mogger brings two or three hazers along. Worth a lot of gold and XP. Their ground: the south-east.",
  },
  leonard: {
    icon: "💰",
    title: "Leonard — a plug",
    text: "The heavy plug who works the ground round Kushtar. You owe him money and he wants it back. Slow, but he hits hard.",
  },
  james: {
    icon: "💰",
    title: "James — a plug",
    text: "A quick plug who hangs round Blazington, after the money you owe. Fast, but light on his feet and in his punches.",
  },
  adam: {
    icon: "💰",
    title: "Adam — a plug",
    text: "A plug who works Ganjagrad and Dankonia. He wants his money — and he'll take it out of you with a spinning strike.",
  },
};

/** The places in a town worth knowing — shown when the player first comes near one, early in the story, before they've been in. */
export type PlaceKind = "shop" | "weapons" | "feats" | "coffee" | "werkstatt" | "smith" | "support";

export const PLACE_HINTS: Record<PlaceKind, Hint> = {
  shop: {
    icon: "🌿",
    title: "Dealer nearby",
    text: "A dealer: heals, refills, boosts and cures — worth a word before a fight. Every place has a couple, in its quiet corners.",
  },
  weapons: {
    icon: "⚔️",
    title: "Headshop nearby",
    text: "Buy new weapons and pistol ammo here.",
  },
  support: {
    icon: "💰",
    title: "Customer Support nearby",
    text: "Sell your weapons and buds here for gold. The higher a weapon's tier, the better it pays.",
  },
  smith: {
    icon: "🔨",
    title: "Waffenschmied nearby",
    text: "Level up your weapons here with gold — and see each weapon's kill challenges.",
  },
  werkstatt: {
    icon: "🔧",
    title: "Werkstatt nearby",
    text: "Upgrade the Budmobile here — faster, higher, healing as you ride — and have it brought to you from anywhere.",
  },
  coffee: {
    icon: "☕",
    title: "Coffeeshop nearby",
    text: "Sit down for a cup and you're back to full health and breath — free, any time. Every city has one.",
  },
  feats: {
    icon: "🏆",
    title: "Stoners Hall nearby",
    text: "Daily and weekly challenges — finish one, then claim a free chest here.",
  },
};

/** Which NPC ids are which place (see content/cities). */
export function placeKindOf(npcId: string): PlaceKind | null {
  if (npcId === "healing-shop" || npcId.startsWith("healing-shop-") || npcId.startsWith("dealer-")) return "shop";
  if (npcId === "weapons-store" || npcId.startsWith("weapons-store-")) return "weapons";
  if (npcId === "feats-hall" || npcId.startsWith("feats-hall-")) return "feats";
  if (npcId === "coffee-shop" || npcId.startsWith("coffee-shop-")) return "coffee";
  if (npcId === "werkstatt" || npcId.startsWith("werkstatt-")) return "werkstatt";
  if (npcId === "waffenschmied" || npcId.startsWith("waffenschmied-")) return "smith";
  if (npcId === "customer-support" || npcId.startsWith("customer-support-")) return "support";
  return null;
}

/** Place hints stop once the player is past this level — by then they know their way round. */
export const PLACE_HINTS_UNTIL_LEVEL = 12;
/** How near (metres) a place has to be for its hint. */
export const PLACE_HINT_DISTANCE = 45;

/** The first time in the Battle Area. */
export const BATTLE_AREA_HINT: Hint = {
  icon: "⚔️",
  title: "The Battle Area",
  text: "A ruined city, shut tight. Its gate opens for one thing: the Survival Challenge — seven trials, each opening at its own level, round after round, a boss at the end. Press E at the gate.",
};

/** Level 8: the combo's fourth swing. */
export const FOURTH_SWING_HINT: Hint = {
  icon: "🗡️",
  title: "A fourth swing",
  text: "Your combo runs one swing longer now: keep attacking after the third for the finisher — the hardest hit of all.",
};

/** Trying to go up the Sleeping Giant past High Haven. */
export const MOUNTAIN_SEALED_HINT: Hint = {
  icon: "⛰️",
  title: "The way up is closed",
  text: "Above High Haven the Sleeping Giant is shut to everyone — on foot or in the air. On his chest the Hotbox stands sealed, its great gate barred.",
};

/** The crystal skull in the Haze Cave, touched the first time: what it wants (not what it gives). */
export const SKULL_HINT: Hint = {
  icon: "💀",
  title: "The Crystal Skull",
  text: "Cold, and hungry. It wants the souls of the mages who haunt this cave — every one that falls here. Fill it.",
};

/** Once Chapter One is done: Kenny's gift. */
export const BUDMOBILE_HINT: Hint = {
  icon: "🛸",
  title: "The Budmobile is yours",
  text: "Kenny left La Mousse's old glider by his family's barn in Splifford. Walk up and press E to climb aboard — then fly anywhere in Eladoria.",
};
