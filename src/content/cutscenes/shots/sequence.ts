// src/content/cutscenes/shots/sequence.ts
// Several shots cut together into one cutscene — e.g. a wide orbit of
// the city, a cut to a path along a street, then a close orbit on a
// character. Build every shot in it with `handover: false`; the sequence
// itself glides into the gameplay camera at the very end. Each shot's captions
// and events keep their own timing, offset to where the shot starts.

import type { CutsceneDefinition, CutsceneKind, CutsceneStaging } from "../../../babylon/cutscenes/types";
import { HANDOVER_SHARE, withHandover } from "./handover";

export function sequence(id: string, shots: CutsceneDefinition[], options: { kind?: CutsceneKind; skippable?: boolean } & CutsceneStaging = {}): CutsceneDefinition {
  const total = shots.reduce((sum, s) => sum + s.durationSeconds, 0);
  const starts: number[] = [];
  let at = 0;
  for (const s of shots) {
    starts.push(at);
    at += s.durationSeconds;
  }
  return {
    id,
    kind: options.kind ?? "story",
    durationSeconds: total,
    letterbox: true,
    skippable: options.skippable ?? true,
    captions: shots.flatMap((s, i) => (s.captions ?? []).map((c) => ({ ...c, from: c.from + starts[i], to: c.to + starts[i] }))),
    events: shots.flatMap((s, i) => (s.events ?? []).map((e) => ({ ...e, at: e.at + starts[i] }))),
    // The cast and staging: the sequence's own, plus anything its shots brought.
    actors: [...(options.actors ?? []), ...shots.flatMap((s) => s.actors ?? [])],
    hideNpcs: [...(options.hideNpcs ?? []), ...shots.flatMap((s) => s.hideNpcs ?? [])],
    hidePlayer: options.hidePlayer ?? shots.some((s) => s.hidePlayer),
    playerAt: options.playerAt ?? shots.find((s) => s.playerAt)?.playerAt,
    timeOfDay: options.timeOfDay ?? shots.find((s) => s.timeOfDay !== undefined)?.timeOfDay,
    hideCrowdsNear: options.hideCrowdsNear ?? shots.find((s) => s.hideCrowdsNear)?.hideCrowdsNear,
    // Only the last shot hands over (a share of its own length).
    handoverSeconds: shots.length > 0 ? shots[shots.length - 1].durationSeconds * HANDOVER_SHARE : 0,
    camera: (t, end) => {
      const seconds = t * total;
      let i = shots.length - 1;
      while (i > 0 && seconds < starts[i]) i--;
      const shot = shots[i];
      const local = Math.min(1, (seconds - starts[i]) / shot.durationSeconds);
      // The last shot hands over; earlier ones play out in full.
      if (i === shots.length - 1) return withHandover((m) => shot.camera(m, end), true)(local, end);
      return shot.camera(local, end);
    },
  };
}
