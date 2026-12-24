// src/babylon/cutscenes/CutsceneDirector.ts
// Plays camera cutscenes. A cutscene (content/cutscenes/) is a duration
// plus a function giving the camera's orbit pose at each moment, ending
// on the gameplay camera's own pose — so when it finishes, control is
// handed back with the camera exactly where gameplay expects it, with no
// jump. While one plays, GameEngine keeps player input off and React
// hides the HUD (the cutsceneChanged event).
//
// Two things on top of each shot's own camera:
//  - While someone speaks a line, the camera comes in to them the way a
//    cinematic does (World of Warcraft, RuneScape): over the shoulder of
//    whoever they're talking to, at eye height, easing in a little through
//    the line — and back out to the shot when the talking stops. It keeps
//    to one side of the two of them, so a back-and-forth cuts between
//    matching shoulders rather than jumping across.
//  - It never ends up inside a house or under the ground: something solid
//    between it and what it's looking at pulls it in in front of it.

import { ArcRotateCamera, Ray, Vector3, type AbstractMesh } from "@babylonjs/core";
import { rayHitDistance } from "../core/ColliderIndex";
import { sampleGroundHeight } from "../world/TerrainBuilder";
import type { EventBridge } from "../core/EventBridge";
import type { CutsceneCaption, CutsceneDefinition, CutsceneEvent, OrbitPose } from "./types";

export type { CutsceneCaption, CutsceneDefinition, CutsceneEvent, OrbitPose } from "./types";

/** Longest step a single frame may advance a cutscene, so a loading hitch doesn't skip half of it. */
const MAX_STEP_SECONDS = 1 / 30;
/** How long the camera takes to come in to a speaker, or go back out to the shot (seconds). */
const CONVERSATION_EASE = 0.7;
/** The last share of a cutscene that glides into the gameplay camera (shots/handover.ts): the camera is back on the shot by then. */
const HANDOVER_SHARE = 0.16;
/** A listener this close gets the over-the-shoulder shot; further, a close shot of the speaker from their side (metres). */
const LISTENER_RANGE = 6;
/** Eye height, and where the camera looks on a speaker (a little under the eyes). */
const EYE_HEIGHT = 1.7;
const FACE_HEIGHT = 1.5;
/** How far the camera stays off a wall it would otherwise be inside, and above the ground. */
const WALL_MARGIN = 0.45;
/** How fast the camera goes back out once the wall that pulled it in is gone (m/s). */
const PULL_RELEASE = 4;
const GROUND_MARGIN = 0.6;
/** A shot's look-at point moving this far in one frame is a cut to another place (metres). */
const CUT_DISTANCE = 40;
/**
 * How quickly the camera as shown follows where the shot (and the close-ups) put it, per second: the last smoothing over everything
 * — a speaker's bob, a wall it's pulled in front of, the ground it's lifted over — so it pans and settles, never hums or twitches.
 */
const CAMERA_SMOOTH = 3.4;
/** A pause between lines this short (s) holds the speaker's angle — no cut out to the scene's shot and back. */
const HOLD_BETWEEN_LINES = 1.4;
/** From one frame to the next the camera moving this far (m), or its view turning this much (radians), is a cut. */
const JUMP_DISTANCE = 2.6;
const JUMP_TURN = 0.5;

/** Whether `b` is a cut away from `a` (see JUMP_DISTANCE). */
function isJump(a: OrbitPose, b: OrbitPose): boolean {
  const pa = positionOf(a);
  const pb = positionOf(b);
  if (Vector3.Distance(pa, pb) > JUMP_DISTANCE) return true;
  const da = a.target.subtract(pa).normalize();
  const db = b.target.subtract(pb).normalize();
  return Math.acos(Math.max(-1, Math.min(1, Vector3.Dot(da, db)))) > JUMP_TURN;
}

/** What the director needs to know about the scene to frame a speaker. */
export interface CutsceneStage {
  /** Where the character speaking as `name` stands (feet), if they're in the scene. */
  speaker(name: string): Vector3 | null;
  /** How tall they stand, × a person (a giant knight: over 2), if that's known — so a close shot finds their face. */
  scale?(name: string): number | null;
  /** Which way they face (yaw, atan2(dx, dz)), if that's known. */
  facing(name: string): number | null;
  /** Everyone standing in the scene. */
  people(): Vector3[];
  /** Who has the line now (a caption's speaker), or nobody — so they can be seen to speak. */
  onSpeaker?(name: string | null, listener?: string, text?: string): void;
}

/** What the camera can't be inside: houses, walls, rock — not a tree trunk (a wide shot would lurch in at every one) nor the Budmobile. */
// (Not only what has collisions: a building's merged walls, its roof, a landmark's drawn parts too — the camera's never to end up inside
// any of it. People, plants, effects and the ground are left out: the ground's handled on its own, below.)
const PASS_THROUGH =
  /^(wilds|grass|tree|crowd|npc|story-|player|cutscene|actor|magic|fire|ice|sorcery|element|arena|objective|terrain|water|sky|moon|night|horizon)|budmobile|particle|shadow|marker|label/i;
const isSolid = (m: AbstractMesh) => m.checkCollisions && !m.name.startsWith("wilds-collider") && !m.name.toLowerCase().includes("budmobile");
/** What's drawn solid but has no collisions (whatever still holds its shape to test a ray against). */
const isDrawnSolid = (m: AbstractMesh) => !m.checkCollisions && !PASS_THROUGH.test(m.name) && m.isVisible && m.isEnabled() && m.visibility > 0.5 && !m.skeleton && m.getTotalVertices() > 0;
/** A hit this close to what the camera looks at means the look-at point itself is inside something (a landmark's middle): ignored. */
const EMBEDDED = 1.2;

/** The angles a line can be framed from (see frameSpeaker; which, by the line's mood — see shotFor). */
type Shot = "shoulder" | "close" | "side" | "low" | "wide";
/** A speaker going on this long (s) in one angle gets a cut to another mid-speech, as a film would. */
const LONG_TAKE = 6.5;
/** Every how many frames the camera tests itself against what's drawn without collisions (see apply). */
const DRAWN_TEST_EVERY = 4;

/** A character's introduction: the camera's flight to them (s), how long it holds on them, and how far off it stops (m). */
const INTRO_FLY = 0.75;
const INTRO_HOLD = 2.5;
const INTRO_RADIUS = 2.6;

export class CutsceneDirector {
  private current: CutsceneDefinition | null = null;
  private end: OrbitPose | null = null;
  private elapsed = 0;
  /** A character's introduction under way (the scene's clock held meanwhile). */
  private intro: { t: number; from: OrbitPose; to: OrbitPose } | null = null;
  private running = false;
  private onFinished: (() => void) | null = null;
  private caption: CutsceneCaption | null = null;
  /** Events not fired yet in the current cutscene. */
  private pendingEvents: CutsceneEvent[] = [];
  private stage: CutsceneStage | null = null;
  /** The speaker the camera's on now (a run of their lines), when it began, how long it goes on, and its latest line. */
  private run: { speaker: string; start: number; length: number; line: CutsceneCaption; lastLineEnd: number } | null = null;
  /** The angle the current speaker's run is framed from, and when that angle began (s). */
  private shotKind: Shot = "shoulder";
  private shotSince = 0;
  /** The pose before smoothing last frame (a big jump from it is a cut, not something to glide across). */
  private lastRaw: OrbitPose | null = null;
  /** Where the shot looked last frame (a big jump is a cut). */
  private lastShotTarget: Vector3 | null = null;
  /** Which side of the speaker and listener the camera keeps to, per pair ("a|b" -> +1/-1). */
  private sides = new Map<string, number>();
  /** How far in walls are pulling the camera (metres) — eased back out, so it doesn't snap. */
  private pull = 0;
  /** The camera as last shown (position and target), eased toward each frame's pose — null right after a cut. */
  private shown: { pos: Vector3; target: Vector3 } | null = null;
  /** The last test against what's drawn but not solid (see apply), and frames since. */
  private drawnHit: number | null = null;
  private drawnTick = 0;
  /** The camera's zoom/tilt limits, lifted while a cutscene plays (a shot can go far beyond gameplay's range) and put back after. */
  private savedLimits: { lowerRadius: number | null; upperRadius: number | null; lowerBeta: number | null; upperBeta: number | null } | null = null;

  constructor(
    private camera: ArcRotateCamera,
    private bridge: EventBridge,
    /** Carries out timeline events (GameEngine knows how to fade, play sounds, set flags...). */
    private onEvent: (event: CutsceneEvent) => void = () => {},
  ) {}

  /** How to find the people in a scene (GameEngine: the cast, the NPCs, the player). */
  setStage(stage: CutsceneStage) {
    this.stage = stage;
  }

  isActive(): boolean {
    return this.current !== null;
  }

  /**
   * Starts `def`, ending on `end`. The camera jumps to the first frame
   * now; the cutscene itself only starts moving once begin() is called
   * (so it can wait for the world to finish loading).
   */
  prepare(def: CutsceneDefinition, end: OrbitPose, onFinished?: () => void) {
    this.current = def;
    this.end = { ...end, target: end.target.clone() };
    this.elapsed = 0;
    this.pendingEvents = [...(def.events ?? [])].sort((a, b) => a.at - b.at);
    this.run = null;
    this.shotKind = "shoulder";
    this.lastRaw = null;
    this.lastShotTarget = null;
    this.shown = null;
    this.sides.clear();
    this.pull = 0;
    this.running = false;
    this.onFinished = onFinished ?? null;
    if (!this.savedLimits) {
      const c = this.camera;
      this.savedLimits = { lowerRadius: c.lowerRadiusLimit, upperRadius: c.upperRadiusLimit, lowerBeta: c.lowerBetaLimit, upperBeta: c.upperBetaLimit };
      c.lowerRadiusLimit = null;
      c.upperRadiusLimit = null;
      c.lowerBetaLimit = 0.01;
      c.upperBetaLimit = Math.PI - 0.01;
    }
    this.apply(def.camera(0, this.end));
    this.bridge.emit("cutsceneChanged", { id: def.id, active: true, letterbox: def.letterbox, skippable: def.skippable });
  }

  begin() {
    if (this.current) this.running = true;
  }

  skip() {
    if (this.current?.skippable) this.finish();
  }

  isAerial(): boolean {
    return !!this.current?.aerial;
  }

  /** The scene held and the camera flying in front of `head`, `name` and `title` on the screen (see the "intro" event). */
  startIntro(head: Vector3, name: string, title: string) {
    const c = this.camera;
    const from = { alpha: c.alpha, beta: c.beta, radius: c.radius, target: c.target.clone() };
    const target = head.add(new Vector3(0, 1.5, 0));
    // (Straight at them from where the camera is, levelling out at their face.)
    const flat = c.position.subtract(target);
    this.intro = { t: 0, from, to: { alpha: Math.atan2(flat.z, flat.x), beta: 1.52, radius: INTRO_RADIUS, target } };
    this.bridge.emit("characterIntro", { name, title });
  }

  private endIntro() {
    if (!this.intro) return;
    this.intro = null;
    this.lastRaw = null;
    this.run = null;
    this.shown = null;
    this.pull = 0;
    this.bridge.emit("characterIntro", null);
  }

  /**
   * On to the next line (a click or tap while someone's speaking): the line now ends at once — whatever was due by its end happens —
   * and the scene runs on from there.
   */
  advanceLine() {
    const line = this.caption;
    if (!this.current || !this.running || !line || line.to <= this.elapsed) return;
    if (this.intro) return;
    this.elapsed = line.to;
    this.fireEvents(this.elapsed);
    this.updateCaption();
  }

  update(dt: number) {
    if (!this.current || !this.end || !this.running) return;
    if (this.intro) {
      const I = this.intro;
      I.t += Math.min(dt, MAX_STEP_SECONDS);
      const u = Math.min(1, I.t / INTRO_FLY);
      const e = 1 - (1 - u) ** 3;
      let turn = I.to.alpha - I.from.alpha;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      // (A slow push-in once it's there.)
      const push = Math.max(0, I.t - INTRO_FLY) * 0.05;
      this.apply(
        {
          alpha: I.from.alpha + turn * e,
          beta: I.from.beta + (I.to.beta - I.from.beta) * e,
          radius: I.from.radius + (I.to.radius - I.from.radius) * e - push,
          target: Vector3.Lerp(I.from.target, I.to.target, e),
        },
        0,
      );
      if (I.t >= INTRO_FLY + INTRO_HOLD) this.endIntro();
      return;
    }
    this.elapsed += Math.min(dt, MAX_STEP_SECONDS);
    const t = Math.min(1, this.elapsed / this.current.durationSeconds);
    this.updateCaption();
    this.fireEvents(this.elapsed);
    if (this.intro) return;
    if (t >= 1) {
      this.finish();
      return;
    }
    const shot = this.current.camera(t, this.end);
    // A cut to somewhere else entirely (a flashback, another village): no glide across the map — the close-ups start over there.
    if (this.lastShotTarget && Vector3.Distance(this.lastShotTarget, shot.target) > CUT_DISTANCE) {
      this.run = null;
      this.shown = null;
      this.pull = 0;
    }
    this.lastShotTarget = shot.target.clone();
    const { pose, cut } = this.withConversation(shot, t);
    // A jump in the pose from one frame to the next (one shot of a sequence to the next, a new angle on a speaker) is a cut: shown as
    // one — the camera there at once — not smoothed into a swing across between the two.
    const jumped = this.lastRaw !== null && isJump(this.lastRaw, pose);
    this.lastRaw = { ...pose, target: pose.target.clone() };
    if (cut || jumped) this.pull = 0;
    this.apply(pose, cut || jumped ? 0 : dt);
  }

  /**
   * The shot — or, while someone's speaking, a framing of them, as a film cuts a conversation: each change of speaker a cut to a new
   * angle (over the listener's shoulder, a close-up, side-on, low, wide — see SHOT_ORDER), held while the same person speaks on and
   * through the short pauses between lines, with only a slow push-in or drift inside it. In to the conversation from the scene's own
   * shot, and back out to it, are cuts too — never a swing across between angles.
   */
  private withConversation(shot: OrbitPose, t: number): { pose: OrbitPose; cut: boolean } {
    if (this.current?.kind !== "story" || this.current.conversationCamera === false) return { pose: shot, cut: false };
    const duration = Math.max(1, this.current.durationSeconds);
    const handover = this.current.handoverSeconds ?? HANDOVER_SHARE * duration;
    const until = 1 - (handover + CONVERSATION_EASE) / duration;
    let line = this.caption?.speaker && t < until ? this.caption : null;
    // A short pause between lines (or a narrator's aside) holds the last speaker's angle rather than cutting out and back in.
    if (!line && this.run && t < until && this.elapsed - this.run.lastLineEnd < HOLD_BETWEEN_LINES) line = this.run.line;
    const framing = line ? this.frameSpeaker(line, shot) : null;
    let cut = false;
    if (!framing) {
      cut = !!this.run; // back out to the scene's own shot
      this.run = null;
      return { pose: shot, cut };
    }
    if (!this.run || this.run.speaker !== line!.speaker) {
      // A new speaker: a cut — to the angle that suits the line (see shotFor).
      cut = true;
      const first = !this.run;
      this.run = { speaker: line!.speaker!, start: this.elapsed, length: this.runLength(line!), line: line!, lastLineEnd: line!.to };
      this.setShot(this.shotFor(line!, first));
    } else {
      // The same speaker on: a new line said hard, or a long take, is a cut to another angle mid-speech; else the angle's held.
      const fresh = this.run.line !== line && this.caption === line;
      if (fresh && (this.elapsed - this.shotSince > LONG_TAKE || (loud(line!.text) && this.shotKind !== "close" && this.shotKind !== "low"))) {
        const next = this.shotFor(line!, false);
        if (next !== this.shotKind) {
          this.run.start = this.elapsed;
          this.run.length = this.runLength(line!);
          this.setShot(next);
          cut = true;
        }
      }
      this.run.line = line!;
      if (this.caption === line) this.run.lastLineEnd = line!.to;
    }
    return { pose: this.frameSpeaker(line!, shot)!, cut };
  }

  private setShot(kind: Shot) {
    this.shotKind = kind;
    this.shotSince = this.elapsed;
  }

  /**
   * The angle a line's framed from — by its mood, as a film's cut: the conversation opened over the listener's shoulder; a line said
   * hard (shouted, a threat, a cry) tight on the face — and, said hard again, from low, looking up at them; a question over the
   * shoulder; a long, calm line side-on or wide, drifting slowly; a hesitant one ("...") close and still. Never the same angle twice
   * running if it can be helped.
   */
  private shotFor(line: CutsceneCaption, first: boolean): Shot {
    const text = line.text.trim();
    let want: Shot[];
    if (first) want = ["shoulder"];
    else if (loud(text)) want = this.shotKind === "close" ? ["low", "close"] : ["close", "low"];
    // (Grief, a confession, a farewell: in close and slow — the face, nothing else.)
    else if (grave(text)) want = ["close", "side"];
    else if (text.startsWith("...") || text.startsWith("…")) want = ["close", "shoulder"];
    else if (text.endsWith("?")) want = ["shoulder", "side"];
    else if (text.length > 85) want = ["side", "wide", "shoulder"];
    else want = ["shoulder", "side", "close"];
    return want.find((k) => k !== this.shotKind) ?? want[0];
  }

  /** How long `line`'s speaker goes on talking from it: it and the lines after it by the same person (with short pauses between). */
  private runLength(line: CutsceneCaption): number {
    const lines = this.current?.captions ?? [];
    let end = line.to;
    for (let i = lines.indexOf(line) + 1; i < lines.length; i++) {
      const next = lines[i];
      if (next.speaker && next.speaker !== line.speaker) break;
      if (next.from - end > HOLD_BETWEEN_LINES) break;
      end = Math.max(end, next.to);
    }
    return Math.max(1, end - line.from);
  }

  /**
   * The framing for a line — a different angle line by line, as an anime cuts a conversation: over the listener's shoulder, a tight
   * close-up, the speaker side-on, a low angle looking up at them, and a wide shot of the two — and through the line, a slow drift
   * (a dolly in, a slide sideways) so no shot sits still.
   */
  private frameSpeaker(line: CutsceneCaption, shot: OrbitPose): OrbitPose | null {
    const base = this.frameSpeakerBase(line, shot);
    if (!base) return null;
    const kind = this.shotKind;
    // (A giant's shots stand off as much further as they're taller.)
    const tall = this.tallness(line.speaker);
    // Through the speaker's whole run of lines (not each line on its own — the angle's held across them).
    const through = this.run ? Math.min(1, Math.max(0, (this.elapsed - this.run.start) / this.run.length)) : 0;
    const face = base.target;
    const cam = positionOf(base);
    const away = cam.subtract(face);
    const flat = new Vector3(away.x, 0, away.z);
    const dist = flat.length() || 1;
    flat.scaleInPlace(1 / dist);
    const side = new Vector3(-flat.z, 0, flat.x);
    const drift = through - 0.5;
    // The line's weight in the camera: said hard, it punches in fast and the frame shakes a little in the hand; grave, it creeps in slow.
    const hard = loud(line.text);
    const sombre = grave(line.text);
    const lineAge = this.elapsed - (this.caption === line ? line.from : this.run?.start ?? this.elapsed);
    const punch = hard ? Math.max(0, 1 - lineAge / 0.35) : 0; // (0.35 s from a little further out, in)
    let pos: Vector3;
    switch (kind) {
      case "close": // tight on the face, pushing in slowly (slower still, and closer, on a grave line; a punch in on a shout)
        pos = face
          .add(flat.scale(((sombre ? 1.45 - 0.45 * through : 1.25 - 0.2 * through) + punch * 0.6) * tall))
          .add(side.scale(0.25 * tall))
          .add(new Vector3(0, 0.08 * tall, 0));
        break;
      case "side": // side-on, sliding a little along
        pos = face
          .add(side.scale(2.3 * tall))
          .add(flat.scale((0.5 + drift * 0.6) * tall))
          .add(new Vector3(0, 0.15 * tall, 0));
        break;
      case "low": // low, looking up at them — they loom
        pos = face
          .add(flat.scale((2.2 - 0.25 * through) * tall))
          .add(side.scale(-0.6 * tall))
          .add(new Vector3(0, -0.95 * tall, 0));
        break;
      case "wide": // further out and higher, the two of them in it, slowly circling
        pos = face
          .add(flat.scale(5.2 * tall))
          .add(side.scale(drift * 2.2 * tall))
          .add(new Vector3(0, 1.2 * tall, 0));
        break;
      default: // the over-the-shoulder shot as worked out, easing a little sideways
        pos = cam.add(side.scale(drift * 0.4));
    }
    if (hard) {
      // (Handheld: a small, quick, uneven sway — never a buzz.)
      const e = this.elapsed;
      const shake = 0.035 * tall * (0.5 + 0.5 * Math.max(0, 1 - lineAge / 2.5));
      pos = pos.add(new Vector3(Math.sin(e * 7.3) * 0.6 + Math.sin(e * 13.1) * 0.4, Math.sin(e * 9.7 + 1) * 0.5, Math.sin(e * 6.1 + 2) * 0.5).scale(shake));
    }
    return poseFrom(pos, face);
  }

  /** How tall the one called `name` stands, × a person (1 when not known; held to a sensible range). */
  private tallness(name: string | undefined): number {
    const scale = name ? this.stage?.scale?.(name) : null;
    return Math.min(3, Math.max(0.7, scale ?? 1));
  }

  private frameSpeakerBase(line: CutsceneCaption, shot: OrbitPose): OrbitPose | null {
    const speaker = this.stage?.speaker(line.speaker!);
    if (!speaker) return null;
    const tall = this.tallness(line.speaker);
    const face = new Vector3(speaker.x, speaker.y + FACE_HEIGHT * tall, speaker.z);
    const shotCamera = positionOf(shot);
    // Through the speaker's run, the camera eases in a little.
    const through = this.run ? Math.min(1, Math.max(0, (this.elapsed - this.run.start) / this.run.length)) : 0;
    const push = 1 - 0.12 * through * through * (3 - 2 * through);
    // Who they're talking to: the one the line names, or else the nearest of the scene's other speakers (not just anyone standing about).
    let listener: Vector3 | null = line.listener ? this.stage!.speaker(line.listener) : null;
    let nearest = listener ? Math.hypot(listener.x - speaker.x, listener.z - speaker.z) : Infinity;
    for (const name of listener ? [] : new Set((this.current?.captions ?? []).map((c) => c.speaker).filter((n): n is string => !!n && n !== line.speaker))) {
      const p = this.stage!.speaker(name);
      if (!p) continue;
      const d = Math.hypot(p.x - speaker.x, p.z - speaker.z);
      if (d > 0.6 && d < nearest) {
        nearest = d;
        listener = p;
      }
    }
    // Further off than a conversation's distance: a close shot of the speaker from the listener's side, rather than over a far shoulder.
    if (listener && nearest > LISTENER_RANGE) {
      const lx = listener.x - speaker.x;
      const lz = listener.z - speaker.z;
      const l = Math.hypot(lx, lz) || 1;
      const dist = 3.2 * push * tall;
      return poseFrom(new Vector3(speaker.x + (lx / l) * dist, speaker.y + EYE_HEIGHT * tall, speaker.z + (lz / l) * dist), face);
    }
    if (listener) {
      const dx = speaker.x - listener.x;
      const dz = speaker.z - listener.z;
      const len = Math.hypot(dx, dz) || 1;
      const fx = dx / len;
      const fz = dz / len;
      // The side of the line between them the camera keeps to: where the shot already was, decided once per pair.
      const pair = [Math.round(speaker.x * 2), Math.round(listener.x * 2)].sort().join("|");
      let side = this.sides.get(pair);
      if (side === undefined) {
        side = Math.sign(fx * (shotCamera.z - listener.z) - fz * (shotCamera.x - listener.x)) || 1;
        this.sides.set(pair, side);
      }
      // Seen from the listener's side, "right" of the line flips with who's speaking: keep the camera on the same side of the pair.
      const rx = -fz * side;
      const rz = fx * side;
      // (A giant speaking: further back, and up toward their face — over the listener's head rather than their shoulder.)
      const back = (1.5 + 1.6 * (tall - 1)) * push;
      const eye = Math.max(listener.y + EYE_HEIGHT, speaker.y + FACE_HEIGHT * tall - 0.9 * (tall - 1));
      const camera = new Vector3(listener.x - fx * back + rx * 0.8, Math.max(eye, Math.max(listener.y, speaker.y) + EYE_HEIGHT) + 0.1, listener.z - fz * back + rz * 0.8);
      return poseFrom(camera, face);
    }
    // Alone: a medium close shot of their face — a little off to the side the shot was on — or, not knowing which way they face, from the shot's side.
    let ox = shotCamera.x - speaker.x;
    let oz = shotCamera.z - speaker.z;
    const yaw = this.stage!.facing(line.speaker!);
    if (yaw !== null) {
      const side = Math.sign(Math.cos(yaw) * ox - Math.sin(yaw) * oz) || 1;
      const a = yaw + side * 0.45;
      ox = Math.sin(a);
      oz = Math.cos(a);
    }
    const ol = Math.hypot(ox, oz) || 1;
    ox /= ol;
    oz /= ol;
    const dist = 3.2 * push * tall;
    return poseFrom(new Vector3(speaker.x + ox * dist, speaker.y + EYE_HEIGHT * tall, speaker.z + oz * dist), face);
  }

  private finish() {
    if (!this.current || !this.end) return;
    // Handed back exactly at the gameplay camera's own distance and angle — not pulled in by a wall or tilted by the ground the scene's
    // last frame happened to meet (play reads the camera's radius as the zoom he wants: kept pulled in, it stayed stuck up close).
    // Its own wall and ground handling takes it from here.
    const end = this.end;
    this.camera.alpha = end.alpha;
    this.camera.beta = end.beta;
    this.camera.radius = end.radius;
    this.camera.setTarget(end.target, false, false, true);
    this.shown = null;
    this.pull = 0;
    this.setCaption(null);
    // Skipped: events still due happen now, so a skip can't lose a story flag (or leave the screen faded).
    this.fireEvents(Infinity);
    if (this.savedLimits) {
      const c = this.camera;
      c.lowerRadiusLimit = this.savedLimits.lowerRadius;
      c.upperRadiusLimit = this.savedLimits.upperRadius;
      c.lowerBetaLimit = this.savedLimits.lowerBeta;
      c.upperBetaLimit = this.savedLimits.upperBeta;
      this.savedLimits = null;
    }
    this.current = null;
    this.end = null;
    this.running = false;
    this.endIntro();
    this.bridge.emit("cutsceneChanged", { id: null, active: false, letterbox: false, skippable: false });
    const done = this.onFinished;
    this.onFinished = null;
    done?.();
  }

  private fireEvents(upTo: number) {
    while (this.pendingEvents.length > 0 && this.pendingEvents[0].at <= upTo) this.onEvent(this.pendingEvents.shift()!);
  }

  private updateCaption() {
    const now = this.elapsed;
    const line = this.current?.captions?.find((c) => now >= c.from && now < c.to) ?? null;
    if (line !== this.caption) this.setCaption(line);
  }

  private setCaption(line: CutsceneCaption | null) {
    this.caption = line;
    this.stage?.onSpeaker?.(line?.speaker ?? null, line?.listener, line?.text);
    this.bridge.emit("cutsceneCaption", line ? { speaker: line.speaker ?? null, text: line.text } : null);
  }

  /**
   * Puts the camera at `pose` — pulled in in front of anything solid
   * between it and its target, and lifted clear of the ground. (`dt`: the
   * pull eases back out over time rather than snapping; none for a cut.)
   */
  private apply(pose: OrbitPose, dt = 0) {
    let { radius, beta } = pose;
    const scene = this.camera.getScene();
    const toCamera = positionOf({ ...pose, radius: 1 }).subtract(pose.target); // unit vector out to the camera
    // (From far up, as an aerial shot sees the land: nothing's "in the way" — brought in for anything along its long line, it ended up inside it.)
    const open = radius > 60;
    const walls = open ? null : rayHitDistance(scene, pose.target, toCamera, radius, isSolid);
    // (What's drawn but not solid is tested every few frames, and on a cut — tested every frame against the whole scene it was a
    // stutter of its own. Between tests the last answer stands; the pull eases anyway.)
    if (open) this.drawnHit = null;
    else if (dt === 0 || ++this.drawnTick >= DRAWN_TEST_EVERY) {
      this.drawnTick = 0;
      const drawn = scene.pickWithRay(new Ray(pose.target, toCamera, radius), isDrawnSolid);
      this.drawnHit = drawn?.hit && drawn.distance > EMBEDDED ? drawn.distance : null;
    }
    const hit = this.drawnHit !== null && (walls === null || this.drawnHit < walls) ? Math.min(this.drawnHit, radius) : walls;
    const blocked = hit !== null && hit > EMBEDDED;
    // How far in the wall pulls it — let go of gradually (a few metres a second) once the wall's out of the way, not at once.
    const needed = blocked ? Math.max(0, radius - Math.max(0.6, hit - WALL_MARGIN)) : 0;
    this.pull = dt > 0 ? Math.max(needed, this.pull - PULL_RELEASE * dt) : needed;
    radius = Math.max(0.6, radius - this.pull);
    // Above the ground: tilt up until the camera clears it.
    for (let i = 0; i < 12; i++) {
      const p = positionOf({ ...pose, radius, beta });
      if (p.y >= sampleGroundHeight(p.x, p.z) + GROUND_MARGIN) break;
      beta = Math.max(0.15, beta - 0.06);
    }
    let final: OrbitPose = { alpha: pose.alpha, beta, radius, target: pose.target };
    // Eased toward it (not on a cut, nor the hand-over's last frame): one steady glide however the pose underneath it jitters.
    if (dt > 0) {
      const pos = positionOf(final);
      if (!this.shown) this.shown = { pos, target: pose.target.clone() };
      else {
        const k = 1 - Math.exp(-Math.min(dt, MAX_STEP_SECONDS) * CAMERA_SMOOTH);
        this.shown.pos = Vector3.Lerp(this.shown.pos, pos, k);
        this.shown.target = Vector3.Lerp(this.shown.target, pose.target, k);
      }
      final = poseFrom(this.shown.pos, this.shown.target);
    } else this.shown = null;
    this.camera.alpha = final.alpha;
    this.camera.beta = final.beta;
    this.camera.radius = final.radius;
    // Keep the given angles — a plain target assignment would recompute them.
    this.camera.setTarget(final.target, false, false, true);
  }
}

/** Where an orbit pose puts the camera. */
function positionOf(pose: OrbitPose): Vector3 {
  const sb = Math.sin(pose.beta);
  return new Vector3(pose.target.x + pose.radius * sb * Math.cos(pose.alpha), pose.target.y + pose.radius * Math.cos(pose.beta), pose.target.z + pose.radius * sb * Math.sin(pose.alpha));
}

/** "Camera here, looking there" as an orbit pose. */
function poseFrom(position: Vector3, lookAt: Vector3): OrbitPose {
  const offset = position.subtract(lookAt);
  const radius = Math.max(0.01, offset.length());
  return { alpha: Math.atan2(offset.z, offset.x), beta: Math.acos(Math.max(-1, Math.min(1, offset.y / radius))), radius, target: lookAt.clone() };
}

/** A line said hard: a shout, a cry, a threat — an exclamation, or a word in capitals. */
/** A line said low and heavy: a death, a grief, a confession, a farewell. */
function grave(text: string): boolean {
  return /\b(dead|died|dies|gone|killed|murdered|grave|sorry|forgive|goodbye|farewell|never see|mother|father|miss (him|her|you))\b/i.test(text) && !/!/.test(text);
}

function loud(text: string): boolean {
  return /!/.test(text) || /\b[A-Z]{3,}\b/.test(text);
}
