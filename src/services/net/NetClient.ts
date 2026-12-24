// src/services/net/NetClient.ts
// Multiplayer's connection to the server (shared/net.ts): the friends hub's REST calls (friends, search, profile, leaderboards) and the
// one realtime socket — signed in with the session token as its first message (never in the URL), back again on its own if it drops.
// One NetClient for the whole app (getNetClient), so the friends hub, an invite toast and a match all hear the same socket.

import { NET_ROUTES, type ClientMessage, type FriendsResponse, type LeaderboardResponse, type MatchMode, type ProfileResponse, type PublicProfile, type ServerMessage } from "../../../shared/net";
import type { GameBackend } from "../backend";

type Handler = (m: ServerMessage) => void;
/** Back again after a drop: soon at first, then less often. */
const RECONNECT_MS = [500, 1500, 4000, 8000];

export class NetClient {
  private ws: WebSocket | null = null;
  private handlers = new Set<Handler>();
  private stopped = true;
  private attempt = 0;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private queue: ClientMessage[] = [];
  me: PublicProfile | null = null;
  status: "offline" | "connecting" | "online" = "offline";
  private statusHandlers = new Set<(s: NetClient["status"]) => void>();
  private apiBase: string;
  private token: () => string | null;

  constructor(apiBase: string, token: () => string | null) {
    this.apiBase = apiBase;
    this.token = token;
  }

  // ---------- The socket ----------

  connect() {
    this.stopped = false;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;
    const token = this.token();
    if (!token) return;
    this.setStatus("connecting");
    const ws = new WebSocket(socketUrl(this.apiBase));
    this.ws = ws;
    ws.onopen = () => ws.send(JSON.stringify({ t: "auth", token } satisfies ClientMessage));
    ws.onmessage = (e) => {
      let m: ServerMessage;
      try {
        m = JSON.parse(String(e.data)) as ServerMessage;
      } catch {
        return;
      }
      if (m.t === "authed") {
        this.me = m.me;
        this.attempt = 0;
        this.setStatus("online");
        for (const q of this.queue.splice(0)) this.send(q);
      }
      for (const h of this.handlers) h(m);
    };
    ws.onclose = (e) => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.setStatus("offline");
      // (Signed out, or signed in elsewhere: no coming back by itself.)
      if (this.stopped || e.code === 4003 || e.code === 4004) return;
      const wait = RECONNECT_MS[Math.min(this.attempt++, RECONNECT_MS.length - 1)];
      this.retry = setTimeout(() => this.connect(), wait);
    };
  }

  close() {
    this.stopped = true;
    if (this.retry) clearTimeout(this.retry);
    this.ws?.close();
    this.ws = null;
    this.setStatus("offline");
  }

  /** Sends now (or, signing in still, as soon as it's in — except the frequent ones, which would only be stale). */
  send(m: ClientMessage) {
    if (this.ws?.readyState === WebSocket.OPEN && this.status === "online") this.ws.send(JSON.stringify(m));
    else if (m.t !== "pose" && m.t !== "foes" && m.t !== "fx" && this.queue.length < 50) this.queue.push(m);
  }

  on(handler: Handler): () => void {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  onStatus(handler: (s: NetClient["status"]) => void): () => void {
    this.statusHandlers.add(handler);
    return () => this.statusHandlers.delete(handler);
  }

  private setStatus(s: NetClient["status"]) {
    if (s === this.status) return;
    this.status = s;
    for (const h of this.statusHandlers) h(s);
  }

  // ---------- Friends, profile, leaderboards ----------

  friends(): Promise<FriendsResponse> {
    return this.rest("GET", NET_ROUTES.friends);
  }

  search(q: string): Promise<{ results: PublicProfile[] }> {
    return this.rest("GET", `${NET_ROUTES.search}?q=${encodeURIComponent(q)}`);
  }

  request(userId: string): Promise<unknown> {
    return this.rest("POST", NET_ROUTES.request, { userId });
  }

  respond(userId: string, accept: boolean): Promise<unknown> {
    return this.rest("POST", NET_ROUTES.respond, { userId, accept });
  }

  remove(userId: string): Promise<unknown> {
    return this.rest("POST", NET_ROUTES.remove, { userId });
  }

  profile(): Promise<ProfileResponse> {
    return this.rest("GET", NET_ROUTES.profile);
  }

  leaderboard(mode: MatchMode, scope: "global" | "friends"): Promise<LeaderboardResponse> {
    return this.rest("GET", `${NET_ROUTES.leaderboard}?mode=${mode}&scope=${scope}`);
  }

  private async rest<T>(method: "GET" | "POST", route: string, body?: unknown): Promise<T> {
    const token = this.token();
    const res = await fetch(`${this.apiBase}${route}`, {
      method,
      credentials: "omit",
      cache: "no-store",
      headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) throw new Error(data.error ?? `Server error (${res.status}).`);
    return data;
  }
}

/** The socket's address: the API's own host, ws:// beside http:// and wss:// beside https://. */
function socketUrl(apiBase: string): string {
  if (apiBase.startsWith("/")) return `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${apiBase}${NET_ROUTES.socket}`;
  const u = new URL(apiBase);
  return `${u.protocol === "https:" ? "wss" : "ws"}://${u.host}${u.pathname.replace(/\/$/, "")}${NET_ROUTES.socket}`;
}

let client: NetClient | null = null;

/** The app's one NetClient (null: this build has no server — accounts on the device). */
export function getNetClient(backend: GameBackend): NetClient | null {
  if (!backend.multiplayer) return null;
  client ??= new NetClient(backend.multiplayer.apiBase, backend.multiplayer.token);
  return client;
}
