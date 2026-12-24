// src/content/cutscenes/story/gatekeeper.ts
// The first time the player comes up the trail to the Gatekeeper (see GameEngine.updateGatekeeper): a short look at him — low
// beside the trail, looking up at him as he roars — his name, and back to the player for the fight.
// The Gatekeeper himself is the real one (his roar's started by GameEngine as the scene begins), so there's no actor for him.

import { pathShot } from "../shots/path";
import { GATEKEEPER } from "../../world/giant";
import { above, offset } from "./cast";

/** Where the camera starts: down the trail from him, low; it climbs and comes round toward his front as he roars. */
const fromDown = (along: number, side: number) => {
  const dx = GATEKEEPER.toward.x - GATEKEEPER.x;
  const dz = GATEKEEPER.toward.z - GATEKEEPER.z;
  const len = Math.hypot(dx, dz);
  return offset(GATEKEEPER, (dx / len) * along + (dz / len) * side, (dz / len) * along - (dx / len) * side);
};

export const GATEKEEPER_INTRO = pathShot({
  id: "gatekeeper",
  seconds: 6.5,
  keys: [
    { position: above(fromDown(26, -9), 2.2), lookAt: above(GATEKEEPER, 5) },
    { position: above(fromDown(21, -5), 3.2), lookAt: above(GATEKEEPER, 8) },
    { position: above(fromDown(18, 2), 4), lookAt: above(GATEKEEPER, 8.5) },
  ],
  captions: [
    { from: 0.6, to: 3.2, text: "The Gatekeeper." },
    { from: 3.3, to: 6.2, text: "Nothing climbs the Sleeping Giant without getting past him." },
  ],
});
