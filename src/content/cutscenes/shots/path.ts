// src/content/cutscenes/shots/path.ts
// A camera move along a path: the camera glides smoothly through a list
// of positions while looking at a list of points (a fly-through of a
// street, a push in on a door, a sweep over a valley). Positions and
// look-at points are interpolated with Catmull-Rom splines, so the move
// curves through every key without stopping at them.

import { Vector3 } from "@babylonjs/core";
import type { CutsceneCaption, CutsceneDefinition, CutsceneEvent, CutsceneKind, CutsceneStaging } from "../../../babylon/cutscenes/types";
import { easeInOutSine } from "./easing";
import { HANDOVER_SHARE, poseFromPositions, withHandover } from "./handover";

type Point = { x: number; y: number; z: number };

export interface PathShotOptions extends CutsceneStaging {
  id: string;
  kind?: CutsceneKind;
  seconds: number;
  /** Camera keys: where it is, and what it looks at. At least two. */
  keys: { position: Point; lookAt: Point }[];
  captions?: CutsceneCaption[];
  events?: CutsceneEvent[];
  skippable?: boolean;
  handover?: boolean;
}

function catmullRom(points: Vector3[], t: number): Vector3 {
  const segments = points.length - 1;
  const scaled = Math.min(segments - 1e-6, Math.max(0, t * segments));
  const i = Math.floor(scaled);
  const u = scaled - i;
  const p0 = points[Math.max(0, i - 1)];
  const p1 = points[i];
  const p2 = points[i + 1];
  const p3 = points[Math.min(points.length - 1, i + 2)];
  return Vector3.CatmullRom(p0, p1, p2, p3, u);
}

/**
 * Where along the keys (0..1, each gap between keys an equal share) the camera is when it's `k` of the way along the whole move, by how far
 * it's travelled — so a short gap between two keys and a long one take it at one even pace, rather than it surging and braking at each key.
 * (The look-at point's move counts too, at half weight, for a camera that mostly only turns.)
 */
function evenPace(positions: Vector3[], targets: Vector3[]): (k: number) => number {
  const samples = 40 * (positions.length - 1);
  const at: number[] = [0];
  let lastP = catmullRom(positions, 0);
  let lastT = catmullRom(targets, 0);
  for (let i = 1; i <= samples; i++) {
    const p = catmullRom(positions, i / samples);
    const t = catmullRom(targets, i / samples);
    at.push(at[i - 1] + Vector3.Distance(p, lastP) + 0.5 * Vector3.Distance(t, lastT));
    lastP = p;
    lastT = t;
  }
  const total = at[samples];
  if (total < 1e-4) return (k) => k;
  return (k) => {
    const want = k * total;
    let lo = 0;
    let hi = samples;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (at[mid] < want) lo = mid;
      else hi = mid;
    }
    const span = at[hi] - at[lo];
    return (lo + (span > 1e-6 ? (want - at[lo]) / span : 0)) / samples;
  };
}

export function pathShot(o: PathShotOptions): CutsceneDefinition {
  const positions = o.keys.map((k) => new Vector3(k.position.x, k.position.y, k.position.z));
  const targets = o.keys.map((k) => new Vector3(k.lookAt.x, k.lookAt.y, k.lookAt.z));
  const pace = evenPace(positions, targets);
  return {
    id: o.id,
    kind: o.kind ?? "story",
    durationSeconds: o.seconds,
    letterbox: true,
    skippable: o.skippable ?? true,
    captions: o.captions,
    events: o.events,
    actors: o.actors,
    hideNpcs: o.hideNpcs,
    hidePlayer: o.hidePlayer,
    playerAt: o.playerAt,
    timeOfDay: o.timeOfDay,
    hideCrowdsNear: o.hideCrowdsNear,
    handoverSeconds: (o.handover ?? true) ? o.seconds * HANDOVER_SHARE : 0,
    camera: withHandover((main) => {
      const k = pace(easeInOutSine(main));
      return poseFromPositions(catmullRom(positions, k), catmullRom(targets, k));
    }, o.handover ?? true),
  };
}
