/**
 * dragon-enemy.js: the wyvern boss for Babylon.js (one plain ES module, no build step needed)
 * ============================================================================================
 *
 * QUICK START
 *   import { createDragonEnemy } from "./dragon-enemy.js";
 *
 *   const dragon = await createDragonEnemy({
 *     scene,
 *     modelUrl:    "/models/dragon.glb",
 *     lodUrl:      "/models/dragon_lods.glb",     // optional: lighter meshes for far away
 *     manifest:    await (await fetch("/models/dragon.clips.json")).json(),
 *     position:    new BABYLON.Vector3(0, 0, 40),
 *     getPlayer:   () => ({ position: hero.position, radius: 0.4, height: 1.8 }),
 *     onPlayerHit: (hit) => hero.hurt(hit.damage, hit.knockback),
 *   });
 *   // your sword hits something at `tip`:
 *   dragon.attackAt(tip, 1.0, 35);                // point, radius, damage
 *
 * HOW THE FILE IS ORGANISED (read it top to bottom)
 *   1. SETTINGS      every number you may want to tune: speeds, ranges, damage, cooldowns
 *   2. Small maths   quaternions and helpers
 *   3. ClipPlayer    plays animation clips, blends between them, reports clip events
 *   4. DragonEffects fire, dust and shock rings
 *   5. DragonEnemy   the enemy: movement, head tracking, hitboxes, damage
 *   6. STATES        the brain: one small object per state (sleep, stalk, attack, fly ...)
 *   7. createDragonEnemy   loads the files and puts everything together
 *
 * THE MAIN IDEA
 *   Every frame, `update(dt)` does the same five things in the same order:
 *     brain decides  ->  root moves  ->  clips give a pose  ->  head turns to the player
 *     ->  hitboxes and fire are tested against the player.
 *   The clips are "in place": they never move the dragon by themselves. This code moves the
 *   root at the speed the manifest gives for each clip, and that is what keeps the feet planted.
 *
 * COORDINATES
 *   The dragon looks along +Z when its yaw is 0. Works in left-handed scenes (Babylon's default)
 *   and right-handed ones.
 */

// ───────────────────────────── 1. SETTINGS ─────────────────────────────

/** Copy and change any of these through `options.settings`. Distances are metres, times seconds. */
export const DEFAULT_SETTINGS = {
  maxHealth: 2000,
  scale: 1,                  // 1 = about 30 m long. 0.5 makes a young dragon.
  startAsleep: true,

  // senses
  wakeDistance: 22,          // a sleeping dragon wakes up this close
  noticeDistance: 60,        // an awake one notices the player this close
  noticeAngle: 100,          // ... inside this half-angle in front of it
  forgetDistance: 130,       // gives up and goes home when the player is this far from its home

  // patrol
  patrolRadius: 30,

  // ground movement
  walkTurnRate: 22,          // degrees per second while walking / running
  runTurnRate: 38,
  turnClipSpeed: 1.5,        // the turn-in-place clips are slow, so play them a bit faster
  runBeyond: 26,             // runs when the player is farther than this, walks when nearer
  stopAt: 13.5,              // stops walking at this distance: the head then reaches the player

  // pacing: the pause between two attacks (random between the two values)
  pause: [0.7, 1.7],
  enragedPause: [0.15, 0.7],

  // flight
  canFly: true,
  flightHeight: 14,
  firstFlightAfter: 22,      // seconds of fighting on the ground before it may take off
  flightCooldown: 38,        // seconds on the ground between two flights
  passesPerFlight: [2, 3],   // how many fire or dive passes before it lands
  flyTurnRate: 34,

  // toughness
  enrageAt: 0.5,             // share of health
  enragedSpeed: 1.18,        // clip and move speed when enraged
  enragedDamage: 1.25,
  poise: 260,                // damage taken in a short time that makes it stagger
  poiseRecovery: 22,         // poise won back each second
  flinchDamage: 45,          // one hit at least this strong can make it flinch
  flinchCooldown: 7,

  // fire
  fireRange: 30,
  fireHalfAngle: 8,          // degrees
  fireTick: 0.25,            // seconds between two burns
  fireAimSpeed: 15,          // how fast the fire follows the player, degrees per second

  // head tracking
  lookYaw: 70,
  lookPitchUp: 35,
  lookPitchDown: 32,
  lookSpeed: 85,
};

/**
 * The attacks it can choose from. `range` is the distance from the dragon's root to the player.
 * `angle` is where the player must be: 0 is straight ahead, positive is the dragon's LEFT.
 * `weight` makes an attack more likely; `cooldown` keeps it from repeating.
 */
export const DEFAULT_ATTACKS = [
  { clip: "bite_forward",      range: [9, 16],  angle: [-13, 13],   weight: 4,   cooldown: 2.5, damage: 30, radius: 2.2, push: 7 },
  { clip: "bite_left",         range: [8, 15],  angle: [10, 48],    weight: 4,   cooldown: 2.5, damage: 30, radius: 2.2, push: 7 },
  { clip: "bite_right",        range: [8, 15],  angle: [-48, -10],  weight: 4,   cooldown: 2.5, damage: 30, radius: 2.2, push: 7 },
  { clip: "wing_strike_left",  range: [3, 10],  angle: [-12, 75],   weight: 3,   cooldown: 4,   damage: 26, radius: 2.0, push: 9 },
  { clip: "wing_strike_right", range: [3, 10],  angle: [-75, 12],   weight: 3,   cooldown: 4,   damage: 26, radius: 2.0, push: 9 },
  { clip: "wrist_slam",        range: [0, 14],  angle: [-80, 80],   weight: 2,   cooldown: 11,  damage: 38, radius: 2.2, push: 12, waveDamage: 20 },
  { clip: "tail_sweep",        range: [0, 19],  angle: [100, 260],  weight: 6,   cooldown: 5,   damage: 28, radius: 2.0, push: 14 },
  { clip: "wing_buffet",       range: [0, 15],  angle: [-55, 55],   weight: 1.3, cooldown: 17,  damage: 6,  radius: 0,   push: 22 },
  { clip: "fire_ground",       range: [15, 34], angle: [-30, 30],   weight: 3,   cooldown: 11,  damage: 7,  aim: "all" },
  { clip: "fire_sweep",        range: [13, 32], angle: [-55, 55],   weight: 2,   cooldown: 15,  damage: 7,  aim: "pitch" },
];
/** The two attacks from the air use the same shape, without range and angle. */
export const AIR_ATTACKS = {
  dive_attack: { clip: "dive_attack", damage: 42, radius: 2.8, push: 18 },
  fire_air:    { clip: "fire_air", damage: 8, aim: "all" },
};

// ──────────────────────────── 2. SMALL MATHS ───────────────────────────

const DEG = Math.PI / 180;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const smooth = (a, b, x) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
/** Puts an angle in degrees into -180..180. */
const wrap = (a) => ((((a + 180) % 360) + 360) % 360) - 180;
const between = ([a, b], random = Math.random) => a + (b - a) * random();
/** Moves `from` towards `to` by at most `step`. */
const approach = (from, to, step) => (Math.abs(to - from) <= step ? to : from + Math.sign(to - from) * step);

/** Quaternions as plain [x, y, z, w] arrays. mul(a, b) means "first b, then a". */
const Q = {
  mul: (a, b) => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ],
  inv: (q) => [-q[0], -q[1], -q[2], q[3]],
  axis: (x, y, z, deg) => { const h = deg * DEG / 2, s = Math.sin(h); return [x * s, y * s, z * s, Math.cos(h)]; },
  rotate: (q, v) => {
    const [x, y, z, w] = q, tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
    return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
  },
};

// ───────────────────────────── 3. CLIP PLAYER ──────────────────────────

/**
 * Plays the clips. It reads the keyframes once from Babylon's AnimationGroups and then works out
 * the pose itself. Why not simply use AnimationGroup.play()? Because the brain needs three things
 * at the same time: smooth blending, exact event times, and a pose it can still change (the head
 * that looks at you) before it reaches the skeleton.
 *
 * Blending works like sheets of tracing paper: each new clip lies on top of the old ones, and its
 * `weight` grows from 0 (see-through) to 1 (covers everything). Then the old sheets are thrown away.
 */
class ClipPlayer {
  constructor(animationGroups, manifest) {
    this.manifest = manifest;
    this.nodes = [];                    // every joint that any clip moves
    this.index = new Map();             // joint name -> its place in `nodes`
    this.clips = new Map();
    for (const group of animationGroups) this.clips.set(group.name, this.#readGroup(group));
    const n = this.nodes.length;
    this.rot = new Float32Array(n * 4); // the blended pose: rotations ...
    this.pos = new Float32Array(n * 3); // ... and positions
    this.tmpRot = new Float32Array(n * 4);
    this.tmpPos = new Float32Array(n * 3);
    this.layers = [];
    this.onEvent = () => {};
  }

  #readGroup(group) {
    const tracks = [];
    for (const { animation, target } of group.targetedAnimations) {
      let i = this.index.get(target.name);
      if (i === undefined) {
        i = this.nodes.length;
        this.index.set(target.name, i);
        const p = target.position;
        this.nodes.push({ node: target, rest: [p.x, p.y, p.z] });
      }
      const keys = animation.getKeys(), isRot = animation.targetProperty === "rotationQuaternion", size = isRot ? 4 : 3;
      const times = new Float32Array(keys.length), values = new Float32Array(keys.length * size);
      keys.forEach((k, j) => {
        times[j] = k.frame / animation.framePerSecond;
        const v = k.value;
        values.set(isRot ? [v.x, v.y, v.z, v.w] : [v.x, v.y, v.z], j * size);
      });
      tracks.push({ i, size, times, values });
    }
    return tracks;
  }

  /** The clip that is on top right now. */
  get current() { return this.layers[this.layers.length - 1]; }
  get name() { return this.current?.name; }
  get time() { return this.current?.time ?? 0; }
  /** True when a clip that does not loop has reached its end. */
  get done() { const c = this.current; return !c || (!c.loop && c.time >= c.info.duration); }

  /**
   * @param {string} name clip name from the manifest
   * @param {{fade?: number, speed?: number, restart?: boolean, loop?: boolean}} [o]
   */
  play(name, o = {}) {
    const info = this.manifest.clips[name];
    if (!info || !this.clips.has(name)) throw new Error(`The dragon has no clip "${name}"`);
    const top = this.current;
    if (top?.name === name && !o.restart) { top.speed = o.speed ?? top.speed; return top; }
    const layer = { name, info, tracks: this.clips.get(name), time: 0, speed: o.speed ?? 1, loop: o.loop ?? info.loop,
      weight: this.layers.length ? 0 : 1, fade: Math.max(o.fade ?? 0.35, 1e-3), fresh: true };
    this.layers.push(layer);
    if (this.layers.length > 4) { this.layers.shift(); this.layers[0].weight = 1; }
    return layer;
  }

  /** Moves the clocks, sends the events that were passed, and blends the pose into `rot` / `pos`. */
  update(dt) {
    const top = this.current;
    for (const l of this.layers) {
      const before = l.time, length = l.info.duration;
      l.time += dt * l.speed;
      const wrapped = l.loop && l.time >= length;
      if (wrapped) l.time %= length; else if (!l.loop) l.time = Math.min(l.time, length);
      l.weight = Math.min(1, l.weight + dt / l.fade);
      if (l !== top) continue;          // only the newest clip may send events
      for (const e of l.info.events) {
        const passed = wrapped ? e.time >= before || e.time < l.time
          : (l.fresh ? e.time >= before : e.time > before) && e.time <= l.time;
        if (passed) this.onEvent(e, l);
        if (this.current !== l) break;  // an event may have started another clip
      }
      l.fresh = false;
    }
    this.sample();
  }

  sample() {
    // everything below a fully visible sheet is hidden: drop it
    let first = 0;
    this.layers.forEach((l, i) => { if (l.weight >= 1) first = i; });
    this.layers.splice(0, first);
    this.layers.forEach((l, i) => {
      if (i === 0) { this.#read(l, this.rot, this.pos); return; }
      this.#read(l, this.tmpRot, this.tmpPos);
      const w = smooth(0, 1, l.weight), a = this.rot, b = this.tmpRot;
      for (let k = 0; k < a.length; k += 4) {
        const same = a[k] * b[k] + a[k + 1] * b[k + 1] + a[k + 2] * b[k + 2] + a[k + 3] * b[k + 3] < 0 ? -1 : 1;
        let len = 0;
        for (let c = 0; c < 4; c++) { a[k + c] = a[k + c] * (1 - w) + b[k + c] * w * same; len += a[k + c] ** 2; }
        len = 1 / Math.sqrt(len);
        for (let c = 0; c < 4; c++) a[k + c] *= len;
      }
      for (let k = 0; k < this.pos.length; k++) this.pos[k] += (this.tmpPos[k] - this.pos[k]) * w;
    });
  }

  /** Reads one clip at its current time. Between two keys the value is a straight mix of both. */
  #read(layer, rot, pos) {
    this.nodes.forEach((n, i) => { rot.set([0, 0, 0, 1], i * 4); pos.set(n.rest, i * 3); });
    const t = layer.time;
    for (const { i, size, times, values } of layer.tracks) {
      let lo = 0, hi = times.length - 1;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (times[mid] <= t) lo = mid; else hi = mid; }
      const span = times[hi] - times[lo], u = span > 0 ? clamp((t - times[lo]) / span, 0, 1) : 0;
      const out = size === 4 ? rot : pos, o = i * size, a = lo * size, b = hi * size;
      let len = 0;
      for (let c = 0; c < size; c++) { const v = values[a + c] * (1 - u) + values[b + c] * u; out[o + c] = v; len += v * v; }
      if (size === 4) { len = 1 / Math.sqrt(len); for (let c = 0; c < 4; c++) out[o + c] *= len; }
    }
  }

  /** Copies the finished pose to the joints. */
  write() {
    this.nodes.forEach(({ node }, i) => {
      node.rotationQuaternion.set(this.rot[i * 4], this.rot[i * 4 + 1], this.rot[i * 4 + 2], this.rot[i * 4 + 3]);
      node.position.set(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]);
    });
  }

  /**
   * How high the root must be in this clip, if the dragon flies at `height`. On the ground that is 0.
   * Take-off, landing, the dive and the fall to its death move between the two.
   */
  static rootHeight(name, t, height) {
    switch (name) {
      case "takeoff":     return height * smooth(1.0, 2.75, t);
      case "land":        return height * (1 - smooth(0, 1.05, t));
      case "dive_attack": return t < 1.5 ? 0.4 + (height - 0.4) * (1 - smooth(0.35, 1.5, t)) : 0.4 + (height - 0.4) * smooth(1.6, 3.1, t);
      case "death_fall":  return height * Math.max(0, 1 - (t / 2) ** 2);
      default:            return height;
    }
  }
}

// ─────────────────────────────── 4. EFFECTS ────────────────────────────

/** Fire from the mouth, burning ground, dust and shock rings. All textures are painted in code. */
class DragonEffects {
  constructor(B, scene, { fireLight = true, scale = 1 } = {}) {
    this.B = B; this.scene = scene; this.scale = scale;
    this.power = 0;                                  // 0 = no fire, 1 = full stream
    this.mouth = new B.Vector3(); this.dir = new B.Vector3(0, 0, 1); this.hit = new B.Vector3();
    this.puff = this.#puffTexture();
    this.stream = this.#fireSystem("dragonFire", 1500);
    this.burn = this.#fireSystem("dragonBurn", 500);
    this.smoke = this.#dustSystem("dragonSmoke", 220, 0.1);
    this.dusts = [0, 1, 2, 3].map((i) => this.#dustSystem("dragonDust" + i, 160));
    this.nextDust = 0;
    this.rings = [];
    const spread = 0.085;
    this.stream.startDirectionFunction = (_m, out) => {
      const v = (30 + Math.random() * 10) * scale, r = () => (Math.random() + Math.random() - 1) * spread;
      out.set((this.dir.x + r()) * v, (this.dir.y + r()) * v, (this.dir.z + r()) * v);
    };
    if (fireLight) {
      this.light = new B.PointLight("dragonFireLight", new B.Vector3(), scene);
      this.light.diffuse = new B.Color3(0.25, 1, 0.45); this.light.specular = new B.Color3(0.1, 0.5, 0.2);
      this.light.range = 34 * scale; this.light.intensity = 0; this.light.setEnabled(false);
    }
  }

  #puffTexture() {
    const { B, scene } = this, size = 128, t = new B.DynamicTexture("dragonPuff", size, scene, true), c = t.getContext();
    c.clearRect(0, 0, size, size);
    // many soft blobs make a ragged flame shape, a single circle would look like a ball
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * 6.283, d = Math.random() * size * 0.24, x = size / 2 + Math.cos(a) * d, y = size / 2 + Math.sin(a) * d, r = size * (0.1 + Math.random() * 0.15);
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, "rgba(255,255,255,.34)"); g.addColorStop(1, "rgba(255,255,255,0)");
      c.fillStyle = g; c.fillRect(0, 0, size, size);
    }
    t.update(); t.hasAlpha = true;
    return t;
  }

  #fireSystem(name, max) {
    const { B, scale: s } = this, p = new B.ParticleSystem(name, max, this.scene), C = B.Color4;
    p.particleTexture = this.puff; p.emitter = new B.Vector3();
    p.blendMode = B.ParticleSystem.BLENDMODE_ADD;
    p.minEmitBox = new B.Vector3(-0.2, -0.2, -0.2); p.maxEmitBox = new B.Vector3(0.2, 0.2, 0.2);
    p.minLifeTime = 0.55; p.maxLifeTime = 0.95; p.emitRate = 0; p.updateSpeed = 1 / 60;
    p.minInitialRotation = 0; p.maxInitialRotation = 6.28; p.minAngularSpeed = -2; p.maxAngularSpeed = 2;
    p.addSizeGradient(0, 0.5 * s, 0.9 * s); p.addSizeGradient(0.35, 2 * s, 3 * s); p.addSizeGradient(1, 4 * s, 6 * s);
    p.addColorGradient(0, new C(0.62, 0.85, 0.34, 0.5)); p.addColorGradient(0.18, new C(0.2, 0.75, 0.2, 0.36));
    p.addColorGradient(0.55, new C(0.03, 0.34, 0.1, 0.22)); p.addColorGradient(1, new C(0.0, 0.03, 0.01, 0));
    p.gravity = new B.Vector3(0, 5, 0);
    p.preventAutoStart = true;
    return p;
  }

  #dustSystem(name, max, tone = 0.34) {
    const { B, scale: s } = this, p = new B.ParticleSystem(name, max, this.scene), C = B.Color4;
    p.particleTexture = this.puff; p.emitter = new B.Vector3(); p.blendMode = B.ParticleSystem.BLENDMODE_STANDARD;
    p.minLifeTime = 0.8; p.maxLifeTime = 2; p.minSize = 1.2 * s; p.maxSize = 3.4 * s; p.updateSpeed = 1 / 60;
    p.minInitialRotation = 0; p.maxInitialRotation = 6.28;
    p.addColorGradient(0, new C(tone, tone * 0.95, tone * 0.85, 0)); p.addColorGradient(0.12, new C(tone, tone * 0.95, tone * 0.85, 0.4)); p.addColorGradient(1, new C(tone, tone * 0.95, tone * 0.85, 0));
    p.gravity = new B.Vector3(0, 0.6, 0); p.addDragGradient(0, 0.05); p.addDragGradient(1, 0.6);
    p.direction1 = new B.Vector3(-5, 0.4, -5); p.direction2 = new B.Vector3(5, 3, 5); p.manualEmitCount = 0; p.preventAutoStart = true;
    return p;
  }

  /** A puff of dust on the ground. */
  dust(position, count = 14, size = 1) {
    const p = this.dusts[this.nextDust]; this.nextDust = (this.nextDust + 1) % this.dusts.length;
    p.emitter.copyFrom(position);
    p.minSize = 1.2 * size * this.scale; p.maxSize = 3.4 * size * this.scale;
    p.manualEmitCount = count;
    if (!p.isStarted()) p.start();
  }

  /** A flat ring that runs outwards along the ground. */
  ring(position, radius) {
    const { B } = this, m = B.MeshBuilder.CreateTorus("dragonRing", { diameter: 2, thickness: 0.09, tessellation: 64 }, this.scene);
    m.material = new B.StandardMaterial("dragonRing", this.scene); m.material.emissiveColor = new B.Color3(0.45, 0.6, 0.45);
    m.material.disableLighting = true; m.isPickable = false; m.position.copyFrom(position); m.position.y += 0.25;
    this.rings.push({ m, t: 0, radius });
  }

  update(dt) {
    const on = this.power > 0.02;
    if (on) {
      this.stream.emitter.copyFrom(this.mouth); this.stream.emitRate = 1100 * this.power;
      this.burn.emitter.copyFrom(this.hit); this.burn.emitRate = this.hitsGround ? 260 * this.power : 0;
      this.smoke.emitter.copyFrom(this.hit); this.smoke.emitRate = this.hitsGround ? 24 : 0; this.smoke.manualEmitCount = -1;
      const s = 2.2 * this.scale;
      this.burn.minEmitBox.set(-s, 0, -s); this.burn.maxEmitBox.set(s, 0.4, s);
      this.burn.direction1.set(-3, 1.5, -3); this.burn.direction2.set(3, 7, 3);
      for (const p of [this.stream, this.burn, this.smoke]) if (!p.isStarted()) p.start();
    } else { this.stream.emitRate = this.burn.emitRate = this.smoke.emitRate = 0; }
    if (this.light) {
      this.light.setEnabled(on);
      this.light.position.copyFrom(this.mouth).addInPlace(this.dir.scale(5 * this.scale));
      this.light.intensity = this.power * (230 + Math.random() * 90);
    }
    for (const r of this.rings) {
      r.t += dt; const u = r.t / 0.55, k = Math.max(0.3, r.radius * (1 - (1 - Math.min(u, 1)) ** 2));
      r.m.scaling.set(k, 1, k); r.m.material.alpha = Math.max(0, 0.7 * (1 - u));
      if (u >= 1) r.m.dispose(false, true);
    }
    this.rings = this.rings.filter((r) => r.t < 0.55);
  }

  dispose() {
    for (const p of [this.stream, this.burn, this.smoke, ...this.dusts]) p.dispose(false);   // false: they share one texture
    this.rings.forEach((r) => r.m.dispose(false, true)); this.light?.dispose(); this.puff.dispose();
  }
}

// ──────────────────────────────── 5. ENEMY ─────────────────────────────

/** Neck joints from the chest to the head, and how much of the turn each one has taken so far. */
const CHAIN = ["root", "pelvis", "spine_01", "spine_02", "chest", "neck_01", "neck_02", "neck_03", "neck_04", "neck_05", "neck_06", "neck_07", "neck_08", "head"];
const SHARE = [0, 0, 0, 0, 0, 0.05, 0.12, 0.2, 0.3, 0.41, 0.53, 0.66, 0.8, 1];

export class DragonEnemy {
  /** Do not call this yourself: use createDragonEnemy(). */
  constructor(B, options, parts) {
    this.B = B; this.scene = options.scene; this.options = options;
    this.settings = { ...DEFAULT_SETTINGS, ...options.settings };
    this.attacks = options.attacks ?? DEFAULT_ATTACKS;
    this.manifest = options.manifest;
    this.random = options.random ?? Math.random;
    Object.assign(this, parts);                       // root, meshes, materials, nodes, modelRoot
    this.clips = new ClipPlayer(parts.animationGroups, this.manifest);
    this.clips.onEvent = (e, layer) => this.#clipEvent(e, layer);
    this.effects = new DragonEffects(B, this.scene, { fireLight: options.fireLight, scale: this.settings.scale });

    /** Where it stands. `position.y` is always the ground; `altitude` is the height above it. */
    this.position = (options.position ?? B.Vector3.Zero()).clone();
    this.home = this.position.clone();
    this.yaw = options.yaw ?? 0;                      // degrees
    this.altitude = 0;
    this.speed = 0;                                   // forward speed, m/s
    this.leftSign = this.scene.useRightHandedSystem ? 1 : -1;  // which way "left" turns the yaw

    this.maxHealth = this.settings.maxHealth; this.health = this.maxHealth;
    this.poise = this.settings.poise;
    this.enraged = false; this.vulnerable = false;
    this.cooldowns = {}; this.flinchIn = 0;
    this.lookYaw = 0; this.lookPitch = 0;             // extra head turn right now
    this.aim = { yaw: 0, pitch: 0, speed: this.settings.lookSpeed };  // how strongly the head follows the player
    this.windows = [];                                // attack hitboxes that are "live" at the moment
    this.fire = { on: false, reach: 0, tick: 0 };
    this.glow = 0;
    this.groundTime = 0; this.time = 0;
    this.aiEnabled = options.ai ?? true;
    this.scratch = { a: new B.Vector3(), b: new B.Vector3() };
    this.hitboxes = this.manifest.hitboxes.map((h) => ({ ...h, node: this.nodes.get(h.bone), offset: B.Vector3.FromArray(h.offset),
      radius: h.radius * this.settings.scale, center: new B.Vector3() }));

    this.setState(this.settings.startAsleep ? "sleep" : "patrol");
    this.update(0);
  }

  // ── what your game calls ──────────────────────────────────────────────

  get isDead() { return this.stateName === "dead"; }
  get isFlying() { return this.altitude > 0.5; }

  /**
   * Hurts the dragon.
   * @param {number} amount
   * @param {{part?: string, multiplier?: number}} [hit] what hitTest() returned, if you have it
   * @returns {{dealt: number, killed: boolean, part?: string}}
   */
  takeDamage(amount, hit = {}) {
    if (this.isDead) return { dealt: 0, killed: false };
    let dealt = amount * (hit.multiplier ?? 1);
    if (this.vulnerable && hit.part === "weakpoint") dealt *= 1.5;
    if (this.stateName === "sleep") dealt *= 2;        // a sneak attack
    if (this.stateName === "enrage") dealt *= 0.5;
    this.health = Math.max(0, this.health - dealt);
    this.options.onDamaged?.({ dealt, part: hit.part, health: this.health, maxHealth: this.maxHealth });
    if (this.health <= 0) { this.setState("dead"); return { dealt, killed: true, part: hit.part }; }

    const s = STATES[this.stateName];
    if (this.stateName === "sleep") this.setState("wake");
    else if (this.stateName === "patrol" || this.stateName === "goHome") this.setState("notice");
    else if (!this.isFlying && this.stateName !== "stagger" && this.stateName !== "enrage" && this.stateName !== "land" && this.stateName !== "takeoff") {
      this.poise -= dealt;
      if (this.poise <= 0) { this.poise = this.settings.poise; this.setState("stagger"); }
      else if (s.canFlinch && dealt >= this.settings.flinchDamage && this.flinchIn <= 0) this.setState("flinch");
    }
    return { dealt, killed: false, part: hit.part };
  }

  /** Which body part does a ball at `point` touch? Returns {part, multiplier} or null. */
  hitTest(point, radius = 0.5) {
    let best = null, bestValue = -Infinity;
    for (const h of this.hitboxes) {
      const gap = this.B.Vector3.Distance(point, h.center) - h.radius - radius;
      if (gap <= 0 && h.multiplier * 10 - gap > bestValue) { bestValue = h.multiplier * 10 - gap; best = h; }
    }
    return best && { part: best.part, multiplier: best.multiplier };
  }

  /** hitTest and takeDamage in one step. Returns null when nothing was touched. */
  attackAt(point, radius, amount) { const hit = this.hitTest(point, radius); return hit && this.takeDamage(amount, hit); }

  /** Moves `position` out of the dragon's solid parts, so that the player cannot walk through them. */
  pushOut(position, radius = 0.4, height = 1.8) {
    for (const h of this.hitboxes) {
      if (h.part === "tail" && this.windows.length) continue;
      const y = clamp(h.center.y, position.y, position.y + height), dy = h.center.y - y;
      const reach = h.radius * 0.8; if (Math.abs(dy) >= reach) continue;
      const r = Math.sqrt(reach * reach - dy * dy) + radius, dx = position.x - h.center.x, dz = position.z - h.center.z, d = Math.hypot(dx, dz);
      if (d < r) { const k = d > 1e-3 ? r / d : 0; position.x = h.center.x + (k ? dx * k : r); position.z = h.center.z + dz * k; }
    }
    return position;
  }

  /** Shows the hitboxes as see-through balls. */
  showHitboxes(on) {
    if (on && !this.debug) this.debug = this.hitboxes.map((h) => {
      const m = this.B.MeshBuilder.CreateSphere("hitbox", { diameter: h.radius * 2, segments: 12 }, this.scene);
      m.material = new this.B.StandardMaterial("hitbox", this.scene); m.material.wireframe = true; m.isPickable = false;
      m.material.emissiveColor = h.part === "weakpoint" ? new this.B.Color3(1, 0.3, 0.2) : new this.B.Color3(0.3, 0.7, 1); m.material.disableLighting = true;
      return m;
    });
    if (!on && this.debug) { this.debug.forEach((m) => m.dispose(false, true)); this.debug = null; }
  }

  /** Puts a fresh dragon back at its home. */
  reset() {
    this.position.copyFrom(this.home); this.yaw = this.options.yaw ?? 0; this.altitude = 0; this.speed = 0;
    this.health = this.maxHealth; this.poise = this.settings.poise; this.enraged = false; this.cooldowns = {}; this.groundTime = 0;
    this.setState(this.settings.startAsleep ? "sleep" : "patrol");
  }

  dispose() {
    this.scene.onBeforeRenderObservable.remove(this.observer);
    this.showHitboxes(false); this.effects.dispose(); this.root.dispose(false, true); this.skeleton?.dispose();
  }

  // ── one frame ─────────────────────────────────────────────────────────

  /** Runs by itself before every frame. With `autoUpdate: false` you call it, with dt in seconds. */
  update(dt) {
    dt = Math.min(dt, 0.1);                           // after a pause, don't jump far ahead
    this.time += dt;
    for (const k in this.cooldowns) this.cooldowns[k] -= dt;
    this.flinchIn -= dt;
    this.poise = Math.min(this.settings.poise, this.poise + this.settings.poiseRecovery * dt);
    this.player = this.#readPlayer();
    this.see = this.#measure();

    if (this.aiEnabled) { this.stateTime += dt; STATES[this.stateName].update?.(this, dt); }
    this.#moveRoot(dt);
    this.clips.update(dt);
    this.#turnHead(dt);
    this.clips.write();
    this.root.computeWorldMatrix(true);
    this.root.getDescendants(false).forEach((n) => n.computeWorldMatrix(true));
    this.#updateHitboxes();
    this.#updateAttackWindows();
    this.#updateFire(dt);
    this.effects.update(dt);
  }

  /** Changes the state of the brain. All states are at the bottom of this file. */
  setState(name, data = {}) {
    if (this.stateName) STATES[this.stateName].exit?.(this);
    this.#endAttack();
    this.stateName = name; this.stateTime = 0; this.state = data;
    this.aim = { yaw: 0.9, pitch: 0.8, speed: this.settings.lookSpeed };
    STATES[name].enter?.(this, data);
    this.options.onStateChange?.(name);
  }

  /** Plays a clip a little faster when the dragon is enraged. */
  play(name, o = {}) {
    const boost = this.enraged && name !== "enrage" ? this.settings.enragedSpeed : 1;
    return this.clips.play(name, { ...o, speed: (o.speed ?? 1) * boost });
  }

  /** Walks or flies straight ahead: the clip's own speed keeps the feet from sliding. */
  goForward(clip, { speed = 1, fade = 0.45 } = {}) {
    const layer = this.play(clip, { fade, speed });
    this.speed = (layer.info.speed ?? 0) * layer.speed * this.settings.scale * smooth(0, 0.6, layer.weight);
  }

  /** Turns the whole body towards a yaw in degrees, at most `rate` degrees per second. */
  steer(yaw, rate, dt) {
    const before = this.yaw;
    this.yaw = wrap(this.yaw + clamp(wrap(yaw - this.yaw), -rate * dt, rate * dt));
    return dt > 0 ? (wrap(this.yaw - before) / dt) * this.leftSign : 0;    // positive = turning left
  }

  yawTo(point) { return Math.atan2(point.x - this.position.x, point.z - this.position.z) / DEG; }
  distanceTo(point) { return Math.hypot(point.x - this.position.x, point.z - this.position.z); }
  groundAt(x, z) { return this.options.getGroundHeight?.(x, z) ?? this.home.y; }

  // ── the parts of a frame ──────────────────────────────────────────────

  #readPlayer() {
    const p = this.options.getPlayer?.();
    if (!p) return null;
    const position = p.position ?? p;                 // a plain Vector3 is fine too
    return { position, radius: p.radius ?? 0.4, height: p.height ?? 1.8, grounded: p.grounded ?? true, alive: p.alive ?? true };
  }

  /** What the brain wants to know about the player: distance, and the angle (positive = on the left). */
  #measure() {
    if (!this.player?.alive) return { distance: Infinity, angle: 0, yaw: this.yaw, exists: false };
    const yaw = this.yawTo(this.player.position);
    return { exists: true, distance: this.distanceTo(this.player.position) / this.settings.scale, yaw, angle: wrap(yaw - this.yaw) * this.leftSign };
  }

  #moveRoot(dt) {
    const a = this.yaw * DEG;
    this.position.x += Math.sin(a) * this.speed * dt;
    this.position.z += Math.cos(a) * this.speed * dt;
    this.position.y = this.groundAt(this.position.x, this.position.z);
    this.root.position.set(this.position.x, this.position.y + this.altitude * this.settings.scale, this.position.z);
    this.root.rotation.y = a;
  }

  /**
   * Bends the neck so that the head looks at the player.
   * We walk along the chain root -> head and add up the rotations. Then every neck joint takes a
   * part of the extra turn (see SHARE), so the neck bends in one soft curve.
   */
  #turnHead(dt) {
    const { rot, index } = this.clips, s = this.settings;
    const ids = this.chainIds ??= CHAIN.map((n) => index.get(n));
    const global = []; let g = [0, 0, 0, 1];
    for (const i of ids) { if (i !== undefined) g = Q.mul(g, rot.subarray(i * 4, i * 4 + 4)); global.push(g); }

    // the way the head looks in the clip, as two angles in the dragon's own space (+X is its left)
    const f = Q.rotate(g, [0, 0, 1]), headYaw = Math.atan2(f[0], f[2]) / DEG, headPitch = Math.asin(clamp(f[1], -1, 1)) / DEG;
    let wantYaw = 0, wantPitch = 0;
    if (this.see.exists && (this.aim.yaw || this.aim.pitch) && this.mouthLocal) {
      const p = this.player, t = this.scratch.a.set(p.position.x, p.position.y + p.height * 0.55, p.position.z);
      const local = this.B.Vector3.TransformCoordinates(t, this.modelRoot.getWorldMatrix().clone().invert());
      const d = local.subtract(this.mouthLocal), flat = Math.hypot(d.x, d.z);
      const yaw = Math.atan2(d.x, d.z) / DEG, pitch = Math.atan2(d.y, Math.max(flat, 2)) / DEG;
      if (Math.abs(yaw) < 125) {                      // behind its back it does not try
        wantYaw = (clamp(yaw, -s.lookYaw, s.lookYaw) - headYaw) * this.aim.yaw;
        wantPitch = clamp(pitch - headPitch, -s.lookPitchDown, s.lookPitchUp) * this.aim.pitch;
      }
    }
    // smooth, and never faster than aim.speed
    const ease = 1 - Math.exp(-5 * dt), step = this.aim.speed * dt;
    this.lookYaw += clamp((wantYaw - this.lookYaw) * ease, -step, step);
    this.lookPitch += clamp((wantPitch - this.lookPitch) * ease, -step, step);
    if (Math.abs(this.lookYaw) + Math.abs(this.lookPitch) < 0.01) return;

    const side = headYaw + this.lookYaw;              // the axis for looking up and down is the head's own side axis
    const ax = Math.cos(side * DEG), az = -Math.sin(side * DEG);
    let parent = global[4];
    for (let k = 5; k < ids.length; k++) {
      const turn = Q.mul(Q.axis(ax, 0, az, -this.lookPitch * SHARE[k]), Q.axis(0, 1, 0, this.lookYaw * SHARE[k]));
      const mine = Q.mul(turn, global[k]);
      rot.set(Q.mul(Q.inv(parent), mine), ids[k] * 4);
      parent = mine;
    }
  }

  #updateHitboxes() {
    for (const h of this.hitboxes) this.B.Vector3.TransformCoordinatesToRef(h.offset, h.node.getWorldMatrix(), h.center);
    this.debug?.forEach((m, i) => m.position.copyFrom(this.hitboxes[i].center));
    const mouth = this.nodes.get("socket_mouth").getWorldMatrix(), head = this.nodes.get("head").getWorldMatrix();
    mouth.getTranslationToRef(this.effects.mouth);
    this.B.Vector3.TransformNormalToRef(this.scratch.b.set(0, 0, 1), head, this.effects.dir); this.effects.dir.normalize();
    this.mouthLocal = this.B.Vector3.TransformCoordinates(this.effects.mouth, this.modelRoot.getWorldMatrix().clone().invert());
  }

  // ── attacks ───────────────────────────────────────────────────────────

  /** The clips tell us, through their events, exactly when a bite can hurt or when fire starts. */
  #clipEvent(e, layer) {
    const at = e.socket ? this.nodes.get(e.socket).getAbsolutePosition().clone() : this.root.position.clone();
    const fx = this.effects, ground = () => { at.y = this.groundAt(at.x, at.z); return at; };
    switch (e.type) {
      case "damage_start":
        if (e.attack === "gust") break;               // the wind is handled by "gust" below
        // the tail hurts along most of its length, everything else only at its socket
        for (const n of e.attack === "tail" ? ["tail_04", "tail_06", "tail_08", "tail_10", e.socket] : [e.socket])
          this.windows.push({ node: this.nodes.get(n), id: e.attack + e.socket, last: null });
        this.aim.speed = 6;                           // the head no longer follows: now you can dodge
        break;
      case "damage_end": this.windows = this.windows.filter((w) => w.id !== e.attack + e.socket); break;
      case "fire_start": this.fire.on = true; if (this.state.attack?.aim) this.aim.speed = this.settings.fireAimSpeed; break;
      case "fire_stop": this.fire.on = false; break;
      case "gust": this.#gust(e); fx.dust(ground(), 40, 1.5); break;
      case "shockwave": this.#shockwave(e); break;
      case "footstep": if (e.heavy || layer.name === "run") fx.dust(ground(), e.heavy ? 26 : 8, e.heavy ? 1.3 : 0.8); break;
      case "impact": case "touchdown": case "body_fall": case "ground_impact": case "head_fall": fx.dust(ground(), 34, 1.6); break;
      case "vulnerable_start": this.vulnerable = true; break;
      case "vulnerable_end": this.vulnerable = false; break;
    }
    this.options.onEvent?.({ ...e, clip: layer.name, position: at });
  }

  /** Bites, claws and tail: did the ball around the socket sweep through the player since the last frame? */
  #updateAttackWindows() {
    const a = this.state.attack; if (!a || !this.windows.length) return;
    for (const w of this.windows) {
      const now = w.node.getAbsolutePosition().clone(), from = w.last ?? now; w.last = now;
      if (this.state.hasHit || !this.player?.alive) continue;
      const steps = Math.max(1, Math.ceil(this.B.Vector3.Distance(from, now) / 1));
      for (let i = 1; i <= steps; i++) {
        const c = this.B.Vector3.Lerp(from, now, i / steps);
        if (this.#gapToPlayer(c) < a.radius * this.settings.scale) { this.state.hasHit = true; this.#hitPlayer(a, a.damage, a.push, c); break; }
      }
    }
  }

  /** Distance from a point to the player's body (a standing capsule). */
  #gapToPlayer(p) {
    const q = this.player, y = clamp(p.y, q.position.y + q.radius, q.position.y + q.height - q.radius);
    return Math.hypot(p.x - q.position.x, p.y - y, p.z - q.position.z) - q.radius;
  }

  #hitPlayer(attack, damage, push = 0, from = this.root.position) {
    const p = this.player.position, away = new this.B.Vector3(p.x - this.position.x, 0, p.z - this.position.z);
    if (away.lengthSquared() < 1e-4) away.z = 1; away.normalize().scaleInPlace(push); away.y = push * 0.3;
    this.options.onPlayerHit?.({ attack: attack.clip, damage: damage * (this.enraged ? this.settings.enragedDamage : 1), knockback: away, from: from.clone() });
  }

  #gust(e) {
    const a = this.state.attack; if (!a || !this.see.exists) return;
    if (this.see.distance < e.radius && Math.abs(this.see.angle) < e.arc / 2) this.#hitPlayer(a, a.damage, a.push);
  }

  #shockwave(e) {
    const l = this.nodes.get("socket_wrist_L").getAbsolutePosition(), r = this.nodes.get("socket_wrist_R").getAbsolutePosition();
    const c = this.B.Vector3.Center(l, r); c.y = this.groundAt(c.x, c.z);
    this.effects.ring(c, e.radius * this.settings.scale);
    const a = this.state.attack ?? { clip: "shockwave", waveDamage: 15, push: 12 };
    if (!this.player?.alive || !this.player.grounded || this.state.hasHit) return;   // jump over it!
    if (Math.hypot(this.player.position.x - c.x, this.player.position.z - c.z) < e.radius * this.settings.scale) { this.state.hasHit = true; this.#hitPlayer(a, a.waveDamage ?? a.damage, a.push, c); }
  }

  #updateFire(dt) {
    const f = this.fire, fx = this.effects, s = this.settings, k = s.scale;
    fx.power = approach(fx.power, f.on ? 1 : 0, dt * (f.on ? 6 : 4));
    f.reach = f.on ? Math.min(s.fireRange * k, f.reach + 38 * k * dt) : 0;            // the flame needs time to get there
    // where the stream meets the ground
    const down = -fx.dir.y, height = fx.mouth.y - this.groundAt(fx.mouth.x, fx.mouth.z);
    const toGround = down > 0.02 ? height / down : Infinity;
    fx.hitsGround = f.on && toGround < f.reach; const run = Math.min(toGround, f.reach);
    fx.hit.copyFrom(fx.dir).scaleInPlace(run).addInPlace(fx.mouth);
    // glow in throat and chest: breathing in, fire and rage make it brighter
    const inhale = f.on || (this.state?.attack?.aim && this.clips.time < 1.2) ? 1.6 : 0;
    this.glow += ((this.isDead ? -1 : inhale + (this.enraged ? 0.9 : 0)) - this.glow) * (1 - Math.exp(-3 * dt));
    this.materials.forEach((m) => { m.emissiveIntensity = Math.max(0, 1 + this.glow); });

    f.tick -= dt;
    if (!f.on || f.tick > 0 || !this.player?.alive) return;
    const p = this.player, d = new this.B.Vector3(p.position.x, p.position.y + p.height / 2, p.position.z).subtractInPlace(fx.mouth);
    const along = this.B.Vector3.Dot(d, fx.dir), off = Math.sqrt(Math.max(0, d.lengthSquared() - along * along));
    const inStream = along > 0 && along < run + 1 && off < 0.6 * k + along * Math.tan(s.fireHalfAngle * DEG) + p.radius;
    const inFlames = fx.hitsGround && Math.hypot(p.position.x - fx.hit.x, p.position.z - fx.hit.z) < 3.4 * k + p.radius && p.position.y < fx.hit.y + 2.5;
    if (inStream || inFlames) { f.tick = s.fireTick; this.#hitPlayer(this.state.attack ?? { clip: "fire" }, this.state.attack?.damage ?? 7, 0, fx.mouth); }
  }

  #endAttack() { this.windows = []; this.fire.on = false; this.vulnerable = false; }

  // ── choices ───────────────────────────────────────────────────────────

  /** Picks an attack that fits where the player is. Returns null when none does. */
  chooseAttack() {
    const { distance, angle } = this.see;
    const fits = this.attacks.filter((a) => {
      const inAngle = [angle, angle + 360].some((x) => x >= a.angle[0] && x <= a.angle[1]);   // 100..260 means "behind"
      return inAngle && distance >= a.range[0] && distance <= a.range[1] && !(this.cooldowns[a.clip] > 0);
    });
    let pick = this.random() * fits.reduce((sum, a) => sum + a.weight * (a.clip === this.lastAttack ? 0.35 : 1), 0);
    for (const a of fits) { pick -= a.weight * (a.clip === this.lastAttack ? 0.35 : 1); if (pick <= 0) return a; }
    return null;
  }

  /** Is the player close enough, and in view, to be noticed? */
  noticesPlayer() {
    const s = this.settings;
    return this.see.exists && this.see.distance < s.noticeDistance && (Math.abs(this.see.angle) < s.noticeAngle || this.see.distance < 14) && !this.playerTooFar();
  }
  playerTooFar() {
    const p = this.player?.position;
    return !this.see.exists || Math.hypot(p.x - this.home.x, p.z - this.home.z) > this.settings.forgetDistance;
  }
}

// ─────────────────────────────── 6. STATES ─────────────────────────────
//
//   sleep ─▶ wake ─┐
//   patrol ────────┴▶ notice ─▶ stalk ◀──────────────┐
//                                │  ├─▶ attack ──────┤
//                                │  ├─▶ enrage ──────┤   (once, below half health)
//                                │  └─▶ takeoff ─▶ circle ─▶ strafe / dive ─▶ circle ─▶ approachLanding ─▶ land ─┐
//                                ▲───────────────────────────────────────────────────────────────────────────────┘
//   stagger, flinch and dead can interrupt.
//
// Each state may have  enter(d)  once,  update(d, dt)  every frame,  exit(d).   `d` is the dragon.
// Add your own state by adding an object here and calling  d.setState("yourState").

/** Shared by the states that just play one clip and then go on. */
const playThen = (clip, next, o = {}) => ({
  enter(d) { d.speed = 0; d.play(clip, { fade: 0.3, restart: true, ...o }); if (o.aim) Object.assign(d.aim, o.aim); },
  update(d) { if (d.clips.done) d.setState(typeof next === "function" ? next(d) : next); },
  canFlinch: false,
});

const STATES = {
  sleep: {
    enter(d) { d.speed = 0; d.altitude = 0; d.aim.yaw = d.aim.pitch = 0; d.play("sleep", { fade: 1 }); },
    update(d) { if (d.see.distance < d.settings.wakeDistance) d.setState("wake"); },
  },
  wake: playThen("wake", (d) => (d.see.distance < d.settings.noticeDistance ? "notice" : "patrol"), { fade: 0.4, aim: { yaw: 0.3, pitch: 0.2 } }),

  /** Strolls around its home: walk to a point, stand, look around, next point. */
  patrol: {
    enter(d) { d.speed = 0; d.altitude = 0; d.state.wait = 1.5; d.aim.yaw = d.aim.pitch = 0; d.play("idle", { fade: 0.6 }); },
    update(d, dt) {
      const s = d.state;
      if (d.noticesPlayer()) return d.setState("notice");
      if (s.goal) {
        const off = wrap(d.yawTo(s.goal) - d.yaw) * d.leftSign;
        if (d.distanceTo(s.goal) < 7) { s.goal = null; s.wait = 4 + d.random() * 5; d.speed = 0; d.play(d.random() < 0.6 ? "idle_look" : "idle", { fade: 0.6, loop: true }); }
        else if (Math.abs(off) > 55 && !s.walking) turnInPlace(d, off, dt);
        else { s.walking = true; d.goForward("walk"); d.steer(d.yawTo(s.goal), d.settings.walkTurnRate, dt); }
      } else if ((s.wait -= dt) < 0) {
        const a = d.random() * 6.283, r = Math.sqrt(d.random()) * d.settings.patrolRadius;
        s.goal = new d.B.Vector3(d.home.x + Math.sin(a) * r, 0, d.home.z + Math.cos(a) * r); s.walking = false;
      }
    },
  },
  goHome: {
    enter(d) { d.aim.yaw = d.aim.pitch = 0; },
    update(d, dt) {
      if (d.noticesPlayer()) return d.setState("stalk");
      if (d.distanceTo(d.home) < 8) return d.setState("patrol");
      d.goForward("walk"); d.steer(d.yawTo(d.home), d.settings.walkTurnRate, dt);
    },
  },

  /** "I have seen you": raises its head, growls, then roars. */
  notice: {
    enter(d) { d.speed = 0; d.play("alert", { fade: 0.4 }); },
    update(d) {
      if (!d.clips.done) return;
      if (d.clips.name === "alert") { d.play("roar", { fade: 0.3 }); d.aim.pitch = 0.3; } else d.setState("stalk");
    },
  },

  /** The centre of the fight: closes in, keeps facing the player, and chooses what to do next. */
  stalk: {
    canFlinch: true,
    enter(d) { d.altitude = 0; d.state.pause = between(d.enraged ? d.settings.enragedPause : d.settings.pause, d.random); },
    update(d, dt) {
      const s = d.settings, { distance, angle } = d.see;
      d.groundTime += dt;
      if (!d.see.exists || d.playerTooFar()) return d.setState("goHome");
      if (!d.enraged && d.health < d.maxHealth * s.enrageAt) return d.setState("enrage");
      if ((d.state.pause -= dt) <= 0) {
        const waited = d.groundTime > (d.hasFlown ? s.flightCooldown : s.firstFlightAfter);
        if (s.canFly && (waited || (distance > 55 && d.groundTime > 6)) && d.random() < 0.6) return d.setState("takeoff");
        const attack = d.chooseAttack();
        if (attack) return d.setState("attack", { attack });
        if (d.state.pause < -0.4) d.state.pause = 0.15;                      // look again in a moment
      }
      // moving
      const moving = d.speed > 0.5;
      if (distance > s.stopAt + (moving ? 0 : 3) && Math.abs(angle) < (moving ? 80 : 40)) {
        const run = distance > (d.clips.name === "run" ? s.runBeyond - 7 : s.runBeyond);
        d.goForward(run ? "run" : "walk", { speed: run ? 1 : 1.25 });
        d.steer(d.see.yaw, run ? s.runTurnRate : s.walkTurnRate, dt);
      } else if (Math.abs(angle) > (d.state.turning ? 8 : 24)) { d.state.turning = true; turnInPlace(d, angle, dt); }
      else { d.state.turning = false; d.speed = 0; d.play("idle", { fade: 0.4 }); }
    },
  },

  attack: {
    enter(d, { attack }) {
      d.speed = 0; d.lastAttack = attack.clip; d.cooldowns[attack.clip] = attack.cooldown * (d.enraged ? 0.65 : 1);
      if (attack.aim === "all") Object.assign(d.aim, { yaw: 1, pitch: 1, speed: 40 });
      else if (attack.aim === "pitch") Object.assign(d.aim, { yaw: 0, pitch: 0.7, speed: 25 });
      else if (attack.clip.startsWith("bite")) Object.assign(d.aim, { yaw: 0.85, pitch: 0.55 });
      else Object.assign(d.aim, { yaw: 0.25, pitch: 0.15 });
      d.play(attack.clip, { fade: 0.22, restart: true });
    },
    update(d) { if (d.clips.done) d.setState("stalk"); },
  },

  flinch: {
    enter(d) { d.speed = 0; d.flinchIn = d.settings.flinchCooldown; d.play(d.see.angle > 0 ? "hit_left" : "hit_right", { fade: 0.08, restart: true }); },
    update(d) { if (d.clips.done) d.setState("stalk"); },
  },
  stagger: playThen("stagger", "stalk", { fade: 0.15, aim: { yaw: 0, pitch: 0 } }),
  enrage: {
    enter(d) { d.speed = 0; d.enraged = true; d.aim.pitch = 0.2; d.aim.yaw = 0.4; d.play("enrage", { fade: 0.3 }); },
    update(d) { if (d.clips.done) d.setState("stalk"); },
  },

  // ── in the air ──
  takeoff: {
    enter(d) { d.speed = 0; d.hasFlown = true; d.passes = Math.round(between(d.settings.passesPerFlight, d.random)); Object.assign(d.aim, { yaw: 0.4, pitch: 0.3 }); d.play("takeoff", { fade: 0.25, restart: true }); },
    update(d) {
      const t = d.clips.time;
      d.altitude = ClipPlayer.rootHeight("takeoff", t, d.settings.flightHeight);
      d.speed = 12 * smooth(1.2, 2.9, t) * d.settings.scale;
      if (d.clips.done) d.setState("circle");
    },
  },

  /** Flies away from the player, swings round in a wide curve, and starts the next pass when it is lined up. */
  circle: {
    enter(d) { d.state.away = true; d.state.speed = d.speed; d.state.next = d.random() < 0.5 ? "strafe" : "dive"; Object.assign(d.aim, { yaw: 0.5, pitch: 0.5 }); },
    update(d, dt) {
      const s = d.settings, st = d.state, { distance, angle } = d.see;
      d.altitude = approach(d.altitude, s.flightHeight, 6 * dt);
      if (!d.see.exists || d.playerTooFar()) d.passes = 0;
      if (d.passes <= 0 && d.stateTime > 1.5) return d.setState("approachLanding");
      if (st.away && distance > 50) st.away = false;
      let rate = 0;
      if (st.away) rate = d.steer(Math.abs(angle) > 90 ? d.yaw : d.see.yaw + 180, s.flyTurnRate * 0.5, dt);
      else {
        rate = d.steer(d.see.yaw, s.flyTurnRate, dt);
        if (Math.abs(angle) < 7) {
          if (st.next === "dive" && distance < 38 && distance > 30) return d.setState("dive", { attack: AIR_ATTACKS.dive_attack });
          if (st.next === "strafe" && distance < 44 && distance > 28) return d.setState("strafe", { attack: AIR_ATTACKS.fire_air });
        }
        if (distance < 26) st.away = true;                                   // too close: another round
      }
      st.rate = (st.rate ?? 0) + (rate - (st.rate ?? 0)) * Math.min(1, 4 * dt);
      const bank = Math.abs(st.rate) > (d.clips.name.startsWith("bank") ? 8 : 16);
      d.goForward(bank ? (st.rate > 0 ? "bank_left" : "bank_right") : "fly", { fade: 0.7 });
      d.speed = st.speed = approach(st.speed, 17 * s.scale, 9 * dt);
    },
  },

  /** Flies straight over the player and burns everything on the way. */
  strafe: {
    enter(d) { Object.assign(d.aim, { yaw: 1, pitch: 1, speed: 60 }); d.play("fire_air", { fade: 0.5, restart: true }); },
    update(d, dt) {
      d.speed = approach(d.speed, 14 * d.settings.scale, 6 * dt);
      d.altitude = approach(d.altitude, d.settings.flightHeight - 2, 3 * dt);
      if (d.see.distance > 20) d.steer(d.see.yaw, 9, dt);
      if (Math.abs(d.see.angle) > 70 || d.stateTime > 5.5) { d.passes--; d.setState("circle"); }
    },
  },
  /** Folds its wings, drops on the player with its talons first, and climbs again. */
  dive: {
    enter(d) { d.state.from = d.altitude; Object.assign(d.aim, { yaw: 0.3, pitch: 0.3 }); d.play("dive_attack", { fade: 0.35, restart: true, speed: 1 / (d.enraged ? d.settings.enragedSpeed : 1) }); },
    update(d, dt) {
      const t = d.clips.time;
      d.speed = approach(d.speed, 24 * d.settings.scale, 26 * dt);
      d.altitude = ClipPlayer.rootHeight("dive_attack", t, d.state.from);
      if (t < 1) d.steer(d.see.yaw, 20, dt);
      if (d.clips.done) { d.passes--; d.setState("circle"); }
    },
  },
  /** Comes in, slows down to a hover and sinks. */
  approachLanding: {
    enter(d) { d.state.slow = false; },
    update(d, dt) {
      const s = d.settings, st = d.state, goal = d.playerTooFar() ? d.home : d.player.position, far = d.distanceTo(goal) / s.scale;
      if (!st.slow) {
        const rate = d.steer(d.yawTo(goal), s.flyTurnRate, dt);
        d.goForward(Math.abs(rate) > 14 ? (rate > 0 ? "bank_left" : "bank_right") : "glide", { fade: 0.8 });
        d.speed = 16 * s.scale; d.altitude = approach(d.altitude, 11, 3 * dt);
        if ((far < 34 && Math.abs(wrap(d.yawTo(goal) - d.yaw)) < 15) || d.stateTime > 14) st.slow = true;
        return;
      }
      d.play("hover", { fade: 0.8 });
      d.steer(d.yawTo(goal), 30, dt); d.speed = approach(d.speed, 0, 11 * dt);
      d.altitude = approach(d.altitude, 5.6, 4 * dt);
      if (d.altitude < 5.7 && d.speed < 1) d.setState("land");
    },
  },
  land: {
    enter(d) { d.speed = 0; d.state.from = d.altitude; d.groundTime = 0; d.play("land", { fade: 0.3, restart: true }); },
    update(d) { d.altitude = ClipPlayer.rootHeight("land", d.clips.time, d.state.from); if (d.clips.done) { d.altitude = 0; d.setState("stalk"); } },
    exit(d) { d.altitude = 0; },
  },

  dead: {
    enter(d) {
      d.aim.yaw = d.aim.pitch = 0; d.state.from = d.altitude;
      d.state.falling = d.altitude > 2;
      if (!d.state.falling) { d.speed = 0; d.altitude = 0; }
      d.play(d.state.falling ? "death_fall" : "death_ground", { fade: 0.25, restart: true, speed: 1 / (d.enraged ? d.settings.enragedSpeed : 1) });
      d.options.onDeath?.(d);
    },
    update(d, dt) {
      if (!d.state.falling) return;
      d.altitude = ClipPlayer.rootHeight("death_fall", d.clips.time, d.state.from); d.speed = approach(d.speed, 0, (d.altitude > 0 ? 5 : 40) * dt);
    },
  },
};

/** Turns on the spot with the stepping clip, exactly as fast as its feet step. */
function turnInPlace(d, angle, dt) {
  const layer = d.play(angle > 0 ? "turn_left" : "turn_right", { fade: 0.35, speed: d.settings.turnClipSpeed });
  d.speed = 0;
  d.yaw = wrap(d.yaw + layer.info.turnRate * layer.speed * d.leftSign * layer.weight * dt);
}

// ─────────────────────────────── 7. LOADING ────────────────────────────

/**
 * Loads the dragon and starts it.
 * @param {object} options
 * @param {BABYLON.Scene} options.scene
 * @param {string|File|ArrayBufferView} options.modelUrl   dragon.glb
 * @param {string|File|ArrayBufferView} [options.lodUrl]   dragon_lods.glb
 * @param {[number, number]} [options.lodDistances]        where the two lighter meshes take over, default [75, 140]
 * @param {object} options.manifest                        the parsed dragon.clips.json
 * @param {BABYLON.Vector3} [options.position]             its home, default 0,0,0
 * @param {number} [options.yaw]                           where it looks, in degrees
 * @param {() => ({position, radius?, height?, grounded?, alive?})} options.getPlayer
 * @param {(hit: {attack, damage, knockback, from}) => void} [options.onPlayerHit]
 * @param {(x: number, z: number) => number} [options.getGroundHeight]   for hills; default: flat
 * @param {(e: {type, clip, position}) => void} [options.onEvent]        footstep, roar, wingbeat, jaw_snap ... for sound and camera shake
 * @param {(state: string) => void} [options.onStateChange]
 * @param {(info: {dealt, part, health, maxHealth}) => void} [options.onDamaged]
 * @param {(dragon: DragonEnemy) => void} [options.onDeath]
 * @param {Partial<typeof DEFAULT_SETTINGS>} [options.settings]
 * @param {typeof DEFAULT_ATTACKS} [options.attacks]
 * @param {boolean} [options.autoUpdate=true]              false: you call dragon.update(dt)
 * @param {boolean} [options.fireLight=true]
 * @param {object} [options.BABYLON]                       pass your import when Babylon is not a global
 * @returns {Promise<DragonEnemy>}
 */
export async function createDragonEnemy(options) {
  const B = options.BABYLON ?? globalThis.BABYLON, { scene } = options;
  if (!B) throw new Error("Babylon.js was not found: pass it as options.BABYLON");
  if (!options.manifest) throw new Error("Pass the contents of dragon.clips.json as options.manifest");

  // load(): newer Babylon versions have a function for it, older ones a static method
  const load = (src) => B.LoadAssetContainerAsync ? B.LoadAssetContainerAsync(src, scene, { pluginExtension: ".glb" })
    : B.SceneLoader.LoadAssetContainerAsync("", src, scene, undefined, ".glb");
  const [box, lodBox] = await Promise.all([load(options.modelUrl), options.lodUrl ? load(options.lodUrl) : null]);

  const modelRoot = box.rootNodes[0], root = new B.TransformNode("dragon", scene);
  box.addAllToScene();
  modelRoot.parent = root;                          // our own node on top: we move this one, the model keeps its place inside
  root.scaling.setAll(options.settings?.scale ?? 1);
  const meshes = box.meshes.filter((m) => m.getTotalVertices?.() > 0), skeleton = box.skeletons[0];
  meshes.forEach((m) => { m.alwaysSelectAsActiveMesh = true; });   // its box is that of the rest pose, so never cull by it
  const nodes = new Map(modelRoot.getDescendants(false).map((n) => [n.name, n]));
  const animationGroups = [...box.animationGroups];

  if (lodBox) {
    const distances = options.lodDistances ?? [75, 140];
    lodBox.meshes.filter((m) => m.getTotalVertices?.() > 0).forEach((far) => {
      const level = /LOD2/.test(far.name + far.parent?.name) ? 1 : 0;
      const near = meshes.find((m) => m.material.name === far.material.name);
      if (!near) return;
      scene.addMesh(far); far.material = near.material; far.skeleton = skeleton; far.parent = near.parent; far.alwaysSelectAsActiveMesh = true;
      near.addLODLevel(distances[level], far);
    });
  }

  const dragon = new DragonEnemy(B, options, { root, modelRoot, meshes, skeleton, nodes, animationGroups, materials: [...new Set(meshes.map((m) => m.material))] });
  animationGroups.forEach((g) => { g.stop(); g.dispose(); });      // ClipPlayer has its own copy of the keys now
  if (options.autoUpdate !== false) dragon.observer = scene.onBeforeRenderObservable.add(() => dragon.update(scene.getEngine().getDeltaTime() / 1000));
  return dragon;
}
