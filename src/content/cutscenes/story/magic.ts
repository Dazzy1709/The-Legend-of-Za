// src/content/cutscenes/story/magic.ts
// The skull in the Haze Cave, full of the mages' souls, touched: its light goes into Clipper — the moment his magic is his
// (GameEngine.chooseMagic plays it, the power chosen). Short: the light, him taking it in (his mageUnlocked clip), and a word.

import type { CutsceneDefinition } from "../../../babylon/cutscenes/types";
import { orbitShot } from "../shots/orbit";
import { RUINS_CAVE, RUINS_SKULL } from "../../world/geography";
import { LOOKS, above, actor, lines, yawFrom } from "./cast";

const AT = RUINS_SKULL.touch;
const said = lines(0.6, [
  [null, "The skull's light poured out of it — and into him."],
  ["Clipper Zaza", "...I feel different."],
]);
// (The clip's own length — him taking it in — and a breath after the last word.)
const END = Math.max(6.2, said.end + 0.8);

export const MAGIC_UNLOCKED: CutsceneDefinition = {
  ...orbitShot({
    id: "magicUnlocked",
    seconds: END,
    // (Him and the skull over him on its pillar, both.)
    focus: above(AT, 4.6),
    radius: 13,
    beta: 1.25,
    // (From the mouth's side, round toward the skull behind him.)
    fromAngle: Math.PI / 2 - RUINS_CAVE.mouthBearing + 0.7,
    sweep: -1.1,
    actors: [actor("clipper", LOOKS.clipper, AT, { toward: RUINS_SKULL })],
    hidePlayer: true,
    playerAt: { ...AT, yaw: yawFrom(AT, { x: RUINS_CAVE.x + RUINS_CAVE.radius, z: RUINS_CAVE.z }) },
  }),
  captions: said.captions,
  events: [
    { at: 0.1, type: "act", actor: "clipper", anim: "mageUnlocked", loop: false },
    { at: said.captions[1].from - 0.2, type: "face", actor: "clipper", toward: { x: RUINS_CAVE.x + RUINS_CAVE.radius, z: RUINS_CAVE.z } },
  ],
};
