// src/babylon/core/Atmosphere.ts
// The light in the air (2026-12-22): contact shading where things meet (ambient occlusion), shafts of light through whatever stands before
// the sun, and the haze itself lit toward it. Two small passes ahead of the rest of the picture's, on a computer only.
//
// The depth it all needs comes free: the scene's own (multisampled) depth buffer, resolved into a texture as the picture is — nothing in
// the world is drawn a second time for it (Babylon's DepthRenderer and SSAO2 would draw all of it again).

import { Color3, Constants, Effect, Matrix, PostProcess, Vector3, type Camera, type RenderTargetWrapper, type Scene } from "@babylonjs/core";

const DEPTH = `
  uniform sampler2D depthSampler;
  uniform vec4 proj; // (the projection's x scale, y scale, and its two depth terms)
  float viewZ(vec2 uv) { return proj.w / (texture2D(depthSampler, uv).r * 2.0 - 1.0 - proj.z); }
  vec3 viewPos(vec2 uv, float z) { return vec3((uv * 2.0 - 1.0) / proj.xy * z, z); }
`;

// Half size: R the occlusion, G the shafts, B how far off (to spread it back over the full picture without bleeding over edges), A how warm
// or cool the light is that comes off what stands near (light bounced from one thing to the next — 2026-12-22).
Effect.ShadersStore["airGatherFragmentShader"] = `
  precision highp float;
  varying vec2 vUV;
  uniform sampler2D textureSampler;
  uniform vec2 texel;
  uniform vec3 sunUv; // (where the sun is on the screen, and how much of its shafts show)
  ${DEPTH}
  // (On a depth pixel's own middle: at half size the pixels' middles fall on the line between two, and rounding either way drew bands.)
  vec2 on(vec2 uv) { return (floor(uv / texel) + 0.5) * texel; }
  void main() {
    vec2 here = on(vUV + texel * 0.25);
    float z = viewZ(here);
    float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float ao = 1.0;
    float warm = 0.0;
    if (z < 95.0) {
      vec3 p = viewPos(here, z);
      // The surface's facing, from its nearer neighbour each way (so an edge doesn't bend it).
      vec2 ox = vec2(texel.x, 0.0);
      vec2 oy = vec2(0.0, texel.y);
      vec3 r = viewPos(here + ox, viewZ(here + ox)) - p;
      vec3 l = p - viewPos(here - ox, viewZ(here - ox));
      vec3 u = viewPos(here + oy, viewZ(here + oy)) - p;
      vec3 d = p - viewPos(here - oy, viewZ(here - oy));
      vec3 n = normalize(cross(abs(u.z) < abs(d.z) ? u : d, abs(r.z) < abs(l.z) ? r : l));
      if (dot(n, p) > 0.0) n = -n;
      float reach = 0.9; // (metres)
      vec2 onScreen = min(vec2(0.16), 0.5 * reach * proj.xy / z);
      float sum = 0.0;
      vec4 near = vec4(0.0); // (the light off what stands round it)
      for (int i = 0; i < 12; i++) {
        float k = (float(i) + grain) / 12.0;
        float a = (float(i) * 2.399963 + grain * 6.2831853);
        vec2 at = on(here + vec2(cos(a), sin(a)) * k * onScreen);
        vec3 v = viewPos(at, viewZ(at)) - p;
        float dd = dot(v, v);
        float met = max(0.0, dot(v, n) - 0.012 - 0.0022 * z) / (dd + 0.03) * max(0.0, 1.0 - dd / (reach * reach)) * reach;
        sum += met;
        near += vec4(min(texture2D(textureSampler, at).rgb, vec3(1.5)), 1.0) * met;
      }
      ao = max(0.0, 1.0 - sum * 0.28);
      // What shuts out the sky gives its own light back: a corner by a sunlit wall is lit by it, and takes on its colour.
      near.rgb /= near.a + 0.0001;
      ao += (1.0 - ao) * min(0.5, dot(near.rgb, vec3(0.3, 0.59, 0.11)) * 0.75);
      ao = mix(ao, 1.0, smoothstep(45.0, 95.0, z));
      warm = (near.r - near.b) / (near.r + near.b + 0.04) * min(1.0, sum * 0.5) * (1.0 - smoothstep(45.0, 95.0, z));
    }
    float shaft = 0.0;
    if (sunUv.z > 0.002) {
      vec2 stepTo = (sunUv.xy - vUV) / 20.0;
      float w = 1.0;
      float total = 0.0;
      for (int i = 0; i < 20; i++) {
        vec2 at = vUV + stepTo * (float(i) + grain);
        float open = step(0.99999, texture2D(depthSampler, clamp(at, 0.0, 1.0)).r);
        shaft += open * w;
        total += w;
        w *= 0.95;
      }
      shaft = shaft / total * sunUv.z;
    }
    gl_FragColor = vec4(ao, shaft, min(z, 400.0) / 400.0, warm);
  }`;

Effect.ShadersStore["airApplyFragmentShader"] = `
  precision highp float;
  varying vec2 vUV;
  uniform sampler2D textureSampler;
  uniform sampler2D sceneSampler;
  uniform vec2 texel;
  uniform vec3 sunDir; // (toward the sun, in the camera's own axes)
  uniform vec3 sunColor;
  uniform float fogDensity;
  ${DEPTH}
  void main() {
    vec4 scene = texture2D(sceneSampler, vUV);
    float z = viewZ(vUV);
    float far = min(z, 400.0) / 400.0;
    vec3 air = vec3(0.0);
    float w = 0.0001;
    for (int y = -1; y <= 2; y++)
      for (int x = -1; x <= 2; x++) {
        vec4 s = texture2D(textureSampler, vUV + (vec2(float(x), float(y)) - 0.5) * texel);
        float k = 1.0 / (0.02 + abs(s.b - far) / (far + 0.002));
        air += s.rga * k;
        w += k;
      }
    air /= w;
    // (What's bright in itself — a flame, a lit window — isn't shaded; nor what the fog's already over.)
    float bright = smoothstep(0.7, 1.6, max(scene.r, max(scene.g, scene.b)));
    float fog = 1.0 - exp(-fogDensity * fogDensity * z * z);
    vec3 col = scene.rgb * mix(vec3(1.0), mix(vec3(0.05, 0.07, 0.08), vec3(1.0), air.r), (1.0 - bright) * (1.0 - fog));
    col *= 1.0 + vec3(0.42, 0.06, -0.42) * air.b * (1.0 - bright) * (1.0 - fog);
    // The haze lit toward the sun: land and sky alike, so the far land still melts into the sky.
    float toward = max(0.0, dot(normalize(viewPos(vUV, 1.0)), sunDir));
    float glow = pow(toward, 5.0) * 0.22 + pow(toward, 40.0) * 0.3;
    col += sunColor * (glow * fog + air.g);
    gl_FragColor = vec4(col, scene.a);
  }`;

export class Atmosphere {
  private readonly gather: PostProcess;
  private readonly apply: PostProcess;
  private readonly camera: Camera;
  private on = true;
  private readonly sunView = new Vector3();
  private readonly sunUv = new Vector3();
  private readonly sunColor = new Color3();
  private sunDirection = new Vector3(0, -1, 0);

  /** Made before the picture's other passes: the first pass on the camera is the one the scene itself is drawn into. */
  constructor(scene: Scene, camera: Camera) {
    this.camera = camera;
    const engine = scene.getEngine();
    const make = (name: string, uniforms: string[], samplers: string[], ratio: number) =>
      new PostProcess(name, name, ["proj", "texel", ...uniforms], ["depthSampler", ...samplers], ratio, camera, Constants.TEXTURE_BILINEAR_SAMPLINGMODE, engine, false, null, Constants.TEXTURETYPE_HALF_FLOAT);
    this.gather = make("airGather", ["sunUv"], [], 1);
    this.apply = make("airApply", ["sunDir", "sunColor", "fogDensity"], ["sceneSampler"], 0.5);
    this.gather.onSizeChangedObservable.add(() => this.takeDepth());
    this.gather.onApply = (effect) => {
      this.follow();
      this.bindDepth(effect);
      effect.setFloat2("texel", 1 / this.gather.width, 1 / this.gather.height);
      effect.setVector3("sunUv", this.sunUv);
    };
    this.apply.onApply = (effect) => {
      this.bindDepth(effect);
      effect.setTextureFromPostProcess("sceneSampler", this.gather);
      effect.setFloat2("texel", 1 / this.apply.width, 1 / this.apply.height);
      effect.setVector3("sunDir", this.sunView);
      effect.setColor3("sunColor", this.sunColor);
      effect.setFloat("fogDensity", scene.fogDensity);
    };
  }

  /** The sun (or moon) now: the way its light goes, its colour, and how strong its light in the air is (0-1). */
  setSun(direction: Vector3, color: Color3, strength: number) {
    this.sunDirection = direction;
    color.toLinearSpaceToRef(this.sunColor);
    this.sunColor.scaleToRef(strength, this.sunColor);
  }

  setEnabled(on: boolean) {
    if (on === this.on) return;
    this.on = on;
    if (on) {
      this.camera.attachPostProcess(this.gather, 0);
      this.camera.attachPostProcess(this.apply, 1);
    } else {
      this.camera.detachPostProcess(this.apply);
      this.camera.detachPostProcess(this.gather);
    }
  }

  /** The buffer the scene's drawn into, given a depth texture (a new one with every change of size). */
  private takeDepth() {
    const target: RenderTargetWrapper = this.gather.inputTexture;
    if (!target._depthStencilTexture) target.createDepthStencilTexture(0, false, true, 1, Constants.TEXTUREFORMAT_DEPTH24_STENCIL8);
    target.resolveMSAADepth = true;
    target.resolveMSAAStencil = true; // (one buffer with the depth: the two resolve together)
  }

  private bindDepth(effect: Effect) {
    effect._bindTexture("depthSampler", this.gather.inputTexture._depthStencilTexture);
    const m = this.camera.getProjectionMatrix().m;
    effect.setFloat4("proj", m[0], m[5], m[10], m[14]);
  }

  /** Where the sun is, for the camera: its way in the camera's axes, its place on the screen, how much of its shafts show. */
  private follow() {
    Vector3.TransformNormalToRef(this.sunDirection, this.camera.getViewMatrix(), this.sunView);
    this.sunView.normalize().scaleInPlace(-1);
    const { x, y, z } = this.sunView;
    if (z <= 0.05) {
      this.sunUv.z = 0;
      return;
    }
    const m: Matrix["m"] = this.camera.getProjectionMatrix().m;
    this.sunUv.x = ((x * m[0]) / z) * 0.5 + 0.5;
    this.sunUv.y = ((y * m[5]) / z) * 0.5 + 0.5;
    // (Gone as it leaves the screen: from its edge to most of a screen beyond.)
    const off = Math.max(0, Math.abs(this.sunUv.x - 0.5) - 0.5, Math.abs(this.sunUv.y - 0.5) - 0.5);
    this.sunUv.z = 0.16 * Math.max(0, 1 - off / 0.8);
  }

  dispose() {
    this.apply.dispose();
    this.gather.dispose();
  }
}
