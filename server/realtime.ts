// server/realtime.ts
// Multiplayer's realtime side, on one WebSocket per signed-in player (/api/ws): presence (who of his friends is on), invites, lobbies
// with a six-character code, and the match itself — where the server is the referee (see Match below and shared/net.ts).
//
// Security:
//  - the socket must sign in (its session token, as its first message) within AUTH_SECONDS, or it's closed; the token is never in the
//    URL. One live socket per account: a new one closes the old;
//  - only the game's own origins may open one (ALLOWED_ORIGINS);
//  - every message is size-capped (MAX_CLIENT_MESSAGE) and checked against its shape (validateClientMessage); a token bucket caps how
//    many a socket may send; one that keeps breaking the rules is closed;
//  - nobody learns anything of anyone but their public profile, and presence only of friends; invites only go to friends.

import type { IncomingMessage, Server } from "node:http";
import { randomInt, randomUUID } from "node:crypto";
import { WebSocketServer, type WebSocket } from "ws";
import {
  LOBBY_CODE_ALPHABET,
  LOBBY_CODE_LENGTH,
  LOBBY_MAX,
  MAX_CLIENT_MESSAGE,
  validateClientMessage,
  type ClientMessage,
  type LobbyState,
  type MatchMode,
  type Presence,
  type PublicProfile,
  type ServerMessage,
} from "../shared/net.ts";
import { userForToken } from "./auth.ts";
import { findUserById, type UserRecord } from "./store.ts";
import { areFriends, friendIds, levelOf, publicProfile, setSocialHooks } from "./social.ts";
import { Match } from "./match.ts";

const AUTH_SECONDS = 5;
/** Per socket: a burst of this many messages, refilled at this many a second (a host sends poses and foes ~25 a second). */
const BUCKET = 120;
const REFILL = 60;
/** Strikes (junk, over the limit) before a socket is closed. */
const STRIKES = 25;

export class Conn {
  user: UserRecord | null = null;
  tokens = BUCKET;
  last = Date.now();
  strikes = 0;
  lobby: Lobby | null = null;
  match: Match | null = null;
  readonly ws: WebSocket;
  constructor(ws: WebSocket) {
    this.ws = ws;
  }

  send(m: ServerMessage) {
    if (this.ws.readyState === this.ws.OPEN) this.ws.send(JSON.stringify(m));
  }

  /** Room for one more message? (the token bucket) */
  take(): boolean {
    const now = Date.now();
    this.tokens = Math.min(BUCKET, this.tokens + ((now - this.last) / 1000) * REFILL);
    this.last = now;
    if (this.tokens < 1) return false;
    this.tokens--;
    return true;
  }
}

export class Lobby {
  readonly id = randomUUID();
  readonly code = lobbyCode();
  mode: MatchMode = "aubreyStorm";
  hostId: string;
  members = new Map<string, { ready: boolean }>();
  invited = new Set<string>();
  phase: LobbyState["phase"] = "lobby";
  match: Match | null = null;
  constructor(host: string) {
    this.hostId = host;
    this.members.set(host, { ready: true });
  }

  state(): LobbyState {
    return {
      id: this.id,
      code: this.code,
      mode: this.mode,
      phase: this.phase,
      members: [...this.members].map(([id, m]) => {
        const u = findUserById(id);
        return { id, username: u?.username ?? "?", level: levelOf(id), ready: m.ready, host: id === this.hostId };
      }),
    };
  }
}

function lobbyCode(): string {
  let s = "";
  for (let i = 0; i < LOBBY_CODE_LENGTH; i++) s += LOBBY_CODE_ALPHABET[randomInt(LOBBY_CODE_ALPHABET.length)];
  return lobbies.size && [...lobbies.values()].some((l) => l.code === s) ? lobbyCode() : s;
}

const online = new Map<string, Conn>();
const lobbies = new Map<string, Lobby>();

function presenceOf(userId: string): Presence {
  const c = online.get(userId);
  if (!c) return "offline";
  if (c.match) return "match";
  if (c.lobby) return "lobby";
  return "online";
}

function profileOf(userId: string): PublicProfile | null {
  const u = findUserById(userId);
  return u ? publicProfile(u, presenceOf(userId)) : null;
}

/** His friends who are on hear how he is now. */
function broadcastPresence(userId: string) {
  const me = profileOf(userId);
  if (!me) return;
  for (const f of friendIds(userId)) online.get(f)?.send({ t: "presence", friend: me });
}

setSocialHooks({
  presenceOf,
  notifyFriendsChanged: (ids) => {
    for (const id of ids) online.get(id)?.send({ t: "friendsChanged" });
  },
});

function sendLobby(lobby: Lobby) {
  const state = lobby.state();
  for (const id of lobby.members.keys()) online.get(id)?.send({ t: "lobby", lobby: state });
}

/** Out of his lobby (quiet: on his way into another — no "no lobby" in between, or his menu would make itself a new one). */
function leaveLobby(c: Conn, quiet = false) {
  const lobby = c.lobby;
  const me = c.user!.id;
  if (!lobby) return;
  c.lobby = null;
  lobby.members.delete(me);
  if (lobby.members.size === 0 || lobby.phase !== "lobby") {
    // (Empty — or left mid-match: the match deals with that itself.)
    if (lobby.members.size === 0) lobbies.delete(lobby.id);
  }
  if (lobby.members.size && lobby.hostId === me) lobby.hostId = [...lobby.members.keys()][0];
  if (lobby.members.size) sendLobby(lobby);
  if (quiet) return;
  c.send({ t: "lobby", lobby: null });
  broadcastPresence(me);
}

function joinLobby(c: Conn, lobby: Lobby): boolean {
  const me = c.user!.id;
  if (lobby.phase !== "lobby") return fail(c, "That game has already started.");
  if (lobby.members.size >= LOBBY_MAX && !lobby.members.has(me)) return fail(c, "That lobby is full.");
  if (c.match) return fail(c, "You're in a match.");
  if (c.lobby && c.lobby !== lobby) leaveLobby(c, true);
  lobby.members.set(me, { ready: false });
  lobby.invited.delete(me);
  c.lobby = lobby;
  sendLobby(lobby);
  broadcastPresence(me);
  return true;
}

function fail(c: Conn, message: string): false {
  c.send({ t: "error", message });
  return false;
}

function onMessage(c: Conn, m: ClientMessage) {
  const me = c.user!.id;
  // A match takes its own messages.
  if (c.match && c.match.handles(m.t)) {
    c.match.onMessage(me, m);
    return;
  }
  switch (m.t) {
    case "ping":
      c.send({ t: "pong", at: m.at });
      return;
    case "lobbyCreate": {
      if (c.match) return void fail(c, "You're in a match.");
      // (Already in one — the menu opened again: that one, as it is.)
      if (c.lobby) return void sendLobby(c.lobby);
      const lobby = new Lobby(me);
      lobbies.set(lobby.id, lobby);
      c.lobby = lobby;
      sendLobby(lobby);
      broadcastPresence(me);
      return;
    }
    case "lobbyJoin": {
      const lobby = [...lobbies.values()].find((l) => l.code === m.code);
      if (!lobby) return void fail(c, "No lobby with that code.");
      joinLobby(c, lobby);
      return;
    }
    case "lobbyLeave":
      leaveLobby(c);
      return;
    case "lobbyInvite": {
      const lobby = c.lobby;
      if (!lobby) return void fail(c, "Make a lobby first.");
      if (!areFriends(me, m.userId)) return void fail(c, "You can only invite friends.");
      const them = online.get(m.userId);
      if (!them) return void fail(c, "They're offline.");
      if (lobby.invited.size > 20) return void fail(c, "Too many invites out.");
      lobby.invited.add(m.userId);
      them.send({ t: "invite", lobbyId: lobby.id, from: profileOf(me)!, mode: lobby.mode });
      return;
    }
    case "inviteAnswer": {
      const lobby = lobbies.get(m.lobbyId);
      if (!lobby || !lobby.invited.has(me)) return void fail(c, "That invite has expired.");
      if (!m.accept) {
        lobby.invited.delete(me);
        return;
      }
      joinLobby(c, lobby);
      return;
    }
    case "lobbyMode": {
      const lobby = c.lobby;
      if (!lobby || lobby.hostId !== me || lobby.phase !== "lobby") return;
      lobby.mode = m.mode;
      for (const mem of lobby.members.keys()) if (mem !== lobby.hostId) lobby.members.get(mem)!.ready = false;
      sendLobby(lobby);
      return;
    }
    case "lobbyReady": {
      const lobby = c.lobby;
      if (!lobby || lobby.phase !== "lobby") return;
      lobby.members.get(me)!.ready = m.ready || lobby.hostId === me;
      sendLobby(lobby);
      return;
    }
    case "lobbyKick": {
      const lobby = c.lobby;
      if (!lobby || lobby.hostId !== me || m.userId === me || !lobby.members.has(m.userId)) return;
      const them = online.get(m.userId);
      if (them) leaveLobby(them);
      else lobby.members.delete(m.userId);
      sendLobby(lobby);
      return;
    }
    case "lobbyStart": {
      const lobby = c.lobby;
      if (!lobby || lobby.hostId !== me || lobby.phase !== "lobby") return;
      if ([...lobby.members.values()].some((x) => !x.ready)) return void fail(c, "Everyone has to be ready.");
      const conns = [...lobby.members.keys()].map((id) => online.get(id)).filter((x): x is Conn => !!x);
      if (conns.length !== lobby.members.size) return void fail(c, "Someone in the lobby is offline.");
      lobby.phase = "loading";
      const match = new Match(lobby, conns, () => {
        // Over: back to the lobby (its code and members kept), everyone not ready.
        lobby.phase = "lobby";
        lobby.match = null;
        for (const conn of conns) {
          conn.match = null;
          if (lobby.members.has(conn.user!.id)) lobby.members.get(conn.user!.id)!.ready = conn.user!.id === lobby.hostId;
        }
        if (lobby.members.size) sendLobby(lobby);
        for (const conn of conns) broadcastPresence(conn.user!.id);
      });
      lobby.match = match;
      for (const conn of conns) {
        conn.match = match;
        broadcastPresence(conn.user!.id);
      }
      match.start();
      return;
    }
    default:
      // (A match's message with no match: ignored.)
      return;
  }
}

function onClose(c: Conn) {
  const me = c.user?.id;
  if (!me || online.get(me) !== c) return;
  online.delete(me);
  c.match?.leave(me);
  if (c.lobby) leaveLobby(c);
  broadcastPresence(me);
}

/** The socket server, on the HTTP server's upgrades to /api/ws from the game's own origins. */
export function attachRealtime(server: Server, allowedOrigins: string[], production: boolean, isHttps: (req: IncomingMessage) => boolean) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_CLIENT_MESSAGE, perMessageDeflate: false });
  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const origin = req.headers.origin ?? "";
    if (url.pathname !== "/api/ws" || !allowedOrigins.includes(origin) || (production && !isHttps(req))) {
      socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
  });
  wss.on("connection", (ws: WebSocket) => {
    const c = new Conn(ws);
    const authTimer = setTimeout(() => {
      if (!c.user) ws.close(4001, "Sign in.");
    }, AUTH_SECONDS * 1000);
    ws.on("message", (data, isBinary) => {
      if (isBinary || !c.take()) {
        if (++c.strikes > STRIKES) ws.close(4008, "Too many messages.");
        return;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(String(data));
      } catch {
        if (++c.strikes > STRIKES) ws.close(4002, "Bad messages.");
        return;
      }
      const m = validateClientMessage(parsed);
      if (!m) {
        if (++c.strikes > STRIKES) ws.close(4002, "Bad messages.");
        return;
      }
      if (!c.user) {
        if (m.t !== "auth") return void ws.close(4001, "Sign in first.");
        const auth = userForToken(`Bearer ${m.token}`);
        if (!auth) return void ws.close(4003, "Please log in again.");
        clearTimeout(authTimer);
        c.user = auth.user;
        // One socket per account: the old one goes.
        const old = online.get(auth.user.id);
        if (old && old !== c) {
          old.ws.close(4004, "Signed in elsewhere.");
          onClose(old);
        }
        online.set(auth.user.id, c);
        c.send({ t: "authed", me: publicProfile(auth.user, "online") });
        broadcastPresence(auth.user.id);
        return;
      }
      try {
        onMessage(c, m);
      } catch (err) {
        console.error("realtime message failed:", err);
      }
    });
    ws.on("close", () => {
      clearTimeout(authTimer);
      onClose(c);
    });
    ws.on("error", () => ws.close());
  });
  // Dead sockets: pinged every 30 s, closed if they don't answer.
  const alive = new WeakMap<WebSocket, boolean>();
  wss.on("connection", (ws) => {
    alive.set(ws, true);
    ws.on("pong", () => alive.set(ws, true));
  });
  setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.get(ws)) {
        ws.terminate();
        continue;
      }
      alive.set(ws, false);
      ws.ping();
    }
  }, 30_000).unref();
}

/** Who's on right now (for the matches: a player's live socket). */
export function connOf(userId: string): Conn | undefined {
  return online.get(userId);
}
