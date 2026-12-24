// src/services/backend/HttpBackend.ts
// Accounts and cloud saves through a server implementing shared/api.ts —
// the reference one is server/ (npm run server). The session token is kept
// in this browser so players stay logged in between visits.
//
// Offline: the signed-in account and its latest save are kept on this device too (OFFLINE_KEY). With the server out of reach, a
// returning player plays on from that copy, saves going to it — and the next time the server answers, the newer of the two wins
// (the device's is uploaded). Nothing but his own name, id and save is kept.

import { API_ROUTES, type ApiError, type AuthResponse, type ExportResponse, type OkResponse, type MeResponse, type SaveResponse, type SaveWriteResponse } from "../../../shared/api";
import { migrateSave, type SaveGame } from "../../../shared/save";
import { BackendError, ServerUnreachableError, type GameBackend, type PublicUser } from "./GameBackend";
import { browserTokenStore, type TokenStore } from "./tokenStore";

/**
 * Only HTTPS servers (as the App Store's App Transport Security requires),
 * except the same-origin path (/api, proxied in development) and a server
 * on this machine.
 */
function assertSecureUrl(baseUrl: string) {
  if (baseUrl.startsWith("/")) return;
  const url = new URL(baseUrl);
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
  if (url.protocol !== "https:" && !local) throw new Error(`The game server must use HTTPS (got ${baseUrl}).`);
}

/** The device's copy of the signed-in account and its save, and whether the save holds progress the server hasn't got yet. */
const OFFLINE_KEY = "zaza.offline";
interface OfflineCopy {
  user: PublicUser;
  save: SaveGame | null;
  pending: boolean;
}

function readCopy(): OfflineCopy | null {
  try {
    const raw = localStorage.getItem(OFFLINE_KEY);
    return raw ? (JSON.parse(raw) as OfflineCopy) : null;
  } catch {
    return null;
  }
}

function writeCopy(copy: OfflineCopy | null) {
  try {
    if (copy) localStorage.setItem(OFFLINE_KEY, JSON.stringify(copy));
    else localStorage.removeItem(OFFLINE_KEY);
  } catch {
    // (Storage full or blocked: no offline copy — online play's unaffected.)
  }
}

export class HttpBackend implements GameBackend {
  readonly kind = "online" as const;
  private token: string | null;
  /** Playing from the device's copy (the server out of reach). */
  offline = false;
  /** Who's signed in (for the device's copy). */
  private user: PublicUser | null = null;
  readonly multiplayer: { token(): string | null; apiBase: string };

  constructor(
    private baseUrl: string,
    private tokens: TokenStore = browserTokenStore,
  ) {
    assertSecureUrl(baseUrl);
    this.token = tokens.get();
    this.multiplayer = { token: () => this.token, apiBase: baseUrl };
  }

  /**
   * The user of the stored session. A rejected session (401) is forgotten;
   * an unreachable server throws ServerUnreachableError and keeps the
   * session, so a server hiccup never logs the player out.
   */
  async restoreSession(): Promise<PublicUser | null> {
    if (!this.token) return null;
    try {
      const user = (await this.request<MeResponse>("GET", API_ROUTES.me)).user;
      this.signedIn(user);
      this.offline = false;
      return user;
    } catch (err) {
      if (err instanceof ServerUnreachableError) {
        // (Out of reach: on with the device's copy of this account, if there is one.)
        const copy = readCopy();
        if (!copy) throw err;
        this.user = copy.user;
        this.offline = true;
        return copy.user;
      }
      return null; // request() already cleared a rejected token
    }
  }

  /** Signed in as `user`: the device's copy is his (another account's, if it had nothing waiting to go up, is dropped). */
  private signedIn(user: PublicUser) {
    this.user = user;
    const copy = readCopy();
    if (!copy || copy.user.id !== user.id) {
      if (!copy?.pending) writeCopy({ user, save: null, pending: false });
    } else writeCopy({ ...copy, user });
  }

  async signUp(username: string, password: string): Promise<PublicUser> {
    const res = await this.request<AuthResponse>("POST", API_ROUTES.signUp, { username, password });
    this.setToken(res.token);
    this.signedIn(res.user);
    this.offline = false;
    return res.user;
  }

  async logIn(username: string, password: string): Promise<PublicUser> {
    const res = await this.request<AuthResponse>("POST", API_ROUTES.logIn, { username, password });
    this.setToken(res.token);
    this.signedIn(res.user);
    this.offline = false;
    return res.user;
  }

  async logOut(): Promise<void> {
    try {
      if (!this.offline) await this.request("POST", API_ROUTES.logOut);
    } finally {
      this.setToken(null);
      // (The device's copy goes with him — unless it holds progress the server hasn't got: that waits for his next sign-in.)
      if (!readCopy()?.pending) writeCopy(null);
      this.user = null;
      this.offline = false;
    }
  }

  async loadSave(): Promise<SaveGame | null> {
    const copy = readCopy();
    const mine = copy && this.user && copy.user.id === this.user.id ? copy : null;
    let res: SaveResponse;
    try {
      res = await this.request<SaveResponse>("GET", API_ROUTES.save);
    } catch (err) {
      if (err instanceof ServerUnreachableError && mine) {
        this.offline = true;
        return mine.save ? migrateSave(mine.save) : null;
      }
      throw err;
    }
    this.offline = false;
    const server = res.save ? migrateSave(res.save) : null;
    // Progress made offline, newer than the server's: up it goes (the newer wins).
    if (mine?.pending && mine.save && (!server || Date.parse(mine.save.savedAt) > Date.parse(server.savedAt))) {
      const local = migrateSave(mine.save);
      if (local) {
        await this.writeSave(local).catch(() => {});
        return local;
      }
    }
    if (this.user) writeCopy({ user: this.user, save: server, pending: false });
    return server;
  }

  async writeSave(save: SaveGame, options: { keepalive?: boolean } = {}): Promise<void> {
    try {
      await this.request<SaveWriteResponse>("PUT", API_ROUTES.save, { save }, options.keepalive);
      this.offline = false;
      if (this.user) writeCopy({ user: this.user, save, pending: false });
    } catch (err) {
      // Out of reach: kept on this device, to go up when the server answers again (see loadSave).
      if (!(err instanceof ServerUnreachableError) || !this.user) throw err;
      this.offline = true;
      writeCopy({ user: this.user, save, pending: true });
    }
  }

  async exportData(): Promise<ExportResponse> {
    return this.request<ExportResponse>("GET", API_ROUTES.exportData);
  }

  async deleteAccount(password: string): Promise<void> {
    await this.request<OkResponse>("POST", API_ROUTES.deleteAccount, { password });
    this.setToken(null);
    writeCopy(null);
    this.user = null;
  }

  private setToken(token: string | null) {
    this.token = token;
    this.tokens.set(token);
  }

  private async request<T>(method: string, route: string, body?: unknown, keepalive = false): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${route}`, {
        method,
        credentials: "omit", // the Bearer token is the only credential — no cookies
        cache: "no-store",
        keepalive,
        headers: {
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
          ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new ServerUnreachableError();
    }
    // A proxy/gateway answering for a server that's down or restarting.
    if (res.status === 502 || res.status === 503 || res.status === 504) throw new ServerUnreachableError();
    const data = (await res.json().catch(() => ({}))) as T | ApiError;
    if (res.status === 401) this.setToken(null);
    if (!res.ok) throw new BackendError((data as ApiError).error ?? `Server error (${res.status}).`);
    return data as T;
  }
}
