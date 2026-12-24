// server/social.ts
// Friends: search by name, requests, accepting, removing — and each player's public profile (name, level, online state) and his own
// Multiplayer profile (achievements, totals). REST, under /api (shared/net.ts's NET_ROUTES); the realtime side (presence, invites,
// lobbies, matches) is realtime.ts.
//
// Privacy: nothing about anyone leaves here but their PublicProfile — name, level (his character's, from his save), and whether he's
// on — and only that he's online to his friends. A search needs at least two letters and returns a handful.

import type { IncomingMessage } from "node:http";
import { achievementDef } from "../shared/achievements.ts";
import type { FriendsResponse, Presence, ProfileResponse, PublicProfile } from "../shared/net.ts";
import { NET_ROUTES } from "../shared/net.ts";
import { allProfiles, findUserById, readProfile, readSave, readSocial, searchUsers, writeProfile, writeSocial, type UserRecord } from "./store.ts";
import { MATCH_MODES, type LeaderboardResponse, type LeaderboardRow, type MatchMode } from "../shared/net.ts";

/** At most this many friends (and requests waiting) — enough for anyone, and a cap on what a single account can make the server do. */
const MAX_FRIENDS = 200;
const MAX_PENDING = 50;
const SEARCH_RESULTS = 8;

/** The realtime side tells us who's on, and is told when friendships change (to tell those concerned). */
export interface SocialHooks {
  presenceOf(userId: string): Presence;
  notifyFriendsChanged(userIds: string[]): void;
}

let hooks: SocialHooks = { presenceOf: () => "offline", notifyFriendsChanged: () => {} };
export function setSocialHooks(h: SocialHooks) {
  hooks = h;
}

/** His character's level (from his save) — the one level, story and Multiplayer together. */
export function levelOf(userId: string): number {
  return Math.max(1, Math.floor(readSave(userId)?.progression?.level ?? 1));
}

export function publicProfile(user: UserRecord, presence: Presence = hooks.presenceOf(user.id)): PublicProfile {
  return { id: user.id, username: user.username, level: levelOf(user.id), presence };
}

function profilesOf(ids: string[], showPresence: boolean): PublicProfile[] {
  const out: PublicProfile[] = [];
  for (const id of ids) {
    const u = findUserById(id);
    if (u) out.push(publicProfile(u, showPresence ? hooks.presenceOf(id) : "offline"));
  }
  return out;
}

export function areFriends(a: string, b: string): boolean {
  return readSocial(a).friends.includes(b);
}

export function friendIds(userId: string): string[] {
  return readSocial(userId).friends;
}

export class SocialError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Adds an achievement (server-decided) if he hasn't it yet. Returns whether it was new. */
export function grantAchievement(userId: string, id: string): boolean {
  if (!achievementDef(id)) return false;
  const p = readProfile(userId);
  if (p.achievements[id]) return false;
  p.achievements[id] = new Date().toISOString();
  writeProfile(userId, p);
  return true;
}

/**
 * The friends routes. `query` is the URL's search params, `body` the parsed JSON (POSTs). Returns the response body; throws SocialError
 * for anything refused.
 */
export function handleSocial(route: string, method: string, user: UserRecord, query: URLSearchParams, body: Record<string, unknown> | null): unknown {
  if (route === NET_ROUTES.friends && method === "GET") {
    const s = readSocial(user.id);
    return { friends: profilesOf(s.friends, true), incoming: profilesOf(s.incoming, false), outgoing: profilesOf(s.outgoing, false) } satisfies FriendsResponse;
  }
  if (route === NET_ROUTES.search && method === "GET") {
    const q = (query.get("q") ?? "").trim();
    if (!/^[A-Za-z0-9_]{2,20}$/.test(q)) return { results: [] };
    const results = searchUsers(q, SEARCH_RESULTS + 1)
      .filter((u) => u.id !== user.id)
      .slice(0, SEARCH_RESULTS)
      .map((u) => publicProfile(u, "offline")); // (not his friend: no presence)
    return { results };
  }
  if (route === NET_ROUTES.leaderboard && method === "GET") return leaderboard(user, query);
  if (route === NET_ROUTES.profile && method === "GET") {
    const p = readProfile(user.id);
    return { profile: publicProfile(user), achievements: p.achievements, stats: p.stats } satisfies ProfileResponse;
  }
  if (method !== "POST" || !body) throw new SocialError(404, "Not found.");
  const otherId = typeof body.userId === "string" ? body.userId : "";
  const other = findUserById(otherId);
  if (!other || other.id === user.id) throw new SocialError(404, "No such player.");
  const mine = readSocial(user.id);
  const theirs = readSocial(other.id);

  if (route === NET_ROUTES.request) {
    if (mine.friends.includes(other.id)) return { ok: true };
    // (They asked first: this is a yes.)
    if (mine.incoming.includes(other.id)) return befriend(user.id, other.id);
    if (mine.friends.length >= MAX_FRIENDS) throw new SocialError(400, "You have as many friends as you can.");
    if (mine.outgoing.length >= MAX_PENDING || theirs.incoming.length >= MAX_PENDING) throw new SocialError(429, "Too many requests waiting. Try again later.");
    if (!mine.outgoing.includes(other.id)) mine.outgoing.push(other.id);
    if (!theirs.incoming.includes(user.id)) theirs.incoming.push(user.id);
    writeSocial({ [user.id]: mine, [other.id]: theirs });
    hooks.notifyFriendsChanged([user.id, other.id]);
    return { ok: true };
  }
  if (route === NET_ROUTES.respond) {
    if (!mine.incoming.includes(other.id)) throw new SocialError(404, "No such request.");
    if (body.accept === true) return befriend(user.id, other.id);
    mine.incoming = mine.incoming.filter((id) => id !== other.id);
    theirs.outgoing = theirs.outgoing.filter((id) => id !== user.id);
    writeSocial({ [user.id]: mine, [other.id]: theirs });
    hooks.notifyFriendsChanged([user.id, other.id]);
    return { ok: true };
  }
  if (route === NET_ROUTES.remove) {
    mine.friends = mine.friends.filter((id) => id !== other.id);
    mine.outgoing = mine.outgoing.filter((id) => id !== other.id);
    theirs.friends = theirs.friends.filter((id) => id !== user.id);
    theirs.incoming = theirs.incoming.filter((id) => id !== user.id);
    writeSocial({ [user.id]: mine, [other.id]: theirs });
    hooks.notifyFriendsChanged([user.id, other.id]);
    return { ok: true };
  }
  throw new SocialError(404, "Not found.");
}

function befriend(a: string, b: string): { ok: true } {
  const sa = readSocial(a);
  const sb = readSocial(b);
  if (sa.friends.length >= MAX_FRIENDS || sb.friends.length >= MAX_FRIENDS) throw new SocialError(400, "One of you has as many friends as can be.");
  sa.incoming = sa.incoming.filter((id) => id !== b);
  sa.outgoing = sa.outgoing.filter((id) => id !== b);
  sb.incoming = sb.incoming.filter((id) => id !== a);
  sb.outgoing = sb.outgoing.filter((id) => id !== a);
  if (!sa.friends.includes(b)) sa.friends.push(b);
  if (!sb.friends.includes(a)) sb.friends.push(a);
  writeSocial({ [a]: sa, [b]: sb });
  for (const id of [a, b]) if (readSocial(id).friends.length >= 3) grantAchievement(id, "friends-3");
  hooks.notifyFriendsChanged([a, b]);
  return { ok: true };
}

/** For the routes' callers: reading a request's search params. */
export function queryOf(req: IncomingMessage): URLSearchParams {
  return new URL(req.url ?? "/", "http://localhost").searchParams;
}

/** Shown on a leaderboard. */
const BOARD_ROWS = 50;
let boardCache: { at: number; rows: Map<MatchMode, { id: string; round: number; wins: number }[]> } | null = null;

/**
 * Black Ops' leaderboards: Multiplayer rounds only — the best round each player has reached in a mode, then his wins in it; everyone
 * (global), or just him and his friends. Recounted at most every 30 s (it's read far more often than it changes).
 */
function leaderboard(user: UserRecord, query: URLSearchParams): LeaderboardResponse {
  const mode = (MATCH_MODES as string[]).includes(query.get("mode") ?? "") ? (query.get("mode") as MatchMode) : "endless";
  const scope = query.get("scope") === "friends" ? "friends" : "global";
  if (!boardCache || Date.now() - boardCache.at > 30_000) {
    const rows = new Map<MatchMode, { id: string; round: number; wins: number }[]>();
    for (const m of MATCH_MODES) {
      const list = allProfiles()
        .map(([id, p]) => ({ id, round: p.stats.bestRound?.[m] ?? 0, wins: p.stats.winsBy?.[m] ?? 0 }))
        .filter((r) => r.round > 0)
        .sort((a, b) => b.round - a.round || b.wins - a.wins);
      rows.set(m, list);
    }
    boardCache = { at: Date.now(), rows };
  }
  let list = boardCache.rows.get(mode) ?? [];
  if (scope === "friends") {
    const circle = new Set([user.id, ...friendIds(user.id)]);
    list = list.filter((r) => circle.has(r.id));
  }
  const toRow = (r: { id: string; round: number; wins: number }, i: number): LeaderboardRow | null => {
    const u = findUserById(r.id);
    return u ? { rank: i + 1, username: u.username, level: levelOf(r.id), round: r.round, wins: r.wins, you: r.id === user.id } : null;
  };
  const rows = list
    .slice(0, BOARD_ROWS)
    .map(toRow)
    .filter((r): r is LeaderboardRow => !!r);
  const at = list.findIndex((r) => r.id === user.id);
  return { mode, scope, rows, me: at >= BOARD_ROWS ? toRow(list[at], at) : null };
}

/** The board's recount, sooner (a match just ended). */
export function staleLeaderboard() {
  boardCache = null;
}
