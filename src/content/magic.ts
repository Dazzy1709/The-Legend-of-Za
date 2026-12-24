// src/content/magic.ts
// Clipper's magic: the one power the crystal skull in the Haze Cave gives him (see world/LostRuinsBuilder — souls fill it, then he
// chooses) and keeps for good. Used like a specialist's ability: a bar filled by kills, the power taken up in place of his weapon
// until the bar runs out (see player/PlayerController's magic and combat/MagicPowers for the spells themselves).

export type MagicElement = "fire" | "ice" | "lightning" | "grass" | "wind" | "kush" | "haze";

export interface MagicElementDef {
  name: string;
  /** What it's called in the choosing (the hands' look). */
  title: string;
  /** Its colour — the hands, the spell, the bar (CSS and 0..1 RGB). */
  css: string;
  rgb: [number, number, number];
  /** What it does, in a line. */
  attack: string;
  /** Seconds between casts (a second at least — the cast clip's length; see PlayerController.castMagic). */
  every: number;
  /** Not to be had yet: left out of the choosing (and a save holding it holds none — chosen again at the skull). */
  locked?: boolean;
}

export const MAGIC_ELEMENTS: Record<MagicElement, MagicElementDef> = {
  fire: {
    name: "Fire",
    title: "Burning Hands",
    css: "#ff7a1a",
    rgb: [1, 0.45, 0.1],
    attack:
      "A huge, fast fireball: a great blast where it ends, and the ground burning round it. Jump: a spiral of fire on the ground, an explosion of fire, then wings. In the air, Q: slam down in an explosion of fire.",
    every: 3,
  },
  ice: {
    name: "Ice",
    title: "Frozen Hands",
    css: "#8fdcff",
    rgb: [0.55, 0.88, 1],
    attack:
      "A stream of ice spikes across a cone. Q: a flashing orb that freezes everyone it reaches — and the floor frozen. E: icicles out of all the frozen floor. Every jump freezes those close by.",
    every: 0.4,
  },
  lightning: {
    name: "Lightning",
    title: "Thunder Hands",
    css: "#7fb2ff",
    rgb: [0.5, 0.72, 1],
    attack:
      "A quick beam of lightning to the crosshair. Q: an electric field round you — hurts and slows. E: a zap to where you aim, then a storm cloud raining lightning — it hangs on, and your beam or field near it makes it rain again.",
    every: 0.55,
  },
  grass: {
    name: "Grass",
    title: "Thorned Hands",
    css: "#58e06a",
    rgb: [0.35, 0.9, 0.42],
    attack: "A twisting storm of leaves, cutting all it passes. Q: a burst that roots everyone it reaches in vines. E: a great leaf cyclone where you stand, dragging foes in.",
    every: 0.45,
  },
  wind: {
    name: "Wind",
    title: "Tempest Hands",
    css: "#d8f3ff",
    rgb: [0.85, 0.95, 1],
    attack:
      "A storm of spinning wind blades, one after another. R: a dash, far and near instant, cutting all you pass and leaving a wall of wind. C: a sphere of wind round you — slashes everywhere in it.",
    every: 2.1,
  },
  // Kush: Haze's counterpart — the spirit realm's own power, a light, toxic green lightning (the user's picture): teleporting, time stopped.
  kush: {
    name: "Kush",
    title: "Spirit Hands",
    css: "#8dff5a",
    rgb: [0.55, 1, 0.35],
    attack:
      "An orb of spirit lightning that poisons all it passes — again: blink to it, a shockwave. Q: stop time for everything in a great circle, poisoning it. E: a spirit dome that poisons all in it — again, once: blink across it.",
    every: 3.2,
  },
  haze: {
    name: "Haze",
    title: "Haze Mind",
    css: "#e070ff",
    rgb: [0.88, 0.42, 1],
    attack: "The mind itself. Pull everyone to you, then blast them all away; ride the air; a great beam of every element at once.",
    every: 0.6,
  },
};

export const MAGIC_ORDER: MagicElement[] = (["fire", "ice", "lightning", "grass", "wind", "kush", "haze"] as MagicElement[]).filter((id) => !MAGIC_ELEMENTS[id].locked);

/** Mages killed in the Haze Cave before the skull is full and will answer him. */
export const SOULS_TO_UNLOCK = 30;

/** The magic bar: filled this much by each kill (a share of it), and how long a full one lasts in use (s, as it drains — abilities
 * take nothing from it: only time does. Haze is the exception: no timer, only its abilities' own shares). */
export const MAGIC_PER_KILL = 0.02;
/** …and the damage he deals fills it too: a whole foe's health worth of blows, this much (so a kill's worth, blows and all, ≈ 0.06). */
export const MAGIC_PER_FOE_HEALTH = 0.04;
export const MAGIC_SECONDS = 54; // (half as long again as it was — the user asked for it to last longer)

/**
 * Haze magic — telekinesis — works its own way: its bar never runs down by itself, only as it's used (each ability's own share), so
 * it lasts a long time. The attack: a first press gathers (Banshō Ten'in — everyone in a great circle dragged in toward him, stopping
 * a few strides off; he's held still through it), the next lets it go (Shinra Tensei — a sphere bursting out of him, throwing everyone
 * far back, dissolving what's thrown at him). Each plays its own clip, the power going as the hands do (`reach`: his arm out; `thrust`: both hands flung
 * out to the sides — seconds into the clip; the push's played from `from`; the push's clip plays out in full, held still till `still` into it). Jump: a moment gathering, still, then up — and down again the whole time after, slowly, as on the moon, moving as
 * he likes; no fall ever hurts him. The aim (right mouse or R / its button): a moment gathering, then a great beam of every element at once
 * — a burst, a second long, wherever the crosshair is (the ground below too, from the air); held, burst after burst, a breath between.
 */
export const HAZE_MAGIC = {
  // (The pull: a light blow of `hold` × to everyone in its reach every `tick` s while it draws them in — steady, no big one at its end
  // (that's the push's); then it fades out over `fade` s.)
  // (`seconds` a long while: he lets go with the push whenever he likes, at once — it needn't be done. Drawn in at the speed that'd bring one from its rim to `stop` in that time.)
  pull: { radius: 18, reach: 0.5, pace: 1.9, seconds: 5, end: 2, fade: 0.5, stop: 3.2, tick: 0.4, hold: 0.15, cost: 0.07, cooldown: 2.6 },
  // (The push: he rises `lift` m through the `rise` s before it bursts out of him, settling back over `settle` s after. Burst, he's free at once: `still` only a breath past the thrust. A new pull waits `pull.cooldown` s after it.)
  push: { radius: 15, from: 0.4, thrust: 1.8, pace: 2.6, lift: 0.35, rise: 0.3, settle: 0.16, still: 1.95, knock: 13, knockSeconds: 0.55, damage: 8, cost: 0.07, gap: 0.12 },
  /**
   * The float clip (seconds into it): the gathering played from `from` to `takeoff` — his hands down on the ground, where he goes up —
   * rising out of the crouch to `air`, the pose held up there; on touching down, played on from `land` (the crouch again).
   * The flight: up at `speed`, pulled back hard on the way up (`riseGravity` — a heavy body thrown up), then a weightless hang while
   * slower than `hang` m/s either way (`hangGravity`), then drifting down (`gravity`), never faster than `fallMax` — light.
   */
  lift: {
    charge: 0.4,
    from: 0.7,
    takeoff: 1.4,
    air: 1.9,
    land: 1.25,
    landPace: 1.2,
    landStill: 0.6,
    speed: 10,
    riseGravity: -9,
    hang: 1.6,
    hangGravity: -1.4,
    gravity: -3.4,
    fallMax: 4.8,
    cost: 0.08,
  },
  /**
   * The beam, and its clip (seconds into it): gathering for `charge` s, the clip played from `from` (hands drawn back) to `fire`
   * (thrust out — it goes); `hold` its pose while it's fired; done, played on from `release` at `releasePace`.
   * A burst: fired for `burst` s (pressed is enough — it isn't held), then `gap` s before the next can gather (the first `settle` s of
   * it standing as the hands draw back); `shot` off the bar each.
   */
  // (The beam one size all the while it's fired — great, as a Kamehameha; only its blow grows through the burst.)
  beam: {
    range: 42,
    start: 3.6,
    most: 3.6,
    grow: 1,
    dps: 2.4,
    dpsGrow: 2.5,
    burst: 1,
    gap: 0.3,
    settle: 0.14,
    shot: 0.06,
    charge: 0.45,
    from: 0.3,
    fire: 1.35,
    hold: 1.6,
    release: 1.85,
    releasePace: 1.3,
  },
};
/**
 * Fire magic's three abilities (its looks are FirePowers'), Ace's fire from One Piece: the attack — the great fireball; the jump — a
 * ring of fire bursting out from his feet to `wave.radius` as he gathers (over the gathering's own `lift.charge` s — HAZE_MAGIC's, the
 * same jump), each foe it passes hurt (`wave.damage` ×) and the ground it swept burning `ground.seconds` (`ground.share` of that a
 * `ground.tick`); then up — and wings of fire: `wings.seconds` of flight (the jump held: up; let go: drifting down), no fall hurts him;
 * in the air a second or more without them (a fall), the jump calls them too. The aim, in the air only — the meteor: a ring of fire over
 * his head (`meteor.ringSeconds`), then down its beam (`meteor.beam` × to each in it) at `meteor.speed`, and where he lands a wave of fire
 * as wide as the shockwave (`meteor.damage` ×). The wings go when he's down or calls the meteor.
 */
export const FIRE_POWER = {
  wave: { radius: 11, damage: 3 },
  ground: { seconds: 4, tick: 0.5, share: 0.18 },
  wings: { seconds: 5, span: 2.6, beat: 5.4, rise: 4.5, sink: 1.1, ceiling: 18, speed: 1.4, airborne: 1 },
  // (The slam: straight down at `speed`, at the heart of its beam; landing, fire spreading out to `impact`.)
  meteor: { beamRadius: 1.7, speed: 40, beam: 1.5, damage: 5, cooldown: 1.8, impact: 6.5 },
  // (The attack: a huge fireball — `size` m from its middle to its edge, `speed` m/s, out to `range` — bursting on the first thing it
  // meets, or where it ends: `damage` × a blow to all within `blast` m (`rim` of it at the edge), and the ground there burning `burnRadius` m
  // out for `burnSeconds`: `burnDamage` × a blow every `ground.tick` s to all standing in it.)
  ball: { size: 1.7, speed: 62, range: 46, damage: 10, blast: 9, rim: 0.55, burnRadius: 7, burnSeconds: 3, burnDamage: 0.2 },
  // (The flamethrower, E: a burst of `seconds` from his hand, `range` m out in a small cone (`cone` rad either side), walking as he likes; `dps` × a blow, a second.)
  flame: { seconds: 1, range: 17, cone: 0.72, dps: 2.4, cooldown: 3.5 },
  // (The jump: thrust up this much quicker than the other floats.)
  jump: 1.7,
};

/**
 * Thunder, ice, wind and grass, each with three abilities (their looks are ElementPowers'): the attack — its first, as ever; the right
 * mouse button or R — its second; C — its third (each with its own short wait, `cooldown` — nothing off the bar). Wind's jump floats, as
 * Haze's does; thunder's, ice's and grass's are plain jumps (ice's also freezes everyone close by, `ice.jumpFreeze`). Damages are × his spell's blow.
 *  - thunder: a cage of lightning round him (`cage`): a small dome that nothing gets through for `seconds`, turning all that's thrown back the way it came and a blow back
 *    on whoever struck it; touching it, zapped and slowed to a crawl; a bolt out to where he aims, a
 *    storm cloud gathering over its end before it gets there, and from it, once it's struck, a deluge of lightning (`storm`);
 *  - ice: a flashing orb swelling out from him (`nova`), freezing everyone it reaches in a block of ice; a ball of ice thrown, a great
 *    circle where it lands, and icicles bursting up out of the ground all over it (`ball`);
 *  - wind: a dash, near instant, far, cutting everyone he passes through (`dash`, twice his width); a sphere of wind round him, and in it
 *    slashes everywhere, cutting everything (`domain`, as Sukuna's shrine in Jujutsu Kaisen);
 *  - grass: a burst like the push, stunning everyone it reaches (`stun`); two winds that become a great leaf tornado, point down,
 *    gliding on and growing till it meets a wall, then bursting (`tornado`).
 */
export const ELEMENT_POWER = {
  // Each ability's own wait before it can go again (s) — short, but no spamming. (Kush's dome set off again — its detonation — waits for nothing.)
  cooldown: {
    lightning: { second: 6, third: 3 },
    ice: { second: 2.5, third: 2 },
    wind: { second: 1.2, third: 3 },
    grass: { second: 2.5, third: 2 },
    kush: { second: 6, third: 10 },
  } as Record<"lightning" | "ice" | "wind" | "grass" | "kush", { second: number; third: number }>,
  thunder: {
    // (`zap`: × his spell's blow on first touching it, `zapSlow` of its pace for `zapSeconds` — then `slow` as long as it stays against it. `thrownBack`: × his blow on whoever strikes it.)
    cage: { radius: 3.3, seconds: 1.5, zap: 0.9, zapSlow: 0.03, zapSeconds: 0.35, slow: 0.14, thrownBack: 0.8 },
    // (It rains lightning `seconds` — a quick volley, `rate` strikes a second — and hurts everyone under it `damage` in all over that time,
    // a little every `tick`: the strikes are its look, not its blows.)
    storm: { range: 32, boltSeconds: 0.18, linger: 0.3, cloudHeight: 11, cloudRadius: 5.6, seconds: 1, stay: 7, again: 1, near: 3, rate: 22, tick: 0.1, damage: 4 },
  },
  ice: {
    nova: { radius: 11.5, seconds: 0.45, freeze: 3, damage: 2.5 },
    ball: { speed: 32, range: 30, radius: 9, seconds: 2.4, rate: 48, spikeRadius: 1.5, damage: 2.4 },
    jumpFreeze: { radius: 9, seconds: 2 },
    // (Q on the ground leaves the floor frozen `seconds` as far as its burst reached: foes in it slowed to `slow`; `freezeAfter` s in it
    // and they're frozen `freeze` s. E, only with frost down: icicles out of all of it for `seconds`, a blow to all in it every `tick`.)
    frost: { seconds: 10, slow: 0.5, freezeAfter: 3, freeze: 3 },
    eruption: { seconds: 3, tick: 0.2, damage: 0.45, rate: 70 },
  },
  wind: {
    dash: { charge: 0, seconds: 0.11, distance: 32, halfWidth: 0.8, damage: 3.5 },
    // (The wall of wind left on the ground along the dash: cutting all in it every `tick` s, gone after `seconds`.)
    // (Its float's leap: this much quicker up than the others'.)
    jump: 1.45,
    wall: { seconds: 3, tick: 0.3, damage: 0.45, halfWidth: 1.4, height: 1.6 },
    domain: { radius: 12, grow: 0.25, seconds: 3, tick: 0.2, damage: 0.9, slashes: 40, slashSpeed: 48 },
  },
  grass: {
    stun: { radius: 21, seconds: 0.45, stun: 3, damage: 1 },
    // (E: a great leaf cyclone where he cast it, staying there — `radius` out; all in it hurt every `tick`, drawn in `pull` m towards
    // its eye every `pullEvery` s.)
    cyclone: { radius: 12, height: 8, seconds: 6, tick: 0.3, damage: 0.3, pullEvery: 0.2, pull: 0.55 },
    tornado: { speed: 6.5, seconds: 7, from: 3.5, to: 22, tick: 0.1, damage: 0.35, slow: 0.8, pop: 4, pullEvery: 2, pull: 2.2 },
  },
};

/**
 * Kush magic (its looks are KushPowers'): Haze's counterpart, the spirit realm's — light green toxic lightning. Everything marks foes, and a mark's a poison: `mark.damage` × his
 * spell's blow in all, a little each `mark.tick`, over `mark.seconds` (marked again, the time starts over):
 *  - the attack: an orb of spirit lightning, fast and far (`orb`), through every foe it passes — a blow and a mark each; again while it
 *    flies: he blinks to it (it stops) and a shockwave bursts out of him (`shock`), and he comes up out of the landing in his own time (`landing`);
 *  - Q: `time.charge` s gathering, standing still — then a burst out to `time.radius`: everything in it, foes, whatever they were in the middle of and what they've thrown,
 *    stopped in time for `time.seconds`, and marked;
 *  - E: a dome out to `dome.radius`, standing `dome.seconds`: every foe in it marked (no blow); E again inside it blinks him
 *    across it the way he faces (`dome.jumps` times), a shockwave where he lands — gone once they're spent.
 */
export const KUSH_POWER = {
  orb: { speed: 30, range: 50, radius: 0.66, damage: 1.6 },
  // (Blinking to the orb, or across the dome: a shockwave out of him — out to `radius`, its blow × his spell's, throwing them `knock` m.)
  shock: { radius: 5, damage: 3, knock: 5 },
  // (The landing after a blink: the float's clip from `from`, at `pace`, for `seconds` — held still the first `still` of them.)
  landing: { from: 1.15, pace: 1, seconds: 0.85, still: 0.5 },
  time: { charge: 0.3, radius: 30, seconds: 2 },
  // (Marking all in it, no blow; `jumps` blinks across it — it's gone when they're spent.)
  dome: { radius: 14, grow: 0.4, seconds: 9.5, jumps: 1 },
  mark: { seconds: 5, tick: 0.5, damage: 2 },
};

/** It can only be taken up with the bar full (a hair under, for rounding). */
export const MAGIC_MIN_TO_USE = 0.999;

export function isMagicElement(v: unknown): v is MagicElement {
  return typeof v === "string" && v in MAGIC_ELEMENTS && !MAGIC_ELEMENTS[v as MagicElement].locked;
}
