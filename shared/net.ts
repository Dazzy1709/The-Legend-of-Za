// shared/net.ts
// Multiplayer's contract between the game and the server: the friends system's REST routes, and the realtime messages over the one
// WebSocket each signed-in player keeps open (presence, invites, lobbies, a match). The server checks every message against these shapes
// (validateClientMessage) before it does anything with it — anything else is dropped, and a connection that keeps sending junk is closed.
//
// Security, in short (see SECURITY.md): the socket is authenticated by the session token in its first message (never in the URL, where
// it would be logged); every message is size-capped and rate-limited; a player only ever sees others' public profile (name, level,
// online state) — never ids of anyone he hasn't met, nor anything else of theirs. In a match the server is the referee: the run's
// economy (gold, the box's luck, tiers, the Cauldron), the health of every player, who picks up what, and the XP and achievements
// it pays are all decided on the server (shared/zombies runs there). The host's game only simulates the foes, and what it reports is
// checked for what's possible.

import type { ZElement, ZWeapon, ZombiesEvent, ZombiesState } from "./zombies.ts";

/** The modes Multiplayer plays (the Zombies runs — see src/content/survival/options). */
export type MatchMode = "aubreyStorm" | "doobieStand" | "legends" | "endless";
export const MATCH_MODES: MatchMode[] = ["aubreyStorm", "doobieStand", "legends", "endless"];
export const LOBBY_MAX = 4;
/** Each mode's last round (null: Endless) and what winning it pays on top of its kills and rounds (the server pays it). */
export const MODE_INFO: Record<MatchMode, { name: string; finalRound: number | null; reward: { xp: number; gold: number } }> = {
  aubreyStorm: { name: "Aubrey's Storm", finalRound: 20, reward: { xp: 5000, gold: 600 } },
  doobieStand: { name: "Doobie's Last Stand", finalRound: 20, reward: { xp: 9000, gold: 1200 } },
  // (A boss every fifth round: Jürgen Skunk, Aubrey Gramm, King Doobie — and last the Fire King himself, with Kush.)
  legends: { name: "The Legends' Gauntlet", finalRound: 20, reward: { xp: 12000, gold: 1600 } },
  endless: { name: "Endless Survival", finalRound: null, reward: { xp: 0, gold: 0 } },
};
/** A lobby's code: six characters, no look-alikes (0/O, 1/I/L). */
export const LOBBY_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const LOBBY_CODE_LENGTH = 6;

/** How a player shows to others: nothing more than this ever leaves the server about someone. */
export interface PublicProfile {
  id: string;
  username: string;
  level: number;
  presence: Presence;
}

export type Presence = "offline" | "online" | "lobby" | "match";

export interface FriendsResponse {
  friends: PublicProfile[];
  /** Requests to him, and his own still waiting. */
  incoming: PublicProfile[];
  outgoing: PublicProfile[];
}

export interface AchievementDef {
  id: string;
  name: string;
  text: string;
  icon: string;
}

export interface ProfileResponse {
  profile: PublicProfile;
  /** His achievements (id → when it was earned). */
  achievements: Record<string, string>;
  stats: MatchStats;
}

export interface LeaderboardRow {
  rank: number;
  username: string;
  level: number;
  /** His best round in that mode, and (fixed-length modes) his wins in it. */
  round: number;
  wins: number;
  you: boolean;
}

export interface LeaderboardResponse {
  mode: MatchMode;
  scope: "global" | "friends";
  rows: LeaderboardRow[];
  /** Where he stands, if not in the rows shown. */
  me: LeaderboardRow | null;
}

export interface MatchStats {
  matches: number;
  wins: number;
  kills: number;
  downs: number;
  bestRound: Partial<Record<MatchMode, number>>;
  /** Wins in each mode. */
  winsBy?: Partial<Record<MatchMode, number>>;
  boxSpins: number;
  upgrades: number;
}

export const NET_ROUTES = {
  /** GET -> FriendsResponse */
  friends: "/friends",
  /** GET ?q=name -> { results: PublicProfile[] } (a few, by name) */
  search: "/friends/search",
  /** POST { userId } -> OkResponse */
  request: "/friends/request",
  /** POST { userId, accept } -> OkResponse */
  respond: "/friends/respond",
  /** POST { userId } -> OkResponse */
  remove: "/friends/remove",
  /** GET -> ProfileResponse (his own) */
  profile: "/profile",
  /** GET ?mode=&scope=global|friends -> LeaderboardResponse (Multiplayer rounds only) */
  leaderboard: "/leaderboard",
  /** The realtime socket (ws/wss). */
  socket: "/ws",
} as const;

// =====================================================================
// Realtime: client → server
// =====================================================================

/** A player's body, ~15 times a second: where, which way, what he's doing. */
export interface PlayerPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** His animation's name (the receiving game plays it). */
  anim: string;
  weapon: ZWeapon | null;
  magic: boolean;
  /** Moving speed (for the legs' pace). */
  speed: number;
}

/** A foe as the host sees it, ~10 times a second. */
export interface FoePose {
  id: string;
  /** Its kind (an archetype id), the first time it's sent. */
  kind?: string;
  level?: number;
  scale?: number;
  boss?: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  state: string;
  hp: number;
  maxHp: number;
}

/** Something the fight does that everyone must see (a spell going, an orb thrown, a warning on the ground...). */
export interface FxEvent {
  kind: string;
  /** Up to 12 numbers (positions, directions, sizes) and a word or two — what each kind means is the game's. */
  n: number[];
  s?: string;
}

export type ClientMessage =
  | { t: "auth"; token: string }
  | { t: "ping"; at: number }
  // lobbies
  | { t: "lobbyCreate" }
  | { t: "lobbyJoin"; code: string }
  | { t: "lobbyLeave" }
  | { t: "lobbyInvite"; userId: string }
  | { t: "inviteAnswer"; lobbyId: string; accept: boolean }
  | { t: "lobbyMode"; mode: MatchMode }
  | { t: "lobbyReady"; ready: boolean }
  | { t: "lobbyStart" }
  | { t: "lobbyKick"; userId: string }
  // a match: everyone
  | { t: "loaded" }
  | { t: "pose"; p: PlayerPose }
  | { t: "fx"; e: FxEvent }
  /** A blow of his that landed on a foe (the server checks it, then the host applies it). */
  | { t: "hit"; foe: string; damage: number; weapon: ZWeapon | "magic" | "fists" }
  | { t: "pickup"; drop: string }
  | { t: "useStrain"; strain: string }
  | { t: "buyLeaf"; strain: string }
  | { t: "box"; action: "spin" | "take" | "share"; holding: ZWeapon | null }
  | { t: "upgrade"; weapon: ZWeapon }
  | { t: "magic"; action: "choose" | "upgrade"; element?: ZElement }
  | { t: "spectate"; target: string | null }
  | { t: "matchLeave" }
  // a match: the host only
  | { t: "foes"; f: FoePose[]; removed?: string[] }
  | { t: "foeDied"; foe: string; by: string | null; kind: string; weapon: ZWeapon | "magic" | "fists" | null; x: number; z: number }
  | { t: "foeHitPlayer"; player: string; damage: number }
  | { t: "drop"; id: string; strain: string; x: number; z: number }
  | { t: "round"; round: number; phase: "intermission" | "wave"; countdown: number; left: number; boss: { name: string; hp: number; maxHp: number } | null }
  | { t: "roundWon"; round: number }
  | { t: "matchWon" };

// =====================================================================
// Realtime: server → client
// =====================================================================

export interface LobbyMember {
  id: string;
  username: string;
  level: number;
  ready: boolean;
  host: boolean;
}

export interface LobbyState {
  id: string;
  code: string;
  mode: MatchMode;
  members: LobbyMember[];
  /** "lobby": choosing; "loading"/"playing": in a match. */
  phase: "lobby" | "loading" | "playing";
}

export interface MatchPlayer {
  id: string;
  username: string;
  level: number;
  hp: number;
  maxHp: number;
  down: boolean;
  /** Strains he carries in this match (counted by the server). */
  strains: Record<string, number>;
}

/** What a finished match paid each player (decided by the server). */
export interface MatchResult {
  mode: MatchMode;
  won: boolean;
  round: number;
  seconds: number;
  bossesDefeated: number;
  xp: number;
  gold: number;
  /** New achievements, earned in it. */
  achievements: string[];
  /** The run's final economy (everyone's stats — for the After Action Report). */
  final: ZombiesState;
}

export type ServerMessage =
  | { t: "authed"; me: PublicProfile }
  | { t: "error"; message: string }
  | { t: "pong"; at: number }
  | { t: "presence"; friend: PublicProfile }
  | { t: "friendsChanged" }
  | { t: "invite"; lobbyId: string; from: PublicProfile; mode: MatchMode }
  | { t: "lobby"; lobby: LobbyState | null }
  | { t: "matchStart"; lobby: LobbyState; hostId: string; you: string; mode: MatchMode; players: MatchPlayer[]; seed: number }
  | { t: "allLoaded" }
  | { t: "pose"; from: string; p: PlayerPose }
  | { t: "fx"; from: string; e: FxEvent }
  | { t: "foes"; f: FoePose[]; removed?: string[] }
  | { t: "foeDied"; foe: string; by: string | null; kind: string; x: number; z: number }
  /** (To the host) apply this player's blow. */
  | { t: "applyHit"; foe: string; damage: number; by: string; weapon: ZWeapon | "magic" | "fists" }
  | { t: "players"; players: MatchPlayer[] }
  | { t: "drop"; id: string; strain: string; x: number; z: number }
  | { t: "dropTaken"; id: string; by: string }
  | { t: "round"; round: number; phase: "intermission" | "wave"; countdown: number; left: number; boss: { name: string; hp: number; maxHp: number } | null }
  | { t: "economy"; state: ZombiesState; sink: number; events: ZombiesEvent[] }
  | { t: "revived"; players: string[] }
  | { t: "matchOver"; result: MatchResult }
  | { t: "playerLeft"; id: string; username: string }
  /** The host left: the match ends (no migration — see SECURITY.md). */
  | { t: "hostLeft" };

// =====================================================================
// Checking what a client sent
// =====================================================================

const isNum = (v: unknown, min = -1e7, max = 1e7): v is number => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
const isStr = (v: unknown, max = 64): v is string => typeof v === "string" && v.length > 0 && v.length <= max;
const isId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v);
const WEAPONS = new Set([
  "broadsword",
  "katana",
  "beardedAxe",
  "frostblade",
  "staff",
  "sylvaxe",
  "volcanicAxe",
  "violetShadow",
  "hashHammer",
  "fireGreatsword",
  "ironGreatsword",
  "necroStaff",
  "holyStaff",
  "frostStaff",
  "fireStaff",
]);
const isWeapon = (v: unknown): v is ZWeapon => typeof v === "string" && WEAPONS.has(v);
const isBlowWeapon = (v: unknown) => isWeapon(v) || v === "magic" || v === "fists";
const ELEMENTS = new Set(["fire", "ice", "lightning", "grass", "wind"]);

function validPose(p: unknown): p is PlayerPose {
  if (typeof p !== "object" || p === null) return false;
  const o = p as Record<string, unknown>;
  return isNum(o.x) && isNum(o.y) && isNum(o.z) && isNum(o.yaw, -100, 100) && isStr(o.anim, 32) && (o.weapon === null || isWeapon(o.weapon)) && typeof o.magic === "boolean" && isNum(o.speed, 0, 100);
}

function validFoe(f: unknown): f is FoePose {
  if (typeof f !== "object" || f === null) return false;
  const o = f as Record<string, unknown>;
  return (
    isId(o.id) &&
    (o.kind === undefined || isId(o.kind)) &&
    (o.level === undefined || isNum(o.level, 1, 200)) &&
    (o.scale === undefined || isNum(o.scale, 0.1, 20)) &&
    (o.boss === undefined || isStr(o.boss, 48)) &&
    isNum(o.x) &&
    isNum(o.y) &&
    isNum(o.z) &&
    isNum(o.yaw, -100, 100) &&
    isStr(o.state, 24) &&
    isNum(o.hp, 0, 1e9) &&
    isNum(o.maxHp, 0, 1e9)
  );
}

/** The message, if it's one the server takes (and well-formed) — null otherwise. */
export function validateClientMessage(raw: unknown): ClientMessage | null {
  if (typeof raw !== "object" || raw === null) return null;
  const m = raw as Record<string, unknown>;
  switch (m.t) {
    case "auth":
      return isStr(m.token, 200) ? (m as ClientMessage) : null;
    case "ping":
      return isNum(m.at, 0, 1e15) ? (m as ClientMessage) : null;
    case "lobbyCreate":
    case "lobbyLeave":
    case "lobbyStart":
    case "loaded":
    case "matchLeave":
    case "matchWon":
      return m as ClientMessage;
    case "lobbyJoin":
      return typeof m.code === "string" && new RegExp(`^[${LOBBY_CODE_ALPHABET}]{${LOBBY_CODE_LENGTH}}$`).test(m.code.toUpperCase())
        ? ({ t: "lobbyJoin", code: m.code.toUpperCase() } as ClientMessage)
        : null;
    case "lobbyInvite":
    case "lobbyKick":
      return isId(m.userId) ? (m as ClientMessage) : null;
    case "inviteAnswer":
      return isId(m.lobbyId) && typeof m.accept === "boolean" ? (m as ClientMessage) : null;
    case "lobbyMode":
      return MATCH_MODES.includes(m.mode as MatchMode) ? (m as ClientMessage) : null;
    case "lobbyReady":
      return typeof m.ready === "boolean" ? (m as ClientMessage) : null;
    case "pose":
      return validPose(m.p) ? (m as ClientMessage) : null;
    case "fx": {
      const e = m.e as Record<string, unknown> | null;
      return e && isStr(e.kind, 24) && Array.isArray(e.n) && e.n.length <= 12 && e.n.every((v) => isNum(v)) && (e.s === undefined || isStr(e.s, 32)) ? (m as ClientMessage) : null;
    }
    case "hit":
      return isId(m.foe) && isNum(m.damage, 0, 1e7) && isBlowWeapon(m.weapon) ? (m as ClientMessage) : null;
    case "pickup":
      return isId(m.drop) ? (m as ClientMessage) : null;
    case "useStrain":
    case "buyLeaf":
      return isId(m.strain) ? (m as ClientMessage) : null;
    case "box":
      return (m.action === "spin" || m.action === "take" || m.action === "share") && (m.holding === null || isWeapon(m.holding)) ? (m as ClientMessage) : null;
    case "upgrade":
      return isWeapon(m.weapon) ? (m as ClientMessage) : null;
    case "magic":
      return (m.action === "choose" && ELEMENTS.has(m.element as string)) || m.action === "upgrade" ? (m as ClientMessage) : null;
    case "spectate":
      return m.target === null || isId(m.target) ? (m as ClientMessage) : null;
    case "foes":
      return Array.isArray(m.f) && m.f.length <= 220 && m.f.every(validFoe) && (m.removed === undefined || (Array.isArray(m.removed) && m.removed.length <= 220 && m.removed.every(isId)))
        ? (m as ClientMessage)
        : null;
    case "foeDied":
      return isId(m.foe) && (m.by === null || isId(m.by)) && isId(m.kind) && (m.weapon === null || isBlowWeapon(m.weapon)) && isNum(m.x) && isNum(m.z) ? (m as ClientMessage) : null;
    case "foeHitPlayer":
      return isId(m.player) && isNum(m.damage, 0, 1e6) ? (m as ClientMessage) : null;
    case "drop":
      return isId(m.id) && isId(m.strain) && isNum(m.x) && isNum(m.z) ? (m as ClientMessage) : null;
    case "round": {
      const b = m.boss as Record<string, unknown> | null;
      return isNum(m.round, 0, 10000) &&
        (m.phase === "intermission" || m.phase === "wave") &&
        isNum(m.countdown, 0, 1000) &&
        isNum(m.left, 0, 100000) &&
        (b === null || (b !== undefined && isStr(b.name, 48) && isNum(b.hp, 0, 1e9) && isNum(b.maxHp, 0, 1e9)))
        ? (m as ClientMessage)
        : null;
    }
    case "roundWon":
      return isNum(m.round, 0, 10000) ? (m as ClientMessage) : null;
    default:
      return null;
  }
}

/** Largest message a client may send (bytes) — a host's foes snapshot is the biggest. */
export const MAX_CLIENT_MESSAGE = 48_000;
