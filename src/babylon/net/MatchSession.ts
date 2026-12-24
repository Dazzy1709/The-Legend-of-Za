// src/babylon/net/MatchSession.ts
// A Multiplayer match in this game (shared/net.ts has the contract; server/match.ts the referee). Everyone's game plays its own
// player and sends where he is (~15 times a second) and the blows he lands; one game — the host's — runs the foes, the rounds and the
// drops (as a solo run would) and tells the others; the others show the host's foes as puppets (Enemy.puppet). The server decides the
// rest: the economy (NetAuthority — ZombiesRun asks it), every player's health, who picks up what, who's down, and what it all pays.
//
// What this does each frame: sends this player's pose; shows the others (RemotePlayers); on the host, sends its foes, rounds, drops and
// the blows they land; follows what the server says about health, downs and revives — and, while he's down, lets him watch a teammate
// or fly a free camera round the arena (never outside it).

import { Vector3, KeyboardEventTypes, type ArcRotateCamera, type Scene } from "@babylonjs/core";
import type { ClientMessage, FxEvent, MatchPlayer, MatchResult, PlayerPose, ServerMessage } from "../../../shared/net";
import { BOX_WAIT_SECONDS, type ZElement, type ZWeapon, type ZombiesEvent, type ZombiesState } from "../../../shared/zombies";
import type { RunAuthority } from "../survival/ZombiesRun";
import type { EnemyManager, NetTarget } from "../combat/EnemyManager";
import type { PlayerController } from "../player/PlayerController";
import type { EventBridge } from "../core/EventBridge";
import { RemotePlayers } from "./RemotePlayers";
import { BATTLE_AREA } from "../../content/world/geography";

/** How the game reaches the server (NetClient). */
export interface NetLink {
  send(m: ClientMessage): void;
  on(handler: (m: ServerMessage) => void): () => void;
}

/** What the engine told us at the match's start. */
export interface MatchStart {
  you: string;
  hostId: string;
  mode: string;
  players: MatchPlayer[];
}

const POSE_EVERY = 1 / 15;
const FOES_EVERY = 1 / 10;
/** The free camera's pace (m/s) and its reach from the arena's middle. */
const FREE_SPEED = 14;

// =====================================================================
// The economy, as the server tells it
// =====================================================================

export class NetAuthority implements RunAuthority {
  readonly localId: string;
  private st: ZombiesState;
  private sink = 0;
  private events: ZombiesEvent[] = [];
  private link: NetLink;

  constructor(link: NetLink, localId: string, players: MatchPlayer[]) {
    this.link = link;
    this.localId = localId;
    // (Till the server's first word: everyone at nothing, with a low-tier sword.)
    this.st = {
      round: 0,
      players: players.map((p) => ({
        id: p.id,
        name: p.username,
        level: p.level,
        gold: 0,
        arsenal: [{ kind: "broadsword", tier: 0, kills: 0 }],
        magic: null,
        magicLevel: 0,
        down: false,
        stats: { kills: 0, hits: 0, damage: 0, bossDamage: 0, goldEarned: 0, goldSpent: 0, boxSpins: 0, upgrades: 0, downs: 0, killsBy: {} },
      })),
      cauldron: { phase: "empty", souls: 0, needed: 45 },
      box: { phase: "idle", by: null, weapon: null, t: 0, shared: false },
      cauldronCost: 3500, // (the server's own word on it — the mode's price — comes with its first state)
    };
  }

  /** The server's word on the economy. */
  receive(state: ZombiesState, sink: number, events: ZombiesEvent[]) {
    this.st = state;
    this.sink = sink;
    this.events.push(...events);
  }

  state() {
    return this.st;
  }
  boxSink() {
    return this.st.box.phase === "offer" ? Math.min(1, this.sink || this.st.box.t / BOX_WAIT_SECONDS) : 0;
  }
  spinBox() {
    this.link.send({ t: "box", action: "spin", holding: null });
  }
  takeBox(holding: ZWeapon | null) {
    this.link.send({ t: "box", action: "take", holding });
  }
  shareBox() {
    this.link.send({ t: "box", action: "share", holding: null });
  }
  upgrade(weapon: ZWeapon) {
    this.link.send({ t: "upgrade", weapon });
  }
  buyLeaf(strain: string) {
    this.link.send({ t: "buyLeaf", strain });
  }
  chooseMagic(element: ZElement) {
    this.link.send({ t: "magic", action: "choose", element });
  }
  upgradeMagic() {
    this.link.send({ t: "magic", action: "upgrade" });
  }
  // (The fight's reports are the server's to count from what it sees — the blows sent, the host's kills — so nothing here.)
  hit() {}
  kill() {}
  down() {}
  reviveAll() {
    return [];
  }
  setRound() {}
  update() {}
  drain() {
    const out = this.events;
    this.events = [];
    return out;
  }
}

// =====================================================================
// The session
// =====================================================================

export interface SessionHooks {
  /** The survival side (host: its rounds, drops; everyone: drops shown, picked up). */
  onRound(m: Extract<ServerMessage, { t: "round" }>): void;
  addDrop(id: string, strain: string, x: number, z: number): void;
  removeDrop(id: string, mine: boolean, strain: string | null): void;
  soulFrom(at: Vector3): void;
  /** He's down / back. */
  onDown(): void;
  onRevived(): void;
  onOver(result: MatchResult): void;
  note(text: string): void;
  /** Everyone's world has loaded: the match begins (the host starts the rounds). */
  onAllLoaded(): void;
}

export class MatchSession {
  readonly isHost: boolean;
  readonly me: string;
  readonly authority: NetAuthority;
  readonly remotes: RemotePlayers;
  private off: () => void;
  private poseTimer = 0;
  private foesTimer = 0;
  private known = new Set<string>();
  /** Host: who last struck each foe (for the kill's credit). */
  private lastHitBy = new Map<string, string>();
  private players: MatchPlayer[];
  private downNow = false;
  /** Watching while down: a teammate (id), or the free camera (null). */
  private watching: string | null = null;
  private freeAt = new Vector3();
  private keys = new Set<string>();
  private drops = new Map<string, string>();
  /** Applying another player's blow (the host): not his own — not sent back. */
  private foreign = false;
  over = false;

  constructor(
    scene: Scene,
    private link: NetLink,
    start: MatchStart,
    private player: PlayerController,
    private enemies: EnemyManager,
    bridge: EventBridge,
    private camera: ArcRotateCamera,
    private hooks: SessionHooks,
  ) {
    this.me = start.you;
    this.isHost = start.hostId === start.you;
    this.players = start.players;
    this.authority = new NetAuthority(link, start.you, start.players);
    this.remotes = new RemotePlayers(scene);
    for (const p of start.players) if (p.id !== this.me) this.remotes.add(p.id, p.username, p.level);
    this.off = link.on((m) => this.onMessage(m));
    // The foes, on the host: everyone's a target; their blows and effects go through the server.
    if (this.isHost) {
      enemies.netTargets = () => this.targets();
      enemies.onNetHit = (id, damage) => link.send({ t: "foeHitPlayer", player: id, damage: Math.round(damage) });
      enemies.onNetFx = (kind, n) => link.send({ t: "fx", e: { kind, n: n.map((v) => Math.round(v * 100) / 100) } });
    }
    // His own blows on the foes: to the server (it pays for them, and the host applies the others').
    bridge.on("enemyDamaged", (p) => {
      if (this.over || this.foreign || p.amount <= 0 || !p.enemyId.startsWith("survival-")) return;
      if (this.isHost) this.lastHitBy.set(p.enemyId, this.me);
      link.send({ t: "hit", foe: p.enemyId, damage: Math.round(p.amount), weapon: (p.weapon as ZWeapon | null) ?? (this.player.getMagic().active ? "magic" : "fists") });
    });
    // The host: a foe down — who it goes to.
    if (this.isHost) {
      bridge.on("enemyDied", (p) => {
        if (this.over || !p.enemyId.startsWith("survival-")) return;
        const e = enemies.getEnemyById(p.enemyId);
        const at = e?.getPosition() ?? Vector3.Zero();
        const by = this.lastHitBy.get(p.enemyId) ?? (p.killedByPlayer ? this.me : null);
        link.send({ t: "foeDied", foe: p.enemyId, by, kind: e?.config.id ?? "kushers", weapon: (p.weapon as ZWeapon | null) ?? null, x: Math.round(at.x * 10) / 10, z: Math.round(at.z * 10) / 10 });
        this.lastHitBy.delete(p.enemyId);
      });
    }
    // Spectating: Q / E to watch the next teammate, F for the free camera, WASD to fly it.
    scene.onKeyboardObservable.add((k) => {
      const key = k.event.key.toLowerCase();
      if (k.type === KeyboardEventTypes.KEYDOWN) this.keys.add(key);
      else this.keys.delete(key);
      if (!this.downNow || k.type !== KeyboardEventTypes.KEYDOWN) return;
      if (key === "q" || key === "e") this.cycleWatch(key === "e" ? 1 : -1);
      else if (key === "f") this.freeCamera();
    });
  }

  /** His world has loaded (the server waits for everyone's before the match begins). */
  loaded() {
    this.link.send({ t: "loaded" });
  }

  /** Everyone the host's foes may go for. */
  private targets(): NetTarget[] {
    const mine = this.players.find((p) => p.id === this.me);
    const out: NetTarget[] = [{ id: this.me, pos: this.player.getPosition(), down: !!mine?.down || this.downNow, local: true }];
    for (const r of this.remotes.positions()) out.push({ id: r.id, pos: r.pos, down: r.down });
    return out;
  }

  private onMessage(m: ServerMessage) {
    if (this.over) return;
    switch (m.t) {
      case "allLoaded":
        this.hooks.onAllLoaded();
        return;
      case "pose":
        this.remotes.setPose(m.from, m.p);
        return;
      case "fx":
        this.showFx(m.e);
        return;
      case "foes":
        if (!this.isHost) this.enemies.applyPuppets(m.f, m.removed);
        return;
      case "foeDied":
        if (!this.isHost) {
          const e = this.enemies.getEnemyById(m.foe);
          this.enemies.puppetDied(m.foe);
          this.hooks.soulFrom(e?.getPosition() ?? new Vector3(m.x, 0, m.z));
        }
        return;
      case "applyHit": {
        // (Host) another player's blow, checked by the server: on the foe here.
        const e = this.enemies.getEnemyById(m.foe);
        if (!e || e.isDead()) return;
        this.lastHitBy.set(m.foe, m.by);
        this.foreign = true;
        try {
          this.player.strikeFor(e, m.damage);
        } finally {
          this.foreign = false;
        }
        return;
      }
      case "players":
        this.onPlayers(m.players);
        return;
      case "drop":
        this.drops.set(m.id, m.strain);
        this.hooks.addDrop(m.id, m.strain, m.x, m.z);
        return;
      case "dropTaken":
        this.hooks.removeDrop(m.id, m.by === this.me, this.drops.get(m.id) ?? null);
        this.drops.delete(m.id);
        return;
      case "round":
        if (!this.isHost) this.hooks.onRound(m);
        return;
      case "economy":
        this.authority.receive(m.state, m.sink, m.events);
        return;
      case "revived":
        if (m.players.includes(this.me)) this.revive();
        return;
      case "playerLeft":
        this.remotes.remove(m.id);
        this.hooks.note(`${m.username} left the match.`);
        return;
      case "hostLeft":
        this.hooks.note("The host left — the match is over.");
        return;
      case "matchOver":
        this.finish(m.result);
        return;
      default:
        return;
    }
  }

  /** The server's word on everyone's health: his own followed (a blow shown as one), the others' downs marked. */
  private onPlayers(players: MatchPlayer[]) {
    this.players = players;
    for (const p of players) {
      if (p.id !== this.me) {
        this.remotes.setDown(p.id, p.down);
        continue;
      }
      this.player.followServerHealth(p.hp, p.maxHp);
      if (p.down && !this.downNow) this.goDown();
    }
  }

  private goDown() {
    this.downNow = true;
    this.hooks.onDown();
    this.cycleWatch(1);
  }

  private revive() {
    this.downNow = false;
    this.watching = null;
    this.hooks.onRevived();
  }

  /** While down: the next teammate standing — or, none standing, the free camera. */
  private cycleWatch(step: number) {
    const standing = this.remotes.positions().filter((r) => !r.down);
    if (!standing.length) return this.freeCamera();
    const i = standing.findIndex((r) => r.id === this.watching);
    this.watching = standing[(i + step + standing.length) % standing.length].id;
    this.hooks.note(`Watching ${standing.find((r) => r.id === this.watching)!.name} — Q / E to switch, F for the free camera.`);
  }

  private freeCamera() {
    this.watching = null;
    this.freeAt.copyFrom(this.camera.target instanceof Vector3 ? this.camera.target : this.player.getPosition());
    this.hooks.note("Free camera — WASD to move, Q / E to watch a teammate.");
  }

  /** Spectating, this frame: the camera on the one he's watching, or flown with WASD — never outside the arena. */
  private spectate(dt: number) {
    if (this.watching) {
      const r = this.remotes.positions().find((x) => x.id === this.watching);
      if (r && !r.down) {
        this.camera.target = Vector3.Lerp(this.camera.target, r.pos.add(new Vector3(0, 1.2, 0)), Math.min(1, dt * 6));
        return;
      }
      this.cycleWatch(1);
      return;
    }
    const f = this.keys.has("w") ? 1 : this.keys.has("s") ? -1 : 0;
    const s = this.keys.has("d") ? 1 : this.keys.has("a") ? -1 : 0;
    const a = this.camera.alpha;
    const fwd = new Vector3(-Math.cos(a), 0, -Math.sin(a));
    const right = new Vector3(Math.sin(a), 0, -Math.cos(a));
    this.freeAt.addInPlace(fwd.scale(f * FREE_SPEED * dt)).addInPlace(right.scale(s * FREE_SPEED * dt));
    const c = BATTLE_AREA.center;
    const dx = this.freeAt.x - c.x;
    const dz = this.freeAt.z - c.z;
    const d = Math.hypot(dx, dz);
    const max = BATTLE_AREA.wallRadius - 4;
    if (d > max) {
      this.freeAt.x = c.x + (dx / d) * max;
      this.freeAt.z = c.z + (dz / d) * max;
    }
    this.freeAt.y = this.player.getPosition().y + 2;
    this.camera.target = this.freeAt.clone();
  }

  get down(): boolean {
    return this.downNow;
  }

  /** Another game's foe-effect (an orb, a warning, a landing), shown here. */
  private showFx(e: FxEvent) {
    this.enemies.showNetFx(e.kind, e.n);
  }

  /** The host: the round's state to everyone (on change). */
  sendRound(status: { round: number; phase: "intermission" | "wave"; countdown: number; enemiesLeft: number; boss: { name: string; health: number; maxHealth: number } | null }) {
    this.link.send({
      t: "round",
      round: status.round,
      phase: status.phase,
      countdown: status.countdown,
      left: status.enemiesLeft,
      boss: status.boss ? { name: status.boss.name, hp: Math.round(status.boss.health), maxHp: Math.round(status.boss.maxHealth) } : null,
    });
  }

  roundWon(round: number) {
    this.link.send({ t: "roundWon", round });
  }

  matchWon() {
    this.link.send({ t: "matchWon" });
  }

  dropMade(id: string, strain: string, x: number, z: number) {
    this.drops.set(id, strain);
    this.link.send({ t: "drop", id, strain, x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10 });
  }

  requestPickup(id: string) {
    this.link.send({ t: "pickup", drop: id });
  }

  useStrain(strain: string) {
    this.link.send({ t: "useStrain", strain });
  }

  /** How many of a strain he carries in this match (the server's count). */
  carrying(strain: string): number {
    return this.players.find((p) => p.id === this.me)?.strains[strain] ?? 0;
  }

  leave() {
    if (this.over) return;
    this.link.send({ t: "matchLeave" });
  }

  update(dt: number) {
    if (this.over) return;
    this.remotes.update(dt);
    if (this.downNow) this.spectate(dt);
    this.poseTimer -= dt;
    if (this.poseTimer <= 0) {
      this.poseTimer = POSE_EVERY;
      const p = this.player.getPosition();
      const pose: PlayerPose = {
        x: Math.round(p.x * 100) / 100,
        y: Math.round(p.y * 100) / 100,
        z: Math.round(p.z * 100) / 100,
        yaw: Math.round(this.player.getFacingYaw() * 100) / 100,
        anim: this.player.currentClip() ?? "idle",
        weapon: (this.player.getEquippedWeaponKind() as ZWeapon | null) ?? null,
        magic: this.player.getMagic().active,
        speed: Math.round(this.player.getSpeed() * 10) / 10,
      };
      this.link.send({ t: "pose", p: pose });
    }
    if (this.isHost) {
      this.foesTimer -= dt;
      if (this.foesTimer <= 0) {
        this.foesTimer = FOES_EVERY;
        const { foes, removed } = this.enemies.survivorPoses(this.known);
        if (foes.length || removed.length) this.link.send({ t: "foes", f: foes, removed: removed.length ? removed : undefined });
      }
    }
  }

  private finish(result: MatchResult) {
    this.over = true;
    this.hooks.onOver(result);
  }

  dispose() {
    this.off();
    this.over = true;
    this.enemies.netTargets = null;
    this.enemies.onNetHit = null;
    this.enemies.onNetFx = null;
    this.enemies.clearPuppets();
    this.remotes.dispose();
  }
}
