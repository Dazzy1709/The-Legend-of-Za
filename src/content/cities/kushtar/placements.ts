// src/content/cities/kushtar/placements.ts
// Hand-placed landmarks for the capital. The bulk of the city (regular
// blocks, streets/sidewalks, park squares, lamp posts) and the outskirts
// homesteads are generated procedurally by CityBuilder — this file only
// lists things that need to be *specific*: named NPCs, the palace, and
// notable market stalls/homes from the story. (The player's home is in
// Splifford — content/cities/splifford.)

import type { BuildingPlacement, NPCPlacement, WorldPosition } from "../../../types";

/** The plaza center. */
export const PLAZA_SPAWN: WorldPosition = { x: 0, z: 5 };

/** Story spots in the capital, for missions and cutscenes. */
export const KUSHTAR_SPOTS = {
  plaza: { x: 0, z: 5 },
  noticeBoard: { x: -6, z: -9 },
  westGate: { x: -239, z: 0 },
  westGateOutside: { x: -257, z: 0 },
  southGate: { x: 0, z: -239 },
  southGateOutside: { x: 0, z: -259 },
  palaceBalcony: { x: 32.5, z: 15.8 },
  library: { x: 28.5, z: -25.5 },
  olafAlley: { x: -28, z: 14 },
  emilyHome: { x: -14, z: 42 },
  lakeCottage: { x: 14, z: -120.5 },
} satisfies Record<string, WorldPosition>;

export const NPC_PLACEMENTS: NPCPlacement[] = [
  {
    // The queen — only in the world when the story brings her out (the lake cottage, Chapter Five).
    id: "chantal",
    name: "Chantal El Hashish",
    title: "The Queen",
    dialogueTreeId: "c5-chantal",
    position: { x: 14, z: -121.5 },
    yaw: Math.PI,
    colorHex: "#a855f7",
    skin: "warriorFemale",
    hiddenByDefault: true,
  },
  {
    id: "emily-cookies",
    name: "Emily Cookies",
    title: "Judge's Daughter",
    dialogueTreeId: "emily-cookies-intro",
    position: { x: -14, z: 42 },
    colorHex: "#e8b4d8",
    skin: "women",
  },
  {
    id: "jeremias-blunt",
    name: "Jeremias Blunt",
    title: "City Knight",
    dialogueTreeId: "jeremias-blunt-intro",
    position: { x: 14, z: 56 },
    colorHex: "#9aa5b1",
    skin: "warriorMale",
  },
  {
    id: "olaf-kush",
    name: "Olaf Kush",
    title: "Quiet Regular",
    dialogueTreeId: "olaf-kush-intro",
    position: { x: -28, z: 14 },
    colorHex: "#7a6a8a",
    skin: "wizard",
    accessory: "bandana",
  },
  {
    id: "bobby-johnson",
    name: "OG Bobby Johnson",
    title: "Local Swordsman",
    dialogueTreeId: "bobby-johnson-intro",
    position: { x: 42, z: -14 },
    colorHex: "#c9a84a",
    skin: "ogbobbyjohnson",
    accessory: "sunglasses",
  },
  {
    // The Headshop's door (see the "weapons-store" building) — handled
    // like the healing shop: GameScreen opens the store instead of a dialogue.
    id: "weapons-store",
    name: "Headshop",
    title: "Arms & Armour",
    dialogueTreeId: "weapons-store-unused",
    position: { x: 62.5, z: -85.3 }, // (in the shop, behind its counter — the building's front is at z −84.2)
    yaw: 0,
    colorHex: "#b91c1c",
    skin: "warriorMale",
  },
  {
    // The Stoners Hall' keeper, before its porch steps (see the "feats-hall"
    // building): GameScreen opens the challenges board instead of a dialogue.
    id: "feats-hall",
    name: "Keeper of the Hall",
    title: "Challenges & Rewards",
    dialogueTreeId: "feats-hall-unused",
    position: { x: -37.5, z: 28.1 },
    colorHex: "#a855f7",
    skin: "wizard",
  },
  {
    id: "customer-support",
    name: "Customer Support",
    title: "We Buy Weapons & Buds",
    dialogueTreeId: "customer-support-unused",
    position: { x: 62.5, z: 32.6 },
    colorHex: "#0f766e",
    skin: "seller",
  },
  {
    // The Waffenschmied, at his forge's door (see the "waffenschmied" building): GameScreen opens the smithy instead of a dialogue.
    id: "waffenschmied",
    name: "Kushtar Waffenschmied",
    title: "Weapon Upgrades",
    dialogueTreeId: "waffenschmied-unused",
    position: { x: -37.5, z: -82.4 },
    colorHex: "#ea580c",
    skin: "adam",
  },
  {
    // The Werkstatt's mechanic, at its door (see the "werkstatt" building): GameScreen opens the Werkstatt instead of a dialogue.
    id: "werkstatt",
    name: "Kushtar Werkstatt",
    title: "Budmobile Upgrades",
    dialogueTreeId: "werkstatt-unused",
    position: { x: -87.5, z: -106.4 },
    colorHex: "#64748b",
    skin: "warriorMale",
  },
  {
    // The Coffeeshop's barista, at its door (see the "coffee-shop" building): GameScreen rests the player to full instead of a dialogue.
    id: "coffee-shop",
    name: "Kushtar Coffeeshop",
    title: "Rest & Recover",
    dialogueTreeId: "coffee-shop-unused",
    position: { x: 112.5, z: 81.6 },
    colorHex: "#b45309",
    skin: "seller",
  },
];

// Landmarks only — CityBuilder fills in the rest of the city grid, streets,
// park squares, and the outskirts homesteads around these.
export const BUILDINGS: BuildingPlacement[] = [
  {
    id: "palace-gate",
    // The royal castle, in the middle of the plaza (content/cities/kushtar/plan's CASTLE — CityBuilder.buildCastle): its gatehouse
    // toward the plaza's south square where the palace's porch was, so the story's scenes before it are where they always were.
    position: { x: 32.5, z: 40 },
    width: 43,
    depth: 47,
    height: 31,
    colorHex: "#e3d6b8",
    archetype: "royal",
  },
  {
    id: "rathaus-hall",
    // Southwest of the plaza, well clear of both avenues' own frontage
    // bands (|x|/|z| > 10) and within the Adelsviertel ring
    // (hypot ~37.7, between PLAZA_CLEARANCE=20 and ADEL_RING_OUTER_RADIUS=55).
    position: { x: -32, z: -20 },
    width: 20,
    depth: 14,
    height: 11,
    colorHex: "#8a8a94",
    archetype: "royal", // CityBuilder special-cases this id for the bespoke clock-tower treatment (buildRathaus)
  },
  {
    id: "ancient-library",
    // Southeast of the plaza, same clearance reasoning as the Rathaus above (hypot ~43).
    // After the palace the biggest building in Eladoria: its doors toward the
    // plaza (porch front at z -25.3, where it always was), west side behind the south avenue's sidewalk.
    position: { x: 28.5, z: -43.5 },
    width: 32,
    depth: 30,
    height: 20,
    colorHex: "#8a8a94",
    archetype: "royal", // CityBuilder special-cases this id for the bespoke reading-hall-dome treatment (buildLibrary)
  },
  {
    id: "market-stall-1",
    position: { x: -15, z: 13 },
    width: 4,
    depth: 4,
    height: 2.8,
    colorHex: "#a8763e",
    archetype: "shop",
  },
  {
    id: "market-stall-2",
    position: { x: 15, z: 13 },
    width: 4,
    depth: 4,
    height: 2.8,
    colorHex: "#a8763e",
    archetype: "shop",
  },
  {
    // Customer Support, in what was the Budshop (the buds are the dealers' now — content/cities/dealers) on Handelsviertel's street, door
    // south onto it (built by CityBuilder.buildCustomerSupport; its door's the "customer-support" spot among the NPCs).
    id: "customer-support",
    position: { x: 62.5, z: 39 },
    width: 11,
    depth: 9.5,
    height: 7.5,
    colorHex: "#e3d3b5",
    archetype: "shop",
    facingYaw: Math.PI,
  },
  {
    // The Headshop, in the Handwerksviertel south of the plaza, door north onto the street (the user's headshop model, its sign out front — see CityBuilder.buildModelBuilding).
    id: "weapons-store",
    position: { x: 62.5, z: -89 },
    width: 12.5,
    depth: 9.6,
    height: 7,
    colorHex: "#57534e",
    archetype: "shop",
    model: "headshop",
    facingYaw: 0,
  },
  {
    // The Waffenschmied's forge, in the Handwerksviertel across the south avenue from the Headshop, door north onto the street (CityBuilder.buildSmithy).
    id: "waffenschmied",
    position: { x: -37.5, z: -89 },
    width: 9,
    depth: 9,
    height: 6,
    colorHex: "#57534e",
    archetype: "shop",
    facingYaw: 0,
  },
  {
    // The Stoners Hall — where challenges are claimed (built by CityBuilder.buildFeatsHall): in the Adelsviertel, north-west of the plaza,
    // its porch toward the street at z=25 (Districts' ADEL_HALL_SQUARE keeps its block in the quarter).
    id: "feats-hall",
    // (Bigger since 2026-11-11 — 16 × 13 × 11, was 13 × 10 × 8 — grown back from the street: its front wall stays at z=34.)
    position: { x: -37.5, z: 40.5 },
    width: 16,
    depth: 13,
    height: 11,
    colorHex: "#eee8dc",
    archetype: "royal",
    facingYaw: Math.PI,
  },
  {
    // The Werkstatt — the Budmobile's upgrades, and calling it (built by CityBuilder.buildWerkstatt): at the Handwerksviertel's far side,
    // south-west, its door north onto the street.
    id: "werkstatt",
    position: { x: -87.5, z: -114 },
    width: 14,
    depth: 10,
    height: 7,
    colorHex: "#5b4636",
    archetype: "shop",
    facingYaw: 0,
  },
  {
    // The Coffeeshop — rest to full health (built by CityBuilder.buildCoffeeshop): deep in the Handelsviertel, north-east, its door
    // south onto the street.
    id: "coffee-shop",
    position: { x: 112.5, z: 88 },
    width: 10,
    depth: 7.4,
    height: 6.3,
    colorHex: "#6b4423",
    archetype: "shop",
    model: "coffeeshop", // (the user's coffeeshop model, a wooden sign by its door — see CityBuilder.buildModelBuilding)
    facingYaw: Math.PI,
  },
  { id: "cookies-house", position: { x: -14, z: 50 }, width: 8, depth: 7, height: 6, colorHex: "#d6c3a5", archetype: "village", facingYaw: Math.PI },
  {
    id: "quiet-house",
    position: { x: 80, z: 62 }, // was z: 30 — moved a block north, it stood in front of the Headshop
    width: 5.5,
    depth: 5.5,
    height: 4,
    colorHex: "#5c6b46",
  },
  { id: "lake-cottage", position: { x: 14, z: -126 }, width: 5.5, depth: 5, height: 3.6, colorHex: "#7a6a52" },
];
