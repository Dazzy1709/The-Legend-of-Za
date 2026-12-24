// src/babylon/characters/CrowdManager.ts
// Purely decorative background villagers — no dialogue, no interaction
// radius, no bridge events, and no talkable marker (that's what visually
// separates them from NPCManager's cast). Built from the same real skinned
// ninja rig as the player: each one picks a random spot within a short
// radius of its spawn point, walks there with actual animated legs/arms
// (not a sprite flipbook) and a real turn to face the direction it's
// walking, pauses, and picks another.
//
// Two other behaviors live in this same class now, selected per-instance
// via the trailing `mode` constructor option (default "wander", so every
// existing call site is unaffected):
//
// - "streetWalk": instead of a short local wander, each member picks a
//   distant point on the city's own street grid and walks there via a
//   simple two-leg, sidewalk-offset path (follow one grid line, turn,
//   follow the other) — this is what actually crosses the whole city
//   rather than staying near one spawn point, and is what "some NPCs
//   walk through the entire city, using the sidewalks/streets" means in
//   practice: real grid-following travel, not a wider wander radius.
//
// - "road": each member walks a given route (a road between the towns, a
//   town's street or ring street) — on its right-hand side, so people
//   going opposite ways pass each other — turning round at the end (or
//   going round again, on a loop) after a rest. No building checks: a
//   route is open ground by construction.
//
// - Conversations (an independent `enableConversations` option, only
//   meaningful for "wander" groups): when a member's wander pause
//   starts, it has a chance to find another currently-paused member of
//   the *same* group nearby, pair up, turn to face each other, and play
//   a talking-loop animation together for a few seconds before both
//   resume wandering — "some NPCs talk to each other" as an actual
//   two-character animated exchange, not just two people standing near
//   each other. Scoped to within one CrowdManager instance rather than
//   across the whole city's worth of separate instances — each group is
//   already spatially clustered around one shared home point, so a
//   same-instance partner is already "nearby" without needing any
//   cross-instance registry.
//
// Each crowd member also gets a random name (in the same playful,
// cannabis-culture-adjacent style the game's own named NPCs already use
// — Snoop Cordozar, Mary Jane, Olaf Kush, etc.) and shows their last
// name floating above their head. The name-label texture is a single
// shared atlas (createNameLabelAtlas, TextureFactory.ts) built once and
// reused via SpriteManager/Sprite.cellIndex — with hundreds of crowd
// members across the city, a separate DynamicTexture per NPC would be
// real GPU memory pressure; this caps it at one shared texture no matter
// how many NPCs exist, since NPCs that happen to share a last name
// literally share the same sprite cell.

import { Scene, ShadowGenerator, Sprite, SpriteManager, Vector3 } from "@babylonjs/core";
import { QUALITY, scaledCount } from "../core/Quality";
import { RING_ROAD_RADIUS } from "../world/CityBuilder";
import { nearestKushtarStreet } from "../../content/cities/kushtar/plan";
import { type CharacterSkinId, type NinjaAnimation, SkeletalCharacter } from "./SkeletalCharacter";
import { beginCharacterLoad, CHARACTER_UNLOAD_SECONDS, disposeCharacterLater, endCharacterLoad } from "./characterBudget";
import { sampleGroundHeight } from "../world/TerrainBuilder";
import { createNameLabelAtlas } from "../world/TextureFactory";
import { rayBlocked, steerStep } from "../core/ColliderIndex";

export type CrowdMode = "wander" | "streetWalk" | "road";

/** Extra options: a "road" group's route (and whether it's a closed loop), and "open" — no buildings anywhere near (out in the country), so wander targets skip the building check. */
export interface CrowdOptions {
  route?: { x: number; z: number }[];
  loop?: boolean;
  open?: boolean;
  /** At least this many, whatever the quality setting (a group meant to stand chatting needs two). */
  minCount?: number;
  /** Round things in the way (a hamlet's well): nobody stops inside one or walks through it. */
  keepOut?: { x: number; z: number; radius: number }[];
  /** "road" mode: how far right of the route's line a walker keeps (ROAD_SIDE_OFFSET by default — 0 to walk its middle, on a narrow bridge). */
  sideOffset?: number;
  /** Where people may be at all (Hashenza's walks and bridges, not its canals or houses): nobody starts, stops or walks anywhere else. */
  walkable?: (x: number, z: number) => boolean;
  /** "wander": the share who stay where they are — standing, or chatting with someone near (STANDER_SHARE by default). */
  standerShare?: number;
  /** "wander": the rest keep on the move — a moment's pause between one walk and the next, not a long stand. */
  steadyWalk?: boolean;
  /** "wander": spread out over the whole ground, out to its edge, rather than gathered round its middle. */
  outward?: boolean;
  /** "wander": places by the houses (in front of their doors, at their corners) — most walks go to one of these, not just anywhere. */
  spots?: { x: number; z: number }[];
}

/** Crowd members farther than this from the player are switched off (hidden, not animated) — the city is far bigger than what's visible around you. */
// (On a phone a good deal nearer: each one near enough is a whole skinned model and its clips in memory — and its screen shows less.)
export const CHARACTER_ACTIVE_RADIUS = QUALITY.name === "high" ? 70 : 48;
/** Models start loading a little further out, so they're ready before anyone could see them pop in. */
export const CHARACTER_LOAD_RADIUS = CHARACTER_ACTIVE_RADIUS + (QUALITY.name === "high" ? 16 : 12);
/** Further than this past its own ground, a crowd that stays put is put to sleep: nothing of it is held or worked out till the player comes back. */
const CROWD_SLEEP_BEYOND = 160;
const WALK_SPEED = 1.4; // units/sec — deliberately slower than the player, for local wander
const STREET_WALK_SPEED = 1.6; // a bit brisker than local wander — these read as actually going somewhere, not idly milling about
const ROAD_WALK_SPEED = 1.5;
/**
 * Each kind of person's walk: its clip, how fast (m/s) its stride carries them at its normal pace (measured off the clip's own hips, so the
 * feet don't slide), and how brisk they go against the usual cruise. An old man's the slowest; a happy walker's got a spring in it.
 */
type WalkStyle = { clip: NinjaAnimation; clipSpeed: number; cruise: number };
const WALKS: Record<"male" | "female" | "oldman" | "happy", WalkStyle> = {
  male: { clip: "npcWalkMale", clipSpeed: 1.06, cruise: 0.8 },
  female: { clip: "npcWalkFemale", clipSpeed: 1.53, cruise: 1 },
  oldman: { clip: "npcWalkOldman", clipSpeed: 1.02, cruise: 0.62 },
  happy: { clip: "npcWalkHappy", clipSpeed: 1.52, cruise: 1.02 },
};
const FEMALE_SKINS = new Set<CharacterSkinId>(["women", "peasantgirl", "villagerWoman", "rangerWoman"]);
/** The share of people happy enough to show it, and of the men who've got old (the traveller's always old: his look). */
const HAPPY_SHARE = 0.18;
const OLD_SHARE = 0.12;

/** The walk this person has, by their look (`seed` 0..1, fixed per person). */
function walkFor(skin: CharacterSkinId, seed: number): WalkStyle {
  if (seed < HAPPY_SHARE) return WALKS.happy;
  if (skin === "traveller") return WALKS.oldman;
  if (FEMALE_SKINS.has(skin)) return WALKS.female;
  return seed < HAPPY_SHARE + OLD_SHARE ? WALKS.oldman : WALKS.male;
}
/** A road walker's next stop is this many route points on (routes are sampled every few metres). */
const ROAD_STEP_POINTS = 6;
/** How far right of the route's line a road walker keeps. */
const ROAD_SIDE_OFFSET = 1.3;
/** At the end of a route: a rest before heading back. */
const ROAD_END_PAUSE_MIN = 6;
const ROAD_END_PAUSE_MAX = 16;
const ARRIVE_THRESHOLD = 0.3;
/** How quickly a walker gets up to pace, and slows into a stop (per second). */
const WALK_EASE_IN = 3;
const WALK_EASE_OUT = 5;
const MAX_PATH_ATTEMPTS = 5; // how many candidate wander/streetWalk targets to try before giving up and staying put this cycle, rather than accepting one that cuts through a building
const PAUSE_MIN = 1.5;
const PAUSE_MAX = 4.5;
const TAUNT_CHANCE = 0.15; // lower than Enemy.ts's own 0.3 — ambient crowd NPCs taunting/insulting each other is a flavor touch, not something that should dominate every pause the way it more plausibly could for actual hostile enemies
const TAUNT_DURATION_ESTIMATE = 2.5;
const STREET_PAUSE_MIN = 0.8; // shorter pause between legs of a cross-city walk — they're travelling, not lingering
const STREET_PAUSE_MAX = 2.2;
const TURN_EASE_RATE = 6; // how fast the character eases its facing toward the movement direction
const MIN_SCALE = 0.85; // some size variety since every crowd member is now the same model/mesh
/**
 * The crowd's looks (each look loads its own model and every clip retargeted onto it — kept to these few, for the phone's memory and
 * load): the user's own NPC man and women, and the townsfolk dressed from the Quaternius packs — peasants, rangers, a farmhand and a
 * traveller. "ninja" is never in it — that model is the player's.
 */
const ALL_NPC_SKINS: { skin: CharacterSkinId; weight: number }[] = [
  { skin: "men", weight: 22 },
  { skin: "peasantgirl", weight: 16 },
  { skin: "women", weight: 6 },
  { skin: "villagerMan", weight: 12 },
  { skin: "villagerWoman", weight: 12 },
  { skin: "farmhand", weight: 9 },
  { skin: "traveller", weight: 9 },
  { skin: "rangerMan", weight: 7 },
  { skin: "rangerWoman", weight: 7 },
];
/**
 * A phone's crowd: six looks, not nine (four until 2026-12-22, when the keyframes were packed small — see packedKeys). Every look holds every clip retargeted onto its own skeleton (a few hundred thousand
 * keyframes each) — nine of them ran an iPhone 11 out of memory at the end of the load.
 */
const PHONE_NPC_SKINS = new Set<CharacterSkinId>(["men", "peasantgirl", "villagerMan", "villagerWoman", "farmhand", "traveller"]);
const NPC_SKIN_WEIGHTS = QUALITY.name === "high" ? ALL_NPC_SKINS : ALL_NPC_SKINS.filter((e) => PHONE_NPC_SKINS.has(e.skin));
const NPC_SKIN_TOTAL_WEIGHT = NPC_SKIN_WEIGHTS.reduce((sum, entry) => sum + entry.weight, 0);

export function pickNpcSkin(seed01: number): CharacterSkinId {
  let cursor = seed01 * NPC_SKIN_TOTAL_WEIGHT;
  for (const entry of NPC_SKIN_WEIGHTS) {
    cursor -= entry.weight;
    if (cursor <= 0) return entry.skin;
  }
  return NPC_SKIN_WEIGHTS[NPC_SKIN_WEIGHTS.length - 1].skin;
}

const MAX_SCALE = 1.05;
const NAME_LABEL_HEIGHT = 2.1; // above the NPC's feet
const NAME_LABEL_CELL_WIDTH = 140;
const NAME_LABEL_CELL_HEIGHT = 40;


// Conversation tuning. A pause beginning is the only moment a
// conversation can start (see startPause) — CONVERSATION_CHANCE is
// rolled once right there, not continuously, so it isn't re-rolled every
// frame of a long pause.
const CONVERSATION_CHANCE = 0.35;
const CONVERSATION_SEEK_RADIUS = 6;
const CONVERSATION_MIN = 3;
const CONVERSATION_MAX = 6;

// Kept separate from world3d.ts's named-NPC list on purpose — this pool
// is for the ambient crowd specifically, so the two casts don't overlap
// or risk a background villager sharing a name with an actual quest NPC.
/** Shown over ambient crowd NPCs' heads instead of a name — only NPCs the player can actually talk to (NPCManager's named cast) keep real names above them. Each label is derived directly from its skin's own folder/file name (splitting camelCase into words and capitalizing), not a separately invented role name — "warriorFemale" reads as "Warrior Female", not an unrelated word like "Warrior" on its own. */
function skinDisplayName(skinId: CharacterSkinId): string {
  return skinId
    .replace(/([a-z])([A-Z])/g, "$1 $2") // camelCase -> "camel Case"
    .replace(/^./, (c) => c.toUpperCase()); // capitalize the first letter
}
const NPC_TYPE_LABELS = NPC_SKIN_WEIGHTS.map((entry) => skinDisplayName(entry.skin));

function typeLabelForSkin(skinId: CharacterSkinId): string {
  return skinDisplayName(skinId);
}

/**
 * The shared name-label sprite manager/atlas — built once, the first
 * time any CrowdManager is constructed, and reused by every instance
 * after that (module-level, not per-CrowdManager) so the whole city's
 * worth of crowd groups still only ever needs the one shared texture.
 */
// A 1x1 transparent PNG data URI — SpriteManager's constructor needs an
// image URL up front, but this manager's real texture (the name atlas)
// is assigned immediately after via `.texture =`, same pattern
// NPCManager's own marker SpriteManager already uses. An inline data URI
// loads instantly with no network request, unlike an empty string which
// risks a load error before the real texture replaces it.
const BLANK_PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

/**
 * Keyed per-Scene (WeakMap, not a bare module-level singleton) — this is
 * the exact same StrictMode double-mount problem NinjaAssets (in
 * SkeletalCharacter.ts) already had to solve, and missing it here is
 * why the names weren't showing up at all: React's dev-mode double-
 * invoke mounts GameCanvas (and the GameEngine/Scene it creates) twice
 * on the very first render, disposing the first one almost immediately.
 * A bare module-level variable doesn't know that happened — the first,
 * short-lived scene's CrowdManager would build the shared SpriteManager
 * and cache it globally, and every CrowdManager in the *second*,
 * actually-live scene would then keep reusing that reference, which is
 * attached to a scene that no longer exists. A WeakMap keyed by the
 * actual Scene instance means each scene gets its own independent
 * shared manager, and a disposed scene's entry is simply never reused.
 */
const nameSpriteManagers = new WeakMap<Scene, SpriteManager>();

function getTypeLabelSpriteManager(scene: Scene): SpriteManager {
  const existing = nameSpriteManagers.get(scene);
  if (existing) return existing;
  const atlas = createNameLabelAtlas(scene, NPC_TYPE_LABELS, NAME_LABEL_CELL_WIDTH, NAME_LABEL_CELL_HEIGHT);
  const manager = new SpriteManager(
    "crowdTypeLabels",
    BLANK_PIXEL,
    2000, // generous capacity — shared across every CrowdManager instance in the city
    { width: NAME_LABEL_CELL_WIDTH, height: NAME_LABEL_CELL_HEIGHT },
    scene,
  );
  manager.texture = atlas;
  nameSpriteManagers.set(scene, manager);
  return manager;
}

interface CrowdEntry {
  /** Nullable — the skinned model loads asynchronously; movement tracking below never depends on it being ready. */
  character: SkeletalCharacter | null;
  /** Source of truth for position — was `entry.character.position` before, but that can't be read/written before the model has loaded. */
  position: Vector3;
  home: { x: number; z: number };
  radius: number;
  /** The remaining stops on the current trip, visited in order (shift the front off as each is reached). Empty means "not currently moving" — the single unifying condition both wander (at most 1 waypoint) and streetWalk (up to 2, for the two legs of its L-shaped path) share, rather than each needing its own separate "am I moving" representation. */
  waypoints: { x: number; z: number }[];
  pauseTimer: number;
  facingYaw: number;
  moving: boolean;
  /** How fast it's walking right now (m/s) — eases up from a standstill and down to one, rather than jumping. */
  speed: number;
  nameLabel: Sprite;
  /** Set only while actively swapped into a conversation with another entry of the *same* CrowdManager instance — see maybeStartConversation. Non-null overrides normal pause/wander behavior: facing tracks the partner instead of easing toward a movement direction, and the idle animation is replaced with a talking loop. */
  conversationPartner: CrowdEntry | null;
  conversationTimer: number;
  /** The model this member loads when the player comes near (see updatePresence). */
  skinId: CharacterSkinId;
  /** Their own walk (see WALKS). */
  walk: WalkStyle;
  scale: number;
  index: number;
  loading: boolean;
  farSeconds: number;
  /** The talking clip playing while it converses — it moves on to another of TALKING_CLIPS every few seconds (see clipTimer). */
  talkingClip: NinjaAnimation;
  /** Someone who just stands about (never wanders off), shifting between the standing clips (STANDING_CLIPS) — still chats with whoever's near. */
  stander: boolean;
  /** The standing clip a stander is in. */
  idleClip: NinjaAnimation;
  /** Counts down to the next change of talking or standing clip. */
  clipTimer: number;
  /** "road" mode: where along the route it is, and which way it's going (+1/-1). */
  routeIndex: number;
  routeDir: number;
  /** Near enough to the player that its height on the ground matters (far away, a walker's height isn't worked out every step). */
  nearPlayer: boolean;
}

/** People chatting go from one of these to another, in no fixed order. */
const TALKING_CLIPS: NinjaAnimation[] = ["talking1", "talking2", "talking4"];
/** People just standing about shift between these. */
const STANDING_CLIPS: NinjaAnimation[] = ["idle2", "idle3"];
/** About this share of the wanderers just stand about. */
const STANDER_SHARE = 0.3;
/** People keep at least this far apart (m) — nobody stops in, or walks through, someone else. */
const PERSONAL_SPACE = 1.1;
/** How wide a passer-by's body is (m) — two never stand closer than twice this. */
const CROWD_BODY_RADIUS = 0.35;

/** Another of `clips` than `current`, at random. */
function anotherClip(clips: NinjaAnimation[], current: NinjaAnimation): NinjaAnimation {
  const others = clips.filter((c) => c !== current);
  return others[Math.floor(Math.random() * others.length)] ?? clips[0];
}

function seedFor(x: number, z: number): number {
  const s = Math.sin(x * 91.345 + z * 47.853) * 12543.897;
  return s - Math.floor(s);
}


export class CrowdManager {
  private entries: CrowdEntry[] = [];
  private shadows?: ShadowGenerator;
  /** The clips every member loads with its model. */
  private preload: NinjaAnimation[];
  private instanceTag: string;
  private mode: CrowdMode;
  private enableConversations: boolean;

  /**
   * Scatters `count` villagers within `radius` of `center`, avoiding a
   * small clearance around the center itself. `mode` (default "wander")
   * and `enableConversations` (default false, and only meaningful for
   * "wander") are trailing options so every existing call site — which
   * only ever passed the first five, positional arguments — keeps
   * working unchanged.
   */
  constructor(
    private scene: Scene,
    center: { x: number; z: number },
    radius: number,
    count: number,
    clearance = 3,
    shadows?: ShadowGenerator,
    mode: CrowdMode = "wander",
    enableConversations = false,
    private options: CrowdOptions = {},
  ) {
    this.reach = radius;
    this.home = { x: center.x, z: center.z };
    count = Math.max(options.minCount ?? 0, scaledCount(count, QUALITY.crowdScale)); // fewer on phones — see Quality.ts
    const route = mode === "road" ? options.route : undefined;
    this.instanceTag = `${center.x.toFixed(0)}-${center.z.toFixed(0)}-${mode}`;
    this.mode = mode;
    this.enableConversations = enableConversations && mode === "wander";
    const typeLabelManager = getTypeLabelSpriteManager(scene);
    this.shadows = shadows;
    this.preload = this.enableConversations
      ? ["idle", "walkForward", "talking1", "talking2", "talking4", "idle2", "idle3", "taunt", "insult"]
      : mode === "wander"
        ? ["idle", "walkForward", "idle2", "idle3", "taunt", "insult"]
        : ["idle", "walkForward", "taunt", "insult"];

    for (let i = 0; i < count; i++) {
      const seed = seedFor(i * 17.3 + center.x, i * 5.1 + center.z);
      const angle = seed * Math.PI * 2;
      const dist = clearance + Math.pow(seedFor(i * 3.7 + center.x, i * 11.2 + center.z), options.outward ? 0.45 : 1) * (radius - clearance); // (outward: out to the edges, not round the middle)
      // Road walkers start spread out along their route; everyone else round the centre.
      const routeIndex = route ? Math.floor(((i + seed * 0.5) / count) * (route.length - 1)) : 0;
      let x = route ? route[routeIndex].x : center.x + Math.sin(angle) * dist;
      let z = route ? route[routeIndex].z : center.z + Math.cos(angle) * dist;
      // (A crowd with places by the houses: the town's start at one of them, never in the middle of a block. A village's still spread.)
      if (options.spots?.length && !route && (mode !== "wander" || !options.outward)) {
        const at = options.spots[Math.floor(seedFor(i * 7.7 + center.z, i * 2.3 + center.x) * options.spots.length)];
        x = at.x + (seed - 0.5) * 1.4;
        z = at.z + (seedFor(i, seed) - 0.5) * 1.4;
      }
      // Only somewhere people may be: other spots round the centre in turn, or the centre itself.
      const walkable = options.walkable;
      if (walkable && !route && !walkable(x, z)) {
        let found = false;
        for (let k = 1; k < 24 && !found; k++) {
          const a = angle + k * 2.399;
          const r = clearance + ((k * 0.618) % 1) * (radius - clearance);
          const tx = center.x + Math.sin(a) * r;
          const tz = center.z + Math.cos(a) * r;
          if (walkable(tx, tz)) {
            x = tx;
            z = tz;
            found = true;
          }
        }
        if (!found) {
          x = center.x;
          z = center.z;
        }
      }
      // Not on top of someone already placed: round the centre in turn until there's room (or, failing that, where it was).
      if (!route) {
        const taken = (px: number, pz: number) => this.entries.some((o) => Math.hypot(o.position.x - px, o.position.z - pz) < PERSONAL_SPACE);
        for (let k = 1; k < 16 && taken(x, z); k++) {
          const a = angle + k * 2.399;
          const r = clearance + ((k * 0.618 + seed) % 1) * (radius - clearance);
          const tx = center.x + Math.sin(a) * r;
          const tz = center.z + Math.cos(a) * r;
          if (!taken(tx, tz) && (!options.walkable || options.walkable(tx, tz))) {
            x = tx;
            z = tz;
          }
        }
      }
      const groundY = sampleGroundHeight(x, z);
      const scaleVariation = MIN_SCALE + seedFor(i * 41.3 + center.x, i * 23.1 + center.z) * (MAX_SCALE - MIN_SCALE);

      // Which base model this entry uses — a weighted pick (not the
      // uniform 1-in-6 this replaced), and never "ninja": that model is
      // reserved for the player character only, per request. Same
      // deterministic-seed pattern as everything else here, so a given
      // crowd slot keeps the same skin across reloads.
      const skinSeed = seedFor(i * 83.7 + center.x, i * 19.3 + center.z);
      const skinId = pickNpcSkin(skinSeed);

      // The label shown over this entry's head — its character type
      // (Civilian/Noble/Wizard/Warrior/Merchant), not a name. Only
      // NPCManager's named, interactable cast shows real names; ambient
      // crowd members like this one aren't individually talkable, so a
      // name would promise an interaction that isn't actually there.
      const typeLabel = typeLabelForSkin(skinId);
      const typeLabelIndex = NPC_TYPE_LABELS.indexOf(typeLabel);

      const talkingClipSeed = seedFor(i * 97.1 + center.x, i * 31.7 + center.z);

      const nameLabel = new Sprite(`crowd-name-${this.instanceTag}-${i}`, typeLabelManager);
      nameLabel.cellIndex = typeLabelIndex;
      // World-unit size for the label, not pixels — matches the scale
      // other billboard markers in this project (NPCManager's talkable
      // marker) use. Width follows the cell's own aspect ratio so the
      // text doesn't stretch.
      nameLabel.height = 0.24; // was 0.38, before that 0.55 — smaller still, per follow-up request
      nameLabel.width = nameLabel.height * (NAME_LABEL_CELL_WIDTH / NAME_LABEL_CELL_HEIGHT);
      // Same DynamicTexture-sourced-sprite pattern NPCManager's own
      // marker uses, including this — without it the text renders
      // vertically flipped.
      nameLabel.invertV = true;
      nameLabel.position = new Vector3(x, groundY + NAME_LABEL_HEIGHT, z);

      const entry: CrowdEntry = {
        character: null,
        position: new Vector3(x, groundY, z),
        home: center,
        radius,
        waypoints: [],
        pauseTimer: seedFor(i * 7.1, i * 2.3) * PAUSE_MAX, // stagger initial pauses so they don't all start moving at once
        facingYaw: seed * Math.PI * 2,
        moving: false,
        speed: 0,
        nameLabel,
        conversationPartner: null,
        conversationTimer: 0,
        talkingClip: TALKING_CLIPS[Math.floor(talkingClipSeed * TALKING_CLIPS.length) % TALKING_CLIPS.length],
        stander: mode === "wander" && seedFor(i * 13.7 + center.x, i * 71.9 + center.z) < (options.standerShare ?? STANDER_SHARE),
        idleClip: STANDING_CLIPS[i % STANDING_CLIPS.length],
        clipTimer: seed * 6,
        skinId,
        walk: walkFor(skinId, seedFor(i * 41.3 + center.x, i * 7.9 + center.z)),
        scale: scaleVariation,
        index: i,
        loading: false,
        farSeconds: 0,
        routeIndex,
        routeDir: seed < 0.5 ? 1 : -1,
        nearPlayer: false,
      };

      this.entries.push(entry);
    }
  }

  /** Loads a member's model as the player comes near, and frees it after a while out of range (see characterBudget.ts). */
  private updatePresence(entry: CrowdEntry, inLoadRange: boolean, dt: number) {
    if (!inLoadRange) {
      entry.farSeconds += dt;
      if (entry.character && entry.farSeconds > CHARACTER_UNLOAD_SECONDS) {
        disposeCharacterLater(this.scene, entry.character);
        entry.character = null;
      }
      return;
    }
    entry.farSeconds = 0;
    if (entry.character || entry.loading || !beginCharacterLoad(this.scene)) return;
    entry.loading = true;
    SkeletalCharacter.create(
      this.scene,
      `crowd-${this.instanceTag}-${entry.index}`,
      this.preload.map((clip) => (clip === "walkForward" ? entry.walk.clip : clip)),
      entry.skinId,
    )
      .then((character) => {
        character.groundFeet = true; // feet on the ground, even on a slope (see SkeletalCharacter.groundFeet)
        character.root.scaling.scaleInPlace(entry.scale);
        character.position = entry.position.clone();
        character.setFacing(entry.facingYaw);
        if (this.shadows) character.addShadowCasters((m) => this.shadows!.addShadowCaster(m));
        entry.character = character;
      })
      .catch((err) => {
        // Most commonly: the scene was disposed mid-load. entry.character just stays null; the wander logic already tolerates that.
        console.warn(`Crowd member ${entry.index} character failed to load:`, err);
      })
      .finally(() => {
        entry.loading = false;
        endCharacterLoad(this.scene);
      });
  }

  /** Call once per frame. `playerPos` decides which members are near enough to draw and animate. */
  /** No name tags over anyone's head (while a cutscene plays). */
  static labelsHidden = false;

  /** The spot it keeps about. */
  private home: { x: number; z: number };
  /** Out of sight (a cutscene stages the place with its own people, or the story has emptied it): nobody drawn, models let go. */
  private suppressed = false;
  /** How far its people go from home (m), and whether anything of it's still up (see update). */
  private reach = 0;
  private awake = true;

  setSuppressed(suppressed: boolean) {
    this.suppressed = suppressed;
  }

  /** Whether this crowd keeps about a spot within `radius` of (x, z). */
  /** Its people near the player (where they stand, how wide), for the enemies to keep out of (see EnemyManager's separate). */
  bodiesNear(playerPos: Vector3, range: number, out: { x: number; z: number; r: number }[]) {
    for (const e of this.entries) {
      if (Math.abs(e.position.x - playerPos.x) > range || Math.abs(e.position.z - playerPos.z) > range) continue;
      out.push({ x: e.position.x, z: e.position.z, r: CROWD_BODY_RADIUS });
    }
  }

  /** Its people never stand inside one another: any two closer than two bodies' width are eased apart (near the player only). */
  private separate() {
    const near = this.entries.filter((e) => e.nearPlayer && !e.conversationPartner);
    for (let i = 0; i < near.length; i++) {
      const a = near[i];
      for (let j = i + 1; j < near.length; j++) {
        const b = near[j];
        const dx = b.position.x - a.position.x;
        const dz = b.position.z - a.position.z;
        const min = CROWD_BODY_RADIUS * 2;
        const d2 = dx * dx + dz * dz;
        if (d2 >= min * min) continue;
        const d = Math.sqrt(d2) || 0.001;
        const push = (min - d) / 2;
        const ux = d > 0.001 ? dx / d : 1;
        const uz = d > 0.001 ? dz / d : 0;
        for (const [who, sign] of [
          [a, -1],
          [b, 1],
        ] as const) {
          const next = steerStep(who.position.x, who.position.z, ux * push * sign, uz * push * sign, 0.35, who.position.y);
          if (next) who.position.set(next.x, sampleGroundHeight(next.x, next.z), next.z);
        }
      }
    }
  }

  /** The one of its people the player's talking to (they stop, turn to him and talk — see beginChat), and where he is. */
  private chat: { entry: CrowdEntry; player: Vector3 } | null = null;

  /** What one of its people is doing — for what they talk about. */
  activityOf(index: number): "walking" | "travelling" | "chatting" | "standing" {
    const e = this.entries[index];
    if (!e) return "standing";
    if (this.mode === "road") return "travelling";
    if (e.conversationPartner) return "chatting";
    return e.moving ? "walking" : "standing";
  }

  /** The nearest of its people within `radius` of (x, z) that can be talked to: which, how far, its look. */
  nearestTalkable(x: number, z: number, radius: number): { index: number; distance: number; skin: CharacterSkinId; label: string } | null {
    if (this.suppressed) return null;
    let best: { index: number; distance: number; skin: CharacterSkinId; label: string } | null = null;
    this.entries.forEach((e, index) => {
      if (!e.character) return;
      const d = Math.hypot(e.position.x - x, e.position.z - z);
      if (d < radius && (!best || d < best.distance)) best = { index, distance: d, skin: e.skinId, label: typeLabelForSkin(e.skinId) };
    });
    return best;
  }

  /** The spot it keeps about (where its people are — for what they talk about). */
  get homeSpot(): { x: number; z: number } {
    return this.home;
  }

  /** Where one of its people stands. */
  positionOf(index: number): Vector3 | null {
    return this.entries[index]?.position ?? null;
  }

  /** The player's come up to talk to one of its people: they stop where they are (leaving whoever they were chatting with), turn to him and talk. */
  beginChat(index: number, player: Vector3) {
    const e = this.entries[index];
    if (!e) return;
    if (e.conversationPartner) {
      e.conversationPartner.conversationPartner = null;
      e.conversationPartner = null;
    }
    e.waypoints = [];
    e.moving = false;
    e.speed = 0;
    void e.character?.loadAnimation("talking1"); // (people walking the roads and streets don't load it with them)
    this.chat = { entry: e, player };
  }

  /** Done talking: they go on with what they were doing, after a moment. */
  endChat() {
    if (!this.chat) return;
    this.chat.entry.pauseTimer = 1.2;
    this.chat = null;
  }

  isNear(x: number, z: number, radius: number): boolean {
    return Math.hypot(this.home.x - x, this.home.z - z) < radius;
  }

  update(dt: number, playerPos: Vector3) {
    if (this.mode !== "road" && Math.hypot(this.home.x - playerPos.x, this.home.z - playerPos.z) > this.reach + CROWD_SLEEP_BEYOND) {
      if (this.awake) {
        let any = false;
        for (const entry of this.entries) {
          entry.nearPlayer = false;
          this.updatePresence(entry, false, dt);
          any ||= !!entry.character || entry.loading;
        }
        this.awake = any;
      }
      return;
    }
    this.awake = true;
    this.separate();
    for (const entry of this.entries) {
      const near = !this.suppressed && Math.abs(entry.position.x - playerPos.x) < CHARACTER_ACTIVE_RADIUS && Math.abs(entry.position.z - playerPos.z) < CHARACTER_ACTIVE_RADIUS;
      const wasNear = entry.nearPlayer;
      entry.nearPlayer = Math.abs(entry.position.x - playerPos.x) < CHARACTER_LOAD_RADIUS * 1.5 && Math.abs(entry.position.z - playerPos.z) < CHARACTER_LOAD_RADIUS * 1.5;
      if (entry.nearPlayer && !wasNear) entry.position.y = sampleGroundHeight(entry.position.x, entry.position.z); // back on the ground, after walking on far away
      if (this.chat?.entry === entry) {
        // Talking to the player: still, turned to him.
        const dx = this.chat.player.x - entry.position.x;
        const dz = this.chat.player.z - entry.position.z;
        let turn = Math.atan2(dx, dz) - entry.facingYaw;
        turn = Math.atan2(Math.sin(turn), Math.cos(turn));
        entry.facingYaw += turn * Math.min(1, dt * TURN_EASE_RATE);
        entry.character?.setFacing(entry.facingYaw);
      } else if (entry.conversationPartner) {
        this.updateConversation(entry, dt);
      } else if (entry.waypoints.length > 0) {
        this.moveToward(entry, dt);
      } else {
        entry.pauseTimer -= dt;
        // Far from the player nobody sees a wanderer stroll about — it just waits (picking a spot costs building raycasts). Road walkers keep going.
        if (entry.pauseTimer <= 0 && !entry.nearPlayer && this.mode !== "road") entry.pauseTimer = PAUSE_MAX;
        if (entry.pauseTimer <= 0) {
          if (this.enableConversations && Math.random() < CONVERSATION_CHANCE) {
            this.tryStartConversation(entry);
          }
          // tryStartConversation may have consumed this pause into a
          // conversation instead (conversationPartner now set) — only
          // hand it a fresh trip if it didn't.
          if (!entry.conversationPartner && entry.stander) {
            entry.pauseTimer = PAUSE_MIN + Math.random() * (PAUSE_MAX - PAUSE_MIN); // stays put — chatting if someone's near, otherwise just standing
          } else if (!entry.conversationPartner) {
            // A random taunt/insult, in place of immediately walking
            // off — per request, "for every npc," not just enemies.
            // Extends this same pause (rather than picking waypoints
            // now) so the clip is actually visible before movement
            // resumes; the next time pauseTimer reaches 0 it goes
            // through this same check again; picking waypoints wins
            // if the roll fails or the character isn't loaded yet.
            const tauntRoll = Math.random();
            if (tauntRoll < TAUNT_CHANCE && entry.character && this.mode !== "road") {
              entry.character.play(tauntRoll < TAUNT_CHANCE / 2 ? "taunt" : "insult", false);
              entry.pauseTimer = TAUNT_DURATION_ESTIMATE;
            } else {
              entry.waypoints = this.pickWaypoints(entry);
              // pickWaypoints can come back empty (every candidate it
              // tried was blocked by a building) — without resetting the
              // pause timer here too, pauseTimer stays <= 0 and this
              // whole block, raycasts included, would re-run every single
              // frame until a clear path happens to turn up. A short,
              // ordinary-length pause instead means a stuck entry just
              // looks like it's idling for a moment, not spinning on
              // failed path attempts.
              if (entry.waypoints.length === 0) {
                entry.pauseTimer = PAUSE_MIN + Math.random() * (PAUSE_MAX - PAUSE_MIN);
              }
            }
          }
        }
        if (entry.waypoints.length === 0) entry.moving = false; // a road walker picking its next stop keeps walking, without a frame of standing still
      }

      // Far away: keep walking their routes (cheap), but don't draw or animate them — or, after a while, keep their model at all.
      const inLoadRange = !this.suppressed && Math.abs(entry.position.x - playerPos.x) < CHARACTER_LOAD_RADIUS && Math.abs(entry.position.z - playerPos.z) < CHARACTER_LOAD_RADIUS;
      this.updatePresence(entry, inLoadRange, dt);
      entry.character?.setActive(near);
      entry.nameLabel.isVisible = near && !CrowdManager.labelsHidden;
      if (entry.character && near) {
        entry.character.position = entry.position;
        entry.character.update(dt);
        // Talking: from one talking clip to another every few seconds; standing about: by turns through the standing clips.
        entry.clipTimer -= dt;
        if (this.chat?.entry === entry) {
          // Talking to the player: standing still, the one talking clip — or just standing till it's loaded (a walker hasn't it yet).
          entry.character.play(entry.character.clipLength("talking1") > 0 ? "talking1" : "idle");
        } else if (entry.conversationPartner) {
          if (entry.clipTimer <= 0) {
            entry.talkingClip = anotherClip(TALKING_CLIPS, entry.talkingClip);
            entry.clipTimer = 4 + Math.random() * 4;
          }
          entry.character.play(entry.talkingClip);
        } else if (entry.moving) {
          entry.character.play(entry.walk.clip);
        } else if (entry.stander) {
          if (entry.clipTimer <= 0) {
            entry.idleClip = anotherClip(STANDING_CLIPS, entry.idleClip);
            entry.clipTimer = 6 + Math.random() * 7;
          }
          entry.character.play(entry.idleClip);
        } else {
          entry.character.play("idle");
        }
      }

      entry.nameLabel.position.x = entry.position.x;
      entry.nameLabel.position.y = entry.position.y + NAME_LABEL_HEIGHT;
      entry.nameLabel.position.z = entry.position.z;
    }
  }

  /** Wander mode: a single nearby point. StreetWalk mode: a distant grid intersection, reached via a two-leg, sidewalk-offset path along the street grid rather than a straight line through whatever buildings happen to be between here and there. */
  /**
   * Wander mode: a single nearby point. StreetWalk mode: a distant grid
   * intersection, reached via a two-leg, sidewalk-offset path along the
   * street grid rather than a straight line through whatever buildings
   * happen to be between here and there.
   *
   * Each candidate is validated against actual building geometry (see
   * isWaypointPathClear) before being accepted, retrying up to
   * MAX_PATH_ATTEMPTS times — previously nothing here checked buildings
   * at all, so a wander/streetWalk target could sit on the far side of
   * one, or a leg could cut straight through one, with nothing stopping
   * the entry from walking directly through it to get there. Falls back
   * to an empty path (stays put this cycle, tries again at the next
   * pause) if no clear candidate turns up in that many tries, rather
   * than eventually walking through a wall anyway.
   */
  private pickWaypoints(entry: CrowdEntry): { x: number; z: number }[] {
    if (this.mode === "road") return this.pickRoadStop(entry);
    for (let attempt = 0; attempt < MAX_PATH_ATTEMPTS; attempt++) {
      const candidate = this.mode === "streetWalk" ? this.pickStreetWalkPath(entry) : this.pickWanderPoint(entry);
      if (!this.clearOfKeepOut(entry.position, candidate)) continue;
      const goal = candidate[candidate.length - 1];
      if (goal && this.crowdedAt(entry, goal)) continue;
      if (this.options.walkable && !this.isWaypointPathWalkable(entry.position, candidate)) continue;
      if (this.options.open || this.isWaypointPathClear(entry.position, candidate)) return candidate;
    }
    return [];
  }

  /** Whether someone else (of this crowd) stands at, or is on their way to, (x, z) — within PERSONAL_SPACE. */
  private crowdedAt(entry: CrowdEntry, p: { x: number; z: number }): boolean {
    for (const o of this.entries) {
      if (o === entry) continue;
      if (Math.hypot(o.position.x - p.x, o.position.z - p.z) < PERSONAL_SPACE) return true;
      const goal = o.waypoints[o.waypoints.length - 1];
      if (goal && Math.hypot(goal.x - p.x, goal.z - p.z) < PERSONAL_SPACE) return true;
    }
    return false;
  }

  /** Whether every step of a path (every half metre) is somewhere people may be (see CrowdOptions.walkable). */
  private isWaypointPathWalkable(start: { x: number; z: number }, waypoints: { x: number; z: number }[]): boolean {
    const walkable = this.options.walkable!;
    let from = start;
    for (const to of waypoints) {
      const len = Math.hypot(to.x - from.x, to.z - from.z);
      for (let d = 0.5; d <= len; d += 0.5) if (!walkable(from.x + ((to.x - from.x) * d) / len, from.z + ((to.z - from.z) * d) / len)) return false;
      if (!walkable(to.x, to.z)) return false;
      from = to;
    }
    return true;
  }

  /** Whether a path stays out of every keep-out circle (see CrowdOptions.keepOut). */
  private clearOfKeepOut(start: { x: number; z: number }, waypoints: { x: number; z: number }[]): boolean {
    const circles = this.options.keepOut;
    if (!circles?.length) return true;
    let from = start;
    for (const to of waypoints) {
      const dx = to.x - from.x;
      const dz = to.z - from.z;
      const len2 = dx * dx + dz * dz || 1;
      for (const c of circles) {
        const t = Math.max(0, Math.min(1, ((c.x - from.x) * dx + (c.z - from.z) * dz) / len2));
        if (Math.hypot(from.x + dx * t - c.x, from.z + dz * t - c.z) < c.radius) return false;
      }
      from = to;
    }
    return true;
  }

  /** "road" mode: the next stop a few route points on, kept to the walker's right of the line. */
  private pickRoadStop(entry: CrowdEntry): { x: number; z: number }[] {
    const route = this.options.route;
    if (!route || route.length < 2) return [];
    const last = route.length - 1;
    let next = entry.routeIndex + entry.routeDir * ROAD_STEP_POINTS;
    if (this.options.loop) next = (next + route.length) % route.length;
    else next = Math.max(0, Math.min(last, next));
    entry.routeIndex = next;
    const a = route[Math.max(0, next - 1)];
    const b = route[Math.min(last, next + 1)];
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const tx = ((b.x - a.x) / len) * entry.routeDir;
    const tz = ((b.z - a.z) / len) * entry.routeDir;
    const side = this.options.sideOffset ?? ROAD_SIDE_OFFSET;
    return [{ x: route[next].x + tz * side, z: route[next].z - tx * side }];
  }

  private pickWanderPoint(entry: CrowdEntry): { x: number; z: number }[] {
    // (2026-11-29, the user: the villagers nearer the houses — two walks in three go to one of them.)
    const spots = this.options.spots;
    if (spots?.length && Math.random() < 0.66) {
      // (One of a few picked at random, the nearest of them that's not where they stand: a walk to the next house or two, not across town.)
      let s = spots[Math.floor(Math.random() * spots.length)];
      let best = Infinity;
      for (let k = 0; k < 5; k++) {
        const c = spots[Math.floor(Math.random() * spots.length)];
        const d = Math.hypot(c.x - entry.position.x, c.z - entry.position.z);
        if (d > 3 && d < best) {
          best = d;
          s = c;
        }
      }
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 1.2;
      return [{ x: s.x + Math.sin(a) * r, z: s.z + Math.cos(a) * r }];
    }
    const seed = Math.random();
    const angle = seed * Math.PI * 2;
    const dist = Math.pow(Math.random(), this.options.outward ? 0.45 : 1) * entry.radius;
    return [{ x: entry.home.x + Math.sin(angle) * dist, z: entry.home.z + Math.cos(angle) * dist }];
  }

  /** Casts a ray, at roughly torso height, from `from` to `to` — true only if nothing named "building-*" (every procedural/bespoke building in the city uses this prefix, see CityBuilder's buildOne/buildPalace/buildRathaus/buildLibrary) sits anywhere along that straight line. */
  private isPathClear(from: { x: number; z: number }, to: { x: number; z: number }): boolean {
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.05) return true;
    const origin = new Vector3(from.x, 1, from.z);
    const direction = new Vector3(dx / dist, 0, dz / dist);
    return !rayBlocked(this.scene, origin, direction, dist, (mesh) => mesh.name.startsWith("building-"));
  }

  /** Validates every leg of a multi-waypoint path (streetWalk's own two-leg L path included), not just the final destination — a corner-to-corner leg needs to be clear too, not just start-to-corner. */
  private isWaypointPathClear(start: { x: number; z: number }, waypoints: { x: number; z: number }[]): boolean {
    let from = start;
    for (const wp of waypoints) {
      if (!this.isPathClear(from, wp)) return false;
      from = wp;
    }
    return true;
  }

  /**
   * A random destination intersection somewhere else on the city's
   * street grid, reached by a simple two-leg "L" path: first along
   * whichever grid line is nearest the current position (offset
   * sideways so this reads as the sidewalk, not the road's centerline),
   * then a turn onto the destination's own cross line for the final
   * approach. Not real pathfinding — it doesn't route around buildings
   * mid-leg — but since both legs run along actual street/sidewalk
   * lines and only turn at an intersection, it reads as someone
   * following the streets across the city rather than cutting straight
   * through blocks, which is the actual point.
   */
  private pickStreetWalkPath(entry: CrowdEntry): { x: number; z: number }[] {
    // Along the street they're nearest (the capital's winding streets — content/cities/kushtar/plan), one way or the other, a little
    // to its side as people keep to the edge, for a stretch of it.
    const near = nearestKushtarStreet(entry.position.x, entry.position.z);
    if (!near) return [];
    const pts = near.street.pts;
    const dir = Math.random() < 0.5 ? -1 : 1;
    const side = (Math.random() < 0.5 ? -1 : 1) * Math.max(0.6, near.street.width / 2 - 0.9);
    const steps = 6 + Math.floor(Math.random() * 14);
    const out: { x: number; z: number }[] = [];
    for (let k = 1, i = near.i + (dir > 0 ? 1 : 0); k <= steps && i >= 0 && i < pts.length; k++, i += dir) {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(pts.length - 1, i + 1)];
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const p = { x: pts[i].x - ((b.z - a.z) / len) * side, z: pts[i].z + ((b.x - a.x) / len) * side };
      if (Math.hypot(p.x, p.z) > RING_ROAD_RADIUS - 4) break;
      out.push(p);
    }
    return out;
  }


  /**
   * Looks for another currently-paused, not-already-conversing member of
   * this same group within CONVERSATION_SEEK_RADIUS. If one's found,
   * pairs them symmetrically (both get the same conversationTimer and
   * point at each other) rather than only setting state on `entry` —
   * the partner's own update() loop needs conversationPartner set too,
   * or only one of the pair would actually turn/play the talking
   * animation while the other kept idling.
   */
  private tryStartConversation(entry: CrowdEntry) {
    let best: CrowdEntry | null = null;
    let bestDist = CONVERSATION_SEEK_RADIUS;
    for (const other of this.entries) {
      if (other === entry) continue;
      if (other.waypoints.length > 0 || other.conversationPartner) continue;
      const d = Vector3.Distance(entry.position, other.position);
      if (d < bestDist) {
        best = other;
        bestDist = d;
      }
    }
    if (!best) return;

    const duration = CONVERSATION_MIN + Math.random() * (CONVERSATION_MAX - CONVERSATION_MIN);
    entry.conversationPartner = best;
    entry.conversationTimer = duration;
    best.conversationPartner = entry;
    best.conversationTimer = duration;
  }

  /** Turns to face the partner (both entries do this independently, so they end up facing each other) and counts down; resets both back to normal wandering once the timer runs out on either side. */
  private updateConversation(entry: CrowdEntry, dt: number) {
    const partner = entry.conversationPartner;
    if (!partner) return;

    entry.conversationTimer -= dt;
    if (entry.conversationTimer <= 0 || partner.conversationPartner !== entry) {
      entry.conversationPartner = null;
      entry.pauseTimer = 0.4; // a short beat before wandering off again, not an instant walk-away
      return;
    }

    const dx = partner.position.x - entry.position.x;
    const dz = partner.position.z - entry.position.z;
    if (Math.hypot(dx, dz) < 0.01) return;
    const targetYaw = Math.atan2(dx, dz);
    let yawDelta = targetYaw - entry.facingYaw;
    yawDelta = Math.atan2(Math.sin(yawDelta), Math.cos(yawDelta));
    entry.facingYaw += yawDelta * Math.min(1, dt * TURN_EASE_RATE);
    entry.character?.setFacing(entry.facingYaw);
  }

  private moveToward(entry: CrowdEntry, dt: number) {
    const target = entry.waypoints[0];
    if (!target) return;

    const dx = target.x - entry.position.x;
    const dz = target.z - entry.position.z;
    const dist = Math.hypot(dx, dz);

    if (dist < ARRIVE_THRESHOLD) {
      entry.waypoints.shift();
      if (entry.waypoints.length === 0) {
        if (this.mode === "road") {
          // Walking on — unless that was the end of the route: a rest, then back the other way.
          const atEnd = !this.options.loop && (entry.routeIndex <= 0 || entry.routeIndex >= (this.options.route?.length ?? 1) - 1);
          if (atEnd) entry.routeDir = -entry.routeDir;
          entry.pauseTimer = atEnd ? ROAD_END_PAUSE_MIN + Math.random() * (ROAD_END_PAUSE_MAX - ROAD_END_PAUSE_MIN) : 0;
          entry.moving = atEnd ? false : entry.moving;
          return;
        }
        entry.pauseTimer = this.mode === "streetWalk" ? STREET_PAUSE_MIN + Math.random() * (STREET_PAUSE_MAX - STREET_PAUSE_MIN) : this.options.steadyWalk && !entry.stander ? 0.3 + Math.random() * 0.5 : PAUSE_MIN + Math.random() * (PAUSE_MAX - PAUSE_MIN); // (steady walkers: a moment's pause, and on)
        entry.moving = false;
        entry.speed = 0;
      }
      return;
    }

    entry.moving = true;
    const cruise = (this.mode === "road" ? ROAD_WALK_SPEED : this.mode === "streetWalk" ? STREET_WALK_SPEED : WALK_SPEED) * entry.walk.cruise;
    // Easing into a walk, and slowing for the last stop (not the corners on the way).
    const last = entry.waypoints.length === 1;
    const goal = last ? Math.min(cruise, Math.max(0.35, dist * 1.4)) : cruise;
    entry.speed += (goal - entry.speed) * Math.min(1, dt * (goal > entry.speed ? WALK_EASE_IN : WALK_EASE_OUT));
    const step = Math.min(dist, Math.max(0.05, entry.speed) * dt);
    // The walk's own pace kept to the speed they're going — slower as they set off and as they slow to a stop.
    entry.character?.setCurrentPace(Math.max(0.5, Math.min(1.25, entry.speed / entry.walk.clipSpeed)));
    // Round buildings, not through them (see steerStep) — and if there's no way on, a pause and a new idea of where to go.
    const next = steerStep(entry.position.x, entry.position.z, (dx / dist) * step, (dz / dist) * step, 0.35, entry.position.y);
    if (!next) {
      entry.waypoints.length = 0;
      entry.moving = false;
      entry.speed = 0;
      entry.pauseTimer = 0.8 + Math.random();
      return;
    }
    const nx = next.x;
    const nz = next.z;
    // About to walk into someone (of this crowd) — stop short and think again in a moment, rather than through them.
    if (entry.nearPlayer && this.mode !== "road") {
      for (const o of this.entries) {
        if (o === entry) continue;
        const before = Math.hypot(o.position.x - entry.position.x, o.position.z - entry.position.z);
        const after = Math.hypot(o.position.x - nx, o.position.z - nz);
        if (after < PERSONAL_SPACE * 0.8 && after < before) {
          entry.waypoints.length = 0;
          entry.moving = false;
          entry.speed = 0;
          entry.pauseTimer = 0.6 + Math.random() * 1.2;
          return;
        }
      }
    }
    entry.position.set(nx, entry.nearPlayer ? sampleGroundHeight(nx, nz) : entry.position.y, nz);

    // Ease the facing yaw toward the movement direction rather than
    // snapping — a real turn, not an instant flip.
    const targetYaw = Math.atan2(dx, dz);
    let yawDelta = targetYaw - entry.facingYaw;
    // wrap to [-PI, PI] so the character always turns the short way
    yawDelta = Math.atan2(Math.sin(yawDelta), Math.cos(yawDelta));
    entry.facingYaw += yawDelta * Math.min(1, dt * TURN_EASE_RATE);
    entry.character?.setFacing(entry.facingYaw);
  }
}
