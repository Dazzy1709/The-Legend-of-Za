// src/babylon/survival/ZombiesRun.ts
// A Zombies run in the game (shared/zombies has its rules and economy): the Mystery Box, the Workbench and the Cauldron in the arena
// (ZombiesProps), his arsenal in his hands (three at most, fighting at their tiers' levels — see Progression.setRunWeaponLevels), his
// power from the Cauldron (and his own put aside meanwhile), the run's gold on the HUD.
//
// Who decides — gold, the box's luck, tiers, the Cauldron — is the run's RunAuthority: alone, the economy right here (LocalAuthority);
// in Multiplayer, the server (net/NetAuthority), so nobody can hand himself anything. This only ever asks it, and shows what it says.

import { BATTLE_AREA, type Point } from "../../content/world/geography";
import { Vector3, type Scene } from "@babylonjs/core";
import type { EventBridge } from "../core/EventBridge";
import type { InteractableManager } from "../interaction/InteractableManager";
import type { PlayerController } from "../player/PlayerController";
import type { ProgressionSystem } from "../progression/Progression";
import type { WeaponKind } from "../../types";
import type { MagicElement } from "../../content/magic";
import { WEAPON_DEFS } from "../../content/items/weaponCatalog";
import { MAGIC_ELEMENTS } from "../../content/magic";
import {
  BOX_COST,
  CAULDRON_CHOOSE_COST,
  MAGIC_DAMAGE_LEVELS,
  runWeaponLevel,
  TIER_UPGRADES,
  ZombiesEconomy,
  type ArsenalWeapon,
  type RunPlayer,
  type ZElement,
  type ZWeapon,
  type ZombiesEvent,
  type ZombiesState,
} from "../../../shared/zombies";
import { ZombiesProps } from "./ZombiesProps";

/** Who decides a run's economy: asked, it answers with its state and what's happened. */
export interface RunAuthority {
  readonly localId: string;
  state(): ZombiesState;
  boxSink(): number;
  spinBox(): void;
  takeBox(holding: ZWeapon | null): void;
  shareBox(): void;
  upgrade(weapon: ZWeapon): void;
  buyLeaf(strain: string): void;
  chooseMagic(element: ZElement): void;
  upgradeMagic(): void;
  /** What the fight reports (only the side that runs the fight). */
  hit(playerId: string, damage: number, boss: boolean): void;
  kill(playerId: string, archetype: string, weapon: ZWeapon | "magic" | "fists"): void;
  down(playerId: string): void;
  reviveAll(): string[];
  setRound(round: number): void;
  update(dt: number): void;
  drain(): ZombiesEvent[];
}

/** Alone: the economy right here. */
export class LocalAuthority implements RunAuthority {
  readonly localId = "local";
  private econ: ZombiesEconomy;
  constructor(name: string, level: number, cauldronCost?: number) {
    this.econ = new ZombiesEconomy([{ id: "local", name, level }], Math.random, cauldronCost);
  }
  state() {
    return this.econ.state;
  }
  boxSink() {
    return this.econ.boxSink();
  }
  spinBox() {
    this.econ.spinBox(this.localId);
  }
  takeBox(holding: ZWeapon | null) {
    this.econ.takeBox(this.localId, holding);
  }
  shareBox() {
    this.econ.shareBox(this.localId);
  }
  buyLeaf(strain: string) {
    this.econ.buyLeaf(this.localId, strain);
  }
  upgrade(weapon: ZWeapon) {
    this.econ.upgrade(this.localId, weapon);
  }
  chooseMagic(element: ZElement) {
    this.econ.chooseMagic(this.localId, element);
  }
  upgradeMagic() {
    this.econ.upgradeMagic(this.localId);
  }
  hit(playerId: string, damage: number, boss: boolean) {
    this.econ.hit(playerId, damage, boss);
  }
  kill(playerId: string, archetype: string, weapon: ZWeapon | "magic" | "fists") {
    this.econ.kill(playerId, archetype, weapon);
  }
  down(playerId: string) {
    this.econ.down(playerId);
  }
  reviveAll() {
    return this.econ.reviveAll();
  }
  setRound(round: number) {
    this.econ.setRound(round);
  }
  update(dt: number) {
    this.econ.update(dt);
  }
  drain() {
    return this.econ.drain();
  }
}

/** The HUD's view of the run (polled). */
export interface ZombiesView {
  gold: number;
  arsenal: { kind: WeaponKind; tier: number }[];
  magic: ZElement | null;
  magicLevel: number;
  cauldron: ZombiesState["cauldron"];
  /** Who the Cauldron's still waiting on to choose. */
  waitingOn: string[];
  /** Everyone in the run (for the team panel). */
  team: { id: string; name: string; level: number; gold: number; down: boolean; kills: number }[];
}

/** The Workbench menu's rows. */
export interface WorkbenchRow {
  kind: WeaponKind;
  name: string;
  tier: number;
  /** null: at the top tier already. */
  next: { gold: number } | null;
}

const BOX_ID = "zombies-box";
const BENCH_ID = "zombies-bench";
const CAULDRON_ID = "zombies-cauldron";
const LEAVES_ID = "zombies-leaves";

export class ZombiesRun {
  private props: ZombiesProps | null = null;
  private auth: RunAuthority | null = null;
  /** His own power, put aside for the run (back at its end). */
  private storyMagic: { element: MagicElement | null; energy: number } | null = null;
  private arsenalKey = "";
  private magicGiven: ZElement | null = null;
  /** Told the Cauldron's full (once a run). */
  private toldFull = false;

  constructor(
    private scene: Scene,
    private bridge: EventBridge,
    private player: PlayerController,
    private progression: ProgressionSystem,
    private interactables: InteractableManager,
  ) {
    bridge.on("interactableUsed", ({ id }) => this.use(id));
    bridge.on("interactableAlt", ({ id }) => {
      if (id === BOX_ID) this.auth?.shareBox();
    });
  }

  get active(): boolean {
    return this.auth !== null;
  }

  get authority(): RunAuthority | null {
    return this.auth;
  }

  /** His own power while a run's on (what's saved — never the run's). */
  get savedMagic(): { element: MagicElement | null; energy: number } | null {
    return this.storyMagic;
  }

  start(authority: RunAuthority, center: Point = BATTLE_AREA.center) {
    this.auth = authority;
    // (Its props where the run is: set up again if the last run was in the other arena.)
    if (this.props && (this.props.center.x !== center.x || this.props.center.z !== center.z)) {
      this.props.dispose();
      this.props = null;
    }
    this.props ??= new ZombiesProps(this.scene, center);
    this.props.setVisible(true);
    const s = this.props.spots;
    this.interactables.add(this.scene, { id: BOX_ID, kind: "zombies", label: "the Mystery Box", action: "spin", position: { x: s.box.x, z: s.box.z }, radius: 3.4, showMarker: false });
    this.interactables.add(this.scene, { id: BENCH_ID, kind: "zombies", label: "the Workbench", action: "use", position: { x: s.bench.x, z: s.bench.z }, radius: 3.4, showMarker: false });
    this.interactables.add(this.scene, { id: LEAVES_ID, kind: "zombies", label: "the leaf stall", action: "use", position: { x: s.leaves.x, z: s.leaves.z }, radius: 3, showMarker: false });
    this.interactables.add(this.scene, { id: CAULDRON_ID, kind: "zombies", label: "the Cauldron", action: "use", position: { x: s.cauldron.x, z: s.cauldron.z }, radius: 3.4, showMarker: false });
    // His own power aside; none till the Cauldron's full.
    const own = this.player.getMagic();
    this.storyMagic = { element: own.element, energy: own.energy };
    this.player.setMagic(null, 0);
    this.magicGiven = null;
    this.toldFull = false;
    this.player.magicScale = 1;
    this.arsenalKey = "";
    this.applyArsenal(true);
  }

  /** Over: his own weapons, levels and power back; the arena's things put away. Returns the run's last state (for the report). */
  end(): ZombiesState | null {
    const last = this.auth?.state() ?? null;
    this.auth = null;
    for (const id of [BOX_ID, BENCH_ID, CAULDRON_ID, LEAVES_ID]) this.interactables.remove(id);
    this.props?.setVisible(false);
    this.progression.setRunWeaponLevels(null);
    this.player.magicScale = 1;
    if (this.storyMagic) {
      this.player.setMagic(this.storyMagic.element, this.storyMagic.energy);
      this.storyMagic = null;
    }
    this.bridge.emit("arsenalChanged", null);
    this.bridge.emit("zombiesState", null);
    return last;
  }

  /** The local player's run self. */
  me(): RunPlayer | null {
    const a = this.auth;
    return a ? (a.state().players.find((p) => p.id === a.localId) ?? null) : null;
  }

  view(): ZombiesView | null {
    const a = this.auth;
    const me = this.me();
    if (!a || !me) return null;
    const st = a.state();
    return {
      gold: me.gold,
      arsenal: me.arsenal.map((w) => ({ kind: w.kind, tier: w.tier })),
      magic: me.magic,
      magicLevel: me.magicLevel,
      cauldron: { ...st.cauldron },
      waitingOn: st.cauldron.phase === "choosing" ? st.players.filter((p) => !p.magic).map((p) => p.name) : [],
      team: st.players.map((p) => ({ id: p.id, name: p.name, level: p.level, gold: p.gold, down: p.down, kills: p.stats.kills })),
    };
  }

  workbench(): WorkbenchRow[] {
    const me = this.me();
    if (!me) return [];
    return me.arsenal.map((w: ArsenalWeapon) => {
      const step = TIER_UPGRADES[w.tier];
      return { kind: w.kind, name: WEAPON_DEFS[w.kind].name, tier: w.tier, next: step ? { gold: step.gold } : null };
    });
  }

  upgrade(kind: WeaponKind) {
    this.auth?.upgrade(kind as ZWeapon);
  }

  buyLeaf(strain: string) {
    this.auth?.buyLeaf(strain);
  }

  chooseMagic(element: MagicElement) {
    if (element === "haze" || element === "kush") return;
    this.auth?.chooseMagic(element);
  }

  upgradeMagic() {
    this.auth?.upgradeMagic();
  }

  /** E on one of the three. */
  private use(id: string) {
    const a = this.auth;
    if (!a) return;
    const st = a.state();
    if (id === BOX_ID) {
      if (st.box.phase === "idle") a.spinBox();
      else if (st.box.phase === "offer") a.takeBox((this.player.getEquippedWeaponKind() as ZWeapon | null) ?? null);
    } else if (id === BENCH_ID) this.bridge.emit("workbenchOpen", undefined);
    else if (id === LEAVES_ID) this.bridge.emit("leafBenchOpen", undefined);
    else if (id === CAULDRON_ID) {
      const c = st.cauldron.phase;
      if (c === "empty" || c === "choosing")
        this.bridge.emit("cauldronChoose", { current: (this.me()?.magic ?? null) as MagicElement | null, cost: this.me()?.magic ? 0 : (this.auth?.state().cauldronCost ?? CAULDRON_CHOOSE_COST) });
      else if (c === "full") {
        // Full: his power's his once he comes for it — then the Cauldron strengthens it.
        const mine = this.me()?.magic ?? null;
        if (mine && this.magicGiven !== mine) {
          this.magicGiven = mine;
          this.player.setMagic(mine as MagicElement, 1);
          this.bridge.emit("zombiesNote", { text: "Your power is yours — X to take it up." });
        } else this.bridge.emit("cauldronUpgrade", undefined);
      } else this.bridge.emit("zombiesNote", { text: `The Cauldron's filling — ${st.cauldron.needed - st.cauldron.souls} more kills from the team.` });
    }
  }

  /** A foe down where he fell: a soul to the Cauldron (while it's filling). */
  soulFrom(at: Vector3) {
    if (this.auth?.state().cauldron.phase === "filling") this.props?.sendSoul(at.add(new Vector3(0, 1.2, 0)));
  }

  update(dt: number) {
    const a = this.auth;
    if (!a) return;
    a.update(dt);
    for (const e of a.drain()) this.onEvent(e);
    const st = a.state();
    this.props?.update(dt, st.box, a.boxSink(), st.cauldron);
    this.applyArsenal(false);
    this.updatePrompts(st);
    // The Cauldron full: each comes for his own power (see use) — told so once.
    const me = this.me();
    if (me && st.cauldron.phase === "full" && me.magic && this.magicGiven !== me.magic && !this.toldFull) {
      this.toldFull = true;
      this.bridge.emit("zombiesNote", { text: "The Cauldron is full! Go to it and take your power." });
    }
    if (me) this.player.magicScale = MAGIC_DAMAGE_LEVELS[me.magicLevel] ?? 1;
  }

  private updatePrompts(st: ZombiesState) {
    const a = this.auth!;
    const box = st.box;
    if (box.phase === "idle") this.interactables.setPrompt(BOX_ID, `the Mystery Box — ${BOX_COST} gold`, "spin");
    else if (box.phase === "spinning") this.interactables.setPrompt(BOX_ID, "the Mystery Box — spinning…", "wait at");
    else if (box.weapon) {
      const name = WEAPON_DEFS[box.weapon].name;
      const mine = box.by === a.localId;
      if (box.shared || mine) this.interactables.setPrompt(BOX_ID, name, "take", mine && !box.shared ? "share it with the team" : undefined);
      else this.interactables.setPrompt(BOX_ID, `${name} (someone else's spin)`, "look at");
    }
    const c = st.cauldron.phase;
    this.interactables.setPrompt(
      CAULDRON_ID,
      c === "empty"
        ? `the Cauldron — choose a power (${this.auth?.state().cauldronCost ?? CAULDRON_CHOOSE_COST} gold)`
        : c === "choosing"
          ? "the Cauldron — change your power"
          : c === "full"
            ? this.me()?.magic && this.magicGiven !== this.me()?.magic
              ? "the Cauldron — take your power"
              : "the Cauldron — strengthen your power"
            : "the Cauldron — filling with souls",
      c === "filling" ? "look into" : c === "full" && this.me()?.magic && this.magicGiven !== this.me()?.magic ? "take from" : "use",
    );
  }

  private onEvent(e: ZombiesEvent) {
    const me = this.auth?.localId;
    switch (e.type) {
      case "denied":
        if (e.player === me) this.bridge.emit("zombiesNote", { text: e.reason });
        break;
      case "boxTaken":
        if (e.player === me) {
          this.applyArsenal(true);
          this.bridge.emit("arsenalEquip", e.weapon);
        }
        break;
      case "leafBought":
        if (e.player === me) this.bridge.emit("itemFound", { strainId: e.strain });
        break;
      case "upgraded":
        if (e.player === me) this.bridge.emit("zombiesNote", { text: `${WEAPON_DEFS[e.weapon].name} — tier ${e.tier + 1}!` });
        break;
      case "cauldronLocked":
        this.bridge.emit("zombiesNote", { text: "The Cauldron is sealed. Fill it with souls — every kill counts." });
        break;
      case "cauldronFull":
        this.props?.overflow();
        this.bridge.emit("zombiesNote", { text: "The Cauldron overflows! Your power is awake — press X." });
        break;
      case "magicUpgraded":
        if (e.player === me) this.bridge.emit("zombiesNote", { text: `${MAGIC_ELEMENTS[this.me()!.magic!].name} magic — level ${e.level + 1}.` });
        break;
      default:
        break;
    }
    this.bridge.emit("zombiesEvent", e);
  }

  /** His arsenal told again (a match starts before the screen's listening: it hears it once he's in). */
  announceArsenal() {
    this.applyArsenal(true);
  }

  /** His arsenal into his hands (and their tiers' levels) — whenever it's changed. */
  private applyArsenal(force: boolean) {
    const me = this.me();
    if (!me) return;
    // (Their levels follow the round — the foes' level, plus each one's tier's lead — so a new round brings them up too.)
    const round = this.auth?.state().round ?? 1;
    const key = `${round}|` + me.arsenal.map((w) => `${w.kind}:${w.tier}`).join(",");
    if (!force && key === this.arsenalKey) return;
    this.arsenalKey = key;
    this.progression.setRunWeaponLevels(new Map(me.arsenal.map((w) => [w.kind as WeaponKind, runWeaponLevel(w.tier, round)])));
    this.bridge.emit("arsenalChanged", { weapons: me.arsenal.map((w) => ({ kind: w.kind as WeaponKind, tier: w.tier })) });
  }

  dispose() {
    this.props?.dispose();
  }
}
