// src/babylon/characters/NPCManager.ts
import { clearOfSolids } from "../core/ColliderIndex";
import { AbstractMesh, KeyboardEventTypes, Scene, ShadowGenerator, Sprite, SpriteManager, TargetCamera, Vector3 } from "@babylonjs/core";
import type { NPCPlacement } from "../../types";
import { type NinjaAnimation, SkeletalCharacter } from "./SkeletalCharacter";
import { PlayerController } from "../player/PlayerController";
import { EventBridge } from "../core/EventBridge";
import { sampleGroundHeight } from "../world/TerrainBuilder";
import { createNameLabelAtlas, createTalkableMarkerTexture } from "../world/TextureFactory";
import { CHARACTER_ACTIVE_RADIUS } from "./CrowdManager";
import { beginCharacterLoad, CHARACTER_UNLOAD_SECONDS, disposeCharacterLater, endCharacterLoad } from "./characterBudget";
import { placeKindOf } from "../../content/hints";
import { isDealer } from "../../content/cities/dealers";

const INTERACT_RADIUS = 2.5;
/** A door can be used from a little further off (it's a whole doorway, not someone to walk up to). */
const DOOR_INTERACT_RADIUS = 3.2;
const MARKER_BOB_SPEED = 2.2;
/** How quickly someone talked to turns to face him (a share a second, eased). */
const NPC_TURN_RATE = 7;
/** How wide someone standing about is, kept out of the buildings (m). */
const NPC_BODY_RADIUS = 0.5;
const MARKER_HEIGHT = 2.3; // above the NPC's feet
const NAME_LABEL_HEIGHT = 2.75; // above the marker, so both are visible without overlapping
const NAME_LABEL_CELL_WIDTH = 180;
const NAME_LABEL_CELL_HEIGHT = 40;
/** Names per label atlas (a single row of cells: 40 × 180 px = 7200 px, inside even a phone's widest texture). */
const LABELS_PER_ATLAS = 40;

// A 1x1 transparent PNG — SpriteManager needs an initial image URL, which we
// immediately replace with our procedurally generated marker texture below.
const BLANK_PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

interface NPCEntry {
  placement: NPCPlacement;
  /** Nullable — the skinned model loads asynchronously; the marker/interaction radius work immediately regardless. */
  character: SkeletalCharacter | null;
  marker: Sprite;
  /** The NPC's real name, always shown — unlike CrowdManager's ambient crowd, which now shows a character type instead, every one of these is someone the player can actually talk to. */
  nameLabel: Sprite;
  bobPhase: number;
  groundY: number;
  /** Picked once per dialogue session so a conversation doesn't visibly restart the clip every frame. */
  talkingClip: NinjaAnimation;
  /** Where the story has them now (a mission's cast moves people around), and whether they're in the world at all. */
  position: { x: number; z: number };
  yaw: number;
  /** Which way they face now (talked to, turned to him — see update). */
  faceYaw: number;
  storyHidden: boolean;
  /** Kept out of sight for a cutscene (an actor stands in for them). */
  sceneHidden: boolean;
  /** Far from both the player and the camera: switched off (not drawn, not animated) like the crowd. */
  far: boolean;
  loading: boolean;
  /** How long it's been out of loading range (the model is freed after a while). */
  farSeconds: number;
  /** The standing clip it's in (idle2/idle3 by turns), and how long until it shifts to the other. */
  idleClip: NinjaAnimation;
  idleTimer: number;
  /** A shop's, the headshop's or a Stoners Hall' door: nobody stands there — you use the door itself (no model, no marker, no name over it). */
  door: boolean;
  /** One who walks (placement.walk): the stretch they're on, which way along it, and how far along it. */
  walkAt?: { i: number; dir: 1 | -1; t: number; moving: boolean };
}

/**
 * Interactive, named, talkable villagers — Snoop, Mary Jane, and the rest
 * of the cast. They stand in place (no wander AI) so they're reliable
 * landmarks for dialogue, built from the same skinned character models
 * as the crowd (each placement picks its own skin). Each shows a small floating marker sprite
 * (createTalkableMarkerTexture) so the player can tell from a distance
 * which characters can actually be spoken to — CrowdManager's purely
 * decorative background villagers have no marker and no interaction.
 * Plays an idle loop normally, and switches to one of three "talking"
 * clips for whichever NPC the player is actively in dialogue with (see
 * setTalkingNpc, driven from React's dialogue state via GameEngine).
 */
export class NPCManager {
  private entries: NPCEntry[] = [];
  private nearbyId: string | null = null;
  private enabled = true;
  private talkingNpcId: string | null = null;
  private labelsShown = true;

  constructor(
    private scene: Scene,
    placements: NPCPlacement[],
    private player: PlayerController,
    private bridge: EventBridge,
    private shadows?: ShadowGenerator,
  ) {
    // One shared atlas built directly from this cast's own real names —
    // not a random pick from a name pool the way CrowdManager's old
    // (now-removed) name labels worked, since every one of these needs
    // to show its own specific, correct name, not just any name.
    // cellIndex below is that same placements array index, since
    // createNameLabelAtlas lays out cell i for names[i].
    // The names, each drawn once (the dealers all share "Dealer"), into atlases of at most LABELS_PER_ATLAS each — one row of cells
    // per atlas, which with every name in one grew wider than a texture can be (the labels came out black).
    const names = [...new Set(placements.map((p) => p.name))];
    const labelAtlases: SpriteManager[] = [];
    for (let k = 0; k * LABELS_PER_ATLAS < names.length; k++) {
      const chunk = names.slice(k * LABELS_PER_ATLAS, (k + 1) * LABELS_PER_ATLAS);
      const manager = new SpriteManager(`npcNameLabels-${k}`, BLANK_PIXEL, placements.length, { width: NAME_LABEL_CELL_WIDTH, height: NAME_LABEL_CELL_HEIGHT }, scene);
      manager.texture = createNameLabelAtlas(scene, chunk, NAME_LABEL_CELL_WIDTH, NAME_LABEL_CELL_HEIGHT);
      labelAtlases.push(manager);
    }

    // One manager (one draw) for every NPC's marker — they're all the same picture.
    const markerManager = new SpriteManager("npcMarkerMgr", BLANK_PIXEL, Math.max(1, placements.length), 32, scene);
    markerManager.texture = createTalkableMarkerTexture(scene);

    placements.forEach((placement, i) => {
      const groundY = sampleGroundHeight(placement.position.x, placement.position.z);
      const talkingClip: NinjaAnimation = "talking1"; // (talked to, everyone stands and talks the one way)

      const entry: NPCEntry = {
        placement,
        character: null,
        marker: null as unknown as Sprite, // assigned just below, before this entry is ever read
        nameLabel: null as unknown as Sprite, // assigned just below, before this entry is ever read
        bobPhase: i * 1.7,
        groundY,
        talkingClip,
        position: { ...placement.position },
        yaw: placement.yaw ?? 0,
        faceYaw: placement.yaw ?? 0,
        storyHidden: placement.hiddenByDefault ?? false,
        sceneHidden: false,
        far: false,
        loading: false,
        farSeconds: 0,
        door: placeKindOf(placement.id) !== null && !isDealer(placement.id) && !standsInside(placement.id), // (a dealer, or a headshop's keeper behind his counter, stands there himself)
        idleClip: i % 2 ? "idle3" : "idle2",
        idleTimer: (i % 5) * 1.7,
      };

      // The model loads once the player (or a cutscene's camera) comes near — see updatePresence and characterBudget.ts.

      const marker = new Sprite(`npc-marker-${placement.id}`, markerManager);
      marker.width = 0.7;
      marker.height = 0.7;
      marker.invertV = true;
      marker.position = new Vector3(placement.position.x, groundY + MARKER_HEIGHT, placement.position.z);
      entry.marker = marker;

      const nameIndex = names.indexOf(placement.name);
      const nameLabel = new Sprite(`npc-name-${placement.id}`, labelAtlases[Math.floor(nameIndex / LABELS_PER_ATLAS)]);
      nameLabel.cellIndex = nameIndex % LABELS_PER_ATLAS;
      nameLabel.height = 0.5;
      nameLabel.width = nameLabel.height * (NAME_LABEL_CELL_WIDTH / NAME_LABEL_CELL_HEIGHT);
      nameLabel.invertV = true;
      nameLabel.position = new Vector3(placement.position.x, groundY + NAME_LABEL_HEIGHT, placement.position.z);
      entry.nameLabel = nameLabel;

      this.entries.push(entry);
      this.applyPlacement(entry);
    });

    scene.onKeyboardObservable.add((kbInfo) => {
      if (!this.enabled) return;
      if (kbInfo.type === KeyboardEventTypes.KEYDOWN && kbInfo.event.key.toLowerCase() === "e") {
        if (this.nearbyId) this.bridge.emit("npcInteract", this.nearbyId);
      }
    });
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
  }

  /** Puts a character where the story has them now — or out of the world (null). */
  setStoryPlacement(id: string, spot: { x: number; z: number; yaw?: number } | null) {
    const entry = this.entries.find((e) => e.placement.id === id);
    if (!entry) return;
    entry.storyHidden = spot === null;
    if (spot) {
      entry.position = entry.door ? { x: spot.x, z: spot.z } : clearOfSolids(spot.x, spot.z, NPC_BODY_RADIUS);
      entry.yaw = spot.yaw ?? entry.placement.yaw ?? 0;
    }
    this.applyPlacement(entry);
  }

  /** Once the world's solid things are known (see core/ColliderIndex): nobody stands inside a building. */
  settleOutOfSolids() {
    for (const entry of this.entries) {
      if (entry.door || standsInside(entry.placement.id)) continue;
      entry.position = clearOfSolids(entry.position.x, entry.position.z, NPC_BODY_RADIUS);
      this.applyPlacement(entry);
    }
  }

  /** Back to where they stand when the story hasn't placed them. */
  resetStoryPlacement(id: string) {
    const entry = this.entries.find((e) => e.placement.id === id);
    if (!entry) return;
    entry.position = entry.door || standsInside(entry.placement.id) ? { ...entry.placement.position } : clearOfSolids(entry.placement.position.x, entry.placement.position.z, NPC_BODY_RADIUS);
    entry.yaw = entry.placement.yaw ?? 0;
    entry.storyHidden = entry.placement.hiddenByDefault ?? false;
    this.applyPlacement(entry);
  }

  /** Name labels and talk markers off while a cutscene plays (a clean picture), back on after. */
  setLabelsShown(shown: boolean) {
    this.labelsShown = shown;
    this.entries.forEach((e) => this.applyPlacement(e));
  }

  /** Everyone out of the world while a story boss fight's on — just him and his foe (and back after). */
  private fightHidden = false;
  setFightHidden(hidden: boolean) {
    if (hidden === this.fightHidden) return;
    this.fightHidden = hidden;
    this.entries.forEach((e) => this.applyPlacement(e));
  }

  /** Keeps a character out of sight while a cutscene plays (or brings them back). */
  setSceneHidden(id: string, hidden: boolean) {
    const entry = this.entries.find((e) => e.placement.id === id);
    if (!entry) return;
    entry.sceneHidden = hidden;
    this.applyPlacement(entry);
  }

  /** Where a character is now (null if the story has them out of the world). */
  getPosition(id: string): { x: number; z: number } | null {
    const entry = this.entries.find((e) => e.placement.id === id);
    return entry && !entry.storyHidden ? entry.position : null;
  }

  /** The people standing about near `at` (not the shop doors), as bodies for others to keep out of. */
  bodiesNear(at: { x: number; z: number }, range: number, out: { x: number; z: number; r: number }[]) {
    for (const e of this.entries) {
      if (e.door || e.storyHidden) continue;
      if (Math.abs(e.position.x - at.x) > range || Math.abs(e.position.z - at.z) > range) continue;
      out.push({ x: e.position.x, z: e.position.z, r: 0.4 });
    }
  }

  /** Everyone in the world right now, for the minimap. */
  getVisiblePositions(): { id: string; x: number; z: number }[] {
    return this.entries.filter((e) => !e.storyHidden).map((e) => ({ id: e.placement.id, ...e.position }));
  }

  private applyPlacement(entry: NPCEntry) {
    entry.groundY = sampleGroundHeight(entry.position.x, entry.position.z);
    const visible = !entry.storyHidden && !entry.sceneHidden && !this.fightHidden && !entry.door;
    if (entry.character) {
      entry.character.position = new Vector3(entry.position.x, entry.groundY, entry.position.z);
      entry.faceYaw = entry.yaw;
      entry.character.setFacing(entry.yaw);
      entry.character.setActive(visible && !entry.far);
    }
    if (entry.marker) {
      entry.marker.position.set(entry.position.x, entry.groundY + MARKER_HEIGHT, entry.position.z);
      entry.marker.isVisible = visible && this.labelsShown;
    }
    if (entry.nameLabel) {
      entry.nameLabel.position.set(entry.position.x, entry.groundY + NAME_LABEL_HEIGHT, entry.position.z);
      entry.nameLabel.isVisible = visible && this.labelsShown;
    }
  }

  /** Someone else to talk to near (x, z) — a passer-by's id — asked when none of the cast is in reach. */
  passerBy: ((pos: Vector3) => string | null) | null = null;

  /** The talkable NPC in range, if any. */
  getNearbyId(): string | null {
    return this.nearbyId;
  }

  /** Same effect as pressing E — used by the on-screen interact button on touch devices, which have no keyboard. */
  triggerInteract() {
    if (this.nearbyId) this.bridge.emit("npcInteract", this.nearbyId);
  }

  /** Called from GameEngine whenever the active dialogue's NPC changes (including to/from null when dialogue closes). */
  setTalkingNpc(npcId: string | null) {
    this.talkingNpcId = npcId;
  }

  /** Loads an NPC's model as the player or camera comes near, and frees it after a while out of range. */
  private updatePresence(entry: NPCEntry, inLoadRange: boolean, dt: number) {
    if (!inLoadRange) {
      entry.farSeconds += dt;
      if (entry.character && entry.farSeconds > CHARACTER_UNLOAD_SECONDS) {
        disposeCharacterLater(this.scene, entry.character);
        entry.character = null;
      }
      return;
    }
    entry.farSeconds = 0;
    if (entry.door || entry.character || entry.loading || !beginCharacterLoad(this.scene)) return;
    entry.loading = true;
    SkeletalCharacter.create(this.scene, `npc-${entry.placement.id}`, entry.placement.walk ? ["walkForward", "idle2", "idle3", entry.talkingClip] : ["idle2", "idle3", entry.talkingClip], entry.placement.skin)
      .then((character) => {
        character.groundFeet = true; // feet on the ground, even on a slope (see SkeletalCharacter.groundFeet)
        const scale = entry.placement.scale;
        if (scale && scale !== 1) {
          character.baseScale = scale;
          character.root.scaling.setAll(scale);
        }
        if (this.shadows) character.addShadowCasters((m: AbstractMesh) => this.shadows!.addShadowCaster(m));
        entry.character = character;
        this.applyPlacement(entry);
      })
      .catch((err) => console.warn(`NPC "${entry.placement.id}" character failed to load:`, err))
      .finally(() => {
        entry.loading = false;
        endCharacterLoad(this.scene);
      });
  }

  /** A walker's step: on along their way (there and back) — standing still while someone's close enough to talk, or talking. */
  private walkOn(entry: NPCEntry, pos: Vector3, dt: number) {
    const way = entry.placement.walk!;
    const w = (entry.walkAt ??= { i: 0, dir: 1, t: 0, moving: true });
    const close = Math.hypot(pos.x - entry.position.x, pos.z - entry.position.z) < INTERACT_RADIUS + 1.5;
    w.moving = !close && this.talkingNpcId !== entry.placement.id && !entry.storyHidden;
    if (!w.moving) return;
    let step = NPC_WALK_SPEED * dt;
    while (step > 0) {
      const a = way[w.i];
      const b = way[w.i + 1];
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 0.001;
      const left = (w.dir > 0 ? 1 - w.t : w.t) * len;
      if (step < left) {
        w.t += (w.dir * step) / len;
        step = 0;
      } else {
        step -= left;
        // (At either end of the way, turned round.)
        if (w.dir > 0) {
          if (w.i + 2 < way.length) {
            w.i++;
            w.t = 0;
          } else {
            w.t = 1;
            w.dir = -1;
          }
        } else if (w.i > 0) {
          w.i--;
          w.t = 1;
        } else {
          w.t = 0;
          w.dir = 1;
        }
      }
    }
    const a = way[w.i];
    const b = way[w.i + 1];
    entry.position = { x: a.x + (b.x - a.x) * w.t, z: a.z + (b.z - a.z) * w.t };
    entry.yaw = Math.atan2((b.x - a.x) * w.dir, (b.z - a.z) * w.dir);
    entry.groundY = sampleGroundHeight(entry.position.x, entry.position.z);
    if (entry.character) {
      entry.character.position = new Vector3(entry.position.x, entry.groundY, entry.position.z);
      entry.faceYaw = entry.yaw;
      entry.character.setFacing(entry.yaw);
    }
    entry.marker.position.x = entry.position.x;
    entry.marker.position.z = entry.position.z;
    entry.nameLabel.position.set(entry.position.x, entry.groundY + NAME_LABEL_HEIGHT, entry.position.z);
  }

  /** Call once per frame from the render loop. */
  update(dt: number) {
    const pos = this.player.getPosition();
    // Also near the camera's focus, so a cutscene filming someone away from Clipper still sees them.
    const focus = (this.scene.activeCamera as TargetCamera | null)?.getTarget?.() ?? pos;
    let closest: string | null = null;
    let closestDist = Infinity;

    for (const entry of this.entries) {
      if (entry.storyHidden || entry.sceneHidden || this.fightHidden) continue;
      if (entry.placement.walk) this.walkOn(entry, pos, dt);
      this.updatePresence(entry, isWithin(entry.position, pos, NPC_LOAD_RADIUS) || isWithin(entry.position, focus, NPC_LOAD_RADIUS), dt);
      const far = !isNear(entry.position, pos, entry.far) && !isNear(entry.position, focus, entry.far);
      if (far !== entry.far) {
        entry.far = far;
        entry.character?.setActive(!far);
      }
      if (far) continue;
      // Distance uses where the story has them (not the character model's
      // position), so the interaction radius works even in the moment
      // before the model finishes loading.
      const d = Math.hypot(pos.x - entry.position.x, pos.y - entry.groundY, pos.z - entry.position.z);
      if (d < (entry.door ? DOOR_INTERACT_RADIUS : INTERACT_RADIUS) && d < closestDist) {
        closest = entry.placement.id;
        closestDist = d;
      }

      if (entry.character) {
        entry.character.update(dt);
        const talking = this.talkingNpcId === entry.placement.id;
        // Talked to: turned to whoever's talking to them (and back to how they stood, after).
        const wantYaw = talking ? Math.atan2(pos.x - entry.position.x, pos.z - entry.position.z) : entry.yaw;
        const turn = Math.atan2(Math.sin(wantYaw - entry.faceYaw), Math.cos(wantYaw - entry.faceYaw));
        if (Math.abs(turn) > 0.005) {
          entry.faceYaw += turn * (1 - Math.exp(-NPC_TURN_RATE * dt));
          entry.character.setFacing(entry.faceYaw);
        }
        // Standing about, they shift from one standing clip to the other now and then.
        entry.idleTimer -= dt;
        if (entry.idleTimer <= 0) {
          entry.idleClip = entry.idleClip === "idle2" ? "idle3" : "idle2";
          entry.idleTimer = 7 + Math.random() * 6;
        }
        entry.character.play(talking ? entry.talkingClip : entry.walkAt?.moving ? "walkForward" : entry.idleClip);
      }

      // Gentle bob on the marker so it reads as an active indicator, not a
      // static decal.
      entry.bobPhase += dt * MARKER_BOB_SPEED;
      entry.marker.position.y = entry.groundY + MARKER_HEIGHT + Math.sin(entry.bobPhase) * 0.12;
    }

    // No one of the cast in reach: perhaps someone in the street (see GameEngine's passers-by).
    if (!closest && this.enabled) closest = this.passerBy?.(pos) ?? null;
    if (closest !== this.nearbyId) {
      this.nearbyId = closest;
      this.bridge.emit("npcNearby", closest);
    }
  }
}

/** A headshop's keeper: stands in his shop, behind its counter (inside its solid), talked to over it. */
function standsInside(id: string): boolean {
  return placeKindOf(id) === "weapons";
}

/** How fast a walking NPC goes (m/s): an easy stroll. */
const NPC_WALK_SPEED = 1.25;

/** Models load this close to the player or the camera's focus — a little beyond where they're switched on (see isNear). */
const NPC_LOAD_RADIUS = CHARACTER_ACTIVE_RADIUS * 1.3 + 30;

function isWithin(p: { x: number; z: number }, to: Vector3, r: number): boolean {
  return Math.abs(p.x - to.x) < r && Math.abs(p.z - to.z) < r;
}

/** Within the active radius on both axes (like the crowd's check), with a little slack once switched off so nobody flickers at the edge. */
function isNear(p: { x: number; z: number }, to: Vector3, wasFar: boolean): boolean {
  const r = CHARACTER_ACTIVE_RADIUS * 1.3 - (wasFar ? 5 : 0);
  return Math.abs(p.x - to.x) < r && Math.abs(p.z - to.z) < r;
}
