// src/babylon/cutscenes/CutsceneActors.ts
// The cast of one cutscene (CutsceneDefinition.actors): loads every actor
// with the animations the scene will use before it starts, then carries
// out what the timeline tells them — play an animation, walk or run to a
// spot, turn, leave — and removes them all when the scene ends. A walk goes
// round whatever's solid in the way (a house, a wall), never through it.

import { Scene, ShadowGenerator, Vector3, type AbstractMesh } from "@babylonjs/core";
import { rayBlocked } from "../core/ColliderIndex";
import { SkeletalCharacter } from "../characters/SkeletalCharacter";
import { GhostFigure } from "../characters/GhostFigure";
import type { CharacterSkinId } from "../../content/characters/skins";
import { gripInHand, createWeapon, holdMeleeWeapon, type WeaponHandle } from "../combat/Weapons";
import { DEATH_REST_HEIGHT, SETTLE_BONES } from "../combat/Enemy";
import { LINE_GESTURES as LINE_GESTURE_LIST, type HumanoidAnimation } from "../../content/animations/humanoidAnimations";
import { sampleGroundHeight } from "../world/TerrainBuilder";
import type { CutsceneActor, CutsceneDefinition, CutsceneEvent, Spot } from "./types";

/** How long to wait for the cast to load before starting anyway (a missing actor beats a frozen game). */
const LOAD_TIMEOUT_MS = 6000;
/** Turning speed while walking (radians per second). */
const TURN_SPEED = 7;
/** The fastest an actor walks or runs (m/s) — a walk that has to go the long way round takes longer rather than turning into a sprint. */
const MAX_WALK_SPEED = 2.2;
const MAX_RUN_SPEED = 5.8;
/** How far either side of its line a walk needs clear (about a body's width). */
const BODY_HALF_WIDTH = 0.45;
/** Sideways steps tried for a way round something in the way (metres either side). */
const DETOURS = [3, 5, 8, 12, 17, 24];

interface Walk {
  /** The way, corner to corner: from where they stood to where they're going. */
  points: Spot[];
  length: number;
  seconds: number;
  elapsed: number;
  then: HumanoidAnimation;
}

/** Solid things a walk keeps out of (the Budmobile parks and moves; it's not in the way of a scene). */
const isSolid = (m: AbstractMesh) => m.checkCollisions && !m.name.toLowerCase().includes("budmobile");

interface Actor {
  def: CutsceneActor;
  character: SkeletalCharacter | null;
  /** The Haze Ruins' ghost, in place of a character (skin "ghost"). */
  ghost: GhostFigure | null;
  position: Vector3;
  yaw: number;
  walk: Walk | null;
  /** What it's playing now. */
  anim: HumanoidAnimation;
  /** Talking because it has the line (see speaking) — not because the timeline said so. */
  autoTalking: boolean;
  /** Its lines so far. */
  lines: number;
  /** The few talking clips it has this scene (see TALK_CLIPS), how long the one playing has left (s), and how long till it goes quiet (s; 0: it isn't about to). */
  talkClips: HumanoidAnimation[];
  talkLeft: number;
  quietIn: number;
  /** Turning, unhurried, to face someone (yaw) — a speaker and whoever they're talking to. */
  turnTo: number | null;
  /** What they hold (CutsceneActor.weapon). */
  weapon: WeaponHandle | null;
  /** How long it's been falling or lying dead (s; see settle). */
  dead: number;
  /** Reacting to someone else's line (a nod, a start, a sad look): how long till it's back to standing (s; 0: it isn't). */
  reactLeft: number;
  /** Seconds a scene's own "act" still holds over the automatic line gestures (the scene's choreography wins). */
  scripted: number;
}

/** The clips someone falls dead in, and how long the body's watched settling onto the ground after (s). */
const DEATH_CLIPS = new Set<HumanoidAnimation>(["fallingBackDeath", "mutantDying", "actDyingKnees", "actDyingGround", "actDeath", "actDeathForward", "actKnockedOut"]);
const DEATH_SETTLE_SECONDS = 3;

/** A fist round a grip: the fingers' bend (about their own X) — the player's own (PlayerController.gripMeleeWeapon). */
const FIST_AXIS = new Vector3(1, 0, 0);

/** Turning to face whoever's speaking (radians per second): unhurried, the way people turn in a conversation. */
const FACE_TURN_SPEED = 3.5;
/** Two people this close are talking to each other (they turn to face). */
const CONVERSATION_RANGE = 5;
/** What an actor can be doing and still take up talking for its line (not walking, fighting, pointing, falling...). */
const CAN_TALK_FROM = new Set<HumanoidAnimation>(["idle", "idle2", "idle3", "talking1", "talking2", "talking3", "talking4"]);
/** The scenes' talking clips: each actor gets TALK_CLIPS_EACH of them at random, one after another for as long as it talks. */
const TALK_CLIPS: HumanoidAnimation[] = Array.from({ length: 13 }, (_, i) => `cutsceneTalking${i + 2}` as HumanoidAnimation);
const TALK_CLIPS_EACH = 3;
/** A pause this short (s) between one person's lines: they keep gesturing, not back to standing for a moment. */
const QUIET_AFTER = 0.7;
const pickTalkClips = () => [...TALK_CLIPS].sort(() => Math.random() - 0.5).slice(0, TALK_CLIPS_EACH);
const talkingNow = (anim: HumanoidAnimation) => anim.startsWith("cutsceneTalking") || LINE_GESTURES.has(anim);

/**
 * Acting a line out: the gesture its words call for, played as the speaker starts it (then their talking clips carry on) — a nod on a
 * "yes", a shake of the head on a "no", leaning in to whisper, a shrug, pointing the way, shouting and jabbing a finger, tears for the
 * dead. Null: nothing in particular — just talking. (The Mixamo acting pack: see content/animations/humanoidAnimations' "act" clips.)
 */
export function gestureFor(text: string): HumanoidAnimation | null {
  const t = text.trim();
  const l = t.toLowerCase();
  const pick = (list: HumanoidAnimation[]) => list[Math.floor(Math.random() * list.length)];
  if (/\b(whisper|quietly|between us|keep it down|listen close|not a word)\b/.test(l) || /^\(/.test(t)) return "actWhisper";
  if (/\b(ha(ha)+|heh|hah|hahaha)\b/.test(l)) return "actLaughing";
  if (/\b(cry|crying|tears|sob)\b/.test(l)) return "actCrying";
  if (/\b(run|help|monster|mutants?|they'?re coming|save us)\b/.test(l) && /!/.test(t)) return "actTerrified";
  if (/!/.test(t) && /\b[A-Z]{3,}\b/.test(t)) return pick(["actYell", "actYellOut", "actAngryPoint"]);
  if (/!/.test(t) && /\b(you|traitor|how dare|enough|get out|liar|never)\b/.test(l)) return pick(["actAngryGesture", "actAngryPoint", "actArguing"]);
  if (/^(no|never|nope|nah|not)\b/.test(l)) return pick(["actShakeNo", "actShakeAnnoyed", "actDismiss"]);
  if (/^(yes|aye|yeah|yep|of course|right|indeed|agreed|alright|okay|ok|sure|true)\b/.test(l)) return pick(["actNodYes", "actAgree", "actAcknowledge"]);
  if (/\bthank/.test(l)) return "actThankful";
  if (/^(hello|hey|hi|welcome|greetings|good (morning|evening|day|to see you))\b/.test(l)) return pick(["actGreeting", "actWave"]);
  if (/\b(maybe|perhaps|i don'?t know|who knows|dunno|i guess|whatever|no idea)\b/.test(l)) return "actShrug";
  if (/\b(dead|died|dies|gone|killed|murdered|lost (him|her|them)|i'?m sorry|forgive me|grave)\b/.test(l)) return pick(["actSad", "actRejected"]);
  if (/^(\.\.\.|…|hm+|well\b)/.test(l)) return pick(["actThinking", "actNodThoughtful", "actShakeThoughtful"]);
  if (/\b(look|over there|that way|this way|out there|follow me)\b/.test(l)) return "actPointForward";
  if (/!/.test(t)) return pick(["actArguing", "actAngryGesture"]);
  if (t.endsWith("?")) return "actAsk";
  return null;
}

/** How whoever's listening takes a line: a start at a shout, a sad look at bad news, a laugh at a joke, a nod now and then. */
export function reactionFor(text: string): HumanoidAnimation | null {
  const t = text.trim();
  const l = t.toLowerCase();
  if (/!/.test(t) && /\b[A-Z]{3,}\b/.test(t)) return "actSurprised";
  if (/\b(dead|died|dies|gone|killed|murdered|grave)\b/.test(l)) return "actSad";
  if (/\b(ha(ha)+|heh|hah)\b/.test(l)) return "actLaughing";
  if (/\b(monster|mutants?|they'?re coming)\b/.test(l)) return "actLookNervous";
  if (t.endsWith("?")) return Math.random() < 0.5 ? "actThinking" : null;
  return Math.random() < 0.3 ? "actNodThoughtful" : null;
}

/** Every clip gestureFor and reactionFor can ask for — loaded with any scene that has lines (their own small pack). */
const LINE_GESTURES = new Set<HumanoidAnimation>(LINE_GESTURE_LIST);

function yawToward(from: Spot, to: Spot): number {
  return Math.atan2(to.x - from.x, to.z - from.z);
}

export class CutsceneActors {
  private actors = new Map<string, Actor>();
  private disposed = false;

  private gripObserver: ReturnType<Scene["onAfterAnimationsObservable"]["add"]>;

  constructor(
    private scene: Scene,
    private shadows?: ShadowGenerator,
  ) {
    this.gripObserver = scene.onAfterAnimationsObservable.add(() => this.grip());
  }

  /** Loads `def`'s cast; resolves once they're all ready (or after a timeout). */
  async load(def: CutsceneDefinition): Promise<void> {
    const loads = (def.actors ?? []).map(async (a) => {
      const position = new Vector3(a.at.x, sampleGroundHeight(a.at.x, a.at.z), a.at.z);
      const yaw = a.toward ? yawToward(a.at, a.toward) : (a.yaw ?? 0);
      const actor: Actor = {
        def: a,
        character: null,
        ghost: null,
        position,
        yaw,
        walk: null,
        anim: a.anim ?? "idle",
        autoTalking: false,
        lines: 0,
        talkClips: pickTalkClips(),
        talkLeft: 0,
        quietIn: 0,
        turnTo: null,
        weapon: null,
        dead: 0,
        reactLeft: 0,
        scripted: 0,
      };
      this.actors.set(a.id, actor);
      // (A scene with lines: the acting clips too — the speakers act their lines out, the others react; see speaking.)
      const anims = [...animsFor(a, def.events ?? []), ...actor.talkClips, ...(def.captions?.length && a.skin !== "ghost" ? LINE_GESTURES : [])];
      try {
        if (a.skin === "ghost") {
          const ghost = await GhostFigure.create(this.scene);
          if (this.disposed) return ghost.dispose();
          ghost.place(a.at.x, a.at.z, yaw);
          if (!a.absent) ghost.show(true, true);
          actor.ghost = ghost;
          return;
        }
        const character = await SkeletalCharacter.create(this.scene, `actor-${def.id}-${a.id}`, anims, a.skin as CharacterSkinId);
        character.groundFeet = true;
        character.crossFades = true; // (one clip easing into the next: the talking clips above all)
        if (a.scale && a.scale !== 1) {
          character.baseScale = a.scale;
          character.root.scaling.setAll(a.scale);
        }
        if (this.disposed) {
          character.dispose();
          return;
        }
        character.position = position;
        character.setFacing(yaw);
        character.play(a.anim ?? "idle");
        if (a.absent) character.setActive(false);
        if (this.shadows) character.addShadowCasters((m) => this.shadows!.addShadowCaster(m));
        actor.character = character;
        // (Clipper's hands are empty in the scenes — he talks, he doesn't brandish — unless the scene has his blade drawn.)
        const hand = a.weapon && (a.id !== "clipper" || a.drawn) ? character.getHandNode("right") : null;
        if (a.weapon && hand) {
          const weapon = createWeapon(this.scene, a.weapon, `actor-${def.id}-${a.id}`);
          gripInHand(weapon, hand, Math.abs(character.root.scaling.x));
          actor.weapon = weapon;
        }
      } catch (err) {
        console.warn(`Cutscene actor "${a.id}" failed to load:`, err);
      }
    });
    await Promise.race([Promise.all(loads), new Promise((r) => setTimeout(r, LOAD_TIMEOUT_MS))]);
  }

  /** Where an actor's head is (for speech bubbles). */
  headOf(id: string): Vector3 | null {
    const a = this.actors.get(id);
    return a ? a.position : null;
  }

  /** Carries out an actor event from the timeline. */
  handle(event: CutsceneEvent) {
    if (!("actor" in event) || !event.actor) return;
    const a = this.actors.get(event.actor);
    if (!a) return;
    switch (event.type) {
      case "act":
        a.scripted = 0.75;
        a.walk = null;
        a.autoTalking = false;
        a.anim = event.anim;
        a.dead = 0;
        a.character?.play(event.anim, event.loop ?? !isOneShot(event.anim));
        // (A line's gesture, given by the scene: played through once — at most a few seconds — then back to standing.)
        a.reactLeft = LINE_GESTURES.has(event.anim) && event.loop === undefined ? Math.max(1.2, Math.min(4.5, a.character?.clipLength(event.anim) ?? 0)) : 0;
        break;
      case "move": {
        const points = this.route({ x: a.position.x, z: a.position.z }, event.to);
        const length = pathLength(points);
        const seconds = Math.max(0.1, event.seconds, length / (event.run ? MAX_RUN_SPEED : MAX_WALK_SPEED));
        a.walk = { points, length, seconds, elapsed: 0, then: event.then ?? "idle" };
        a.autoTalking = false;
        a.turnTo = null;
        a.anim = event.gait ?? (event.run ? "running" : "walkForward");
        a.character?.play(a.anim);
        break;
      }
      case "place":
        a.walk = null;
        a.turnTo = null;
        a.position.set(event.to.x, sampleGroundHeight(event.to.x, event.to.z), event.to.z);
        if (event.toward) a.yaw = yawToward(event.to, event.toward);
        if (a.character) {
          a.character.position = a.position;
          a.character.setFacing(a.yaw);
          a.character.play("idle");
        }
        a.anim = "idle";
        break;
      case "face": {
        // Turned to it, not snapped round: a head-and-shoulders turn over a moment (see the update's turnTo). Mid-walk, at once.
        const yaw = event.toward ? yawToward(a.position, event.toward) : (event.yaw ?? a.yaw);
        if (a.walk || !a.character) {
          a.yaw = yaw;
          a.turnTo = null;
          a.character?.setFacing(a.yaw);
        } else a.turnTo = yaw;
        break;
      }
      case "hide":
        a.character?.setActive(false);
        a.ghost?.show(false);
        break;
      case "appear":
        a.character?.setActive(true);
        a.ghost?.show(true);
        break;
    }
  }

  update(dt: number) {
    for (const a of this.actors.values()) {
      const w = a.walk;
      if (w) {
        w.elapsed += dt;
        const t = Math.min(1, w.elapsed / w.seconds);
        const { at, heading } = alongPath(w.points, w.length * t);
        a.position.set(at.x, sampleGroundHeight(at.x, at.z), at.z);
        // Turn smoothly toward where they're heading.
        const target = heading;
        let delta = target - a.yaw;
        delta = Math.atan2(Math.sin(delta), Math.cos(delta));
        a.yaw += Math.sign(delta) * Math.min(Math.abs(delta), TURN_SPEED * dt);
        a.character?.setFacing(a.yaw);
        if (a.character) a.character.position = a.position;
        if (t >= 1) {
          a.walk = null;
          a.anim = w.then;
          a.character?.play(w.then, !isOneShot(w.then));
        }
      } else if (a.turnTo !== null) {
        let delta = a.turnTo - a.yaw;
        delta = Math.atan2(Math.sin(delta), Math.cos(delta));
        a.yaw += Math.sign(delta) * Math.min(Math.abs(delta), FACE_TURN_SPEED * dt);
        if (Math.abs(delta) < 0.01) a.turnTo = null;
        a.character?.setFacing(a.yaw);
      }
      this.talk(a, dt);
      this.react(a, dt);
      this.settle(a, dt);
      a.character?.update(dt);
      if (a.ghost) {
        a.ghost.place(a.position.x, a.position.z, a.yaw);
        a.ghost.update(dt);
      }
    }
  }

  /** Whoever's talking: one of its talking clips after another, at random, the longer it talks the more of them; and quiet again a moment after its line. */
  private talk(a: Actor, dt: number) {
    if (!a.autoTalking) return;
    if (a.quietIn > 0) {
      a.quietIn -= dt;
      if (a.quietIn <= 0) {
        a.quietIn = 0;
        a.autoTalking = false;
        a.anim = "idle";
        a.character?.play("idle");
        return;
      }
    }
    a.talkLeft -= dt;
    if (a.talkLeft <= 0) this.nextTalkClip(a);
  }

  /** A listener's reaction played out: back to standing once it's done. */
  private react(a: Actor, dt: number) {
    if (a.scripted > 0) a.scripted -= dt;
    if (a.reactLeft <= 0) return;
    a.reactLeft -= dt;
    if (a.reactLeft > 0 || a.autoTalking || a.walk) return;
    a.reactLeft = 0;
    if (LINE_GESTURES.has(a.anim)) {
      a.anim = "idle";
      a.character?.play("idle");
    }
  }

  private nextTalkClip(a: Actor) {
    const character = a.character;
    if (!character) return;
    const clips = a.talkClips.filter((c) => c !== a.anim && character.clipLength(c) > 0);
    const clip = clips[Math.floor(Math.random() * clips.length)];
    // (Not in — an older save of the packs: the plain talking clip, on a loop.)
    if (!clip) {
      a.anim = "talking1";
      a.talkLeft = 1e9;
      character.play("talking1");
      return;
    }
    a.anim = clip;
    a.talkLeft = Math.max(0.8, character.clipLength(clip) - 0.3); // (the next one eases in over the end of this one)
    character.play(clip, false);
  }

  /**
   * Someone falling dead: the body down onto the ground as it falls — its lowest point kept on the ground under it, as a foe's is
   * (Enemy.updateDeath). The death clips hold the hips at standing height: the body lay in the air (a giant knight's well up).
   */
  private settle(a: Actor, dt: number) {
    if (!a.character || !DEATH_CLIPS.has(a.anim) || a.walk) return;
    if (a.character.groundFeet) a.character.groundFeet = false; // (lying, not standing: no feet to keep on the ground)
    a.dead += dt;
    if (a.dead > DEATH_SETTLE_SECONDS) return;
    const low = a.character.lowestBone(SETTLE_BONES);
    if (low === null) return;
    const gap = low - (sampleGroundHeight(a.position.x, a.position.z) + DEATH_REST_HEIGHT * a.character.baseScale);
    // (Down freely, up only a little — a body never springs off the ground.)
    a.position.y -= Math.max(-0.05, gap) * Math.min(1, dt * 10);
    a.character.position = a.position;
  }

  /** After the animations each frame: a held weapon at rest at its usual angle (in a swing it follows the hand), the hand closed round it. */
  private grip() {
    for (const a of this.actors.values()) {
      if (!a.weapon || !a.character) continue;
      const hand = a.character.getHandNode("right");
      if (hand && !a.anim.startsWith("melee")) holdMeleeWeapon(a.weapon.root, hand, a.yaw);
      a.character.curlFingers("Right", FIST_AXIS, 1.4, FIST_AXIS, 0.6);
    }
  }

  /**
   * The way from `from` to `to` round anything solid: straight if it's
   * clear, else through one or two corner points out to the side (the
   * shortest of those that are clear). If nothing clear turns up, straight.
   */
  private route(from: Spot, to: Spot): Spot[] {
    if (this.clear(from, to)) return [from, to];
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const len = Math.hypot(dx, dz) || 1;
    const sx = -dz / len;
    const sz = dx / len;
    let best: Spot[] | null = null;
    let bestLength = Infinity;
    const consider = (path: Spot[]) => {
      const l = pathLength(path);
      if (l >= bestLength) return;
      for (let i = 0; i < path.length - 1; i++) if (!this.clear(path[i], path[i + 1])) return;
      best = path;
      bestLength = l;
    };
    for (const d of DETOURS) {
      for (const side of [1, -1]) {
        const o = { x: sx * d * side, z: sz * d * side };
        // One corner halfway along, or two (round the near and far ends of what's in the way).
        consider([from, { x: from.x + dx * 0.5 + o.x, z: from.z + dz * 0.5 + o.z }, to]);
        consider([from, { x: from.x + dx * 0.2 + o.x, z: from.z + dz * 0.2 + o.z }, { x: from.x + dx * 0.8 + o.x, z: from.z + dz * 0.8 + o.z }, to]);
        consider([from, { x: from.x + o.x, z: from.z + o.z }, { x: to.x + o.x, z: to.z + o.z }, to]);
      }
      if (best) break; // the nearest way round wins
    }
    return best ?? [from, to];
  }

  /** Whether a body can walk straight from a to b (three rays at hip height: its middle and both sides). */
  private clear(a: Spot, b: Spot): boolean {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) return true;
    const dir = new Vector3(dx / len, 0, dz / len);
    const sx = -dir.z * BODY_HALF_WIDTH;
    const sz = dir.x * BODY_HALF_WIDTH;
    for (const k of [0, 1, -1]) {
      const ox = a.x + sx * k;
      const oz = a.z + sz * k;
      const origin = new Vector3(ox, Math.max(sampleGroundHeight(ox, oz), sampleGroundHeight(ox + dx, oz + dz)) + 0.9, oz);
      if (rayBlocked(this.scene, origin, dir, len, isSolid)) return false;
    }
    return true;
  }

  /** Where an actor called `name` is (a speaker's name from the captions — "Tim Kush" finds the actor "tim"). */
  findByName(name: string): Vector3 | null {
    return this.actorNamed(name)?.position ?? null;
  }

  private actorNamed(name: string): Actor | null {
    const key = name.toLowerCase().replace(/[^a-z]/g, "");
    const first =
      name
        .toLowerCase()
        .split(/\s+/)[0]
        ?.replace(/[^a-z]/g, "") ?? "";
    for (const a of this.actors.values()) {
      if (!a.character && !a.ghost) continue;
      const id = a.def.id.toLowerCase().replace(/[^a-z]/g, "");
      // ("The Dude" finds "dude", "Queen Chantal" finds "chantal", "King Doobie El Hashish" finds "doobie": the name may lead with a
      // title, and trail a surname.)
      if (id === first || key.startsWith(id) || (first.length >= 3 && id.startsWith(first)) || (id.length >= 4 && key.endsWith(id)) || (id.length >= 5 && key.includes(id))) return a;
    }
    return null;
  }

  /**
   * Whoever has the line now (a caption's speaker; null: nobody) talks — its talking clips one after another (see talk) — and whoever
   * just finished goes quiet again a moment later. Someone in the middle of something else (walking, fighting, pointing) carries on with that. Two people
   * talking face to face: they turn to each other.
   */
  speaking(name: string | null, listenerName?: string, text?: string) {
    const speaker = name ? this.actorNamed(name) : null;
    for (const a of this.actors.values()) if (a.ghost) a.ghost.speaking = a === speaker;
    for (const a of this.actors.values()) {
      if (a === speaker) continue;
      // (Someone else has the line: quiet at once. Nobody has: a moment's grace — it may be only a breath between its lines.)
      if (a.autoTalking && speaker) a.quietIn = 0.01;
      else if (a.autoTalking && a.quietIn <= 0) a.quietIn = QUIET_AFTER;
    }
    if (!speaker || speaker.walk || speaker.scripted > 0 || !(CAN_TALK_FROM.has(speaker.anim) || talkingNow(speaker.anim))) return;
    speaker.quietIn = 0;
    speaker.lines++;
    if (!speaker.autoTalking || !talkingNow(speaker.anim)) {
      speaker.autoTalking = true;
      this.nextTalkClip(speaker);
    }
    // The line acted out: the gesture its words call for, first — their talking carries on after it.
    const gesture = text ? gestureFor(text) : null;
    const character = speaker.character;
    if (gesture && character && character.clipLength(gesture) > 0) {
      speaker.reactLeft = 0;
      speaker.anim = gesture;
      speaker.talkLeft = Math.max(0.9, Math.min(4.5, character.clipLength(gesture) - 0.3));
      character.play(gesture, false);
    }
    // Face to face with whoever the line is said to — or the nearest other (not walking) actor, if close enough to be talking to each other.
    let listener: Actor | null = listenerName ? this.actorNamed(listenerName) : null;
    let nearest = listener ? 0 : CONVERSATION_RANGE;
    for (const a of listener ? [] : this.actors.values()) {
      if (a === speaker || (!a.character && !a.ghost) || a.walk) continue;
      const d = Math.hypot(a.position.x - speaker.position.x, a.position.z - speaker.position.z);
      if (d > 0.6 && d < nearest) {
        nearest = d;
        listener = a;
      }
    }
    if (listener) {
      speaker.turnTo = yawToward(speaker.position, listener.position);
      if (CAN_TALK_FROM.has(listener.anim) || talkingNow(listener.anim)) listener.turnTo = yawToward(listener.position, speaker.position);
      // And they take it in: a start, a sad look, a laugh, a thoughtful nod.
      const reaction = text ? reactionFor(text) : null;
      const lc = listener.character;
      if (reaction && lc && listener.scripted <= 0 && !listener.autoTalking && !listener.walk && CAN_TALK_FROM.has(listener.anim) && lc.clipLength(reaction) > 0) {
        listener.anim = reaction;
        listener.reactLeft = Math.min(4, lc.clipLength(reaction));
        lc.play(reaction, false);
      }
    }
  }

  /** How tall the actor called `name` stands, × a person (a 3 m knight: about 1.7), if they're in the scene. */
  scaleByName(name: string): number | null {
    const a = this.actorNamed(name);
    return a?.ghost ? 1.35 : (a?.character?.baseScale ?? null);
  }

  /** Which way the actor called `name` faces (see findByName). */
  facingByName(name: string): number | null {
    const at = this.findByName(name);
    if (!at) return null;
    for (const a of this.actors.values()) if (a.position === at) return a.yaw;
    return null;
  }

  /** Where every actor in the scene is standing. */
  positions(): Vector3[] {
    return [...this.actors.values()].filter((a) => a.character || a.ghost).map((a) => a.position);
  }

  dispose() {
    this.disposed = true;
    this.scene.onAfterAnimationsObservable.remove(this.gripObserver);
    for (const a of this.actors.values()) {
      a.weapon?.dispose();
      a.character?.dispose();
      a.ghost?.dispose();
    }
    this.actors.clear();
  }
}

function pathLength(points: Spot[]): number {
  let l = 0;
  for (let i = 0; i < points.length - 1; i++) l += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].z - points[i].z);
  return l;
}

/** The point `distance` along a path, and the way it's heading there. */
function alongPath(points: Spot[], distance: number): { at: Spot; heading: number } {
  let left = distance;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const seg = Math.hypot(b.x - a.x, b.z - a.z);
    if (left <= seg || i === points.length - 2) {
      const t = seg > 0 ? Math.min(1, left / seg) : 1;
      return { at: { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }, heading: yawToward(a, b) };
    }
    left -= seg;
  }
  return { at: points[points.length - 1], heading: 0 };
}

/** Clips that play once and hold their last pose (a death, a punch, getting up). */
/** The acting clips that play once and hold their last pose (kneeling down, dying, getting up…); the rest (a kneel held, sitting, sleeping, smoking) loop. */
const ACT_ONE_SHOTS = new Set<HumanoidAnimation>([
  "actKneelDown", "actKneelUp", "actFormalBow", "actPickUp", "actExamine", "actStab", "actDyingKnees", "actDyingGround", "actDeath", "actDeathForward",
  "actKnockedOut", "actGetUp", "actOpenDoor", "actWalkInDoor", "actThrow", "actLightUp", "actSalute", "actWave", "actGreeting", "actThankful",
  "actHandshakeA", "actHandshakeB", "actKiss", "actBlowKiss", "actRally", "actClap",
]);

function isOneShot(anim: HumanoidAnimation): boolean {
  return (
    ACT_ONE_SHOTS.has(anim) ||
    anim.startsWith("defeat") ||
    anim === "reactConeDeath" ||
    anim === "reactBow" ||
    anim === "reactPointing" ||
    anim === "fallingBackDeath" ||
    anim === "kipUp" ||
    anim === "headHit" ||
    anim === "punching" ||
    anim === "hookPunch" ||
    anim.startsWith("melee") ||
    anim === "point" ||
    anim === "jumping"
  );
}

/** Every animation an actor will need in this scene, so all of them load up front. */
function animsFor(actor: CutsceneActor, events: CutsceneEvent[]): HumanoidAnimation[] {
  // (Everyone can talk: see speaking.)
  const set = new Set<HumanoidAnimation>(["idle", "talking1", "talking2", "talking3", "talking4", actor.anim ?? "idle"]);
  for (const e of events) {
    if (!("actor" in e) || e.actor !== actor.id) continue;
    if (e.type === "act") set.add(e.anim);
    if (e.type === "move") {
      set.add(e.gait ?? (e.run ? "running" : "walkForward"));
      if (e.then) set.add(e.then);
    }
  }
  return [...set];
}
