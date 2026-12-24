// server/match.ts
// A Multiplayer match, refereed by the server (shared/net.ts). One player's game — the host's — simulates the foes (their moves, their
// blows); everyone's game plays its own player. What matters is decided here:
//  - the run's economy: shared/zombies' ZombiesEconomy runs here, with the server's own dice (crypto) — gold only for kills and hits
//    the server has seen, the box's luck, tiers, the Cauldron;
//  - health: every player's is kept here, and his game shows what the server says. A foe's blow (reported by the host) costs what his
//    defence lets through (a guard he's holding up eats into a shield the server counts too); it rises only for a healing strain he
//    really picked up (the server counts them) or the revive at a round's end;
//  - pick-ups: the first who asks (and is close enough, and hasn't five of it) gets it — nobody else;
//  - blows: a non-host's blow on a foe is checked (how hard, how often) before it reaches the host; kills are credited only to players
//    the server saw land a blow on that foe (or the host, at a sane rate);
//  - the end: a win only once the mode's last round has really been reached and its boss fell; what it pays (XP into the player's own
//    character, a win's gold into his save, achievements) is counted from the server's own tallies — never from what a game says.

import { randomInt } from "node:crypto";
import { ZombiesEconomy, cauldronCostFor, ZOMBIES_COMPLETION_BONUS, ZOMBIES_XP_PER_KILL, ZOMBIES_XP_PER_ROUND, REVIVE_HEALTH, STRAIN_CARRY_MAX } from "../shared/zombies.ts";
import { MODE_INFO, type PlayerPose, type ClientMessage, type MatchMode, type MatchPlayer, type MatchResult, type ServerMessage } from "../shared/net.ts";
import { matchAchievements } from "../shared/achievements.ts";
import { addCharacterXp } from "../shared/progression.ts";
import type { Conn, Lobby } from "./realtime.ts";
import { readProfile, readSave, writeProfile, writeSave } from "./store.ts";
import { levelOf, staleLeaderboard } from "./social.ts";

/** A blow no weapon at any tier lands harder than this (×2 for slack); and how many a player may land in a burst / a second. */
const MAX_HIT = 6000;
const HIT_BURST = 30;
const HIT_REFILL = 12;
/** The host's own kills: at most this many a second (a burst of a finisher's ring is fine). */
const HOST_KILLS_PER_SECOND = 12;
/** How close a player must be to a drop to pick it up (m). */
const PICKUP_REACH = 4;
/** The economy's state goes out at most this often (s) — its events go at once. */
const ECONOMY_EVERY = 0.2;
/** A player's health: his level's, as the game counts it (see Progression). */
const healthAt = (level: number) => Math.round((15 + ((Math.min(100, level) - 1) * 95) / 99) * 9.6);
const defenseAt = (level: number) => Math.round(12 + ((Math.min(100, level) - 1) * 58) / 99);
const mitigate = (raw: number, defense: number) => (raw * 100) / (100 + defense);
/** A guard's shield (the armour bar), its level's as the game counts it (×1.5 for slack), and how fast it comes back (a share a second). */
const shieldAt = (level: number) => 1.5 * (40 + level * 6);
const SHIELD_REGEN = 0.12;
/** What each healing strain gives back (a share of his health; regen over its seconds counted at once). Others are boosts — his game's. */
const STRAIN_HEAL: Record<string, number> = { ogKush: 0.35, weddingCake: 1 };

interface Player {
  id: string;
  conn: Conn;
  username: string;
  level: number;
  maxHp: number;
  hp: number;
  shield: number;
  lastHitAt: number;
  down: boolean;
  loaded: boolean;
  pose: PlayerPose | null;
  strains: Record<string, number>;
  hitTokens: number;
  hitAt: number;
  /** Foes he's landed a blow on (id → when). */
  struck: Map<string, number>;
  left: boolean;
}

export class Match {
  private players = new Map<string, Player>();
  private econ: ZombiesEconomy;
  private hostId: string;
  private mode: MatchMode;
  private round = 0;
  private bossesDefeated = 0;
  private bossFoes = new Set<string>();
  private dead = new Set<string>();
  private drops = new Map<string, { strain: string; x: number; z: number }>();
  private startedAt = Date.now();
  private over = false;
  private econTimer: NodeJS.Timeout | null = null;
  private econDirty = true;
  private lastTick = Date.now();
  private hostKills: number[] = [];
  private bossDownThisRound = false;

  private lobby: Lobby;
  private onEnd: () => void;

  constructor(lobby: Lobby, conns: Conn[], onEnd: () => void) {
    this.lobby = lobby;
    this.onEnd = onEnd;
    this.hostId = lobby.hostId;
    this.mode = lobby.mode;
    for (const c of conns) {
      const id = c.user!.id;
      const level = levelOf(id);
      const maxHp = healthAt(level);
      this.players.set(id, {
        id,
        conn: c,
        username: c.user!.username,
        level,
        maxHp,
        hp: maxHp,
        shield: shieldAt(level),
        lastHitAt: 0,
        down: false,
        loaded: false,
        pose: null,
        strains: {},
        hitTokens: HIT_BURST,
        hitAt: Date.now(),
        struck: new Map(),
        left: false,
      });
    }
    this.econ = new ZombiesEconomy(
      [...this.players.values()].map((p) => ({ id: p.id, name: p.username, level: p.level })),
      () => randomInt(0, 2 ** 31) / 2 ** 31,
      cauldronCostFor(this.mode),
    );
  }

  /** The messages a match takes (the rest are the lobby's). */
  handles(t: ClientMessage["t"]): boolean {
    return MATCH_MESSAGES.has(t);
  }

  start() {
    this.lobby.phase = "loading";
    const players = this.matchPlayers();
    const seed = randomInt(0, 2 ** 31);
    for (const p of this.players.values()) {
      p.conn.send({ t: "matchStart", lobby: this.lobby.state(), hostId: this.hostId, you: p.id, mode: this.mode, players, seed });
    }
    // The economy and the shields tick.
    this.econTimer = setInterval(() => this.tick(), ECONOMY_EVERY * 1000);
  }

  private matchPlayers(): MatchPlayer[] {
    return [...this.players.values()]
      .filter((p) => !p.left)
      .map((p) => ({ id: p.id, username: p.username, level: p.level, hp: Math.round(p.hp), maxHp: p.maxHp, down: p.down, strains: { ...p.strains } }));
  }

  private broadcast(m: ServerMessage, except?: string) {
    const text = JSON.stringify(m);
    for (const p of this.players.values()) if (!p.left && p.id !== except && p.conn.ws.readyState === p.conn.ws.OPEN) p.conn.ws.send(text);
  }

  private toHost(m: ServerMessage) {
    this.players.get(this.hostId)?.conn.send(m);
  }

  private tick() {
    const now = Date.now();
    const dt = (now - this.lastTick) / 1000;
    this.lastTick = now;
    this.econ.update(dt);
    const events = this.econ.drain();
    for (const p of this.players.values()) {
      if (now - p.lastHitAt > 2000) p.shield = Math.min(shieldAt(p.level), p.shield + shieldAt(p.level) * SHIELD_REGEN * dt);
    }
    if (events.length || this.econDirty || this.econ.state.box.phase !== "idle") {
      this.econDirty = false;
      this.broadcast({ t: "economy", state: this.econ.state, sink: this.econ.boxSink(), events });
    }
  }

  onMessage(from: string, m: ClientMessage) {
    const p = this.players.get(from);
    if (!p || p.left || this.over) return;
    const host = from === this.hostId;
    switch (m.t) {
      case "loaded": {
        p.loaded = true;
        if ([...this.players.values()].every((x) => x.loaded || x.left)) {
          this.lobby.phase = "playing";
          this.broadcast({ t: "allLoaded" });
          this.broadcast({ t: "players", players: this.matchPlayers() });
        }
        return;
      }
      case "pose":
        p.pose = m.p;
        this.broadcast({ t: "pose", from, p: m.p }, from);
        return;
      case "fx":
        this.broadcast({ t: "fx", from, e: m.e }, from);
        return;
      case "hit": {
        if (p.down || this.dead.has(m.foe)) return;
        const now = Date.now();
        p.hitTokens = Math.min(HIT_BURST, p.hitTokens + ((now - p.hitAt) / 1000) * HIT_REFILL);
        p.hitAt = now;
        if (p.hitTokens < 1) return;
        p.hitTokens--;
        const damage = Math.min(MAX_HIT, m.damage);
        p.struck.set(m.foe, now);
        this.econ.hit(from, damage, this.bossFoes.has(m.foe));
        this.econDirty = true;
        if (!host) this.toHost({ t: "applyHit", foe: m.foe, damage, by: from, weapon: m.weapon });
        return;
      }
      case "pickup": {
        const d = this.drops.get(m.drop);
        if (!d || p.down || !p.pose) return;
        if (Math.hypot(p.pose.x - d.x, p.pose.z - d.z) > PICKUP_REACH) return;
        if ((p.strains[d.strain] ?? 0) >= STRAIN_CARRY_MAX) return;
        this.drops.delete(m.drop);
        p.strains[d.strain] = (p.strains[d.strain] ?? 0) + 1;
        this.broadcast({ t: "dropTaken", id: m.drop, by: from });
        this.broadcast({ t: "players", players: this.matchPlayers() });
        return;
      }
      case "useStrain": {
        if ((p.strains[m.strain] ?? 0) <= 0 || p.down) return;
        p.strains[m.strain]--;
        p.hp = Math.min(p.maxHp, p.hp + p.maxHp * (STRAIN_HEAL[m.strain] ?? 0));
        this.broadcast({ t: "players", players: this.matchPlayers() });
        return;
      }
      case "buyLeaf":
        // (Carried as a pickup is, and no more of one than a pickup may bring.)
        if ((p.strains[m.strain] ?? 0) >= STRAIN_CARRY_MAX || !this.econ.buyLeaf(from, m.strain)) {
          this.econDirty = true;
          return;
        }
        p.strains[m.strain] = (p.strains[m.strain] ?? 0) + 1;
        this.econDirty = true;
        this.broadcast({ t: "players", players: this.matchPlayers() });
        return;
      case "box":
        if (m.action === "spin") this.econ.spinBox(from);
        else if (m.action === "take") this.econ.takeBox(from, m.holding);
        else this.econ.shareBox(from);
        this.econDirty = true;
        return;
      case "upgrade":
        this.econ.upgrade(from, m.weapon);
        this.econDirty = true;
        return;
      case "magic":
        if (m.action === "choose" && m.element) this.econ.chooseMagic(from, m.element);
        else if (m.action === "upgrade") this.econ.upgradeMagic(from);
        this.econDirty = true;
        return;
      case "matchLeave":
        this.leave(from);
        return;
      default:
        break;
    }
    if (!host) return; // (the rest is the host's alone)
    switch (m.t) {
      case "foes":
        for (const f of m.f) if (f.boss) this.bossFoes.add(f.id);
        this.broadcast({ t: "foes", f: m.f, removed: m.removed }, from);
        return;
      case "foeDied": {
        if (this.dead.has(m.foe)) return;
        this.dead.add(m.foe);
        const now = Date.now();
        let by = m.by && this.players.has(m.by) ? m.by : null;
        // Credited only to a player the server saw strike it lately — or the host, at a sane rate.
        if (by && by !== this.hostId && !(now - (this.players.get(by)!.struck.get(m.foe) ?? 0) < 8000)) by = null;
        if (by === this.hostId) {
          this.hostKills = this.hostKills.filter((t) => now - t < 1000);
          if (this.hostKills.length >= HOST_KILLS_PER_SECOND) by = null;
          else this.hostKills.push(now);
        }
        if (by) this.econ.kill(by, m.kind, m.weapon ?? "fists");
        if (this.bossFoes.has(m.foe)) {
          this.bossesDefeated++;
          this.bossDownThisRound = true;
        }
        this.econDirty = true;
        this.broadcast({ t: "foeDied", foe: m.foe, by, kind: m.kind, x: m.x, z: m.z }, from);
        return;
      }
      case "foeHitPlayer": {
        const v = this.players.get(m.player);
        if (!v || v.down || v.left) return;
        this.damage(v, m.damage);
        return;
      }
      case "drop":
        if (this.drops.size > 60) this.drops.delete(this.drops.keys().next().value!);
        this.drops.set(m.id, { strain: m.strain, x: m.x, z: m.z });
        this.broadcast({ t: "drop", id: m.id, strain: m.strain, x: m.x, z: m.z }, from);
        return;
      case "round":
        if (m.round !== this.round) this.bossDownThisRound = false;
        this.round = Math.max(this.round, m.round);
        this.econ.setRound(this.round);
        this.broadcast({ t: "round", round: m.round, phase: m.phase, countdown: m.countdown, left: m.left, boss: m.boss }, from);
        return;
      case "roundWon": {
        // Everyone who fell is back, at REVIVE_HEALTH.
        const back = this.econ.reviveAll();
        for (const id of back) {
          const r = this.players.get(id);
          if (!r) continue;
          r.down = false;
          r.hp = r.maxHp * REVIVE_HEALTH;
        }
        if (back.length) this.broadcast({ t: "revived", players: back });
        this.broadcast({ t: "players", players: this.matchPlayers() });
        this.econDirty = true;
        return;
      }
      case "matchWon": {
        const final = MODE_INFO[this.mode].finalRound;
        if (final !== null && this.round >= final && this.bossDownThisRound) this.finish(true);
        return;
      }
      default:
        return;
    }
  }

  /** A foe's blow on `v`: at least what his defence lets through (a raised guard eats into his shield first). */
  private damage(v: Player, raw: number) {
    let through = mitigate(Math.min(raw, 50_000), defenseAt(v.level));
    const guarding = !!v.pose && v.pose.anim.startsWith("swordBlock");
    if (guarding && v.shield > 0) {
      const taken = Math.min(v.shield, through);
      v.shield -= taken;
      through -= taken;
    }
    v.lastHitAt = Date.now();
    // (A little slack: the game's own sums round, and a holy circle softens blows.)
    v.hp = Math.max(0, v.hp - through * 0.6);
    if (v.hp <= 0) this.down(v);
    else v.conn.send({ t: "players", players: this.matchPlayers() });
  }

  private down(p: Player) {
    if (p.down) return;
    p.down = true;
    p.hp = 0;
    this.econ.down(p.id);
    this.econDirty = true;
    this.broadcast({ t: "players", players: this.matchPlayers() });
    if ([...this.players.values()].filter((x) => !x.left).every((x) => x.down)) this.finish(false);
  }

  /** A player gone (left, or his socket closed). The host gone ends it for everyone. */
  leave(id: string) {
    const p = this.players.get(id);
    if (!p || p.left || this.over) return;
    p.left = true;
    this.pay(p, false, true);
    this.econ.removePlayer(id);
    this.broadcast({ t: "playerLeft", id, username: p.username });
    if (id === this.hostId) {
      this.broadcast({ t: "hostLeft" });
      this.finish(false);
      return;
    }
    if ([...this.players.values()].every((x) => x.left || x.down)) this.finish(false);
  }

  private finish(won: boolean) {
    if (this.over) return;
    this.over = true;
    if (this.econTimer) clearInterval(this.econTimer);
    for (const p of this.players.values()) {
      if (p.left) continue;
      const result = this.pay(p, won, false);
      p.conn.send({ t: "matchOver", result });
    }
    staleLeaderboard();
    this.onEnd();
  }

  private paid = new Set<string>();

  /** What the match pays him — counted from the server's own tallies — into his save and his profile. */
  private pay(p: Player, won: boolean, quit: boolean): MatchResult {
    const me = this.econ.player(p.id);
    const stats = me?.stats;
    const seconds = Math.round((Date.now() - this.startedAt) / 1000);
    const info = MODE_INFO[this.mode];
    let xp = (stats?.kills ?? 0) * ZOMBIES_XP_PER_KILL + Math.max(0, this.round - 1) * ZOMBIES_XP_PER_ROUND;
    let gold = 0;
    if (won) {
      xp = (xp + info.reward.xp) * ZOMBIES_COMPLETION_BONUS;
      gold = info.reward.gold;
    }
    if (quit) xp *= 0.5; // (left mid-way: half of it)
    xp = Math.round(xp);
    let achievements: string[] = [];
    if (!this.paid.has(p.id)) {
      this.paid.add(p.id);
      const save = readSave(p.id);
      if (save) {
        const next = addCharacterXp(save.progression.level, save.progression.xp, xp);
        save.progression.level = next.level;
        save.progression.xp = next.xp;
        save.player.gold = Math.max(0, (save.player.gold ?? 0) + gold);
        save.savedAt = new Date().toISOString();
        writeSave(p.id, save);
      }
      const profile = readProfile(p.id);
      const t = profile.stats;
      t.matches++;
      if (won) {
        t.wins++;
        t.winsBy = { ...t.winsBy, [this.mode]: (t.winsBy?.[this.mode] ?? 0) + 1 };
      }
      t.kills += stats?.kills ?? 0;
      t.downs += stats?.downs ?? 0;
      t.boxSpins += stats?.boxSpins ?? 0;
      t.upgrades += stats?.upgrades ?? 0;
      t.bestRound[this.mode] = Math.max(t.bestRound[this.mode] ?? 0, this.round);
      achievements = matchAchievements(profile.achievements, {
        mode: this.mode,
        won,
        round: this.round,
        players: this.players.size,
        downs: stats?.downs ?? 0,
        topTier: Math.max(0, ...(me?.arsenal.map((a) => a.tier) ?? [0])),
        cauldronFull: this.econ.state.cauldron.phase === "full",
        totals: t,
      });
      const now = new Date().toISOString();
      for (const id of achievements) profile.achievements[id] = now;
      writeProfile(p.id, profile);
    }
    return { mode: this.mode, won, round: this.round, seconds, bossesDefeated: this.bossesDefeated, xp, gold, achievements, final: this.econ.state };
  }
}

const MATCH_MESSAGES = new Set<ClientMessage["t"]>([
  "loaded",
  "pose",
  "fx",
  "hit",
  "pickup",
  "useStrain",
  "buyLeaf",
  "box",
  "upgrade",
  "magic",
  "spectate",
  "matchLeave",
  "foes",
  "foeDied",
  "foeHitPlayer",
  "drop",
  "round",
  "roundWon",
  "matchWon",
]);
