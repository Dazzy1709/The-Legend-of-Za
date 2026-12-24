// src/babylon/core/MotionFx.ts
// The modern-game motion feel (2026-11-26, the user's ask: "a bit of blur and dynamics" when the camera moves, he runs or swings): one
// small full-screen pass after the rest of the picture —
//  - turning the view smears the picture a little the way it's turning (a camera motion blur);
//  - a sprint, and the moment of a swing, pull the edges outward (a speed blur);
//  - a blow landing splits the colour a hair at the edges (chromatic aberration).
// The middle of the screen (him) always stays sharp. When nothing's moving it costs one plain copy of the picture.

import { Effect, PostProcess, type Camera, Vector2 } from "@babylonjs/core";

Effect.ShadersStore["motionFxFragmentShader"] = `
  precision highp float;
  varying vec2 vUV;
  uniform sampler2D textureSampler;
  uniform vec2 dir;
  uniform float radial;
  uniform float chroma;
  uniform float sharpen;
  uniform vec2 texel;
  void main() {
    vec4 base = texture2D(textureSampler, vUV);
    // Rendering below the screen's own resolution (the governor's last resort): contrast-adaptive sharpening (AMD's CAS, the idea of
    // FSR 1's second half) — edges brought back crisp, more where the picture's soft, less where it's already contrasty (no halos).
    if (sharpen > 0.001) {
      vec3 n = texture2D(textureSampler, vUV + vec2(0.0, texel.y)).rgb;
      vec3 s = texture2D(textureSampler, vUV - vec2(0.0, texel.y)).rgb;
      vec3 e = texture2D(textureSampler, vUV + vec2(texel.x, 0.0)).rgb;
      vec3 w = texture2D(textureSampler, vUV - vec2(texel.x, 0.0)).rgb;
      vec3 mn = min(min(min(n, s), min(e, w)), base.rgb);
      vec3 mx = max(max(max(n, s), max(e, w)), base.rgb);
      vec3 amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, vec3(0.0001)), 0.0, 1.0));
      // (Only real edges: below the film grain's own contrast nothing's sharpened — it turned the grain over the flat fog into a blocky
      // speckle on a Retina screen, 2026-11-29.)
      vec3 spread = mx - mn;
      float edgy = smoothstep(0.05, 0.12, max(spread.r, max(spread.g, spread.b)));
      vec3 wgt = -amp * edgy / mix(8.0, 5.0, sharpen);
      base.rgb = clamp((base.rgb + (n + s + e + w) * wgt) / (1.0 + 4.0 * wgt), 0.0, 1.0);
    }
    if (length(dir) + radial + chroma < 0.0004) { gl_FragColor = base; return; }
    vec2 toC = vUV - vec2(0.5);
    // (Sharp in the middle where he is, the blur growing toward the edges.)
    float edge = smoothstep(0.06, 0.55, length(toC * vec2(1.25, 1.0)));
    vec4 acc = base;
    float w = 1.0;
    for (int i = 1; i <= 7; i++) {
      float t = float(i) / 7.0;
      float k = 1.0 - t * 0.6;
      vec2 off = (dir * t + toC * radial * t) * edge;
      acc += texture2D(textureSampler, vUV - off) * k;
      w += k;
    }
    vec4 col = acc / w;
    if (chroma > 0.0004) {
      vec2 co = toC * chroma * edge;
      col.r = mix(col.r, texture2D(textureSampler, vUV + co).r, 0.7);
      col.b = mix(col.b, texture2D(textureSampler, vUV - co).b, 0.7);
    }
    gl_FragColor = vec4(col.rgb, base.a);
  }`;

export class MotionFx {
  private readonly pass: PostProcess;
  private readonly dir = new Vector2();
  private radial = 0;
  private chroma = 0;
  private lastAlpha: number | null = null;
  private lastBeta = 0;
  private readonly camera: Camera;
  /** Whether the pass is on the camera: taken off while there's none of it (low graphics, cutscenes), so it costs no extra pass then. */
  private attached = true;

  constructor(camera: Camera) {
    this.camera = camera;
    this.pass = new PostProcess("motionFx", "motionFx", ["dir", "radial", "chroma", "sharpen", "texel"], null, 1, camera);
    this.pass.onApply = (effect) => {
      effect.setVector2("dir", this.dir);
      effect.setFloat("radial", this.radial);
      effect.setFloat("chroma", this.chroma);
      effect.setFloat("sharpen", this.attachedSharpen);
      effect.setFloat2("texel", 1 / Math.max(1, this.pass.width), 1 / Math.max(1, this.pass.height));
    };
  }

  /** How much to sharpen (0-1): rendering below the screen's resolution (see GameEngine.setRenderScale). Only ever in this pass when it's on anyway — never a pass of its own. */
  private sharpenAmount = 0;
  private attachedSharpen = 0;
  setSharpen(amount: number) {
    this.sharpenAmount = Math.max(0, Math.min(1, amount));
  }

  /**
   * Each frame: the camera's turn (its alpha/beta now), how fast he's going as a share of a full sprint (0-1), and the moment of a swing
   * or blow (0-1, decaying — see PlayerController.motionPulse). `strength`: how much of it the graphics setting has (0 off, 1 full —
   * medium a lighter touch).
   */
  update(dt: number, alpha: number, beta: number, sprint: number, pulse: number, strength: number) {
    const on = strength > 0;
    if (on !== this.attached) {
      if (on) this.camera.attachPostProcess(this.pass);
      else this.camera.detachPostProcess(this.pass);
      this.attached = on;
    }
    this.attachedSharpen = strength > 0 ? this.sharpenAmount : 0;
    if (strength <= 0 || dt <= 0) {
      this.dir.set(0, 0);
      this.radial = this.chroma = 0;
      this.lastAlpha = null;
      return;
    }
    if (this.lastAlpha === null) {
      this.lastAlpha = alpha;
      this.lastBeta = beta;
    }
    let da = alpha - this.lastAlpha;
    if (Math.abs(da) > Math.PI) da = 0; // (wrapped round)
    const db = beta - this.lastBeta;
    this.lastAlpha = alpha;
    this.lastBeta = beta;
    // Turn rate (rad/s) to a smear across the screen — none for the slightest drift, capped so a flick never turns the picture to soup.
    const rx = da / dt;
    const ry = db / dt;
    // (2026-11-27: a bit stronger again — between the first look's 0.028 / 0.35 / 0.0065 and the subtle 0.014 / 0.6 / 0.0032.)
    // (Much less again for turning the view — 2026-11-27, the user: subtle when the camera moves, strong when he jumps, sprints, rolls.)
    const smear = (r: number) => Math.sign(r) * Math.min(0.007, Math.max(0, Math.abs(r) - 1.0) * 0.0018) * strength;
    const want = new Vector2(smear(rx), -smear(ry) * 0.7);
    const k = Math.min(1, dt * 18);
    this.dir.x += (want.x - this.dir.x) * k;
    this.dir.y += (want.y - this.dir.y) * k;
    const wantRadial = (Math.max(0, sprint - 0.45) * 0.055 + pulse * 0.032) * strength; // (sprint, jumps, rolls, swings: was 0.032 / 0.024 and from 0.6 of a sprint)
    this.radial += (wantRadial - this.radial) * Math.min(1, dt * 12);
    this.chroma += (pulse * 0.008 * strength - this.chroma) * Math.min(1, dt * 20); // (was 0.012, then 0.005)
  }

  dispose() {
    this.pass.dispose();
  }
}
