// src/babylon/world/SkyBuilder.ts
import { Color3, DynamicTexture, Effect, Mesh, MeshBuilder, Scene, ShaderMaterial, StandardMaterial, Texture, Vector3, VertexBuffer, VertexData } from "@babylonjs/core";
import { SkyMaterial } from "@babylonjs/materials";
import { createCloudTexture, createSunDiscTexture } from "./TextureFactory";

/** Sky shader/cloud parameters that visibly change with weather — see WeatherSystem, which owns picking these per weather kind and interpolating between them during a transition. */
export interface SkyWeatherParams {
  turbidity: number;
  luminance: number;
  rayleigh: number;
  mieCoefficient: number;
  /** 0-1 — how opaque/dense the cloud layer reads overall (a material-level alpha multiplier, separate from the texture's own per-pixel alpha). */
  cloudCoverage: number;
  /** 0-1 — 0 = bright white puffy clouds, 1 = dark storm-grey. */
  cloudDarkness: number;
}

const CLOUD_ALTITUDE = 420; // above the mountain peaks
const CLOUD_LAYER_SIZE = 3200;
const CLOUD_DRIFT_SPEED = 0.006; // texture uOffset/sec — slow, so it reads as drifting, not scrolling
/** The horizon haze ring: just inside the sky dome, and how high (at full haze) it reaches up the sky. */
const HAZE_RADIUS = 2800;
const HAZE_HEIGHT = 1400;
/**
 * The night sky: how many stars (tiny quads in one mesh — no texture to hold in memory; points were drawn as great white triangles
 * by the night glow's pass), how far off, and the moon's size and distance.
 */
const STAR_COUNT = 1400;
const STAR_RADIUS = 2600;
const MOON_SIZE = 150;
const MOON_DISTANCE = 2400;

/**
 * The visible sky: a physically-shaded dome (Preetham/Rayleigh scattering
 * model — a real atmospheric shader, not a texture, so sunrise/sunset
 * color shifts happen for free and the horizon always matches the sun's
 * actual position) plus a separate cloud layer on top of it. The dome
 * alone can only simulate atmospheric haze (turbidity) — genuine
 * overcast/stormy-*looking* skies come from that, but actual puffy cloud
 * shapes need real geometry, which is what the cloud layer below adds: a
 * large flat plane high overhead, textured with a tiling procedural
 * cloud pattern (TextureFactory's createCloudTexture) that slowly drifts
 * via UV offset animation and re-centers over the player every frame so
 * it's always overhead no matter how far they roam.
 */
/** What Babylon's own picture grading reads (see gradeItself). */
const GRADE_UNIFORMS = ["exposureLinear", "contrast", "vInverseScreenSize", "vignetteSettings1", "vignetteSettings2", "vCameraColorCurveNegative", "vCameraColorCurveNeutral", "vCameraColorCurvePositive", "ditherIntensity"];

export class SkyBuilder {
  private readonly mesh: Mesh;
  private readonly material: SkyMaterial;
  private readonly cloudMesh: Mesh;
  private readonly cloudMaterial: StandardMaterial;
  private readonly cloudTexture: Texture;
  private readonly sunMesh: Mesh;
  private readonly sunMaterial: StandardMaterial;
  private readonly hazeMesh: Mesh;
  private readonly hazeMaterial: StandardMaterial;
  private readonly stars: Mesh;
  private readonly starMaterial: StandardMaterial;
  private readonly moon: Mesh;
  private readonly moonHalo: Mesh;
  private readonly moonMaterial: StandardMaterial;
  private readonly haloMaterial: StandardMaterial;

  /** Where the eye is (the sun and the moon are placed out from it each frame — see eye()). */
  private readonly scene: Scene;

  constructor(scene: Scene) {
    this.scene = scene;
    // A sphere, not a box — SkyMaterial's Preetham/Rayleigh scattering
    // shader is written for spherical geometry; a box's flat faces and
    // hard corners don't match what the shader's math expects at each
    // point, which is what was actually behind the sky not reading as
    // covering the whole sky properly (visible seams/discontinuities
    // near the box's own corners, not a coverage-radius problem).
    // Bigger than the world, so the far mountains are never cut off by it.
    this.mesh = MeshBuilder.CreateSphere("skyDome", { diameter: 6000, segments: 24 }, scene);
    this.mesh.infiniteDistance = true;

    this.material = new SkyMaterial("skyMat", scene);
    this.material.backFaceCulling = false;
    this.material.turbidity = 6;
    this.material.luminance = 1;
    this.material.rayleigh = 2.8;
    this.material.mieCoefficient = 0.005;
    this.material.mieDirectionalG = 0.8;
    this.material.useSunPosition = true;
    this.mesh.material = this.material;

    this.cloudMesh = MeshBuilder.CreatePlane("cloudLayer", { size: CLOUD_LAYER_SIZE }, scene);
    this.cloudMesh.rotation.x = Math.PI / 2; // lie flat (a plane defaults to standing vertical, facing +Z)
    this.cloudMesh.position.y = CLOUD_ALTITUDE;
    this.cloudMesh.isPickable = false;
    this.cloudMesh.infiniteDistance = true; // never left behind as the player roams the 200+ unit city

    this.cloudMaterial = new StandardMaterial("cloudMat", scene);
    const cloudTex = createCloudTexture(scene);
    // Same cloud size as before over the much bigger layer.
    cloudTex.uScale = 14;
    cloudTex.vScale = 14;
    this.cloudTexture = cloudTex;
    this.cloudMaterial.diffuseTexture = cloudTex;
    this.cloudMaterial.opacityTexture = cloudTex; // same texture instance — animating its uOffset below drives both at once
    this.cloudMaterial.specularColor = Color3.Black();
    // Not backFaceCulling-safe by default (a flat plane only has one
    // visible side) — disabled since the rotation sign that makes the
    // textured face point down at the player, versus up away from them,
    // isn't something I can verify without seeing it rendered; this
    // guarantees the clouds are visible regardless of which way that
    // turned out.
    this.cloudMaterial.backFaceCulling = false;
    // Clouds should read as lit by ambient sky light even on their
    // underside (facing away from direct sun much of the day), not go
    // flat black — emissiveColor is set per-frame in update() alongside
    // diffuseColor, both driven by the current weather's cloudDarkness.
    this.cloudMesh.material = this.cloudMaterial;

    // A real visible sun disc — the atmospheric shader's own glow around
    // the sun's position is subtle by design (it's meant to read as
    // atmospheric haze, not a light source itself), and there was
    // nothing else anywhere in the scene actually representing the sun
    // as a visible object. A billboarded, unlit-emissive plane: always
    // faces the camera regardless of viewing angle (so it always reads
    // as a clean disc, never an edge-on sliver), and disableLighting
    // means it reads as a genuine bright light source rather than
    // something that could itself fall into shadow or dim with the
    // scene's own ambient/sun intensity.
    this.sunMesh = MeshBuilder.CreatePlane("sunDisc", { size: 280 }, scene);
    this.sunMesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
    this.sunMesh.isPickable = false;
    // (Not "infinite distance": with a billboard, Babylon drew it by the camera — huge, a few metres off. Placed out from the eye each frame instead.)
    this.sunMaterial = new StandardMaterial("sunDiscMat", scene);
    this.sunMaterial.diffuseColor = Color3.Black();
    this.sunMaterial.specularColor = Color3.Black();
    this.sunMaterial.emissiveColor = new Color3(1, 0.97, 0.85);
    this.sunMaterial.disableLighting = true;
    this.sunMaterial.opacityTexture = createSunDiscTexture(scene); // a soft radial falloff so this reads as a glowing disc, not a hard-edged flat circle
    this.sunMesh.material = this.sunMaterial;

    // Horizon haze: the scene's fog only touches objects, never the sky
    // behind them, so far-off things faded toward a colour the sky right
    // behind them didn't have — flat grey cut-outs against a clear blue.
    // A ring of the fog's own colour around the horizon (opaque at the
    // horizon line, fading out up the sky) means the distance dissolves
    // into a matching haze, the way real air does. It sits behind every
    // bit of scenery, so it only shows where you'd see sky.
    this.hazeMesh = MeshBuilder.CreateCylinder("horizonHaze", { diameter: HAZE_RADIUS * 2, height: 1, tessellation: 48, subdivisions: 12, cap: Mesh.NO_CAP }, scene);
    this.hazeMesh.isPickable = false;
    this.hazeMesh.infiniteDistance = true;
    const positions = this.hazeMesh.getVerticesData(VertexBuffer.PositionKind)!;
    const colors: number[] = [];
    for (let i = 0; i < positions.length; i += 3) {
      const h = positions[i + 1] + 0.5; // 0 at the bottom of the ring, 1 at the top
      // Below the horizon (bottom fifth) solid; above it, eased out to nothing.
      const up = Math.max(0, (h - 0.2) / 0.8);
      const alpha = 1 - up * up * (3 - 2 * up);
      colors.push(1, 1, 1, alpha);
    }
    this.hazeMesh.setVerticesData(VertexBuffer.ColorKind, colors);
    this.hazeMesh.hasVertexAlpha = true;
    this.hazeMaterial = new StandardMaterial("horizonHazeMat", scene);
    this.hazeMaterial.disableLighting = true;
    this.hazeMaterial.backFaceCulling = false;
    this.hazeMaterial.fogEnabled = false;
    this.hazeMaterial.specularColor = Color3.Black();
    this.hazeMaterial.diffuseColor = Color3.Black();
    this.hazeMaterial.emissiveColor = new Color3(0.62, 0.7, 0.8);
    this.hazeMesh.material = this.hazeMaterial;
    // The sky's see-through layers are always drawn first, in a fixed order, behind everything else see-through (water, glass, rain):
    // sorted by distance as usual, the haze ring — which grows and sinks with the weather — kept swapping places with them, and they flickered.
    this.hazeMesh.alphaIndex = -1000;
    this.sunMesh.alphaIndex = -999;
    this.cloudMesh.alphaIndex = -998;

    // The night: stars over the whole sky — a few bright, most faint, some a little blue or warm — and the moon, where its light comes
    // from, with a soft halo round it. Drawn just in front of the dome, behind the haze ring (so the horizon swallows the low ones).
    const starPositions: number[] = [];
    const starColors: number[] = [];
    const starIndices: number[] = [];
    const up = Vector3.Up();
    for (let i = 0; i < STAR_COUNT; i++) {
      const y = 0.04 + Math.random() * 0.96;
      const a = Math.random() * Math.PI * 2;
      const flat = Math.sqrt(1 - y * y);
      const d = new Vector3(Math.cos(a) * flat, y, Math.sin(a) * flat);
      const b = Math.pow(Math.random(), 3) * 0.85 + 0.15;
      // (Facing the middle: a little square across the line of sight, ~1–3 px.)
      const t1 = Vector3.Cross(d, Math.abs(d.y) > 0.95 ? Vector3.Right() : up).normalize();
      const t2 = Vector3.Cross(d, t1).normalize();
      const size = 1.6 + 2.6 * b;
      const c = d.scale(STAR_RADIUS);
      for (const [u, v] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        const q = c.add(t1.scale(u * size)).add(t2.scale(v * size));
        starPositions.push(q.x, q.y, q.z);
      }
      const tint = Math.random();
      const col = [b * (tint < 0.15 ? 0.8 : 1), b * (tint < 0.15 ? 0.88 : tint > 0.9 ? 0.92 : 1), b * (tint > 0.9 ? 0.8 : 1), 1];
      for (let k = 0; k < 4; k++) starColors.push(...col);
      const o = i * 4;
      starIndices.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    this.stars = new Mesh("nightStars", scene);
    const starData = new VertexData();
    starData.positions = starPositions;
    starData.colors = starColors;
    starData.indices = starIndices;
    starData.applyToMesh(this.stars);
    this.stars.infiniteDistance = true;
    this.stars.isPickable = false;
    this.starMaterial = new StandardMaterial("nightStarsMat", scene);
    this.starMaterial.disableLighting = true;
    this.starMaterial.emissiveColor = Color3.White();
    this.starMaterial.diffuseColor = Color3.Black();
    this.starMaterial.specularColor = Color3.Black();
    this.starMaterial.fogEnabled = false;
    this.starMaterial.backFaceCulling = false;
    this.starMaterial.alphaMode = 1; // (added onto the sky)
    this.starMaterial.disableDepthWrite = true;
    this.stars.material = this.starMaterial;
    this.stars.alphaIndex = -1001;
    this.stars.setEnabled(false);

    this.moonMaterial = new StandardMaterial("moonMat", scene);
    this.moonMaterial.disableLighting = true;
    this.moonMaterial.fogEnabled = false;
    this.moonMaterial.diffuseColor = Color3.Black();
    this.moonMaterial.specularColor = Color3.Black();
    const moonTex = moonTexture(scene);
    this.moonMaterial.emissiveTexture = moonTex;
    this.moonMaterial.opacityTexture = moonTex;
    this.moon = MeshBuilder.CreatePlane("moonDisc", { size: MOON_SIZE }, scene);
    this.moon.billboardMode = Mesh.BILLBOARDMODE_ALL;
    this.moon.isPickable = false;
    this.moon.material = this.moonMaterial;
    this.haloMaterial = new StandardMaterial("moonHaloMat", scene);
    this.haloMaterial.disableLighting = true;
    this.haloMaterial.fogEnabled = false;
    this.haloMaterial.diffuseColor = Color3.Black();
    this.haloMaterial.specularColor = Color3.Black();
    this.haloMaterial.emissiveColor = new Color3(0.42, 0.55, 0.85);
    this.haloMaterial.opacityTexture = createSunDiscTexture(scene, 128);
    this.haloMaterial.alphaMode = 1;
    this.moonHalo = MeshBuilder.CreatePlane("moonHalo", { size: MOON_SIZE * 7 }, scene);
    this.moonHalo.billboardMode = Mesh.BILLBOARDMODE_ALL;
    this.moonHalo.isPickable = false;
    this.moonHalo.material = this.haloMaterial;
    this.moonHalo.alphaIndex = -1000.5;
    this.moon.alphaIndex = -1000.4;
    this.moon.setEnabled(false);
    this.moonHalo.setEnabled(false);
  }

  /**
   * The night sky, each frame: `night` (0 by day, 1 at night), the moonlight's direction (as a light's — toward the ground), and how
   * clouded over it is (0-1: the stars and the moon fade behind cloud).
   */
  updateNight(night: number, moonDirection: Vector3, cloud: number) {
    const clear = Math.max(0, 1 - Math.max(0, cloud - 0.15) * 1.3); // (a clear sky has a few clouds in it still)
    // (The clouds lit by the moon only: dim and blue-grey at night, not daylight white — see update for their day shade.)
    const dim = 1 - 0.7 * night;
    this.cloudMaterial.diffuseColor.scaleInPlace(dim);
    this.cloudMaterial.emissiveColor.set(this.cloudMaterial.emissiveColor.r * dim * 0.85, this.cloudMaterial.emissiveColor.g * dim * 0.92, this.cloudMaterial.emissiveColor.b * dim);
    const stars = Math.max(0, (night - 0.25) / 0.75) * clear;
    this.stars.setEnabled(stars > 0.01 && !this.fogged); // (none through the fog)
    if (stars > 0.01) {
      this.starMaterial.alpha = stars;
      this.stars.rotation.y += 0.00002; // (the sky turning, very slowly)
    }
    const moon = Math.max(0, (night - 0.1) / 0.9) * (0.35 + 0.65 * clear);
    const up = moonDirection.scale(-MOON_DISTANCE / moonDirection.length());
    const shown = moon > 0.01 && up.y > 0;
    this.moon.setEnabled(shown);
    this.moonHalo.setEnabled(shown);
    if (!shown) return;
    // (Out from the eye, far off in the sky beyond everything — wherever he goes.)
    const eye = this.eye();
    this.moon.position.set(eye.x + up.x, eye.y + up.y, eye.z + up.z);
    this.moonHalo.position.set(eye.x + up.x * 1.01, eye.y + up.y * 1.01, eye.z + up.z * 1.01);
    this.moonMaterial.alpha = moon;
    this.haloMaterial.alpha = 0.5 * moon;
  }

  /** Where the eye is now (the active camera), or the world's middle with none. */
  private eye(): Vector3 {
    return this.scene.activeCamera?.globalPosition ?? Vector3.Zero();
  }

  /**
   * The eerie sky (2026-11-14, from the user's two references — a misty forest, a toxic green sky): the physical sky, its cloud plane,
   * the sun's disc, the stars and the horizon band put away; in their place a dome of its own — a dark teal-green overhead, the fog's
   * very colour at the horizon (so the far land melts into the sky, no line between), slow smoky clouds drifting across it. (Off for
   * the aerial shots, where the real sky shows over the land.) The moon stays, a glow through it.
   */
  private fogged = false;
  private eerieDome: Mesh | null = null;
  private eerieMat: ShaderMaterial | null = null;
  private eerieClock = 0;
  setFogged(on: boolean, horizon: Color3, zenith: Color3, clouds: number, dt: number) {
    if (on && !this.eerieDome) this.buildEerieDome();
    if (on !== this.fogged) {
      this.fogged = on;
      this.mesh.setEnabled(!on);
      this.cloudMesh.setEnabled(!on);
      this.sunMesh.setEnabled(!on);
      this.hazeMesh.setEnabled(!on);
      this.eerieDome?.setEnabled(on);
      if (on) this.stars.setEnabled(false);
    }
    if (!on || !this.eerieMat) return;
    this.eerieClock += dt;
    this.eerieMat.setColor3("horizon", horizon);
    this.eerieMat.setColor3("zenith", zenith);
    this.eerieMat.setFloat("clouds", clouds);
    this.eerieMat.setFloat("time", this.eerieClock);
    this.scene.clearColor.set(Math.pow(horizon.r, 2.2), Math.pow(horizon.g, 2.2), Math.pow(horizon.b, 2.2), 1);
  }

  /** The sun (or the moon) glowing through the mist: the way its light goes, its colour, how much (0-1). */
  setSunGlow(direction: Vector3, color: Color3, strength: number) {
    if (!this.eerieMat) return;
    this.eerieMat.setVector3("sunDir", direction.normalizeToNew().scaleInPlace(-1));
    this.eerieMat.setColor3("sunColor", color.toLinearSpace().scaleInPlace(strength));
  }

  /**
   * Where the picture's grade (exposure, contrast, colours) isn't laid over the whole screen but worked out in every material — the
   * phones' way — the sky does it for itself, by the very same code: else it stayed dark behind a pale, graded land.
   */
  gradeItself(on: boolean) {
    const mat = this.eerieMat;
    if (!mat || on === this.graded) return;
    this.graded = on;
    for (const d of ["GRADED", "EXPOSURE", "CONTRAST", "VIGNETTE", "VIGNETTEBLENDMODEMULTIPLY", "COLORCURVES", "DITHER"]) mat.setDefine(`#define ${d}`, on);
    mat.setDefine("#define TONEMAPPING", on ? "3" : false); // (3: the neutral tone mapping setupPostProcessing picks)
    if (on && !this.gradeBound) {
      this.gradeBound = true;
      mat.onBindObservable.add(() => {
        const effect = mat.getEffect();
        if (this.graded && effect) this.scene.imageProcessingConfiguration.bind(effect);
      });
    }
  }
  private graded = false;
  private gradeBound = false;

  private buildEerieDome() {
    Effect.ShadersStore["eerieSkyVertexShader"] = `
      precision highp float;
      attribute vec3 position;
      uniform mat4 worldViewProjection;
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = worldViewProjection * vec4(position, 1.0);
      }`;
    Effect.ShadersStore["eerieSkyFragmentShader"] = `
      precision highp float;
      varying vec3 vDir;
      uniform vec3 horizon;
      uniform vec3 zenith;
      uniform float clouds;
      uniform float time;
      uniform vec3 sunDir;
      uniform vec3 sunColor;
      #ifdef GRADED
      #include<helperFunctions>
      #include<imageProcessingDeclaration>
      #include<imageProcessingFunctions>
      #endif
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.07 + vec2(1.7, 9.2); a *= 0.5; }
        return v;
      }
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = mix(horizon, zenith, smoothstep(0.0, 0.6, h));
        float cover = 0.0;
        if (h > 0.0) {
          // Smoky clouds: two layers of soft noise on a plane overhead, drifting at their own paces.
          vec2 uv = d.xz / (h + 0.18) * 1.4;
          float n1 = fbm(uv + vec2(time * 0.010, time * 0.004));
          float n2 = fbm(uv * 2.2 - vec2(time * 0.018, -time * 0.007));
          float c = smoothstep(0.38, 0.8, n1 * 0.75 + n2 * 0.4) * clouds;
          vec3 cloudCol = mix(zenith * 0.6, mix(horizon, zenith, 0.35) * 1.15, n2);
          col = mix(col, cloudCol, c * 0.8);
          cover = c;
        }
        // The horizon swallowed in the fog: down there it's the fog's own colour.
        col = mix(horizon, col, smoothstep(0.02, 0.42, h));
        // The sun behind the mist: a pale disc in a wide soft glow, thinned where the cloud's over it.
        float toward = max(0.0, dot(d, sunDir));
        float glow = pow(toward, 14.0) * 0.12 + pow(toward, 160.0) * 0.35 + smoothstep(0.99925, 0.9997, toward) * 0.5;
        vec3 lin = pow(max(col, vec3(0.0)), vec3(2.2)) + sunColor * glow * (1.0 - 0.6 * cover) * smoothstep(0.0, 0.2, h);
        // (Out in linear light, as every other surface goes to the post-processing: it was the raw colour till 2026-12-22, so the sky came
        // out far lighter than the fog of the very same colour, and everything in the distance stood against it as a flat silhouette.)
        gl_FragColor = vec4(lin, 1.0);
        #ifdef GRADED
        gl_FragColor = applyImageProcessing(gl_FragColor);
        #endif
      }`;
    const dome = MeshBuilder.CreateSphere("eerieSkyDome", { diameter: 5800, segments: 24 }, this.scene);
    dome.infiniteDistance = true;
    dome.isPickable = false;
    const mat = new ShaderMaterial("eerieSkyMat", this.scene, { vertex: "eerieSky", fragment: "eerieSky" }, { attributes: ["position"], uniforms: ["worldViewProjection", "horizon", "zenith", "clouds", "time", "sunDir", "sunColor", ...GRADE_UNIFORMS], defines: [] });
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    dome.material = mat;
    dome.setEnabled(false);
    this.eerieDome = dome;
    this.eerieMat = mat;
  }

  /** The horizon haze: the fog's colour, and how far up the sky it reaches (0-1). */
  updateHaze(color: Color3, amount: number) {
    this.hazeMaterial.emissiveColor.copyFrom(color);
    // (Kept a band low over the horizon however thick the weather: grown up the sky in fog it covered most of the screen, and every pixel
    // of it is see-through — drawn twice — the dearest thing on a phone. The fog itself thickens the distance; this only paints its edge.)
    const height = HAZE_HEIGHT * Math.max(0.08, Math.min(0.15, amount));
    // The ring's bottom fifth is below the horizon line (y = 0 at the camera).
    this.hazeMesh.scaling.y = height;
    this.hazeMesh.position.y = height * 0.3;
  }

  /**
   * Call once per frame with the DirectionalLight's current `direction`,
   * the current (possibly mid-transition, already-interpolated) weather
   * params, the player's world (x, z) to keep the cloud layer centered
   * overhead, and dt to drive the drift animation.
   */
  update(sunDirection: Vector3, weather: SkyWeatherParams, dt: number) {
    // The shader wants the sun's *position* in the sky, i.e. the opposite
    // of the direction light travels toward the ground.
    this.material.sunPosition = sunDirection.scale(-100);
    this.material.turbidity = weather.turbidity;
    this.material.luminance = weather.luminance;
    this.material.rayleigh = weather.rayleigh;
    this.material.mieCoefficient = weather.mieCoefficient;

    // Same direction convention as the shader's own sunPosition just
    // above, so the visible disc always sits exactly where the
    // atmospheric glow (and the actual shadow-casting light direction)
    // says the sun is — offset from the player's own position, not just
    // infiniteDistance alone, the same way the cloud layer below
    // re-centers each frame rather than assuming that flag alone keeps
    // a flat mesh correctly positioned as the player roams.
    const sunOffset = sunDirection.scale(-2500); // behind the mountains, not in front of them
    const eye = this.eye();
    this.sunMesh.position.set(eye.x + sunOffset.x, eye.y + sunOffset.y, eye.z + sunOffset.z);
    // Below the horizon (night) — fade the disc out rather than showing
    // a sun glowing through the ground.
    this.sunMaterial.alpha = sunOffset.y > 0 ? 1 : 0;

    // (Over him wherever he goes: at infinite distance it's drawn about the camera already.)

    const tex = this.cloudTexture;
    tex.uOffset += dt * CLOUD_DRIFT_SPEED;

    this.cloudMaterial.alpha = weather.cloudCoverage;
    const shade = 1 - weather.cloudDarkness * 0.75; // 1 = bright white, down to 0.25 = dark storm-grey
    this.cloudMaterial.diffuseColor.set(shade, shade, shade);
    this.cloudMaterial.emissiveColor.set(shade * 0.8, shade * 0.8, shade * 0.82);
  }
}

/** The moon's face: pale silver-white, darker seas over it, a few craters, soft at its very edge. */
function moonTexture(scene: Scene): DynamicTexture {
  const size = 256;
  const tex = new DynamicTexture("moonTexture", { width: size, height: size }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const c = size / 2;
  const r = size * 0.46;
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.beginPath();
  ctx.arc(c, c, r, 0, Math.PI * 2);
  ctx.clip();
  const body = ctx.createRadialGradient(c - r * 0.3, c - r * 0.3, r * 0.1, c, c, r);
  body.addColorStop(0, "rgb(250,250,244)");
  body.addColorStop(1, "rgb(205,212,224)");
  ctx.fillStyle = body;
  ctx.fillRect(0, 0, size, size);
  const seas: [number, number, number][] = [
    [-0.25, -0.2, 0.32],
    [0.2, -0.3, 0.22],
    [0.1, 0.15, 0.28],
    [-0.3, 0.3, 0.18],
    [0.38, 0.25, 0.14],
  ];
  for (const [dx, dy, sr] of seas) {
    ctx.fillStyle = "rgba(150,160,182,0.45)";
    ctx.beginPath();
    ctx.arc(c + dx * r, c + dy * r, sr * r, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 18; i++) {
    const a = Math.random() * Math.PI * 2;
    const d = Math.random() * r * 0.85;
    const cr = 2 + Math.random() * 7;
    ctx.strokeStyle = "rgba(140,150,170,0.5)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(c + Math.cos(a) * d, c + Math.sin(a) * d, cr, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
  // (Its rim softened, so it glows rather than looks cut out.)
  const rim = ctx.createRadialGradient(c, c, r * 0.9, c, c, r * 1.02);
  rim.addColorStop(0, "rgba(0,0,0,0)");
  rim.addColorStop(1, "rgba(0,0,0,1)");
  ctx.globalCompositeOperation = "destination-out";
  ctx.fillStyle = rim;
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = "source-over";
  tex.update();
  tex.hasAlpha = true;
  return tex;
}
